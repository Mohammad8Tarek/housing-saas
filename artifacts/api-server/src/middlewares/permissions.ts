import type { NextFunction, Request, RequestHandler, Response } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../lib/request-utils.js";

export const PERMISSION_MODULES = [
  "dashboard",
  "housing",
  "housekeeping",
  "profiles",
  "accommodation",
  "reservations",
  "hosting_requests",
  "guest_hosting",
  "maintenance",
  "reports",
  "users",
  "settings",
  "activity_log",
  "properties",
  "documents",
  "evaluations",
  "portal_content",
  "activities",
  "smart_locks",
  "whatsapp",
  "inventory",
  "workers",
  "hr_sync",
  "portal_notifications",
  "gate",
  "front_office",
  "suppliers",
  "procurement",
  "memberships",
  "sports",
  "restaurant",
  "hr",
  "accounting",
] as const;

export const PERMISSION_ACTIONS = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "checkin",
  "checkout",
  "approve",
  "transfer",
  "reset_password",
  "manage_permissions",
  "view_sensitive",
  "unlock",
  "override_single_occupancy",
  "override_vacation",
  "approve_policy_exception",
  "view_maintenance",
  "view_housekeeping",
  "assign",
  "manage_policies",
  "manage_organization",
  "manage_room_types",
  "manage_security",
  "manage_email",
  "config",
  "close_day",
  "receive",
  "settle",
  "post",
  "reverse",
  "manage_accounts",
  "close_period",
  "reopen_period",
  "repost",
  "view_salary",
  "run_payroll",
  "approve_payroll",
  "pay_payroll",
  "issue",
  "record_invoice",
  "pay",
  "void_invoice",
  "complimentary",
  "void_item",
  "void_check",
  "manage_menu",
  "post_charge",
  "collect",
  "discount",
  "refund",
  "void_charge",
  "close_folio",
  "manage_rates",
  "cancel",
  "manage_tiers",
  "adjust",
  "issue_key",
  "revoke_key",
] as const;

export type PermissionModule = (typeof PERMISSION_MODULES)[number];
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const MODULE_ACTIONS: Record<PermissionModule, PermissionAction[]> = {
  dashboard: ["view"],
  front_office: [
    "view",
    "edit",
    "post_charge",
    "collect",
    "discount",
    "refund",
    "void_charge",
    "close_folio",
    "manage_rates",
    "close_day",
    "export",
  ],
  suppliers: ["view", "create", "edit", "delete", "export"],
  procurement: [
    "view",
    "create",
    "edit",
    "approve",
    "issue",
    "receive",
    "record_invoice",
    "pay",
    "void_invoice",
    "export",
  ],
  memberships: [
    "view",
    "create",
    "edit",
    "collect",
    "refund",
    "cancel",
    "manage_tiers",
    "delete",
    "export",
  ],
  sports: [
    "view",
    "create",
    "edit",
    "collect",
    "refund",
    "delete",
    "export",
    "assign",
  ],
  restaurant: [
    "view",
    "create",
    "edit",
    "settle",
    "complimentary",
    "void_item",
    "void_check",
    "manage_menu",
    "export",
  ],
  hr: [
    "view",
    "view_salary",
    "create",
    "edit",
    "delete",
    "approve",
    "run_payroll",
    "approve_payroll",
    "pay_payroll",
    "export",
  ],
  accounting: [
    "view",
    "create",
    "delete",
    "post",
    "reverse",
    "manage_accounts",
    "close_period",
    "reopen_period",
    "repost",
    "export",
  ],
  housing: ["view", "create", "edit", "delete", "export"],
  housekeeping: ["view", "create", "edit", "assign", "delete", "export"],
  profiles: [
    "view",
    "create",
    "edit",
    "delete",
    "export",
    "reset_password",
    "view_sensitive",
  ],
  accommodation: [
    "view",
    "create",
    "edit",
    "delete",
    "checkout",
    "transfer",
    "export",
    "override_single_occupancy",
    "override_vacation",
    "approve_policy_exception",
  ],
  reservations: [
    "view",
    "create",
    "edit",
    "checkin",
    "checkout",
    "delete",
    "export",
    "override_single_occupancy",
  ],
  hosting_requests: ["view", "create", "edit", "delete", "approve", "export"],
  guest_hosting: [
    "view",
    "create",
    "edit",
    "approve",
    "checkin",
    "checkout",
    "delete",
    "export",
  ],
  maintenance: [
    "view",
    "view_maintenance",
    "view_housekeeping",
    "create",
    "edit",
    "assign",
    "delete",
    "export",
  ],
  reports: ["view", "export", "create", "edit", "delete", "config"],
  users: [
    "view",
    "create",
    "edit",
    "delete",
    "export",
    "manage_permissions",
    "reset_password",
    "unlock",
  ],
  settings: [
    "view",
    "create",
    "edit",
    "export",
    "manage_policies",
    "manage_organization",
    "manage_room_types",
    "manage_security",
    "manage_email",
    "delete",
  ],
  activity_log: ["view", "export"],
  properties: ["view", "create", "edit", "delete"],
  documents: ["view", "create", "delete", "export"],
  evaluations: ["view", "create", "edit", "delete", "export"],
  portal_content: ["view", "create", "edit", "delete"],
  activities: ["view", "create", "edit", "delete", "export"],
  smart_locks: ["view", "create", "edit", "delete", "issue_key", "revoke_key"],
  whatsapp: ["view", "create", "edit", "export"],
  inventory: [
    "view",
    "create",
    "edit",
    "delete",
    "receive",
    "issue",
    "adjust",
    "transfer",
    "export",
  ],
  workers: ["view", "create", "edit", "delete"],
  hr_sync: ["view", "edit"],
  portal_notifications: ["view", "create", "delete"],
  gate: ["view", "create", "export"],
};

