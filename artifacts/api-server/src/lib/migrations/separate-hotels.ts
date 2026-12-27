/**
 * Gives each hotel its own tables when it was found sharing `public`.
 *
 * Every property row names a schema, but the rebuilt production database never
 * got those schemas. `withTenant` then falls through to `public`, so the hotels
 * wrote one shared set of rooms, residents, stock and books. This runs at boot,
 * before anything is served: it creates the missing schemas and moves each row
 * to the hotel that owns it, in one transaction. If the owner of any row cannot
 * be established nothing is moved, the site keeps working as it did, and the
 * log says which rows need an answer.
 *
 * On a database whose hotels already have their schemas it is one cheap query.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { invalidateSchemaCache, pool } from "@workspace/db";
import { safeSchemaName } from "../pg-ident.js";
import { listTenantStorage, type TenantStorage } from "../tenant-storage.js";
import { createTenantSchema } from "./index.js";
import {
  parseNamedOwners,
  planOwnership,
  rowKey,
  type OwnerHint,
  type SharedRow,
  type UnownedGroup,
} from "./hotel-ownership.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const LOCK_KEY = 7_340_211;
const PREP_SUFFIX = "__separating";
const BATCH = 1000;

/**
 * Read and written in `public` by the code for every hotel and filtered by
 * property_id there, so their rows stay where they are.
 */
export const STAYS_SHARED = new Set([
  "hosting_requests",
  "hosting_request_approval_steps",
  "property_whatsapp_configs",
  "whatsapp_delivery_logs",
  "whatsapp_outbox_queue",
  "whatsapp_opt_outs",
  "user_sessions",
  "ws_sessions",
]);

/** Kept in `public` as the master log and also read from the hotel's copy. */
export const COPIED_LOGS = new Set(["activity_logs", "gate_logs"]);

/**
 * Settings, pick lists and the hotel day, which all the hotels were using. Each
 * hotel gets its own copy, so none of them loses what it sees today.
 */
export const COPIED_TO_ALL = new Set([
  "settings",
  "lookup_values",
  "maintenance_services",
  "business_dates",
]);

/**
 * A sign-in account names its resident by staff code only, and deleting the
 * resident leaves it behind. Without the resident nobody can sign in with it
 * and no hotel needs it, so it stays in `public`, neither moved nor deleted.
 */
const LEFT_WITHOUT_PARENT = new Set(["profile_portal_accounts"]);

/** Links the schema does not declare as foreign keys. */
const EXTRA_LINKS: [string, string, string, string?][] = [
  ["profile_portal_accounts", "profile_id", "profiles", "profile_id"],
  ["activity_registrations", "profile_id", "profiles"],
  ["evaluations", "profile_id", "profiles"],
  ["evaluations", "survey_template_id", "evaluations"],
  ["survey_item_responses", "profile_id", "profiles"],
  ["folios", "profile_id", "profiles"],
  ["folios", "reservation_id", "reservations"],
  ["folios", "room_id", "rooms"],
  ["members", "resident_profile_id", "profiles"],
  ["restaurant_checks", "resident_profile_id", "profiles"],
  ["portal_comments", "profile_id", "profiles"],
  ["portal_comment_likes", "comment_id", "portal_comments"],
  ["portal_feedback", "profile_id", "profiles"],
  [
    "portal_conversation_participants",
    "conversation_id",
    "portal_conversations",
  ],
  ["portal_messages", "conversation_id", "portal_conversations"],
  ["portal_message_reads", "message_id", "portal_messages"],
  ["portal_notification_reads", "notification_id", "portal_notifications"],
  ["stock_moves", "gl_entry_id", "gl_entries"],
  ["purchase_order_items", "store_item_id", "store_items"],
  ["purchase_request_items", "store_item_id", "store_items"],
  ["menu_items", "store_item_id", "store_items"],
  ["store_requisitions", "cost_center_id", "cost_centers"],
  ["hr_departments", "manager_employee_id", "hr_employees"],
  ["hr_employees", "manager_id", "hr_employees"],
];

/** Activity log entity types whose table is not simply the plural. */
const ENTITY_TABLES: Record<string, string> = {
  property: "",
  user: "",
  gl_entry: "gl_entries",
  member_family: "member_family",
  hr_attendance: "hr_attendance",
  sport_activity: "sport_activities",
  sport_attendance: "sport_attendance",
  maintenance: "maintenance",
  menu_item: "menu_items",
};

