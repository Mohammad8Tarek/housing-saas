import { recordTicketEvents } from "../lib/maintenance-tickets.js";
import { Router } from "express";
import {
  db,
  withTenant,
  roomsTable,
  buildingsTable,
  floorsTable,
  propertiesTable,
  maintenanceTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import QRCode from "qrcode";
import { broadcastToProperty } from "../lib/websocket.js";
import { logActivity } from "../lib/activity-logger.js";
import { validate } from "../middlewares/validate.js";
import { CommonListQuery } from "../validation/schemas.js";
import { logger } from "../lib/logger.js";
import {
  checkRoomLink,
  signRoomToken,
  legacyRoomLinksAllowed,
} from "../lib/room-token.js";
import {
  publicRoomInfoRateLimit,
  publicRoomRequestIpRateLimit,
  publicRoomRequestRoomRateLimit,
} from "../middlewares/rate-limit.js";
import { requireAnyPermission } from "../middlewares/permissions.js";
import { assertPropertyAccess } from "../lib/request-utils.js";
import { zodErrorFields } from "../utils/error-response.js";

// One answer for "bad link", "unknown property" and "unknown room", so the
// public endpoints cannot be used to find which ids exist.
const INVALID_LINK = "رابط الغرفة غير صالح / This room link is not valid";

function denyInvalidLink(res: any): void {
  res.status(404).json({ success: false, message: INVALID_LINK });
}

const ROOM_QR_PERMISSION = requireAnyPermission(
  ["housing", "view"],
  ["accommodation", "view"],
  ["housekeeping", "view"],
);

const router: Router = Router();

// ─── 1. Get Room Info (Public) ──────────────────────────────────
router.get(
  "/public/room-info",
  publicRoomInfoRateLimit,
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number(req.query.propertyId || req.query.p);
      const roomId = Number(req.query.roomId || req.query.r);

      if (!propertyId || isNaN(propertyId) || !roomId || isNaN(roomId)) {
        res.status(400).json({
          success: false,
          message: "معرّف الفندق والغرفة مطلوبان",
          messageEn: "propertyId and roomId are required",
        });
        return;
      }

      const link = checkRoomLink(propertyId, roomId, req.query.t);
      if (link === "denied") {
        denyInvalidLink(res);
        return;
      }
      if (link === "legacy") {
        logger.info(
          { propertyId, roomId },
          "[Room Service Public] unsigned legacy room link used (room-info)",
        );
      }

      // 1. Fetch Property Info from public
      const [property] = await db
        .select({
          name: propertiesTable.name,
          displayName: propertiesTable.displayName,
          logo: propertiesTable.logo,
          primaryColor: propertiesTable.primaryColor,
        })
        .from(propertiesTable)
        .where(eq(propertiesTable.id, propertyId))
        .limit(1);

      if (!property) {
        denyInvalidLink(res);
        return;
      }

      // 2. Fetch Room, Building, and Floor from tenant DB
      const roomData = await withTenant(propertyId, async (tenantDb) => {
        const [room] = await tenantDb
          .select()
          .from(roomsTable)
          .where(eq(roomsTable.id, roomId))
          .limit(1);

        if (!room) return null;

        const [building, floor] = await Promise.all([
          tenantDb
            .select({ id: buildingsTable.id, name: buildingsTable.name })
            .from(buildingsTable)
            .where(eq(buildingsTable.id, room.buildingId))
            .limit(1)
            .then((r) => r[0] ?? null),
          tenantDb
            .select({
              id: floorsTable.id,
              floorNumber: floorsTable.floorNumber,
            })
            .from(floorsTable)
            .where(eq(floorsTable.id, room.floorId))
            .limit(1)
            .then((r) => r[0] ?? null),
        ]);

        // Only what the request page shows. No occupancy, status or ids.
        return {
          roomNumber: room.roomNumber,
          buildingName: building?.name || `Building #${room.buildingId}`,
          floorNumber: floor?.floorNumber ?? 0,
        };
      });

      if (!roomData) {
        denyInvalidLink(res);
        return;
      }

      res.json({
        success: true,
        property: {
          name: property.name,
          displayName: property.displayName || property.name,
          logo: property.logo,
          primaryColor: property.primaryColor || "#0F2A44",
        },
        room: roomData,
      });
    } catch (err: any) {
      logger.error({ err }, "[Room Service Public] Error fetching room info");
      res.status(500).json({
        success: false,
        message: "Failed to load room details",
        messageAr: "تعذّر تحميل تفاصيل الغرفة",
      });
    }
  },
);

