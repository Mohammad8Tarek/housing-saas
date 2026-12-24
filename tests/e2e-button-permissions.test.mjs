// ============================================================================
// One permission per button, against a REAL api-server + PostgreSQL.
//
// Each case makes a user who holds every permission of a module except one and
// checks that exactly that button answers 403, then hands the one permission
// back and checks that it stops answering 403. Local servers only: it creates
// users and records.
//
// Usage:
//   API_URL=http://localhost:4000 ADMIN_USER=admin ADMIN_PASS=... PROPERTY_ID=1 \
//     pnpm run test:buttons
// ============================================================================
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { MODULE_ACTIONS } from "../artifacts/housing/src/lib/permissions.ts";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(
  /\/+$/,
  "",
);
const PROPERTY_ID = Number(process.env.PROPERTY_ID || 1);
const LOCAL = ["localhost", "127.0.0.1"].includes(new URL(API_URL).hostname);
const PASS = "Button@Test12345";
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
    const text = await res.text();
    try {
      return { status: res.status, json: JSON.parse(text) };
    } catch {
      return { status: res.status, json: { raw: text } };
    }
  };
  return {
    call,
    async login(username, password) {
      const res = await call("POST", "/auth/login", { username, password });
      if (res.status !== 200) return res;
      csrf = (await call("GET", "/csrf")).json.csrfToken;
      return res;
    },
  };
}

const admin = client();
let ready = false;
let users = 0;

