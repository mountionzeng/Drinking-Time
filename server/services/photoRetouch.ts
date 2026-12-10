import sharp from "sharp";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import type { PhotoRetouch } from "../../shared/bookPhotoRetouch";
import type { PictureRegion } from "../../shared/chatPictureRegion";
import { restoreImageDetails, type DetailRegions } from "./restoreImageDetails";

type Shape = { width: number; height: number };
type Face = [number, number, number, number];
const requireDetector = createRequire(import.meta.url);
const scanFaces = `
  import {workerData,parentPort} from "node:worker_threads";
  import {createRequire} from "node:module";
  const {detector,rgba,width,height}=workerData;
  const boxes=createRequire(detector)(detector).runFaceDetector(rgba,width,height,{minsize:15,maxsize:Math.min(width,height),scalefactor:1.09,shiftfactor:.045});
  parentPort.postMessage(boxes);
`;

function pixelBox(r: PictureRegion, size: Shape) {
  const left = Math.floor(r.left * size.width),
    top = Math.floor(r.top * size.height);
  const width = Math.ceil(r.right * size.width) - left,
    height = Math.ceil(r.bottom * size.height) - top;
  if (Math.min(width, height) < 2)
    throw Error("选区过小，请在图标的大图里重新框选。");
  return { left, top, width, height };
}
async function faceBoxes(bytes: Uint8Array) {
  const { info, data } = await sharp(bytes)
    .resize({ width: 720, height: 720, fit: "inside" })
    .normalise()
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const found = await new Promise<Face[]>((resolve, reject) => {
    const worker = new Worker(
      new URL("data:text/javascript," + encodeURIComponent(scanFaces)),
      {
        execArgv: [],
        workerData: {
          detector: requireDetector.resolve("face-detector-self-contained"),
          rgba: data,
          width: info.width,
          height: info.height,
        },
      }
    );
    const timeout = setTimeout(() => {
      reject(Error("人脸定位超时，请框选需要恢复的五官。"));
      void worker.terminate();
    }, 20000);
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => {
      clearTimeout(timeout);
      reject(Error("人脸定位未完成，请在两张图上框选。"));
    });
  });
  return found
    .filter(f => f[3] > 12)
    .map(([y, x, s, score]) => ({
      x: x / info.width,
      y: y / info.height,
      w: s / info.width,
      h: s / info.height,
      score,
    }));
}
type Detection = Awaited<ReturnType<typeof faceBoxes>>[number];
function rankedMatches(face: Detection, others: Detection[]) {
  return others
    .map(other => ({
      other,
      d: Math.hypot((face.x - other.x) / face.w, (face.y - other.y) / face.h),
    }))
    .filter(
      ({ other, d }) => d < 0.78 && Math.abs(Math.log(face.w / other.w)) < 0.35
    )
    .sort((a, b) => a.d - b.d);
}
export function pairPhotoFaces(source: Detection[], target: Detection[]) {
  const pairs: Array<readonly [Detection, Detection]> = [];
  for (const a of source) {
    const [first, next] = rankedMatches(a, target);
    if (
      !first ||
      Math.max(a.score, first.other.score) < 42 ||
      (next && next.d - first.d < 0.28)
    )
      continue;
    const [back, alternate] = rankedMatches(first.other, source);
    if (back?.other === a && (!alternate || alternate.d - back.d > 0.28))
      pairs.push([a, first.other] as const);
  }
  if (
    !pairs.length ||
    pairs.length > 12 ||
    source.some(f => f.score > 70 && !pairs.some(([a]) => a === f)) ||
    target.some(f => f.score > 70 && !pairs.some(([, b]) => b === f))
  )
    throw Error(
      "两张图的人脸位置无法可靠对应。请在原照和待改图上分别框选同一个人的脸，再发送。"
    );
  return pairs;
}
function faceRegion(f: Detection): PictureRegion {
  return {
    left: Math.max(0, f.x - f.w * 0.47),
    top: Math.max(0, f.y - f.h * 0.57),
    right: Math.min(1, f.x + f.w * 0.47),
    bottom: Math.min(1, f.y + f.h * 0.53),
  };
}