// ─── 2. Submit Service Request (Maintenance or Housekeeping) ──
const RoomRequestSchema = z.object({
  propertyId: z.coerce.number().int().positive(),
  roomId: z.coerce.number().int().positive(),
  token: z.string().max(64).optional(),
  category: z.enum(["maintenance", "housekeeping"]).default("maintenance"),
  problemType: z.string().min(1, "نوع الخدمة أو العطل مطلوب").max(200),
  description: z
    .string()
    .min(3, "يرجى كتابة تفاصيل الطلب (3 أحرف على الأقل)")
    .max(2000),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  reporterName: z.string().max(100).optional().default(""),
  reporterPhone: z.string().max(30).optional().default(""),
  photoUrl: z.string().max(5_000_000).optional().nullable(),
  preferredTime: z.string().max(100).optional().nullable(),
});

router.post(
  "/public/room-request",
  publicRoomRequestIpRateLimit,
  publicRoomRequestRoomRateLimit,
  async (req, res): Promise<void> => {
    try {
      const parsed = RoomRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          ...zodErrorFields(parsed.error, req, "message"),
        });
        return;
      }

      const link = checkRoomLink(
        parsed.data.propertyId,
        parsed.data.roomId,
        parsed.data.token,
      );
      if (link === "denied") {
        denyInvalidLink(res);
        return;
      }
      if (link === "legacy") {
        logger.info(
          { propertyId: parsed.data.propertyId, roomId: parsed.data.roomId },
          "[Room Service Public] unsigned legacy room link used (room-request)",
        );
      }

      const {
        propertyId,
        roomId,
        category,
        problemType,
        description,
        priority,
        reporterName,
        reporterPhone,
        photoUrl,
        preferredTime,
      } = parsed.data;

      const result = await withTenant(propertyId, async (tenantDb) => {
        // Verify room exists
        const [room] = await tenantDb
          .select({ id: roomsTable.id, roomNumber: roomsTable.roomNumber })
          .from(roomsTable)
          .where(eq(roomsTable.id, roomId))
          .limit(1);

        if (!room) {
          return { error: INVALID_LINK, notFound: true };
        }

        const reporterLabel = reporterName
          ? `${reporterName}${reporterPhone ? ` (${reporterPhone})` : ""} - [مسح QR الباب]`
          : `نزيل الغرفة ${room.roomNumber} - [مسح QR الباب]`;

        const extraNotes = [
          "[طلب فوري عبر مسح QR كود الغرفة]",
          reporterPhone ? `هاتف المتصل: ${reporterPhone}` : "",
          preferredTime ? `الوقت المفضل: ${preferredTime}` : "",
        ]
          .filter(Boolean)
          .join(" | ");

        const [newTicket] = await tenantDb
          .insert(maintenanceTable)
          .values({
            roomId: room.id,
            category,
            problemType,
            description: description.trim(),
            priority,
            status: "open",
            reportedBy: reporterLabel,
            photoUrl: photoUrl || null,
            notes: extraNotes,
            source: "qr",
          } as any)
          .returning();

        await recordTicketEvents(
          tenantDb,
          newTicket.id,
          { name: reporterLabel },
          [{ type: "created", toValue: "open" }],
        );

        return { ticket: newTicket, roomNumber: room.roomNumber };
      });

      if (result.error) {
        denyInvalidLink(res);
        return;
      }

      const ticket = result.ticket as any;

      // Broadcast real-time WebSocket notifications to the admin dashboard
      broadcastToProperty(propertyId, {
        module: category === "housekeeping" ? "housekeeping" : "maintenance",
        action: "created",
        entityId: ticket.id,
        data: {
          source: "room_qr_scan",
          roomNumber: result.roomNumber,
          category,
          problemType,
          priority,
        },
      });
      broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });

      // Activity Log
      await logActivity({
        req,
        propertyId,
        username: reporterName
          ? `${reporterName} (QR Scan)`
          : `غرفة ${result.roomNumber} (QR Scan)`,
        userRole: "resident",
        action: `طلب ${category === "housekeeping" ? "نظافة" : "صيانة"} عبر QR الغرفة ${result.roomNumber} (${problemType})`,
        actionType: "CREATE",
        module: category === "housekeeping" ? "housekeeping" : "maintenance",
        entityType: "maintenance",
        entityId: ticket.id,
        details: `الغرفة: ${result.roomNumber} | الطلب: ${description} | الأولوية: ${priority} | المتصل: ${reporterName || "غير محدد"} - ${reporterPhone || "بدون هاتف"}`,
      });

      res.status(201).json({
        success: true,
        message:
          category === "housekeeping"
            ? "تم إرسال طلب النظافة بنجاح وسيتوجه فريق الهاوس كيبنج للغرفة"
            : "تم تسجيل بلاغ الصيانة بنجاح وسيتم إرسال الفني المختص",
        ticketId: ticket.id,
        roomNumber: result.roomNumber,
        category,
        reportedAt: ticket.reportedAt,
      });
    } catch (err: any) {
      logger.error({ err }, "[Room Service Public] Error submitting request");
      res.status(500).json({
        success: false,
        message: "Failed to submit service request",
        messageAr: "تعذّر إرسال طلب الخدمة",
      });
    }
  },
);

