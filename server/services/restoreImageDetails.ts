import sharp from "sharp";
import { z } from "zod";
import { decodeImage } from "./colorTransfer";

const pixels = z.number().int().min(0).max(16384);
const box = z.object({
  left: pixels,
  top: pixels,
  width: pixels.min(2),
  height: pixels.min(2),
});
// Polygon coordinates are in target image pixels. The reference crop supplies light and texture.
const outline = z
  .array(z.tuple([pixels, pixels]))
  .min(3)
  .max(180);
const surface = z.object({
  outline,
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  referenceLight: z.number().min(0).max(1),
});
export const detailRegions = z
  .array(
    z.object({
      source: box,
      target: box,
      subjectOutline: outline.optional(),
      surface: surface.optional(),
    })
  )
  .min(1)
  .max(12);
export type DetailRegions = z.infer<typeof detailRegions>;

async function outlineMask(
  points: z.infer<typeof outline>,
  target: z.infer<typeof box>
) {
  const { left, top, width, height } = target;
  const coords = points
    .map(([x, y]) => [x - left, y - top].join(","))
    .join(" ");
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><polygon fill="white" points="${coords}"/></svg>`;
  return sharp(Buffer.from(svg))
    .ensureAlpha()
    .extractChannel("alpha")
    .raw()
    .toBuffer();
}

function reflectedIndex(position: number, size: number) {
  const inPair = position % (size * 2);
  return inPair < size ? inPair : size * 2 - 1 - inPair;
}

/** Restore photographic shading from paired regions, keeping the illustration's colour. */
export async function restoreImageDetails(
  reference: Uint8Array,
  target: Uint8Array,
  regions: DetailRegions
) {
  const base = await decodeImage(target);
  const output = Buffer.from(base.data);
  const raw = {
    width: base.width,
    height: base.height,
    channels: base.channels,
  };
  for (const region of regions) {
    const { left, top, width, height } = region.target;
    if (left + width > base.width || top + height > base.height)
      throw Error("目标范围超出画幅。");
    const patch = sharp(reference, { limitInputPixels: 4096 * 4096 }).extract(
      region.source
    );
    // Sample paper and stone at scan resolution so enlarging a flat surface
    // cannot stretch a scanner speck into a streak.
    const sampleWidth = region.surface
      ? Math.min(width, region.source.width)
      : width;
    const sampleHeight = region.surface
      ? Math.min(height, region.source.height)
      : height;
    const original = await (region.surface ? patch.median(3) : patch)
      .resize(sampleWidth, sampleHeight, {
        fit: region.surface ? "cover" : "fill",
      })
      .removeAlpha()
      .greyscale()
      .raw()
      .toBuffer();
    if (region.surface) {
      const { outline, color, referenceLight } = region.surface;
      const mask = await outlineMask(outline, region.target);
      const rgb = [1, 3, 5].map(offset =>
        parseInt(color.slice(offset, offset + 2), 16)
      );
      const neutral = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = y * width + x,
            weight = mask[i] / 255;
          if (!weight) continue;
          const dest = ((top + y) * base.width + left + x) * base.channels;
          const value =
            base.data[dest] * 0.299 +
            base.data[dest + 1] * 0.587 +
            base.data[dest + 2] * 0.114;
          const sample =
            reflectedIndex(y, sampleHeight) * sampleWidth +
            reflectedIndex(x, sampleWidth);
          const light = value + (original[sample] - value) * referenceLight;
          for (let c = 0; c < 3; c++) {
            const graded =
              light +
              (rgb[c] - neutral) * 0.88 +
              (base.data[dest + c] - value) * 0.12;
            output[dest + c] = Math.max(
              0,
              Math.min(
                255,
                Math.round(output[dest + c] * (1 - weight) + graded * weight)
              )
            );
          }
        }
      continue;
    }
    const tint = await sharp(base.data, { raw })
      .extract(region.target)
      .removeAlpha()
      .blur(2)
      .toColourspace("srgb")
      .raw()
      .toBuffer();
    let offset = 0;
    for (let i = 0; i < original.length; i++) {
      const j = i * 3;
      offset +=
        0.299 * tint[j] +
        0.587 * tint[j + 1] +
        0.114 * tint[j + 2] -
        original[i];
    }
    offset /= original.length;
    const subject =
      region.subjectOutline &&
      (await outlineMask(region.subjectOutline, region.target));
    const softSubject =
      subject &&
      (await sharp(subject, { raw: { width, height, channels: 1 } })
        .blur(1.2)
        .greyscale()
        .raw()
        .toBuffer());
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const distance = Math.hypot(
          (2 * x + 1) / width - 1,
          (2 * y + 1) / height - 1
        );
        const i = y * width + x;
        // At a subject boundary the reference may contain bright scenery from the other side.
        // Feather inward; pixels excluded by either aligned silhouette must stay on the canvas.
        const j = i * 3,
          dest = ((top + y) * base.width + left + x) * base.channels;
        const luma =
          0.299 * tint[j] + 0.587 * tint[j + 1] + 0.114 * tint[j + 2];
        const edgeBand = Math.max(0, Math.min(1, (distance - 0.55) / 0.25));
        const brightJump = Math.max(
          0,
          Math.min(1, (original[i] + offset - luma - 18) / 32)
        );
        const edge =
          softSubject && subject
            ? Math.min(
                subject[i] / 255,
                Math.max(0, (2 * softSubject[i]) / 255 - 1)
              )
            : 1 - edgeBand * brightJump;
        const weight = edge * Math.min(1, Math.max(0, (1 - distance) / 0.18));
        if (!weight) continue;
        for (let channel = 0; channel < 3; channel++) {
          const color = original[i] + offset + tint[j + channel] - luma;
          output[dest + channel] = Math.min(
            255,
            Math.max(
              0,
              Math.round((1 - weight) * output[dest + channel] + weight * color)
            )
          );
        }
      }
  }
  return sharp(output, { raw }).png().toBuffer();
}
