import { badInput } from "../utils/error-response.js";
import { revokeUserSessions } from "../lib/session-revoke.js";
import { canActOnUser, isRootUser, userListScope } from "../lib/user-access.js";
import { Router, type Request } from "express";
import {
  db,
  pool,
  usersTable,
  userSignaturesTable,
  userMfaTable,
  passwordHistoryTable,
  familyVisitApprovalStepsTable,
  familyVisitRequestsTable,
  activityLogsTable,
  propertiesTable,
  roleTemplatesTable,
} from "@workspace/db";
import { eq, and, sql, or, not, ilike, inArray, desc } from "drizzle-orm";
import bcrypt from "bcryptjs";
import {
  CreateUserBody,
  UpdateUserBody,
  UpdateUserParams,
  DeleteUserParams,
} from "@workspace/api-zod";
import { toCsv, type CsvColumn } from "../lib/csv.js";
import { logActivity } from "../lib/activity-logger.js";
import {
  requireAuth,
  requirePermission,
  hasPermission,
  loadAuthUser,
  effectivePermissions,
  normalizePermission,
  invalidateAuthUserCache,
} from "../middlewares/permissions.js";
import { BCRYPT_ROUNDS } from "../lib/security-constants.js";
import {
  getPasswordPolicy,
  validatePassword,
  recordPasswordHistory,
} from "../lib/password-policy.js";
import { validate } from "../middlewares/validate.js";
import {
  CommonListQuery,
  IdParams,
  UsersBulkBody,
  LastPropertyBody,
} from "../validation/schemas.js";
import { logger } from "../lib/logger.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

// ℹ️  Schema column 'property_ids' is managed via migration (scripts/db/add-missing-indexes.sql)
//    Do NOT run DDL here — it was removed to prevent startup delays and silent failures.

/** Returns true if the roles array contains a system-admin role */
function isSystemAdminRoles(roles: string[]): boolean {
  return roles.some((role) =>
    ["super_admin", "system_admin", "admin"].includes(
      String(role).trim().toLowerCase(),
    ),
  );
}

/**
 * Validates that an actor (the user performing create or update) is not attempting
 * privilege escalation.
 * If actor is super_admin or system_admin, they can grant any permission and property.
 * If actor is NOT super_admin/system_admin:
 * 1. Actor cannot assign super_admin or system_admin role.
 * 2. Actor cannot assign propertyIds that actor does not have access to.
 * 3. Actor cannot assign any permission that actor does not possess in their effective permissions.
 */
function validateNoPrivilegeEscalation(
  actor: any,
  targetRoles?: string[],
  targetPropertyIds?: number[],
  targetPermissions?: string[],
): { valid: boolean; error?: string; errorEn?: string } {
  if (!actor)
    return {
      valid: false,
      error: "المستخدم غير مصرح",
      errorEn: "Unauthenticated",
    };

  const isActorRoot =
    actor.isSystemAdmin ||
    (actor.roles ?? []).some((r: string) =>
      ["super_admin", "system_admin"].includes(String(r).trim().toLowerCase()),
    );

  // If actor is super_admin or system_admin, they possess unrestricted root authority
  if (isActorRoot) {
    return { valid: true };
  }

  // 1. Role Escalation Check
  if (targetRoles && Array.isArray(targetRoles)) {
    const attemptsSystemRole = targetRoles.some((r) =>
      ["super_admin", "system_admin"].includes(String(r).trim().toLowerCase()),
    );
    if (attemptsSystemRole) {
      return {
        valid: false,
        error:
          "لا يمكنك منح دور مدير نظام عام أو تقني لعدم امتلاكك صلاحية الـ Super Admin",
        errorEn: "You cannot grant Super Admin or System Admin roles",
      };
    }
  }

  // 2. Property Escalation Check
  if (
    targetPropertyIds &&
    Array.isArray(targetPropertyIds) &&
    targetPropertyIds.length > 0
  ) {
    const actorProps = new Set(
      Array.isArray(actor.propertyIds)
        ? actor.propertyIds.map(Number)
        : actor.propertyId
          ? [Number(actor.propertyId)]
          : [],
    );
    const hasGlobalProps = hasPermission(actor, "properties", "view");
    if (!hasGlobalProps) {
      const unauthorizedProps = targetPropertyIds.filter(
        (pid) => !actorProps.has(Number(pid)),
      );
      if (unauthorizedProps.length > 0) {
        return {
          valid: false,
          error: "لا يمكنك تعيين مستخدم لفندق ليس لديك صلاحية وصول عليه",
          errorEn: "You cannot assign user to properties you cannot access",
        };
      }
    }
  }

  // 3. Permission Escalation Check
  if (
    targetPermissions &&
    Array.isArray(targetPermissions) &&
    targetPermissions.length > 0
  ) {
    const actorEffective = effectivePermissions(actor);
    if (actorEffective.has("*")) {
      return { valid: true };
    }

    const unownedPerms: string[] = [];
    for (const rawPerm of targetPermissions) {
      if (rawPerm === "none") continue;
      const norm = normalizePermission(rawPerm);
      if (!norm) continue;

      const hasDirect = actorEffective.has(norm);
      const hasDot = norm.includes(":")
        ? actorEffective.has(norm.replace(":", "."))
        : false;
      const hasColon = norm.includes(".")
        ? actorEffective.has(norm.replace(".", ":"))
        : false;

      if (!hasDirect && !hasDot && !hasColon) {
        unownedPerms.push(rawPerm);
      }
    }

    if (unownedPerms.length > 0) {
      return {
        valid: false,
        error: `لا يمكنك منح صلاحيات لا تمتلكها شخصياً في حسابك: (${unownedPerms.slice(0, 3).join(", ")}${unownedPerms.length > 3 ? "..." : ""})`,
        errorEn: `You cannot grant permissions you do not possess: (${unownedPerms.slice(0, 3).join(", ")})`,
      };
    }
  }

  return { valid: true };
}

/** Standardizes user status to uppercase enum: 'ACTIVE' | 'INACTIVE' | 'LOCKED' */
function normalizeUserStatus(
  rawStatus: any,
  lockedUntil: any,
): "ACTIVE" | "INACTIVE" | "LOCKED" {
  if (lockedUntil && new Date(lockedUntil) > new Date()) return "LOCKED";
  const upper = rawStatus ? String(rawStatus).trim().toUpperCase() : "ACTIVE";
  if (upper === "LOCKED") return "LOCKED";
  if (upper === "INACTIVE") return "INACTIVE";
  return "ACTIVE";
}

