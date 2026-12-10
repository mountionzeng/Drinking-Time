import { materializeImageInput } from "./imageAssets";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { VideoTake } from "../../drizzle/schema";
import type { ImageAsset } from "../../shared/imageAsset";
import type {
  LocalCameraMotion,
  VideoRenderDecision,
} from "../../shared/videoMotionPolicy";
import {
  createVideoTakeIdempotently,
  getVideoTakeById,
  updateVideoTake,
} from "../db";
import { localImagePathForUrl } from "./imageAssets";
import { localVideoDir } from "./videoMedia";
import { bookPictureCutModel, type BookPictureCutPlan } from "./bookPictureCutPreview";

const LOCAL_MOTION_MODEL = "ffmpeg-camera-transform-v1";
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

function hashParts(
  ...parts: Array<string | number | null | undefined>
): string {
  const hash = createHash("sha256");
  for (const part of parts) {
    hash.update(String(part ?? ""));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 32);
}

function numberArg(value: number): string {
  return Number(value.toFixed(6)).toString();
}

function interpolation(start: number, end: number, frames: number): string {
  if (Math.abs(start - end) < 0.000001) return numberArg(start);
  return `${numberArg(start)}+(${numberArg(end - start)})*on/${Math.max(1, frames - 1)}`;
}

function cameraFilter(input: { motion: LocalCameraMotion; aspectRatio?: string; size: number; fps: number; frames: number }) {
  const { size, fps, frames } = input;
  const width = input.aspectRatio==="16:9" ? Math.round(size*16/9/2)*2 : size;
  const height = input.aspectRatio==="9:16" ? Math.round(size*16/9/2)*2 : size;
  const zoom = interpolation(
    input.motion.zoomStart,
    input.motion.zoomEnd,
    frames
  );
  const panX = interpolation(
    input.motion.panStartX,
    input.motion.panEndX,
    frames
  );
  const panY = interpolation(
    input.motion.panStartY,
    input.motion.panEndY,
    frames
  );
  return [
    input.aspectRatio ? `scale=${width}:${height}:force_original_aspect_ratio=decrease` : `scale=${size}:${size}:force_original_aspect_ratio=increase`,
    input.aspectRatio ? `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2` : `crop=${size}:${size}`,
    `zoompan=z='${zoom}':x='(iw-iw/zoom)*(0.5+(${panX})*0.5)':y='(ih-ih/zoom)*(0.5+(${panY})*0.5)':d=1:s=${width}x${height}:fps=${fps}`,
    "format=yuv420p",
    "setsar=1",
  ].join(",");
}

function stillInput(file: string, fps: number) {
  return ["-loop", "1", "-framerate", String(fps), "-i", file];
}

function localVideoOutput(outputPath: string, frames: number) {
  return [
    "-frames:v",
    String(frames),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "18",
    "-movflags",
    "+faststart",
    outputPath,
  ];
}

export function buildLocalMotionFfmpegArgs(input: {
  imagePath: string;
  outputPath: string;
  durationSec: number;
  motion: LocalCameraMotion;
  aspectRatio?: string;
  size?: number;
  fps?: number;
}): string[] {
  const fps = input.fps ?? 30;
  const frames = Math.max(1, Math.round(input.durationSec * fps));
  const filter = cameraFilter({ ...input, size: input.size ?? 1080, fps, frames });
  return ["-y", ...stillInput(input.imagePath, fps), "-vf", filter, ...localVideoOutput(input.outputPath, frames)];
}

const hold: LocalCameraMotion = { kind: "hold", zoomStart: 1, zoomEnd: 1, panStartX: 0, panStartY: 0, panEndX: 0, panEndY: 0 };

export function buildBookPictureCutFfmpegArgs(input: {
  firstPath: string; secondPath: string; outputPath: string; aspectRatio: string;
  durationSec: number; atSec: number; firstCamera: BookPictureCutPlan["firstCamera"]; size?: number;
}): string[] {
  const fps = 30;
  const size = input.size ?? 1080;
  const firstFrames = Math.round(input.atSec * fps);
  const totalFrames = Math.round(input.durationSec * fps);
  if (!Number.isFinite(totalFrames) || !(firstFrames > 0 && firstFrames < totalFrames)) throw new Error("切换时间必须在镜头时长内。");
  const motions = [input.firstCamera === "push" ? { ...hold, kind: "zoom" as const, zoomEnd: 1.08 } : hold, hold];
  const filter = [firstFrames, totalFrames - firstFrames].map((frames, index) =>
    `[${index}:v]${cameraFilter({ ...input, size, fps, frames, motion: motions[index] })},trim=end_frame=${frames},setpts=PTS-STARTPTS[v${index}]`
  ).concat("[v0][v1]concat=n=2:v=1:a=0[out]").join(";");
  return ["-y", ...stillInput(input.firstPath, fps), ...stillInput(input.secondPath, fps), "-filter_complex_threads", "1",
    "-filter_complex", filter, "-map", "[out]", ...localVideoOutput(input.outputPath, totalFrames)];
}

