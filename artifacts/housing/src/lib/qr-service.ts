import QRCode from "qrcode";

/**
 * In-memory cache for generated QR Data URLs to ensure zero-latency rendering
 */
const qrDataUrlCache = new Map<string, string>();

/**
 * Room links are signed: /room-service?p=<property>&r=<room>&t=<token>.
 * Only the server can make the token, so it is fetched (logged-in staff only).
 * Requests made in the same tick are sent as one batch.
 */
const tokenCache = new Map<string, string>();
const pendingTokens = new Map<
  number,
  Map<number, Array<{ ok: (t: string) => void; fail: (e: unknown) => void }>>
>();

async function flushTokens(propertyId: number) {
  const waiting = pendingTokens.get(propertyId);
  pendingTokens.delete(propertyId);
  if (!waiting) return;
  const roomIds = [...waiting.keys()];
  try {
    const res = await fetch("/api/room-qr/tokens", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId, roomIds }),
    });
    if (!res.ok)
      throw new Error(`Room QR token request failed (${res.status})`);
    const data = (await res.json()) as { tokens: Record<string, string> };
    for (const [roomId, callbacks] of waiting) {
      const token = data.tokens?.[String(roomId)];
      if (token) {
        tokenCache.set(`${propertyId}:${roomId}`, token);
        callbacks.forEach((c) => c.ok(token));
      } else {
        callbacks.forEach((c) => c.fail(new Error("Missing room QR token")));
      }
    }
  } catch (err) {
    for (const callbacks of waiting.values()) {
      callbacks.forEach((c) => c.fail(err));
    }
  }
}

export function getRoomQrToken(
  propertyId: number,
  roomId: number,
): Promise<string> {
  const cached = tokenCache.get(`${propertyId}:${roomId}`);
  if (cached) return Promise.resolve(cached);
  return new Promise((ok, fail) => {
    let rooms = pendingTokens.get(propertyId);
    if (!rooms) {
      rooms = new Map();
      pendingTokens.set(propertyId, rooms);
      setTimeout(() => void flushTokens(propertyId), 0);
    }
    const list = rooms.get(roomId) ?? [];
    list.push({ ok, fail });
    rooms.set(roomId, list);
  });
}

/**
 * Returns the signed public mobile landing page URL for a given room
 */
export async function getRoomServiceUrl(
  propertyId: number,
  roomId: number,
): Promise<string> {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost:9000";
  const token = await getRoomQrToken(propertyId, roomId);
  return `${origin}/room-service?p=${propertyId}&r=${roomId}&t=${encodeURIComponent(token)}`;
}

/**
 * Generates a high-quality QR Code Data URL directly in the browser.
 * Caches results in memory so repeated views are instantaneous (0ms).
 */
export async function generateRoomQrDataUrl(
  propertyId: number,
  roomId: number,
  options?: { width?: number; margin?: number },
): Promise<string> {
  const cacheKey = `${propertyId}:${roomId}:${options?.width || 500}`;
  if (qrDataUrlCache.has(cacheKey)) {
    return qrDataUrlCache.get(cacheKey)!;
  }

  try {
    const targetUrl = await getRoomServiceUrl(propertyId, roomId);
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: options?.width || 500,
      margin: options?.margin ?? 1,
      color: {
        dark: "#0F2A44",
        light: "#FFFFFF",
      },
      errorCorrectionLevel: "M",
    });

    qrDataUrlCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch (err) {
    console.error(
      "[QR Service] Failed to generate QR data URL client-side:",
      err,
    );
    // Fallback to server endpoint
    return getRoomQrImageUrl(propertyId, roomId, "png");
  }
}
/**
 * Returns the server-side generated image URL as a fallback
 */
export function getRoomQrImageUrl(
  propertyId: number,
  roomId: number,
  format: "dataurl" | "png" | "svg" = "png",
): string {
  return `/api/public/room-qr?propertyId=${propertyId}&roomId=${roomId}&format=${format}`;
}
