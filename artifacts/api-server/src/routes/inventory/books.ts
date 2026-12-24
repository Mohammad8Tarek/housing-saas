/**
 * Inventory · what the store holds against what the books say it holds.
 *
 * Every movement posts itself the moment it is written (postMoveToLedger). Two
 * things can still leave the two apart: movements written before stock reached
 * the books, and postings the books refused. This says how much of each there
 * is, and brings the first group in with one opening entry.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { stockMovesTable, storeItemsTable, withTenant } from "@workspace/db";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { hotelToday } from "../../lib/business-date.js";
import { lockLedger, postToLedger } from "../../lib/ledger.js";
import {
  OPENING_BALANCE_ACCOUNT,
  stockAccounts,
} from "../../lib/ledger-postings.js";
import { getTenantId } from "../../lib/request-utils.js";
import { actorOf, money } from "../procurement/shared.js";
import { signedMoveValue } from "./shared.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (propertyId) return propertyId;
  res.status(400).json({
    success: false,
    message: "معرّف الفندق مطلوب",
    messageEn: "propertyId required",
  });
  return null;
}

const olderThanTheBooks = and(
  eq(stockMovesTable.beforeLedger, true),
  isNull(stockMovesTable.glEntryId),
);

/** The value of the older movements, on the stock account each belongs to. */
async function openingValue(tenantDb: any): Promise<Map<string, number>> {
  const rows: Array<{ category: string; value: number }> = await tenantDb
    .select({
      category: storeItemsTable.category,
      value: sql<number>`coalesce(sum(${signedMoveValue}), 0)`.mapWith(Number),
    })
    .from(stockMovesTable)
    .innerJoin(storeItemsTable, eq(storeItemsTable.id, stockMovesTable.itemId))
    .where(olderThanTheBooks)
    .groupBy(storeItemsTable.category);
  const byAccount = new Map<string, number>();
  for (const row of rows) {
    const { stock } = stockAccounts(row.category);
    byAccount.set(stock, (byAccount.get(stock) ?? 0) + row.value);
  }
  return byAccount;
}

router.get(
  "/books",
  requirePermission("inventory", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, async (tenantDb) => {
        const opening = await openingValue(tenantDb);
        const [refused] = await tenantDb
          .select({
            moves: sql<number>`count(*)`.mapWith(Number),
          })
          .from(stockMovesTable)
          .where(
            and(
              eq(stockMovesTable.beforeLedger, false),
              isNull(stockMovesTable.glEntryId),
              notInArray(stockMovesTable.kind, ["transfer_in", "transfer_out"]),
              sql`${stockMovesTable.value} <> 0`,
            ),
          );
        return {
          openingValue: Number(
            money([...opening.values()].reduce((sum, value) => sum + value, 0)),
          ),
          refusedMoves: refused?.moves ?? 0,
        };
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/books/opening",
  requirePermission("accounting", "post"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        // The lock makes a second press wait, and then find nothing left.
        await lockLedger(tenantDb);
        const moves = await tenantDb
          .select({ id: stockMovesTable.id })
          .from(stockMovesTable)
          .where(olderThanTheBooks);
        const opening = [...(await openingValue(tenantDb))].filter(
          ([, value]) => Number(money(value)) !== 0,
        );
        if (opening.length === 0) return null;

        const total = opening.reduce((sum, [, value]) => sum + value, 0);
        const side = (value: number) =>
          value > 0 ? { debit: money(value) } : { credit: money(-value) };
        const ledger = await postToLedger(tenantDb, {
          entryDate: hotelToday(),
          descriptionAr: "رصيد افتتاحي للمخزون",
          descriptionEn: "Opening stock",
          sourceType: "inventory",
          lines: [
            ...opening.map(([accountCode, value]) => ({
              accountCode,
              ...side(value),
            })),
            { accountCode: OPENING_BALANCE_ACCOUNT, ...side(-total) },
          ],
        });
        if (ledger.posted)
          await tenantDb
            .update(stockMovesTable)
            .set({ glEntryId: ledger.entryId })
            .where(
              inArray(
                stockMovesTable.id,
                moves.map((move) => move.id),
              ),
            );
        return ledger;
      });

      if (!result?.posted) {
        res.status(409).json({
          success: false,
          message: result
            ? `لم يُرحّل: ${result.reasonAr}`
            : "لا توجد حركات قديمة خارج الدفاتر",
          messageEn: result
            ? `Not posted: ${result.reason}`
            : "There are no older movements outside the books",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Posted opening stock as ${result.entryNo}`,
        module: "inventory",
        entityType: "gl_entry",
        entityId: result.entryId,
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