// ─── 3. Generate QR Code Image / Data URL (staff only) ──────────
// Issues signed room links, so it needs a logged-in user with access to the
// property. The target URL is always built here; a caller-supplied targetUrl is
// ignored (it would turn this into a QR generator for any link).
router.get(
  "/public/room-qr",
  ROOM_QR_PERMISSION,
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number(req.query.propertyId || req.query.p);
      const roomId = Number(req.query.roomId || req.query.r);
      const format = String(req.query.format || "dataurl"); // 'dataurl' or 'png' or 'svg'

      if (!propertyId || !roomId) {
        res.status(400).json({
          error: "معرّف الفندق والغرفة مطلوبان",
          errorEn: "propertyId and roomId are required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const host = req.get("host") || "localhost:5000";
      const protocol =
        req.protocol === "https" || req.get("x-forwarded-proto") === "https"
          ? "https"
          : "http";
      const token = signRoomToken(propertyId, roomId);
      const targetUrl = `${protocol}://${host}/room-service?p=${propertyId}&r=${roomId}&t=${token}`;

      if (format === "svg") {
        const svgString = await QRCode.toString(targetUrl, {
          type: "svg",
          margin: 1,
          color: {
            dark: "#0F2A44",
            light: "#FFFFFF",
          },
        });
        res.setHeader("Content-Type", "image/svg+xml");
        res.send(svgString);
        return;
      }

      if (format === "png") {
        const buffer = await QRCode.toBuffer(targetUrl, {
          width: 600,
          margin: 2,
          color: {
            dark: "#0F2A44",
            light: "#FFFFFF",
          },
        });
        res.setHeader("Content-Type", "image/png");
        res.send(buffer);
        return;
      }

      // Default: Return JSON with data URL
      const qrDataUrl = await QRCode.toDataURL(targetUrl, {
        width: 500,
        margin: 1,
        color: {
          dark: "#0F2A44",
          light: "#FFFFFF",
        },
      });

      res.json({
        success: true,
        targetUrl,
        qrDataUrl,
      });
    } catch (err: any) {
      logger.error({ err }, "[Room QR Generator] Error");
      res.status(500).json({
        error: "Failed to generate QR code",
        errorAr: "تعذّر إنشاء رمز QR",
      });
    }
  },
);

// ─── 4. Signed tokens for many rooms (staff only) ──────────────
// The admin app builds the QR image in the browser, so it asks here for the
// token to put in each link. Not under /public, so the auth gate applies.
const RoomTokensBody = z.object({
  propertyId: z.coerce.number().int().positive(),
  roomIds: z.array(z.coerce.number().int().positive()).min(1).max(2000),
});

router.post(
  "/room-qr/tokens",
  ROOM_QR_PERMISSION,
  async (req, res): Promise<void> => {
    const parsed = RoomTokensBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "معرّف الفندق وقائمة الغرف مطلوبة",
        errorEn: "propertyId and roomIds are required",
      });
      return;
    }
    const { propertyId, roomIds } = parsed.data;
    if (!assertPropertyAccess(req, res, propertyId)) return;

    const tokens: Record<string, string> = {};
    for (const id of new Set(roomIds)) {
      tokens[String(id)] = signRoomToken(propertyId, id);
    }
    res.json({
      propertyId,
      tokens,
      legacyLinksAllowed: legacyRoomLinksAllowed(),
    });
  },
);

export default router;
