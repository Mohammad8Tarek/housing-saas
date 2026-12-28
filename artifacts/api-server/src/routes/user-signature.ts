import { canActOnUser } from "../lib/user-access.js";
import { optimizeImageDataUrl } from "../lib/image-optimize.js";
import { Router } from "express";
import { pool } from "@workspace/db";
import { logActivity } from "../lib/activity-logger.js";
import { z } from "zod/v4";
import { loadAuthUser, hasPermission } from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import { IdParams } from "../validation/schemas.js";
import { logger } from "../lib/logger.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

// All signature routes require an authenticated session.
router.use("/users", (req, res, next) => {
  if (!Number((req.session as any)?.userId)) {
    res.status(401).json({
      success: false,
      message: "لم يتم تسجيل الدخول",
      messageEn: "Not authenticated",
    });
    return;
  }
  next();
});

const SIGNATURE_DATA_RE = /^data:image\/(?:png|jpe?g);base64,[A-Za-z0-9+/=]+$/i;
const MAX_SIGNATURE_LENGTH = 5 * 1024 * 1024; // 5MB as base64 string to allow higher-res PNGs

const UploadSignatureBody = z.object({
  signatureImage: z.string().min(1, "Signature image is required"),
});

function su(req: any) {
  const s = req.session ?? {};
  return {
    userId: s.userId,
    propertyId: s.propertyId,
    username: s.username,
    userRole: Array.isArray(s.userRole) ? s.userRole[0] : s.userRole || "",
    isSystemAdmin: !!s.isSystemAdmin,
  };
}

async function targetAllowed(
  actor: any,
  targetUserId: number,
  mode: "view" | "manage",
): Promise<boolean> {
  const rows = await pool.query(
    "SELECT id, roles, property_id, property_ids FROM public.users WHERE id = $1",
    [targetUserId],
  );
  const r = rows.rows[0];
  const target = r && {
    id: r.id,
    roles: r.roles,
    propertyId: r.property_id,
    propertyIds: r.property_ids,
  };
  return !!target && canActOnUser(actor, target, mode);
}

router.get("/users/me/signature", async (req, res): Promise<void> => {
  const user = su(req);
  try {
    const rows = await pool.query(
      "SELECT signature_image_url, uploaded_at FROM public.user_signatures WHERE user_id = $1",
      [user.userId],
    );
    if (rows.rows.length === 0) {
      res.json({ signatureImageUrl: null, uploadedAt: null });
      return;
    }
    res.json({
      signatureImageUrl: rows.rows[0].signature_image_url,
      uploadedAt: rows.rows[0].uploaded_at,
    });
  } catch {
    logger.error("user-signature: database error");
    res.status(500).json({
      success: false,
      message: "Failed to load signature",
      messageAr: "تعذّر تحميل التوقيع",
    });
  }
});

router.post("/users/me/signature", async (req, res): Promise<void> => {
  const user = su(req);
  try {
    const parsed = UploadSignatureBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        ...zodErrorFields(parsed.error, req, "message"),
      });
      return;
    }

    let { signatureImage } = parsed.data;

    if (!SIGNATURE_DATA_RE.test(signatureImage)) {
      res.status(400).json({
        success: false,
        message: "صيغة الصورة يجب أن تكون PNG أو JPEG",
        messageEn: "Must be a PNG or JPEG image encoded as a data URL",
      });
      return;
    }

    if (signatureImage.length > MAX_SIGNATURE_LENGTH) {
      res.status(400).json({
        success: false,
        message: "حجم صورة التوقيع يجب أن يكون أقل من 5 ميجابايت",
        messageEn: "Signature image must be under 5MB",
      });
      return;
    }

    // Stored copy only: max 1600px wide, WebP q80.
    signatureImage = await optimizeImageDataUrl(signatureImage);

    const existing = await pool.query(
      "SELECT id FROM public.user_signatures WHERE user_id = $1",
      [user.userId],
    );

    if (existing.rows.length > 0) {
      await pool.query(
        "UPDATE public.user_signatures SET signature_image_url = $1, updated_at = NOW() WHERE user_id = $2",
        [signatureImage, user.userId],
      );
    } else {
      await pool.query(
        "INSERT INTO public.user_signatures (user_id, signature_image_url) VALUES ($1, $2)",
        [user.userId, signatureImage],
      );
    }

    await logActivity({
      req,
      propertyId: user.propertyId ?? 0,
      username: user.username,
      userId: user.userId,
      userRole: user.userRole,
      action: "SIGNATURE_UPLOADED",
      actionType: "UPDATE",
      module: "users",
      severity: "info",
      details: "User uploaded/replaced signature image",
    });

    res.json({
      success: true,
      message: "Signature saved",
      messageAr: "تم حفظ التوقيع",
    });
  } catch {
    logger.error("user-signature: database error");
    res.status(500).json({
      success: false,
      message: "Failed to save signature",
      messageAr: "تعذّر حفظ التوقيع",
    });
  }
});

