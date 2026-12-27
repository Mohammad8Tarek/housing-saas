/**
 * Store requisitions — a department asking the store for consumables or spares.
 *
 * The document is the point: a department raises it with lines, a department
 * and a cost centre, someone else approves it, and only an approved
 * requisition can move the stock. The manual stock move stays for corrections
 * and count adjustments; it is no longer how the everyday ask happens.
 *
 * The approval trail is the same shape the purchase request keeps: one row per
 * step, so who asked, who approved and who refused (and why) survives the
 * status field.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  storeRequisitionsTable,
  storeRequisitionItemsTable,
  storeRequisitionApprovalsTable,
  storeItemsTable,
  storeLocationsTable,
  costCentersTable,
} from "@workspace/db";
import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf, isSystemAdmin, money, num } from "../procurement/shared.js";
import {
  logRefusedMoves,
  postStockMove,
  type StockMoveResult,
} from "./shared.js";

const router: Router = Router();

/** A refusal the screen can show: Arabic first, the English beside it. */
function refuse(
  res: Response,
  status: number,
  message: string,
  messageEn: string,
): void {
  res.status(status).json({ success: false, message, messageEn });
}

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

/** SR-2026-0001 — the document's own reference, like PR/PO/GRN elsewhere. */
function requisitionNumber(id: number): string {
  const year = new Date().getFullYear();
  return `SR-${year}-${String(id).padStart(4, "0")}`;
}

const ListQuery = z
  .object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().optional(),
    status: z.string().optional(),
    department: z.string().optional(),
    search: z.string().optional(),
  })
  .passthrough();

const LineBody = z.object({
  itemId: z.coerce.number().int().positive(),
  locationId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().positive(),
  notes: z.string().optional(),
});

const CreateBody = z
  .object({
    department: z.string().min(1),
    costCenterId: z.coerce.number().int().positive().optional().nullable(),
    notes: z.string().optional(),
    lines: z.array(LineBody).min(1),
  })
  .passthrough();

const UpdateBody = z
  .object({
    department: z.string().min(1).optional(),
    costCenterId: z.coerce.number().int().positive().optional().nullable(),
    notes: z.string().optional(),
    lines: z.array(LineBody).min(1).optional(),
  })
  .passthrough();

const NoteBody = z.object({ note: z.string().optional() }).passthrough();
const RejectBody = z.object({ reason: z.string().optional() }).passthrough();

// ─── List ─────────────────────────────────────────────────────────────────

