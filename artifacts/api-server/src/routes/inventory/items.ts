/**
 * Inventory · store items and store locations.
 *
 * Two masters that the ledger points at: the items a hotel store actually
 * carries (amenities, cleaning chemicals, linen, engineering spares, F&B,
 * stationery) and the stores themselves (main store, housekeeping, engineering,
 * F&B). Neither holds a quantity — the quantity is the sum of the ledger's
 * moves — but both carry the settings the ledger and the low-stock report need:
 * unit, minimum level, unit cost and the store an item normally lives in.
 *
 * Items and locations that already have movements cannot be deleted: deleting
 * them would leave ledger rows pointing at nothing, which is exactly the
 * history a stock audit needs. They are deactivated instead.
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
  stockMovesTable,
} from "@workspace/db";
import { and, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf, money } from "../procurement/shared.js";
import { stockValueAggregate } from "./shared.js";

const router: Router = Router();

const onHandQuantity = sql<string>`coalesce(sum(${stockMovesTable.quantity}), 0)`;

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

const optionalId = z
  .union([z.coerce.number().int().positive(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v === "" || v === null ? undefined : v));

/**
 * The categories the product can name. The screens render a label for these
 * and nothing else, so a free-text category from the API lands on an Arabic
 * screen as a raw English code (an item saved as "general" read exactly that).
 * The sheet import already refuses unknown categories; the form path did not.
 */
const ITEM_CATEGORIES = [
  "amenities",
  "cleaning",
  "linen",
  "engineering_spares",
  "fnb",
  "stationery",
  "safety",
  "other",
] as const;

const ITEM_CATEGORY_BY_AR: Record<string, (typeof ITEM_CATEGORIES)[number]> = {
  "مستلزمات الغرف": "amenities",
  نظافة: "cleaning",
  بياضات: "linen",
  "قطع غيار": "engineering_spares",
  "أغذية ومشروبات": "fnb",
  قرطاسية: "stationery",
  سلامة: "safety",
  أخرى: "other",
};

const categoryField = z
  .string()
  .trim()
  .max(60)
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value === "") return undefined;
    const key = ITEM_CATEGORY_BY_AR[value] ?? value;
    if (!(ITEM_CATEGORIES as readonly string[]).includes(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "تصنيف غير معروف: استخدم أحد التصنيفات المعروضة في الشاشة",
      });
      return z.NEVER;
    }
    return key;
  });

const StoreItemBody = z
  .object({
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(200),
    nameAr: z.string().trim().max(200).optional(),
    category: categoryField,
    unit: z.string().trim().max(20).optional(),
    minLevel: z.coerce.number().min(0).max(1_000_000).optional(),
    maxLevel: z.coerce.number().min(0).max(1_000_000).optional(),
    unitCost: z.coerce.number().min(0).max(1_000_000_000).optional(),
    defaultLocationId: optionalId,
    costCenterId: optionalId,
    notes: z.string().trim().max(1000).optional(),
  })
  .passthrough();

/** The reorder point sits under the most the store should hold. */
const levelsInOrder: [
  (b: Record<string, unknown>) => boolean,
  { path: string[]; message: string; params: { ar: string } },
] = [
  (b) => !(Number(b.maxLevel) > 0 && Number(b.minLevel) > Number(b.maxLevel)),
  {
    path: ["maxLevel"],
    message: "The maximum level is below the minimum level.",
    params: { ar: "الحد الأقصى أقل من الحد الأدنى." },
  },
];

const UpdateStoreItemBody = StoreItemBody.partial()
  .extend({ status: z.enum(["active", "inactive"]).optional() })
  .passthrough();

