/**
 * Procurement — purchase orders and goods receipts.
 *
 * An order is issued to a supplier, then received against in one or more
 * receipts. Receiving is what moves the numbers: each receipt raises the line's
 * `received_quantity`, the order's `received_amount` and the order's status
 * (issued -> partially_received -> received). Invoices may only be recorded
 * against value that has actually been received.
 */
import { BOOKS_CURRENCY } from "../../lib/books-currency.js";
import { currencyOf, requireRate } from "../../lib/exchange.js";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  purchaseOrdersTable,
  purchaseOrderItemsTable,
  purchaseRequestsTable,
  suppliersTable,
  costCentersTable,
  goodsReceiptsTable,
  goodsReceiptItemsTable,
  supplierInvoicesTable,
  storeItemsTable,
  storeLocationsTable,
} from "@workspace/db";
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  type SQL,
} from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  logRefusedMoves,
  postStockMove,
  type StockMoveResult,
} from "../inventory/shared.js";
import { toCsv } from "../../lib/csv.js";
import {
  CancelPurchaseOrderBody,
  CreateGoodsReceiptBody,
  ListProcurementQuery,
} from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf, documentNumber, money, num, today } from "./shared.js";

const router: Router = Router();

// ─── Export ───────────────────────────────────────────────────────────────

const ORDER_STATUS_TO_AR: Record<string, string> = {
  draft: "مسودة",
  issued: "صادر",
  partially_received: "مستلم جزئياً",
  received: "مستلم",
  cancelled: "ملغى",
};

/**
 * The order book: every purchase order with its supplier, the request it came
 * from, what was ordered, what has actually been received and where it stands.
 */