router.get(
  "/",
  requirePermission("inventory", "view"),
  validate({ query: ListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
      const offset = (page - 1) * limit;
      const status = String(req.query.status ?? "").trim();
      const department = String(req.query.department ?? "").trim();
      const search = String(req.query.search ?? "").trim();

      const { data, total } = await withTenant(propertyId, async (tenantDb) => {
        const conditions: SQL[] = [];
        if (status && status !== "all")
          conditions.push(eq(storeRequisitionsTable.status, status));
        if (department)
          conditions.push(eq(storeRequisitionsTable.department, department));
        if (search) {
          const term = `%${search}%`;
          conditions.push(
            or(
              ilike(storeRequisitionsTable.requisitionNumber, term),
              ilike(storeRequisitionsTable.department, term),
              ilike(storeRequisitionsTable.notes, term),
            ) as SQL,
          );
        }
        const whereClause = conditions.length ? and(...conditions) : undefined;

        const [countRow] = await tenantDb
          .select({ val: count() })
          .from(storeRequisitionsTable)
          .where(whereClause);

        const rows = await tenantDb
          .select({
            id: storeRequisitionsTable.id,
            requisitionNumber: storeRequisitionsTable.requisitionNumber,
            department: storeRequisitionsTable.department,
            costCenterId: storeRequisitionsTable.costCenterId,
            costCenterName: costCentersTable.nameAr,
            status: storeRequisitionsTable.status,
            notes: storeRequisitionsTable.notes,
            requestedByName: storeRequisitionsTable.requestedByName,
            approvedByName: storeRequisitionsTable.approvedByName,
            issuedAt: storeRequisitionsTable.issuedAt,
            createdAt: storeRequisitionsTable.createdAt,
          })
          .from(storeRequisitionsTable)
          .leftJoin(
            costCentersTable,
            eq(storeRequisitionsTable.costCenterId, costCentersTable.id),
          )
          .where(whereClause)
          .orderBy(desc(storeRequisitionsTable.id))
          .limit(limit)
          .offset(offset);

        return { data: rows, total: Number(countRow?.val ?? 0) };
      });

      res.json({
        success: true,
        data,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── One requisition ──────────────────────────────────────────────────────

router.get(
  "/:id",
  requirePermission("inventory", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const payload = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select({
            requisition: storeRequisitionsTable,
            costCenterName: costCentersTable.nameAr,
          })
          .from(storeRequisitionsTable)
          .leftJoin(
            costCentersTable,
            eq(storeRequisitionsTable.costCenterId, costCentersTable.id),
          )
          .where(eq(storeRequisitionsTable.id, id));
        if (!header) return null;

        const items = await tenantDb
          .select({
            id: storeRequisitionItemsTable.id,
            itemId: storeRequisitionItemsTable.itemId,
            itemCode: storeItemsTable.code,
            itemName: storeItemsTable.name,
            itemNameAr: storeItemsTable.nameAr,
            unit: storeItemsTable.unit,
            locationId: storeRequisitionItemsTable.locationId,
            locationName: storeLocationsTable.name,
            locationNameAr: storeLocationsTable.nameAr,
            quantity: storeRequisitionItemsTable.quantity,
            issuedQuantity: storeRequisitionItemsTable.issuedQuantity,
            notes: storeRequisitionItemsTable.notes,
          })
          .from(storeRequisitionItemsTable)
          .leftJoin(
            storeItemsTable,
            eq(storeRequisitionItemsTable.itemId, storeItemsTable.id),
          )
          .leftJoin(
            storeLocationsTable,
            eq(storeRequisitionItemsTable.locationId, storeLocationsTable.id),
          )
          .where(eq(storeRequisitionItemsTable.requisitionId, id))
          .orderBy(storeRequisitionItemsTable.sortOrder);

        const approvals = await tenantDb
          .select()
          .from(storeRequisitionApprovalsTable)
          .where(eq(storeRequisitionApprovalsTable.requisitionId, id))
          .orderBy(storeRequisitionApprovalsTable.id);

        return {
          ...header.requisition,
          costCenterName: header.costCenterName,
          items,
          approvals,
        };
      });

      if (!payload) {
        res.status(404).json({
          success: false,
          message: "طلب الصرف غير موجود",
          messageEn: "Store requisition not found",
        });
        return;
      }
      res.json({ success: true, data: payload });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Create ───────────────────────────────────────────────────────────────

router.post(
  "/",
  requirePermission("inventory", "create"),
  validate({ body: CreateBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as z.infer<typeof CreateBody>;
      const actor = actorOf(req);

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(storeRequisitionsTable)
          .values({
            department: body.department.trim(),
            costCenterId: body.costCenterId ?? null,
            notes: body.notes ?? "",
            status: "draft",
            requestedByUserId: actor.userId,
            requestedByName: actor.name,
          })
          .returning();

        const number = requisitionNumber(row.id);
        await tenantDb
          .update(storeRequisitionsTable)
          .set({ requisitionNumber: number })
          .where(eq(storeRequisitionsTable.id, row.id));

        await tenantDb.insert(storeRequisitionItemsTable).values(
          body.lines.map((line, index) => ({
            requisitionId: row.id,
            itemId: line.itemId,
            locationId: line.locationId,
            quantity: money(line.quantity),
            notes: line.notes ?? "",
            sortOrder: index,
          })),
        );

        return { ...row, requisitionNumber: number };
      });

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Created store requisition ${created.requisitionNumber}`,
        module: "inventory",
        entityType: "store_requisition",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Edit a draft, or correct a rejected one ─────────────────────────────────────────────────────────

router.patch(
  "/:id",
  requirePermission("inventory", "edit"),
  validate({ params: IdParams, body: UpdateBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as z.infer<typeof UpdateBody>;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(storeRequisitionsTable)
          .where(eq(storeRequisitionsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "draft" && header.status !== "rejected")
          return { error: "bad_status" as const };

        const [updated] = await tenantDb
          .update(storeRequisitionsTable)
          .set({
            department: body.department?.trim() ?? header.department,
            costCenterId:
              body.costCenterId === undefined
                ? header.costCenterId
                : body.costCenterId,
            notes: body.notes ?? header.notes,
            updatedAt: new Date(),
          })
          .where(eq(storeRequisitionsTable.id, id))
          .returning();

        if (body.lines) {
          await tenantDb
            .delete(storeRequisitionItemsTable)
            .where(eq(storeRequisitionItemsTable.requisitionId, id));
          await tenantDb.insert(storeRequisitionItemsTable).values(
            body.lines.map((line, index) => ({
              requisitionId: id,
              itemId: line.itemId,
              locationId: line.locationId,
              quantity: money(line.quantity),
              notes: line.notes ?? "",
              sortOrder: index,
            })),
          );
        }

        return { request: updated };
      });

      if ("error" in result) {
        const map: Record<string, [number, string, string]> = {
          not_found: [
            404,
            "طلب الصرف غير موجود",
            "Store requisition not found",
          ],
          bad_status: [
            409,
            "التعديل متاح للمسودة أو للطلب المرفوض فقط",
            "Only a draft or a rejected requisition can be edited",
          ],
        };
        const [status, message, messageEn] = map[result.error as string] ?? [
          400,
          "تعذّر تنفيذ الطلب",
          "The request could not be completed",
        ];
        refuse(res, status, message, messageEn);
        return;
      }

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Submit ───────────────────────────────────────────────────────────────

router.post(
  "/:id/submit",
  requirePermission("inventory", "create"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(storeRequisitionsTable)
          .where(eq(storeRequisitionsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "draft" && header.status !== "rejected")
          return { error: "bad_status" as const };

        const [lineCount] = await tenantDb
          .select({ val: count() })
          .from(storeRequisitionItemsTable)
          .where(eq(storeRequisitionItemsTable.requisitionId, id));
        if (Number(lineCount?.val ?? 0) === 0)
          return { error: "no_lines" as const };

        const [updated] = await tenantDb
          .update(storeRequisitionsTable)
          .set({
            status: "submitted",
            submittedAt: new Date(),
            rejectionReason: "",
            updatedAt: new Date(),
          })
          .where(eq(storeRequisitionsTable.id, id))
          .returning();

        await tenantDb.insert(storeRequisitionApprovalsTable).values({
          requisitionId: id,
          action: "submitted",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: "",
        });

        return { request: updated };
      });

      if ("error" in result) {
        const map: Record<string, [number, string, string]> = {
          not_found: [
            404,
            "طلب الصرف غير موجود",
            "Store requisition not found",
          ],
          bad_status: [
            409,
            "لا يمكن إرسال الطلب إلا وهو مسودة أو مرفوض",
            "Only a draft or rejected requisition can be submitted",
          ],
          no_lines: [
            400,
            "أضف صنفاً واحداً على الأقل",
            "Add at least one line",
          ],
        };
        const [status, message, messageEn] = map[result.error as string] ?? [
          400,
          "تعذّر تنفيذ الطلب",
          "The request could not be completed",
        ];
        refuse(res, status, message, messageEn);
        return;
      }

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Approve ──────────────────────────────────────────────────────────────

router.post(
  "/:id/approve",
  requirePermission("inventory", "edit"),
  validate({ params: IdParams, body: NoteBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(storeRequisitionsTable)
          .where(eq(storeRequisitionsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "submitted")
          return { error: "bad_status" as const };

        // Nobody approves the requisition they raised; a system admin is the
        // documented exception, the same rule the purchase request follows.
        if (
          !isSystemAdmin(req) &&
          header.requestedByUserId &&
          header.requestedByUserId === actor.userId
        ) {
          return { error: "self_approval" as const };
        }

        const [updated] = await tenantDb
          .update(storeRequisitionsTable)
          .set({
            status: "approved",
            approvedAt: new Date(),
            approvedByUserId: actor.userId,
            approvedByName: actor.name,
            updatedAt: new Date(),
          })
          .where(eq(storeRequisitionsTable.id, id))
          .returning();

        await tenantDb.insert(storeRequisitionApprovalsTable).values({
          requisitionId: id,
          action: "approved",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: String((req.body as any)?.note ?? "").trim(),
        });

        return { request: updated };
      });

      if ("error" in result) {
        const map: Record<string, [number, string, string]> = {
          not_found: [
            404,
            "طلب الصرف غير موجود",
            "Store requisition not found",
          ],
          bad_status: [
            409,
            "لا يمكن اعتماد طلب إلا وهو مُرسل",
            "Only a submitted requisition can be approved",
          ],
          self_approval: [
            409,
            "لا يعتمد الطلب من قام بإنشائه",
            "A requisition cannot be approved by whoever raised it",
          ],
        };
        const [status, message, messageEn] = map[result.error as string] ?? [
          400,
          "تعذّر تنفيذ الطلب",
          "The request could not be completed",
        ];
        refuse(res, status, message, messageEn);
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Approved store requisition ${result.request.requisitionNumber ?? id}`,
        module: "inventory",
        entityType: "store_requisition",
        entityId: id,
      });

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Reject ───────────────────────────────────────────────────────────────

router.post(
  "/:id/reject",
  requirePermission("inventory", "edit"),
  validate({ params: IdParams, body: RejectBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);
      const reason = String((req.body as any)?.reason ?? "").trim();

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(storeRequisitionsTable)
          .where(eq(storeRequisitionsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "submitted")
          return { error: "bad_status" as const };

        const [updated] = await tenantDb
          .update(storeRequisitionsTable)
          .set({
            status: "rejected",
            rejectedAt: new Date(),
            rejectedByName: actor.name,
            rejectionReason: reason,
            updatedAt: new Date(),
          })
          .where(eq(storeRequisitionsTable.id, id))
          .returning();

        await tenantDb.insert(storeRequisitionApprovalsTable).values({
          requisitionId: id,
          action: "rejected",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: reason,
        });

        return { request: updated };
      });

      if ("error" in result) {
        const map: Record<string, [number, string, string]> = {
          not_found: [
            404,
            "طلب الصرف غير موجود",
            "Store requisition not found",
          ],
          bad_status: [
            409,
            "لا يمكن رفض طلب إلا وهو مُرسل",
            "Only a submitted requisition can be rejected",
          ],
        };
        const [status, message, messageEn] = map[result.error as string] ?? [
          400,
          "تعذّر تنفيذ الطلب",
          "The request could not be completed",
        ];
        refuse(res, status, message, messageEn);
        return;
      }

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Issue the stock ──────────────────────────────────────────────────────

class IssueRefused extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

router.post(
  "/:id/issue",
  requirePermission("inventory", "issue"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(storeRequisitionsTable)
          .where(eq(storeRequisitionsTable.id, id))
          // Two presses at once must not issue the same requisition twice.
          .for("update");
        if (!header) return { error: "not_found" as const };
        // The whole point: stock leaves the store only against an approved
        // requisition, never against a draft someone is still writing.
        if (header.status !== "approved")
          return { error: "not_approved" as const };

        const lines = await tenantDb
          .select()
          .from(storeRequisitionItemsTable)
          .where(eq(storeRequisitionItemsTable.requisitionId, id))
          .orderBy(storeRequisitionItemsTable.sortOrder);
        if (lines.length === 0) return { error: "no_lines" as const };

        const moves: Array<{ itemId: number; quantity: number }> = [];
        const stock: Array<Extract<StockMoveResult, { ok: true }>> = [];
        for (const line of lines) {
          const quantity = num(line.quantity);
          if (quantity <= 0) continue;
          const posted = await postStockMove(tenantDb, {
            itemId: line.itemId,
            locationId: line.locationId,
            kind: "issue",
            quantity: -Math.abs(quantity),
            referenceType: "requisition",
            referenceId: id,
            referenceNumber: header.requisitionNumber ?? "",
            department: header.department,
            costCenterId: header.costCenterId ?? null,
            notes: header.notes,
            actor,
          });
          if (!posted.ok) {
            // Thrown, not returned: the lines before this one already left the
            // store in this transaction and have to come back with it.
            throw new IssueRefused(posted.error as string);
          }
          await tenantDb
            .update(storeRequisitionItemsTable)
            .set({ issuedQuantity: money(quantity) })
            .where(eq(storeRequisitionItemsTable.id, line.id));
          moves.push({ itemId: line.itemId, quantity });
          stock.push(posted);
        }

        const [updated] = await tenantDb
          .update(storeRequisitionsTable)
          .set({
            status: "issued",
            issuedAt: new Date(),
            issuedByName: actor.name,
            updatedAt: new Date(),
          })
          .where(eq(storeRequisitionsTable.id, id))
          .returning();

        await tenantDb.insert(storeRequisitionApprovalsTable).values({
          requisitionId: id,
          action: "issued",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: "",
        });

        return { request: updated, moves, stock };
      }).catch((err: unknown) => {
        if (err instanceof IssueRefused) return { error: err.reason };
        throw err;
      });

      if ("error" in result) {
        const map: Record<string, [number, string, string]> = {
          not_found: [404, "المستند غير موجود", "Store requisition not found"],
          not_approved: [
            409,
            "لا يمكن صرف المخزون إلا بطلب معتمد",
            "Only an approved requisition can issue stock",
          ],
          no_lines: [
            400,
            "أضف صنفاً واحداً على الأقل",
            "Add at least one line",
          ],
          insufficient_stock: [
            409,
            "الكمية المتاحة في المخزن لا تكفي",
            "There is not enough stock on hand",
          ],
          bad_quantity: [400, "الكمية غير صحيحة", "The quantity is not valid"],
        };
        const [status, message, messageEn] = map[result.error as string] ?? [
          400,
          "تعذّر صرف المخزون",
          "The stock could not be issued",
        ];
        refuse(res, status, message, messageEn);
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Issued store requisition ${result.request.requisitionNumber ?? id}`,
        module: "inventory",
        entityType: "store_requisition",
        entityId: id,
      });

      await logRefusedMoves(
        { req, propertyId, username: actor.name, userId: actor.userId },
        result.stock,
      );

      res.json({
        success: true,
        data: result.request,
        moves: result.moves,
        ledger: result.stock.find((one) => one.ledger?.posted === false)
          ?.ledger,
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
