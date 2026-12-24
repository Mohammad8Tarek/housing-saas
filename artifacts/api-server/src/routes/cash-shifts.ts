/**
 * Cash drawers. Someone who takes money opens a shift with the float they were
 * given, every sale they make lands in it, and closing it compares the count
 * with what should be there. A difference is posted to the books on its own
 * account, so the till never drifts away from the drawer.
 *
 * Opening, moving and closing your own drawer needs only the right to take
 * money. Everyone's drawers are for whoever reads the accounts, and closing
 * somebody else's is for whoever posts to them.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { cashMovementsTable, cashShiftsTable, withTenant } from "@workspace/db";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import {
  mayHere,
  requireAnyPermission,
  requirePermission,
} from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import {
  CloseCashShiftBody,
  IdParams,
  MoveCashBody,
  OpenCashShiftBody,
} from "../validation/schemas.js";
import { logActivity, postingRefusalFields } from "../lib/activity-logger.js";
import { hotelToday } from "../lib/business-date.js";
import { expectedCash } from "../lib/cash-drawer.js";
import { postToLedger } from "../lib/ledger.js";
import { cashDifferencePosting } from "../lib/ledger-postings.js";
import { Refusal } from "../lib/refusal.js";
import { requireProperty } from "./accounting/statements.js";
import { actorOf, documentNumber, money } from "./procurement/shared.js";

const router: Router = Router();

const TAKES_MONEY: Parameters<typeof requireAnyPermission> = [
  ["front_office", "collect"],
  ["front_office", "refund"],
  ["restaurant", "settle"],
  ["restaurant", "void_check"],
  ["memberships", "collect"],
  ["memberships", "refund"],
  ["sports", "collect"],
  ["sports", "refund"],
  ["accounting", "post"],
];

type Handler = (
  req: Request,
  res: Response,
  propertyId: number,
) => Promise<void>;
const inHotel =
  (handler: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (propertyId) await handler(req, res, propertyId);
    } catch (err) {
      next(err);
    }
  };

const totalsByMethod = (tenantDb: any, shiftId: number) =>
  tenantDb
    .select({
      method: cashMovementsTable.method,
      currency: cashMovementsTable.currency,
      total: sql<number>`sum(${cashMovementsTable.amount})`.mapWith(Number),
      lines: count(),
    })
    .from(cashMovementsTable)
    .where(eq(cashMovementsTable.shiftId, shiftId))
    .groupBy(cashMovementsTable.method, cashMovementsTable.currency)
    .orderBy(cashMovementsTable.method, cashMovementsTable.currency);

const movementsOf = (tenantDb: any, shiftId: number) =>
  tenantDb
    .select()
    .from(cashMovementsTable)
    .where(eq(cashMovementsTable.shiftId, shiftId))
    .orderBy(desc(cashMovementsTable.id))
    .limit(500);

/** The open shift, held so nothing is sold into it while it changes. */
async function lockOpenShift(tenantDb: any, req: Request, action: string) {
  const [shift] = await tenantDb
    .select()
    .from(cashShiftsTable)
    .where(eq(cashShiftsTable.id, Number(req.params.id)))
    .for("update");
  if (!shift) throw new Refusal(404, "shift not found", "الوردية غير موجودة");
  if (
    shift.userId !== actorOf(req).userId &&
    !mayHere(req, "accounting", "post")
  )
    throw new Refusal(
      403,
      `this drawer is ${shift.userName}'s; ${action} it needs the accounting post permission`,
      `الخزينة دي باسم ${shift.userName}، والتعامل معاها محتاج صلاحية ترحيل القيود`,
    );
  if (shift.status !== "open")
    throw new Refusal(409, "this shift is already closed", "الوردية دي مقفولة");
  return shift;
}

/** The caller's own open drawer, or null. */
router.get(
  "/cash-shifts/current",
  requireAnyPermission(...TAKES_MONEY, ["accounting", "view"]),
  inHotel(async (req, res, propertyId) => {
    const data = await withTenant(propertyId, async (tenantDb) => {
      const [shift] = await tenantDb
        .select()
        .from(cashShiftsTable)
        .where(
          and(
            eq(cashShiftsTable.userId, actorOf(req).userId ?? 0),
            eq(cashShiftsTable.status, "open"),
          ),
        );
      if (!shift) return null;
      return {
        ...shift,
        totals: await totalsByMethod(tenantDb, shift.id),
        movements: await movementsOf(tenantDb, shift.id),
      };
    });
    res.json({ success: true, data });
  }),
);

/** Everyone's drawers, newest first, and the money taken outside any. */
router.get(
  "/cash-shifts",
  requirePermission("accounting", "view"),
  inHotel(async (req, res, propertyId) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const out = await withTenant(propertyId, async (tenantDb) => {
      const data = await tenantDb
        .select()
        .from(cashShiftsTable)
        .orderBy(desc(cashShiftsTable.id))
        .limit(limit)
        .offset((page - 1) * limit);
      const [all] = await tenantDb
        .select({ total: count() })
        .from(cashShiftsTable);
      const outside = await tenantDb
        .select()
        .from(cashMovementsTable)
        .where(
          and(
            isNull(cashMovementsTable.shiftId),
            eq(cashMovementsTable.method, "cash"),
          ),
        )
        .orderBy(desc(cashMovementsTable.id))
        .limit(50);
      return { data, total: all.total, outside };
    });
    res.json({ success: true, page, limit, ...out });
  }),
);