async function runFfmpeg(args: string[], timeoutMs = 120_000): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.env.FFMPEG_PATH ?? "ffmpeg", args, {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error("本地镜头渲染超时"));
    }, timeoutMs);
    child.stderr.on("data", chunk => {
      stderr = `${stderr}${String(chunk)}`.slice(-12_000);
    });
    child.on("error", error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `ffmpeg 退出码 ${code}`));
    });
  });
}

function dataUrlBytes(value: string): Uint8Array | null {
  const match = value.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!match) return null;
  const bytes = match[2]
    ? Buffer.from(match[3], "base64")
    : Buffer.from(decodeURIComponent(match[3]), "utf8");
  return new Uint8Array(bytes);
}

async function prepareImagePath(imageUrl: string): Promise<{
  imagePath: string;
  cleanup: () => Promise<void>;
}> {
  const localPath = localImagePathForUrl(imageUrl);
  if (localPath) {
    await fs.promises.access(localPath);
    return { imagePath: localPath, cleanup: async () => undefined };
  }
  const temporaryDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "xiaozhuo-local-motion-")
  );
  try {
    let bytes = dataUrlBytes(imageUrl);
    if (!bytes && /^https?:\/\//i.test(imageUrl)) {
      const response = await fetch(imageUrl);
      if (!response.ok) {
        throw new Error(`本地渲染读取图片失败 HTTP ${response.status}`);
      }
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    if (!bytes || bytes.byteLength <= 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new Error("本地渲染图片为空、过大或格式不受支持");
    }
    const imagePath = path.join(temporaryDir, "source-image");
    await fs.promises.writeFile(imagePath, bytes);
    return {
      imagePath,
      cleanup: () =>
        fs.promises.rm(temporaryDir, { recursive: true, force: true }),
    };
  } catch (error) {
    await fs.promises.rm(temporaryDir, { recursive: true, force: true });
    throw error;
  }
}

function snapshotRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function isLocalMotionVideoTake(take: Pick<VideoTake, "provider">) {
  return take.provider === "local-ffmpeg";
}

export async function createLocalMotionVideoTake(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  sourceImage: Pick<ImageAsset, "id" | "imageUrl">;
  promptCompilationId: number | null;
  prompt: string;
  subtitle?: string | null;
  durationSec: number;
  aspectRatio?: string;
  decision: VideoRenderDecision;
  rerenderRequestId?: string;
  colorReveal?: {id:number;imageUrl:string;fingerprint:string};
  pictureCut?: BookPictureCutPlan & { quoteFingerprint: string };
}): Promise<
  | { status: "ok"; take: VideoTake }
  | { status: "error"; error: string; take?: VideoTake }
