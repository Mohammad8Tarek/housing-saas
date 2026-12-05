export function getTenantId(req: any): number {
  return (
    Number(req.query?.propertyId) ||
    Number(req.body?.propertyId) ||
    Number(req.session?.propertyId) ||
    Number(req.session?.portal?.propertyId) ||
    0
  );
}

export function su(req: any) {
  return {
    username: req?.session?.username ?? "system",
    userId: req?.session?.userId,
    userRole: req?.session?.userRole,
  };
}

/**
 * Block a non-system-admin from acting on a record that lives in a hotel they
 * are not a member of. Handlers that resolve the owning property from a record
 * id (find*AcrossAllProperties) MUST call this with the resolved propertyId
 * before reading or writing it — otherwise `requirePermission` only checks the
 * caller's OWN property and cross-tenant access slips through.
 *
 * Fails closed: a non-system user whose propertyIds list is empty (or a
 * request with no authenticated user) has no property scope and is denied.
 * Only system admins may reach any property.
 *
 * Returns false (and sends HTTP 403) when access is denied; true otherwise.
 */
/** True when the user may act inside this property. Fails closed: a user with
 * no properties can reach none. */
export function userCanAccessProperty(
  authUser: any,
  propertyId: number,
): boolean {
  if (authUser?.isSystemAdmin) return true;
  const allowed: number[] = Array.isArray(authUser?.propertyIds)
    ? authUser.propertyIds.map(Number)
    : [];
  return allowed.includes(Number(propertyId));
}

/** Who sees every property in the switcher list: only super/system admins. A
 * module permission such as properties.view never widens the list. */
export function canListAllProperties(authUser: any): boolean {
  return (
    Boolean(authUser?.isSystemAdmin) ||
    Boolean(
      authUser?.roles?.some((r: string) =>
        ["super_admin", "system_admin"].includes(String(r).toLowerCase()),
      ),
    )
  );
}

export function assertPropertyAccess(
  req: any,
  res: any,
  propertyId: number,
): boolean {
  const authUser = req?.authUser;
  if (authUser?.isSystemAdmin) return true;
  const allowed: number[] = Array.isArray(authUser?.propertyIds)
    ? authUser.propertyIds.map(Number)
    : [];
  if (!allowed.includes(Number(propertyId))) {
    res.status(403).json({ error: "Access denied to this hotel's data" });
    return false;
  }
  return true;
}

/**
 * The properties a request may look into: "all" for a system admin, otherwise
 * the caller's own propertyIds (empty means none). Use it to bound any search
 * that walks several property schemas.
 */
export type PropertyScope = number[] | "all";

export function propertyScopeOf(req: any): PropertyScope {
  const authUser = req?.authUser;
  if (authUser?.isSystemAdmin) return "all";
  return Array.isArray(authUser?.propertyIds)
    ? authUser.propertyIds.map(Number).filter((id: number) => id > 0)
    : [];
}
