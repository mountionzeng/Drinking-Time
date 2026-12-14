import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { normalizeWarehouseImageForModels } from "./warehouseImageNormalizer";

describe("normalizeWarehouseImageForModels", () => {
  it("converts transparent WebP/PNG images into model-ready sRGB JPEG capped at 2048px", async () => {
    const pngWithAlpha = await sharp({
      create: {
        width: 2400,
        height: 1200,
        channels: 4,
        background: { r: 20, g: 120, b: 220, alpha: 0.5 },
      },
    })
      .webp()
      .toBuffer();

    const result = await normalizeWarehouseImageForModels(pngWithAlpha, "image/webp");
    expect(result.normalized).toBe(true);
    expect(result.mimeType).toBe("image/jpeg");
    expect(result.width).toBe(2048);
    expect(result.height).toBe(1024);

    const meta = await sharp(result.bytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.space).toBe("srgb");
    expect(meta.hasAlpha).toBe(false);
  });

  it("falls back cleanly without throwing on tiny synthetic test buffers", async () => {
    const raw = Buffer.from("synthetic-png-bytes");
    const result = await normalizeWarehouseImageForModels(raw, "image/png");
    expect(result.normalized).toBe(false);
    expect(result.mimeType).toBe("image/png");
    expect(result.bytes.equals(raw)).toBe(true);
  });
});
