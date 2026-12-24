// ============================================================================
// Accounting integration suite
//
// Runs against a REAL api-server + PostgreSQL and checks what the books say
// after each event, not only that the request succeeded. A posted entry can
// never be deleted, so the suite only runs against a local server and skips
// itself (exit 0) otherwise.
//
// Usage:
//   API_URL=http://localhost:4000 ADMIN_USER=admin ADMIN_PASS=... PROPERTY_ID=1 \
//     pnpm run test:accounting
// ============================================================================
import { test, before } from "node:test";
import assert from "node:assert/strict";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(
  /\/+$/,
  "",
);
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASS = process.env.ADMIN_PASS || "Test@12345";
const PROPERTY_ID = Number(process.env.PROPERTY_ID || 1);
const LOCAL = ["localhost", "127.0.0.1"].includes(new URL(API_URL).hostname);

const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
}).format(new Date());
const THIS_MONTH = TODAY.slice(0, 7);
// Months of their own, so a rerun never meets a month an earlier run closed.
const YEAR = 2030 + (Math.floor(Date.now() / 1000) % 900);

let cookie = "";
let csrf = "";
let ready = false;
let accounts = [];

async function api(method, path, body) {
  const url = new URL(`${API_URL}/api${path}`);
  url.searchParams.set("propertyId", String(PROPERTY_ID));
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie();
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  const text = await res.text();
  try {
    return { status: res.status, json: JSON.parse(text) };
  } catch {
    return { status: res.status, json: { raw: text } };
  }
}

const accountId = (code) => accounts.find((a) => a.code === code).id;

/** Debit less credit of one account in the trial balance. */
async function balance(code, period) {
  const { json } = await api(
    "GET",
    `/accounting/trial-balance${period ? `?period=${period}` : ""}`,
  );
  const row = json.data.rows.find((r) => r.code === code);
  return row ? Math.round((row.debit - row.credit) * 100) / 100 : 0;
}

/** How much an account moved while `work` ran. */
async function moved(codes, work) {
  const start = {};
  for (const code of codes) start[code] = await balance(code);
  const result = await work();
  const delta = {};
  for (const code of codes)
    delta[code] = Math.round(((await balance(code)) - start[code]) * 100) / 100;
  return { delta, result };
}

const draft = (entryDate, amount, extra = {}) =>
  api("POST", "/accounting/entries", {
    entryDate,
    descriptionAr: "قيد اختبار",
    lines: [
      { accountId: accountId("1010"), debit: amount },
      { accountId: accountId("4050"), credit: amount },
    ],
    ...extra,
  });

async function posted(entryDate, amount) {
  const created = await draft(entryDate, amount);
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const { id } = created.json.data;
  const done = await api("POST", `/accounting/entries/${id}/post`, {});
  assert.equal(done.status, 200, JSON.stringify(done.json));
  return id;
}

before(async () => {
  if (!LOCAL) return;
  try {
    const login = await api("POST", "/auth/login", {
      username: ADMIN_USER,
      password: ADMIN_PASS,
    });
    if (login.status !== 200) return;
    csrf = (await api("GET", "/csrf")).json.csrfToken;
    await api("POST", "/accounting/accounts/seed", {});
    accounts = (await api("GET", "/accounting/accounts")).json.data;
    ready = accounts.length > 0;
  } catch {
    ready = false;
  }
});

const it = (name, fn) =>
  test(name, async (t) => {
    if (!ready) return t.skip("needs a local API with a chart of accounts");
    await fn(t);
  });

// ─── the ledger ─────────────────────────────────────────────────────────────

it("a reversed entry leaves nothing in the reports", async () => {
  const { delta } = await moved(["1010", "4050"], async () => {
    const id = await posted(TODAY, 100);
    const back = await api("POST", `/accounting/entries/${id}/reverse`, {
      reason: "test",
    });
    assert.equal(back.status, 201, JSON.stringify(back.json));
  });
  assert.deepEqual(delta, { 1010: 0, 4050: 0 });

  const income = await api(
    "GET",
    `/accounting/income-statement?period=${THIS_MONTH}`,
  );
  const trial = await api(
    "GET",
    `/accounting/trial-balance?period=${THIS_MONTH}`,
  );
  assert.equal(trial.json.data.totals.balanced, true);
  assert.equal(income.status, 200);
});

it("numbering survives a deleted draft", async () => {
  const first = await draft(`${YEAR}-01-05`, 5);
  await draft(`${YEAR}-01-06`, 6);
  const gone = await api("DELETE", `/accounting/entries/${first.json.data.id}`);
  assert.equal(gone.status, 200);
  const next = await draft(`${YEAR}-01-07`, 7);
  assert.equal(next.status, 201, JSON.stringify(next.json));
  assert.match(next.json.data.entryNo, /-0003$/);
});

it("a month whose entry was reversed later still takes entries", async () => {
  const id = await posted("2025-01-05", 5);
  const back = await api("POST", `/accounting/entries/${id}/reverse`, {});
  assert.equal(back.status, 201, JSON.stringify(back.json));
  assert.equal(back.json.data.period, THIS_MONTH);
  assert.ok(
    back.json.data.entryNo.startsWith(`JE-${THIS_MONTH.replace("-", "")}-`),
  );
  const next = await draft("2025-01-06", 5);
  assert.equal(next.status, 201, JSON.stringify(next.json));
});

it("entries created at the same moment get different numbers", async () => {
  const all = await Promise.all(
    [1, 2, 3, 4, 5].map((n) => draft(`${YEAR}-02-0${n}`, n)),
  );
  assert.deepEqual(
    all.map((r) => r.status),
    [201, 201, 201, 201, 201],
  );
  assert.equal(new Set(all.map((r) => r.json.data.entryNo)).size, 5);
});

it("one entry is reversed once, however many times it is pressed", async () => {
  const id = await posted(TODAY, 40);
  const all = await Promise.all(
    [1, 2, 3].map(() => api("POST", `/accounting/entries/${id}/reverse`, {})),
  );
  assert.deepEqual(all.map((r) => r.status).sort(), [201, 409, 409]);
});

it("an entry typed by hand is always marked manual", async () => {
  const made = await draft(TODAY, 1, { sourceType: "payroll", sourceId: 1 });
  assert.equal(made.json.data.sourceType, "manual");
  assert.equal(made.json.data.sourceId, null);
});

it("a retired account takes no new lines", async () => {
  const id = accountId("5080");
  await api("PATCH", `/accounting/accounts/${id}`, { isActive: false });
  const made = await api("POST", "/accounting/entries", {
    entryDate: TODAY,
    lines: [
      { accountId: id, debit: 1 },
      { accountId: accountId("1010"), credit: 1 },
    ],
  });
  await api("PATCH", `/accounting/accounts/${id}`, { isActive: true });
  assert.equal(made.status, 400);
});

it("an account with entries cannot become a heading", async () => {
  await posted(TODAY, 1);
  const changed = await api(
    "PATCH",
    `/accounting/accounts/${accountId("1010")}`,
    { isPostable: false },
  );
  assert.equal(changed.status, 409);
});

it("a closed month refuses entries", async () => {
  await posted(`${YEAR}-03-05`, 5);
  const closed = await api("POST", `/accounting/periods/${YEAR}-03/close`, {});
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.equal((await draft(`${YEAR}-03-06`, 5)).status, 409);
});

// ─── what each module puts in the books ─────────────────────────────────────

