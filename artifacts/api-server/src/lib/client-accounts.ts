import { and, eq, isNull, sql } from "drizzle-orm";
import {
  clientAccountsTable,
  clientLinesTable,
  type ClientAccount,
} from "@workspace/db";
import { BOOKS_CURRENCY } from "./ledger.js";
import { addDays } from "./rates.js";
import { Refusal } from "./refusal.js";

const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

type Line = { amount: string | number; dueDate: string };

/**
 * What is still unpaid, charge by charge. Payments clear the charge that falls
 * due first; money paid beyond every charge comes back as one credit.
 */
export function openCharges<T extends Line>(
  lines: T[],
): { open: Array<T & { left: number }>; credit: number } {
  let paid = lines.reduce(
    (sum, line) => sum - Math.min(0, cents(line.amount)),
    0,
  );
  const open: Array<T & { left: number }> = [];
  const charges = lines
    .filter((line) => cents(line.amount) > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  for (const charge of charges) {
    const cleared = Math.min(paid, cents(charge.amount));
    paid -= cleared;
    const left = cents(charge.amount) - cleared;
    if (left > 0) open.push({ ...charge, left: left / 100 });
  }
  return { open, credit: paid / 100 };
}

/** The account, held so two bills cannot pass one credit limit together. */
export async function lockClient(
  tenantDb: any,
  id: number,
): Promise<ClientAccount> {
  const [client] = await tenantDb
    .select()
    .from(clientAccountsTable)
    .where(eq(clientAccountsTable.id, id))
    .for("update");
  if (!client)
    throw new Refusal(
      404,
      "company account not found",
      "حساب الشركة غير موجود",
    );
  return client;
}

export async function clientBalance(
  tenantDb: any,
  clientId: number,
): Promise<number> {
  const [row] = await tenantDb
    .select({
      total: sql<number>`coalesce(sum(${clientLinesTable.amount}), 0)`.mapWith(
        Number,
      ),
    })
    .from(clientLinesTable)
    .where(
      and(
        eq(clientLinesTable.clientId, clientId),
        isNull(clientLinesTable.voidedAt),
      ),
    );
  return row.total;
}

/** Moves part of a guest's bill onto a company's account. */
export async function chargeClient(
  tenantDb: any,
  charge: {
    /** as lockClient returned it, still held */
    client: ClientAccount;
    amount: number;
    currency: string;
    date: string;
    folioId: number;
    folioPostingId: number;
    reference: string;
    guest: string;
    by: string;
  },
): Promise<void> {
  if (charge.amount <= 0)
    throw new Refusal(
      400,
      "to take money back off a company account, void the line that put it there",
      "لإرجاع مبلغ من حساب شركة، الغي السطر اللي حمّله عليها",
    );
  if (charge.currency !== BOOKS_CURRENCY)
    throw new Refusal(
      409,
      `company accounts are kept in ${BOOKS_CURRENCY}, and this bill is in ${charge.currency}`,
      `حسابات الشركات بعملة ${BOOKS_CURRENCY}، والحساب ده بعملة ${charge.currency}`,
    );
  const { client } = charge;
  const name = client.nameEn || client.nameAr;
  if (client.status !== "active")
    throw new Refusal(
      409,
      `${name} is not active, so nothing can be charged to it`,
      `حساب ${client.nameAr || name} موقوف، ومينفعش يتحمّل عليه`,
    );
  if (client.creditLimit !== null) {
    const owed = await clientBalance(tenantDb, client.id);
    if (cents(owed + charge.amount) > cents(client.creditLimit)) {
      const room = (Number(client.creditLimit) - owed).toFixed(2);
      throw new Refusal(
        409,
        `${name} can take ${room} more before its credit limit of ${client.creditLimit}`,
        `المتاح على حساب ${client.nameAr || name} هو ${room} من حد ائتمان ${client.creditLimit}`,
      );
    }
  }
  await tenantDb.insert(clientLinesTable).values({
    clientId: client.id,
    kind: "folio",
    lineDate: charge.date,
    dueDate: addDays(charge.date, client.paymentDays),
    amount: charge.amount.toFixed(2),
    folioId: charge.folioId,
    folioPostingId: charge.folioPostingId,
    reference: charge.reference,
    note: charge.guest,
    createdBy: charge.by,
  });
}

/** The guest's line was voided, so the company no longer owes it. */
export async function uncharge(
  tenantDb: any,
  folioPostingId: number,
  by: string,
): Promise<void> {
  await tenantDb
    .update(clientLinesTable)
    .set({ voidedAt: new Date(), voidedBy: by })
    .where(eq(clientLinesTable.folioPostingId, folioPostingId));
}
