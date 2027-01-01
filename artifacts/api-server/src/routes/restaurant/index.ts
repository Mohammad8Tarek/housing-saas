/**
 * Restaurant & POS module.
 *
 * Mounted at /api/restaurant and property-scoped like the rest of the ERP.
 * The shape the screens follow:
 *   outlet -> menu (categories, items) -> tables -> check -> check lines -> settle
 *
 * A check is the unit of work. Its lines copy the menu item's name and price at
 * the moment they are added, so a bill reprints as it was; its totals are
 * recomputed from those lines on every change and stored, so the printed figure
 * never depends on today's menu. Settling applies the member's tier discount
 * when the check carries a member, then the outlet's service charge and tax,
 * and frees the table.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  restaurantOutletsTable,
  menuCategoriesTable,
  menuItemsTable,
  restaurantTablesTable,
  restaurantChecksTable,
  restaurantCheckItemsTable,
  membersTable,
  memberSubscriptionsTable,
  membershipTiersTable,
} from "@workspace/db";
import { and, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import {
  denyPermission,
  mayHere,
  requireAnyPermission,
  requirePermission,
} from "../../middlewares/permissions.js";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import { actorOf, money } from "../procurement/shared.js";
import {
  closedPeriodRefusal,
  postToLedger,
  reverseSource,
} from "../../lib/ledger.js";
import {
  chargeToRoom,
  openFolios,
  voidRoomCharge,
} from "../../lib/room-charge.js";
import { restaurantCheckPosting } from "../../lib/ledger-postings.js";
import { checkTotals, isEmptyCheck } from "../../lib/restaurant-check.js";
import dataRouter from "./data.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  AddCheckItemBody,
  CheckItemParams,
  CreateDiningTableBody,
  CreateMenuCategoryBody,
  CreateMenuItemBody,
  CreateOutletBody,
  OpenCheckBody,
  RestaurantListQuery,
  RestaurantOutletQuery,
  SettleCheckBody,
  UpdateCheckItemBody,
  UpdateDiningTableBody,
  UpdateMenuItemBody,
  UpdateOutletBody,
} from "../../validation/schemas.js";

/**
 * What to store as the waiter on a check.
 *
 * The dialog leaves this field empty unless someone types a name, and an empty
 * one used to come back as the covers number. A name is a name: blank, or a
 * value that is only digits, means "no name given", and the signed-in user
 * stands in - which is what the screen shows anyway.
 */
function waiterNameFor(value: unknown, actorName?: string | null): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || /^\d+$/.test(text)) return String(actorName ?? "").trim();
  return text;
}

const router: Router = Router();

// Import and export first: /menu/items/export.csv must not fall through to a :id route.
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

/** Why a check could not be changed, in both languages, with its status. */
class CheckRefusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly messageAr: string,
  ) {
    super(message);
  }
}

/** Refusals raised inside the transaction roll it back, then answer plainly. */
function answerRefusal(err: unknown, res: Response): boolean {
  if (!(err instanceof CheckRefusal)) return false;
  res.status(err.status).json({
    success: false,
    message: err.message,
    messageAr: err.messageAr,
  });
  return true;
}

/** The check, held until the transaction ends so two presses take turns. */
async function lockCheck(tenantDb: any, checkId: number, mustBeOpen = true) {
  const [check] = await tenantDb
    .select()
    .from(restaurantChecksTable)
    .where(eq(restaurantChecksTable.id, checkId))
    .for("update");
  if (!check)
    throw new CheckRefusal(404, "check not found", "الفاتورة مش موجودة");
  if (mustBeOpen && check.status !== "open")
    throw new CheckRefusal(
      409,
      "this check is closed; its lines and its bill are fixed",
      "الفاتورة دي اتقفلت، فمينفعش تتعدل",
    );
  return check;
}