type AuthUser = {
  id: number;
  propertyId: number | null;
  propertyIds: number[];
  username: string;
  roles: string[];
  permissions: string[];
  deniedPermissions?: string[];
  // Per-permission property scope: "module.action" -> allowed property ids.
  // Absent/empty = unrestricted. Narrows access only; ignored for root.
  permissionScopes?: Record<string, number[]>;
  isSystemAdmin: boolean;
};

const SYSTEM_ROLES = new Set(["super_admin", "system_admin"]);

const permissionKey = (module: PermissionModule, action: PermissionAction) =>
  `${module}.${action}`;

const allModulePerms = (module: PermissionModule) =>
  (MODULE_ACTIONS[module] ?? []).map((action) => permissionKey(module, action));

// Role hierarchy: child roles inherit all permissions from parent roles
const ROLE_INHERITANCE: Record<string, string[]> = {
  super_admin: [],
  system_admin: [],
  admin: [],
  manager: ["receptionist"],
  hr_admin: [],
  portal_admin: [],
  security_staff: [],
  receptionist: [],
  maintenance_staff: [],
  housekeeping_staff: [],
};

function resolveInheritedRoles(roles: string[]): string[] {
  const resolved = new Set<string>();
  const visit = (role: string) => {
    if (resolved.has(role)) return;
    resolved.add(role);
    for (const parent of ROLE_INHERITANCE[role] ?? []) visit(parent);
  };
  for (const role of roles) visit(normalize(role));
  return [...resolved];
}

