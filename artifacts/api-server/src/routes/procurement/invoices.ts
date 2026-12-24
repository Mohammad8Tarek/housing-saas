/**
 * Procurement — supplier invoices and payments.
 *
 * The invoice closes the loop: it may only be recorded against an order that has
 * been received, and only for the value that has actually arrived (pro-rated tax
 * included). Payments are separate rows, so an invoice can be part paid, and the
 * balance is always computed from what was recorded rather than typed in.
 *
 * Every invoice and payment posts to the ledger, and voiding an invoice takes it
 * out again. The link invoice -> order -> request -> cost centre is kept.
 */
import { BOOKS_CURRENCY } from "../../lib/books-currency.js";
import { currencyOf } from "../../lib/exchange.js";
import { readControls } from "../../lib/controls.js";
import { Refusal } from "../../lib/refusal.js";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  supplierInvoicesTable,
  goodsReceiptsTable,
  stockMovesTable,
  supplierInvoicePaymentsTable,
  purchaseOrdersTable,
  purchaseOrderItemsTable,
  purchaseRequestsTable,
  costCentersTable,
  suppliersTable,
  glAccountsTable,
} from "@workspace/db";
import {
  and,
  count,
  desc,
  eq,
  ilike,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  CreateSupplierInvoiceBody,
  CreateSupplierInvoicePaymentBody,
  ListProcurementQuery,
  VoidSupplierInvoiceBody,
} from "../../validation/schemas.js";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import {
  actorOf,
  inactiveSupplierRefusal,
  money,
  num,
  today,
} from "./shared.js";
import {
  closedPeriodRefusal,
  entriesForSource,
  postToLedger,
  reverseSource,
} from "../../lib/ledger.js";
import {
  GOODS_RECEIVED_ACCOUNT,
  splitInvoiceNet,
  supplierInvoicePosting,
  supplierPaymentPosting,
} from "../../lib/ledger-postings.js";
import { invoiceCap } from "../../lib/procurement-match.js";
import { toCsv, type CsvColumn } from "../../lib/csv.js";

const router: Router = Router();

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

