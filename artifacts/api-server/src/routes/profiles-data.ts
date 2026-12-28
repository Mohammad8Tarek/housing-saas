/**
 * Profiles · export and CSV import.
 *
 * The export is the roster as a file: Arabic headers, the employee code first
 * because that is what a person matches on, and dates as YYYY-MM-DD.
 *
 * The import is a thin adapter. It parses the sheet, checks each row, and hands
 * the survivors to the same function the JSON bulk import uses - duplicate
 * detection, create-or-update, portal accounts, bilingual enrichment and the
 * activity entry all happen there, so a sheet and a JSON body behave the same.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, profilesTable } from "@workspace/db";
import { getTenantId } from "../lib/request-utils.js";
import { requirePermission } from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../lib/csv.js";
import { filterSensitive } from "./profiles/shared.js";
import { ProfilesImportBody } from "../validation/schemas.js";
import { runBulkProfiles } from "./profiles/bulk-import.js";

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

type ProfileRow = {
  profileId: string;
  firstName: string;
  lastName: string;
  thirdName: string;
  fourthName: string;
  firstNameAr: string;
  lastNameAr: string;
  nationalId: string;
  nationality: string;
  phone: string;
  email: string;
  department: string;
  departmentAr: string;
  jobTitle: string;
  jobTitleAr: string;
  level: string;
  status: string;
  gender: string;
  employmentType: string;
  companyName: string;
  hireDate: string;
  contractEndDate: string;
  dateOfBirth: string;
  address: string;
  emergencyContact: string;
};

const COLUMNS: CsvColumn<ProfileRow>[] = [
  {
    key: "profileId",
    headerAr: "كود الموظف",
    headerEn: "Employee code",
    value: (r) => r.profileId,
  },
  {
    key: "firstName",
    headerAr: "الاسم الأول",
    headerEn: "First name",
    value: (r) => r.firstName,
  },
  {
    key: "lastName",
    headerAr: "اسم العائلة",
    headerEn: "Last name",
    value: (r) => r.lastName,
  },
  {
    key: "thirdName",
    headerAr: "الاسم الثالث",
    headerEn: "Third name",
    value: (r) => r.thirdName,
  },
  {
    key: "fourthName",
    headerAr: "الاسم الرابع",
    headerEn: "Fourth name",
    value: (r) => r.fourthName,
  },
  {
    key: "firstNameAr",
    headerAr: "الاسم الأول بالعربية",
    headerEn: "First name (Arabic)",
    value: (r) => r.firstNameAr,
  },
  {
    key: "lastNameAr",
    headerAr: "اسم العائلة بالعربية",
    headerEn: "Last name (Arabic)",
    value: (r) => r.lastNameAr,
  },
  {
    key: "nationalId",
    headerAr: "الرقم القومي",
    headerEn: "National ID",
    value: (r) => r.nationalId,
  },
  {
    key: "nationality",
    headerAr: "الجنسية",
    headerEn: "Nationality",
    value: (r) => r.nationality,
  },
  {
    key: "phone",
    headerAr: "الهاتف",
    headerEn: "Phone",
    value: (r) => r.phone,
  },
  {
    key: "email",
    headerAr: "البريد الإلكتروني",
    headerEn: "Email",
    value: (r) => r.email,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "departmentAr",
    headerAr: "الإدارة بالعربية",
    headerEn: "Department (Arabic)",
    value: (r) => r.departmentAr,
  },
  {
    key: "jobTitle",
    headerAr: "المسمى الوظيفي",
    headerEn: "Job title",
    value: (r) => r.jobTitle,
  },
  {
    key: "jobTitleAr",
    headerAr: "المسمى الوظيفي بالعربية",
    headerEn: "Job title (Arabic)",
    value: (r) => r.jobTitleAr,
  },
  {
    key: "level",
    headerAr: "الدرجة",
    headerEn: "Level",
    value: (r) => r.level,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "gender",
    headerAr: "النوع",
    headerEn: "Gender",
    value: (r) => r.gender,
  },
  {
    key: "employmentType",
    headerAr: "نوع التوظيف",
    headerEn: "Employment type",
    value: (r) => r.employmentType,
  },
  {
    key: "companyName",
    headerAr: "الشركة",
    headerEn: "Company",
    value: (r) => r.companyName,
  },
  {
    key: "hireDate",
    headerAr: "تاريخ التعيين",
    headerEn: "Hire date",
    value: (r) => r.hireDate,
  },
  {
    key: "contractEndDate",
    headerAr: "تاريخ انتهاء العقد",
    headerEn: "Contract end",
    value: (r) => r.contractEndDate,
  },
  {
    key: "dateOfBirth",
    headerAr: "تاريخ الميلاد",
    headerEn: "Date of birth",
    value: (r) => r.dateOfBirth,
  },
  {
    key: "address",
    headerAr: "العنوان",
    headerEn: "Address",
    value: (r) => r.address,
  },
  {
    key: "emergencyContact",
    headerAr: "جهة الاتصال للطوارئ",
    headerEn: "Emergency contact",
    value: (r) => r.emergencyContact,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/profiles/export.csv",
  requirePermission("profiles", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            profileId: profilesTable.profileId,
            firstName: profilesTable.firstName,
            lastName: profilesTable.lastName,
            thirdName: profilesTable.thirdName,
            fourthName: profilesTable.fourthName,
            firstNameAr: profilesTable.firstNameAr,
            lastNameAr: profilesTable.lastNameAr,
            nationalId: profilesTable.nationalId,
            nationality: profilesTable.nationality,
            phone: profilesTable.phone,
            email: profilesTable.email,
            department: profilesTable.department,
            departmentAr: profilesTable.departmentAr,
            jobTitle: profilesTable.jobTitle,
            jobTitleAr: profilesTable.jobTitleAr,
            level: profilesTable.level,
            status: profilesTable.status,
            gender: profilesTable.gender,
            employmentType: profilesTable.employmentType,
            companyName: profilesTable.companyName,
            hireDate: profilesTable.hireDate,
            contractEndDate: profilesTable.contractEndDate,
            dateOfBirth: profilesTable.dateOfBirth,
            address: profilesTable.address,
            emergencyContact: profilesTable.emergencyContact,
          })
          .from(profilesTable)
          .orderBy(profilesTable.profileId),
      );

      // The screen masks a national ID and a phone number for anyone without
      // profiles.view_sensitive. A file that skips the same masking hands that
      // person through the download what the screen hides from them.
      const body = toCsv(
        filterSensitive(
          rows.map((r) => ({
            profileId: r.profileId ?? "",
            firstName: r.firstName ?? "",
            lastName: r.lastName ?? "",
            thirdName: r.thirdName ?? "",
            fourthName: r.fourthName ?? "",
            firstNameAr: r.firstNameAr ?? "",
            lastNameAr: r.lastNameAr ?? "",
            nationalId: r.nationalId ?? "",
            nationality: r.nationality ?? "",
            phone: r.phone ?? "",
            email: r.email ?? "",
            department: r.department ?? "",
            departmentAr: r.departmentAr ?? "",
            jobTitle: r.jobTitle ?? "",
            jobTitleAr: r.jobTitleAr ?? "",
            level: r.level ?? "",
            status: r.status ?? "",
            gender: r.gender ?? "",
            employmentType: r.employmentType ?? "",
            companyName: r.companyName ?? "",
            hireDate: r.hireDate ?? "",
            contractEndDate: r.contractEndDate ?? "",
            dateOfBirth: r.dateOfBirth ?? "",
            address: r.address ?? "",
            emergencyContact: r.emergencyContact ?? "",
          })),
          req,
        ),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`profiles-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/profiles/import-template.csv",
  requirePermission("profiles", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      profileId: "EMP-1001",
      firstName: "Ahmed",
      lastName: "Hassan",
      thirdName: "",
      fourthName: "",
      firstNameAr: "أحمد",
      lastNameAr: "حسن",
      nationalId: "29001010101234",
      nationality: "مصري",
      phone: "01000000000",
      email: "",
      department: "Housekeeping",
      departmentAr: "النظافة",
      jobTitle: "Room attendant",
      jobTitleAr: "عامل غرف",
      level: "",
      status: "UNASSIGNED",
      gender: "M",
      employmentType: "INTERNAL",
      companyName: "",
      hireDate: new Date().toISOString().slice(0, 10),
      contractEndDate: "",
      dateOfBirth: "",
      address: "",
      emergencyContact: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("profiles-template.csv")
      .send(body);
  },
);

router.post(
  "/profiles/import",
  requirePermission("profiles", "create"),
  validate({ body: ProfilesImportBody }),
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
        { key: "profileId", headerAr: "كود الموظف" },
        { key: "firstName", headerAr: "الاسم الأول" },
        { key: "lastName", headerAr: "اسم العائلة" },
        { key: "nationalId", headerAr: "الرقم القومي" },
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

      const issues: ImportIssue[] = [];
      const accepted: Record<string, string>[] = [];
      const seen = new Set<string>();

      for (const { line, values } of parsed.rows) {
        const row: ProfileRow = {
          profileId: (values["كود الموظف"] ?? "").trim(),
          firstName: (values["الاسم الأول"] ?? "").trim(),
          lastName: (values["اسم العائلة"] ?? "").trim(),
          thirdName: (values["الاسم الثالث"] ?? "").trim(),
          fourthName: (values["الاسم الرابع"] ?? "").trim(),
          firstNameAr: (values["الاسم الأول بالعربية"] ?? "").trim(),
          lastNameAr: (values["اسم العائلة بالعربية"] ?? "").trim(),
          nationalId: (values["الرقم القومي"] ?? "").trim(),
          nationality: (values["الجنسية"] ?? "").trim(),
          phone: (values["الهاتف"] ?? "").trim(),
          email: (values["البريد الإلكتروني"] ?? "").trim(),
          department: (values["الإدارة"] ?? "").trim(),
          departmentAr: (values["الإدارة بالعربية"] ?? "").trim(),
          jobTitle: (values["المسمى الوظيفي"] ?? "").trim(),
          jobTitleAr: (values["المسمى الوظيفي بالعربية"] ?? "").trim(),
          level: (values["الدرجة"] ?? "").trim(),
          status: (values["الحالة"] ?? "").trim(),
          gender: (values["النوع"] ?? "").trim(),
          employmentType: (values["نوع التوظيف"] ?? "").trim(),
          companyName: (values["الشركة"] ?? "").trim(),
          hireDate: (values["تاريخ التعيين"] ?? "").trim(),
          contractEndDate: (values["تاريخ انتهاء العقد"] ?? "").trim(),
          dateOfBirth: (values["تاريخ الميلاد"] ?? "").trim(),
          address: (values["العنوان"] ?? "").trim(),
          emergencyContact: (values["جهة الاتصال للطوارئ"] ?? "").trim(),
        };

        if (!row.profileId) {
          issues.push(
            issue(
              line,
              "كود الموظف",
              "The employee code is required.",
              "كود الموظف مطلوب.",
            ),
          );
          continue;
        }
        if (!row.firstName || !row.lastName) {
          issues.push(
            issue(
              line,
              "الاسم الأول",
              "The first and last name are required.",
              "الاسم الأول واسم العائلة مطلوبان.",
            ),
          );
          continue;
        }
        if (!row.nationalId) {
          issues.push(
            issue(
              line,
              "الرقم القومي",
              "The national ID is required.",
              "الرقم القومي مطلوب.",
            ),
          );
          continue;
        }
        if (!DATE_RE.test(row.hireDate)) {
          issues.push(
            issue(
              line,
              "تاريخ التعيين",
              "Use YYYY-MM-DD.",
              "اكتب التاريخ بصيغة سنة-شهر-يوم.",
            ),
          );
          continue;
        }
        const key = row.profileId.toLowerCase();
        if (seen.has(key)) {
          issues.push(
            issue(
              line,
              "كود الموظف",
              "The same employee code appears twice in this file.",
              "كود الموظف مكرر في الملف.",
            ),
          );
          continue;
        }
        seen.add(key);
        accepted.push({ ...row });
      }

      if (dryRun) {
        res.json({
          success: true,
          data: {
            total: parsed.rows.length,
            toImport: accepted.length,
            issues,
            written: 0,
          },
        });
        return;
      }

      if (accepted.length === 0) {
        res.json({
          success: true,
          data: { total: parsed.rows.length, toImport: 0, issues, written: 0 },
        });
        return;
      }

      // Hand the accepted rows to the same function the JSON bulk import uses.
      req.body = { profiles: accepted };
      await runBulkProfiles(req, res);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
