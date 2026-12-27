/**
 * Two hotels, one user each: neither may see or post into the other's books or
 * stores. Needs a running local API with at least two hotels and an admin.
 *
 *   API_URL=http://localhost:4000 ADMIN_PASS=... node --test tests/e2e-hotel-separation.test.mjs
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(
  /\/+$/,
  "",
);
const LOCAL = ["localhost", "127.0.0.1"].includes(new URL(API_URL).hostname);
const RUN = Date.now().toString(36).slice(-6);
const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
}).format(new Date());

async function signIn(username, password) {
  let cookie = "";
  let csrf = "";
  const api = async (method, path, propertyId, body) => {
    const url = new URL(`${API_URL}/api${path}`);
    if (propertyId) url.searchParams.set("propertyId", String(propertyId));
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
    return { status: res.status, text, json: JSON.parse(text || "null") };
  };
  const login = await api("POST", "/auth/login", null, { username, password });
  if (login.status !== 200) return null;
  csrf = (await api("GET", "/csrf")).json.csrfToken;
  return api;
}

const hotels = [];

before(async () => {
  if (!LOCAL) return;
  const admin = await signIn(
    process.env.ADMIN_USER || "admin",
    process.env.ADMIN_PASS || "Test@12345",
  ).catch(() => null);
  if (!admin) return;
  const list = (await admin("GET", "/properties")).json;
  for (const { id } of (list.data ?? list).slice(0, 2)) {
    const username = `sep_${RUN}_${id}`;
    const password = `Sep@${RUN}Aa1${id}`;
    const made = await admin("POST", "/users", id, {
      propertyId: id,
      propertyIds: [id],
      username,
      password,
      roles: ["admin"],
      status: "active",
    });
    assert.equal(made.status, 201, made.text);
    hotels.push({ id, api: await signIn(username, password) });
  }
});

const it = (name, fn) =>
  test(name, async (t) => {
    if (hotels.length < 2) return t.skip("needs a local API with two hotels");
    await fn(...hotels);
  });

const ok = (res) => {
  assert.ok(res.status < 300, res.text);
  return res.json.data ?? res.json;
};

it("each hotel keeps its own books", async (a, b) => {
  for (const h of [a, b]) {
    ok(await h.api("POST", "/accounting/accounts/seed", h.id, {}));
    h.accounts = ok(await h.api("GET", "/accounting/accounts", h.id));
  }
  const id = (h, code) => h.accounts.find((x) => x.code === code).id;
  const cash = async (h) =>
    ok(await h.api("GET", "/accounting/trial-balance", h.id)).rows.find(
      (r) => r.code === "1010",
    )?.debit ?? 0;
  const [cashA, cashB] = [await cash(a), await cash(b)];
  const entry = (h) => ({
    entryDate: TODAY,
    descriptionAr: `فصل ${RUN}`,
    lines: [
      { accountId: id(h, "1010"), debit: 100 },
      { accountId: id(h, "4050"), credit: 100 },
    ],
  });
  a.entry = ok(await a.api("POST", "/accounting/entries", a.id, entry(a)));
  ok(await a.api("POST", `/accounting/entries/${a.entry.id}/post`, a.id, {}));
  assert.equal(await cash(a), cashA + 100);
  assert.equal(await cash(b), cashB, "the other hotel's cash moved");
  const seen = await b.api("GET", "/accounting/entries", b.id);
  assert.ok(!seen.text.includes(RUN), "the other hotel lists the entry");

  const refused = await b.api("POST", "/accounting/entries", a.id, entry(a));
  assert.equal(refused.status, 403, refused.text);
  const peek = await b.api("GET", "/accounting/trial-balance", a.id);
  assert.equal(peek.status, 403, peek.text);
});

it("each hotel keeps its own stores", async (a, b) => {
  const store = ok(
    await a.api("POST", "/inventory/locations", a.id, {
      code: `S${RUN}`,
      name: `S${RUN}`,
    }),
  );
  const item = ok(
    await a.api("POST", "/inventory/items", a.id, {
      code: `I${RUN}`,
      name: `I${RUN}`,
      unit: "kg",
      unitCost: 5,
    }),
  );
  const receipt = {
    itemId: item.id,
    locationId: store.id,
    kind: "receipt",
    quantity: 2,
    unitCost: 5,
  };
  ok(await a.api("POST", "/inventory/moves", a.id, receipt));
  for (const path of ["items", "locations", "moves"]) {
    const seen = await b.api("GET", `/inventory/${path}`, b.id);
    assert.equal(seen.status, 200, seen.text);
    assert.ok(!seen.text.includes(RUN), `the other hotel sees ${path}`);
  }
  const refused = await b.api("POST", "/inventory/moves", a.id, receipt);
  assert.equal(refused.status, 403, refused.text);
});