// ─── List invoices ────────────────────────────────────────────────────────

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
          conditions.push(eq(supplierInvoicesTable.status, status));
        if (search) {
          const term = `%${search}%`;
          conditions.push(
            or(
              ilike(supplierInvoicesTable.invoiceNumber, term),
              ilike(suppliersTable.name, term),
              ilike(suppliersTable.nameAr, term),
            ) as SQL,
          );
        }
        const whereClause = conditions.length ? and(...conditions) : undefined;

        const [countRow] = await tenantDb
          .select({ val: count() })
          .from(supplierInvoicesTable)
          .leftJoin(
            suppliersTable,
            eq(supplierInvoicesTable.supplierId, suppliersTable.id),
          )
          .where(whereClause);

        const rows = await tenantDb
          .select({
            id: supplierInvoicesTable.id,
            invoiceNumber: supplierInvoicesTable.invoiceNumber,
            supplierId: supplierInvoicesTable.supplierId,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            orderId: supplierInvoicesTable.orderId,
            orderNumber: purchaseOrdersTable.orderNumber,
            invoiceDate: supplierInvoicesTable.invoiceDate,
            dueDate: supplierInvoicesTable.dueDate,
            currency: supplierInvoicesTable.currency,
            subtotal: supplierInvoicesTable.subtotal,
            taxAmount: supplierInvoicesTable.taxAmount,
            totalAmount: supplierInvoicesTable.totalAmount,
            paidAmount: supplierInvoicesTable.paidAmount,
            status: supplierInvoicesTable.status,
            costCenterId: supplierInvoicesTable.costCenterId,
            costCenterName: costCentersTable.nameAr,
            department: supplierInvoicesTable.department,
            createdAt: supplierInvoicesTable.createdAt,
          })
          .from(supplierInvoicesTable)
          .leftJoin(
            suppliersTable,
            eq(supplierInvoicesTable.supplierId, suppliersTable.id),
          )
          .leftJoin(
            purchaseOrdersTable,
            eq(supplierInvoicesTable.orderId, purchaseOrdersTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(supplierInvoicesTable.costCenterId, costCentersTable.id),
          )
          .where(whereClause)
          .orderBy(desc(supplierInvoicesTable.id))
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

// ─── Export ───────────────────────────────────────────────────────────────

type InvoiceExportRow = {
  invoiceNumber: string;
  supplier: string;
  orderNumber: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balance: string;
  costCenter: string;
  department: string;
  status: string;
};

const INVOICE_STATUS_TO_AR: Record<string, string> = {
  recorded: "مسجلة",
  partially_paid: "مدفوعة جزئياً",
  paid: "مدفوعة",
  void: "ملغاة",
};

const INVOICE_COLUMNS: CsvColumn<InvoiceExportRow>[] = [
  {
    key: "invoiceNumber",
    headerAr: "رقم الفاتورة",
    headerEn: "Invoice number",
    value: (r) => r.invoiceNumber,
  },
  {
    key: "supplier",
    headerAr: "المورد",
    headerEn: "Supplier",
    value: (r) => r.supplier,
  },
  {
    key: "orderNumber",
    headerAr: "أمر الشراء",
    headerEn: "Purchase order",
    value: (r) => r.orderNumber,
  },
  {
    key: "invoiceDate",
    headerAr: "تاريخ الفاتورة",
    headerEn: "Invoice date",
    value: (r) => r.invoiceDate,
  },
  {
    key: "dueDate",
    headerAr: "تاريخ الاستحقاق",
    headerEn: "Due date",
    value: (r) => r.dueDate,
  },
  {
    key: "currency",
    headerAr: "العملة",
    headerEn: "Currency",
    value: (r) => r.currency,
  },
  {
    key: "subtotal",
    headerAr: "قبل الضريبة",
    headerEn: "Subtotal",
    value: (r) => r.subtotal,
  },
  {
    key: "taxAmount",
    headerAr: "الضريبة",
    headerEn: "Tax",
    value: (r) => r.taxAmount,
  },
  {
    key: "totalAmount",
    headerAr: "الإجمالي",
    headerEn: "Total",
    value: (r) => r.totalAmount,
  },
  {
    key: "paidAmount",
    headerAr: "المدفوع",
    headerEn: "Paid",
    value: (r) => r.paidAmount,
  },
  {
    key: "balance",
    headerAr: "المتبقي",
    headerEn: "Balance",
    value: (r) => r.balance,
  },
  {
    key: "costCenter",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenter,
  },
  {
    key: "department",
    headerAr: "القسم",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
];

/**
 * The payables sheet: every supplier invoice with what has been paid against it
 * and what is still owed. The balance is computed here, not read from the row,
 * so the file always adds up even after a partial payment.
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
            invoiceNumber: supplierInvoicesTable.invoiceNumber,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            orderNumber: purchaseOrdersTable.orderNumber,
            invoiceDate: supplierInvoicesTable.invoiceDate,
            dueDate: supplierInvoicesTable.dueDate,
            currency: supplierInvoicesTable.currency,
            subtotal: supplierInvoicesTable.subtotal,
            taxAmount: supplierInvoicesTable.taxAmount,
            totalAmount: supplierInvoicesTable.totalAmount,
            paidAmount: supplierInvoicesTable.paidAmount,
            costCenterName: costCentersTable.nameAr,
            department: supplierInvoicesTable.department,
            status: supplierInvoicesTable.status,
          })
          .from(supplierInvoicesTable)
          .leftJoin(
            suppliersTable,
            eq(supplierInvoicesTable.supplierId, suppliersTable.id),
          )
          .leftJoin(
            purchaseOrdersTable,
            eq(supplierInvoicesTable.orderId, purchaseOrdersTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(supplierInvoicesTable.costCenterId, costCentersTable.id),
          )
          .where(
            status === "all"
              ? undefined
              : eq(supplierInvoicesTable.status, status),
          )
          .orderBy(supplierInvoicesTable.invoiceDate);
      });

      const body = toCsv(
        rows.map((r) => ({
          invoiceNumber: r.invoiceNumber,
          supplier: r.supplierNameAr || r.supplierName || "",
          orderNumber: r.orderNumber ?? "",
          invoiceDate: r.invoiceDate,
          dueDate: r.dueDate,
          currency: r.currency,
          subtotal: r.subtotal,
          taxAmount: r.taxAmount,
          totalAmount: r.totalAmount,
          paidAmount: r.paidAmount,
          balance: (Number(r.totalAmount) - Number(r.paidAmount)).toFixed(2),
          costCenter: r.costCenterName ?? "",
          department: r.department ?? "",
          status: INVOICE_STATUS_TO_AR[r.status] ?? r.status,
        })),
        INVOICE_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `supplier-invoices-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

// ─── One invoice ──────────────────────────────────────────────────────────

/**
 * One supplier invoice, on a page of its own: the header, the order it was
 * recorded against, every payment taken against it, and the journal entries it
 * produced. The accounting screen links here, so a figure in the books can be
 * followed back to the bill behind it without hunting through the list.
 *
 * The ledger rows are read by (sourceType, sourceId), which is how the posting
 * wrote them, so the page shows exactly what reached the books - including an
 * empty list when the posting was refused.
 */
router.get(
  "/:id",
  requirePermission("procurement", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [invoice] = await tenantDb
          .select({
            id: supplierInvoicesTable.id,
            invoiceNumber: supplierInvoicesTable.invoiceNumber,
            supplierId: supplierInvoicesTable.supplierId,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            orderId: supplierInvoicesTable.orderId,
            orderNumber: purchaseOrdersTable.orderNumber,
            invoiceDate: supplierInvoicesTable.invoiceDate,
            dueDate: supplierInvoicesTable.dueDate,
            currency: supplierInvoicesTable.currency,
            subtotal: supplierInvoicesTable.subtotal,
            taxAmount: supplierInvoicesTable.taxAmount,
            totalAmount: supplierInvoicesTable.totalAmount,
            paidAmount: supplierInvoicesTable.paidAmount,
            status: supplierInvoicesTable.status,
            expenseAccountCode: supplierInvoicesTable.expenseAccountCode,
            costCenterId: supplierInvoicesTable.costCenterId,
            costCenterName: costCentersTable.nameAr,
            department: supplierInvoicesTable.department,
            notes: supplierInvoicesTable.notes,
            createdByName: supplierInvoicesTable.createdByName,
            createdAt: supplierInvoicesTable.createdAt,
          })
          .from(supplierInvoicesTable)
          .leftJoin(
            suppliersTable,
            eq(supplierInvoicesTable.supplierId, suppliersTable.id),
          )
          .leftJoin(
            purchaseOrdersTable,
            eq(supplierInvoicesTable.orderId, purchaseOrdersTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(supplierInvoicesTable.costCenterId, costCentersTable.id),
          )
          .where(eq(supplierInvoicesTable.id, id));

        if (!invoice) return null;

        const payments = await tenantDb
          .select({
            id: supplierInvoicePaymentsTable.id,
            amount: supplierInvoicePaymentsTable.amount,
            method: supplierInvoicePaymentsTable.method,
            reference: supplierInvoicePaymentsTable.reference,
            paidAt: supplierInvoicePaymentsTable.paidAt,
            notes: supplierInvoicePaymentsTable.notes,
            paidByName: supplierInvoicePaymentsTable.paidByName,
          })
          .from(supplierInvoicePaymentsTable)
          .where(eq(supplierInvoicePaymentsTable.invoiceId, id))
          .orderBy(supplierInvoicePaymentsTable.paidAt);

        // What this invoice actually put in the books, from the one place that
        // reads it, so the page and the accounting screen never disagree.
        const ledger = await entriesForSource(tenantDb, "procurement", id);

        return {
          invoice: {
            ...invoice,
            balance: (
              Number(invoice.totalAmount) - Number(invoice.paidAmount)
            ).toFixed(2),
          },
          payments,
          ledger,
        };
      });

      if (!result) {
        res.status(404).json({ success: false, message: "Invoice not found" });
        return;
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Record an invoice ────────────────────────────────────────────────────

type Allocation = { accountCode: string; amount: number; worth?: number };

/**
 * The one place a supplier invoice is written: the row, and the ledger entries
 * that make it a cost the hotel owes. The route below and the CSV import both
 * come through here, so an invoice can never exist without its posting.
 */
export async function recordSupplierInvoice(
  tenantDb: any,
  input: {
    invoiceNumber: string;
    supplierId: number;
    supplierCurrency: string;
    orderId: number | null;
    orderCurrency?: string | null;
    invoiceDate: string;
    dueDate: string;
    currency?: string;
    subtotal: number;
    taxAmount: number;
    total: number;
    notes: string;
    expenseAccountCode: string;
    allocations?: Allocation[];
    costCenterId?: number | null;
    costCenterName?: string;
    department?: string;
    actor: { userId: number | null; name: string };
  },
): Promise<{ invoice: any; ledger: any }> {
  const [invoice] = await tenantDb
    .insert(supplierInvoicesTable)
    .values({
      invoiceNumber: input.invoiceNumber.trim(),
      expenseAccountCode: input.expenseAccountCode,
      allocations: input.allocations ?? [],
      supplierId: input.supplierId,
      orderId: input.orderId,
      costCenterId: input.costCenterId ?? null,
      department: input.department ?? "",
      invoiceDate: input.invoiceDate || today(),
      dueDate: input.dueDate ?? "",
      currency: input.currency ?? input.orderCurrency ?? input.supplierCurrency,
      subtotal: money(input.subtotal),
      taxAmount: money(input.taxAmount),
      totalAmount: money(input.total),
      paidAmount: money(0),
      status: "recorded",
      notes: input.notes ?? "",
      createdByUserId: input.actor.userId,
      createdByName: input.actor.name,
    })
    .returning();

  const ledger = await postToLedger(
    tenantDb,
    supplierInvoicePosting({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      entryDate: String(input.invoiceDate || today()),
      expenseAccountCode: input.expenseAccountCode,
      allocations: input.allocations,
      subtotal: input.subtotal,
      taxAmount: input.taxAmount,
      total: input.total,
      currency: invoice.currency,
      costCenter: input.costCenterName ?? "",
      department: input.department ?? "",
    }),
  );

  return { invoice, ledger };
}

/**
 * The account a purchase may land in: one the chart has, that takes entries and
 * is still in use. A hotel that has not loaded a chart yet keeps recording
 * bills; there is nothing to check the code against, and the posting says so.
 */
export async function expenseAccountProblem(
  tenantDb: any,
  code: string,
): Promise<{ message: string; messageAr: string } | null> {
  const accounts = await tenantDb
    .select({
      code: glAccountsTable.code,
      isPostable: glAccountsTable.isPostable,
      isActive: glAccountsTable.isActive,
    })
    .from(glAccountsTable);
  if (accounts.length === 0) return null;
  const account = accounts.find((row: { code: string }) => row.code === code);
  if (account?.isPostable && account.isActive !== false) return null;
  return {
    message: `${code} is not an active account that takes entries; choose another expense account`,
    messageAr: `${code} ليس حساباً نشطاً يقبل القيود؛ اختر حساب مصروف آخر`,
  };
}

router.post(
  "/",
  requirePermission("procurement", "record_invoice"),
  validate({ body: CreateSupplierInvoiceBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, any>;
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        let supplierId = Number(body.supplierId ?? 0);
        let order: typeof purchaseOrdersTable.$inferSelect | undefined;

        if (body.orderId) {
          const [found] = await tenantDb
            .select()
            .from(purchaseOrdersTable)
            .where(eq(purchaseOrdersTable.id, Number(body.orderId)))
            // two bills against one order are measured one after the other
            .for("update");
          if (!found) return { error: "no_order" as const };
          order = found;
          supplierId = found.supplierId;

          if (
            found.status !== "partially_received" &&
            found.status !== "received"
          ) {
            return { error: "not_received" as const };
          }
        }

        const [supplier] = await tenantDb
          .select()
          .from(suppliersTable)
          .where(eq(suppliersTable.id, supplierId))
          .for("update");
        if (!supplier) return { error: "no_supplier" as const };
        if (supplier.status !== "active")
          return {
            error: "supplier_inactive" as const,
            refusal: inactiveSupplierRefusal(supplier),
          };

        // The same bill twice is the hotel paying twice. A voided one does not
        // count: voiding is how a wrong bill is recorded again.
        const invoiceNumber = String(body.invoiceNumber).trim();
        const [duplicate] = await tenantDb
          .select({ id: supplierInvoicesTable.id })
          .from(supplierInvoicesTable)
          .where(
            and(
              eq(supplierInvoicesTable.supplierId, supplierId),
              ne(supplierInvoicesTable.status, "void"),
              sql`lower(trim(${supplierInvoicesTable.invoiceNumber})) = ${invoiceNumber.toLowerCase()}`,
            ),
          )
          .limit(1);
        if (duplicate)
          return {
            error: "duplicate" as const,
            refusal: {
              message: `Invoice ${invoiceNumber} is already recorded for this supplier`,
              messageAr: `الفاتورة ${invoiceNumber} مسجلة من قبل لنفس المورد`,
            },
          };

        const subtotal = num(body.subtotal);
        const taxAmount = num(body.taxAmount ?? 0);
        const total = Math.round((subtotal + taxAmount) * 100) / 100;

        if (total <= 0) return { error: "bad_total" as const };

        let allocations: Allocation[] = [];
        if (order) {
          const items = await tenantDb
            .select()
            .from(purchaseOrderItemsTable)
            .where(eq(purchaseOrderItemsTable.orderId, order.id));
          const receivedValue = items.reduce(
            (acc, item) =>
              acc + num(item.receivedQuantity) * num(item.unitPrice),
            0,
          );
          const existing = await tenantDb
            .select({
              subtotal: supplierInvoicesTable.subtotal,
              allocations: supplierInvoicesTable.allocations,
            })
            .from(supplierInvoicesTable)
            .where(
              and(
                eq(supplierInvoicesTable.orderId, order.id),
                ne(supplierInvoicesTable.status, "void"),
              ),
            );
          const invoicedNetSoFar = existing.reduce(
            (acc, row) => acc + num(row.subtotal),
            0,
          );

          // The check is net against net: the value received on the order
          // against what has already been invoiced on it. Tax the supplier
          // charged is not part of that comparison, because an order raised
          // without VAT still gets an invoice that carries it, and rejecting
          // that invoice only because the order had no tax line would stop the
          // hotel recording a bill it genuinely owes.
          const cap = invoiceCap(subtotal, receivedValue, invoicedNetSoFar);
          if (cap.over) {
            return { error: "over_invoice" as const, allowed: cap.allowed };
          }

          // What the store took in on this order, less what earlier bills on it
          // already cleared. Goods received before stock reached the books were
          // expensed then, and their bill still is.
          const [taken] = await tenantDb
            .select({
              // in the order's currency, like the bill, and in the books'
              value:
                sql<number>`coalesce(round(sum(${stockMovesTable.value} / coalesce(${goodsReceiptsTable.exchangeRate}, 1)), 2), 0)`.mapWith(
                  Number,
                ),
              worth:
                sql<number>`coalesce(sum(${stockMovesTable.value}), 0)`.mapWith(
                  Number,
                ),
            })
            .from(stockMovesTable)
            .innerJoin(
              goodsReceiptsTable,
              and(
                eq(stockMovesTable.referenceType, "goods_receipt"),
                eq(stockMovesTable.referenceId, goodsReceiptsTable.id),
              ),
            )
            .where(
              and(
                eq(goodsReceiptsTable.orderId, order.id),
                eq(stockMovesTable.beforeLedger, false),
              ),
            );
          const clearedParts = existing
            .flatMap((row) => row.allocations ?? [])
            .filter((part) => part.accountCode === GOODS_RECEIVED_ACCOUNT);
          const cleared = clearedParts.reduce(
            (sum, part) => sum + num(part.amount),
            0,
          );
          const stockUninvoiced = Math.max(0, num(taken?.value) - cleared);
          allocations = splitInvoiceNet({
            subtotal,
            uninvoiced: cap.allowed,
            stockUninvoiced,
            lines: items
              .filter((item) => !stockUninvoiced || !item.storeItemId)
              .map((item) => ({
                account: String(item.expenseAccountCode ?? "").trim(),
                value: num(item.lineTotal),
              })),
            chosenAccount: String(body.expenseAccountCode ?? "").trim(),
          });
          // Goods bought abroad came in at the rate of the day they arrived,
          // and the bill clears them at that, whatever the rate is today.
          if (
            currencyOf(order.currency) !== BOOKS_CURRENCY &&
            stockUninvoiced > 0
          ) {
            const worth =
              num(taken?.worth) -
              clearedParts.reduce(
                (sum, part) => sum + num(part.worth ?? part.amount),
                0,
              );
            allocations = allocations.map((part) =>
              part.accountCode === GOODS_RECEIVED_ACCOUNT
                ? {
                    ...part,
                    worth: num(money((part.amount * worth) / stockUninvoiced)),
                  }
                : part,
            );
          }
        }

        // The account the purchase lands in is decided once, here, and kept on
        // the invoice: a posting refused by a closed month must still know
        // where the bill was meant to go, or it can never be posted at all.
        const expenseAccountCode =
          allocations[0]?.accountCode ||
          String(body.expenseAccountCode || "5010");
        for (const code of new Set([
          expenseAccountCode,
          ...allocations.map((part) => part.accountCode),
        ])) {
          const badAccount = await expenseAccountProblem(tenantDb, code);
          if (badAccount)
            return { error: "bad_account" as const, refusal: badAccount };
        }

        // The cost centre and department the purchase was made for: taken from
        // the caller when given, otherwise inherited from the order, and from
        // the request the order came from.
        const costCenterId =
          Number(body.costCenterId ?? order?.costCenterId ?? 0) || null;
        let department = String(body.department ?? "");
        if (!department && order?.requestId) {
          const [request] = await tenantDb
            .select({ department: purchaseRequestsTable.department })
            .from(purchaseRequestsTable)
            .where(eq(purchaseRequestsTable.id, order.requestId));
          department = request?.department ?? "";
        }
        let costCenterName = "";
        if (costCenterId) {
          const [cc] = await tenantDb
            .select({
              nameAr: costCentersTable.nameAr,
              name: costCentersTable.name,
            })
            .from(costCentersTable)
            .where(eq(costCentersTable.id, costCenterId));
          costCenterName = cc?.nameAr || cc?.name || "";
        }

        const written = await recordSupplierInvoice(tenantDb, {
          invoiceNumber,
          supplierId,
          supplierCurrency: supplier.currency,
          orderId: order ? order.id : null,
          orderCurrency: order?.currency ?? null,
          invoiceDate: String(body.invoiceDate || today()),
          dueDate: body.dueDate ?? "",
          // a bill on an order is in the order's currency
          currency: order ? undefined : body.currency,
          subtotal,
          taxAmount,
          total,
          notes: body.notes ?? "",
          expenseAccountCode,
          allocations,
          costCenterId,
          costCenterName,
          department,
          actor,
        });
        const { invoice, ledger } = written;
        return { invoice, ledger };
      });

      if ("error" in result) {
        const map = {
          no_order: [404, "Purchase order not found"],
          not_received: [
            409,
            "Record the goods receipt before the supplier invoice",
          ],
          no_supplier: [400, "Choose a supplier"],
          supplier_inactive: [409, "That supplier is retired"],
          duplicate: [409, "This invoice is already recorded"],
          bad_account: [400, "Choose another expense account"],
          bad_total: [400, "The invoice total must be greater than zero"],
          over_invoice: [
            409,
            "The invoice is more than the value received on this order",
          ],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        const refusal =
          "refusal" in result ? (result as any).refusal : undefined;
        res.status(status).json({
          success: false,
          message: refusal?.message ?? message,
          ...(refusal ? { messageAr: refusal.messageAr } : {}),
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Recorded supplier invoice ${result.invoice.invoiceNumber}`,
        module: "procurement",
        entityType: "supplier_invoice",
        entityId: result.invoice.id,
        ...postingRefusalFields(result.ledger),
      });

      res
        .status(201)
        .json({ success: true, data: result.invoice, ledger: result.ledger });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Record a payment against an invoice ──────────────────────────────────

router.post(
  "/:id/payments",
  requirePermission("procurement", "pay"),
  validate({ params: IdParams, body: CreateSupplierInvoicePaymentBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, any>;
      const actor = actorOf(req);
      const amount = num(body.amount);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [invoice] = await tenantDb
          .select()
          .from(supplierInvoicesTable)
          .where(eq(supplierInvoicesTable.id, id))
          .for("update");
        if (!invoice) return { error: "not_found" as const };
        if (invoice.status === "void") return { error: "bad_status" as const };
        if (amount <= 0) return { error: "bad_amount" as const };
        if (
          invoice.createdByUserId &&
          invoice.createdByUserId === actor.userId &&
          (await readControls(tenantDb)).separateInvoicePayment
        )
          throw new Refusal(
            403,
            "you recorded this invoice, so someone else has to pay it",
            "الفاتورة دي متسجلة باسمك، فلازم شخص تاني يدفعها",
          );

        const paid = num(invoice.paidAmount);
        const total = num(invoice.totalAmount);
        if (paid + amount - total > 0.01)
          return { error: "over_payment" as const };

        const [payment] = await tenantDb
          .insert(supplierInvoicePaymentsTable)
          .values({
            invoiceId: id,
            amount: money(amount),
            method: body.method ?? "bank_transfer",
            reference: body.reference ?? "",
            notes: body.notes ?? "",
            paidByUserId: actor.userId,
            paidByName: actor.name,
          })
          .returning();

        const newPaid = Math.round((paid + amount) * 100) / 100;
        const [updated] = await tenantDb
          .update(supplierInvoicesTable)
          .set({
            paidAmount: money(newPaid),
            status:
              newPaid + 0.01 >= total
                ? "paid"
                : newPaid > 0
                  ? "partially_paid"
                  : "recorded",
            updatedAt: new Date(),
          })
          .where(eq(supplierInvoicesTable.id, id))
          .returning();

        // Paying the supplier settles the payable: cash if it was paid from the
        // drawer, the bank otherwise.
        let paymentCostCenter = "";
        if (invoice.costCenterId) {
          const [cc] = await tenantDb
            .select({
              nameAr: costCentersTable.nameAr,
              name: costCentersTable.name,
            })
            .from(costCentersTable)
            .where(eq(costCentersTable.id, invoice.costCenterId));
          paymentCostCenter = cc?.nameAr || cc?.name || "";
        }

        const ledger = await postToLedger(
          tenantDb,
          supplierPaymentPosting({
            invoiceId: updated.id,
            invoiceNumber: updated.invoiceNumber,
            entryDate: today(),
            method: String(body.method ?? "bank_transfer"),
            amount,
            currency: updated.currency,
            costCenter: paymentCostCenter,
            department: invoice.department ?? "",
          }),
        );

        return { payment, invoice: updated, ledger };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Invoice not found"],
          bad_status: [409, "A void invoice cannot be paid"],
          bad_amount: [400, "The payment amount must be greater than zero"],
          over_payment: [409, "The payment is more than the invoice balance"],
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
        action: `Recorded payment ${money(amount)} on invoice ${result.invoice.invoiceNumber}`,
        module: "procurement",
        entityType: "supplier_invoice",
        entityId: id,
        ...postingRefusalFields(result.ledger),
      });

      res
        .status(201)
        .json({ success: true, data: result, ledger: result.ledger });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Void an invoice ──────────────────────────────────────────────────────

/**
 * A bill recorded by mistake is voided, never deleted: it stays on the list and
 * its entry is reversed. One that has been paid cannot be, because the money
 * has left and the supplier still holds it.
 */
router.post(
  "/:id/void",
  requirePermission("procurement", "void_invoice"),
  validate({ params: IdParams, body: VoidSupplierInvoiceBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const reason = String((req.body as Record<string, any>).reason);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [invoice] = await tenantDb
          .select()
          .from(supplierInvoicesTable)
          .where(eq(supplierInvoicesTable.id, id))
          .for("update");
        if (!invoice) return { error: "not_found" as const };
        if (invoice.status === "void") return { error: "already" as const };
        if (num(invoice.paidAmount) > 0) return { error: "paid" as const };

        const reversal = await reverseSource(
          tenantDb,
          { type: "procurement", id },
          { by: actor.name },
        );
        if ("closed" in reversal)
          return {
            error: "closed" as const,
            refusal: closedPeriodRefusal(reversal.closed),
          };

        const [updated] = await tenantDb
          .update(supplierInvoicesTable)
          .set({
            status: "void",
            notes: [invoice.notes, `Void: ${reason}`]
              .filter(Boolean)
              .join("\n"),
            updatedAt: new Date(),
          })
          .where(eq(supplierInvoicesTable.id, id))
          .returning();
        return { invoice: updated, reversedBy: reversal.entryNos };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Invoice not found", "الفاتورة غير موجودة"],
          already: [
            409,
            "This invoice is already void",
            "الفاتورة ملغاة بالفعل",
          ],
          paid: [
            409,
            "This invoice has payments against it and cannot be voided",
            "على الفاتورة مدفوعات، فلا يمكن إلغاؤها",
          ],
          closed: [409, "", ""],
        } as const;
        const [status, message, messageAr] =
          map[result.error as keyof typeof map];
        const refusal =
          "refusal" in result ? (result as any).refusal : undefined;
        res
          .status(status)
          .json({ success: false, ...(refusal ?? { message, messageAr }) });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Voided supplier invoice ${result.invoice.invoiceNumber}`,
        module: "procurement",
        entityType: "supplier_invoice",
        entityId: id,
        severity: "warning",
        details: `reason: ${reason}`,
      });

      res.json({
        success: true,
        data: result.invoice,
        reversedBy: result.reversedBy,
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
