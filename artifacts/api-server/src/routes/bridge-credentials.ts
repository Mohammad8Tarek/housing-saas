/**
 * Hotek PMS bridge credentials.
 *
 * A bridge PC belongs to one property, so every credential is issued for one
 * property and only that property's bridge can use it. The plaintext secret is
 * returned exactly once, at issue time; the database keeps only its hash, and
 * revoking is a soft delete so a leaked secret can be killed immediately.
 *
 * Every route here is super-admin only: a property admin cannot mint a
 * credential that reaches another property's PMS feed.
 */
import { Router } from "express";
import { z } from "zod/v4";
import { requireSuperAdmin } from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import {
  issueBridgeCredential,
  listBridgeCredentials,
  revokeBridgeCredential,
} from "../lib/bridge-credentials.js";
import { logActivity } from "../lib/activity-logger.js";
import { su } from "../lib/request-utils.js";
import { logger } from "../lib/logger.js";

const router: Router = Router();

const IssueBridgeCredentialBody = z.object({
  propertyId: z.coerce.number().int().positive(),
  label: z.string().trim().max(80).optional(),
});

router.get(
  "/bridge-credentials",
  requireSuperAdmin(),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number(req.query["propertyId"]) || undefined;
      const rows = await listBridgeCredentials(propertyId);
      res.json({
        credentials: rows.map((r: any) => ({
          id: Number(r.id),
          propertyId: Number(r.property_id),
          propertyName: r.property_name ?? null,
          label: r.label,
          secretPrefix: r.secret_prefix,
          createdBy: r.created_by,
          createdAt: r.created_at,
          lastUsedAt: r.last_used_at,
          revokedAt: r.revoked_at,
          revoked: Boolean(r.revoked_at),
        })),
      });
    } catch (err: any) {
      logger.error({ err }, "[bridge-credentials/list] Error");
      res
        .status(500)
        .json({
          error: "Failed to list bridge credentials",
          errorAr: "تعذّر عرض بيانات اعتماد الجسر",
        });
    }
  },
);

router.post(
  "/bridge-credentials",
  requireSuperAdmin(),
  validate({ body: IssueBridgeCredentialBody }),
  async (req, res): Promise<void> => {
    try {
      const { propertyId, label } = req.body;
      const actor = su(req);
      const issued = await issueBridgeCredential({
        propertyId,
        label,
        createdBy: actor.username,
      });
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إصدار مفتاح جسر Hotek",
        actionType: "CREATE",
        module: "settings",
        entityType: "bridge_credential",
        entityId: issued.id,
      });
      // The only time the plaintext secret is ever returned.
      res.status(201).json({
        id: issued.id,
        propertyId: issued.propertyId,
        label: issued.label,
        secret: issued.secret,
        note: "Store this secret on the bridge PC now. It cannot be shown again.",
      });
    } catch (err: any) {
      logger.error({ err }, "[bridge-credentials/issue] Error");
      res
        .status(500)
        .json({
          error: "Failed to issue bridge credential",
          errorAr: "تعذّر إصدار بيانات اعتماد الجسر",
        });
    }
  },
);

router.delete(
  "/bridge-credentials/:id",
  requireSuperAdmin(),
  async (req, res): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!(id > 0)) {
        res
          .status(400)
          .json({
            error: "Invalid credential id",
            errorAr: "معرّف بيانات الاعتماد غير صالح",
          });
        return;
      }
      const revoked = await revokeBridgeCredential(id);
      if (!revoked) {
        res
          .status(404)
          .json({
            error: "Credential not found or already revoked",
            errorAr: "بيانات الاعتماد غير موجودة أو ملغاة",
          });
        return;
      }
      const actor = su(req);
      await logActivity({
        req,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إلغاء مفتاح جسر Hotek",
        actionType: "UPDATE",
        module: "settings",
        entityType: "bridge_credential",
        entityId: id,
      });
      res.json({ ok: true, id, revoked: true });
    } catch (err: any) {
      logger.error({ err }, "[bridge-credentials/revoke] Error");
      res
        .status(500)
        .json({
          error: "Failed to revoke bridge credential",
          errorAr: "تعذّر إلغاء بيانات الاعتماد",
        });
    }
  },
);

export default router;
