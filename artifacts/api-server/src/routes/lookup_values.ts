import { Router } from "express";
import { withTenant, lookupValuesTable } from "@workspace/db";
import { eq, and, inArray } from "drizzle-orm";
import { getTenantId } from "../lib/request-utils.js";
import {
  requireAuth,
  requireAnyPermission,
} from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import { IdParams } from "../validation/common.js";
import {
  BulkLookupBody,
  CreateLookupBody,
  ListLookupQuery,
  UpdateLookupBody,
} from "../validation/schemas.js";
import { broadcastToProperty } from "../lib/websocket.js";
import { wrap as cacheWrap } from "../lib/ttl-cache.js";
import { invalidateLookupCache } from "../lib/lookup-cache.js";
import { translateLookup, hasArabic } from "../lib/bilingual-translator.js";
import { logger } from "../lib/logger.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../lib/csv.js";

const router: Router = Router();

// ─── GET /lookup-values & /lookup_values ─────────────────────────────────────
router.get(
  ["/lookup-values", "/lookup_values"],
  requireAuth,
  validate({ query: ListLookupQuery }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    const category = req.query.category as string | undefined;
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }

    // Reference data: cached for 5 minutes and invalidated on every write below.
    const values = await cacheWrap(
      `lookup:${propertyId}:${category ?? "all"}`,
      () =>
        withTenant(propertyId, async (tenantDb) => {
          const conditions: any[] = [];
          if (category)
            conditions.push(eq(lookupValuesTable.category, category));

          const results = await tenantDb
            .select()
            .from(lookupValuesTable)
            .where(conditions.length ? and(...conditions) : undefined)
            .orderBy(lookupValuesTable.sortOrder, lookupValuesTable.value);

          return results.map((v) => ({ ...v, propertyId }));
        }),
    );

    res.json(values);
  },
);

// ─── POST /lookup-values & /lookup_values ────────────────────────────────────
router.post(
  ["/lookup-values", "/lookup_values"],
  requireAnyPermission(
    ["settings", "create"],
    ["settings", "manage_organization"],
    ["settings", "manage_room_types"],
  ),
  validate({ body: CreateLookupBody }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    let { category, value, valueAr, parentValue, extraValue, sortOrder } =
      req.body;
    if (!propertyId || !category || (!value && !valueAr)) {
      res.status(400).json({ error: "Missing fields", errorAr: "حقول ناقصة" });
      return;
    }

    let val = String(value || "").trim();
    let valAr = String(valueAr || "").trim();

    if (hasArabic(val) && !valAr) {
      valAr = val;
      val = translateLookup(category, valAr, "en");
    } else if (!val && valAr) {
      val = translateLookup(category, valAr, "en");
    } else if (!valAr && val) {
      valAr = translateLookup(category, val, "ar");
    }

    const [created] = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .insert(lookupValuesTable)
        .values({
          category,
          value: val,
          valueAr: valAr || "",
          parentValue: parentValue ?? null,
          extraValue: extraValue ?? null,
          sortOrder: sortOrder ?? 0,
        } as any)
        .returning();
    });

    broadcastToProperty(propertyId, { module: "settings", action: "updated" });
    invalidateLookupCache();
    res.status(201).json({ ...created, propertyId });
  },
);

