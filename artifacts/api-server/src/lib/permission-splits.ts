/**
 * One permission per button.
 *
 * "Approve" in accounting used to post an entry, reverse one, close the month
 * and open it again; "edit" at the front desk took payments, refunded them and
 * changed the rates. Each of those is its own permission now. This is the map
 * from the old one to the new ones, and the upgrade that hands the new ones to
 * everyone who already held the old one - so on the day it ships nobody can do
 * more or less than the day before, and an administrator can then take single
 * buttons away.
 */
export const PERMISSION_SPLITS: Record<string, string[]> = {
  "accounting.approve": [
    "accounting.post",
    "accounting.reverse",
    "accounting.close_period",
    "accounting.reopen_period",
  ],
  "accounting.edit": ["accounting.manage_accounts", "accounting.repost"],
  "hr.view": ["hr.view_salary"],
  "hr.create": ["hr.run_payroll"],
  "hr.approve": ["hr.approve_payroll", "hr.pay_payroll"],
  "procurement.create": ["procurement.record_invoice"],
  "procurement.edit": ["procurement.issue", "procurement.pay"],
  "procurement.delete": ["procurement.void_invoice"],
  "restaurant.edit": ["restaurant.manage_menu", "restaurant.void_item"],
  "restaurant.delete": ["restaurant.void_check"],
  "restaurant.settle": ["restaurant.complimentary"],
  "front_office.edit": [
    "front_office.post_charge",
    "front_office.collect",
    "front_office.discount",
    "front_office.refund",
    "front_office.void_charge",
    "front_office.close_folio",
    "front_office.manage_rates",
  ],
  "memberships.create": ["memberships.collect"],
  "memberships.edit": [
    "memberships.collect",
    "memberships.refund",
    "memberships.cancel",
    "memberships.manage_tiers",
  ],
  "sports.create": ["sports.collect"],
  "sports.edit": ["sports.collect", "sports.refund"],
  "inventory.create": [
    "inventory.receive",
    "inventory.issue",
    "inventory.adjust",
    "inventory.transfer",
  ],
  "suppliers.edit": ["suppliers.delete"],
  "smart_locks.create": ["smart_locks.issue_key"],
  "smart_locks.edit": ["smart_locks.revoke_key"],
};

/**
 * Buttons that moved out from under a second old permission. Adding a menu item
 * used to need "create" and changing one "edit"; one permission covers both
 * now, so whoever held only "create" gets it as well rather than losing the
 * button. Only grants follow these: refusing somebody "create" never refused
 * them "edit".
 */
export const MOVED_BUTTONS: Record<string, string[]> = {
  "accounting.create": ["accounting.manage_accounts"],
  "accounting.delete": ["accounting.manage_accounts"],
  "hr.edit": ["hr.run_payroll"],
  "hr.export": ["hr.view_salary"],
  "memberships.create": ["memberships.manage_tiers"],
  "restaurant.create": ["restaurant.manage_menu"],
};

/**
 * Runs once, in one statement: the marker row is what makes it once, because a
 * second run would hand back a button an administrator had taken away. What
 * everyone held before it is kept in permission_upgrade_snapshots, in the same
 * statement, so the upgrade can be undone person by person. Grants,
 * explicit denials and per-property scopes all follow the old permission.
 */