export const ROLE_DEFAULT_PERMISSIONS: Record<string, string[]> = {
  // A look-only account: every ordinary read the system has, and nothing that
  // writes, approves, deletes or exports. Salary and sensitive personal fields
  // are left out on purpose, the same way exports are: a hotel grants those
  // separately when it means to.
  read_only: PERMISSION_MODULES.flatMap((module) =>
    (MODULE_ACTIONS[module] ?? [])
      .filter(
        (action) =>
          action.startsWith("view") &&
          action !== "view_sensitive" &&
          action !== "view_salary",
      )
      .map((action) => `${module}.${action}`),
  ),
  super_admin: PERMISSION_MODULES.flatMap((module) => allModulePerms(module)),
  system_admin: PERMISSION_MODULES.flatMap((module) => allModulePerms(module)),
  admin: [
    ...PERMISSION_MODULES.filter((module) => module !== "properties").flatMap(
      (module) => allModulePerms(module),
    ),
    "users.unlock",
  ],
  manager: [
    // Dashboard
    "dashboard.view",
    // Housing
    ...allModulePerms("housing"),
    // Housekeeping
    ...allModulePerms("housekeeping"),
    // Profiles
    ...allModulePerms("profiles"),
    // Accommodation
    ...allModulePerms("accommodation"),
    // Reservations
    ...allModulePerms("reservations"),
    // Hosting Requests
    ...allModulePerms("hosting_requests"),
    // Guest Hosting
    ...allModulePerms("guest_hosting"),
    // Front Office (rates, folios, end of day)
    ...allModulePerms("front_office"),
    // Maintenance
    ...allModulePerms("maintenance"),
    // Reports
    ...allModulePerms("reports"),
    // Users
    "users.view",
    "users.edit",
    "users.export",
    "users.manage_permissions",
    "users.unlock",
    // Settings
    ...allModulePerms("settings"),
    // Activity Log
    ...allModulePerms("activity_log"),
    // Documents
    ...allModulePerms("documents"),
    // Evaluations
    ...allModulePerms("evaluations"),
    // Portal Content
    ...allModulePerms("portal_content"),
    // Activities
    ...allModulePerms("activities"),
    // Smart Locks
    ...allModulePerms("smart_locks"),
    // WhatsApp
    ...allModulePerms("whatsapp"),
    // Inventory
    ...allModulePerms("inventory"),
    // Workers
    ...allModulePerms("workers"),
    // HR Sync
    ...allModulePerms("hr_sync"),
    // Portal Notifications
    ...allModulePerms("portal_notifications"),
    // Gate Scanner
    ...allModulePerms("gate"),
    // Club, restaurant and back office
    ...allModulePerms("memberships"),
    ...allModulePerms("sports"),
    ...allModulePerms("restaurant"),
    ...allModulePerms("suppliers"),
    ...allModulePerms("procurement"),
    // HR and accounting: read and export only
    "hr.view",
    "hr.export",
    "accounting.view",
    "accounting.export",
  ],
  receptionist: [
    "dashboard.view",
    "front_office.view",
    "front_office.edit",
    "front_office.close_day",
    "housing.view",
    "housing.export",
    "housekeeping.view",
    "housekeeping.edit",
    "housekeeping.export",
    "profiles.view",
    "accommodation.view",
    "accommodation.create",
    "accommodation.edit",
    "accommodation.checkout",
    "accommodation.transfer",
    "accommodation.export",
    "reservations.view",
    "reservations.create",
    "reservations.edit",
    "reservations.checkin",
    "reservations.delete",
    "reservations.export",
    "hosting_requests.view",
    "hosting_requests.create",
    "hosting_requests.edit",
    "guest_hosting.view",
    "guest_hosting.create",
    "guest_hosting.edit",
    "guest_hosting.checkin",
    "guest_hosting.checkout",
    "guest_hosting.export",
    "maintenance.view",
    "maintenance.create",
    "maintenance.edit",
    "reports.view",
    "reports.export",
    "activity_log.view",
    "documents.view",
    "whatsapp.view",
    "whatsapp.create",
    "inventory.view",
    "inventory.export",
    "workers.view",
    "gate.view",
    "gate.create",
  ],
  maintenance_staff: [
    "dashboard.view",
    "housing.view",
    "maintenance.view",
    "maintenance.create",
    "maintenance.edit",
    "maintenance.delete",
    "maintenance.export",
    "inventory.view",
    "inventory.edit",
    "workers.view",
    "workers.edit",
    "profiles.view",
    "activity_log.view",
    "documents.view",
  ],
  housekeeping_staff: [
    "dashboard.view",
    "housing.view",
    "housekeeping.view",
    "housekeeping.edit",
    "housekeeping.export",
    "inventory.view",
    "inventory.edit",
    "workers.view",
    "activity_log.view",
    "documents.view",
  ],
  hr_admin: [
    "dashboard.view",
    ...allModulePerms("profiles"),
    ...allModulePerms("evaluations"),
    ...allModulePerms("activities"),
    ...allModulePerms("documents"),
    ...allModulePerms("hosting_requests"),
    ...allModulePerms("guest_hosting"),
    ...allModulePerms("hr_sync"),
    ...allModulePerms("hr"),
    ...allModulePerms("portal_notifications"),
    "whatsapp.view",
    "whatsapp.create",
    "whatsapp.export",
    "reports.view",
    "reports.export",
    "reports.create",
    "reports.edit",
    "reports.delete",
    "reports.config",
  ],
  portal_admin: [
    "dashboard.view",
    ...allModulePerms("portal_content"),
    ...allModulePerms("activities"),
    ...allModulePerms("evaluations"),
    ...allModulePerms("documents"),
    ...allModulePerms("portal_notifications"),
    "reports.view",
  ],
  security_staff: [
    "dashboard.view",
    "housing.view",
    "accommodation.view",
    ...allModulePerms("smart_locks"),
    ...allModulePerms("gate"),
    "activities.view",
  ],
  // Back-office jobs. Whoever prepares money does not also approve or release
  // it: the accountant writes and the controller posts, payroll is built by one
  // person and approved by another, and a cashier cannot give money back.
  accountant: [
    "dashboard.view",
    "accounting.view",
    "accounting.create",
    "accounting.delete",
    "accounting.repost",
    "accounting.export",
    "suppliers.view",
    "suppliers.export",
    "procurement.view",
    "procurement.record_invoice",
    "procurement.export",
    "inventory.view",
    "inventory.export",
    "front_office.view",
    "front_office.export",
    "reports.view",
    "reports.export",
  ],
  financial_controller: [
    "dashboard.view",
    "accounting.view",
    "accounting.post",
    "accounting.reverse",
    "accounting.manage_accounts",
    "accounting.close_period",
    "accounting.reopen_period",
    "accounting.export",
    "hr.view",
    "hr.view_salary",
    "hr.approve_payroll",
    "hr.export",
    "suppliers.view",
    "suppliers.export",
    "procurement.view",
    "procurement.approve",
    "procurement.pay",
    "procurement.void_invoice",
    "procurement.export",
    "inventory.view",
    "inventory.export",
    "front_office.view",
    "front_office.export",
    "restaurant.view",
    "restaurant.export",
    "memberships.view",
    "memberships.export",
    "sports.view",
    "sports.export",
    "activity_log.view",
    "activity_log.export",
    "reports.view",
    "reports.export",
  ],
  payroll_officer: [
    "dashboard.view",
    "hr.view",
    "hr.view_salary",
    "hr.create",
    "hr.edit",
    "hr.run_payroll",
    "hr.export",
  ],
  purchasing_officer: [
    "dashboard.view",
    "suppliers.view",
    "suppliers.create",
    "suppliers.edit",
    "suppliers.export",
    "procurement.view",
    "procurement.create",
    "procurement.edit",
    "procurement.issue",
    "procurement.export",
    "inventory.view",
  ],
  storekeeper: [
    "dashboard.view",
    "inventory.view",
    "inventory.create",
    "inventory.edit",
    "inventory.receive",
    "inventory.issue",
    "inventory.transfer",
    "inventory.export",
    "procurement.view",
    "procurement.create",
    "procurement.edit",
    "procurement.receive",
  ],
  restaurant_cashier: [
    "dashboard.view",
    "restaurant.view",
    "restaurant.create",
    "restaurant.edit",
    "restaurant.settle",
  ],
  restaurant_manager: [
    "dashboard.view",
    ...allModulePerms("restaurant"),
    "inventory.view",
    "procurement.view",
    "procurement.create",
    "procurement.edit",
    "reports.view",
  ],
  front_office_cashier: [
    "dashboard.view",
    "front_office.view",
    "front_office.edit",
    "front_office.post_charge",
    "front_office.collect",
    "front_office.close_folio",
    "front_office.export",
    "reservations.view",
  ],
  night_auditor: [
    "dashboard.view",
    "front_office.view",
    "front_office.post_charge",
    "front_office.close_day",
    "front_office.export",
    "restaurant.view",
    "accounting.view",
    "reservations.view",
    "reports.view",
    "reports.export",
  ],
  club_desk: [
    "dashboard.view",
    "memberships.view",
    "memberships.create",
    "memberships.edit",
    "memberships.collect",
    "sports.view",
    "sports.create",
    "sports.edit",
    "sports.collect",
    "sports.assign",
  ],
};

