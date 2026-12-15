// Which users an actor may view or change. System admins (super_admin /
// system_admin / isSystemAdmin) may act on anyone. Everyone else only on
// users that share one of their properties and are not admins themselves
// (admin, super_admin, system_admin), plus themselves.

const ROOT_ROLES = ["super_admin", "system_admin"];
const ADMIN_ROLES = [...ROOT_ROLES, "admin"];

type UserLike = {
  id?: number | null;
  roles?: string[] | null;
  isSystemAdmin?: boolean | null;
  propertyId?: number | null;
  propertyIds?: number[] | null;
};

const lowerRoles = (u: UserLike) =>
  (u.roles ?? []).map((r) => String(r).trim().toLowerCase());

export const isRootUser = (u: UserLike | null | undefined): boolean =>
  !!u &&
  (!!u.isSystemAdmin || lowerRoles(u).some((r) => ROOT_ROLES.includes(r)));

const propertiesOf = (u: UserLike): number[] =>
  [...(u.propertyIds ?? []), u.propertyId]
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);

/**
 * @param mode "view" ignores the target's role (a manager may see an admin of
 *             their hotel); "manage" also refuses admin targets.
 */
export function canActOnUser(
  actor: UserLike | null | undefined,
  target: UserLike,
  mode: "view" | "manage",
): boolean {
  if (!actor) return false;
  if (isRootUser(actor)) return true;
  if (actor.id != null && target.id != null && actor.id === target.id) {
    return true;
  }
  if (isRootUser(target)) return false;
  if (
    mode === "manage" &&
    lowerRoles(target).some((r) => ADMIN_ROLES.includes(r))
  ) {
    return false;
  }
  const mine = new Set(propertiesOf(actor));
  return propertiesOf(target).some((p) => mine.has(p));
}

/**
 * Which users a list request may return.
 *
 * A module permission such as `properties.view` used to widen the users list to
 * every hotel, which contradicts canActOnUser (that same actor can only act on
 * users sharing one of their properties) and let one hotel's staff read another
 * hotel's accounts. The scope here is the single source of truth for the list:
 *  - root accounts see everyone;
 *  - an explicit propertyId (already checked against the caller's properties by
 *    the auth gate) narrows to that property;
 *  - a "global properties" viewer is still narrowed to their own properties;
 *  - everyone else is narrowed to the property they are working in.
 */
export type UserListScope = { all: true } | { all: false; ids: number[] };

export function userListScope(
  actor: UserLike | null | undefined,
  opts: {
    requestedPropertyId?: number | null;
    sessionPropertyId?: number | null;
    hasGlobalPropertiesView?: boolean;
  },
): UserListScope {
  if (isRootUser(actor)) return { all: true };
  const mine = [...new Set(propertiesOf(actor ?? {}))];
  const requested = Number(opts.requestedPropertyId ?? 0);
  if (requested > 0) {
    return mine.includes(requested)
      ? { all: false, ids: [requested] }
      : { all: false, ids: [] };
  }
  if (opts.hasGlobalPropertiesView) return { all: false, ids: mine };
  const session = Number(opts.sessionPropertyId ?? 0);
  return { all: false, ids: session > 0 ? [session] : [] };
}

/**
 * Whether a queued export job belongs to this session. Fails closed: a job with
 * no recorded owner is only readable by a system admin, never by everyone.
 */
export function canAccessOwnJob(
  sessionUser:
    | {
        userId?: number | null;
        isSystemAdmin?: boolean;
        userRole?: string | null;
      }
    | null
    | undefined,
  jobUserId: number | null | undefined,
): boolean {
  if (!sessionUser) return false;
  const role = String(sessionUser.userRole ?? "").toLowerCase();
  if (
    sessionUser.isSystemAdmin ||
    role === "super_admin" ||
    role === "system_admin"
  ) {
    return true;
  }
  if (jobUserId == null) return false;
  return Number(jobUserId) === Number(sessionUser.userId);
}
