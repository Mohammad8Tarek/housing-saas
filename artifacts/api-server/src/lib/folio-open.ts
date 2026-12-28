/**
 * Opening the folio a housing placement is billed on.
 *
 * This is a hotel and everyone is billed, so a resident placed in a room gets
 * an account the cashier can charge and close like any guest's. Two things
 * make that account worth opening rather than an empty shell:
 *
 *   • rent. A housing stay is priced per bed per month, which is what the
 *     residents module charges and what a housing bill looks like - not a
 *     nightly rate that would need a checkout date to stop. The monthly rate
 *     plan supplies the amount, and the first month is charged here; the night
 *     audit charges the next one when the date rolls over.
 *   • dates. A placement without an expected checkout gets one month from the
 *     check-in date, written down as an estimate, so departure is never equal
 *     to arrival.
 *
 * When a property has no monthly rate plan, the folio still opens but says so:
 * an account that announces it charged nothing beats a silent zero.
 */
import { sql } from "drizzle-orm";
import { folioPostingEntry } from "./ledger-postings.js";
import { postToLedger } from "./ledger.js";

type Row = Record<string, any>;

export interface HousingFolioInput {
  profileId: number;
  roomId: number | null;
  roomType: string;
  guestName: string;
  checkInDate: string;
  expectedCheckOut?: string | null;
  notes?: string;
}

export interface HousingFolioResult {
  folioId: number;
  checkOutDate: string;
  estimatedCheckOut: boolean;
  ratePlanId: number | null;
  ratePlanName: string;
  rentAmount: number;
  rentPosted: boolean;
  /** Set when the account opened without rent, and why. */
  warningAr?: string;
  warningEn?: string;
}

/** One month after a yyyy-mm-dd date, clamped to the last day of the month. */
export function oneMonthLater(date: string): string {
  const [y, m, d] = date.split("-").map((part) => Number(part));
  if (!y || !m || !d) return date;
  const nextMonth = m === 12 ? 1 : m + 1;
  const nextYear = m === 12 ? y + 1 : y;
  const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

async function currentBusinessDate(
  tenantDb: any,
  fallback: string,
): Promise<string> {
  const res = await tenantDb.execute(
    sql`SELECT business_date FROM business_dates ORDER BY id LIMIT 1`,
  );
  const row = (res?.rows ?? [])[0] as Row | undefined;
  return row?.business_date ? String(row.business_date) : fallback;
}

export async function openHousingFolio(
  tenantDb: any,
  input: HousingFolioInput,
): Promise<HousingFolioResult> {
  const estimated = !input.expectedCheckOut;
  const checkOutDate = input.expectedCheckOut
    ? String(input.expectedCheckOut).slice(0, 10)
    : oneMonthLater(input.checkInDate);

  // The property's monthly plan is the housing tariff. A nightly plan is a
  // hotel rate and would need a checkout date to stop, so it is not used.
  const planRes = await tenantDb.execute(
    sql`SELECT id, name_ar, name_en, base_amount, currency
          FROM rate_plans
         WHERE pricing_mode = 'monthly' AND is_active = true
         ORDER BY id
         LIMIT 1`,
  );
  const plan = (planRes?.rows ?? [])[0] as Row | undefined;
  const rentAmount = plan ? Number(plan.base_amount ?? 0) : 0;

  const notes = [
    input.notes ?? "",
    estimated ? "تاريخ المغادرة تقديري (شهر من تاريخ الدخول)" : "",
    plan ? "" : "لم يُسجَّل إيجار: لا توجد تعريفة سكن شهرية على هذا الفندق",
  ]
    .filter((part) => part.trim() !== "")
    .join(" · ");

  const inserted = await tenantDb.execute(
    sql`INSERT INTO folios
          (stay_type, profile_id, room_id, room_type, guest_name, rate_plan_id,
           check_in_date, check_out_date, status, currency, notes)
        VALUES ('in_house', ${input.profileId}, ${input.roomId},
                ${input.roomType}, ${input.guestName},
                ${plan ? Number(plan.id) : null}, ${input.checkInDate},
                ${checkOutDate}, 'open',
                ${plan ? String(plan.currency ?? "EGP") : "EGP"}, ${notes})
        RETURNING id, currency`,
  );
  const folioRow = (inserted?.rows ?? [])[0] as Row;
  const folioId = Number(folioRow.id);

  let rentPosted = false;
  if (plan && rentAmount > 0) {
    const businessDate = await currentBusinessDate(tenantDb, input.checkInDate);
    const description =
      `إيجار شهر — ${String(plan.name_ar || plan.name_en || "")}`.trim();
    const posting = await tenantDb.execute(
      sql`INSERT INTO folio_postings
            (folio_id, business_date, kind, code, description, quantity,
             unit_amount, amount, source, created_by)
          VALUES (${folioId}, ${businessDate}, 'charge', 'RENT', ${description},
                  1, ${rentAmount}, ${rentAmount}, 'housing', 'placement')
          RETURNING id, business_date, kind, code, amount, description`,
    );
    const postingRow = (posting?.rows ?? [])[0] as Row;
    const entry = folioPostingEntry({
      id: Number(postingRow.id),
      folioId,
      businessDate: String(postingRow.business_date),
      kind: "charge",
      source: "housing",
      amount: rentAmount,
      description,
      code: "RENT",
      currency: String(folioRow.currency ?? "EGP"),
    });
    if (entry) {
      const result = await postToLedger(tenantDb, entry);
      rentPosted = !!result.posted;
    }
  }

  return {
    folioId,
    checkOutDate,
    estimatedCheckOut: estimated,
    ratePlanId: plan ? Number(plan.id) : null,
    ratePlanName: plan ? String(plan.name_ar || plan.name_en || "") : "",
    rentAmount,
    rentPosted,
    ...(plan
      ? {}
      : {
          warningAr:
            "تم فتح حساب للمقيم بدون إيجار: لا توجد تعريفة سكن شهرية على هذا الفندق. أضف تعريفة شهرية من الإعدادات ثم سجّل الإيجار على الحساب.",
          warningEn:
            "The resident's folio opened without rent: this property has no monthly housing rate plan. Add one in Settings, then post the rent on the account.",
        }),
  };
}