function normalize(value: unknown): string {
  let val = String(value ?? "")
    .trim()
    .toLowerCase();
  // Legacy aliases: employees -> profiles
  if (val.startsWith("employees."))
    val = val.replace("employees.", "profiles.");
  if (val.startsWith("employees:"))
    val = val.replace("employees:", "profiles:");
  if (val.startsWith("communications."))
    val = val.replace("communications.", "whatsapp.");
  if (val.startsWith("communications:"))
    val = val.replace("communications:", "whatsapp:");
  if (val.startsWith("surveys.")) val = val.replace("surveys.", "evaluations.");
  if (val.startsWith("surveys:")) val = val.replace("surveys:", "evaluations:");
  if (val.endsWith(".bulk_export"))
    val = val.replace(".bulk_export", ".export");
  if (val.endsWith(":bulk_export"))
    val = val.replace(":bulk_export", ":export");
  if (val.endsWith(".bulk_delete"))
    val = val.replace(".bulk_delete", ".delete");
  if (val.endsWith(":bulk_delete"))
    val = val.replace(":bulk_delete", ":delete");
  if (val.endsWith(".archive")) val = val.replace(".archive", ".checkout");
  if (val.endsWith(":archive")) val = val.replace(":archive", ":checkout");
  return val;
}

function normalizeRoles(roles: unknown): string[] {
  if (Array.isArray(roles)) return roles.map(normalize).filter(Boolean);
  if (typeof roles === "string")
    return roles.split(",").map(normalize).filter(Boolean);
  return [];
}

