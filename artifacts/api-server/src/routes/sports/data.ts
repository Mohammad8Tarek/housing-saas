/**
 * Sports · import and export.
 *
 * The activity sheet is the club's catalogue: Arabic headers, the activity code
 * as the identity that decides create-or-update, and the category, status and
 * prices in the words the screen uses rather than the database's.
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
  sportActivitiesTable,
  sportEnrollmentsTable,
  sportSessionsTable,
  membersTable,
} from "@workspace/db";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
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
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";
import {
  SportActivitiesImportBody,
  SportSessionsImportBody,
  SportsEnrollmentsExportQuery,
  SportsListQuery,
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

type ActivityRow = {
  code: string;
  nameAr: string;
  nameEn: string;
  category: string;
  coachName: string;
  venue: string;
  capacity: string;
  durationMinutes: string;
  memberPrice: string;
  nonMemberPrice: string;
  includedInTiers: string;
  status: string;
  isActive: string;
};

const COLUMNS: CsvColumn<ActivityRow>[] = [
  {
    key: "code",
    headerAr: "كود النشاط",
    headerEn: "Activity code",
    value: (r) => r.code,
  },
  {
    key: "nameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Name (Arabic)",
    value: (r) => r.nameAr,
  },
  {
    key: "nameEn",
    headerAr: "الاسم بالإنجليزية",
    headerEn: "Name (English)",
    value: (r) => r.nameEn,
  },
  {
    key: "category",
    headerAr: "التصنيف",
    headerEn: "Category",
    value: (r) => r.category,
  },
  {
    key: "coachName",
    headerAr: "المدرب",
    headerEn: "Coach",
    value: (r) => r.coachName,
  },
  {
    key: "venue",
    headerAr: "المكان",
    headerEn: "Venue",
    value: (r) => r.venue,
  },
  {
    key: "capacity",
    headerAr: "السعة",
    headerEn: "Capacity",
    value: (r) => r.capacity,
  },
  {
    key: "durationMinutes",
    headerAr: "المدة بالدقائق",
    headerEn: "Duration (minutes)",
    value: (r) => r.durationMinutes,
  },
  {
    key: "memberPrice",
    headerAr: "سعر الأعضاء",
    headerEn: "Member price",
    value: (r) => r.memberPrice,
  },
  {
    key: "nonMemberPrice",
    headerAr: "سعر غير الأعضاء",
    headerEn: "Non-member price",
    value: (r) => r.nonMemberPrice,
  },
  {
    key: "includedInTiers",
    headerAr: "مشمول في الباقات",
    headerEn: "Included in tiers",
    value: (r) => r.includedInTiers,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "isActive",
    headerAr: "نشط",
    headerEn: "Active",
    value: (r) => r.isActive,
  },
];

const CATEGORY_BY_AR: Record<string, string> = {
  لياقة: "fitness",
  "رياضات مائية": "water",
  ملاعب: "court",
  أطفال: "kids",
  استرخاء: "wellness",
  أخرى: "other",
};

const CATEGORY_TO_AR: Record<string, string> = {
  fitness: "لياقة",
  water: "رياضات مائية",
  court: "ملاعب",
  kids: "أطفال",
  wellness: "استرخاء",
  other: "أخرى",
};

const STATUS_BY_AR: Record<string, string> = {
  مخطط: "planned",
  جاري: "running",
  "متوقف مؤقتاً": "paused",
  منتهي: "ended",
};

const STATUS_TO_AR: Record<string, string> = {
  planned: "مخطط",
  running: "جاري",
  paused: "متوقف مؤقتاً",
  ended: "منتهي",
};

const yesNo = (value: boolean): string => (value ? "نعم" : "لا");

const bool = (value: string, fallback: boolean): boolean => {
  const text = value.trim();
  if (!text) return fallback;
  if (["نعم", "yes", "true", "1", "y"].includes(text.toLowerCase()))
    return true;
  if (["لا", "no", "false", "0", "n"].includes(text.toLowerCase()))
    return false;
  return fallback;
};

const money = (value: string): string | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return "0.00";
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : null;
};

const wholeNumber = (value: string): number | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return 0;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/activities/export.csv",
  requirePermission("sports", "export"),
  validate({ query: SportsListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select()
          .from(sportActivitiesTable)
          .where(
            status === "all"
              ? undefined
              : eq(sportActivitiesTable.status, status),
          )
          .orderBy(sportActivitiesTable.code);
      });

      const body = toCsv(
        rows.map((a) => ({
          code: a.code,
          nameAr: a.nameAr,
          nameEn: a.nameEn,
          category: CATEGORY_TO_AR[a.category] ?? a.category,
          coachName: a.coachName,
          venue: a.venue,
          capacity: String(a.capacity),
          durationMinutes: String(a.durationMinutes),
          memberPrice: a.memberPrice,
          nonMemberPrice: a.nonMemberPrice,
          includedInTiers: yesNo(a.includedInTiers),
          status: STATUS_TO_AR[a.status] ?? a.status,
          isActive: yesNo(a.isActive),
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `sports-activities-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/activities/template.csv",
  requirePermission("sports", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(COLUMNS, {
      code: "SPT-001",
      nameAr: "تمارين مائية",
      nameEn: "Aqua aerobics",
      category: "رياضات مائية",
      coachName: "أحمد سمير",
      venue: "حمام السباحة",
      capacity: "20",
      durationMinutes: "60",
      memberPrice: "150",
      nonMemberPrice: "250",
      includedInTiers: "لا",
      status: "مخطط",
      isActive: "نعم",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("sports-activities-template.csv")
      .send(body);
  },
);

// ─── Enrolments export ────────────────────────────────────────────────────

type EnrollmentExportRow = {
  activityCode: string;
  activityNameAr: string;
  participantKind: string;
  memberNumber: string;
  participant: string;
  phone: string;
  enrolledAt: string;
  price: string;
  paidAmount: string;
  status: string;
  notes: string;
};

const ENROLLMENT_COLUMNS: CsvColumn<EnrollmentExportRow>[] = [
  {
    key: "activityCode",
    headerAr: "كود النشاط",
    headerEn: "Activity code",
    value: (r) => r.activityCode,
  },
  {
    key: "activityNameAr",
    headerAr: "النشاط",
    headerEn: "Activity",
    value: (r) => r.activityNameAr,
  },
  {
    key: "participantKind",
    headerAr: "نوع المشارك",
    headerEn: "Kind",
    value: (r) => r.participantKind,
  },
  {
    key: "memberNumber",
    headerAr: "رقم العضوية",
    headerEn: "Member number",
    value: (r) => r.memberNumber,
  },
  {
    key: "participant",
    headerAr: "المشارك",
    headerEn: "Participant",
    value: (r) => r.participant,
  },
  {
    key: "phone",
    headerAr: "الهاتف",
    headerEn: "Phone",
    value: (r) => r.phone,
  },
  {
    key: "enrolledAt",
    headerAr: "تاريخ التسجيل",
    headerEn: "Enrolled on",
    value: (r) => r.enrolledAt,
  },
  { key: "price", headerAr: "السعر", headerEn: "Price", value: (r) => r.price },
  {
    key: "paidAmount",
    headerAr: "المحصّل",
    headerEn: "Paid",
    value: (r) => r.paidAmount,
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
];

const ENROLLMENT_STATUS_TO_AR: Record<string, string> = {
  enrolled: "مسجل",
  cancelled: "ملغي",
  completed: "منتهي",
};

const KIND_TO_AR: Record<string, string> = {
  member: "عضو",
  guest: "زائر",
};

/**
 * The roster: who is enrolled in which class, what they were charged and what
 * has been collected. The coach prints it and reception reconciles against it,
 * which is why it is the whole activity, not just the active enrolments.
 */
