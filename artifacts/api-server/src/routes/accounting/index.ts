/**
 * Accounting module — the general ledger.
 *
 * Mounted at /api/accounting and property-scoped like the rest of the ERP.
 *
 * The rule the whole module hangs on: an entry may only be posted when its
 * debits equal its credits. A draft can be edited or deleted; a posted entry is
 * immutable and is corrected by a reversing entry, which is the only honest way
 * to fix a ledger. Trial balance and income statement read the posted lines, so
 * what the reports show is what was actually posted.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  glAccountsTable,
  glEntriesTable,
  glLinesTable,
  glPeriodsTable,
  activityLogsTable,
  sportEnrollmentsTable,
  restaurantChecksTable,
  memberSubscriptionsTable,
  supplierInvoicesTable,
} from "@workspace/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import {
  logActivity,
  postingRefusalFields,
  POSTING_REFUSAL_PREFIX,
} from "../../lib/activity-logger.js";
import { actorOf, today } from "../procurement/shared.js";
import { postToLedger } from "../../lib/ledger.js";
import {
  membershipDuesPosting,
  restaurantCheckPosting,
  sportsEnrolmentPosting,
  supplierInvoicePosting,
} from "../../lib/ledger-postings.js";
import dataRouter from "./data.js";
import seedRouter from "./seed.js";
import periodsRouter from "./periods.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  AccountingAccountsQuery,
  AccountingEntriesQuery,
  AccountingPeriodQuery,
  CreateGlAccountBody,
  CreateGlEntryBody,
  ReverseGlEntryBody,
  UpdateGlAccountBody,
} from "../../validation/schemas.js";

const router: Router = Router();

// Import and export first: /accounts/export.csv must not be read as /accounts/:id.
router.use(dataRouter);
router.use(seedRouter);
router.use(periodsRouter);

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف العقار مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

const money = (value: unknown, fallback = "0"): string => {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : fallback;
};

const cents = (value: string | number): number =>
  Math.round(Number(value) * 100);

/** A closed month refuses new entries and refuses to post a draft. */
async function periodIsClosed(
  tenantDb: Parameters<Parameters<typeof withTenant>[1]>[0],
  period: string,
): Promise<boolean> {
  const [row] = await tenantDb
    .select({ status: glPeriodsTable.status })
    .from(glPeriodsTable)
    .where(eq(glPeriodsTable.period, period))
    .limit(1);
  return row?.status === "closed";
}

type LineInput = {
  accountId?: unknown;
  costCenter?: unknown;
  description?: unknown;
  debit?: unknown;
  credit?: unknown;
};

// ─── Summary ──────────────────────────────────────────────────────────────

// ─── Refused postings ─────────────────────────────────────────────────────

/**
 * Every posting the books refused, from every module, in one list.
 *
 * A refusal is not a failed request: the bill, the payroll run, the check or
 * the subscription is saved, and only the entry into the ledger was declined -
 * a closed month, or a chart without the account. Each module writes that as a
 * warning on its activity row ("not posted: <reason>"), so an accountant can
 * find the reason here instead of having to have been watching the response.
 */
// ─── Repost a refused line ────────────────────────────────────────────────

/**
 * Post one refused line again, once.
 *
 * A refusal is not a failure to retry blindly: the source record is saved and
 * only the entry is missing, so the entry can be rebuilt from the record. The
 * rules are the front office's, applied here for the modules that can rebuild
 * their own posting:
 *
 *   - the row must still be a refusal (warning + "not posted:"), and the
 *     module must be one that can rebuild its posting from the record;
 *   - if an entry already exists for that record, nothing is posted and the
 *     answer names the entry - a second press cannot double-post;
 *   - a closed month answers with the ledger's own reason and changes nothing;
 *   - the repost is written to the activity log with who did it.
 *
 * Payroll is deliberately absent: re-approving a run is not the same act as
 * reposting its cost, and a run that posted twice is worse than one that needs
 * a person. Supplier invoices are absent too: the expense account came from the
 * request and is not stored on the invoice, so a repost would have to guess it.
 */
