/**
 * Memberships · import and export.
 *
 * The file is the module's own shape, not a generic dump: the columns are the
 * ones the member screen shows, the headers are Arabic because the person
 * filling the sheet works in Arabic, and a member number is the identity that
 * decides whether a row is a new member or an update.
 *
 * Import is two steps by design. The first call parses and validates every row
 * and returns a plan - how many will be created, how many updated, and every
 * row that failed with its line number, column and reason. Nothing is written.
 * The second call, with dryRun false, writes exactly the rows the plan listed.
 * That is what stops a half-imported file.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  membersTable,
  membershipTiersTable,
  memberSubscriptionsTable,
} from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { addMonthsClamped } from "../../lib/rates.js";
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
  MembersImportBody,
  MembershipsListQuery,
  MembershipTiersImportBody,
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

type MemberRow = {
  memberNumber: string;
  fullNameAr: string;
  fullNameEn: string;
  memberKind: string;
  phone: string;
  email: string;
  nationalId: string;
  companyName: string;
  joinDate: string;
  status: string;
  notes: string;
};

const COLUMNS: CsvColumn<MemberRow>[] = [
  {
    key: "memberNumber",
    headerAr: "رقم العضو",
    headerEn: "Member number",
    value: (r) => r.memberNumber,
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
    key: "memberKind",
    headerAr: "نوع العضوية",
    headerEn: "Kind",
    value: (r) => r.memberKind,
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
    key: "nationalId",
    headerAr: "الرقم القومي",
    headerEn: "National ID",
    value: (r) => r.nationalId,
  },
  {
    key: "companyName",
    headerAr: "الشركة",
    headerEn: "Company",
    value: (r) => r.companyName,
  },
  {
    key: "joinDate",
    headerAr: "تاريخ الانضمام",
    headerEn: "Join date",
    value: (r) => r.joinDate,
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

const KIND_BY_AR: Record<string, string> = {
  فردي: "individual",
  عائلي: "family",
  شركات: "corporate",
  individual: "individual",
  family: "family",
  corporate: "corporate",
};

const STATUS_BY_AR: Record<string, string> = {
  نشط: "active",
  مجمد: "frozen",
  مجمّد: "frozen",
  منتهي: "expired",
  ملغي: "cancelled",
  active: "active",
  frozen: "frozen",
  expired: "expired",
  cancelled: "cancelled",
};

const MEMBER_KIND_TO_AR: Record<string, string> = {
  individual: "فردي",
  family: "عائلي",
  corporate: "شركات",
};

const MEMBER_STATUS_TO_AR: Record<string, string> = {
  active: "نشط",
  frozen: "مجمد",
  expired: "منتهي",
  cancelled: "ملغي",
};

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/members/export.csv",
  requirePermission("memberships", "export"),
  validate({ query: MembershipsListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = String(req.query.status ?? "all");
      const search = String(req.query.search ?? "").trim();

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const filters = [];
        if (status !== "all") filters.push(eq(membersTable.status, status));
        if (search) {
          filters.push(
            sql`(${membersTable.fullNameEn} ILIKE ${"%" + search + "%"} OR ${membersTable.fullNameAr} ILIKE ${"%" + search + "%"} OR ${membersTable.phone} ILIKE ${"%" + search + "%"} OR ${membersTable.memberNumber} ILIKE ${"%" + search + "%"})`,
          );
        }
        return tenantDb
          .select()
          .from(membersTable)
          .where(filters.length ? sql.join(filters, sql` AND `) : undefined)
          .orderBy(membersTable.memberNumber);
      });

      const body = toCsv(
        rows.map((m) => ({
          memberNumber: m.memberNumber ?? "",
          fullNameAr: m.fullNameAr,
          fullNameEn: m.fullNameEn,
          memberKind: MEMBER_KIND_TO_AR[m.memberKind] ?? m.memberKind,
          phone: m.phone,
          email: m.email,
          nationalId: m.nationalId,
          companyName: m.companyName,
          joinDate: String(m.joinDate),
          status: MEMBER_STATUS_TO_AR[m.status] ?? m.status,
          notes: m.notes,
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`members-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/members/template.csv",
  requirePermission("memberships", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(COLUMNS, {
      memberNumber: "",
      fullNameAr: "محمد أحمد",
      fullNameEn: "Mohamed Ahmed",
      memberKind: "فردي",
      phone: "01000000000",
      email: "member@example.com",
      nationalId: "29001011234567",
      companyName: "",
      joinDate: new Date().toISOString().slice(0, 10),
      status: "نشط",
      notes: "سطر مثال — امسحه قبل الرفع",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("members-template.csv")
      .send(body);
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/members/import",
  requirePermission("memberships", "create"),
  validate({ body: MembersImportBody }),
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
        { key: "fullNameAr", headerAr: "الاسم بالعربية" },
        { key: "joinDate", headerAr: "تاريخ الانضمام" },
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
      const toCreate: MemberRow[] = [];
      const toUpdate: { line: number; memberNumber: string; row: MemberRow }[] =
        [];
      const seenPhones = new Set<string>();

      for (const { line, values } of parsed.rows) {
        const row: MemberRow = {
          memberNumber: values["رقم العضو"] ?? "",
          fullNameAr: values["الاسم بالعربية"] ?? "",
          fullNameEn: values["الاسم بالإنجليزية"] ?? "",
          memberKind: values["نوع العضوية"] ?? "individual",
          phone: values["الهاتف"] ?? "",
          email: values["البريد"] ?? "",
          nationalId: values["الرقم القومي"] ?? "",
          companyName: values["الشركة"] ?? "",
          joinDate: values["تاريخ الانضمام"] ?? "",
          status: values["الحالة"] ?? "active",
          notes: values["ملاحظات"] ?? "",
        };

        const kind = KIND_BY_AR[row.memberKind.trim()] ?? null;
        if (!kind) {
          issues.push(
            issue(
              line,
              "نوع العضوية",
              `Unknown kind "${row.memberKind}" - use individual, family or corporate.`,
              `نوع العضوية "${row.memberKind}" غير معروف — استخدم فردي أو عائلي أو شركات.`,
            ),
          );
        } else {
          row.memberKind = kind;
        }

        const status = STATUS_BY_AR[row.status.trim()] ?? null;
        if (!status) {
          issues.push(
            issue(
              line,
              "الحالة",
              `Unknown status "${row.status}" - use active, frozen, expired or cancelled.`,
              `الحالة "${row.status}" غير معروفة — استخدم نشط أو مجمّد أو منتهي أو ملغي.`,
            ),
          );
        } else {
          row.status = status;
        }

        if (!row.fullNameAr.trim()) {
          issues.push(issue(line, "الاسم بالعربية", "Required.", "مطلوب."));
        }
        if (!isDate(row.joinDate)) {
          issues.push(
            issue(
              line,
              "تاريخ الانضمام",
              "Use YYYY-MM-DD.",
              "استخدم صيغة 2026-01-31.",
            ),
          );
        }
        if (row.phone) {
          if (seenPhones.has(row.phone)) {
            issues.push(
              issue(
                line,
                "الهاتف",
                "The same phone appears twice in the file.",
                "نفس الهاتف مكرر في الملف.",
              ),
            );
          }
          seenPhones.add(row.phone);
        }

        if (row.memberNumber)
          toUpdate.push({ line, memberNumber: row.memberNumber, row });
        else toCreate.push(row);
      }

      const existing = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({ memberNumber: membersTable.memberNumber })
          .from(membersTable),
      );
      const existingNumbers = new Set(
        existing.map((e) => e.memberNumber).filter(Boolean) as string[],
      );

      const updates = toUpdate.filter((u) =>
        existingNumbers.has(u.memberNumber),
      );
      const unknownNumbers = toUpdate.filter(
        (u) => !existingNumbers.has(u.memberNumber),
      );
      for (const u of unknownNumbers) {
        issues.push(
          issue(
            u.line,
            "رقم العضو",
            `Member ${u.memberNumber} does not exist in this property.`,
            `العضو ${u.memberNumber} غير موجود في هذا الفندق.`,
          ),
        );
      }

      const plan = {
        total: parsed.rows.length,
        toCreate: toCreate.length,
        toUpdate: updates.length,
        issues,
        dryRun,
      };

      if (dryRun || issues.length > 0) {
        res.json({ success: true, data: plan });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        let created = 0;
        let updated = 0;

        for (const row of toCreate) {
          const [inserted] = await tenantDb
            .insert(membersTable)
            .values({
              fullNameAr: row.fullNameAr,
              fullNameEn: row.fullNameEn,
              memberKind: row.memberKind,
              phone: row.phone,
              email: row.email,
              nationalId: row.nationalId,
              companyName: row.companyName,
              joinDate: row.joinDate,
              status: row.status,
              notes: row.notes,
            })
            .returning();
          const number = `MEM-${new Date().getFullYear()}-${String(inserted.id).padStart(4, "0")}`;
          await tenantDb
            .update(membersTable)
            .set({ memberNumber: number })
            .where(eq(membersTable.id, inserted.id));
          created++;
        }

        for (const { memberNumber, row } of updates) {
          await tenantDb
            .update(membersTable)
            .set({
              fullNameAr: row.fullNameAr,
              fullNameEn: row.fullNameEn,
              memberKind: row.memberKind,
              phone: row.phone,
              email: row.email,
              nationalId: row.nationalId,
              companyName: row.companyName,
              joinDate: row.joinDate,
              status: row.status,
              notes: row.notes,
            })
            .where(eq(membersTable.memberNumber, memberNumber));
          updated++;
        }

        return { created, updated };
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Imported members from CSV: ${result.created} created, ${result.updated} updated`,
        module: "memberships",
        entityType: "member",
      });

      res.json({ success: true, data: { ...plan, ...result, dryRun: false } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Membership tiers ─────────────────────────────────────────────────────

type TierRow = {
  code: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  kind: string;
  price: string;
  billingPeriod: string;
  maxFamilyMembers: string;
  includesActivities: string;
  discountPercent: string;
  freezeDaysPerYear: string;
  sortOrder: string;
  isActive: string;
};

const TIER_COLUMNS: CsvColumn<TierRow>[] = [
  {
    key: "code",
    headerAr: "كود الفئة",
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
  { key: "kind", headerAr: "النوع", headerEn: "Kind", value: (r) => r.kind },
  { key: "price", headerAr: "السعر", headerEn: "Price", value: (r) => r.price },
  {
    key: "billingPeriod",
    headerAr: "دورة السداد",
    headerEn: "Billing period",
    value: (r) => r.billingPeriod,
  },
  {
    key: "maxFamilyMembers",
    headerAr: "عدد أفراد الأسرة",
    headerEn: "Family members",
    value: (r) => r.maxFamilyMembers,
  },
  {
    key: "includesActivities",
    headerAr: "يشمل الأنشطة",
    headerEn: "Includes activities",
    value: (r) => r.includesActivities,
  },
  {
    key: "discountPercent",
    headerAr: "نسبة الخصم",
    headerEn: "Discount %",
    value: (r) => r.discountPercent,
  },
  {
    key: "freezeDaysPerYear",
    headerAr: "أيام التجميد سنوياً",
    headerEn: "Freeze days per year",
    value: (r) => r.freezeDaysPerYear,
  },
  {
    key: "sortOrder",
    headerAr: "الترتيب",
    headerEn: "Order",
    value: (r) => r.sortOrder,
  },
  {
    key: "isActive",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.isActive,
  },
];

const TIER_KIND_BY_AR: Record<string, string> = {
  فردي: "individual",
  عائلي: "family",
  شركات: "corporate",
  individual: "individual",
  family: "family",
  corporate: "corporate",
};

const TIER_KIND_TO_AR: Record<string, string> = {
  individual: "فردي",
  family: "عائلي",
  corporate: "شركات",
};

const BILLING_BY_AR: Record<string, string> = {
  شهري: "monthly",
  "ربع سنوي": "quarterly",
  "نصف سنوي": "semi_annual",
  سنوي: "annual",
  monthly: "monthly",
  quarterly: "quarterly",
  semi_annual: "semi_annual",
  annual: "annual",
};

const BILLING_TO_AR: Record<string, string> = {
  monthly: "شهري",
  quarterly: "ربع سنوي",
  semi_annual: "نصف سنوي",
  annual: "سنوي",
};

const TIER_ACTIVE_BY_AR: Record<string, boolean> = {
  نشط: true,
  موقوف: false,
  yes: true,
  no: false,
  نعم: true,
  لا: false,
};

const tierNumber = (value: string): number | null => {
  const text = value.replace(/,/g, "").trim();
  if (!text) return 0;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

router.get(
  "/tiers/export.csv",
  requirePermission("memberships", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(membershipTiersTable)
          .orderBy(membershipTiersTable.sortOrder, membershipTiersTable.code),
      );

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          nameAr: r.nameAr,
          nameEn: r.nameEn,
          descriptionAr: r.descriptionAr,
          descriptionEn: r.descriptionEn,
          kind: TIER_KIND_TO_AR[r.kind] ?? r.kind,
          price: String(Number(r.price)),
          billingPeriod: BILLING_TO_AR[r.billingPeriod] ?? r.billingPeriod,
          maxFamilyMembers: String(r.maxFamilyMembers),
          includesActivities: r.includesActivities ? "نعم" : "لا",
          discountPercent: String(Number(r.discountPercent)),
          freezeDaysPerYear: String(r.freezeDaysPerYear),
          sortOrder: String(r.sortOrder),
          isActive: r.isActive ? "نشط" : "موقوف",
        })),
        TIER_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `membership-tiers-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/tiers/template.csv",
  requirePermission("memberships", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(TIER_COLUMNS, {
      code: "GOLD",
      nameAr: "ذهبي",
      nameEn: "Gold",
      descriptionAr: "عضوية سنوية تشمل الأنشطة",
      descriptionEn: "Annual membership that includes activities",
      kind: "فردي",
      price: "1200",
      billingPeriod: "سنوي",
      maxFamilyMembers: "0",
      includesActivities: "نعم",
      discountPercent: "10",
      freezeDaysPerYear: "30",
      sortOrder: "1",
      isActive: "نشط",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("membership-tiers-template.csv")
      .send(body);
  },
);

router.post(
  "/tiers/import",
  requirePermission("memberships", "manage_tiers"),
  validate({ body: MembershipTiersImportBody }),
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
        { key: "code", headerAr: "كود الفئة" },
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
          .select({
            id: membershipTiersTable.id,
            code: membershipTiersTable.code,
          })
          .from(membershipTiersTable);
        const idByCode = new Map(existing.map((t) => [t.code, t.id]));

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: TierRow; id?: number }[] = [];
        const seenCodes = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: TierRow = {
            code: (values["كود الفئة"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            nameEn: (values["الاسم بالإنجليزية"] ?? "").trim(),
            descriptionAr: (values["الوصف بالعربية"] ?? "").trim(),
            descriptionEn: (values["الوصف بالإنجليزية"] ?? "").trim(),
            kind: (values["النوع"] ?? "").trim(),
            price: (values["السعر"] ?? "").trim(),
            billingPeriod: (values["دورة السداد"] ?? "").trim(),
            maxFamilyMembers: (values["عدد أفراد الأسرة"] ?? "").trim(),
            includesActivities: (values["يشمل الأنشطة"] ?? "").trim(),
            discountPercent: (values["نسبة الخصم"] ?? "").trim(),
            freezeDaysPerYear: (values["أيام التجميد سنوياً"] ?? "").trim(),
            sortOrder: (values["الترتيب"] ?? "").trim(),
            isActive: (values["الحالة"] ?? "").trim(),
          };

          let rowOk = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود الفئة", "Code is required.", "الكود مطلوب."),
            );
            rowOk = false;
          } else if (seenCodes.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود الفئة",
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

          if (row.kind && !TIER_KIND_BY_AR[row.kind]) {
            issues.push(
              issue(
                line,
                "النوع",
                `Unknown kind "${row.kind}". Use one of: فردي, عائلي, شركات.`,
                `نوع غير معروف: ${row.kind}. استخدم: فردي، عائلي، شركات.`,
              ),
            );
            rowOk = false;
          }

          if (row.billingPeriod && !BILLING_BY_AR[row.billingPeriod]) {
            issues.push(
              issue(
                line,
                "دورة السداد",
                `Unknown billing period "${row.billingPeriod}". Use one of: شهري, ربع سنوي, نصف سنوي, سنوي.`,
                `دورة سداد غير معروفة: ${row.billingPeriod}. استخدم: شهري، ربع سنوي، نصف سنوي، سنوي.`,
              ),
            );
            rowOk = false;
          }

          if (row.isActive && TIER_ACTIVE_BY_AR[row.isActive] === undefined) {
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

          if (
            row.includesActivities &&
            TIER_ACTIVE_BY_AR[row.includesActivities] === undefined
          ) {
            issues.push(
              issue(
                line,
                "يشمل الأنشطة",
                `Unknown value "${row.includesActivities}". Use نعم or لا.`,
                `قيمة غير معروفة: ${row.includesActivities}. استخدم نعم أو لا.`,
              ),
            );
            rowOk = false;
          }

          for (const [column, value] of [
            ["السعر", row.price],
            ["عدد أفراد الأسرة", row.maxFamilyMembers],
            ["نسبة الخصم", row.discountPercent],
            ["أيام التجميد سنوياً", row.freezeDaysPerYear],
            ["الترتيب", row.sortOrder],
          ] as const) {
            if (tierNumber(value) === null) {
              issues.push(
                issue(
                  line,
                  column,
                  "This must be a number, zero or more.",
                  "لازم يكون رقمًا صفرًا أو أكثر.",
                ),
              );
              rowOk = false;
            }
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
              descriptionAr: item.row.descriptionAr,
              descriptionEn: item.row.descriptionEn,
              kind: TIER_KIND_BY_AR[item.row.kind] ?? "individual",
              price: String(tierNumber(item.row.price) ?? 0),
              billingPeriod: BILLING_BY_AR[item.row.billingPeriod] ?? "annual",
              maxFamilyMembers: Math.round(
                tierNumber(item.row.maxFamilyMembers) ?? 0,
              ),
              includesActivities:
                TIER_ACTIVE_BY_AR[item.row.includesActivities] ?? false,
              discountPercent: String(
                tierNumber(item.row.discountPercent) ?? 0,
              ),
              freezeDaysPerYear: Math.round(
                tierNumber(item.row.freezeDaysPerYear) ?? 0,
              ),
              sortOrder: Math.round(tierNumber(item.row.sortOrder) ?? 0),
              isActive: TIER_ACTIVE_BY_AR[item.row.isActive] ?? true,
            };
            if (item.id) {
              await tenantDb
                .update(membershipTiersTable)
                .set(values)
                .where(eq(membershipTiersTable.id, item.id));
            } else {
              await tenantDb.insert(membershipTiersTable).values(values);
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
          action: `Imported membership tiers: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "memberships",
          entityType: "membership_tier",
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

// ─── Subscriptions ────────────────────────────────────────────────────────

type SubscriptionRow = {
  subscriptionNumber: string;
  memberNumber: string;
  memberName: string;
  tierName: string;
  startDate: string;
  endDate: string;
  price: string;
  paidAmount: string;
  status: string;
  frozenDaysUsed: string;
  freezeReason: string;
};

const SUBSCRIPTION_COLUMNS: CsvColumn<SubscriptionRow>[] = [
  {
    key: "subscriptionNumber",
    headerAr: "رقم الاشتراك",
    headerEn: "Subscription",
    value: (r) => r.subscriptionNumber,
  },
  {
    key: "memberNumber",
    headerAr: "رقم العضو",
    headerEn: "Member no.",
    value: (r) => r.memberNumber,
  },
  {
    key: "memberName",
    headerAr: "الاسم",
    headerEn: "Name",
    value: (r) => r.memberName,
  },
  {
    key: "tierName",
    headerAr: "الفئة",
    headerEn: "Tier",
    value: (r) => r.tierName,
  },
  {
    key: "startDate",
    headerAr: "من",
    headerEn: "From",
    value: (r) => r.startDate,
  },
  {
    key: "endDate",
    headerAr: "إلى",
    headerEn: "To",
    value: (r) => r.endDate,
  },
  {
    key: "price",
    headerAr: "السعر",
    headerEn: "Price",
    value: (r) => r.price,
  },
  {
    key: "paidAmount",
    headerAr: "المدفوع",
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
    key: "frozenDaysUsed",
    headerAr: "أيام التجميد المستخدمة",
    headerEn: "Frozen days used",
    value: (r) => r.frozenDaysUsed,
  },
  {
    key: "freezeReason",
    headerAr: "سبب التجميد",
    headerEn: "Freeze reason",
    value: (r) => r.freezeReason,
  },
];

const SUBSCRIPTION_STATUS_TO_AR: Record<string, string> = {
  active: "نشط",
  frozen: "مجمد",
  expired: "منتهي",
  cancelled: "ملغي",
};

/**
 * The club's live subscriptions, one row each. Export only: starting a
 * subscription takes money and posts the dues to the ledger, so it belongs on
 * the member's page where the payment is recorded - not in a file that could
 * create paid subscriptions with nothing collected behind them.
 */