const TAG = Date.now().toString(36).toUpperCase();
let made = 0;
const code = (prefix) => `${prefix}${TAG}${++made}`;

async function ok(promise, status = 201) {
  const res = await promise;
  assert.equal(res.status, status, JSON.stringify(res.json));
  return res.json;
}

let menu;
async function openCheck() {
  menu ??= await (async () => {
    const outlet = await ok(
      api("POST", "/restaurant/outlets", {
        code: code("O"),
        nameAr: "مطعم",
        nameEn: "Restaurant",
        taxPercent: 14,
        serviceChargePercent: 12,
      }),
    );
    const item = await ok(
      api("POST", "/restaurant/menu/items", {
        outletId: outlet.data.id,
        code: code("I"),
        nameAr: "صنف",
        nameEn: "Item",
        price: 100,
      }),
    );
    return { outletId: outlet.data.id, itemId: item.data.id };
  })();
  const check = await ok(
    api("POST", "/restaurant/checks", { outletId: menu.outletId }),
  );
  const { id } = check.data;
  await ok(
    api("POST", `/restaurant/checks/${id}/items`, {
      menuItemId: menu.itemId,
      quantity: 1,
    }),
  );
  return id;
}
const settle = (id, body) =>
  api("POST", `/restaurant/checks/${id}/settle`, body);

async function openFolio(extra = {}) {
  const made = await ok(
    api("POST", "/front-office/folios", {
      guestName: `نزيل ${TAG}`,
      checkInDate: TODAY,
      checkOutDate: "2099-12-30",
      ...extra,
    }),
  );
  return made.folio;
}
const folioLine = (id, body) =>
  api("POST", `/front-office/folios/${id}/postings`, body);

it("a card check goes to the bank, and voiding it empties the books", async () => {
  const books = ["1010", "1020", "4020", "2020"];
  let id;
  const sale = await moved(books, async () => {
    id = await openCheck();
    await ok(settle(id, { paymentMethod: "card" }), 200);
  });
  assert.deepEqual(sale.delta, {
    1010: 0,
    1020: 127.68,
    4020: -112,
    2020: -15.68,
  });
  const undone = await moved(books, () =>
    ok(api("POST", `/restaurant/checks/${id}/void`, {}), 200),
  );
  assert.deepEqual(undone.delta, {
    1010: 0,
    1020: -127.68,
    4020: 112,
    2020: 15.68,
  });
  const again = await api("POST", `/restaurant/checks/${id}/void`, {});
  assert.equal(again.status, 409);
});

it("a settled check cannot be edited, and is settled once", async () => {
  const id = await openCheck();
  const { delta } = await moved(["1010"], async () => {
    const all = await Promise.all(
      [1, 2, 3].map(() => settle(id, { paymentMethod: "cash" })),
    );
    assert.deepEqual(all.map((r) => r.status).sort(), [200, 409, 409]);
  });
  assert.equal(delta[1010], 127.68);
  const { data } = await ok(api("GET", `/restaurant/checks/${id}`), 200);
  const edit = await api(
    "PATCH",
    `/restaurant/checks/${id}/items/${data.items[0].id}`,
    { quantity: 5 },
  );
  assert.equal(edit.status, 409);
  // and a line is reached only through its own check
  const other = await openCheck();
  const stray = await api(
    "PATCH",
    `/restaurant/checks/${other}/items/${data.items[0].id}`,
    { quantity: 5 },
  );
  assert.equal(stray.status, 404);
});

it("a complimentary check earns nothing", async () => {
  const { delta } = await moved(["1010", "1020", "4020"], async () => {
    const id = await openCheck();
    await ok(settle(id, { paymentMethod: "complimentary" }), 200);
  });
  assert.deepEqual(delta, { 1010: 0, 1020: 0, 4020: 0 });
});

it("a room charge lands on the guest's bill, once in the books", async () => {
  const folio = await openFolio();
  const id = await openCheck();
  assert.equal(
    (await settle(id, { paymentMethod: "room_charge" })).status,
    400,
  );
  const charged = await moved(["1030", "4020"], () =>
    ok(settle(id, { paymentMethod: "room_charge", folioId: folio.id }), 200),
  );
  assert.deepEqual(charged.delta, { 1030: 127.68, 4020: -112 });
  let bill = await ok(api("GET", `/front-office/folios/${folio.id}`), 200);
  assert.equal(bill.summary.balance, 127.68);

  const line = bill.postings[0];
  const wrongDoor = await api(
    "POST",
    `/front-office/folios/${folio.id}/postings/${line.id}/void`,
    {},
  );
  assert.equal(wrongDoor.status, 409);
  await ok(api("POST", `/restaurant/checks/${id}/void`, {}), 200);
  bill = await ok(api("GET", `/front-office/folios/${folio.id}`), 200);
  assert.equal(bill.summary.balance, 0);
});

it("a discount and a refund move the guest's bill and the books together", async () => {
  const folio = await openFolio();
  const { delta } = await moved(["1010", "1030", "4010", "4050"], async () => {
    await ok(folioLine(folio.id, { kind: "charge", amount: 500 }));
    await ok(folioLine(folio.id, { kind: "adjustment", amount: -50 }));
    await ok(
      folioLine(folio.id, { kind: "payment", amount: 500, method: "cash" }),
    );
    const last = await ok(
      folioLine(folio.id, { kind: "payment", amount: -50, method: "cash" }),
    );
    assert.equal(last.folio.summary.balance, 0);
    assert.equal(last.folio.summary.payments, 450);
  });
  assert.deepEqual(delta, { 1010: 450, 1030: 0, 4010: 0, 4050: -450 });
  assert.equal(
    (await folioLine(folio.id, { kind: "charge", amount: -5 })).status,
    400,
  );
});

const setRate = (currency, date, rate) =>
  api("POST", "/accounting/currencies/rates", { currency, date, rate });
const dollarPlan = () =>
  api("POST", "/front-office/rate-plans", {
    code: code("U"),
    nameEn: "USD",
    currency: "USD",
    baseAmount: 100,
    taxPercent: 14,
  });

it("a bill in dollars is worth its day's rate, and closes at zero", async () => {
  assert.equal((await dollarPlan()).status, 409, "no rate, no dollars");
  assert.equal((await setRate("EGP", TODAY, 1)).status, 400);
  await ok(setRate("USD", "2010-01-01", 50));
  const plan = await ok(dollarPlan());
  const books = ["1010", "1030", "2020", "4010", "4050", "5120"];
  const nothing = Object.fromEntries(books.map((account) => [account, 0]));

  const { delta: billed, result: folio } = await moved(books, () =>
    openFolio({ ratePlanId: plan.id }),
  );
  assert.equal(folio.currency, "USD");
  assert.equal(folio.summary.balance, 114);
  assert.deepEqual(billed, {
    ...nothing,
    1030: 5700,
    4010: -5000,
    2020: -700,
  });

  // The dollar goes up. A discount undoes the charge at the rate it was made
  // at; money comes in at today's, and the hotel gains the difference.
  await ok(setRate("USD", TODAY, 52));
  const less = await moved(books, () =>
    ok(folioLine(folio.id, { kind: "adjustment", amount: -14 })),
  );
  assert.deepEqual(less.delta, { ...nothing, 1030: -700, 4050: 700 });
  const pay = (id, body) =>
    ok(folioLine(id, { kind: "payment", method: "cash", ...body }));
  const half = await moved(books, () => pay(folio.id, { amount: 60 }));
  assert.deepEqual(half.delta, {
    ...nothing,
    1010: 3120,
    1030: -3000,
    5120: -120,
  });
  // and the rest in pounds
  const rest = await moved(books, () =>
    pay(folio.id, { amount: 2080, currency: "EGP" }),
  );
  assert.equal(rest.result.folio.summary.balance, 0);
  assert.deepEqual(rest.delta, {
    ...nothing,
    1010: 2080,
    1030: -2000,
    5120: -80,
  });

  // dollars on a bill in pounds, and taken back
  const local = await openFolio();
  await ok(folioLine(local.id, { kind: "charge", amount: 520 }));
  assert.equal(
    (
      await folioLine(local.id, {
        kind: "charge",
        amount: 1,
        currency: "USD",
      })
    ).status,
    400,
  );
  const abroad = await moved(books, () =>
    pay(local.id, { amount: 10, currency: "USD" }),
  );
  assert.equal(abroad.delta["1010"], 520);
  const line = abroad.result.folio.postings.at(-1);
  assert.deepEqual([line.amount, line.tenderedAmount], [-520, 10]);
  const back = await moved(books, () =>
    ok(
      api(
        "POST",
        `/front-office/folios/${local.id}/postings/${line.id}/void`,
        {},
      ),
      200,
    ),
  );
  assert.equal(back.delta["1010"], -520);

  const aging = await ok(api("GET", "/accounting/aging?side=receivable"), 200);
  assert.deepEqual(aging.data.ledger.foreign, []);
});

