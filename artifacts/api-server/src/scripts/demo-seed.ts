/**
 * Demo data for the hotel ERP — suppliers, procurement, the store and the
 * three-way match, in two throwaway properties.
 *
 * Why a script and not a migration: this is data a person wants to look at on
 * a screen, not structure the app depends on. It creates its OWN properties
 * (`DEMO-MARINA`, `DEMO-NILE`) with their own tenant schemas, so nothing here
 * can touch a real property's suppliers, requests, orders or stock. Running it
 * twice changes nothing: every row is found by a stable code first and only
 * inserted when it is missing.
 *
 *   pnpm demo:seed        # create / top up the demo properties
 *   pnpm demo:clean       # drop the demo properties and their schemas
 *
 * It refuses to run against a database that is not on localhost unless
 * `--force` is passed, because demo data has no business in a live database.
 *
 * Optional: `--grant-to <username>` appends the demo properties to that user's
 * property list so a non-super-admin can open them in the switcher. `demo:clean`
 * takes those ids back out again.
 */
import {
  pool,
  withTenant,
  invalidateSchemaCache,
  costCentersTable,
  suppliersTable,
  storeLocationsTable,
  storeItemsTable,
  purchaseRequestsTable,
  purchaseRequestItemsTable,
  purchaseOrdersTable,
  purchaseOrderItemsTable,
  goodsReceiptsTable,
  goodsReceiptItemsTable,
  supplierInvoicesTable,
  supplierInvoicePaymentsTable,
  stockMovesTable,
} from "@workspace/db";
import { and, eq } from "drizzle-orm";
import {
  provisionTenantSchema,
  runSchemaMigrations,
} from "../lib/migrations/index.js";
import { money, num } from "../routes/procurement/shared.js";
import { postStockMove } from "../routes/inventory/shared.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyDb = any;

const args = process.argv.slice(2);
const CLEAN = args.includes("--clean");
const FORCE = args.includes("--force");
const grantIndex = args.findIndex((a) => a === "--grant-to");
const GRANT_TO =
  grantIndex >= 0
    ? args[grantIndex + 1]
    : args.find((a) => a.startsWith("--grant-to="))?.split("=")[1];

const ACTOR = "Demo data";
const TODAY = new Date();
const DAY = 24 * 60 * 60 * 1000;

