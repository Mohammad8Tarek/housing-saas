# BedOps core (Opera-shaped) — Phase 1 design

Goal: one product with many modules, built the way Opera Cloud is built. Phase 1
is the money layer every other module depends on: **rates, folio, business date**.

Everything here lives in the **property's own tenant schema** (`prop_<id>`), like
every other operational table. No new public-schema table, no cross-property
reads. Tables are created by idempotent `TENANT_MIGRATIONS` entries so every
existing property gets them on the next boot.

## 1. Rates & packages

| table              | purpose                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rate_plans`       | the sellable rate: code, bilingual name, currency, pricing mode (nightly / weekly / monthly), base amount, tax %, included adults, active window |
| `rate_plan_prices` | per-room-type override of the base amount (`room_type` or `room_id`, amount)                                                                     |
| `rate_seasons`     | dated multipliers on a plan (high season ×1.4, Ramadan ×1.2 …), with `start_date`/`end_date`/`multiplier`                                        |

**Rate engine** — one pure, DB-free function in `lib/rates.ts`:

```
computeStayRate({ plan, prices, seasons, checkIn, checkOut, roomType })
  -> { lines: [{ date, amount, seasonName, source }], nights, subtotal, tax, total }
```

Rules: one line per night, room-type price wins over base, the season multiplier
applies to the night's amount, tax computed on the subtotal, half-open interval
(`checkIn <= date < checkOut`), unknown room type falls back to base. It is pure
so it can be unit tested without Postgres, the same way licensing decisions are.

## 2. Folio (resident / guest account)

| table            | purpose                                                                                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `folios`         | one account per stay: stay link, profile link, guest name, currency, `open` / `closed`, opened/closed at and by                                                                           |
| `folio_postings` | the ledger: `business_date`, kind (`charge` / `payment` / `adjustment`), code, description, quantity, unit amount, signed `amount`, payment method + reference, `voided_at`, `created_by` |

Rules that make it auditable:

- **The ledger is append-only.** Nothing is edited or deleted. A mistake is
  voided (`voided_at`) or corrected with an adjustment posting. Balance is always
  `SUM(amount) WHERE voided_at IS NULL`, computed — never stored as truth.
- Charges carry the **business date**, not the wall clock, so a night posted at
  00:30 still belongs to yesterday until the day is closed.
- Payments are postings with a method (`cash` / `card` / `transfer` / `ota`), so
  cashier totals and revenue totals come from one table.
- A folio cannot be closed with a non-zero balance except as a written-off
  adjustment (which the exceptions report shows).

## 3. Business date & end-of-day

| table             | purpose                                                                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `business_dates`  | singleton row per property: `current_date`, `status` (open), `opened_at`, `last_closed_at`, `last_closed_by`                                                     |
| `end_of_day_runs` | one row per close: business date, closed at/by, revenue by code, payments by method, adjustments, `exceptions` jsonb, status `closed` / `closed_with_exceptions` |

`POST /front-office/end-of-day/close` runs in one transaction:

1. lock the business-date row (`SELECT … FOR UPDATE`),
2. collect **exceptions**: open folios with a non-zero balance, negative
   balances, in-house stays with no rate plan, rate nights not yet posted,
   zero-amount postings,
3. snapshot totals (revenue by code, payments by method, adjustments, tax),
4. write the `end_of_day_runs` row, advance `current_date` by one day, stamp
   `last_closed_at/by`,
5. post the next night's rate charges for in-house stays on the new date
   (night audit), skipping stays whose rate is already posted.

Closing twice for the same date is refused. Nothing about a closed date can be
posted again — postings for a closed date are rejected.

## 4. Screens (admin app, module `front_office`)

- **Business Date** — the current business date, its status, today's revenue /
  payments / adjustments, the exception list, and a Close Day button that shows
  the exceptions before committing.
- **Rate Plans** — list + create/edit a plan, its per-room-type prices and
  seasons, and a live preview of what one stay would cost.
- **Folio** — pick an in-house stay, see the ledger with a running balance, and
  post a charge, a payment or an adjustment; close the folio when the balance is
  zero.

## 5. Rules that stay intact

- **Property isolation**: every table in the tenant schema; every route resolves
  the property with `getTenantId`, calls `assertPropertyAccess` before touching
  a schema, and runs its queries inside `withTenant`.
- **Licensing**: the new routes are registered after `licenseGuard()`, so an
  expired licence makes them read-only, a suspended property is refused, and the
  super admin still bypasses. No new licensing logic.
- **Permissions**: new module `front_office` with `view`, `edit` (rates,
  postings) and `close_day` (end of day). Roles get it explicitly; no implicit
  grant.

## 6. What Phase 1 deliberately does not do

No OTA/channel manager, no night-audit scheduling daemon (the close is
user-triggered), no multi-currency conversion, no package breakage/inclusions,
no invoice/AR account hierarchy, no city ledger. Those are Phase 2+ and each gets
its own design.
