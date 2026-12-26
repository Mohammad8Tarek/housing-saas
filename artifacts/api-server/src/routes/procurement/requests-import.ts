/**
 * Procurement · purchase requests, import side.
 *
 * Its own router, mounted before the request routes: their "/:id" would take
 * "/import-template.csv" for a request id.
 *
 * The sheet is the one a department actually fills in - one row per item, and
 * the rows that share a title and a needed-by date are lines of the same
 * request. An existing request is never rewritten by a file: its approval
 * history is not a spreadsheet's to change, so that row is reported instead.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  purchaseRequestsTable,
  purchaseRequestItemsTable,
  costCentersTable,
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
import { PurchaseRequestsImportBody } from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf, documentNumber, money } from "./shared.js";

const router: Router = Router();

const PRIORITY_TO_AR: Record<string, string> = {
  low: "منخفضة",
  normal: "عادية",
  high: "عالية",
  urgent: "عاجلة",
};

// ─── Import ───────────────────────────────────────────────────────────────

/**
 * The sheet a department actually fills in: one row per item, and the rows that
 * share a title and a needed-by date are lines of the same request. A request
 * that already exists is never touched - its approval history is not something
 * a spreadsheet gets to rewrite - so the row is reported instead.
 */
type ImportRow = {
  title: string;
  department: string;
  costCenter: string;
  priority: string;
  neededByDate: string;
  currency: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  notes: string;
};

const IMPORT_COLUMNS: CsvColumn<ImportRow>[] = [
  {
    key: "title",
    headerAr: "البيان",
    headerEn: "Title",
    value: (r) => r.title,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "costCenter",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenter,
  },
  {
    key: "priority",
    headerAr: "الأولوية",
    headerEn: "Priority",
    value: (r) => r.priority,
  },
  {
    key: "neededByDate",
    headerAr: "تاريخ الحاجة",
    headerEn: "Needed by",
    value: (r) => r.neededByDate,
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

const PRIORITY_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(PRIORITY_TO_AR).map(([code, ar]) => [ar, code]),
);

const IMPORT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/import-template.csv",
  requirePermission("procurement", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(IMPORT_COLUMNS, {
      title: "أجهزة تكييف للطابق الثالث",
      department: "الصيانة",
      costCenter: "",
      priority: PRIORITY_TO_AR.normal,
      neededByDate: new Date().toISOString().slice(0, 10),
      currency: "EGP",
      description: "مكيف سبليت 1.5 حصان",
      unit: "قطعة",
      quantity: "2",
      unitPrice: "18500",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("purchase-requests-template.csv")
      .send(body);
  },
);

router.post(
  "/import",
  requirePermission("procurement", "create"),
  validate({ body: PurchaseRequestsImportBody }),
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

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "title", headerAr: "البيان" },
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

      const actor = actorOf(req);
      const result = await withTenant(propertyId, async (tenantDb) => {
        const centres = await tenantDb
          .select({
            id: costCentersTable.id,
            name: costCentersTable.name,
            nameAr: costCentersTable.nameAr,
          })
          .from(costCentersTable);
        // The sheet carries the name a person reads on the screen, which is the
        // Arabic one; the English name is accepted too, so either sheet works.
        const centreByName = new Map<string, number>();
        for (const c of centres) {
          if (c.nameAr) centreByName.set(String(c.nameAr).trim(), c.id);
          if (c.name) centreByName.set(String(c.name).trim(), c.id);
        }
        const existing = await tenantDb
          .select({
            title: purchaseRequestsTable.title,
            neededByDate: purchaseRequestsTable.neededByDate,
          })
          .from(purchaseRequestsTable);
        const existingKeys = new Set(
          existing.map((r) => `${r.title.trim()}|${r.neededByDate.trim()}`),
        );

        const issues: ImportIssue[] = [];
        const groups = new Map<
          string,
          { title: string; header: ImportRow; lines: ImportRow[] }
        >();

        for (const { line, values } of parsed.rows) {
          const row: ImportRow = {
            title: (values["البيان"] ?? "").trim(),
            department: (values["الإدارة"] ?? "").trim(),
            costCenter: (values["مركز التكلفة"] ?? "").trim(),
            priority: (values["الأولوية"] ?? "").trim(),
            neededByDate: (values["تاريخ الحاجة"] ?? "").trim(),
            currency: (values["العملة"] ?? "").trim(),
            description: (values["الصنف"] ?? "").trim(),
            unit: (values["الوحدة"] ?? "").trim(),
            quantity: (values["الكمية"] ?? "").trim(),
            unitPrice: (values["سعر الوحدة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          if (!row.title) {
            issues.push(
              issue(line, "البيان", "The title is required.", "البيان مطلوب."),
            );
            continue;
          }
          if (row.neededByDate && !IMPORT_DATE_RE.test(row.neededByDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الحاجة",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.costCenter && !centreByName.has(row.costCenter)) {
            issues.push(
              issue(
                line,
                "مركز التكلفة",
                "No cost centre has this name.",
                "لا يوجد مركز تكلفة بهذا الاسم.",
              ),
            );
            continue;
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
          const key = `${row.title}|${row.neededByDate}`;
          if (existingKeys.has(key)) {
            issues.push(
              issue(
                line,
                "البيان",
                "A request with this title and date already exists; edit it on the screen instead.",
                "يوجد طلب بنفس البيان والتاريخ؛ عدّله من الشاشة بدلاً من استيراده.",
              ),
            );
            continue;
          }
          const group = groups.get(key);
          if (group) {
            group.lines.push(row);
          } else {
            groups.set(key, { title: row.title, header: row, lines: [row] });
          }
        }

        const planned = [...groups.values()];
        if (dryRun) {
          return {
            total: parsed.rows.length,
            requests: planned.length,
            lines: planned.reduce((n, g) => n + g.lines.length, 0),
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
          const total = lines.reduce((sum, l) => sum + Number(l.lineTotal), 0);

          const [created] = await tenantDb
            .insert(purchaseRequestsTable)
            .values({
              title: header.title,
              department: header.department,
              costCenterId: header.costCenter
                ? (centreByName.get(header.costCenter) ?? null)
                : null,
              priority:
                PRIORITY_FROM_AR[header.priority] ??
                (PRIORITY_TO_AR[header.priority] ? header.priority : "normal"),
              neededByDate: header.neededByDate,
              currency: header.currency || "EGP",
              totalAmount: money(total),
              notes: header.notes,
              status: "draft",
              requestedByUserId: actor.userId,
              requestedByName: actor.name,
            })
            .returning();

          const requestNumber = documentNumber("PR", created.id);
          await tenantDb
            .update(purchaseRequestsTable)
            .set({ requestNumber })
            .where(eq(purchaseRequestsTable.id, created.id));
          if (lines.length > 0) {
            await tenantDb
              .insert(purchaseRequestItemsTable)
              .values(lines.map((l) => ({ ...l, requestId: created.id })));
          }
          written += 1;
        }

        return {
          total: parsed.rows.length,
          requests: planned.length,
          lines: planned.reduce((n, g) => n + g.lines.length, 0),
          issues,
          written,
        };
      });

      if (!dryRun && result.written > 0) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported ${result.written} purchase request(s) from a file`,
          module: "procurement",
          entityType: "purchase_request",
          entityId: 0,
        });
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
