/**
 * HR · the papers filed against one person.
 *
 * A personnel file is not only fields: there is a photo, the ID card front and
 * back, the signed contract, certificates, and whatever else the property keeps.
 * They are stored the way the portal already stores a document - a data URL with
 * its type and size - so the file is viewable on the person's page and survives
 * a redeploy without a separate bucket to configure.
 *
 * The list endpoint returns metadata only; the bytes come from the single
 * document endpoint, so opening a page with ten scanned papers does not download
 * all of them first.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  hrEmployeesTable,
  hrMemberDocumentsTable,
} from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import { CreateHrDocumentBody, DocIdParams } from "../../validation/schemas.js";

const router: Router = Router();

const MAX_DATA_LENGTH = 8 * 1024 * 1024;
const KINDS = new Set([
  "photo",
  "id_front",
  "id_back",
  "contract",
  "certificate",
  "other",
]);
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف الفندق مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

function clean(value: unknown, max = 180): string {
  return String(value ?? "")
    .trim()
    .slice(0, max);
}

router.get(
  "/employees/:id/documents",
  requirePermission("hr", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const employeeId = Number(req.params.id);

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            id: hrMemberDocumentsTable.id,
            kind: hrMemberDocumentsTable.kind,
            fileName: hrMemberDocumentsTable.fileName,
            mimeType: hrMemberDocumentsTable.mimeType,
            byteSize: hrMemberDocumentsTable.byteSize,
            notes: hrMemberDocumentsTable.notes,
            uploadedByName: hrMemberDocumentsTable.uploadedByName,
            createdAt: hrMemberDocumentsTable.createdAt,
          })
          .from(hrMemberDocumentsTable)
          .where(eq(hrMemberDocumentsTable.employeeId, employeeId))
          .orderBy(
            asc(hrMemberDocumentsTable.kind),
            asc(hrMemberDocumentsTable.id),
          );
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/documents/:docId",
  requirePermission("hr", "view"),
  validate({ params: DocIdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const docId = Number(req.params.docId);

      const [row] = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select()
          .from(hrMemberDocumentsTable)
          .where(eq(hrMemberDocumentsTable.id, docId))
          .limit(1);
      });

      if (!row) {
        res.status(404).json({
          success: false,
          message: "المستند غير موجود",
          messageEn: "document not found",
        });
        return;
      }
      res.json({ success: true, data: row });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/employees/:id/documents",
  requirePermission("hr", "edit"),
  validate({ params: IdParams, body: CreateHrDocumentBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const employeeId = Number(req.params.id);

      const body = req.body as Record<string, unknown>;
      const kind = clean(body.kind, 20) || "other";
      const mimeType = clean(body.mimeType, 120);
      const dataUrl = String(body.dataUrl ?? "");

      if (!KINDS.has(kind)) {
        res.status(400).json({
          success: false,
          message: "نوع المستند غير معروف",
          messageEn: "unknown document kind",
        });
        return;
      }
      if (!ALLOWED_MIME.has(mimeType)) {
        res.status(400).json({
          success: false,
          message: "نوع المستند غير مدعوم",
          messageEn: "unsupported document type",
        });
        return;
      }
      if (dataUrl.length > MAX_DATA_LENGTH) {
        res.status(400).json({
          success: false,
          message: "حجم المستند كبير جداً",
          messageEn: "document is too large",
        });
        return;
      }
      const prefix = `data:${mimeType};base64,`;
      if (
        !dataUrl.startsWith(prefix) ||
        !/^[A-Za-z0-9+/=]+$/.test(dataUrl.slice(prefix.length))
      ) {
        res.status(400).json({
          success: false,
          message: "بيانات المستند غير صالحة",
          messageEn: "invalid document data",
        });
        return;
      }

      const actor = actorOf(req);

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [employee] = await tenantDb
          .select({ id: hrEmployeesTable.id })
          .from(hrEmployeesTable)
          .where(eq(hrEmployeesTable.id, employeeId))
          .limit(1);
        if (!employee) return null;

        const [row] = await tenantDb
          .insert(hrMemberDocumentsTable)
          .values({
            employeeId,
            kind,
            fileName: clean(body.fileName, 180) || "document",
            mimeType,
            byteSize: Number(body.byteSize ?? 0) || dataUrl.length,
            dataUrl,
            notes: clean(body.notes, 500),
            uploadedByName: actor.name,
          })
          .returning({
            id: hrMemberDocumentsTable.id,
            kind: hrMemberDocumentsTable.kind,
            fileName: hrMemberDocumentsTable.fileName,
          });
        return row;
      });

      if (!created) {
        res.status(404).json({
          success: false,
          message: "العضو غير موجود",
          messageEn: "member not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Filed document ${created.fileName} (${kind})`,
        module: "hr",
        entityType: "hr_member_document",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/documents/:docId",
  requirePermission("hr", "edit"),
  validate({ params: DocIdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const docId = Number(req.params.docId);
      const actor = actorOf(req);

      const deleted = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .delete(hrMemberDocumentsTable)
          .where(eq(hrMemberDocumentsTable.id, docId))
          .returning({
            id: hrMemberDocumentsTable.id,
            fileName: hrMemberDocumentsTable.fileName,
          });
        return row ?? null;
      });

      if (!deleted) {
        res.status(404).json({
          success: false,
          message: "المستند غير موجود",
          messageEn: "document not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Removed document ${deleted.fileName}`,
        module: "hr",
        entityType: "hr_member_document",
        entityId: deleted.id,
      });

      res.json({ success: true, data: deleted });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
