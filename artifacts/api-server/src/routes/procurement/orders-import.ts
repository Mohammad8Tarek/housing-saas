/**
 * Procurement · purchase orders, import side.
 *
 * Its own router, mounted before the order routes: their "/:id" would take
 * "/import-template.csv" for an order id - the mistake that cost two PRs on the
 * requests half of this module.
 *
 * The sheet is one row per line, and rows sharing a supplier and an issue date
 * are lines of the same order. A supplier is named the way the screen names it;
 * the request number is optional, so an order can point back at the request it
 * came from when there is one. An order that already exists is reported, not
 * rewritten: it has been issued, maybe received, and a sheet does not get to
 * change that history.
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
  purchaseOrderItemsTable,
  purchaseRequestsTable,
  suppliersTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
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
import { PurchaseOrdersImportBody } from "../../validation/schemas.js";
import { actorOf, documentNumber, money } from "./shared.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({ success: false, message: "propertyId required" });
    return null;
  }
  return propertyId;
}

type OrderRow = {
  supplier: string;
  requestNumber: string;
  issueDate: string;
  expectedDate: string;
  currency: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  notes: string;
};

const COLUMNS: CsvColumn<OrderRow>[] = [
  {
    key: "supplier",
    headerAr: "المورد",
    headerEn: "Supplier",
    value: (r) => r.supplier,
  },
  {
    key: "requestNumber",
    headerAr: "رقم الطلب",
    headerEn: "Request",
    value: (r) => r.requestNumber,
  },
  {
    key: "issueDate",
    headerAr: "تاريخ الإصدار",
    headerEn: "Issue date",
    value: (r) => r.issueDate,
  },
  {
    key: "expectedDate",
    headerAr: "تاريخ التوريد المتوقع",
    headerEn: "Expected date",
    value: (r) => r.expectedDate,
  },
  {
    key: "currency",
    headerAr: "العملة",
    headerEn: "Currency",
    value: (r) => r.currency,
  },
  {
    key: "description",
    headerAr: "الصنف",
    headerEn: "Item",
    value: (r) => r.description,
  },
  { key: "unit", headerAr: "الوحدة", headerEn: "Unit", value: (r) => r.unit },
  {
    key: "quantity",
    headerAr: "الكمية",
    headerEn: "Quantity",
    value: (r) => r.quantity,
  },
  {
    key: "unitPrice",
    headerAr: "سعر الوحدة",
    headerEn: "Unit price",
    value: (r) => r.unitPrice,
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
      requestNumber: "",
      issueDate: new Date().toISOString().slice(0, 10),
      expectedDate: "",
      currency: "EGP",
      description: "مكيف سبليت 1.5 حصان",
      unit: "قطعة",
      quantity: "2",
      unitPrice: "18500",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("purchase-orders-template.csv")
      .send(body);
  },
);

router.post(
  "/import",
  requirePermission("procurement", "create"),
  validate({ body: PurchaseOrdersImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({ success: false, message: "csv is required" });
        return;
      }
      const dryRun = body.dryRun !== false;
      const actor = actorOf(req);

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "supplier", headerAr: "المورد" },
        { key: "issueDate", headerAr: "تاريخ الإصدار" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "missing columns",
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
          })
          .from(suppliersTable);
        const supplierByName = new Map<
          string,
          { id: number; active: boolean }
        >();
        for (const s of suppliers) {
          const entry = { id: s.id, active: s.status === "active" };
          if (s.name) supplierByName.set(String(s.name).trim(), entry);
          if (s.nameAr) supplierByName.set(String(s.nameAr).trim(), entry);
          if (s.code) supplierByName.set(String(s.code).trim(), entry);
        }
        const requests = await tenantDb
          .select({
            id: purchaseRequestsTable.id,
            requestNumber: purchaseRequestsTable.requestNumber,
          })
          .from(purchaseRequestsTable);
        const requestByNumber = new Map(
          requests
            .filter((r) => r.requestNumber)
            .map((r) => [String(r.requestNumber).trim(), r.id]),
        );
        const existing = await tenantDb
          .select({
            orderNumber: purchaseOrdersTable.orderNumber,
            supplierId: purchaseOrdersTable.supplierId,
            issueDate: purchaseOrdersTable.issueDate,
          })
          .from(purchaseOrdersTable);
        const existingKeys = new Set(
          existing.map(
            (o) => `${o.supplierId}|${String(o.issueDate ?? "").trim()}`,
          ),
        );

        const issues: ImportIssue[] = [];
        const groups = new Map<
          string,
          {
            supplierId: number;
            header: OrderRow;
            requestId: number | null;
            lines: OrderRow[];
          }
        >();

        for (const { line, values } of parsed.rows) {
          const row: OrderRow = {
            supplier: (values["المورد"] ?? "").trim(),
            requestNumber: (values["رقم الطلب"] ?? "").trim(),
            issueDate: (values["تاريخ الإصدار"] ?? "").trim(),
            expectedDate: (values["تاريخ التوريد المتوقع"] ?? "").trim(),
            currency: (values["العملة"] ?? "").trim(),
            description: (values["الصنف"] ?? "").trim(),
            unit: (values["الوحدة"] ?? "").trim(),
            quantity: (values["الكمية"] ?? "").trim(),
            unitPrice: (values["سعر الوحدة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          const supplierEntry = supplierByName.get(row.supplier);
          const supplierId = supplierEntry?.id;
          if (supplierEntry && !supplierEntry.active) {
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
          if (!row.supplier || supplierId === undefined) {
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
          if (!DATE_RE.test(row.issueDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الإصدار",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.expectedDate && !DATE_RE.test(row.expectedDate)) {
            issues.push(
              issue(
                line,
                "تاريخ التوريد المتوقع",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          let requestId: number | null = null;
          if (row.requestNumber) {
            requestId = requestByNumber.get(row.requestNumber) ?? null;
            if (requestId === null) {
              issues.push(
                issue(
                  line,
                  "رقم الطلب",
                  "No request has this number.",
                  "لا يوجد طلب بهذا الرقم.",
                ),
              );
              continue;
            }
          }
          if (row.quantity) {
            const qty = Number(row.quantity);
            if (!Number.isFinite(qty) || qty <= 0) {
              issues.push(
                issue(
                  line,
                  "الكمية",
                  "Use a number greater than zero.",
                  "اكتب رقماً أكبر من صفر.",
                ),
              );
              continue;
            }
          }
          if (row.unitPrice) {
            const price = Number(row.unitPrice);
            if (!Number.isFinite(price) || price < 0) {
              issues.push(
                issue(
                  line,
                  "سعر الوحدة",
                  "Use a number of zero or more.",
                  "اكتب رقماً صفراً أو أكبر.",
                ),
              );
              continue;
            }
          }
          const key = `${supplierId}|${row.issueDate}`;
          if (existingKeys.has(key)) {
            issues.push(
              issue(
                line,
                "المورد",
                "An order for this supplier on this date already exists; open it on the screen instead.",
                "يوجد أمر شراء لنفس المورد في نفس التاريخ؛ افتحه من الشاشة بدلاً من استيراده.",
              ),
            );
            continue;
          }
          const group = groups.get(key);
          if (group) {
            group.lines.push(row);
          } else {
            groups.set(key, {
              supplierId,
              header: row,
              requestId,
              lines: [row],
            });
          }
        }

        const planned = [...groups.values()];
        const lineCount = planned.reduce((n, g) => n + g.lines.length, 0);

        if (dryRun) {
          return {
            total: parsed.rows.length,
            orders: planned.length,
            lines: lineCount,
            issues,
            written: 0,
          };
        }

        let written = 0;
        for (const group of planned) {
          const header = group.header;
          const lines = group.lines
            .filter((l) => l.description)
            .map((l, index) => ({
              description: l.description,
              unit: l.unit || "pcs",
              quantity: money(l.quantity || "1"),
              unitPrice: money(l.unitPrice || "0"),
              lineTotal: money(
                Number(l.quantity || "1") * Number(l.unitPrice || "0"),
              ),
              notes: l.notes,
              sortOrder: index,
            }));
          const subtotal = lines.reduce(
            (sum, l) => sum + Number(l.lineTotal),
            0,
          );

          const [created] = await tenantDb
            .insert(purchaseOrdersTable)
            .values({
              requestId: group.requestId,
              supplierId: group.supplierId,
              status: "draft",
              issueDate: header.issueDate,
              expectedDate: header.expectedDate,
              currency: header.currency || "EGP",
              subtotal: money(subtotal),
              taxAmount: money(0),
              totalAmount: money(subtotal),
              notes: header.notes,
              createdByName: actor.name,
            } as never)
            .returning();

          const orderNumber = documentNumber("PO", created.id);
          await tenantDb
            .update(purchaseOrdersTable)
            .set({ orderNumber })
            .where(eq(purchaseOrdersTable.id, created.id));
          if (lines.length > 0) {
            await tenantDb
              .insert(purchaseOrderItemsTable)
              .values(lines.map((l) => ({ ...l, orderId: created.id })));
          }
          written += 1;
        }

        return {
          total: parsed.rows.length,
          orders: planned.length,
          lines: lineCount,
          issues,
          written,
        };
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
