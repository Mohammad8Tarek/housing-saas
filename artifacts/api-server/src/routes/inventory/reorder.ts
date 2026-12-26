/**
 * The reorder signal — an item that has fallen to its minimum should ask to be
 * bought, not sit in a list for someone to notice.
 *
 * The store already knows the two halves: /stock says what is on hand against
 * each item's minimum level, and the procurement side can raise a purchase
 * request. This joins them: one read that says what to buy and how much, and
 * one write that turns those items into a draft purchase request with the
 * item's own cost, unit and quantity on each line.
 *
 * It deliberately raises a *purchase request*, not a store requisition: a
 * requisition is a department asking the store for what is already there, and
 * an item below its minimum is the opposite of that — there is nothing left to
 * ask for, so the hotel has to buy.
 *
 * A line carries the store item id, so an item already on an open request is
 * not asked for twice while the first one is still moving through approval.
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
  stockMovesTable,
  purchaseRequestsTable,
  purchaseRequestItemsTable,
} from "@workspace/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf, documentNumber, money, num } from "../procurement/shared.js";

const router: Router = Router();

/** The request statuses that still mean "we are buying this". */
const OPEN_REQUEST_STATUSES = ["draft", "submitted", "approved"];

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * How much to buy. To the maximum when the item has one, otherwise to twice
 * the minimum, and never less than the gap itself: a store that buys exactly
 * the minimum is back on this list tomorrow.
 */
function suggestedQuantity(
  onHand: number,
  minLevel: number,
  maxLevel: number,
): number {
  const target = maxLevel > 0 ? maxLevel : minLevel * 2;
  return round2(Math.max(target - onHand, minLevel - onHand, 1));
}

/**
 * What is below its minimum, with what is already on order.
 *
 * `onHand` is the sum of the store's own moves, the same number /stock shows,
 * so the two screens can never disagree about an item.
 */
async function reorderLines(
  tenantDb: any,
  locationId: number | null,
): Promise<
  Array<{
    itemId: number;
    code: string;
    name: string;
    nameAr: string;
    category: string;
    unit: string;
    unitCost: number;
    minLevel: number;
    maxLevel: number;
    onHand: number;
    shortfall: number;
    suggestedQuantity: number;
    suggestedValue: number;
    onOpenRequest: boolean;
    openRequestId: number | null;
  }>
