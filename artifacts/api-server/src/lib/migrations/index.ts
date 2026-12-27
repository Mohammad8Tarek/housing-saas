/**
 * Migration runner: applies public + tenant migrations at startup and
 * provisions new tenant schemas. The migration lists live in
 * ./public-migrations.ts and ./tenant-migrations.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { pool } from "@workspace/db";
import { safeSchemaName } from "../pg-ident.js";
import { MIGRATIONS } from "./public-migrations.js";
import { TENANT_MIGRATIONS } from "./tenant-migrations.js";

export { MIGRATIONS, TENANT_MIGRATIONS };
export type { Migration } from "./public-migrations.js";

async function runForAllTenants(query: string): Promise<number> {
  const client = await pool.connect();
  try {
    // Pooled clients may carry a tenant search_path left by a previous raw
    // SET (this function itself used to leak it). Reset first AND qualify
    // the catalog query — otherwise `FROM properties` can resolve to an
    // EMPTY tenant.properties table and every migration silently skips.
    await client.query("SET search_path TO public");
    const { rows: properties } = await client.query(`
      SELECT DISTINCT s_name AS schema_name FROM (
        SELECT schema_name AS s_name FROM public.properties WHERE schema_name IS NOT NULL AND schema_name <> ''
        UNION
        SELECT schema_name AS s_name FROM information_schema.schemata 
        WHERE schema_name NOT IN ('information_schema', 'pg_catalog', 'pg_toast', 'public') 
          AND schema_name NOT LIKE 'pg_%'
      ) t
    `);
    let count = 0;
    for (const prop of properties) {
      try {
        await client.query(
          `SET search_path TO "${safeSchemaName(prop.schema_name)}", public`,
        );
        await client.query(query);
        count++;
      } catch (err: any) {
        if (
          !err?.message?.includes("already exists") &&
          !err?.message?.includes("duplicate key") &&
          !err?.message?.includes("cannot be dropped")
        ) {
          console.warn(
            `[migrations] tenant ${prop.id} (${prop.schema_name}): ${err?.message}`,
          );
        }
      }
    }
    return count;
  } finally {
    try {
      await client.query("SET search_path TO public");
    } catch {}
    client.release();
  }
}

// A virgin database has no base tables at all: every migration in MIGRATIONS
// assumes public.properties already exists, so a brand-new install used to
// come up with an empty schema, then no properties, no users and a read-only
// app - each step failing quietly on top of the last. The complete schema
// lives in the repo (lib/db/src/migrations) and is applied here first, but
// only when the database is genuinely empty, so a live install never touches
// this path.
const BOOTSTRAP_SCHEMA_CANDIDATES = [
  // from source under tsx: artifacts/api-server/src/lib/migrations
  path.resolve(
    __dirname,
    "../../../../lib/db/src/migrations/20260904_complete_schema_and_constraints.sql",
  ),
  // from the bundled container image: /app/artifacts/api-server/dist
  path.resolve(
    __dirname,
    "../../../lib/db/src/migrations/20260904_complete_schema_and_constraints.sql",
  ),
];

export async function bootstrapSchemaIfEmpty(): Promise<boolean> {
  const { rows } = await pool.query(
    "SELECT to_regclass('public.properties') AS t",
  );
  if (rows[0]?.t) return false;

  const file = BOOTSTRAP_SCHEMA_CANDIDATES.find((candidate) =>
    fs.existsSync(candidate),
  );
  if (!file) {
    console.error(
      "[migrations] This database has no base schema and the complete-schema file was not found; looked in: " +
        BOOTSTRAP_SCHEMA_CANDIDATES.join(", "),
    );
    return false;
  }

  console.info(
    "[migrations] Empty database: applying the complete schema from " + file,
  );
  const sql = fs.readFileSync(file, "utf-8");
  await pool.query(sql);
  console.info("[migrations] Complete schema applied to the empty database.");
  return true;
}

// Schema-only migrations: the public DDL (columns, constraints, indexes) and
// the per-tenant DDL. Every statement is idempotent (IF NOT EXISTS / guarded
// DO-blocks) and existing-value safe, so this can run on every boot. It must
// run to completion before the app serves traffic, so the caller gives it a
// generous timeout and never races it against the slow backfills below.
export async function runSchemaMigrations(): Promise<void> {
  console.info("[migrations] Running startup migrations...");
  let ok = 0;
  for (const m of MIGRATIONS) {
    try {
      await pool.query(m.q);
      ok++;
    } catch (err: any) {
      if (
        !err?.message?.includes("already exists") &&
        !err?.message?.includes("duplicate key")
      ) {
        console.warn(`[migrations] ${m.name}: ${err?.message}`);
      }
    }
  }
  console.info(
    `[migrations] Public schema done — ${ok}/${MIGRATIONS.length} applied.`,
  );

  console.info("[migrations] Running tenant schema migrations...");
  let tOk = 0;
  for (const m of TENANT_MIGRATIONS) {
    try {
      const sqlToRun = m.q || (m as any).query;
      const count = await runForAllTenants(sqlToRun);
      tOk += count;
      console.info(`[migrations] ${m.name}: applied to ${count} tenants`);
    } catch (err: any) {
      console.warn(`[migrations] ${m.name}: ${err?.message}`);
    }
  }
  console.info(
    `[migrations] Tenant migrations done — ${tOk} total tenant-applications.`,
  );
}

// Best-effort data hygiene that runs AFTER the schema is in place. These loop
// over every property, so they get slow on installations with many tenants.
// They are idempotent and swallow their own errors, so the caller runs them
// in the background — they must never block boot or threaten the schema
// migrations above.
export async function runPostMigrationTasks(): Promise<void> {
  // Provision the Web Push (VAPID) key pair if missing, so push notifications
  // work without any manual environment setup. Idempotent and cached.
  try {
    const { getVapidConfig } = await import("../vapid-config.js");
    await getVapidConfig();
  } catch (e: any) {
    console.warn(`[migrations] VAPID provisioning notice:`, e?.message);
  }

  // Sync existing rooms' features into room_inventory across all properties
  try {
    const { syncAllRoomsFeaturesToInventory } =
      await import("../../routes/room-inventory.js");
    const { rows: props } = await pool.query(
      "SELECT id FROM public.properties",
    );
    for (const p of props) {
      await syncAllRoomsFeaturesToInventory(p.id);
    }
    console.info(
      `[migrations] Automatic room features inventory sync complete across all tenants.`,
    );
  } catch (e: any) {
    console.warn(`[migrations] room-inventory auto-sync notice:`, e?.message);
  }

  // Auto-heal any orphan cross-property assignments
  try {
    const { healOrphanAssignments } =
      await import("../cross-property-service.js");
    const healed = await healOrphanAssignments();
    if (healed > 0) {
      console.info(
        `[migrations] Auto-healed ${healed} orphan cross-property assignments.`,
      );
    }
  } catch (e: any) {
    console.warn(`[migrations] healOrphanAssignments notice:`, e?.message);
  }

  // Backfill Arabic data for profiles and lookups across all schemas
  try {
    const { backfillBilingualProfiles } =
      await import("../bilingual-backfill.js");
    const { totalUpdatedProfiles, totalUpdatedLookups } =
      await backfillBilingualProfiles();
    const totalUpdated =
      (totalUpdatedProfiles || 0) + (totalUpdatedLookups || 0);
    if (totalUpdated > 0) {
      console.info(
        `[migrations] Backfilled bilingual data for ${totalUpdated} profiles across schemas.`,
      );
    }
  } catch (e: any) {
    console.warn(`[migrations] backfillBilingualProfiles notice:`, e?.message);
  }
}

// Backward-compatible full sequence: schema migrations then the post-migration
// backfills. Used by the standalone `lib/db` migrate runner and any caller
// that wants everything in one awaited call.
export async function runMigrations(): Promise<void> {
  await runSchemaMigrations();
  await runPostMigrationTasks();
}

export async function applyTenantMigrationsToSchema(
  rawSchemaName: string,
): Promise<number> {
  const schemaName = safeSchemaName(rawSchemaName);
  const client = await pool.connect();
  let count = 0;
  try {
    await client.query(`SET search_path TO "${schemaName}", public`);
    for (const m of TENANT_MIGRATIONS) {
      try {
        await client.query(m.q || (m as any).query);
        count++;
      } catch (err: any) {
        if (
          !err?.message?.includes("already exists") &&
          !err?.message?.includes("duplicate key") &&
          !err?.message?.includes("cannot be dropped")
        ) {
          console.warn(
            `[migrations] tenant ${schemaName} (${m.name}): ${err?.message}`,
          );
        }
      }
    }
  } finally {
    try {
      await client.query("SET search_path TO public");
    } catch {}
    client.release();
  }
  return count;
}

/**
 * Creates a tenant schema with every table a hotel needs, and no data.
 */