export interface SeparationResult {
  status: "nothing-to-do" | "separated" | "not-separated";
  hotels: string[];
  /** Rows moved, per hotel name and table. */
  moved: Record<string, Record<string, number>>;
  unresolved: UnownedGroup[];
}

interface Link {
  table: string;
  column: string;
  parent: string;
  parentColumn: string;
}

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * The seeder drops columns the schema no longer has, and `property_id` on
 * buildings is one of them, so the starter building lost its owner on the way
 * in. The seed file still knows it.
 */
function seedHints(): OwnerHint[] {
  const hints: OwnerHint[] = [];
  for (const dir of ["../../../", "../../", "../"]) {
    for (const name of ["seed-data.json", "seed-data.json.done"]) {
      const file = path.resolve(__dirname, dir, name);
      try {
        const dump = JSON.parse(fs.readFileSync(file, "utf-8"));
        for (const row of dump.buildings ?? []) {
          if (row.id && row.property_id) {
            hints.push({
              table: "buildings",
              id: String(row.id),
              propertyId: Number(row.property_id),
              kind: "created",
            });
          }
        }
        return hints;
      } catch {
        // Not here, or already replaced by the seeder's "done" marker.
      }
    }
  }
  return hints;
}

async function fixPropertyIds(): Promise<void> {
  // Hotels restored with their old numbers can sit above the counter, and the
  // next hotel created would then hit an existing number and be refused.
  await pool.query(`
    SELECT setval('public.properties_id_seq', m.top)
      FROM (SELECT max(id) AS top FROM public.properties) m,
           public.properties_id_seq s
     WHERE m.top > s.last_value`);
}