// ─── POST /lookup-values/bulk & /lookup_values/bulk ───────────────────────────
router.post(
  ["/lookup-values/bulk", "/lookup_values/bulk"],
  requireAnyPermission(
    ["settings", "create"],
    ["settings", "manage_organization"],
    ["settings", "manage_room_types"],
  ),
  validate({ body: BulkLookupBody }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    const { items } = req.body;
    if (!propertyId || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({
        error: "معرّف الفندق وقائمة أصناف غير فارغة مطلوبان",
        errorEn: "propertyId and non-empty items array required",
      });
      return;
    }

    try {
      const result = await withTenant(propertyId, async (tenantDb) => {
        const categories = Array.from(
          new Set(
            items
              .map((i: any) => String(i.category || "").trim())
              .filter(Boolean),
          ),
        );
        const existing = categories.length
          ? await tenantDb
              .select()
              .from(lookupValuesTable)
              .where(inArray(lookupValuesTable.category, categories))
          : [];

        // Map key: `${category}:::${value.toLowerCase()}:::${(parentValue||'').toLowerCase()}`
        const existingMap = new Map<string, any>();
        for (const row of existing) {
          const k = `${row.category.toLowerCase()}:::${row.value.trim().toLowerCase()}:::${(row.parentValue || "").trim().toLowerCase()}`;
          existingMap.set(k, row);
        }

        let insertedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        for (const item of items) {
          const category = String(item.category || "").trim();
          let value = String(item.value || "").trim();
          let valueAr = String(item.valueAr || "").trim();
          const parentValue = item.parentValue
            ? String(item.parentValue).trim()
            : null;
          const extraValue = item.extraValue
            ? String(item.extraValue).trim()
            : null;
          const sortOrder =
            typeof item.sortOrder === "number" ? item.sortOrder : 0;

          if (!category || (!value && !valueAr)) {
            skippedCount++;
            continue;
          }

          if (hasArabic(value) && !valueAr) {
            valueAr = value;
            value = translateLookup(category, valueAr, "en");
          } else if (!value && valueAr) {
            value = translateLookup(category, valueAr, "en");
          } else if (!valueAr && value) {
            valueAr = translateLookup(category, value, "ar");
          }

          const k = `${category.toLowerCase()}:::${value.toLowerCase()}:::${(parentValue || "").toLowerCase()}`;
          const existingRow = existingMap.get(k);

          const normExtra = extraValue ? extraValue.trim() : null;

          if (existingRow) {
            let needsUpdate = false;
            const updatePayload: Record<string, any> = {};
            const normExistingExtra = existingRow.extraValue
              ? String(existingRow.extraValue).trim()
              : null;

            if (normExtra !== null && normExtra !== normExistingExtra) {
              updatePayload.extraValue = normExtra;
              needsUpdate = true;
            }
            if (
              valueAr &&
              (!existingRow.valueAr || existingRow.valueAr.trim() !== valueAr)
            ) {
              updatePayload.valueAr = valueAr;
              needsUpdate = true;
            }
            if (existingRow.disabled) {
              updatePayload.disabled = false;
              needsUpdate = true;
            }

            if (needsUpdate) {
              await tenantDb
                .update(lookupValuesTable)
                .set(updatePayload)
                .where(eq(lookupValuesTable.id, existingRow.id));
              if (normExtra !== null) existingRow.extraValue = normExtra;
              if (valueAr) existingRow.valueAr = valueAr;
              existingRow.disabled = false;
              updatedCount++;
            } else {
              skippedCount++;
            }
          } else {
            const [created] = await tenantDb
              .insert(lookupValuesTable)
              .values({
                category,
                value,
                valueAr: valueAr || "",
                parentValue,
                extraValue: normExtra,
                sortOrder,
                disabled: false,
              } as any)
              .returning();

            existingMap.set(k, created);
            insertedCount++;
          }
        }

        return {
          success: true,
          insertedCount,
          updatedCount,
          skippedCount,
          total: items.length,
        };
      });

      broadcastToProperty(propertyId, {
        module: "settings",
        action: "updated",
      });
      invalidateLookupCache();
      res.json(result);
    } catch (err: any) {
      logger.error({ err }, "Error in /lookup-values/bulk");
      res
        .status(500)
        .json({ error: err.message || "Failed to bulk import lookup values" });
    }
  },
);

// ─── PATCH /lookup-values/:id & /lookup_values/:id ───────────────────────────
router.patch(
  ["/lookup-values/:id", "/lookup_values/:id"],
  requireAnyPermission(
    ["settings", "edit"],
    ["settings", "manage_organization"],
    ["settings", "manage_room_types"],
  ),
  validate({ params: IdParams, body: UpdateLookupBody }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }

    const id = parseInt(String(req.params.id));
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid id", errorAr: "معرّف غير صالح" });
      return;
    }

    const { value, valueAr, parentValue, extraValue, disabled, sortOrder } =
      req.body;
    const updateData: Record<string, any> = {};

    if (value !== undefined) updateData.value = String(value).trim();
    if (valueAr !== undefined) updateData.valueAr = String(valueAr).trim();
    if (sortOrder !== undefined)
      updateData.sortOrder = parseInt(String(sortOrder));
    if (extraValue !== undefined) {
      updateData.extraValue =
        extraValue === null || extraValue === "" ? null : String(extraValue);
    }
    if (parentValue !== undefined) {
      if (
        parentValue === null ||
        parentValue === "" ||
        parentValue === "null"
      ) {
        updateData.parentValue = null;
      } else {
        updateData.parentValue = String(parentValue);
      }
    }
    if (disabled !== undefined) updateData.disabled = Boolean(disabled);

    if (Object.keys(updateData).length === 0) {
      res.status(400).json({
        error: "No fields to update",
        errorAr: "لا توجد حقول للتحديث",
      });
      return;
    }

    const updated = await withTenant(propertyId, async (tenantDb) => {
      const [result] = await tenantDb
        .update(lookupValuesTable)
        .set(updateData)
        .where(eq(lookupValuesTable.id, id))
        .returning();
      return result;
    });

    if (!updated) {
      res.status(404).json({ error: "Not found", errorAr: "غير موجود" });
      return;
    }

    broadcastToProperty(propertyId, { module: "settings", action: "updated" });
    invalidateLookupCache();
    res.json({ ...updated, propertyId });
  },
);

