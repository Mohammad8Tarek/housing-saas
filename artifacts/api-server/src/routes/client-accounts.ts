/**
 * Company accounts: the companies and agents that pay their guests' bills
 * later. A guest's bill reaches an account from the front desk, as a payment
 * by "company"; here the account is set up, read, paid and voided.
 *
 * Every payment posts to the books. An opening balance does not: the opening
 * entry of the books already carries it on the company receivables account.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  clientAccountsTable,
  clientLinesTable,
  withTenant,
  type ClientLine,
} from "@workspace/db";
import { asc, eq, isNull } from "drizzle-orm";
import {
  mayHere,
  requireAnyPermission,
  requirePermission,
} from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import {
  ClientAccountBody,
  ClientOpeningBody,
  ClientPaymentBody,
  IdParams,
} from "../validation/schemas.js";
import { logActivity, postingRefusalFields } from "../lib/activity-logger.js";
import { hotelToday } from "../lib/business-date.js";
import { recordMoney } from "../lib/cash-drawer.js";
import { lockClient, openCharges } from "../lib/client-accounts.js";
import {
  closedPeriodRefusal,
  postToLedger,
  reverseSource,
} from "../lib/ledger.js";
import { clientPaymentPosting } from "../lib/ledger-postings.js";
import { addDays } from "../lib/rates.js";
import { Refusal } from "../lib/refusal.js";
import { requireProperty } from "./accounting/statements.js";
import { actorOf, money } from "./procurement/shared.js";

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

/** What an account owes, how much of it is past its day, and the room left. */
function standing(creditLimit: string | null, lines: ClientLine[]) {
  const today = hotelToday();
  const { open, credit } = openCharges(lines);
  const sum = (rows: Array<{ left: number }>) =>
    Number(money(rows.reduce((total, row) => total + row.left, 0)));
  const balance = Number(money(sum(open) - credit));
  return {
    balance,
    overdue: sum(open.filter((row) => row.dueDate < today)),
    available:
      creditLimit === null
        ? null
        : Number(money(Number(creditLimit) - balance)),
  };
}

const values = (body: ReturnType<typeof ClientAccountBody.parse>) => ({
  ...body,
  creditLimit: body.creditLimit === null ? null : money(body.creditLimit),
});

const codeTaken = () =>
  new Refusal(
    409,
    "another company account already has this code",
    "الكود ده مستخدم في حساب شركة تاني",
  );

/**
 * Every account with what it owes. The front desk, which only picks one, gets
 * the active ones and the room left on each instead of the balances.
 */
router.get(
  "/client-accounts",
  requireAnyPermission(["accounting", "view"], ["front_office", "collect"]),
  inHotel(async (req, res, propertyId) => {
    const reader = mayHere(req, "accounting", "view");
    const data = await withTenant(propertyId, async (tenantDb) => {
      const clients = await tenantDb
        .select()
        .from(clientAccountsTable)
        .orderBy(asc(clientAccountsTable.code));
      const lines = await tenantDb
        .select()
        .from(clientLinesTable)
        .where(isNull(clientLinesTable.voidedAt));
      const linesOf = new Map<number, ClientLine[]>();
      for (const line of lines)
        linesOf.set(line.clientId, [
          ...(linesOf.get(line.clientId) ?? []),
          line,
        ]);
      return clients
        .map((client) => ({
          ...client,
          ...standing(client.creditLimit, linesOf.get(client.id) ?? []),
        }))
        .filter((client) => reader || client.status === "active")
        .map((client) => {
          if (reader) return client;
          const { id, code, nameAr, nameEn, available } = client;
          return { id, code, nameAr, nameEn, available };
        });
    });
    res.json({ success: true, data });
  }),
);

router.get(
  "/client-accounts/:id",
  requirePermission("accounting", "view"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const id = Number(req.params.id);
    const data = await withTenant(propertyId, async (tenantDb) => {
      const [client] = await tenantDb
        .select()
        .from(clientAccountsTable)
        .where(eq(clientAccountsTable.id, id));
      if (!client)
        throw new Refusal(
          404,
          "company account not found",
          "حساب الشركة غير موجود",
        );
      const lines = await tenantDb
        .select()
        .from(clientLinesTable)
        .where(eq(clientLinesTable.clientId, id))
        .orderBy(asc(clientLinesTable.lineDate), asc(clientLinesTable.id));
      const live = lines.filter((line) => !line.voidedAt);
      let running = 0;
      return {
        ...client,
        ...standing(client.creditLimit, live),
        open: openCharges(live).open.map((line) => ({
          id: line.id,
          dueDate: line.dueDate,
          left: line.left,
        })),
        lines: lines.map((line) => {
          if (!line.voidedAt) running += Number(line.amount);
          return { ...line, running: Number(money(running)) };
        }),
      };
    });
    res.json({ success: true, data });
  }),
);