function daysAgo(n: number): Date {
  return new Date(TODAY.getTime() - n * DAY);
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

/* ─── The two demo properties ─────────────────────────────────────────── */

type DemoProperty = {
  code: string;
  name: string;
  schema: string;
  /** Every code in this property carries this prefix, so it is obvious on screen. */
  prefix: string;
  city: string;
};

const DEMO_PROPERTIES: DemoProperty[] = [
  {
    code: "DEMO-MARINA",
    name: "Demo · Marina Hotel",
    schema: "demo_marina",
    prefix: "MAR",
    city: "Alexandria",
  },
  {
    code: "DEMO-NILE",
    name: "Demo · Nile Hotel",
    schema: "demo_nile",
    prefix: "NIL",
    city: "Cairo",
  },
];

/* ─── Small helpers ───────────────────────────────────────────────────── */

async function findOne(
  tenantDb: AnyDb,
  table: AnyDb,
  where: AnyDb,
): Promise<AnyDb | undefined> {
  const rows = await tenantDb.select().from(table).where(where).limit(1);
  return rows[0];
}

async function ensureProperty(spec: DemoProperty): Promise<number> {
  const existing = await pool.query<{ id: number }>(
    "SELECT id FROM public.properties WHERE UPPER(code) = $1 LIMIT 1",
    [spec.code],
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const inserted = await pool.query<{ id: number }>(
    `INSERT INTO public.properties (name, code, schema_name, display_name, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
    [spec.name, spec.code, spec.schema, spec.name],
  );
  return inserted.rows[0]!.id;
}

async function ensureLicense(propertyId: number): Promise<void> {
  await pool.query(
    `INSERT INTO public.property_licenses (property_id, plan, starts_at, ends_at, bed_cap, note)
     VALUES ($1, 'custom', $2, $3, 250, 'Demo property created by the demo seed')
     ON CONFLICT (property_id) DO NOTHING`,
    [propertyId, daysAgo(1), new Date(TODAY.getTime() + 5 * 365 * DAY)],
  );
}

/* ─── Suppliers, cost centres, stores, items ──────────────────────────── */

const DEPARTMENTS = [
  { code: "HK", name: "Housekeeping", nameAr: "التدبير الفندقي" },
  { code: "ENG", name: "Engineering", nameAr: "الصيانة الهندسية" },
  { code: "FNB", name: "Food & Beverage", nameAr: "الأغذية والمشروبات" },
  { code: "FO", name: "Front Office", nameAr: "الاستقبال" },
];

const SUPPLIERS = [
  {
    key: "AMEN",
    name: "Nile Amenities Co.",
    nameAr: "شركة النيل للمستلزمات الفندقية",
    category: "housekeeping",
    contactName: "Hala Mansour",
    phone: "+20 100 111 2233",
    email: "sales@nile-amenities.example",
    paymentTermsDays: 30,
    costCenter: "HK",
  },
  {
    key: "CLEAN",
    name: "PureClean Chemicals",
    nameAr: "بيور كلين للمنظفات",
    category: "housekeeping",
    contactName: "Sherif Adel",
    phone: "+20 100 222 3344",
    email: "orders@pureclean.example",
    paymentTermsDays: 15,
    costCenter: "HK",
  },
  {
    key: "LINEN",
    name: "Delta Linen Supply",
    nameAr: "دلتا للمفروشات",
    category: "housekeeping",
    contactName: "Mona Fathy",
    phone: "+20 100 333 4455",
    email: "mona@deltalinen.example",
    paymentTermsDays: 45,
    costCenter: "HK",
  },
  {
    key: "SPARE",
    name: "Cairo Engineering Spares",
    nameAr: "القاهرة لقطع غيار الصيانة",
    category: "maintenance",
    contactName: "Tarek Sobhy",
    phone: "+20 100 444 5566",
    email: "tarek@cairospares.example",
    paymentTermsDays: 30,
    costCenter: "ENG",
  },
  {
    key: "FNB",
    name: "Fresh Foods Trading",
    nameAr: "فريش فودز للتجارة",
    category: "food",
    contactName: "Nour El Din",
    phone: "+20 100 555 6677",
    email: "nour@freshfoods.example",
    paymentTermsDays: 7,
    costCenter: "FNB",
  },
];

const STORES = [
  { key: "MAIN", name: "Main Store", nameAr: "المخزن الرئيسي", kind: "main" },
  {
    key: "HK",
    name: "Housekeeping Store",
    nameAr: "مخزن التدبير الفندقي",
    kind: "housekeeping",
  },
  {
    key: "ENG",
    name: "Engineering Store",
    nameAr: "مخزن الصيانة",
    kind: "engineering",
  },
  { key: "FNB", name: "F&B Store", nameAr: "مخزن الأغذية", kind: "fnb" },
];

const ITEMS = [
  {
    key: "SHAMPOO",
    name: "Shampoo 30ml",
    category: "amenities",
    unit: "pcs",
    minLevel: 200,
    unitCost: 4.5,
    store: "MAIN",
  },
  {
    key: "SOAP",
    name: "Soap bar 20g",
    category: "amenities",
    unit: "pcs",
    minLevel: 300,
    unitCost: 2.75,
    store: "MAIN",
  },
  {
    key: "BLEACH",
    name: "Chlorine bleach 5L",
    category: "cleaning",
    unit: "l",
    minLevel: 20,
    unitCost: 85,
    store: "MAIN",
  },
  {
    key: "GLOVES",
    name: "Cleaning gloves (pack of 12)",
    category: "cleaning",
    unit: "pack",
    minLevel: 40,
    unitCost: 45,
    store: "HK",
  },
  {
    key: "SHEET",
    name: "Bed sheet king",
    category: "linen",
    unit: "pcs",
    minLevel: 60,
    unitCost: 210,
    store: "HK",
  },
  {
    key: "TOWEL",
    name: "Bath towel",
    category: "linen",
    unit: "pcs",
    minLevel: 80,
    unitCost: 95,
    store: "HK",
  },
  {
    key: "BULB",
    name: "LED bulb 12W",
    category: "engineering_spares",
    unit: "pcs",
    minLevel: 50,
    unitCost: 60,
    store: "ENG",
  },
  {
    key: "ACFILTER",
    name: "AC filter",
    category: "engineering_spares",
    unit: "pcs",
    minLevel: 25,
    unitCost: 140,
    store: "ENG",
  },
  {
    key: "COFFEE",
    name: "Coffee beans 1kg",
    category: "fnb",
    unit: "kg",
    minLevel: 15,
    unitCost: 320,
    store: "FNB",
  },
];

/* ─── Seeding one property ────────────────────────────────────────────── */

async function seedProperty(propertyId: number, spec: DemoProperty) {
  const p = spec.prefix;

  // tenantDb is deliberately left to be inferred from withTenant: that keeps
  // every insert below type-checked against the real schema, so a column that
  // does not exist fails the build instead of the run.
  return withTenant(propertyId, async (tenantDb) => {
    /* Cost centres: one per department. */
    const costCenters = new Map<string, AnyDb>();
    for (const dept of DEPARTMENTS) {
      const code = `${p}-CC-${dept.code}`;
      let row = await findOne(
        tenantDb,
        costCentersTable,
        eq(costCentersTable.code, code),
      );
      if (!row) {
        [row] = await tenantDb
          .insert(costCentersTable)
          .values({ code, name: dept.name, nameAr: dept.nameAr })
          .returning();
      }
      costCenters.set(dept.code, row);
    }

    /* Suppliers. */
    const suppliers = new Map<string, AnyDb>();
    for (const sup of SUPPLIERS) {
      const code = `${p}-SUP-${sup.key}`;
      let row = await findOne(
        tenantDb,
        suppliersTable,
        eq(suppliersTable.code, code),
      );
      if (!row) {
        [row] = await tenantDb
          .insert(suppliersTable)
          .values({
            code,
            name: sup.name,
            nameAr: sup.nameAr,
            category: sup.category,
            contactName: sup.contactName,
            phone: sup.phone,
            email: sup.email,
            address: `${spec.city}, Egypt`,
            taxId: `TAX-${p}-${sup.key}`,
            currency: "EGP",
            paymentTermsDays: sup.paymentTermsDays,
            costCenterId: costCenters.get(sup.costCenter)?.id ?? null,
            status: "active",
            createdByName: ACTOR,
          })
          .returning();
      }
      suppliers.set(sup.key, row);
    }

    /* Stores. */
    const stores = new Map<string, AnyDb>();
    for (const store of STORES) {
      const code = `${p}-ST-${store.key}`;
      let row = await findOne(
        tenantDb,
        storeLocationsTable,
        eq(storeLocationsTable.code, code),
      );
      if (!row) {
        [row] = await tenantDb
          .insert(storeLocationsTable)
          .values({
            code,
            name: store.name,
            nameAr: store.nameAr,
            kind: store.kind,
            status: "active",
          })
          .returning();
      }
      stores.set(store.key, row);
    }

    /* Store items. */
    const items = new Map<string, AnyDb>();
    for (const item of ITEMS) {
      const code = `${p}-ITM-${item.key}`;
      let row = await findOne(
        tenantDb,
        storeItemsTable,
        eq(storeItemsTable.code, code),
      );
      if (!row) {
        [row] = await tenantDb
          .insert(storeItemsTable)
          .values({
            code,
            name: item.name,
            category: item.category,
            unit: item.unit,
            minLevel: money(item.minLevel),
            maxLevel: money(item.minLevel * 4),
            unitCost: money(item.unitCost),
            defaultLocationId: stores.get(item.store)?.id ?? null,
            costCenterId: costCenters.get("HK")?.id ?? null,
            status: "active",
          })
          .returning();
      }
      items.set(item.key, row);
    }

    /* ── Purchase requests, in every state a person can see ── */
    type RequestLineSpec = {
      item: string;
      quantity: number;
      unitPrice: number;
    };
    const requestSpecs: Array<{
      key: string;
      title: string;
      department: string;
      costCenter: string;
      status: string;
      priority: string;
      neededInDays: number;
      lines: RequestLineSpec[];
      rejectionReason?: string;
    }> = [
      {
        key: "01",
        title: "Housekeeping consumables restock",
        department: "Housekeeping",
        costCenter: "HK",
        status: "draft",
        priority: "normal",
        neededInDays: 10,
        lines: [
          { item: "SHAMPOO", quantity: 600, unitPrice: 4.5 },
          { item: "SOAP", quantity: 900, unitPrice: 2.75 },
        ],
      },
      {
        key: "02",
        title: "AC filters and LED bulbs for floor 3",
        department: "Engineering",
        costCenter: "ENG",
        status: "submitted",
        priority: "high",
        neededInDays: 5,
        lines: [
          { item: "ACFILTER", quantity: 30, unitPrice: 140 },
          { item: "BULB", quantity: 80, unitPrice: 60 },
        ],
      },
      {
        key: "03",
        title: "Linen replacement - king sheets",
        department: "Housekeeping",
        costCenter: "HK",
        status: "approved",
        priority: "normal",
        neededInDays: 14,
        lines: [{ item: "SHEET", quantity: 40, unitPrice: 210 }],
      },
      {
        key: "04",
        title: "Front office lounge furniture",
        department: "Front Office",
        costCenter: "FO",
        status: "rejected",
        priority: "low",
        neededInDays: 30,
        lines: [{ item: "TOWEL", quantity: 4, unitPrice: 95 }],
        rejectionReason:
          "Not budgeted this quarter - raise it in the CAPEX round.",
      },
      {
        key: "05",
        title: "Cleaning chemicals and gloves",
        department: "Housekeeping",
        costCenter: "HK",
        status: "approved",
        priority: "urgent",
        neededInDays: 3,
        lines: [
          { item: "BLEACH", quantity: 40, unitPrice: 85 },
          { item: "GLOVES", quantity: 60, unitPrice: 45 },
        ],
      },
      {
        key: "06",
        title: "Bath towels and bed sheets",
        department: "Housekeeping",
        costCenter: "HK",
        status: "approved",
        priority: "normal",
        neededInDays: 7,
        lines: [
          { item: "TOWEL", quantity: 120, unitPrice: 95 },
          { item: "SHEET", quantity: 60, unitPrice: 210 },
        ],
      },
      {
        key: "07",
        title: "Compressor spare parts",
        department: "Engineering",
        costCenter: "ENG",
        status: "approved",
        priority: "high",
        neededInDays: 4,
        lines: [
          { item: "ACFILTER", quantity: 20, unitPrice: 140 },
          { item: "BULB", quantity: 40, unitPrice: 60 },
        ],
      },
    ];

    const requests = new Map<string, AnyDb>();
    for (const request of requestSpecs) {
      const requestNumber = `${p}-PR-${request.key}`;
      let row = await findOne(
        tenantDb,
        purchaseRequestsTable,
        eq(purchaseRequestsTable.requestNumber, requestNumber),
      );
      if (row) {
        requests.set(request.key, row);
        continue;
      }

      const total = request.lines.reduce(
        (acc, line) => acc + line.quantity * line.unitPrice,
        0,
      );
      const submitted = request.status !== "draft";
      const approved = request.status === "approved";
      const rejected = request.status === "rejected";

      [row] = await tenantDb
        .insert(purchaseRequestsTable)
        .values({
          requestNumber,
          title: request.title,
          department: request.department,
          costCenterId: costCenters.get(request.costCenter)?.id ?? null,
          status: request.status,
          priority: request.priority,
          neededByDate: isoDay(
            new Date(TODAY.getTime() + request.neededInDays * DAY),
          ),
          currency: "EGP",
          totalAmount: money(total),
          notes: "Demo request created by the demo seed.",
          requestedByName: `${request.department} supervisor`,
          submittedAt: submitted ? daysAgo(6) : null,
          approvedAt: approved ? daysAgo(5) : null,
          approvedByName: approved ? "Hotel Manager" : "",
          rejectedAt: rejected ? daysAgo(4) : null,
          rejectedByName: rejected ? "Hotel Manager" : "",
          rejectionReason: request.rejectionReason ?? "",
        })
        .returning();

      await tenantDb.insert(purchaseRequestItemsTable).values(
        request.lines.map((line, index) => ({
          requestId: row.id,
          description:
            ITEMS.find((i) => i.key === line.item)?.name ?? line.item,
          unit: ITEMS.find((i) => i.key === line.item)?.unit ?? "pcs",
          quantity: money(line.quantity),
          unitPrice: money(line.unitPrice),
          lineTotal: money(line.quantity * line.unitPrice),
          sortOrder: index,
        })),
      );

      requests.set(request.key, row);
    }

    /* ── Purchase orders raised from the approved requests ── */
    const orderSpecs: Array<{
      key: string;
      fromRequest: string;
      supplier: string;
      status: string;
      issuedDaysAgo: number;
      taxRate: number;
      lines: Array<{
        item: string;
        quantity: number;
        unitPrice: number;
        received: number;
      }>;
    }> = [
      {
        key: "01",
        fromRequest: "05",
        supplier: "CLEAN",
        status: "partially_received",
        issuedDaysAgo: 9,
        taxRate: 0.14,
        lines: [
          { item: "BLEACH", quantity: 40, unitPrice: 85, received: 40 },
          { item: "GLOVES", quantity: 60, unitPrice: 45, received: 25 },
        ],
      },
      {
        key: "02",
        fromRequest: "06",
        supplier: "LINEN",
        status: "received",
        issuedDaysAgo: 20,
        taxRate: 0.14,
        lines: [
          { item: "TOWEL", quantity: 120, unitPrice: 95, received: 120 },
          { item: "SHEET", quantity: 60, unitPrice: 210, received: 60 },
        ],
      },
      {
        key: "03",
        fromRequest: "07",
        supplier: "SPARE",
        status: "received",
        issuedDaysAgo: 16,
        taxRate: 0.14,
        lines: [
          { item: "ACFILTER", quantity: 20, unitPrice: 140, received: 20 },
          { item: "BULB", quantity: 40, unitPrice: 60, received: 40 },
        ],
      },
    ];

    const orders = new Map<string, AnyDb>();
    for (const order of orderSpecs) {
      const orderNumber = `${p}-PO-${order.key}`;
      let row = await findOne(
        tenantDb,
        purchaseOrdersTable,
        eq(purchaseOrdersTable.orderNumber, orderNumber),
      );
      if (row) {
        orders.set(order.key, row);
        continue;
      }

      const subtotal = order.lines.reduce(
        (acc, line) => acc + line.quantity * line.unitPrice,
        0,
      );
      const tax = Math.round(subtotal * order.taxRate * 100) / 100;
      const receivedValue = order.lines.reduce(
        (acc, line) => acc + line.received * line.unitPrice,
        0,
      );

      [row] = await tenantDb
        .insert(purchaseOrdersTable)
        .values({
          orderNumber,
          requestId: requests.get(order.fromRequest)?.id ?? null,
          supplierId: suppliers.get(order.supplier)!.id,
          costCenterId:
            costCenters.get(
              SUPPLIERS.find((s) => s.key === order.supplier)?.costCenter ??
                "HK",
            )?.id ?? null,
          status: order.status,
          issueDate: isoDay(daysAgo(order.issuedDaysAgo)),
          expectedDate: isoDay(daysAgo(order.issuedDaysAgo - 4)),
          currency: "EGP",
          subtotal: money(subtotal),
          taxAmount: money(tax),
          totalAmount: money(subtotal + tax),
          receivedAmount: money(receivedValue),
          notes: "Demo order created by the demo seed.",
          createdByName: ACTOR,
          issuedAt: daysAgo(order.issuedDaysAgo),
          issuedByName: "Procurement officer",
        })
        .returning();

      await tenantDb.insert(purchaseOrderItemsTable).values(
        order.lines.map((line, index) => ({
          orderId: row.id,
          description:
            ITEMS.find((i) => i.key === line.item)?.name ?? line.item,
          unit: ITEMS.find((i) => i.key === line.item)?.unit ?? "pcs",
          quantity: money(line.quantity),
          unitPrice: money(line.unitPrice),
          lineTotal: money(line.quantity * line.unitPrice),
          receivedQuantity: money(line.received),
          storeItemId: items.get(line.item)?.id ?? null,
          sortOrder: index,
        })),
      );

      orders.set(order.key, row);
    }

    /* ── Goods receipts: what actually arrived ── */
    const receiptSpecs: Array<{
      key: string;
      order: string;
      daysAgo: number;
      lines: Array<{ item: string; quantity: number; condition?: string }>;
    }> = [
      {
        key: "01",
        order: "01",
        daysAgo: 6,
        lines: [
          { item: "BLEACH", quantity: 40 },
          { item: "GLOVES", quantity: 25, condition: "short" },
        ],
      },
      {
        key: "02",
        order: "02",
        daysAgo: 14,
        lines: [
          { item: "TOWEL", quantity: 120 },
          { item: "SHEET", quantity: 60 },
        ],
      },
      {
        key: "03",
        order: "03",
        daysAgo: 11,
        lines: [
          { item: "ACFILTER", quantity: 20 },
          { item: "BULB", quantity: 40 },
        ],
      },
    ];

    const receipts = new Map<string, AnyDb>();
    for (const receipt of receiptSpecs) {
      const receiptNumber = `${p}-GRN-${receipt.key}`;
      let row = await findOne(
        tenantDb,
        goodsReceiptsTable,
        eq(goodsReceiptsTable.receiptNumber, receiptNumber),
      );
      if (row) {
        receipts.set(receipt.key, row);
        continue;
      }

      const order = orders.get(receipt.order)!;
      [row] = await tenantDb
        .insert(goodsReceiptsTable)
        .values({
          receiptNumber,
          orderId: order.id,
          receivedDate: isoDay(daysAgo(receipt.daysAgo)),
          notes: "Demo receipt created by the demo seed.",
          status: "posted",
          receivedByName: "Storekeeper",
        })
        .returning();

      const orderLines: AnyDb[] = await tenantDb
        .select()
        .from(purchaseOrderItemsTable)
        .where(eq(purchaseOrderItemsTable.orderId, order.id));

      const receiptLines = receipt.lines.map((line) => {
        const orderLine = orderLines.find(
          (l) =>
            l.description ===
            (ITEMS.find((i) => i.key === line.item)?.name ?? line.item),
        );
        return {
          receiptId: row.id,
          orderItemId: orderLine?.id ?? orderLines[0]!.id,
          quantityReceived: money(line.quantity),
          condition: line.condition ?? "good",
        };
      });
      await tenantDb.insert(goodsReceiptItemsTable).values(receiptLines);

      receipts.set(receipt.key, row);
    }

    /* ── Supplier invoices, including one billed above what arrived ── */
    const invoiceSpecs = [
      {
        key: "01",
        order: "02",
        supplier: "LINEN",
        invoicedDaysAgo: 13,
        // Fully received, invoiced in full, paid in full: a clean three-way match.
        amountFactor: 1,
        paid: "full" as const,
      },
      {
        key: "02",
        order: "03",
        supplier: "SPARE",
        invoicedDaysAgo: 9,
        // Billed 15% above what arrived: the variance the match report exists for.
        amountFactor: 1.15,
        paid: "partial" as const,
      },
      {
        key: "03",
        order: "01",
        supplier: "CLEAN",
        invoicedDaysAgo: 3,
        // Received in part, invoiced for exactly what arrived, not paid yet.
        amountFactor: 1,
        paid: "none" as const,
      },
    ];

    for (const invoice of invoiceSpecs) {
      const invoiceNumber = `${p}-INV-${invoice.key}`;
      const existing = await findOne(
        tenantDb,
        supplierInvoicesTable,
        eq(supplierInvoicesTable.invoiceNumber, invoiceNumber),
      );
      if (existing) continue;

      const order = orders.get(invoice.order)!;
      const base = num(order.receivedAmount) * invoice.amountFactor;
      const subtotal = Math.round((base / 1.14) * 100) / 100;
      const tax = Math.round((base - subtotal) * 100) / 100;
      const paidAmount =
        invoice.paid === "full"
          ? base
          : invoice.paid === "partial"
            ? Math.round(base * 0.4 * 100) / 100
            : 0;

      const [row] = await tenantDb
        .insert(supplierInvoicesTable)
        .values({
          invoiceNumber,
          supplierId: suppliers.get(invoice.supplier)!.id,
          orderId: order.id,
          invoiceDate: isoDay(daysAgo(invoice.invoicedDaysAgo)),
          dueDate: isoDay(daysAgo(invoice.invoicedDaysAgo - 30)),
          currency: "EGP",
          subtotal: money(subtotal),
          taxAmount: money(tax),
          totalAmount: money(base),
          paidAmount: money(paidAmount),
          status:
            paidAmount >= base
              ? "paid"
              : paidAmount > 0
                ? "partially_paid"
                : "recorded",
          notes:
            invoice.amountFactor > 1
              ? "Supplier billed above the received value - the demo variance."
              : "Demo invoice created by the demo seed.",
          createdByName: ACTOR,
        })
        .returning();

      if (paidAmount > 0) {
        await tenantDb.insert(supplierInvoicePaymentsTable).values({
          invoiceId: row.id,
          amount: money(paidAmount),
          method: "bank_transfer",
          reference: `${p}-TRF-${invoice.key}`,
          paidAt: daysAgo(invoice.invoicedDaysAgo - 2),
          paidByName: "Finance",
        });
      }
    }

    /* ── The store ledger ──
     * Receipts post in, then issues, a transfer, an adjustment and a return,
     * so every screen has something on it and at least one item is below its
     * minimum after the issues. Each move is guarded by its reference number,
     * so a second run adds nothing.
     */
    const moves: Array<{
      key: string;
      item: string;
      store: string;
      kind:
        | "receipt"
        | "issue"
        | "transfer_in"
        | "transfer_out"
        | "adjustment"
        | "return";
      quantity: number;
      unitCost?: number;
      department?: string;
      costCenter?: string;
      notes: string;
      daysAgo: number;
      referenceType: string;
      referenceNumber: string;
      referenceId?: number | null;
    }> = [
      // Receipts from the three goods receipts above.
      {
        key: "01",
        item: "BLEACH",
        store: "MAIN",
        kind: "receipt",
        quantity: 40,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Received on PO 01",
        daysAgo: 6,
        referenceType: "goods_receipt",
        referenceNumber: `${p}-GRN-01`,
        referenceId: receipts.get("01")?.id ?? null,
      },
      {
        key: "02",
        item: "GLOVES",
        store: "HK",
        kind: "receipt",
        quantity: 25,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Received short on PO 01",
        daysAgo: 6,
        referenceType: "goods_receipt",
        referenceNumber: `${p}-GRN-01`,
        referenceId: receipts.get("01")?.id ?? null,
      },
      {
        key: "03",
        item: "TOWEL",
        store: "HK",
        kind: "receipt",
        quantity: 120,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Received on PO 02",
        daysAgo: 14,
        referenceType: "goods_receipt",
        referenceNumber: `${p}-GRN-02`,
        referenceId: receipts.get("02")?.id ?? null,
      },
      {
        key: "04",
        item: "SHEET",
        store: "HK",
        kind: "receipt",
        quantity: 60,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Received on PO 02",
        daysAgo: 14,
        referenceType: "goods_receipt",
        referenceNumber: `${p}-GRN-02`,
        referenceId: receipts.get("02")?.id ?? null,
      },
      {
        key: "05",
        item: "ACFILTER",
        store: "ENG",
        kind: "receipt",
        quantity: 20,
        department: "Engineering",
        costCenter: "ENG",
        notes: "Received on PO 03",
        daysAgo: 11,
        referenceType: "goods_receipt",
        referenceNumber: `${p}-GRN-03`,
        referenceId: receipts.get("03")?.id ?? null,
      },
      {
        key: "06",
        item: "BULB",
        store: "ENG",
        kind: "receipt",
        quantity: 40,
        department: "Engineering",
        costCenter: "ENG",
        notes: "Received on PO 03",
        daysAgo: 11,
        referenceType: "goods_receipt",
        referenceNumber: `${p}-GRN-03`,
        referenceId: receipts.get("03")?.id ?? null,
      },
      // A few opening receipts so the store is not empty before the orders.
      {
        key: "07",
        item: "SHAMPOO",
        store: "MAIN",
        kind: "receipt",
        quantity: 400,
        notes: "Opening stock",
        daysAgo: 40,
        referenceType: "manual",
        referenceNumber: `${p}-SM-OPEN-01`,
      },
      {
        key: "08",
        item: "SOAP",
        store: "MAIN",
        kind: "receipt",
        quantity: 350,
        notes: "Opening stock",
        daysAgo: 40,
        referenceType: "manual",
        referenceNumber: `${p}-SM-OPEN-02`,
      },
      {
        key: "09",
        item: "TOWEL",
        store: "HK",
        kind: "receipt",
        quantity: 40,
        notes: "Opening stock",
        daysAgo: 40,
        referenceType: "manual",
        referenceNumber: `${p}-SM-OPEN-03`,
      },
      {
        key: "10",
        item: "COFFEE",
        store: "FNB",
        kind: "receipt",
        quantity: 24,
        notes: "Opening stock",
        daysAgo: 38,
        referenceType: "manual",
        referenceNumber: `${p}-SM-OPEN-04`,
      },
      // Issues to departments - these are what make the low-stock list real.
      {
        key: "11",
        item: "SHAMPOO",
        store: "MAIN",
        kind: "issue",
        quantity: -180,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Floor 1-3 rooms",
        daysAgo: 8,
        referenceType: "manual",
        referenceNumber: `${p}-SM-ISS-01`,
      },
      {
        key: "12",
        item: "SOAP",
        store: "MAIN",
        kind: "issue",
        quantity: -120,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Floor 1-3 rooms",
        daysAgo: 8,
        referenceType: "manual",
        referenceNumber: `${p}-SM-ISS-02`,
      },
      {
        key: "13",
        item: "COFFEE",
        store: "FNB",
        kind: "issue",
        quantity: -12,
        department: "Food & Beverage",
        costCenter: "FNB",
        notes: "Restaurant service",
        daysAgo: 5,
        referenceType: "manual",
        referenceNumber: `${p}-SM-ISS-03`,
      },
      {
        key: "14",
        item: "BLEACH",
        store: "MAIN",
        kind: "issue",
        quantity: -25,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Laundry",
        daysAgo: 4,
        referenceType: "manual",
        referenceNumber: `${p}-SM-ISS-04`,
      },
      // A transfer between stores, then an adjustment after a count, then a return.
      {
        key: "15",
        item: "BLEACH",
        store: "MAIN",
        kind: "transfer_out",
        quantity: -8,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "To the housekeeping store",
        daysAgo: 3,
        referenceType: "manual",
        referenceNumber: `${p}-SM-TRF-01`,
      },
      {
        key: "16",
        item: "BLEACH",
        store: "HK",
        kind: "transfer_in",
        quantity: 8,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "From the main store",
        daysAgo: 3,
        referenceType: "manual",
        referenceNumber: `${p}-SM-TRF-01`,
      },
      {
        key: "17",
        item: "GLOVES",
        store: "HK",
        kind: "adjustment",
        quantity: -3,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Monthly count: three packs missing",
        daysAgo: 2,
        referenceType: "stock_count",
        referenceNumber: `${p}-SM-ADJ-01`,
      },
      {
        key: "18",
        item: "GLOVES",
        store: "HK",
        kind: "return",
        quantity: 5,
        department: "Housekeeping",
        costCenter: "HK",
        notes: "Unused packs returned",
        daysAgo: 1,
        referenceType: "manual",
        referenceNumber: `${p}-SM-RET-01`,
      },
    ];

    let movesAdded = 0;
    for (const move of moves) {
      const item = items.get(move.item);
      const store = stores.get(move.store);
      if (!item || !store) continue;

      const existing = await tenantDb
        .select({ id: stockMovesTable.id })
        .from(stockMovesTable)
        .where(
          and(
            eq(stockMovesTable.referenceNumber, move.referenceNumber),
            eq(stockMovesTable.itemId, item.id),
            eq(stockMovesTable.kind, move.kind),
          ),
        )
        .limit(1);
      if (existing[0]) continue;

      const posted = await postStockMove(tenantDb, {
        itemId: item.id,
        locationId: store.id,
        kind: move.kind,
        quantity: move.quantity,
        unitCost: num(item.unitCost),
        referenceType: move.referenceType,
        referenceId: move.referenceId ?? null,
        referenceNumber: move.referenceNumber,
        department: move.department ?? "",
        costCenterId: move.costCenter
          ? (costCenters.get(move.costCenter)?.id ?? null)
          : null,
        notes: move.notes,
        actor: { userId: null, name: ACTOR },
        movedAt: daysAgo(move.daysAgo),
      });
      if (posted.ok) movesAdded += 1;
    }

    return { movesAdded };
  });
}

/* ─── Clean up ────────────────────────────────────────────────────────── */

async function clean(): Promise<void> {
  const { rows } = await pool.query<{ id: number; schema_name: string }>(
    `SELECT id, schema_name FROM public.properties WHERE UPPER(code) = ANY($1)`,
    [DEMO_PROPERTIES.map((p) => p.code)],
  );

  if (rows.length === 0) {
    console.log("Nothing to clean: no demo properties found.");
    return;
  }

  const ids = rows.map((row) => row.id);

  // Take the demo properties back out of every user's property list.
  await pool.query(
    `UPDATE public.users
        SET property_ids = (
          SELECT coalesce(array_agg(v), '{}'::integer[])
            FROM unnest(property_ids) AS v
           WHERE v <> ALL($1::integer[])
        )
      WHERE property_ids && $1::integer[]`,
    [ids],
  );

  await pool.query(
    `DELETE FROM public.property_licenses WHERE property_id = ANY($1::integer[])`,
    [ids],
  );
  await pool.query(
    `DELETE FROM public.properties WHERE id = ANY($1::integer[])`,
    [ids],
  );
  for (const row of rows) {
    if (!row.schema_name) continue;
    await pool.query(`DROP SCHEMA IF EXISTS "${row.schema_name}" CASCADE`);
  }

  invalidateSchemaCache();
  console.log(
    `Removed ${rows.length} demo propert${rows.length === 1 ? "y" : "ies"} and their schemas: ${rows
      .map((r) => r.schema_name)
      .join(", ")}`,
  );
}

/* ─── Main ────────────────────────────────────────────────────────────── */

async function main(): Promise<void> {
  const url = process.env["DATABASE_URL"] ?? "";
  if (!url) {
    fail(
      "DATABASE_URL is not set. Point it at your local Postgres, e.g.\n" +
        "  DATABASE_URL=postgresql://postgres:postgres@localhost:5432/housing pnpm demo:seed",
    );
  }

  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  const isLocal = ["localhost", "127.0.0.1", "::1", ""].includes(host);
  if (!isLocal && !FORCE) {
    fail(
      `Refusing to touch a non-local database (host: ${host}).\n` +
        "Demo data belongs in a local database. Pass --force only if you really mean it.",
    );
  }

  if (CLEAN) {
    await clean();
    return;
  }

  console.log("Seeding demo data for the hotel ERP...\n");

  // Public tables first: a fresh database may never have had the app booted on
  // it, and provisioning a property copies the public table shapes. Every
  // statement here is idempotent, so this is safe on an existing database too.
  await runSchemaMigrations();

  for (const spec of DEMO_PROPERTIES) {
    const propertyId = await ensureProperty(spec);
    // The same path the app uses when someone creates a property: the schema,
    // the tables copied from public, then the tenant migrations. Idempotent, so
    // a second run on an existing demo property is a no-op.
    await provisionTenantSchema(spec.schema, propertyId);
    await ensureLicense(propertyId);
    invalidateSchemaCache(propertyId);

    const result = await seedProperty(propertyId, spec);
    console.log(
      `  ${spec.name} (id ${propertyId}, schema ${spec.schema}) - ${
        result.movesAdded
      } new ledger moves`,
    );
  }

  if (GRANT_TO) {
    const { rows } = await pool.query<{ id: number }>(
      `SELECT id FROM public.properties WHERE UPPER(code) = ANY($1)`,
      [DEMO_PROPERTIES.map((p) => p.code)],
    );
    const ids = rows.map((row) => row.id);
    const updated = await pool.query<{ username: string }>(
      `UPDATE public.users
          SET property_ids = (
            SELECT array_agg(DISTINCT v)
              FROM unnest(coalesce(property_ids, '{}'::integer[]) || $2::integer[]) AS v
          )
        WHERE username = $1
        RETURNING username`,
      [GRANT_TO, ids],
    );
    if ((updated.rowCount ?? 0) === 0) {
      console.log(
        `\n⚠ No user named "${GRANT_TO}" - the demo properties were not granted to anyone.`,
      );
    } else {
      console.log(
        `\nGranted ${ids.length} demo properties to user "${GRANT_TO}".`,
      );
    }
  }

  console.log(
    [
      "\nDone. Open the property switcher and pick a Demo property, then:",
      "  /suppliers            supplier directory and cost centres",
      "  /procurement/requests requests in every state",
      "  /procurement/orders   orders, one partly received, one fully received",
      "  /procurement/invoices invoices, including one billed above what arrived",
      "  /procurement/match    the three-way match, with that variance on it",
      "  /inventory            balances, low-stock items, the ledger",
      "\nRemove it all again with:  pnpm demo:clean",
      "Super admins see the demo properties without any grant. For anyone else, add --grant-to <username>.\n",
    ].join("\n"),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
    // Provisioning a property loads app modules that keep Redis and queue
    // connections open, so the script would sit there after "done" until
    // someone pressed Ctrl+C. Everything it wrote is committed by now.
    process.exit(process.exitCode ?? 0);
  });
