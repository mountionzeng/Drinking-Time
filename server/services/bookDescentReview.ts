import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import { locateLocalObjects } from "./localFrameRegions";
import { bookObjectName } from "./bookPictureRelations";

const run = promisify(execFile);
type Observation = { box: number[]; background: Buffer };
const side = 64;

// Use only textured background outside both object boxes. A camera move, cut or ambiguous
// detection makes screen-space height unusable as evidence of the object's physical motion.
function stableBackground(a: Observation, b: Observation) {
  let pixels = 0,
    total = 0;
  const inside = (box: number[], x: number, y: number) =>
    x / side >= box[0] - 0.04 &&
    x / side <= box[2] + 0.04 &&
    y / side >= box[1] - 0.04 &&
    y / side <= box[3] + 0.04;
  for (let y = 1; y < side - 1; y++)
    for (let x = 1; x < side - 1; x++) {
      if (inside(a.box, x, y) || inside(b.box, x, y)) continue;
      const i = y * side + x;
      if (
        Math.abs(a.background[i + 1] - a.background[i - 1]) +
          Math.abs(a.background[i + side] - a.background[i - side]) <
        18
      )
        continue;
      pixels++;
      total += Math.abs(a.background[i] - b.background[i]);
    }
  return pixels >= 80 && total / pixels < 10;
}

export function observedDescent(
  samples: Observation[]
): "opposite" | "down" | "uncertain" {
  if (
    samples.length < 3 ||
    !samples.slice(1).every((s, i) => stableBackground(samples[i], s))
  )
    return "uncertain";
  const boxes = samples.map(s => s.box);
  const left = Math.max(...boxes.map(b => b[0])),
    right = Math.min(...boxes.map(b => b[2]));
  if (right - left < 0.45 * Math.min(...boxes.map(b => b[2] - b[0])))
    return "uncertain";
  for (const sign of [-1, 1]) {
    const follows = boxes
      .slice(1)
      .every((box, i) =>
        [1, 3].every(edge => sign * (box[edge] - boxes[i][edge]) > 0.018)
      );
    if (
      follows &&
      [1, 3].every(
        edge => sign * (boxes.at(-1)![edge] - boxes[0][edge]) > 0.075
      )
    )
      return sign === 1 ? "down" : "opposite";
  }
  return "uncertain";
}

const running = new Map<string, Promise<ReturnType<typeof observedDescent>>>();
const completed = new Map<string, ReturnType<typeof observedDescent>>();
export function reviewBookDescent(
  file: string,
  start: number,
  duration: number,
  subject: string,
  scope: string
) {
  const key = JSON.stringify([file, start, duration, subject, scope]);
  const cached = completed.get(key);
  if (cached) return Promise.resolve(cached);
  const pending = running.get(key);
  if (pending) return pending;
  const sample = async () => {
    const samples: Observation[] = [];
    for (const offset of [0, 0.4, 1].map(
      f => f * Math.min(1.25, duration / 3)
    )) {
      const { stdout } = await run(
        process.env.FFMPEG_PATH || "ffmpeg",
        [
          "-v",
          "error",
          "-ss",
          String(start + offset),
          "-i",
          file,
          "-frames:v",
          "1",
          "-vf",
          "scale=384:384",
          "-c:v",
          "png",
          "-f",
          "image2pipe",
          "pipe:1",
        ],
        { encoding: "buffer", maxBuffer: 2 * 1024 * 1024, timeout: 15000 }
      );
      const [boxes] = await locateLocalObjects(
        stdout,
        [bookObjectName(subject)],
        scope
      );
      if (boxes.length !== 1) return "uncertain" as const;
      samples.push({
        box: boxes[0],
        background: await sharp(stdout)
          .resize(side, side)
          .greyscale()
          .raw()
          .toBuffer(),
      });
    }
    return observedDescent(samples);
  };
  const job = sample()
    .then(value => {
      if (completed.size >= 96)
        completed.delete(completed.keys().next().value!);
      completed.set(key, value);
      return value;
    })
    .finally(() => running.delete(key));
  running.set(key, job);
  return job;
}