function requireUserUpdatePermission(req: any, res: any, next: any): void {
  const guards: any[] = [];
  if (
    Object.prototype.hasOwnProperty.call(req.body ?? {}, "permissions") ||
    Object.prototype.hasOwnProperty.call(req.body ?? {}, "deniedPermissions") ||
    Object.prototype.hasOwnProperty.call(req.body ?? {}, "permissionScopes") ||
    Object.prototype.hasOwnProperty.call(req.body ?? {}, "roles")
  ) {
    guards.push(requirePermission("users", "manage_permissions"));
  }
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "password")) {
    guards.push(requirePermission("users", "reset_password"));
  }
  if (guards.length === 0) {
    guards.push(requirePermission("users", "edit"));
  }

  let index = 0;
  const run = (err?: any) => {
    if (err) return next(err);
    const guard = guards[index++];
    if (!guard) return next();
    return guard(req, res, run);
  };
  run();
}

/**
 * The scope and filters behind both the users list and the users file.
 *
 * One place, because a file that scopes differently from the list is a leak
 * wearing a download button: whoever sees six users must get six rows, and a
 * hotel they cannot open must never turn up in the sheet.
 */
function userListWhere(req: Request) {
  const authUser = (req as any).authUser;
  const isSystemAdmin =
    (req.session as any)?.isSystemAdmin || Boolean(authUser?.isSystemAdmin);
  const sessionPropertyId =
    (req.session as any)?.propertyId || authUser?.propertyId;
  const hasGlobalPropertiesView = Boolean(
    authUser && hasPermission(authUser, "properties", "view"),
  );
  const requestedPid = req.query.propertyId
    ? Number(req.query.propertyId)
    : null;

  const search = req.query.search as string | undefined;
  const role = req.query.role as string | undefined;
  const status = req.query.status as string | undefined;

  const filters = [];
  if (!isSystemAdmin) {
    // Same scope the write paths use (canActOnUser): the actor's own
    // properties, never every hotel just because they hold properties.view.
    const scope = userListScope(authUser, {
      requestedPropertyId: requestedPid,
      sessionPropertyId,
      hasGlobalPropertiesView,
    });
    if (!scope.all) {
      filters.push(
        scope.ids.length === 0
          ? sql`false`
          : or(
              inArray(usersTable.propertyId, scope.ids),
              // A JS array inside sql`` expands to a list of parameters, not one
              // array parameter, so build the array literal explicitly.
              sql`coalesce(${usersTable.propertyIds}, '{}'::int[]) && ARRAY[${sql.join(
                scope.ids.map((id) => sql`${id}`),
                sql`, `,
              )}]::int[]`,
            )!,
      );
    }
    filters.push(
      not(
        or(
          sql`'super_admin' = ANY(${usersTable.roles})`,
          sql`'system_admin' = ANY(${usersTable.roles})`,
          sql`'SYSTEM_ADMIN' = ANY(${usersTable.roles})`,
        )!,
      ),
    );
  } else if (requestedPid) {
    filters.push(eq(usersTable.propertyId, requestedPid));
  }

  if (search) {
    const q = `%${search}%`;
    filters.push(
      or(
        ilike(usersTable.username, q),
        ilike(usersTable.email, q),
        ilike(usersTable.phone, q),
      ),
    );
  }

  if (role && role !== "all") {
    filters.push(sql`${role} = ANY(${usersTable.roles})`);
  }

  if (status && status !== "all") {
    const normStatus = String(status).toUpperCase();
    if (normStatus === "LOCKED") {
      filters.push(
        or(
          sql`${usersTable.lockedUntil} > NOW()`,
          sql`UPPER(${usersTable.status}) = 'LOCKED'`,
        ),
      );
    } else if (normStatus === "ACTIVE") {
      filters.push(
        and(
          or(
            sql`UPPER(${usersTable.status}) = 'ACTIVE'`,
            sql`${usersTable.status} IS NULL`,
          ),
          or(
            sql`${usersTable.lockedUntil} IS NULL`,
            sql`${usersTable.lockedUntil} <= NOW()`,
          ),
        ),
      );
    } else {
      filters.push(sql`UPPER(${usersTable.status}) = ${normStatus}`);
    }
  }

  return filters.length > 0 ? and(...filters) : undefined;
}

/** The role keys people hold, in the words the users screen uses for them. */
const ROLE_TO_AR: Record<string, string> = {
  super_admin: "مدير النظام",
  system_admin: "مدير النظام",
  admin: "ادمن",
  manager: "مدير",
  receptionist: "استقبال",
  maintenance_staff: "صيانة",
  housekeeping_staff: "نظافة",
};

const USER_STATUS_TO_AR: Record<string, string> = {
  ACTIVE: "نشط",
  INACTIVE: "موقوف",
  LOCKED: "مقفل",
};

