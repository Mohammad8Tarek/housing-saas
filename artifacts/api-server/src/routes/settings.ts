import { readControls } from "../lib/controls.js";
import { Router } from "express";
import { db, propertiesTable, settingsTable, withTenant } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logActivity } from "../lib/activity-logger.js";
import { getTenantId, su, assertPropertyAccess } from "../lib/request-utils.js";
import {
  requireAuth,
  requireAnyPermission,
  requirePermission,
} from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import {
  CompanyBody,
  ControlsBody,
  TestEmailBody,
  UpdateSettingsBody,
} from "../validation/schemas.js";
import { sendTestEmail } from "../lib/email-service.js";
import { saveSettingsRow } from "../lib/settings-save.js";
import { logger } from "../lib/logger.js";

const router: Router = Router();

router.get("/settings", requireAuth, async (req, res): Promise<void> => {
  try {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }

    const existing = await withTenant(propertyId, async (tenantDb) => {
      const [s] = await tenantDb.select().from(settingsTable).limit(1);
      return s;
    });

    // A fresh install has the property but no settings row yet, and this used
    // to answer 404 - which the screen shows as "couldn't load the saved
    // configuration". Every column has a default, so create the row and return
    // it: a new property opens its settings instead of an error.
    const settings =
      existing ??
      (await withTenant(propertyId, async (tenantDb) => {
        const [created] = await tenantDb
          .insert(settingsTable)
          .values({})
          .returning();
        return created;
      }));

    if (!settings) {
      res.status(404).json({ error: "Settings not found" });
      return;
    }
    const hasSmtpPass = Boolean((settings as any).smtpPass);
    res.json({
      ...settings,
      propertyId,
      portalContactEmail: settings.portalContactEmail ?? null,
      portalContactPhone: settings.portalContactPhone ?? null,
      portalContactExt: settings.portalContactExt ?? null,
      smtpHost: (settings as any).smtpHost ?? null,
      smtpPort: (settings as any).smtpPort ?? 587,
      smtpSecure: (settings as any).smtpSecure ?? false,
      smtpUser: (settings as any).smtpUser ?? null,
      smtpPass: hasSmtpPass ? "••••••••" : "",
      hasSmtpPass,
      smtpFrom: (settings as any).smtpFrom ?? null,
      updatedAt:
        settings.updatedAt instanceof Date &&
        typeof settings.updatedAt.toISOString === "function"
          ? settings.updatedAt.toISOString()
          : settings.updatedAt,
    });
  } catch (err: any) {
    logger.error({ err }, "[settings/get] Error");
    res.status(500).json({ error: "Failed to fetch settings" });
  }
});

/**
 * The heading of a printed document. Anyone signed in can read it, because
 * anyone who can open a bill can print it.
 */
router.get("/settings/company", requireAuth, async (req, res, next) => {
  try {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }
    const [property] = await db
      .select({
        name: propertiesTable.name,
        displayName: propertiesTable.displayName,
        logo: propertiesTable.logo,
      })
      .from(propertiesTable)
      .where(eq(propertiesTable.id, propertyId));
    const [saved] = await withTenant(propertyId, (tenantDb) =>
      tenantDb
        .select({
          company: settingsTable.companyProfile,
          logo: settingsTable.systemLogo,
        })
        .from(settingsTable)
        .limit(1),
    );
    res.json({
      ...CompanyBody.parse(saved?.company ?? {}),
      hotelName: property?.displayName || property?.name || "",
      logo: saved?.logo || property?.logo || "",
    });
  } catch (err) {
    next(err);
  }
});

router.put(
  "/settings/company",
  requirePermission("settings", "edit"),
  validate({ body: CompanyBody }),
  async (req, res, next): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;
      const company = CompanyBody.parse(req.body);
      const saved = await withTenant(propertyId, (tenantDb) =>
        saveSettingsRow(tenantDb, { companyProfile: company }),
      );
      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: "تعديل بيانات الشركة على المستندات",
        actionType: "UPDATE",
        module: "settings",
        entityType: "settings",
        entityId: saved?.id,
      });
      res.json(company);
    } catch (err) {
      next(err);
    }
  },
);

/** Which checks are on. Read by every desk that has to follow them. */
router.get("/settings/controls", requireAuth, async (req, res, next) => {
  try {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res
        .status(400)
        .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
      return;
    }
    res.json(await withTenant(propertyId, readControls));
  } catch (err) {
    next(err);
  }
});