export async function separateHotels(
  namedOwners = process.env.HOTEL_ROW_OWNERS,
): Promise<SeparationResult> {
  const nothing: SeparationResult = {
    status: "nothing-to-do",
    hotels: [],
    moved: {},
    unresolved: [],
  };
  await fixPropertyIds().catch((err) =>
    console.warn(`[separate-hotels] property numbers: ${err?.message}`),
  );

  const isMissing = (s: TenantStorage) =>
    s.storage === "public" && s.schemaName !== "public";
  if (!(await listTenantStorage()).some(isMissing)) return nothing;

  const client = await pool.connect();
  const prepared: string[] = [];
  let done = false;
  try {
    // Two servers can boot together during a deploy; only one does this.
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    const storages = await listTenantStorage();
    const missing = storages.filter(isMissing);
    if (missing.length === 0) return nothing;
    const names = new Map(storages.map((s) => [s.propertyId, s.name]));
    const label = (id: number) => `${names.get(id) || "?"} (${id})`;
    console.info(
      `[separate-hotels] ${missing.length} hotels have no tables of their own: ${missing
        .map((s) => label(s.propertyId))
        .join(", ")}`,
    );

    // Built under a temporary name and renamed in the same transaction that
    // moves the rows, so no request ever meets a hotel with empty tables.
    const prepName = new Map<number, string>();
    for (const hotel of missing) {
      const prep = safeSchemaName(
        `${hotel.schemaName.slice(0, 48)}${PREP_SUFFIX}`,
      );
      await client.query(`DROP SCHEMA IF EXISTS ${ident(prep)} CASCADE`);
      prepared.push(prep);
      prepName.set(hotel.propertyId, prep);
      if (!(await createTenantSchema(prep))) {
        throw new Error(`could not create tables for ${hotel.schemaName}`);
      }
    }

    await client.query("SET search_path TO public");
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '20s'");
    await client.query("SET LOCAL statement_timeout = 0");

    const first = prepared[0];
    const { rows: tableRows } = await client.query(
      `SELECT h.tablename AS name,
              EXISTS (SELECT 1 FROM information_schema.columns c
                       WHERE c.table_schema = 'public'
                         AND c.table_name = h.tablename
                         AND c.column_name = 'property_id') AS has_property,
              EXISTS (SELECT 1 FROM information_schema.columns c
                       WHERE c.table_schema = 'public'
                         AND c.table_name = h.tablename
                         AND c.column_name = 'id') AS has_id
         FROM pg_tables h
         JOIN pg_tables p
           ON p.schemaname = 'public' AND p.tablename = h.tablename
        WHERE h.schemaname = $1
        ORDER BY 1`,
      [first],
    );
    const present = new Set<string>(tableRows.map((t: any) => t.name));
    const moving = tableRows.filter(
      (t: any) =>
        t.has_id &&
        !STAYS_SHARED.has(t.name) &&
        !COPIED_LOGS.has(t.name) &&
        !COPIED_TO_ALL.has(t.name),
    );
    const movingNames = new Set<string>(moving.map((t: any) => t.name));

    // The server being replaced may still be answering. Hold its writes until
    // the rows are in place; its next statement finds the hotel's own table.
    const locked = tableRows
      .filter((t: any) => !STAYS_SHARED.has(t.name))
      .map((t: any) => `public.${ident(t.name)}`);
    await client.query(
      `LOCK TABLE ${locked.join(", ")} IN ACCESS EXCLUSIVE MODE`,
    );

    // ── Who owns what ────────────────────────────────────────────────────
    const { rows: fkRows } = await client.query(`
      SELECT c.relname AS table, a.attname AS column,
             f.relname AS parent, fa.attname AS parent_column
        FROM pg_constraint k
        JOIN pg_class c ON c.oid = k.conrelid
        JOIN pg_class f ON f.oid = k.confrelid
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.conkey[1]
        JOIN pg_attribute fa ON fa.attrelid = f.oid AND fa.attnum = k.confkey[1]
       WHERE k.contype = 'f' AND cardinality(k.conkey) = 1
         AND c.relnamespace = 'public'::regnamespace
         AND f.relnamespace = 'public'::regnamespace`);
    const links: Link[] = fkRows.map((r: any) => ({
      table: r.table,
      column: r.column,
      parent: r.parent,
      parentColumn: r.parent_column,
    }));
    const { rows: columnRows } = await client.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public'`,
    );
    const columns = new Set(
      columnRows.map((c: any) => `${c.table_name}.${c.column_name}`),
    );
    for (const [table, column, parent, parentColumn = "id"] of EXTRA_LINKS) {
      if (
        columns.has(`${table}.${column}`) &&
        columns.has(`${parent}.${parentColumn}`) &&
        !links.some((l) => l.table === table && l.column === column)
      ) {
        links.push({ table, column, parent, parentColumn });
      }
    }
    const useful = links.filter(
      (l) => movingNames.has(l.table) && movingNames.has(l.parent),
    );

    const rows: SharedRow[] = [];
    const leftBehind = new Map<string, number>();
    for (const table of moving) {
      const own = useful.filter((l) => l.table === table.name);
      // Parents are noted by id, so a link by staff code is looked up first.
      const parentSql = own.map((l, i) =>
        l.parentColumn === "id"
          ? `t.${ident(l.column)}::text AS parent_${i}`
          : `(SELECT p.id::text FROM public.${ident(l.parent)} p
             WHERE p.${ident(l.parentColumn)}::text = t.${ident(l.column)}::text
             LIMIT 1) AS parent_${i}`,
      );
      const { rows: found } = await client.query(
        `SELECT t.id::text AS id${
          table.has_property ? ", t.property_id" : ""
        }${parentSql.length ? `, ${parentSql.join(", ")}` : ""}
           FROM public.${ident(table.name)} t`,
      );
      for (const r of found) {
        if (
          LEFT_WITHOUT_PARENT.has(table.name) &&
          own.length > 0 &&
          own.every((_, i) => r[`parent_${i}`] == null)
        ) {
          leftBehind.set(table.name, (leftBehind.get(table.name) ?? 0) + 1);
          continue;
        }
        rows.push({
          table: table.name,
          id: r.id,
          propertyId: r.property_id == null ? null : Number(r.property_id),
          parents: own.flatMap((l, i) =>
            r[`parent_${i}`] == null
              ? []
              : [{ table: l.parent, id: r[`parent_${i}`] }],
          ),
        });
      }
    }

    const { rows: logRows } = await client.query(`
      SELECT DISTINCT property_id, entity_type, entity_id::text AS entity_id,
             upper(coalesce(action_type, '')) = 'CREATE' AS created
        FROM public.activity_logs
       WHERE property_id IS NOT NULL AND entity_id IS NOT NULL
         AND entity_type IS NOT NULL`);
    const tableOf = (entity: string) =>
      ENTITY_TABLES[entity] ??
      [`${entity}s`, entity, `${entity.replace(/y$/, "ie")}s`].find((n) =>
        movingNames.has(n),
      ) ??
      "";
    const hints: OwnerHint[] = [
      ...parseNamedOwners(namedOwners, rows),
      ...seedHints(),
    ];
    for (const log of logRows) {
      const table = tableOf(String(log.entity_type));
      if (!table) continue;
      hints.push({
        table,
        id: log.entity_id,
        propertyId: Number(log.property_id),
        kind: log.created ? "created" : "touched",
      });
    }

    // Hotels set up to live in `public` keep their rows there.
    const living = storages.filter((s) => s.storage === "public");
    const plan = planOwnership(
      rows,
      hints,
      living.map((s) => s.propertyId),
    );
    if (plan.unresolved.length > 0) {
      await client.query("ROLLBACK");
      reportUnresolved(plan.unresolved, label);
      return {
        status: "not-separated",
        hotels: missing.map((s) => label(s.propertyId)),
        moved: {},
        unresolved: plan.unresolved,
      };
    }

    // ── Move ─────────────────────────────────────────────────────────────
    const order = parentsFirst([...movingNames], useful);
    const countOf = async (relation: string) =>
      Number(
        (await client.query(`SELECT count(*) AS n FROM ${relation}`)).rows[0].n,
      );
    const stayedBefore = new Map<string, number>();
    for (const t of STAYS_SHARED) {
      if (present.has(t)) {
        stayedBefore.set(t, await countOf(`public.${ident(t)}`));
      }
    }

    const moved: SeparationResult["moved"] = {};
    const idsToRemove = new Map<string, string[]>();
    for (const hotel of missing) {
      const prep = prepName.get(hotel.propertyId)!;
      const tally: Record<string, number> = {};
      for (const table of COPIED_TO_ALL) {
        if (!present.has(table)) continue;
        const list = await sharedColumns(client, prep, table);
        const { rowCount } = await client.query(
          `INSERT INTO ${ident(prep)}.${ident(table)} (${list})
           SELECT ${list} FROM public.${ident(table)}
           ON CONFLICT DO NOTHING`,
        );
        if (rowCount) tally[table] = rowCount;
      }
      for (const table of order) {
        const ids = rows
          .filter(
            (r) =>
              r.table === table &&
              plan.owners.get(rowKey(r.table, r.id)) === hotel.propertyId,
          )
          .map((r) => r.id);
        if (ids.length === 0) continue;
        const list = await sharedColumns(client, prep, table);
        // One statement per table: a row may point at another row of its table.
        const { rowCount } = await client.query(
          `INSERT INTO ${ident(prep)}.${ident(table)} (${list})
           SELECT ${list} FROM public.${ident(table)}
            WHERE id::text = ANY($1::text[])`,
          [ids],
        );
        if (rowCount !== ids.length) {
          throw new Error(
            `${table}: ${rowCount} of ${ids.length} rows reached ${prep}`,
          );
        }
        tally[table] = ids.length;
        idsToRemove.set(table, [...(idsToRemove.get(table) ?? []), ...ids]);
      }

      for (const table of COPIED_LOGS) {
        if (!present.has(table)) continue;
        // While the tables were shared each event was written twice, once as
        // the master line and once as the hotel's own. One is enough here.
        const all = (await sharedColumnNames(client, prep, table)).filter(
          (c) => c !== "id",
        );
        const at = table === "activity_logs" ? "timestamp" : "scanned_at";
        const same = all.filter((c) => c !== at).map(ident);
        const list = ["id", ...all].map(ident).join(", ");
        const { rowCount } = await client.query(
          `INSERT INTO ${ident(prep)}.${ident(table)} (${list})
           SELECT DISTINCT ON (date_trunc('second', ${ident(at)}), ${same.join(", ")})
                  ${list}
             FROM public.${ident(table)}
            WHERE property_id = $1
            ORDER BY date_trunc('second', ${ident(at)}), ${same.join(", ")}, id`,
          [hotel.propertyId],
        );
        if (rowCount) tally[table] = rowCount;
      }

      await restoreLinks(
        client,
        prep,
        new Set([...movingNames, ...COPIED_TO_ALL]),
      );
      await raiseCounters(client, prep);
      moved[label(hotel.propertyId)] = tally;
    }

    for (const table of [...order].reverse()) {
      const ids = idsToRemove.get(table) ?? [];
      for (let i = 0; i < ids.length; i += BATCH) {
        await client.query(
          `DELETE FROM public.${ident(table)} WHERE id::text = ANY($1::text[])`,
          [ids.slice(i, i + BATCH)],
        );
      }
      const expected =
        rows.filter((r) => r.table === table).length +
        (leftBehind.get(table) ?? 0);
      const left = await countOf(`public.${ident(table)}`);
      if (left !== expected - ids.length) {
        throw new Error(`${table}: ${left} rows left in the shared table`);
      }
    }
    for (const [table, before] of stayedBefore) {
      if ((await countOf(`public.${ident(table)}`)) !== before) {
        throw new Error(`${table} changed although it stays shared`);
      }
    }
    for (const hotel of missing) {
      await client.query(
        `ALTER SCHEMA ${ident(prepName.get(hotel.propertyId)!)}
         RENAME TO ${ident(safeSchemaName(hotel.schemaName))}`,
      );
    }
    await client.query("COMMIT");
    done = true;
    invalidateSchemaCache();
    for (const [hotel, tally] of Object.entries(moved)) {
      console.info(
        `[separate-hotels] ${hotel} now has its own tables: ${
          Object.entries(tally)
            .map(([t, n]) => `${t} ${n}`)
            .join(", ") || "no rows yet"
        }`,
      );
    }
    for (const [table, n] of leftBehind) {
      console.info(
        `[separate-hotels] ${table}: ${n} left in the shared table, their residents were deleted`,
      );
    }
    return {
      status: "separated",
      hotels: missing.map((s) => label(s.propertyId)),
      moved,
      unresolved: [],
    };
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(
      `[separate-hotels] Nothing was moved, the hotels still share one set of books and stores: ${err?.message}`,
    );
    return {
      status: "not-separated",
      hotels: [],
      moved: {},
      unresolved: [],
    };
  } finally {
    if (!done) {
      for (const prep of prepared) {
        await client
          .query(`DROP SCHEMA IF EXISTS ${ident(prep)} CASCADE`)
          .catch(() => {});
      }
    }
    await client
      .query("SELECT pg_advisory_unlock($1)", [LOCK_KEY])
      .catch(() => {});
    client.release();
  }
}