router.get(
  "/enrollments/export.csv",
  requirePermission("sports", "export"),
  validate({ query: SportsEnrollmentsExportQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const activityId = Number(req.query.activityId ?? 0);
      const status = String(req.query.status ?? "all");

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const filters: SQL[] = [];
        if (Number.isFinite(activityId) && activityId > 0) {
          filters.push(eq(sportEnrollmentsTable.activityId, activityId));
        }
        if (status !== "all") {
          filters.push(eq(sportEnrollmentsTable.status, status));
        }
        return tenantDb
          .select({
            activityCode: sportActivitiesTable.code,
            activityNameAr: sportActivitiesTable.nameAr,
            participantKind: sportEnrollmentsTable.participantKind,
            memberNumber: membersTable.memberNumber,
            memberNameAr: membersTable.fullNameAr,
            memberNameEn: membersTable.fullNameEn,
            memberPhone: membersTable.phone,
            guestName: sportEnrollmentsTable.guestName,
            guestPhone: sportEnrollmentsTable.guestPhone,
            enrolledAt: sportEnrollmentsTable.enrolledAt,
            price: sportEnrollmentsTable.price,
            paidAmount: sportEnrollmentsTable.paidAmount,
            status: sportEnrollmentsTable.status,
            notes: sportEnrollmentsTable.notes,
          })
          .from(sportEnrollmentsTable)
          .leftJoin(
            sportActivitiesTable,
            eq(sportEnrollmentsTable.activityId, sportActivitiesTable.id),
          )
          .leftJoin(
            membersTable,
            eq(sportEnrollmentsTable.memberId, membersTable.id),
          )
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(
            sql`${sportActivitiesTable.code} asc, ${sportEnrollmentsTable.enrolledAt} asc`,
          );
      });

      const body = toCsv(
        rows.map((r) => ({
          activityCode: r.activityCode ?? "",
          activityNameAr: r.activityNameAr ?? "",
          participantKind: KIND_TO_AR[r.participantKind] ?? r.participantKind,
          memberNumber: r.memberNumber ?? "",
          participant:
            r.participantKind === "guest"
              ? r.guestName
              : r.memberNameAr || r.memberNameEn || "",
          phone:
            (r.participantKind === "guest" ? r.guestPhone : r.memberPhone) ??
            "",
          enrolledAt: String(r.enrolledAt),
          price: r.price,
          paidAmount: r.paidAmount,
          status: ENROLLMENT_STATUS_TO_AR[r.status] ?? r.status,
          notes: r.notes,
        })),
        ENROLLMENT_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `sports-enrollments-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/activities/import",
  requirePermission("sports", "create"),
  validate({ body: SportActivitiesImportBody }),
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
        { key: "code", headerAr: "كود النشاط" },
        { key: "nameAr", headerAr: "الاسم بالعربية" },
        { key: "nameEn", headerAr: "الاسم بالإنجليزية" },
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
        const existing = await tenantDb
          .select({
            id: sportActivitiesTable.id,
            code: sportActivitiesTable.code,
          })
          .from(sportActivitiesTable);
        const idByCode = new Map(existing.map((a) => [a.code, a.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: ActivityRow; id?: number }[] = [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: ActivityRow = {
            code: (values["كود النشاط"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            nameEn: (values["الاسم بالإنجليزية"] ?? "").trim(),
            category: (values["التصنيف"] ?? "").trim(),
            coachName: (values["المدرب"] ?? "").trim(),
            venue: (values["المكان"] ?? "").trim(),
            capacity: (values["السعة"] ?? "").trim(),
            durationMinutes: (values["المدة بالدقائق"] ?? "").trim(),
            memberPrice: (values["سعر الأعضاء"] ?? "").trim(),
            nonMemberPrice: (values["سعر غير الأعضاء"] ?? "").trim(),
            includedInTiers: (values["مشمول في الباقات"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            isActive: (values["نشط"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود النشاط", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود النشاط",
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
                "Arabic name is required.",
                "الاسم بالعربية مطلوب.",
              ),
            );
            rowOk = false;
          }

          if (!row.nameEn) {
            issues.push(
              issue(
                line,
                "الاسم بالإنجليزية",
                "English name is required.",
                "الاسم بالإنجليزية مطلوب.",
              ),
            );
            rowOk = false;
          }

          if (row.category && !CATEGORY_BY_AR[row.category]) {
            issues.push(
              issue(
                line,
                "التصنيف",
                `Unknown category "${row.category}". Use one of: ${Object.keys(
                  CATEGORY_BY_AR,
                ).join(", ")}.`,
                `تصنيف غير معروف: ${row.category}. استخدم: ${Object.keys(
                  CATEGORY_BY_AR,
                ).join("، ")}.`,
              ),
            );
            rowOk = false;
          }

          if (row.status && !STATUS_BY_AR[row.status]) {
            issues.push(
              issue(
                line,
                "الحالة",
                `Unknown status "${row.status}". Use one of: ${Object.keys(
                  STATUS_BY_AR,
                ).join(", ")}.`,
                `حالة غير معروفة: ${row.status}. استخدم: ${Object.keys(
                  STATUS_BY_AR,
                ).join("، ")}.`,
              ),
            );
            rowOk = false;
          }

          const capacity = wholeNumber(row.capacity);
          if (capacity === null) {
            issues.push(
              issue(
                line,
                "السعة",
                "Capacity must be a whole number.",
                "السعة لازم تكون رقم صحيح.",
              ),
            );
            rowOk = false;
          }

          const duration = wholeNumber(row.durationMinutes);
          if (duration === null) {
            issues.push(
              issue(
                line,
                "المدة بالدقائق",
                "Duration must be a whole number of minutes.",
                "المدة لازم تكون عدد دقائق صحيح.",
              ),
            );
            rowOk = false;
          }

          const memberPrice = money(row.memberPrice);
          if (memberPrice === null) {
            issues.push(
              issue(
                line,
                "سعر الأعضاء",
                "Member price must be a number, 0 or more.",
                "سعر الأعضاء لازم يكون رقم صفر أو أكثر.",
              ),
            );
            rowOk = false;
          }

          const nonMemberPrice = money(row.nonMemberPrice);
          if (nonMemberPrice === null) {
            issues.push(
              issue(
                line,
                "سعر غير الأعضاء",
                "Non-member price must be a number, 0 or more.",
                "سعر غير الأعضاء لازم يكون رقم صفر أو أكثر.",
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
              category: CATEGORY_BY_AR[item.row.category] ?? "fitness",
              coachName: item.row.coachName,
              venue: item.row.venue,
              capacity: wholeNumber(item.row.capacity) ?? 0,
              durationMinutes: wholeNumber(item.row.durationMinutes) ?? 60,
              memberPrice: money(item.row.memberPrice) ?? "0.00",
              nonMemberPrice: money(item.row.nonMemberPrice) ?? "0.00",
              includedInTiers: bool(item.row.includedInTiers, false),
              status: STATUS_BY_AR[item.row.status] ?? "planned",
              isActive: bool(item.row.isActive, true),
            };
            if (item.id) {
              await tenantDb
                .update(sportActivitiesTable)
                .set(values)
                .where(eq(sportActivitiesTable.id, item.id));
            } else {
              await tenantDb.insert(sportActivitiesTable).values(values);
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
          action: `Imported sports activities: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "sports",
          entityType: "sport_activity",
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

// ─── Weekly sessions ──────────────────────────────────────────────────────

type SessionRow = {
  activityCode: string;
  day: string;
  startTime: string;
  endTime: string;
  venue: string;
  coachName: string;
  capacity: string;
  isActive: string;
};

const SESSION_COLUMNS: CsvColumn<SessionRow>[] = [
  {
    key: "activityCode",
    headerAr: "كود النشاط",
    headerEn: "Activity code",
    value: (r) => r.activityCode,
  },
  { key: "day", headerAr: "اليوم", headerEn: "Day", value: (r) => r.day },
  {
    key: "startTime",
    headerAr: "من",
    headerEn: "From",
    value: (r) => r.startTime,
  },
  {
    key: "endTime",
    headerAr: "إلى",
    headerEn: "To",
    value: (r) => r.endTime,
  },
  {
    key: "venue",
    headerAr: "المكان",
    headerEn: "Venue",
    value: (r) => r.venue,
  },
  {
    key: "coachName",
    headerAr: "المدرب",
    headerEn: "Coach",
    value: (r) => r.coachName,
  },
  {
    key: "capacity",
    headerAr: "السعة",
    headerEn: "Capacity",
    value: (r) => r.capacity,
  },
  {
    key: "isActive",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.isActive,
  },
];

const DAYS = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

const DAY_BY_AR: Record<string, number> = {
  الأحد: 0,
  الاثنين: 1,
  الثلاثاء: 2,
  الأربعاء: 3,
  الخميس: 4,
  الجمعة: 5,
  السبت: 6,
};

const sessionClock = (value: string): boolean =>
  value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const sessionCapacity = (value: string): number | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return 0;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
};

router.get(
  "/sessions/export.csv",
  requirePermission("sports", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const activityCode = req.query.activityCode
        ? String(req.query.activityCode)
        : "";

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const query = tenantDb
          .select({
            activityCode: sportActivitiesTable.code,
            dayOfWeek: sportSessionsTable.dayOfWeek,
            startTime: sportSessionsTable.startTime,
            endTime: sportSessionsTable.endTime,
            venue: sportSessionsTable.venue,
            coachName: sportSessionsTable.coachName,
            capacity: sportSessionsTable.capacity,
            isActive: sportSessionsTable.isActive,
          })
          .from(sportSessionsTable)
          .innerJoin(
            sportActivitiesTable,
            eq(sportSessionsTable.activityId, sportActivitiesTable.id),
          )
          .orderBy(
            sportActivitiesTable.code,
            sportSessionsTable.dayOfWeek,
            sportSessionsTable.startTime,
          );

        return activityCode
          ? query.where(eq(sportActivitiesTable.code, activityCode))
          : query;
      });

      const body = toCsv(
        rows.map((r) => ({
          activityCode: r.activityCode,
          day: DAYS[r.dayOfWeek] ?? String(r.dayOfWeek),
          startTime: r.startTime,
          endTime: r.endTime,
          venue: r.venue,
          coachName: r.coachName,
          capacity: String(r.capacity),
          isActive: r.isActive ? "نشط" : "موقوف",
        })),
        SESSION_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `sport-sessions-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/sessions/template.csv",
  requirePermission("sports", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(SESSION_COLUMNS, {
      activityCode: "AQUA",
      day: "الاثنين",
      startTime: "18:00",
      endTime: "19:00",
      venue: "المسبح الرئيسي",
      coachName: "مدرب الاختبار",
      capacity: "15",
      isActive: "نشط",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("sport-sessions-template.csv")
      .send(body);
  },
);

router.post(
  "/sessions/import",
  requirePermission("sports", "create"),
  validate({ body: SportSessionsImportBody }),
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
        { key: "activityCode", headerAr: "كود النشاط" },
        { key: "day", headerAr: "اليوم" },
        { key: "startTime", headerAr: "من" },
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
        const activities = await tenantDb
          .select({
            id: sportActivitiesTable.id,
            code: sportActivitiesTable.code,
          })
          .from(sportActivitiesTable);
        const activityIdByCode = new Map(activities.map((a) => [a.code, a.id]));

        const existing = await tenantDb
          .select({
            id: sportSessionsTable.id,
            activityId: sportSessionsTable.activityId,
            dayOfWeek: sportSessionsTable.dayOfWeek,
            startTime: sportSessionsTable.startTime,
          })
          .from(sportSessionsTable);
        const idBySlot = new Map(
          existing.map((s) => [
            `${s.activityId}|${s.dayOfWeek}|${s.startTime}`,
            s.id,
          ]),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          line: number;
          row: SessionRow;
          activityId: number;
          id?: number;
        }[] = [];
        const seen = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: SessionRow = {
            activityCode: (values["كود النشاط"] ?? "").trim(),
            day: (values["اليوم"] ?? "").trim(),
            startTime: (values["من"] ?? "").trim(),
            endTime: (values["إلى"] ?? "").trim(),
            venue: (values["المكان"] ?? "").trim(),
            coachName: (values["المدرب"] ?? "").trim(),
            capacity: (values["السعة"] ?? "").trim(),
            isActive: (values["الحالة"] ?? "").trim(),
          };

          let rowOk = true;
          const activityId = activityIdByCode.get(row.activityCode);
          if (!row.activityCode) {
            issues.push(
              issue(
                line,
                "كود النشاط",
                "The activity code is required.",
                "كود النشاط مطلوب.",
              ),
            );
            rowOk = false;
          } else if (!activityId) {
            issues.push(
              issue(
                line,
                "كود النشاط",
                `No activity with code "${row.activityCode}".`,
                `لا يوجد نشاط بهذا الكود: ${row.activityCode}.`,
              ),
            );
            rowOk = false;
          }

          if (DAY_BY_AR[row.day] === undefined) {
            issues.push(
              issue(
                line,
                "اليوم",
                `Unknown day "${row.day}". Use one of: ${DAYS.join(", ")}.`,
                `يوم غير معروف: ${row.day}. استخدم: ${DAYS.join("، ")}.`,
              ),
            );
            rowOk = false;
          }

          if (!sessionClock(row.startTime) || !row.startTime) {
            issues.push(
              issue(
                line,
                "من",
                "The start time must be HH:MM.",
                "وقت البداية لازم يكون HH:MM.",
              ),
            );
            rowOk = false;
          }

          if (!sessionClock(row.endTime)) {
            issues.push(
              issue(
                line,
                "إلى",
                "The end time must be HH:MM or empty.",
                "وقت النهاية لازم يكون HH:MM أو فارغًا.",
              ),
            );
            rowOk = false;
          }

          if (sessionCapacity(row.capacity) === null) {
            issues.push(
              issue(
                line,
                "السعة",
                "The capacity must be a whole number.",
                "السعة لازم تكون رقمًا صحيحًا.",
              ),
            );
            rowOk = false;
          }

          if (
            row.isActive &&
            row.isActive !== "نشط" &&
            row.isActive !== "موقوف"
          ) {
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

          if (activityId && DAY_BY_AR[row.day] !== undefined) {
            const key = `${activityId}|${DAY_BY_AR[row.day]}|${row.startTime}`;
            if (seen.has(key)) {
              issues.push(
                issue(
                  line,
                  "من",
                  "This activity already has a session at that day and time in the file.",
                  "هذا النشاط مكرر في نفس اليوم والوقت داخل الملف.",
                ),
              );
              rowOk = false;
            }
            if (rowOk) seen.add(key);
          }

          if (rowOk && activityId) {
            accepted.push({
              line,
              row,
              activityId,
              id: idBySlot.get(
                `${activityId}|${DAY_BY_AR[row.day]}|${row.startTime}`,
              ),
            });
          }
        }

        const toCreate = accepted.filter((a) => a.id === undefined);
        const toUpdate = accepted.filter((a) => a.id !== undefined);

        if (!dryRun) {
          for (const item of accepted) {
            const values = {
              activityId: item.activityId,
              dayOfWeek: DAY_BY_AR[item.row.day] ?? 0,
              startTime: item.row.startTime,
              endTime: item.row.endTime,
              venue: item.row.venue,
              coachName: item.row.coachName,
              capacity: sessionCapacity(item.row.capacity) ?? 0,
              isActive: item.row.isActive === "موقوف" ? false : true,
            };
            if (item.id) {
              await tenantDb
                .update(sportSessionsTable)
                .set(values)
                .where(eq(sportSessionsTable.id, item.id));
            } else {
              await tenantDb.insert(sportSessionsTable).values(values);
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
          action: `Imported sport sessions: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "sports",
          entityType: "sport_session",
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

// ─── Import: enrolments from a sheet ────────────────────────────────────────
//
// Same rule as subscriptions: this creates the enrolment record only - no
// payment taken, nothing posted - and the dry run says what the sheet would
// charge before anything is written. The price comes from the activity, not
// from the sheet, and a row whose member or activity does not exist is refused
// with its line number.

type EnrolmentRow = {
  memberNumber: string;
  activity: string;
  notes: string;
};

const ENROLMENT_COLUMNS: CsvColumn<EnrolmentRow>[] = [
  {
    key: "memberNumber",
    headerAr: "كود العضو",
    headerEn: "Member number",
    value: (r) => r.memberNumber,
  },
  {
    key: "activity",
    headerAr: "النشاط",
    headerEn: "Activity",
    value: (r) => r.activity,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const normaliseEnrolment = (value: string) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

router.get(
  "/enrollments/import-template.csv",
  requirePermission("sports", "view"),
  async (_req, res): Promise<void> => {
    const body = csvTemplate(ENROLMENT_COLUMNS, {
      memberNumber: "MEM-2026-0001",
      activity: "سباحة",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("sport-enrollments-template.csv")
      .send(body);
  },
);

router.post(
  "/enrollments/import",
  requirePermission("sports", "create"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorAr: "معرّف الفندق مطلوب",
        });
        return;
      }
      const body = req.body as { csv?: string; dryRun?: boolean };
      const dryRun = body.dryRun !== false;
      const parsed = parseCsv(String(body.csv ?? ""));
      const missing = missingColumns(parsed.headers, ENROLMENT_COLUMNS);
      if (missing.length) {
        res.status(400).json({
          error: "الأعمدة الناقصة: " + missing.join("، "),
          errorAr: "الأعمدة الناقصة: " + missing.join("، "),
          issues: missing.map((column) =>
            issue(1, column, "This column is required.", "هذا العمود مطلوب."),
          ),
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const members = await tenantDb.select().from(membersTable);
        const activities = await tenantDb.select().from(sportActivitiesTable);
        const enrolments = await tenantDb.select().from(sportEnrollmentsTable);

        const memberByNumber = new Map(
          members
            .filter((m) => m.memberNumber)
            .map((m) => [normaliseEnrolment(m.memberNumber as string), m]),
        );
        const activityByName = new Map<string, (typeof activities)[number]>();
        for (const a of activities) {
          activityByName.set(normaliseEnrolment(a.code), a);
          activityByName.set(normaliseEnrolment(a.nameAr), a);
          activityByName.set(normaliseEnrolment(a.nameEn), a);
        }
        const taken = new Set(
          enrolments
            .filter((e) => e.status === "enrolled")
            .map((e) => `${Number(e.memberId)}|${Number(e.activityId)}`),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          line: number;
          memberId: number;
          activityId: number;
          price: number;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const row: EnrolmentRow = {
            memberNumber: (values["كود العضو"] ?? "").trim(),
            activity: (values["النشاط"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };
          let ok = true;

          const member = memberByNumber.get(
            normaliseEnrolment(row.memberNumber),
          );
          if (!row.memberNumber) {
            issues.push(
              issue(
                line,
                "كود العضو",
                "Member number is required.",
                "كود العضو مطلوب.",
              ),
            );
            ok = false;
          } else if (!member) {
            issues.push(
              issue(
                line,
                "كود العضو",
                `No member with number "${row.memberNumber}".`,
                `لا يوجد عضو بهذا الكود: ${row.memberNumber}.`,
              ),
            );
            ok = false;
          }

          const activity = activityByName.get(normaliseEnrolment(row.activity));
          if (!row.activity) {
            issues.push(
              issue(line, "النشاط", "Activity is required.", "النشاط مطلوب."),
            );
            ok = false;
          } else if (!activity) {
            issues.push(
              issue(
                line,
                "النشاط",
                `No activity called "${row.activity}".`,
                `لا يوجد نشاط بهذا الاسم: ${row.activity}.`,
              ),
            );
            ok = false;
          }

          if (ok && member && activity) {
            const key = `${Number(member.id)}|${Number(activity.id)}`;
            if (taken.has(key)) {
              issues.push(
                issue(
                  line,
                  "النشاط",
                  `"${row.memberNumber}" is already enrolled in "${row.activity}".`,
                  `العضو ${row.memberNumber} مسجل بالفعل في ${row.activity}.`,
                ),
              );
              ok = false;
            } else {
              taken.add(key);
              accepted.push({
                line,
                memberId: Number(member.id),
                activityId: Number(activity.id),
                price: Number(activity.memberPrice ?? 0),
              });
            }
          }
        }

        const totalPrice = accepted.reduce((sum, a) => sum + a.price, 0);

        if (!dryRun && accepted.length > 0) {
          await tenantDb.insert(sportEnrollmentsTable).values(
            accepted.map((item) => ({
              activityId: item.activityId,
              memberId: item.memberId,
              participantKind: "member",
              status: "enrolled",
              price: String(item.price),
              paidAmount: "0",
            })) as any,
          );
        }

        return {
          total: parsed.rows.length,
          toCreate: accepted.length,
          toUpdate: 0,
          totalPrice,
          noteAr: `سيتم تسجيل ${accepted.length} اشتراك في الأنشطة بإجمالي ${totalPrice.toFixed(2)} مستحق على الأعضاء، بدون تسجيل أي مدفوعات.`,
          noteEn: `${accepted.length} enrolment(s) totalling ${totalPrice.toFixed(2)} will be owed by members; no payments are recorded.`,
          issues,
        };
      });

      if (!dryRun && result.toCreate > 0) {
        const actor = actorOf(req);
        await logActivity({
          req,
          propertyId,
          username: actor.username,
          userId: actor.userId,
          userRole: actor.userRole,
          action: `استيراد تسجيلات أنشطة: ${result.toCreate}`,
          actionType: "CREATE",
          module: "sports",
          entityType: "sport_enrollment",
        });
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