router.put(
  "/settings/controls",
  requirePermission("settings", "manage_policies"),
  validate({ body: ControlsBody }),
  async (req, res, next): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;
      const controls = ControlsBody.parse(req.body);
      const saved = await withTenant(propertyId, (tenantDb) =>
        saveSettingsRow(tenantDb, { controls }),
      );
      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: "تعديل ضوابط الرقابة المالية",
        actionType: "UPDATE",
        module: "settings",
        entityType: "settings",
        entityId: saved?.id,
        severity: "warning",
        details: JSON.stringify(controls),
      });
      res.json(controls);
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/settings",
  requireAnyPermission(
    ["settings", "edit"],
    ["settings", "manage_policies"],
    ["settings", "manage_security"],
    ["settings", "manage_email"],
  ),
  validate({ body: UpdateSettingsBody }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId required",
        });
        return;
      }

      // A PATCH may now CREATE the settings row, so the property has to be one
      // the caller actually has. Fail closed before touching any schema.
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const allowedFields = [
        "systemName",
        "systemLogo",
        "defaultLanguage",
        "primaryColor",
        "sidebarColor",
        "buttonColor",
        "departureAlertsEnabled",
        "departureAlertThreshold",
        "reportFooter",
        "maintenanceReportEnabled",
        "maintenanceReportEmails",
        "maintenanceReportLang",
        "maintenanceReportHour",
        "maintenanceReportMinute",
        "housingReportEnabled",
        "housingReportEmails",
        "housingReportLang",
        "housingReportHour",
        "housingReportMinute",
        "maintenanceEscalationEnabled",
        "maintenanceEscalationHours",
        "whatsappSafetyLevel",
        "portalContactEmail",
        "portalContactPhone",
        "portalContactExt",
        // ─── Password Policy ─────────────────────────────────────────
        "passwordMinLength",
        "passwordRequireUppercase",
        "passwordRequireLowercase",
        "passwordRequireNumber",
        "passwordRequireSymbol",
        "passwordExpiryDays",
        "passwordHistoryCount",
        // ─── Account Lockout ─────────────────────────────────────────
        "lockoutThreshold",
        "lockoutDurationMinutes",
        "requireTwoFactorRoles",
        // ─── Email (SMTP) Configuration ──────────────────────────────
        "smtpHost",
        "smtpPort",
        "smtpSecure",
        "smtpUser",
        "smtpPass",
        "smtpFrom",
        // ─── Housing Policy ──────────────────────────────────────────
        "policyLevel0Capacity",
        "policyLevel1Capacity",
        "policyLevel2Capacity",
        "policyLevel3Capacity",
        "policyLevel4Capacity",
        "policyLevel5Capacity",
        "policyLevel6Capacity",
        "policyLevel0AllowEntire",
        "policyLevel1AllowEntire",
        "policyLevel2AllowEntire",
        "policyLevel5AllowEntire",
        "policyLevel6AllowEntire",
        "customLevelRules",
        "jobLevelPolicies",
        "policyDepartmentClustering",
        "policyStrictDepartmentSegregation",
        "policyStrictGenderSegregation",
        "policyStrictFamilySegregation",
        "policyAdaptiveLearning",
        "policyRequireExceptionApproval",
        // ─── Family Visit Policy ─────────────────────────────────────
        "visitMaxNights",
        "visitMaxVisitsPerYear",
        "visitMinServiceMonths",
        "visitCooldownDays",
        "visitRequireNationalId",
        "hostingRequestSignaturePolicy",
        // ─── Housing Rules & Regulations ─────────────────────────────
        "curfewEnabled",
        "curfewTime",
        "housingRulesText",
        "familyVisitPolicyText",
        "housingPolicyText",
        // ─── Key Contacts ────────────────────────────────────────────
        "hrContact1Name",
        "hrContact1Title",
        "hrContact1Phone",
        "hrContact1Email",
        "hrContact2Name",
        "hrContact2Title",
        "hrContact2Phone",
        "hrContact2Email",
        "housingManager1Name",
        "housingManager1Title",
        "housingManager1Phone",
        "housingManager1Email",
        "housingManager2Name",
        "housingManager2Title",
        "housingManager2Phone",
        "housingManager2Email",
      ];

      const updateData: Record<string, any> = {};
      for (const field of allowedFields) {
        if (req.body[field] !== undefined) updateData[field] = req.body[field];
      }

      // Safeguard SMTP password from being overwritten with placeholder or empty string
      if (updateData.smtpPass === "••••••••" || updateData.smtpPass === "") {
        delete updateData.smtpPass;
      }
      if (updateData.smtpPort !== undefined) {
        updateData.smtpPort = Number(updateData.smtpPort) || 587;
      }
      if (updateData.smtpSecure !== undefined) {
        updateData.smtpSecure = Boolean(updateData.smtpSecure);
      }

      if (Object.keys(updateData).length === 0) {
        res.status(400).json({ error: "No valid fields provided" });
        return;
      }

      // Update the existing row, or create it for a property that has none yet.
      const updated = await withTenant(propertyId, async (tenantDb) =>
        saveSettingsRow(tenantDb, updateData),
      );

      if (!updated) {
        res.status(500).json({ error: "Failed to save settings" });
        return;
      }

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: "تحديث إعدادات النظام",
        actionType: "UPDATE",
        module: "settings",
        entityType: "settings",
        entityId: updated.id,
      });

      const hasSmtpPass = Boolean((updated as any).smtpPass);
      res.json({
        ...updated,
        propertyId,
        smtpPass: hasSmtpPass ? "••••••••" : "",
        hasSmtpPass,
        updatedAt:
          updated.updatedAt instanceof Date &&
          typeof updated.updatedAt.toISOString === "function"
            ? updated.updatedAt.toISOString()
            : updated.updatedAt,
      });
    } catch (err: any) {
      logger.error({ err }, "[settings/patch] Error");
      res.status(500).json({ error: "Failed to update settings" });
    }
  },
);

