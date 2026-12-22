/**
 * A restaurant check charged to the room.
 *
 * The check posts its own journal entry - the guest owes, revenue and VAT are
 * recognised - and the guest's bill gets one line for the total, so the desk
 * collects it at checkout. That line carries source "restaurant" and has no
 * entry of its own: the money must not be counted twice.
 */
import { sql } from "drizzle-orm";
import { hotelToday } from "./business-date.js";
import { BOOKS_CURRENCY } from "./ledger.js";

type Refusal = { error: string; message: string; messageAr: string };

export type OpenFolio = {
  id: number;
  guestName: string;
  roomType: string;
  checkInDate: string;
  checkOutDate: string;
};

/** The bills a room charge can go on. */
export async function openFolios(tenantDb: any): Promise<OpenFolio[]> {
  const res = await tenantDb.execute(
    sql`SELECT id, guest_name, room_type, check_in_date, check_out_date
          FROM folios
         WHERE status = 'open' AND currency = ${BOOKS_CURRENCY}
         ORDER BY guest_name, id
         LIMIT 500`,
  );
  return (res.rows ?? []).map((row: any) => ({
    id: Number(row.id),
    guestName: String(row.guest_name),
    roomType: String(row.room_type ?? ""),
    checkInDate: String(row.check_in_date),
    checkOutDate: String(row.check_out_date),
  }));
}

export async function chargeToRoom(
  tenantDb: any,
  input: {
    folioId: number;
    checkId: number;
    checkNumber: string;
    total: string;
    actor: string;
  },
): Promise<Refusal | null> {
  const found = await tenantDb.execute(
    sql`SELECT status, currency FROM folios WHERE id = ${input.folioId} FOR UPDATE`,
  );
  const folio = (found.rows ?? [])[0];
  if (!folio) {
    return {
      error: "no_folio",
      message: "choose the guest folio this check is charged to",
      messageAr: "اختر حساب النزيل اللي الفاتورة هتتحمل عليه",
    };
  }
  if (folio.status !== "open" || folio.currency !== BOOKS_CURRENCY) {
    return {
      error: "folio_closed",
      message: `folio ${input.folioId} is not open for charges in ${BOOKS_CURRENCY}`,
      messageAr: `حساب النزيل ${input.folioId} مش مفتوح لاستقبال مبالغ بالجنيه`,
    };
  }
  const day = await tenantDb.execute(
    sql`SELECT business_date FROM business_dates ORDER BY id LIMIT 1`,
  );
  const businessDate = String(
    (day.rows ?? [])[0]?.business_date ?? hotelToday(),
  );
  await tenantDb.execute(
    sql`INSERT INTO folio_postings
          (folio_id, business_date, kind, code, description, quantity,
           unit_amount, amount, reference, source, created_by)
        VALUES (${input.folioId}, ${businessDate}, 'charge', 'REST',
                ${`Restaurant check ${input.checkNumber}`}, 1, ${input.total},
                ${input.total}, ${roomChargeReference(input.checkId)},
                'restaurant', ${input.actor})`,
  );
  return null;
}

const roomChargeReference = (checkId: number) => `check:${checkId}`;

/** Voiding the check takes its line off the bill, while the bill is still open. */
export async function voidRoomCharge(
  tenantDb: any,
  checkId: number,
  actor: string,
): Promise<Refusal | null> {
  const found = await tenantDb.execute(
    sql`SELECT p.id, p.folio_id, f.status
          FROM folio_postings p
          JOIN folios f ON f.id = p.folio_id
         WHERE p.source = 'restaurant'
           AND p.reference = ${roomChargeReference(checkId)}
           AND p.voided_at IS NULL
         FOR UPDATE`,
  );
  const line = (found.rows ?? [])[0];
  if (!line) return null;
  if (line.status !== "open") {
    return {
      error: "folio_closed",
      message: `folio ${line.folio_id} is closed; its bill has been settled with this check on it`,
      messageAr: `حساب النزيل ${line.folio_id} اتقفل والفاتورة دي عليه، فمينفعش تتلغي`,
    };
  }
  await tenantDb.execute(
    sql`UPDATE folio_postings SET voided_at = NOW(), voided_by = ${actor}
         WHERE id = ${line.id}`,
  );
  return null;
}
