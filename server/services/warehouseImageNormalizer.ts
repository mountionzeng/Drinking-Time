import sharp from "sharp";

export const MODEL_READY_MAX_SIDE = 2048;
export const MODEL_READY_JPEG_QUALITY = 90;

export type NormalizedWarehouseImage = {
  bytes: Buffer;
  mimeType: string;
  normalized: boolean;
  width?: number;
  height?: number;
};

/**
 * Normalizes any imported or warehouse image into a model-universal sRGB JPEG
 * (EXIF auto-rotated, alpha flattened, <= 2048px longest side) so every AI
 * image/video provider (GPT Image, Midjourney/Legnext, Vidu, Gemini) can read
 * it reliably without WebP/AVIF/CMYK/EXIF/oversize rejections.
 *
 * Falls back to original bytes only if sharp cannot decode (e.g. tiny synthetic
 * buffers in unit tests).
 */
export async function normalizeWarehouseImageForModels(
  bytes: Buffer,
  mimeType: string
): Promise<NormalizedWarehouseImage> {
  if (!bytes || bytes.byteLength === 0) {
    return { bytes, mimeType, normalized: false };
  }
  try {
    const pipeline = sharp(bytes, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize(MODEL_READY_MAX_SIDE, MODEL_READY_MAX_SIDE, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .toColorspace("srgb")
      .jpeg({ quality: MODEL_READY_JPEG_QUALITY, mozjpeg: true });

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
    return {
      bytes: data,
      mimeType: "image/jpeg",
      normalized: true,
      width: info.width,
      height: info.height,
    };
  } catch {
    return { bytes, mimeType, normalized: false };
  }
}