export async function createTenantSchema(
  rawSchemaName: string,
): Promise<boolean> {
  const schemaName = safeSchemaName(rawSchemaName);
  const TENANT_TABLES = [
    "buildings",
    "floors",
    "rooms",
    "room_beds",
    "profiles",
    "profile_documents",
    "profile_vacations",
    "profile_portal_accounts",
    "assignments",
    "maintenance",
    "reservations",
    "activity_logs",
    "settings",
    "hostings",
    "hosting_companions",
    "hosting_requests",
    "hosting_request_approval_steps",
    "lookup_values",
    "portal_documents",
    "portal_contacts",
    "evaluations",
    "activities",
    "activity_registrations",
    "survey_items",
    "survey_item_responses",
    "portal_notifications",
    "portal_notification_reads",
    "room_locks",
    "room_keys",
    "key_audit_log",
    "push_subscriptions",
    "device_tokens",
    "room_import_history",
    "room_import_templates",
    "password_reset_tokens",
    "room_inventory",
    "portal_feedback",
    "portal_comments",
    "portal_comment_likes",
    "portal_food_menu",
    "portal_meal_orders",
    "portal_transport_schedules",
    "portal_transport_bookings",
    "portal_conversations",
    "portal_conversation_participants",
    "portal_messages",
    "portal_message_reads",
    "workers",
    "gate_logs",
    "gate_devices",
    "property_whatsapp_configs",
    "whatsapp_delivery_logs",
    "whatsapp_outbox_queue",
    "room_import_jobs",
    "ws_sessions",
    "custom_report_templates",
  ];

  const TABLES_WITH_PROPERTY_ID = new Set([
    "room_locks",
    "room_keys",
    "key_audit_log",
    "push_subscriptions",
    "device_tokens",
    "room_import_history",
    "room_import_templates",
    "password_reset_tokens",
    "gate_logs",
    "gate_devices",
    "workers",
    "property_whatsapp_configs",
    "whatsapp_delivery_logs",
    "whatsapp_outbox_queue",
    "ws_sessions",
    "custom_report_templates",
    "hosting_requests",
    "portal_contacts",
    "portal_conversations",
    "portal_food_menu",
    "portal_meal_orders",
    "portal_notifications",
    "portal_transport_bookings",
    "portal_transport_schedules",
  ]);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);

    for (const table of TENANT_TABLES) {
      const { rows } = await client.query(
        "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1",
        [table],
      );
      if (rows.length > 0) {
        await client.query(
          `CREATE TABLE IF NOT EXISTS "${schemaName}".${table} (LIKE public.${table} INCLUDING ALL)`,
        );

        if (!TABLES_WITH_PROPERTY_ID.has(table)) {
          await client.query(
            `ALTER TABLE "${schemaName}".${table} DROP COLUMN IF EXISTS property_id`,
          );
        }

        const seqRes = await client.query(
          `SELECT pg_get_serial_sequence('public.${table}', 'id') as seq`,
        );
        if (seqRes.rows[0]?.seq) {
          await client
            .query(
              `SELECT setval(pg_get_serial_sequence('"${schemaName}".${table}', 'id'), 1, false)`,
            )
            .catch(() => {});
        }
      }
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error(
      `[Properties] Error provisioning schema "${schemaName}":`,
      err,
    );
    return false;
  } finally {
    client.release();
  }

  // Apply full tenant migrations to newly provisioned schema. Twice: a few
  // migrations add columns to a table that a later one creates. On a new schema
  // the first pass finds only public's copy, so without a second one the hotel
  // ran without those columns (day reopening, ledger departments) until the
  // next restart.
  try {
    await applyTenantMigrationsToSchema(schemaName);
    const applied = await applyTenantMigrationsToSchema(schemaName);
    console.info(
      `[Properties] Applied ${applied} tenant migrations to "${schemaName}"`,
    );
  } catch (e: any) {
    console.warn(
      `[Properties] Tenant migrations warning on "${schemaName}":`,
      e?.message,
    );
  }

  return true;
}

export async function provisionTenantSchema(
  rawSchemaName: string,
  propertyId: number,
): Promise<boolean> {
  if (!(await createTenantSchema(rawSchemaName))) return false;

  // Sync rooms inventory
  try {
    const { syncAllRoomsFeaturesToInventory } =
      await import("../../routes/room-inventory.js");
    await syncAllRoomsFeaturesToInventory(propertyId);
  } catch (e: any) {
    console.warn(
      `[Properties] syncAllRoomsFeaturesToInventory warning:`,
      e?.message,
    );
  }

  return true;
}
