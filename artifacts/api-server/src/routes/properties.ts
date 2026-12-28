import { badInput } from "../utils/error-response.js";
import { Router } from "express";
import {
  db,
  propertiesTable,
  usersTable,
  pool,
  invalidateSchemaCache,
  withTenant,
  buildingsTable,
  floorsTable,
  roomsTable,
  profilesTable,
  assignmentsTable,
} from "@workspace/db";
import { eq, inArray, or, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import {
  CreatePropertyBody,
  UpdatePropertyBody,
  GetPropertyParams,
  UpdatePropertyParams,
  DeletePropertyParams,
  ListPropertiesResponse,
  GetPropertyResponse,
  UpdatePropertyResponse,
} from "@workspace/api-zod";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import { requirePermission, requireAuth } from "../middlewares/permissions.js";
import {
  su,
  assertPropertyAccess,
  canListAllProperties,
} from "../lib/request-utils.js";
import { provisionTenantSchema } from "../lib/migrations/index.js";
import { issueLicense, getLicenseState } from "../lib/licensing.js";
import { seedStarterChart } from "../lib/starter-chart.js";
import { validate } from "../middlewares/validate.js";
import { IdParams } from "../validation/schemas.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

/**
 * Canonical admin provisioning for a property (used by create AND update).
 * Find-before-create: links the property to an existing username instead
 * of inserting a duplicate user row.
 */
async function ensurePropertyAdmin(
  username: unknown,
  password: unknown,
  propertyId: number,
): Promise<void> {
  const trimmedUsername = String(username ?? "").trim();
  const trimmedPassword = String(password ?? "");
  if (!trimmedUsername || !trimmedPassword) return;
  const [existingUser] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, trimmedUsername))
    .limit(1);

  if (existingUser) {
    const curIds = (existingUser.propertyIds || []).map(Number);
    const newIds = curIds.includes(propertyId)
      ? curIds
      : [...curIds, propertyId];
    await db
      .update(usersTable)
      .set({
        propertyIds: newIds,
        propertyId: existingUser.propertyId ?? propertyId,
      })
      .where(eq(usersTable.id, existingUser.id));
  } else {
    const passwordHash = await bcrypt.hash(trimmedPassword, 10);
    await db.insert(usersTable).values({
      propertyId,
      propertyIds: [propertyId],
      username: trimmedUsername,
      passwordHash,
      roles: ["admin"],
      permissions: [],
      status: "active",
    });
  }
}

/**
 * Canonical assignment of existing users to a property (used by create AND update).
 */
async function assignExistingUsersToProperty(
  userIdsOrUsernames: (number | string)[],
  propertyId: number,
): Promise<string[]> {
  if (!Array.isArray(userIdsOrUsernames) || userIdsOrUsernames.length === 0)
    return [];

  const ids = new Set<number>();
  const names = new Set<string>();
  for (const item of userIdsOrUsernames) {
    const raw = String(item).trim();
    if (typeof item === "number" || /^\d+$/.test(raw)) ids.add(Number(raw));
    else if (raw) names.add(raw);
  }
  const idList = [...ids];
  const nameList = [...names];
  if (idList.length === 0 && nameList.length === 0) return [];

  try {
    // One statement for the whole list: resolve by id or username, append the
    // property to property_ids once, and leave property_id alone when the user
    // already has one. Previously this was one SELECT plus one UPDATE per user.
    const where =
      idList.length && nameList.length
        ? or(
            inArray(usersTable.id, idList),
            inArray(usersTable.username, nameList),
          )
        : idList.length
          ? inArray(usersTable.id, idList)
          : inArray(usersTable.username, nameList);

    const updated = await db
      .update(usersTable)
      .set({
        propertyIds: sql`(SELECT array_agg(DISTINCT v) FROM unnest(${usersTable.propertyIds} || ARRAY[${propertyId}]::integer[]) AS v)`,
        propertyId: sql`COALESCE(${usersTable.propertyId}, ${propertyId})`,
      })
      .where(where)
      .returning({ username: usersTable.username });

    return updated.map((u) => u.username);
  } catch (err: any) {
    logger.error(
      { err },
      `[Properties] Error assigning users to property ${propertyId}`,
    );
    return [];
  }
}

