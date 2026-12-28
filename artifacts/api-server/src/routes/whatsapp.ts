import { Router } from "express";
import { pool } from "@workspace/db";
import { getTenantId } from "../lib/request-utils.js";
import { requireAnyPermission } from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import { safeSchemaName } from "../lib/pg-ident.js";
import {
  BroadcastPreviewBody,
  BroadcastSendBody,
  WhatsAppConfigBody,
  WhatsAppLogsQuery,
  WhatsAppTestBody,
  WhatsAppConnectBody,
} from "../validation/schemas.js";
import {
  getWhatsAppSession,
  connectPropertyWhatsApp,
  disconnectPropertyWhatsApp,
  executeSendHumanLike,
  compileWhatsAppTemplate,
  DEFAULT_WELCOME_AR,
  DEFAULT_WELCOME_EN,
  DEFAULT_RESERVATION_AR,
  DEFAULT_RESERVATION_EN,
  sendWhatsAppBroadcast,
  BroadcastRecipient,
  getPendingQueueCount,
  processOutboxQueue,
  getQuotaStatus,
  getOptOutCount,
} from "../lib/whatsapp-engine.js";
import { logDelivery, sendingPausedUntil } from "../lib/whatsapp/send.js";
import { logger } from "../lib/logger.js";

const router = Router();

/**
 * The property this WhatsApp request works on. There is no fallback to a
 * default property: guessing would let a request with no resolvable tenant
 * read or send through another hotel's WhatsApp number.
 */
function requireTenantId(req: any, res: any): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res
      .status(400)
      .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
    return null;
  }
  return propertyId;
}

