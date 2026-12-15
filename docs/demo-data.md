# Demo data

A seed for the hotel ERP modules, so every screen has something on it without
anyone keying data in by hand: two throwaway properties (`DEMO-MARINA`,
`DEMO-NILE`), each with departments as cost centres, suppliers, stores, a store
item master, purchase requests in every state, orders (one partly received, one
fully received), invoices (one billed above what arrived), payments and a stock
ledger with receipts, issues, a transfer, a count adjustment and a return.

## Run it

Against a **local** database (the script refuses any other host unless you pass
`--force`):

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/housing pnpm demo:seed
```

Super admins see the demo properties in the switcher straight away. For anyone
else, add the properties to that user's list:

```bash
DATABASE_URL=... pnpm demo:seed -- --grant-to <username>
```

## Remove it

```bash
DATABASE_URL=... pnpm demo:clean
```

That drops the two demo schemas, their licenses and property rows, and takes the
demo property ids back out of every user's property list. Nothing else is
touched.

## Why it is safe

- It only ever writes inside the two demo properties it creates itself; a real
  property's suppliers, requests, orders and stock are never read or written.
- Every row is found by a stable code (`MAR-PR-01`, `NIL-GRN-02`, ...) before it
  is inserted, so running the seed twice changes nothing.
- Stock moves are posted through the same helper the API uses, so the ledger's
  balances stay consistent with the moves.
