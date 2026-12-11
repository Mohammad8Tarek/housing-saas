import sharp from "sharp";

/**
 * Server-side image normalisation for uploads that are stored as data URLs
 * (profile photos, ID images, signatures, portal document images).
 *
 * Uploads arrive at whatever size the phone camera produced — often 3000px+
 * and several megabytes — and every one of those bytes is stored in Postgres
 * and shipped to the browser on each read. Everything that comes in is
 * resized to at most IMAGE_MAX_WIDTH (1600px) and re-encoded as WebP at
 * quality 80, so the original never reaches the database or the client.
 */

export const IMAGE_MAX_WIDTH = Number(process.env["IMAGE_MAX_WIDTH"] ?? 1600);
export const IMAGE_WEBP_QUALITY = Number(
  process.env["IMAGE_WEBP_QUALITY"] ?? 80,
);

const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

export function parseImageDataUrl(
  value: string,
): { mime: string; buffer: Buffer } | null {
  const match = DATA_URL_RE.exec(value);
  if (!match) return null;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.length === 0) return null;
  return { mime: match[1].toLowerCase(), buffer };
}

export type OptimizeOptions = {
  maxWidth?: number;
  quality?: number;
};

/**
 * Resize to maxWidth and re-encode as WebP. Returns the input untouched when
 * it is not an image data URL, when it cannot be decoded, or when the
 * re-encode would be larger than the original (tiny icons and already-tight
 * images stay as they are).
 */
export async function optimizeImageDataUrl(
  dataUrl: string,
  options: OptimizeOptions = {},
): Promise<string> {
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) return dataUrl;

  const maxWidth = options.maxWidth ?? IMAGE_MAX_WIDTH;
  const quality = options.quality ?? IMAGE_WEBP_QUALITY;

  try {
    const output = await sharp(parsed.buffer, { animated: false })
      .rotate()
      .resize({ width: maxWidth, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();

    const optimized = `data:image/webp;base64,${output.toString("base64")}`;
    return optimized.length < dataUrl.length ? optimized : dataUrl;
  } catch {
    // A format sharp cannot read (or a corrupt payload) must not break the
    // upload: the caller still validates type and size before we get here.
    return dataUrl;
  }
}