it("a bill sent to a company is owed by it, within its limit, until it pays", async () => {
  const books = ["1010", "1020", "1030", "1080"];
  const { data: client } = await ok(
    api("POST", "/client-accounts", {
      code: code("CO"),
      nameAr: "شركة النيل",
      creditLimit: 1000,
      paymentDays: 15,
    }),
  );
  const standing = async () =>
    (await ok(api("GET", `/client-accounts/${client.id}`), 200)).data;
  const bill = (folio, amount) =>
    folioLine(folio.id, {
      kind: "payment",
      amount,
      method: "company",
      clientAccountId: client.id,
    });
  const folio = await openFolio();
  await ok(folioLine(folio.id, { kind: "charge", amount: 1500 }));

  assert.equal((await bill(folio, 1000.01)).status, 409, "over the limit");
  assert.equal((await bill(folio, -10)).status, 400);
  assert.equal(
    (
      await folioLine(folio.id, {
        kind: "payment",
        amount: 5,
        method: "company",
      })
    ).status,
    404,
  );
  const sent = await moved(books, () => ok(bill(folio, 1000)));
  assert.deepEqual(sent.delta, { 1010: 0, 1020: 0, 1030: -1000, 1080: 1000 });
  const line = sent.result.folio.postings.find((p) => p.method === "company");
  assert.equal(line.description, "شركة النيل");
  assert.equal((await bill(folio, 1)).status, 409, "the limit is used up");

  const voided = await moved(books, () =>
    ok(
      api("POST", `/front-office/folios/${folio.id}/postings/${line.id}/void`),
      200,
    ),
  );
  assert.deepEqual(voided.delta, { 1010: 0, 1020: 0, 1030: 1000, 1080: -1000 });
  assert.equal((await standing()).balance, 0);

  await ok(bill(folio, 600));
  await ok(bill(folio, 300));
  const receive = (body) =>
    api("POST", `/client-accounts/${client.id}/payments`, body);
  const paid = await moved(books, () =>
    ok(receive({ amount: 700, method: "transfer", reference: "T1" })),
  );
  assert.deepEqual(paid.delta, { 1010: 0, 1020: 700, 1030: 0, 1080: -700 });
  const now = await standing();
  assert.equal(now.balance, 200);
  assert.deepEqual(
    now.open.map((row) => row.left),
    [200],
  );
  assert.equal(
    (await receive({ amount: 1, method: "cash", date: "2999-01-01" })).status,
    400,
  );

  const aging = await ok(api("GET", "/accounting/aging?side=company"), 200);
  const party = aging.data.parties.find((p) => p.nameAr === "شركة النيل");
  assert.equal(party.total, 200);
  assert.equal(party.notDue, 200);
  assert.equal(aging.data.ledger.difference, 0);

  const payment = now.lines.find((row) => row.kind === "payment");
  const undone = await moved(books, () =>
    ok(api("POST", `/client-accounts/lines/${payment.id}/void`), 200),
  );
  assert.deepEqual(undone.delta, { 1010: 0, 1020: -700, 1030: 0, 1080: 700 });
  const charge = now.lines.find((row) => row.kind === "folio" && !row.voidedAt);
  assert.equal(
    (await api("POST", `/client-accounts/lines/${charge.id}/void`)).status,
    409,
    "a guest's line is voided on the guest's bill",
  );

  const { code: used, ...card } = client;
  await ok(
    api("PUT", `/client-accounts/${client.id}`, {
      code: used,
      nameAr: card.nameAr,
      status: "inactive",
    }),
    200,
  );
  assert.equal((await bill(folio, 1)).status, 409, "inactive");
  assert.equal(
    (await api("POST", "/client-accounts", { code: used, nameAr: "x" })).status,
    409,
  );
  await ok(
    folioLine(folio.id, { kind: "payment", amount: 600, method: "card" }),
  );
  await ok(api("POST", `/front-office/folios/${folio.id}/close`, {}), 200);
});

it("a company's opening balance is owed without posting twice", async () => {
  const { data: client } = await ok(
    api("POST", "/client-accounts", { code: code("OP"), nameEn: "Opening Co" }),
  );
  const { delta } = await moved(["1080", "3030"], () =>
    ok(
      api("POST", `/client-accounts/${client.id}/opening`, {
        amount: 250,
        date: "2026-01-31",
      }),
    ),
  );
  assert.deepEqual(delta, { 1080: 0, 3030: 0 });
  const { data } = await ok(api("GET", `/client-accounts/${client.id}`), 200);
  assert.equal(data.balance, 250);
  assert.equal(data.overdue, 250);
  await ok(api("POST", `/client-accounts/lines/${data.lines[0].id}/void`), 200);
});