// 0. ملف المستخدمين: من هم، وما يسمح لهم به، وأين، وآخر دخول.
//    Before /users/:id, so "export.csv" is never read as an id.
router.get(
  "/users/export.csv",
  requirePermission("users", "export"),
  async (req, res, next): Promise<void> => {
    try {
      const whereClause = userListWhere(req);

      const rows = await db
        .select({
          username: usersTable.username,
          jobTitle: usersTable.jobTitle,
          department: usersTable.department,
          email: usersTable.email,
          phone: usersTable.phone,
          nationalId: usersTable.nationalId,
          roles: usersTable.roles,
          status: usersTable.status,
          lockedUntil: usersTable.lockedUntil,
          lastLoginAt: usersTable.lastLoginAt,
          createdAt: usersTable.createdAt,
          propertyId: usersTable.propertyId,
          propertyIds: usersTable.propertyIds,
          roleTemplateId: usersTable.roleTemplateId,
        })
        .from(usersTable)
        .where(whereClause)
        .orderBy(usersTable.username);

      const [properties, templates] = await Promise.all([
        db
          .select({ id: propertiesTable.id, name: propertiesTable.name })
          .from(propertiesTable),
        db
          .select({
            id: roleTemplatesTable.id,
            nameAr: roleTemplatesTable.nameAr,
          })
          .from(roleTemplatesTable),
      ]);
      const propertyName = new Map<number, string>(
        properties.map((p): [number, string] => [p.id, p.name]),
      );
      const templateName = new Map<number, string>(
        templates.map((t): [number, string] => [t.id, t.nameAr]),
      );

      const columns: CsvColumn<(typeof rows)[number]>[] = [
        {
          key: "username",
          headerAr: "اسم المستخدم",
          headerEn: "Username",
          value: (r) => r.username,
        },
        {
          key: "jobTitle",
          headerAr: "الوظيفة",
          headerEn: "Job title",
          value: (r) => r.jobTitle ?? "",
        },
        {
          key: "department",
          headerAr: "القسم",
          headerEn: "Department",
          value: (r) => r.department ?? "",
        },
        {
          key: "email",
          headerAr: "البريد الإلكتروني",
          headerEn: "Email",
          value: (r) => r.email ?? "",
        },
        {
          key: "phone",
          headerAr: "الهاتف",
          headerEn: "Phone",
          value: (r) => r.phone ?? "",
        },
        {
          key: "nationalId",
          headerAr: "الرقم القومي",
          headerEn: "National ID",
          value: (r) => r.nationalId ?? "",
        },
        {
          key: "roles",
          headerAr: "الأدوار",
          headerEn: "Roles",
          value: (r) =>
            (r.roles ?? [])
              .map((role: string) => ROLE_TO_AR[role] ?? role)
              .join(" / "),
        },
        {
          key: "roleTemplate",
          headerAr: "قالب الدور",
          headerEn: "Role template",
          value: (r) =>
            r.roleTemplateId
              ? (templateName.get(r.roleTemplateId) ?? String(r.roleTemplateId))
              : "",
        },
        {
          key: "properties",
          headerAr: "الفنادق",
          headerEn: "Properties",
          value: (r) => {
            const ids = [
              ...(r.propertyId ? [r.propertyId] : []),
              ...(r.propertyIds ?? []).filter((id) => id !== r.propertyId),
            ];
            return ids
              .map((id) => propertyName.get(id) ?? String(id))
              .join(" / ");
          },
        },
        {
          key: "status",
          headerAr: "الحالة",
          headerEn: "Status",
          value: (r) =>
            USER_STATUS_TO_AR[normalizeUserStatus(r.status, r.lockedUntil)] ??
            normalizeUserStatus(r.status, r.lockedUntil),
        },
        {
          key: "lastLoginAt",
          headerAr: "آخر دخول",
          headerEn: "Last sign-in",
          value: (r) =>
            r.lastLoginAt
              ? new Date(r.lastLoginAt).toISOString().slice(0, 10)
              : "",
        },
        {
          key: "createdAt",
          headerAr: "تاريخ الإنشاء",
          headerEn: "Created",
          value: (r) =>
            r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : "",
        },
      ];

      const body = toCsv(rows, columns);

      res
        .type("text/csv; charset=utf-8")
        .attachment(`users-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

// 1. جلب المستخدمين مع دعم كامل للمصفوفة و Server-side Pagination
router.get(
  "/users",
  requirePermission("users", "view"),
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    const whereClause = userListWhere(req);

    // Server-side pagination params
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(
      100,
      Math.max(1, parseInt(req.query.limit as string) || 50),
    );
    const offset = (page - 1) * limit;

    // Get total count for pagination
    const [countResult] = await db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(usersTable)
      .where(whereClause);

    const totalRows = countResult?.count ?? 0;

    const summaryRows = await db
      .select({
        roles: usersTable.roles,
        permissions: usersTable.permissions,
        roleTemplateId: usersTable.roleTemplateId,
        status: usersTable.status,
        locked_until: usersTable.lockedUntil,
        job_title: usersTable.jobTitle,
        has_signature: userSignaturesTable.id,
      })
      .from(usersTable)
      .leftJoin(
        userSignaturesTable,
        eq(usersTable.id, userSignaturesTable.userId),
      )
      .where(whereClause);

    const summary = summaryRows.reduce(
      (acc, u: any) => {
        const status = normalizeUserStatus(u.status, u.locked_until);
        const roles = u.roles ?? [];
        const permissions = u.permissions ?? [];

        acc.total += 1;
        if (status === "ACTIVE") acc.active += 1;
        if (status === "LOCKED") acc.locked += 1;
        if (status === "INACTIVE") acc.inactive += 1;
        if (u.job_title) acc.workflowUsers += 1;
        if (u.job_title && u.has_signature) acc.signedWorkflowUsers += 1;
        if (permissions.length > 0) {
          acc.customPermissionUsers += 1;
          acc.customPermissionTotal += permissions.length;
        }
        if (
          roles.some((r: string) => String(r).toLowerCase() === "super_admin")
        )
          acc.superAdmin += 1;
        if (roles.some((r: string) => String(r).toLowerCase() === "admin"))
          acc.admin += 1;
        if (roles.some((r: string) => String(r).toLowerCase() === "manager"))
          acc.manager += 1;
        if (
          roles.some((r: string) => String(r).toLowerCase() === "receptionist")
        )
          acc.receptionist += 1;
        if (
          roles.some(
            (r: string) => String(r).toLowerCase() === "maintenance_staff",
          )
        )
          acc.maintenance += 1;
        return acc;
      },
      {
        total: 0,
        superAdmin: 0,
        admin: 0,
        manager: 0,
        receptionist: 0,
        maintenance: 0,
        active: 0,
        locked: 0,
        inactive: 0,
        workflowUsers: 0,
        signedWorkflowUsers: 0,
        customPermissionUsers: 0,
        customPermissionTotal: 0,
      },
    );

    const result = await db
      .select({
        id: usersTable.id,
        property_id: usersTable.propertyId,
        property_ids: usersTable.propertyIds,
        username: usersTable.username,
        email: usersTable.email,
        phone: usersTable.phone,
        roles: usersTable.roles,
        permissions: usersTable.permissions,
        roleTemplateId: usersTable.roleTemplateId,
        status: usersTable.status,
        created_at: usersTable.createdAt,
        failed_login_attempts: usersTable.failedLoginAttempts,
        locked_until: usersTable.lockedUntil,
        job_title: usersTable.jobTitle,
        national_id: usersTable.nationalId,
        has_signature: userSignaturesTable.id,
      })
      .from(usersTable)
      .leftJoin(
        userSignaturesTable,
        eq(usersTable.id, userSignaturesTable.userId),
      )
      .where(whereClause)
      .orderBy(usersTable.id)
      .limit(limit)
      .offset(offset);

    let rows: any = result;

    const actualRows = rows || [];
    const safeUsers = actualRows.map((u: any) => {
      return {
        id: u.id,
        propertyId: u.property_id,
        propertyIds: u.property_ids ?? [],
        username: u.username,
        email: u.email ?? null,
        phone: u.phone ?? null,
        jobTitle: u.job_title ?? null,
        nationalId: u.national_id ?? null,
        roles: u.roles ?? [],
        permissions: u.permissions ?? [],
        roleTemplateId: u.roleTemplateId ?? null,
        hasSignature: !!u.has_signature,
        status: normalizeUserStatus(u.status, u.locked_until),
        failedLoginAttempts: u.failed_login_attempts ?? 0,
        lockedUntil: u.locked_until ?? null,
        createdAt: u.created_at,
      };
    });

    // Return paginated response with metadata
    res.json({
      data: safeUsers,
      pagination: {
        page,
        limit,
        total: totalRows,
        totalPages: Math.ceil(totalRows / limit),
      },
      summary,
    });
  },
);

// 1b. الحصول على مستخدم محدد
router.get(
  "/users/:id",
  requirePermission("users", "view"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const id = parseInt(String(req.params.id), 10);
    if (isNaN(id)) {
      res
        .status(400)
        .json({ error: "معرّف المستخدم غير صالح", errorEn: "Invalid user ID" });
      return;
    }

    const [user] = await db
      .select({
        id: usersTable.id,
        propertyId: usersTable.propertyId,
        propertyIds: usersTable.propertyIds,
        username: usersTable.username,
        email: usersTable.email,
        phone: usersTable.phone,
        roles: usersTable.roles,
        permissions: usersTable.permissions,
        deniedPermissions: usersTable.deniedPermissions,
        permissionScopes: usersTable.permissionScopes,
        roleTemplateId: usersTable.roleTemplateId,
        status: usersTable.status,
        createdAt: usersTable.createdAt,
        failedLoginAttempts: usersTable.failedLoginAttempts,
        lockedUntil: usersTable.lockedUntil,
        jobTitle: usersTable.jobTitle,
        nationalId: usersTable.nationalId,
        hasSignature: userSignaturesTable.id,
        signatureImageUrl: userSignaturesTable.signatureImageUrl,
      })
      .from(usersTable)
      .leftJoin(
        userSignaturesTable,
        eq(usersTable.id, userSignaturesTable.userId),
      )
      .where(eq(usersTable.id, id))
      .limit(1);

    if (!user || !canActOnUser((req as any).authUser, user, "view")) {
      res
        .status(404)
        .json({ error: "المستخدم غير موجود", errorEn: "User not found" });
      return;
    }

    res.json({
      id: user.id,
      propertyId: user.propertyId,
      propertyIds: user.propertyIds ?? [],
      username: user.username,
      email: user.email ?? null,
      phone: user.phone ?? null,
      jobTitle: user.jobTitle ?? null,
      nationalId: user.nationalId ?? null,
      roles: user.roles ?? [],
      permissions: user.permissions ?? [],
      deniedPermissions: user.deniedPermissions ?? [],
      permissionScopes: user.permissionScopes ?? {},
      roleTemplateId: user.roleTemplateId ?? null,
      hasSignature: !!user.hasSignature,
      signatureImageUrl: user.signatureImageUrl ?? null,
      status: normalizeUserStatus(user.status, user.lockedUntil),
      createdAt: user.createdAt,
      failedLoginAttempts: user.failedLoginAttempts ?? 0,
      lockedUntil: user.lockedUntil,
    });
  },
);

// 2. إنشاء مستخدم جديد
router.post(
  "/users",
  requirePermission("users", "create"),
  async (req, res): Promise<void> => {
    const parsed = CreateUserBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }
    const { password, propertyIds, ...userData } = parsed.data as any;

    const actor = await loadAuthUser(req, res);
    if (!actor) return;

    const pids: number[] =
      propertyIds ?? (userData.propertyId ? [userData.propertyId] : []);

    // A property id that does not exist used to reach the insert and fail on the
    // foreign key, which surfaced as a bare 500 with no explanation. Name it.
    const namedPropertyIds = Array.from(
      new Set(
        [userData.propertyId, ...pids].filter(
          (v: unknown): v is number => typeof v === "number" && v > 0,
        ),
      ),
    );
    if (namedPropertyIds.length > 0) {
      const knownProperties = await db
        .select({ id: propertiesTable.id })
        .from(propertiesTable);
      const knownIds = new Set(knownProperties.map((row) => row.id));
      const unknownIds = namedPropertyIds.filter((id) => !knownIds.has(id));
      if (unknownIds.length > 0) {
        res.status(400).json({
          error: `الفرع غير موجود: ${unknownIds.join("، ")}`,
          errorEn: `Unknown property: ${unknownIds.join(", ")}`,
          errorAr: `الفندق غير موجود: ${unknownIds.join("، ")}`,
        });
        return;
      }
    }

    const escalationCheck = validateNoPrivilegeEscalation(
      actor,
      userData.roles,
      pids,
      userData.permissions,
    );
    if (!escalationCheck.valid) {
      res.status(403).json({
        error: escalationCheck.error,
        errorEn: escalationCheck.errorEn,
      });
      return;
    }

    if (
      isSystemAdminRoles(userData.roles ?? []) &&
      !(req.session as any)?.isSystemAdmin
    ) {
      res.status(403).json({
        error: "إنشاء حساب مدير نظام متاح لمدير النظام فقط",
        errorEn: "Only system admins can create system admins",
      });
      return;
    }

    // ─── Validate password against policy ─────────────────────────────
    const policy = await getPasswordPolicy(userData.propertyId ?? 0);
    const pwdValidation = validatePassword(password, policy);
    if (!pwdValidation.valid) {
      res.status(400).json({
        error: pwdValidation.errors.join("; "),
        errorAr: pwdValidation.errorsAr.join("؛ "),
      });
      return;
    }

    // A username is unique across the whole system, so a taken one used to come
    // back as the database's generic "duplicate code or number" - which does not
    // say which value collided, and sent an admin hunting through a list that
    // may not even show the row (it can sit in a property they cannot see). Say
    // which field is taken and who holds it, before the insert tries.
    const takenUsername = await db
      .select({ id: usersTable.id, username: usersTable.username })
      .from(usersTable)
      .where(eq(usersTable.username, String(userData.username ?? "").trim()))
      .limit(1);
    if (takenUsername.length > 0) {
      res.status(409).json({
        success: false,
        field: "username",
        error: `اسم المستخدم ${userData.username} مستخدم بالفعل (${takenUsername[0].username} - رقم ${takenUsername[0].id})`,
        errorAr: `اسم المستخدم ${userData.username} مستخدم بالفعل (${takenUsername[0].username} - رقم ${takenUsername[0].id})`,
        errorEn: `The username ${userData.username} is already taken by ${takenUsername[0].username} (user ${takenUsername[0].id})`,
        message: `اسم المستخدم ${userData.username} مستخدم بالفعل (${takenUsername[0].username} - رقم ${takenUsername[0].id})`,
        messageEn: `The username ${userData.username} is already taken by ${takenUsername[0].username} (user ${takenUsername[0].id})`,
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const [user] = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(usersTable)
        .values({
          ...userData,
          passwordHash,
          email: userData.email || null,
          phone: userData.phone || null,
          permissions: userData.permissions ?? [],
          propertyIds: pids,
        })
        .returning();

      return [created];
    });

    const actorUsername = (req.session as any)?.username ?? "system";
    await logActivity({
      req,
      propertyId: userData.propertyId ?? pids[0] ?? 0,
      username: actorUsername,
      action: `Created user '${userData.username}'`,
      actionType: "CREATE",
      module: "users",
      severity: "info",
      entityType: "user",
      entityId: user.id,
    });

    const { passwordHash: _, ...safeUser } = user;
    const safeUserAny = safeUser as any;
    res.status(201).json({
      ...safeUser,
      email: safeUserAny.email || null,
      phone: safeUserAny.phone || null,
      nationalId: safeUserAny.nationalId ?? safeUserAny.national_id ?? null,
      propertyIds: pids,
    });
  },
);

// 3. تحديث مستخدم (التعديل الجوهري هنا)
router.patch(
  "/users/:id",
  requireUserUpdatePermission,
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const params = UpdateUserParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json(badInput(params.error));
      return;
    }

    const [targetUser] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, params.data.id))
      .limit(1);
    if (!targetUser) {
      res
        .status(404)
        .json({ error: "المستخدم غير موجود", errorEn: "User not found" });
      return;
    }

    if (!canActOnUser((req as any).authUser, targetUser, "manage")) {
      res.status(403).json({
        error: "لا يمكنك إدارة هذا المستخدم",
        errorEn: "You cannot manage this user",
      });
      return;
    }

    const requesterIsSystemAdmin = (req.session as any)?.isSystemAdmin;
    if (isSystemAdminRoles(targetUser.roles ?? []) && !requesterIsSystemAdmin) {
      res
        .status(403)
        .json({ error: "لا تملك الصلاحية", errorEn: "Permission denied" });
      return;
    }

    const parsed = UpdateUserBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }

    const actor = await loadAuthUser(req, res);
    if (!actor) return;

    const { password, propertyIds, ...updateData } = parsed.data as any;

    // Sanitize permission scopes: normalize keys, coerce values to a deduped
    // list of positive property ids, drop empty lists (empty = unrestricted).
    if (
      Object.prototype.hasOwnProperty.call(updateData, "permissionScopes") &&
      updateData.permissionScopes &&
      typeof updateData.permissionScopes === "object"
    ) {
      const clean: Record<string, number[]> = {};
      for (const [key, value] of Object.entries(
        updateData.permissionScopes as Record<string, unknown>,
      )) {
        const k = String(key).trim().toLowerCase();
        if (!k || !Array.isArray(value)) continue;
        const ids = [
          ...new Set(
            value
              .map((v) => Number(v))
              .filter((n) => Number.isFinite(n) && n > 0),
          ),
        ];
        if (ids.length > 0) clean[k] = ids;
      }
      updateData.permissionScopes = clean;
    }

    const escalationCheck = validateNoPrivilegeEscalation(
      actor,
      updateData.roles,
      Array.isArray(propertyIds) ? propertyIds : undefined,
      updateData.permissions,
    );
    if (!escalationCheck.valid) {
      res.status(403).json({
        error: escalationCheck.error,
        errorEn: escalationCheck.errorEn,
      });
      return;
    }

    // تحقق من تغيير اسم المستخدم - يجب أن يكون فريداً
    if (updateData.username && updateData.username !== targetUser.username) {
      const [existingUser] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.username, updateData.username))
        .limit(1);
      if (existingUser) {
        res.status(400).json({
          error: "اسم المستخدم مستخدم بالفعل",
          errorEn: "Username already exists",
        });
        return;
      }
    }

    if (
      updateData.roles &&
      isSystemAdminRoles(updateData.roles) &&
      !requesterIsSystemAdmin
    ) {
      res.status(403).json({
        error: "منح أدوار مدير النظام متاح لمدير النظام فقط",
        errorEn: "Only system admins can grant system-admin roles",
      });
      return;
    }
    let extraData: any = {};
    if (updateData.status) {
      updateData.status = String(updateData.status).toUpperCase();
      if (updateData.status === "ACTIVE") {
        extraData.failedLoginAttempts = 0;
        extraData.lockedUntil = null;
      }
    }
    if (
      password &&
      typeof password === "string" &&
      password.trim().length > 0
    ) {
      const cleanPassword = password.trim();
      // ─── Validate password against policy ───────────────────────────
      const policy = await getPasswordPolicy(
        updateData.propertyId ?? targetUser.propertyId ?? 0,
      );
      const pwdValidation = validatePassword(cleanPassword, policy);
      if (!pwdValidation.valid) {
        res.status(400).json({
          error: pwdValidation.errors.join("; "),
          errorAr: pwdValidation.errorsAr.join("؛ "),
        });
        return;
      }
      extraData.passwordHash = await bcrypt.hash(cleanPassword, BCRYPT_ROUNDS);
      extraData.passwordChangedAt = new Date();
    }

    // Permissions edited by hand: the user is no longer managed by a role
    // template, so a later template change won't overwrite this edit.
    //
    // Only a real edit counts. The permissions tab sends the whole matrix on
    // every save, so a save with nothing changed used to unlink the template -
    // and the user silently stopped following it. Comparing first keeps the
    // link where nothing moved.
    if (Array.isArray(updateData.permissions)) {
      const next = [...updateData.permissions].map(String).sort();
      const current = [...((targetUser as any).permissions ?? [])]
        .map(String)
        .sort();
      const changed =
        next.length !== current.length ||
        next.some((permission, index) => permission !== current[index]);
      if (changed) extraData.roleTemplateId = null;
    }

    let updated: any;
    const hasFieldsToUpdate =
      Object.keys(updateData).length > 0 || Object.keys(extraData).length > 0;

    if (hasFieldsToUpdate) {
      const rows = await db
        .update(usersTable)
        .set({ ...updateData, ...extraData })
        .where(eq(usersTable.id, params.data.id))
        .returning();
      updated = rows[0];
    } else {
      updated = { ...targetUser };
    }

    // New password or account disabled/locked: end the user's sessions, so
    // old (possibly stolen) sessions stop working. An admin resetting their
    // own password keeps the session they are using.
    const statusNow = String(updateData.status ?? "").toUpperCase();
    if (
      extraData.passwordHash ||
      statusNow === "INACTIVE" ||
      statusNow === "LOCKED" ||
      statusNow === "SUSPENDED"
    ) {
      if (extraData.passwordHash) {
        await recordPasswordHistory(params.data.id, extraData.passwordHash);
      }
      const keep =
        Number((req.session as any)?.userId) === params.data.id
          ? req.sessionID
          : undefined;
      await revokeUserSessions(req, params.data.id, keep);
      invalidateAuthUserCache(params.data.id);
    }

    // تحديث الـ Property IDs بشكل صحيح (سواء كانت مصفوفة جديدة أو فارغة)
    if (Array.isArray(propertyIds)) {
      const arrLiteral = `{${propertyIds.join(",")}}`;
      const primaryId =
        propertyIds.length > 0 ? propertyIds[0] : targetUser.propertyId;

      // تنفيذ التحديث مباشرة في الداتا بيز كـ Array
      await pool.query(
        `UPDATE users SET property_ids = $1, property_id = $2 WHERE id = $3`,
        [propertyIds, primaryId, params.data.id],
      );

      // تحديث الكائن الذي سيتم إرساله للفرونت إند ليعكس التغيير فوراً
      updated.property_ids = propertyIds;
      updated.property_id = primaryId;
    }

    // إبطال كاش المستخدم فورياً ليعكس التحديث في نفس اللحظة
    invalidateAuthUserCache(params.data.id);

    // Activity log...
    const actorUsername2 = (req.session as any)?.username ?? "system";
    const oldRoles: string[] = targetUser.roles ?? [];
    const newRoles: string[] = updateData.roles ?? oldRoles;
    const oldPerms: string[] = targetUser.permissions ?? [];
    const newPerms: string[] = updateData.permissions ?? oldPerms;
    const oldDenied: string[] = (targetUser as any).deniedPermissions ?? [];
    const newDenied: string[] = updateData.deniedPermissions ?? oldDenied;
    const oldScopes: Record<string, number[]> =
      (targetUser as any).permissionScopes ?? {};
    const newScopes: Record<string, number[]> =
      updateData.permissionScopes ?? oldScopes;

    const rolesChanged = JSON.stringify(oldRoles) !== JSON.stringify(newRoles);
    const permsChanged = JSON.stringify(oldPerms) !== JSON.stringify(newPerms);
    const deniedChanged =
      JSON.stringify(oldDenied) !== JSON.stringify(newDenied);
    const scopesChanged =
      JSON.stringify(oldScopes) !== JSON.stringify(newScopes);

    const addedPerms = newPerms.filter((p) => !oldPerms.includes(p));
    const removedPerms = oldPerms.filter((p) => !newPerms.includes(p));
    const addedDenied = newDenied.filter((p) => !oldDenied.includes(p));
    const removedDenied = oldDenied.filter((p) => !newDenied.includes(p));

    let actionDetail = `Updated user '${targetUser.username}'`;
    if (rolesChanged)
      actionDetail += ` | Roles: [${oldRoles.join(",")}] → [${newRoles.join(",")}]`;
    if (permsChanged) {
      if (addedPerms.length)
        actionDetail += ` | Perms added: [${addedPerms.join(",")}]`;
      if (removedPerms.length)
        actionDetail += ` | Perms removed: [${removedPerms.join(",")}]`;
    }
    if (deniedChanged) {
      if (addedDenied.length)
        actionDetail += ` | Denied added: [${addedDenied.join(",")}]`;
      if (removedDenied.length)
        actionDetail += ` | Denied removed: [${removedDenied.join(",")}]`;
    }
    // Scope keys whose property list changed (added, removed, or retargeted).
    const scopeKeys = [
      ...new Set([...Object.keys(oldScopes), ...Object.keys(newScopes)]),
    ];
    const changedScopeKeys = scopeKeys.filter(
      (k) =>
        JSON.stringify((oldScopes as any)[k] ?? []) !==
        JSON.stringify((newScopes as any)[k] ?? []),
    );
    if (scopesChanged && changedScopeKeys.length) {
      actionDetail += ` | Scopes changed: [${changedScopeKeys.join(",")}]`;
    }

    // Access-governance changes get their own actionType so the per-user
    // permission history can filter them, with a structured before/after.
    const accessChanged =
      rolesChanged || permsChanged || deniedChanged || scopesChanged;
    await logActivity({
      req,
      propertyId: updated.property_id ?? 0,
      username: actorUsername2,
      action: actionDetail,
      actionType: accessChanged ? "PERMISSIONS" : "UPDATE",
      module: "users",
      severity: accessChanged ? "warning" : "info",
      entityType: "user",
      entityId: params.data.id,
      details: accessChanged
        ? {
            targetUserId: params.data.id,
            targetUsername: targetUser.username,
            rolesChanged,
            permsChanged,
            deniedChanged,
            oldRoles,
            newRoles,
            addedPerms,
            removedPerms,
            oldDenied,
            newDenied,
            addedDenied,
            removedDenied,
            scopesChanged,
            oldScopes,
            newScopes,
            changedScopeKeys,
          }
        : undefined,
    });

    // إرجاع البيانات المعدلة مع التأكد من تسمية الحقول كما يتوقعها الفرونت إند
    res.json({
      id: updated.id,
      username: updated.username,
      email: updated.email || null,
      phone: updated.phone || null,
      jobTitle: updated.jobTitle ?? updated.job_title ?? null,
      nationalId: updated.nationalId ?? updated.national_id ?? null,
      propertyId: updated.property_id,
      propertyIds: updated.property_ids ?? propertyIds ?? [],
      roles: updated.roles,
      permissions: updated.permissions,
      deniedPermissions:
        updated.deniedPermissions ?? updated.denied_permissions ?? [],
      permissionScopes:
        updated.permissionScopes ?? updated.permission_scopes ?? {},
      status: updated.status,
    });
  },
);

// GET /users/:id/permission-history — who changed this user's roles or
// permissions and when, newest first, with a structured before/after.
router.get(
  "/users/:id/permission-history",
  requirePermission("users", "view"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      const parsed = IdParams.safeParse(req.params);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }
      const targetId = Number((parsed.data as any).id);
      // The audit trail is in the shared public log, so it must be narrowed to
      // a user this actor may see (same rule as every other /users/:id route).
      const [targetUser] = await db
        .select({
          id: usersTable.id,
          roles: usersTable.roles,
          propertyId: usersTable.propertyId,
          propertyIds: usersTable.propertyIds,
        })
        .from(usersTable)
        .where(eq(usersTable.id, targetId))
        .limit(1);
      if (
        !targetUser ||
        !canActOnUser((req as any).authUser, targetUser, "view")
      ) {
        res
          .status(404)
          .json({ error: "المستخدم غير موجود", errorEn: "User not found" });
        return;
      }
      const limit = Math.min(Math.max(1, Number(req.query.limit) || 50), 200);
      const rows = await db
        .select({
          id: activityLogsTable.id,
          username: activityLogsTable.username,
          userRole: activityLogsTable.userRole,
          action: activityLogsTable.action,
          details: activityLogsTable.details,
          createdAt: activityLogsTable.timestamp,
        })
        .from(activityLogsTable)
        .where(
          and(
            eq(activityLogsTable.module, "users"),
            eq(activityLogsTable.actionType, "PERMISSIONS"),
            eq(activityLogsTable.entityId, targetId),
          ),
        )
        .orderBy(desc(activityLogsTable.timestamp))
        .limit(limit);
      const data = rows.map((r) => {
        let details: any = null;
        try {
          details = r.details ? JSON.parse(String(r.details)) : null;
        } catch {
          details = null;
        }
        return { ...r, details };
      });
      res.json({ success: true, data });
    } catch (err: any) {
      res.status(500).json({
        error: err?.message ?? "Internal error",
        errorAr: "تعذّر تحميل سجل النشاط",
      });
    }
  },
);

// Unlock user account (reset failedLoginAttempts, clear lockedUntil)
router.post(
  "/users/:id/unlock",
  requirePermission("users", "unlock"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!id) {
      res
        .status(400)
        .json({ error: "معرّف المستخدم غير صالح", errorEn: "Invalid user ID" });
      return;
    }

    const [targetUser] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, id))
      .limit(1);
    if (!targetUser) {
      res
        .status(404)
        .json({ error: "المستخدم غير موجود", errorEn: "User not found" });
      return;
    }

    if (!canActOnUser((req as any).authUser, targetUser, "manage")) {
      res.status(403).json({
        error: "لا يمكنك إدارة هذا المستخدم",
        errorEn: "You cannot manage this user",
      });
      return;
    }

    if (
      isSystemAdminRoles(targetUser.roles ?? []) &&
      !(req.session as any)?.isSystemAdmin
    ) {
      res
        .status(403)
        .json({ error: "لا تملك الصلاحية", errorEn: "Permission denied" });
      return;
    }

    await pool.query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, status = 'ACTIVE' WHERE id = $1`,
      [id],
    );

    const actorUsername = (req.session as any)?.username ?? "system";
    await logActivity({
      req,
      propertyId: targetUser.propertyId ?? 0,
      username: actorUsername,
      action: `Unlocked user '${targetUser.username}' (was locked)`,
      actionType: "UPDATE",
      module: "users",
      severity: "info",
      entityType: "user",
      entityId: id,
    });

    res.json({
      success: true,
      message: `User '${targetUser.username}' unlocked`,
    });
  },
);

router.delete(
  "/users/:id",
  requirePermission("users", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const params = DeleteUserParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json(badInput(params.error));
      return;
    }

    const [targetUser] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, params.data.id))
      .limit(1);
    if (!targetUser) {
      res
        .status(404)
        .json({ error: "المستخدم غير موجود", errorEn: "User not found" });
      return;
    }

    if (!canActOnUser((req as any).authUser, targetUser, "manage")) {
      res.status(403).json({
        error: "لا يمكنك إدارة هذا المستخدم",
        errorEn: "You cannot manage this user",
      });
      return;
    }

    const currentUserId = (req.session as any)?.userId;
    if (currentUserId === params.data.id) {
      res.status(400).json({
        error: "لا يمكنك حذف حسابك الشخصي المسجل به حالياً",
        errorEn: "You cannot delete your currently logged-in account",
      });
      return;
    }

    const requesterIsSystemAdmin = (req.session as any)?.isSystemAdmin;
    if (isSystemAdminRoles(targetUser.roles ?? []) && !requesterIsSystemAdmin) {
      res.status(403).json({
        error: "لا يمكن حذف حساب مدير نظام",
        errorEn: "Permission denied: Cannot delete system admin",
      });
      return;
    }

    try {
      await db.transaction(async (tx) => {
        // 1. Delete user signatures
        await tx
          .delete(userSignaturesTable)
          .where(eq(userSignaturesTable.userId, params.data.id));

        // Two-step verification lives in its own table, keyed by user id. A
        // deleted account must not leave a secret behind for a row that no
        // longer exists.
        try {
          await tx
            .delete(userMfaTable)
            .where(eq(userMfaTable.userId, params.data.id));
        } catch {}

        // 2. Clean up password history
        try {
          await tx
            .delete(passwordHistoryTable)
            .where(eq(passwordHistoryTable.userId, params.data.id));
        } catch {}

        // 3. Clear signed_by on approval steps
        try {
          await tx
            .update(familyVisitApprovalStepsTable)
            .set({ signedByUserId: null })
            .where(
              eq(familyVisitApprovalStepsTable.signedByUserId, params.data.id),
            );
        } catch {}

        // 4. Clear requester on hosting requests
        try {
          await tx
            .update(familyVisitRequestsTable)
            .set({ requesterUserId: null as any })
            .where(
              eq(familyVisitRequestsTable.requesterUserId, params.data.id),
            );
        } catch {}

        // 5. Delete the user
        await tx.delete(usersTable).where(eq(usersTable.id, params.data.id));
      });

      invalidateAuthUserCache(params.data.id);
      await revokeUserSessions(req, params.data.id);

      // Audit log
      const session = req.session as any;
      await logActivity({
        req,
        propertyId: targetUser.propertyId ?? 0,
        username: session?.username ?? "System",
        userId: session?.userId,
        userRole: session?.userRole ?? "super_admin",
        action: `حذف المستخدم: ${targetUser.username} (${targetUser.id})`,
        actionType: "DELETE",
        module: "users",
        entityType: "user",
        entityId: targetUser.id,
        severity: "warning",
        details: `Roles: ${(targetUser.roles ?? []).join(", ")}`,
      });

      res.sendStatus(204);
    } catch (err: any) {
      logger.error({ err }, "Failed to delete user");
      res.status(500).json({
        error: "فشل حذف المستخدم لوجود ارتباطات متعلقة بالسجل",
        details: err.message,
      });
    }
  },
);