function reportUnresolved(
  groups: UnownedGroup[],
  label: (id: number) => string,
): void {
  console.error(
    "[separate-hotels] Nothing was moved, the hotels still share one set of books and stores. These rows need an owner (set HOTEL_ROW_OWNERS, for example buildings:12=1; profiles:*=2):",
  );
  const unknown = new Map<string, string[]>();
  const lines: string[] = [];
  const list = (keys: string[]) =>
    `${keys.slice(0, 20).join(", ")}${
      keys.length > 20 ? ` and ${keys.length - 20} more` : ""
    }`;
  for (const g of groups) {
    if (g.reason === "conflict") {
      const keys = g.rows.map((r) => rowKey(r.table, r.id));
      lines.push(`${list(keys)}: used by ${g.hotels.map(label).join(" and ")}`);
    } else {
      for (const r of g.rows) {
        unknown.set(r.table, [...(unknown.get(r.table) ?? []), r.id]);
      }
    }
  }
  for (const [table, ids] of unknown) {
    lines.push(`${table} ${list(ids)}: no hotel recorded`);
  }
  for (const line of lines) console.error(`[separate-hotels]   ${line}`);
}

/** Parents before children, so foreign keys hold while rows are inserted. */
export function parentsFirst(tables: string[], links: Link[]): string[] {
  const out: string[] = [];
  const state = new Map<string, "open" | "done">();
  const visit = (table: string) => {
    if (state.has(table)) return;
    state.set(table, "open");
    for (const l of links) if (l.table === table) visit(l.parent);
    state.set(table, "done");
    out.push(table);
  };
  for (const t of [...tables].sort()) visit(t);
  return out;
}