router.get("/properties", requireAuth, async (req, res): Promise<void> => {
  const authUser = (req as any).authUser;
  const properties = await db
    .select()
    .from(propertiesTable)
    .orderBy(propertiesTable.id);
  const canSeeAll = canListAllProperties(authUser);
  // properties.view lets a user open the Properties page for their own
  // properties; it must not reveal other properties in the switcher.
  const allowed = canSeeAll
    ? properties
    : properties.filter((p) => (authUser?.propertyIds ?? []).includes(p.id));
  const serialized = allowed.map((p) => ({
    ...p,
    createdAt:
      p.createdAt instanceof Date &&
      typeof p.createdAt.toISOString === "function"
        ? p.createdAt.toISOString()
        : p.createdAt,
  }));
  res.json(ListPropertiesResponse.parse(serialized));
});

router.post(
  "/properties",
  requirePermission("properties", "create"),
  async (req, res): Promise<void> => {
    try {
      const parsed = CreatePropertyBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      const { adminUsername, adminPassword, ...propData } = parsed.data as any;

      // Normalize code server-side (frontend sends uppercase, but the API
      // must not depend on that — UNIQUE is case-sensitive in Postgres).
      const normalizedCode = String(propData.code ?? "")
        .trim()
        .toUpperCase();
      if (!normalizedCode) {
        res.status(400).json({
          error: "رمز الفندق مطلوب",
          errorEn: "Property code is required",
        });
        return;
      }

      // Pre-check duplicate code (case-insensitive) → friendly 409 instead
      // of a raw 500 from the UNIQUE constraint.
      const [codeClash] = await db
        .select({ id: propertiesTable.id })
        .from(propertiesTable)
        .where(sql`UPPER(${propertiesTable.code}) = ${normalizedCode}`)
        .limit(1);
      if (codeClash) {
        res.status(409).json({
          error: `Property code "${normalizedCode}" already exists`,
          code: "PROPERTY_DUPLICATE",
        });
        return;
      }

      // توليد اسم السكيما من اسم السكن (مثال: TAAL Housing -> taal_housing)
      const baseSchemaName = propData.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");

      let schemaName =
        baseSchemaName && /^[a-z][a-z0-9_]*$/.test(baseSchemaName)
          ? baseSchemaName
          : `prop_${Date.now()}`;

      // Ensure schema name uniqueness — two names like "Taal Housing" and
      // "Taal-Housing" normalize identically and must NOT share tables.
      // (Closed race window is acceptable: schema creation below uses
      // CREATE SCHEMA IF NOT EXISTS + per-table IF NOT EXISTS.)
      // eslint-disable-next-line no-await-in-loop
      for (let attempt = 0; attempt < 100; attempt++) {
        const candidate =
          attempt === 0 ? schemaName : `${schemaName}_${attempt + 1}`;
        const [schemaClash] = await db
          .select({ id: propertiesTable.id })
          .from(propertiesTable)
          .where(eq(propertiesTable.schemaName, candidate))
          .limit(1);
        if (!schemaClash) {
          schemaName = candidate;
          break;
        }
        if (attempt === 99) {
          res.status(409).json({
            error: "تعذّر تخصيص مساحة بيانات فريدة لهذا الفندق",
            errorEn: "Could not allocate a unique schema for this property",
            code: "PROPERTY_SCHEMA_CONFLICT",
          });
          return;
        }
      }

      const [property] = await db
        .insert(propertiesTable)
        .values({ ...propData, code: normalizedCode, schemaName })
        .returning();

      // ====== 🏗️ إنشاء السكيما والجداول بشكل أوتوماتيكي للسكن الجديد ======
      const schemaOk = await provisionTenantSchema(schemaName, property.id);

      // Never return 201 for a property without its schema — roll back the
      // row instead of leaving a broken property behind.
      if (!schemaOk) {
        await db
          .delete(propertiesTable)
          .where(eq(propertiesTable.id, property.id))
          .catch(() => {});
        res.status(500).json({
          error: "تعذّر تجهيز مساحة بيانات الفندق، ولم يتم إنشاء الفندق",
          errorEn:
            "Failed to provision property storage. Property was not created.",
        });
        return;
      }
      // =================================================================

      // Create default admin user for property (or link existing user)
      if (adminUsername && adminPassword) {
        try {
          await ensurePropertyAdmin(adminUsername, adminPassword, property.id);
        } catch (userErr: any) {
          logger.error(
            { err: userErr },
            "[Properties] Error setting up admin user",
          );
        }
      }

      // Assign existing user(s) to this new property (without needing password)
      const rawAssigned =
        (parsed.data as any)?.assignedUserIds ??
        req.body?.assignedUserIds ??
        req.body?.assignedUserId;
      const assignedUserIds: (number | string)[] = Array.isArray(rawAssigned)
        ? rawAssigned
        : rawAssigned !== undefined &&
            rawAssigned !== null &&
            rawAssigned !== ""
          ? [rawAssigned]
          : [];

      if (assignedUserIds.length > 0) {
        try {
          const assignedNames = await assignExistingUsersToProperty(
            assignedUserIds,
            property.id,
          );
          if (assignedNames.length > 0) {
            await logActivity({
              req,
              propertyId: property.id,
              module: "properties",
              action: `Assigned existing users (${assignedNames.join(", ")}) to property "${property.name}"`,
              actionType: "ASSIGN_USERS",
              details: { propertyId: property.id, users: assignedNames },
              ...su(req),
            });
          }
        } catch (userErr: any) {
          logger.error(
            { err: userErr },
            "[Properties] Error assigning existing users",
          );
        }
      }

      // Create default settings (inside the new schema) with contacts if present
      try {
        await pool.query(
          `
        INSERT INTO "${schemaName}".settings (
          system_name, primary_color, default_language,
          hr_contact_1_name, hr_contact_1_title, hr_contact_1_phone, hr_contact_1_email,
          hr_contact_2_name, hr_contact_2_title, hr_contact_2_phone, hr_contact_2_email,
          housing_manager_1_name, housing_manager_1_title, housing_manager_1_phone, housing_manager_1_email,
          housing_manager_2_name, housing_manager_2_title, housing_manager_2_phone, housing_manager_2_email
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
      `,
          [
            property.name,
            property.primaryColor,
            property.defaultLanguage,
            property.hrContact1Name || null,
            property.hrContact1Title || null,
            property.hrContact1Phone || null,
            property.hrContact1Email || null,
            property.hrContact2Name || null,
            property.hrContact2Title || null,
            property.hrContact2Phone || null,
            property.hrContact2Email || null,
            property.housingManager1Name || null,
            property.housingManager1Title || null,
            property.housingManager1Phone || null,
            property.housingManager1Email || null,
            property.housingManager2Name || null,
            property.housingManager2Title || null,
            property.housingManager2Phone || null,
            property.housingManager2Email || null,
          ],
        );
      } catch (e: any) {
        logger.warn({ err: e }, "[Properties] Default settings insert skipped");
      }

      const sp = {
        ...property,
        createdAt:
          property.createdAt instanceof Date &&
          typeof property.createdAt.toISOString === "function"
            ? property.createdAt.toISOString()
            : property.createdAt,
      };
      const s = su(req);
      // A property with no licence row opens read-only: the licensing gate
      // reads "missing", the red banner appears, and every save is refused
      // without an error the new customer can act on. A brand-new property
      // therefore starts with its own trial licence, so it is writable from
      // its first minute. The trial is a fixed window and a bed cap generous
      // enough not to block setting the hotel up; both are tunable per deploy.
      let trial: { days: number; bedCap: number; endsAt: string } | null = null;
      try {
        const configuredDays = Number(process.env.LICENSE_TRIAL_DAYS);
        const trialDays =
          Number.isFinite(configuredDays) && configuredDays > 0
            ? Math.floor(configuredDays)
            : 14;
        const configuredCap = Number(process.env.LICENSE_TRIAL_BED_CAP);
        const trialBedCap =
          Number.isFinite(configuredCap) && configuredCap > 0
            ? Math.floor(configuredCap)
            : 100;
        const startsAt = new Date();
        const endsAt = new Date(
          startsAt.getTime() + trialDays * 24 * 60 * 60 * 1000,
        );
        await issueLicense({
          propertyId: property.id,
          plan: "trial",
          startsAt,
          endsAt,
          bedCap: trialBedCap,
          note: "Trial licence issued automatically when the property was created",
          actor: { userId: s.userId ?? null, username: s.username },
        });
        trial = {
          days: trialDays,
          bedCap: trialBedCap,
          endsAt: endsAt.toISOString(),
        };
        logger.info(
          { propertyId: property.id, trialDays, trialBedCap },
          "[POST /properties] trial licence issued",
        );
      } catch (licErr: any) {
        // The property exists either way; say so rather than pretending the
        // licence is there.
        logger.error(
          { err: licErr, propertyId: property.id },
          "[POST /properties] could not issue the trial licence",
        );
      }

      // A ledger with no accounts cannot post anything: invoice, payment and
      // stock receipt all save with no journal entry and only a toast. Seed the
      // standard hotel chart with the property, the same way it gets its trial
      // licence.
      let chartSeeded: number | null = null;
      try {
        const seeded = await withTenant(property.id, (tenantDb) =>
          seedStarterChart(tenantDb),
        );
        if ("created" in seeded) chartSeeded = seeded.created;
        logger.info(
          { propertyId: property.id, seeded },
          "[POST /properties] starter chart of accounts",
        );
      } catch (chartErr: any) {
        logger.error(
          { err: chartErr, propertyId: property.id },
          "[POST /properties] could not seed the chart of accounts",
        );
      }

      await logActivity({
        req,
        propertyId: property.id,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `إنشاء فندق جديد: ${property.name} (Schema: ${schemaName})`,
        actionType: "CREATE",
        module: "properties",
        entityType: "property",
        entityId: property.id,
      });
      const created = GetPropertyResponse.parse(sp);
      res.status(201).json({
        ...created,
        trial,
        chartAccounts: chartSeeded,
        // The licence state the app will actually run under, so a caller can
        // see read-only coming instead of discovering it on the first save.
        license: trial ? await getLicenseState(property.id) : null,
      });
    } catch (err: any) {
      logger.error({ err }, "[POST /properties] error");
      res
        .status(500)
        .json({ error: err?.message || "Failed to create property" });
    }
  },
);

