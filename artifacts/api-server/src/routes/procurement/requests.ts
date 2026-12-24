/**
 * Procurement — purchase requests and their approval.
 *
 * A request is raised by anyone with `procurement.create`, submitted for
 * approval, then approved or rejected by someone with `procurement.approve`.
 * An approved request is turned into a purchase order that keeps the link back
 * to the request and to every request line, so the numbers can be followed from
 * "we asked for 10 fans" to "we paid for 10 fans".
 *
 * Statuses: draft -> submitted -> approved | rejected, then approved -> converted.
 */
import { currencyOf, rateOn, requireRate } from "../../lib/exchange.js";
import { hotelToday } from "../../lib/business-date.js";
import { readControls } from "../../lib/controls.js";
import { Refusal } from "../../lib/refusal.js";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  purchaseRequestsTable,
  purchaseRequestApprovalsTable,
  purchaseRequestItemsTable,
  purchaseOrdersTable,
  purchaseOrderItemsTable,
  suppliersTable,
  costCentersTable,
} from "@workspace/db";
import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  ApprovePurchaseRequestBody,
  ConvertPurchaseRequestBody,
  CreatePurchaseRequestBody,
  ListProcurementQuery,
  RejectPurchaseRequestBody,
  UpdatePurchaseRequestBody,
} from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { toCsv } from "../../lib/csv.js";
import {
  inactiveSupplierRefusal,
  actorOf,
  documentNumber,
  isSystemAdmin,
  lineTotal,
  money,
  num,
  sumLines,
} from "./shared.js";

const router: Router = Router();

// ─── Export ───────────────────────────────────────────────────────────────

const REQUEST_STATUS_TO_AR: Record<string, string> = {
  draft: "مسودة",
  submitted: "مقدم",
  approved: "معتمد",
  rejected: "مرفوض",
  converted: "محوّل لأمر شراء",
  cancelled: "ملغى",
};

const PRIORITY_TO_AR: Record<string, string> = {
  low: "منخفضة",
  normal: "عادية",
  high: "عالية",
  urgent: "عاجلة",
};