/**
 * Older shared tables still carry `property_id`, which a hotel's own table
 * leaves out on purpose. Any other column it lacks would lose data, so refuse.
 */
async function sharedColumnNames(
  client: { query: (q: string, v?: any[]) => Promise<{ rows: any[] }> },
  schema: string,
  table: string,
): Promise<string[]> {
  const { rows } = await client.query(
    `SELECT p.column_name AS name, h.column_name IS NULL AS lost
       FROM information_schema.columns p
       LEFT JOIN information_schema.columns h
         ON h.table_schema = $1 AND h.table_name = p.table_name
        AND h.column_name = p.column_name
      WHERE p.table_schema = 'public' AND p.table_name = $2
      ORDER BY p.ordinal_position`,
    [schema, table],
  );
  const lost = rows
    .filter((r) => r.lost && r.name !== "property_id")
    .map((r) => r.name);
  if (lost.length > 0) {
    throw new Error(`${table}: the hotel's table lacks ${lost.join(", ")}`);
  }
  return rows.filter((r) => !r.lost).map((r) => String(r.name));
}

async function sharedColumns(
  client: Parameters<typeof sharedColumnNames>[0],
  schema: string,
  table: string,
): Promise<string> {
  return (await sharedColumnNames(client, schema, table)).map(ident).join(", ");
}

