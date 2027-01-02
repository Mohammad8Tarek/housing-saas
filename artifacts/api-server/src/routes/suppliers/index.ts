/**
 * Suppliers module — the supplier master and the cost-centre dimension.
 *
 * A supplier belongs to the property whose schema it lives in; it can also be
 * pinned to one cost centre (the maintenance contractor billed to maintenance,
 * for example). Cost centres are the dimension every purchase request and order
 * carries, so spend can be read per centre without a schema change.
 *
 * The procurement module depends on this one and reuses its cost-centre list,
 * which is why the GET below also accepts `procurement.view`.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  suppliersTable,
  costCentersTable,
  purchaseRequestsTable,
  purchaseOrdersTable,
  storeItemsTable,
  stockMovesTable,
  supplierInvoicesTable,
  glLinesTable,
  glEntriesTable,
} from "@workspace/db";
import { and, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { hotelToday } from "../../lib/business-date.js";
import {
  requireAnyPermission,
  requirePermission,
} from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  CreateCostCenterBody,
  CreateSupplierBody,
  ListSuppliersQuery,
  UpdateSupplierBody,
} from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import {
  ageingOf,
  statementFrom,
  type StatementLine,
} from "../../lib/statement-of-account.js";
import dataRouter from "./data.js";

const router: Router = Router();

// the supplier sheet: export, template and two-step import. Registered before
// /suppliers/:id so "export.csv" is never read as an id.
router.use(dataRouter);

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

// ─── Cost centres ─────────────────────────────────────────────────────────

router.get(
  "/cost-centers",
  requireAnyPermission(["suppliers", "view"], ["procurement", "view"]),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(costCentersTable)
          .orderBy(desc(costCentersTable.status), costCentersTable.code),
      );

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/cost-centers",
  requirePermission("suppliers", "create"),
  validate({ body: CreateCostCenterBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { code: string; name: string; nameAr?: string };
      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(costCentersTable)
          .values({
            code: body.code,
            name: body.name,
            nameAr: body.nameAr ?? "",
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created cost centre ${created.code}`,
        module: "suppliers",
        entityType: "cost_center",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Cost centres: correct and remove ─────────────────────────────────────

/**
 * A cost centre can be created and imported, so it must also be correctable.
 * Until now a mistaken row - an import with the wrong name, a centre that
 * closed - could only be retired by re-importing it as inactive, and a row
 * that should never have existed could not be removed at all.
 *
 * Editing keeps the code, because the code is what requests, orders, items
 * and stock moves were recorded against.
 */
