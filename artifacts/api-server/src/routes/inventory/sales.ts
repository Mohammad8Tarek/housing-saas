/**
 * Inventory · what the restaurant sold and the store did not have.
 *
 * A sale takes its ingredients by itself. When the shelf is short on paper the
 * rest waits here, and is taken once the goods are received or counted.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { withTenant } from "@workspace/db";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { soldNotTaken, takeWhatIsDue } from "../../lib/menu-stock.js";
import { requireProperty } from "../accounting/statements.js";
import { actorOf } from "../procurement/shared.js";
import { logRefusedMoves } from "./shared.js";

const router: Router = Router();

router.get(
  "/sold-not-taken",
  requirePermission("inventory", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, soldNotTaken);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/sold-not-taken/take",
  requirePermission("inventory", "issue"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const actor = actorOf(req);
      const { moves, left } = await withTenant(propertyId, async (tenantDb) => {
        const moves = [];
        for (const row of await soldNotTaken(tenantDb))
          moves.push(
            ...(await takeWhatIsDue(tenantDb, [row.itemId], row.locationId, {
              actor,
            })),
          );
        return { moves, left: await soldNotTaken(tenantDb) };
      });
      const context = {
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
      };
      if (moves.length)
        await logActivity({
          ...context,
          action: `Took ${moves.length} item(s) sold earlier out of the store`,
          module: "inventory",
          entityType: "stock_move",
          entityId: moves[0].move.id,
        });
      await logRefusedMoves(context, moves);
      res.json({ success: true, moved: moves.length, data: left });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