// Grow contiguous background from the selected patch (or the upper edge). Work on a
// bounded grid; disconnected light patches on faces and clothes never join the mask.
async function tintBackground(
  reference: Uint8Array,
  target: Uint8Array,
  plan: PhotoRetouch
) {
  const input = sharp(target).removeAlpha().toColourspace("srgb");
  const { info, data } = await input
    .clone()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const grid = await input
    .clone()
    .resize({
      width: 240,
      height: 240,
      fit: "inside",
      withoutEnlargement: true,
    })
    .median(3)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = grid.info;
  const box = plan.targetRegion
    ? pixelBox(plan.targetRegion, { width: w, height: h })
    : { left: 0, top: 0, width: w, height: h };
  const seeds = plan.targetRegion
    ? [
        [
          box.left + Math.floor(box.width / 2),
          box.top + Math.floor(box.height / 2),
        ],
      ]
    : [
        [Math.floor(w * 0.15), 1],
        [Math.floor(w * 0.5), 1],
        [Math.floor(w * 0.85), 1],
      ];
  const mask = Buffer.alloc(w * h);
  for (const [sx, sy] of seeds) {
    const seed = sy * w + sx;
    const visited = new Set<number>([seed]);
    const queue = [seed];
    for (let n = 0; n < queue.length; n++) {
      const i = queue[n],
        x = i % w,
        y = Math.floor(i / w);
      const distance = Math.hypot(
        ...[0, 1, 2].map(c => grid.data[i * 3 + c] - grid.data[seed * 3 + c])
      );
      if (distance > 49) continue;
      mask[i] = 255;
      if (x > box.left) add(i - 1);
      if (x + 1 < box.left + box.width) add(i + 1);
      if (y > box.top) add(i - w);
      if (y + 1 < box.top + box.height) add(i + w);
    }
    function add(i: number) {
      if (!visited.has(i)) {
        visited.add(i);
        queue.push(i);
      }
    }
  }
  const fraction = mask.reduce((n, c) => n + Number(c > 0), 0) / (w * h);
  if (
    fraction < 0.001 ||
    (!plan.targetRegion && (fraction < 0.03 || fraction > 0.52))
  )
    throw Error(
      "背景边界不够清楚。请在待改图上框选天空或墙面，再说明想要的颜色。"
    );
  const alpha = await sharp(mask, { raw: { width: w, height: h, channels: 1 } })
    .resize(info.width, info.height, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer();
  const ref = sharp(reference);
  if (plan.sourceRegion) {
    const size = await ref.metadata();
    ref.extract(
      pixelBox(plan.sourceRegion, { width: size.width!, height: size.height! })
    );
  }
  const destination =
    plan.sourceRegion && plan.targetRegion
      ? pixelBox(plan.targetRegion, info)
      : { left: 0, top: 0, width: info.width, height: info.height };
  const paired = plan.sourceRegion && plan.targetRegion;
  const aligned = ref.resize(destination.width, destination.height, {
    fit: "fill",
  });
  const light = await (
    paired
      ? aligned.median(3)
      : aligned.blur(Math.max(1, Math.min(info.width, info.height) * 0.016))
  )
    .greyscale()
    .raw()
    .toBuffer();
  const rgb =
    plan.color && [1, 3, 5].map(k => parseInt(plan.color!.slice(k, k + 2), 16));
  const luma = (r: number, g: number, b: number) =>
    0.299 * r + 0.587 * g + 0.114 * b;
  for (let i = 0; i < alpha.length; i++) {
    if (!alpha[i]) continue;
    const j = i * 3,
      current = luma(data[j], data[j + 1], data[j + 2]);
    const dx = (i % info.width) - destination.left,
      dy = Math.floor(i / info.width) - destination.top;
    if (dx < 0 || dy < 0 || dx >= destination.width || dy >= destination.height)
      continue;
    const delta = light[dy * destination.width + dx] - current;
    const value =
      current + 0.65 * (paired ? delta : Math.max(-32, Math.min(32, delta)));
    for (let c = 0; c < 3; c++) {
      const tint = rgb
        ? rgb[c] - luma(rgb[0], rgb[1], rgb[2])
        : 0.65 * (data[j + c] - current);
      data[j + c] = Math.round(
        Math.max(
          0,
          Math.min(
            255,
            data[j + c] + ((value + tint - data[j + c]) * alpha[i]) / 255
          )
        )
      );
    }
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

async function cleanSpecks(canvas: Uint8Array, region?: PictureRegion) {
  const input = sharp(canvas).toColourspace("srgb").removeAlpha();
  const { info, data } = await input
    .clone()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const median = await input.clone().median(5).raw().toBuffer();
  const before = Buffer.from(data);
  const box = region
    ? pixelBox(region, info)
    : { left: 0, top: 0, width: info.width, height: info.height };
  let changed = 0;
  for (let y = box.top; y < box.top + box.height; y++)
    for (let x = box.left; x < box.left + box.width; x++) {
      const i = (y * info.width + x) * 3;
      if (![0, 1, 2].every(c => before[i + c] - median[i + c] > 42)) continue;
      // An extended bright stroke or rim reaches the outer ring. Keep it intact.
      let connected = false;
      for (let dy = -3; dy <= 3 && !connected; dy++)
        for (let dx = -3; dx <= 3; dx++) {
          if (
            Math.max(Math.abs(dx), Math.abs(dy)) !== 3 ||
            x + dx < 0 ||
            y + dy < 0 ||
            x + dx >= info.width ||
            y + dy >= info.height
          )
            continue;
          const j = ((y + dy) * info.width + x + dx) * 3;
          if ([0, 1, 2].every(c => before[j + c] > before[i + c] - 32)) {
            connected = true;
            break;
          }
        }
      if (!connected) {
        median.copy(data, i, i, i + 3);
        changed++;
      }
    }
  if (!changed) throw Error("选定范围内没有检测到孤立亮点。");
  return sharp(data, { raw: info }).png().toBuffer();
}

export async function retouchPhoto(
  reference: Uint8Array,
  target: Uint8Array,
  plan: PhotoRetouch
) {
  const normal = (b: Uint8Array) =>
    sharp(b, { limitInputPixels: 4096 * 4096 })
      .rotate()
      .toColourspace("srgb")
      .png()
      .toBuffer();
  const [source, base] = await Promise.all([normal(reference), normal(target)]);
  let canvas: Uint8Array = base;
  if (plan.background) canvas = await tintBackground(source, canvas, plan);
  if (plan.faces) {
    const [a, b] = await Promise.all([
      sharp(source).metadata(),
      sharp(canvas).metadata(),
    ]);
    let regions: DetailRegions;
    if (plan.sourceRegion || plan.targetRegion) {
      if (!plan.sourceRegion || !plan.targetRegion)
        throw Error("请在原照和待改图上分别框选同一张脸。");
      regions = [
        {
          source: pixelBox(plan.sourceRegion, a),
          target: pixelBox(plan.targetRegion, b),
        },
      ];
    } else {
      const [one, two] = await Promise.all([
        faceBoxes(source),
        faceBoxes(canvas),
      ]);
      regions = pairPhotoFaces(one, two).map(([x, y]) => ({
        source: pixelBox(faceRegion(x), a),
        target: pixelBox(faceRegion(y), b),
      }));
    }
    canvas = await restoreImageDetails(source, canvas, regions);
  }
  if (plan.specks) {
    try {
      canvas = await cleanSpecks(canvas, plan.targetRegion);
    } catch (error) {
      if (
        (!plan.faces && !plan.background) ||
        !(error instanceof Error) ||
        !error.message.includes("没有检测到")
      )
        throw error;
    }
  }
  return canvas;
}
