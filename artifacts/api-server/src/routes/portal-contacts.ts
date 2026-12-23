import { Router } from "express";
import { withTenant, portalContactsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requirePermission } from "../middlewares/permissions.js";
import { sanitizeFields } from "../lib/sanitize.js";
import { validate } from "../middlewares/validate.js";
import { IdParams } from "../validation/schemas.js";
import { zodErrorFields } from "../utils/error-response.js";

const router = Router();

const CreateContactSchema = z.object({
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  roleAr: z.string().optional().nullable(),
  roleEn: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  extension: z.string().optional().nullable(),
});

const UpdateContactSchema = CreateContactSchema.partial();

function getTenantId(req: any): number {
  return (
    Number(req.query?.propertyId) ||
    Number(req.body?.propertyId) ||
    Number((req.session as any)?.propertyId) ||
    0
  );
}

// GET all contacts for a property
router.get(
  "/portal-contacts",
  requirePermission("portal_content", "view"),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف العقار مطلوب",
        messageEn: "propertyId required",
      });
      return;
    }

    const contacts = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .select()
        .from(portalContactsTable)
        .orderBy(portalContactsTable.createdAt);
    });

    res.json({ success: true, contacts });
  },
);

// POST create a new contact
router.post(
  "/portal-contacts",
  requirePermission("portal_content", "create"),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف العقار مطلوب",
        messageEn: "propertyId required",
      });
      return;
    }

    const parsed = CreateContactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        ...zodErrorFields(parsed.error, req, "message"),
      });
      return;
    }

    const sanitized = sanitizeFields(parsed.data, [
      "nameAr",
      "nameEn",
      "roleAr",
      "roleEn",
      "phone",
      "email",
      "extension",
    ]);

    const [created] = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .insert(portalContactsTable)
        .values({
          propertyId,
          nameAr: sanitized.nameAr,
          nameEn: sanitized.nameEn,
          roleAr: sanitized.roleAr || null,
          roleEn: sanitized.roleEn || null,
          phone: sanitized.phone || null,
          email: sanitized.email || null,
          extension: sanitized.extension || null,
        })
        .returning();
    });

    res.json({ success: true, contact: created });
  },
);

// PUT update a contact
router.put(
  "/portal-contacts/:id",
  requirePermission("portal_content", "edit"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف العقار مطلوب",
        messageEn: "propertyId required",
      });
      return;
    }

    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({
        success: false,
        message: "المعرّف مطلوب",
        messageEn: "id required",
      });
      return;
    }

    const parsed = UpdateContactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        ...zodErrorFields(parsed.error, req, "message"),
      });
      return;
    }

    const sanitized = sanitizeFields(parsed.data, [
      "nameAr",
      "nameEn",
      "roleAr",
      "roleEn",
      "phone",
      "email",
      "extension",
    ]);

    const [updated] = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .update(portalContactsTable)
        .set({
          nameAr: sanitized.nameAr,
          nameEn: sanitized.nameEn,
          roleAr: sanitized.roleAr || null,
          roleEn: sanitized.roleEn || null,
          phone: sanitized.phone || null,
          email: sanitized.email || null,
          extension: sanitized.extension || null,
        })
        .where(eq(portalContactsTable.id, id))
        .returning();
    });

    res.json({ success: true, contact: updated });
  },
);

// DELETE a contact
router.delete(
  "/portal-contacts/:id",
  requirePermission("portal_content", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف العقار مطلوب",
        messageEn: "propertyId required",
      });
      return;
    }

    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({
        success: false,
        message: "المعرّف مطلوب",
        messageEn: "id required",
      });
      return;
    }

    await withTenant(propertyId, async (tenantDb) => {
      await tenantDb
        .delete(portalContactsTable)
        .where(eq(portalContactsTable.id, id));
    });

    res.json({ success: true });
  },
);

export default router;