export function permissionSplitUpgradeSql(
  upgrade = "split_per_button",
  splits: Record<string, string[]> = PERMISSION_SPLITS,
  moved: Record<string, string[]> = MOVED_BUTTONS,
): string {
  const rows = (map: Record<string, string[]>, denials: boolean) =>
    Object.entries(map).flatMap(([from, to]) =>
      to.map((next) => `('${from}', '${next}', ${denials})`),
    );
  const pairs = [...rows(splits, true), ...rows(moved, false)].join(
    ",\n        ",
  );
  const widened = (column: string, only = "") => `(
          SELECT coalesce(array_agg(DISTINCT p), '{}') FROM (
            SELECT unnest(t.${column}) AS p
            UNION
            SELECT s.next FROM split s
             WHERE s.old IN (SELECT replace(lower(trim(x)), ':', '.') FROM unnest(t.${column}) AS x)
               ${only}
          ) AS merged)`;
  return `
    CREATE TABLE IF NOT EXISTS public.permission_upgrades (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS public.permission_upgrade_snapshots (
      upgrade TEXT NOT NULL,
      kind TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      permissions TEXT[],
      denied_permissions TEXT[],
      permission_scopes JSONB,
      PRIMARY KEY (upgrade, kind, record_id)
    );
    DO $$
    BEGIN
      INSERT INTO public.permission_upgrades (name) VALUES ('${upgrade}')
        ON CONFLICT DO NOTHING;
      IF NOT FOUND THEN RETURN; END IF;

      INSERT INTO public.permission_upgrade_snapshots
        SELECT '${upgrade}', 'user', id, permissions,
               denied_permissions, permission_scopes
          FROM public.users;
      IF to_regclass('public.role_templates') IS NOT NULL THEN
        INSERT INTO public.permission_upgrade_snapshots
          SELECT '${upgrade}', 'role_template', id, permissions,
                 NULL, NULL
            FROM public.role_templates;
      END IF;

      CREATE TEMP TABLE split (old TEXT, next TEXT, denials BOOLEAN) ON COMMIT DROP;
      INSERT INTO split VALUES
        ${pairs};

      UPDATE public.users t SET
        permissions = ${widened("permissions")},
        denied_permissions = ${widened("denied_permissions", "AND s.denials")},
        -- Limited to some hotels only if every permission it came from was, and
        -- then to all the hotels those named between them.
        permission_scopes = coalesce(t.permission_scopes, '{}'::jsonb) || coalesce((
          SELECT jsonb_object_agg(limits.next, limits.hotels) FROM (
            SELECT s.next, coalesce(jsonb_agg(DISTINCT hotel.id)
                     FILTER (WHERE hotel.id IS NOT NULL), '[]'::jsonb) AS hotels
              FROM split s
              LEFT JOIN LATERAL jsonb_array_elements(
                CASE WHEN jsonb_typeof(t.permission_scopes -> s.old) = 'array'
                     THEN t.permission_scopes -> s.old END) AS hotel(id) ON true
             WHERE t.permission_scopes ? s.old
                OR s.old IN (
                  SELECT replace(lower(trim(x)), ':', '.') FROM unnest(t.permissions) AS x)
             GROUP BY s.next
            HAVING bool_and(t.permission_scopes ? s.old)
          ) AS limits), '{}'::jsonb)
      WHERE EXISTS (
        SELECT 1 FROM split s
         WHERE s.old IN (
           SELECT replace(lower(trim(x)), ':', '.')
             FROM unnest(t.permissions || t.denied_permissions) AS x));

      IF to_regclass('public.role_templates') IS NOT NULL THEN
        UPDATE public.role_templates t SET permissions = ${widened("permissions")}
        WHERE EXISTS (
          SELECT 1 FROM split s
           WHERE s.old IN (
             SELECT replace(lower(trim(x)), ':', '.') FROM unnest(t.permissions) AS x));
      END IF;
    END $$;`;
}

/**
 * Buttons that were offered in the roles screen but sat behind a broader
 * permission on the server, so a tick could be granted or taken away and change
 * nothing. Each of these is now its own permission, enforced where the button
 * lives, and handed to everyone who held the permission it used to hide behind.
 */
export const EXPORT_AND_ASSIGN_SPLITS: Record<string, string[]> = {
  // The assign control on a ticket sat behind housekeeping.assign, and the
  // maintenance edit permission also showed it. Both hand over the new one, so
  // nobody who can assign today loses the button.
  "housekeeping.assign": ["maintenance.assign"],
  "maintenance.edit": ["maintenance.assign"],
  // The users list export had no permission of its own; anyone who could read
  // the list could export it.
  "users.view": ["users.export"],
  // Same for the accommodation exports: the in-house and reservation sheets
  // were exportable by anyone who could open the pages.
  "accommodation.view": ["accommodation.export"],
  // The reservations sheet is its own list, so its export follows the
  // reservations permission rather than the accommodation one.
  "reservations.view": ["reservations.export"],
};

/** The upgrade that makes those three real, once, with a snapshot either side. */
export function exportAndAssignUpgradeSql(): string {
  return permissionSplitUpgradeSql(
    "export_and_assign",
    EXPORT_AND_ASSIGN_SPLITS,
    {},
  );
}
