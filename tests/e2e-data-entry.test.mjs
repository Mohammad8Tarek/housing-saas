// ============================================================================
// Data entry integration suite
//
// Presses the buttons the way a tired night shift does: twice, at the same
// moment, for a bed somebody already has, with the dates the wrong way round.
// Runs against a REAL api-server + PostgreSQL. It creates rooms and people, so
// it only runs against a local server and skips itself (exit 0) otherwise.
//
// Usage:
//   API_URL=http://localhost:4000 ADMIN_USER=admin ADMIN_PASS=... PROPERTY_ID=1 \
//     pnpm run test:entry
// ============================================================================
import { test, before } from "node:test";
import assert from "node:assert/strict";

const API_URL = (process.env.API_URL || "http://localhost:4000").replace(
  /\/+$/,
  "",
);
const PROPERTY_ID = Number(process.env.PROPERTY_ID || 1);
const LOCAL = ["localhost", "127.0.0.1"].includes(new URL(API_URL).hostname);
const T = Date.now().toString(36).slice(-6);
const TODAY = new Date().toISOString().slice(0, 10);
const inDays = (n) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const digits = () => String(Math.random()).slice(2, 16);
// The local property asks for an approved exception when a room size does not
// match the job level; these tests are about beds and dates, not that policy.
const EXCEPTION = {
  hasPolicyException: true,
  policyExceptionReason: "data entry test",
};

let cookie = "";
let csrf = "";
let ready = false;
let rooms = {};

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
    body: body ? JSON.stringify({ propertyId: PROPERTY_ID, ...body }) : null,
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) {
    const jar = new Map(
      [...cookie.split("; "), ...set.map((c) => c.split(";")[0])]
        .filter(Boolean)
        .map((c) => [c.split("=")[0], c]),
    );
    cookie = [...jar.values()].join("; ");
  }
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const post = (path, body) => api("POST", path, body);
const statuses = (list) => list.map((r) => r.status).sort();