const StoreLocationBody = z
  .object({
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(200),
    nameAr: z.string().trim().max(200).optional(),
    kind: z
      .enum([
        "main",
        "housekeeping",
        "engineering",
        "fnb",
        "front_office",
        "other",
      ])
      .optional(),
    department: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .passthrough();

const UpdateStoreLocationBody = StoreLocationBody.partial()
  .extend({ status: z.enum(["active", "inactive"]).optional() })
  .passthrough();

const ListItemsQuery = z
  .object({
    search: z.string().trim().max(120).optional(),
    category: z.string().trim().max(60).optional(),
    status: z.string().trim().max(20).optional(),
    page: z.coerce.number().int().min(1).max(100_000).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  })
  .passthrough();

// ─── Store locations ──────────────────────────────────────────────────────

router.get(
  "/locations",
  requirePermission("inventory", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(storeLocationsTable)
          .orderBy(desc(storeLocationsTable.status), storeLocationsTable.code),
      );

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * One store, opened. A store is a place stock sits, so its page answers the two
 * questions the list cannot: what is in it now, and what moved through it.
 * Both are asked for by location on the server, so a busy store's history is
 * not cut short by a page of results that starts somewhere else.
 */
router.get(
  "/locations/:id",
  requirePermission("inventory", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const found = await withTenant(propertyId, async (tenantDb) => {
        const [location] = await tenantDb
          .select()
          .from(storeLocationsTable)
          .where(eq(storeLocationsTable.id, id))
          .limit(1);
        if (!location) return null;

        // On hand at this store: the store's own movements summed per item, the
        // same arithmetic /stock does, narrowed to the one location.
        const balances = await tenantDb
          .select({
            itemId: stockMovesTable.itemId,
            onHand:
              sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
                Number,
              ),
            value: stockValueAggregate,
            lastMoveAt: sql<string>`max(${stockMovesTable.movedAt})`,
          })
          .from(stockMovesTable)
          .where(eq(stockMovesTable.locationId, id))
          .groupBy(stockMovesTable.itemId);

        const items = await tenantDb
          .select({
            id: storeItemsTable.id,
            code: storeItemsTable.code,
            name: storeItemsTable.name,
            nameAr: storeItemsTable.nameAr,
            category: storeItemsTable.category,
            unit: storeItemsTable.unit,
            minLevel: storeItemsTable.minLevel,
            unitCost: storeItemsTable.unitCost,
            status: storeItemsTable.status,
          })
          .from(storeItemsTable);

        const itemById = new Map(items.map((item) => [item.id, item]));

        return {
          location,
          stock: balances
            .map((balance) => {
              const item = itemById.get(balance.itemId);
              const onHand = Number(balance.onHand ?? 0);
              const minLevel = Number(item?.minLevel ?? 0);
              return {
                itemId: balance.itemId,
                itemCode: item?.code ?? "",
                itemName: item?.name ?? "",
                itemNameAr: item?.nameAr ?? "",
                category: item?.category ?? "",
                unit: item?.unit ?? "",
                unitCost: Number(item?.unitCost ?? 0),
                status: item?.status ?? "",
                onHand,
                minLevel,
                belowMin: minLevel > 0 && onHand < minLevel,
                value: Number(balance.value ?? 0),
                lastMoveAt: balance.lastMoveAt,
              };
            })
            // A store that has moved an item in and back out holds zero of it;
            // an empty row is noise, so only stock actually on hand is listed.
            .filter((row) => row.onHand !== 0)
            .sort((a, b) => a.itemCode.localeCompare(b.itemCode)),
        };
      });

      if (!found) {
        res.status(404).json({
          success: false,
          message: "المخزن غير موجود",
          messageEn: "Store not found",
        });
        return;
      }

      res.json({ success: true, data: found });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/locations",
  requirePermission("inventory", "create"),
  validate({ body: StoreLocationBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as z.infer<typeof StoreLocationBody>;
      const actor = actorOf(req);

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(storeLocationsTable)
          .values({
            code: body.code,
            name: body.name,
            nameAr: body.nameAr ?? "",
            kind: body.kind ?? "main",
            department: body.department ?? "",
            notes: body.notes ?? "",
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Created store ${created.code}`,
        module: "inventory",
        entityType: "store_location",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/locations/:id",
  requirePermission("inventory", "edit"),
  validate({ params: IdParams, body: UpdateStoreLocationBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as z.infer<typeof UpdateStoreLocationBody>;
      const actor = actorOf(req);

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(storeLocationsTable)
          .set({ ...body, updatedAt: new Date() })
          .where(eq(storeLocationsTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "المخزن غير موجود",
          messageEn: "Store not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Updated store ${updated.code}`,
        module: "inventory",
        entityType: "store_location",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/locations/:id",
  requirePermission("inventory", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [used] = await tenantDb
          .select({ moves: count() })
          .from(stockMovesTable)
          .where(eq(stockMovesTable.locationId, id));
        if (Number(used?.moves ?? 0) > 0) return { error: "in_use" as const };

        const [row] = await tenantDb
          .delete(storeLocationsTable)
          .where(eq(storeLocationsTable.id, id))
          .returning();
        return row ? { deleted: row } : { error: "not_found" as const };
      });

      if ("error" in result && result.error === "in_use") {
        res.status(409).json({
          success: false,
          message: "هذا المخزن عليه حركات مخزون، أوقفه بدل حذفه",
          messageEn:
            "This store already has stock movements - deactivate it instead",
        });
        return;
      }
      if ("error" in result) {
        res.status(404).json({
          success: false,
          message: "المخزن غير موجود",
          messageEn: "Store not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Deleted store ${result.deleted.code}`,
        module: "inventory",
        entityType: "store_location",
        entityId: result.deleted.id,
      });

      res.json({ success: true, data: { id } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Store items ──────────────────────────────────────────────────────────

/**
 * One item, for its own page. Without this the page could only be served by the
 * list, which answers with a page of items and would have shown "not found" for
 * a record that exists.
 */
router.get(
  "/items/:id",
  requirePermission("inventory", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const row = await withTenant(propertyId, async (tenantDb) => {
        const [found] = await tenantDb
          .select()
          .from(storeItemsTable)
          .where(eq(storeItemsTable.id, id));
        return found ?? null;
      });

      if (!row) {
        res.status(404).json({
          success: false,
          message: "الصنف غير موجود",
          messageEn: "Item not found",
        });
        return;
      }
      res.json({ success: true, data: row });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/items",
  requirePermission("inventory", "view"),
  validate({ query: ListItemsQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const query = req.query as z.infer<typeof ListItemsQuery>;

      const filters: SQL[] = [];
      if (query.search) {
        const like = `%${query.search}%`;
        const match = or(
          ilike(storeItemsTable.name, like),
          ilike(storeItemsTable.code, like),
          ilike(storeItemsTable.nameAr, like),
        );
        if (match) filters.push(match);
      }
      if (query.category) {
        filters.push(eq(storeItemsTable.category, query.category));
      }
      if (query.status) {
        filters.push(eq(storeItemsTable.status, query.status));
      }

      // The items screen pages with `page`; without it every item comes back
      // (the move, transfer and purchase pickers rely on that).
      const page = query.page ?? null;
      const limit = query.limit ?? 25;
      const where = filters.length ? and(...filters) : undefined;

      const { rows, total } = await withTenant(propertyId, async (tenantDb) => {
        const base = tenantDb
          .select({
            id: storeItemsTable.id,
            code: storeItemsTable.code,
            name: storeItemsTable.name,
            nameAr: storeItemsTable.nameAr,
            category: storeItemsTable.category,
            unit: storeItemsTable.unit,
            minLevel: storeItemsTable.minLevel,
            maxLevel: storeItemsTable.maxLevel,
            unitCost: storeItemsTable.unitCost,
            defaultLocationId: storeItemsTable.defaultLocationId,
            costCenterId: storeItemsTable.costCenterId,
            status: storeItemsTable.status,
            notes: storeItemsTable.notes,
            createdAt: storeItemsTable.createdAt,
            onHand:
              sql<number>`(select ${onHandQuantity} from ${stockMovesTable} where ${stockMovesTable.itemId} = ${storeItemsTable.id})`.mapWith(
                Number,
              ),
          })
          .from(storeItemsTable)
          .where(where)
          .orderBy(storeItemsTable.code, storeItemsTable.id);
        const found = page
          ? await base.limit(limit).offset((page - 1) * limit)
          : await base;
        const [counted] = page
          ? await tenantDb
              .select({ total: count() })
              .from(storeItemsTable)
              .where(where)
          : [{ total: found.length }];
        return { rows: found, total: Number(counted?.total ?? 0) };
      });

      res.json({
        success: true,
        data: rows,
        pagination: { total, page: page ?? 1, limit: page ? limit : total },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/items",
  requirePermission("inventory", "create"),
  validate({ body: StoreItemBody.refine(...levelsInOrder) }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as z.infer<typeof StoreItemBody>;
      const actor = actorOf(req);

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(storeItemsTable)
          .values({
            code: body.code,
            name: body.name,
            nameAr: body.nameAr ?? "",
            category: body.category ?? "other",
            unit: body.unit ?? "pcs",
            minLevel: money(body.minLevel ?? 0),
            maxLevel: money(body.maxLevel ?? 0),
            unitCost: money(body.unitCost ?? 0),
            defaultLocationId: body.defaultLocationId ?? null,
            costCenterId: body.costCenterId ?? null,
            notes: body.notes ?? "",
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Created store item ${created.code}`,
        module: "inventory",
        entityType: "store_item",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/items/:id",
  requirePermission("inventory", "edit"),
  validate({
    params: IdParams,
    body: UpdateStoreItemBody.refine(...levelsInOrder),
  }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as z.infer<typeof UpdateStoreItemBody>;
      const actor = actorOf(req);

      const patch: Record<string, unknown> = { updatedAt: new Date() };
      for (const key of [
        "code",
        "name",
        "nameAr",
        "category",
        "unit",
        "notes",
        "status",
      ] as const) {
        if (body[key] !== undefined) patch[key] = body[key];
      }
      for (const key of ["minLevel", "maxLevel", "unitCost"] as const) {
        if (body[key] !== undefined) patch[key] = money(body[key]);
      }
      if (body.defaultLocationId !== undefined) {
        patch.defaultLocationId = body.defaultLocationId ?? null;
      }
      if (body.costCenterId !== undefined) {
        patch.costCenterId = body.costCenterId ?? null;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        // While the store holds the item its cost is the average of what was
        // paid for it. A typed cost only matters before the first receipt.
        if (patch.unitCost !== undefined) {
          const [held] = await tenantDb
            .select({ quantity: onHandQuantity })
            .from(stockMovesTable)
            .where(eq(stockMovesTable.itemId, id));
          if (Number(held?.quantity ?? 0) > 0) delete patch.unitCost;
        }
        const [row] = await tenantDb
          .update(storeItemsTable)
          .set(patch)
          .where(eq(storeItemsTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "Store item not found",
          messageAr: "صنف المخزن غير موجود",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Updated store item ${updated.code}`,
        module: "inventory",
        entityType: "store_item",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/items/:id",
  requirePermission("inventory", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [used] = await tenantDb
          .select({ moves: count() })
          .from(stockMovesTable)
          .where(eq(stockMovesTable.itemId, id));
        if (Number(used?.moves ?? 0) > 0) return { error: "in_use" as const };

        const [row] = await tenantDb
          .delete(storeItemsTable)
          .where(eq(storeItemsTable.id, id))
          .returning();
        return row ? { deleted: row } : { error: "not_found" as const };
      });

      if ("error" in result && result.error === "in_use") {
        res.status(409).json({
          success: false,
          message: "هذا الصنف عليه حركات مخزون، أوقفه بدل حذفه",
          messageEn:
            "This item already has stock movements - deactivate it instead",
        });
        return;
      }
      if ("error" in result) {
        res.status(404).json({
          success: false,
          message: "Store item not found",
          messageAr: "صنف المخزن غير موجود",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Deleted store item ${result.deleted.code}`,
        module: "inventory",
        entityType: "store_item",
        entityId: result.deleted.id,
      });

      res.json({ success: true, data: { id } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
