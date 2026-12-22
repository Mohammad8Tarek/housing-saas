import { Router } from "express";
import { pool } from "@workspace/db";
import { requirePermission } from "../../middlewares/permissions.js";
import {
  ListQuery,
  su,
  resolveRequestId,
  approvalRoleKey,
  getRequestWithSteps,
} from "./shared.js";
import { validate } from "../../middlewares/validate.js";
import {
  ClockNumberParams,
  CommonListQuery,
  RequestRefParams,
} from "../../validation/schemas.js";
import { logger } from "../../lib/logger.js";
import { toCsv, type CsvColumn } from "../../lib/csv.js";

const router: Router = Router();

// GET /api/hosting-requests/history/:clockNumber — Get history of hosting requests for an profile
router.get(
  "/hosting-requests/history/:clockNumber",
  requirePermission("hosting_requests", "view"),
  validate({ params: ClockNumberParams }),
  async (req, res): Promise<void> => {
    const user = su(req);
    try {
      const { clockNumber } = req.params;
      if (!clockNumber) {
        res
          .status(400)
          .json({ success: false, message: "clockNumber is required" });
        return;
      }

      const rowsRes = await pool.query(
        `SELECT id, request_number as "requestNumber", status, from_date as "fromDate", to_date as "toDate", consumed_days as "consumedDays"
         FROM public.hosting_requests 
         WHERE clock_number = $1 AND property_id = $2
         ORDER BY created_at DESC`,
        [clockNumber, user.propertyId],
      );

      res.status(200).json({ success: true, data: rowsRes.rows });
    } catch (err: unknown) {
      logger.error({ err }, "ROUTE ERROR");
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ success: false, message });
    }
  },
);

// GET /api/hosting-requests — List with pagination & filters
router.get(
  "/hosting-requests",
  requirePermission("hosting_requests", "view"),
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    const user = su(req);
    try {
      const q = ListQuery.parse(req.query as any);

      const conditions: string[] = ["fvr.property_id = $" + 1];
      const params: any[] = [user.propertyId];
      let paramIdx = 2;

      if (q.status && q.status !== "all") {
        conditions.push(`fvr.status = $${paramIdx++}`);
        params.push(q.status);
      }
      if (q.hotelId) {
        conditions.push(
          `(fvr.hotel_id = $${paramIdx} OR fvr.visit_hotel_id = $${paramIdx})`,
        );
        paramIdx++;
        params.push(q.hotelId);
      }
      if (q.search) {
        conditions.push(
          `(fvr.profile_name ILIKE $${paramIdx} OR fvr.request_number ILIKE $${paramIdx} OR fvr.clock_number ILIKE $${paramIdx})`,
        );
        paramIdx++;
        params.push(`%${q.search}%`);
      }
      if (q.fromDate) {
        conditions.push(`fvr.from_date >= $${paramIdx++}`);
        params.push(q.fromDate);
      }
      if (q.toDate) {
        conditions.push(`fvr.to_date <= $${paramIdx++}`);
        params.push(q.toDate);
      }

      const whereClause = conditions.join(" AND ");

      // Get total count
      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total FROM public.hosting_requests fvr WHERE ${whereClause}`,
        params,
      );
      const total = countRes.rows[0]?.total ?? 0;

      const offset = (q.page - 1) * q.limit;
      const rowsRes = await pool.query(
        `SELECT fvr.*, h1.display_name AS hotel_name, h2.display_name AS visit_hotel_name,
        json_agg(
          json_build_object(
            'id', fas.id, 'stepOrder', fas.step_order, 'roleRequired', fas.role_required,
            'status', fas.status, 'labelAr', fas.label_ar, 'labelEn', fas.label_en,
            'signedByUserId', fas.signed_by_user_id,
            'signedAt', fas.signed_at, 'signatureImageUrlSnapshot', fas.signature_image_url_snapshot,
            'comment', fas.comment
          ) ORDER BY fas.step_order
        ) FILTER (WHERE fas.id IS NOT NULL) AS approval_steps
      FROM public.hosting_requests fvr
      LEFT JOIN public.properties h1 ON h1.id = fvr.hotel_id
      LEFT JOIN public.properties h2 ON h2.id = fvr.visit_hotel_id
      LEFT JOIN public.hosting_request_approval_steps fas ON fas.request_id = fvr.id
      WHERE ${whereClause}
      GROUP BY fvr.id, h1.display_name, h2.display_name
      ORDER BY fvr.created_at DESC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
        [...params, q.limit, offset],
      );

      const totalPages = Math.ceil(total / q.limit);

      // Compute pendingOn
      const mappedRows = rowsRes.rows.map((row) => {
        let pendingOn = null;
        if (row.status === "in_signing" && Array.isArray(row.approval_steps)) {
          const pendingStep = row.approval_steps.find(
            (s: any) => s.status === "pending",
          );
          if (pendingStep) {
            pendingOn = pendingStep.roleRequired;
          }
        }
        return { ...row, pendingOn };
      });

      res.json({
        success: true,
        data: mappedRows,
        pagination: {
          page: q.page,
          limit: q.limit,
          total,
          totalPages,
          hasNextPage: q.page < totalPages,
          hasPrevPage: q.page > 1,
        },
      });
    } catch (err: unknown) {
      logger.error({ err }, "ROUTE ERROR");
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ success: false, message });
    }
  },
);

