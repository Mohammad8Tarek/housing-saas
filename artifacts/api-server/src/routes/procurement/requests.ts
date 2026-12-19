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
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  purchaseRequestsTable,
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
  PurchaseRequestsImportBody,
} from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";
import {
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
    res.status(400).json({ success: false, message: "propertyId required" });
    return null;
  }
  return propertyId;
}

type RequestLineInput = {
  description: string;
  unit?: string;
  quantity: number;
  unitPrice?: number;
  notes?: string;
};

function normaliseLines(lines: RequestLineInput[]) {
  return lines.map((line, index) => ({
    description: String(line.description).trim(),
    unit: line.unit ?? "pcs",
    quantity: money(line.quantity),
    unitPrice: money(line.unitPrice ?? 0),
    lineTotal: money(lineTotal(line.quantity, line.unitPrice ?? 0)),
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
          })
          .from(purchaseOrdersTable)
          .leftJoin(
            suppliersTable,
            eq(purchaseOrdersTable.supplierId, suppliersTable.id),
          )
          .where(eq(purchaseOrdersTable.requestId, id));

        return { ...header, items, order: order ?? null };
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
        const [header] = await tenantDb
          .insert(purchaseRequestsTable)
          .values({
            title: String(body.title).trim(),
            department: body.department ?? "",
            costCenterId: body.costCenterId ?? null,
            priority: body.priority ?? "normal",
            neededByDate: body.neededByDate ?? "",
            currency: body.currency ?? "EGP",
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
          .where(eq(purchaseRequestsTable.id, id));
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
        action: `Approved purchase request ${result.request.requestNumber ?? id}`,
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
          return { error: "supplier_inactive" as const };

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

        await tenantDb.insert(purchaseOrderItemsTable).values(
          items.map((item, index) => ({
            orderId: order.id,
            requestItemId: item.id,
            description: item.description,
            unit: item.unit,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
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
        res.status(status).json({ success: false, message });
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

// ─── Import ───────────────────────────────────────────────────────────────

/**
 * The sheet a department actually fills in: one row per item, and the rows that
 * share a title and a needed-by date are lines of the same request. A request
 * that already exists is never touched - its approval history is not something
 * a spreadsheet gets to rewrite - so the row is reported instead.
 */
type ImportRow = {
  title: string;
  department: string;
  costCenter: string;
  priority: string;
  neededByDate: string;
  currency: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  notes: string;
};

const IMPORT_COLUMNS: CsvColumn<ImportRow>[] = [
  {
    key: "title",
    headerAr: "البيان",
    headerEn: "Title",
    value: (r) => r.title,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "costCenter",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenter,
  },
  {
    key: "priority",
    headerAr: "الأولوية",
    headerEn: "Priority",
    value: (r) => r.priority,
  },
  {
    key: "neededByDate",
    headerAr: "تاريخ الحاجة",
    headerEn: "Needed by",
    value: (r) => r.neededByDate,
  },
  {
    key: "currency",
    headerAr: "العملة",
    headerEn: "Currency",
    value: (r) => r.currency,
  },
  {
    key: "description",
    headerAr: "الصنف",
    headerEn: "Item",
    value: (r) => r.description,
  },
  { key: "unit", headerAr: "الوحدة", headerEn: "Unit", value: (r) => r.unit },
  {
    key: "quantity",
    headerAr: "الكمية",
    headerEn: "Quantity",
    value: (r) => r.quantity,
  },
  {
    key: "unitPrice",
    headerAr: "سعر الوحدة",
    headerEn: "Unit price",
    value: (r) => r.unitPrice,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const PRIORITY_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(PRIORITY_TO_AR).map(([code, ar]) => [ar, code]),
);

const IMPORT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/requests/import-template.csv",
  requirePermission("procurement", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(IMPORT_COLUMNS, {
      title: "أجهزة تكييف للطابق الثالث",
      department: "الصيانة",
      costCenter: "",
      priority: PRIORITY_TO_AR.normal,
      neededByDate: new Date().toISOString().slice(0, 10),
      currency: "EGP",
      description: "مكيف سبليت 1.5 حصان",
      unit: "قطعة",
      quantity: "2",
      unitPrice: "18500",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("purchase-requests-template.csv")
      .send(body);
  },
);

router.post(
  "/requests/import",
  requirePermission("procurement", "create"),
  validate({ body: PurchaseRequestsImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res
          .status(400)
          .json({ success: false, message: "propertyId required" });
        return;
      }
      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({ success: false, message: "csv is required" });
        return;
      }
      const dryRun = body.dryRun !== false;

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "title", headerAr: "البيان" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "missing columns",
          data: {
            missingColumns: missing,
            issues: [
              issue(
                1,
                missing.join(", "),
                "The file is missing required columns.",
                "الملف ناقص أعمدة مطلوبة.",
              ),
            ],
          },
        });
        return;
      }

      const actor = actorOf(req);
      const result = await withTenant(propertyId, async (tenantDb) => {
        const centres = await tenantDb
          .select({
            id: costCentersTable.id,
            name: costCentersTable.name,
            nameAr: costCentersTable.nameAr,
          })
          .from(costCentersTable);
        // The sheet carries the name a person reads on the screen, which is the
        // Arabic one; the English name is accepted too, so either sheet works.
        const centreByName = new Map<string, number>();
        for (const c of centres) {
          if (c.nameAr) centreByName.set(String(c.nameAr).trim(), c.id);
          if (c.name) centreByName.set(String(c.name).trim(), c.id);
        }
        const existing = await tenantDb
          .select({
            title: purchaseRequestsTable.title,
            neededByDate: purchaseRequestsTable.neededByDate,
          })
          .from(purchaseRequestsTable);
        const existingKeys = new Set(
          existing.map((r) => `${r.title.trim()}|${r.neededByDate.trim()}`),
        );

        const issues: ImportIssue[] = [];
        const groups = new Map<
          string,
          { title: string; header: ImportRow; lines: ImportRow[] }
        >();

        for (const { line, values } of parsed.rows) {
          const row: ImportRow = {
            title: (values["البيان"] ?? "").trim(),
            department: (values["الإدارة"] ?? "").trim(),
            costCenter: (values["مركز التكلفة"] ?? "").trim(),
            priority: (values["الأولوية"] ?? "").trim(),
            neededByDate: (values["تاريخ الحاجة"] ?? "").trim(),
            currency: (values["العملة"] ?? "").trim(),
            description: (values["الصنف"] ?? "").trim(),
            unit: (values["الوحدة"] ?? "").trim(),
            quantity: (values["الكمية"] ?? "").trim(),
            unitPrice: (values["سعر الوحدة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          if (!row.title) {
            issues.push(
              issue(line, "البيان", "The title is required.", "البيان مطلوب."),
            );
            continue;
          }
          if (row.neededByDate && !IMPORT_DATE_RE.test(row.neededByDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الحاجة",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.costCenter && !centreByName.has(row.costCenter)) {
            issues.push(
              issue(
                line,
                "مركز التكلفة",
                "No cost centre has this name.",
                "لا يوجد مركز تكلفة بهذا الاسم.",
              ),
            );
            continue;
          }
          if (row.quantity) {
            const qty = Number(row.quantity);
            if (!Number.isFinite(qty) || qty <= 0) {
              issues.push(
                issue(
                  line,
                  "الكمية",
                  "Use a number greater than zero.",
                  "اكتب رقماً أكبر من صفر.",
                ),
              );
              continue;
            }
          }
          if (row.unitPrice) {
            const price = Number(row.unitPrice);
            if (!Number.isFinite(price) || price < 0) {
              issues.push(
                issue(
                  line,
                  "سعر الوحدة",
                  "Use a number of zero or more.",
                  "اكتب رقماً صفراً أو أكبر.",
                ),
              );
              continue;
            }
          }
          const key = `${row.title}|${row.neededByDate}`;
          if (existingKeys.has(key)) {
            issues.push(
              issue(
                line,
                "البيان",
                "A request with this title and date already exists; edit it on the screen instead.",
                "يوجد طلب بنفس البيان والتاريخ؛ عدّله من الشاشة بدلاً من استيراده.",
              ),
            );
            continue;
          }
          const group = groups.get(key);
          if (group) {
            group.lines.push(row);
          } else {
            groups.set(key, { title: row.title, header: row, lines: [row] });
          }
        }

        const planned = [...groups.values()];
        if (dryRun) {
          return {
            total: parsed.rows.length,
            requests: planned.length,
            lines: planned.reduce((n, g) => n + g.lines.length, 0),
            issues,
            written: 0,
          };
        }

        let written = 0;
        for (const group of planned) {
          const header = group.header;
          const lines = group.lines
            .filter((l) => l.description)
            .map((l, index) => ({
              description: l.description,
              unit: l.unit || "pcs",
              quantity: money(l.quantity || "1"),
              unitPrice: money(l.unitPrice || "0"),
              lineTotal: money(
                Number(l.quantity || "1") * Number(l.unitPrice || "0"),
              ),
              notes: l.notes,
              sortOrder: index,
            }));
          const total = lines.reduce((sum, l) => sum + Number(l.lineTotal), 0);

          const [created] = await tenantDb
            .insert(purchaseRequestsTable)
            .values({
              title: header.title,
              department: header.department,
              costCenterId: header.costCenter
                ? (centreByName.get(header.costCenter) ?? null)
                : null,
              priority:
                PRIORITY_FROM_AR[header.priority] ??
                (PRIORITY_TO_AR[header.priority] ? header.priority : "normal"),
              neededByDate: header.neededByDate,
              currency: header.currency || "EGP",
              totalAmount: money(total),
              notes: header.notes,
              status: "draft",
              requestedByUserId: actor.userId,
              requestedByName: actor.name,
            })
            .returning();

          const requestNumber = documentNumber("PR", created.id);
          await tenantDb
            .update(purchaseRequestsTable)
            .set({ requestNumber })
            .where(eq(purchaseRequestsTable.id, created.id));
          if (lines.length > 0) {
            await tenantDb
              .insert(purchaseRequestItemsTable)
              .values(lines.map((l) => ({ ...l, requestId: created.id })));
          }
          written += 1;
        }

        return {
          total: parsed.rows.length,
          requests: planned.length,
          lines: planned.reduce((n, g) => n + g.lines.length, 0),
          issues,
          written,
        };
      });

      if (!dryRun && result.written > 0) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported ${result.written} purchase request(s) from a file`,
          module: "procurement",
          entityType: "purchase_request",
          entityId: 0,
        });
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
