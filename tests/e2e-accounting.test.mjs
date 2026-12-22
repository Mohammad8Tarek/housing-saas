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