/**
 * Copying a table's shape leaves its foreign keys behind. Put back the ones
 * between a hotel's own tables. NOT VALID: they guard every change from now on
 * without refusing starter rows whose parent was already gone.
 */
async function restoreLinks(
  client: Parameters<typeof sharedColumnNames>[0],
  schema: string,
  ownTables: Set<string>,
): Promise<void> {
  const { rows } = await client.query(
    `SELECT c.relname AS table, a.attname AS column, f.relname AS parent,
            fa.attname AS parent_column, k.conname AS name,
            k.confdeltype AS on_delete, k.confupdtype AS on_update
       FROM pg_constraint k
       JOIN pg_class c ON c.oid = k.conrelid
       JOIN pg_class f ON f.oid = k.confrelid
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.conkey[1]
       JOIN pg_attribute fa ON fa.attrelid = f.oid AND fa.attnum = k.confkey[1]
      WHERE k.contype = 'f' AND cardinality(k.conkey) = 1
        AND c.relnamespace = 'public'::regnamespace
        AND f.relnamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_constraint hk
            JOIN pg_class hc ON hc.oid = hk.conrelid
            JOIN pg_namespace hn ON hn.oid = hc.relnamespace
            JOIN pg_attribute ha
              ON ha.attrelid = hc.oid AND ha.attnum = hk.conkey[1]
           WHERE hk.contype = 'f' AND hn.nspname = $1
             AND hc.relname = c.relname AND ha.attname = a.attname)`,
    [schema],
  );
  const action: Record<string, string> = {
    a: "NO ACTION",
    r: "RESTRICT",
    c: "CASCADE",
    n: "SET NULL",
    d: "SET DEFAULT",
  };
  const done = new Set<string>();
  for (const r of rows) {
    if (!ownTables.has(r.table) || !ownTables.has(r.parent)) continue;
    const key = `${r.table}.${r.column}`;
    if (done.has(key)) continue;
    done.add(key);
    await client.query(
      `ALTER TABLE ${ident(schema)}.${ident(r.table)}
         ADD CONSTRAINT ${ident(r.name)}
         FOREIGN KEY (${ident(r.column)})
         REFERENCES ${ident(schema)}.${ident(r.parent)} (${ident(r.parent_column)})
         ON DELETE ${action[r.on_delete]} ON UPDATE ${action[r.on_update]}
         NOT VALID`,
    );
  }
}

/** Rows keep their numbers, so each hotel's counters start after them. */
async function raiseCounters(
  client: Parameters<typeof sharedColumnNames>[0],
  schema: string,
): Promise<void> {
  const { rows } = await client.query(
    `SELECT c.relname AS table, s.oid::regclass::text AS seq
       FROM pg_class s
       JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a', 'i')
       JOIN pg_class c ON c.oid = d.refobjid
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = d.refobjsubid
      WHERE s.relkind = 'S' AND a.attname = 'id'
        AND c.relnamespace = $1::regnamespace`,
    [ident(schema)],
  );
  for (const r of rows) {
    await client.query(
      `SELECT setval('${r.seq}'::regclass, m.top)
         FROM (SELECT max(id) AS top
                 FROM ${ident(schema)}.${ident(r.table)}) m
        WHERE m.top IS NOT NULL`,
    );
  }
}
