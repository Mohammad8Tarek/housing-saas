/**
 * Accounting · Currencies.
 *
 * What a foreign currency is worth, day by day. A record is posted at the rate
 * in force on its own day, so correcting a rate here changes what is posted
 * from then on and never an entry that is already in the books.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { exchangeRatesTable, withTenant } from "@workspace/db";
import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  requireAnyPermission,
  requirePermission,
} from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { ExchangeRateBody, IdParams } from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { BOOKS_CURRENCY } from "../../lib/books-currency.js";
import { hotelToday } from "../../lib/business-date.js";
import { Refusal } from "../../lib/refusal.js";
import { actorOf } from "../procurement/shared.js";
import { requireProperty } from "./statements.js";

const router: Router = Router();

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

/** The currencies a screen can offer, each with the rate in force today. */
router.get(
  "/currencies",
  requireAnyPermission(
    ["accounting", "view"],
    ["front_office", "view"],
    ["procurement", "view"],
    ["suppliers", "view"],
  ),
  inHotel(async (_req, res, propertyId) => {
    const rates = await withTenant(propertyId, (tenantDb) =>
      tenantDb
        .selectDistinctOn([exchangeRatesTable.currency], {
          currency: exchangeRatesTable.currency,
          rate: exchangeRatesTable.rate,
          rateDate: exchangeRatesTable.rateDate,
        })
        .from(exchangeRatesTable)
        .where(lte(exchangeRatesTable.rateDate, hotelToday()))
        .orderBy(
          asc(exchangeRatesTable.currency),
          desc(exchangeRatesTable.rateDate),
        ),
    );
    res.json({
      success: true,
      data: {
        books: BOOKS_CURRENCY,
        currencies: rates.map((row) => ({ ...row, rate: Number(row.rate) })),
      },
    });
  }),
);

router.get(
  "/currencies/rates",
  requirePermission("accounting", "view"),
  inHotel(async (_req, res, propertyId) => {
    const data = await withTenant(propertyId, (tenantDb) =>
      tenantDb
        .select()
        .from(exchangeRatesTable)
        .orderBy(
          desc(exchangeRatesTable.rateDate),
          asc(exchangeRatesTable.currency),
        )
        .limit(500),
    );
    res.json({ success: true, data });
  }),
);

/** A currency has one rate a day, so entering it again corrects it. */
router.post(
  "/currencies/rates",
  requirePermission("accounting", "manage_accounts"),
  validate({ body: ExchangeRateBody }),
  inHotel(async (req, res, propertyId) => {
    const { currency, date, rate } = ExchangeRateBody.parse(req.body);
    const actor = actorOf(req);
    const { row, before } = await withTenant(propertyId, async (tenantDb) => {
      const [old] = await tenantDb
        .select({ rate: exchangeRatesTable.rate })
        .from(exchangeRatesTable)
        .where(
          and(
            eq(exchangeRatesTable.currency, currency),
            eq(exchangeRatesTable.rateDate, date),
          ),
        );
      const values = { rate: String(rate), createdBy: actor.name };
      const [saved] = await tenantDb
        .insert(exchangeRatesTable)
        .values({ currency, rateDate: date, ...values })
        .onConflictDoUpdate({
          target: [exchangeRatesTable.currency, exchangeRatesTable.rateDate],
          set: values,
        })
        .returning();
      return { row: saved, before: old?.rate };
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: before
        ? `Changed the ${currency} rate of ${date} from ${Number(before)} to ${rate}`
        : `Set the ${currency} rate of ${date} to ${rate}`,
      actionType: before ? "UPDATE" : "CREATE",
      module: "accounting",
      entityType: "exchange_rate",
      entityId: row.id,
      severity: "info",
    });
    res.status(201).json({ success: true, data: row });
  }),
);

router.delete(
  "/currencies/rates/:id",
  requirePermission("accounting", "manage_accounts"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const [gone] = await withTenant(propertyId, (tenantDb) =>
      tenantDb
        .delete(exchangeRatesTable)
        .where(eq(exchangeRatesTable.id, Number(req.params.id)))
        .returning(),
    );
    if (!gone) throw new Refusal(404, "rate not found", "السعر غير موجود");
    const actor = actorOf(req);
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Removed the ${gone.currency} rate of ${gone.rateDate} (${Number(gone.rate)})`,
      actionType: "DELETE",
      module: "accounting",
      entityType: "exchange_rate",
      entityId: gone.id,
      severity: "warning",
    });
    res.json({ success: true });
  }),
);

export default router;