function isSystemRole(role: unknown): boolean {
  return SYSTEM_ROLES.has(normalize(role));
}

function normalizePermissions(permissions: unknown): string[] {
  const list = Array.isArray(permissions)
    ? permissions
    : typeof permissions === "string"
      ? permissions.split(",")
      : [];
  return [...new Set(list.map(normalize).filter(Boolean))];
}

// Normalize a stored permission-scope map: keys normalized like permission
// keys, values coerced to a deduped list of positive integer property ids.
// Empty lists are dropped so "scoped" always means "restricted to ≥1 prop".
function normalizeScopes(raw: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const norm = normalize(key);
    if (!norm || !Array.isArray(value)) continue;
    const ids = [
      ...new Set(
        value.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0),
      ),
    ];
    if (ids.length > 0) out[norm] = ids;
  }
  return out;
}

// The scope attached to a permission, checking both dot and colon spellings.
function scopeFor(
  scopes: Record<string, number[]> | undefined,
  module: PermissionModule,
  action: PermissionAction,
): number[] | undefined {
  if (!scopes) return undefined;
  const dot = `${module}.${action}`.toLowerCase();
  const colon = `${module}:${action}`.toLowerCase();
  return scopes[dot] ?? scopes[colon];
}

// True when the permission may be exercised in the given property. A permission
// with no scope entry is unrestricted. Super/system admins are never scoped.
export function scopeAllowsProperty(
  user: AuthUser,
  module: PermissionModule,
  action: PermissionAction,
  propertyId: number,
): boolean {
  if (user.isSystemAdmin) return true;
  const scope = scopeFor(user.permissionScopes, module, action);
  if (!scope || scope.length === 0) return true;
  // A scoped permission used without a resolvable property can't be verified,
  // so it is denied — the whole point of a scope is to restrict to a property.
  if (!propertyId || propertyId <= 0) return false;
  return scope.includes(propertyId);
}