async function person(name) {
  const r = await post("/profiles", {
    profileId: `${name}${T}`,
    firstName: name,
    lastName: T,
    nationalId: digits(),
    phone: digits(),
    nationality: "Egyptian",
    address: "",
    jobTitle: "Cook",
    level: "5",
    department: "Kitchen",
    hireDate: "01/02/2026",
    gender: "M",
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json;
}
const book = (name, body) =>
  post("/reservations", {
    firstName: name,
    lastName: T,
    roomType: "Standard",
    guestIdCardNumber: digits(),
    guestPhone: digits(),
    jobTitle: "-",
    department: "-",
    ...body,
  });
const move = (body) => post("/assignments", { ...EXCEPTION, ...body });

before(async () => {
  if (!LOCAL) return;
  const login = await post("/auth/login", {
    username: process.env.ADMIN_USER || "admin",
    password: process.env.ADMIN_PASS || "Test@12345",
  }).catch(() => null);
  if (login?.status !== 200) return;
  csrf = (await api("GET", "/csrf")).json.csrfToken || "";
  const building = await post("/buildings", {
    name: `Entry ${T}`,
    location: "",
    capacity: 10,
  });
  const floor = await post("/floors", {
    buildingId: building.json.id,
    floorNumber: "1",
  });
  for (const [key, capacity] of [
    ["single", 1],
    ["double", 2],
    ["free", 2],
  ]) {
    const room = await post("/rooms", {
      buildingId: building.json.id,
      floorId: floor.json.id,
      roomNumber: `${key}${T}`,
      roomType: "Standard",
      capacity,
    });
    rooms[key] = room.json;
  }
  ready = Boolean(rooms.free?.id);
});
const it = (name, fn) =>
  test(name, async (t) => (ready ? fn(t) : t.skip("no local server")));

it("refuses blank, negative and foreign housing records in Arabic", async () => {
  const blank = await post("/buildings", { name: " ", capacity: 5 });
  assert.equal(blank.status, 400);
  assert.match(blank.json.messageAr, /الاسم/);
  const beds = { roomNumber: `x${T}`, roomType: "S" };
  for (const bad of [{ capacity: 0 }, { capacity: -1 }, { capacity: 1.5 }]) {
    const r = await post("/rooms", {
      buildingId: rooms.free.buildingId,
      floorId: rooms.free.floorId,
      ...beds,
      ...bad,
    });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  const lost = await post("/floors", {
    buildingId: 99999999,
    floorNumber: "9",
  });
  assert.equal(lost.status, 400);
});

it("gives the last bed to one of three people", async () => {
  const people = await Promise.all(["a", "b", "c"].map(person));
  assert.equal(people[0].hireDate, "2026-02-01", "typed day first");
  const all = await Promise.all(
    people.map((p) =>
      move({
        profileId: p.id,
        roomId: rooms.single.id,
        bedNumber: 1,
        checkInDate: TODAY,
      }),
    ),
  );
  assert.deepEqual(statuses(all), [201, 409, 409]);
  const stay = all.find((r) => r.status === 201).json;

  const early = await api("PATCH", `/assignments/${stay.id}`, {
    expectedCheckOutDate: "2020-01-01",
  });
  assert.equal(early.status, 400);
  const leave = () =>
    post(`/assignments/${stay.id}/checkout`, {
      checkOutDate: TODAY,
      checkOutReason: "end",
    });
  assert.deepEqual(statuses(await Promise.all([leave(), leave()])), [200, 409]);
});

it("does not sell one bed twice for the same nights", async () => {
  const nights = { roomId: rooms.double.id, bedNumber: "1" };
  const first = await book("R1", {
    ...nights,
    checkInDate: inDays(5),
    checkOutDate: inDays(10),
  });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  const overlapping = await book("R2", {
    ...nights,
    checkInDate: inDays(7),
    checkOutDate: inDays(8),
  });
  assert.equal(overlapping.status, 409);
  assert.match(overlapping.json.messageAr, /السرير 1/);
  const after = await book("R3", {
    ...nights,
    checkInDate: inDays(10),
    checkOutDate: inDays(12),
  });
  assert.equal(after.status, 201, "the bed is free from the departure day");

  const stretch = await api("PATCH", `/reservations/${first.json.id}`, {
    checkOutDate: inDays(11),
  });
  assert.equal(stretch.status, 409, "an edit asks the same question");
  const note = await api("PATCH", `/reservations/${first.json.id}`, {
    guestPhone: digits(),
  });
  assert.equal(note.status, 200);

  const other = await book("R4", {
    checkInDate: inDays(6),
    checkOutDate: inDays(7),
  });
  const single = await book("R5", {
    roomId: rooms.single.id,
    checkInDate: inDays(6),
    checkOutDate: inDays(7),
  });
  assert.equal(single.status, 201);
  const desk = (room) =>
    api("PATCH", `/front-office/desk/reservations/${other.json.id}/room`, {
      roomNumber: room.roomNumber,
    });
  assert.equal((await desk(rooms.single)).status, 409);
  assert.equal((await desk(rooms.free)).status, 200);
});

it("cannot check in, or approve a visit, by editing the record", async () => {
  const r = await book("R6", { checkInDate: inDays(2), checkOutDate: "" });
  const checkIn = await api("PATCH", `/reservations/${r.json.id}`, {
    status: "CHECKED_IN",
  });
  assert.equal(checkIn.status, 400);
  const host = await person("h");
  const visit = await post("/hostings", {
    profileId: host.id,
    hostingType: "family",
    guestsCount: 1,
    expectedFrom: inDays(3),
    expectedTo: inDays(4),
    createdBy: "test",
    companions: [{ name: "Guest", relation: "wife", idNumber: digits() }],
  });
  assert.equal(visit.status, 201, JSON.stringify(visit.json));
  const approve = await api("PATCH", `/hostings/${visit.json.id}`, {
    status: "APPROVED",
  });
  assert.equal(approve.status, 400);
});

it("closes the day of an empty house, once its audit has run", async () => {
  const early = await post("/front-office/end-of-day/close", {});
  assert.equal(early.status, 409);
  const audit = await post("/front-office/night-audit/post", {});
  assert.equal(audit.status, 200, JSON.stringify(audit.json));
  const close = await post("/front-office/end-of-day/close", {});
  assert.equal(close.status, 200, JSON.stringify(close.json));
});

it("sells two beds of a room but not a room billed at the desk", async () => {
  const nights = {
    roomId: rooms.double.id,
    checkInDate: inDays(40),
    checkOutDate: inDays(42),
  };
  assert.equal((await book("B1", { ...nights, bedNumber: "1" })).status, 201);
  assert.equal((await book("B2", { ...nights, bedNumber: "2" })).status, 201);

  const bill = await post("/front-office/folios", {
    guestName: "Walk in",
    roomId: rooms.double.id,
    checkInDate: inDays(50),
    checkOutDate: inDays(52),
  });
  assert.equal(bill.status, 201, JSON.stringify(bill.json));
  const late = await book("B3", {
    roomId: rooms.double.id,
    bedNumber: "2",
    checkInDate: inDays(51),
    checkOutDate: inDays(53),
  });
  assert.equal(late.status, 409);
  assert.match(late.json.error, /Walk in/);
  assert.match(late.json.errorEn, /is not free/);
});

it("never issues more than the store holds", async () => {
  const stores = await api("GET", "/inventory/locations");
  const store = (stores.json.data ?? [])[0];
  assert.ok(store, "a store to work in");
  const item = await post("/inventory/items", {
    code: `T${T}`,
    name: "Test item",
    unitCost: 10,
  });
  const stock = (kind, quantity) =>
    post("/inventory/moves", {
      itemId: item.json.data.id,
      locationId: store.id,
      kind,
      quantity,
    });
  assert.equal((await stock("receipt", 5)).status, 201);
  const issues = await Promise.all([1, 2, 3].map(() => stock("issue", 3)));
  assert.deepEqual(statuses(issues), [201, 409, 409]);
  assert.equal((await stock("adjustment", -50)).status, 409);
});

it("issues a whole requisition or none of it, and only once", async () => {
  const stores = await api("GET", "/inventory/locations");
  const store = (stores.json.data ?? [])[0];
  const stocked = async (code, quantity) => {
    const item = await post("/inventory/items", {
      code: `${code}${T}`,
      name: `Requisition ${code}`,
      unitCost: 10,
    });
    const id = item.json.data.id;
    await post("/inventory/moves", {
      itemId: id,
      locationId: store.id,
      kind: "receipt",
      quantity,
    });
    return { itemId: id, locationId: store.id };
  };
  const plenty = await stocked("P", 10);
  const scarce = await stocked("S", 1);
  const approved = async (lines) => {
    const made = await post("/inventory/requisitions", {
      department: "Kitchen",
      lines,
    });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const path = `/inventory/requisitions/${made.json.data.id}`;
    assert.equal((await post(`${path}/submit`, {})).status, 200);
    assert.equal((await post(`${path}/approve`, {})).status, 200);
    return () => post(`${path}/issue`, {});
  };
  const short = await approved([
    { ...plenty, quantity: 4 },
    { ...scarce, quantity: 5 },
  ]);
  assert.equal((await short()).status, 409);
  // All ten are still there: the first line went back with the second.
  const full = await approved([{ ...plenty, quantity: 10 }]);
  assert.deepEqual(statuses(await Promise.all([full(), full()])), [200, 409]);
});

it("does not sell one membership twice", async () => {
  const tier = await post("/memberships/tiers", {
    code: `T${T}`,
    nameAr: "تجربة",
    nameEn: "Test",
    price: 100,
    billingPeriod: "monthly",
  });
  const member = await post("/memberships/members", { fullNameAr: "عضو" });
  const sell = () =>
    post(`/memberships/members/${member.json.data.id}/subscriptions`, {
      tierId: tier.json.data.id,
      startDate: TODAY,
    });
  assert.deepEqual(statuses(await Promise.all([sell(), sell()])), [201, 409]);
});

it("counts a room as free only when nobody lives in it or booked it", async () => {
  const look = async (from, to, extra = "") => {
    const r = await api(
      "GET",
      `/front-office/availability?from=${inDays(from)}&to=${inDays(to)}${extra}`,
    );
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json;
  };
  const beds = async (key, from, to) => {
    const { rooms: list } = await look(from, to);
    const room = list.find((r) => r.roomId === rooms[key].id);
    return [room.free, room.freeBeds, room.taken.length];
  };
  // Two reservations fill the double on 40-42; a desk bill holds it on 50-52.
  assert.deepEqual(await beds("double", 40, 42), [false, 0, 2]);
  assert.deepEqual(await beds("double", 42, 44), [true, 2, 0]);
  assert.deepEqual(await beds("double", 50, 51), [false, 0, 1]);

  const building = await post("/rooms", {
    buildingId: rooms.free.buildingId,
    floorId: rooms.free.floorId,
    roomNumber: `lived${T}`,
    roomType: `Type ${T}`,
    capacity: 2,
  });
  rooms.lived = building.json;
  const resident = await person("L");
  const housed = await move({
    profileId: resident.id,
    roomId: rooms.lived.id,
    bedNumber: 1,
    checkInDate: TODAY,
  });
  assert.equal(housed.status, 201, JSON.stringify(housed.json));
  // Someone lives there with no leaving date, so one bed is left, for good.
  assert.deepEqual(await beds("lived", 200, 201), [false, 1, 1]);

  const plan = await post("/front-office/rate-plans", {
    code: `USD${T}`.slice(0, 30),
    nameEn: "Dollar",
    currency: "USD",
    baseAmount: 50,
    taxPercent: 10,
  });
  const prices = `/front-office/rate-plans/${plan.json.id}/prices`;
  const price = (amount) =>
    api("PUT", prices, { prices: [{ roomType: `Type ${T}`, amount }] });
  assert.equal((await price(80)).status, 200);
  assert.equal((await price(90)).json.prices.length, 1);
  const quote = async () => {
    const { roomTypes } = await look(200, 202);
    const row = roomTypes.find((r) => r.roomType === `Type ${T}`);
    return [row.freeRooms, row.freeBeds, row.currency, row.totalRoom];
  };
  assert.deepEqual(await quote(), [0, 1, "USD", 180]);
  const asked = await look(200, 202, `&ratePlanId=${plan.json.id}`);
  assert.ok(asked.roomTypes.every((r) => r.ratePlanId === plan.json.id));
  const gone = `${prices}/${encodeURIComponent(`Type ${T}`)}`;
  assert.deepEqual(
    [(await api("DELETE", gone)).status, (await api("DELETE", gone)).status],
    [200, 404],
  );
});

it("a rejected requisition is corrected and sent again", async () => {
  const store = (await api("GET", "/inventory/locations")).json.data[0];
  const item = await post("/inventory/items", {
    code: `R${T}`,
    name: "Rejected item",
    unitCost: 10,
  });
  const line = (quantity) => ({
    itemId: item.json.data.id,
    locationId: store.id,
    quantity,
  });
  const made = await post("/inventory/requisitions", {
    department: "Kitchen",
    lines: [line(50)],
  });
  const path = `/inventory/requisitions/${made.json.data.id}`;
  const steps = [];
  for (const [step, body] of [
    ["submit", {}],
    ["reject", { reason: "too many" }],
  ])
    steps.push((await post(`${path}/${step}`, body)).status);
  steps.push((await api("PATCH", path, { lines: [line(5)] })).status);
  steps.push((await post(`${path}/submit`, {})).status);
  steps.push((await api("PATCH", path, { lines: [line(6)] })).status);
  assert.deepEqual(steps, [200, 200, 200, 200, 409]);
  const { data } = (await api("GET", path)).json;
  assert.equal(Number(data.items[0].quantity), 5);
  assert.deepEqual(
    data.approvals.map((a) => a.action),
    ["submitted", "rejected", "submitted"],
  );
});

it("an item below its minimum is bought once and received onto its shelf", async () => {
  const store = (await api("GET", "/inventory/locations")).json.data[0];
  const item = await post("/inventory/items", {
    code: `M${T}`,
    name: "Low item",
    unitCost: 10,
    minLevel: 4,
    maxLevel: 10,
    defaultLocationId: store.id,
  });
  const itemId = item.json.data.id;
  const suggested = async () =>
    (await api("GET", "/inventory/reorder-suggestions")).json.data.items.find(
      (row) => row.itemId === itemId,
    );
  assert.equal((await suggested()).suggestedQuantity, 10);
  const raise = () => post("/inventory/reorder", { itemIds: [itemId] });
  const raised = await raise();
  assert.equal(raised.status, 201, JSON.stringify(raised.json));
  assert.equal((await suggested()).onOpenRequest, true);
  assert.equal((await raise()).status, 409);

  const path = `/procurement/requests/${raised.json.data.requestId}`;
  await post(`${path}/submit`, {});
  await post(`${path}/approve`, {});
  const supplier = await post("/suppliers/suppliers", {
    code: `M${T}`,
    name: "Supplier",
  });
  const made = await post(`${path}/convert`, {
    supplierId: supplier.json.data.id,
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const orderId = made.json.data.id ?? made.json.data.order.id;
  await post(`/procurement/orders/${orderId}/issue`, {});
  const order = (await api("GET", `/procurement/orders/${orderId}`)).json.data;
  const receipt = await post(`/procurement/orders/${orderId}/receipts`, {
    items: [{ orderItemId: order.items[0].id, quantityReceived: 10 }],
  });
  assert.equal(receipt.status, 201, JSON.stringify(receipt.json));
  assert.equal(await suggested(), undefined);
});

it("a year's leave runs out, and only the kinds that use it count", async () => {
  if (!ready) return;
  const member = await post("/hr/employees", {
    code: `LV${T}`,
    fullNameAr: "عضو",
    hireDate: "2025-01-01",
    annualLeaveDays: 5,
  });
  assert.equal(member.status, 201, JSON.stringify(member.json));
  const { id } = member.json.data;
  const year = TODAY.slice(0, 4);
  const decide = async (leaveType, from, to) => {
    const asked = await post("/hr/leave", {
      employeeId: id,
      leaveType,
      startDate: `${year}-02-${from}`,
      endDate: `${year}-02-${to}`,
    });
    assert.equal(asked.status, 201, JSON.stringify(asked.json));
    return post(`/hr/leave/${asked.json.data.id}/decide`, {
      decision: "approved",
    });
  };
  assert.equal((await decide("sick", "01", "08")).status, 200);
  assert.equal((await decide("annual", "10", "12")).status, 200);
  const over = await decide("annual", "15", "17");
  assert.equal(over.status, 409);
  assert.match(over.json.messageAr, /المتبقي من رصيد السنة 2/);
  assert.equal((await decide("emergency", "20", "21")).status, 200);
  const { leaveBalance } = (await api("GET", `/hr/employees/${id}`)).json.data;
  assert.equal(leaveBalance.taken, 5);
  assert.equal(leaveBalance.remaining, 0);
});

it("a rate plan is corrected without making a new one", async () => {
  if (!ready) return;
  const plan = await post("/front-office/rate-plans", {
    code: `E${T}`,
    nameEn: "Edit",
    baseAmount: 100,
    seasons: [
      {
        name: "Eid",
        startDate: TODAY,
        endDate: inDays(3),
        multiplier: 2,
      },
    ],
  });
  assert.equal(plan.status, 201, JSON.stringify(plan.json));
  const path = `/front-office/rate-plans/${plan.json.id}`;
  const base = await api("PATCH", path, { baseAmount: 120 });
  assert.equal(base.status, 200, JSON.stringify(base.json));
  assert.equal(base.json.baseAmount, 120);
  assert.equal(base.json.seasons.length, 1, "what was not sent stays");
  const season = (startDate, endDate) => ({
    seasons: [{ name: "Summer", startDate, endDate, multiplier: 1.5 }],
  });
  const backwards = season(inDays(5), inDays(2));
  assert.equal((await api("PATCH", path, backwards)).status, 400);
  const summer = await api("PATCH", path, season(inDays(2), inDays(5)));
  assert.equal(summer.json.seasons[0].name, "Summer");
  assert.equal(
    (await api("PATCH", "/front-office/rate-plans/999999", {})).status,
    404,
  );
});

it("an older refusal is said in Arabic too", async () => {
  if (!ready) return;
  const gone = await post("/procurement/requests/999999/reject", {
    reason: "x",
  });
  assert.equal(gone.status, 404);
  assert.equal(gone.json.messageAr, "طلب الشراء غير موجود");
});

it("keeps the company details that head every printed document", async () => {
  const path = "/settings/company";
  const { hotelName, logo, ...before } = (await api("GET", path)).json;
  assert.ok(hotelName);
  assert.equal(typeof logo, "string");
  const bad = await api("PUT", path, { ...before, taxId: "12a" });
  assert.equal(bad.status, 400);
  assert.match(JSON.stringify(bad.json), /أرقام فقط/);
  const details = { ...before, legalNameAr: "شركة", taxId: "123-456-789" };
  assert.equal((await api("PUT", path, details)).status, 200);
  const { json } = await api("GET", path);
  assert.deepEqual(
    [json.legalNameAr, json.taxId, json.yearEndMonth],
    ["شركة", "123-456-789", before.yearEndMonth],
  );
  // Saving the rest of the settings leaves the company alone.
  await api("PATCH", "/settings", { systemName: "Test" });
  assert.equal((await api("GET", path)).json.taxId, "123-456-789");
  await api("PUT", path, before);
});
