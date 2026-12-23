/**
 * Documents · manifest export.
 *
 * A document here is a file kept in the database, so there is no CSV import:
 * a row cannot carry bytes, and a sheet that claims a document exists without
 * carrying it is worse than no sheet. The export is the index - what the portal
 * holds, in what category, how big, and when it was added - which is what an
 * auditor or a new manager actually asks for.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, portalDocumentsTable } from "@workspace/db";
import { and, gte, lte, type SQL } from "drizzle-orm";
import { getTenantId } from "../lib/request-utils.js";
import { requirePermission } from "../middlewares/permissions.js";
import { toCsv, type CsvColumn } from "../lib/csv.js";

const router: Router = Router();

const CATEGORY_TO_AR: Record<string, string> = {
  policy: "سياسة",
  contract: "عقد",
  form: "نموذج",
  guide: "دليل",
  announcement: "إعلان",
  other: "أخرى",
};

type ManifestRow = {
  titleAr: string;
  titleEn: string;
  category: string;
  fileName: string;
  fileType: string;
  sizeKb: string;
  uploadedBy: string;
  addedAt: string;
};

const COLUMNS: CsvColumn<ManifestRow>[] = [
  {
    key: "titleAr",
    headerAr: "العنوان بالعربية",
    headerEn: "Title (Arabic)",
    value: (r) => r.titleAr,
  },
  {
    key: "titleEn",
    headerAr: "العنوان بالإنجليزية",
    headerEn: "Title (English)",
    value: (r) => r.titleEn,
  },
  {
    key: "category",
    headerAr: "التصنيف",
    headerEn: "Category",
    value: (r) => r.category,
  },
  {
    key: "fileName",
    headerAr: "اسم الملف",
    headerEn: "File name",
    value: (r) => r.fileName,
  },
  {
    key: "fileType",
    headerAr: "نوع الملف",
    headerEn: "File type",
    value: (r) => r.fileType,
  },
  {
    key: "sizeKb",
    headerAr: "الحجم (كيلوبايت)",
    headerEn: "Size (KB)",
    value: (r) => r.sizeKb,
  },
  {
    key: "uploadedBy",
    headerAr: "أضيف بواسطة",
    headerEn: "Added by",
    value: (r) => r.uploadedBy,
  },
  {
    key: "addedAt",
    headerAr: "تاريخ الإضافة",
    headerEn: "Added",
    value: (r) => r.addedAt,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/documents/export.csv",
  requirePermission("documents", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          success: false,
          message: "معرّف العقار مطلوب",
          messageEn: "propertyId required",
        });
        return;
      }

      const from = String(req.query.from ?? "").trim();
      const to = String(req.query.to ?? "").trim();
      const filters: SQL[] = [];
      if (DATE_RE.test(from)) {
        filters.push(
          gte(portalDocumentsTable.createdAt, new Date(`${from}T00:00:00Z`)),
        );
      }
      if (DATE_RE.test(to)) {
        filters.push(
          lte(portalDocumentsTable.createdAt, new Date(`${to}T23:59:59Z`)),
        );
      }

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(portalDocumentsTable)
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(portalDocumentsTable.createdAt),
      );

      const body = toCsv(
        rows.map((r) => ({
          titleAr: r.titleAr ?? "",
          titleEn: r.titleEn ?? "",
          category: CATEGORY_TO_AR[r.category] ?? r.category,
          fileName: r.fileName ?? "",
          fileType: r.fileType ?? "",
          // the bytes live as base64 text; a base64 character carries 6 bits,
          // so the size in KB is the length times 3/4, divided by 1024
          sizeKb: String(Math.round(((r.fileData?.length ?? 0) * 0.75) / 1024)),
          uploadedBy: r.uploadedBy ?? "",
          addedAt: r.createdAt
            ? new Date(r.createdAt).toISOString().slice(0, 10)
            : "",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`documents-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
