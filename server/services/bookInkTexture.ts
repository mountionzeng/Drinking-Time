import sharp from "sharp";
import { decodeImage, type DecodedImage } from "./colorTransfer";
import { gradeToBookPalettes, readBookPalette } from "./bookPaletteContinuity";

export const BOOK_INK_ALGORITHM = "book-ink-texture-v1";
type RGB = [number, number, number];
type Sample = { color: RGB; detail: Int8Array; energy: number };
const side = 24;
const stride = side / 2;
const clamp = (n: number, limit: number) =>
  Math.min(limit, Math.max(-limit, n));
const light = (r: number, g: number, b: number) =>
  (r * 54 + g * 183 + b * 19) / 256;

// Keep only the fine marks in each swatch. Discard transparent areas and patches
// containing two different colour fields, e.g. the outline of a reference figure.
async function inkSamples(bytes: Uint8Array): Promise<Sample[]> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 4096 * 4096 })
    .resize(960, 960, { fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const samples: Sample[] = [];
  const step = Math.max(side, Math.floor(Math.max(width, height) / 28));
  for (let y = 0; y + side <= height; y += step)
    for (let x = 0; x + side <= width; x += step) {
      const quarters: RGB[] = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      const detail = new Int8Array(side * side);
      let opaque = true;
      for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++) {
          const offset = ((y + j) * width + x + i) * 4;
          if (data[offset + 3] < 250) opaque = false;
          const q = quarters[Number(j >= stride) * 2 + Number(i >= stride)];
          for (let c = 0; c < 3; c++)
            q[c] += data[offset + c] / (stride * stride);
        }
      if (!opaque) continue;
      const color = [0, 1, 2].map(c =>
        quarters.reduce((sum, q) => sum + q[c] / 4, 0)
      ) as RGB;
      if (quarters.some(q => q.some((v, c) => Math.abs(v - color[c]) > 19)))
        continue;
      const mean = light(...color);
      let sumSquares = 0;
      for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++) {
          const p = ((y + j) * width + x + i) * 4;
          detail[j * side + i] = Math.round(
            clamp(light(data[p], data[p + 1], data[p + 2]) - mean, 48)
          );
          sumSquares += detail[j * side + i] ** 2;
        }
      samples.push({
        color,
        detail,
        energy: Math.sqrt(sumSquares / (side * side)),
      });
    }
  return samples;
}

function closestSamples(samples: Sample[], rgb: RGB) {
  const near = samples
    .map(sample => {
      const [r, g, b] = sample.color;
      return {
        sample,
        cost: (r - rgb[0]) ** 2 + 2 * (g - rgb[1]) ** 2 + (b - rgb[2]) ** 2,
      };
    })
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 48)
    .map(row => row.sample);
  const candidates = near.slice().sort((a, b) => a.energy - b.energy);
  // Isolated strong contours in a field of quiet paper are not its brushwork.
  const typical = candidates[Math.floor((candidates.length - 1) * 0.5)].energy;
  return { near, strength: Math.min(8, typical) };
}

function applyInk(image: DecodedImage, samples: Sample[], softened: Buffer) {
  const { width, height, channels, data } = image;
  const paper = new Float32Array(width * height);
  const buckets = new Map<number, ReturnType<typeof closestSamples>>();
  // Overlap neighboring swatches. Select by the colour of this surface, never
  // by its coordinates in the reference picture.
  for (let y = -stride; y < height; y += stride)
    for (let x = -stride; x < width; x += stride) {
      const center =
        (Math.min(height - 1, y + stride) * width +
          Math.min(width - 1, x + stride)) *
        channels;
      const rgb: RGB = [data[center], data[center + 1], data[center + 2]];
      const key = (rgb[0] >> 4) * 256 + (rgb[1] >> 4) * 16 + (rgb[2] >> 4);
      let nearest = buckets.get(key);
      if (!nearest) {
        nearest = closestSamples(samples, rgb);
        buckets.set(key, nearest);
      }
      const seed =
        Math.imul(x + 131, 374761393) ^ Math.imul(y + 371, 668265263);
      const sample =
        nearest.near[((seed ^ (seed >>> 13)) >>> 0) % nearest.near.length];
      const amount = Math.min(1, nearest.strength / Math.max(1, sample.energy));
      for (let j = Math.max(0, -y); j < Math.min(side, height - y); j++) {
        const wy = 1 - Math.abs((j + 0.5 - stride) / stride);
        for (let i = Math.max(0, -x); i < Math.min(side, width - x); i++) {
          const p = (y + j) * width + x + i,
            o = p * channels;
          const diff = Math.max(
            Math.abs(sample.color[0] - data[o]),
            Math.abs(sample.color[1] - data[o + 1]),
            Math.abs(sample.color[2] - data[o + 2])
          );
          const affinity = Math.max(0, 1 - diff / 52);
          paper[p] +=
            wy *
            (1 - Math.abs((i + 0.5 - stride) / stride)) *
            affinity *
            amount *
            sample.detail[j * side + i];
        }
      }
    }
  const out = Buffer.from(data);
  for (let p = 0; p < paper.length; p++) {
    const o = p * channels;
    if (channels === 4 && !data[o + 3]) continue;
    const line = light(
      data[o] - softened[o],
      data[o + 1] - softened[o + 1],
      data[o + 2] - softened[o + 2]
    );
    const texture = paper[p] * Math.max(0, 1 - Math.abs(line) / 22);
    // Reinforce the source's own drawn edges at their original coordinates.
    const correction = clamp(line * 0.28, 8) + texture * 1.18;
    for (let c = 0; c < 3; c++)
      out[o + c] = Math.max(
        0,
        Math.min(255, Math.round(data[o + c] + correction))
      );
  }
  return sharp(out, { raw: { width, height, channels } }).png().toBuffer();
}

export async function matchBookInk(
  references: Uint8Array[],
  target: Uint8Array
) {
  if (!references.length || references.length > 3)
    throw Error("请选择一至三张画风参考图。");
  const palettes = [],
    samples: Sample[] = [];
  for (const bytes of references) {
    palettes.push(await readBookPalette(bytes));
    samples.push(...(await inkSamples(bytes)));
  }
  if (!samples.length)
    throw Error("参考图里找不到可用的笔触样本，请换一张清晰的参考图。");
  const graded = await gradeToBookPalettes(palettes, target);
  const image = await decodeImage(graded);
  const softened = await sharp(graded).blur(1.2).raw().toBuffer();
  return applyInk(image, samples, softened);
}
