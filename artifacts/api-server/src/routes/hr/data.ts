/**
 * HR · import and export.
 *
 * The employee sheet is the module's own shape: Arabic headers, an employee code
 * as the identity that decides create-or-update, and the department by its
 * Arabic name so the person filling the file does not need to know database ids.
 *
 * Import is two steps. The first call parses and validates every row and returns
 * a plan - how many will be created, how many updated, and every rejected row
 * with its line number, column and reason. Nothing is written. The second call,
 * with dryRun false, writes exactly the rows the plan accepted. A file with a bad
 * row is never half-imported.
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
  hrDepartmentsTable,
  hrAttendanceTable,
  hrPayrollRunsTable,
  hrPayrollLinesTable,
} from "@workspace/db";
import { and, eq, gte, lte } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import {
  denyPermission,
  requirePermission,
} from "../../middlewares/permissions.js";
import { maySeePay } from "../../lib/salary-privacy.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";
import { validate } from "../../middlewares/validate.js";
import {
  HrAttendanceImportBody,
  HrDepartmentsImportBody,
  HrEmployeesImportBody,
  HrEmployeesQuery,
} from "../../validation/schemas.js";

const router: Router = Router();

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

type EmployeeRow = {
  code: string;
  fullNameAr: string;
  fullNameEn: string;
  nationalId: string;
  phone: string;
  email: string;
  departmentNameAr: string;
  jobTitleAr: string;
  employmentType: string;
  hireDate: string;
  baseSalary: string;
  housingAllowance: string;
  transportAllowance: string;
  status: string;
  notes: string;
  // the personnel file
  birthDate: string;
  nationalIdExpiry: string;
  gender: string;
  nationality: string;
  maritalStatus: string;
  phoneSecondary: string;
  personalEmail: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  contractStartDate: string;
  contractEndDate: string;
  workPermitNumber: string;
  workPermitExpiry: string;
  residencyNumber: string;
  residencyExpiry: string;
  bankName: string;
  bankAccountNumber: string;
  bankIban: string;
};

const COLUMNS: CsvColumn<EmployeeRow>[] = [
  {
    key: "code",
    headerAr: "كود المشترك",
    headerEn: "Member code",
    value: (r) => r.code,
  },
  {
    key: "fullNameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Name (Arabic)",
    value: (r) => r.fullNameAr,
  },
  {
    key: "fullNameEn",
    headerAr: "الاسم بالإنجليزية",
    headerEn: "Name (English)",
    value: (r) => r.fullNameEn,
  },
  {
    key: "nationalId",
    headerAr: "الرقم القومي",
    headerEn: "National ID",
    value: (r) => r.nationalId,
  },
  {
    key: "phone",
    headerAr: "الهاتف",
    headerEn: "Phone",
    value: (r) => r.phone,
  },
  {
    key: "email",
    headerAr: "البريد",
    headerEn: "Email",
    value: (r) => r.email,
  },
  {
    key: "departmentNameAr",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.departmentNameAr,
  },
  {
    key: "jobTitleAr",
    headerAr: "المسمى الوظيفي",
    headerEn: "Job title",
    value: (r) => r.jobTitleAr,
  },
  {
    key: "employmentType",
    headerAr: "نوع التعيين",
    headerEn: "Employment type",
    value: (r) => r.employmentType,
  },
  {
    key: "hireDate",
    headerAr: "تاريخ التعيين",
    headerEn: "Hire date",
    value: (r) => r.hireDate,
  },
  {
    key: "baseSalary",
    headerAr: "الراتب الأساسي",
    headerEn: "Base salary",
    value: (r) => r.baseSalary,
  },
  {
    key: "housingAllowance",
    headerAr: "بدل السكن",
    headerEn: "Housing allowance",
    value: (r) => r.housingAllowance,
  },
  {
    key: "transportAllowance",
    headerAr: "بدل الانتقال",
    headerEn: "Transport allowance",
    value: (r) => r.transportAllowance,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
  {
    key: "birthDate",
    headerAr: "تاريخ الميلاد",
    headerEn: "Date of birth",
    value: (r) => r.birthDate,
  },
  {
    key: "nationalIdExpiry",
    headerAr: "انتهاء البطاقة",
    headerEn: "ID expiry",
    value: (r) => r.nationalIdExpiry,
  },
  {
    key: "gender",
    headerAr: "النوع",
    headerEn: "Gender",
    value: (r) => r.gender,
  },
  {
    key: "nationality",
    headerAr: "الجنسية",
    headerEn: "Nationality",
    value: (r) => r.nationality,
  },
  {
    key: "maritalStatus",
    headerAr: "الحالة الاجتماعية",
    headerEn: "Marital status",
    value: (r) => r.maritalStatus,
  },
  {
    key: "phoneSecondary",
    headerAr: "هاتف إضافي",
    headerEn: "Second phone",
    value: (r) => r.phoneSecondary,
  },
  {
    key: "personalEmail",
    headerAr: "بريد شخصي",
    headerEn: "Personal email",
    value: (r) => r.personalEmail,
  },
  {
    key: "emergencyContactName",
    headerAr: "اسم جهة الاتصال للطوارئ",
    headerEn: "Emergency contact",
    value: (r) => r.emergencyContactName,
  },
  {
    key: "emergencyContactPhone",
    headerAr: "هاتف الطوارئ",
    headerEn: "Emergency phone",
    value: (r) => r.emergencyContactPhone,
  },
  {
    key: "contractStartDate",
    headerAr: "بداية العقد",
    headerEn: "Contract start",
    value: (r) => r.contractStartDate,
  },
  {
    key: "contractEndDate",
    headerAr: "نهاية العقد",
    headerEn: "Contract end",
    value: (r) => r.contractEndDate,
  },
  {
    key: "workPermitNumber",
    headerAr: "رقم تصريح العمل",
    headerEn: "Work permit no.",
    value: (r) => r.workPermitNumber,
  },
  {
    key: "workPermitExpiry",
    headerAr: "انتهاء تصريح العمل",
    headerEn: "Work permit expiry",
    value: (r) => r.workPermitExpiry,
  },
  {
    key: "residencyNumber",
    headerAr: "رقم الإقامة",
    headerEn: "Residency no.",
    value: (r) => r.residencyNumber,
  },
  {
    key: "residencyExpiry",
    headerAr: "انتهاء الإقامة",
    headerEn: "Residency expiry",
    value: (r) => r.residencyExpiry,
  },
  {
    key: "bankName",
    headerAr: "البنك",
    headerEn: "Bank",
    value: (r) => r.bankName,
  },
  {
    key: "bankAccountNumber",
    headerAr: "رقم الحساب",
    headerEn: "Account number",
    value: (r) => r.bankAccountNumber,
  },
  {
    key: "bankIban",
    headerAr: "IBAN",
    headerEn: "IBAN",
    value: (r) => r.bankIban,
  },
];

const TYPE_BY_AR: Record<string, string> = {
  "دوام كامل": "full_time",
  "دوام جزئي": "part_time",
  بعقد: "contract",
  موسمي: "seasonal",
};

const TYPE_TO_AR: Record<string, string> = {
  full_time: "دوام كامل",
  part_time: "دوام جزئي",
  contract: "بعقد",
  seasonal: "موسمي",
};

const GENDER_BY_AR: Record<string, string> = {
  ذكر: "male",
  أنثى: "female",
  male: "male",
  female: "female",
};

const MARITAL_BY_AR: Record<string, string> = {
  أعزب: "single",
  متزوج: "married",
  مطلق: "divorced",
  أرمل: "widowed",
  single: "single",
  married: "married",
  divorced: "divorced",
  widowed: "widowed",
};

const GENDER_TO_AR: Record<string, string> = {
  male: "ذكر",
  female: "أنثى",
};

const MARITAL_TO_AR: Record<string, string> = {
  single: "أعزب",
  married: "متزوج",
  divorced: "مطلق",
  widowed: "أرمل",
};

const STATUS_BY_AR: Record<string, string> = {
  نشط: "active",
  "في إجازة": "on_leave",
  موقوف: "suspended",
  "منتهي الخدمة": "terminated",
};

const STATUS_TO_AR: Record<string, string> = {
  active: "نشط",
  on_leave: "في إجازة",
  suspended: "موقوف",
  terminated: "منتهي الخدمة",
};

const isDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime());

const money = (value: string): string => {
  const n = Number(value.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : "0.00";
};

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/employees/export.csv",
  requirePermission("hr", "export"),
  validate({ query: HrEmployeesQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select({
            code: hrEmployeesTable.code,
            fullNameAr: hrEmployeesTable.fullNameAr,
            fullNameEn: hrEmployeesTable.fullNameEn,
            nationalId: hrEmployeesTable.nationalId,
            phone: hrEmployeesTable.phone,
            email: hrEmployeesTable.email,
            departmentNameAr: hrDepartmentsTable.nameAr,
            jobTitleAr: hrEmployeesTable.jobTitleAr,
            employmentType: hrEmployeesTable.employmentType,
            hireDate: hrEmployeesTable.hireDate,
            baseSalary: hrEmployeesTable.baseSalary,
            housingAllowance: hrEmployeesTable.housingAllowance,
            transportAllowance: hrEmployeesTable.transportAllowance,
            status: hrEmployeesTable.status,
            notes: hrEmployeesTable.notes,
            birthDate: hrEmployeesTable.birthDate,
            nationalIdExpiry: hrEmployeesTable.nationalIdExpiry,
            gender: hrEmployeesTable.gender,
            nationality: hrEmployeesTable.nationality,
            maritalStatus: hrEmployeesTable.maritalStatus,
            phoneSecondary: hrEmployeesTable.phoneSecondary,
            personalEmail: hrEmployeesTable.personalEmail,
            emergencyContactName: hrEmployeesTable.emergencyContactName,
            emergencyContactPhone: hrEmployeesTable.emergencyContactPhone,
            contractStartDate: hrEmployeesTable.contractStartDate,
            contractEndDate: hrEmployeesTable.contractEndDate,
            workPermitNumber: hrEmployeesTable.workPermitNumber,
            workPermitExpiry: hrEmployeesTable.workPermitExpiry,
            residencyNumber: hrEmployeesTable.residencyNumber,
            residencyExpiry: hrEmployeesTable.residencyExpiry,
            bankName: hrEmployeesTable.bankName,
            bankAccountNumber: hrEmployeesTable.bankAccountNumber,
            bankIban: hrEmployeesTable.bankIban,
          })
          .from(hrEmployeesTable)
          .leftJoin(
            hrDepartmentsTable,
            eq(hrEmployeesTable.departmentId, hrDepartmentsTable.id),
          )
          .where(
            status === "all" ? undefined : eq(hrEmployeesTable.status, status),
          )
          .orderBy(hrEmployeesTable.code);
      });

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          fullNameAr: r.fullNameAr,
          fullNameEn: r.fullNameEn,
          nationalId: r.nationalId,
          phone: r.phone,
          email: r.email,
          departmentNameAr: r.departmentNameAr ?? "",
          jobTitleAr: r.jobTitleAr,
          employmentType: TYPE_TO_AR[r.employmentType] ?? r.employmentType,
          hireDate: String(r.hireDate),
          baseSalary: maySeePay(req) ? r.baseSalary : "",
          housingAllowance: maySeePay(req) ? r.housingAllowance : "",
          transportAllowance: maySeePay(req) ? r.transportAllowance : "",
          status: STATUS_TO_AR[r.status] ?? r.status,
          notes: r.notes,
          birthDate: r.birthDate ? String(r.birthDate) : "",
          genderAr: GENDER_TO_AR[r.gender] ?? r.gender,
          maritalStatusAr: MARITAL_TO_AR[r.maritalStatus] ?? r.maritalStatus,
          nationalIdExpiry: r.nationalIdExpiry
            ? String(r.nationalIdExpiry)
            : "",
          gender: GENDER_TO_AR[r.gender] ?? r.gender,
          nationality: r.nationality ? String(r.nationality) : "",
          maritalStatus: MARITAL_TO_AR[r.maritalStatus] ?? r.maritalStatus,
          phoneSecondary: r.phoneSecondary ? String(r.phoneSecondary) : "",
          personalEmail: r.personalEmail ? String(r.personalEmail) : "",
          emergencyContactName: r.emergencyContactName
            ? String(r.emergencyContactName)
            : "",
          emergencyContactPhone: r.emergencyContactPhone
            ? String(r.emergencyContactPhone)
            : "",
          contractStartDate: r.contractStartDate
            ? String(r.contractStartDate)
            : "",
          contractEndDate: r.contractEndDate ? String(r.contractEndDate) : "",
          workPermitNumber: r.workPermitNumber
            ? String(r.workPermitNumber)
            : "",
          workPermitExpiry: r.workPermitExpiry
            ? String(r.workPermitExpiry)
            : "",
          residencyNumber: r.residencyNumber ? String(r.residencyNumber) : "",
          residencyExpiry: r.residencyExpiry ? String(r.residencyExpiry) : "",
          bankName: r.bankName ? String(r.bankName) : "",
          bankAccountNumber: r.bankAccountNumber
            ? String(r.bankAccountNumber)
            : "",
          bankIban: r.bankIban ? String(r.bankIban) : "",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`employees-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/employees/template.csv",
  requirePermission("hr", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(COLUMNS, {
      code: "EMP-001",
      fullNameAr: "محمد أحمد",
      fullNameEn: "Mohamed Ahmed",
      nationalId: "29001011234567",
      phone: "01000000000",
      email: "member@example.com",
      departmentNameAr: "التدبير المنزلي",
      jobTitleAr: "عامل نظافة",
      employmentType: "دوام كامل",
      hireDate: new Date().toISOString().slice(0, 10),
      baseSalary: "6000",
      housingAllowance: "500",
      transportAllowance: "300",
      status: "نشط",
      notes: "سطر مثال — امسحه قبل الرفع",
      birthDate: "1990-01-01",
      nationalIdExpiry: "2030-01-01",
      gender: "ذكر",
      nationality: "مصري",
      maritalStatus: "متزوج",
      phoneSecondary: "",
      personalEmail: "",
      emergencyContactName: "",
      emergencyContactPhone: "",
      contractStartDate: "",
      contractEndDate: "",
      workPermitNumber: "",
      workPermitExpiry: "",
      residencyNumber: "",
      residencyExpiry: "",
      bankName: "",
      bankAccountNumber: "",
      bankIban: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("members-template.csv")
      .send(body);
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/employees/import",
  requirePermission("hr", "create"),
  validate({ body: HrEmployeesImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({
          success: false,
          message: "ملف CSV مطلوب",
          messageEn: "csv is required",
        });
        return;
      }
      const dryRun = body.dryRun !== false;

      const parsed = parseCsv(body.csv);
      if (
        !maySeePay(req) &&
        parsed.rows.some(({ values }) =>
          ["الراتب الأساسي", "بدل السكن", "بدل الانتقال"].some((column) =>
            values[column]?.trim(),
          ),
        )
      )
        return denyPermission(res, "hr", "view_salary");
      const missing = missingColumns(parsed.headers, [
        { key: "code", headerAr: "كود المشترك" },
        { key: "fullNameAr", headerAr: "الاسم بالعربية" },
        { key: "hireDate", headerAr: "تاريخ التعيين" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "أعمدة ناقصة في الملف",
          messageEn: "missing columns",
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

      const result = await withTenant(propertyId, async (tenantDb) => {
        const departments = await tenantDb
          .select({
            id: hrDepartmentsTable.id,
            nameAr: hrDepartmentsTable.nameAr,
          })
          .from(hrDepartmentsTable);
        const departmentByName = new Map(
          departments.map((d) => [d.nameAr.trim(), d.id]),
        );

        const existing = await tenantDb
          .select({ id: hrEmployeesTable.id, code: hrEmployeesTable.code })
          .from(hrEmployeesTable);
        const idByCode = new Map(existing.map((e) => [e.code, e.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: EmployeeRow; id?: number }[] = [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: EmployeeRow = {
            code: (values["كود المشترك"] ?? "").trim(),
            fullNameAr: (values["الاسم بالعربية"] ?? "").trim(),
            fullNameEn: (values["الاسم بالإنجليزية"] ?? "").trim(),
            nationalId: (values["الرقم القومي"] ?? "").trim(),
            phone: (values["الهاتف"] ?? "").trim(),
            email: (values["البريد"] ?? "").trim(),
            departmentNameAr: (values["الإدارة"] ?? "").trim(),
            jobTitleAr: (values["المسمى الوظيفي"] ?? "").trim(),
            employmentType: (values["نوع التعيين"] ?? "").trim(),
            hireDate: (values["تاريخ التعيين"] ?? "").trim(),
            baseSalary: (values["الراتب الأساسي"] ?? "").trim(),
            housingAllowance: (values["بدل السكن"] ?? "").trim(),
            transportAllowance: (values["بدل الانتقال"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
            birthDate: (values["تاريخ الميلاد"] ?? "").trim(),
            nationalIdExpiry: (values["انتهاء البطاقة"] ?? "").trim(),
            gender: (values["النوع"] ?? "").trim(),
            nationality: (values["الجنسية"] ?? "").trim(),
            maritalStatus: (values["الحالة الاجتماعية"] ?? "").trim(),
            phoneSecondary: (values["هاتف إضافي"] ?? "").trim(),
            personalEmail: (values["بريد شخصي"] ?? "").trim(),
            emergencyContactName: (
              values["اسم جهة الاتصال للطوارئ"] ?? ""
            ).trim(),
            emergencyContactPhone: (values["هاتف الطوارئ"] ?? "").trim(),
            contractStartDate: (values["بداية العقد"] ?? "").trim(),
            contractEndDate: (values["نهاية العقد"] ?? "").trim(),
            workPermitNumber: (values["رقم تصريح العمل"] ?? "").trim(),
            workPermitExpiry: (values["انتهاء تصريح العمل"] ?? "").trim(),
            residencyNumber: (values["رقم الإقامة"] ?? "").trim(),
            residencyExpiry: (values["انتهاء الإقامة"] ?? "").trim(),
            bankName: (values["البنك"] ?? "").trim(),
            bankAccountNumber: (values["رقم الحساب"] ?? "").trim(),
            bankIban: (values["IBAN"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود المشترك", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود المشترك",
                "This code appears twice in the file.",
                "الكود مكرر داخل الملف.",
              ),
            );
            rowOk = false;
          } else {
            seenCodes.add(row.code);
          }

          if (!row.fullNameAr) {
            issues.push(
              issue(
                line,
                "الاسم بالعربية",
                "Arabic name is required.",
                "الاسم بالعربية مطلوب.",
              ),
            );
            rowOk = false;
          }

          // the personnel-file dates, same rule: empty or YYYY-MM-DD
          const dateChecks: { key: keyof EmployeeRow; headerAr: string }[] = [
            { key: "birthDate", headerAr: "تاريخ الميلاد" },
            { key: "nationalIdExpiry", headerAr: "انتهاء البطاقة" },
            { key: "contractStartDate", headerAr: "بداية العقد" },
            { key: "contractEndDate", headerAr: "نهاية العقد" },
            { key: "workPermitExpiry", headerAr: "انتهاء تصريح العمل" },
            { key: "residencyExpiry", headerAr: "انتهاء الإقامة" },
          ];
          for (const check of dateChecks) {
            const value = String(row[check.key] ?? "");
            if (value && !isDate(value)) {
              issues.push(
                issue(
                  line,
                  check.headerAr,
                  "Use YYYY-MM-DD.",
                  "اكتب التاريخ بصيغة سنة-شهر-يوم.",
                ),
              );
              rowOk = false;
            }
          }

          if (!isDate(row.hireDate)) {
            issues.push(
              issue(
                line,
                "تاريخ التعيين",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            rowOk = false;
          }

          if (
            row.departmentNameAr &&
            !departmentByName.has(row.departmentNameAr)
          ) {
            issues.push(
              issue(
                line,
                "الإدارة",
                `No department called "${row.departmentNameAr}".`,
                `لا توجد إدارة بهذا الاسم: ${row.departmentNameAr}.`,
              ),
            );
            rowOk = false;
          }

          if (rowOk) {
            accepted.push({ line, row, id: idByCode.get(row.code) });
          }
        }

        const toCreate = accepted.filter((a) => a.id === undefined);
        const toUpdate = accepted.filter((a) => a.id !== undefined);

        if (!dryRun) {
          for (const item of accepted) {
            const values = {
              code: item.row.code,
              fullNameAr: item.row.fullNameAr,
              fullNameEn: item.row.fullNameEn,
              nationalId: item.row.nationalId,
              phone: item.row.phone,
              email: item.row.email,
              departmentId: item.row.departmentNameAr
                ? (departmentByName.get(item.row.departmentNameAr) ?? null)
                : null,
              jobTitleAr: item.row.jobTitleAr,
              employmentType:
                TYPE_BY_AR[item.row.employmentType] ?? "full_time",
              hireDate: item.row.hireDate,
              baseSalary: money(item.row.baseSalary || "0"),
              housingAllowance: money(item.row.housingAllowance || "0"),
              transportAllowance: money(item.row.transportAllowance || "0"),
              gender: GENDER_BY_AR[item.row.gender] ?? "",
              maritalStatus: MARITAL_BY_AR[item.row.maritalStatus] ?? "",
              status: STATUS_BY_AR[item.row.status] ?? "active",
              notes: item.row.notes,
              birthDate: item.row.birthDate ? item.row.birthDate : null,
              nationalIdExpiry: item.row.nationalIdExpiry
                ? item.row.nationalIdExpiry
                : null,
              nationality: item.row.nationality,
              phoneSecondary: item.row.phoneSecondary,
              personalEmail: item.row.personalEmail,
              emergencyContactName: item.row.emergencyContactName,
              emergencyContactPhone: item.row.emergencyContactPhone,
              contractStartDate: item.row.contractStartDate
                ? item.row.contractStartDate
                : null,
              contractEndDate: item.row.contractEndDate
                ? item.row.contractEndDate
                : null,
              workPermitNumber: item.row.workPermitNumber,
              workPermitExpiry: item.row.workPermitExpiry
                ? item.row.workPermitExpiry
                : null,
              residencyNumber: item.row.residencyNumber,
              residencyExpiry: item.row.residencyExpiry
                ? item.row.residencyExpiry
                : null,
              bankName: item.row.bankName,
              bankAccountNumber: item.row.bankAccountNumber,
              bankIban: item.row.bankIban,
            };
            if (item.id) {
              await tenantDb
                .update(hrEmployeesTable)
                .set(values)
                .where(eq(hrEmployeesTable.id, item.id));
            } else {
              await tenantDb.insert(hrEmployeesTable).values(values);
            }
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: toCreate.length,
          toUpdate: toUpdate.length,
          issues,
        };
      });

      if (!dryRun && result.toCreate + result.toUpdate > 0) {
        await logActivity({
          req,
          propertyId,
          username: actorOf(req).name,
          userId: actorOf(req).userId,
          action: `Imported employees: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "hr",
          entityType: "hr_employee",
          entityId: undefined,
        });
      }

      res.json({
        success: true,
        data: {
          dryRun,
          total: result.total,
          toCreate: result.toCreate,
          toUpdate: result.toUpdate,
          issues: result.issues,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Departments ──────────────────────────────────────────────────────────

type DepartmentRow = {
  code: string;
  nameAr: string;
  nameEn: string;
  costCenter: string;
  managerCode: string;
  descriptionAr: string;
  descriptionEn: string;
  isActive: string;
};

const DEPARTMENT_COLUMNS: CsvColumn<DepartmentRow>[] = [
  {
    key: "code",
    headerAr: "كود الإدارة",
    headerEn: "Code",
    value: (r) => r.code,
  },
  {
    key: "nameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Arabic name",
    value: (r) => r.nameAr,
  },
  {
    key: "nameEn",
    headerAr: "الاسم بالإنجليزية",
    headerEn: "English name",
    value: (r) => r.nameEn,
  },
  {
    key: "costCenter",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenter,
  },
  {
    key: "managerCode",
    headerAr: "مدير الإدارة (كود المشترك)",
    headerEn: "Manager (member code)",
    value: (r) => r.managerCode,
  },
  {
    key: "descriptionAr",
    headerAr: "الوصف بالعربية",
    headerEn: "Arabic description",
    value: (r) => r.descriptionAr,
  },
  {
    key: "descriptionEn",
    headerAr: "الوصف بالإنجليزية",
    headerEn: "English description",
    value: (r) => r.descriptionEn,
  },
  {
    key: "isActive",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.isActive,
  },
];

const DEPT_ACTIVE_BY_AR: Record<string, boolean> = {
  نشط: true,
  موقوف: false,
  نعم: true,
  لا: false,
};

const deptActiveToAr = (value: boolean): string => (value ? "نشط" : "موقوف");

router.get(
  "/departments/export.csv",
  requirePermission("hr", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const departments = await tenantDb
          .select()
          .from(hrDepartmentsTable)
          .orderBy(hrDepartmentsTable.code);
        const members = await tenantDb
          .select({
            id: hrEmployeesTable.id,
            code: hrEmployeesTable.code,
          })
          .from(hrEmployeesTable);
        const codeById = new Map(members.map((m) => [m.id, m.code]));
        return departments.map((d) => ({
          ...d,
          managerCode: d.managerEmployeeId
            ? (codeById.get(d.managerEmployeeId) ?? "")
            : "",
        }));
      });

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          nameAr: r.nameAr,
          nameEn: r.nameEn,
          costCenter: r.costCenter,
          managerCode: r.managerCode,
          descriptionAr: r.descriptionAr,
          descriptionEn: r.descriptionEn,
          isActive: deptActiveToAr(r.isActive),
        })),
        DEPARTMENT_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `hr-departments-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/departments/template.csv",
  requirePermission("hr", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(DEPARTMENT_COLUMNS, {
      code: "HK",
      nameAr: "التدبير المنزلي",
      nameEn: "Housekeeping",
      costCenter: "CC-001",
      managerCode: "EMP-001",
      descriptionAr: "الغرف والبياضات والنظافة",
      descriptionEn: "Rooms, linen and cleaning",
      isActive: "نشط",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("hr-departments-template.csv")
      .send(body);
  },
);

router.post(
  "/departments/import",
  requirePermission("hr", "create"),
  validate({ body: HrDepartmentsImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({
          success: false,
          message: "ملف CSV مطلوب",
          messageEn: "csv is required",
        });
        return;
      }
      const dryRun = body.dryRun !== false;

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "code", headerAr: "كود الإدارة" },
        { key: "nameAr", headerAr: "الاسم بالعربية" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "أعمدة ناقصة في الملف",
          messageEn: "missing columns",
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
        const existing = await tenantDb
          .select({ id: hrDepartmentsTable.id, code: hrDepartmentsTable.code })
          .from(hrDepartmentsTable);
        const idByCode = new Map(existing.map((d) => [d.code, d.id]));

        const members = await tenantDb
          .select({ id: hrEmployeesTable.id, code: hrEmployeesTable.code })
          .from(hrEmployeesTable);
        const memberIdByCode = new Map(members.map((m) => [m.code, m.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: DepartmentRow; id?: number }[] =
          [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: DepartmentRow = {
            code: (values["كود الإدارة"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            nameEn: (values["الاسم بالإنجليزية"] ?? "").trim(),
            costCenter: (values["مركز التكلفة"] ?? "").trim(),
            managerCode: (values["مدير الإدارة (كود المشترك)"] ?? "").trim(),
            descriptionAr: (values["الوصف بالعربية"] ?? "").trim(),
            descriptionEn: (values["الوصف بالإنجليزية"] ?? "").trim(),
            isActive: (values["الحالة"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود الإدارة", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود الإدارة",
                "This code appears twice in the file.",
                "الكود مكرر داخل الملف.",
              ),
            );
            rowOk = false;
          } else {
            seenCodes.add(row.code);
          }

          if (!row.nameAr) {
            issues.push(
              issue(
                line,
                "الاسم بالعربية",
                "The Arabic name is required.",
                "الاسم بالعربية مطلوب.",
              ),
            );
            rowOk = false;
          }

          if (row.isActive && DEPT_ACTIVE_BY_AR[row.isActive] === undefined) {
            issues.push(
              issue(
                line,
                "الحالة",
                `Unknown status "${row.isActive}". Use نشط or موقوف.`,
                `حالة غير معروفة: ${row.isActive}. استخدم نشط أو موقوف.`,
              ),
            );
            rowOk = false;
          }

          if (row.managerCode && !memberIdByCode.has(row.managerCode)) {
            issues.push(
              issue(
                line,
                "مدير الإدارة (كود المشترك)",
                `No member with code "${row.managerCode}".`,
                `لا يوجد مشترك بهذا الكود: ${row.managerCode}.`,
              ),
            );
            rowOk = false;
          }

          if (rowOk) {
            accepted.push({ line, row, id: idByCode.get(row.code) });
          }
        }

        const toCreate = accepted.filter((a) => a.id === undefined);
        const toUpdate = accepted.filter((a) => a.id !== undefined);

        if (!dryRun) {
          for (const item of accepted) {
            const values = {
              code: item.row.code,
              nameAr: item.row.nameAr,
              nameEn: item.row.nameEn,
              costCenter: item.row.costCenter,
              managerEmployeeId: item.row.managerCode
                ? (memberIdByCode.get(item.row.managerCode) ?? null)
                : null,
              descriptionAr: item.row.descriptionAr,
              descriptionEn: item.row.descriptionEn,
              isActive: DEPT_ACTIVE_BY_AR[item.row.isActive] ?? true,
              updatedAt: new Date(),
            };
            if (item.id) {
              await tenantDb
                .update(hrDepartmentsTable)
                .set(values)
                .where(eq(hrDepartmentsTable.id, item.id));
            } else {
              await tenantDb.insert(hrDepartmentsTable).values(values);
            }
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: toCreate.length,
          toUpdate: toUpdate.length,
          issues,
        };
      });

      if (!dryRun && result.toCreate + result.toUpdate > 0) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported departments: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "hr",
          entityType: "hr_department",
          entityId: undefined,
        });
      }

      res.json({
        success: true,
        data: {
          dryRun,
          total: result.total,
          toCreate: result.toCreate,
          toUpdate: result.toUpdate,
          issues: result.issues,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Attendance ───────────────────────────────────────────────────────────

type AttendanceRow = {
  memberCode: string;
  workDate: string;
  status: string;
  checkIn: string;
  checkOut: string;
  lateMinutes: string;
  overtimeMinutes: string;
  notes: string;
};

const ATTENDANCE_COLUMNS: CsvColumn<AttendanceRow>[] = [
  {
    key: "memberCode",
    headerAr: "كود المشترك",
    headerEn: "Member code",
    value: (r) => r.memberCode,
  },
  {
    key: "workDate",
    headerAr: "التاريخ",
    headerEn: "Date",
    value: (r) => r.workDate,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "checkIn",
    headerAr: "الحضور",
    headerEn: "Check in",
    value: (r) => r.checkIn,
  },
  {
    key: "checkOut",
    headerAr: "الانصراف",
    headerEn: "Check out",
    value: (r) => r.checkOut,
  },
  {
    key: "lateMinutes",
    headerAr: "دقائق التأخير",
    headerEn: "Late minutes",
    value: (r) => r.lateMinutes,
  },
  {
    key: "overtimeMinutes",
    headerAr: "دقائق إضافي",
    headerEn: "Overtime minutes",
    value: (r) => r.overtimeMinutes,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const ATTENDANCE_BY_AR: Record<string, string> = {
  حاضر: "present",
  غائب: "absent",
  متأخر: "late",
  إجازة: "leave",
  عطلة: "holiday",
  "عن بعد": "remote",
  present: "present",
  absent: "absent",
  late: "late",
  leave: "leave",
  holiday: "holiday",
  remote: "remote",
};

const ATTENDANCE_TO_AR: Record<string, string> = {
  present: "حاضر",
  absent: "غائب",
  late: "متأخر",
  leave: "إجازة",
  holiday: "عطلة",
  remote: "عن بعد",
};

const isIsoDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

const isClock = (value: string): boolean =>
  value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const minutes = (value: string): number | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return 0;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

router.get(
  "/attendance/export.csv",
  requirePermission("hr", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const today = new Date().toISOString().slice(0, 10);
      const from = String(req.query.from ?? `${today.slice(0, 7)}-01`);
      const to = String(req.query.to ?? today);

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            memberCode: hrEmployeesTable.code,
            workDate: hrAttendanceTable.workDate,
            status: hrAttendanceTable.status,
            checkIn: hrAttendanceTable.checkIn,
            checkOut: hrAttendanceTable.checkOut,
            lateMinutes: hrAttendanceTable.lateMinutes,
            overtimeMinutes: hrAttendanceTable.overtimeMinutes,
            notes: hrAttendanceTable.notes,
          })
          .from(hrAttendanceTable)
          .innerJoin(
            hrEmployeesTable,
            eq(hrAttendanceTable.employeeId, hrEmployeesTable.id),
          )
          .where(
            and(
              gte(hrAttendanceTable.workDate, from),
              lte(hrAttendanceTable.workDate, to),
            ),
          )
          .orderBy(hrAttendanceTable.workDate, hrEmployeesTable.code),
      );

      const body = toCsv(
        rows.map((r) => ({
          memberCode: r.memberCode,
          workDate: String(r.workDate),
          status: ATTENDANCE_TO_AR[r.status] ?? r.status,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          lateMinutes: String(r.lateMinutes),
          overtimeMinutes: String(r.overtimeMinutes),
          notes: r.notes,
        })),
        ATTENDANCE_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`hr-attendance-${from}-to-${to}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/attendance/template.csv",
  requirePermission("hr", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(ATTENDANCE_COLUMNS, {
      memberCode: "EMP-001",
      workDate: new Date().toISOString().slice(0, 10),
      status: "حاضر",
      checkIn: "08:00",
      checkOut: "16:00",
      lateMinutes: "0",
      overtimeMinutes: "0",
      notes: "سطر مثال — امسحه قبل الرفع",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("hr-attendance-template.csv")
      .send(body);
  },
);

router.post(
  "/attendance/import",
  requirePermission("hr", "edit"),
  validate({ body: HrAttendanceImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({
          success: false,
          message: "ملف CSV مطلوب",
          messageEn: "csv is required",
        });
        return;
      }
      const dryRun = body.dryRun !== false;

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "memberCode", headerAr: "كود المشترك" },
        { key: "workDate", headerAr: "التاريخ" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "أعمدة ناقصة في الملف",
          messageEn: "missing columns",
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
        const members = await tenantDb
          .select({ id: hrEmployeesTable.id, code: hrEmployeesTable.code })
          .from(hrEmployeesTable);
        const memberIdByCode = new Map(members.map((m) => [m.code, m.id]));

        const existing = await tenantDb
          .select({
            employeeId: hrAttendanceTable.employeeId,
            workDate: hrAttendanceTable.workDate,
          })
          .from(hrAttendanceTable);
        const alreadyThere = new Set(
          existing.map((r) => `${r.employeeId}|${String(r.workDate)}`),
        );

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: AttendanceRow; id: number }[] = [];
        const seen = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: AttendanceRow = {
            memberCode: (values["كود المشترك"] ?? "").trim(),
            workDate: (values["التاريخ"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            checkIn: (values["الحضور"] ?? "").trim(),
            checkOut: (values["الانصراف"] ?? "").trim(),
            lateMinutes: (values["دقائق التأخير"] ?? "").trim(),
            overtimeMinutes: (values["دقائق إضافي"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          let rowOk = true;
          const employeeId = memberIdByCode.get(row.memberCode);
          if (!row.memberCode) {
            issues.push(
              issue(
                line,
                "كود المشترك",
                "Member code is required.",
                "كود المشترك مطلوب.",
              ),
            );
            rowOk = false;
          } else if (!employeeId) {
            issues.push(
              issue(
                line,
                "كود المشترك",
                `No member with code "${row.memberCode}".`,
                `لا يوجد مشترك بهذا الكود: ${row.memberCode}.`,
              ),
            );
            rowOk = false;
          }

          if (!isIsoDate(row.workDate)) {
            issues.push(
              issue(
                line,
                "التاريخ",
                "The date must be YYYY-MM-DD.",
                "التاريخ لازم يكون بصيغة YYYY-MM-DD.",
              ),
            );
            rowOk = false;
          }

          if (row.status && !ATTENDANCE_BY_AR[row.status]) {
            issues.push(
              issue(
                line,
                "الحالة",
                `Unknown status "${row.status}". Use one of: حاضر, غائب, متأخر, إجازة, عطلة, عن بعد.`,
                `حالة غير معروفة: ${row.status}. استخدم: حاضر، غائب، متأخر، إجازة، عطلة، عن بعد.`,
              ),
            );
            rowOk = false;
          }

          if (!isClock(row.checkIn) || !isClock(row.checkOut)) {
            issues.push(
              issue(
                line,
                "الحضور",
                "Times must be HH:MM or empty.",
                "الوقت لازم يكون HH:MM أو فارغًا.",
              ),
            );
            rowOk = false;
          }

          for (const [column, value] of [
            ["دقائق التأخير", row.lateMinutes],
            ["دقائق إضافي", row.overtimeMinutes],
          ] as const) {
            if (minutes(value) === null) {
              issues.push(
                issue(
                  line,
                  column,
                  "This must be a whole number of minutes.",
                  "لازم يكون عدد دقائق صحيحًا.",
                ),
              );
              rowOk = false;
            }
          }

          const key = `${employeeId}|${row.workDate}`;
          if (employeeId && isIsoDate(row.workDate) && seen.has(key)) {
            issues.push(
              issue(
                line,
                "التاريخ",
                "This member already has a row for this date in the file.",
                "هذا المشترك مكرر لنفس التاريخ داخل الملف.",
              ),
            );
            rowOk = false;
          }

          if (rowOk && employeeId) {
            seen.add(key);
            accepted.push({ line, row, id: employeeId });
          }
        }

        const toUpdate = accepted.filter((a) =>
          alreadyThere.has(`${a.id}|${a.row.workDate}`),
        );
        const toCreate = accepted.filter(
          (a) => !alreadyThere.has(`${a.id}|${a.row.workDate}`),
        );

        if (!dryRun) {
          for (const item of accepted) {
            await tenantDb
              .insert(hrAttendanceTable)
              .values({
                employeeId: item.id,
                workDate: item.row.workDate,
                status: ATTENDANCE_BY_AR[item.row.status] ?? "present",
                checkIn: item.row.checkIn,
                checkOut: item.row.checkOut,
                lateMinutes: minutes(item.row.lateMinutes) ?? 0,
                overtimeMinutes: minutes(item.row.overtimeMinutes) ?? 0,
                notes: item.row.notes,
              })
              .onConflictDoUpdate({
                target: [
                  hrAttendanceTable.employeeId,
                  hrAttendanceTable.workDate,
                ],
                set: {
                  status: ATTENDANCE_BY_AR[item.row.status] ?? "present",
                  checkIn: item.row.checkIn,
                  checkOut: item.row.checkOut,
                  lateMinutes: minutes(item.row.lateMinutes) ?? 0,
                  overtimeMinutes: minutes(item.row.overtimeMinutes) ?? 0,
                  notes: item.row.notes,
                },
              });
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: toCreate.length,
          toUpdate: toUpdate.length,
          issues,
        };
      });

      if (!dryRun && result.toCreate + result.toUpdate > 0) {
        await logActivity({
          req,
          propertyId,
          username: actor.name,
          userId: actor.userId,
          action: `Imported attendance: ${result.toCreate} new day(s), ${result.toUpdate} updated`,
          module: "hr",
          entityType: "hr_attendance",
          entityId: undefined,
        });
      }

      res.json({
        success: true,
        data: {
          dryRun,
          total: result.total,
          toCreate: result.toCreate,
          toUpdate: result.toUpdate,
          issues: result.issues,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Payroll register ─────────────────────────────────────────────────────

type PayrollLineRow = {
  period: string;
  runStatus: string;
  memberCode: string;
  memberName: string;
  basicSalary: string;
  allowances: string;
  overtime: string;
  absence: string;
  insurance: string;
  tax: string;
  deductions: string;
  net: string;
  employerInsurance: string;
};

const PAYROLL_COLUMNS: CsvColumn<PayrollLineRow>[] = [
  {
    key: "period",
    headerAr: "الفترة",
    headerEn: "Period",
    value: (r) => r.period,
  },
  {
    key: "runStatus",
    headerAr: "حالة الكشف",
    headerEn: "Run status",
    value: (r) => r.runStatus,
  },
  {
    key: "memberCode",
    headerAr: "كود المشترك",
    headerEn: "Member code",
    value: (r) => r.memberCode,
  },
  {
    key: "memberName",
    headerAr: "الاسم",
    headerEn: "Name",
    value: (r) => r.memberName,
  },
  {
    key: "basicSalary",
    headerAr: "الراتب الأساسي",
    headerEn: "Basic",
    value: (r) => r.basicSalary,
  },
  {
    key: "allowances",
    headerAr: "البدلات",
    headerEn: "Allowances",
    value: (r) => r.allowances,
  },
  {
    key: "overtime",
    headerAr: "أجر إضافي",
    headerEn: "Overtime",
    value: (r) => r.overtime,
  },
  {
    key: "absence",
    headerAr: "خصم الغياب",
    headerEn: "Absence",
    value: (r) => r.absence,
  },
  {
    key: "insurance",
    headerAr: "تأمينات المشترك",
    headerEn: "Member insurance",
    value: (r) => r.insurance,
  },
  {
    key: "tax",
    headerAr: "الضريبة",
    headerEn: "Tax",
    value: (r) => r.tax,
  },
  {
    key: "deductions",
    headerAr: "استقطاعات",
    headerEn: "Deductions",
    value: (r) => r.deductions,
  },
  {
    key: "net",
    headerAr: "الصافي",
    headerEn: "Net",
    value: (r) => r.net,
  },
  {
    key: "employerInsurance",
    headerAr: "حصة الشركة في التأمينات",
    headerEn: "Employer insurance",
    value: (r) => r.employerInsurance,
  },
];

const PAYROLL_STATUS_TO_AR: Record<string, string> = {
  draft: "مسودة",
  approved: "معتمد",
  paid: "مدفوع",
};

/**
 * The register: every payroll line, with the period and the state of its run.
 * Export only - a run is built from the members who were active in the period,
 * so importing one would be a way to type numbers the system is meant to
 * compute from the member's own record.
 */
