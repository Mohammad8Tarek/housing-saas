import { pool } from "@workspace/db";

export interface TenantStorage {
  propertyId: number;
  name: string;
  /** The schema name written on the property row. */
  schemaName: string;
  /** Where its queries really land: `public` when its own schema is missing. */
  storage: string;
}

/**
 * Where each property's data really lives.
 *
 * `withTenant` puts the property's schema first on the search_path and `public`
 * second. Postgres skips a schema that does not exist without saying so, so a
 * property whose schema was never created reads and writes `public`, together
 * with every other property in the same state.
 */
export async function listTenantStorage(): Promise<TenantStorage[]> {
  const { rows } = await pool.query(`
    SELECT p.id, p.name,
           COALESCE(NULLIF(p.schema_name, ''), 'prop_' || p.id) AS schema_name,
           n.nspname IS NOT NULL AS has_schema
      FROM public.properties p
      LEFT JOIN pg_namespace n
        ON n.nspname = COALESCE(NULLIF(p.schema_name, ''), 'prop_' || p.id)
     ORDER BY p.id`);
  return rows.map((row: any) => ({
    propertyId: Number(row.id),
    name: String(row.name ?? ""),
    schemaName: String(row.schema_name),
    storage: row.has_schema ? String(row.schema_name) : "public",
  }));
}

/**
 * One property per storage. Work that compares properties with each other must
 * use this: two properties on the same tables show the same resident twice,
 * and that is one resident, not a duplicate.
 */
export function onePerStorage(storages: TenantStorage[]): Set<number> {
  const seen = new Set<string>();
  const ids = new Set<number>();
  for (const s of storages) {
    if (seen.has(s.storage)) continue;
    seen.add(s.storage);
    ids.add(s.propertyId);
  }
  return ids;
}