/** Recompute a check's totals from its live lines and the outlet's rates. */
async function recalcCheck(tenantDb: any, checkId: number) {
  const [check] = await tenantDb
    .select()
    .from(restaurantChecksTable)
    .where(eq(restaurantChecksTable.id, checkId));
  if (!check) return null;

  const [outlet] = await tenantDb
    .select()
    .from(restaurantOutletsTable)
    .where(eq(restaurantOutletsTable.id, check.outletId));

  const [lines] = await tenantDb
    .select({
      subtotal:
        sql<number>`coalesce(sum(${restaurantCheckItemsTable.lineTotal}) filter (where ${restaurantCheckItemsTable.status} <> 'void'), 0)`.mapWith(
          Number,
        ),
    })
    .from(restaurantCheckItemsTable)
    .where(eq(restaurantCheckItemsTable.checkId, checkId));

  const subtotal = Number(lines?.subtotal ?? 0);

  let discountPercent = 0;
  if (check.memberId) {
    const [memberTier] = await tenantDb
      .select({ discountPercent: membershipTiersTable.discountPercent })
      .from(memberSubscriptionsTable)
      .innerJoin(
        membershipTiersTable,
        eq(membershipTiersTable.id, memberSubscriptionsTable.tierId),
      )
      .where(
        and(
          eq(memberSubscriptionsTable.memberId, check.memberId),
          eq(memberSubscriptionsTable.status, "active"),
        ),
      )
      .orderBy(desc(memberSubscriptionsTable.startDate));
    discountPercent = Number(memberTier?.discountPercent ?? 0);
  }

  const [updated] = await tenantDb
    .update(restaurantChecksTable)
    .set(
      checkTotals({
        subtotal,
        discountPercent,
        serviceChargePercent: Number(outlet?.serviceChargePercent ?? 0),
        taxPercent: Number(outlet?.taxPercent ?? 0),
      }),
    )
    .where(eq(restaurantChecksTable.id, checkId))
    .returning();

  return updated;
}

// ─── Summary ──────────────────────────────────────────────────────────────