// GET /api/whatsapp/status - جلب حالة الاتصال الحالية والكود المربع
router.get(
  "/status",
  requireAnyPermission(["whatsapp", "view"], ["settings", "view"]),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const session = await getWhatsAppSession(propertyId);

      // Also check DB for persisted config
      const dbRes = await pool.query(
        `SELECT status, phone_number, qr_code, is_auto_send_enabled, provider, meta_phone_number_id, meta_waba_id, meta_access_token, updated_at
       FROM public.property_whatsapp_configs
       WHERE property_id = $1`,
        [propertyId],
      );
      const dbRow = dbRes.rows[0];
      const provider = dbRow?.provider || "baileys";
      const hasMetaConfig = Boolean(
        dbRow?.meta_phone_number_id && dbRow?.meta_access_token,
      );

      // Only consider DB QR code if it was updated in the last 75 seconds (WhatsApp QR expiry)
      let effectiveQr: string | null = session.qrCode || null;
      if (
        !effectiveQr &&
        dbRow?.status === "pairing" &&
        dbRow?.qr_code &&
        dbRow?.updated_at
      ) {
        const ageMs = Date.now() - new Date(dbRow.updated_at).getTime();
        if (ageMs < 75000) {
          effectiveQr = dbRow.qr_code;
        }
      }

      let effectiveStatus = session.status;
      if (provider === "meta_cloud") {
        effectiveStatus = hasMetaConfig ? "connected" : "disconnected";
      } else {
        if (session.status === "disconnected") {
          if (dbRow?.status === "connected") {
            effectiveStatus = "connected";
          } else if (effectiveQr) {
            effectiveStatus = "pairing";
          } else {
            effectiveStatus = "disconnected";
          }
        }
      }

      const effectivePhone =
        provider === "meta_cloud"
          ? dbRow?.phone_number || (hasMetaConfig ? "Meta Cloud Active" : null)
          : session.phoneNumber || dbRow?.phone_number || null;
      const pendingQueueCount = await getPendingQueueCount(propertyId);
      const quota = await getQuotaStatus(propertyId).catch(() => null);
      const pausedUntil = sendingPausedUntil.get(propertyId) ?? 0;

      res.json({
        success: true,
        provider,
        // Anti-ban state (QR connection)
        banned: dbRow?.status === "banned",
        quota,
        optOutCount: await getOptOutCount(propertyId),
        sendingPausedUntil:
          pausedUntil > Date.now() ? new Date(pausedUntil).toISOString() : null,
        status: effectiveStatus,
        phoneNumber: effectivePhone,
        qrCode: provider === "meta_cloud" ? null : effectiveQr,
        pairingCode:
          provider === "meta_cloud" ? null : session.pairingCode || null,
        isAutoSendEnabled: dbRow ? dbRow.is_auto_send_enabled : true,
        metaPhoneNumberId: dbRow?.meta_phone_number_id || "",
        metaWabaId: dbRow?.meta_waba_id || "",
        hasMetaToken: Boolean(dbRow?.meta_access_token),
        pendingQueueCount,
        updatedAt: dbRow?.updated_at || null,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/queue/process - معالجة فورية لطابور الرسائل المعلقة
router.post(
  "/queue/process",
  requireAnyPermission(["whatsapp", "edit"], ["settings", "edit"]),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const result = await processOutboxQueue(propertyId);
      res.json({
        success: true,
        ...result,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/queue/cancel - إلغاء الرسائل المعلّقة في الطابور حتى لا
// تُرسَل عند عودة الاتصال. Optionally by ids; otherwise all PENDING for the property.
router.post(
  "/queue/cancel",
  requireAnyPermission(["whatsapp", "edit"], ["settings", "edit"]),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const rawIds = (req.body as any)?.ids;
      const ids = Array.isArray(rawIds)
        ? rawIds.map((x: any) => Number(x)).filter((n: number) => n > 0)
        : null;

      // RETURNING so the delivery log can be closed with it. Cancelling only the
      // queue row left the log saying "queued" forever, which reads as a message
      // still waiting to go out when it never will.
      const result =
        ids && ids.length
          ? await pool.query(
              `UPDATE public.whatsapp_outbox_queue
               SET status = 'CANCELLED', processed_at = NOW(),
                   last_error = 'Cancelled by operator'
             WHERE property_id = $1 AND status = 'PENDING' AND id = ANY($2::int[])
             RETURNING recipient_phone, message_type`,
              [propertyId, ids],
            )
          : await pool.query(
              `UPDATE public.whatsapp_outbox_queue
               SET status = 'CANCELLED', processed_at = NOW(),
                   last_error = 'Cancelled by operator'
             WHERE property_id = $1 AND status = 'PENDING'
             RETURNING recipient_phone, message_type`,
              [propertyId],
            );

      for (const row of result.rows as {
        recipient_phone: string;
        message_type: string;
      }[]) {
        await logDelivery(
          propertyId,
          row.recipient_phone,
          undefined,
          row.message_type,
          "",
          "CANCELLED",
          "أُلغي قبل الإرسال من المشغّل",
        );
      }

      res.json({ success: true, cancelled: result.rowCount ?? 0 });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/connect - بدء عملية الربط وتوليد رمز QR أو كود الاقتران
router.post(
  "/connect",
  requireAnyPermission(["whatsapp", "edit"], ["settings", "edit"]),
  validate({ body: WhatsAppConnectBody }),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const rawPhone = req.body?.phoneNumber;
      const phoneNumber =
        typeof rawPhone === "string" && rawPhone.trim().length > 0
          ? rawPhone.trim()
          : undefined;
      const resetSession = Boolean(req.body?.resetSession);
      const session = await connectPropertyWhatsApp(
        propertyId,
        true,
        phoneNumber,
        resetSession,
      );

      // Wait up to 4.5 seconds for QR code or pairing code generation so client receives it immediately
      let qrCode = session.qrCode;
      let pairingCode = session.pairingCode;
      if (!qrCode && !pairingCode && session.status !== "connected") {
        for (let i = 0; i < 9; i++) {
          await new Promise((r) => setTimeout(r, 500));
          const s = await getWhatsAppSession(propertyId);
          if (s.qrCode || s.pairingCode || s.status === "connected") {
            qrCode = s.qrCode;
            pairingCode = s.pairingCode;
            break;
          }
        }
      }

      res.json({
        success: true,
        status: session.status,
        phoneNumber: session.phoneNumber || null,
        qrCode: qrCode || session.qrCode || null,
        pairingCode: pairingCode || session.pairingCode || null,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/disconnect - قطع الاتصال وتسجيل الخروج
router.post(
  "/disconnect",
  requireAnyPermission(["whatsapp", "edit"], ["settings", "edit"]),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      await disconnectPropertyWhatsApp(propertyId);

      res.json({
        success: true,
        status: "disconnected",
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// GET /api/whatsapp/config - استرجاع قوالب وإعدادات الواتساب
router.get(
  "/config",
  requireAnyPermission(["whatsapp", "view"], ["settings", "view"]),
  async (req, res): Promise<any> => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const dbRes = await pool.query(
        `SELECT * FROM public.property_whatsapp_configs WHERE property_id = $1`,
        [propertyId],
      );

      if (dbRes.rows.length === 0) {
        return res.json({
          success: true,
          config: {
            propertyId,
            isAutoSendEnabled: true,
            provider: "baileys",
            welcomeTemplateAr: DEFAULT_WELCOME_AR,
            welcomeTemplateEn: DEFAULT_WELCOME_EN,
            isReservationSendEnabled: true,
            reservationTemplateAr: DEFAULT_RESERVATION_AR,
            reservationTemplateEn: DEFAULT_RESERVATION_EN,
            supervisorContact: "",
            metaPhoneNumberId: "",
            metaWabaId: "",
            hasMetaToken: false,
            ultramsgInstanceId: "",
            hasUltramsgToken: false,
            customGatewayUrl: "",
            hasCustomGatewayToken: false,
            customGatewayMethod: "POST",
            customGatewayPayloadType: "json",
            customGatewayPhoneField: "to",
            customGatewayMessageField: "body",
            customGatewayHeaders: "",
          },
        });
      }

      const row = dbRes.rows[0];
      const rawWelcomeAr = row.welcome_template_ar || "";
      const cleanWelcomeAr =
        rawWelcomeAr && !rawWelcomeAr.includes("???")
          ? rawWelcomeAr
          : DEFAULT_WELCOME_AR;
      const rawResAr = row.reservation_template_ar || "";
      const cleanResAr =
        rawResAr && !rawResAr.includes("???")
          ? rawResAr
          : DEFAULT_RESERVATION_AR;

      res.json({
        success: true,
        config: {
          propertyId: row.property_id,
          status: row.status,
          provider: row.provider || "baileys",
          phoneNumber: row.phone_number,
          isAutoSendEnabled: row.is_auto_send_enabled,
          welcomeTemplateAr: cleanWelcomeAr,
          welcomeTemplateEn: row.welcome_template_en || DEFAULT_WELCOME_EN,
          isReservationSendEnabled: row.is_reservation_send_enabled ?? true,
          reservationTemplateAr: cleanResAr,
          reservationTemplateEn:
            row.reservation_template_en || DEFAULT_RESERVATION_EN,
          supervisorContact: row.supervisor_contact || "",
          metaPhoneNumberId: row.meta_phone_number_id || "",
          metaWabaId: row.meta_waba_id || "",
          hasMetaToken: Boolean(row.meta_access_token),
          ultramsgInstanceId: row.ultramsg_instance_id || "",
          hasUltramsgToken: Boolean(row.ultramsg_token),
          customGatewayUrl: row.custom_gateway_url || "",
          hasCustomGatewayToken: Boolean(row.custom_gateway_token),
          customGatewayMethod: row.custom_gateway_method || "POST",
          customGatewayPayloadType: row.custom_gateway_payload_type || "json",
          customGatewayPhoneField: row.custom_gateway_phone_field || "to",
          customGatewayMessageField: row.custom_gateway_message_field || "body",
          customGatewayHeaders: row.custom_gateway_headers || "",
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// PUT /api/whatsapp/config - حفظ وتحديث قوالب وإعدادات الواتساب
router.put(
  "/config",
  requireAnyPermission(["whatsapp", "edit"], ["settings", "edit"]),
  validate({ body: WhatsAppConfigBody }),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const {
        provider,
        metaAccessToken,
        metaPhoneNumberId,
        metaWabaId,
        ultramsgInstanceId,
        ultramsgToken,
        customGatewayUrl,
        customGatewayToken,
        customGatewayMethod,
        customGatewayPayloadType,
        customGatewayPhoneField,
        customGatewayMessageField,
        customGatewayHeaders,
        isAutoSendEnabled,
        welcomeTemplateAr,
        welcomeTemplateEn,
        isReservationSendEnabled,
        reservationTemplateAr,
        reservationTemplateEn,
        supervisorContact,
      } = req.body;

      const existingRes = await pool.query(
        `SELECT meta_access_token, ultramsg_token, custom_gateway_token
         FROM public.property_whatsapp_configs WHERE property_id = $1`,
        [propertyId],
      );
      const existing = existingRes.rows[0] || {};
      // A secret the UI shows masked (contains •) must never overwrite the stored
      // value; only a freshly-typed token replaces it.
      const keepSecret = (
        incoming: unknown,
        stored: unknown,
      ): string | null => {
        if (
          typeof incoming === "string" &&
          incoming.trim() &&
          !incoming.includes("•")
        ) {
          return incoming.trim();
        }
        return (stored as string) || null;
      };
      const finalToken = keepSecret(
        metaAccessToken,
        existing.meta_access_token,
      );
      const finalUltramsgToken = keepSecret(
        ultramsgToken,
        existing.ultramsg_token,
      );
      const finalCustomToken = keepSecret(
        customGatewayToken,
        existing.custom_gateway_token,
      );

      const allowedProviders = [
        "meta_cloud",
        "baileys",
        "ultramsg",
        "custom_gateway",
      ];
      const finalProvider = allowedProviders.includes(provider)
        ? provider
        : "baileys";

      const query = `
      INSERT INTO public.property_whatsapp_configs
        (property_id, provider, meta_access_token, meta_phone_number_id, meta_waba_id,
         ultramsg_instance_id, ultramsg_token,
         custom_gateway_url, custom_gateway_token, custom_gateway_method,
         custom_gateway_payload_type, custom_gateway_phone_field,
         custom_gateway_message_field, custom_gateway_headers,
         is_auto_send_enabled, welcome_template_ar, welcome_template_en,
         is_reservation_send_enabled, reservation_template_ar, reservation_template_en,
         supervisor_contact, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
              $16, $17, $18, $19, $20, $21, NOW())
      ON CONFLICT (property_id) DO UPDATE
      SET provider = EXCLUDED.provider,
          meta_access_token = COALESCE(EXCLUDED.meta_access_token, property_whatsapp_configs.meta_access_token),
          meta_phone_number_id = EXCLUDED.meta_phone_number_id,
          meta_waba_id = EXCLUDED.meta_waba_id,
          ultramsg_instance_id = EXCLUDED.ultramsg_instance_id,
          ultramsg_token = COALESCE(EXCLUDED.ultramsg_token, property_whatsapp_configs.ultramsg_token),
          custom_gateway_url = EXCLUDED.custom_gateway_url,
          custom_gateway_token = COALESCE(EXCLUDED.custom_gateway_token, property_whatsapp_configs.custom_gateway_token),
          custom_gateway_method = EXCLUDED.custom_gateway_method,
          custom_gateway_payload_type = EXCLUDED.custom_gateway_payload_type,
          custom_gateway_phone_field = EXCLUDED.custom_gateway_phone_field,
          custom_gateway_message_field = EXCLUDED.custom_gateway_message_field,
          custom_gateway_headers = EXCLUDED.custom_gateway_headers,
          is_auto_send_enabled = EXCLUDED.is_auto_send_enabled,
          welcome_template_ar = EXCLUDED.welcome_template_ar,
          welcome_template_en = EXCLUDED.welcome_template_en,
          is_reservation_send_enabled = EXCLUDED.is_reservation_send_enabled,
          reservation_template_ar = EXCLUDED.reservation_template_ar,
          reservation_template_en = EXCLUDED.reservation_template_en,
          supervisor_contact = EXCLUDED.supervisor_contact,
          updated_at = NOW()
      RETURNING *
    `;

      const result = await pool.query(query, [
        propertyId,
        finalProvider,
        finalToken,
        metaPhoneNumberId ? String(metaPhoneNumberId).trim() : null,
        metaWabaId ? String(metaWabaId).trim() : null,
        ultramsgInstanceId ? String(ultramsgInstanceId).trim() : null,
        finalUltramsgToken,
        customGatewayUrl ? String(customGatewayUrl).trim() : null,
        finalCustomToken,
        customGatewayMethod === "GET" ? "GET" : "POST",
        customGatewayPayloadType === "form" ? "form" : "json",
        customGatewayPhoneField ? String(customGatewayPhoneField).trim() : "to",
        customGatewayMessageField
          ? String(customGatewayMessageField).trim()
          : "body",
        customGatewayHeaders ? String(customGatewayHeaders).trim() : null,
        isAutoSendEnabled !== undefined ? Boolean(isAutoSendEnabled) : true,
        welcomeTemplateAr || DEFAULT_WELCOME_AR,
        welcomeTemplateEn || DEFAULT_WELCOME_EN,
        isReservationSendEnabled !== undefined
          ? Boolean(isReservationSendEnabled)
          : true,
        reservationTemplateAr || DEFAULT_RESERVATION_AR,
        reservationTemplateEn || DEFAULT_RESERVATION_EN,
        supervisorContact || "",
      ]);

      res.json({
        success: true,
        config: result.rows[0],
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/test - إرسال رسالة تجريبية
router.post(
  "/test",
  requireAnyPermission(
    ["whatsapp", "create"],
    ["whatsapp", "edit"],
    ["settings", "edit"],
  ),
  validate({ body: WhatsAppTestBody }),
  async (req, res): Promise<any> => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const { phone, message, language } = req.body;

      if (!phone || !phone.trim()) {
        return res
          .status(400)
          .json({ success: false, error: "رقم الهاتف مطلوب" });
      }

      const configRes = await pool.query(
        `SELECT * FROM public.property_whatsapp_configs WHERE property_id = $1`,
        [propertyId],
      );
      const row = configRes.rows[0];
      const isMetaCloud = row?.provider === "meta_cloud";

      let textToSend = message;
      if (!textToSend || !textToSend.trim()) {
        // Use template with mock data
        const isEn = language === "en";
        const template = isEn
          ? row?.welcome_template_en || "Test message from BedOps"
          : row?.welcome_template_ar ||
            "رسالة تجريبية من نظام بيد أوبس لإدارة الإقامة";

        const mockVars = {
          employee_name: isEn ? "Mohamed Tarek" : "محمد طارق",
          profile_id: "10575",
          employee_id: "10575",
          property_name: isEn
            ? "BedOps Demo Property"
            : "عقار بيد أوبس التجريبي",
          building_name: isEn ? "Building 3" : "المبنى رقم 3",
          floor_name: isEn ? "Second Floor" : "الدور الثاني",
          room_number: "204",
          bed_label: "Bed A",
          checkin_date: new Date().toISOString().split("T")[0],
          portal_url:
            process.env.PORTAL_URL ||
            "https://resident.sunrise-resorts.com/portal/",
          supervisor_contact: row?.supervisor_contact || "+201000000000",
        };

        textToSend = compileWhatsAppTemplate(template, mockVars);
      }

      if (!isMetaCloud) {
        const session = await getWhatsAppSession(propertyId);
        if (session.status !== "connected" || !session.sock) {
          return res.status(400).json({
            success: false,
            error:
              "خدمة الواتساب غير متصلة حالياً. يرجى الضغط على زر (ربط الواتساب) ومسح رمز الـ QR بهاتفك أولاً.",
          });
        }
      }

      const sendRes = await executeSendHumanLike(
        propertyId,
        phone,
        textToSend,
        "TEST",
        "Test Recipient",
      );

      if (!sendRes.success) {
        if (sendRes.reason === "NOT_REGISTERED") {
          return res.status(400).json({
            success: false,
            error: "الرقم المدخل غير مسجل على تطبيق الواتساب أو غير صحيح.",
          });
        }
        if (sendRes.reason === "NOT_CONNECTED") {
          return res.status(400).json({
            success: false,
            error:
              "خدمة الواتساب غير متصلة حالياً. يرجى إعادة ربط الواتساب أولاً.",
          });
        }
        return res.status(400).json({
          success: false,
          error: sendRes.reason || "فشل إرسال الرسالة إلى الواتساب.",
        });
      }

      res.json({
        success: true,
        message:
          "تم إرسال الرسالة التجريبية عبر الواتساب بنجاح! تفقد شات الواتساب.",
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// GET /api/whatsapp/logs - سجل الرسائل المرسلة
router.get(
  "/logs",
  requireAnyPermission(
    ["whatsapp", "view"],
    ["whatsapp", "export"],
    ["settings", "view"],
  ),
  validate({ query: WhatsAppLogsQuery }),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const page = Math.max(1, parseInt(String(req.query.page || "1"), 10));
      const limit = Math.min(
        100,
        Math.max(5, parseInt(String(req.query.limit || "10"), 10)),
      );
      const offset = (page - 1) * limit;

      const totalRes = await pool.query(
        `SELECT COUNT(*) as count FROM public.whatsapp_delivery_logs WHERE property_id = $1`,
        [propertyId],
      );
      const total = parseInt(totalRes.rows[0]?.count || "0", 10);

      const logsRes = await pool.query(
        `SELECT * FROM public.whatsapp_delivery_logs
       WHERE property_id = $1
       ORDER BY id DESC
       LIMIT $2 OFFSET $3`,
        [propertyId, limit, offset],
      );

      res.json({
        success: true,
        logs: logsRes.rows,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/broadcast/preview - معاينة المستلمين لرسالة جماعية
router.post(
  "/broadcast/preview",
  requireAnyPermission(["whatsapp", "view"], ["accommodation", "view"]),
  validate({ body: BroadcastPreviewBody }),
  async (req, res) => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const { targetType, buildingId, floorId, roomIds, profileIds } = req.body;

      // Resolve tenant schema name
      const propRes = await pool.query(
        `SELECT schema_name, display_name, name FROM public.properties WHERE id = $1`,
        [propertyId],
      );
      const schemaName = safeSchemaName(propRes.rows[0]?.schema_name);

      const whereConditions: string[] = [`a.status = 'ACTIVE'`];
      const params: any[] = [];

      if (targetType === "BUILDING" && buildingId) {
        params.push(parseInt(String(buildingId), 10));
        whereConditions.push(`r.building_id = $${params.length}`);
      } else if (targetType === "FLOOR" && floorId) {
        params.push(parseInt(String(floorId), 10));
        whereConditions.push(`r.floor_id = $${params.length}`);
      } else if (
        targetType === "ROOMS" &&
        Array.isArray(roomIds) &&
        roomIds.length > 0
      ) {
        const validRoomIds = roomIds.map(Number).filter((n) => !isNaN(n));
        if (validRoomIds.length > 0) {
          params.push(validRoomIds);
          whereConditions.push(`a.room_id = ANY($${params.length})`);
        }
      } else if (
        (targetType === "INDIVIDUALS" || targetType === "SELECTED") &&
        Array.isArray(profileIds) &&
        profileIds.length > 0
      ) {
        const validProfileIds = profileIds.map(Number).filter((n) => !isNaN(n));
        if (validProfileIds.length > 0) {
          params.push(validProfileIds);
          whereConditions.push(`a.profile_id = ANY($${params.length})`);
        }
      }

      const query = `
      SELECT 
        p.id as profile_id,
        p.profile_id as employee_code,
        p.first_name,
        p.last_name,
        p.phone,
        p.nationality,
        p.department,
        r.id as room_id,
        r.room_number,
        b.name as building_name,
        f.floor_number as floor_name
      FROM ${schemaName}.assignments a
      JOIN ${schemaName}.profiles p ON a.profile_id = p.id
      JOIN ${schemaName}.rooms r ON a.room_id = r.id
      LEFT JOIN ${schemaName}.buildings b ON r.building_id = b.id
      LEFT JOIN ${schemaName}.floors f ON r.floor_id = f.id
      WHERE ${whereConditions.join(" AND ")}
      ORDER BY b.name ASC, r.room_number ASC, p.first_name ASC
    `;

      const result = await pool.query(query, params);

      // De-duplicate if person has multiple active assignments
      const seenProfiles = new Set<number>();
      const recipients: any[] = [];
      let readyCount = 0;
      let missingPhoneCount = 0;

      for (const row of result.rows) {
        if (seenProfiles.has(row.profile_id)) continue;
        seenProfiles.add(row.profile_id);

        const cleanPhone = (row.phone || "").trim();
        const hasValidPhone = Boolean(
          cleanPhone && cleanPhone.replace(/[^0-9]/g, "").length >= 8,
        );
        if (hasValidPhone) {
          readyCount++;
        } else {
          missingPhoneCount++;
        }

        recipients.push({
          profileId: row.profile_id,
          employeeCode: row.employee_code || "",
          name:
            `${row.first_name || ""} ${row.last_name || ""}`.trim() ||
            `Employee #${row.profile_id}`,
          phone: cleanPhone,
          hasPhone: hasValidPhone,
          nationality: row.nationality || "",
          department: row.department || "",
          roomId: row.room_id,
          roomNumber: row.room_number || "",
          buildingName: row.building_name || "",
          floorName: row.floor_name ? `الدور ${row.floor_name}` : "",
        });
      }

      res.json({
        success: true,
        totalMatched: recipients.length,
        readyCount,
        missingPhoneCount,
        recipients,
      });
    } catch (err: any) {
      logger.error({ err }, "[POST /api/whatsapp/broadcast/preview] error");
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// POST /api/whatsapp/broadcast/send - إطلاق إرسال الرسالة الجماعية
router.post(
  "/broadcast/send",
  // Broadcasting puts the property's WhatsApp number at risk of a ban, so it
  // needs the WhatsApp send permission itself (accommodation.edit, which
  // receptionists have, no longer allows it).
  requireAnyPermission(["whatsapp", "create"]),
  validate({ body: BroadcastSendBody }),
  async (req, res): Promise<any> => {
    try {
      const propertyId = requireTenantId(req, res);
      if (!propertyId) return;
      const { recipients, messageText } = req.body;

      if (!messageText || !messageText.trim()) {
        return res
          .status(400)
          .json({ success: false, error: "نص الرسالة مطلوب" });
      }

      if (!Array.isArray(recipients) || recipients.length === 0) {
        return res
          .status(400)
          .json({ success: false, error: "قائمة المستلمين فارغة" });
      }

      // Filter only those with phone
      const validRecipients: BroadcastRecipient[] = recipients
        .filter(
          (r: any) =>
            r &&
            r.phone &&
            String(r.phone)
              .trim()
              .replace(/[^0-9]/g, "").length >= 8,
        )
        .map((r: any) => ({
          profileId: Number(r.profileId),
          employeeCode: r.employeeCode ? String(r.employeeCode) : undefined,
          name: String(r.name || ""),
          phone: String(r.phone).trim(),
          roomNumber: r.roomNumber ? String(r.roomNumber) : undefined,
          buildingName: r.buildingName ? String(r.buildingName) : undefined,
          floorName: r.floorName ? String(r.floorName) : undefined,
        }));

      if (validRecipients.length === 0) {
        return res.status(400).json({
          success: false,
          error: "لا يوجد مستلمون بأرقام هواتف صالحة لإرسال الرسالة إليهم",
        });
      }

      const session = await getWhatsAppSession(propertyId);
      if (session.status !== "connected" && !session.sock) {
        return res.status(400).json({
          success: false,
          error:
            "خدمة الواتساب غير متصلة حالياً. يرجى التأكد من ربط الحساب أولاً من الإعدادات.",
        });
      }

      const result = await sendWhatsAppBroadcast({
        propertyId,
        recipients: validRecipients,
        messageText: messageText.trim(),
      });

      res.json({
        success: true,
        message: `تم جدولة إرسال ${result.queued} رسالة في الخلفية بنظام الأمان ضد الحظر.`,
        stats: {
          totalRequested: recipients.length,
          queued: result.queued,
          skippedNoPhone:
            recipients.length - validRecipients.length + result.skippedNoPhone,
          skippedDuplicate: result.skippedDuplicate,
          skippedOptedOut: result.skippedOptedOut,
        },
        quota: await getQuotaStatus(propertyId).catch(() => null),
      });
    } catch (err: any) {
      logger.error({ err }, "[POST /api/whatsapp/broadcast/send] error");
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

// GET /api/whatsapp/onboarding-status — portal-onboarding progress per resident
// For every active resident in the property: do they have a portal account,
// have they ever logged in (registered), and when were they last messaged on
// WhatsApp. Lets admins chase the residents who never signed in.
router.get(
  "/onboarding-status",
  requireAnyPermission(["whatsapp", "view"], ["settings", "view"]),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId is required",
        });
        return;
      }
      const propRes = await pool.query(
        "SELECT schema_name FROM public.properties WHERE id = $1",
        [propertyId],
      );
      const schemaName = safeSchemaName(propRes.rows[0]?.schema_name);
      if (!schemaName) {
        res
          .status(404)
          .json({
            success: false,
            message: "Property not found",
            messageAr: "الفندق غير موجود",
          });
        return;
      }

      const residentsRes = await pool.query(
        `SELECT DISTINCT ON (p.id)
            p.profile_id AS employee_code,
            TRIM(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')) AS name,
            p.phone, p.department,
            r.room_number, b.name AS building_name,
            pp.last_login_at,
            (pp.id IS NOT NULL) AS has_account
          FROM ${schemaName}.assignments a
          JOIN ${schemaName}.profiles p ON a.profile_id = p.id
          JOIN ${schemaName}.rooms r ON a.room_id = r.id
          LEFT JOIN ${schemaName}.buildings b ON r.building_id = b.id
          LEFT JOIN ${schemaName}.profile_portal_accounts pp ON pp.profile_id = p.profile_id
          WHERE a.status = 'ACTIVE'
          ORDER BY p.id, a.id DESC`,
      );

      // Latest WhatsApp message per phone (public delivery log).
      const logsRes = await pool.query(
        `SELECT DISTINCT ON (recipient_phone) recipient_phone, status, created_at
           FROM public.whatsapp_delivery_logs
          WHERE property_id = $1
          ORDER BY recipient_phone, created_at DESC`,
        [propertyId],
      );
      const lastMsg = new Map<string, { status: string; at: any }>();
      for (const l of logsRes.rows) {
        const key = String(l.recipient_phone || "").replace(/[^0-9]/g, "");
        if (key) lastMsg.set(key, { status: l.status, at: l.created_at });
      }

      const residents = residentsRes.rows.map((r: any) => {
        const phoneKey = String(r.phone || "").replace(/[^0-9]/g, "");
        const hasPhone = phoneKey.length >= 8;
        const msg = hasPhone ? lastMsg.get(phoneKey) : undefined;
        return {
          employeeCode: r.employee_code,
          name: r.name || `#${r.employee_code}`,
          phone: r.phone || "",
          hasPhone,
          department: r.department || "",
          roomNumber: r.room_number || "",
          buildingName: r.building_name || "",
          hasAccount: !!r.has_account,
          registered: !!r.last_login_at,
          lastLoginAt: r.last_login_at || null,
          lastMessageStatus: msg?.status || null,
          lastMessageAt: msg?.at || null,
        };
      });

      res.json({
        success: true,
        summary: {
          total: residents.length,
          withPhone: residents.filter((r) => r.hasPhone).length,
          withAccount: residents.filter((r) => r.hasAccount).length,
          registered: residents.filter((r) => r.registered).length,
          notRegistered: residents.filter((r) => !r.registered).length,
          messaged: residents.filter((r) => r.lastMessageStatus).length,
        },
        residents,
      });
    } catch (err: any) {
      logger.error({ err }, "[GET /api/whatsapp/onboarding-status] error");
      res.status(500).json({ success: false, error: err.message });
    }
  },
);

export default router;