function permissionKeys(
  module: PermissionModule,
  action: PermissionAction,
): string[] {
  return [
    `${module}.${action}`.toLowerCase(),
    `${module}:${action}`.toLowerCase(),
  ];
}

export function normalizePermission(value: unknown): string {
  return normalize(value);
}

export function effectivePermissions(user: AuthUser): Set<string> {
  // 1. Super admin / system admin: always full access. A stored permission list on these
  //    roles is ignored — it could not restrict them anyway (they can always grant themselves
  //    via users.manage_permissions), and stale lists hid modules added after they were saved.
  if (
    user.isSystemAdmin ||
    user.roles.includes("super_admin") ||
    user.roles.includes("system_admin")
  ) {
    return new Set(["*"]);
  }

  // 2. Fine-grained permissions come from the user's explicit list. The `admin`
  //    role is the one elevated, non-super role: it is granted every module
  //    except the super-only `properties` module (which /api/properties also
  //    gates separately), on top of any explicit permissions. Every other role
  //    is purely organizational — its holders act only through their own list.
  const permissions = new Set<string>();
  const add = (permission: string) => {
    if (permission === "none") return;
    const norm = normalize(permission);
    if (!norm) return;
    permissions.add(norm);
    if (norm.includes(".")) permissions.add(norm.replace(".", ":"));
    if (norm.includes(":")) permissions.add(norm.replace(":", "."));
  };

  if (user.roles?.some((r) => normalize(r) === "admin")) {
    for (const p of ROLE_DEFAULT_PERMISSIONS.admin) add(p);
  }
  if (Array.isArray(user.permissions)) {
    for (const permission of user.permissions) add(permission);
  }

  // 3. Explicit deny wins: remove any denied permission (and its dot/colon
  //    variants) even when a role or the stored list granted it. Super/system
  //    admins returned early above, so a root account can never be denied.
  if (Array.isArray(user.deniedPermissions)) {
    for (const permission of user.deniedPermissions) {
      const norm = normalize(permission);
      if (!norm || norm === "none") continue;
      permissions.delete(norm);
      permissions.delete(norm.replace(".", ":"));
      permissions.delete(norm.replace(":", "."));
    }
  }

  return permissions;
}

export function hasPermission(
  user: AuthUser,
  module: PermissionModule,
  action: PermissionAction,
): boolean {
  const permissions = effectivePermissions(user);
  if (permissions.has("*")) return true;
  return permissionKeys(module, action).some((key) => permissions.has(key));
}

// Every property id the request names. The query, the body and a
// `:propertyId` URL path param are all checked: handlers read any of them
// (getTenantId falls back from one to the other), so checking only the first
// one present let `?propertyId=0` with a body propertyId of another hotel
// through. (`/properties/:id` names its property as `:id`; those handlers
// call assertPropertyAccess themselves.)
function requestedPropertyIds(req: Request): number[] {
  const candidates: unknown[] = [
    req.query?.propertyId,
    (req.params as Record<string, unknown> | undefined)?.propertyId,
  ];
  if (req.body && typeof req.body === "object") {
    candidates.push((req.body as any).propertyId);
  }
  const ids: number[] = [];
  for (const raw of candidates.flat()) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) ids.push(parsed);
  }
  return ids;
}

import { getRedisConnection } from "@workspace/queue";

// ─── Fast In-Memory L1 + Redis L2 User & Permissions Cache ──────────────────
interface CachedUserData {
  id: number;
  username: string;
  status: string;
  roles: string[];
  permissions: string[];
  deniedPermissions: string[];
  permissionScopes: Record<string, number[]>;
  propertyId: number | null;
  propertyIds: number[];
  isSystemAdmin: boolean;
  cachedAt: number;
}

// "v2": the keys changed when permissions were split per button, and a list
// cached before that would lock people out of what they already had.
const userMemoryCache = new Map<number, CachedUserData>();
const USER_CACHE_TTL_MS = 60_000; // 60s in-memory TTL