> {
  const cut = input.pictureCut;
  const color=input.colorReveal;
  if (!cut && !color && (input.decision.strategy !== "local-transform" || !input.decision.localMotion)) {
    return { status: "error", error: "当前镜头不符合本地变换条件" };
  }
  const idempotencyKey = `local-motion:${hashParts(
    input.storyId,
    input.stableShotId,
    input.sourceImage.id,
    color?.fingerprint ?? input.prompt,
    input.durationSec,
    ...(input.aspectRatio ? [input.aspectRatio] : []),
    JSON.stringify(input.decision.localMotion),
    ...(cut ? [cut.quoteFingerprint] : []),
    input.rerenderRequestId
  )}`;
  const reserved = await createVideoTakeIdempotently({
    storyId: input.storyId,
    userId: input.userId,
    stableShotId: input.stableShotId,
    sourceImageId: input.sourceImage.id,
    promptCompilationId: input.promptCompilationId,
    status: "processing",
    taskId: null,
    provider: "local-ffmpeg",
    model: color ? "ffmpeg-photo-color-v1" : cut ? bookPictureCutModel : LOCAL_MOTION_MODEL,
    prompt: input.prompt,
    subtitle: input.subtitle ?? null,
    durationSec: input.durationSec,
    aspectRatio: input.aspectRatio ?? "1:1",
    videoKey: null,
    videoUrl: null,
    errorMessage: null,
    parameterSnapshot: {
      kind: color ? "photo-color-reveal" : cut ? "book-picture-cut-preview" : "local-camera-motion",
      version: 1,
      renderStrategy: input.decision.strategy,
      renderReason: input.decision.reason,
      localMotion: input.decision.localMotion,
      estimatedCny: 0,
      rerenderRequestId: input.rerenderRequestId,
      ...(color && {colorFingerprint:color.fingerprint,sourceImageIds:[input.sourceImage.id,color.id]}),
      ...(cut ? { quoteFingerprint: cut.quoteFingerprint, atSec: cut.atSec, firstCamera: cut.firstCamera, sourceImageIds: [input.sourceImage.id, cut.secondImage.id] } : {}),
    },
    idempotencyKey,
    extractionCapability: "unavailable",
  });
  if (!reserved.created) {
    if (cut && reserved.take.status === "failed") return { status: "error", error: reserved.take.errorMessage ?? "本地切换预览失败。", take: reserved.take };
    if (reserved.take.status !== "failed") return { status: "ok", take: reserved.take };
  }

  const take = reserved.take;
  const videoKey = `take-${take.id}.mp4`;
  const outputPath = path.join(localVideoDir(), videoKey);
  const temporaryOutput = path.join(localVideoDir(), `local-${take.id}-${randomUUID()}.mp4`);
  let prepared: Awaited<ReturnType<typeof prepareImagePath>> | null = null;
  let second: Awaited<ReturnType<typeof prepareImagePath>> | null = null;
  try {
    await fs.promises.mkdir(localVideoDir(), { recursive: true });
    prepared = await prepareImagePath(await materializeImageInput(input.sourceImage.imageUrl, input.userId));
    if (color) {
      second = await prepareImagePath(await materializeImageInput(color.imageUrl,input.userId));
      const progress = `min(1,max(0,(T-0.4)/${input.durationSec-0.8}))`;
      const chroma = `128+(B-128)*${progress}`;
      const filter = `[0:v]format=yuv444p[a];[1:v]format=yuv444p[b];[a][b]blend=c0_expr=A:c1_expr='${chroma}':c2_expr='${chroma}',format=yuv420p[out]`;
      await runFfmpeg(["-y",...stillInput(prepared.imagePath,30),...stillInput(second.imagePath,30),"-filter_complex_threads","1",
        "-filter_complex",filter,"-map","[out]",...localVideoOutput(temporaryOutput,input.durationSec*30)]);
    } else if (cut) {
      second = await prepareImagePath(await materializeImageInput(cut.secondImage.imageUrl, input.userId));
      await runFfmpeg(buildBookPictureCutFfmpegArgs({ firstPath: prepared.imagePath, secondPath: second.imagePath,
        outputPath: temporaryOutput, durationSec: input.durationSec, aspectRatio: input.aspectRatio ?? "1:1", atSec: cut.atSec, firstCamera: cut.firstCamera }));
    } else {
      await runFfmpeg(buildLocalMotionFfmpegArgs({
        imagePath: prepared.imagePath,
        outputPath: temporaryOutput,
        durationSec: input.durationSec,
        motion: input.decision.localMotion!,
        aspectRatio: input.aspectRatio,
      }));
    }
    await fs.promises.rename(temporaryOutput, outputPath);
    const updated = await updateVideoTake(take.id, input.userId, {
      status: "available",
      videoKey,
      videoUrl: `/api/videos/${videoKey}`,
      errorMessage: null,
      extractionCapability: "available",
    });
    return { status: "ok", take: updated ?? take };
  } catch (error) {
    await fs.promises.rm(outputPath, { force: true }).catch(() => undefined);
    const message = error instanceof Error ? error.message : "本地镜头渲染失败";
    const failed = await updateVideoTake(take.id, input.userId, {
      status: "failed",
      errorMessage: message,
    });
    return { status: "error", error: message, take: failed ?? take };
  } finally {
    await fs.promises.rm(temporaryOutput, { force: true }).catch(() => undefined);
    await prepared?.cleanup().catch(() => undefined);
    await second?.cleanup().catch(() => undefined);
  }
}

export async function refreshLocalMotionVideoTake(
  take: VideoTake,
  userId: number
): Promise<
  { status: "ok"; take: VideoTake } | { status: "error"; error: string }
> {
  const current = await getVideoTakeById(take.id, userId);
  if (!current || !isLocalMotionVideoTake(current)) {
    return { status: "error", error: "本地镜头任务不存在或无权操作" };
  }
  if (current.status === "available" || current.status === "failed") {
    return { status: "ok", take: current };
  }
  const videoKey = current.videoKey ?? `take-${current.id}.mp4`;
  try {
    await fs.promises.access(path.join(localVideoDir(), videoKey));
    const updated = await updateVideoTake(current.id, userId, {
      status: "available",
      videoKey,
      videoUrl: `/api/videos/${videoKey}`,
      extractionCapability: "available",
      errorMessage: null,
      parameterSnapshot: {
        ...snapshotRecord(current.parameterSnapshot),
        recoveredAt: new Date().toISOString(),
      },
    });
    return { status: "ok", take: updated ?? current };
  } catch {
    return { status: "ok", take: current };
  }
}