router.get(
  "/members/subscriptions/export.csv",
  requirePermission("memberships", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const status = req.query.status ? String(req.query.status) : "all";

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const query = tenantDb
          .select({
            subscriptionNumber: memberSubscriptionsTable.subscriptionNumber,
            memberNumber: membersTable.memberNumber,
            memberName: membersTable.fullNameAr,
            tierName: membershipTiersTable.nameAr,
            startDate: memberSubscriptionsTable.startDate,
            endDate: memberSubscriptionsTable.endDate,
            price: memberSubscriptionsTable.price,
            paidAmount: memberSubscriptionsTable.paidAmount,
            status: memberSubscriptionsTable.status,
            frozenDaysUsed: memberSubscriptionsTable.frozenDaysUsed,
            freezeReason: memberSubscriptionsTable.freezeReason,
          })
          .from(memberSubscriptionsTable)
          .innerJoin(
            membersTable,
            eq(memberSubscriptionsTable.memberId, membersTable.id),
          )
          .innerJoin(
            membershipTiersTable,
            eq(memberSubscriptionsTable.tierId, membershipTiersTable.id),
          )
          .orderBy(memberSubscriptionsTable.startDate);

        return status === "all"
          ? query
          : query.where(eq(memberSubscriptionsTable.status, status));
      });

      const body = toCsv(
        rows.map((r) => ({
          subscriptionNumber: r.subscriptionNumber ?? "",
          memberNumber: r.memberNumber ?? "",
          memberName: r.memberName,
          tierName: r.tierName,
          startDate: String(r.startDate),
          endDate: String(r.endDate),
          price: String(Number(r.price)),
          paidAmount: String(Number(r.paidAmount)),
          status: SUBSCRIPTION_STATUS_TO_AR[r.status] ?? r.status,
          frozenDaysUsed: String(r.frozenDaysUsed),
          freezeReason: r.freezeReason,
        })),
        SUBSCRIPTION_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `member-subscriptions-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

// ─── Import: starting subscriptions from a sheet ────────────────────────────
//
// Onboarding a club with forty members is exactly when someone wants a file.
// What it must not do is take money: this creates the subscription record only
// - no payment recorded, no dues posted to the ledger, no card issued - and the
// dry run says, in words, how many paid periods it would start and what they
// would come to, so nobody imports a hundred and finds a bill afterwards.
//
// The price comes from the tier, never from the sheet, and a row whose member
// or tier does not exist is refused with its line number.

type SubscriptionRow = {
  memberNumber: string;
  tier: string;
  startDate: string;
  endDate: string;
  notes: string;
};

const SUBSCRIPTION_COLUMNS: CsvColumn<SubscriptionRow>[] = [
  {
    key: "memberNumber",
    headerAr: "كود العضو",
    headerEn: "Member number",
    value: (r) => r.memberNumber,
  },
  {
    key: "tier",
    headerAr: "الفئة",
    headerEn: "Tier",
    value: (r) => r.tier,
  },
  {
    key: "startDate",
    headerAr: "تاريخ البداية",
    headerEn: "Start date",
    value: (r) => r.startDate,
  },
  {
    key: "endDate",
    headerAr: "تاريخ النهاية",
    headerEn: "End date",
    value: (r) => r.endDate,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const PERIOD_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  semi_annual: 6,
  annual: 12,
};

const normalise = (value: string) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

router.get(
  "/members/subscriptions/import-template.csv",
  requirePermission("memberships", "view"),
  async (_req, res): Promise<void> => {
    const body = csvTemplate(SUBSCRIPTION_COLUMNS, {
      memberNumber: "MEM-2026-0001",
      tier: "ذهبي",
      startDate: new Date().toISOString().slice(0, 10),
      endDate: "",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("member-subscriptions-template.csv")
      .send(body);
  },
);

router.post(
  "/members/subscriptions/import",
  requirePermission("memberships", "create"),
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
      const missing = missingColumns(parsed.headers, SUBSCRIPTION_COLUMNS);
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
        const tiers = await tenantDb.select().from(membershipTiersTable);
        const subs = await tenantDb.select().from(memberSubscriptionsTable);

        const memberByNumber = new Map(
          members
            .filter((m) => m.memberNumber)
            .map((m) => [normalise(m.memberNumber as string), m]),
        );
        const tierByAnyName = new Map<string, (typeof tiers)[number]>();
        for (const t of tiers) {
          tierByAnyName.set(normalise(t.code), t);
          tierByAnyName.set(normalise(t.nameAr), t);
          tierByAnyName.set(normalise(t.nameEn), t);
        }
        const activeMembers = new Set(
          subs
            .filter((s) => s.status === "active")
            .map((s) => Number(s.memberId)),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          line: number;
          memberId: number;
          tierId: number;
          startDate: string;
          endDate: string;
          price: number;
          notes: string;
        }[] = [];
        const seenMembers = new Set<number>();

        for (const { line, values } of parsed.rows) {
          const row: SubscriptionRow = {
            memberNumber: (values["كود العضو"] ?? "").trim(),
            tier: (values["الفئة"] ?? "").trim(),
            startDate: (values["تاريخ البداية"] ?? "").trim(),
            endDate: (values["تاريخ النهاية"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };
          let ok = true;

          const member = memberByNumber.get(normalise(row.memberNumber));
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
          } else if (activeMembers.has(Number(member.id))) {
            issues.push(
              issue(
                line,
                "كود العضو",
                `"${row.memberNumber}" already has an active subscription.`,
                `العضو ${row.memberNumber} لديه اشتراك ساري بالفعل.`,
              ),
            );
            ok = false;
          } else if (seenMembers.has(Number(member.id))) {
            issues.push(
              issue(
                line,
                "كود العضو",
                `"${row.memberNumber}" appears twice in the file.`,
                `العضو ${row.memberNumber} مكرر في الملف.`,
              ),
            );
            ok = false;
          }

          const tier = tierByAnyName.get(normalise(row.tier));
          if (!row.tier) {
            issues.push(
              issue(line, "الفئة", "Tier is required.", "الفئة مطلوبة."),
            );
            ok = false;
          } else if (!tier) {
            issues.push(
              issue(
                line,
                "الفئة",
                `No tier called "${row.tier}".`,
                `لا توجد فئة بهذا الاسم: ${row.tier}.`,
              ),
            );
            ok = false;
          }

          if (!DATE_RE.test(row.startDate)) {
            issues.push(
              issue(
                line,
                "تاريخ البداية",
                "Start date must be YYYY-MM-DD.",
                "تاريخ البداية لازم يكون بصيغة YYYY-MM-DD.",
              ),
            );
            ok = false;
          }
          const endDate = row.endDate
            ? row.endDate
            : DATE_RE.test(row.startDate) && tier
              ? addMonthsClamped(
                  row.startDate,
                  PERIOD_MONTHS[String(tier.billingPeriod)] ?? 12,
                )
              : "";
          if (row.endDate && !DATE_RE.test(row.endDate)) {
            issues.push(
              issue(
                line,
                "تاريخ النهاية",
                "End date must be YYYY-MM-DD or empty.",
                "تاريخ النهاية لازم يكون بصيغة YYYY-MM-DD أو فارغاً.",
              ),
            );
            ok = false;
          } else if (row.endDate && row.endDate <= row.startDate) {
            issues.push(
              issue(
                line,
                "تاريخ النهاية",
                "End date must be after the start date.",
                "تاريخ النهاية لازم يكون بعد تاريخ البداية.",
              ),
            );
            ok = false;
          }

          if (ok && member && tier) {
            seenMembers.add(Number(member.id));
            accepted.push({
              line,
              memberId: Number(member.id),
              tierId: Number(tier.id),
              startDate: row.startDate,
              endDate,
              // The tier decides the price. A sheet that could set it would be
              // a way to sell a membership at any number.
              price: Number(tier.price ?? 0),
              notes: row.notes,
            });
          }
        }

        const totalPrice = accepted.reduce((sum, a) => sum + a.price, 0);

        if (!dryRun && accepted.length > 0) {
          for (const item of accepted) {
            const [created] = await tenantDb
              .insert(memberSubscriptionsTable)
              .values({
                memberId: item.memberId,
                tierId: item.tierId,
                startDate: item.startDate,
                endDate: item.endDate,
                price: String(item.price),
                paidAmount: "0",
                status: "active",
                notes: item.notes,
              } as any)
              .returning();
            if (created) {
              await tenantDb
                .update(memberSubscriptionsTable)
                .set({
                  subscriptionNumber: `SUB-${new Date().getFullYear()}-${String(created.id).padStart(4, "0")}`,
                })
                .where(eq(memberSubscriptionsTable.id, created.id));
            }
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: accepted.length,
          toUpdate: 0,
          totalPrice,
          startsPaidPeriods: accepted.length,
          // Said in words, because a dry run that only counts rows is how a
          // hundred memberships get imported and the bill is a surprise.
          noteAr: `سيتم إنشاء ${accepted.length} اشتراك بإجمالي ${totalPrice.toFixed(2)} مستحق على الأعضاء، بدون تسجيل أي مدفوعات أو ترحيل أي قيود.`,
          noteEn: `${accepted.length} subscription(s) totalling ${totalPrice.toFixed(2)} will be owed by members; no payments are recorded and nothing is posted to the ledger.`,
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
          action: `استيراد اشتراكات: ${result.toCreate}`,
          actionType: "CREATE",
          module: "memberships",
          entityType: "member_subscription",
        });
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