// ─── POST /users/bulk ──────────────────────────────────────
router.post(
  "/users/bulk",
  requirePermission("users", "edit"),
  validate({ body: UsersBulkBody }),
  async (req, res): Promise<void> => {
    try {
      const { ids, action, role, propertyIds, status } = req.body as {
        ids: number[];
        action: "role" | "properties" | "status";
        role?: string;
        propertyIds?: number[];
        status?: "ACTIVE" | "INACTIVE" | "UNLOCK";
      };

      if (!Array.isArray(ids) || ids.length === 0) {
        res.status(400).json({
          error: "يجب اختيار مستخدم واحد على الأقل",
          errorEn: "ids must be a non-empty array of user IDs",
        });
        return;
      }

      const session = req.session as any;
      const actor = await loadAuthUser(req, res);
      if (!actor) return;

      // Every target must be one this actor may manage: no admins / super
      // admins and only users of the actor's own properties.
      const targets = await db
        .select({
          id: usersTable.id,
          roles: usersTable.roles,
          propertyId: usersTable.propertyId,
          propertyIds: usersTable.propertyIds,
        })
        .from(usersTable)
        .where(inArray(usersTable.id, ids.map(Number)));
      const blocked = targets.filter((t) => !canActOnUser(actor, t, "manage"));
      if (blocked.length > 0) {
        res.status(403).json({
          error: "لا يمكنك إدارة بعض المستخدمين المحددين",
          errorEn: "You cannot manage some of the selected users",
          userIds: blocked.map((t) => t.id),
        });
        return;
      }

      let updatedCount = 0;

      if (action === "role" && role) {
        // Same rules as a single edit: changing roles needs
        // users.manage_permissions, and only system admins grant admin roles.
        if (!hasPermission(actor, "users", "manage_permissions")) {
          res.status(403).json({
            error: "تغيير الأدوار يتطلب صلاحية إدارة الصلاحيات",
            errorEn: "Changing roles requires users.manage_permissions",
          });
          return;
        }
        if (isSystemAdminRoles([role]) && !isRootUser(actor)) {
          res.status(403).json({
            error: "منح أدوار مدير النظام متاح لمدير النظام فقط",
            errorEn: "Only system admins can grant system-admin roles",
          });
          return;
        }
        const check = validateNoPrivilegeEscalation(actor, [role]);
        if (!check.valid) {
          res.status(403).json({ error: check.error, errorEn: check.errorEn });
          return;
        }

        // One statement for the whole selection instead of one round trip
        // per user.
        const updatedRoles = await db
          .update(usersTable)
          .set({ roles: [role.toLowerCase()] })
          .where(inArray(usersTable.id, ids))
          .returning({ id: usersTable.id });
        updatedCount = updatedRoles.length;
        await logActivity({
          req,
          propertyId: session?.propertyId ?? 0,
          username: session?.username ?? "System",
          userId: session?.userId,
          userRole: session?.userRole ?? "admin",
          action: `تعديل دور جماعي لـ ${ids.length} مستخدم إلى: ${role}`,
          actionType: "UPDATE",
          module: "users",
          entityType: "user",
          severity: "info",
        });
      } else if (action === "properties" && Array.isArray(propertyIds)) {
        const check = validateNoPrivilegeEscalation(
          actor,
          undefined,
          propertyIds,
        );
        if (!check.valid) {
          res.status(403).json({ error: check.error, errorEn: check.errorEn });
          return;
        }

        const updatedProps = await db
          .update(usersTable)
          .set({
            propertyIds: propertyIds,
            propertyId: propertyIds[0] ?? null,
          } as any)
          .where(inArray(usersTable.id, ids))
          .returning({ id: usersTable.id });
        updatedCount = updatedProps.length;
        await logActivity({
          req,
          propertyId: session?.propertyId ?? 0,
          username: session?.username ?? "System",
          userId: session?.userId,
          userRole: session?.userRole ?? "admin",
          action: `تعديل فروع جماعي لـ ${ids.length} مستخدم`,
          actionType: "UPDATE",
          module: "users",
          entityType: "user",
          severity: "info",
        });
      } else if (action === "status" && status) {
        const updatedStatus = await db
          .update(usersTable)
          .set(
            status === "UNLOCK"
              ? ({
                  lockedUntil: null,
                  failedLoginAttempts: 0,
                  status: "ACTIVE",
                } as any)
              : ({ status } as any),
          )
          .where(inArray(usersTable.id, ids))
          .returning({ id: usersTable.id });
        updatedCount = updatedStatus.length;
        await logActivity({
          req,
          propertyId: session?.propertyId ?? 0,
          username: session?.username ?? "System",
          userId: session?.userId,
          userRole: session?.userRole ?? "admin",
          action: `تعديل حالة جماعي لـ ${ids.length} مستخدم إلى: ${status}`,
          actionType: "UPDATE",
          module: "users",
          entityType: "user",
          severity: "info",
        });
      } else {
        res.status(400).json({
          error: "إجراء غير صالح أو معاملات مطلوبة ناقصة",
          errorEn: "Invalid action or missing required parameters",
        });
        return;
      }

      invalidateAuthUserCache(ids);
      res.json({ success: true, updatedCount });
    } catch (err: any) {
      logger.error({ err }, "Bulk users operation failed");
      res.status(500).json({
        error: "Failed to perform bulk operation",
        errorAr: "تعذّر تنفيذ العملية الجماعية",
        details: err.message,
      });
    }
  },
);

// ─── PATCH /users/me/last-property ──────────────────────────────────────
router.patch(
  "/users/me/last-property",
  requireAuth,
  validate({ body: LastPropertyBody }),
  async (req, res): Promise<void> => {
    const userId = (req.session as any)?.userId;
    if (!userId) {
      res
        .status(401)
        .json({ error: "لم يتم تسجيل الدخول", errorEn: "Not authenticated" });
      return;
    }

    const { propertyId } = req.body as { propertyId?: number };
    if (propertyId == null || typeof propertyId !== "number") {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId (number) is required",
      });
      return;
    }

    await db
      .update(usersTable)
      .set({ lastPropertyId: propertyId } as any)
      .where(eq(usersTable.id, userId));
    res.json({ success: true });
  },
);

export default router;
