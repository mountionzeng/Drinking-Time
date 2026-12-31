import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MAX_SOURCE_BYTES = 200 * 1024 * 1024;
const MAX_DURATION_SEC = 45;
const FFMPEG_TIMEOUT_MS = 60_000;
const FFPROBE_TIMEOUT_MS = 10_000;

const inFlight = new Map<string, Promise<string>>();

export function reverseProxyCachePath(sourcePath: string): string {
  const dir = path.dirname(sourcePath);
  const name = path.parse(sourcePath).name;
  return path.join(dir, "reverse-cache", `${name}-rev.mp4`);
}

export function isReverseProxyFresh(
  sourceStat: Pick<fs.Stats, "mtimeMs">,
  cacheStat: Pick<fs.Stats, "size" | "mtimeMs">
): boolean {
  return cacheStat.size > 0 && cacheStat.mtimeMs >= sourceStat.mtimeMs;
}

async function probeSourceForReverse(
  sourcePath: string
): Promise<{ hasAudio: boolean; durationSec: number }> {
  const [durationResult, audioResult] = await Promise.all([
    execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        sourcePath,
      ],
      { timeout: FFPROBE_TIMEOUT_MS }
    ),
    execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        sourcePath,
      ],
      { timeout: FFPROBE_TIMEOUT_MS }
    ),
  ]);
  const durationSec = Number.parseFloat(durationResult.stdout.trim());
  const hasAudio = audioResult.stdout.trim().length > 0;
  return { hasAudio, durationSec };
}

async function generateReversedProxy(
  sourcePath: string,
  cachePath: string
): Promise<string> {
  const { hasAudio, durationSec } = await probeSourceForReverse(sourcePath);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error("无法读取视频时长，跳过倒放代理生成");
  }
  if (durationSec > MAX_DURATION_SEC) {
    throw new Error(
      `视频时长 ${durationSec.toFixed(1)}s 超过倒放代理上限 ${MAX_DURATION_SEC}s`
    );
  }

  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  const tmpPath = `${cachePath}.${process.pid}.${Date.now()}.tmp.mp4`;
  const args = hasAudio
    ? [
        "-y",
        "-i",
        sourcePath,
        "-map",
        "0:v:0",
        "-vf",
        "reverse",
        "-map",
        "0:a:0",
        "-af",
        "areverse",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-g",
        "15",
        "-keyint_min",
        "15",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        tmpPath,
      ]
    : [
        "-y",
        "-i",
        sourcePath,
        "-map",
        "0:v:0",
        "-vf",
        "reverse",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-g",
        "15",
        "-keyint_min",
        "15",
        "-movflags",
        "+faststart",
        tmpPath,
      ];

  try {
    await execFileAsync("ffmpeg", args, { timeout: FFMPEG_TIMEOUT_MS });
    fs.renameSync(tmpPath, cachePath);
    return cachePath;
  } catch (error) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // best-effort temp cleanup
    }
    throw error;
  }
}

/**
 * 为倒放预览按需生成并缓存密集关键帧（GOP 15）的 H.264 倒放代理文件，
 * 使浏览器可直接走原生正向 video.play()，避免长 GOP 单关键帧反向 seek 卡顿。
 */
export async function ensureReversedVideoProxy(
  sourcePath: string
): Promise<string> {
  const sourceStat = fs.statSync(sourcePath);
  if (sourceStat.size <= 0 || sourceStat.size > MAX_SOURCE_BYTES) {
    throw new Error("源视频大小超出倒放代理支持范围");
  }
  const cachePath = reverseProxyCachePath(sourcePath);
  try {
    const cacheStat = fs.statSync(cachePath);
    if (isReverseProxyFresh(sourceStat, cacheStat)) {
      return cachePath;
    }
  } catch {
    // cache miss
  }

  const existing = inFlight.get(cachePath);
  if (existing) return existing;

  const task = generateReversedProxy(sourcePath, cachePath).finally(() => {
    inFlight.delete(cachePath);
  });
  inFlight.set(cachePath, task);
  return task;
}