it("a bank account is agreed with its statement, line by line", async () => {
  const bankCode = code("B");
  const bank = (
    await ok(
      api("POST", "/accounting/accounts", {
        code: bankCode,
        nameAr: "بنك تاني",
        nameEn: "Second bank",
        accountType: "asset",
      }),
    )
  ).data.id;
  const base = `/accounting/bank/${bank}`;
  const book = async (date, amount) => {
    const lines = [
      { accountId: bank, [amount > 0 ? "debit" : "credit"]: Math.abs(amount) },
      {
        accountId: accountId("4050"),
        [amount > 0 ? "credit" : "debit"]: Math.abs(amount),
      },
    ];
    const { data } = await ok(
      api("POST", "/accounting/entries", {
        entryDate: date,
        descriptionAr: "حركة بنك",
        lines,
      }),
    );
    await ok(api("POST", `/accounting/entries/${data.id}/post`, {}), 200);
    return data.id;
  };
  const day = (n) => `2010-01-${String(n).padStart(2, "0")}`;
  const view = async () => (await ok(api("GET", base), 200)).data;
  const match = (bankLineIds, bookLineIds, difference) =>
    api("POST", `${base}/matches`, { bankLineIds, bookLineIds, difference });

  await book(day(2), 1000);
  await book(day(5), 200);
  await book(day(6), 300);
  await book(day(20), -50); // a cheque nobody has cashed yet
  const mistake = await book(day(7), 77);
  const back = await api("POST", `/accounting/entries/${mistake}/reverse`, {});
  assert.ok(back.status < 300, JSON.stringify(back.json));

  const csv = [
    "التاريخ,البيان,المرجع,وارد,منصرف",
    `${day(3)},إيداع,D1,"1,000.00",`,
    `08/01/2010,تسوية كروت,C1,490,`,
    `${day(31)},مصاريف,,,15`,
  ].join("\n");
  const send = (dryRun) =>
    ok(api("POST", `${base}/import`, { csv, dryRun }), 200);
  assert.equal((await send(true)).data.toCreate, 3);
  assert.equal((await view()).bank.length, 0);
  assert.equal((await send(false)).data.written, true);
  assert.equal((await send(true)).data.toCreate, 0, "the same file again");

  // the deposit has one partner; the reversed entry cancels itself out
  const auto = await ok(api("POST", `${base}/auto-match`, {}), 200);
  assert.equal(auto.data.matched, 2);
  let now = await view();
  assert.deepEqual(
    now.books.map((row) => row.amount),
    [200, 300, -50],
  );
  const [cards, fee] = now.bank;
  const sales = now.books.slice(0, 2).map((row) => row.id);

  // 490 for cards that sold 500: the bank kept ten
  assert.equal((await match([cards.id], sales)).status, 400);
  const kept = await moved(["5070"], () =>
    ok(match([cards.id], sales, { accountId: accountId("5070") })),
  );
  assert.equal(kept.delta["5070"], 10);
  assert.equal((await match([cards.id], sales)).status, 409, "matched once");

  const finish = (statementBalance) =>
    api("POST", `${base}/reconciliations`, {
      statementDate: day(31),
      statementBalance,
    });
  assert.equal((await finish(1475)).status, 409, "the fee is still open");
  await ok(match([fee.id], [], { accountId: accountId("5070") }));
  assert.equal((await finish(1470)).status, 409, "not what the lines come to");
  const { data: report } = await ok(finish(1475));
  // the mistake was put right later, so on that day the books still held it
  assert.equal(Number(report.bookBalance), 1502);
  assert.deepEqual(
    report.openItems.books.map((row) => row.amount),
    [77, -50],
  );

  // nothing up to that day moves until it is undone
  now = await view();
  const early = { date: day(30), amount: 5, description: "x" };
  assert.equal((await api("POST", `${base}/lines`, early)).status, 409);
  const settled = now.matches.find((row) => row.settledOn === day(8));
  const undo = () => api("DELETE", `/accounting/bank/matches/${settled.id}`);
  assert.equal((await undo()).status, 409);
  await ok(api("DELETE", `/accounting/bank/reconciliations/${report.id}`), 200);
  await ok(undo(), 200);
  assert.equal(
    (await api("DELETE", `/accounting/accounts/${bank}`)).status,
    409,
  );
});

it("a waived night takes its tax with it and does not come back", async () => {
  const plan = await ok(
    api("POST", "/front-office/rate-plans", {
      code: code("E"),
      nameEn: "EGP",
      baseAmount: 100,
      taxPercent: 14,
    }),
  );
  const folio = await openFolio({ ratePlanId: plan.id });
  const night = folio.postings.find((p) => p.code === "ROOM");
  const { result, delta } = await moved(["1030"], () =>
    ok(
      api(
        "POST",
        `/front-office/folios/${folio.id}/postings/${night.id}/void`,
        {},
      ),
      200,
    ),
  );
  assert.equal(result.folio.summary.balance, 0);
  assert.equal(delta[1030], -114);
  // Guests opened without a price hold the day until each one has a plan.
  const audit = () =>
    ok(api("POST", "/front-office/night-audit/post", {}), 200);
  for (const { folioId } of (await audit()).exceptions) {
    await ok(
      api("PUT", `/front-office/folios/${folioId}/rate-plan`, {
        ratePlanId: plan.id,
      }),
      200,
    );
  }
  await audit();
  await ok(api("POST", "/front-office/end-of-day/close", {}), 200);
  const after = await ok(api("GET", `/front-office/folios/${folio.id}`), 200);
  assert.equal(
    after.postings.filter((p) => p.businessDate === night.businessDate).length,
    0,
  );
});

it("a closed day reopens once, and closing it again rewrites its reports", async () => {
  const closed = async () =>
    (await ok(api("GET", "/front-office/end-of-day/runs"), 200)).runs[0];
  const { businessDate: day } = await closed();
  const reopen = (reason) =>
    api("POST", "/front-office/end-of-day/reopen", { reason });
  assert.equal((await reopen("no")).status, 400);
  assert.equal((await ok(reopen("closed early"), 200)).businessDate, day);
  const run = await closed();
  assert.equal(run.status, "reopened");
  assert.equal(run.reopenReason, "closed early");
  assert.equal((await reopen("closed early")).status, 409);
  await ok(api("POST", "/front-office/end-of-day/close", {}), 200);
  assert.notEqual((await closed()).status, "reopened");
});

it("club and sports money is booked the day it is collected", async () => {
  const tier = await ok(
    api("POST", "/memberships/tiers", {
      code: code("T"),
      nameAr: "ذهبي",
      nameEn: "Gold",
      price: 1000,
      billingPeriod: "annual",
    }),
  );
  const member = await ok(
    api("POST", "/memberships/members", { fullNameAr: "عضو" }),
  );
  const { data: sub } = await ok(
    api("POST", `/memberships/members/${member.data.id}/subscriptions`, {
      tierId: tier.data.id,
      paidAmount: "",
    }),
  );
  const collect = (body, status = 200) =>
    ok(api("PATCH", `/memberships/subscriptions/${sub.id}`, body), status);
  const club = await moved(["1010", "1020", "4030"], async () => {
    await collect({ paidAmount: 600 });
    await collect({ paidAmount: 1000, paymentMethod: "card" });
    await collect({ notes: "no money moved" });
    await collect({ paidAmount: 900 });
  });
  assert.deepEqual(club.delta, { 1010: 500, 1020: 400, 4030: -900 });
  await collect({ paidAmount: 5000 }, 400);

  const activity = await ok(
    api("POST", "/sports/activities", {
      code: code("S"),
      nameAr: "تنس",
      nameEn: "Tennis",
      nonMemberPrice: 300,
    }),
  );
  const { data: enrolment } = await ok(
    api("POST", `/sports/activities/${activity.data.id}/enrollments`, {
      participantKind: "guest",
      guestName: "زائر",
    }),
  );
  const sport = await moved(["1010", "4040"], () =>
    ok(
      api("PATCH", `/sports/enrollments/${enrolment.id}`, { paidAmount: 300 }),
      200,
    ),
  );
  assert.deepEqual(sport.delta, { 1010: 300, 4040: -300 });
});

