/**
 * Inventory · import and export the item master.
 *
 * The sheet is the item master in its own shape: Arabic headers, the item code
 * as the identity that decides create-or-update, the category, unit and status
 * in the words the screen uses, and the store and cost centre by their names so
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
import {
  withTenant,
  storeItemsTable,
  storeLocationsTable,
  costCentersTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { StoreItemsImportBody } from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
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
      message: "معرّف الفندق مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

type ItemRow = {
  code: string;
  name: string;
  nameAr: string;
  category: string;
  unit: string;
  minLevel: string;
  maxLevel: string;
  unitCost: string;
  locationName: string;
  costCenterName: string;
  status: string;
  notes: string;
};

const COLUMNS: CsvColumn<ItemRow>[] = [
  {
    key: "code",
    headerAr: "كود الصنف",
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
    key: "category",
    headerAr: "التصنيف",
    headerEn: "Category",
    value: (r) => r.category,
  },
  { key: "unit", headerAr: "الوحدة", headerEn: "Unit", value: (r) => r.unit },
  {
    key: "minLevel",
    headerAr: "الحد الأدنى",
    headerEn: "Minimum level",
    value: (r) => r.minLevel,
  },
  {
    key: "maxLevel",
    headerAr: "الحد الأقصى",
    headerEn: "Maximum level",
    value: (r) => r.maxLevel,
  },
  {
    key: "unitCost",
    headerAr: "تكلفة الوحدة",
    headerEn: "Unit cost",
    value: (r) => r.unitCost,
  },
  {
    key: "locationName",
    headerAr: "المخزن",
    headerEn: "Store",
    value: (r) => r.locationName,
  },
  {
    key: "costCenterName",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenterName,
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
  "مستلزمات الغرف": "amenities",
  نظافة: "cleaning",
  بياضات: "linen",
  "قطع غيار": "engineering_spares",
  "أغذية ومشروبات": "fnb",
  قرطاسية: "stationery",
  سلامة: "safety",
  أخرى: "other",
};

const CATEGORY_TO_AR: Record<string, string> = {
  amenities: "مستلزمات الغرف",
  cleaning: "نظافة",
  linen: "بياضات",
  engineering_spares: "قطع غيار",
  fnb: "أغذية ومشروبات",
  stationery: "قرطاسية",
  safety: "سلامة",
  other: "أخرى",
};

const UNIT_BY_AR: Record<string, string> = {
  قطعة: "pcs",
  كجم: "kg",
  لتر: "l",
  علبة: "box",
  طقم: "set",
  لفة: "roll",
  باكيت: "pack",
};

const UNIT_TO_AR: Record<string, string> = {
  pcs: "قطعة",
  kg: "كجم",
  l: "لتر",
  box: "علبة",
  set: "طقم",
  roll: "لفة",
  pack: "باكيت",
};

const STATUS_BY_AR: Record<string, string> = {
  نشط: "active",
  موقوف: "inactive",
};

const STATUS_TO_AR: Record<string, string> = {
  active: "نشط",
  inactive: "موقوف",
};

/** A quantity or an amount, from a cell that people fill by hand. */
const amount = (value: string): number | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return 0;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/items/export.csv",
  requirePermission("inventory", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            code: storeItemsTable.code,
            name: storeItemsTable.name,
            nameAr: storeItemsTable.nameAr,
            category: storeItemsTable.category,
            unit: storeItemsTable.unit,
            minLevel: storeItemsTable.minLevel,
            maxLevel: storeItemsTable.maxLevel,
            unitCost: storeItemsTable.unitCost,
            locationName: storeLocationsTable.name,
            locationNameAr: storeLocationsTable.nameAr,
            costCenterName: costCentersTable.name,
            costCenterNameAr: costCentersTable.nameAr,
            status: storeItemsTable.status,
            notes: storeItemsTable.notes,
          })
          .from(storeItemsTable)
          .leftJoin(
            storeLocationsTable,
            eq(storeItemsTable.defaultLocationId, storeLocationsTable.id),
          )
          .leftJoin(
            costCentersTable,
            eq(storeItemsTable.costCenterId, costCentersTable.id),
          )
          .where(
            status === "all" ? undefined : eq(storeItemsTable.status, status),
          )
          .orderBy(storeItemsTable.code);
      });

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          name: r.name,
          nameAr: r.nameAr,
          category: CATEGORY_TO_AR[r.category] ?? r.category,
          unit: UNIT_TO_AR[r.unit] ?? r.unit,
          minLevel: String(Number(r.minLevel)),
          maxLevel: String(Number(r.maxLevel)),
          unitCost: String(Number(r.unitCost)),
          locationName: r.locationNameAr || r.locationName || "",
          costCenterName: r.costCenterNameAr || r.costCenterName || "",
          status: STATUS_TO_AR[r.status] ?? r.status,
          notes: r.notes,
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`store-items-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/items/template.csv",
  requirePermission("inventory", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(COLUMNS, {
      code: "ITM-001",
      name: "Bath towels",
      nameAr: "مناشف حمام",
      category: "بياضات",
      unit: "قطعة",
      minLevel: "20",
      maxLevel: "200",
      unitCost: "45",
      locationName: "المخزن الرئيسي",
      costCenterName: "التدبير المنزلي",
      status: "نشط",
      notes: "سطر مثال — امسحه قبل الرفع",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("store-items-template.csv")
      .send(body);
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/items/import",
  requirePermission("inventory", "create"),
  validate({ body: StoreItemsImportBody }),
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
        { key: "code", headerAr: "كود الصنف" },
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
        const locations = await tenantDb
          .select({
            id: storeLocationsTable.id,
            name: storeLocationsTable.name,
            nameAr: storeLocationsTable.nameAr,
          })
          .from(storeLocationsTable);
        const locationByName = new Map<string, number>();
        for (const l of locations) {
          locationByName.set(l.name.trim(), l.id);
          if (l.nameAr.trim()) locationByName.set(l.nameAr.trim(), l.id);
        }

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
          .select({ id: storeItemsTable.id, code: storeItemsTable.code })
          .from(storeItemsTable);
        const idByCode = new Map(existing.map((s) => [s.code, s.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: ItemRow; id?: number }[] = [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: ItemRow = {
            code: (values["كود الصنف"] ?? "").trim(),
            name: (values["الاسم"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            category: (values["التصنيف"] ?? "").trim(),
            unit: (values["الوحدة"] ?? "").trim(),
            minLevel: (values["الحد الأدنى"] ?? "").trim(),
            maxLevel: (values["الحد الأقصى"] ?? "").trim(),
            unitCost: (values["تكلفة الوحدة"] ?? "").trim(),
            locationName: (values["المخزن"] ?? "").trim(),
            costCenterName: (values["مركز التكلفة"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود الصنف", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود الصنف",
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

          if (row.unit && !UNIT_BY_AR[row.unit]) {
            issues.push(
              issue(
                line,
                "الوحدة",
                `Unknown unit "${row.unit}". Use one of: ${Object.keys(
                  UNIT_BY_AR,
                ).join(", ")}.`,
                `وحدة غير معروفة: ${row.unit}. استخدم: ${Object.keys(
                  UNIT_BY_AR,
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

          for (const [column, value] of [
            ["الحد الأدنى", row.minLevel],
            ["الحد الأقصى", row.maxLevel],
            ["تكلفة الوحدة", row.unitCost],
          ] as const) {
            if (amount(value) === null) {
              issues.push(
                issue(
                  line,
                  column,
                  "This must be a number, zero or more.",
                  "لازم يكون رقمًا صفرًا أو أكثر.",
                ),
              );
              rowOk = false;
            }
          }

          if (row.locationName && !locationByName.has(row.locationName)) {
            issues.push(
              issue(
                line,
                "المخزن",
                `No store called "${row.locationName}".`,
                `لا يوجد مخزن بهذا الاسم: ${row.locationName}.`,
              ),
            );
            rowOk = false;
          }

          if (row.costCenterName && !centerByName.has(row.costCenterName)) {
            issues.push(
              issue(
                line,
                "مركز التكلفة",
                `No cost centre called "${row.costCenterName}".`,
                `لا يوجد مركز تكلفة بهذا الاسم: ${row.costCenterName}.`,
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
              category: CATEGORY_BY_AR[item.row.category] ?? "other",
              unit: UNIT_BY_AR[item.row.unit] ?? "pcs",
              minLevel: String(amount(item.row.minLevel) ?? 0),
              maxLevel: String(amount(item.row.maxLevel) ?? 0),
              unitCost: String(amount(item.row.unitCost) ?? 0),
              defaultLocationId: item.row.locationName
                ? (locationByName.get(item.row.locationName) ?? null)
                : null,
              costCenterId: item.row.costCenterName
                ? (centerByName.get(item.row.costCenterName) ?? null)
                : null,
              status: STATUS_BY_AR[item.row.status] ?? "active",
              notes: item.row.notes,
              updatedAt: new Date(),
            };
            if (item.id) {
              await tenantDb
                .update(storeItemsTable)
                .set(values)
                .where(eq(storeItemsTable.id, item.id));
            } else {
              await tenantDb.insert(storeItemsTable).values(values);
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
          action: `Imported store items: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "inventory",
          entityType: "store_item",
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

// ─── Store locations ──────────────────────────────────────────────────────

type LocationRow = {
  code: string;
  name: string;
  nameAr: string;
  kind: string;
  department: string;
  status: string;
  notes: string;
};

const LOCATION_COLUMNS: CsvColumn<LocationRow>[] = [
  {
    key: "code",
    headerAr: "كود المخزن",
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
    key: "kind",
    headerAr: "النوع",
    headerEn: "Kind",
    value: (r) => r.kind,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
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

const KIND_BY_AR: Record<string, string> = {
  "المخزن الرئيسي": "main",
  "التدبير المنزلي": "housekeeping",
  الصيانة: "engineering",
  "الأغذية والمشروبات": "fnb",
  "المكتب الأمامي": "front_office",
  أخرى: "other",
};

const KIND_TO_AR: Record<string, string> = {
  main: "المخزن الرئيسي",
  housekeeping: "التدبير المنزلي",
  engineering: "الصيانة",
  fnb: "الأغذية والمشروبات",
  front_office: "المكتب الأمامي",
  other: "أخرى",
};

router.get(
  "/locations/export.csv",
  requirePermission("inventory", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select()
          .from(storeLocationsTable)
          .where(
            status === "all"
              ? undefined
              : eq(storeLocationsTable.status, status),
          )
          .orderBy(storeLocationsTable.code);
      });

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          name: r.name,
          nameAr: r.nameAr,
          kind: KIND_TO_AR[r.kind] ?? r.kind,
          department: r.department,
          status: STATUS_TO_AR[r.status] ?? r.status,
          notes: r.notes,
        })),
        LOCATION_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `store-locations-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/locations/template.csv",
  requirePermission("inventory", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(LOCATION_COLUMNS, {
      code: "STR-001",
      name: "Main store",
      nameAr: "المخزن الرئيسي",
      kind: "المخزن الرئيسي",
      department: "المخازن",
      status: "نشط",
      notes: "سطر مثال — امسحه قبل الرفع",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("store-locations-template.csv")
      .send(body);
  },
);

router.post(
  "/locations/import",
  requirePermission("inventory", "create"),
  validate({ body: StoreItemsImportBody }),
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
        { key: "code", headerAr: "كود المخزن" },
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
          .select({
            id: storeLocationsTable.id,
            code: storeLocationsTable.code,
          })
          .from(storeLocationsTable);
        const idByCode = new Map(existing.map((s) => [s.code, s.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: LocationRow; id?: number }[] = [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: LocationRow = {
            code: (values["كود المخزن"] ?? "").trim(),
            name: (values["الاسم"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            kind: (values["النوع"] ?? "").trim(),
            department: (values["الإدارة"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود المخزن", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود المخزن",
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

          if (row.kind && !KIND_BY_AR[row.kind]) {
            issues.push(
              issue(
                line,
                "النوع",
                `Unknown kind "${row.kind}". Use one of: ${Object.keys(
                  KIND_BY_AR,
                ).join(", ")}.`,
                `نوع غير معروف: ${row.kind}. استخدم: ${Object.keys(
                  KIND_BY_AR,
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
              kind: KIND_BY_AR[item.row.kind] ?? "main",
              department: item.row.department,
              status: STATUS_BY_AR[item.row.status] ?? "active",
              notes: item.row.notes,
              updatedAt: new Date(),
            };
            if (item.id) {
              await tenantDb
                .update(storeLocationsTable)
                .set(values)
                .where(eq(storeLocationsTable.id, item.id));
            } else {
              await tenantDb.insert(storeLocationsTable).values(values);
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
          action: `Imported store locations: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "inventory",
          entityType: "store_location",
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
