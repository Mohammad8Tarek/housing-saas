/**
 * Restaurant · import and export.
 *
 * The menu is the thing worth importing: a hotel arrives with a price list in
 * Excel, not with a menu typed by hand. Checks are exported and never imported
 * - a check is a financial document, and a spreadsheet is not a till.
 *
 * Same two-step contract as the members importer: validate every row and return
 * a plan with line, column and reason, then commit exactly that plan.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  restaurantOutletsTable,
  menuItemsTable,
  menuCategoriesTable,
  restaurantChecksTable,
} from "@workspace/db";
import { and, desc, eq, sql } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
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
import { validate } from "../../middlewares/validate.js";
import {
  MenuItemsImportBody,
  RestaurantOutletQuery,
} from "../../validation/schemas.js";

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

type MenuRow = {
  code: string;
  nameAr: string;
  nameEn: string;
  category: string;
  price: string;
  cost: string;
  itemKind: string;
  isAvailable: string;
};

const MENU_COLUMNS: CsvColumn<MenuRow>[] = [
  { key: "code", headerAr: "الكود", headerEn: "Code", value: (r) => r.code },
  {
    key: "nameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Name (Arabic)",
    value: (r) => r.nameAr,
  },
  {
    key: "nameEn",
    headerAr: "الاسم بالإنجليزية",
    headerEn: "Name (English)",
    value: (r) => r.nameEn,
  },
  {
    key: "category",
    headerAr: "التصنيف",
    headerEn: "Category",
    value: (r) => r.category,
  },
  { key: "price", headerAr: "السعر", headerEn: "Price", value: (r) => r.price },
  { key: "cost", headerAr: "التكلفة", headerEn: "Cost", value: (r) => r.cost },
  {
    key: "itemKind",
    headerAr: "النوع",
    headerEn: "Kind",
    value: (r) => r.itemKind,
  },
  {
    key: "isAvailable",
    headerAr: "متاح",
    headerEn: "Available",
    value: (r) => r.isAvailable,
  },
];

const KIND_BY_AR: Record<string, string> = {
  طعام: "food",
  مشروب: "beverage",
  خدمة: "service",
  أخرى: "other",
  food: "food",
  beverage: "beverage",
  service: "service",
  other: "other",
};

const KIND_TO_AR: Record<string, string> = {
  food: "طعام",
  beverage: "مشروب",
  service: "خدمة",
  other: "أخرى",
};

const YES = ["نعم", "yes", "true", "1", "y"];
const NO = ["لا", "no", "false", "0", "n"];

// ─── Menu export / template ───────────────────────────────────────────────

router.get(
  "/menu/items/export.csv",
  requirePermission("restaurant", "export"),
  validate({ query: RestaurantOutletQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const outletId = req.query.outletId ? Number(req.query.outletId) : null;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const items = await tenantDb
          .select({
            code: menuItemsTable.code,
            nameAr: menuItemsTable.nameAr,
            nameEn: menuItemsTable.nameEn,
            price: menuItemsTable.price,
            cost: menuItemsTable.cost,
            itemKind: menuItemsTable.itemKind,
            isAvailable: menuItemsTable.isAvailable,
            categoryNameAr: menuCategoriesTable.nameAr,
          })
          .from(menuItemsTable)
          .leftJoin(
            menuCategoriesTable,
            eq(menuCategoriesTable.id, menuItemsTable.categoryId),
          )
          .where(outletId ? eq(menuItemsTable.outletId, outletId) : undefined)
          .orderBy(menuItemsTable.code);

        return items.map((item) => ({
          code: item.code,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          category: item.categoryNameAr ?? "",
          price: String(item.price),
          cost: String(item.cost),
          itemKind: KIND_TO_AR[item.itemKind] ?? item.itemKind,
          isAvailable: item.isAvailable ? "نعم" : "لا",
        }));
      });

      res
        .type("text/csv; charset=utf-8")
        .attachment(`menu-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(toCsv(rows, MENU_COLUMNS));
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/menu/items/template.csv",
  requirePermission("restaurant", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(MENU_COLUMNS, {
      code: "MNU-001",
      nameAr: "شوربة عدس",
      nameEn: "Lentil soup",
      category: "شوربات",
      price: "85.00",
      cost: "22.00",
      itemKind: "طعام",
      isAvailable: "نعم",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("menu-template.csv")
      .send(body);
  },
);

// ─── Menu import ──────────────────────────────────────────────────────────

router.post(
  "/menu/items/import",
  requirePermission("restaurant", "manage_menu"),
  validate({ body: MenuItemsImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as {
        csv?: string;
        outletId?: number;
        dryRun?: boolean;
      };
      if (!body.csv || !body.outletId) {
        res.status(400).json({
          success: false,
          message: "ملف CSV والمنفذ مطلوبان",
          messageEn: "csv and outletId are required",
        });
        return;
      }
      const dryRun = body.dryRun !== false;
      const outletId = Number(body.outletId);

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "code", headerAr: "الكود" },
        { key: "nameAr", headerAr: "الاسم بالعربية" },
        { key: "nameEn", headerAr: "الاسم بالإنجليزية" },
        { key: "price", headerAr: "السعر" },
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

      const issues: ImportIssue[] = [];
      const rows: MenuRow[] = [];
      const seenCodes = new Set<string>();

      for (const { line, values } of parsed.rows) {
        const row: MenuRow = {
          code: values["الكود"] ?? "",
          nameAr: values["الاسم بالعربية"] ?? "",
          nameEn: values["الاسم بالإنجليزية"] ?? "",
          category: values["التصنيف"] ?? "",
          price: values["السعر"] ?? "0",
          cost: values["التكلفة"] ?? "0",
          itemKind: values["النوع"] ?? "طعام",
          isAvailable: values["متاح"] ?? "نعم",
        };

        if (!row.code) issues.push(issue(line, "الكود", "Required.", "مطلوب."));
        if (!row.nameAr)
          issues.push(issue(line, "الاسم بالعربية", "Required.", "مطلوب."));
        if (!row.nameEn)
          issues.push(issue(line, "الاسم بالإنجليزية", "Required.", "مطلوب."));
        if (Number.isNaN(Number(row.price)))
          issues.push(
            issue(line, "السعر", "Must be a number.", "لازم يكون رقماً."),
          );
        if (Number.isNaN(Number(row.cost)))
          issues.push(
            issue(line, "التكلفة", "Must be a number.", "لازم يكون رقماً."),
          );
        if (row.code && seenCodes.has(row.code))
          issues.push(
            issue(
              line,
              "الكود",
              "The same code appears twice in the file.",
              "نفس الكود مكرر في الملف.",
            ),
          );
        seenCodes.add(row.code);

        const kind = KIND_BY_AR[row.itemKind.trim()] ?? null;
        if (!kind)
          issues.push(
            issue(
              line,
              "النوع",
              `Unknown kind "${row.itemKind}" - use food, beverage, service or other.`,
              `النوع "${row.itemKind}" غير معروف — استخدم طعام أو مشروب أو خدمة أو أخرى.`,
            ),
          );
        else row.itemKind = kind;

        const available = row.isAvailable.trim().toLowerCase();
        if (YES.includes(available)) row.isAvailable = "yes";
        else if (NO.includes(available)) row.isAvailable = "no";
        else
          issues.push(
            issue(line, "متاح", "Use yes or no.", "استخدم نعم أو لا."),
          );

        rows.push(row);
      }

      const existing = await withTenant(propertyId, async (tenantDb) => {
        const items = await tenantDb
          .select({ code: menuItemsTable.code })
          .from(menuItemsTable)
          .where(eq(menuItemsTable.outletId, outletId));
        const categories = await tenantDb
          .select()
          .from(menuCategoriesTable)
          .where(eq(menuCategoriesTable.outletId, outletId));
        return {
          codes: new Set(items.map((i) => i.code)),
          categories,
        };
      });

      const toCreate = rows.filter((r) => !existing.codes.has(r.code));
      const toUpdate = rows.filter((r) => existing.codes.has(r.code));

      const plan = {
        total: parsed.rows.length,
        toCreate: toCreate.length,
        toUpdate: toUpdate.length,
        issues,
        dryRun,
      };

      if (dryRun || issues.length > 0) {
        res.json({ success: true, data: plan });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        let created = 0;
        let updated = 0;

        // a category named in the file that does not exist yet is created, so a
        // price list from Excel lands with its sections intact
        const categoryByName = new Map(
          existing.categories.map((c) => [c.nameAr.trim(), c.id]),
        );

        for (const row of rows) {
          let categoryId: number | null = null;
          const categoryName = row.category.trim();
          if (categoryName) {
            const found = categoryByName.get(categoryName);
            if (found) {
              categoryId = found;
            } else {
              const [category] = await tenantDb
                .insert(menuCategoriesTable)
                .values({
                  outletId,
                  nameAr: categoryName,
                  nameEn: categoryName,
                  sortOrder: 0,
                })
                .returning();
              categoryId = category.id;
              categoryByName.set(categoryName, category.id);
            }
          }

          const values = {
            outletId,
            categoryId,
            code: row.code,
            nameAr: row.nameAr,
            nameEn: row.nameEn,
            price: row.price,
            cost: row.cost,
            itemKind: row.itemKind,
            isAvailable: row.isAvailable === "yes",
          };

          if (existing.codes.has(row.code)) {
            await tenantDb
              .update(menuItemsTable)
              .set(values)
              .where(
                and(
                  eq(menuItemsTable.outletId, outletId),
                  eq(menuItemsTable.code, row.code),
                ),
              );
            updated++;
          } else {
            await tenantDb.insert(menuItemsTable).values(values);
            created++;
          }
        }

        return { created, updated };
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Imported menu items from CSV: ${result.created} created, ${result.updated} updated`,
        module: "restaurant",
        entityType: "menu_item",
      });

      res.json({ success: true, data: { ...plan, ...result, dryRun: false } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Checks export ────────────────────────────────────────────────────────

router.get(
  "/checks/export.csv",
  requirePermission("restaurant", "export"),
  validate({ query: RestaurantOutletQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");
      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            checkNumber: restaurantChecksTable.checkNumber,
            outletNameAr: restaurantOutletsTable.nameAr,
            serviceKind: restaurantChecksTable.serviceKind,
            guests: restaurantChecksTable.guests,
            roomLabel: restaurantChecksTable.roomLabel,
            waiterName: restaurantChecksTable.waiterName,
            status: restaurantChecksTable.status,
            subtotal: restaurantChecksTable.subtotal,
            discountAmount: restaurantChecksTable.discountAmount,
            serviceCharge: restaurantChecksTable.serviceCharge,
            taxAmount: restaurantChecksTable.taxAmount,
            total: restaurantChecksTable.total,
            paymentMethod: restaurantChecksTable.paymentMethod,
            openedAt: restaurantChecksTable.openedAt,
            settledAt: restaurantChecksTable.settledAt,
          })
          .from(restaurantChecksTable)
          .innerJoin(
            restaurantOutletsTable,
            eq(restaurantOutletsTable.id, restaurantChecksTable.outletId),
          )
          .where(
            status === "all"
              ? undefined
              : eq(restaurantChecksTable.status, status),
          )
          .orderBy(desc(restaurantChecksTable.openedAt))
          .limit(5000),
      );

      const columns: CsvColumn<(typeof rows)[number]>[] = [
        {
          key: "checkNumber",
          headerAr: "الفاتورة",
          headerEn: "Check",
          value: (r) => r.checkNumber ?? "",
        },
        {
          key: "outlet",
          headerAr: "المنفذ",
          headerEn: "Outlet",
          value: (r) => r.outletNameAr,
        },
        {
          key: "serviceKind",
          headerAr: "نوع الخدمة",
          headerEn: "Service",
          value: (r) => r.serviceKind,
        },
        {
          key: "guests",
          headerAr: "الأغطية",
          headerEn: "Covers",
          value: (r) => r.guests,
        },
        {
          key: "roomLabel",
          headerAr: "الغرفة",
          headerEn: "Room",
          value: (r) => r.roomLabel,
        },
        {
          key: "waiter",
          headerAr: "الويتر",
          headerEn: "Waiter",
          value: (r) => r.waiterName,
        },
        {
          key: "status",
          headerAr: "الحالة",
          headerEn: "Status",
          value: (r) => r.status,
        },
        {
          key: "subtotal",
          headerAr: "المجموع",
          headerEn: "Subtotal",
          value: (r) => r.subtotal,
        },
        {
          key: "discount",
          headerAr: "الخصم",
          headerEn: "Discount",
          value: (r) => r.discountAmount,
        },
        {
          key: "service",
          headerAr: "الخدمة",
          headerEn: "Service charge",
          value: (r) => r.serviceCharge,
        },
        {
          key: "tax",
          headerAr: "الضريبة",
          headerEn: "Tax",
          value: (r) => r.taxAmount,
        },
        {
          key: "total",
          headerAr: "الإجمالي",
          headerEn: "Total",
          value: (r) => r.total,
        },
        {
          key: "payment",
          headerAr: "الدفع",
          headerEn: "Payment",
          value: (r) => r.paymentMethod,
        },
        {
          key: "openedAt",
          headerAr: "وقت الفتح",
          headerEn: "Opened",
          value: (r) => String(r.openedAt ?? ""),
        },
        {
          key: "settledAt",
          headerAr: "وقت الحساب",
          headerEn: "Settled",
          value: (r) => String(r.settledAt ?? ""),
        },
      ];

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `restaurant-checks-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(toCsv(rows, columns));
    } catch (err) {
      next(err);
    }
  },
);

export default router;
