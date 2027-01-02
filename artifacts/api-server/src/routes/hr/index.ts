/**
 * Human resources module — departments, employees, contracts, leave,
 * attendance and payroll.
 *
 * Mounted at /api/hr and property-scoped like the rest of the ERP: the request
 * carries the property id and every query runs inside withTenant(), so the
 * records live in that property's own schema.
 *
 * The chain the screens follow:
 *   department -> employee -> contract -> leave / attendance -> payroll line
 * A payroll run is built from the employees who are active in the period, keeps
 * the name it was paid under, and refuses to be approved unless its lines add up
 * to the totals it is about to post.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  hrDepartmentsTable,
  hrEmployeesTable,
  hrContractsTable,
  hrLeaveRequestsTable,
  hrAttendanceTable,
  hrPayrollRunsTable,
  hrPayrollLinesTable,
  hrMemberDocumentsTable,
} from "@workspace/db";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { hotelToday } from "../../lib/business-date.js";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import { historyPartsAr, historyPartsEn } from "../../lib/history-labels.js";
import { entriesForSource, postToLedger } from "../../lib/ledger.js";
import {
  payrollPaymentPosting,
  payrollPosting,
} from "../../lib/ledger-postings.js";
import {
  adjustPayrollLine,
  contractsInForce,
  draftPayroll,
  money,
  payrollRunBalances,
  payrollRunTotals,
} from "../../lib/payroll-math.js";
import {
  EGYPT_INSURANCE_BRANCHES_2027,
  payslip,
  payrollIsPartial,
} from "../../lib/payroll-egypt.js";
import { salaryPrivacy } from "../../lib/salary-privacy.js";
import dataRouter from "./data.js";
import documentsRouter from "./documents.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  CreateHrContractBody,
  CreateHrDepartmentBody,
  CreateHrEmployeeBody,
  CreateHrLeaveBody,
  CreatePayrollRunBody,
  PayPayrollRunBody,
  DecideHrLeaveBody,
  HrAttendanceQuery,
  HrEmployeeFilterQuery,
  HrEmployeesQuery,
  HrListQuery,
  PayrollLineParams,
  SaveHrAttendanceBody,
  UpdateHrContractBody,
  UpdateHrDepartmentBody,
  UpdateHrEmployeeBody,
  UpdatePayrollLineBody,
} from "../../validation/schemas.js";

const router: Router = Router();

// Before every route of the module, the exports included.
router.use(salaryPrivacy);

// Import and export come first: /employees/export.csv must not be read as /employees/:id.
router.use(dataRouter);
router.use(documentsRouter);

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

const dayCount = (start: string, end: string): number => {
  const a = new Date(`${start}T00:00:00Z`).getTime();
  const b = new Date(`${end}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
};

const monthRange = (period: string): { start: string; end: string } | null => {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  const start = `${m[1]}-${m[2]}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { start, end: `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}` };
};

// ─── Summary ──────────────────────────────────────────────────────────────

router.get(
  "/summary",
  requirePermission("hr", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [employees] = await tenantDb
          .select({
            active:
              sql<number>`count(*) filter (where ${hrEmployeesTable.status} = 'active')`.mapWith(
                Number,
              ),
            onLeave:
              sql<number>`count(*) filter (where ${hrEmployeesTable.status} = 'on_leave')`.mapWith(
                Number,
              ),
            total: count(),
            monthlyPayroll:
              sql<number>`coalesce(sum(${hrEmployeesTable.baseSalary} + ${hrEmployeesTable.housingAllowance} + ${hrEmployeesTable.transportAllowance}) filter (where ${hrEmployeesTable.status} = 'active'), 0)`.mapWith(
                Number,
              ),
          })
          .from(hrEmployeesTable);

        const [departments] = await tenantDb
          .select({ total: count() })
          .from(hrDepartmentsTable);

        const [leave] = await tenantDb
          .select({
            pending:
              sql<number>`count(*) filter (where ${hrLeaveRequestsTable.status} = 'pending')`.mapWith(
                Number,
              ),
            approvedThisMonth:
              sql<number>`count(*) filter (where ${hrLeaveRequestsTable.status} = 'approved' and ${hrLeaveRequestsTable.startDate} >= date_trunc('month', current_date))`.mapWith(
                Number,
              ),
          })
          .from(hrLeaveRequestsTable);

        const [attendance] = await tenantDb
          .select({
            presentToday:
              sql<number>`count(*) filter (where ${hrAttendanceTable.status} = 'present')`.mapWith(
                Number,
              ),
            absentToday:
              sql<number>`count(*) filter (where ${hrAttendanceTable.status} = 'absent')`.mapWith(
                Number,
              ),
            lateToday:
              sql<number>`count(*) filter (where ${hrAttendanceTable.status} = 'late')`.mapWith(
                Number,
              ),
          })
          .from(hrAttendanceTable)
          .where(eq(hrAttendanceTable.workDate, sql`current_date`));

        const [lastRun] = await tenantDb
          .select({
            period: hrPayrollRunsTable.period,
            status: hrPayrollRunsTable.status,
            totalNet: hrPayrollRunsTable.totalNet,
            employeeCount: hrPayrollRunsTable.employeeCount,
          })
          .from(hrPayrollRunsTable)
          .orderBy(desc(hrPayrollRunsTable.period))
          .limit(1);

        const byDepartment = await tenantDb
          .select({
            departmentId: hrDepartmentsTable.id,
            nameAr: hrDepartmentsTable.nameAr,
            nameEn: hrDepartmentsTable.nameEn,
            headcount:
              sql<number>`count(${hrEmployeesTable.id}) filter (where ${hrEmployeesTable.status} = 'active')`.mapWith(
                Number,
              ),
          })
          .from(hrDepartmentsTable)
          .leftJoin(
            hrEmployeesTable,
            eq(hrEmployeesTable.departmentId, hrDepartmentsTable.id),
          )
          .groupBy(
            hrDepartmentsTable.id,
            hrDepartmentsTable.nameAr,
            hrDepartmentsTable.nameEn,
          )
          .orderBy(asc(hrDepartmentsTable.nameAr));

        return {
          employees,
          departments: departments?.total ?? 0,
          leave,
          attendance: attendance ?? {
            presentToday: 0,
            absentToday: 0,
            lateToday: 0,
          },
          lastPayrollRun: lastRun ?? null,
          byDepartment,
        };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Departments ──────────────────────────────────────────────────────────

router.get(
  "/departments",
  requirePermission("hr", "view"),
  validate({ query: HrListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            id: hrDepartmentsTable.id,
            code: hrDepartmentsTable.code,
            nameAr: hrDepartmentsTable.nameAr,
            nameEn: hrDepartmentsTable.nameEn,
            costCenter: hrDepartmentsTable.costCenter,
            managerEmployeeId: hrDepartmentsTable.managerEmployeeId,
            isActive: hrDepartmentsTable.isActive,
            headcount:
              sql<number>`count(${hrEmployeesTable.id}) filter (where ${hrEmployeesTable.status} = 'active')`.mapWith(
                Number,
              ),
          })
          .from(hrDepartmentsTable)
          .leftJoin(
            hrEmployeesTable,
            eq(hrEmployeesTable.departmentId, hrDepartmentsTable.id),
          )
          .groupBy(hrDepartmentsTable.id)
          .orderBy(asc(hrDepartmentsTable.nameAr));
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/departments",
  requirePermission("hr", "create"),
  validate({ body: CreateHrDepartmentBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      if (!body.code || !body.nameAr) {
        res.status(400).json({
          success: false,
          message: "الكود والاسم بالعربية مطلوبان",
          messageEn: "code and nameAr are required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(hrDepartmentsTable)
          .values({
            code: String(body.code),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn ?? ""),
            costCenter: String(body.costCenter ?? ""),
            managerEmployeeId: body.managerEmployeeId
              ? Number(body.managerEmployeeId)
              : null,
            descriptionAr: String(body.descriptionAr ?? ""),
            descriptionEn: String(body.descriptionEn ?? ""),
            isActive:
              body.isActive === undefined ? true : Boolean(body.isActive),
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created HR department ${created.code}`,
        module: "hr",
        entityType: "hr_department",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/departments/:id",
  requirePermission("hr", "edit"),
  validate({ params: IdParams, body: UpdateHrDepartmentBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (body.nameAr !== undefined) patch.nameAr = String(body.nameAr);
      if (body.nameEn !== undefined) patch.nameEn = String(body.nameEn);
      if (body.costCenter !== undefined)
        patch.costCenter = String(body.costCenter);
      if (body.managerEmployeeId !== undefined)
        patch.managerEmployeeId = body.managerEmployeeId
          ? Number(body.managerEmployeeId)
          : null;
      if (body.descriptionAr !== undefined)
        patch.descriptionAr = String(body.descriptionAr);
      if (body.descriptionEn !== undefined)
        patch.descriptionEn = String(body.descriptionEn);
      if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);

      if (Object.keys(patch).length === 0) {
        res.status(400).json({
          success: false,
          message: "لا يوجد ما يُحدَّث",
          messageEn: "nothing to update",
        });
        return;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(hrDepartmentsTable)
          .set(patch)
          .where(eq(hrDepartmentsTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "القسم غير موجود",
          messageEn: "department not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated HR department ${updated.code}`,
        module: "hr",
        entityType: "hr_department",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/departments/:id",
  requirePermission("hr", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [staffed] = await tenantDb
          .select({ total: count() })
          .from(hrEmployeesTable)
          .where(eq(hrEmployeesTable.departmentId, id));
        if ((staffed?.total ?? 0) > 0) return { blocked: true as const };
        const [row] = await tenantDb
          .delete(hrDepartmentsTable)
          .where(eq(hrDepartmentsTable.id, id))
          .returning();
        return { blocked: false as const, row };
      });

      if (result.blocked) {
        res.status(409).json({
          success: false,
          message: "هذا القسم عليه مشتركون، انقلهم قبل حذفه",
          messageEn:
            "this department still has members; move them before deleting it",
        });
        return;
      }
      if (!result.row) {
        res.status(404).json({
          success: false,
          message: "القسم غير موجود",
          messageEn: "department not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted HR department ${result.row.code}`,
        module: "hr",
        entityType: "hr_department",
        entityId: result.row.id,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Employees ────────────────────────────────────────────────────────────

router.get(
  "/employees",
  requirePermission("hr", "view"),
  validate({ query: HrEmployeesQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const q = String(req.query.q ?? "").trim();
      const status = String(req.query.status ?? "").trim();
      const departmentId = req.query.departmentId
        ? Number(req.query.departmentId)
        : null;
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
      // `page` is what the paged list sends; `offset` stays for older callers
      const page = req.query.page
        ? Math.max(1, Number(req.query.page) || 1)
        : null;
      const offset = page
        ? (page - 1) * limit
        : Math.max(0, Number(req.query.offset) || 0);

      const filters: SQL[] = [];
      if (q) {
        const like = `%${q}%`;
        const match = or(
          ilike(hrEmployeesTable.fullNameAr, like),
          ilike(hrEmployeesTable.fullNameEn, like),
          ilike(hrEmployeesTable.code, like),
          ilike(hrEmployeesTable.phone, like),
          ilike(hrEmployeesTable.nationalId, like),
        );
        if (match) filters.push(match);
      }
      if (status) filters.push(eq(hrEmployeesTable.status, status));
      if (departmentId)
        filters.push(eq(hrEmployeesTable.departmentId, departmentId));
      const where = filters.length ? and(...filters) : undefined;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const rows = await tenantDb
          .select({
            id: hrEmployeesTable.id,
            code: hrEmployeesTable.code,
            fullNameAr: hrEmployeesTable.fullNameAr,
            fullNameEn: hrEmployeesTable.fullNameEn,
            phone: hrEmployeesTable.phone,
            nationalId: hrEmployeesTable.nationalId,
            departmentId: hrEmployeesTable.departmentId,
            departmentNameAr: hrDepartmentsTable.nameAr,
            departmentNameEn: hrDepartmentsTable.nameEn,
            jobTitleAr: hrEmployeesTable.jobTitleAr,
            jobTitleEn: hrEmployeesTable.jobTitleEn,
            employmentType: hrEmployeesTable.employmentType,
            hireDate: hrEmployeesTable.hireDate,
            status: hrEmployeesTable.status,
            baseSalary: hrEmployeesTable.baseSalary,
            housingAllowance: hrEmployeesTable.housingAllowance,
            transportAllowance: hrEmployeesTable.transportAllowance,
            annualLeaveDays: hrEmployeesTable.annualLeaveDays,
          })
          .from(hrEmployeesTable)
          .leftJoin(
            hrDepartmentsTable,
            eq(hrEmployeesTable.departmentId, hrDepartmentsTable.id),
          )
          .where(where)
          .orderBy(asc(hrEmployeesTable.fullNameAr))
          .limit(limit)
          .offset(offset);

        const [total] = await tenantDb
          .select({ total: count() })
          .from(hrEmployeesTable)
          .where(where);

        return {
          items: rows,
          total: total?.total ?? 0,
          page: page ?? Math.floor(offset / limit) + 1,
          limit,
        };
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/employees",
  requirePermission("hr", "create"),
  validate({ body: CreateHrEmployeeBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      if (!body.code || !body.fullNameAr || !body.hireDate) {
        res.status(400).json({
          success: false,
          message: "الكود والاسم بالعربية وتاريخ التعيين مطلوبة",
          messageEn: "code, fullNameAr and hireDate are required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(hrEmployeesTable)
          .values({
            code: String(body.code),
            fullNameAr: String(body.fullNameAr),
            fullNameEn: String(body.fullNameEn ?? ""),
            nationalId: String(body.nationalId ?? ""),
            phone: String(body.phone ?? ""),
            email: String(body.email ?? ""),
            address: String(body.address ?? ""),
            departmentId: body.departmentId ? Number(body.departmentId) : null,
            jobTitleAr: String(body.jobTitleAr ?? ""),
            jobTitleEn: String(body.jobTitleEn ?? ""),
            employmentType: String(body.employmentType ?? "full_time"),
            hireDate: String(body.hireDate),
            endDate: body.endDate ? String(body.endDate) : null,
            baseSalary: money(body.baseSalary),
            housingAllowance: money(body.housingAllowance),
            transportAllowance: money(body.transportAllowance),
            annualLeaveDays: Number(body.annualLeaveDays ?? 21),
            status: String(body.status ?? "active"),
            profileId: body.profileId ? Number(body.profileId) : null,
            managerId: body.managerId ? Number(body.managerId) : null,
            gender: String(body.gender ?? ""),
            nationality: String(body.nationality ?? ""),
            maritalStatus: String(body.maritalStatus ?? ""),
            phoneSecondary: String(body.phoneSecondary ?? ""),
            personalEmail: String(body.personalEmail ?? ""),
            emergencyContactName: String(body.emergencyContactName ?? ""),
            emergencyContactPhone: String(body.emergencyContactPhone ?? ""),
            workPermitNumber: String(body.workPermitNumber ?? ""),
            residencyNumber: String(body.residencyNumber ?? ""),
            bankName: String(body.bankName ?? ""),
            bankAccountNumber: String(body.bankAccountNumber ?? ""),
            bankIban: String(body.bankIban ?? ""),
            nationalIdExpiry: body.nationalIdExpiry
              ? String(body.nationalIdExpiry)
              : null,
            birthDate: body.birthDate ? String(body.birthDate) : null,
            contractStartDate: body.contractStartDate
              ? String(body.contractStartDate)
              : null,
            contractEndDate: body.contractEndDate
              ? String(body.contractEndDate)
              : null,
            workPermitExpiry: body.workPermitExpiry
              ? String(body.workPermitExpiry)
              : null,
            residencyExpiry: body.residencyExpiry
              ? String(body.residencyExpiry)
              : null,
            notes: String(body.notes ?? ""),
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created employee ${created.code} (${created.fullNameAr})`,
        module: "hr",
        entityType: "hr_employee",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/employees/:id",
  requirePermission("hr", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [employee] = await tenantDb
          .select()
          .from(hrEmployeesTable)
          .where(eq(hrEmployeesTable.id, id))
          .limit(1);
        if (!employee) return null;

        const [department] = employee.departmentId
          ? await tenantDb
              .select({
                id: hrDepartmentsTable.id,
                nameAr: hrDepartmentsTable.nameAr,
                nameEn: hrDepartmentsTable.nameEn,
                costCenter: hrDepartmentsTable.costCenter,
              })
              .from(hrDepartmentsTable)
              .where(eq(hrDepartmentsTable.id, employee.departmentId))
              .limit(1)
          : [null];

        const contracts = await tenantDb
          .select()
          .from(hrContractsTable)
          .where(eq(hrContractsTable.employeeId, id))
          .orderBy(desc(hrContractsTable.startDate));

        const leave = await tenantDb
          .select()
          .from(hrLeaveRequestsTable)
          .where(eq(hrLeaveRequestsTable.employeeId, id))
          .orderBy(desc(hrLeaveRequestsTable.startDate))
          .limit(20);

        const attendance = await tenantDb
          .select()
          .from(hrAttendanceTable)
          .where(eq(hrAttendanceTable.employeeId, id))
          .orderBy(desc(hrAttendanceTable.workDate))
          .limit(30);

        // Leave taken this year against the entitlement on the employee record,
        // so the page answers "how many days do I have left" instead of making
        // someone add up the requests by hand.
        const [leaveTotals] = await tenantDb
          .select({
            approvedDays:
              sql<number>`coalesce(sum(${hrLeaveRequestsTable.days}) filter (where ${hrLeaveRequestsTable.status} = 'approved' and ${hrLeaveRequestsTable.startDate} >= date_trunc('year', current_date)), 0)`.mapWith(
                Number,
              ),
            pendingDays:
              sql<number>`coalesce(sum(${hrLeaveRequestsTable.days}) filter (where ${hrLeaveRequestsTable.status} = 'pending'), 0)`.mapWith(
                Number,
              ),
          })
          .from(hrLeaveRequestsTable)
          .where(eq(hrLeaveRequestsTable.employeeId, id));

        const payroll = await tenantDb
          .select({
            id: hrPayrollLinesTable.id,
            period: hrPayrollRunsTable.period,
            status: hrPayrollRunsTable.status,
            basicSalary: hrPayrollLinesTable.basicSalary,
            allowances: hrPayrollLinesTable.allowances,
            overtime: hrPayrollLinesTable.overtime,
            deductions: hrPayrollLinesTable.deductions,
            net: hrPayrollLinesTable.net,
          })
          .from(hrPayrollLinesTable)
          .innerJoin(
            hrPayrollRunsTable,
            eq(hrPayrollLinesTable.runId, hrPayrollRunsTable.id),
          )
          .where(eq(hrPayrollLinesTable.employeeId, id))
          .orderBy(desc(hrPayrollRunsTable.period))
          .limit(12);

        const approvedDays = leaveTotals?.approvedDays ?? 0;
        const pendingDays = leaveTotals?.pendingDays ?? 0;

        return {
          employee,
          department,
          contracts,
          leave,
          attendance,
          payroll,
          leaveBalance: {
            entitlement: employee.annualLeaveDays,
            taken: approvedDays,
            pending: pendingDays,
            remaining: Math.max(0, employee.annualLeaveDays - approvedDays),
          },
        };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "العضو غير موجود",
          messageEn: "member not found",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/employees/:id",
  requirePermission("hr", "edit"),
  validate({ params: IdParams, body: UpdateHrEmployeeBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      const text = [
        "fullNameAr",
        "fullNameEn",
        "nationalId",
        "phone",
        "email",
        "address",
        "jobTitleAr",
        "jobTitleEn",
        "employmentType",
        "status",
        "notes",
        "gender",
        "nationality",
        "maritalStatus",
        "phoneSecondary",
        "personalEmail",
        "emergencyContactName",
        "emergencyContactPhone",
        "workPermitNumber",
        "residencyNumber",
        "bankName",
        "bankAccountNumber",
        "bankIban",
      ] as const;
      for (const key of text) {
        if (body[key] !== undefined) patch[key] = String(body[key] ?? "");
      }
      if (body.code) patch.code = String(body.code);
      if (body.profileId !== undefined)
        patch.profileId = body.profileId ? Number(body.profileId) : null;
      if (body.departmentId !== undefined)
        patch.departmentId = body.departmentId
          ? Number(body.departmentId)
          : null;
      if (body.hireDate !== undefined) patch.hireDate = String(body.hireDate);
      if (body.endDate !== undefined)
        patch.endDate = body.endDate ? String(body.endDate) : null;
      if (body.baseSalary !== undefined)
        patch.baseSalary = money(body.baseSalary);
      if (body.housingAllowance !== undefined)
        patch.housingAllowance = money(body.housingAllowance);
      if (body.transportAllowance !== undefined)
        patch.transportAllowance = money(body.transportAllowance);
      if (body.annualLeaveDays !== undefined)
        patch.annualLeaveDays = Number(body.annualLeaveDays);
      if (Number(body.managerId) === Number(req.params.id)) {
        res.status(400).json({
          success: false,
          message: "Someone cannot be their own manager.",
          messageAr: "مينفعش حد يبقى مدير نفسه.",
        });
        return;
      }
      if (body.managerId !== undefined)
        patch.managerId = body.managerId ? Number(body.managerId) : null;
      if (body.nationalIdExpiry !== undefined)
        patch.nationalIdExpiry = body.nationalIdExpiry
          ? String(body.nationalIdExpiry)
          : null;
      if (body.birthDate !== undefined)
        patch.birthDate = body.birthDate ? String(body.birthDate) : null;
      if (body.contractStartDate !== undefined)
        patch.contractStartDate = body.contractStartDate
          ? String(body.contractStartDate)
          : null;
      if (body.contractEndDate !== undefined)
        patch.contractEndDate = body.contractEndDate
          ? String(body.contractEndDate)
          : null;
      if (body.workPermitExpiry !== undefined)
        patch.workPermitExpiry = body.workPermitExpiry
          ? String(body.workPermitExpiry)
          : null;
      if (body.residencyExpiry !== undefined)
        patch.residencyExpiry = body.residencyExpiry
          ? String(body.residencyExpiry)
          : null;

      if (Object.keys(patch).length === 0) {
        res.status(400).json({
          success: false,
          message: "لا يوجد ما يُحدَّث",
          messageEn: "nothing to update",
        });
        return;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(hrEmployeesTable)
          .set(patch)
          .where(eq(hrEmployeesTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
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
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated employee ${updated.code} (${updated.fullNameAr})`,
        module: "hr",
        entityType: "hr_employee",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/employees/:id",
  requirePermission("hr", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        // Everything that would go with them. Payroll lines already refused;
        // the rest were ON DELETE CASCADE, so a delete quietly took the
        // person's contracts, leave, attendance and documents with it.
        const counted = async (table: any, kind: string) => {
          const [row] = await tenantDb
            .select({ total: sql<number>`count(*)::int` })
            .from(table)
            .where(eq(table.employeeId, id));
          const n = Number(row?.total ?? 0);
          return n > 0 ? { kind, n } : null;
        };
        const history = (
          await Promise.all([
            counted(hrPayrollLinesTable, "payroll line"),
            counted(hrContractsTable, "contract"),
            counted(hrLeaveRequestsTable, "leave request"),
            counted(hrAttendanceTable, "attendance record"),
            counted(hrMemberDocumentsTable, "document"),
          ])
        ).filter((x): x is { kind: string; n: number } => x !== null);
        if (history.length > 0) return { blocked: true as const, history };
        const [row] = await tenantDb
          .delete(hrEmployeesTable)
          .where(eq(hrEmployeesTable.id, id))
          .returning();
        return { blocked: false as const, row };
      });

      if (result.blocked) {
        res.status(409).json({
          success: false,
          message: `this member has ${historyPartsEn(result.history)}; set them to terminated instead of deleting`,
          messageAr: `لا يمكن حذف المشترك لأن له سجلاً: ${historyPartsAr(result.history)}. اجعله منتهي الخدمة بدلاً من حذفه.`,
          used: result.history.map(
            (h) => `${h.n} ${h.kind}${h.n === 1 ? "" : "s"}`,
          ),
        });
        return;
      }
      if (!result.row) {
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
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted employee ${result.row.code} (${result.row.fullNameAr})`,
        module: "hr",
        entityType: "hr_employee",
        entityId: result.row.id,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Contracts ────────────────────────────────────────────────────────────

router.get(
  "/contracts",
  requirePermission("hr", "view"),
  validate({ query: HrEmployeeFilterQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const employeeId = req.query.employeeId
        ? Number(req.query.employeeId)
        : null;
      const status = String(req.query.status ?? "").trim();

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const filters: SQL[] = [];
        if (employeeId)
          filters.push(eq(hrContractsTable.employeeId, employeeId));
        if (status) filters.push(eq(hrContractsTable.status, status));
        return tenantDb
          .select({
            id: hrContractsTable.id,
            employeeId: hrContractsTable.employeeId,
            employeeNameAr: hrEmployeesTable.fullNameAr,
            contractNo: hrContractsTable.contractNo,
            contractType: hrContractsTable.contractType,
            startDate: hrContractsTable.startDate,
            endDate: hrContractsTable.endDate,
            basicSalary: hrContractsTable.basicSalary,
            allowances: hrContractsTable.allowances,
            status: hrContractsTable.status,
            notes: hrContractsTable.notes,
          })
          .from(hrContractsTable)
          .innerJoin(
            hrEmployeesTable,
            eq(hrContractsTable.employeeId, hrEmployeesTable.id),
          )
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(desc(hrContractsTable.startDate));
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/contracts",
  requirePermission("hr", "create"),
  validate({ body: CreateHrContractBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      const employeeId = Number(body.employeeId);
      if (!employeeId || !body.contractNo || !body.startDate) {
        res.status(400).json({
          success: false,
          message: "رقم المشترك ورقم العقد وتاريخ البداية مطلوبة",
          messageEn: "employeeId, contractNo and startDate are required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [employee] = await tenantDb
          .select()
          .from(hrEmployeesTable)
          .where(eq(hrEmployeesTable.id, employeeId))
          .limit(1);
        if (!employee) return null;

        const [row] = await tenantDb
          .insert(hrContractsTable)
          .values({
            employeeId,
            contractNo: String(body.contractNo),
            contractType: String(body.contractType ?? "limited"),
            startDate: String(body.startDate),
            endDate: body.endDate ? String(body.endDate) : null,
            basicSalary: money(body.basicSalary, employee.baseSalary),
            allowances: money(body.allowances),
            status: String(body.status ?? "active"),
            notes: String(body.notes ?? ""),
          })
          .returning();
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
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Added contract ${created.contractNo} for employee #${created.employeeId}`,
        module: "hr",
        entityType: "hr_contract",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/contracts/:id",
  requirePermission("hr", "edit"),
  validate({ params: IdParams, body: UpdateHrContractBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (body.contractType !== undefined)
        patch.contractType = String(body.contractType);
      if (body.startDate !== undefined)
        patch.startDate = String(body.startDate);
      if (body.endDate !== undefined)
        patch.endDate = body.endDate ? String(body.endDate) : null;
      if (body.basicSalary !== undefined)
        patch.basicSalary = money(body.basicSalary);
      if (body.allowances !== undefined)
        patch.allowances = money(body.allowances);
      if (body.status !== undefined) patch.status = String(body.status);
      if (body.notes !== undefined) patch.notes = String(body.notes);

      if (Object.keys(patch).length === 0) {
        res.status(400).json({
          success: false,
          message: "لا يوجد ما يُحدَّث",
          messageEn: "nothing to update",
        });
        return;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(hrContractsTable)
          .set(patch)
          .where(eq(hrContractsTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "العقد غير موجود",
          messageEn: "contract not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated contract ${updated.contractNo}`,
        module: "hr",
        entityType: "hr_contract",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/contracts/:id",
  requirePermission("hr", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const row = await withTenant(propertyId, async (tenantDb) => {
        const [deleted] = await tenantDb
          .delete(hrContractsTable)
          .where(eq(hrContractsTable.id, id))
          .returning();
        return deleted;
      });

      if (!row) {
        res.status(404).json({
          success: false,
          message: "العقد غير موجود",
          messageEn: "contract not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted contract ${row.contractNo}`,
        module: "hr",
        entityType: "hr_contract",
        entityId: row.id,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Leave ────────────────────────────────────────────────────────────────

router.get(
  "/leave",
  requirePermission("hr", "view"),
  validate({ query: HrEmployeeFilterQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "").trim();
      const employeeId = req.query.employeeId
        ? Number(req.query.employeeId)
        : null;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const filters: SQL[] = [];
        if (status) filters.push(eq(hrLeaveRequestsTable.status, status));
        if (employeeId)
          filters.push(eq(hrLeaveRequestsTable.employeeId, employeeId));
        return tenantDb
          .select({
            id: hrLeaveRequestsTable.id,
            employeeId: hrLeaveRequestsTable.employeeId,
            employeeNameAr: hrEmployeesTable.fullNameAr,
            employeeCode: hrEmployeesTable.code,
            leaveType: hrLeaveRequestsTable.leaveType,
            startDate: hrLeaveRequestsTable.startDate,
            endDate: hrLeaveRequestsTable.endDate,
            days: hrLeaveRequestsTable.days,
            reason: hrLeaveRequestsTable.reason,
            status: hrLeaveRequestsTable.status,
            decidedBy: hrLeaveRequestsTable.decidedBy,
            decidedAt: hrLeaveRequestsTable.decidedAt,
            decisionNote: hrLeaveRequestsTable.decisionNote,
          })
          .from(hrLeaveRequestsTable)
          .innerJoin(
            hrEmployeesTable,
            eq(hrLeaveRequestsTable.employeeId, hrEmployeesTable.id),
          )
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(desc(hrLeaveRequestsTable.startDate))
          .limit(300);
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/leave",
  requirePermission("hr", "create"),
  validate({ body: CreateHrLeaveBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      const employeeId = Number(body.employeeId);
      if (!employeeId || !body.startDate || !body.endDate) {
        res.status(400).json({
          success: false,
          message: "رقم المشترك وتاريخا البداية والنهاية مطلوبة",
          messageEn: "employeeId, startDate and endDate are required",
        });
        return;
      }

      const start = String(body.startDate);
      const end = String(body.endDate);
      const days = dayCount(start, end);
      if (days <= 0) {
        res.status(400).json({
          success: false,
          message: "تاريخ النهاية قبل تاريخ البداية",
          messageEn: "endDate is before startDate",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [employee] = await tenantDb
          .select()
          .from(hrEmployeesTable)
          .where(eq(hrEmployeesTable.id, employeeId))
          .limit(1);
        if (!employee) return null;

        // The same days asked for twice would be counted twice.
        const [other] = await tenantDb
          .select({
            startDate: hrLeaveRequestsTable.startDate,
            endDate: hrLeaveRequestsTable.endDate,
          })
          .from(hrLeaveRequestsTable)
          .where(
            and(
              eq(hrLeaveRequestsTable.employeeId, employeeId),
              inArray(hrLeaveRequestsTable.status, ["pending", "approved"]),
              lte(hrLeaveRequestsTable.startDate, end),
              gte(hrLeaveRequestsTable.endDate, start),
            ),
          )
          .limit(1);
        if (other) return { overlaps: other };

        const [row] = await tenantDb
          .insert(hrLeaveRequestsTable)
          .values({
            employeeId,
            leaveType: String(body.leaveType ?? "annual"),
            startDate: start,
            endDate: end,
            days,
            reason: String(body.reason ?? ""),
            status: "pending",
          })
          .returning();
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

      if ("overlaps" in created) {
        const { startDate, endDate } = created.overlaps;
        res.status(409).json({
          success: false,
          message: `There is already a leave from ${startDate} to ${endDate}.`,
          messageAr: `فيه إجازة متسجلة بالفعل من ${startDate} لحد ${endDate}.`,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Requested ${created.days} day(s) of ${created.leaveType} leave for employee #${created.employeeId}`,
        module: "hr",
        entityType: "hr_leave_request",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/leave/:id/decide",
  requirePermission("hr", "approve"),
  validate({ params: IdParams, body: DecideHrLeaveBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const decision = String(body.decision ?? "").trim();
      if (decision !== "approved" && decision !== "rejected") {
        res.status(400).json({
          success: false,
          message: "القرار يجب أن يكون موافقة أو رفضاً",
          messageEn: "decision must be approved or rejected",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [request] = await tenantDb
          .select()
          .from(hrLeaveRequestsTable)
          .where(eq(hrLeaveRequestsTable.id, id))
          .limit(1);
        if (!request) return { missing: true as const };
        if (request.status !== "pending") return { settled: true as const };

        const [row] = await tenantDb
          .update(hrLeaveRequestsTable)
          .set({
            status: decision,
            decidedBy: actorOf(req).name,
            decidedAt: new Date(),
            decisionNote: String(body.note ?? ""),
          })
          .where(eq(hrLeaveRequestsTable.id, id))
          .returning();

        // Approved leave marks the employee on leave for those days, so the
        // attendance screen and the payroll run both see the same fact.
        if (decision === "approved") {
          const [employee] = await tenantDb
            .select()
            .from(hrEmployeesTable)
            .where(eq(hrEmployeesTable.id, row.employeeId))
            .limit(1);
          const today = hotelToday();
          if (
            employee &&
            employee.status === "active" &&
            row.startDate <= today &&
            row.endDate >= today
          ) {
            await tenantDb
              .update(hrEmployeesTable)
              .set({ status: "on_leave" })
              .where(eq(hrEmployeesTable.id, employee.id));
          }
        }

        return { row };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "الطلب غير موجود",
          messageEn: "request not found",
        });
        return;
      }
      if ("settled" in result) {
        res.status(409).json({
          success: false,
          message: "هذا الطلب تم البت فيه بالفعل",
          messageEn: "this request has already been decided",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `${decision === "approved" ? "Approved" : "Rejected"} leave request #${result.row.id}`,
        module: "hr",
        entityType: "hr_leave_request",
        entityId: result.row.id,
      });

      res.json({ success: true, data: result.row });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Attendance ───────────────────────────────────────────────────────────

router.get(
  "/attendance",
  requirePermission("hr", "view"),
  validate({ query: HrAttendanceQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const workDate = String(req.query.date ?? hotelToday());

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            employeeId: hrEmployeesTable.id,
            code: hrEmployeesTable.code,
            fullNameAr: hrEmployeesTable.fullNameAr,
            jobTitleAr: hrEmployeesTable.jobTitleAr,
            departmentNameAr: hrDepartmentsTable.nameAr,
            employeeStatus: hrEmployeesTable.status,
            attendanceId: hrAttendanceTable.id,
            status: hrAttendanceTable.status,
            checkIn: hrAttendanceTable.checkIn,
            checkOut: hrAttendanceTable.checkOut,
            lateMinutes: hrAttendanceTable.lateMinutes,
            overtimeMinutes: hrAttendanceTable.overtimeMinutes,
            notes: hrAttendanceTable.notes,
          })
          .from(hrEmployeesTable)
          .leftJoin(
            hrDepartmentsTable,
            eq(hrEmployeesTable.departmentId, hrDepartmentsTable.id),
          )
          .leftJoin(
            hrAttendanceTable,
            and(
              eq(hrAttendanceTable.employeeId, hrEmployeesTable.id),
              eq(hrAttendanceTable.workDate, workDate),
            ),
          )
          .where(sql`${hrEmployeesTable.status} in ('active', 'on_leave')`)
          .orderBy(asc(hrEmployeesTable.fullNameAr));
      });

      res.json({ success: true, data: { workDate, rows } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/attendance",
  requirePermission("hr", "edit"),
  validate({ body: SaveHrAttendanceBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      const workDate = String(body.workDate ?? "");
      const rows = Array.isArray(body.rows)
        ? (body.rows as Record<string, unknown>[])
        : [];
      if (!workDate || rows.length === 0) {
        res.status(400).json({
          success: false,
          message: "تاريخ العمل وسطر واحد على الأقل مطلوبان",
          messageEn: "workDate and at least one row are required",
        });
        return;
      }

      const saved = await withTenant(propertyId, async (tenantDb) => {
        const written: number[] = [];
        for (const row of rows) {
          const employeeId = Number(row.employeeId);
          if (!employeeId) continue;
          const values = {
            employeeId,
            workDate,
            status: String(row.status ?? "present"),
            checkIn: String(row.checkIn ?? ""),
            checkOut: String(row.checkOut ?? ""),
            lateMinutes: Number(row.lateMinutes ?? 0),
            overtimeMinutes: Number(row.overtimeMinutes ?? 0),
            notes: String(row.notes ?? ""),
          };
          const [row2] = await tenantDb
            .insert(hrAttendanceTable)
            .values(values)
            .onConflictDoUpdate({
              target: [
                hrAttendanceTable.employeeId,
                hrAttendanceTable.workDate,
              ],
              set: {
                status: values.status,
                checkIn: values.checkIn,
                checkOut: values.checkOut,
                lateMinutes: values.lateMinutes,
                overtimeMinutes: values.overtimeMinutes,
                notes: values.notes,
              },
            })
            .returning({ id: hrAttendanceTable.id });
          if (row2) written.push(row2.id);
        }
        return written;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Marked attendance for ${saved.length} employee(s) on ${workDate}`,
        module: "hr",
        entityType: "hr_attendance",
        entityId: undefined,
      });

      res.json({ success: true, data: { saved: saved.length, workDate } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Payroll ──────────────────────────────────────────────────────────────

/**
 * What the payroll calculation currently includes. The screen prints this
 * beside the run, because a net figure with a missing insurance branch is a
 * partial number and the person reading it has to know that.
 */