router.patch(
  "/cost-centers/:id",
  requirePermission("suppliers", "edit"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, any>;

      const patch: Record<string, any> = { updatedAt: new Date() };
      for (const field of ["name", "nameAr", "status", "notes"]) {
        if (body[field] !== undefined) patch[field] = body[field];
      }
      if (typeof patch.status === "string") {
        if (patch.status !== "active" && patch.status !== "inactive") {
          res.status(400).json({
            success: false,
            message: "الحالة يجب أن تكون نشط أو موقوف",
            messageEn: "status must be active or inactive",
          });
          return;
        }
      }
      if (typeof patch.name === "string" && patch.name.trim() === "") {
        res.status(400).json({
          success: false,
          message: "The name cannot be empty",
          messageAr: "لا يمكن أن يكون الاسم فارغاً",
        });
        return;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(costCentersTable)
          .set(patch as any)
          .where(eq(costCentersTable.id, id))
          .returning();
        return row ?? null;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "Cost centre not found",
          messageAr: "مركز التكلفة غير موجود",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated cost centre ${updated.code}`,
        module: "suppliers",
        entityType: "cost_center",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Deleting a cost centre that anything was charged to would silently blank
 * the reference on those records (every foreign key is ON DELETE SET NULL),
 * so it is refused with a 409 that names what is holding it, and the caller
 * is told to deactivate it instead.
 */
router.delete(
  "/cost-centers/:id",
  requirePermission("suppliers", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [centre] = await tenantDb
          .select()
          .from(costCentersTable)
          .where(eq(costCentersTable.id, id));
        if (!centre) return { missing: true as const };

        const counted = async (
          table:
            | typeof suppliersTable
            | typeof purchaseRequestsTable
            | typeof purchaseOrdersTable
            | typeof storeItemsTable
            | typeof stockMovesTable,
          label: string,
        ) => {
          // sql`count(*)` rather than drizzle's count(): the guard must read a
          // number it can trust, and a field-name mismatch here silently reads
          // zero and lets every delete through.
          const [row] = await tenantDb
            .select({ n: sql<number>`count(*)::int` })
            .from(table as any)
            .where(eq((table as any).costCenterId, id));
          const n = Number(row?.n ?? 0);
          return n > 0 ? { label, n } : null;
        };

        const used = (
          await Promise.all([
            counted(suppliersTable, "supplier"),
            counted(purchaseRequestsTable, "request"),
            counted(purchaseOrdersTable, "order"),
            counted(storeItemsTable, "item"),
            counted(stockMovesTable, "stock movement"),
          ])
        ).filter((x): x is { label: string; n: number } => x !== null);

        if (used.length > 0) return { used };

        await tenantDb
          .delete(costCentersTable)
          .where(eq(costCentersTable.id, id));
        return { deleted: centre };
      });

      if ("missing" in result) {
        res.status(404).json({
          success: false,
          message: "Cost centre not found",
          messageAr: "مركز التكلفة غير موجود",
        });
        return;
      }
      if ("used" in result && result.used) {
        const parts = result.used.map(
          (u) => `${u.n} ${u.label}${u.n === 1 ? "" : "s"}`,
        );
        res.status(409).json({
          success: false,
          message: `مركز التكلفة مستخدم في ${parts.join("، ")}. أوقفه بدل حذفه.`,
          messageEn: `This cost centre is used by ${parts.join(", ")}. Deactivate it instead of deleting it.`,
          used: result.used,
        });
        return;
      }

      const deleted = (
        result as { deleted: typeof costCentersTable.$inferSelect }
      ).deleted;
      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Deleted cost centre ${deleted.code}`,
        module: "suppliers",
        entityType: "cost_center",
        entityId: deleted.id,
      });

      res.json({ success: true, data: deleted });
    } catch (err) {
      // The database refuses the delete too (ON DELETE RESTRICT), so a race -
      // or a caller that got past the counts - still cannot blank a reference.
      if ((err as { code?: string })?.code === "23503") {
        res.status(409).json({
          success: false,
          message: "مركز التكلفة مستخدم في سجلات أخرى. أوقفه بدل حذفه.",
          messageEn:
            "This cost centre is still used by other records. Deactivate it instead of deleting it.",
        });
        return;
      }
      next(err);
    }
  },
);

/**
 * What holds this cost centre, and whether the database itself refuses to
 * delete it.
 *
 * The delete guard counts five tables; this reports the same counts so a
 * person can see why a delete is refused, and it reads pg_constraint so the
 * ON DELETE RESTRICT rule can be checked as a fact rather than assumed. A
 * migration that failed quietly would show up here.
 */
