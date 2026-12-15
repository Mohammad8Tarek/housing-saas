/**
 * Procurement · Three-way match.
 *
 * The report that closes the buy side: for every purchase order, what was
 * ordered, what actually arrived (the receipts) and what the supplier billed.
 * Those three numbers should agree; when they do not, this is where it shows.
 *
 * Invoices are recorded against received value and capped at it, so a mismatch
 * here is not a mistake in the invoice screen - it is a supplier billing more
 * than arrived, an order received in full but never invoiced, or an invoice
 * waiting on a receipt. Each row says which, with the difference in money.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  purchaseOrdersTable,
  suppliersTable,
  supplierInvoicesTable,
} from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { num } from "./shared.js";

const router: Router = Router();

/** A tolerance of one piastre: rounding must never raise a variance. */
const TOLERANCE = 0.01;

type MatchStatus =
  | "matched"
  | "awaiting_receipt"
  | "awaiting_invoice"
  | "variance"
  | "over_invoiced"
  | "over_received";

function classify(
  ordered: number,
  received: number,
  invoiced: number,
): MatchStatus {
  if (received + TOLERANCE < ordered && invoiced === 0) {
    return "awaiting_receipt";
  }
  if (received > 0 && invoiced === 0) return "awaiting_invoice";
  if (invoiced > received + TOLERANCE) return "over_invoiced";
  if (received > ordered + TOLERANCE) return "over_received";
  if (Math.abs(invoiced - received) > TOLERANCE) return "variance";
  return "matched";
}

router.get(
  "/",
  requirePermission("procurement", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res
          .status(400)
          .json({ success: false, message: "propertyId required" });
        return;
      }
      const status = String(req.query.status ?? "").trim();

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const invoices = await tenantDb
          .select({
            orderId: supplierInvoicesTable.orderId,
            invoiced:
              sql<number>`coalesce(sum(${supplierInvoicesTable.totalAmount}), 0)`.mapWith(
                Number,
              ),
            paid: sql<number>`coalesce(sum(${supplierInvoicesTable.paidAmount}), 0)`.mapWith(
              Number,
            ),
            invoiceCount: sql<number>`count(*)`.mapWith(Number),
          })
          .from(supplierInvoicesTable)
          .groupBy(supplierInvoicesTable.orderId);

        const invoicedByOrder = new Map(
          invoices
            .filter((row) => row.orderId !== null)
            .map((row) => [Number(row.orderId), row]),
        );

        const orders = await tenantDb
          .select({
            id: purchaseOrdersTable.id,
            orderNumber: purchaseOrdersTable.orderNumber,
            supplierName: suppliersTable.name,
            status: purchaseOrdersTable.status,
            issueDate: purchaseOrdersTable.issueDate,
            currency: purchaseOrdersTable.currency,
            totalAmount: purchaseOrdersTable.totalAmount,
            receivedAmount: purchaseOrdersTable.receivedAmount,
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(suppliersTable.id, purchaseOrdersTable.supplierId),
          )
          .where(
            sql`${purchaseOrdersTable.status} <> 'draft' and ${purchaseOrdersTable.status} <> 'cancelled'`,
          )
          .orderBy(purchaseOrdersTable.id);

        return orders.map((order) => {
          const ordered = num(order.totalAmount);
          const received = num(order.receivedAmount);
          const invoice = invoicedByOrder.get(order.id);
          const invoiced = num(invoice?.invoiced);
          const paid = num(invoice?.paid);
          const matchStatus = classify(ordered, received, invoiced);

          return {
            orderId: order.id,
            orderNumber: order.orderNumber,
            supplierName: order.supplierName ?? "",
            orderStatus: order.status,
            issueDate: order.issueDate,
            currency: order.currency,
            orderedValue: ordered,
            receivedValue: received,
            invoicedValue: invoiced,
            paidValue: paid,
            invoiceCount: Number(invoice?.invoiceCount ?? 0),
            // Positive means the supplier billed more than arrived.
            variance: Math.round((invoiced - received) * 100) / 100,
            matchStatus,
          };
        });
      });

      const filtered = status
        ? rows.filter((row) => row.matchStatus === status)
        : rows;

      const summary = {
        orders: filtered.length,
        matched: filtered.filter((r) => r.matchStatus === "matched").length,
        awaitingReceipt: filtered.filter(
          (r) => r.matchStatus === "awaiting_receipt",
        ).length,
        awaitingInvoice: filtered.filter(
          (r) => r.matchStatus === "awaiting_invoice",
        ).length,
        variances: filtered.filter(
          (r) =>
            r.matchStatus === "variance" || r.matchStatus === "over_invoiced",
        ).length,
        varianceValue:
          Math.round(
            filtered
              .filter(
                (r) =>
                  r.matchStatus === "variance" ||
                  r.matchStatus === "over_invoiced",
              )
              .reduce((acc, r) => acc + r.variance, 0) * 100,
          ) / 100,
      };

      res.json({ success: true, data: filtered, summary });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