router.get(
  "/payroll/insurance-branches",
  requirePermission("hr", "view"),
  async (_req: Request, res: Response): Promise<void> => {
    res.json({
      success: true,
      data: {
        branches: EGYPT_INSURANCE_BRANCHES_2027,
        partial: payrollIsPartial(),
        taxSource:
          "Law 91/2005 art. 8 and 13(1) as amended by Law 7/2024 (Official Gazette 7 bis (a), 21 Feb 2024)",
        insuranceSource:
          "Law 148/2019 art. 19 with the NOSI announcement of 1 Jan 2027",
      },
    });
  },
);

/**
 * What each person has already been paid and withheld this calendar year,
 * from runs that actually went through. The income tax is on the year to date,
 * so without this the first month of a year would be taxed as if the year
 * started in July.
 */
async function paidThisYear(
  tenantDb: any,
  period: string,
): Promise<Map<number, { gross: number; insurance: number; tax: number }>> {
  const { rows } = await tenantDb.execute(sql`
    SELECT l.employee_id,
           SUM(l.basic_salary + l.allowances + l.overtime) AS gross,
           SUM(l.employee_insurance) AS insurance,
           SUM(l.income_tax) AS tax
      FROM hr_payroll_lines l
      JOIN hr_payroll_runs r ON r.id = l.run_id
     WHERE r.period >= ${`${period.slice(0, 4)}-01`}
       AND r.period < ${period}
       AND r.status IN ('approved', 'paid')
     GROUP BY l.employee_id
  `);
  return new Map(
    (rows ?? []).map((row: any) => [
      Number(row.employee_id),
      {
        gross: Number(row.gross ?? 0),
        insurance: Number(row.insurance ?? 0),
        tax: Number(row.tax ?? 0),
      },
    ]),
  );
}