router.get(
  "/payroll/export.csv",
  requirePermission("hr", "export"),
  requirePermission("hr", "view_salary"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = req.query.period ? String(req.query.period) : "";

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const query = tenantDb
          .select({
            period: hrPayrollRunsTable.period,
            runStatus: hrPayrollRunsTable.status,
            memberCode: hrEmployeesTable.code,
            memberName: hrPayrollLinesTable.employeeName,
            basicSalary: hrPayrollLinesTable.basicSalary,
            allowances: hrPayrollLinesTable.allowances,
            overtime: hrPayrollLinesTable.overtime,
            absence: hrPayrollLinesTable.absence,
            insurance: hrPayrollLinesTable.insurance,
            tax: hrPayrollLinesTable.tax,
            employerInsurance: hrPayrollLinesTable.employerInsurance,
            deductions: hrPayrollLinesTable.deductions,
            net: hrPayrollLinesTable.net,
          })
          .from(hrPayrollLinesTable)
          .innerJoin(
            hrPayrollRunsTable,
            eq(hrPayrollLinesTable.runId, hrPayrollRunsTable.id),
          )
          .leftJoin(
            hrEmployeesTable,
            eq(hrPayrollLinesTable.employeeId, hrEmployeesTable.id),
          )
          .orderBy(hrPayrollRunsTable.period, hrEmployeesTable.code);

        return period
          ? query.where(eq(hrPayrollRunsTable.period, period))
          : query;
      });

      const body = toCsv(
        rows.map((r) => ({
          period: r.period,
          runStatus: PAYROLL_STATUS_TO_AR[r.runStatus] ?? r.runStatus,
          memberCode: r.memberCode ?? "",
          memberName: r.memberName,
          basicSalary: String(Number(r.basicSalary)),
          allowances: String(Number(r.allowances)),
          overtime: String(Number(r.overtime)),
          absence: String(Number(r.absence)),
          insurance: String(Number(r.insurance)),
          tax: String(Number(r.tax)),
          deductions: String(Number(r.deductions)),
          employerInsurance: String(Number(r.employerInsurance)),
          net: String(Number(r.net)),
        })),
        PAYROLL_COLUMNS,
      );

      const suffix = period || "all";
      res
        .type("text/csv; charset=utf-8")
        .attachment(`payroll-register-${suffix}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
