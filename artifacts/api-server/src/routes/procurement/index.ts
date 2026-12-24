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
import { hotelToday } from "../../lib/business-date.js";
import { inBooksCurrency } from "../../lib/exchange.js";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  purchaseRequestsTable,
  purchaseOrdersTable,
  supplierInvoicesTable,
  suppliersTable,
} from "@workspace/db";
import { count, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import requestsRouter from "./requests.js";
import requestsImportRouter from "./requests-import.js";
import ordersImportRouter from "./orders-import.js";
import invoicesImportRouter from "./invoices-import.js";
import ordersRouter from "./orders.js";
import invoicesRouter from "./invoices.js";
import matchRouter from "./match.js";

/** Orders and bills in different currencies add up at today's rates. */
const inOurs = (amount: SQL, currency: AnyColumn) =>
  inBooksCurrency(amount, currency, hotelToday());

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
              sql<number>`coalesce(sum(${inOurs(sql`${purchaseOrdersTable.totalAmount}`, purchaseOrdersTable.currency)}) filter (where ${purchaseOrdersTable.status} <> 'cancelled'), 0)`.mapWith(
                Number,
              ),
            receivedValue:
              sql<number>`coalesce(sum(${inOurs(sql`${purchaseOrdersTable.receivedAmount}`, purchaseOrdersTable.currency)}), 0)`.mapWith(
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
              sql<number>`coalesce(sum(${inOurs(sql`(${supplierInvoicesTable.totalAmount} - ${supplierInvoicesTable.paidAmount})`, supplierInvoicesTable.currency)}) filter (where ${supplierInvoicesTable.status} in ('recorded','partially_paid')), 0)`.mapWith(
                Number,
              ),
            paidValue:
              sql<number>`coalesce(sum(${inOurs(sql`${supplierInvoicesTable.paidAmount}`, supplierInvoicesTable.currency)}), 0)`.mapWith(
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