router.get(
  "/export.csv",
  requirePermission("procurement", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            orderNumber: purchaseOrdersTable.orderNumber,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            requestNumber: purchaseRequestsTable.requestNumber,
            costCenterName: costCentersTable.nameAr,
            issueDate: purchaseOrdersTable.issueDate,
            expectedDate: purchaseOrdersTable.expectedDate,
            currency: purchaseOrdersTable.currency,
            subtotal: purchaseOrdersTable.subtotal,
            taxAmount: purchaseOrdersTable.taxAmount,
            totalAmount: purchaseOrdersTable.totalAmount,
            receivedAmount: purchaseOrdersTable.receivedAmount,
            status: purchaseOrdersTable.status,
            createdByName: purchaseOrdersTable.createdByName,
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .leftJoin(
            purchaseRequestsTable,
            eq(purchaseOrdersTable.requestId, purchaseRequestsTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(purchaseOrdersTable.costCenterId, costCentersTable.id),
          )
          .where(
            status === "all"
              ? undefined
              : eq(purchaseOrdersTable.status, status),
          )
          .orderBy(purchaseOrdersTable.orderNumber);
      });

      const body = toCsv(
        rows.map((r) => ({
          orderNumber: r.orderNumber ?? "",
          supplier: r.supplierNameAr || r.supplierName || "",
          requestNumber: r.requestNumber ?? "",
          costCenter: r.costCenterName ?? "",
          issueDate: r.issueDate,
          expectedDate: r.expectedDate,
          currency: r.currency,
          subtotal: r.subtotal,
          taxAmount: r.taxAmount,
          totalAmount: r.totalAmount,
          receivedAmount: r.receivedAmount,
          status: ORDER_STATUS_TO_AR[r.status] ?? r.status,
          createdByName: r.createdByName,
        })),
        [
          {
            key: "orderNumber",
            headerAr: "رقم أمر الشراء",
            headerEn: "Order number",
            value: (r: any) => r.orderNumber,
          },
          {
            key: "supplier",
            headerAr: "المورد",
            headerEn: "Supplier",
            value: (r: any) => r.supplier,
          },
          {
            key: "requestNumber",
            headerAr: "طلب الشراء",
            headerEn: "Request",
            value: (r: any) => r.requestNumber,
          },
          {
            key: "costCenter",
            headerAr: "مركز التكلفة",
            headerEn: "Cost centre",
            value: (r: any) => r.costCenter,
          },
          {
            key: "issueDate",
            headerAr: "تاريخ الإصدار",
            headerEn: "Issue date",
            value: (r: any) => r.issueDate,
          },
          {
            key: "expectedDate",
            headerAr: "التاريخ المتوقع",
            headerEn: "Expected date",
            value: (r: any) => r.expectedDate,
          },
          {
            key: "currency",
            headerAr: "العملة",
            headerEn: "Currency",
            value: (r: any) => r.currency,
          },
          {
            key: "subtotal",
            headerAr: "قبل الضريبة",
            headerEn: "Subtotal",
            value: (r: any) => r.subtotal,
          },
          {
            key: "taxAmount",
            headerAr: "الضريبة",
            headerEn: "Tax",
            value: (r: any) => r.taxAmount,
          },
          {
            key: "totalAmount",
            headerAr: "الإجمالي",
            headerEn: "Total",
            value: (r: any) => r.totalAmount,
          },
          {
            key: "receivedAmount",
            headerAr: "المستلم",
            headerEn: "Received",
            value: (r: any) => r.receivedAmount,
          },
          {
            key: "status",
            headerAr: "الحالة",
            headerEn: "Status",
            value: (r: any) => r.status,
          },
          {
            key: "createdByName",
            headerAr: "أنشأه",
            headerEn: "Created by",
            value: (r: any) => r.createdByName,
          },
        ],
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `purchase-orders-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف الفندق مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

// ─── List orders ──────────────────────────────────────────────────────────

router.get(
  "/",
  requirePermission("procurement", "view"),
  validate({ query: ListProcurementQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
      const offset = (page - 1) * limit;
      const status = String(req.query.status ?? "").trim();
      const search = String(req.query.search ?? "").trim();

      const { data, total } = await withTenant(propertyId, async (tenantDb) => {
        const conditions: SQL[] = [];
        if (status && status !== "all")
          conditions.push(eq(purchaseOrdersTable.status, status));
        if (search) {
          const term = `%${search}%`;
          conditions.push(
            or(
              ilike(purchaseOrdersTable.orderNumber, term),
              ilike(suppliersTable.name, term),
              ilike(suppliersTable.nameAr, term),
            ) as SQL,
          );
        }
        const whereClause = conditions.length ? and(...conditions) : undefined;

        const [countRow] = await tenantDb
          .select({ val: count() })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .where(whereClause);

        const rows = await tenantDb
          .select({
            id: purchaseOrdersTable.id,
            orderNumber: purchaseOrdersTable.orderNumber,
            requestId: purchaseOrdersTable.requestId,
            requestNumber: purchaseRequestsTable.requestNumber,
            supplierId: purchaseOrdersTable.supplierId,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            costCenterId: purchaseOrdersTable.costCenterId,
            costCenterName: costCentersTable.name,
            status: purchaseOrdersTable.status,
            issueDate: purchaseOrdersTable.issueDate,
            expectedDate: purchaseOrdersTable.expectedDate,
            currency: purchaseOrdersTable.currency,
            subtotal: purchaseOrdersTable.subtotal,
            taxAmount: purchaseOrdersTable.taxAmount,
            totalAmount: purchaseOrdersTable.totalAmount,
            receivedAmount: purchaseOrdersTable.receivedAmount,
            createdByName: purchaseOrdersTable.createdByName,
            createdAt: purchaseOrdersTable.createdAt,
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .leftJoin(
            purchaseRequestsTable,
            eq(purchaseOrdersTable.requestId, purchaseRequestsTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(purchaseOrdersTable.costCenterId, costCentersTable.id),
          )
          .where(whereClause)
          .orderBy(desc(purchaseOrdersTable.id))
          .limit(limit)
          .offset(offset);

        return { data: rows, total: Number(countRow?.val ?? 0) };
      });

      res.json({
        success: true,
        data,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── One order: header, lines, receipts, invoices ─────────────────────────

router.get(
  "/:id",
  requirePermission("procurement", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const payload = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select({
            order: purchaseOrdersTable,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            requestNumber: purchaseRequestsTable.requestNumber,
            costCenterName: costCentersTable.name,
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .leftJoin(
            purchaseRequestsTable,
            eq(purchaseOrdersTable.requestId, purchaseRequestsTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(purchaseOrdersTable.costCenterId, costCentersTable.id),
          )
          .where(eq(purchaseOrdersTable.id, id));
        if (!header) return null;

        const items = await tenantDb
          .select()
          .from(purchaseOrderItemsTable)
          .where(eq(purchaseOrderItemsTable.orderId, id))
          .orderBy(purchaseOrderItemsTable.sortOrder);

        const receipts = await tenantDb
          .select()
          .from(goodsReceiptsTable)
          .where(eq(goodsReceiptsTable.orderId, id))
          .orderBy(desc(goodsReceiptsTable.id));

        const receiptIds = receipts.map((r) => r.id);
        const receiptLines = receiptIds.length
          ? await tenantDb
              .select()
              .from(goodsReceiptItemsTable)
              .where(inArray(goodsReceiptItemsTable.receiptId, receiptIds))
          : [];

        const invoices = await tenantDb
          .select()
          .from(supplierInvoicesTable)
          .where(eq(supplierInvoicesTable.orderId, id))
          .orderBy(desc(supplierInvoicesTable.id));

        return {
          ...header.order,
          supplierName: header.supplierName,
          supplierNameAr: header.supplierNameAr,
          requestNumber: header.requestNumber,
          costCenterName: header.costCenterName,
          items,
          receipts: receipts.map((receipt) => ({
            ...receipt,
            items: receiptLines.filter((l) => l.receiptId === receipt.id),
          })),
          // The balance is computed from what was recorded, never read from the
          // stored column: that column is stale on older invoices (INV-SB-002 in
          // Sandbox carries balance 0.00 while 456.00 is owed), and an order page
          // showing 0.00 owed against a live bill is worse than showing nothing.
          invoices: invoices.map((invoice) => ({
            ...invoice,
            balance: (
              Number(invoice.totalAmount) - Number(invoice.paidAmount)
            ).toFixed(2),
          })),
        };
      });

      if (!payload) {
        res
          .status(404)
          .json({ success: false, message: "Purchase order not found" });
        return;
      }
      res.json({ success: true, data: payload });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Issue ────────────────────────────────────────────────────────────────

router.post(
  "/:id/issue",
  requirePermission("procurement", "issue"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [order] = await tenantDb
          .select()
          .from(purchaseOrdersTable)
          .where(eq(purchaseOrdersTable.id, id));
        if (!order) return { error: "not_found" as const };
        if (order.status !== "draft") return { error: "bad_status" as const };

        const [updated] = await tenantDb
          .update(purchaseOrdersTable)
          .set({
            status: "issued",
            issueDate: today(),
            issuedAt: new Date(),
            issuedByUserId: actor.userId,
            issuedByName: actor.name,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrdersTable.id, id))
          .returning();
        return { order: updated };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase order not found"],
          bad_status: [409, "Only a draft order can be issued"],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Issued purchase order ${result.order.orderNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_order",
        entityId: id,
      });

      res.json({ success: true, data: result.order });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Cancel ───────────────────────────────────────────────────────────────

router.post(
  "/:id/cancel",
  requirePermission("procurement", "issue"),
  validate({ params: IdParams, body: CancelPurchaseOrderBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);
      const reason = String((req.body as any)?.reason ?? "").trim();

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [order] = await tenantDb
          .select()
          .from(purchaseOrdersTable)
          .where(eq(purchaseOrdersTable.id, id));
        if (!order) return { error: "not_found" as const };
        if (order.status !== "draft" && order.status !== "issued")
          return { error: "bad_status" as const };

        const [updated] = await tenantDb
          .update(purchaseOrdersTable)
          .set({
            status: "cancelled",
            cancelledAt: new Date(),
            cancelledByUserId: actor.userId,
            cancelledByName: actor.name,
            cancelReason: reason,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrdersTable.id, id))
          .returning();
        return { order: updated };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase order not found"],
          bad_status: [409, "Only a draft or issued order can be cancelled"],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Cancelled purchase order ${result.order.orderNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_order",
        entityId: id,
      });

      res.json({ success: true, data: result.order });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Receive goods ────────────────────────────────────────────────────────

router.post(
  "/:id/receipts",
  requirePermission("procurement", "receive"),
  validate({ params: IdParams, body: CreateGoodsReceiptBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as {
        receivedDate?: string;
        notes?: string;
        items: Array<{
          orderItemId: number;
          quantityReceived: number;
          condition?: string;
          notes?: string;
        }>;
      };
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [order] = await tenantDb
          .select()
          .from(purchaseOrdersTable)
          .where(eq(purchaseOrdersTable.id, id))
          // two receipts against one order are measured one after the other
          .for("update");
        if (!order) return { error: "not_found" as const };
        if (order.status !== "issued" && order.status !== "partially_received")
          return { error: "bad_status" as const };

        const orderItems = await tenantDb
          .select()
          .from(purchaseOrderItemsTable)
          .where(eq(purchaseOrderItemsTable.orderId, id));
        const byId = new Map(orderItems.map((item) => [item.id, item]));

        for (const line of body.items) {
          const item = byId.get(Number(line.orderItemId));
          if (!item) return { error: "unknown_line" as const };
          const remaining = num(item.quantity) - num(item.receivedQuantity);
          if (num(line.quantityReceived) <= 0)
            return { error: "bad_quantity" as const };
          if (num(line.quantityReceived) - remaining > 0.0001)
            return { error: "over_receipt" as const };
        }

        // The store holds its goods in the books' currency.
        const rate = await requireRate(
          tenantDb,
          order.currency,
          body.receivedDate || today(),
        );
        const [receipt] = await tenantDb
          .insert(goodsReceiptsTable)
          .values({
            orderId: id,
            receivedDate: body.receivedDate || today(),
            exchangeRate:
              currencyOf(order.currency) === BOOKS_CURRENCY
                ? null
                : String(rate),
            notes: body.notes ?? "",
            status: "posted",
            receivedByUserId: actor.userId,
            receivedByName: actor.name,
          })
          .returning();

        const receiptNumber = documentNumber("GRN", receipt.id);
        await tenantDb
          .update(goodsReceiptsTable)
          .set({ receiptNumber })
          .where(eq(goodsReceiptsTable.id, receipt.id));

        await tenantDb.insert(goodsReceiptItemsTable).values(
          body.items.map((line) => ({
            receiptId: receipt.id,
            orderItemId: Number(line.orderItemId),
            quantityReceived: money(line.quantityReceived),
            condition: line.condition ?? "good",
            notes: line.notes ?? "",
          })),
        );

        for (const line of body.items) {
          const item = byId.get(Number(line.orderItemId))!;
          await tenantDb
            .update(purchaseOrderItemsTable)
            .set({
              receivedQuantity: money(
                num(item.receivedQuantity) + num(line.quantityReceived),
              ),
            })
            .where(eq(purchaseOrderItemsTable.id, item.id));
        }

        // Post the received lines into the hotel store's ledger.
        //
        // A receipt is where goods physically arrive, so this is the only place
        // procurement writes stock: one `receipt` move per line that is linked
        // to a store item, priced at the line's unit price, in the item's own
        // store (or the property's first active store when the item has none).
        // Lines the storekeeper did not map to an item are received onto the
        // order alone - the receipt still stands, it just does not move stock.
        const [fallbackStore] = await tenantDb
          .select()
          .from(storeLocationsTable)
          .where(eq(storeLocationsTable.status, "active"))
          .orderBy(storeLocationsTable.id)
          .limit(1);

        const receivedDate = body.receivedDate || today();
        const stock: Array<Extract<StockMoveResult, { ok: true }>> = [];
        for (const line of body.items) {
          const orderLine = byId.get(Number(line.orderItemId))!;
          const chosenItemId = Number(
            (line as { storeItemId?: number | string }).storeItemId ?? 0,
          );
          const storeItemId =
            chosenItemId || Number(orderLine.storeItemId ?? 0);
          if (!storeItemId) continue;

          const [storeItem] = await tenantDb
            .select()
            .from(storeItemsTable)
            .where(eq(storeItemsTable.id, storeItemId));
          if (!storeItem) continue;

          const locationId =
            storeItem.defaultLocationId ?? fallbackStore?.id ?? null;
          if (!locationId) continue;

          if (!orderLine.storeItemId) {
            await tenantDb
              .update(purchaseOrderItemsTable)
              .set({ storeItemId })
              .where(eq(purchaseOrderItemsTable.id, orderLine.id));
          }

          const posted = await postStockMove(tenantDb, {
            itemId: storeItem.id,
            locationId,
            kind: "receipt",
            quantity: num(line.quantityReceived),
            unitCost: num(orderLine.unitPrice) * rate,
            referenceType: "goods_receipt",
            referenceId: receipt.id,
            referenceNumber: receiptNumber,
            costCenterId: order.costCenterId ?? null,
            notes: `Received on ${order.orderNumber ?? "purchase order"}`,
            // The day on the receipt is the day the books take it.
            movedAt:
              receivedDate === today()
                ? new Date()
                : new Date(`${receivedDate}T12:00:00Z`),
            actor,
          });
          if (posted.ok) stock.push(posted);
        }

        const refreshed = await tenantDb
          .select()
          .from(purchaseOrderItemsTable)
          .where(eq(purchaseOrderItemsTable.orderId, id));

        const receivedAmount = refreshed.reduce(
          (acc, item) => acc + num(item.receivedQuantity) * num(item.unitPrice),
          0,
        );
        const fullyReceived = refreshed.every(
          (item) => num(item.receivedQuantity) + 0.0001 >= num(item.quantity),
        );

        const [updatedOrder] = await tenantDb
          .update(purchaseOrdersTable)
          .set({
            receivedAmount: money(receivedAmount),
            status: fullyReceived ? "received" : "partially_received",
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrdersTable.id, id))
          .returning();

        return {
          receipt: { ...receipt, receiptNumber },
          order: updatedOrder,
          stock,
        };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase order not found"],
          bad_status: [
            409,
            "Only an issued or partly received order can be received",
          ],
          unknown_line: [400, "One of the lines does not belong to this order"],
          bad_quantity: [
            400,
            "Every received quantity must be greater than zero",
          ],
          over_receipt: [
            409,
            "Received quantity is more than what was ordered",
          ],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Received goods ${result.receipt.receiptNumber} on order ${result.order.orderNumber ?? id}`,
        module: "procurement",
        entityType: "goods_receipt",
        entityId: result.receipt.id,
      });

      const { stock, ...data } = result;
      await logRefusedMoves(
        { req, propertyId, username: actor.name, userId: actor.userId },
        stock,
      );

      res.status(201).json({
        success: true,
        data,
        ledger: stock.find((one) => one.ledger?.posted === false)?.ledger,
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