// GET /api/hosting-requests/export.csv — The requests as a sheet
//
// Same filters as the screen, no pagination, so a supervisor can hand the whole
// queue to whoever needs it. Read only: a request is created and approved in the
// app, and its signature steps stay in the app.
const HOSTING_STATUS_AR: Record<string, string> = {
  in_signing: "قيد المراجعة",
  approved: "مقبول",
  rejected: "مرفوض",
  returned: "مُعاد",
  cancelled: "ملغي",
};

const HOSTING_COLUMNS: CsvColumn<{
  requestNumber: string;
  clockNumber: string;
  name: string;
  status: string;
  fromDate: string;
  toDate: string;
  consumedDays: string;
  hotel: string;
  visitHotel: string;
  createdAt: string;
  pendingOn: string;
}>[] = [
  {
    key: "requestNumber",
    headerAr: "رقم الطلب",
    headerEn: "Request",
    value: (r) => r.requestNumber,
  },
  {
    key: "clockNumber",
    headerAr: "الرقم الوظيفي",
    headerEn: "Clock number",
    value: (r) => r.clockNumber,
  },
  { key: "name", headerAr: "الاسم", headerEn: "Name", value: (r) => r.name },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "fromDate",
    headerAr: "من",
    headerEn: "From",
    value: (r) => r.fromDate,
  },
  { key: "toDate", headerAr: "إلى", headerEn: "To", value: (r) => r.toDate },
  {
    key: "consumedDays",
    headerAr: "عدد الأيام",
    headerEn: "Days",
    value: (r) => r.consumedDays,
  },
  {
    key: "hotel",
    headerAr: "الفندق",
    headerEn: "Hotel",
    value: (r) => r.hotel,
  },
  {
    key: "visitHotel",
    headerAr: "فندق الزيارة",
    headerEn: "Visit hotel",
    value: (r) => r.visitHotel,
  },
  {
    key: "createdAt",
    headerAr: "تاريخ الإنشاء",
    headerEn: "Created",
    value: (r) => r.createdAt,
  },
  {
    key: "pendingOn",
    headerAr: "بانتظار اعتماد",
    headerEn: "Pending on",
    value: (r) => r.pendingOn,
  },
];