router.get(
  "/cost-centers/:id/references",
  requirePermission("suppliers", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const counted = async (
          table:
            | typeof suppliersTable
            | typeof purchaseRequestsTable
            | typeof purchaseOrdersTable
            | typeof storeItemsTable
            | typeof stockMovesTable,
          label: string,
        ) => {
          const [row] = await tenantDb
            .select({ n: sql<number>`count(*)::int` })
            .from(table as any)
            .where(eq((table as any).costCenterId, id));
          return { label, count: Number(row?.n ?? 0) };
        };

        const references = await Promise.all([
          counted(suppliersTable, "supplier"),
          counted(purchaseRequestsTable, "request"),
          counted(purchaseOrdersTable, "order"),
          counted(storeItemsTable, "item"),
          counted(stockMovesTable, "stock movement"),
        ]);

        // confdeltype: a = no action, r = restrict, c = cascade, n = set null,
        // d = set default. 'r' is what the tenant migration installs.
        const constraints = await tenantDb.execute(sql`
          SELECT cl.relname AS table_name, c.conname AS constraint_name,
                 c.confdeltype AS delete_rule
            FROM pg_constraint c
            JOIN pg_class cl ON cl.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = cl.relnamespace
           WHERE c.contype = 'f'
             AND n.nspname = current_schema()
             AND cl.relname IN ('suppliers', 'purchase_requests',
                                'purchase_orders', 'store_items', 'stock_moves')
             AND c.conname LIKE '%cost_center%'
           ORDER BY cl.relname`);

        return { references, constraints: (constraints as any).rows ?? [] };
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Suppliers ────────────────────────────────────────────────────────────

router.get(
  "/suppliers",
  requirePermission("suppliers", "view"),
  validate({ query: ListSuppliersQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 20));
      const offset = (page - 1) * limit;
      const status = String(req.query.status ?? "").trim();
      const category = String(req.query.category ?? "").trim();
      const search = String(req.query.search ?? "").trim();

      const { data, total } = await withTenant(propertyId, async (tenantDb) => {
        const conditions: SQL[] = [];
        if (status && status !== "all")
          conditions.push(eq(suppliersTable.status, status));
        if (category && category !== "all")
          conditions.push(eq(suppliersTable.category, category));
        if (search) {
          const term = `%${search}%`;
          conditions.push(
            or(
              ilike(suppliersTable.name, term),
              ilike(suppliersTable.nameAr, term),
              ilike(suppliersTable.code, term),
              ilike(suppliersTable.phone, term),
              ilike(suppliersTable.email, term),
            ) as SQL,
          );
        }
        const whereClause = conditions.length ? and(...conditions) : undefined;

        const [countRow] = await tenantDb
          .select({ val: count() })
          .from(suppliersTable)
          .where(whereClause);

        const rows = await tenantDb
          .select({
            id: suppliersTable.id,
            code: suppliersTable.code,
            name: suppliersTable.name,
            nameAr: suppliersTable.nameAr,
            category: suppliersTable.category,
            contactName: suppliersTable.contactName,
            phone: suppliersTable.phone,
            email: suppliersTable.email,
            taxId: suppliersTable.taxId,
            currency: suppliersTable.currency,
            paymentTermsDays: suppliersTable.paymentTermsDays,
            costCenterId: suppliersTable.costCenterId,
            costCenterName: costCentersTable.name,
            status: suppliersTable.status,
            notes: suppliersTable.notes,
            createdAt: suppliersTable.createdAt,
          })
          .from(suppliersTable)
          .leftJoin(
            costCentersTable,
            eq(suppliersTable.costCenterId, costCentersTable.id),
          )
          .where(whereClause)
          .orderBy(desc(suppliersTable.id))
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

/**
 * The supplier's account, line by line, with the balance carried down.
 *
 * Every line that names this supplier in the ledger, in date order, so the
 * supplier can be shown the same figures the hotel reads. A `from` date turns
 * everything before it into the opening balance, which is what a statement for
 * a period means.
 */
router.get(
  "/suppliers/:id/statement",
  requirePermission("suppliers", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const from = String(req.query.from ?? "").slice(0, 10);
      const to = String(req.query.to ?? "").slice(0, 10);
      // A supplier statement is the balance on the suppliers' control account,
      // not every line the supplier is named on: the expense and the VAT of the
      // same bill cancel the payable out and would always close at zero. 2010
      // is the control account in this chart; a property that keeps its
      // payables elsewhere passes ?account=.
      const controlAccount =
        String(req.query.account ?? "2010").trim() || "2010";

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [supplier] = await tenantDb
          .select()
          .from(suppliersTable)
          .where(eq(suppliersTable.id, id));
        if (!supplier) return null;

        const rows = await tenantDb
          .select({
            entryDate: glEntriesTable.entryDate,
            entryNo: glEntriesTable.entryNo,
            description: glLinesTable.description,
            debit: glLinesTable.debit,
            credit: glLinesTable.credit,
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .where(
            and(
              eq(glLinesTable.partnerType, "supplier"),
              eq(glLinesTable.partnerId, id),
              eq(glLinesTable.accountCode, controlAccount),
              // a reversed pair cancels itself in the balance; it stays in the
              // statement because a supplier is entitled to see it
              eq(glEntriesTable.status, "posted"),
            ),
          )
          .orderBy(glEntriesTable.entryDate, glEntriesTable.entryNo);

        const all: StatementLine[] = rows.map((row) => ({
          entryDate: String(row.entryDate),
          entryNo: row.entryNo,
          description: row.description,
          debit: Number(row.debit),
          credit: Number(row.credit),
        }));
        const opening = from
          ? statementFrom(all.filter((line) => line.entryDate < from)).closing
          : 0;
        const inRange = all.filter(
          (line) =>
            (!from || line.entryDate >= from) && (!to || line.entryDate <= to),
        );
        return {
          supplier: {
            id: supplier.id,
            name: supplier.name,
            nameAr: supplier.nameAr,
            code: supplier.code,
            currency: supplier.currency,
          },
          account: controlAccount,
          from: from || null,
          to: to || null,
          ...statementFrom(inRange, opening),
        };
      });

      if (!result) {
        res.status(404).json({
          success: false,
          message: "المورد غير موجود",
          messageEn: "Supplier not found",
        });
        return;
      }
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * How old the money owed to suppliers is, per supplier and in total.
 *
 * Reads what is still unpaid on each supplier invoice and sorts it by how far
 * past its due date it is. An invoice with no due date ages from its invoice
 * date rather than sitting in "current" for ever.
 */
router.get(
  "/ageing",
  requirePermission("suppliers", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const asOf = String(req.query.asOf ?? "").slice(0, 10) || hotelToday();
      // the same control account the statement reads: what is settled is
      // decided by the ledger, so the two views cannot disagree
      const controlAccount =
        String(req.query.account ?? "2010").trim() || "2010";
      // one supplier's ageing is the same report narrowed, so the supplier page
      // and the suppliers list read the same figures
      const onlySupplier = Number(req.query.supplierId ?? 0);

      const result = await withTenant(propertyId, async (tenantDb) => {
        // What each invoice still owes, read off the control account: the
        // invoice posting credits it and every payment against the invoice
        // debits it, so the net is the debt. A payment that was never posted
        // does not reduce it, whatever the invoice row says.
        const ledgerRows = await tenantDb
          .select({
            invoiceId: glEntriesTable.sourceId,
            net: sql<string>`sum(${glLinesTable.debit} - ${glLinesTable.credit})`,
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .where(
            and(
              eq(glEntriesTable.sourceType, "procurement"),
              eq(glEntriesTable.status, "posted"),
              eq(glLinesTable.partnerType, "supplier"),
              eq(glLinesTable.accountCode, controlAccount),
            ),
          )
          .groupBy(glEntriesTable.sourceId);
        const netByInvoice = new Map<number, number>(
          ledgerRows.map((row) => [
            Number(row.invoiceId),
            Number(row.net ?? 0),
          ]),
        );

        const rows = await tenantDb
          .select({
            id: supplierInvoicesTable.id,
            supplierId: supplierInvoicesTable.supplierId,
            supplierName: suppliersTable.name,
            supplierNameAr: suppliersTable.nameAr,
            invoiceDate: supplierInvoicesTable.invoiceDate,
            dueDate: supplierInvoicesTable.dueDate,
            totalAmount: supplierInvoicesTable.totalAmount,
            paidAmount: supplierInvoicesTable.paidAmount,
            status: supplierInvoicesTable.status,
          })
          .from(supplierInvoicesTable)
          .innerJoin(
            suppliersTable,
            eq(supplierInvoicesTable.supplierId, suppliersTable.id),
          )
          .where(
            onlySupplier > 0
              ? eq(supplierInvoicesTable.supplierId, onlySupplier)
              : undefined,
          );

        type Open = {
          dueDate: string;
          invoiceDate: string;
          outstanding: number;
        };
        const bySupplier = new Map<
          number,
          { name: string; nameAr: string; open: Open[] }
        >();

        for (const row of rows) {
          if (row.status === "void") continue;
          // the ledger decides; an invoice that never reached the books falls
          // back to its own figures rather than disappearing
          const fromLedger = netByInvoice.get(row.id);
          const outstanding =
            fromLedger === undefined
              ? Math.round(
                  (Number(row.totalAmount) - Number(row.paidAmount)) * 100,
                ) / 100
              : Math.round(-fromLedger * 100) / 100;
          if (outstanding <= 0) continue;
          const entry = bySupplier.get(row.supplierId) ?? {
            name: row.supplierName,
            nameAr: row.supplierNameAr,
            open: [],
          };
          entry.open.push({
            dueDate: row.dueDate,
            invoiceDate: row.invoiceDate,
            outstanding,
          });
          bySupplier.set(row.supplierId, entry);
        }

        // an invoice with no due date ages from the day it was raised
        const fallbackDueDate = (invoice: { dueDate: string }) =>
          invoice.dueDate || asOf;

        const suppliers = [...bySupplier.entries()]
          .map(([supplierId, entry]) => ({
            supplierId,
            name: entry.name,
            nameAr: entry.nameAr,
            invoices: entry.open.length,
            ...ageingOf(entry.open, asOf, { fallbackDueDate }),
          }))
          .sort((a, b) => b.total - a.total);

        const everything = [...bySupplier.values()].flatMap(
          (entry) => entry.open,
        );
        return {
          asOf,
          suppliers,
          total: ageingOf(everything, asOf, { fallbackDueDate }),
        };
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/suppliers/:id",
  requirePermission("suppliers", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const row = await withTenant(propertyId, async (tenantDb) => {
        // The cost centre is a name on screen, not an id: read it here so the
        // supplier's own page never shows an empty box where the centre is.
        const [found] = await tenantDb
          .select({
            supplier: suppliersTable,
            costCenterName: costCentersTable.name,
            costCenterNameAr: costCentersTable.nameAr,
          })
          .from(suppliersTable)
          .leftJoin(
            costCentersTable,
            eq(suppliersTable.costCenterId, costCentersTable.id),
          )
          .where(eq(suppliersTable.id, id));
        if (!found) return null;
        return {
          ...found.supplier,
          costCenterName: found.costCenterName ?? null,
          costCenterNameAr: found.costCenterNameAr ?? null,
        };
      });

      if (!row) {
        res.status(404).json({
          success: false,
          message: "المورد غير موجود",
          messageEn: "Supplier not found",
        });
        return;
      }
      res.json({ success: true, data: row });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/suppliers",
  requirePermission("suppliers", "create"),
  validate({ body: CreateSupplierBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, any>;
      const actor = actorOf(req);

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(suppliersTable)
          .values({
            code: String(body.code).trim(),
            name: String(body.name).trim(),
            nameAr: body.nameAr ?? "",
            category: body.category ?? "general",
            contactName: body.contactName ?? "",
            phone: body.phone ?? "",
            email: body.email ?? "",
            address: body.address ?? "",
            taxId: body.taxId ?? "",
            currency: body.currency ?? "EGP",
            paymentTermsDays: Number(body.paymentTermsDays ?? 30),
            costCenterId: body.costCenterId ?? null,
            notes: body.notes ?? "",
            createdByUserId: actor.userId,
            createdByName: actor.name,
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Created supplier ${created.name}`,
        module: "suppliers",
        entityType: "supplier",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/suppliers/:id",
  requirePermission("suppliers", "edit"),
  validate({ params: IdParams, body: UpdateSupplierBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, any>;
      const actor = actorOf(req);

      const patch: Record<string, any> = { updatedAt: new Date() };
      // The edit dialog sends null for every field the user left empty, and
      // these columns are NOT NULL with a default of "". Writing the null
      // straight through failed on the constraint and surfaced as a bare 500,
      // so an empty field now means the empty string. costCenterId is the one
      // column that may really be empty.
      const textFields = [
        "name",
        "nameAr",
        "category",
        "contactName",
        "phone",
        "email",
        "address",
        "taxId",
        "currency",
        "notes",
        "status",
      ];
      for (const field of textFields) {
        if (body[field] !== undefined) patch[field] = body[field] ?? "";
      }
      if (body.costCenterId !== undefined)
        patch.costCenterId = body.costCenterId ?? null;
      if (typeof patch.name === "string" && patch.name.trim() === "") {
        res.status(400).json({
          success: false,
          message: "The name cannot be empty",
          messageAr: "لا يمكن أن يكون الاسم فارغاً",
        });
        return;
      }
      if (body.paymentTermsDays !== undefined)
        patch.paymentTermsDays = Number(body.paymentTermsDays);

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(suppliersTable)
          .set(patch as any)
          .where(eq(suppliersTable.id, id))
          .returning();
        return row ?? null;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "المورد غير موجود",
          messageEn: "Supplier not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Updated supplier ${updated.name}`,
        module: "suppliers",
        entityType: "supplier",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
