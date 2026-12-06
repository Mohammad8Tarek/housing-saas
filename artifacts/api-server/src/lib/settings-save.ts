import { eq } from "drizzle-orm";
import { settingsTable } from "@workspace/db";

/**
 * Save a property's settings row, creating it when the property has none yet.
 *
 * A freshly created property has a tenant schema but no `settings` row, so the
 * old update-only path answered 404 and the admin could never configure it.
 * This writes the first row on demand. Every column the caller did not send
 * falls back to the schema default, so the created row is a normal, complete
 * settings row rather than a half-populated one.
 *
 * `tenantDb` is the property-scoped database handle from `withTenant`, which is
 * what keeps the write inside the caller's own property schema.
 */
export async function saveSettingsRow(
  tenantDb: any,
  updateData: Record<string, any>,
): Promise<any | undefined> {
  const [existing] = await tenantDb.select().from(settingsTable).limit(1);

  if (existing) {
    const [updated] = await tenantDb
      .update(settingsTable)
      .set(updateData)
      .where(eq(settingsTable.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await tenantDb
    .insert(settingsTable)
    .values(updateData)
    .returning();
  return created;
}
