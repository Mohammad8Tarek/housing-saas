/**
 * Procurement module — the buy side of BedOps.
 *
 * Mounted at /api/procurement. Everything is property-scoped: the request
 * carries the property id (query, body or session) exactly like the rest of the
 * app, and every query runs inside withTenant(), so the tables live in that
 * property's own schema.
 *
 * The chain: request -> approval -> purchase order -> goods receipt -> invoice
 * -> payment. /summary is the one place that reads across the chain.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  costCentersTable,
  purchaseRequestsTable,
  purchaseOrdersTable,
  supplierInvoicesTable,
  suppliersTable,
} from "@workspace/db";
import { and, count, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import requestsRouter from "./requests.js";
import requestsImportRouter from "./requests-import.js";
import ordersImportRouter from "./orders-import.js";
import invoicesImportRouter from "./invoices-import.js";
import ordersRouter from "./orders.js";
import invoicesRouter from "./invoices.js";
import matchRouter from "./match.js";

const router: Router = Router();

// ─── Overview numbers ─────────────────────────────────────────────────────

router.get(
  "/summary",
  requirePermission("procurement", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });
        return;
      }

      const summary = await withTenant(propertyId, async (tenantDb) => {
        const [requests] = await tenantDb
          .select({
            pendingApprovals:
              sql<number>`count(*) filter (where ${purchaseRequestsTable.status} = 'submitted')`.mapWith(
                Number,
              ),
            approvedNotOrdered:
              sql<number>`count(*) filter (where ${purchaseRequestsTable.status} = 'approved')`.mapWith(
                Number,
              ),
            totalRequests: count(),
          })
          .from(purchaseRequestsTable);

        const [orders] = await tenantDb
          .select({
            openOrders:
              sql<number>`count(*) filter (where ${purchaseOrdersTable.status} in ('issued','partially_received'))`.mapWith(
                Number,
              ),
            totalOrders: count(),
            committedValue:
              sql<number>`coalesce(sum(${purchaseOrdersTable.totalAmount}) filter (where ${purchaseOrdersTable.status} <> 'cancelled'), 0)`.mapWith(
                Number,
              ),
            receivedValue:
              sql<number>`coalesce(sum(${purchaseOrdersTable.receivedAmount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(purchaseOrdersTable);

        const [invoices] = await tenantDb
          .select({
            unpaidInvoices:
              sql<number>`count(*) filter (where ${supplierInvoicesTable.status} in ('recorded','partially_paid'))`.mapWith(
                Number,
              ),
            unpaidValue:
              sql<number>`coalesce(sum(${supplierInvoicesTable.totalAmount} - ${supplierInvoicesTable.paidAmount}) filter (where ${supplierInvoicesTable.status} in ('recorded','partially_paid')), 0)`.mapWith(
                Number,
              ),
            paidValue:
              sql<number>`coalesce(sum(${supplierInvoicesTable.paidAmount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(supplierInvoicesTable);

        const [suppliers] = await tenantDb
          .select({
            activeSuppliers:
              sql<number>`count(*) filter (where ${suppliersTable.status} = 'active')`.mapWith(
                Number,
              ),
            totalSuppliers: count(),
          })
          .from(suppliersTable);

        return {
          requests,
          orders,
          invoices,
          suppliers,
          generatedAt: new Date().toISOString(),
        };
      });

      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Spend, grouped the two ways a hotel asks about it: who we bought from, and
 * which cost centre paid. Only committed orders count (draft and cancelled are
 * out), and the range is on the order's issue date.
 */
router.get(
  "/spend",
  requirePermission("procurement", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });
        return;
      }

      const from = String(req.query.from ?? "").trim();
      const to = String(req.query.to ?? "").trim();

      const spend = await withTenant(propertyId, async (tenantDb) => {
        const conditions: SQL[] = [
          sql`${purchaseOrdersTable.status} not in ('draft','cancelled')`,
        ];
        if (from) conditions.push(gte(purchaseOrdersTable.issueDate, from));
        if (to) conditions.push(lte(purchaseOrdersTable.issueDate, to));
        const where = and(...conditions);

        const bySupplier = await tenantDb
          .select({
            supplierId: purchaseOrdersTable.supplierId,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            orders: count(),
            value:
              sql<number>`coalesce(sum(${purchaseOrdersTable.totalAmount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .where(where)
          .groupBy(
            purchaseOrdersTable.supplierId,
            suppliersTable.name,
            suppliersTable.nameAr,
          )
          .orderBy(sql`sum(${purchaseOrdersTable.totalAmount}) desc`);

        const byCostCenter = await tenantDb
          .select({
            costCenterId: purchaseOrdersTable.costCenterId,
            costCenterName: costCentersTable.name,
            costCenterNameAr: costCentersTable.nameAr,
            orders: count(),
            value:
              sql<number>`coalesce(sum(${purchaseOrdersTable.totalAmount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            costCentersTable,
            eq(purchaseOrdersTable.costCenterId, costCentersTable.id),
          )
          .where(where)
          .groupBy(
            purchaseOrdersTable.costCenterId,
            costCentersTable.name,
            costCentersTable.nameAr,
          )
          .orderBy(sql`sum(${purchaseOrdersTable.totalAmount}) desc`);

        // An order does not carry a department of its own: it inherits the one
        // the request was raised for, which is how the hotel asks for spend.
        const byDepartment = await tenantDb
          .select({
            department: purchaseRequestsTable.department,
            orders: count(),
            value:
              sql<number>`coalesce(sum(${purchaseOrdersTable.totalAmount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            purchaseRequestsTable,
            eq(purchaseOrdersTable.requestId, purchaseRequestsTable.id),
          )
          .where(where)
          .groupBy(purchaseRequestsTable.department)
          .orderBy(sql`sum(${purchaseOrdersTable.totalAmount}) desc`);

        const [totals] = await tenantDb
          .select({
            orders: count(),
            value:
              sql<number>`coalesce(sum(${purchaseOrdersTable.totalAmount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(purchaseOrdersTable)
          .where(where);

        return {
          from: from || null,
          to: to || null,
          totals: {
            orders: Number(totals?.orders ?? 0),
            value: Number(totals?.value ?? 0),
          },
          bySupplier,
          byCostCenter,
          byDepartment,
        };
      });

      res.json({ success: true, data: spend });
    } catch (err) {
      next(err);
    }
  },
);

// before the request routes: their /:id would swallow /import-template.csv
router.use("/requests", requestsImportRouter);
router.use("/requests", requestsRouter);
router.use("/orders", ordersImportRouter);
router.use("/orders", ordersRouter);
router.use("/invoices", invoicesImportRouter);
router.use("/invoices", invoicesRouter);
// Ordered vs received vs invoiced, for the whole property at once.
router.use("/match", matchRouter);

export default router;