router.get(
  "/summary",
  requirePermission("restaurant", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [openChecks] = await tenantDb
          .select({
            open: sql<number>`count(*) filter (where ${restaurantChecksTable.status} = 'open')`.mapWith(
              Number,
            ),
            openValue:
              sql<number>`coalesce(sum(${restaurantChecksTable.total}) filter (where ${restaurantChecksTable.status} = 'open'), 0)`.mapWith(
                Number,
              ),
            settledToday:
              sql<number>`coalesce(sum(${restaurantChecksTable.total}) filter (where ${restaurantChecksTable.status} = 'settled' and ${restaurantChecksTable.settledAt} >= current_date), 0)`.mapWith(
                Number,
              ),
            coversToday:
              sql<number>`coalesce(sum(${restaurantChecksTable.guests}) filter (where ${restaurantChecksTable.settledAt} >= current_date or ${restaurantChecksTable.status} = 'open'), 0)`.mapWith(
                Number,
              ),
          })
          .from(restaurantChecksTable);

        const [tables] = await tenantDb
          .select({
            total: count(),
            free: sql<number>`count(*) filter (where ${restaurantTablesTable.status} = 'free')`.mapWith(
              Number,
            ),
            occupied:
              sql<number>`count(*) filter (where ${restaurantTablesTable.status} = 'occupied')`.mapWith(
                Number,
              ),
          })
          .from(restaurantTablesTable)
          .where(eq(restaurantTablesTable.isActive, true));

        const [outlets] = await tenantDb
          .select({ total: count() })
          .from(restaurantOutletsTable)
          .where(eq(restaurantOutletsTable.isActive, true));

        return { checks: openChecks, tables, outlets };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Outlets ──────────────────────────────────────────────────────────────

router.get(
  "/outlets",
  requirePermission("restaurant", "view"),
  validate({ query: RestaurantListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(restaurantOutletsTable)
          .orderBy(restaurantOutletsTable.nameEn),
      );
      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/outlets",
  requirePermission("restaurant", "manage_menu"),
  validate({ body: CreateOutletBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, unknown>;
      if (!body.code || !body.nameAr || !body.nameEn) {
        res.status(400).json({
          success: false,
          message: "الكود والاسم بالعربية والاسم بالإنجليزية مطلوبة",
          messageEn: "code, nameAr and nameEn are required",
        });
        return;
      }
      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(restaurantOutletsTable)
          .values({
            code: String(body.code),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn),
            kind: String(body.kind ?? "restaurant"),
            revenueCentre: String(body.revenueCentre ?? "fnb"),
            phone: String(body.phone ?? ""),
            openingTime: String(body.openingTime ?? ""),
            closingTime: String(body.closingTime ?? ""),
            serviceChargePercent: String(body.serviceChargePercent ?? "0"),
            taxPercent: String(body.taxPercent ?? "0"),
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
        action: `Created outlet ${created.code}`,
        module: "restaurant",
        entityType: "restaurant_outlet",
        entityId: created.id,
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/outlets/:id",
  requirePermission("restaurant", "manage_menu"),
  validate({ params: IdParams, body: UpdateOutletBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const key of [
        "nameAr",
        "nameEn",
        "kind",
        "revenueCentre",
        "phone",
        "openingTime",
        "closingTime",
        "serviceChargePercent",
        "taxPercent",
      ]) {
        if (body[key] !== undefined) patch[key] = String(body[key]);
      }
      if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(restaurantOutletsTable)
          .set(patch as never)
          .where(eq(restaurantOutletsTable.id, id))
          .returning();
        return row;
      });
      if (!updated) {
        res.status(404).json({
          success: false,
          message: "المنفذ غير موجود",
          messageEn: "outlet not found",
        });
        return;
      }
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Menu ─────────────────────────────────────────────────────────────────

router.get(
  "/menu",
  requirePermission("restaurant", "view"),
  validate({ query: RestaurantOutletQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const outletId = req.query.outletId ? Number(req.query.outletId) : null;

      const data = await withTenant(propertyId, async (tenantDb) => {
        const categories = await tenantDb
          .select()
          .from(menuCategoriesTable)
          .where(
            outletId ? eq(menuCategoriesTable.outletId, outletId) : undefined,
          )
          .orderBy(menuCategoriesTable.sortOrder, menuCategoriesTable.nameEn);

        const items = await tenantDb
          .select()
          .from(menuItemsTable)
          .where(outletId ? eq(menuItemsTable.outletId, outletId) : undefined)
          .orderBy(menuItemsTable.nameEn);

        return { categories, items };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/menu/categories",
  requirePermission("restaurant", "manage_menu"),
  validate({ body: CreateMenuCategoryBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, unknown>;
      if (!body.outletId || !body.nameAr || !body.nameEn) {
        res.status(400).json({
          success: false,
          message: "المنفذ والاسم بالعربية والاسم بالإنجليزية مطلوبة",
          messageEn: "outletId, nameAr and nameEn are required",
        });
        return;
      }
      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(menuCategoriesTable)
          .values({
            outletId: Number(body.outletId),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn),
            sortOrder: Number(body.sortOrder ?? 0),
          })
          .returning();
        return row;
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * One menu item, opened. A price on a menu is only worth reading beside what the
 * item actually sold: this returns the item with its outlet and category, the
 * lines it appears on (each with its check, so the bill can be opened), and the
 * quantity, revenue and margin those lines add up to.
 */
router.get(
  "/menu/items/:id",
  requirePermission("restaurant", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const found = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .select({
            item: menuItemsTable,
            outletNameAr: restaurantOutletsTable.nameAr,
            outletNameEn: restaurantOutletsTable.nameEn,
            categoryNameAr: menuCategoriesTable.nameAr,
            categoryNameEn: menuCategoriesTable.nameEn,
          })
          .from(menuItemsTable)
          .innerJoin(
            restaurantOutletsTable,
            eq(restaurantOutletsTable.id, menuItemsTable.outletId),
          )
          .leftJoin(
            menuCategoriesTable,
            eq(menuCategoriesTable.id, menuItemsTable.categoryId),
          )
          .where(eq(menuItemsTable.id, id))
          .limit(1);
        if (!row) return null;

        // Every line the item appears on, newest first, with the check it was
        // rung on. Void lines are kept and marked: a kitchen voiding a dish is
        // part of the item's history, not something to hide from it.
        const sales = await tenantDb
          .select({
            lineId: restaurantCheckItemsTable.id,
            checkId: restaurantCheckItemsTable.checkId,
            checkNumber: restaurantChecksTable.checkNumber,
            checkStatus: restaurantChecksTable.status,
            serviceKind: restaurantChecksTable.serviceKind,
            roomLabel: restaurantChecksTable.roomLabel,
            openedAt: restaurantChecksTable.openedAt,
            quantity: restaurantCheckItemsTable.quantity,
            unitPrice: restaurantCheckItemsTable.unitPrice,
            lineTotal: restaurantCheckItemsTable.lineTotal,
            lineStatus: restaurantCheckItemsTable.status,
          })
          .from(restaurantCheckItemsTable)
          .innerJoin(
            restaurantChecksTable,
            eq(restaurantChecksTable.id, restaurantCheckItemsTable.checkId),
          )
          .where(eq(restaurantCheckItemsTable.menuItemId, id))
          .orderBy(desc(restaurantChecksTable.openedAt))
          .limit(200);

        return { ...row, sales };
      });

      if (!found) {
        res.status(404).json({
          success: false,
          message: "الصنف غير موجود",
          messageEn: "Menu item not found",
        });
        return;
      }

      // A void line and a voided check both sold nothing: they are shown, but
      // they stay out of the totals so the revenue figure is real money.
      const counted = found.sales.filter(
        (line) => line.lineStatus !== "void" && line.checkStatus !== "void",
      );
      const quantitySold = counted.reduce(
        (sum, line) => sum + Number(line.quantity ?? 0),
        0,
      );
      const revenue = counted.reduce(
        (sum, line) => sum + Number(line.lineTotal ?? 0),
        0,
      );
      const price = Number(found.item.price ?? 0);
      const cost = Number(found.item.cost ?? 0);

      res.json({
        success: true,
        data: {
          item: found.item,
          outlet: {
            nameAr: found.outletNameAr,
            nameEn: found.outletNameEn,
          },
          category:
            found.categoryNameAr || found.categoryNameEn
              ? {
                  nameAr: found.categoryNameAr,
                  nameEn: found.categoryNameEn,
                }
              : null,
          sales: found.sales,
          totals: {
            lines: found.sales.length,
            countedLines: counted.length,
            quantitySold,
            revenue,
            averageLine: counted.length ? revenue / counted.length : 0,
            lastSoldAt: counted.length
              ? String(counted[0].openedAt ?? "")
              : null,
            marginPerUnit: price - cost,
            marginPercent: price > 0 ? ((price - cost) / price) * 100 : 0,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/menu/items",
  requirePermission("restaurant", "manage_menu"),
  validate({ body: CreateMenuItemBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, unknown>;
      if (!body.outletId || !body.code || !body.nameAr || !body.nameEn) {
        res.status(400).json({
          success: false,
          message: "المنفذ والكود والاسم بالعربية والاسم بالإنجليزية مطلوبة",
          messageEn: "outletId, code, nameAr and nameEn are required",
        });
        return;
      }
      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(menuItemsTable)
          .values({
            outletId: Number(body.outletId),
            categoryId: body.categoryId ? Number(body.categoryId) : null,
            code: String(body.code),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn),
            descriptionAr: String(body.descriptionAr ?? ""),
            descriptionEn: String(body.descriptionEn ?? ""),
            price: String(body.price ?? "0"),
            cost: String(body.cost ?? "0"),
            itemKind: String(body.itemKind ?? "food"),
            isAvailable:
              body.isAvailable === undefined ? true : Boolean(body.isAvailable),
          })
          .returning();
        return row;
      });
      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Added menu item ${created.code}`,
        module: "restaurant",
        entityType: "menu_item",
        entityId: created.id,
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/menu/items/:id",
  requirePermission("restaurant", "manage_menu"),
  validate({ params: IdParams, body: UpdateMenuItemBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const key of [
        "nameAr",
        "nameEn",
        "descriptionAr",
        "descriptionEn",
        "price",
        "cost",
        "itemKind",
      ]) {
        if (body[key] !== undefined) patch[key] = String(body[key]);
      }
      if (body.categoryId !== undefined)
        patch.categoryId = body.categoryId ? Number(body.categoryId) : null;
      if (body.isAvailable !== undefined)
        patch.isAvailable = Boolean(body.isAvailable);
      if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(menuItemsTable)
          .set(patch as never)
          .where(eq(menuItemsTable.id, id))
          .returning();
        return row;
      });
      if (!updated) {
        res.status(404).json({
          success: false,
          message: "الصنف غير موجود",
          messageEn: "item not found",
        });
        return;
      }
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Deleting a menu row ──────────────────────────────────────────────────
//
// A menu you can add to but never remove from fills up with typos and dead
// items, and the POS keeps offering them. A row that a past check already
// used stays: deleting it would leave the check pointing at nothing, so the
// answer is "deactivate it instead".

function referencedByCheck(err: unknown): boolean {
  return (err as { code?: string })?.code === "23503";
}

router.delete(
  "/menu/items/:id",
  requirePermission("restaurant", "manage_menu"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      try {
        const deleted = await withTenant(propertyId, async (tenantDb) => {
          const [row] = await tenantDb
            .delete(menuItemsTable)
            .where(eq(menuItemsTable.id, id))
            .returning();
          return row;
        });
        if (!deleted) {
          res.status(404).json({
            success: false,
            message: "الصنف غير موجود",
            messageEn: "item not found",
          });
          return;
        }
      } catch (err) {
        if (referencedByCheck(err)) {
          res.status(409).json({
            success: false,
            message:
              "الصنف مستخدم في فاتورة سابقة، لا يمكن حذفه. اجعله غير متاح بدلًا من ذلك.",
            messageEn:
              "This item is on an existing check, so it cannot be deleted. Mark it unavailable instead.",
          });
          return;
        }
        throw err;
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/menu/categories/:id",
  requirePermission("restaurant", "manage_menu"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const result = await withTenant(propertyId, async (tenantDb) => {
        const used = await tenantDb
          .select({ id: menuItemsTable.id })
          .from(menuItemsTable)
          .where(eq(menuItemsTable.categoryId, id))
          .limit(1);
        if (used.length) return "has-items" as const;
        const [row] = await tenantDb
          .delete(menuCategoriesTable)
          .where(eq(menuCategoriesTable.id, id))
          .returning();
        return row ? ("deleted" as const) : ("missing" as const);
      });
      if (result === "has-items") {
        res.status(409).json({
          success: false,
          message: "التصنيف يحتوي على أصناف، انقلها أو احذفها أولًا",
          messageEn:
            "This category still has items. Move or delete them first.",
        });
        return;
      }
      if (result === "missing") {
        res.status(404).json({
          success: false,
          message: "التصنيف غير موجود",
          messageEn: "category not found",
        });
        return;
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Tables ───────────────────────────────────────────────────────────────

router.get(
  "/tables",
  requirePermission("restaurant", "view"),
  validate({ query: RestaurantOutletQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const outletId = req.query.outletId ? Number(req.query.outletId) : null;
      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(restaurantTablesTable)
          .where(
            outletId ? eq(restaurantTablesTable.outletId, outletId) : undefined,
          )
          .orderBy(restaurantTablesTable.code),
      );
      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/tables",
  requirePermission("restaurant", "manage_menu"),
  validate({ body: CreateDiningTableBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, unknown>;
      if (!body.outletId || !body.code) {
        res.status(400).json({
          success: false,
          message: "المنفذ والكود مطلوبان",
          messageEn: "outletId and code are required",
        });
        return;
      }
      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(restaurantTablesTable)
          .values({
            outletId: Number(body.outletId),
            code: String(body.code),
            seats: Number(body.seats ?? 2),
            status: String(body.status ?? "free"),
          })
          .returning();
        return row;
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Checks ───────────────────────────────────────────────────────────────

router.get(
  "/checks",
  requirePermission("restaurant", "view"),
  validate({ query: RestaurantOutletQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const status = String(req.query.status ?? "open");
      const outletId = req.query.outletId ? Number(req.query.outletId) : null;
      const search = String(req.query.search ?? "").trim();
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
      const offset = (page - 1) * limit;

      const { rows, total } = await withTenant(propertyId, async (tenantDb) => {
        const filters: SQL[] = [];
        if (status !== "all")
          filters.push(eq(restaurantChecksTable.status, status));
        if (outletId)
          filters.push(eq(restaurantChecksTable.outletId, outletId));
        if (search) {
          const like = `%${search}%`;
          filters.push(
            or(
              ilike(restaurantChecksTable.checkNumber, like),
              ilike(restaurantChecksTable.waiterName, like),
              ilike(restaurantChecksTable.roomLabel, like),
            ) as SQL,
          );
        }
        const where = filters.length ? and(...filters) : undefined;

        const items = await tenantDb
          .select({
            id: restaurantChecksTable.id,
            checkNumber: restaurantChecksTable.checkNumber,
            outletId: restaurantChecksTable.outletId,
            outletNameAr: restaurantOutletsTable.nameAr,
            outletNameEn: restaurantOutletsTable.nameEn,
            tableId: restaurantChecksTable.tableId,
            tableCode: restaurantTablesTable.code,
            serviceKind: restaurantChecksTable.serviceKind,
            guests: restaurantChecksTable.guests,
            memberId: restaurantChecksTable.memberId,
            memberNameAr: membersTable.fullNameAr,
            memberNameEn: membersTable.fullNameEn,
            roomLabel: restaurantChecksTable.roomLabel,
            waiterName: restaurantChecksTable.waiterName,
            status: restaurantChecksTable.status,
            subtotal: restaurantChecksTable.subtotal,
            discountAmount: restaurantChecksTable.discountAmount,
            serviceCharge: restaurantChecksTable.serviceCharge,
            taxAmount: restaurantChecksTable.taxAmount,
            total: restaurantChecksTable.total,
            paymentMethod: restaurantChecksTable.paymentMethod,
            openedAt: restaurantChecksTable.openedAt,
            settledAt: restaurantChecksTable.settledAt,
            lines:
              sql<number>`(select count(*) from restaurant_check_items i where i.check_id = ${restaurantChecksTable.id} and i.status <> 'void')`.mapWith(
                Number,
              ),
          })
          .from(restaurantChecksTable)
          .innerJoin(
            restaurantOutletsTable,
            eq(restaurantOutletsTable.id, restaurantChecksTable.outletId),
          )
          .leftJoin(
            restaurantTablesTable,
            eq(restaurantTablesTable.id, restaurantChecksTable.tableId),
          )
          .leftJoin(
            membersTable,
            eq(membersTable.id, restaurantChecksTable.memberId),
          )
          .where(where)
          .orderBy(
            desc(restaurantChecksTable.openedAt),
            desc(restaurantChecksTable.id),
          )
          .limit(limit)
          .offset(offset);
        const [counted] = await tenantDb
          .select({ total: count() })
          .from(restaurantChecksTable)
          .where(where);
        return { rows: items, total: Number(counted?.total ?? 0) };
      });

      res.json({
        success: true,
        data: rows,
        pagination: { total, page, limit },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/checks",
  requirePermission("restaurant", "create"),
  validate({ body: OpenCheckBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const body = req.body as Record<string, unknown>;
      if (!body.outletId) {
        res.status(400).json({
          success: false,
          message: "المنفذ مطلوب",
          messageEn: "outletId is required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [outlet] = await tenantDb
          .select()
          .from(restaurantOutletsTable)
          .where(eq(restaurantOutletsTable.id, Number(body.outletId)));
        if (!outlet || outlet.isActive === false)
          throw new CheckRefusal(
            400,
            "choose an outlet that is open",
            "اختر منفذ شغال",
          );
        if (body.tableId) {
          const [table] = await tenantDb
            .select()
            .from(restaurantTablesTable)
            .where(eq(restaurantTablesTable.id, Number(body.tableId)))
            .for("update");
          if (!table || table.outletId !== outlet.id)
            throw new CheckRefusal(
              400,
              "that table is not in this outlet",
              "الترابيزة دي مش في المنفذ ده",
            );
        }

        const [row] = await tenantDb
          .insert(restaurantChecksTable)
          .values({
            outletId: Number(body.outletId),
            tableId: body.tableId ? Number(body.tableId) : null,
            serviceKind: String(body.serviceKind ?? "dine_in"),
            guests: Number(body.guests ?? 1),
            memberId: body.memberId ? Number(body.memberId) : null,
            residentProfileId: body.residentProfileId
              ? Number(body.residentProfileId)
              : null,
            roomLabel: String(body.roomLabel ?? ""),
            // A blank waiter is the signed-in user, never the covers count. The
            // field arrived holding "2" when it was left empty, so a digits-only
            // value is treated as no name at all rather than stored as one.
            waiterName: waiterNameFor(body.waiterName, actorOf(req).name),
            status: "open",
            notes: String(body.notes ?? ""),
          })
          .returning();

        const number = `CHK-${new Date().getFullYear()}-${String(row.id).padStart(4, "0")}`;
        const [numbered] = await tenantDb
          .update(restaurantChecksTable)
          .set({ checkNumber: number })
          .where(eq(restaurantChecksTable.id, row.id))
          .returning();

        if (body.tableId) {
          await tenantDb
            .update(restaurantTablesTable)
            .set({ status: "occupied" })
            .where(eq(restaurantTablesTable.id, Number(body.tableId)));
        }

        return numbered;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Opened check ${created.checkNumber}`,
        module: "restaurant",
        entityType: "restaurant_check",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      if (answerRefusal(err, res)) return;
      next(err);
    }
  },
);

/** The guest bills a check can be charged to, for the settle dialog. */
router.get(
  "/open-folios",
  requirePermission("restaurant", "settle"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, (tenantDb) =>
        openFolios(tenantDb),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/checks/:id",
  requirePermission("restaurant", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [check] = await tenantDb
          .select()
          .from(restaurantChecksTable)
          .where(eq(restaurantChecksTable.id, id));
        if (!check) return null;

        const [outlet] = await tenantDb
          .select()
          .from(restaurantOutletsTable)
          .where(eq(restaurantOutletsTable.id, check.outletId));

        const items = await tenantDb
          .select()
          .from(restaurantCheckItemsTable)
          .where(eq(restaurantCheckItemsTable.checkId, id))
          .orderBy(restaurantCheckItemsTable.id);

        return { check, outlet, items };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "الشيك غير موجود",
          messageEn: "check not found",
        });
        return;
      }
      res.json({ success: true, data });
    } catch (err) {
      if (answerRefusal(err, res)) return;
      next(err);
    }
  },
);

router.post(
  "/checks/:id/items",
  requirePermission("restaurant", "create"),
  validate({ params: IdParams, body: AddCheckItemBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const checkId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      if (!body.menuItemId) {
        res.status(400).json({
          success: false,
          message: "الصنف مطلوب",
          messageEn: "menuItemId is required",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const check = await lockCheck(tenantDb, checkId);

        const [item] = await tenantDb
          .select()
          .from(menuItemsTable)
          .where(eq(menuItemsTable.id, Number(body.menuItemId)));
        if (!item || item.outletId !== check.outletId)
          throw new CheckRefusal(
            400,
            "that item is not on this outlet's menu",
            "الصنف ده مش في منيو المنفذ ده",
          );
        if (item.isAvailable === false)
          throw new CheckRefusal(
            409,
            "that item is not available now",
            "الصنف ده مش متاح دلوقتي",
          );

        const quantity = Number(body.quantity ?? 1);
        const lineTotal = Number(item.price) * quantity;

        await tenantDb.insert(restaurantCheckItemsTable).values({
          checkId,
          menuItemId: item.id,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          quantity: String(quantity),
          unitPrice: item.price,
          lineTotal: money(lineTotal),
          notes: String(body.notes ?? ""),
          status: "open",
        });

        const updated = await recalcCheck(tenantDb, checkId);
        return { check: updated };
      });

      res.status(201).json({ success: true, data: result.check });
    } catch (err) {
      if (answerRefusal(err, res)) return;
      next(err);
    }
  },
);

router.patch(
  "/checks/:id/items/:itemId",
  requireAnyPermission(["restaurant", "edit"], ["restaurant", "void_item"]),
  validate({ params: CheckItemParams, body: UpdateCheckItemBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const checkId = Number(req.params.id);
      const itemId = Number(req.params.itemId);
      const body = req.body as Record<string, unknown>;
      // Taking a dish off a bill is how money leaves a restaurant quietly, so
      // it is a button of its own; the rest of the line is ordinary editing.
      const needed = [
        body.status === "void" ? ("void_item" as const) : null,
        body.quantity !== undefined ||
        body.notes !== undefined ||
        (body.status && body.status !== "void")
          ? ("edit" as const)
          : null,
      ].find((action) => action && !mayHere(req, "restaurant", action));
      if (needed) return denyPermission(res, "restaurant", needed);

      const updated = await withTenant(propertyId, async (tenantDb) => {
        await lockCheck(tenantDb, checkId);
        const [line] = await tenantDb
          .select()
          .from(restaurantCheckItemsTable)
          .where(
            and(
              eq(restaurantCheckItemsTable.id, itemId),
              eq(restaurantCheckItemsTable.checkId, checkId),
            ),
          );
        if (!line)
          throw new CheckRefusal(
            404,
            "that line is not on this check",
            "السطر ده مش في الفاتورة دي",
          );

        const patch: Record<string, unknown> = {};
        if (body.status) patch.status = String(body.status);
        if (body.quantity !== undefined) {
          patch.quantity = String(body.quantity);
          patch.lineTotal = money(
            Number(line.unitPrice) * Number(body.quantity),
          );
        }
        if (body.notes !== undefined) patch.notes = String(body.notes ?? "");
        if (Object.keys(patch).length > 0) {
          await tenantDb
            .update(restaurantCheckItemsTable)
            .set(patch as never)
            .where(eq(restaurantCheckItemsTable.id, itemId));
        }

        return recalcCheck(tenantDb, checkId);
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      if (answerRefusal(err, res)) return;
      next(err);
    }
  },
);

router.post(
  "/checks/:id/settle",
  requirePermission("restaurant", "settle"),
  validate({ params: IdParams, body: SettleCheckBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const checkId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const method = String(body.paymentMethod ?? "cash");
      if (
        method === "complimentary" &&
        !mayHere(req, "restaurant", "complimentary")
      )
        return denyPermission(res, "restaurant", "complimentary");

      const settled = await withTenant(propertyId, async (tenantDb) => {
        const check = await lockCheck(tenantDb, checkId);

        const recalculated = await recalcCheck(tenantDb, checkId);
        // A check with nothing on it is not a sale: settling it would move a
        // table to cleaning and post nothing, which reads as a lost bill.
        if (!recalculated || isEmptyCheck(recalculated)) {
          throw new CheckRefusal(
            400,
            "this check has no items; add what was consumed before settling it",
            "الفاتورة فاضية؛ ضيف الأصناف الأول وبعدين احسبها",
          );
        }
        if (method === "member_account" && !check.memberId) {
          throw new CheckRefusal(
            400,
            "this check has no member to charge it to",
            "الفاتورة مفيهاش عضو تتحمل على حسابه",
          );
        }
        if (method === "room_charge") {
          const refused = await chargeToRoom(tenantDb, {
            folioId: Number(body.folioId || 0),
            checkId,
            checkNumber: check.checkNumber ?? String(checkId),
            total: recalculated.total,
            actor: actorOf(req).name,
          });
          if (refused)
            throw new CheckRefusal(400, refused.message, refused.messageAr);
        }
        // Money was taken now only when it was cash or a card. A charge to a
        // room or a member is still owed, and a complimentary check is a gift.
        const taken = method === "cash" || method === "card";

        const [row] = await tenantDb
          .update(restaurantChecksTable)
          .set({
            status: "settled",
            paymentMethod: method,
            paidAmount: taken ? recalculated.total : "0.00",
            settledAt: new Date(),
          })
          .where(eq(restaurantChecksTable.id, checkId))
          .returning();

        if (check.tableId) {
          await tenantDb
            .update(restaurantTablesTable)
            .set({ status: "cleaning" })
            .where(eq(restaurantTablesTable.id, check.tableId));
        }

        // A settled check is money the hotel has earned: the accounts it
        // touches are in restaurantCheckPosting.
        const posting = restaurantCheckPosting(row, method);
        const ledger = posting ? await postToLedger(tenantDb, posting) : null;

        return { row, ledger };
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Settled check ${settled.row.checkNumber} by ${method}`,
        module: "restaurant",
        entityType: "restaurant_check",
        entityId: settled.row.id,
        ...postingRefusalFields(settled.ledger),
      });

      res.json({ success: true, data: settled.row, ledger: settled.ledger });
    } catch (err) {
      if (answerRefusal(err, res)) return;
      next(err);
    }
  },
);

router.post(
  "/checks/:id/void",
  requirePermission("restaurant", "void_check"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const checkId = Number(req.params.id);

      const voided = await withTenant(propertyId, async (tenantDb) => {
        const check = await lockCheck(tenantDb, checkId, false);
        if (check.status === "void")
          throw new CheckRefusal(
            409,
            "this check is already void",
            "الفاتورة دي ملغية بالفعل",
          );

        // A settled check is in the books, and on the guest's bill when it was
        // charged to a room. Voiding it takes it out of both or does nothing.
        if (check.status === "settled") {
          const stuck = await voidRoomCharge(
            tenantDb,
            checkId,
            actorOf(req).name,
          );
          if (stuck)
            throw new CheckRefusal(409, stuck.message, stuck.messageAr);
          const reversal = await reverseSource(
            tenantDb,
            { type: "restaurant", id: checkId },
            { by: actorOf(req).name },
          );
          if ("closed" in reversal) {
            const refusal = closedPeriodRefusal(reversal.closed);
            throw new CheckRefusal(409, refusal.message, refusal.messageAr);
          }
        }

        const [row] = await tenantDb
          .update(restaurantChecksTable)
          .set({ status: "void", total: "0", paidAmount: "0" })
          .where(eq(restaurantChecksTable.id, checkId))
          .returning();

        // The table was freed when the check was settled, and someone else may
        // be sitting at it by now.
        if (check.tableId && check.status === "open") {
          await tenantDb
            .update(restaurantTablesTable)
            .set({ status: "free" })
            .where(eq(restaurantTablesTable.id, check.tableId));
        }

        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Voided check ${voided.checkNumber}`,
        module: "restaurant",
        entityType: "restaurant_check",
        entityId: voided.id,
      });

      res.json({ success: true, data: voided });
    } catch (err) {
      if (answerRefusal(err, res)) return;
      next(err);
    }
  },
);

router.patch(
  "/tables/:id",
  requirePermission("restaurant", "edit"),
  validate({ params: IdParams, body: UpdateDiningTableBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (body.status !== undefined) patch.status = String(body.status);
      if (body.seats !== undefined) patch.seats = Number(body.seats);

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .update(restaurantTablesTable)
          .set(patch as never)
          .where(eq(restaurantTablesTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "الطاولة غير موجودة",
          messageEn: "table not found",
        });
        return;
      }
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