it("paying a payroll clears what its approval accrued", async () => {
  const period = `${YEAR}-04`;
  const staff = await ok(
    api("POST", "/hr/employees", {
      code: code("E"),
      fullNameAr: "موظف",
      hireDate: "2025-01-01",
      baseSalary: 5000,
      phone: "0100",
    }),
  );
  await ok(
    api("POST", "/hr/employees", {
      code: code("E"),
      fullNameAr: "موظف سابق",
      hireDate: "2024-01-01",
      endDate: "2025-01-31",
      baseSalary: 9000,
    }),
  );
  const cleared = await ok(
    api("PATCH", `/hr/employees/${staff.data.id}`, { phone: null }),
    200,
  );
  assert.equal(cleared.data.phone, "");

  // a draft can be thrown away and built again
  const first = await ok(api("POST", "/hr/payroll", { period }));
  await ok(api("DELETE", `/hr/payroll/${first.data.id}`), 200);
  const { data: run } = await ok(api("POST", "/hr/payroll", { period }));
  const { data } = await ok(api("GET", `/hr/payroll/${run.id}`), 200);
  assert.ok(!data.lines.some((line) => line.employeeName === "موظف سابق"));

  const { delta } = await moved(["2030", "1020", "5020"], async () => {
    await ok(api("POST", `/hr/payroll/${run.id}/approve`, {}), 200);
    const paid = await Promise.all(
      [1, 2].map(() => api("POST", `/hr/payroll/${run.id}/pay`, {})),
    );
    assert.deepEqual(paid.map((r) => r.status).sort(), [200, 409]);
  });
  assert.deepEqual(delta, {
    2030: 0,
    1020: -Number(run.totalNet),
    5020: Number(run.totalNet),
  });
  assert.equal((await api("DELETE", `/hr/payroll/${run.id}`)).status, 409);
});

it("absence, insurance and tax come off the pay and go to whom they are owed", async () => {
  const period = `${YEAR}-05`;
  const rules = (body) => ok(api("PUT", "/hr/payroll/rules", body), 200);
  const staff = await ok(
    api("POST", "/hr/employees", {
      code: code("P"),
      fullNameAr: "بالقواعد",
      hireDate: "2025-01-01",
      baseSalary: 9000,
      insurableWage: 5000,
    }),
  );
  const day = `${period}-04`;
  const leave = await ok(
    api("POST", "/hr/leave", {
      employeeId: staff.data.id,
      leaveType: "unpaid",
      startDate: day,
      endDate: day,
    }),
  );
  await ok(
    api("POST", `/hr/leave/${leave.data.id}/decide`, { decision: "approved" }),
    200,
  );
  assert.equal(
    (
      await api("PUT", "/hr/payroll/rules", {
        taxBands: [{ upTo: 5, rate: 1 }],
      })
    ).status,
    400,
  );
  await rules({
    fromAttendance: true,
    deductInsurance: true,
    insuranceRate: 11,
    employerInsuranceRate: 18.75,
    insuranceLimits: [{ from: "2026-01", min: 2700, max: 16700 }],
    deductTax: true,
    taxExemption: 20000,
    taxBands: [
      { upTo: 40000, rate: 0 },
      { upTo: null, rate: 10 },
    ],
    fundRate: 0.05,
  });
  try {
    const { data: run } = await ok(api("POST", "/hr/payroll", { period }));
    // the rules can change; the draft keeps the ones it was built with
    await rules({});
    const lines = async () =>
      (await ok(api("GET", `/hr/payroll/${run.id}`), 200)).data;
    const line = (await lines()).lines.find(
      (row) => row.employeeId === staff.data.id,
    );
    // a day of 9,000 is 300; 11% of 5,000 is 550;
    // (8,150 × 12 − 20,000 − 40,000) × 10% / 12 = 315, and the fund 4.35
    assert.equal(Number(line.absence), 300);
    assert.equal(Number(line.insurance), 550);
    assert.equal(Number(line.tax), 319.35);
    assert.equal(Number(line.employerInsurance), 937.5);
    assert.equal(Number(line.net), 9000 - 300 - 550 - 319.35);

    await ok(
      api("PATCH", `/hr/payroll/${run.id}/lines/${line.id}`, {
        absence: 0,
        deductions: 100,
      }),
      200,
    );
    const { run: now, lines: all } = await lines();
    const edited = all.find((row) => row.id === line.id);
    assert.equal(Number(edited.tax), 349.5);
    assert.equal(Number(edited.net), 9000 - 550 - 349.5 - 100);

    const cents = (value) => Math.round(Number(value) * 100) / 100;
    const owed = ["2030", "2060", "2070", "5020", "5110"];
    const { delta } = await moved(owed, async () => {
      const done = await ok(
        api("POST", `/hr/payroll/${run.id}/approve`, {}),
        200,
      );
      assert.equal(done.ledger.posted, true, JSON.stringify(done.ledger));
      await ok(api("POST", `/hr/payroll/${run.id}/pay`, {}), 200);
    });
    assert.deepEqual(delta, {
      // only what was typed by hand is still owed from the pay itself
      2030: -100,
      2060: -cents(
        Number(now.totalInsurance) + Number(now.totalEmployerInsurance),
      ),
      2070: -Number(now.totalTax),
      5020: cents(Number(now.totalGross) - Number(now.totalAbsence)),
      5110: Number(now.totalEmployerInsurance),
    });
  } finally {
    await rules({});
  }
});

it("a supplier bill is recorded once, dated right, and can be voided", async () => {
  const supplier = await ok(
    api("POST", "/suppliers/suppliers", { code: code("V"), name: code("Sup") }),
  );
  const bill = (invoiceNumber, extra = {}) =>
    api("POST", "/procurement/invoices", {
      invoiceNumber,
      supplierId: supplier.data.id,
      invoiceDate: TODAY,
      subtotal: 100,
      taxAmount: 14,
      ...extra,
    });
  const number = code("INV");
  const twice = await Promise.all([bill(number), bill(number)]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409]);
  const kept = twice.find((r) => r.status === 201).json.data;

  const { delta } = await moved(["2010", "5010", "1070"], () =>
    ok(
      api("POST", `/procurement/invoices/${kept.id}/void`, {
        reason: "wrong supplier",
      }),
      200,
    ),
  );
  assert.deepEqual(delta, { 2010: 114, 5010: -100, 1070: -14 });
  // the right one can now be recorded under the same number
  const { data: right } = await ok(bill(number));

  const pays = await Promise.all(
    [1, 2, 3].map(() =>
      api("POST", `/procurement/invoices/${right.id}/payments`, {
        amount: 114,
        method: "cash",
      }),
    ),
  );
  assert.deepEqual(pays.map((r) => r.status).sort(), [201, 409, 409]);
  const late = await api("POST", `/procurement/invoices/${right.id}/void`, {
    reason: "too late",
  });
  assert.equal(late.status, 409);

  const typed = await ok(bill(code("INV"), { invoiceDate: "05/11/2026" }));
  assert.equal(typed.data.invoiceDate, "2026-11-05");
  assert.match(typed.ledger.entryNo, /^JE-202611-/);
  assert.equal(
    (await bill(code("INV"), { expenseAccountCode: "9999" })).status,
    400,
  );
});

it("money the books refused can be posted once they open again", async () => {
  const supplier = await ok(
    api("POST", "/suppliers/suppliers", { code: code("V"), name: code("Sup") }),
  );
  const month = `${YEAR}-05`;
  await posted(`${month}-05`, 5);
  await ok(api("POST", `/accounting/periods/${month}/close`, {}), 200);
  const { data: bill, ledger } = await ok(
    api("POST", "/procurement/invoices", {
      invoiceNumber: code("INV"),
      supplierId: supplier.data.id,
      invoiceDate: `${month}-06`,
      subtotal: 70,
    }),
  );
  assert.equal(ledger.posted, false);
  const refusal = async () =>
    (
      await ok(api("GET", "/accounting/posting-refusals?limit=200"), 200)
    ).data.find(
      (row) => row.module === "procurement" && row.entityId === bill.id,
    );
  let row = await refusal();
  for (let i = 0; !row && i < 20; i++) {
    await new Promise((done) => setTimeout(done, 100));
    row = await refusal();
  }
  assert.ok(row, "the refusal is on the list");
  await ok(
    api("POST", `/accounting/periods/${month}/reopen`, { reason: "test" }),
    200,
  );
  const { delta } = await moved(["2010", "5010"], async () => {
    const press = () =>
      api("POST", `/accounting/posting-refusals/${row.id}/repost`, {});
    assert.equal((await press()).json.ledger.posted, true);
    assert.equal((await press()).json.alreadyPosted, true);
  });
  assert.deepEqual(delta, { 2010: -70, 5010: 70 });
});