// ─── DELETE /lookup-values/:id & /lookup_values/:id ──────────────────────────
router.delete(
  ["/lookup-values/:id", "/lookup_values/:id"],
  requireAnyPermission(
    ["settings", "delete"],
    ["settings", "manage_organization"],
    ["settings", "manage_room_types"],
  ),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }

    const id = parseInt(String(req.params.id));
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid id", errorAr: "معرّف غير صالح" });
      return;
    }

    await withTenant(propertyId, async (tenantDb) => {
      await tenantDb
        .delete(lookupValuesTable)
        .where(eq(lookupValuesTable.id, id));
    });

    broadcastToProperty(propertyId, { module: "settings", action: "updated" });
    invalidateLookupCache();
    res.sendStatus(204);
  },
);

// ─── Import and export: the lists every picker is built from ─────────────────
//
// Room types, classifications, bed types, views, departments, job titles and
// nationalities. They feed every dropdown in the app, so a duplicate here is
// not a cosmetic problem: three "maintenance" departments are what put three
// maintenance lines in a report. A row whose value matches an existing one in
// any case, with stray spaces or with doubled spaces inside, is refused and
// named by line.

type LookupRow = {
  category: string;
  value: string;
  valueAr: string;
  parent: string;
  sortOrder: string;
  disabled: string;
};

const LOOKUP_COLUMNS: CsvColumn<LookupRow>[] = [
  {
    key: "category",
    headerAr: "الفئة",
    headerEn: "Category",
    value: (r) => r.category,
  },
  {
    key: "value",
    headerAr: "القيمة",
    headerEn: "Value",
    value: (r) => r.value,
  },
  {
    key: "valueAr",
    headerAr: "الاسم العربي",
    headerEn: "Arabic name",
    value: (r) => r.valueAr,
  },
  {
    key: "parent",
    headerAr: "الأصل",
    headerEn: "Parent",
    value: (r) => r.parent,
  },
  {
    key: "sortOrder",
    headerAr: "الترتيب",
    headerEn: "Order",
    value: (r) => r.sortOrder,
  },
  {
    key: "disabled",
    headerAr: "معطّل",
    headerEn: "Disabled",
    value: (r) => r.disabled,
  },
];

const CATEGORY_BY_AR: Record<string, string> = {
  الإدارة: "department",
  "المسمى الوظيفي": "job_title",
  "نوع الغرفة": "room_type",
  "تصنيف الغرفة": "room_classification",
  "نوع السرير": "bed_type",
  "إطلالة الغرفة": "room_view",
  الجنسية: "nationality",
  department: "department",
  job_title: "job_title",
  room_type: "room_type",
  room_classification: "room_classification",
  bed_type: "bed_type",
  room_view: "room_view",
  nationality: "nationality",
};

const CATEGORY_TO_AR: Record<string, string> = {
  department: "الإدارة",
  job_title: "المسمى الوظيفي",
  room_type: "نوع الغرفة",
  room_classification: "تصنيف الغرفة",
  bed_type: "نوع السرير",
  room_view: "إطلالة الغرفة",
  nationality: "الجنسية",
};