router.get(
  "/users/:id/signature",
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const admin = su(req);
    const targetUserId = parseInt(String(req.params.id));
    if (!Number.isFinite(targetUserId)) {
      res.status(400).json({
        success: false,
        message: "معرّف غير صالح",
        messageEn: "Invalid id",
      });
      return;
    }
    const authUser = await loadAuthUser(req, res);
    const canView =
      admin.isSystemAdmin ||
      targetUserId === admin.userId ||
      (authUser
        ? hasPermission(authUser, "users", "view") &&
          (await targetAllowed(authUser, targetUserId, "view"))
        : false);
    if (!canView) {
      res.status(403).json({
        success: false,
        message: "عرض توقيعات المستخدمين متاح لمدير النظام أو المدير المخوّل",
        messageEn:
          "Only system admins or authorized managers can view user signatures",
      });
      return;
    }

    try {
      const rows = await pool.query(
        "SELECT signature_image_url, uploaded_at FROM public.user_signatures WHERE user_id = $1",
        [targetUserId],
      );
      if (rows.rows.length === 0) {
        res.json({ signatureImageUrl: null, uploadedAt: null });
        return;
      }
      res.json({
        signatureImageUrl: rows.rows[0].signature_image_url,
        uploadedAt: rows.rows[0].uploaded_at,
      });
    } catch {
      logger.error("user-signature: database error");
      res.status(500).json({
        success: false,
        message: "Failed to load signature",
        messageAr: "تعذّر تحميل التوقيع",
      });
    }
  },
);