// ─── stock in the books ─────────────────────────────────────────────────────

const STOCK = ["1040", "2050", "5010", "5090"];

async function storeItem(category = "fnb") {
  const stores = (await ok(api("GET", "/inventory/locations"), 200)).data;
  const { data } = await ok(
    api("POST", "/inventory/items", {
      code: code("SI"),
      name: code("Rice"),
      category,
      unit: "kg",
      defaultLocationId: stores[0].id,
    }),
  );
  return { id: data.id, from: stores[0].id, to: stores[1].id };
}

const move = (item, kind, quantity, extra = {}) =>
  api("POST", "/inventory/moves", {
    itemId: item.id,
    locationId: item.from,
    kind,
    quantity,
    ...extra,
  });

/** An issued order, made the way the screens make it: request, approval, order. */
async function issuedOrder(items, currency) {
  const supplier = await ok(
    api("POST", "/suppliers/suppliers", { code: code("V"), name: code("Sup") }),
  );
  const request = await ok(
    api("POST", "/procurement/requests", {
      title: code("Req"),
      items,
      currency,
    }),
  );
  const path = `/procurement/requests/${request.data.id}`;
  await ok(api("POST", `${path}/submit`, {}), 200);
  await ok(api("POST", `${path}/approve`, {}), 200);
  const order = await ok(
    api("POST", `${path}/convert`, { supplierId: supplier.data.id }),
  );
  const orderId = order.data.id ?? order.data.order.id;
  await ok(api("POST", `/procurement/orders/${orderId}/issue`, {}), 200);
  return (await ok(api("GET", `/procurement/orders/${orderId}`), 200)).data;
}

it("stock moves the books at what the store paid on average", async () => {
  const item = await storeItem();
  const step = async (work) => (await moved(STOCK, () => ok(work()))).delta;

  assert.deepEqual(
    await step(() => move(item, "receipt", 10, { unitCost: 10 })),
    { 1040: 100, 2050: -100, 5010: 0, 5090: 0 },
  );
  await step(() => move(item, "receipt", 5, { unitCost: 20 }));
  // 200 over 15 units: three go out at 13.33 each
  assert.deepEqual(await step(() => move(item, "issue", 3)), {
    1040: -40,
    2050: 0,
    5010: 40,
    5090: 0,
  });
  assert.deepEqual(await step(() => move(item, "return", 3)), {
    1040: 40,
    2050: 0,
    5010: -40,
    5090: 0,
  });
  assert.deepEqual(await step(() => move(item, "adjustment", -6)), {
    1040: -80,
    2050: 0,
    5010: 0,
    5090: 80,
  });
  // Two of nine go to the other store: nothing the hotel owns has changed.
  assert.deepEqual(
    await step(() =>
      api("POST", "/inventory/transfers", {
        itemId: item.id,
        fromLocationId: item.from,
        toLocationId: item.to,
        quantity: 2,
      }),
    ),
    { 1040: 0, 2050: 0, 5010: 0, 5090: 0 },
  );
  // The last units take all that is left, so nothing stays behind on the shelf.
  const { delta } = await moved(STOCK, async () => {
    await ok(move(item, "issue", 7));
    await ok(move({ ...item, from: item.to }, "issue", 2));
  });
  assert.deepEqual(delta, { 1040: -120, 2050: 0, 5010: 120, 5090: 0 });
  assert.equal((await move(item, "issue", 1)).status, 409);
});

it("the cost on an item's card is only typed while the shelf is empty", async () => {
  const item = await storeItem();
  const cost = async () =>
    Number(
      (await ok(api("GET", "/inventory/items"), 200)).data.find(
        (row) => row.id === item.id,
      ).unitCost,
    );
  await ok(api("PATCH", `/inventory/items/${item.id}`, { unitCost: 7 }), 200);
  assert.equal(await cost(), 7);
  await ok(move(item, "receipt", 4, { unitCost: 9 }));
  await ok(api("PATCH", `/inventory/items/${item.id}`, { unitCost: 1 }), 200);
  assert.equal(await cost(), 9);
});

it("goods bought for the store are an asset, and their bill clears what is owed", async () => {
  const item = await storeItem();
  const order = await issuedOrder([
    { description: "Rice", quantity: 10, unitPrice: 30, storeItemId: item.id },
    { description: "Delivery", quantity: 1, unitPrice: 100 },
  ]);
  const [rice, delivery] = order.items;
  assert.equal(rice.storeItemId, item.id);

  const receive = await moved(STOCK, () =>
    ok(
      api("POST", `/procurement/orders/${order.id}/receipts`, {
        items: [
          { orderItemId: rice.id, quantityReceived: 10 },
          { orderItemId: delivery.id, quantityReceived: 1 },
        ],
      }),
    ),
  );
  assert.deepEqual(receive.delta, { 1040: 300, 2050: -300, 5010: 0, 5090: 0 });

  const bill = (subtotal) =>
    ok(
      api("POST", "/procurement/invoices", {
        invoiceNumber: code("INV"),
        orderId: order.id,
        subtotal,
        taxAmount: 0,
      }),
    );
  const half = await moved(STOCK, () => bill(200));
  assert.deepEqual(half.delta, { 1040: 0, 2050: 150, 5010: 50, 5090: 0 });
  const rest = await moved([...STOCK, "2010"], () => bill(200));
  assert.deepEqual(rest.delta, {
    1040: 0,
    2050: 150,
    5010: 50,
    5090: 0,
    2010: -200,
  });
  // A bill taken back is owed for as received goods again, and can be redone.
  const undo = await moved(STOCK, () =>
    ok(
      api("POST", `/procurement/invoices/${rest.result.data.id}/void`, {
        reason: "wrong number",
      }),
      200,
    ),
  );
  assert.deepEqual(undo.delta, { 1040: 0, 2050: -150, 5010: -50, 5090: 0 });
  const again = await moved(STOCK, () => bill(200));
  assert.deepEqual(again.delta, { 1040: 0, 2050: 150, 5010: 50, 5090: 0 });
});