export function invalidateAuthUserCache(userId?: number | number[]): void {
  if (typeof userId === "number") {
    userMemoryCache.delete(userId);
    try {
      const redis = getRedisConnection();
      if (redis) redis.del(`auth:user:v2:${userId}`).catch(() => {});
    } catch {}
  } else if (Array.isArray(userId)) {
    for (const id of userId) {
      userMemoryCache.delete(id);
      try {
        const redis = getRedisConnection();
        if (redis) redis.del(`auth:user:v2:${id}`).catch(() => {});
      } catch {}
    }
  } else {
    userMemoryCache.clear();
  }
}

export async function loadAuthUser(
  req: Request,
  res: Response,
): Promise<AuthUser | null> {
  const existing = (req as any).authUser as AuthUser | undefined;
  if (existing) return existing;

  const session = req.session as any;
  const userId = Number(session?.userId);
  if (!userId) {
    res.status(401).json({ error: "Not authenticated" });
    return null;
  }
  // The property requires two-step verification for this user's role and
  // it is not set up yet: nothing works until it is (the 2FA endpoints and
  // /auth/me use the session directly, so they stay reachable).
  if (session?.mfaSetupRequired) {
    res.status(403).json({
      error:
        "لازم تفعّل التحقق بخطوتين الأول / Two-step verification must be set up first",
      code: "TWO_FACTOR_SETUP_REQUIRED",
    });
    return null;
  }

  const now = Date.now();
  let cached = userMemoryCache.get(userId);
  if (cached && now - cached.cachedAt > USER_CACHE_TTL_MS) {
    userMemoryCache.delete(userId);
    cached = undefined;
  }

  // Try Redis L2 if L1 missed
  if (!cached) {
    try {
      const redis = getRedisConnection();
      if (redis) {
        const raw = await redis.get(`auth:user:v2:${userId}`);
        if (raw) {
          cached = JSON.parse(raw);
          if (cached) userMemoryCache.set(userId, cached);
        }
      }
    } catch {}
  }

  // Load from database if cache miss
  if (!cached) {
    const [userRow] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);

    if (!userRow) {
      req.session.destroy(() => {});
      res.status(401).json({ error: "User not found" });
      return null;
    }

    const roles = normalizeRoles((userRow as any).roles);
    const propertyIds =
      Array.isArray((userRow as any).propertyIds) &&
      (userRow as any).propertyIds.length > 0
        ? (userRow as any).propertyIds.map(Number).filter(Boolean)
        : (userRow as any).propertyId
          ? [Number((userRow as any).propertyId)]
          : [];
    const isSystemAdmin = roles.some(isSystemRole);

    cached = {
      id: Number(userRow.id),
      username: String(userRow.username),
      status: normalize((userRow as any).status),
      roles,
      permissions: normalizePermissions((userRow as any).permissions),
      deniedPermissions: normalizePermissions(
        (userRow as any).deniedPermissions,
      ),
      permissionScopes: normalizeScopes((userRow as any).permissionScopes),
      propertyId: (userRow as any).propertyId
        ? Number((userRow as any).propertyId)
        : null,
      propertyIds,
      isSystemAdmin,
      cachedAt: now,
    };

    userMemoryCache.set(userId, cached);
    try {
      const redis = getRedisConnection();
      if (redis) {
        redis
          .setex(`auth:user:v2:${userId}`, 300, JSON.stringify(cached))
          .catch(() => {});
      }
    } catch {}
  }

  if (cached.status === "inactive" || cached.status === "locked") {
    userMemoryCache.delete(userId);
    req.session.destroy(() => {});
    res.status(403).json({ error: "Account disabled or locked" });
    return null;
  }

  const roles = cached.roles;
  const propertyIds = cached.propertyIds;
  const isSystemAdmin = cached.isSystemAdmin;

  const currentSessionPropertyId = Number(session?.propertyId);
  if (
    !isSystemAdmin &&
    currentSessionPropertyId &&
    !propertyIds.includes(currentSessionPropertyId)
  ) {
    session.propertyId = propertyIds[0] ?? null;
  }

  if (!session.propertyId && propertyIds[0]) {
    session.propertyId = propertyIds[0];
  }

  if (
    !isSystemAdmin &&
    requestedPropertyIds(req).some((pid) => !propertyIds.includes(pid))
  ) {
    res.status(403).json({ error: "Access denied to this property" });
    return null;
  }

  session.isSystemAdmin = isSystemAdmin;
  session.username = cached.username;
  session.userRole = roles[0] ?? null;

  const authUser: AuthUser = {
    id: cached.id,
    propertyId: cached.propertyId,
    propertyIds,
    username: cached.username,
    roles,
    permissions: cached.permissions,
    deniedPermissions: cached.deniedPermissions ?? [],
    permissionScopes: cached.permissionScopes ?? {},
    isSystemAdmin,
  };

  (req as any).authUser = authUser;
  return authUser;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await loadAuthUser(req, res);
    if (!user) return;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * For one route that serves several buttons: which of them was pressed is only
 * known from the body. Call it after requirePermission or requireAnyPermission,
 * which load the user. Answers whether this person may do it in this property.
 */