router.post(
  "/users/:id/signature",
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const admin = su(req);
    const targetUserId = parseInt(String(req.params.id));
    if (!Number.isFinite(targetUserId)) {
      res.status(400).json({
        success: false,
        message: "معرّف غير صالح",
        messageEn: "Invalid id",
      });
      return;
    }
    const isSelf = targetUserId === admin.userId;
    const authUser = await loadAuthUser(req, res);
    // Another user's signature: only for users this actor may manage (not
    // admins / super admins, same property), so approvals cannot be forged.
    const canEdit =
      admin.isSystemAdmin ||
      isSelf ||
      (authUser
        ? hasPermission(authUser, "users", "edit") &&
          (await targetAllowed(authUser, targetUserId, "manage"))
        : false);
    if (!canEdit) {
      res.status(403).json({
        success: false,
        message: "رفع توقيع لمستخدم آخر متاح لمدير النظام أو المدير المخوّل",
        messageEn:
          "Only system admins or authorized managers can upload signatures for users",
      });
      return;
    }

    try {
      const parsed = UploadSignatureBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          ...zodErrorFields(parsed.error, req, "message"),
        });
        return;
      }

      let { signatureImage } = parsed.data;

      if (!SIGNATURE_DATA_RE.test(signatureImage)) {
        res.status(400).json({
          success: false,
          message: "صيغة الصورة يجب أن تكون PNG أو JPEG",
          messageEn: "Must be a PNG or JPEG image encoded as a data URL",
        });
        return;
      }

      if (signatureImage.length > MAX_SIGNATURE_LENGTH) {
        res.status(400).json({
          success: false,
          message: "حجم صورة التوقيع يجب أن يكون أقل من 5 ميجابايت",
          messageEn: "Signature image must be under 5MB",
        });
        return;
      }

      // Stored copy only: max 1600px wide, WebP q80.
      signatureImage = await optimizeImageDataUrl(signatureImage);

      const existing = await pool.query(
        "SELECT id FROM public.user_signatures WHERE user_id = $1",
        [targetUserId],
      );

      if (existing.rows.length > 0) {
        await pool.query(
          "UPDATE public.user_signatures SET signature_image_url = $1, updated_at = NOW() WHERE user_id = $2",
          [signatureImage, targetUserId],
        );
      } else {
        await pool.query(
          "INSERT INTO public.user_signatures (user_id, signature_image_url) VALUES ($1, $2)",
          [targetUserId, signatureImage],
        );
      }

      await logActivity({
        req,
        propertyId: admin.propertyId ?? 0,
        username: admin.username,
        userId: admin.userId,
        userRole: admin.userRole,
        action: "SIGNATURE_UPLOADED_BY_ADMIN",
        actionType: "UPDATE",
        module: "users",
        severity: "info",
        details: `Admin uploaded/replaced signature image for user ${targetUserId}`,
      });

      res.json({
        success: true,
        message: "Signature saved",
        messageAr: "تم حفظ التوقيع",
      });
    } catch {
      logger.error("user-signature: database error");
      res.status(500).json({
        success: false,
        message: "Failed to save signature",
        messageAr: "تعذّر حفظ التوقيع",
      });
    }
  },
);

router.delete("/users/me/signature", async (req, res): Promise<void> => {
  const user = su(req);
  try {
    await pool.query("DELETE FROM public.user_signatures WHERE user_id = $1", [
      user.userId,
    ]);
    res.json({
      success: true,
      message: "Signature deleted",
      messageAr: "تم حذف التوقيع",
    });
  } catch {
    res.status(500).json({
      success: false,
      message: "Failed to delete signature",
      messageAr: "تعذّر حذف التوقيع",
    });
  }
});

router.delete(
  "/users/:id/signature",
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const admin = su(req);
    const targetUserId = parseInt(String(req.params.id));
    if (!Number.isFinite(targetUserId)) {
      res.status(400).json({
        success: false,
        message: "معرّف غير صالح",
        messageEn: "Invalid id",
      });
      return;
    }
    const isSelf = targetUserId === admin.userId;
    const authUser = await loadAuthUser(req, res);
    // Another user's signature: only for users this actor may manage (not
    // admins / super admins, same property), so approvals cannot be forged.
    const canDelete =
      admin.isSystemAdmin ||
      isSelf ||
      (authUser
        ? hasPermission(authUser, "users", "edit") &&
          (await targetAllowed(authUser, targetUserId, "manage"))
        : false);
    if (!canDelete) {
      res.status(403).json({
        success: false,
        message: "حذف توقيع مستخدم آخر متاح لمدير النظام أو المدير المخوّل",
        messageEn:
          "Only system admins or authorized managers can delete signatures for other users",
      });
      return;
    }
    try {
      await pool.query(
        "DELETE FROM public.user_signatures WHERE user_id = $1",
        [targetUserId],
      );
      await logActivity({
        req,
        propertyId: admin.propertyId ?? 0,
        username: admin.username,
        userId: admin.userId,
        userRole: admin.userRole,
        action: "SIGNATURE_DELETED_BY_ADMIN",
        actionType: "DELETE",
        module: "users",
        severity: "info",
        details: `Signature deleted for user ${targetUserId}`,
      });
      res.json({
        success: true,
        message: "Signature deleted",
        messageAr: "تم حذف التوقيع",
      });
    } catch {
      res.status(500).json({
        success: false,
        message: "Failed to delete signature",
        messageAr: "تعذّر حذف التوقيع",
      });
    }
  },
);

export default router;