it("goods bought in euros sit in the store in pounds, and nothing is left owing", async () => {
  await ok(setRate("EUR", "2010-01-01", 50));
  await ok(setRate("EUR", TODAY, 60));
  const item = await storeItem();
  const order = await issuedOrder(
    [{ description: "Tea", quantity: 10, unitPrice: 2, storeItemId: item.id }],
    "EUR",
  );
  const books = ["1020", "1040", "2010", "2050", "5120"];
  const nothing = Object.fromEntries(books.map((account) => [account, 0]));
  const arrive = (receivedDate) =>
    moved(books, () =>
      ok(
        api("POST", `/procurement/orders/${order.id}/receipts`, {
          receivedDate,
          items: [{ orderItemId: order.items[0].id, quantityReceived: 5 }],
        }),
      ),
    );
  assert.deepEqual((await arrive("2010-02-01")).delta, {
    ...nothing,
    1040: 500,
    2050: -500,
  });
  assert.deepEqual((await arrive(TODAY)).delta, {
    ...nothing,
    1040: 600,
    2050: -600,
  });

  // Each bill is owed at today's rate and clears the goods at what they came
  // in for.
  let bill;
  for (let half = 0; half < 2; half++) {
    const { delta, result } = await moved(books, () =>
      ok(
        api("POST", "/procurement/invoices", {
          invoiceNumber: code("INV"),
          orderId: order.id,
          subtotal: 10,
          taxAmount: 0,
        }),
      ),
    );
    assert.deepEqual(delta, { ...nothing, 2010: -600, 2050: 550, 5120: 50 });
    bill = result.data;
  }
  assert.equal(bill.currency, "EUR");
  await ok(setRate("EUR", TODAY, 62));
  const pay = () =>
    moved(books, () =>
      ok(
        api("POST", `/procurement/invoices/${bill.id}/payments`, {
          amount: 5,
          method: "bank_transfer",
        }),
      ),
    );
  const paid = { ...nothing, 1020: -310, 2010: 300, 5120: 10 };
  assert.deepEqual((await pay()).delta, paid);
  assert.deepEqual((await pay()).delta, paid);
});

it("goods arriving in a closed month still arrive, and post once it opens", async () => {
  const item = await storeItem();
  const order = await issuedOrder([
    { description: "Rice", quantity: 2, unitPrice: 30 },
  ]);
  const month = `${YEAR}-06`;
  await posted(`${month}-05`, 5);
  await ok(api("POST", `/accounting/periods/${month}/close`, {}), 200);
  // Nobody named the store item on the request, so the receiver does.
  const { ledger } = await ok(
    api("POST", `/procurement/orders/${order.id}/receipts`, {
      receivedDate: `${month}-10`,
      items: [
        {
          orderItemId: order.items[0].id,
          quantityReceived: 2,
          storeItemId: item.id,
        },
      ],
    }),
  );
  assert.equal(ledger.posted, false);
  const stock = (
    await ok(api("GET", `/inventory/moves?itemId=${item.id}`), 200)
  ).data;
  assert.equal(stock.length, 1);
  assert.equal(stock[0].entryNo, null);
  const { refusedMoves } = (await ok(api("GET", "/inventory/books"), 200)).data;
  assert.ok(refusedMoves >= 1);

  const find = async () =>
    (
      await ok(api("GET", "/accounting/posting-refusals?limit=200"), 200)
    ).data.find(
      (row) => row.module === "inventory" && row.entityId === stock[0].id,
    );
  let row = await find();
  for (let i = 0; !row && i < 20; i++) {
    await new Promise((done) => setTimeout(done, 100));
    row = await find();
  }
  assert.ok(row, "the refusal is on the list");
  await ok(
    api("POST", `/accounting/periods/${month}/reopen`, { reason: "test" }),
    200,
  );
  const { delta } = await moved(STOCK, async () => {
    const press = () =>
      api("POST", `/accounting/posting-refusals/${row.id}/repost`, {});
    assert.equal((await press()).json.ledger.posted, true);
    assert.equal((await press()).json.alreadyPosted, true);
  });
  assert.deepEqual(delta, { 1040: 60, 2050: -60, 5010: 0, 5090: 0 });
  assert.equal(
    (await ok(api("GET", "/inventory/books"), 200)).data.refusedMoves,
    refusedMoves - 1,
  );
});

it("a sold dish takes its recipe out of the store, as far as the shelf goes", async () => {
  const beans = await storeItem();
  const cream = await storeItem();
  await ok(move(beans, "receipt", 2, { unitCost: 100 }));
  const outlet = await ok(
    api("POST", "/restaurant/outlets", {
      code: code("R"),
      nameAr: "كافيه",
      nameEn: "Cafe",
      storeLocationId: beans.from,
    }),
  );
  const dish = await ok(
    api("POST", "/restaurant/menu/items", {
      outletId: outlet.data.id,
      code: code("D"),
      nameAr: "قهوة",
      nameEn: "Coffee",
      price: 50,
    }),
  );
  const recipe = (lines) =>
    api("PUT", `/restaurant/menu/items/${dish.data.id}/recipe`, { lines });
  const twice = { storeItemId: beans.id, quantity: 1 };
  assert.equal((await recipe([twice, twice])).status, 400);
  assert.equal(
    (await recipe([{ storeItemId: 99999999, quantity: 1 }])).status,
    400,
  );
  const saved = await ok(
    recipe([
      { storeItemId: beans.id, quantity: 0.007 },
      { storeItemId: cream.id, quantity: 0.5 },
    ]),
    200,
  );
  assert.equal(saved.data.lines.length, 2);

  const sell = async (quantity) => {
    const check = await ok(
      api("POST", "/restaurant/checks", { outletId: outlet.data.id }),
    );
    await ok(
      api("POST", `/restaurant/checks/${check.data.id}/items`, {
        menuItemId: dish.data.id,
        quantity,
      }),
    );
    await ok(settle(check.data.id, { paymentMethod: "cash" }), 200);
    return check.data.id;
  };
  const held = async (item) => {
    const { data } = await ok(
      api("GET", `/inventory/moves?itemId=${item.id}&limit=200`),
      200,
    );
    const rows = Array.isArray(data) ? data : data.items;
    return (
      Math.round(
        rows.reduce((sum, row) => sum + Number(row.quantity), 0) * 100,
      ) / 100
    );
  };
  const behind = async () =>
    (await ok(api("GET", "/inventory/sold-not-taken"), 200)).data.filter(
      (row) => row.itemId === cream.id,
    );

  // Seven grams is under what the store counts in; ten coffees are not. There
  // is no cream on the shelf, and the coffee is sold all the same.
  const first = await sell(1);
  assert.equal(await held(beans), 2);
  const cost = await moved(["5010", "1040"], () => sell(9));
  assert.equal(await held(beans), 1.93);
  assert.deepEqual(cost.delta, { 5010: 7, 1040: -7 });
  assert.equal((await behind())[0].quantity, 5);

  // the cream arrives, and what was sold is taken from it
  await ok(move(cream, "receipt", 20, { unitCost: 10 }));
  await ok(api("POST", "/inventory/sold-not-taken/take"), 200);
  assert.equal(await held(cream), 15);
  // seven grams at 100 a kilo and half a unit at 10
  const menuNow = await ok(
    api("GET", `/restaurant/menu?outletId=${outlet.data.id}`),
    200,
  );
  assert.equal(Number(menuNow.data.items[0].recipeCost), 5.7);
  assert.equal((await behind()).length, 0);

  // a voided check gives its ingredients back
  await ok(api("POST", `/restaurant/checks/${first}/void`, {}), 200);
  assert.equal(await held(cream), 15.5);
});

it("stock older than the books comes in once, as an opening balance", async () => {
  const { openingValue } = (await ok(api("GET", "/inventory/books"), 200)).data;
  const { delta } = await moved(["1040", "1050", "3030"], async () => {
    const twice = await Promise.all(
      [1, 2].map(() => api("POST", "/inventory/books/opening", {})),
    );
    assert.deepEqual(
      twice.map((r) => r.status).sort(),
      openingValue ? [201, 409] : [409, 409],
    );
  });
  assert.equal(delta["3030"], openingValue ? -openingValue : 0);
  assert.equal(
    Math.round((delta["1040"] + delta["1050"]) * 100) / 100,
    openingValue,
  );
  assert.equal(
    (await ok(api("GET", "/inventory/books"), 200)).data.openingValue,
    0,
  );
});