router.get(
  "/hosting-requests/export.csv",
  requirePermission("hosting_requests", "export"),
  async (req, res): Promise<void> => {
    const user = su(req);
    try {
      const q = ListQuery.parse(req.query as any);

      const conditions: string[] = ["fvr.property_id = $1"];
      const params: any[] = [user.propertyId];
      let paramIdx = 2;

      if (q.status && q.status !== "all") {
        conditions.push(`fvr.status = $${paramIdx++}`);
        params.push(q.status);
      }
      if (q.hotelId) {
        conditions.push(
          `(fvr.hotel_id = $${paramIdx} OR fvr.visit_hotel_id = $${paramIdx})`,
        );
        paramIdx++;
        params.push(q.hotelId);
      }
      if (q.search) {
        conditions.push(
          `(fvr.profile_name ILIKE $${paramIdx} OR fvr.request_number ILIKE $${paramIdx} OR fvr.clock_number ILIKE $${paramIdx})`,
        );
        paramIdx++;
        params.push(`%${q.search}%`);
      }
      if (q.fromDate) {
        conditions.push(`fvr.from_date >= $${paramIdx++}`);
        params.push(q.fromDate);
      }
      if (q.toDate) {
        conditions.push(`fvr.to_date <= $${paramIdx++}`);
        params.push(q.toDate);
      }

      const whereClause = conditions.join(" AND ");
      const rowsRes = await pool.query(
        `SELECT fvr.request_number, fvr.clock_number, fvr.profile_name, fvr.status,
                fvr.from_date, fvr.to_date, fvr.consumed_days, fvr.created_at,
                h1.display_name AS hotel_name, h2.display_name AS visit_hotel_name,
                (
                  SELECT fas.role_required
                    FROM public.hosting_request_approval_steps fas
                   WHERE fas.request_id = fvr.id AND fas.status = 'pending'
                   ORDER BY fas.step_order
                   LIMIT 1
                ) AS pending_on
           FROM public.hosting_requests fvr
           LEFT JOIN public.properties h1 ON h1.id = fvr.hotel_id
           LEFT JOIN public.properties h2 ON h2.id = fvr.visit_hotel_id
          WHERE ${whereClause}
          ORDER BY fvr.created_at DESC
          LIMIT 5000`,
        params,
      );

      const body = toCsv(
        rowsRes.rows.map((r: any) => ({
          requestNumber: String(r.request_number ?? ""),
          clockNumber: String(r.clock_number ?? ""),
          name: String(r.profile_name ?? ""),
          status: HOSTING_STATUS_AR[String(r.status)] ?? String(r.status ?? ""),
          fromDate: String(r.from_date ?? ""),
          toDate: String(r.to_date ?? ""),
          consumedDays: String(r.consumed_days ?? ""),
          hotel: String(r.hotel_name ?? ""),
          visitHotel: String(r.visit_hotel_name ?? ""),
          createdAt:
            r.created_at instanceof Date
              ? r.created_at.toISOString().slice(0, 10)
              : String(r.created_at ?? ""),
          pendingOn: String(r.pending_on ?? ""),
        })),
        HOSTING_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `hosting-requests-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err: unknown) {
      logger.error({ err }, "ROUTE ERROR");
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ success: false, message });
    }
  },
);

// GET /api/hosting-requests/counts — Status counts for tabs
router.get(
  "/hosting-requests/counts",
  requirePermission("hosting_requests", "view"),
  async (req, res): Promise<void> => {
    const user = su(req);
    try {
      const res2 = await pool.query(
        `SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'in_signing')::int AS in_signing,
        COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
        COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
      FROM public.hosting_requests
      WHERE property_id = $1`,
        [user.propertyId],
      );
      res.json({ success: true, data: res2.rows[0] });
    } catch (err: unknown) {
      logger.error({ err }, "ROUTE ERROR");
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ success: false, message });
    }
  },
);

// GET /api/hosting-requests/pending-my-signature
router.get(
  "/hosting-requests/pending-my-signature",
  requirePermission("hosting_requests", "view"),
  async (req, res): Promise<void> => {
    const user = su(req);
    try {
      const rows = await pool.query(
        `SELECT fvr.id, fvr.request_number, fvr.profile_name, fvr.created_at,
        fas.step_order, fas.role_required
      FROM public.hosting_requests fvr
      JOIN public.hosting_request_approval_steps fas ON fas.request_id = fvr.id
        AND fas.step_order = fvr.current_step_order
        AND fas.status = 'pending'
      WHERE fvr.property_id = $1
        AND fvr.status = 'in_signing'
        AND (fas.role_required = ANY($2::text[]) OR fas.role_required = $3)
      ORDER BY fvr.created_at DESC`,
        [user.propertyId, user.roles, approvalRoleKey(user.jobTitle)],
      );
      res.json({ success: true, count: rows.rows.length, data: rows.rows });
    } catch (err: unknown) {
      logger.error({ err }, "ROUTE ERROR");
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ success: false, message });
    }
  },
);

// GET /api/hosting-requests/:id — Request detail
router.get(
  "/hosting-requests/:id",
  requirePermission("hosting_requests", "view"),
  validate({ params: RequestRefParams }),
  async (req, res): Promise<void> => {
    const user = su(req);
    try {
      const requestId = await resolveRequestId(String(req.params.id));
      if (!requestId) {
        res
          .status(404)
          .json({
            success: false,
            message: "الطلب غير موجود",
            messageEn: "Request not found",
          });
        return;
      }

      const request = await getRequestWithSteps(
        requestId,
        user.propertyIds,
        user.isSystemAdmin,
      );
      if (!request) {
        res
          .status(404)
          .json({
            success: false,
            message: "الطلب غير موجود",
            messageEn: "Request not found",
          });
        return;
      }

      res.json({ success: true, data: request });
    } catch (err: unknown) {
      logger.error({ err }, "ROUTE ERROR");
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ success: false, message });
    }
  },
);

export default router;