router.post(
  "/posting-refusals/:id/repost",
  requirePermission("accounting", "edit"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const logId = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .select()
          .from(activityLogsTable)
          .where(eq(activityLogsTable.id, logId));
        if (!row) return { error: "not_found" as const };
        if (
          row.severity !== "warning" ||
          !String(row.details ?? "").startsWith(POSTING_REFUSAL_PREFIX) ||
          !row.entityId
        ) {
          return { error: "not_a_refusal" as const };
        }

        const entityId = Number(row.entityId);

        // One press at a time per record, so two clicks cannot both pass the
        // "no entry yet" check.
        await tenantDb.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`repost:${row.module}:${entityId}`}))`,
        );

        const alreadyPosted = async (sourceType: string) => {
          const [existing] = await tenantDb
            .select({ entryNo: glEntriesTable.entryNo })
            .from(glEntriesTable)
            .where(
              and(
                eq(glEntriesTable.sourceType, sourceType),
                eq(glEntriesTable.sourceId, entityId),
              ),
            )
            .limit(1);
          return existing?.entryNo ?? null;
        };

        if (row.module === "sports") {
          const entryNo = await alreadyPosted("sports");
          if (entryNo) return { already: entryNo };
          const [enrolment] = await tenantDb
            .select()
            .from(sportEnrollmentsTable)
            .where(eq(sportEnrollmentsTable.id, entityId));
          if (!enrolment) return { error: "record_gone" as const };
          const request = sportsEnrolmentPosting(enrolment, today());
          if (!request) return { error: "nothing_to_post" as const };
          return { ledger: await postToLedger(tenantDb, request) };
        }

        if (row.module === "restaurant") {
          const entryNo = await alreadyPosted("restaurant");
          if (entryNo) return { already: entryNo };
          const [check] = await tenantDb
            .select()
            .from(restaurantChecksTable)
            .where(eq(restaurantChecksTable.id, entityId));
          if (!check) return { error: "record_gone" as const };
          return {
            ledger: await postToLedger(
              tenantDb,
              restaurantCheckPosting(check, check.paymentMethod || "cash"),
            ),
          };
        }

        if (row.module === "memberships") {
          const entryNo = await alreadyPosted("membership");
          if (entryNo) return { already: entryNo };
          const [subscription] = await tenantDb
            .select()
            .from(memberSubscriptionsTable)
            .where(eq(memberSubscriptionsTable.id, entityId));
          if (!subscription) return { error: "record_gone" as const };
          const request = membershipDuesPosting(
            subscription,
            subscription.startDate,
          );
          if (!request) return { error: "nothing_to_post" as const };
          return { ledger: await postToLedger(tenantDb, request) };
        }

        if (row.module === "procurement") {
          // An invoice and a payment against it share the invoice as their
          // source, so "already posted" must mean the invoice's own entry, not
          // a payment that settled part of it.
          const [existingInvoiceEntry] = await tenantDb
            .select({ entryNo: glEntriesTable.entryNo })
            .from(glEntriesTable)
            .where(
              and(
                eq(glEntriesTable.sourceType, "procurement"),
                eq(glEntriesTable.sourceId, entityId),
                ilike(glEntriesTable.descriptionAr, "فاتورة مورد%"),
              ),
            )
            .limit(1);
          if (existingInvoiceEntry)
            return { already: existingInvoiceEntry.entryNo };

          const [invoice] = await tenantDb
            .select()
            .from(supplierInvoicesTable)
            .where(eq(supplierInvoicesTable.id, entityId));
          if (!invoice) return { error: "record_gone" as const };
          if (invoice.status === "void")
            return { error: "nothing_to_post" as const };
          // The account the bill was meant to hit; an invoice from before the
          // column existed has none, and guessing it would post to the wrong
          // place, so it stays unrepostable with a plain reason.
          if (!invoice.expenseAccountCode)
            return { error: "account_unknown" as const };

          return {
            ledger: await postToLedger(
              tenantDb,
              supplierInvoicePosting({
                id: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
                entryDate: invoice.invoiceDate || today(),
                expenseAccountCode: invoice.expenseAccountCode,
                subtotal: Number(invoice.subtotal),
                taxAmount: Number(invoice.taxAmount),
                total: Number(invoice.totalAmount),
              }),
            ),
          };
        }

        return { error: "module_not_supported" as const };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "No refusal with that id in this property"],
          not_a_refusal: [
            409,
            "That row is not a refused posting; nothing to repost",
          ],
          record_gone: [404, "The record behind this refusal no longer exists"],
          nothing_to_post: [
            409,
            "That record collected nothing, so there is no entry to post",
          ],
          module_not_supported: [
            409,
            "Reposting is not available for this module yet",
          ],
          account_unknown: [
            409,
            "This invoice never recorded the account it posted to, so it cannot be reposted",
          ],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      if ("already" in result) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Repost refused: entry ${result.already} already exists`,
          module: "accounting",
          entityType: "posting_refusal",
          entityId: logId,
        });
        res.json({
          success: true,
          alreadyPosted: true,
          entryNo: result.already,
          message: `Already posted as ${result.already}; nothing was added`,
        });
        return;
      }

      const ledger = result.ledger;
      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: ledger.posted
          ? `Reposted a refused line as ${ledger.entryNo}`
          : "Repost refused",
        module: "accounting",
        entityType: "posting_refusal",
        entityId: logId,
        ...postingRefusalFields(ledger),
      });

      res.json({ success: true, ledger });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/posting-refusals",
  requirePermission("accounting", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            id: activityLogsTable.id,
            action: activityLogsTable.action,
            module: activityLogsTable.module,
            entityType: activityLogsTable.entityType,
            entityId: activityLogsTable.entityId,
            details: activityLogsTable.details,
            username: activityLogsTable.username,
            timestamp: activityLogsTable.timestamp,
          })
          .from(activityLogsTable)
          .where(
            and(
              eq(activityLogsTable.severity, "warning"),
              ilike(activityLogsTable.details, `${POSTING_REFUSAL_PREFIX}%`),
            ),
          )
          .orderBy(desc(activityLogsTable.timestamp))
          .limit(limit),
      );

      // A refusal is history, not necessarily an outstanding item: the line may
      // have been posted since, by a repost or by hand. Each row says which
      // entry now covers its source, so the list can show "posted as JE-..."
      // instead of offering to post it again.
      const sourceOf: Record<string, string> = {
        sports: "sports",
        restaurant: "restaurant",
        memberships: "membership",
        procurement: "procurement",
        front_office: "front_office",
      };
      const pairs = rows
        .filter((row) => sourceOf[row.module] && row.entityId)
        .map((row) => ({
          sourceType: sourceOf[row.module],
          sourceId: Number(row.entityId),
        }));

      const posted = pairs.length
        ? await withTenant(propertyId, async (tenantDb) =>
            tenantDb
              .select({
                sourceType: glEntriesTable.sourceType,
                sourceId: glEntriesTable.sourceId,
                entryNo: glEntriesTable.entryNo,
                descriptionAr: glEntriesTable.descriptionAr,
              })
              .from(glEntriesTable)
              .where(
                or(
                  ...pairs.map((pair) =>
                    and(
                      eq(glEntriesTable.sourceType, pair.sourceType),
                      eq(glEntriesTable.sourceId, pair.sourceId),
                    ),
                  ),
                ),
              )
              .orderBy(asc(glEntriesTable.id)),
          )
        : [];

      const entryFor = (module: string, entityId: number | null) => {
        if (!entityId) return null;
        const sourceType = sourceOf[module];
        if (!sourceType) return null;
        const match = posted.find(
          (entry) =>
            entry.sourceType === sourceType &&
            Number(entry.sourceId) === Number(entityId) &&
            // An invoice and a payment against it share the invoice as source;
            // only the invoice's own entry means the bill posted.
            (module !== "procurement" ||
              String(entry.descriptionAr ?? "").startsWith("فاتورة مورد")),
        );
        return match?.entryNo ?? null;
      };

      const data = rows.map((row) => ({
        ...row,
        postedEntryNo: entryFor(row.module, row.entityId),
      }));

      res.json({ success: true, data, count: data.length });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/summary",
  requirePermission("accounting", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [accounts] = await tenantDb
          .select({
            total: count(),
            postable:
              sql<number>`count(*) filter (where ${glAccountsTable.isPostable})`.mapWith(
                Number,
              ),
          })
          .from(glAccountsTable);

        const [entries] = await tenantDb
          .select({
            drafts:
              sql<number>`count(*) filter (where ${glEntriesTable.status} = 'draft')`.mapWith(
                Number,
              ),
            posted:
              sql<number>`count(*) filter (where ${glEntriesTable.status} = 'posted')`.mapWith(
                Number,
              ),
            postedThisMonth:
              sql<number>`count(*) filter (where ${glEntriesTable.status} = 'posted' and ${glEntriesTable.period} = to_char(current_date, 'YYYY-MM'))`.mapWith(
                Number,
              ),
          })
          .from(glEntriesTable);

        const balances = await tenantDb
          .select({
            accountType: glAccountsTable.accountType,
            debit: sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
              Number,
            ),
            credit:
              sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
                Number,
              ),
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .innerJoin(
            glAccountsTable,
            eq(glLinesTable.accountId, glAccountsTable.id),
          )
          .where(eq(glEntriesTable.status, "posted"))
          .groupBy(glAccountsTable.accountType);

        const byType: Record<string, number> = {
          asset: 0,
          liability: 0,
          equity: 0,
          revenue: 0,
          expense: 0,
        };
        for (const row of balances) {
          const net =
            row.accountType === "asset" || row.accountType === "expense"
              ? row.debit - row.credit
              : row.credit - row.debit;
          byType[row.accountType] = Math.round(net * 100) / 100;
        }

        return {
          accounts: accounts ?? { total: 0, postable: 0 },
          entries: entries ?? { drafts: 0, posted: 0, postedThisMonth: 0 },
          byType,
          balanced:
            Math.abs(
              byType.asset +
                byType.expense -
                (byType.liability + byType.equity + byType.revenue),
            ) < 0.01,
        };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Chart of accounts ────────────────────────────────────────────────────

router.get(
  "/accounts",
  requirePermission("accounting", "view"),
  validate({ query: AccountingAccountsQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const type = String(req.query.type ?? "").trim();

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            id: glAccountsTable.id,
            code: glAccountsTable.code,
            nameAr: glAccountsTable.nameAr,
            nameEn: glAccountsTable.nameEn,
            accountType: glAccountsTable.accountType,
            parentId: glAccountsTable.parentId,
            isPostable: glAccountsTable.isPostable,
            normalBalance: glAccountsTable.normalBalance,
            costCenter: glAccountsTable.costCenter,
            isActive: glAccountsTable.isActive,
            debit:
              sql<number>`coalesce(sum(case when ${glEntriesTable.status} = 'posted' then ${glLinesTable.debit} else 0 end), 0)`.mapWith(
                Number,
              ),
            credit:
              sql<number>`coalesce(sum(case when ${glEntriesTable.status} = 'posted' then ${glLinesTable.credit} else 0 end), 0)`.mapWith(
                Number,
              ),
          })
          .from(glAccountsTable)
          .leftJoin(
            glLinesTable,
            eq(glLinesTable.accountId, glAccountsTable.id),
          )
          .leftJoin(glEntriesTable, eq(glLinesTable.entryId, glEntriesTable.id))
          .where(type ? eq(glAccountsTable.accountType, type) : undefined)
          .groupBy(glAccountsTable.id)
          .orderBy(asc(glAccountsTable.code));
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/accounts",
  requirePermission("accounting", "create"),
  validate({ body: CreateGlAccountBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      if (!body.code || !body.nameAr || !body.accountType) {
        res.status(400).json({
          success: false,
          message: "الكود والاسم بالعربية ونوع الحساب مطلوبة",
          messageEn: "code, nameAr and accountType are required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(glAccountsTable)
          .values({
            code: String(body.code),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn ?? ""),
            accountType: String(body.accountType),
            parentId: body.parentId ? Number(body.parentId) : null,
            isPostable:
              body.isPostable === undefined ? true : Boolean(body.isPostable),
            normalBalance: String(
              body.normalBalance ??
                (["liability", "equity", "revenue"].includes(
                  String(body.accountType),
                )
                  ? "credit"
                  : "debit"),
            ),
            costCenter: String(body.costCenter ?? ""),
            descriptionAr: String(body.descriptionAr ?? ""),
            descriptionEn: String(body.descriptionEn ?? ""),
            isActive:
              body.isActive === undefined ? true : Boolean(body.isActive),
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created account ${created.code} (${created.nameAr})`,
        module: "accounting",
        entityType: "gl_account",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/accounts/:id",
  requirePermission("accounting", "edit"),
  validate({ params: IdParams, body: UpdateGlAccountBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (body.nameAr !== undefined) patch.nameAr = String(body.nameAr);
      if (body.nameEn !== undefined) patch.nameEn = String(body.nameEn);
      if (body.costCenter !== undefined)
        patch.costCenter = String(body.costCenter);
      if (body.descriptionAr !== undefined)
        patch.descriptionAr = String(body.descriptionAr);
      if (body.descriptionEn !== undefined)
        patch.descriptionEn = String(body.descriptionEn);
      if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);
      if (body.isPostable !== undefined)
        patch.isPostable = Boolean(body.isPostable);
      if (body.parentId !== undefined)
        patch.parentId = body.parentId ? Number(body.parentId) : null;

      if (Object.keys(patch).length === 0) {
        res.status(400).json({
          success: false,
          message: "لا يوجد ما يُحدَّث",
          messageEn: "nothing to update",
        });
        return;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(glAccountsTable)
          .set(patch)
          .where(eq(glAccountsTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "الحساب غير موجود",
          messageEn: "account not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated account ${updated.code}`,
        module: "accounting",
        entityType: "gl_account",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/accounts/:id",
  requirePermission("accounting", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [used] = await tenantDb
          .select({ total: count() })
          .from(glLinesTable)
          .where(eq(glLinesTable.accountId, id));
        if ((used?.total ?? 0) > 0) return { blocked: true as const };
        const [row] = await tenantDb
          .delete(glAccountsTable)
          .where(eq(glAccountsTable.id, id))
          .returning();
        return { blocked: false as const, row };
      });

      if (result.blocked) {
        res.status(409).json({
          success: false,
          message: "هذا الحساب عليه قيود، أوقفه بدل حذفه",
          messageEn:
            "this account has ledger lines; deactivate it instead of deleting it",
        });
        return;
      }
      if (!result.row) {
        res.status(404).json({
          success: false,
          message: "الحساب غير موجود",
          messageEn: "account not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted account ${result.row.code}`,
        module: "accounting",
        entityType: "gl_account",
        entityId: result.row.id,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Journal entries ──────────────────────────────────────────────────────

router.get(
  "/entries",
  requirePermission("accounting", "view"),
  validate({ query: AccountingEntriesQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.query.period ?? "").trim();
      const status = String(req.query.status ?? "").trim();
      const sourceType = String(req.query.sourceType ?? "").trim();
      const search = String(req.query.search ?? "").trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
      const offset = (page - 1) * limit;

      const { rows, total } = await withTenant(propertyId, async (tenantDb) => {
        const filters: SQL[] = [];
        if (period) filters.push(eq(glEntriesTable.period, period));
        if (status) filters.push(eq(glEntriesTable.status, status));
        if (sourceType) filters.push(eq(glEntriesTable.sourceType, sourceType));
        if (search) {
          const like = `%${search}%`;
          filters.push(
            or(
              ilike(glEntriesTable.entryNo, like),
              ilike(glEntriesTable.descriptionAr, like),
              ilike(glEntriesTable.descriptionEn, like),
            ) as SQL,
          );
        }
        const where = filters.length ? and(...filters) : undefined;
        const items = await tenantDb
          .select({
            id: glEntriesTable.id,
            entryNo: glEntriesTable.entryNo,
            entryDate: glEntriesTable.entryDate,
            period: glEntriesTable.period,
            descriptionAr: glEntriesTable.descriptionAr,
            descriptionEn: glEntriesTable.descriptionEn,
            sourceType: glEntriesTable.sourceType,
            sourceId: glEntriesTable.sourceId,
            status: glEntriesTable.status,
            totalDebit: glEntriesTable.totalDebit,
            totalCredit: glEntriesTable.totalCredit,
            postedBy: glEntriesTable.postedBy,
            postedAt: glEntriesTable.postedAt,
            lineCount:
              sql<number>`(select count(*) from gl_lines l where l.entry_id = ${glEntriesTable.id})`.mapWith(
                Number,
              ),
          })
          .from(glEntriesTable)
          .where(where)
          .orderBy(desc(glEntriesTable.entryDate), desc(glEntriesTable.id))
          .limit(limit)
          .offset(offset);
        const [counted] = await tenantDb
          .select({ total: count() })
          .from(glEntriesTable)
          .where(where);
        return { rows: items, total: Number(counted?.total ?? 0) };
      });

      res.json({
        success: true,
        data: rows,
        pagination: { total, page, limit },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/entries/:id",
  requirePermission("accounting", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [entry] = await tenantDb
          .select()
          .from(glEntriesTable)
          .where(eq(glEntriesTable.id, id))
          .limit(1);
        if (!entry) return null;
        const lines = await tenantDb
          .select()
          .from(glLinesTable)
          .where(eq(glLinesTable.entryId, id))
          .orderBy(asc(glLinesTable.id));
        return { entry, lines };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "القيد غير موجود",
          messageEn: "entry not found",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/entries",
  requirePermission("accounting", "create"),
  validate({ body: CreateGlEntryBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      const entryDate = String(body.entryDate ?? "");
      const rawLines = Array.isArray(body.lines)
        ? (body.lines as LineInput[])
        : [];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
        res.status(400).json({
          success: false,
          message: "تاريخ القيد يجب أن يكون بصيغة YYYY-MM-DD",
          messageEn: "entryDate must be YYYY-MM-DD",
        });
        return;
      }
      if (rawLines.length < 2) {
        res.status(400).json({
          success: false,
          message: "القيد يحتاج سطرين على الأقل",
          messageEn: "an entry needs at least two lines",
        });
        return;
      }

      const period = entryDate.slice(0, 7);

      const result = await withTenant(propertyId, async (tenantDb) => {
        if (await periodIsClosed(tenantDb, period)) {
          return { closed: true as const };
        }
        const accounts = await tenantDb
          .select({
            id: glAccountsTable.id,
            code: glAccountsTable.code,
            nameAr: glAccountsTable.nameAr,
            costCenter: glAccountsTable.costCenter,
            isPostable: glAccountsTable.isPostable,
          })
          .from(glAccountsTable);
        const accountById = new Map(accounts.map((a) => [a.id, a]));

        const lines: {
          accountId: number;
          accountCode: string;
          accountNameAr: string;
          costCenter: string;
          description: string;
          debit: string;
          credit: string;
        }[] = [];
        let debitTotal = 0;
        let creditTotal = 0;

        for (const raw of rawLines) {
          const accountId = Number(raw.accountId);
          const account = accountById.get(accountId);
          if (!account) return { badAccount: accountId } as const;
          if (!account.isPostable)
            return { notPostable: account.code } as const;
          const debit = money(raw.debit ?? "0");
          const credit = money(raw.credit ?? "0");
          if (cents(debit) === 0 && cents(credit) === 0) {
            return { emptyLine: account.code } as const;
          }
          if (cents(debit) > 0 && cents(credit) > 0) {
            return { bothSides: account.code } as const;
          }
          debitTotal += cents(debit);
          creditTotal += cents(credit);
          lines.push({
            accountId,
            accountCode: account.code,
            accountNameAr: account.nameAr,
            costCenter: String(raw.costCenter ?? account.costCenter ?? ""),
            description: String(raw.description ?? ""),
            debit,
            credit,
          });
        }

        if (debitTotal !== creditTotal) {
          return {
            unbalanced: true as const,
            debit: (debitTotal / 100).toFixed(2),
            credit: (creditTotal / 100).toFixed(2),
          };
        }

        const [seq] = await tenantDb
          .select({ total: count() })
          .from(glEntriesTable)
          .where(eq(glEntriesTable.period, period));
        const entryNo = `JE-${period.replace("-", "")}-${String(
          (seq?.total ?? 0) + 1,
        ).padStart(4, "0")}`;

        const [entry] = await tenantDb
          .insert(glEntriesTable)
          .values({
            entryNo,
            entryDate,
            period,
            descriptionAr: String(body.descriptionAr ?? ""),
            descriptionEn: String(body.descriptionEn ?? ""),
            sourceType: String(body.sourceType ?? "manual"),
            sourceId: body.sourceId ? Number(body.sourceId) : null,
            status: "draft",
            totalDebit: (debitTotal / 100).toFixed(2),
            totalCredit: (creditTotal / 100).toFixed(2),
          })
          .returning();

        await tenantDb
          .insert(glLinesTable)
          .values(lines.map((line) => ({ ...line, entryId: entry.id })));

        return { entry };
      });

      if ("closed" in result) {
        res.status(409).json({
          success: false,
          message: `the period ${period} is closed; reopen it before posting into it`,
        });
        return;
      }
      if ("badAccount" in result) {
        res.status(400).json({
          success: false,
          message: `account ${result.badAccount} does not exist`,
        });
        return;
      }
      if ("notPostable" in result) {
        res.status(400).json({
          success: false,
          message: `account ${result.notPostable} is a heading, not a postable account`,
        });
        return;
      }
      if ("emptyLine" in result) {
        res.status(400).json({
          success: false,
          message: `line on account ${result.emptyLine} has neither a debit nor a credit`,
        });
        return;
      }
      if ("bothSides" in result) {
        res.status(400).json({
          success: false,
          message: `line on account ${result.bothSides} has both a debit and a credit`,
        });
        return;
      }
      if ("unbalanced" in result) {
        res.status(400).json({
          success: false,
          message: `debits ${result.debit} do not equal credits ${result.credit}`,
          data: result,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created journal entry ${result.entry.entryNo} for ${result.entry.totalDebit}`,
        module: "accounting",
        entityType: "gl_entry",
        entityId: result.entry.id,
      });

      res.status(201).json({ success: true, data: result.entry });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/entries/:id/post",
  requirePermission("accounting", "approve"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [entry] = await tenantDb
          .select()
          .from(glEntriesTable)
          .where(eq(glEntriesTable.id, id))
          .limit(1);
        if (!entry) return { missing: true as const };
        if (entry.status !== "draft") return { settled: true as const };
        if (await periodIsClosed(tenantDb, entry.period)) {
          return { closed: true as const };
        }

        const [sums] = await tenantDb
          .select({
            debit: sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
              Number,
            ),
            credit:
              sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
                Number,
              ),
            lines: count(),
          })
          .from(glLinesTable)
          .where(eq(glLinesTable.entryId, id));

        if (
          (sums?.lines ?? 0) < 2 ||
          cents(sums?.debit ?? 0) !== cents(sums?.credit ?? 0)
        ) {
          return { unbalanced: true as const, sums };
        }

        const [updated] = await tenantDb
          .update(glEntriesTable)
          .set({
            status: "posted",
            postedBy: actorOf(req).name,
            postedAt: new Date(),
            totalDebit: Number(sums?.debit ?? 0).toFixed(2),
            totalCredit: Number(sums?.credit ?? 0).toFixed(2),
          })
          .where(eq(glEntriesTable.id, id))
          .returning();
        return { entry: updated };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "القيد غير موجود",
          messageEn: "entry not found",
        });
        return;
      }
      if ("settled" in result) {
        res.status(409).json({
          success: false,
          message: "هذا القيد ليس مسودة",
          messageEn: "this entry is not a draft",
        });
        return;
      }
      if ("closed" in result) {
        res.status(409).json({
          success: false,
          message: "فترة هذا القيد مغلقة، أعد فتحها أولاً",
          messageEn: "the period of this entry is closed; reopen it first",
        });
        return;
      }
      if ("unbalanced" in result) {
        res.status(409).json({
          success: false,
          message: "القيد غير متوازن، لم يتم ترحيل شيء",
          messageEn: "the entry does not balance; nothing was posted",
          data: result.sums,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Posted journal entry ${result.entry.entryNo}`,
        module: "accounting",
        entityType: "gl_entry",
        entityId: result.entry.id,
      });

      res.json({ success: true, data: result.entry });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/entries/:id/reverse",
  requirePermission("accounting", "approve"),
  validate({ params: IdParams, body: ReverseGlEntryBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const reason = String((req.body as Record<string, unknown>).reason ?? "");

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [entry] = await tenantDb
          .select()
          .from(glEntriesTable)
          .where(eq(glEntriesTable.id, id))
          .limit(1);
        if (!entry) return { missing: true as const };
        if (entry.status !== "posted") return { notPosted: true as const };

        const lines = await tenantDb
          .select()
          .from(glLinesTable)
          .where(eq(glLinesTable.entryId, id));

        const [seq] = await tenantDb
          .select({ total: count() })
          .from(glEntriesTable)
          .where(eq(glEntriesTable.period, entry.period));
        const entryNo = `JE-${entry.period.replace("-", "")}-${String(
          (seq?.total ?? 0) + 1,
        ).padStart(4, "0")}`;

        const [reversal] = await tenantDb
          .insert(glEntriesTable)
          .values({
            entryNo,
            entryDate: new Date().toISOString().slice(0, 10),
            period: new Date().toISOString().slice(0, 7),
            descriptionAr: `قيد عكسي للقيد ${entry.entryNo}`,
            descriptionEn: `Reversal of ${entry.entryNo}`,
            sourceType: "manual",
            status: "posted",
            totalDebit: entry.totalCredit,
            totalCredit: entry.totalDebit,
            postedBy: actorOf(req).name,
            postedAt: new Date(),
            reversesEntryId: entry.id,
          })
          .returning();

        await tenantDb.insert(glLinesTable).values(
          lines.map((line) => ({
            entryId: reversal.id,
            accountId: line.accountId,
            accountCode: line.accountCode,
            accountNameAr: line.accountNameAr,
            costCenter: line.costCenter,
            description: reason || `Reversal of ${entry.entryNo}`,
            debit: line.credit,
            credit: line.debit,
          })),
        );

        await tenantDb
          .update(glEntriesTable)
          .set({ status: "reversed", reversedByEntryId: reversal.id })
          .where(eq(glEntriesTable.id, entry.id));

        return { reversal };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "القيد غير موجود",
          messageEn: "entry not found",
        });
        return;
      }
      if ("notPosted" in result) {
        res.status(409).json({
          success: false,
          message: "العكس يكون لقيد مرحّل فقط",
          messageEn: "only a posted entry can be reversed",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Reversed journal entry #${id} with ${result.reversal.entryNo}`,
        module: "accounting",
        entityType: "gl_entry",
        entityId: result.reversal.id,
      });

      res.status(201).json({ success: true, data: result.reversal });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/entries/:id",
  requirePermission("accounting", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [entry] = await tenantDb
          .select()
          .from(glEntriesTable)
          .where(eq(glEntriesTable.id, id))
          .limit(1);
        if (!entry) return { missing: true as const };
        if (entry.status !== "draft") return { posted: true as const };
        await tenantDb.delete(glEntriesTable).where(eq(glEntriesTable.id, id));
        return { entry };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "القيد غير موجود",
          messageEn: "entry not found",
        });
        return;
      }
      if ("posted" in result) {
        res.status(409).json({
          success: false,
          message: "القيد المرحّل لا يُحذف، اعكسه بدل حذفه",
          messageEn: "a posted entry is not deleted; reverse it instead",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted draft journal entry ${result.entry.entryNo}`,
        module: "accounting",
        entityType: "gl_entry",
        entityId: result.entry.id,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Reports ──────────────────────────────────────────────────────────────

/**
 * Cost by dimension: what was spent, grouped by cost centre and by department.
 *
 * The dimensions ride on the ledger line, so this reads the posted lines
 * directly - a purchase that carried a cost centre all the way from the
 * request shows up here, and one that did not lands in the empty row rather
 * than disappearing.
 */
router.get(
  "/by-dimension",
  requirePermission("accounting", "view"),
  validate({ query: AccountingPeriodQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.query.period ?? "").trim();

      const data = await withTenant(propertyId, async (tenantDb) => {
        const rows = await tenantDb
          .select({
            costCenter: glLinesTable.costCenter,
            department: glLinesTable.department,
            debit: sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
              Number,
            ),
            credit:
              sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
                Number,
              ),
            lines: count(),
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .where(
            and(
              eq(glEntriesTable.status, "posted"),
              period ? eq(glEntriesTable.period, period) : undefined,
            ),
          )
          .groupBy(glLinesTable.costCenter, glLinesTable.department);

        const byCostCenter = new Map<
          string,
          { debit: number; lines: number }
        >();
        const byDepartment = new Map<
          string,
          { debit: number; lines: number }
        >();
        for (const r of rows) {
          const cc = r.costCenter || "";
          const dep = r.department || "";
          const c = byCostCenter.get(cc) ?? { debit: 0, lines: 0 };
          c.debit += r.debit;
          c.lines += Number(r.lines ?? 0);
          byCostCenter.set(cc, c);
          const d = byDepartment.get(dep) ?? { debit: 0, lines: 0 };
          d.debit += r.debit;
          d.lines += Number(r.lines ?? 0);
          byDepartment.set(dep, d);
        }
        const toRows = (m: Map<string, { debit: number; lines: number }>) =>
          [...m.entries()]
            .map(([key, v]) => ({ key, debit: v.debit, lines: v.lines }))
            .sort((a, b) => b.debit - a.debit);
        return {
          period: period || "all",
          costCenters: toRows(byCostCenter),
          departments: toRows(byDepartment),
        };
      });

      res.json({ success: true, ...data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/trial-balance",
  requirePermission("accounting", "view"),
  validate({ query: AccountingPeriodQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.query.period ?? "").trim();

      const data = await withTenant(propertyId, async (tenantDb) => {
        const rows = await tenantDb
          .select({
            accountId: glAccountsTable.id,
            code: glAccountsTable.code,
            nameAr: glAccountsTable.nameAr,
            accountType: glAccountsTable.accountType,
            debit: sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
              Number,
            ),
            credit:
              sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
                Number,
              ),
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .innerJoin(
            glAccountsTable,
            eq(glLinesTable.accountId, glAccountsTable.id),
          )
          .where(
            and(
              eq(glEntriesTable.status, "posted"),
              period ? eq(glEntriesTable.period, period) : undefined,
            ),
          )
          .groupBy(
            glAccountsTable.id,
            glAccountsTable.code,
            glAccountsTable.nameAr,
            glAccountsTable.accountType,
          )
          .orderBy(asc(glAccountsTable.code));

        const debit = rows.reduce((sum, r) => sum + r.debit, 0);
        const credit = rows.reduce((sum, r) => sum + r.credit, 0);
        return {
          period: period || "all",
          rows,
          totals: {
            debit: Math.round(debit * 100) / 100,
            credit: Math.round(credit * 100) / 100,
            balanced: Math.abs(debit - credit) < 0.01,
          },
        };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/income-statement",
  requirePermission("accounting", "view"),
  validate({ query: AccountingPeriodQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.query.period ?? "").trim();

      const data = await withTenant(propertyId, async (tenantDb) => {
        const rows = await tenantDb
          .select({
            accountId: glAccountsTable.id,
            code: glAccountsTable.code,
            nameAr: glAccountsTable.nameAr,
            accountType: glAccountsTable.accountType,
            debit: sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
              Number,
            ),
            credit:
              sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
                Number,
              ),
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .innerJoin(
            glAccountsTable,
            eq(glLinesTable.accountId, glAccountsTable.id),
          )
          .where(
            and(
              eq(glEntriesTable.status, "posted"),
              sql`${glAccountsTable.accountType} in ('revenue', 'expense')`,
              period ? eq(glEntriesTable.period, period) : undefined,
            ),
          )
          .groupBy(
            glAccountsTable.id,
            glAccountsTable.code,
            glAccountsTable.nameAr,
            glAccountsTable.accountType,
          )
          .orderBy(asc(glAccountsTable.code));

        const revenue = rows
          .filter((r) => r.accountType === "revenue")
          .reduce((sum, r) => sum + r.credit - r.debit, 0);
        const expense = rows
          .filter((r) => r.accountType === "expense")
          .reduce((sum, r) => sum + r.debit - r.credit, 0);

        return {
          period: period || "all",
          rows,
          totals: {
            revenue: Math.round(revenue * 100) / 100,
            expense: Math.round(expense * 100) / 100,
            net: Math.round((revenue - expense) * 100) / 100,
          },
        };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