export function mayHere(
  req: Request,
  module: PermissionModule,
  action: PermissionAction,
): boolean {
  const user = (req as any).authUser as AuthUser | undefined;
  return (
    !!user &&
    hasPermission(user, module, action) &&
    scopeAllowsProperty(user, module, action, getTenantId(req))
  );
}

/** The 403 every refused button answers with. */
export function denyPermission(
  res: Response,
  module: PermissionModule,
  action: PermissionAction,
): void {
  res.status(403).json({
    success: false,
    error: `Permission denied: ${module}.${action}`,
    message: `Permission denied: ${module}.${action}`,
    errorAr: `ليس لديك صلاحية ${module}.${action}`,
    messageAr: `ليس لديك صلاحية ${module}.${action}`,
    code: "PERMISSION_DENIED",
  });
}

export function requirePermission(
  module: PermissionModule,
  action: PermissionAction,
): RequestHandler {
  return async (req, res, next) => {
    try {
      const user = await loadAuthUser(req, res);
      if (!user) return;

      if (!hasPermission(user, module, action)) {
        // The screen speaks Arabic; a refusal that only reads in English leaves
        // the person looking at a sentence they cannot act on.
        denyPermission(res, module, action);
        return;
      }

      // Per-property scope: if this permission is restricted to specific
      // properties, the request's target property must be one of them.
      if (!scopeAllowsProperty(user, module, action, getTenantId(req))) {
        res.status(403).json({
          error: `ليس لديك صلاحية ${module}.${action} في هذا الفندق`,
          errorEn: `You do not have ${module}.${action} in this property`,
          code: "PERMISSION_OUT_OF_SCOPE",
        });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAnyPermission(
  ...checks: [PermissionModule, PermissionAction][]
): RequestHandler {
  return async (req, res, next) => {
    try {
      const user = await loadAuthUser(req, res);
      if (!user) return;

      // Access is granted only by a permission the user both holds AND may
      // exercise in this request's property (scope-aware). A permission scoped
      // to another property does not satisfy the check here.
      const propertyId = getTenantId(req);
      const allowed = checks.some(
        ([module, action]) =>
          hasPermission(user, module, action) &&
          scopeAllowsProperty(user, module, action, propertyId),
      );

      if (!allowed) {
        res.status(403).json({
          error: `Permission denied. Requires one of: ${checks
            .map(([m, a]) => `${m}.${a}`)
            .join(", ")}`,
        });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireSuperAdmin(): RequestHandler {
  return async (req, res, next) => {
    try {
      const user = await loadAuthUser(req, res);
      if (!user) return;

      const isSuper =
        Boolean(user.isSystemAdmin) ||
        user.roles.some((r) =>
          ["super_admin", "system_admin"].includes(String(r).toLowerCase()),
        );

      if (!isSuper) {
        res.status(403).json({
          error:
            "This operation is strictly restricted to System Super Admin only",
          code: "SUPER_ADMIN_REQUIRED",
        });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