/** The request book: what was asked for, by which department, and where it got to. */
router.get(
  "/export.csv",
  requirePermission("procurement", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            requestNumber: purchaseRequestsTable.requestNumber,
            title: purchaseRequestsTable.title,
            department: purchaseRequestsTable.department,
            costCenterName: costCentersTable.nameAr,
            status: purchaseRequestsTable.status,
            priority: purchaseRequestsTable.priority,
            neededByDate: purchaseRequestsTable.neededByDate,
            currency: purchaseRequestsTable.currency,
            totalAmount: purchaseRequestsTable.totalAmount,
            requestedByName: purchaseRequestsTable.requestedByName,
            approvedByName: purchaseRequestsTable.approvedByName,
            rejectionReason: purchaseRequestsTable.rejectionReason,
          })
          .from(purchaseRequestsTable)
          .leftJoin(
            costCentersTable,
            eq(purchaseRequestsTable.costCenterId, costCentersTable.id),
          )
          .where(
            status === "all"
              ? undefined
              : eq(purchaseRequestsTable.status, status),
          )
          .orderBy(purchaseRequestsTable.requestNumber);
      });

      const body = toCsv(
        rows.map((r) => ({
          requestNumber: r.requestNumber ?? "",
          title: r.title,
          department: r.department,
          costCenter: r.costCenterName ?? "",
          status: REQUEST_STATUS_TO_AR[r.status] ?? r.status,
          priority: PRIORITY_TO_AR[r.priority] ?? r.priority,
          neededByDate: r.neededByDate,
          currency: r.currency,
          totalAmount: r.totalAmount,
          requestedByName: r.requestedByName,
          approvedByName: r.approvedByName,
          rejectionReason: r.rejectionReason,
        })),
        [
          {
            key: "requestNumber",
            headerAr: "رقم الطلب",
            headerEn: "Request number",
            value: (r: any) => r.requestNumber,
          },
          {
            key: "title",
            headerAr: "البيان",
            headerEn: "Title",
            value: (r: any) => r.title,
          },
          {
            key: "department",
            headerAr: "الإدارة",
            headerEn: "Department",
            value: (r: any) => r.department,
          },
          {
            key: "costCenter",
            headerAr: "مركز التكلفة",
            headerEn: "Cost centre",
            value: (r: any) => r.costCenter,
          },
          {
            key: "status",
            headerAr: "الحالة",
            headerEn: "Status",
            value: (r: any) => r.status,
          },
          {
            key: "priority",
            headerAr: "الأولوية",
            headerEn: "Priority",
            value: (r: any) => r.priority,
          },
          {
            key: "neededByDate",
            headerAr: "مطلوب بحلول",
            headerEn: "Needed by",
            value: (r: any) => r.neededByDate,
          },
          {
            key: "currency",
            headerAr: "العملة",
            headerEn: "Currency",
            value: (r: any) => r.currency,
          },
          {
            key: "totalAmount",
            headerAr: "الإجمالي",
            headerEn: "Total",
            value: (r: any) => r.totalAmount,
          },
          {
            key: "requestedByName",
            headerAr: "طلبه",
            headerEn: "Requested by",
            value: (r: any) => r.requestedByName,
          },
          {
            key: "approvedByName",
            headerAr: "اعتمده",
            headerEn: "Approved by",
            value: (r: any) => r.approvedByName,
          },
          {
            key: "rejectionReason",
            headerAr: "سبب الرفض",
            headerEn: "Rejection reason",
            value: (r: any) => r.rejectionReason,
          },
        ],
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `purchase-requests-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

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

type RequestLineInput = {
  description: string;
  unit?: string;
  quantity: number;
  unitPrice?: number;
  storeItemId?: number | null;
  notes?: string;
};

function normaliseLines(lines: RequestLineInput[]) {
  return lines.map((line, index) => ({
    description: String(line.description).trim(),
    unit: line.unit ?? "pcs",
    quantity: money(line.quantity),
    unitPrice: money(line.unitPrice ?? 0),
    lineTotal: money(lineTotal(line.quantity, line.unitPrice ?? 0)),
    storeItemId: line.storeItemId ?? null,
    notes: line.notes ?? "",
    sortOrder: index,
  }));
}

// ─── List ─────────────────────────────────────────────────────────────────

router.get(
  "/",
  requirePermission("procurement", "view"),
  validate({ query: ListProcurementQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
      const offset = (page - 1) * limit;
      const status = String(req.query.status ?? "").trim();
      const search = String(req.query.search ?? "").trim();

      const { data, total } = await withTenant(propertyId, async (tenantDb) => {
        const conditions: SQL[] = [];
        if (status && status !== "all")
          conditions.push(eq(purchaseRequestsTable.status, status));
        if (search) {
          const term = `%${search}%`;
          conditions.push(
            or(
              ilike(purchaseRequestsTable.title, term),
              ilike(purchaseRequestsTable.requestNumber, term),
              ilike(purchaseRequestsTable.department, term),
              ilike(purchaseRequestsTable.requestedByName, term),
            ) as SQL,
          );
        }
        const whereClause = conditions.length ? and(...conditions) : undefined;

        const [countRow] = await tenantDb
          .select({ val: count() })
          .from(purchaseRequestsTable)
          .where(whereClause);

        const rows = await tenantDb
          .select({
            id: purchaseRequestsTable.id,
            requestNumber: purchaseRequestsTable.requestNumber,
            title: purchaseRequestsTable.title,
            department: purchaseRequestsTable.department,
            costCenterId: purchaseRequestsTable.costCenterId,
            costCenterName: costCentersTable.name,
            status: purchaseRequestsTable.status,
            priority: purchaseRequestsTable.priority,
            neededByDate: purchaseRequestsTable.neededByDate,
            currency: purchaseRequestsTable.currency,
            totalAmount: purchaseRequestsTable.totalAmount,
            requestedByName: purchaseRequestsTable.requestedByName,
            approvedByName: purchaseRequestsTable.approvedByName,
            approvedAt: purchaseRequestsTable.approvedAt,
            createdAt: purchaseRequestsTable.createdAt,
          })
          .from(purchaseRequestsTable)
          .leftJoin(
            costCentersTable,
            eq(purchaseRequestsTable.costCenterId, costCentersTable.id),
          )
          .where(whereClause)
          .orderBy(desc(purchaseRequestsTable.id))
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

// ─── Read one (header + lines) ────────────────────────────────────────────

router.get(
  "/:id",
  requirePermission("procurement", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const payload = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(purchaseRequestsTable)
          .where(eq(purchaseRequestsTable.id, id));
        if (!header) return null;

        const items = await tenantDb
          .select()
          .from(purchaseRequestItemsTable)
          .where(eq(purchaseRequestItemsTable.requestId, id))
          .orderBy(purchaseRequestItemsTable.sortOrder);

        // Any order raised from this request, so the screen can jump to it.
        const [order] = await tenantDb
          .select({
            id: purchaseOrdersTable.id,
            orderNumber: purchaseOrdersTable.orderNumber,
            status: purchaseOrdersTable.status,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .where(eq(purchaseOrdersTable.requestId, id));

        // The trail: who asked, who approved, who refused and why, oldest
        // first, so the screen can show it as it happened.
        const approvals = await tenantDb
          .select({
            id: purchaseRequestApprovalsTable.id,
            action: purchaseRequestApprovalsTable.action,
            actorUserId: purchaseRequestApprovalsTable.actorUserId,
            actorName: purchaseRequestApprovalsTable.actorName,
            note: purchaseRequestApprovalsTable.note,
            createdAt: purchaseRequestApprovalsTable.createdAt,
          })
          .from(purchaseRequestApprovalsTable)
          .where(eq(purchaseRequestApprovalsTable.requestId, id))
          .orderBy(purchaseRequestApprovalsTable.id);

        return { ...header, items, order: order ?? null, approvals };
      });

      if (!payload) {
        res
          .status(404)
          .json({ success: false, message: "Purchase request not found" });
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
  requirePermission("procurement", "create"),
  validate({ body: CreatePurchaseRequestBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, any>;
      const lines = normaliseLines(body.items as RequestLineInput[]);
      const total = sumLines(lines);
      const actor = actorOf(req);

      const created = await withTenant(propertyId, async (tenantDb) => {
        await requireRate(tenantDb, body.currency);
        const [header] = await tenantDb
          .insert(purchaseRequestsTable)
          .values({
            title: String(body.title).trim(),
            department: body.department ?? "",
            costCenterId: body.costCenterId ?? null,
            priority: body.priority ?? "normal",
            neededByDate: body.neededByDate ?? "",
            currency: currencyOf(body.currency),
            totalAmount: money(total),
            notes: body.notes ?? "",
            status: "draft",
            requestedByUserId: actor.userId,
            requestedByName: actor.name,
          })
          .returning();

        const requestNumber = documentNumber("PR", header.id);
        await tenantDb
          .update(purchaseRequestsTable)
          .set({ requestNumber })
          .where(eq(purchaseRequestsTable.id, header.id));

        await tenantDb
          .insert(purchaseRequestItemsTable)
          .values(lines.map((l) => ({ ...l, requestId: header.id })));

        return { ...header, requestNumber, totalAmount: money(total) };
      });

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Created purchase request ${created.requestNumber}`,
        module: "procurement",
        entityType: "purchase_request",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Edit (draft only) ────────────────────────────────────────────────────

router.patch(
  "/:id",
  requirePermission("procurement", "edit"),
  validate({ params: IdParams, body: UpdatePurchaseRequestBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, any>;
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(purchaseRequestsTable)
          .where(eq(purchaseRequestsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "draft" && header.status !== "rejected")
          return { error: "not_editable" as const };

        const patch: Record<string, any> = { updatedAt: new Date() };
        for (const field of [
          "title",
          "department",
          "costCenterId",
          "priority",
          "neededByDate",
          "currency",
          "notes",
        ]) {
          if (body[field] !== undefined) patch[field] = body[field];
        }

        if (body.currency !== undefined) {
          await requireRate(tenantDb, body.currency);
          patch.currency = currencyOf(body.currency);
        }

        if (Array.isArray(body.items)) {
          const lines = normaliseLines(body.items as RequestLineInput[]);
          const total = sumLines(lines);
          await tenantDb
            .delete(purchaseRequestItemsTable)
            .where(eq(purchaseRequestItemsTable.requestId, id));
          await tenantDb
            .insert(purchaseRequestItemsTable)
            .values(lines.map((l) => ({ ...l, requestId: id })));
          patch.totalAmount = money(total);
        }

        const [updated] = await tenantDb
          .update(purchaseRequestsTable)
          .set(patch as any)
          .where(eq(purchaseRequestsTable.id, id))
          .returning();
        return { request: updated };
      });

      if ("error" in result) {
        const message =
          result.error === "not_found"
            ? "Purchase request not found"
            : "Only a draft or rejected request can be edited";
        res
          .status(result.error === "not_found" ? 404 : 409)
          .json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Updated purchase request ${result.request.requestNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_request",
        entityId: id,
      });

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Submit for approval ──────────────────────────────────────────────────

router.post(
  "/:id/submit",
  requirePermission("procurement", "edit"),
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
          .from(purchaseRequestsTable)
          .where(eq(purchaseRequestsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "draft" && header.status !== "rejected")
          return { error: "bad_status" as const };

        const [lineCount] = await tenantDb
          .select({ val: count() })
          .from(purchaseRequestItemsTable)
          .where(eq(purchaseRequestItemsTable.requestId, id));
        if (Number(lineCount?.val ?? 0) === 0)
          return { error: "no_lines" as const };

        const [updated] = await tenantDb
          .update(purchaseRequestsTable)
          .set({
            status: "submitted",
            submittedAt: new Date(),
            rejectionReason: "",
            updatedAt: new Date(),
          })
          .where(eq(purchaseRequestsTable.id, id))
          .returning();
        await tenantDb.insert(purchaseRequestApprovalsTable).values({
          requestId: id,
          action: "submitted",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: "",
        });
        return { request: updated };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase request not found"],
          bad_status: [
            409,
            "Only a draft or rejected request can be submitted",
          ],
          no_lines: [400, "Add at least one line before submitting"],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Submitted purchase request ${result.request.requestNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_request",
        entityId: id,
      });

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Approve / reject ─────────────────────────────────────────────────────

router.post(
  "/:id/approve",
  requirePermission("procurement", "approve"),
  validate({ params: IdParams, body: ApprovePurchaseRequestBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(purchaseRequestsTable)
          .where(eq(purchaseRequestsTable.id, id))
          .for("update");
        if (!header) return { error: "not_found" as const };
        if (header.status !== "submitted")
          return { error: "bad_status" as const };

        // Segregation of duties: nobody approves the request they raised.
        // A system admin is the documented exception (single-owner properties).
        if (
          !isSystemAdmin(req) &&
          header.requestedByUserId &&
          header.requestedByUserId === actor.userId
        ) {
          return { error: "self_approval" as const };
        }

        // Above the hotel's limit two different people approve. The first one
        // is written down and the request keeps waiting for the second.
        const { secondApprovalAbove } = await readControls(tenantDb);
        if (
          secondApprovalAbove !== null &&
          Number(header.totalAmount) *
            ((await rateOn(tenantDb, header.currency, hotelToday())) ?? 1) >
            secondApprovalAbove
        ) {
          const [last] = await tenantDb
            .select()
            .from(purchaseRequestApprovalsTable)
            .where(eq(purchaseRequestApprovalsTable.requestId, id))
            .orderBy(desc(purchaseRequestApprovalsTable.id))
            .limit(1);
          if (last?.action !== "first_approval") {
            await tenantDb.insert(purchaseRequestApprovalsTable).values({
              requestId: id,
              action: "first_approval",
              actorUserId: actor.userId,
              actorName: actor.name,
              note: String((req.body as any)?.note ?? "").trim(),
            });
            return { request: header, waitsForSecond: true };
          }
          if (last.actorUserId === actor.userId)
            throw new Refusal(
              409,
              "you already approved this request; it is above the limit and needs a second person",
              "اعتمادك على الطلب ده متسجل، وقيمته فوق الحد فمحتاج اعتماد شخص تاني",
            );
        }

        const [updated] = await tenantDb
          .update(purchaseRequestsTable)
          .set({
            status: "approved",
            approvedAt: new Date(),
            approvedByUserId: actor.userId,
            approvedByName: actor.name,
            updatedAt: new Date(),
          })
          .where(eq(purchaseRequestsTable.id, id))
          .returning();
        await tenantDb.insert(purchaseRequestApprovalsTable).values({
          requestId: id,
          action: "approved",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: String((req.body as any)?.note ?? "").trim(),
        });
        return { request: updated };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase request not found"],
          bad_status: [409, "Only a submitted request can be approved"],
          self_approval: [
            403,
            "You cannot approve a request you raised. Ask another approver.",
          ],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `${"waitsForSecond" in result ? "First approval of" : "Approved"} purchase request ${result.request.requestNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_request",
        entityId: id,
      });

      res.json({
        success: true,
        data: result.request,
        waitsForSecond: "waitsForSecond" in result,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/reject",
  requirePermission("procurement", "approve"),
  validate({ params: IdParams, body: RejectPurchaseRequestBody }),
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
          .from(purchaseRequestsTable)
          .where(eq(purchaseRequestsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "submitted")
          return { error: "bad_status" as const };

        const [updated] = await tenantDb
          .update(purchaseRequestsTable)
          .set({
            status: "rejected",
            rejectedAt: new Date(),
            rejectedByUserId: actor.userId,
            rejectedByName: actor.name,
            rejectionReason: reason,
            updatedAt: new Date(),
          })
          .where(eq(purchaseRequestsTable.id, id))
          .returning();
        await tenantDb.insert(purchaseRequestApprovalsTable).values({
          requestId: id,
          action: "rejected",
          actorUserId: actor.userId,
          actorName: actor.name,
          note: reason,
        });
        return { request: updated };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase request not found"],
          bad_status: [409, "Only a submitted request can be rejected"],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        res.status(status).json({ success: false, message });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Rejected purchase request ${result.request.requestNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_request",
        entityId: id,
      });

      res.json({ success: true, data: result.request });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Convert to purchase order ────────────────────────────────────────────

router.post(
  "/:id/convert",
  requirePermission("procurement", "edit"),
  validate({ params: IdParams, body: ConvertPurchaseRequestBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, any>;
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [header] = await tenantDb
          .select()
          .from(purchaseRequestsTable)
          .where(eq(purchaseRequestsTable.id, id));
        if (!header) return { error: "not_found" as const };
        if (header.status !== "approved")
          return { error: "bad_status" as const };

        const [supplier] = await tenantDb
          .select()
          .from(suppliersTable)
          .where(eq(suppliersTable.id, Number(body.supplierId)));
        if (!supplier) return { error: "no_supplier" as const };
        if (supplier.status !== "active")
          return {
            error: "supplier_inactive" as const,
            refusal: inactiveSupplierRefusal(supplier),
          };

        const items = await tenantDb
          .select()
          .from(purchaseRequestItemsTable)
          .where(eq(purchaseRequestItemsTable.requestId, id))
          .orderBy(purchaseRequestItemsTable.sortOrder);
        if (items.length === 0) return { error: "no_lines" as const };

        const subtotal = items.reduce(
          (acc, item) => acc + num(item.lineTotal),
          0,
        );
        const taxAmount = num(body.taxAmount ?? 0);
        const total = Math.round((subtotal + taxAmount) * 100) / 100;

        const [order] = await tenantDb
          .insert(purchaseOrdersTable)
          .values({
            requestId: id,
            supplierId: supplier.id,
            costCenterId: header.costCenterId,
            status: "draft",
            expectedDate: body.expectedDate ?? header.neededByDate ?? "",
            currency: header.currency,
            subtotal: money(subtotal),
            taxAmount: money(taxAmount),
            totalAmount: money(total),
            notes: body.notes ?? "",
            createdByUserId: actor.userId,
            createdByName: actor.name,
          })
          .returning();

        const orderNumber = documentNumber("PO", order.id);
        await tenantDb
          .update(purchaseOrdersTable)
          .set({ orderNumber })
          .where(eq(purchaseOrdersTable.id, order.id));

        const lineAccounts = new Map<number, string>(
          ((req.body as any)?.lineAccounts ?? []).map(
            (l: { requestItemId: number; expenseAccountCode?: string }) => [
              Number(l.requestItemId),
              String(l.expenseAccountCode ?? ""),
            ],
          ),
        );

        await tenantDb.insert(purchaseOrderItemsTable).values(
          items.map((item, index) => ({
            orderId: order.id,
            requestItemId: item.id,
            description: item.description,
            unit: item.unit,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
            expenseAccountCode: lineAccounts.get(Number(item.id)) ?? "",
            storeItemId: item.storeItemId,
            sortOrder: index,
          })),
        );

        const [updatedRequest] = await tenantDb
          .update(purchaseRequestsTable)
          .set({ status: "converted", updatedAt: new Date() })
          .where(eq(purchaseRequestsTable.id, id))
          .returning();

        return {
          order: { ...order, orderNumber, totalAmount: money(total) },
          request: updatedRequest,
        };
      });

      if ("error" in result) {
        const map = {
          not_found: [404, "Purchase request not found"],
          bad_status: [409, "Only an approved request can become an order"],
          no_supplier: [400, "Choose a supplier for the order"],
          supplier_inactive: [409, "That supplier is inactive"],
          no_lines: [400, "The request has no lines"],
        } as const;
        const [status, message] = map[result.error as keyof typeof map];
        const refusal =
          "refusal" in result ? (result as any).refusal : undefined;
        res.status(status).json({
          success: false,
          message: refusal?.message ?? message,
          ...(refusal ? { messageAr: refusal.messageAr } : {}),
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Raised purchase order ${result.order.orderNumber} from request ${result.request.requestNumber ?? id}`,
        module: "procurement",
        entityType: "purchase_order",
        entityId: result.order.id,
      });

      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
