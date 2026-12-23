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
    res.status(400).json({
      success: false,
      message: "معرّف العقار مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

type OrderRow = {
  supplier: string;
  orderRef: string;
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
    key: "orderRef",
    headerAr: "مرجع الأمر",
    headerEn: "Order reference",
    value: (r) => r.orderRef,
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
      orderRef: "HOTEL-PO-1041",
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
        { key: "issueDate", headerAr: "تاريخ الإصدار" },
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
          })
          .from(suppliersTable);
        // The code is the supplier's identity: names are not unique and two
        // suppliers sharing one used to resolve to whichever came last.
        const supplierByCode = new Map<
          string,
          { id: number; active: boolean }
        >();
        const suppliersByName = new Map<
          string,
          { id: number; active: boolean }[]
        >();
        for (const s of suppliers) {
          const entry = { id: s.id, active: s.status === "active" };
          if (s.code) {
            supplierByCode.set(String(s.code).trim().toLowerCase(), entry);
          }
          for (const label of [s.name, s.nameAr]) {
            const key = String(label ?? "")
              .trim()
              .toLowerCase();
            if (!key) continue;
            const list = suppliersByName.get(key) ?? [];
            list.push(entry);
            suppliersByName.set(key, list);
          }
        }
        const resolveSupplier = (
          raw: string,
        ):
          | { entry: { id: number; active: boolean } }
          | { error: "empty" | "missing" | "ambiguous" } => {
          const key = raw.trim().toLowerCase();
          if (!key) return { error: "empty" };
          const byCode = supplierByCode.get(key);
          if (byCode) return { entry: byCode };
          const byName = suppliersByName.get(key);
          if (!byName || byName.length === 0) return { error: "missing" };
          const distinctIds = new Set(byName.map((e) => e.id));
          if (distinctIds.size > 1) return { error: "ambiguous" };
          return { entry: byName[0] };
        };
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
            sourceRef: purchaseOrdersTable.sourceRef,
          })
          .from(purchaseOrdersTable);
        const existingKeys = new Set(
          existing.map(
            (o) => `${o.supplierId}|${String(o.issueDate ?? "").trim()}`,
          ),
        );
        // An order that carries the hotel's own reference is recognised by it,
        // so a second import of the same sheet reports it instead of adding a
        // second copy of the same order.
        const existingRefs = new Set(
          existing
            .filter((o) => o.sourceRef)
            .map(
              (o) =>
                `${o.supplierId}|${String(o.sourceRef).trim().toLowerCase()}`,
            ),
        );

        const issues: ImportIssue[] = [];
        type Group = {
          supplierId: number;
          header: OrderRow;
          requestId: number | null;
          rows: { row: OrderRow; line: number }[];
          sourceRef: string | null;
        };
        const groups = new Map<string, Group>();

        for (const { line, values } of parsed.rows) {
          const row: OrderRow = {
            supplier: (values["المورد"] ?? "").trim(),
            orderRef: (values["مرجع الأمر"] ?? "").trim(),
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

          const resolved = resolveSupplier(row.supplier);
          if ("error" in resolved) {
            issues.push(
              issue(
                line,
                "المورد",
                resolved.error === "ambiguous"
                  ? "More than one supplier has this name; use the supplier code."
                  : resolved.error === "empty"
                    ? "Every row needs a supplier."
                    : "No supplier has this name or code.",
                resolved.error === "ambiguous"
                  ? "أكثر من مورد بهذا الاسم؛ اكتب كود المورد."
                  : resolved.error === "empty"
                    ? "كل صف يحتاج إلى مورد."
                    : "لا يوجد مورد بهذا الاسم أو الكود.",
              ),
            );
            continue;
          }
          const supplierEntry = resolved.entry;
          const supplierId = supplierEntry.id;
          if (!supplierEntry.active) {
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
          const ref = row.orderRef.trim();
          const key = ref
            ? `ref|${supplierId}|${ref.toLowerCase()}`
            : `date|${supplierId}|${row.issueDate}`;
          if (ref) {
            if (existingRefs.has(`${supplierId}|${ref.toLowerCase()}`)) {
              issues.push(
                issue(
                  line,
                  "مرجع الأمر",
                  `Order ${ref} has already been imported for this supplier; open it on the screen instead.`,
                  "تم استيراد هذا الأمر لهذا المورد من قبل؛ افتحه من الشاشة بدلاً من استيراده.",
                ),
              );
              continue;
            }
          } else if (existingKeys.has(`${supplierId}|${row.issueDate}`)) {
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
            group.rows.push({ row, line });
          } else {
            groups.set(key, {
              supplierId,
              header: row,
              requestId,
              rows: [{ row, line }],
              sourceRef: ref || null,
            });
          }
        }

        // Without a reference the sheet is grouped by supplier and issue date,
        // which cannot tell two orders apart when they share both. Rows of one
        // such group that disagree about the header are more than one order, and
        // guessing which line belongs to which is how a sheet turns into one
        // doubled order. Refuse them and ask for the reference instead.
        for (const [key, group] of [...groups.entries()]) {
          if (group.sourceRef) continue;
          const disagrees = (pick: (r: OrderRow) => string) =>
            new Set(
              group.rows.map(({ row }) => pick(row).trim()).filter(Boolean),
            ).size > 1;
          const field = disagrees((r) => r.expectedDate)
            ? "تاريخ التوريد المتوقع"
            : disagrees((r) => r.currency)
              ? "العملة"
              : disagrees((r) => r.requestNumber)
                ? "رقم الطلب"
                : disagrees((r) => r.notes)
                  ? "ملاحظات"
                  : null;
          if (!field) continue;
          for (const { line } of group.rows) {
            issues.push(
              issue(
                line,
                field,
                "These rows share a supplier and an issue date but disagree, so they look like more than one order. Fill the order reference column so each order can be told apart.",
                "هذه الصفوف لنفس المورد ونفس التاريخ لكنها مختلفة، فتبدو أكثر من أمر شراء. اكتب مرجع الأمر لكل صف حتى يمكن التمييز بينها.",
              ),
            );
          }
          groups.delete(key);
        }

        const planned = [...groups.values()];
        const lineCount = planned.reduce((n, g) => n + g.rows.length, 0);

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
          const lines = group.rows
            .map(({ row: l }) => l)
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
              sourceRef: group.sourceRef,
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