// ─── statements and year end ────────────────────────────────────────────────

it("an account's statement opens, runs and closes on its own balance", async () => {
  const month = `${YEAR}-08`;
  await posted(`${month}-03`, 40);
  await posted(`${month}-10`, 60);
  const read = async (code, from, to) =>
    (
      await ok(
        api(
          "GET",
          `/accounting/accounts/${accountId(code)}/statement?from=${from}&to=${to}`,
        ),
        200,
      )
    ).data;
  const late = await read("1010", `${month}-05`, `${month}-31`);
  const early = await read("1010", `${month}-01`, `${month}-04`);
  assert.equal(early.closing, late.opening);
  assert.deepEqual(
    late.lines.map((line) => [line.debit, line.balance]),
    [[60, Math.round((late.opening + 60) * 100) / 100]],
  );
  // Income reads as a positive balance, and a heading covers what is under it.
  const income = await read("4050", `${month}-01`, `${month}-31`);
  assert.equal(Math.round((income.closing - income.opening) * 100) / 100, 100);
  const heading = await read("4000", `${month}-01`, `${month}-31`);
  assert.deepEqual(heading.totals, { debit: 0, credit: 100 });
  const backwards = await api(
    "GET",
    `/accounting/accounts/${accountId("1010")}/statement?from=${month}-31&to=${month}-01`,
  );
  assert.equal(backwards.status, 400);
});

it("the balance sheet balances on any day", async () => {
  for (const date of [TODAY, `${YEAR}-08-05`]) {
    const { data } = await ok(
      api("GET", `/accounting/balance-sheet?date=${date}`),
      200,
    );
    assert.equal(data.totals.balanced, true, JSON.stringify(data.totals));
  }
});

it("an unpaid bill ages from its due date and leaves once it is paid", async () => {
  const supplier = await ok(
    api("POST", "/suppliers/suppliers", {
      code: code("V"),
      name: code("Aged"),
      paymentTermsDays: 10,
    }),
  );
  const day = (days) =>
    new Date(Date.parse(TODAY) + days * 86_400_000).toISOString().slice(0, 10);
  const bill = await ok(
    api("POST", "/procurement/invoices", {
      invoiceNumber: code("INV"),
      supplierId: supplier.data.id,
      invoiceDate: day(-50),
      subtotal: 100,
    }),
  );
  const look = async (date) => {
    const { data } = await ok(
      api("GET", `/accounting/aging?side=payable&date=${date}`),
      200,
    );
    const row = data.parties.find((p) => p.name === supplier.data.name);
    return [row, data.ledger.difference];
  };
  const [today, difference] = await look(TODAY);
  assert.equal(today.d60, 100);
  assert.equal((await look(day(-45)))[0].notDue, 100);
  await ok(
    api("POST", `/procurement/invoices/${bill.data.id}/payments`, {
      amount: 100,
      method: "cash",
    }),
  );
  const [paid, after] = await look(TODAY);
  assert.equal(paid, undefined);
  // Bill and books moved together, so what separates them did not change.
  assert.equal(after, difference);
  await ok(api("GET", "/accounting/aging?side=receivable"), 200);
});

it("opening balances post once, balance themselves, and can be redone", async () => {
  const save = (lines) =>
    api("POST", "/accounting/opening-balances", {
      entryDate: `${YEAR}-09-01`,
      lines,
    });
  const lines = [
    { accountId: accountId("1020"), debit: "500" },
    { accountId: accountId("2010"), credit: "120" },
  ];
  const { delta, result } = await moved(["1020", "2010", "3030"], () =>
    ok(save(lines)),
  );
  assert.deepEqual(delta, { 1020: 500, 2010: -120, 3030: -380 });
  assert.equal((await save(lines)).status, 409);
  const twice = [lines[0], { ...lines[0], debit: "1" }];
  const undone = await moved(["1020", "2010", "3030"], () =>
    ok(api("POST", `/accounting/entries/${result.data.entryId}/reverse`, {})),
  );
  assert.deepEqual(undone.delta, { 1020: -500, 2010: 120, 3030: 380 });
  assert.equal(undone.result.data.entryDate, `${YEAR}-09-01`);
  assert.equal((await save(twice)).status, 400);
  const nothing = await ok(api("GET", "/accounting/opening-balances"), 200);
  assert.equal(nothing.data, null);
});

it("closing a year empties its profit, locks its months, and can be undone", async () => {
  const yearEnd = "2001-12";
  const months = ["2001-03", yearEnd];
  await posted(`${months[0]}-05`, 70);
  const id = (await ok(draft(`${yearEnd}-20`, 30))).data.id;
  const close = (month) =>
    api("POST", "/accounting/years/close", { yearEnd: month });
  assert.equal((await close(yearEnd)).status, 409, "a draft is in the way");
  await ok(api("POST", `/accounting/entries/${id}/post`, {}), 200);
  assert.equal((await close(THIS_MONTH)).status, 409, "the month is not over");

  const sheet = async () =>
    (await ok(api("GET", `/accounting/balance-sheet?date=2001-12-31`), 200))
      .data;
  const profit = async () =>
    (
      await ok(
        api("GET", `/accounting/income-statement?period=${months[0]}`),
        200,
      )
    ).data.totals.net;
  const [before, earned] = [await sheet(), await profit()];
  assert.ok(before.earnings >= 100);

  const closed = await ok(close(yearEnd), 200);
  assert.equal(closed.data.net, before.earnings);
  const after = await sheet();
  assert.equal(after.earnings, 0);
  assert.equal(after.totals.equity, before.totals.equity);
  assert.equal(after.totals.balanced, true);
  assert.equal(await profit(), earned);
  assert.equal((await close(yearEnd)).status, 409);

  // Every month up to the end is shut, even one nobody ever posted into.
  for (const month of ["2001-07", yearEnd, "1999-01"])
    assert.equal((await draft(`${month}-10`, 5)).status, 409, month);
  assert.equal((await draft("2002-01-10", 5)).status, 201);
  const reopen = (path) => api("POST", path, { reason: "late bill" });
  assert.equal(
    (await reopen(`/accounting/periods/${months[0]}/reopen`)).status,
    409,
  );
  const { data: entries } = await ok(
    api("GET", `/accounting/entries?period=${yearEnd}`),
    200,
  );
  const closing = entries.find(
    (e) => e.sourceType === "year_close" && e.status === "posted",
  );
  assert.equal(
    (await reopen(`/accounting/entries/${closing.id}/reverse`)).status,
    409,
  );

  await ok(reopen(`/accounting/years/${yearEnd}/reopen`), 200);
  assert.equal((await sheet()).earnings, before.earnings);
  assert.equal(await profit(), earned);
  assert.equal((await draft("2001-07-10", 5)).status, 201);
  await ok(reopen(`/accounting/periods/${yearEnd}/reopen`), 200);
});

it("what people do reaches the activity log", async () => {
  const name = code("Sup");
  await ok(api("POST", "/suppliers/suppliers", { code: code("V"), name }));
  let found = false;
  for (let i = 0; !found && i < 30; i++) {
    await new Promise((done) => setTimeout(done, 100));
    const log = await api("GET", "/activity-logs?limit=20");
    found = JSON.stringify(log.json).includes(name);
  }
  assert.ok(found, "the action is in the log");
});
