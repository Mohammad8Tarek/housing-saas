import { Router } from "express";
import { z } from "zod";
import { requireAuth, requirePermission } from "../middlewares/permissions.js";
import { logActivity } from "../lib/activity-logger.js";
import { broadcastToProperty } from "../lib/websocket.js";
import {
  addPortalCategory,
  getActivityStatuses,
  getPortalCategories,
} from "../lib/portal-catalog.js";
import { getTenantId } from "../lib/request-utils.js";
import { validate } from "../middlewares/validate.js";
import { CommonListQuery } from "../validation/schemas.js";

const router: Router = Router();

router.use(requirePermission("portal_content", "view"));

const CategorySchema = z.object({
  name: z.string().min(1),
  nameAr: z.string().min(1),
  color: z
    .string()
    .regex(/^#[0-9A-F]{6}$/i)
    .default("#0F2A44"),
  icon: z.string().default("folder"),
  key: z.string().optional(),
  contentTypes: z
    .array(z.enum(["activities", "evaluations", "documents"]))
    .default(["activities"]),
});

const TagSchema = z.object({
  name: z.string().min(1),
  nameAr: z.string().min(1),
  color: z
    .string()
    .regex(/^#[0-9A-F]{6}$/i)
    .default("#C9A24D"),
  description: z.string().optional(),
});

const DEFAULT_TAGS = [
  { id: 1, name: "Important", nameAr: "مهم", color: "#EF4444" },
  { id: 2, name: "Trending", nameAr: "رائج", color: "#EC4899" },
  { id: 3, name: "Mandatory", nameAr: "إلزامي", color: "#F59E0B" },
  { id: 4, name: "Optional", nameAr: "اختياري", color: "#10B981" },
  { id: 5, name: "Archived", nameAr: "مؤرشف", color: "#9CA3AF" },
];

// GET / — portal categories (optional ?type=activities|evaluations)
router.get(
  "/",
  requireAuth,
  validate({ query: CommonListQuery }),
  async (req, res, next): Promise<any> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      const type = req.query.type as string | undefined;
      const categories = getPortalCategories(propertyId, type);
      res.json(categories);
    } catch (err) {
      next(err);
    }
  },
);

// GET /statuses — activity statuses shared with profile portal
router.get("/statuses", requireAuth, async (req, res, next): Promise<any> => {
  try {
    const propertyId = getTenantId(req);
    if (!propertyId)
      return res.status(400).json({
        success: false,
        message: "معرّف الفندق مطلوب",
        messageEn: "propertyId required",
      });
    res.json(getActivityStatuses());
  } catch (err) {
    next(err);
  }
});

// POST / — create custom category (in-memory until DB table exists)
router.post(
  "/",
  requirePermission("portal_content", "create"),
  async (req, res, next): Promise<any> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      const validated = CategorySchema.parse(req.body);
      const category = addPortalCategory(propertyId, validated);

      await logActivity({
        req,
        propertyId,
        username: (req.session as any)?.username ?? "system",
        userId: (req.session as any)?.userId,
        action: `Created portal category: ${validated.name}`,
        actionType: "CREATE",
        module: "portal_categories",
      });
      await broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "notifications",
        action: "created",
        data: category,
      });

      res.json(category);
    } catch (err) {
      next(err);
    }
  },
);

// GET /tags
router.get("/tags", requireAuth, async (req, res, next): Promise<any> => {
  try {
    const propertyId = getTenantId(req);
    if (!propertyId)
      return res.status(400).json({
        success: false,
        message: "معرّف الفندق مطلوب",
        messageEn: "propertyId required",
      });
    res.json(DEFAULT_TAGS);
  } catch (err) {
    next(err);
  }
});

// POST /tags
router.post(
  "/tags",
  requirePermission("portal_content", "create"),
  async (req, res, next): Promise<any> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      const validated = TagSchema.parse(req.body);
      const tag = {
        id: Date.now(),
        ...validated,
        propertyId,
        createdAt: new Date(),
      };

      await logActivity({
        req,
        propertyId,
        username: (req.session as any)?.username ?? "system",
        userId: (req.session as any)?.userId,
        action: `Created portal tag: ${validated.name}`,
        actionType: "CREATE",
        module: "portal_tags",
      });
      await broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "notifications",
        action: "created",
        data: tag,
      });

      res.json(tag);
    } catch (err) {
      next(err);
    }
  },
);

// GET /search — placeholder
router.get(
  "/search",
  requireAuth,
  validate({ query: CommonListQuery }),
  async (req, res, next): Promise<any> => {
    try {
      const propertyId = getTenantId(req);
      const { q } = req.query;
      if (!propertyId || !q)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق ونص البحث مطلوبان",
          messageEn: "propertyId and query required",
        });
      res.json({ activities: [], evaluations: [], documents: [] });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