> {
  const moveFilter = locationId
    ? sql`${stockMovesTable.locationId} = ${locationId}`
    : sql`true`;
  const balances = await tenantDb
    .select({
      itemId: stockMovesTable.itemId,
      onHand:
        sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
          Number,
        ),
    })
    .from(stockMovesTable)
    .where(moveFilter)
    .groupBy(stockMovesTable.itemId);

  const items = await tenantDb
    .select({
      id: storeItemsTable.id,
      code: storeItemsTable.code,
      name: storeItemsTable.name,
      nameAr: storeItemsTable.nameAr,
      category: storeItemsTable.category,
      unit: storeItemsTable.unit,
      unitCost: storeItemsTable.unitCost,
      minLevel: storeItemsTable.minLevel,
      maxLevel: storeItemsTable.maxLevel,
      status: storeItemsTable.status,
    })
    .from(storeItemsTable);

  const openLines = await tenantDb
    .select({
      requestId: purchaseRequestItemsTable.requestId,
      storeItemId: purchaseRequestItemsTable.storeItemId,
    })
    .from(purchaseRequestItemsTable)
    .innerJoin(
      purchaseRequestsTable,
      eq(purchaseRequestsTable.id, purchaseRequestItemsTable.requestId),
    )
    .where(
      and(
        inArray(purchaseRequestsTable.status, OPEN_REQUEST_STATUSES),
        sql`${purchaseRequestItemsTable.storeItemId} is not null`,
      ),
    );
  const openByItem = new Map<number, number>();
  for (const line of openLines) {
    if (line.storeItemId && !openByItem.has(line.storeItemId)) {
      openByItem.set(line.storeItemId, line.requestId);
    }
  }

  const onHandByItem = new Map<number, number>();
  for (const balance of balances) {
    onHandByItem.set(balance.itemId, num(balance.onHand));
  }

  const out = [];
  for (const item of items) {
    if (item.status !== "active") continue;
    const minLevel = num(item.minLevel);
    if (minLevel <= 0) continue;
    const onHand = onHandByItem.get(item.id) ?? 0;
    if (onHand >= minLevel) continue;
    const maxLevel = num(item.maxLevel);
    const quantity = suggestedQuantity(onHand, minLevel, maxLevel);
    const unitCost = num(item.unitCost);
    out.push({
      itemId: item.id,
      code: item.code,
      name: item.name,
      nameAr: item.nameAr,
      category: item.category,
      unit: item.unit,
      unitCost,
      minLevel,
      maxLevel,
      onHand,
      shortfall: round2(minLevel - onHand),
      suggestedQuantity: quantity,
      suggestedValue: round2(quantity * unitCost),
      onOpenRequest: openByItem.has(item.id),
      openRequestId: openByItem.get(item.id) ?? null,
    });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

router.get(
  "/reorder-suggestions",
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
      const locationId = req.query.locationId
        ? Number(req.query.locationId)
        : null;
      const rows = await withTenant(propertyId, (tenantDb) =>
        reorderLines(
          tenantDb,
          locationId && locationId > 0 ? locationId : null,
        ),
      );
      const toBuy = rows.filter((row) => !row.onOpenRequest);
      res.json({
        success: true,
        data: {
          items: rows,
          totals: {
            belowMinimum: rows.length,
            toBuy: toBuy.length,
            onOpenRequest: rows.length - toBuy.length,
            suggestedValue: round2(
              toBuy.reduce((sum, row) => sum + row.suggestedValue, 0),
            ),
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const RaiseBody = z.object({
  // Empty means "everything below its minimum that is not already on order".
  itemIds: z.array(z.number().int().positive()).optional(),
  locationId: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  department: z.string().trim().max(120).optional(),
  costCenterId: z.number().int().positive().nullable().optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  neededByDate: z.string().trim().max(20).optional(),
});

router.post(
  "/reorder",
  requirePermission("inventory", "edit"),
  validate({ body: RaiseBody }),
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
      const body = req.body as z.infer<typeof RaiseBody>;
      const actor = actorOf(req);

      const out = await withTenant(propertyId, async (tenantDb) => {
        const rows = await reorderLines(tenantDb, body.locationId ?? null);
        const wanted = body.itemIds?.length
          ? rows.filter((row) => body.itemIds!.includes(row.itemId))
          : rows;
        const lines = wanted.filter((row) => !row.onOpenRequest);

        if (!lines.length) {
          return {
            refused: true as const,
            status: 409,
            message: rows.length
              ? "كل الأصناف التي وصلت إلى الحد الأدنى موجودة بالفعل على طلب شراء مفتوح"
              : "لا يوجد أي صنف وصل إلى الحد الأدنى، فلا حاجة إلى طلب شراء",
            messageEn: rows.length
              ? "Every item below its minimum is already on an open purchase request"
              : "No item is below its minimum, so there is nothing to order",
          };
        }

        const total = round2(
          lines.reduce((sum, row) => sum + row.suggestedValue, 0),
        );
        const [header] = await tenantDb
          .insert(purchaseRequestsTable)
          .values({
            title: body.title ?? `طلب شراء تلقائي: أصناف تحت الحد الأدنى`,
            department: body.department ?? "",
            costCenterId: body.costCenterId ?? null,
            priority: body.priority ?? "normal",
            neededByDate: body.neededByDate ?? "",
            currency: "EGP",
            totalAmount: money(total),
            notes: `أُنشئ من إشارة إعادة الطلب: ${lines.length} صنف تحت الحد الأدنى`,
            status: "draft",
            requestedByUserId: actor.userId,
            requestedByName: actor.name,
          })
          .returning();
        const requestNumber = documentNumber("PR", header.id);
        await tenantDb
          .update(purchaseRequestsTable)
          .set({ requestNumber })
          .where(eq(purchaseRequestsTable.id, header.id));

        await tenantDb.insert(purchaseRequestItemsTable).values(
          lines.map((row, index) => ({
            requestId: header.id,
            storeItemId: row.itemId,
            description: `${row.code} — ${row.nameAr || row.name}`,
            unit: row.unit,
            quantity: String(row.suggestedQuantity),
            unitPrice: String(row.unitCost),
            lineTotal: String(row.suggestedValue),
            notes: `الرصيد ${row.onHand} والحد الأدنى ${row.minLevel}`,
            sortOrder: index,
          })),
        );

        return {
          refused: false as const,
          requestId: header.id,
          requestNumber,
          lines: lines.length,
          totalAmount: total,
          items: lines.map((row) => ({
            itemId: row.itemId,
            code: row.code,
            quantity: row.suggestedQuantity,
            unitCost: row.unitCost,
          })),
        };
      });

      if (out.refused) {
        res.status(out.status).json({
          success: false,
          message: out.message,
          messageEn: out.messageEn,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Created purchase request ${out.requestNumber} from the reorder signal`,
        module: "inventory",
        entityType: "purchase_request",
        entityId: out.requestId,
      });

      res.status(201).json({ success: true, data: out });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
