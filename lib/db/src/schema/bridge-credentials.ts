import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/**
 * Credentials for the Hotek PMS bridge (the local TCP↔WebSocket tunnel).
 *
 * A bridge belongs to exactly one property, so its credential does too. The
 * secret is stored HASHED, never in plaintext: the plaintext is returned once,
 * when the credential is issued, and cannot be read back afterwards. Revoking
 * is a soft delete (revoked_at), so the audit trail survives and a leaked
 * secret can be killed without deleting the row.
 *
 * Lives in the public schema: the bridge authenticates before any tenant
 * schema is chosen, and one row here names the tenant it may serve.
 */
export const bridgeCredentialsTable = pgTable(
  "bridge_credentials",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id")
      .notNull()
      .references(() => propertiesTable.id, { onDelete: "cascade" }),
    label: text("label").notNull().default("default"),
    secretHash: text("secret_hash").notNull(),
    secretPrefix: text("secret_prefix").notNull().default(""),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_bridge_credentials_property").on(t.propertyId),
    index("idx_bridge_credentials_live").on(t.propertyId, t.revokedAt),
  ],
);