router.get(
  "/payroll",
  requirePermission("hr", "view_salary"),
  validate({ query: HrListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .orderBy(desc(hrPayrollRunsTable.period));
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/payroll",
  requirePermission("hr", "run_payroll"),
  validate({ body: CreatePayrollRunBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String((req.body as Record<string, unknown>).period ?? "");
      const range = monthRange(period);
      if (!range) {
        res.status(400).json({
          success: false,
          message: "الفترة يجب أن تكون بصيغة سنة-شهر",
          messageEn: "period must look like 2026-12",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [existing] = await tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.period, period))
          .limit(1);
        if (existing) return { existing };

        const employees = await tenantDb
          .select()
          .from(hrEmployeesTable)
          .where(
            and(
              sql`${hrEmployeesTable.status} in ('active', 'on_leave')`,
              sql`${hrEmployeesTable.hireDate} <= ${range.end}`,
              // someone who left before the month began has nothing due in it,
              // even when nobody changed their status
              sql`(${hrEmployeesTable.endDate} is null or ${hrEmployeesTable.endDate} >= ${range.start})`,
            ),
          )
          .orderBy(asc(hrEmployeesTable.fullNameAr));

        if (employees.length === 0) return { empty: true as const };

        // Pay what the contract in force says; the profile is only the
        // fallback for someone with no contract on file for this month.
        const contracts = await tenantDb
          .select({
            employeeId: hrContractsTable.employeeId,
            basicSalary: hrContractsTable.basicSalary,
            allowances: hrContractsTable.allowances,
            status: hrContractsTable.status,
            startDate: hrContractsTable.startDate,
            endDate: hrContractsTable.endDate,
          })
          .from(hrContractsTable)
          .where(
            inArray(
              hrContractsTable.employeeId,
              employees.map((e) => e.id),
            ),
          );

        const { lines } = draftPayroll(
          employees,
          contractsInForce(contracts, range),
        );

        const ytd = await paidThisYear(tenantDb, period);

        // The employee row carries a department id, not its name; the journal
        // splits by the name people read in the reports.
        const departmentRows = await tenantDb
          .select({
            id: hrDepartmentsTable.id,
            nameAr: hrDepartmentsTable.nameAr,
            nameEn: hrDepartmentsTable.nameEn,
          })
          .from(hrDepartmentsTable);
        const departmentName = new Map(
          departmentRows.map((d: any) => [
            d.id,
            String(d.nameAr || d.nameEn || ""),
          ]),
        );
        const departmentOf = new Map(
          employees.map((e: any) => [
            e.id,
            e.departmentId
              ? (departmentName.get(e.departmentId) ?? "")
              : String(e.department ?? ""),
          ]),
        );

        let totalGross = 0;
        let totalNet = 0;
        let totalIncomeTax = 0;
        let totalEmployeeInsurance = 0;
        let totalEmployerInsurance = 0;

        const priced = lines.map((line) => {
          const gross =
            Number(line.basicSalary) +
            Number(line.allowances) +
            Number(line.overtime);
          const before = ytd.get(line.employeeId);
          const slip = payslip({
            gross,
            otherDeductions: Number(line.deductions),
            grossYearToDate: before?.gross ?? 0,
            insuranceYearToDate: before?.insurance ?? 0,
            taxWithheldYearToDate: before?.tax ?? 0,
          });
          totalGross += gross;
          totalNet += Number(slip.net);
          totalIncomeTax += Number(slip.incomeTax);
          totalEmployeeInsurance += Number(slip.employeeInsurance);
          totalEmployerInsurance += Number(slip.employerInsurance);
          return {
            ...line,
            net: slip.net,
            incomeTax: slip.incomeTax,
            employeeInsurance: slip.employeeInsurance,
            employerInsurance: slip.employerInsurance,
            department: departmentOf.get(line.employeeId) ?? "",
          };
        });

        const [run] = await tenantDb
          .insert(hrPayrollRunsTable)
          .values({
            period,
            status: "draft",
            employeeCount: priced.length,
            totalGross: totalGross.toFixed(2),
            totalDeductions: "0.00",
            totalNet: totalNet.toFixed(2),
            totalIncomeTax: totalIncomeTax.toFixed(2),
            totalEmployeeInsurance: totalEmployeeInsurance.toFixed(2),
            totalEmployerInsurance: totalEmployerInsurance.toFixed(2),
            isPartial: payrollIsPartial(),
          })
          .returning();

        await tenantDb
          .insert(hrPayrollLinesTable)
          .values(priced.map((line) => ({ ...line, runId: run.id })));

        return { run };
      });

      if ("existing" in result) {
        res.status(409).json({
          success: false,
          message: `a payroll run for ${period} already exists`,
          data: result.existing,
        });
        return;
      }
      if ("empty" in result) {
        res.status(400).json({
          success: false,
          message: "لا يوجد أعضاء نشطون لإعداد مسير رواتب لهم",
          messageEn: "no active members to run payroll for",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created payroll run ${period} for ${result.run.employeeCount} employee(s), net ${result.run.totalNet}`,
        module: "hr",
        entityType: "hr_payroll_run",
        entityId: result.run.id,
      });

      res.status(201).json({ success: true, data: result.run });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/payroll/:id",
  requirePermission("hr", "view_salary"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [run] = await tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.id, id))
          .limit(1);
        if (!run) return null;
        const lines = await tenantDb
          .select()
          .from(hrPayrollLinesTable)
          .where(eq(hrPayrollLinesTable.runId, id))
          .orderBy(asc(hrPayrollLinesTable.employeeName));
        // An approved run posts its cost to the books; the run page shows what
        // landed there, so a payroll figure in the journal can be followed back.
        const ledger = await entriesForSource(tenantDb, "payroll", id);
        return { run, lines, ledger };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "مسير الرواتب غير موجود",
          messageEn: "payroll run not found",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/payroll/:id/lines/:lineId",
  requirePermission("hr", "run_payroll"),
  validate({ params: PayrollLineParams, body: UpdatePayrollLineBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const lineId = Number(req.params.lineId);
      const body = req.body as Record<string, unknown>;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [run] = await tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.id, id))
          .limit(1)
          .for("update");
        if (!run) return { missing: true as const };
        if (run.status !== "draft") return { locked: true as const };

        const [line] = await tenantDb
          .select()
          .from(hrPayrollLinesTable)
          .where(
            and(
              eq(hrPayrollLinesTable.id, lineId),
              eq(hrPayrollLinesTable.runId, id),
            ),
          )
          .limit(1);
        if (!line) return { noLine: true as const };

        const adjusted = adjustPayrollLine(line, body);
        if (adjusted.tooMuch) return { tooMuch: true as const };
        const { overtime, deductions } = adjusted;

        // Overtime is pay, so the insurance and the tax follow it, and the net
        // is what is left after them. A draft made before payslips carried
        // either has no insurance on its lines, and keeps its own arithmetic.
        let priced: Record<string, string> = { net: adjusted.net };
        if (Number(line.employeeInsurance) > 0) {
          const before = (await paidThisYear(tenantDb, run.period)).get(
            line.employeeId,
          );
          const slip = payslip({
            gross:
              Number(line.basicSalary) +
              Number(line.allowances) +
              Number(overtime),
            otherDeductions: Number(deductions),
            grossYearToDate: before?.gross ?? 0,
            insuranceYearToDate: before?.insurance ?? 0,
            taxWithheldYearToDate: before?.tax ?? 0,
          });
          if (Number(deductions) > 0 && Number(slip.net) < 0)
            return { tooMuch: true as const };
          priced = {
            net: slip.net,
            incomeTax: slip.incomeTax,
            employeeInsurance: slip.employeeInsurance,
            employerInsurance: slip.employerInsurance,
          };
        }

        const [updatedLine] = await tenantDb
          .update(hrPayrollLinesTable)
          .set({
            overtime,
            deductions,
            ...priced,
            notes: body.notes === undefined ? line.notes : String(body.notes),
          })
          .where(eq(hrPayrollLinesTable.id, lineId))
          .returning();

        // The run totals are recomputed from the lines every time one changes,
        // so the numbers the approval check reads are always the lines' own.
        const lines = await tenantDb
          .select()
          .from(hrPayrollLinesTable)
          .where(eq(hrPayrollLinesTable.runId, id));
        const totals = payrollRunTotals(lines);

        const [updatedRun] = await tenantDb
          .update(hrPayrollRunsTable)
          .set(totals)
          .where(eq(hrPayrollRunsTable.id, id))
          .returning();

        return { line: updatedLine, run: updatedRun };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "مسير الرواتب غير موجود",
          messageEn: "payroll run not found",
        });
        return;
      }
      if ("locked" in result) {
        res.status(409).json({
          success: false,
          message: "هذا المسير لم يعد مسودة، سطوره مثبتة",
          messageEn: "this run is no longer a draft; its lines are fixed",
        });
        return;
      }
      if ("noLine" in result) {
        res.status(404).json({
          success: false,
          message: "السطر غير موجود",
          messageEn: "line not found",
        });
        return;
      }
      if ("tooMuch" in result) {
        res.status(400).json({
          success: false,
          message: "الخصم أكبر من مستحقات السطر",
          messageEn: "the deduction is larger than the line's pay",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Adjusted payroll line #${lineId} on run ${result.run.period}: net ${result.line.net}`,
        module: "hr",
        entityType: "hr_payroll_line",
        entityId: result.line.id,
      });

      res.json({ success: true, data: { line: result.line, run: result.run } });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/payroll/:id/approve",
  requirePermission("hr", "approve_payroll"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [run] = await tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.id, id))
          .limit(1)
          .for("update");
        if (!run) return { missing: true as const };
        if (run.status !== "draft") return { settled: true as const };

        const [sums] = await tenantDb
          .select({
            lines: count(),
            gross:
              sql<number>`coalesce(sum(${hrPayrollLinesTable.basicSalary} + ${hrPayrollLinesTable.allowances} + ${hrPayrollLinesTable.overtime}), 0)`.mapWith(
                Number,
              ),
            deductions:
              sql<number>`coalesce(sum(${hrPayrollLinesTable.deductions}), 0)`.mapWith(
                Number,
              ),
            incomeTax:
              sql<number>`coalesce(sum(${hrPayrollLinesTable.incomeTax}), 0)`.mapWith(
                Number,
              ),
            employeeInsurance:
              sql<number>`coalesce(sum(${hrPayrollLinesTable.employeeInsurance}), 0)`.mapWith(
                Number,
              ),
            net: sql<number>`coalesce(sum(${hrPayrollLinesTable.net}), 0)`.mapWith(
              Number,
            ),
          })
          .from(hrPayrollLinesTable)
          .where(eq(hrPayrollLinesTable.runId, id));

        const balances = payrollRunBalances(run, sums);
        if (!balances) return { unbalanced: true as const, sums };

        const [updated] = await tenantDb
          .update(hrPayrollRunsTable)
          .set({
            status: "approved",
            approvedBy: actorOf(req).name,
            approvedAt: new Date(),
          })
          .where(eq(hrPayrollRunsTable.id, id))
          .returning();

        // An approved payroll is a cost the hotel now owes its staff, so it
        // posts to the ledger in the same breath. If the chart has no salary
        // account the run stays approved but the response says why nothing
        // posted, rather than pretending the books moved.
        const payrollLines = await tenantDb
          .select({
            department: hrPayrollLinesTable.department,
            gross: sql<string>`(${hrPayrollLinesTable.basicSalary} + ${hrPayrollLinesTable.allowances} + ${hrPayrollLinesTable.overtime})`,
            employerInsurance: hrPayrollLinesTable.employerInsurance,
          })
          .from(hrPayrollLinesTable)
          .where(eq(hrPayrollLinesTable.runId, updated.id));
        const ledger = await postToLedger(
          tenantDb,
          payrollPosting(updated, payrollLines),
        );

        return { run: updated, ledger };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "مسير الرواتب غير موجود",
          messageEn: "payroll run not found",
        });
        return;
      }
      if ("settled" in result) {
        res.status(409).json({
          success: false,
          message: "هذا المسير ليس مسودة",
          messageEn: "this run is not a draft",
        });
        return;
      }
      if ("unbalanced" in result) {
        res.status(409).json({
          success: false,
          message: "سطور المسير لا تطابق إجمالياته، لم تتم الموافقة على شيء",
          messageEn:
            "the payroll lines do not add up to the run totals; nothing was approved",
          data: result.sums,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Approved payroll run ${result.run.period}, net ${result.run.totalNet}`,
        module: "hr",
        entityType: "hr_payroll_run",
        entityId: result.run.id,
        ...postingRefusalFields(result.ledger),
      });

      res.json({ success: true, data: result.run, ledger: result.ledger });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/payroll/:id/pay",
  requirePermission("hr", "pay_payroll"),
  validate({ params: IdParams, body: PayPayrollRunBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const method = String(
        (req.body as Record<string, unknown>).paymentMethod ?? "bank_transfer",
      );

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [run] = await tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.id, id))
          .limit(1)
          .for("update");
        if (!run) return { missing: true as const };
        if (run.status !== "approved") return { notApproved: true as const };
        const [updated] = await tenantDb
          .update(hrPayrollRunsTable)
          .set({ status: "paid", paidAt: new Date() })
          .where(eq(hrPayrollRunsTable.id, id))
          .returning();
        // The approval said the hotel owes this; paying it clears the debt.
        const payment = payrollPaymentPosting(updated, method, hotelToday());
        const ledger = payment ? await postToLedger(tenantDb, payment) : null;
        return { run: updated, ledger };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "مسير الرواتب غير موجود",
          messageEn: "payroll run not found",
        });
        return;
      }
      if ("notApproved" in result) {
        res.status(409).json({
          success: false,
          message: "اعتمد المسير قبل صرفه",
          messageEn: "approve the run before paying it",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Marked payroll run ${result.run.period} as paid (${method})`,
        module: "hr",
        entityType: "hr_payroll_run",
        entityId: result.run.id,
        ...postingRefusalFields(result.ledger),
      });

      res.json({ success: true, data: result.run, ledger: result.ledger });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Throw away a draft. A run is built from the staff list as it stood when it
 * was created, so a raise or a new starter entered later needs the draft built
 * again. Once approved the run is in the books and stays.
 */
router.delete(
  "/payroll/:id",
  requirePermission("hr", "run_payroll"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [run] = await tenantDb
          .select()
          .from(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.id, id))
          .limit(1)
          .for("update");
        if (!run) return { missing: true as const };
        if (run.status !== "draft") return { locked: true as const };
        await tenantDb
          .delete(hrPayrollLinesTable)
          .where(eq(hrPayrollLinesTable.runId, id));
        await tenantDb
          .delete(hrPayrollRunsTable)
          .where(eq(hrPayrollRunsTable.id, id));
        return { run };
      });

      if ("missing" in result) {
        res
          .status(404)
          .json({ success: false, message: "payroll run not found" });
        return;
      }
      if ("locked" in result) {
        res.status(409).json({
          success: false,
          message: "only a draft run can be deleted",
          messageAr: "لا يُحذف إلا كشف لا يزال مسودة",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted draft payroll run ${result.run.period}`,
        module: "hr",
        entityType: "hr_payroll_run",
        entityId: id,
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