/** Trim, lower-case and collapse inner spaces: "Sunrise  Suite" is "sunrise suite". */
function normaliseValue(value: string): string {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

router.get(
  "/lookup-values/export.csv",
  requireAnyPermission(["settings", "export"], ["settings", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }
    const category = String(req.query.category ?? "").trim();
    try {
      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(lookupValuesTable)
          .where(
            category ? eq(lookupValuesTable.category, category) : undefined,
          ),
      );
      const body = toCsv(
        rows
          .sort(
            (a, b) =>
              a.category.localeCompare(b.category) ||
              a.sortOrder - b.sortOrder ||
              a.value.localeCompare(b.value),
          )
          .map((r) => ({
            category: CATEGORY_TO_AR[r.category] ?? r.category,
            value: r.value,
            valueAr: r.valueAr ?? "",
            parent: r.parentValue ?? "",
            sortOrder: String(r.sortOrder ?? 0),
            disabled: r.disabled ? "نعم" : "لا",
          })),
        LOOKUP_COLUMNS,
      );
      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `lookup-values-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      logger.error({ err }, "[lookup-values/export] Error");
      res.status(500).json({ error: "تعذّر تصدير القوائم" });
    }
  },
);

router.get(
  "/lookup-values/import-template.csv",
  requireAnyPermission(["settings", "view"], ["settings", "create"]),
  async (_req, res): Promise<void> => {
    const body = csvTemplate(LOOKUP_COLUMNS, {
      category: "نوع الغرفة",
      value: "Deluxe",
      valueAr: "ديلوكس",
      parent: "",
      sortOrder: "1",
      disabled: "لا",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("lookup-values-template.csv")
      .send(body);
  },
);

router.post(
  "/lookup-values/import",
  requireAnyPermission(
    ["settings", "create"],
    ["settings", "manage_organization"],
    ["settings", "manage_room_types"],
  ),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }
    try {
      const body = req.body as { csv?: string; dryRun?: boolean };
      const dryRun = body.dryRun !== false;
      const parsed = parseCsv(String(body.csv ?? ""));
      const missing = missingColumns(parsed.headers, LOOKUP_COLUMNS);
      if (missing.length) {
        res.status(400).json({
          error: "الأعمدة الناقصة: " + missing.join("، "),
          errorEn: "Missing columns: " + missing.join(", "),
          issues: missing.map((column) =>
            issue(1, column, "This column is required.", "هذا العمود مطلوب."),
          ),
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const existing = await tenantDb.select().from(lookupValuesTable);
        const taken = new Set(
          existing.map((r) => `${r.category}|${normaliseValue(r.value)}`),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          line: number;
          category: string;
          value: string;
          valueAr: string;
          parentValue: string | null;
          sortOrder: number;
          disabled: boolean;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const row: LookupRow = {
            category: (values["الفئة"] ?? "").trim(),
            value: (values["القيمة"] ?? "").trim(),
            valueAr: (values["الاسم العربي"] ?? "").trim(),
            parent: (values["الأصل"] ?? "").trim(),
            sortOrder: (values["الترتيب"] ?? "").trim(),
            disabled: (values["معطّل"] ?? "").trim(),
          };
          let ok = true;

          const category = CATEGORY_BY_AR[row.category];
          if (!row.category) {
            issues.push(
              issue(line, "الفئة", "Category is required.", "الفئة مطلوبة."),
            );
            ok = false;
          } else if (!category) {
            issues.push(
              issue(
                line,
                "الفئة",
                `Unknown category "${row.category}". Use: ${Object.keys(
                  CATEGORY_BY_AR,
                ).join(", ")}.`,
                `فئة غير معروفة: ${row.category}. استخدم: ${Object.keys(
                  CATEGORY_BY_AR,
                ).join("، ")}.`,
              ),
            );
            ok = false;
          }

          if (!row.value) {
            issues.push(
              issue(line, "القيمة", "Value is required.", "القيمة مطلوبة."),
            );
            ok = false;
          } else if (category) {
            const key = `${category}|${normaliseValue(row.value)}`;
            if (taken.has(key)) {
              issues.push(
                issue(
                  line,
                  "القيمة",
                  `"${row.value}" already exists in this list (names are compared ignoring case and extra spaces).`,
                  `"${row.value}" موجود بالفعل في هذه القائمة (المقارنة تتجاهل حالة الأحرف والمسافات الزائدة).`,
                ),
              );
              ok = false;
            } else {
              // A duplicate later in the same file must not slip through.
              taken.add(key);
            }
          }

          const order = row.sortOrder === "" ? 0 : Number(row.sortOrder);
          if (!Number.isFinite(order) || !Number.isInteger(order)) {
            issues.push(
              issue(
                line,
                "الترتيب",
                "Order must be a whole number.",
                "الترتيب لازم يكون رقماً صحيحاً.",
              ),
            );
            ok = false;
          }

          if (ok && category) {
            accepted.push({
              line,
              category,
              value: row.value,
              valueAr: row.valueAr,
              parentValue: row.parent || null,
              sortOrder: order,
              disabled: ["نعم", "yes", "true", "1"].includes(
                row.disabled.toLowerCase(),
              ),
            });
          }
        }

        if (!dryRun && accepted.length > 0) {
          await tenantDb.insert(lookupValuesTable).values(
            accepted.map((row) => ({
              category: row.category,
              value: row.value,
              valueAr: row.valueAr || null,
              parentValue: row.parentValue,
              sortOrder: row.sortOrder,
              disabled: row.disabled,
            })) as any,
          );
        }

        return {
          total: parsed.rows.length,
          toCreate: accepted.length,
          toUpdate: 0,
          issues,
        };
      });

      if (!dryRun) {
        // The lists feed every picker, so the cache has to drop as soon as they
        // change - the same rule every other lookup write follows.
        invalidateLookupCache();
        broadcastToProperty(propertyId, {
          module: "settings",
          action: "updated",
        });
      }
      res.json(result);
    } catch (err) {
      logger.error({ err }, "[lookup-values/import] Error");
      res
        .status(500)
        .json({ error: "تعذّر استيراد القوائم", errorEn: "Import failed" });
    }
  },
);

export default router;