router.post(
  "/client-accounts",
  requirePermission("accounting", "manage_accounts"),
  validate({ body: ClientAccountBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const client = await withTenant(propertyId, async (tenantDb) => {
      const [created] = await tenantDb
        .insert(clientAccountsTable)
        .values(values(ClientAccountBody.parse(req.body)))
        .onConflictDoNothing()
        .returning();
      if (!created) throw codeTaken();
      return created;
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Opened company account ${client.code}`,
      actionType: "CREATE",
      module: "accounting",
      entityType: "client_account",
      entityId: client.id,
    });
    res.status(201).json({ success: true, data: client });
  }),
);

router.put(
  "/client-accounts/:id",
  requirePermission("accounting", "manage_accounts"),
  validate({ params: IdParams, body: ClientAccountBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const id = Number(req.params.id);
    const body = ClientAccountBody.parse(req.body);
    const client = await withTenant(propertyId, async (tenantDb) => {
      await lockClient(tenantDb, id);
      const [same] = await tenantDb
        .select({ id: clientAccountsTable.id })
        .from(clientAccountsTable)
        .where(eq(clientAccountsTable.code, body.code));
      if (same && same.id !== id) throw codeTaken();
      const [saved] = await tenantDb
        .update(clientAccountsTable)
        .set(values(body))
        .where(eq(clientAccountsTable.id, id))
        .returning();
      return saved;
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Updated company account ${client.code}`,
      actionType: "UPDATE",
      module: "accounting",
      entityType: "client_account",
      entityId: client.id,
      details: `limit ${client.creditLimit ?? "none"}, ${client.paymentDays} days, ${client.status}`,
    });
    res.json({ success: true, data: client });
  }),
);

router.post(
  "/client-accounts/:id/payments",
  requirePermission("accounting", "post"),
  validate({ params: IdParams, body: ClientPaymentBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const body = ClientPaymentBody.parse(req.body);
    const day = body.date ?? hotelToday();
    if (day > hotelToday())
      throw new Refusal(
        400,
        "a payment cannot be dated ahead",
        "تاريخ الدفعة لا يكون بعد اليوم",
      );
    const { client, line, ledger } = await withTenant(
      propertyId,
      async (tenantDb) => {
        const client = await lockClient(tenantDb, Number(req.params.id));
        const [line] = await tenantDb
          .insert(clientLinesTable)
          .values({
            clientId: client.id,
            kind: "payment",
            lineDate: day,
            dueDate: day,
            amount: money(-body.amount),
            method: body.method,
            reference: body.reference,
            note: body.note,
            createdBy: actor.name,
          })
          .returning();
        await recordMoney(tenantDb, actor, {
          method: body.method,
          amount: body.amount,
          source: "client_account",
          sourceId: line.id,
          note: client.nameEn || client.nameAr,
        });
        const request = clientPaymentPosting(line, client);
        return {
          client,
          line,
          ledger: request ? await postToLedger(tenantDb, request) : null,
        };
      },
    );
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Received ${money(body.amount)} from company account ${client.code}`,
      actionType: "CREATE",
      module: "accounting",
      entityType: "client_line",
      entityId: line.id,
      ...postingRefusalFields(ledger),
    });
    res.status(201).json({ success: true, data: line, ledger });
  }),
);

router.post(
  "/client-accounts/:id/opening",
  requirePermission("accounting", "post"),
  validate({ params: IdParams, body: ClientOpeningBody }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const body = ClientOpeningBody.parse(req.body);
    const { client, line } = await withTenant(propertyId, async (tenantDb) => {
      const client = await lockClient(tenantDb, Number(req.params.id));
      const [line] = await tenantDb
        .insert(clientLinesTable)
        .values({
          clientId: client.id,
          kind: "opening",
          lineDate: body.date,
          dueDate: addDays(body.date, client.paymentDays),
          amount: money(body.amount),
          note: body.note,
          createdBy: actor.name,
        })
        .returning();
      return { client, line };
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Recorded an opening balance of ${line.amount} on company account ${client.code}`,
      actionType: "CREATE",
      module: "accounting",
      entityType: "client_line",
      entityId: line.id,
    });
    res.status(201).json({ success: true, data: line });
  }),
);

router.post(
  "/client-accounts/lines/:id/void",
  requirePermission("accounting", "reverse"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const actor = actorOf(req);
    const id = Number(req.params.id);
    const { line, client } = await withTenant(propertyId, async (tenantDb) => {
      const [line] = await tenantDb
        .select()
        .from(clientLinesTable)
        .where(eq(clientLinesTable.id, id))
        .for("update");
      if (!line || line.voidedAt)
        throw new Refusal(
          404,
          "line not found or already void",
          "السطر غير موجود أو تم إلغاؤه",
        );
      if (line.kind === "folio")
        throw new Refusal(
          409,
          `this came from guest bill #${line.folioId}; void the payment there`,
          `السطر ده جاي من حساب النزيل #${line.folioId}؛ الغي الدفعة من هناك`,
        );
      const [client] = await tenantDb
        .select()
        .from(clientAccountsTable)
        .where(eq(clientAccountsTable.id, line.clientId));
      if (line.kind === "payment") {
        const reversal = await reverseSource(
          tenantDb,
          { type: "client_account", id },
          { by: actor.name },
        );
        if ("closed" in reversal) {
          const refusal = closedPeriodRefusal(reversal.closed);
          throw new Refusal(409, refusal.message, refusal.messageAr);
        }
        await recordMoney(tenantDb, actor, {
          method: line.method,
          amount: Number(line.amount),
          source: "client_account",
          sourceId: id,
          note: client.nameEn || client.nameAr,
        });
      }
      await tenantDb
        .update(clientLinesTable)
        .set({ voidedAt: new Date(), voidedBy: actor.name })
        .where(eq(clientLinesTable.id, id));
      return { line, client };
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Voided ${line.kind} ${line.amount} on company account ${client.code}`,
      actionType: "UPDATE",
      module: "accounting",
      entityType: "client_line",
      entityId: id,
      details: `${line.reference} ${line.note}`.trim() || undefined,
    });
    res.json({ success: true });
  }),
);

export default router;
