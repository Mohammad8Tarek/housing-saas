/**
 * Procurement · supplier invoices, import side.
 *
 * Its own router, mounted before the invoice routes.
 *
 * An invoice is not a row: recording one posts to the ledger, so the import
 * does not insert anything itself - it validates each row and hands it to
 * recordSupplierInvoice, the same function the screen's route uses. An invoice
 * can therefore never exist without its posting.
 *
 * A row is refused whole when the supplier does not exist or is retired, the
 * invoice number is missing, a date is not YYYY-MM-DD, an amount is not a
 * number, or the total is not greater than zero. An invoice that already exists
 * for that supplier and number is reported, not written twice.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  supplierInvoicesTable,
  suppliersTable,
} from "@workspace/db";
import { ne } from "drizzle-orm";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";
import { SupplierInvoicesImportBody } from "../../validation/schemas.js";
import { actorOf } from "./shared.js";
import { defaultExpenseAccount } from "../../lib/ledger-postings.js";
import { expenseAccountProblem, recordSupplierInvoice } from "./invoices.js";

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

type InvoiceRow = {
  supplier: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  subtotal: string;
  taxAmount: string;
  expenseAccountCode: string;
  department: string;
  notes: string;
};

const COLUMNS: CsvColumn<InvoiceRow>[] = [
  {
    key: "supplier",
    headerAr: "المورد",
    headerEn: "Supplier",
    value: (r) => r.supplier,
  },
  {
    key: "invoiceNumber",
    headerAr: "رقم الفاتورة",
    headerEn: "Invoice number",
    value: (r) => r.invoiceNumber,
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
    headerAr: "الصافي",
    headerEn: "Net",
    value: (r) => r.subtotal,
  },
  {
    key: "taxAmount",
    headerAr: "الضريبة",
    headerEn: "Tax",
    value: (r) => r.taxAmount,
  },
  {
    key: "expenseAccountCode",
    headerAr: "الحساب",
    headerEn: "Account",
    value: (r) => r.expenseAccountCode,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/import-template.csv",
  requirePermission("procurement", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      supplier: "",
      invoiceNumber: "INV-1001",
      invoiceDate: new Date().toISOString().slice(0, 10),
      dueDate: "",
      currency: "EGP",
      subtotal: "18500",
      taxAmount: "2590",
      expenseAccountCode: "",
      department: "",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("supplier-invoices-template.csv")
      .send(body);
  },
);

router.post(
  "/import",
  requirePermission("procurement", "record_invoice"),
  validate({ body: SupplierInvoicesImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({
          success: false,
          message: "ملف CSV مطلوب",
          messageEn: "csv is required",
        });
        return;
      }
      const dryRun = body.dryRun !== false;
      const actor = actorOf(req);

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "supplier", headerAr: "المورد" },
        { key: "invoiceNumber", headerAr: "رقم الفاتورة" },
        { key: "invoiceDate", headerAr: "تاريخ الفاتورة" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "أعمدة ناقصة في الملف",
          messageEn: "missing columns",
          data: {
            missingColumns: missing,
            issues: [
              issue(
                1,
                missing.join(", "),
                "The file is missing required columns.",
                "الملف ناقص أعمدة مطلوبة.",
              ),
            ],
          },
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const suppliers = await tenantDb
          .select({
            id: suppliersTable.id,
            name: suppliersTable.name,
            nameAr: suppliersTable.nameAr,
            code: suppliersTable.code,
            status: suppliersTable.status,
            currency: suppliersTable.currency,
          })
          .from(suppliersTable);
        const supplierByName = new Map<
          string,
          { id: number; active: boolean; currency: string }
        >();
        for (const s of suppliers) {
          const entry = {
            id: s.id,
            active: s.status === "active",
            currency: s.currency ?? "EGP",
          };
          if (s.name) supplierByName.set(String(s.name).trim(), entry);
          if (s.nameAr) supplierByName.set(String(s.nameAr).trim(), entry);
          if (s.code) supplierByName.set(String(s.code).trim(), entry);
        }
        const existing = await tenantDb
          .select({
            supplierId: supplierInvoicesTable.supplierId,
            invoiceNumber: supplierInvoicesTable.invoiceNumber,
          })
          .from(supplierInvoicesTable)
          .where(ne(supplierInvoicesTable.status, "void"));
        const existingKeys = new Set(
          existing.map(
            (i) =>
              `${i.supplierId}|${String(i.invoiceNumber ?? "")
                .trim()
                .toLowerCase()}`,
          ),
        );

        const issues: ImportIssue[] = [];
        const accountProblems = new Map<
          string,
          Awaited<ReturnType<typeof expenseAccountProblem>>
        >();
        const accepted: {
          supplierId: number;
          currency: string;
          row: InvoiceRow;
          subtotal: number;
          taxAmount: number;
          total: number;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const row: InvoiceRow = {
            supplier: (values["المورد"] ?? "").trim(),
            invoiceNumber: (values["رقم الفاتورة"] ?? "").trim(),
            invoiceDate: (values["تاريخ الفاتورة"] ?? "").trim(),
            dueDate: (values["تاريخ الاستحقاق"] ?? "").trim(),
            currency: (values["العملة"] ?? "").trim(),
            subtotal: (values["الصافي"] ?? "").trim(),
            taxAmount: (values["الضريبة"] ?? "").trim(),
            expenseAccountCode: (values["الحساب"] ?? "").trim(),
            department: (values["الإدارة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          const supplier = supplierByName.get(row.supplier);
          if (!supplier) {
            issues.push(
              issue(
                line,
                "المورد",
                "No supplier has this name.",
                "لا يوجد مورد بهذا الاسم.",
              ),
            );
            continue;
          }
          if (!supplier.active) {
            issues.push(
              issue(
                line,
                "المورد",
                "This supplier is retired; choose an active one or reactivate it.",
                "هذا المورد متوقف؛ اختر مورداً نشطاً أو أعد تفعيله.",
              ),
            );
            continue;
          }
          if (!row.invoiceNumber) {
            issues.push(
              issue(
                line,
                "رقم الفاتورة",
                "The invoice number is required.",
                "رقم الفاتورة مطلوب.",
              ),
            );
            continue;
          }
          if (!DATE_RE.test(row.invoiceDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الفاتورة",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.dueDate && !DATE_RE.test(row.dueDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الاستحقاق",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          const subtotal = Number(row.subtotal || "0");
          const taxAmount = Number(row.taxAmount || "0");
          if (!(subtotal >= 0) || !(taxAmount >= 0)) {
            issues.push(
              issue(
                line,
                "الصافي",
                "Use numbers for the net and the tax, not below zero.",
                "اكتب الصافي والضريبة كأرقام لا تقل عن صفر.",
              ),
            );
            continue;
          }
          // With no account column filled, the department decides - a blank
          // department goes to administrative expense, never food and
          // beverage, which is what made a plumbing bill look like kitchen
          // cost.
          const accountCode =
            row.expenseAccountCode || defaultExpenseAccount(row.department);
          if (!accountProblems.has(accountCode)) {
            accountProblems.set(
              accountCode,
              await expenseAccountProblem(tenantDb, accountCode),
            );
          }
          const badAccount = accountProblems.get(accountCode);
          if (badAccount) {
            issues.push(
              issue(line, "الحساب", badAccount.message, badAccount.messageAr),
            );
            continue;
          }
          const total = Math.round((subtotal + taxAmount) * 100) / 100;
          if (total <= 0) {
            issues.push(
              issue(
                line,
                "الصافي",
                "The invoice total must be greater than zero.",
                "إجمالي الفاتورة يجب أن يكون أكبر من صفر.",
              ),
            );
            continue;
          }
          const key = `${supplier.id}|${row.invoiceNumber.toLowerCase()}`;
          if (existingKeys.has(key)) {
            issues.push(
              issue(
                line,
                "رقم الفاتورة",
                "An invoice with this number already exists for this supplier.",
                "توجد فاتورة بنفس الرقم لنفس المورد.",
              ),
            );
            continue;
          }
          existingKeys.add(key);
          accepted.push({
            supplierId: supplier.id,
            currency: row.currency || supplier.currency,
            row,
            subtotal,
            taxAmount,
            total,
          });
        }

        if (dryRun) {
          return {
            total: parsed.rows.length,
            toCreate: accepted.length,
            issues,
            written: 0,
          };
        }

        let written = 0;
        const refused: { id: number; invoiceNumber: string; ledger: any }[] =
          [];
        for (const a of accepted) {
          const { invoice, ledger } = await recordSupplierInvoice(tenantDb, {
            invoiceNumber: a.row.invoiceNumber,
            supplierId: a.supplierId,
            supplierCurrency: a.currency,
            orderId: null,
            invoiceDate: a.row.invoiceDate,
            dueDate: a.row.dueDate,
            currency: a.currency,
            subtotal: a.subtotal,
            taxAmount: a.taxAmount,
            total: a.total,
            notes: a.row.notes,
            expenseAccountCode:
              a.row.expenseAccountCode ||
              defaultExpenseAccount(a.row.department),
            actor,
          });
          written += 1;
          if (!ledger.posted)
            refused.push({
              id: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              ledger,
            });
        }
        return {
          total: parsed.rows.length,
          toCreate: accepted.length,
          issues,
          written,
          refused,
        };
      });

      // A bill the books refused goes on the same list as one typed by hand,
      // so an import cannot leave costs out of the ledger without a trace.
      const { refused = [], ...data } = result;
      for (const bill of refused) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported supplier invoice ${bill.invoiceNumber}`,
          module: "procurement",
          entityType: "supplier_invoice",
          entityId: bill.id,
          ...postingRefusalFields(bill.ledger),
        });
      }

      res.json({
        success: true,
        data: { ...data, notPosted: refused.length },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
