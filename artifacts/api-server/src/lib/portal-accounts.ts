import { profilePortalAccountsTable, withTenant } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";

export type PortalAccountSyncResult = {
  profileId: string;
  created: boolean;
  moved?: boolean;
  deactivatedPrevious?: boolean;
  temporaryPassword?: string;
};

/**
 * A temporary password for a resident's first sign-in. It is shown to the
 * administrator once, at the moment access is granted or reset, and the
 * resident must change it on first login.
 *
 * There is deliberately no shared default and no environment fallback: a
 * fixed value would give every resident on the property the same password.
 * If a password cannot be generated this throws, and the caller creates no
 * account at all.
 */
export function generateTemporaryPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#%*-_";
  const all = upper + lower + digits + symbols;
  const pick = (set: string): string => set[randomInt(set.length)];

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 20) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function normalizeProfileId(profileId: string | null | undefined): string {
  return String(profileId ?? "").trim();
}

async function createAccount(
  tenantDb: any,
  profileId: string,
): Promise<PortalAccountSyncResult> {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);

  await tenantDb.insert(profilePortalAccountsTable).values({
    profileId,
    passwordHash,
    mustChangePassword: true,
    isActive: true,
    failedAttempts: 0,
    lockedUntil: null,
  } as any);

  return { profileId, created: true, temporaryPassword };
}

export async function ensureProfilePortalAccount(
  propertyId: number,
  profileId: string | null | undefined,
): Promise<PortalAccountSyncResult> {
  const normalizedProfileId = normalizeProfileId(profileId);
  if (!normalizedProfileId) {
    throw new Error("profileId is required to create portal account");
  }

  return await withTenant(propertyId, async (tenantDb) => {
    // Use INSERT ... ON CONFLICT to avoid TOCTOU race between SELECT and INSERT
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    try {
      await tenantDb.insert(profilePortalAccountsTable).values({
        profileId: normalizedProfileId,
        passwordHash,
        mustChangePassword: true,
        isActive: true,
        failedAttempts: 0,
        lockedUntil: null,
      } as any);
      return {
        profileId: normalizedProfileId,
        created: true,
        temporaryPassword,
      };
    } catch {
      // If insert fails (unique violation), account already exists
      return { profileId: normalizedProfileId, created: false };
    }
  });
}

/**
 * Accounts for a whole import, in the import's own transaction: they are saved
 * with the residents or not at all. One job per resident used to run in the
 * background, each holding a connection while it hashed, so past about fifty
 * residents the rest waited too long and quietly got no account.
 *
 * Nobody is ever shown these passwords, so the batch shares one random,
 * discarded password and hashes it once. An administrator still issues each
 * resident their own before the first sign-in.
 */
export async function ensurePortalAccountsForImport(
  tenantDb: any,
  profileIds: string[],
): Promise<number> {
  const wanted = [
    ...new Set(profileIds.map(normalizeProfileId).filter(Boolean)),
  ];
  if (wanted.length === 0) return 0;

  const existing: { profileId: string }[] = await tenantDb
    .select({ profileId: profilePortalAccountsTable.profileId })
    .from(profilePortalAccountsTable)
    .where(inArray(profilePortalAccountsTable.profileId, wanted));
  const have = new Set(existing.map((row) => row.profileId));
  const missing = wanted.filter((id) => !have.has(id));
  if (missing.length === 0) return 0;

  const passwordHash = await bcrypt.hash(generateTemporaryPassword(), 12);
  for (let i = 0; i < missing.length; i += 500) {
    await tenantDb
      .insert(profilePortalAccountsTable)
      .values(
        missing.slice(i, i + 500).map((profileId) => ({
          profileId,
          passwordHash,
          mustChangePassword: true,
          isActive: true,
          failedAttempts: 0,
          lockedUntil: null,
        })) as any,
      )
      .onConflictDoNothing();
  }
  return missing.length;
}

export async function moveOrEnsureProfilePortalAccount(
  propertyId: number,
  previousProfileId: string | null | undefined,
  nextProfileId: string | null | undefined,
): Promise<PortalAccountSyncResult> {
  const previous = normalizeProfileId(previousProfileId);
  const next = normalizeProfileId(nextProfileId);
  if (!next) {
    throw new Error("profileId is required to create portal account");
  }
  if (!previous || previous === next) {
    return await ensureProfilePortalAccount(propertyId, next);
  }

  return await withTenant(propertyId, async (tenantDb) => {
    const [nextAccount] = await tenantDb
      .select({ id: profilePortalAccountsTable.id })
      .from(profilePortalAccountsTable)
      .where(eq(profilePortalAccountsTable.profileId, next))
      .limit(1);

    const [previousAccount] = await tenantDb
      .select({ id: profilePortalAccountsTable.id })
      .from(profilePortalAccountsTable)
      .where(eq(profilePortalAccountsTable.profileId, previous))
      .limit(1);

    if (nextAccount) {
      if (previousAccount) {
        await tenantDb
          .update(profilePortalAccountsTable)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(profilePortalAccountsTable.id, previousAccount.id));
      }
      return {
        profileId: next,
        created: false,
        deactivatedPrevious: Boolean(previousAccount),
      };
    }

    if (previousAccount) {
      await tenantDb
        .update(profilePortalAccountsTable)
        .set({ profileId: next, updatedAt: new Date() })
        .where(eq(profilePortalAccountsTable.id, previousAccount.id));
      return { profileId: next, created: false, moved: true };
    }

    return await createAccount(tenantDb, next);
  });
}