router.post(
  "/settings/email/test",
  requireAnyPermission(["settings", "manage_email"], ["settings", "edit"]),
  validate({ body: TestEmailBody }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      const {
        toEmail,
        smtpHost,
        smtpPort,
        smtpSecure,
        smtpUser,
        smtpPass,
        smtpFrom,
      } = req.body || {};

      if (!toEmail || !toEmail.includes("@")) {
        res.status(400).json({
          error:
            "البريد الإلكتروني للمستلم مطلوب وغير صالح / Valid recipient email is required",
        });
        return;
      }

      let savedSettings: any = null;
      if (propertyId) {
        savedSettings = await withTenant(propertyId, async (tenantDb) => {
          const [s] = await tenantDb.select().from(settingsTable).limit(1);
          return s;
        });
      }

      let resolvedPass = smtpPass;
      if (!resolvedPass || resolvedPass === "••••••••") {
        resolvedPass =
          savedSettings?.smtpPass ||
          process.env.SMTP_PASS ||
          process.env.SMTP_PASSWORD;
      }

      const config = {
        smtpHost: smtpHost || savedSettings?.smtpHost || process.env.SMTP_HOST,
        smtpPort: smtpPort
          ? Number(smtpPort)
          : savedSettings?.smtpPort
            ? Number(savedSettings.smtpPort)
            : Number(process.env.SMTP_PORT || 587),
        smtpSecure:
          smtpSecure !== undefined
            ? Boolean(smtpSecure)
            : savedSettings?.smtpSecure !== undefined
              ? Boolean(savedSettings.smtpSecure)
              : undefined,
        smtpUser: smtpUser || savedSettings?.smtpUser || process.env.SMTP_USER,
        smtpPass: resolvedPass,
        smtpFrom: smtpFrom || savedSettings?.smtpFrom || process.env.SMTP_FROM,
      };

      if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
        res.status(400).json({
          error:
            "بيانات سيرفر البريد (Host / User / Password) غير مكتملة / Incomplete SMTP credentials",
        });
        return;
      }

      const result = await sendTestEmail({ toEmail, config });
      if (result.success) {
        res.json({
          success: true,
          message:
            "تم إرسال البريد الإلكتروني التجريبي بنجاح / Test email sent successfully",
          messageId: result.messageId,
        });
      } else {
        res.status(400).json({
          success: false,
          error:
            result.error ||
            "فشل إرسال البريد التجريبي / Failed to send test email",
        });
      }
    } catch (err: any) {
      logger.error({ err }, "[settings/email/test] Error");
      res.status(500).json({ error: err?.message || "Internal server error" });
    }
  },
);

// ─── Portal Contacts endpoint ──────────────────────────────────────────
router.get(
  "/settings/portal-contacts",
  requireAuth,
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId required",
        });
        return;
      }

      const settings = await withTenant(propertyId, async (tenantDb) => {
        const [s] = await tenantDb.select().from(settingsTable).limit(1);
        return s;
      });

      res.json({
        success: true,
        email: settings?.portalContactEmail ?? "hr@sunrise-housing.com",
        phone: settings?.portalContactPhone ?? "",
        extension: settings?.portalContactExt ?? "#4055",
      });
    } catch (err: any) {
      logger.error({ err }, "[settings/portal-contacts] Error");
      res.status(500).json({ error: "Failed to fetch portal contacts" });
    }
  },
);

export default router;
