// ============================================================================
// Cash drawers and the checks on money, against a REAL api-server + PostgreSQL.
//
// Posts to the books, so it runs against a local server only and skips itself
// otherwise. Every check it turns on is turned off again.
//
// Usage:
//   API_URL=http://localhost:4000 ADMIN_USER=admin ADMIN_PASS=... PROPERTY_ID=1 \
//     pnpm run test:controls
// ============================================================================
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(
  /\/+$/,
  "",
);
const PROPERTY_ID = Number(process.env.PROPERTY_ID || 1);
const LOCAL = ["localhost", "127.0.0.1"].includes(new URL(API_URL).hostname);
const PASS = "Drawer@Test12345";
const TAG = Date.now().toString(36);
const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
}).format(new Date());

function client() {
  let cookie = "";
  let csrf = "";
  const call = async (method, path, body) => {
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
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  return {
    call,
    get: (path) => call("GET", path),
    post: (path, body = {}) => call("POST", path, body),
    async login(username, password) {
      const res = await call("POST", "/auth/login", { username, password });
      if (res.status === 200)
        csrf = (await call("GET", "/csrf")).json.csrfToken;
      return res;
    },
  };
}

const admin = client();
let ready = false;
let users = 0;

async function ok(promise, status = 201) {
  const res = await promise;
  assert.equal(res.status, status, JSON.stringify(res.json));
  return res.json;
}

async function userWith(...permissions) {
  const username = `cash_${TAG}_${++users}`;
  const made = await admin.post("/users", {
    username,
    password: PASS,
    roles: ["receptionist"],
    propertyId: PROPERTY_ID,
    propertyIds: [PROPERTY_ID],
    permissions,
  });
  assert.ok(made.status < 300, JSON.stringify(made.json));
  const user = client();
  assert.equal((await user.login(username, PASS)).status, 200);
  return Object.assign(user, { username });
}

const OFF = {
  requireCashShift: false,
  separateEntryPosting: false,
  separateInvoicePayment: false,
  secondApprovalAbove: null,
};
const controls = (patch) =>
  ok(admin.call("PUT", "/settings/controls", { ...OFF, ...patch }), 200);

before(async () => {
  if (!LOCAL) return;
  const res = await admin
    .login(
      process.env.ADMIN_USER || "admin",
      process.env.ADMIN_PASS || "Test@12345",
    )
    .catch(() => null);
  if (res?.status !== 200) return;
  await admin.post("/accounting/accounts/seed");
  ready = true;
});
after(async () => {
  if (ready) await controls({});
});

const it = (name, fn) =>
  test(name, async (t) => {
    if (!ready) return t.skip("needs a local API");
    await fn(t);
  });

// Priced, so a folio left open never stops a later suite from closing its day.
let plan;
async function openFolio(extra = {}) {
  plan ??= await ok(
    admin.post("/front-office/rate-plans", {
      code: `E${TAG}`,
      nameEn: "EGP",
      baseAmount: 100,
    }),
  );
  const made = await ok(
    admin.post("/front-office/folios", {
      guestName: `نزيل ${TAG}`,
      checkInDate: TODAY,
      checkOutDate: "2099-12-30",
      ratePlanId: plan.id,
      ...extra,
    }),
  );
  return made.folio;
}
const pay = (user, folio, amount, method = "cash") =>
  user.post(`/front-office/folios/${folio.id}/postings`, {
    kind: "payment",
    amount,
    method,
  });
async function balance(code) {
  const { json } = await admin.get("/accounting/trial-balance");
  const row = json.data.rows.find((r) => r.code === code);
  return row ? Math.round((row.debit - row.credit) * 100) / 100 : 0;
}

const DESK = [
  "front_office.view",
  "front_office.collect",
  "front_office.refund",
  "front_office.void_charge",
];

it("a drawer holds its float, its sales and nothing else, and its shortage is booked", async () => {
  const cashier = await userWith(...DESK);
  const folio = await openFolio();
  const usd = await ok(
    admin.post("/front-office/rate-plans", {
      code: `U${TAG}`,
      nameEn: "USD",
      currency: "USD",
      baseAmount: 100,
    }),
  );
  const dollars = await openFolio({ ratePlanId: usd.id });
  const { data: shift } = await ok(
    cashier.post("/cash-shifts/open", { openingFloat: 200 }),
  );
  assert.match(shift.shiftNumber, /^SH-\d{4}-\d{4,}$/);
  assert.equal(
    (await cashier.post("/cash-shifts/open", { openingFloat: 0 })).status,
    409,
  );

  await ok(pay(cashier, folio, 500));
  await ok(pay(cashier, folio, 300, "card"));
  await ok(pay(cashier, folio, -50));
  await ok(pay(cashier, dollars, 70));
  const mistake = await ok(pay(cashier, folio, 1000));
  const line = mistake.folio.postings.find((p) => Number(p.amount) === -1000);
  await ok(
    cashier.post(`/front-office/folios/${folio.id}/postings/${line.id}/void`),
    200,
  );
  // someone else's sale is not in this drawer
  await ok(pay(admin, folio, 40));

  const move = (body) =>
    cashier.post(`/cash-shifts/${shift.id}/movements`, body);
  await ok(move({ kind: "drop", amount: 400 }));
  await ok(move({ kind: "top_up", amount: 25 }));
  assert.equal((await move({ kind: "drop", amount: 10_000 })).status, 409);

  // 200 + 500 - 50 + 1000 - 1000 - 400 + 25
  const seen = await ok(cashier.get(`/cash-shifts/${shift.id}`), 200);
  assert.equal(seen.data.expectedCash, null, "not told before the count");
  const read = await ok(admin.get(`/cash-shifts/${shift.id}`), 200);
  assert.equal(Number(read.data.expectedCash), 275);

  const till = await balance("1010");
  const short = await balance("5100");
  const closed = await ok(
    cashier.post(`/cash-shifts/${shift.id}/close`, { countedCash: 265 }),
    200,
  );
  assert.equal(Number(closed.data.expectedCash), 275);
  assert.equal(closed.ledger.posted, true, JSON.stringify(closed.ledger));
  assert.equal((await balance("1010")) - till, -10);
  assert.equal((await balance("5100")) - short, 10);
  assert.equal(
    (await cashier.post(`/cash-shifts/${shift.id}/close`, { countedCash: 1 }))
      .status,
    409,
  );
  assert.equal((await cashier.get("/cash-shifts/current")).json.data, null);
});

it("a drawer that balances posts nothing", async () => {
  const cashier = await userWith(...DESK);
  const { data } = await ok(
    cashier.post("/cash-shifts/open", { openingFloat: 80 }),
  );
  const closed = await ok(
    cashier.post(`/cash-shifts/${data.id}/close`, { countedCash: 80 }),
    200,
  );
  assert.equal(closed.ledger, null);
});

it("a colleague's drawer is closed to a cashier and open to the accounts", async () => {
  const cashier = await userWith(...DESK);
  const other = await userWith(...DESK);
  const reader = await userWith("accounting.view");
  const accountant = await userWith("accounting.view", "accounting.post");
  const { data } = await ok(
    cashier.post("/cash-shifts/open", { openingFloat: 10 }),
  );
  const close = (user) =>
    user.post(`/cash-shifts/${data.id}/close`, { countedCash: 10 });
  assert.equal((await other.get(`/cash-shifts/${data.id}`)).status, 404);
  assert.equal((await other.get("/cash-shifts")).status, 403);
  assert.equal((await close(other)).status, 403);
  const list = await ok(reader.get("/cash-shifts"), 200);
  assert.ok(list.data.some((row) => row.id === data.id));
  assert.equal((await close(reader)).status, 403);
  const done = await ok(close(accountant), 200);
  assert.equal(done.data.closedByName, accountant.username);
});

it("cash waits for a shift only where the hotel asks for one", async () => {
  const cashier = await userWith(...DESK);
  const folio = await openFolio();
  await ok(pay(cashier, folio, 15));
  const all = await ok(admin.get("/cash-shifts"), 200);
  assert.ok(all.outside.some((row) => row.userName === cashier.username));

  await controls({ requireCashShift: true });
  const paid = async () =>
    (await admin.get(`/front-office/folios/${folio.id}`)).json.summary.payments;
  const before = await paid();
  const refused = await pay(cashier, folio, 20);
  assert.equal(refused.status, 409, JSON.stringify(refused.json));
  assert.ok(refused.json.message && refused.json.messageAr);
  assert.equal(await paid(), before, "the refused payment left no line");
  await ok(pay(cashier, folio, 20, "card"));
  await ok(cashier.post("/cash-shifts/open", { openingFloat: 0 }));
  await ok(pay(cashier, folio, 20));
  await controls({});
});

it("whoever types an entry does not post it once the check is on", async () => {
  const { data: accounts } = (await admin.get("/accounting/accounts")).json;
  const id = (code) => accounts.find((a) => a.code === code).id;
  const typed = async () => {
    const made = await ok(
      admin.post("/accounting/entries", {
        entryDate: TODAY,
        lines: [
          { accountId: id("1010"), debit: 5 },
          { accountId: id("4050"), credit: 5 },
        ],
      }),
    );
    return `/accounting/entries/${made.data.id}/post`;
  };
  await ok(admin.post(await typed()), 200);

  await controls({ separateEntryPosting: true });
  const path = await typed();
  assert.equal((await admin.post(path)).status, 403);
  const accountant = await userWith("accounting.view", "accounting.post");
  await ok(accountant.post(path), 200);
  await controls({});
});

it("whoever records a supplier's invoice does not pay it once the check is on", async () => {
  const supplier = await ok(
    admin.post("/suppliers/suppliers", { code: `V${TAG}`, name: `V${TAG}` }),
  );
  const invoice = await ok(
    admin.post("/procurement/invoices", {
      invoiceNumber: `INV-${TAG}`,
      supplierId: supplier.data.id,
      invoiceDate: TODAY,
      subtotal: 100,
    }),
  );
  const path = `/procurement/invoices/${invoice.data.id}/payments`;
  await controls({ separateInvoicePayment: true });
  assert.equal((await admin.post(path, { amount: 10 })).status, 403);
  const payer = await userWith("procurement.view", "procurement.pay");
  await ok(payer.post(path, { amount: 10 }));
  await controls({});
  await ok(admin.post(path, { amount: 10 }));
});

it("a large purchase request waits for a second person", async () => {
  const raise = async (unitPrice) => {
    const made = await ok(
      admin.post("/procurement/requests", {
        title: `R${TAG}`,
        items: [{ description: "x", quantity: 1, unitPrice }],
      }),
    );
    const path = `/procurement/requests/${made.data.id}`;
    await ok(admin.post(`${path}/submit`), 200);
    return path;
  };
  const approver = () => userWith("procurement.view", "procurement.approve");
  const first = await approver();
  const second = await approver();
  await controls({ secondApprovalAbove: 1000 });

  const small = await ok(first.post(`${await raise(1000)}/approve`), 200);
  assert.equal(small.data.status, "approved");

  const path = await raise(1000.01);
  const half = await ok(first.post(`${path}/approve`), 200);
  assert.equal(half.data.status, "submitted");
  assert.equal(half.waitsForSecond, true);
  assert.equal((await first.post(`${path}/approve`)).status, 409);
  const done = await ok(second.post(`${path}/approve`), 200);
  assert.equal(done.data.status, "approved");

  // a rejection starts the count again
  const again = await raise(5000);
  await ok(first.post(`${again}/approve`), 200);
  await ok(second.post(`${again}/reject`, { reason: "too much" }), 200);
  await ok(admin.post(`${again}/submit`), 200);
  const restarted = await ok(second.post(`${again}/approve`), 200);
  assert.equal(restarted.data.status, "submitted");
  await controls({});
});

it("only whoever sets the hotel's policies changes the checks", async () => {
  const cashier = await userWith(...DESK, "settings.view", "settings.edit");
  assert.equal(
    (await cashier.call("PUT", "/settings/controls", OFF)).status,
    403,
  );
  assert.deepEqual((await cashier.get("/settings/controls")).json, OFF);
});
