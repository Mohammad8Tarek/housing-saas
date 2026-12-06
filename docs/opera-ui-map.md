# BedOps UI map — built like Opera Cloud

One product, many modules. The front office is not a page with tabs; it is a
group of screens, each with its own route and sidebar entry, laid out the way
Opera lays out its accounting screens: a search panel and a result grid on top,
the selected record's detail below, and dialogs for anything that creates or
posts.

This file is the map. It says what exists today, what is next, and where each
screen's API lives, so a new screen slots in without re-deciding the structure.

## Menu structure

```
Front Desk
  Arrivals
  In-House                 (exists: /accommodation/in-house)
  Departures
  Room Assignment          (exists: /accommodation/room-assignment)

Reservations
  Reservations             (exists: /accommodation/reservations)
  Blocks                   (next)

Cashiering
  Billing                  (this phase: /front-office/billing)
  Posting Journal          (next)
  Quick Checkout           (next)
  Cashier Reports          (next)

Rates & Packages
  Rate Plans               (this phase: /front-office/rates)
  Rate Seasons             (next — today a plan owns its seasons)
  Packages                 (next)
  Rate Categories          (next)

Business Date & End of Day
  Business Date & EOD      (this phase: /front-office/business-date)
  Night Audit Runs         (inside the same screen as history today)

Configuration                  (later)
  Transaction codes, market codes, payment methods, room types
```

## Screens in this phase

| Screen                     | Route                         | API                                                                                                                                                                                           | Notes                                                                                                  |
| -------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Billing                    | `/front-office/billing`       | `GET /api/front-office/folios`, `GET /api/front-office/folios/:id`, `POST /api/front-office/folios`, `POST .../postings`, `POST .../payments`, `POST .../postings/:id/void`, `POST .../close` | Folio search grid, folio window with Charges / Payments / History tabs, dialogs for new folio and post |
| Rates & Packages           | `/front-office/rates`         | `GET /api/front-office/rate-plans`, `POST /api/front-office/rate-plans`, `GET /api/front-office/rate-plans/:id/preview`                                                                       | Rate plan grid, plan detail with Prices / Seasons / Price a stay tabs, new plan dialog                 |
| Business Date & End of Day | `/front-office/business-date` | `GET /api/front-office/business-date`, `GET /api/front-office/end-of-day/runs`, `POST /api/front-office/end-of-day/close`                                                                     | Business date and totals, close exceptions, close behind a confirmation dialog, run history            |

`/front-office` redirects to Billing.

## Permissions

All three screens sit behind the `front_office` module.

- `view` — every screen and grid
- `edit` — open a folio, post, void, create a rate plan
- `close_day` — close the business day

No new module or action was added for the split; the existing grants keep
working.

## Layout rules (apply to every screen added here)

1. Screen header: menu path (`Front Office › Cashiering`), title, one line of
   description, and the screen's primary actions on the right.
2. Search panel card first: the fields a cashier would type into, plus a result
   count.
3. Result grid: a real table with one row per record, click a row to select it.
4. Detail below the grid: summary strip, then tabs for the record's facets.
5. Create and post actions open a dialog, never an always-visible form.
6. Empty, loading and error states are explicit — a grid says "no matching
   folios" rather than showing nothing.
7. Every money figure is right-aligned and tabular; every label is bilingual
   (AR/EN) and the layout flips with `dir`.

## Next, in order

1. Posting Journal — the day's postings across all folios, filtered by business
   date, code and cashier; the natural companion to Billing.
2. Arrivals / Departures — built against the live Opera screens from the audit
   spec, not guessed.
3. Packages — package headers with allowance/breakage rules attached to rate
   plans.
4. Rate Seasons as their own screen once a plan can own more than one season.
5. Quick Checkout and Cashier Reports.
