/**
 * Inventory module — the hotel store.
 *
 * Mounted at /api/inventory and property-scoped like the rest of the ERP: the
 * request carries the property id and every query runs inside withTenant(), so
 * the store tables live in that property's own schema.
 *
 * The three screens are the two masters and the ledger:
 *   /items      what the store carries (item master, unit, minimum level)
 *   /locations  the stores themselves (main, housekeeping, engineering, F&B)
 *   /moves      every movement, one row each, with the balance it produced
 * plus /stock (on-hand per item per store) and /summary (the landing numbers).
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
import { sql } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import dataRouter from "./data.js";
import itemsRouter from "./items.js";
import movesRouter from "./moves.js";
import reorderRouter from "./reorder.js";
import requisitionsRouter from "./requisitions.js";
import booksRouter from "./books.js";
import salesRouter from "./sales.js";
import { stockValueAggregate } from "./shared.js";

const router: Router = Router();

router.use("/", reorderRouter);

/**
 * One number the store landing page needs and the two sub-routers do not own:
 * how much stock is sitting in the property right now, per store.
 */
router.get(
  "/overview",
  requirePermission("inventory", "view"),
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

      const data = await withTenant(propertyId, async (tenantDb) => {
        const byLocation = await tenantDb
          .select({
            locationId: stockMovesTable.locationId,
            locationName: storeLocationsTable.name,
            locationKind: storeLocationsTable.kind,
            onHand:
              sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
                Number,
              ),
            value: stockValueAggregate,
          })
          .from(stockMovesTable)
          .innerJoin(
            storeLocationsTable,
            sql`${storeLocationsTable.id} = ${stockMovesTable.locationId}`,
          )
          .groupBy(
            stockMovesTable.locationId,
            storeLocationsTable.name,
            storeLocationsTable.kind,
          );

        const [items] = await tenantDb
          .select({
            total: sql<number>`count(*)`.mapWith(Number),
            active:
              sql<number>`count(*) filter (where ${storeItemsTable.status} = 'active')`.mapWith(
                Number,
              ),
          })
          .from(storeItemsTable);

        return { byLocation, items };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// Import and export come first: /items/export.csv must not be read as /items/:id.
router.use(dataRouter);
router.use(itemsRouter);
router.use(movesRouter);
router.use(booksRouter);
router.use(salesRouter);
router.use("/requisitions", requisitionsRouter);

export default router;
