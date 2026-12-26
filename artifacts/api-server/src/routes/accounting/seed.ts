/**
 * Accounting · the starter chart.
 *
 * A property that opens the ledger for the first time has no accounts, so the
 * entry screen has nothing to post to and the module looks broken on day one.
 * This loads the chart a hotel actually starts from - the accounts an Egyptian
 * hotel's auditor asks for first - and refuses to touch a chart that already has
 * anything in it, so it can never overwrite real books.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, glAccountsTable } from "@workspace/db";
import { count } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import {
  STARTER_CHART,
  normalBalanceOf,
  parentCodeOf,
} from "../../lib/starter-chart.js";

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

router.post(
  "/accounts/seed",
  requirePermission("accounting", "manage_accounts"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [existing] = await tenantDb
          .select({ total: count() })
          .from(glAccountsTable);
        if ((existing?.total ?? 0) > 0)
          return { alreadyHas: existing?.total ?? 0 };

        const parents = new Map<string, number>();
        let created = 0;
        for (const account of STARTER_CHART) {
          const parentCode = parentCodeOf(account);
          const parentId =
            parentCode === null ? null : (parents.get(parentCode) ?? null);
          const [row] = await tenantDb
            .insert(glAccountsTable)
            .values({
              code: account.code,
              nameAr: account.nameAr,
              nameEn: account.nameEn,
              accountType: account.accountType,
              parentId,
              isPostable: account.isPostable,
              normalBalance: normalBalanceOf(account.accountType),
            })
            .returning({ id: glAccountsTable.id });
          if (!account.isPostable) parents.set(account.code, row.id);
          created++;
        }
        return { created };
      });

      if ("alreadyHas" in result) {
        res.status(409).json({
          success: false,
          message: `this chart already has ${result.alreadyHas} accounts; the starter chart is only for an empty ledger`,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Loaded the standard chart of accounts (${result.created} accounts)`,
        module: "accounting",
        entityType: "gl_account",
        entityId: undefined,
      });

      res
        .status(201)
        .json({ success: true, data: { created: result.created } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
