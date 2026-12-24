/**
 * Restaurant · recipes: what one portion of a menu item takes from the store.
 *
 * The person who writes the menu need not hold the store's permissions, so the
 * items and stores to pick from come with the recipe itself, names and units
 * only.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  menuItemsTable,
  menuRecipeLinesTable,
  storeItemsTable,
  storeLocationsTable,
  withTenant,
} from "@workspace/db";
import { asc, eq, inArray } from "drizzle-orm";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams, MenuRecipeBody } from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { recipeCost } from "../../lib/menu-stock.js";
import { Refusal } from "../../lib/refusal.js";
import { requireProperty } from "../accounting/statements.js";
import { actorOf } from "../procurement/shared.js";

const router: Router = Router();

async function readRecipe(tenantDb: any, id: number) {
  const [item] = await tenantDb
    .select({
      id: menuItemsTable.id,
      code: menuItemsTable.code,
      price: menuItemsTable.price,
      recipeCost,
    })
    .from(menuItemsTable)
    .where(eq(menuItemsTable.id, id));
  if (!item) throw new Refusal(404, "menu item not found", "الصنف غير موجود");
  const lines = await tenantDb
    .select({
      storeItemId: menuRecipeLinesTable.storeItemId,
      quantity: menuRecipeLinesTable.quantity,
      code: storeItemsTable.code,
      name: storeItemsTable.name,
      nameAr: storeItemsTable.nameAr,
      unit: storeItemsTable.unit,
      unitCost: storeItemsTable.unitCost,
    })
    .from(menuRecipeLinesTable)
    .innerJoin(
      storeItemsTable,
      eq(storeItemsTable.id, menuRecipeLinesTable.storeItemId),
    )
    .where(eq(menuRecipeLinesTable.menuItemId, id))
    .orderBy(asc(menuRecipeLinesTable.id));
  return { ...item, lines };
}

/** What a recipe and an outlet can pick from. */
router.get(
  "/menu/store-options",
  requirePermission("restaurant", "manage_menu"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, async (tenantDb) => ({
        items: await tenantDb
          .select({
            id: storeItemsTable.id,
            code: storeItemsTable.code,
            name: storeItemsTable.name,
            nameAr: storeItemsTable.nameAr,
            unit: storeItemsTable.unit,
            unitCost: storeItemsTable.unitCost,
          })
          .from(storeItemsTable)
          .where(eq(storeItemsTable.status, "active"))
          .orderBy(asc(storeItemsTable.name)),
        stores: await tenantDb
          .select({
            id: storeLocationsTable.id,
            code: storeLocationsTable.code,
            name: storeLocationsTable.name,
            nameAr: storeLocationsTable.nameAr,
          })
          .from(storeLocationsTable)
          .where(eq(storeLocationsTable.status, "active"))
          .orderBy(asc(storeLocationsTable.name)),
      }));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/menu/items/:id/recipe",
  requirePermission("restaurant", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, (tenantDb) =>
        readRecipe(tenantDb, Number(req.params.id)),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/menu/items/:id/recipe",
  requirePermission("restaurant", "manage_menu"),
  validate({ params: IdParams, body: MenuRecipeBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const { lines } = MenuRecipeBody.parse(req.body);
      const data = await withTenant(propertyId, async (tenantDb) => {
        const [item] = await tenantDb
          .select({ id: menuItemsTable.id })
          .from(menuItemsTable)
          .where(eq(menuItemsTable.id, id))
          .for("update");
        if (!item)
          throw new Refusal(404, "menu item not found", "الصنف غير موجود");
        const wanted = lines.map((line) => line.storeItemId);
        const known = wanted.length
          ? await tenantDb
              .select({ id: storeItemsTable.id })
              .from(storeItemsTable)
              .where(inArray(storeItemsTable.id, wanted))
          : [];
        if (known.length !== wanted.length)
          throw new Refusal(
            400,
            "one of the ingredients is not in the store's items",
            "واحد من المكونات مش موجود في أصناف المخزن",
          );
        await tenantDb
          .delete(menuRecipeLinesTable)
          .where(eq(menuRecipeLinesTable.menuItemId, id));
        if (lines.length)
          await tenantDb.insert(menuRecipeLinesTable).values(
            lines.map((line) => ({
              menuItemId: id,
              storeItemId: line.storeItemId,
              quantity: line.quantity.toFixed(4),
            })),
          );
        return readRecipe(tenantDb, id);
      });
      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Saved the recipe of ${data.code}: ${lines.length} ingredient(s)`,
        module: "restaurant",
        entityType: "menu_item",
        entityId: id,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
