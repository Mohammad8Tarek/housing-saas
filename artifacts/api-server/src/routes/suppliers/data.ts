/**
 * Suppliers · import and export.
 *
 * The supplier sheet is the directory in its own shape: Arabic headers, the
 * supplier code as the identity that decides create-or-update, the category and
 * status in the words the screen uses, and the cost centre by its Arabic name so
 * nobody has to know database ids to fill the file in.
 *
 * Import is two steps. The first call parses and validates every row and returns
 * a plan - how many will be created, how many updated, and every rejected row
 * with its line number, column and reason. Nothing is written. The second call,
 * with dryRun false, writes exactly the rows the plan accepted. A file with a bad
 * row is never half-imported.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, suppliersTable, costCentersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import { validate } from "../../middlewares/validate.js";
import { CostCentersImportBody } from "../../validation/schemas.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";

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

type SupplierRow = {
  code: string;
  name: string;
  nameAr: string;
  category: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  taxId: string;
  currency: string;
  paymentTermsDays: string;
  costCenterNameAr: string;
  status: string;
  notes: string;
};

const COLUMNS: CsvColumn<SupplierRow>[] = [
  {
    key: "code",
    headerAr: "كود المورد",
    headerEn: "Supplier code",
    value: (r) => r.code,
  },
  {
    key: "name",
    headerAr: "الاسم",
    headerEn: "Name",
    value: (r) => r.name,
  },
  {
    key: "nameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Name (Arabic)",
    value: (r) => r.nameAr,
  },
  {
    key: "category",
    headerAr: "التصنيف",
    headerEn: "Category",
    value: (r) => r.category,
  },
  {
    key: "contactName",
    headerAr: "جهة الاتصال",
    headerEn: "Contact",
    value: (r) => r.contactName,
  },
  {
    key: "phone",
    headerAr: "الهاتف",
    headerEn: "Phone",
    value: (r) => r.phone,
  },
  {
    key: "email",
    headerAr: "البريد",
    headerEn: "Email",
    value: (r) => r.email,
  },
  {
    key: "address",
    headerAr: "العنوان",
    headerEn: "Address",
    value: (r) => r.address,
  },
  {
    key: "taxId",
    headerAr: "الرقم الضريبي",
    headerEn: "Tax ID",
    value: (r) => r.taxId,
  },
  {
    key: "currency",
    headerAr: "العملة",
    headerEn: "Currency",
    value: (r) => r.currency,
  },
  {
    key: "paymentTermsDays",
    headerAr: "مدة السداد بالأيام",
    headerEn: "Payment terms (days)",
    value: (r) => r.paymentTermsDays,
  },
  {
    key: "costCenterNameAr",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenterNameAr,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const CATEGORY_BY_AR: Record<string, string> = {
  عام: "general",
  صيانة: "maintenance",
  "تدبير منزلي": "housekeeping",
  أغذية: "food",
  خدمات: "services",
  أخرى: "other",
};

const CATEGORY_TO_AR: Record<string, string> = {
  general: "عام",
  maintenance: "صيانة",
  housekeeping: "تدبير منزلي",
  food: "أغذية",
  services: "خدمات",
  other: "أخرى",
};

const STATUS_BY_AR: Record<string, string> = {
  نشط: "active",
  موقوف: "inactive",
};

const STATUS_TO_AR: Record<string, string> = {
  active: "نشط",
  inactive: "موقوف",
};

const wholeNumber = (value: string): number | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return 30;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/suppliers/export.csv",
  requirePermission("suppliers", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            code: suppliersTable.code,
            name: suppliersTable.name,
            nameAr: suppliersTable.nameAr,
            category: suppliersTable.category,
            contactName: suppliersTable.contactName,
            phone: suppliersTable.phone,
            email: suppliersTable.email,
            address: suppliersTable.address,
            taxId: suppliersTable.taxId,
            currency: suppliersTable.currency,
            paymentTermsDays: suppliersTable.paymentTermsDays,
            costCenterNameAr: costCentersTable.nameAr,
            costCenterName: costCentersTable.name,
            status: suppliersTable.status,
            notes: suppliersTable.notes,
          })
          .from(suppliersTable)
          .leftJoin(
            costCentersTable,
            eq(suppliersTable.costCenterId, costCentersTable.id),
          )
          .where(
            status === "all" ? undefined : eq(suppliersTable.status, status),
          )
          .orderBy(suppliersTable.code);
      });

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          name: r.name,
          nameAr: r.nameAr,
          category: CATEGORY_TO_AR[r.category] ?? r.category,
          contactName: r.contactName,
          phone: r.phone,
          email: r.email,
          address: r.address,
          taxId: r.taxId,
          currency: r.currency,
          paymentTermsDays: String(r.paymentTermsDays),
          costCenterNameAr: r.costCenterNameAr || r.costCenterName || "",
          status: STATUS_TO_AR[r.status] ?? r.status,
          notes: r.notes,
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`suppliers-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/suppliers/template.csv",
  requirePermission("suppliers", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(COLUMNS, {
      code: "SUP-001",
      name: "Cairo Cleaning Supplies",
      nameAr: "القاهرة لمستلزمات النظافة",
      category: "تدبير منزلي",
      contactName: "أحمد سمير",
      phone: "01000000000",
      email: "supplier@example.com",
      address: "القاهرة",
      taxId: "100-200-300",
      currency: "EGP",
      paymentTermsDays: "30",
      costCenterNameAr: "التدبير المنزلي",
      status: "نشط",
      notes: "سطر مثال — امسحه قبل الرفع",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("suppliers-template.csv")
      .send(body);
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/suppliers/import",
  requirePermission("suppliers", "create"),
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

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "code", headerAr: "كود المورد" },
        { key: "name", headerAr: "الاسم" },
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
        const centers = await tenantDb
          .select({
            id: costCentersTable.id,
            name: costCentersTable.name,
            nameAr: costCentersTable.nameAr,
          })
          .from(costCentersTable);
        const centerByName = new Map<string, number>();
        for (const c of centers) {
          centerByName.set(c.name.trim(), c.id);
          if (c.nameAr.trim()) centerByName.set(c.nameAr.trim(), c.id);
        }

        const existing = await tenantDb
          .select({ id: suppliersTable.id, code: suppliersTable.code })
          .from(suppliersTable);
        const idByCode = new Map(existing.map((s) => [s.code, s.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: SupplierRow; id?: number }[] = [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: SupplierRow = {
            code: (values["كود المورد"] ?? "").trim(),
            name: (values["الاسم"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            category: (values["التصنيف"] ?? "").trim(),
            contactName: (values["جهة الاتصال"] ?? "").trim(),
            phone: (values["الهاتف"] ?? "").trim(),
            email: (values["البريد"] ?? "").trim(),
            address: (values["العنوان"] ?? "").trim(),
            taxId: (values["الرقم الضريبي"] ?? "").trim(),
            currency: (values["العملة"] ?? "").trim(),
            paymentTermsDays: (values["مدة السداد بالأيام"] ?? "").trim(),
            costCenterNameAr: (values["مركز التكلفة"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود المورد", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود المورد",
                "This code appears twice in the file.",
                "الكود مكرر داخل الملف.",
              ),
            );
            rowOk = false;
          } else {
            seenCodes.add(row.code);
          }

          if (!row.name) {
            issues.push(
              issue(line, "الاسم", "Name is required.", "الاسم مطلوب."),
            );
            rowOk = false;
          }

          if (row.category && !CATEGORY_BY_AR[row.category]) {
            issues.push(
              issue(
                line,
                "التصنيف",
                `Unknown category "${row.category}". Use one of: ${Object.keys(
                  CATEGORY_BY_AR,
                ).join(", ")}.`,
                `تصنيف غير معروف: ${row.category}. استخدم: ${Object.keys(
                  CATEGORY_BY_AR,
                ).join("، ")}.`,
              ),
            );
            rowOk = false;
          }

          if (row.status && !STATUS_BY_AR[row.status]) {
            issues.push(
              issue(
                line,
                "الحالة",
                `Unknown status "${row.status}". Use one of: ${Object.keys(
                  STATUS_BY_AR,
                ).join(", ")}.`,
                `حالة غير معروفة: ${row.status}. استخدم: ${Object.keys(
                  STATUS_BY_AR,
                ).join("، ")}.`,
              ),
            );
            rowOk = false;
          }

          const terms = wholeNumber(row.paymentTermsDays);
          if (terms === null) {
            issues.push(
              issue(
                line,
                "مدة السداد بالأيام",
                "Payment terms must be a whole number of days.",
                "مدة السداد لازم تكون عدد أيام صحيح.",
              ),
            );
            rowOk = false;
          }

          if (row.costCenterNameAr && !centerByName.has(row.costCenterNameAr)) {
            issues.push(
              issue(
                line,
                "مركز التكلفة",
                `No cost centre called "${row.costCenterNameAr}".`,
                `لا يوجد مركز تكلفة بهذا الاسم: ${row.costCenterNameAr}.`,
              ),
            );
            rowOk = false;
          }

          if (rowOk) {
            accepted.push({ line, row, id: idByCode.get(row.code) });
          }
        }

        const toCreate = accepted.filter((a) => a.id === undefined);
        const toUpdate = accepted.filter((a) => a.id !== undefined);

        if (!dryRun) {
          for (const item of accepted) {
            const values = {
              code: item.row.code,
              name: item.row.name,
              nameAr: item.row.nameAr,
              category: CATEGORY_BY_AR[item.row.category] ?? "general",
              contactName: item.row.contactName,
              phone: item.row.phone,
              email: item.row.email,
              address: item.row.address,
              taxId: item.row.taxId,
              currency: item.row.currency || "EGP",
              paymentTermsDays: wholeNumber(item.row.paymentTermsDays) ?? 30,
              costCenterId: item.row.costCenterNameAr
                ? (centerByName.get(item.row.costCenterNameAr) ?? null)
                : null,
              status: STATUS_BY_AR[item.row.status] ?? "active",
              notes: item.row.notes,
              updatedAt: new Date(),
            };
            if (item.id) {
              await tenantDb
                .update(suppliersTable)
                .set(values)
                .where(eq(suppliersTable.id, item.id));
            } else {
              await tenantDb.insert(suppliersTable).values({
                ...values,
                createdByUserId: actor.userId,
                createdByName: actor.name,
              });
            }
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: toCreate.length,
          toUpdate: toUpdate.length,
          issues,
        };
      });

      if (!dryRun && result.toCreate + result.toUpdate > 0) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported suppliers: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "suppliers",
          entityType: "supplier",
          entityId: undefined,
        });
      }

      res.json({
        success: true,
        data: {
          dryRun,
          total: result.total,
          toCreate: result.toCreate,
          toUpdate: result.toUpdate,
          issues: result.issues,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Cost centres ─────────────────────────────────────────────────────────

type CostCenterRow = {
  code: string;
  name: string;
  nameAr: string;
  status: string;
  notes: string;
};

const CENTER_COLUMNS: CsvColumn<CostCenterRow>[] = [
  {
    key: "code",
    headerAr: "كود المركز",
    headerEn: "Code",
    value: (r) => r.code,
  },
  { key: "name", headerAr: "الاسم", headerEn: "Name", value: (r) => r.name },
  {
    key: "nameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Arabic name",
    value: (r) => r.nameAr,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

router.get(
  "/cost-centers/export.csv",
  requirePermission("suppliers", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb.select().from(costCentersTable).orderBy(costCentersTable.code),
      );

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          name: r.name,
          nameAr: r.nameAr,
          status: STATUS_TO_AR[r.status] ?? r.status,
          notes: r.notes,
        })),
        CENTER_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`cost-centres-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/cost-centers/template.csv",
  requirePermission("suppliers", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(CENTER_COLUMNS, {
      code: "CC-001",
      name: "Housekeeping",
      nameAr: "التدبير المنزلي",
      status: "نشط",
      notes: "سطر مثال — امسحه قبل الرفع",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("cost-centres-template.csv")
      .send(body);
  },
);

router.post(
  "/cost-centers/import",
  requirePermission("suppliers", "create"),
  validate({ body: CostCentersImportBody }),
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

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "code", headerAr: "كود المركز" },
        { key: "name", headerAr: "الاسم" },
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
        const existing = await tenantDb
          .select({ id: costCentersTable.id, code: costCentersTable.code })
          .from(costCentersTable);
        const idByCode = new Map(existing.map((c) => [c.code, c.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: CostCenterRow; id?: number }[] =
          [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: CostCenterRow = {
            code: (values["كود المركز"] ?? "").trim(),
            name: (values["الاسم"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود المركز", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود المركز",
                "This code appears twice in the file.",
                "الكود مكرر داخل الملف.",
              ),
            );
            rowOk = false;
          } else {
            seenCodes.add(row.code);
          }

          if (!row.name) {
            issues.push(
              issue(line, "الاسم", "Name is required.", "الاسم مطلوب."),
            );
            rowOk = false;
          }

          if (row.status && !STATUS_BY_AR[row.status]) {
            issues.push(
              issue(
                line,
                "الحالة",
                `Unknown status "${row.status}". Use one of: ${Object.keys(
                  STATUS_BY_AR,
                ).join(", ")}.`,
                `حالة غير معروفة: ${row.status}. استخدم: ${Object.keys(
                  STATUS_BY_AR,
                ).join("، ")}.`,
              ),
            );
            rowOk = false;
          }

          if (rowOk) {
            accepted.push({ line, row, id: idByCode.get(row.code) });
          }
        }

        const toCreate = accepted.filter((a) => a.id === undefined);
        const toUpdate = accepted.filter((a) => a.id !== undefined);

        if (!dryRun) {
          for (const item of accepted) {
            const values = {
              code: item.row.code,
              name: item.row.name,
              nameAr: item.row.nameAr,
              status: STATUS_BY_AR[item.row.status] ?? "active",
              notes: item.row.notes,
              updatedAt: new Date(),
            };
            if (item.id) {
              await tenantDb
                .update(costCentersTable)
                .set(values)
                .where(eq(costCentersTable.id, item.id));
            } else {
              await tenantDb.insert(costCentersTable).values(values);
            }
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: toCreate.length,
          toUpdate: toUpdate.length,
          issues,
        };
      });

      if (!dryRun && result.toCreate + result.toUpdate > 0) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported cost centres: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "suppliers",
          entityType: "cost_center",
          entityId: undefined,
        });
      }

      res.json({
        success: true,
        data: {
          dryRun,
          total: result.total,
          toCreate: result.toCreate,
          toUpdate: result.toUpdate,
          issues: result.issues,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
