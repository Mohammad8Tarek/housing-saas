/**
 * Reservations · export and import.
 *
 * The front desk's own record: who is coming, when, and where they will sleep.
 * The sheet names the room by its number, the dates as YYYY-MM-DD, and the
 * status in the words the screen uses.
 *
 * Import is two steps like the other modules: a dry run returns the plan and
 * every rejected row with its line, column and reason; only dryRun false
 * writes. An imported reservation arrives UPCOMING - checking a guest in is
 * something a person does at the desk, not something a sheet can assert.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, reservationsTable, roomsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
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
import { ReservationsImportBody } from "../validation/schemas.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف العقار مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

const STATUS_TO_AR: Record<string, string> = {
  UPCOMING: "قادم",
  CHECKED_IN: "تم الدخول",
  CHECKED_OUT: "تم الخروج",
  CANCELLED: "ملغى",
  NO_SHOW: "لم يحضر",
};

type ReservationRow = {
  firstName: string;
  lastName: string;
  guestIdCardNumber: string;
  guestPhone: string;
  nationality: string;
  gender: string;
  profileCode: string;
  jobTitle: string;
  department: string;
  level: string;
  employmentType: string;
  companyName: string;
  checkInDate: string;
  checkOutDate: string;
  roomNumber: string;
  bedNumber: string;
  notes: string;
};

const COLUMNS: CsvColumn<ReservationRow>[] = [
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
    key: "guestIdCardNumber",
    headerAr: "رقم الهوية",
    headerEn: "ID number",
    value: (r) => r.guestIdCardNumber,
  },
  {
    key: "guestPhone",
    headerAr: "الهاتف",
    headerEn: "Phone",
    value: (r) => r.guestPhone,
  },
  {
    key: "nationality",
    headerAr: "الجنسية",
    headerEn: "Nationality",
    value: (r) => r.nationality,
  },
  {
    key: "gender",
    headerAr: "النوع",
    headerEn: "Gender",
    value: (r) => r.gender,
  },
  {
    key: "profileCode",
    headerAr: "كود الملف",
    headerEn: "Profile code",
    value: (r) => r.profileCode,
  },
  {
    key: "jobTitle",
    headerAr: "المسمى الوظيفي",
    headerEn: "Job title",
    value: (r) => r.jobTitle,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "level",
    headerAr: "الدرجة",
    headerEn: "Level",
    value: (r) => r.level,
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
    key: "checkInDate",
    headerAr: "تاريخ الوصول",
    headerEn: "Check-in",
    value: (r) => r.checkInDate,
  },
  {
    key: "checkOutDate",
    headerAr: "تاريخ المغادرة",
    headerEn: "Check-out",
    value: (r) => r.checkOutDate,
  },
  {
    key: "roomNumber",
    headerAr: "رقم الغرفة",
    headerEn: "Room",
    value: (r) => r.roomNumber,
  },
  {
    key: "bedNumber",
    headerAr: "رقم السرير",
    headerEn: "Bed",
    value: (r) => r.bedNumber,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/reservations/export.csv",
  requirePermission("reservations", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            firstName: reservationsTable.firstName,
            lastName: reservationsTable.lastName,
            guestIdCardNumber: reservationsTable.guestIdCardNumber,
            guestPhone: reservationsTable.guestPhone,
            nationality: reservationsTable.nationality,
            gender: reservationsTable.gender,
            profileCode: reservationsTable.profileCode,
            jobTitle: reservationsTable.jobTitle,
            department: reservationsTable.department,
            level: reservationsTable.level,
            employmentType: reservationsTable.employmentType,
            companyName: reservationsTable.companyName,
            checkInDate: reservationsTable.checkInDate,
            checkOutDate: reservationsTable.checkOutDate,
            roomNumber: roomsTable.roomNumber,
            bedNumber: reservationsTable.bedNumber,
            notes: reservationsTable.notes,
          })
          .from(reservationsTable)
          .leftJoin(roomsTable, eq(reservationsTable.roomId, roomsTable.id))
          .orderBy(reservationsTable.checkInDate, reservationsTable.id),
      );

      const body = toCsv(
        rows.map((r) => ({
          firstName: r.firstName ?? "",
          lastName: r.lastName ?? "",
          guestIdCardNumber: r.guestIdCardNumber ?? "",
          guestPhone: r.guestPhone ?? "",
          nationality: r.nationality ?? "",
          gender: r.gender ?? "",
          profileCode: r.profileCode ?? "",
          jobTitle: r.jobTitle ?? "",
          department: r.department ?? "",
          level: r.level ?? "",
          employmentType: r.employmentType ?? "",
          companyName: r.companyName ?? "",
          checkInDate: r.checkInDate ?? "",
          checkOutDate: r.checkOutDate ?? "",
          roomNumber: r.roomNumber ?? "",
          bedNumber: r.bedNumber ?? "",
          notes: r.notes ?? "",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`reservations-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/reservations/import-template.csv",
  requirePermission("reservations", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      firstName: "Ahmed",
      lastName: "Hassan",
      guestIdCardNumber: "",
      guestPhone: "",
      nationality: "مصري",
      gender: "M",
      profileCode: "",
      jobTitle: "",
      department: "",
      level: "",
      employmentType: "INTERNAL",
      companyName: "",
      checkInDate: new Date().toISOString().slice(0, 10),
      checkOutDate: "",
      roomNumber: "",
      bedNumber: "",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("reservations-template.csv")
      .send(body);
  },
);

router.post(
  "/reservations/import",
  requirePermission("reservations", "create"),
  validate({ body: ReservationsImportBody }),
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
        { key: "firstName", headerAr: "الاسم الأول" },
        { key: "lastName", headerAr: "اسم العائلة" },
        { key: "checkInDate", headerAr: "تاريخ الوصول" },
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
        const rooms = await tenantDb
          .select({ id: roomsTable.id, roomNumber: roomsTable.roomNumber })
          .from(roomsTable);
        const roomByNumber = new Map(
          rooms.map((r) => [String(r.roomNumber ?? "").trim(), r.id]),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          row: ReservationRow;
          roomId: number | null;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const row: ReservationRow = {
            firstName: (values["الاسم الأول"] ?? "").trim(),
            lastName: (values["اسم العائلة"] ?? "").trim(),
            guestIdCardNumber: (values["رقم الهوية"] ?? "").trim(),
            guestPhone: (values["الهاتف"] ?? "").trim(),
            nationality: (values["الجنسية"] ?? "").trim(),
            gender: (values["النوع"] ?? "").trim(),
            profileCode: (values["كود الملف"] ?? "").trim(),
            jobTitle: (values["المسمى الوظيفي"] ?? "").trim(),
            department: (values["الإدارة"] ?? "").trim(),
            level: (values["الدرجة"] ?? "").trim(),
            employmentType: (values["نوع التوظيف"] ?? "").trim(),
            companyName: (values["الشركة"] ?? "").trim(),
            checkInDate: (values["تاريخ الوصول"] ?? "").trim(),
            checkOutDate: (values["تاريخ المغادرة"] ?? "").trim(),
            roomNumber: (values["رقم الغرفة"] ?? "").trim(),
            bedNumber: (values["رقم السرير"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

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
          if (!DATE_RE.test(row.checkInDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الوصول",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.checkOutDate && !DATE_RE.test(row.checkOutDate)) {
            issues.push(
              issue(
                line,
                "تاريخ المغادرة",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.checkOutDate && row.checkOutDate < row.checkInDate) {
            issues.push(
              issue(
                line,
                "تاريخ المغادرة",
                "The check-out is before the check-in.",
                "تاريخ المغادرة قبل تاريخ الوصول.",
              ),
            );
            continue;
          }
          let roomId: number | null = null;
          if (row.roomNumber) {
            roomId = roomByNumber.get(row.roomNumber) ?? null;
            if (roomId === null) {
              issues.push(
                issue(
                  line,
                  "رقم الغرفة",
                  "No room has this number.",
                  "لا توجد غرفة بهذا الرقم.",
                ),
              );
              continue;
            }
          }
          accepted.push({ row, roomId });
        }

        if (dryRun) {
          return {
            total: parsed.rows.length,
            toCreate: accepted.length,
            issues,
            written: 0,
          };
        }

        let written = 0;
        for (const { row, roomId } of accepted) {
          await tenantDb.insert(reservationsTable).values({
            firstName: row.firstName,
            lastName: row.lastName,
            guestIdCardNumber: row.guestIdCardNumber,
            guestPhone: row.guestPhone,
            nationality: row.nationality,
            gender: row.gender,
            profileCode: row.profileCode,
            jobTitle: row.jobTitle,
            department: row.department,
            level: row.level,
            employmentType: row.employmentType || "INTERNAL",
            companyName: row.companyName || null,
            checkInDate: row.checkInDate,
            checkOutDate: row.checkOutDate || null,
            roomId,
            bedNumber: row.bedNumber,
            notes: row.notes,
            status: "UPCOMING",
          } as never);
          written += 1;
        }
        return {
          total: parsed.rows.length,
          toCreate: accepted.length,
          issues,
          written,
        };
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