async function ok(promise) {
  const res = await promise;
  assert.ok(res.status < 300, `${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
}

async function userWith(permissions) {
  const username = `btn_${TAG}_${++users}`;
  await ok(
    admin.call("POST", "/users", {
      username,
      password: PASS,
      roles: ["receptionist"],
      propertyId: PROPERTY_ID,
      propertyIds: [PROPERTY_ID],
      permissions,
    }),
  );
  const user = client();
  const res = await user.login(username, PASS);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return user;
}

before(async () => {
  if (!LOCAL) return;
  try {
    const res = await admin.login(
      process.env.ADMIN_USER || "admin",
      process.env.ADMIN_PASS || "Test@12345",
    );
    if (res.status !== 200) return;
    await admin.call("POST", "/accounting/accounts/seed", {});
    ready = true;
  } catch {
    ready = false;
  }
});

const all = (module) => MODULE_ACTIONS[module].map((a) => `${module}.${a}`);

/** [permission, method, path, body]. Ids of 0 rows are fine: 403 comes first. */
const BUTTONS = [
  ["accounting.create", "POST", "/accounting/entries", {}],
  ["accounting.delete", "DELETE", "/accounting/entries/999999"],
  ["accounting.post", "POST", "/accounting/entries/999999/post", {}],
  ["accounting.reverse", "POST", "/accounting/entries/999999/reverse", {}],
  ["accounting.manage_accounts", "POST", "/accounting/accounts", {}],
  ["accounting.manage_accounts", "PATCH", "/accounting/accounts/999999", {}],
  ["accounting.manage_accounts", "DELETE", "/accounting/accounts/999999"],
  ["accounting.close_period", "POST", "/accounting/periods/2001-01/close", {}],
  [
    "accounting.close_period",
    "POST",
    "/accounting/years/close",
    { yearEnd: "1900-13" },
  ],
  ["accounting.reopen_period", "POST", "/accounting/years/1900-12/reopen", {}],
  ["accounting.post", "POST", "/accounting/opening-balances", {}],
  ["accounting.manage_accounts", "POST", "/accounting/currencies/rates", {}],
  ["accounting.create", "POST", "/accounting/bank/999999/matches", {}],
  ["accounting.create", "POST", "/accounting/bank/999999/import", {}],
  [
    "accounting.close_period",
    "POST",
    "/accounting/bank/999999/reconciliations",
    {},
  ],
  [
    "accounting.reopen_period",
    "DELETE",
    "/accounting/bank/reconciliations/999999",
  ],
  ["accounting.manage_accounts", "POST", "/client-accounts", {}],
  ["accounting.manage_accounts", "PUT", "/client-accounts/999999", {}],
  ["accounting.post", "POST", "/client-accounts/999999/payments", {}],
  ["accounting.post", "POST", "/client-accounts/999999/opening", {}],
  ["accounting.reverse", "POST", "/client-accounts/lines/999999/void", {}],
  [
    "accounting.reopen_period",
    "POST",
    "/accounting/periods/2001-01/reopen",
    {},
  ],
  [
    "accounting.repost",
    "POST",
    "/accounting/posting-refusals/999999/repost",
    {},
  ],
  ["hr.view_salary", "GET", "/hr/payroll"],
  ["hr.approve_payroll", "PUT", "/hr/payroll/rules", { daysInMonth: 0 }],
  ["hr.run_payroll", "POST", "/hr/payroll", {}],
  ["hr.run_payroll", "DELETE", "/hr/payroll/999999"],
  ["hr.approve_payroll", "POST", "/hr/payroll/999999/approve", {}],
  ["hr.pay_payroll", "POST", "/hr/payroll/999999/pay", {}],
  ["hr.approve", "POST", "/hr/leave/999999/decide", { decision: "approved" }],
  ["procurement.issue", "POST", "/procurement/orders/999999/issue", {}],
  ["procurement.issue", "POST", "/procurement/orders/999999/cancel", {}],
  ["procurement.record_invoice", "POST", "/procurement/invoices", {}],
  [
    "procurement.pay",
    "POST",
    "/procurement/invoices/999999/payments",
    { amount: 1 },
  ],
  [
    "procurement.void_invoice",
    "POST",
    "/procurement/invoices/999999/void",
    { reason: "test" },
  ],
  [
    "front_office.manage_rates",
    "PATCH",
    "/front-office/rate-plans/999999",
    { taxPercent: 900 },
  ],
  ["restaurant.manage_menu", "POST", "/restaurant/outlets", {}],
  ["restaurant.manage_menu", "POST", "/restaurant/menu/items", {}],
  ["restaurant.manage_menu", "PUT", "/restaurant/menu/items/999999/recipe", {}],
  ["inventory.issue", "POST", "/inventory/sold-not-taken/take", {}],
  ["restaurant.void_check", "POST", "/restaurant/checks/999999/void", {}],
  [
    "restaurant.void_item",
    "PATCH",
    "/restaurant/checks/999999/items/1",
    { status: "void" },
  ],
  [
    "restaurant.edit",
    "PATCH",
    "/restaurant/checks/999999/items/1",
    { quantity: 2 },
  ],
  [
    "restaurant.complimentary",
    "POST",
    "/restaurant/checks/999999/settle",
    { paymentMethod: "complimentary" },
  ],
  [
    "restaurant.settle",
    "POST",
    "/restaurant/checks/999999/settle",
    { paymentMethod: "cash" },
  ],
  ["front_office.manage_rates", "POST", "/front-office/rate-plans", {}],
  [
    "front_office.manage_rates",
    "PUT",
    "/front-office/rate-plans/999999/prices",
    {},
  ],
  [
    "front_office.post_charge",
    "POST",
    "/front-office/folios/999999/postings",
    { kind: "charge", amount: 5 },
  ],
  [
    "front_office.discount",
    "POST",
    "/front-office/folios/999999/postings",
    { kind: "adjustment", amount: -5 },
  ],
  [
    "front_office.collect",
    "POST",
    "/front-office/folios/999999/payments",
    { kind: "payment", amount: 5, method: "cash" },
  ],
  [
    "front_office.refund",
    "POST",
    "/front-office/folios/999999/payments",
    { kind: "payment", amount: -5, method: "cash" },
  ],
  [
    "front_office.void_charge",
    "POST",
    "/front-office/folios/999999/postings/1/void",
    {},
  ],
  ["front_office.close_folio", "POST", "/front-office/folios/999999/close", {}],
  [
    "inventory.receive",
    "POST",
    "/inventory/moves",
    { kind: "receipt", itemId: 999999, locationId: 999999, quantity: 1 },
  ],
  [
    "inventory.issue",
    "POST",
    "/inventory/moves",
    { kind: "issue", itemId: 999999, locationId: 999999, quantity: 1 },
  ],
  [
    "inventory.adjust",
    "POST",
    "/inventory/moves",
    { kind: "adjustment", itemId: 999999, locationId: 999999, quantity: 1 },
  ],
  [
    "inventory.transfer",
    "POST",
    "/inventory/transfers",
    { itemId: 999999, fromLocationId: 1, toLocationId: 2, quantity: 1 },
  ],
  ["memberships.manage_tiers", "POST", "/memberships/tiers", {}],
  [
    "memberships.cancel",
    "PATCH",
    "/memberships/subscriptions/999999",
    { action: "cancel" },
  ],
  ["suppliers.delete", "DELETE", "/suppliers/cost-centers/999999"],
];

const modules = [...new Set(BUTTONS.map(([key]) => key.split(".")[0]))];
for (const module of modules)
  test(`${module}: every button has its own permission`, async (t) => {
    if (!ready) return t.skip("needs a local API");
    const full = await userWith(all(module));
    const buttons = BUTTONS.filter(([key]) => key.startsWith(`${module}.`));
    for (const key of new Set(buttons.map(([k]) => k))) {
      const without = await userWith(all(module).filter((p) => p !== key));
      for (const [, method, path, body] of buttons.filter(([k]) => k === key)) {
        const refused = await without.call(method, path, body);
        assert.equal(refused.status, 403, `${key} missing: ${method} ${path}`);
        const allowed = await full.call(method, path, body);
        assert.notEqual(allowed.status, 403, `${key} held: ${method} ${path}`);
      }
    }
  });

test("collecting and refunding subscription money are told apart", async (t) => {
  if (!ready) return t.skip("needs a local API");
  const tier = await ok(
    admin.call("POST", "/memberships/tiers", {
      code: `B${TAG}`,
      nameAr: "فئة",
      nameEn: "Tier",
      price: 100,
      billingPeriod: "annual",
    }),
  );
  const member = await ok(
    admin.call("POST", "/memberships/members", { fullNameAr: "عضو" }),
  );
  const { data: sub } = await ok(
    admin.call("POST", `/memberships/members/${member.data.id}/subscriptions`, {
      tierId: tier.data.id,
      startDate: TODAY,
    }),
  );
  const path = `/memberships/subscriptions/${sub.id}`;
  const desk = await userWith(["memberships.view", "memberships.collect"]);
  assert.equal(
    (await desk.call("PATCH", path, { paidAmount: 80 })).status,
    200,
  );
  assert.equal(
    (await desk.call("PATCH", path, { paidAmount: 50 })).status,
    403,
  );
  assert.equal((await desk.call("PATCH", path, { price: 10 })).status, 403);
  assert.equal(
    (await desk.call("PATCH", path, { action: "cancel" })).status,
    403,
  );
});

test("salaries stay blank for whoever may not see them", async (t) => {
  if (!ready) return t.skip("needs a local API");
  const { data: person } = await ok(
    admin.call("POST", "/hr/employees", {
      code: `S${TAG}`,
      fullNameAr: "موظف",
      hireDate: "2025-01-01",
      baseSalary: 7777,
    }),
  );
  const clerk = await userWith(all("hr").filter((p) => p !== "hr.view_salary"));
  for (const path of [
    "/hr/summary",
    "/hr/employees",
    `/hr/employees/${person.id}`,
    "/hr/employees/export.csv",
    "/hr/contracts",
  ]) {
    const res = await clerk.call("GET", path);
    assert.equal(res.status, 200, path);
    assert.ok(!JSON.stringify(res.json).includes("7777"), path);
  }
  // Saving the form it was given must not wipe what it could not see.
  const saved = await clerk.call("PATCH", `/hr/employees/${person.id}`, {
    phone: "0111",
    baseSalary: "",
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.data.baseSalary, null);
  const raise = await clerk.call("PATCH", `/hr/employees/${person.id}`, {
    baseSalary: 9000,
  });
  assert.equal(raise.status, 403);
  const seen = await ok(admin.call("GET", `/hr/employees/${person.id}`));
  assert.equal(Number(seen.data.employee.baseSalary), 7777);
});