router.get(
  "/cash-shifts/:id",
  requireAnyPermission(...TAKES_MONEY, ["accounting", "view"]),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const id = Number(req.params.id);
    const data = await withTenant(propertyId, async (tenantDb) => {
      const [shift] = await tenantDb
        .select()
        .from(cashShiftsTable)
        .where(eq(cashShiftsTable.id, id));
      // Someone else's drawer answers as if it were not there.
      const mine = shift?.userId === actorOf(req).userId;
      const reader = mayHere(req, "accounting", "view");
      if (!shift || (!mine && !reader))
        throw new Refusal(404, "shift not found", "الوردية غير موجودة");
      return {
        ...shift,
        // Before the count, only the accounts see what the drawer should hold.
        expectedCash:
          shift.status === "open"
            ? reader
              ? money(await expectedCash(tenantDb, shift))
              : null
            : shift.expectedCash,
        totals: await totalsByMethod(tenantDb, id),
        movements: await movementsOf(tenantDb, id),
      };
    });
    res.json({ success: true, data });
  }),
);

router.post(
  "/cash-shifts/open",
  requireAnyPermission(...TAKES_MONEY),
  validate({ body: OpenCashShiftBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    if (!actor.userId)
      throw new Refusal(401, "sign in first", "سجّل الدخول الأول");
    const shift = await withTenant(propertyId, async (tenantDb) => {
      const [created] = await tenantDb
        .insert(cashShiftsTable)
        .values({
          userId: actor.userId!,
          userName: actor.name,
          openingFloat: money(req.body.openingFloat),
        })
        .onConflictDoNothing()
        .returning();
      if (!created)
        throw new Refusal(
          409,
          "you already have an open shift; close it first",
          "عندك وردية مفتوحة، اقفلها الأول",
        );
      const [numbered] = await tenantDb
        .update(cashShiftsTable)
        .set({ shiftNumber: documentNumber("SH", created.id) })
        .where(eq(cashShiftsTable.id, created.id))
        .returning();
      return numbered;
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Opened cash shift ${shift.shiftNumber} with ${shift.openingFloat}`,
      actionType: "CREATE",
      module: "accounting",
      entityType: "cash_shift",
      entityId: shift.id,
    });
    res.status(201).json({ success: true, data: shift });
  }),
);

/** Cash to the safe, or more float from it. Both are the hotel's own cash. */
router.post(
  "/cash-shifts/:id/movements",
  requireAnyPermission(...TAKES_MONEY),
  validate({ params: IdParams, body: MoveCashBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const { kind, amount, note } = MoveCashBody.parse(req.body);
    const shift = await withTenant(propertyId, async (tenantDb) => {
      const open = await lockOpenShift(tenantDb, req, "changing");
      if (kind === "drop" && amount > (await expectedCash(tenantDb, open)))
        throw new Refusal(
          409,
          "that is more than the drawer holds",
          "المبلغ أكبر من الموجود في الخزينة",
        );
      await tenantDb.insert(cashMovementsTable).values({
        shiftId: open.id,
        userId: actor.userId,
        userName: actor.name,
        method: "cash",
        amount: money(kind === "drop" ? -amount : amount),
        sourceType: kind,
        note,
      });
      return open;
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `${kind === "drop" ? "Moved to the safe" : "Added to the float"} ${money(amount)} on shift ${shift.shiftNumber}`,
      module: "accounting",
      entityType: "cash_shift",
      entityId: shift.id,
      details: note || undefined,
    });
    res.status(201).json({ success: true });
  }),
);

router.post(
  "/cash-shifts/:id/close",
  requireAnyPermission(...TAKES_MONEY),
  validate({ params: IdParams, body: CloseCashShiftBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const { countedCash, note } = CloseCashShiftBody.parse(req.body);
    const { shift, ledger } = await withTenant(propertyId, async (tenantDb) => {
      const open = await lockOpenShift(tenantDb, req, "closing");
      const [closed] = await tenantDb
        .update(cashShiftsTable)
        .set({
          status: "closed",
          closedAt: new Date(),
          closedByName: actor.name,
          expectedCash: money(await expectedCash(tenantDb, open)),
          countedCash: money(countedCash),
          note,
        })
        .where(eq(cashShiftsTable.id, open.id))
        .returning();
      const request = cashDifferencePosting({
        ...closed,
        date: hotelToday(),
      });
      return {
        shift: closed,
        ledger: request ? await postToLedger(tenantDb, request) : null,
      };
    });
    const difference = Number(shift.countedCash) - Number(shift.expectedCash);
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Closed cash shift ${shift.shiftNumber}, difference ${money(difference)}`,
      module: "accounting",
      entityType: "cash_shift",
      entityId: shift.id,
      ...postingRefusalFields(ledger),
    });
    res.json({ success: true, data: shift, ledger });
  }),
);

export default router;
