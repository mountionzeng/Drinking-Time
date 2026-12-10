import sharp from "sharp";
import type { PrintCleanup } from "../../shared/printCleanup";
import type { PictureRegion } from "../../shared/chatPictureRegion";
import { eraseRegionPixels } from "./localRegionErase";

type Plane = { data: Buffer; width: number; height: number };
const median = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const pixel = (p: Plane, x: number, y: number) => (y * p.width + x) * 3;

/** A paper margin has a consistent transition on all four sides, even across a textured illustration. */
function paperBounds(p: Plane) {
  const colors: number[][] = [];
  function depth(vertical: boolean, reverse: boolean) {
    const length = vertical ? p.height : p.width,
      span = vertical ? p.width : p.height;
    const depths: number[] = [],
      samples: number[][] = [[], [], []];
    for (let i = 4; i < 96; i++) {
      const pos = Math.floor((i * span) / 100);
      const at = (n: number) => {
        const d = reverse ? length - 1 - n : n;
        return vertical ? pixel(p, pos, d) : pixel(p, d, pos);
      };
      const outer = at(1);
      for (let c = 0; c < 3; c++) samples[c].push(p.data[outer + c]);
      let run = 0;
      for (let n = 2; n < Math.min(length * 0.1, 180); n++) {
        const off = at(n);
        const diff = Math.max(
          ...[0, 1, 2].map(c => Math.abs(p.data[outer + c] - p.data[off + c]))
        );
        run = diff > 45 ? run + 1 : 0;
        if (run === 3) {
          depths.push(n - 2);
          break;
        }
      }
    }
    colors.push(samples.map(median));
    if (depths.length < 65) return;
    const middle = median(depths),
      tolerance = Math.max(2, Math.ceil(length * 0.004));
    if (
      middle < 3 ||
      depths.filter(d => Math.abs(d - middle) <= tolerance).length < 65
    )
      return;
    return middle + tolerance;
  }
  const left = depth(false, false),
    right = depth(false, true),
    top = depth(true, false),
    bottom = depth(true, true);
  if (
    left === undefined ||
    right === undefined ||
    top === undefined ||
    bottom === undefined ||
    colors.some(color => color.some((v, i) => Math.abs(v - colors[0][i]) > 30))
  )
    return;
  return {
    left,
    top,
    width: p.width - left - right,
    height: p.height - top - bottom,
  };
}

/** Locate isolated rows/columns of ink on a quiet corner. A mark crossing into the scene is ambiguous. */
function cornerInscriptions(p: Plane) {
  const regions: PictureRegion[] = [];
  const w = Math.floor(p.width * 0.16),
    h = Math.floor(p.height * 0.29);
  for (const x of [0, p.width - w])
    for (const y of [0, p.height - h]) {
      const samples: number[][] = [[], [], []];
      for (let j = 0; j < h; j += 4)
        for (let i = 0; i < w; i += 4) {
          const off = pixel(p, x + i, y + j);
          for (let c = 0; c < 3; c++) samples[c].push(p.data[off + c]);
        }
      const bg = samples.map(median);
      let left = w,
        right = -1,
        top = h,
        bottom = -1,
        ink = 0,
        quiet = 0;
      const rows = new Uint32Array(h),
        cols = new Uint32Array(w);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const off = pixel(p, x + i, y + j);
          const dr = bg[0] - p.data[off],
            dg = bg[1] - p.data[off + 1],
            db = bg[2] - p.data[off + 2];
          const distance = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
          if (distance < 22) quiet++;
          if (Math.max(dr, dg, db) < 28 || dr + dg + db < 36) continue;
          ink++;
          rows[j]++;
          cols[i]++;
          left = Math.min(i, left);
          right = Math.max(i, right);
          top = Math.min(j, top);
          bottom = Math.max(j, bottom);
        }
      const bw = right - left + 1,
        bh = bottom - top + 1;
      if (
        quiet < 0.88 * w * h ||
        ink < 25 ||
        left < 3 ||
        top < 3 ||
        right >= w - 3 ||
        bottom >= h - 3 ||
        Math.max(bw, bh) < 2.5 * Math.min(bw, bh) ||
        ink / (bw * bh) > 0.6
      )
        continue;
      const sequence =
        bh > bw ? rows.slice(top, bottom + 1) : cols.slice(left, right + 1);
      const runs = sequence.reduce(
        (n, v, i) => n + (v > 0 && (i === 0 || sequence[i - 1] === 0) ? 1 : 0),
        0
      );
      if (runs < 3) continue;
      const pad = 3;
      regions.push({
        left: (x + left - pad) / p.width,
        top: (y + top - pad) / p.height,
        right: (x + right + pad + 1) / p.width,
        bottom: (y + bottom + pad + 1) / p.height,
      });
    }
  return regions;
}

export async function cleanPrintPixels(bytes: Uint8Array, edit: PrintCleanup) {
  const input = sharp(bytes, { limitInputPixels: 40 * 1024 * 1024 });
  const meta = await input.metadata();
  if (
    (meta.pages ?? 1) > 1 ||
    (meta.hasAlpha && !(await input.clone().stats()).isOpaque)
  )
    throw Error("这张图需要先圈选要清理的位置。");
  const { data, info } = await input
    .rotate()
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  if (Math.min(width, height) < 64)
    throw Error("图像太小，无法可靠定位纸边和题字。");
  const paper = paperBounds({ data, width, height });
  if (edit.border && !paper)
    throw Error("没有可靠识别到四周的纸边。请指定要裁哪一边。");
  const raw = { width, height, channels: 3 as const };
  const area =
    edit.border && paper ? paper : { left: 0, top: 0, width, height };
  let png: Buffer = await sharp(data, { raw }).extract(area).png().toBuffer();
  let removed = 0;
  if (edit.text) {
    const plane = await sharp(png)
      .resize({
        width: 1024,
        height: 1024,
        fit: "inside",
        withoutEnlargement: true,
      })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const regions = cornerInscriptions({
      data: plane.data,
      width: plane.info.width,
      height: plane.info.height,
    });
    for (const region of regions) png = await eraseRegionPixels(png, region);
    removed = regions.length;
    if (!removed && !edit.border)
      throw Error("没有可靠定位到独立的边缘题字。请在引用图上圈出文字。");
  }
  if (edit.border)
    png = await sharp(png)
      .resize(width, height, { fit: "cover", position: "centre" })
      .png()
      .toBuffer();
  return { png, border: edit.border, inscriptions: removed };
}
