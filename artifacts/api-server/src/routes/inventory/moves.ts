/**
 * Inventory · the stock ledger, the balances and the store's numbers.
 *
 * The ledger is the source of truth: `/moves` lists every movement with the
 * balance it produced, `/stock` folds the same rows into an on-hand figure per
 * item and store, and `/summary` is what the store landing page shows — value on
 * hand, items below their minimum, moves in the last 30 days.
 *
 * Writing stock: an issue takes consumables to a department, a transfer moves
 * them between stores (two ledger rows, out then in, so each store's history
 * stays readable), an adjustment corrects the system after a count, and a
 * return puts unused stock back.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  storeItemsTable,
  storeLocationsTable,
  stockMovesTable,
  glEntriesTable,
} from "@workspace/db";
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { z } from "zod";
import { getTenantId } from "../../lib/request-utils.js";
import {
  denyPermission,
  mayHere,
  requireAnyPermission,
  requirePermission,
} from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import { toCsv, type CsvColumn } from "../../lib/csv.js";
import { actorOf, num } from "../procurement/shared.js";
import {
  MOVE_ERROR_MESSAGES,
  MOVE_KINDS,
  postStockMove,
  stockValueAggregate,
  type MoveKind,
} from "./shared.js";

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

const optionalId = z
  .union([z.coerce.number().int().positive(), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v === "" || v === null ? undefined : v));

const CreateMoveBody = z
  .object({
    itemId: z.coerce.number().int().positive(),
    locationId: z.coerce.number().int().positive(),
    // The manual ones. A transfer has its own endpoint, which writes both of its
    // halves: goods sent out of one store and never into another are lost.
    kind: z.enum(["receipt", "issue", "adjustment", "return"]),
    quantity: z.coerce.number().min(-1_000_000).max(1_000_000),
    unitCost: z.coerce.number().min(0).max(1_000_000_000).optional(),
    department: z.string().trim().max(120).optional(),
    costCenterId: optionalId,
    notes: z.string().trim().max(1000).optional(),
    movedAt: z.string().trim().max(40).optional(),
  })
  .passthrough();

const CreateTransferBody = z
  .object({
    itemId: z.coerce.number().int().positive(),
    fromLocationId: z.coerce.number().int().positive(),
    toLocationId: z.coerce.number().int().positive(),
    quantity: z.coerce.number().positive().max(1_000_000),
    notes: z.string().trim().max(1000).optional(),
  })
  .passthrough();

const ListMovesQuery = z
  .object({
    itemId: z.coerce.number().int().positive().optional(),
    locationId: z.coerce.number().int().positive().optional(),
    kind: z.string().trim().max(30).optional(),
    from: z.string().trim().max(40).optional(),
    to: z.string().trim().max(40).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  })
  .passthrough();

const StockQuery = z
  .object({
    locationId: z.coerce.number().int().positive().optional(),
    // An item's own page asks for its balances across stores; filtered here so
    // the answer is that item's rows and not a page of the whole store.
    itemId: z.coerce.number().int().positive().optional(),
    search: z.string().trim().max(120).optional(),
    belowMin: z.enum(["true", "false"]).optional(),
  })
  .passthrough();

// ─── Ledger ───────────────────────────────────────────────────────────────

router.get(
  "/moves",
  requirePermission("inventory", "view"),
  validate({ query: ListMovesQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const query = req.query as z.infer<typeof ListMovesQuery>;

      const filters: SQL[] = [];
      if (query.itemId) filters.push(eq(stockMovesTable.itemId, query.itemId));
      if (query.locationId) {
        filters.push(eq(stockMovesTable.locationId, query.locationId));
      }
      if (query.kind) filters.push(eq(stockMovesTable.kind, query.kind));
      if (query.from) {
        filters.push(gte(stockMovesTable.movedAt, new Date(query.from)));
      }
      if (query.to) {
        filters.push(lte(stockMovesTable.movedAt, new Date(query.to)));
      }

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            id: stockMovesTable.id,
            moveNumber: stockMovesTable.moveNumber,
            itemId: stockMovesTable.itemId,
            itemCode: storeItemsTable.code,
            itemName: storeItemsTable.name,
            itemNameAr: storeItemsTable.nameAr,
            unit: storeItemsTable.unit,
            locationId: stockMovesTable.locationId,
            locationName: storeLocationsTable.name,
            locationNameAr: storeLocationsTable.nameAr,
            kind: stockMovesTable.kind,
            quantity: stockMovesTable.quantity,
            unitCost: stockMovesTable.unitCost,
            value: stockMovesTable.value,
            balanceAfter: stockMovesTable.balanceAfter,
            referenceType: stockMovesTable.referenceType,
            referenceId: stockMovesTable.referenceId,
            referenceNumber: stockMovesTable.referenceNumber,
            department: stockMovesTable.department,
            notes: stockMovesTable.notes,
            movedAt: stockMovesTable.movedAt,
            createdByName: stockMovesTable.createdByName,
            entryNo: glEntriesTable.entryNo,
          })
          .from(stockMovesTable)
          .leftJoin(
            glEntriesTable,
            eq(glEntriesTable.id, stockMovesTable.glEntryId),
          )
          .innerJoin(
            storeItemsTable,
            eq(storeItemsTable.id, stockMovesTable.itemId),
          )
          .innerJoin(
            storeLocationsTable,
            eq(storeLocationsTable.id, stockMovesTable.locationId),
          )
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(desc(stockMovesTable.movedAt), desc(stockMovesTable.id))
          .limit(query.limit ?? 200),
      );

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Export the ledger ─────────────────────────────────────────────────────
// The movement log is what an auditor asks for, so it exports with the same
// filters the screen offers. Export only: a movement carries value and can
// never be imported.

const MOVE_KIND_TO_AR: Record<string, string> = {
  receipt: "استلام",
  issue: "صرف",
  transfer_in: "تحويل وارد",
  transfer_out: "تحويل صادر",
  adjustment: "تسوية",
  return: "مرتجع",
};

type MoveExportRow = {
  moveNumber: string | null;
  itemCode: string;
  itemName: string;
  unit: string;
  locationName: string;
  kind: string;
  quantity: string;
  unitCost: string;
  value: string;
  balanceAfter: string;
  reference: string;
  department: string;
  createdByName: string;
  movedAt: string;
  notes: string;
};

const MOVE_EXPORT_COLUMNS: CsvColumn<MoveExportRow>[] = [
  {
    key: "moveNumber",
    headerAr: "رقم الحركة",
    headerEn: "Move no.",
    value: (r) => r.moveNumber,
  },
  {
    key: "movedAt",
    headerAr: "التاريخ",
    headerEn: "Date",
    value: (r) => r.movedAt,
  },
  {
    key: "itemCode",
    headerAr: "كود الصنف",
    headerEn: "Item code",
    value: (r) => r.itemCode,
  },
  {
    key: "itemName",
    headerAr: "الصنف",
    headerEn: "Item",
    value: (r) => r.itemName,
  },
  {
    key: "kind",
    headerAr: "نوع الحركة",
    headerEn: "Move type",
    value: (r) => r.kind,
  },
  {
    key: "locationName",
    headerAr: "المخزن",
    headerEn: "Store",
    value: (r) => r.locationName,
  },
  {
    key: "quantity",
    headerAr: "الكمية",
    headerEn: "Quantity",
    value: (r) => r.quantity,
  },
  { key: "unit", headerAr: "الوحدة", headerEn: "Unit", value: (r) => r.unit },
  {
    key: "unitCost",
    headerAr: "سعر الوحدة",
    headerEn: "Unit cost",
    value: (r) => r.unitCost,
  },
  {
    key: "value",
    headerAr: "القيمة",
    headerEn: "Value",
    value: (r) => r.value,
  },
  {
    key: "balanceAfter",
    headerAr: "الرصيد بعد الحركة",
    headerEn: "Balance after",
    value: (r) => r.balanceAfter,
  },
  {
    key: "reference",
    headerAr: "المرجع",
    headerEn: "Reference",
    value: (r) => r.reference,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "createdByName",
    headerAr: "بواسطة",
    headerEn: "By",
    value: (r) => r.createdByName,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

router.get(
  "/moves/export.csv",
  requirePermission("inventory", "export"),
  validate({ query: ListMovesQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const query = req.query as z.infer<typeof ListMovesQuery>;

      const filters: SQL[] = [];
      if (query.itemId) filters.push(eq(stockMovesTable.itemId, query.itemId));
      if (query.locationId) {
        filters.push(eq(stockMovesTable.locationId, query.locationId));
      }
      if (query.kind) filters.push(eq(stockMovesTable.kind, query.kind));
      if (query.from) {
        filters.push(gte(stockMovesTable.movedAt, new Date(query.from)));
      }
      if (query.to) {
        filters.push(lte(stockMovesTable.movedAt, new Date(query.to)));
      }

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            moveNumber: stockMovesTable.moveNumber,
            itemCode: storeItemsTable.code,
            itemName: storeItemsTable.name,
            itemNameAr: storeItemsTable.nameAr,
            unit: storeItemsTable.unit,
            locationName: storeLocationsTable.name,
            locationNameAr: storeLocationsTable.nameAr,
            kind: stockMovesTable.kind,
            quantity: stockMovesTable.quantity,
            unitCost: stockMovesTable.unitCost,
            value: stockMovesTable.value,
            balanceAfter: stockMovesTable.balanceAfter,
            referenceNumber: stockMovesTable.referenceNumber,
            referenceType: stockMovesTable.referenceType,
            referenceId: stockMovesTable.referenceId,
            department: stockMovesTable.department,
            notes: stockMovesTable.notes,
            movedAt: stockMovesTable.movedAt,
            createdByName: stockMovesTable.createdByName,
          })
          .from(stockMovesTable)
          .innerJoin(
            storeItemsTable,
            eq(storeItemsTable.id, stockMovesTable.itemId),
          )
          .innerJoin(
            storeLocationsTable,
            eq(storeLocationsTable.id, stockMovesTable.locationId),
          )
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(desc(stockMovesTable.movedAt), desc(stockMovesTable.id))
          // A guard against an unbounded file, not a page size: the export is
          // meant to be the whole filtered ledger.
          .limit(20000),
      );

      const body = toCsv<MoveExportRow>(
        rows.map((r) => ({
          moveNumber: r.moveNumber,
          itemCode: r.itemCode,
          // The sheet is Arabic: an item that carries an Arabic name is named
          // that way here too, the same as the items list shows it.
          itemName: r.itemNameAr || r.itemName,
          unit: r.unit,
          locationName: r.locationNameAr || r.locationName,
          kind: MOVE_KIND_TO_AR[r.kind] ?? r.kind,
          quantity: String(Number(r.quantity)),
          unitCost: String(Number(r.unitCost)),
          value: String(Number(r.value)),
          balanceAfter: String(Number(r.balanceAfter)),
          reference:
            r.referenceNumber ||
            (r.referenceType
              ? `${r.referenceType}${r.referenceId ? ` #${r.referenceId}` : ""}`
              : ""),
          department: r.department ?? "",
          createdByName: r.createdByName ?? "",
          movedAt: r.movedAt
            ? new Date(r.movedAt).toISOString().slice(0, 19).replace("T", " ")
            : "",
          notes: r.notes ?? "",
        })),
        MOVE_EXPORT_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`stock-ledger-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/moves",
  requireAnyPermission(
    ["inventory", "receive"],
    ["inventory", "issue"],
    ["inventory", "adjust"],
  ),
  validate({ body: CreateMoveBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as z.infer<typeof CreateMoveBody>;
      const actor = actorOf(req);
      const kind = body.kind as MoveKind;
      const button =
        kind === "issue"
          ? "issue"
          : kind === "adjustment"
            ? "adjust"
            : "receive";
      if (!mayHere(req, "inventory", button))
        return denyPermission(res, "inventory", button);

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [item] = await tenantDb
          .select()
          .from(storeItemsTable)
          .where(eq(storeItemsTable.id, body.itemId));
        const [location] = await tenantDb
          .select()
          .from(storeLocationsTable)
          .where(eq(storeLocationsTable.id, body.locationId));
        if (!item || !location) {
          return { ok: false as const, error: "not_found" as const };
        }

        // Out-going kinds take the sign from the kind, so the screen can just
        // ask "how many" and never think about minus signs.
        const magnitude = Math.abs(num(body.quantity));
        const signed =
          kind === "issue"
            ? -magnitude
            : kind === "adjustment"
              ? num(body.quantity)
              : magnitude;

        return postStockMove(tenantDb, {
          itemId: body.itemId,
          locationId: body.locationId,
          kind,
          quantity: signed,
          unitCost: body.unitCost,
          referenceType: "manual",
          department: body.department ?? "",
          costCenterId: body.costCenterId ?? item.costCenterId ?? null,
          notes: body.notes ?? "",
          actor,
        });
      });

      if (!result.ok) {
        const [status, message, messageAr] =
          MOVE_ERROR_MESSAGES[result.error] ?? MOVE_ERROR_MESSAGES.not_found;
        res.status(status).json({ success: false, message, messageAr });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Stock ${kind} ${result.move.moveNumber ?? ""}`.trim(),
        module: "inventory",
        entityType: "stock_move",
        entityId: result.move.id,
        ...postingRefusalFields(result.ledger),
      });

      res
        .status(201)
        .json({ success: true, data: result.move, ledger: result.ledger });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/transfers",
  requirePermission("inventory", "transfer"),
  validate({ body: CreateTransferBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as z.infer<typeof CreateTransferBody>;
      const actor = actorOf(req);

      if (body.fromLocationId === body.toLocationId) {
        res.status(400).json({
          success: false,
          message: "المخزن المصدر والمخزن الوجهة يجب أن يكونا مختلفين",
          messageEn: "Source and destination store must be different",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [item] = await tenantDb
          .select()
          .from(storeItemsTable)
          .where(eq(storeItemsTable.id, body.itemId));
        const locations = await tenantDb
          .select()
          .from(storeLocationsTable)
          .where(
            or(
              eq(storeLocationsTable.id, body.fromLocationId),
              eq(storeLocationsTable.id, body.toLocationId),
            ),
          );
        if (!item || locations.length < 2) {
          return { ok: false as const, error: "not_found" as const };
        }

        const out = await postStockMove(tenantDb, {
          itemId: body.itemId,
          locationId: body.fromLocationId,
          kind: "transfer_out",
          quantity: -Math.abs(num(body.quantity)),
          referenceType: "manual",
          notes: body.notes ?? "",
          actor,
        });
        if (!out.ok) return { ok: false as const, error: out.error };

        const into = await postStockMove(tenantDb, {
          itemId: body.itemId,
          locationId: body.toLocationId,
          kind: "transfer_in",
          quantity: Math.abs(num(body.quantity)),
          transferValue: num(out.move.value),
          referenceType: "manual",
          notes: body.notes ?? "",
          actor,
        });
        if (!into.ok) return { ok: false as const, error: into.error };

        return { ok: true as const, out: out.move, into: into.move };
      });

      if (!result.ok) {
        const [status, message, messageAr] =
          MOVE_ERROR_MESSAGES[result.error] ?? MOVE_ERROR_MESSAGES.not_found;
        res.status(status).json({ success: false, message, messageAr });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Stock transfer ${result.out.moveNumber ?? ""}`.trim(),
        module: "inventory",
        entityType: "stock_move",
        entityId: result.out.id,
      });

      res
        .status(201)
        .json({ success: true, data: { out: result.out, in: result.into } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Balances ─────────────────────────────────────────────────────────────

router.get(
  "/stock",
  requirePermission("inventory", "view"),
  validate({ query: StockQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const query = req.query as z.infer<typeof StockQuery>;

      const filters: SQL[] = [];
      if (query.locationId) {
        filters.push(eq(stockMovesTable.locationId, query.locationId));
      }
      if (query.itemId) {
        filters.push(eq(stockMovesTable.itemId, query.itemId));
      }

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const balances = await tenantDb
          .select({
            itemId: stockMovesTable.itemId,
            locationId: stockMovesTable.locationId,
            onHand:
              sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
                Number,
              ),
            value: stockValueAggregate,
            lastMoveAt: sql<string>`max(${stockMovesTable.movedAt})`,
          })
          .from(stockMovesTable)
          .where(filters.length ? and(...filters) : undefined)
          .groupBy(stockMovesTable.itemId, stockMovesTable.locationId);

        const items = await tenantDb
          .select({
            id: storeItemsTable.id,
            code: storeItemsTable.code,
            name: storeItemsTable.name,
            nameAr: storeItemsTable.nameAr,
            category: storeItemsTable.category,
            unit: storeItemsTable.unit,
            minLevel: storeItemsTable.minLevel,
            unitCost: storeItemsTable.unitCost,
            status: storeItemsTable.status,
          })
          .from(storeItemsTable);

        const locations = await tenantDb
          .select({
            id: storeLocationsTable.id,
            code: storeLocationsTable.code,
            name: storeLocationsTable.name,
            nameAr: storeLocationsTable.nameAr,
          })
          .from(storeLocationsTable);

        const itemById = new Map(items.map((i) => [i.id, i]));
        const locationById = new Map(locations.map((l) => [l.id, l]));

        return balances
          .map((b) => {
            const item = itemById.get(b.itemId);
            const location = locationById.get(b.locationId);
            const onHand = num(b.onHand);
            const minLevel = num(item?.minLevel);
            return {
              itemId: b.itemId,
              itemCode: item?.code ?? "",
              itemName: item?.name ?? "",
              itemNameAr: item?.nameAr ?? "",
              category: item?.category ?? "",
              unit: item?.unit ?? "",
              status: item?.status ?? "",
              locationId: b.locationId,
              locationName: location?.name ?? "",
              locationNameAr: location?.nameAr ?? "",
              onHand,
              minLevel,
              belowMin: minLevel > 0 && onHand < minLevel,
              value: num(b.value),
              lastMoveAt: b.lastMoveAt,
            };
          })
          .filter((row) => {
            if (query.search) {
              const needle = query.search.toLowerCase();
              const haystack =
                `${row.itemCode} ${row.itemName} ${row.itemNameAr}`.toLowerCase();
              if (!haystack.includes(needle)) return false;
            }
            if (query.belowMin === "true" && !row.belowMin) return false;
            return true;
          })
          .sort((a, b) => a.itemCode.localeCompare(b.itemCode));
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Overview numbers ─────────────────────────────────────────────────────

router.get(
  "/summary",
  requirePermission("inventory", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const summary = await withTenant(propertyId, async (tenantDb) => {
        const [items] = await tenantDb
          .select({
            activeItems:
              sql<number>`count(*) filter (where ${storeItemsTable.status} = 'active')`.mapWith(
                Number,
              ),
            totalItems: count(),
          })
          .from(storeItemsTable);

        const [locations] = await tenantDb
          .select({
            activeLocations:
              sql<number>`count(*) filter (where ${storeLocationsTable.status} = 'active')`.mapWith(
                Number,
              ),
            totalLocations: count(),
          })
          .from(storeLocationsTable);

        const [ledger] = await tenantDb
          .select({
            movesLast30:
              sql<number>`count(*) filter (where ${stockMovesTable.movedAt} >= now() - interval '30 days')`.mapWith(
                Number,
              ),
            issuedLast30Value:
              sql<number>`coalesce(sum(abs(${stockMovesTable.value})) filter (where ${stockMovesTable.kind} = 'issue' and ${stockMovesTable.movedAt} >= now() - interval '30 days'), 0)`.mapWith(
                Number,
              ),
            receiptsLast30Value:
              sql<number>`coalesce(sum(${stockMovesTable.value}) filter (where ${stockMovesTable.kind} = 'receipt' and ${stockMovesTable.movedAt} >= now() - interval '30 days'), 0)`.mapWith(
                Number,
              ),
          })
          .from(stockMovesTable);

        const balances = await tenantDb
          .select({
            itemId: stockMovesTable.itemId,
            onHand:
              sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
                Number,
              ),
            value: stockValueAggregate,
          })
          .from(stockMovesTable)
          .groupBy(stockMovesTable.itemId);

        const items_ = await tenantDb
          .select({
            id: storeItemsTable.id,
            minLevel: storeItemsTable.minLevel,
            status: storeItemsTable.status,
          })
          .from(storeItemsTable);
        const minById = new Map(items_.map((i) => [i.id, num(i.minLevel)]));

        let stockValue = 0;
        let belowMin = 0;
        for (const row of balances) {
          stockValue += num(row.value);
          const min = minById.get(row.itemId) ?? 0;
          if (min > 0 && num(row.onHand) < min) belowMin += 1;
        }

        return {
          items,
          locations,
          ledger,
          stockValue: Math.round(stockValue * 100) / 100,
          itemsBelowMin: belowMin,
          generatedAt: new Date().toISOString(),
        };
      });

      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

/** The kinds the UI offers, so the screen and the server agree. */
router.get(
  "/move-kinds",
  requirePermission("inventory", "view"),
  (_req: Request, res: Response): void => {
    res.json({ success: true, data: MOVE_KINDS });
  },
);

export default router;
