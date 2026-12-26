import type { Request, Response, NextFunction } from "express";
import { logActivity } from "../lib/activity-logger.js";

const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);

const SKIP_PATTERNS = [
  /^\/api\/activity-logs/,
  /^\/api\/notifications/,
  /^\/api\/health/,
  /^\/api\/portal-reports/,
  /^\/api\/portal-categories/,
];

function sanitize(obj: any, depth = 0): any {
  if (depth > 6 || obj == null) return obj;
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) {
    return obj.slice(0, 30).map((item) => sanitize(item, depth + 1));
  }

  const SENSITIVE_KEYS = new Set([
    "password",
    "passwordhash",
    "token",
    "secret",
    "newpassword",
    "currentpassword",
    "refreshtoken",
    "apikey",
    "authorization",
    "cookie",
  ]);

  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      clean[k] = "[REDACTED]";
    } else if (typeof v === "object" && v !== null) {
      clean[k] = sanitize(v, depth + 1);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

function extractPropertyId(req: Request, resBody: any): number | null {
  const candidates = [
    req.query?.propertyId,
    req.headers["x-property-id"],
    (req as any).authUser?.propertyId,
    (req as any).authUser?.lastPropertyId,
    (req.session as any)?.propertyId,
    resBody?.propertyId,
    req.body?.propertyId,
  ];
  for (const c of candidates) {
    if (c === "all" || c === -1 || c === "-1") return null;
    const num = Number(c);
    if (Number.isFinite(num) && num > 0) return num;
  }
  return null;
}

function inferModule(path: string): string {
  const p = path.toLowerCase();
  if (p.includes("assignments") || p.includes("in-house"))
    return "accommodation";
  if (p.includes("reservations")) return "reservations";
  if (p.includes("hostings") || p.includes("hosting-requests"))
    return "accommodation";
  if (p.includes("profiles") || p.includes("employees")) return "profiles";
  if (p.includes("rooms")) return "housing";
  if (p.includes("buildings")) return "housing";
  if (p.includes("floors")) return "housing";
  if (p.includes("housekeeping")) return "housekeeping";
  if (p.includes("maintenance")) return "maintenance";
  if (p.includes("workers")) return "workers";
  if (p.includes("users")) return "users";
  if (p.includes("settings") || p.includes("lookup-values")) return "settings";
  if (p.includes("properties")) return "properties";
  if (p.includes("documents")) return "documents";
  if (p.includes("evaluations")) return "evaluations";
  if (p.includes("surveys")) return "evaluations";
  if (
    p.includes("smart-locks") ||
    p.includes("keys") ||
    p.includes("room-keys")
  )
    return "smart_locks";
  if (p.includes("auth")) return "auth";
  if (p.includes("hr-sync")) return "hr_sync";
  if (p.includes("inventory")) return "inventory";
  if (p.includes("whatsapp")) return "whatsapp";
  if (p.includes("activities")) return "activities";
  if (p.includes("portal-notifications") || p.includes("push-notifications"))
    return "portal_notifications";
  return "system";
}

const RESOURCE_LABELS: Array<[RegExp, string]> = [
  [/assignments|in-house/, "assignment"],
  [/hosting-requests/, "hosting request"],
  [/reservations/, "reservation"],
  [/profiles|employees/, "profile"],
  [/room-keys|smart-locks|\/keys/, "room key"],
  [/rooms/, "room"],
  [/buildings/, "building"],
  [/floors/, "floor"],
  [/housekeeping/, "housekeeping task"],
  [/maintenance/, "maintenance request"],
  [/workers/, "worker"],
  [/users/, "user"],
  [/lookup-values/, "lookup value"],
  [/properties/, "property"],
  [/documents/, "document"],
  [/evaluations/, "evaluation"],
  [/surveys/, "survey"],
  [/inventory/, "inventory item"],
  [/whatsapp/, "WhatsApp message"],
  [/activities/, "activity"],
  [/portal-notifications|push-notifications/, "notification"],
  [/auth\/login/, "session"],
];

function describeResource(path: string): string {
  const p = path.split("?")[0].toLowerCase();
  for (const [pattern, label] of RESOURCE_LABELS) {
    if (pattern.test(p)) return label;
  }
  return "record";
}

function readableFields(body: any): string[] {
  if (!body || typeof body !== "object") return [];
  return Object.keys(body)
    .filter(
      (key) =>
        !["id", "createdAt", "updatedAt", "propertyId"].includes(key) &&
        body[key] !== undefined &&
        body[key] !== null,
    )
    .slice(0, 6);
}

function recordLabel(body: any): string {
  if (!body || typeof body !== "object") return "";
  const fullName = `${body.firstName ?? ""} ${body.lastName ?? ""}`.trim();
  const label =
    fullName || body.username || body.name || body.title || body.roomNumber;
  if (!label || typeof label !== "string") return "";
  const trimmed = label.trim().slice(0, 60);
  return trimmed ? ` "${trimmed}"` : "";
}

function analyzeMutation(
  method: string,
  path: string,
  reqBody: any,
  resBody: any,
  params: any,
): {
  action: string;
  actionType: string;
  module: string;
  entityType?: string;
  entityId?: number;
  summary: string;
} {
  const module = inferModule(path);
  const p = path.toLowerCase();
  const idFromUrl =
    Number(params?.id || p.match(/\/(\d+)(?:\/|$)/)?.[1]) || undefined;
  const entityId = resBody?.id ? Number(resBody.id) : idFromUrl;

  let actionType = "UPDATE";
  let action = `${method} ${module}`;
  let summary = "";
  let entityType = module.replace(/s$/, "");

  // Specific Actions
  const roomNum =
    resBody?.roomNumber ||
    resBody?.room?.roomNumber ||
    resBody?.newRoom?.roomNumber ||
    reqBody?.roomNumber ||
    reqBody?.toRoomNumber ||
    params?.roomNumber ||
    "";
  const roomDisplay = roomNum
    ? `الغرفة رقم ${roomNum}`
    : entityId
      ? `الغرفة #${entityId}`
      : "الغرفة";

  if (p.includes("/checkout")) {
    actionType = "CHECKOUT";
    entityType = "assignment";
    action = `تسجيل مغادرة من ${roomDisplay} للمقيم #${entityId || ""}`;
    summary = `تم إنهاء التسكين وتسجيل مغادرة للمقيم #${entityId || ""} من ${roomDisplay}`;
  } else if (p.includes("/checkin")) {
    actionType = "CHECKIN";
    entityType = "reservation";
    action = `تسجيل وصول وتسكين (Check-in) في ${roomDisplay} للحجز #${entityId || ""}`;
    summary = `تم تحويل الحجز #${entityId || ""} إلى تسكين نشط في ${roomDisplay}`;
  } else if (p.includes("/transfer") || p.includes("/move")) {
    actionType = "TRANSFER";
    entityType = "assignment";
    const toRoom = reqBody?.toRoomNumber || resBody?.newRoom?.roomNumber || "";
    const fromRoom =
      reqBody?.fromRoomNumber || resBody?.oldRoom?.roomNumber || "";
    action = `نقل غرفة (Room Transfer)${fromRoom ? ` من الغرفة ${fromRoom}` : ""}${toRoom ? ` إلى الغرفة ${toRoom}` : ""} للتسكين #${entityId || ""}`;
    summary = `تم نقل المقيم للتسكين #${entityId || ""}${fromRoom ? ` من الغرفة ${fromRoom}` : ""}${toRoom ? ` إلى الغرفة ${toRoom}` : ""}`;
  } else if (p.includes("/issue") || p.includes("/keys")) {
    actionType = "ISSUE_KEY";
    entityType = "room_key";
    action = `إصدار كرت/مفتاح لـ ${roomDisplay}`;
    summary = `تم إصدار كرت/مفتاح جديد لـ ${roomDisplay}`;
  } else if (p.includes("/revoke")) {
    actionType = "REVOKE_KEY";
    entityType = "room_key";
    action = `إلغاء كرت/مفتاح لـ ${roomDisplay}`;
    summary = `تم إلغاء صلاحية الكرت #${entityId || ""} الخاص بـ ${roomDisplay}`;
  } else if (p.includes("/approve")) {
    actionType = "APPROVE";
    action = `اعتماد طلب في ${module} #${entityId || ""}`;
    summary = `تم اعتماد الطلب #${entityId || ""}`;
  } else if (method === "DELETE") {
    actionType = "DELETE";
    if (module === "housing" && (p.includes("room") || p.includes("rooms"))) {
      entityType = "room";
      action = `حذف ${roomDisplay}`;
      summary = `تم حذف ${roomDisplay} نهائياً`;
    } else {
      const resource = describeResource(path);
      const label = recordLabel(reqBody) || recordLabel(resBody);
      action = `Deleted ${resource}${label}${entityId ? ` #${entityId}` : ""}`;
      summary = `Deleted ${resource}${label}${entityId ? ` (record #${entityId})` : ""}`;
    }
  } else if (method === "POST") {
    actionType = "CREATE";
    if (module === "housing" && (p.includes("room") || p.includes("rooms"))) {
      entityType = "room";
      action = `إضافة غرفة جديدة: ${roomDisplay}`;
      summary = `تم إنشاء ${roomDisplay} بسعة ${reqBody?.capacity || 1} ونوع ${reqBody?.roomType || "STANDARD"}`;
    } else if (module === "profiles") {
      entityType = "profile";
      const name =
        `${reqBody?.firstName || ""} ${reqBody?.lastName || ""}`.trim();
      action = `إضافة ساكن/بروفايل جديد: ${name}`;
      summary = `تم تسجيل ملف ساكن جديد: ${name} برقم وظيفي: ${reqBody?.employeeId || ""}`;
    } else if (module === "reservations") {
      entityType = "reservation";
      const name =
        `${reqBody?.firstName || ""} ${reqBody?.lastName || ""}`.trim();
      action = `إنشاء حجز جديد: ${name}${roomNum ? ` في الغرفة رقم ${roomNum}` : ""}`;
      summary = `تم إنشاء حجز جديد للضيف ${name}${roomNum ? ` في الغرفة رقم ${roomNum}` : ""} من ${reqBody?.checkInDate || ""} إلى ${reqBody?.checkOutDate || ""}`;
    } else if (module === "maintenance") {
      entityType = "maintenance";
      action = `إنشاء بلاغ صيانة في ${roomDisplay}: ${reqBody?.title || reqBody?.description?.slice(0, 30) || ""}`;
      summary = `تم فتح بلاغ صيانة في ${roomDisplay} بأولوية ${reqBody?.priority || "عادية"}`;
    } else if (module === "users") {
      entityType = "user";
      action = `إضافة مستخدم جديد: ${reqBody?.username || ""}`;
      summary = `تم إنشاء حساب مستخدم جديد ${reqBody?.username || ""} بأدوار: ${Array.isArray(reqBody?.roles) ? reqBody.roles.join(", ") : ""}`;
    } else {
      const resource = describeResource(path);
      const fields = readableFields(reqBody);
      const label = recordLabel(reqBody) || recordLabel(resBody);
      action = `Created ${resource}${label}${entityId ? ` #${entityId}` : ""}${fields.length ? ` (${fields.join(", ")})` : ""}`;
      summary = `Created a new ${resource}${label}${entityId ? ` (record #${entityId})` : ""}${fields.length ? ` with fields: [${fields.join(", ")}]` : ""}`;
    }
  } else if (method === "PATCH" || method === "PUT") {
    actionType = "UPDATE";
    if (module === "users" && reqBody?.permissions) {
      actionType = "PERMISSIONS_CHANGE";
      entityType = "user";
      action = `تعديل صلاحيات المستخدم #${entityId || ""}`;
      summary = `تم تحديث مصفوفة الصلاحيات للمستخدم #${entityId || ""} وإعادة ضبط ${reqBody.permissions.length} صلاحية`;
    } else if (
      module === "housing" &&
      (p.includes("room") || p.includes("rooms") || reqBody?.status)
    ) {
      entityType = "room";
      if (reqBody?.status) {
        actionType = "STATUS_CHANGE";
        action = `تغيير حالة ${roomDisplay} إلى: ${reqBody.status}`;
        summary = `تم تحديث حالة ${roomDisplay} إلى ${reqBody.status}`;
      } else {
        action = `تعديل بيانات ${roomDisplay}`;
        summary = `تم تعديل بيانات ${roomDisplay}`;
      }
    } else if (module === "maintenance") {
      entityType = "maintenance";
      action = `تحديث بلاغ صيانة ${roomDisplay} إلى: ${reqBody?.status || "محدث"}`;
      summary = `تم تحديث بلاغ صيانة ${roomDisplay} إلى ${reqBody?.status || "محدث"}`;
    } else {
      const resource = describeResource(path);
      const changedKeys = readableFields(reqBody);
      const label = recordLabel(reqBody) || recordLabel(resBody);
      action = `Updated ${resource}${label}${entityId ? ` #${entityId}` : ""}${changedKeys.length ? ` (${changedKeys.join(", ")})` : ""}`;
      summary = `Updated ${resource}${label}${entityId ? ` #${entityId}` : ""}${changedKeys.length ? `, changed fields: [${changedKeys.join(", ")}]` : ""}`;
    }
  }

  return { action, actionType, module, entityType, entityId, summary };
}

export function auditLogMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!MUTATING.has(req.method)) {
    next();
    return;
  }
  if (SKIP_PATTERNS.some((p) => p.test(req.path))) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);

  res.json = (body: any) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      // A route handler may log this same action itself, with richer detail.
      // Defer one tick so a logActivity() call made after res.json() is seen,
      // then skip the generic duplicate instead of writing the action twice.
      setImmediate(() => {
        try {
          if ((req as any).__activityLogged) return;
          const authUser = (req as any).authUser;
          const session = req.session as any;
          const portal = session?.portal;
          const userId =
            authUser?.id ?? portal?.profileDbId ?? session?.userId ?? undefined;
          const username =
            authUser?.username ??
            (portal ? `الساكن: ${portal.fullName}` : session?.username) ??
            "system";
          const userRole =
            (authUser?.roles && authUser.roles[0]) ??
            (portal ? "portal_employee" : session?.userRole) ??
            undefined;
          const propertyId =
            extractPropertyId(req, body) ?? portal?.propertyId ?? null;

          const analysis = analyzeMutation(
            req.method,
            req.originalUrl || req.path,
            req.body,
            body,
            req.params,
          );

          const sanitizedReqBody = sanitize(req.body);
          const sanitizedResBody = sanitize(body);

          const roomNum =
            body?.roomNumber ||
            body?.room?.roomNumber ||
            body?.newRoom?.roomNumber ||
            req.body?.roomNumber ||
            req.body?.toRoomNumber ||
            undefined;

          const detailsObj: Record<string, any> = {
            summary: analysis.summary,
            ...(roomNum ? { roomNumber: roomNum } : {}),
            method: req.method,
            endpoint: req.originalUrl || req.url,
            params: req.params,
            query: req.query,
            requestPayload: sanitizedReqBody,
            responsePayload: sanitizedResBody,
            changedFields:
              req.body && typeof req.body === "object"
                ? Object.keys(req.body)
                : [],
          };

          logActivity({
            req,
            propertyId,
            username,
            userId,
            userRole,
            action: analysis.action,
            actionType: analysis.actionType,
            module: analysis.module,
            entityType: analysis.entityType,
            entityId: analysis.entityId,
            details: detailsObj,
            severity:
              analysis.actionType === "DELETE"
                ? "warning"
                : analysis.actionType === "PERMISSIONS_CHANGE"
                  ? "warning"
                  : "info",
          }).catch((err) => {
            console.error("[auditLogMiddleware] Error logging activity:", err);
          });
        } catch (err) {
          console.error(
            "[auditLogMiddleware] Failed to process audit log:",
            err,
          );
        }
      });
    }
    return originalJson(body);
  };

  next();
}
