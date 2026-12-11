import { describe, it, expect } from "vitest";
import sharp from "sharp";
import {
  optimizeImageDataUrl,
  parseImageDataUrl,
  IMAGE_MAX_WIDTH,
} from "../image-optimize.js";

async function makeJpeg(width: number, height: number): Promise<string> {
  const buffer = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 180, g: 120, b: 60 },
    },
  })
    .jpeg({ quality: 95 })
    .toBuffer();
  return `data:image/jpeg;base64,${buffer.toString("base64")}`;
}

describe("optimizeImageDataUrl", () => {
  it("resizes a 2400px upload to 1600px and converts it to WebP", async () => {
    const source = await makeJpeg(2400, 1200);
    const result = await optimizeImageDataUrl(source);

    expect(result.startsWith("data:image/webp;base64,")).toBe(true);
    expect(result.length).toBeLessThan(source.length);

    const parsed = parseImageDataUrl(result);
    expect(parsed).not.toBeNull();
    const meta = await sharp(parsed!.buffer).metadata();
    expect(meta.width).toBe(IMAGE_MAX_WIDTH);
    expect(meta.format).toBe("webp");
  });

  it("does not enlarge a small image", async () => {
    const source = await makeJpeg(320, 240);
    const result = await optimizeImageDataUrl(source);
    const meta = await sharp(parseImageDataUrl(result)!.buffer).metadata();
    expect(meta.width).toBe(320);
  });

  it("passes a non-image data URL through untouched", async () => {
    const pdf = "data:application/pdf;base64,JVBERi0xLjQK";
    expect(await optimizeImageDataUrl(pdf)).toBe(pdf);
  });

  it("passes an undecodable payload through instead of throwing", async () => {
    const broken = `data:image/png;base64,${Buffer.from("not really a png").toString("base64")}`;
    expect(await optimizeImageDataUrl(broken)).toBe(broken);
  });
});