/**
 * GET /properties/orphan-schemas
 * Tenant schemas that no property row points at. Deleting a property removes
 * the row and leaves its schema behind, so these accumulate; this lists them so
 * an administrator can see what a purge would drop.
 */
router.get(
  "/properties/orphan-schemas",
  requirePermission("properties", "delete"),
  async (req, res, next): Promise<void> => {
    try {
      const result = await pool.query(
        `SELECT n.nspname AS schema_name,
                (SELECT count(*)::int
                   FROM information_schema.tables t
                  WHERE t.table_schema = n.nspname) AS table_count
           FROM pg_namespace n
          WHERE n.nspname NOT IN ('public', 'information_schema', 'pg_catalog', 'pg_toast')
            AND n.nspname NOT LIKE 'pg_%'
            AND NOT EXISTS (
                  SELECT 1 FROM properties p WHERE p.schema_name = n.nspname
                )
          ORDER BY n.nspname`,
      );
      res.json({
        success: true,
        schemas: result.rows.map((r: any) => ({
          schemaName: r.schema_name,
          tableCount: Number(r.table_count) || 0,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/properties/:id",
  requireAuth,
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const params = GetPropertyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json(badInput(params.error));
      return;
    }

    const [property] = await db
      .select()
      .from(propertiesTable)
      .where(eq(propertiesTable.id, params.data.id));
    if (!property) {
      res
        .status(404)
        .json({ error: "الفندق غير موجود", errorEn: "Property not found" });
      return;
    }
    const authUser = (req as any).authUser;
    if (
      !authUser?.isSystemAdmin &&
      !(authUser?.propertyIds ?? []).includes(property.id)
    ) {
      res.status(403).json({
        error: "لا تملك صلاحية الوصول إلى هذا الفندق",
        errorEn: "Access denied to this property",
      });
      return;
    }

    const s = {
      ...property,
      createdAt:
        property.createdAt instanceof Date &&
        typeof property.createdAt.toISOString === "function"
          ? property.createdAt.toISOString()
          : property.createdAt,
    };
    res.json(GetPropertyResponse.parse(s));
  },
);

/**
 * One property, opened. A property is not just its name and its contacts: it is
 * the buildings and rooms inside it, the people living in them, and the staff
 * who can open it. This returns those counts beside the property, so the page
 * that shows a property can show what belongs to it and link to each.
 *
 * Read only, and gated exactly like GET /properties/:id: a user who cannot see
 * the property cannot count inside it either.
 */
router.get(
  "/properties/:id/overview",
  requireAuth,
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({
        error: "معرّف الفندق غير صالح",
        errorEn: "Invalid property id",
      });
      return;
    }

    const [property] = await db
      .select()
      .from(propertiesTable)
      .where(eq(propertiesTable.id, id));
    if (!property) {
      res
        .status(404)
        .json({ error: "الفندق غير موجود", errorEn: "Property not found" });
      return;
    }

    const authUser = (req as any).authUser;
    if (
      !authUser?.isSystemAdmin &&
      !(authUser?.propertyIds ?? []).includes(property.id)
    ) {
      res.status(403).json({
        error: "لا تملك صلاحية الوصول إلى هذا الفندق",
        errorEn: "Access denied to this property",
      });
      return;
    }

    const counts = await withTenant(property.id, async (tenantDb) => {
      const [buildings] = await tenantDb
        .select({ value: sql<number>`count(*)`.mapWith(Number) })
        .from(buildingsTable);
      const [floors] = await tenantDb
        .select({ value: sql<number>`count(*)`.mapWith(Number) })
        .from(floorsTable);
      const [rooms] = await tenantDb
        .select({
          value: sql<number>`count(*)`.mapWith(Number),
          capacity:
            sql<number>`coalesce(sum(${roomsTable.capacity}), 0)`.mapWith(
              Number,
            ),
          occupied:
            sql<number>`coalesce(sum(${roomsTable.currentOccupancy}), 0)`.mapWith(
              Number,
            ),
        })
        .from(roomsTable);
      const [profiles] = await tenantDb
        .select({ value: sql<number>`count(*)`.mapWith(Number) })
        .from(profilesTable);
      const [inHouse] = await tenantDb
        .select({ value: sql<number>`count(*)`.mapWith(Number) })
        .from(assignmentsTable)
        .where(eq(assignmentsTable.status, "ACTIVE"));

      return {
        buildings: buildings?.value ?? 0,
        floors: floors?.value ?? 0,
        rooms: rooms?.value ?? 0,
        beds: rooms?.capacity ?? 0,
        occupiedBeds: rooms?.occupied ?? 0,
        residents: profiles?.value ?? 0,
        inHouse: inHouse?.value ?? 0,
      };
    });

    // Staff who can open this property. Counted from the user records, which
    // live outside the tenant schema, so it is a separate read.
    const [staff] = await db
      .select({ value: sql<number>`count(*)`.mapWith(Number) })
      .from(usersTable)
      .where(sql`${property.id} = any(${usersTable.propertyIds})`);

    res.json({
      success: true,
      data: {
        property: {
          ...property,
          createdAt:
            property.createdAt instanceof Date &&
            typeof property.createdAt.toISOString === "function"
              ? property.createdAt.toISOString()
              : property.createdAt,
        },
        counts: { ...counts, staff: staff?.value ?? 0 },
      },
    });
  },
);

router.patch(
  "/properties/:id",
  requirePermission("properties", "edit"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const params = UpdatePropertyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json(badInput(params.error));
      return;
    }
    if (!assertPropertyAccess(req, res, params.data.id)) return;

    const parsed = UpdatePropertyBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }

    const { adminUsername, adminPassword, ...propData } = parsed.data as any;

    const rawCode =
      propData.code !== undefined ? propData.code : (req.body as any)?.code;

    // Same duplicate-code guard as create (excluding this property itself).
    if (rawCode !== undefined) {
      const normalizedCode = String(rawCode ?? "")
        .trim()
        .toUpperCase();
      if (!normalizedCode) {
        res.status(400).json({
          error: "رمز الفندق مطلوب",
          errorEn: "Property code is required",
        });
        return;
      }
      const [codeClash] = await db
        .select({ id: propertiesTable.id })
        .from(propertiesTable)
        .where(sql`UPPER(${propertiesTable.code}) = ${normalizedCode}`)
        .limit(1);
      if (codeClash && Number(codeClash.id) !== Number(params.data.id)) {
        res.status(409).json({
          error: `Property code "${normalizedCode}" already exists`,
          code: "PROPERTY_DUPLICATE",
        });
        return;
      }
      propData.code = normalizedCode;
    }

    const [updated] = await db
      .update(propertiesTable)
      .set(propData as any)
      .where(eq(propertiesTable.id, params.data.id))
      .returning();
    if (!updated) {
      res
        .status(404)
        .json({ error: "الفندق غير موجود", errorEn: "Property not found" });
      return;
    }

    // Invalidate schema cache after property update
    invalidateSchemaCache(params.data.id);

    // If admin credentials provided on edit, link or create (same as create).
    if (adminUsername && adminPassword) {
      try {
        await ensurePropertyAdmin(adminUsername, adminPassword, params.data.id);
      } catch (userErr: any) {
        logger.error(
          { err: userErr },
          "[Properties] Error setting up admin user on update",
        );
      }
    }

    // Assign existing user(s) to this property on update
    const rawAssigned =
      (parsed.data as any)?.assignedUserIds ??
      req.body?.assignedUserIds ??
      req.body?.assignedUserId;
    const assignedUserIds: (number | string)[] = Array.isArray(rawAssigned)
      ? rawAssigned
      : rawAssigned !== undefined && rawAssigned !== null && rawAssigned !== ""
        ? [rawAssigned]
        : [];

    if (assignedUserIds.length > 0) {
      try {
        const assignedNames = await assignExistingUsersToProperty(
          assignedUserIds,
          params.data.id,
        );
        if (assignedNames.length > 0) {
          await logActivity({
            req,
            propertyId: params.data.id,
            module: "properties",
            action: `Assigned existing users (${assignedNames.join(", ")}) to property "${updated.name}"`,
            actionType: "ASSIGN_USERS",
            details: { propertyId: params.data.id, users: assignedNames },
            ...su(req),
          });
        }
      } catch (userErr: any) {
        logger.error(
          { err: userErr },
          "[Properties] Error assigning existing users on update",
        );
      }
    }

    // Sync updated contacts to tenant schema settings if schema exists
    if (updated.schemaName) {
      try {
        await pool.query(
          `
          UPDATE "${updated.schemaName}".settings SET
            hr_contact_1_name = COALESCE($1, hr_contact_1_name),
            hr_contact_1_title = COALESCE($2, hr_contact_1_title),
            hr_contact_1_phone = COALESCE($3, hr_contact_1_phone),
            hr_contact_1_email = COALESCE($4, hr_contact_1_email),
            hr_contact_2_name = COALESCE($5, hr_contact_2_name),
            hr_contact_2_title = COALESCE($6, hr_contact_2_title),
            hr_contact_2_phone = COALESCE($7, hr_contact_2_phone),
            hr_contact_2_email = COALESCE($8, hr_contact_2_email),
            housing_manager_1_name = COALESCE($9, housing_manager_1_name),
            housing_manager_1_title = COALESCE($10, housing_manager_1_title),
            housing_manager_1_phone = COALESCE($11, housing_manager_1_phone),
            housing_manager_1_email = COALESCE($12, housing_manager_1_email),
            housing_manager_2_name = COALESCE($13, housing_manager_2_name),
            housing_manager_2_title = COALESCE($14, housing_manager_2_title),
            housing_manager_2_phone = COALESCE($15, housing_manager_2_phone),
            housing_manager_2_email = COALESCE($16, housing_manager_2_email)
        `,
          [
            propData.hrContact1Name !== undefined
              ? propData.hrContact1Name
              : null,
            propData.hrContact1Title !== undefined
              ? propData.hrContact1Title
              : null,
            propData.hrContact1Phone !== undefined
              ? propData.hrContact1Phone
              : null,
            propData.hrContact1Email !== undefined
              ? propData.hrContact1Email
              : null,
            propData.hrContact2Name !== undefined
              ? propData.hrContact2Name
              : null,
            propData.hrContact2Title !== undefined
              ? propData.hrContact2Title
              : null,
            propData.hrContact2Phone !== undefined
              ? propData.hrContact2Phone
              : null,
            propData.hrContact2Email !== undefined
              ? propData.hrContact2Email
              : null,
            propData.housingManager1Name !== undefined
              ? propData.housingManager1Name
              : null,
            propData.housingManager1Title !== undefined
              ? propData.housingManager1Title
              : null,
            propData.housingManager1Phone !== undefined
              ? propData.housingManager1Phone
              : null,
            propData.housingManager1Email !== undefined
              ? propData.housingManager1Email
              : null,
            propData.housingManager2Name !== undefined
              ? propData.housingManager2Name
              : null,
            propData.housingManager2Title !== undefined
              ? propData.housingManager2Title
              : null,
            propData.housingManager2Phone !== undefined
              ? propData.housingManager2Phone
              : null,
            propData.housingManager2Email !== undefined
              ? propData.housingManager2Email
              : null,
          ],
        );
      } catch (e: any) {
        logger.warn({ err: e }, "[Properties] Sync to tenant settings skipped");
      }
    }

    const sp2 = {
      ...updated,
      createdAt:
        updated.createdAt instanceof Date &&
        typeof updated.createdAt.toISOString === "function"
          ? updated.createdAt.toISOString()
          : updated.createdAt,
    };
    const s2 = su(req);
    await logActivity({
      req,
      propertyId: updated.id,
      username: s2.username,
      userId: s2.userId,
      userRole: s2.userRole,
      action: `تعديل بيانات الفندق: ${updated.name}`,
      actionType: "UPDATE",
      module: "properties",
      entityType: "property",
      entityId: updated.id,
    });
    res.json(UpdatePropertyResponse.parse(sp2));
  },
);

/**
 * POST /properties/purge-schema
 * Drops the tenant schema of a property that has already been deleted. This is
 * destructive and deliberately separate from the delete: nothing here runs as
 * part of a normal property delete, and the caller must type the schema name
 * back before anything is dropped.
 */
router.post(
  "/properties/purge-schema",
  requirePermission("properties", "delete"),
  async (req, res, next): Promise<void> => {
    try {
      const authUser = (req as any).authUser;
      if (!authUser?.isSystemAdmin) {
        res.status(403).json({
          error: "هذا الإجراء للمسؤول العام فقط",
          errorEn: "Only a system administrator may purge a schema",
        });
        return;
      }

      const schemaName = String(req.body?.schemaName ?? "").trim();
      const confirmation = String(req.body?.confirmSchema ?? "").trim();

      if (!/^[a-z][a-z0-9_]{2,62}$/.test(schemaName)) {
        res.status(400).json({
          error: "اسم السكيما غير صالح",
          errorEn: "Invalid schema name",
        });
        return;
      }
      if (confirmation !== schemaName) {
        res.status(400).json({
          error: "اكتب اسم السكيما كما هو للتأكيد",
          errorEn: "Type the schema name exactly to confirm",
        });
        return;
      }
      if (schemaName === "public" || schemaName.startsWith("pg_")) {
        res.status(400).json({
          error: "لا يمكن حذف سكيما نظام",
          errorEn: "A system schema cannot be dropped",
        });
        return;
      }

      const owned = await db
        .select({ id: propertiesTable.id })
        .from(propertiesTable)
        .where(eq(propertiesTable.schemaName, schemaName));
      if (owned.length > 0) {
        res.status(409).json({
          error: "السكيما تخص عقاراً قائماً. احذف العقار أولاً.",
          errorEn:
            "This schema belongs to an existing property. Delete the property first.",
        });
        return;
      }

      const exists = await pool.query(
        `SELECT 1 FROM pg_namespace WHERE nspname = $1`,
        [schemaName],
      );
      if (exists.rowCount === 0) {
        res.status(404).json({
          error: "السكيما غير موجودة",
          errorEn: "Schema not found",
        });
        return;
      }

      await pool.query(`DROP SCHEMA "${schemaName}" CASCADE`);

      const s = su(req);
      await logActivity({
        req,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `حذف سكيما عقار محذوف: ${schemaName}`,
        actionType: "DELETE",
        module: "properties",
        entityType: "property_schema",
        severity: "warning",
      });

      res.json({ success: true, schemaName });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/properties/:id",
  requirePermission("properties", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const params = DeletePropertyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json(badInput(params.error));
      return;
    }
    if (!assertPropertyAccess(req, res, params.data.id)) return;

    const [existingProp] = await db
      .select()
      .from(propertiesTable)
      .where(eq(propertiesTable.id, params.data.id));
    await db
      .delete(propertiesTable)
      .where(eq(propertiesTable.id, params.data.id));

    // Invalidate schema cache after property deletion
    invalidateSchemaCache(params.data.id);

    if (existingProp) {
      const s = su(req);
      await logActivity({
        req,
        propertyId: existingProp.id,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `حذف الفندق: ${existingProp.name}`,
        actionType: "DELETE",
        module: "properties",
        entityType: "property",
        entityId: existingProp.id,
        severity: "warning",
      });
    }
    res.sendStatus(204);
  },
);

export default router;
