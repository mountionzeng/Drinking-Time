import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { VideoTake } from "../../drizzle/schema";
import { formatComputeQuote } from "../../shared/computeMoney";
import {
  estimateShotVideoCameraPlanCost,
  type ShotVideoCameraSegment,
} from "../../shared/shotVideoCameraPlan";
import {
  isKlingVideoRenderMode,
  SHOT_VIDEO_ASPECT_RATIO,
  type ShotVideoRenderMode,
} from "../../shared/shotDirector";
import { getVideoModelCapability } from "../../shared/videoModelCapabilities";
import {
  createVideoTake,
  getVideoTakeById,
  updateVideoTake,
} from "../repositories/videos";
import { probeVideoFileMetadata } from "./videoConform";
import { probeMediaAudioStream } from "./timelineMediaExport";
import { localVideoDir, materializeVideoUrl } from "./videoMedia";
import { refreshVideoTakeStatus, startShotVideoJob } from "./videoJobs";

const runFile = promisify(execFile);

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

export const isShotCameraSequenceTake = (take: VideoTake): boolean =>
  record(take.parameterSnapshot).kind === "shot-camera-sequence";

export type CameraSequenceSegmentSlot = {
  parentTakeId: number;
  segmentIndex: number;
  segmentCount: number;
  offsetSec: number;
  durationSec: number;
};

/**
 * Resolve which segment slot (1-based index, cumulative offsetSec) a take belongs to
 * inside a `shot-camera-sequence`. Works both from persisted metadata on newly rendered
 * child takes and retroactively by scanning parent takes' `childTakeIds`.
 */
export function resolveCameraSequenceSegmentSlot(
  allTakes: readonly VideoTake[],
  take: VideoTake
): CameraSequenceSegmentSlot | null {
  const snap = record(take.parameterSnapshot);
  const directParent = Number(snap.sequenceParentTakeId);
  const directIndex = Number(snap.sequenceSegmentIndex);
  if (
    Number.isSafeInteger(directParent) &&
    directParent > 0 &&
    Number.isSafeInteger(directIndex) &&
    directIndex > 0
  ) {
    const directCount = Number(snap.sequenceSegmentCount);
    const directOffset = Number(snap.sequenceOffsetSec);
    return {
      parentTakeId: directParent,
      segmentIndex: directIndex,
      segmentCount:
        Number.isSafeInteger(directCount) && directCount >= directIndex
          ? directCount
          : directIndex,
      offsetSec: Number.isFinite(directOffset) && directOffset >= 0 ? directOffset : 0,
      durationSec:
        typeof take.durationSec === "number" && Number.isFinite(take.durationSec) && take.durationSec > 0
          ? take.durationSec
          : 5,
    };
  }

  const takesById = new Map(allTakes.map(t => [t.id, t]));
  const parents = allTakes
    .filter(candidate => isShotCameraSequenceTake(candidate))
    .sort((a, b) => b.id - a.id);

  for (const parent of parents) {
    const pSnap = record(parent.parameterSnapshot);
    const childIds = Array.isArray(pSnap.childTakeIds)
      ? pSnap.childTakeIds.filter((id): id is number => typeof id === "number" && id > 0)
      : [];
    const idx = childIds.indexOf(take.id);
    if (idx < 0) continue;
    const segments = Array.isArray(pSnap.segments)
      ? pSnap.segments.map(seg => record(seg))
      : [];
    let offsetSec = 0;
    for (let j = 0; j < idx; j++) {
      const segDur = Number(segments[j]?.durationSec);
      const childDur = Number(takesById.get(childIds[j]!)?.durationSec);
      offsetSec +=
        Number.isFinite(segDur) && segDur > 0
          ? segDur
          : Number.isFinite(childDur) && childDur > 0
            ? childDur
            : 5;
    }
    const ownSegDur = Number(segments[idx]?.durationSec);
    const durationSec =
      typeof take.durationSec === "number" && Number.isFinite(take.durationSec) && take.durationSec > 0
        ? take.durationSec
        : Number.isFinite(ownSegDur) && ownSegDur > 0
          ? ownSegDur
          : 5;
    return {
      parentTakeId: parent.id,
      segmentIndex: idx + 1,
      segmentCount: childIds.length,
      offsetSec,
      durationSec,
    };
  }
  return null;
}

export type StartShotCameraSequenceInput = {
  storyId: number;
  shotNo: number;
  stableShotId: string;
  renderMode: Extract<ShotVideoRenderMode, "wan-2.7" | "economy" | "kling-4.5-480p" | "kling-4.5-1080p">;
  segments: ShotVideoCameraSegment[];
  sharedSpaceSummary?: string;
  cameraArcSummary?: string;
  subtitle?: string;
  rerenderRequestId?: string;
  costConfirmation: {
    accepted: true;
    estimatedCny: number;
  };
};

export async function startShotCameraSequence(
  input: StartShotCameraSequenceInput,
  userId: number
): Promise<
  | { status: "ok"; take: VideoTake; estimatedCny: number }
  | { status: "error"; error: string; take?: VideoTake }
> {
  if (!input.segments.length || input.segments.length > 4) {
    return { status: "error", error: "视频分段数量须为 1–4 段" };
  }
  const quote = estimateShotVideoCameraPlanCost({
    segments: input.segments,
    renderMode: input.renderMode,
  });
  if (Math.abs(input.costConfirmation.estimatedCny - quote.totalEstimatedCny) > 0.005) {
    return {
      status: "error",
      error: `多段视频费用预估已变化，请重新确认预计 ${formatComputeQuote(quote.totalEstimatedCny)}`,
    };
  }

  const baseReqId = input.rerenderRequestId?.trim() || randomUUID();

  const modelCap = getVideoModelCapability(input.renderMode);
  const isKling = isKlingVideoRenderMode(input.renderMode);
  const maxSegSec = modelCap.maxDurationSec > 10 ? modelCap.maxDurationSec : 8;

  // Single-segment plans stay on the existing single-take path with zero extra wrapper.
  if (input.segments.length === 1) {
    const seg = input.segments[0]!;
    const single = await startShotVideoJob(
      {
        renderMode: input.renderMode,
        storyId: input.storyId,
        shotNo: input.shotNo,
        stableShotId: input.stableShotId,
        imageId: seg.startImageId,
        ...(seg.endImageId ? { nextReferenceImageId: seg.endImageId } : {}),
        ...(input.subtitle ? { subtitle: input.subtitle } : {}),
        prompt: seg.prompt,
        durationSec: Math.max(modelCap.minDurationSec, Math.min(modelCap.maxDurationSec, Math.round(seg.durationSec))),
        directorPromptApproved: true,
        rerenderRequestId: `${baseReqId}:seg-1`,
        allowStoryImageFrame: true,
      },
      userId
    );
    if (single.status !== "ok") {
      return { status: "error", error: single.error, take: single.take };
    }
    return { status: "ok", take: single.take, estimatedCny: quote.totalEstimatedCny };
  }

  const parentIdempotencyKey = createHash("sha256")
    .update(`shot-camera-sequence:${input.storyId}:${input.stableShotId}:${baseReqId}`)
    .digest("hex")
    .slice(0, 32);

  const parent = await createVideoTake({
    storyId: input.storyId,
    userId,
    stableShotId: input.stableShotId,
    sourceImageId: input.segments[0]!.startImageId,
    promptCompilationId: null,
    status: "processing",
    provider: isKling ? "kling" : "302",
    model: isKling ? "kling-4.5-preview" : input.renderMode === "economy" ? "viduq2-turbo" : "wan2.7-i2v",
    prompt: input.cameraArcSummary?.trim() || input.segments.map(s => s.prompt).join(" | ").slice(0, 1000),
    subtitle: input.subtitle ?? null,
    durationSec: quote.totalDurationSec,
    aspectRatio: SHOT_VIDEO_ASPECT_RATIO,
    parameterSnapshot: {
      kind: "shot-camera-sequence",
      renderMode: input.renderMode,
      sharedSpaceSummary: input.sharedSpaceSummary ?? "",
      cameraArcSummary: input.cameraArcSummary ?? "",
      segments: input.segments,
      childTakeIds: [] as number[],
      childStatuses: {} as Record<string, string>,
      estimatedCny: quote.totalEstimatedCny,
    },
    idempotencyKey: parentIdempotencyKey,
    extractionCapability: "unavailable",
  });

  const childTakeIds: number[] = [];
  const childStatuses: Record<string, string> = {};
  let runningOffsetSec = 0;

  for (const seg of input.segments) {
    const clampedDurationSec = Math.max(modelCap.minDurationSec, Math.min(maxSegSec, Math.round(seg.durationSec)));
    const res = await startShotVideoJob(
      {
        renderMode: input.renderMode,
        storyId: input.storyId,
        shotNo: input.shotNo,
        stableShotId: input.stableShotId,
        imageId: seg.startImageId,
        ...(seg.endImageId ? { nextReferenceImageId: seg.endImageId } : {}),
        ...(input.subtitle ? { subtitle: input.subtitle } : {}),
        prompt: seg.prompt,
        durationSec: clampedDurationSec,
        directorPromptApproved: true,
        rerenderRequestId: `${baseReqId}:seg-${seg.index}`,
        allowStoryImageFrame: true,
      },
      userId
    );
    if (res.take?.id) {
      childTakeIds.push(res.take.id);
      childStatuses[String(res.take.id)] = res.take.status;
      await updateVideoTake(res.take.id, userId, {
        parameterSnapshot: {
          ...record(res.take.parameterSnapshot),
          sequenceParentTakeId: parent.id,
          sequenceSegmentIndex: seg.index,
          sequenceSegmentCount: input.segments.length,
          sequenceOffsetSec: runningOffsetSec,
        },
      });
    }
    runningOffsetSec += clampedDurationSec;
    if (res.status !== "ok") {
      const msg = `第 ${seg.index} 段（#${seg.startImageId}${seg.endImageId ? ` → #${seg.endImageId}` : ""}）提交失败：${res.error}`;
      const failed = await updateVideoTake(parent.id, userId, {
        status: "failed",
        errorMessage: msg,
        parameterSnapshot: {
          ...record(parent.parameterSnapshot),
          childTakeIds,
          childStatuses,
        },
      });
      return { status: "error", error: msg, take: failed ?? parent };
    }
  }

  const updated = await updateVideoTake(parent.id, userId, {
    status: "processing",
    parameterSnapshot: {
      ...record(parent.parameterSnapshot),
      childTakeIds,
      childStatuses,
    },
  });
  return { status: "ok", take: updated ?? parent, estimatedCny: quote.totalEstimatedCny };
}

function localFilePathForVideoUrl(videoUrl: string | null | undefined): string | null {
  if (!videoUrl) return null;
  const match = /^\/api\/videos\/([^/?#]+)$/.exec(videoUrl.trim());
  if (!match) return null;
  return path.join(localVideoDir(), path.basename(match[1]));
}

export async function stitchCameraSequenceFiles(input: {
  outputPath: string;
  inputPaths: string[];
}): Promise<{ width: number; height: number; durationSec: number }> {
  if (input.inputPaths.length < 2) {
    throw new Error("至少需要 2 个分段视频才能拼接");
  }
  const metas = await Promise.all(
    input.inputPaths.map(file => probeVideoFileMetadata(file))
  );
  const audioStates = await Promise.all(
    input.inputPaths.map(file => probeMediaAudioStream(file))
  );
  const hasAnyAudio = audioStates.some(state => state === "present");
  const firstMeta = metas[0];
  const width = firstMeta?.width && firstMeta.width > 0 ? firstMeta.width : 960;
  const height = firstMeta?.height && firstMeta.height > 0 ? firstMeta.height : 960;
  const temporary = `${input.outputPath}.${process.pid}.${Date.now()}.tmp.mp4`;
  const videoFilters = input.inputPaths.map(
    (_, i) =>
      `[${i}:v]fps=30,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,setpts=PTS-STARTPTS[v${i}]`
  );
  const filter = hasAnyAudio
    ? [
        ...videoFilters,
        ...input.inputPaths.map((_, i) => {
          const segDur = Math.max(0.1, metas[i]?.durationSec ?? 5);
          return audioStates[i] === "present"
            ? `[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`
            : `anullsrc=r=48000:cl=stereo,atrim=duration=${segDur.toFixed(6)},asetpts=PTS-STARTPTS[a${i}]`;
        }),
        `${input.inputPaths.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${input.inputPaths.length}:v=1:a=1[vout][aout]`,
      ].join(";")
    : `${videoFilters.join(";")};${input.inputPaths.map((_, i) => `[v${i}]`).join("")}concat=n=${input.inputPaths.length}:v=1:a=0[out]`;
  const outputMapAndAudio = hasAnyAudio
    ? ["-map", "[vout]", "-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
    : ["-map", "[out]", "-an"];
  try {
    await runFile(
      process.env.FFMPEG_PATH ?? "ffmpeg",
      [
        "-y",
        ...input.inputPaths.flatMap(file => ["-i", file]),
        "-filter_complex",
        filter,
        ...outputMapAndAudio,
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        temporary,
      ],
      { timeout: 180_000, maxBuffer: 1024 * 1024 }
    );
    const meta = await probeVideoFileMetadata(temporary);
    if (!meta.durationSec || meta.durationSec <= 0) {
      throw new Error("拼接输出时长无效");
    }
    await fs.rename(temporary, input.outputPath);
    return {
      width: meta.width ?? width,
      height: meta.height ?? height,
      durationSec: meta.durationSec,
    };
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

export async function refreshShotCameraSequenceTake(
  take: VideoTake,
  userId: number
): Promise<{ status: "ok"; take: VideoTake } | { status: "error"; error: string }> {
  const snap = record(take.parameterSnapshot);
  const childTakeIds = Array.isArray(snap.childTakeIds)
    ? snap.childTakeIds.filter((id): id is number => typeof id === "number" && id > 0)
    : [];
  if (!childTakeIds.length) {
    return { status: "ok", take };
  }
  if (take.status === "available" && take.videoUrl) {
    return { status: "ok", take };
  }

  const children: VideoTake[] = [];
  const childStatuses: Record<string, string> = {};
  for (let i = 0; i < childTakeIds.length; i++) {
    const childId = childTakeIds[i]!;
    let child = await getVideoTakeById(childId, userId);
    if (!child || child.userId !== userId) {
      const msg = `分段视频 Take #${childId} 不存在或无权访问`;
      const failed = await updateVideoTake(take.id, userId, { status: "failed", errorMessage: msg });
      return { status: "ok", take: failed ?? take };
    }
    if (child.status !== "available" && child.status !== "failed" && child.status !== "unfollowable") {
      const refreshed = await refreshVideoTakeStatus(child.id, userId);
      if (refreshed.status === "ok") {
        child = refreshed.take;
      }
    }
    children.push(child);
    childStatuses[String(child.id)] = child.status;
    if (child.status === "failed" || child.status === "unfollowable" || child.status === "timeout") {
      const msg = `第 ${i + 1} 段（Take #${child.id}）失败：${child.errorMessage || child.status}`;
      const failed = await updateVideoTake(take.id, userId, {
        status: "failed",
        errorMessage: msg,
        parameterSnapshot: { ...snap, childStatuses },
      });
      return { status: "ok", take: failed ?? take };
    }
  }

  if (children.some(c => c.status !== "available")) {
    const updated = await updateVideoTake(take.id, userId, {
      status: "processing",
      parameterSnapshot: { ...snap, childStatuses },
    });
    return { status: "ok", take: updated ?? take };
  }

  const localPaths: string[] = [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    let localPath = localFilePathForVideoUrl(child.videoUrl);
    if (!localPath && child.videoUrl) {
      const managed = await materializeVideoUrl(child.videoUrl, child.id);
      if (managed.status === "ok") {
        localPath = localFilePathForVideoUrl(managed.videoUrl);
      }
    }
    if (!localPath) {
      const msg = `第 ${i + 1} 段（Take #${child.id}）缺少本地视频文件，无法拼接`;
      const failed = await updateVideoTake(take.id, userId, {
        status: "failed",
        errorMessage: msg,
        parameterSnapshot: { ...snap, childStatuses },
      });
      return { status: "ok", take: failed ?? take };
    }
    localPaths.push(localPath);
  }

  const outputName = `take-${take.id}.mp4`;
  const outputPath = path.join(localVideoDir(), outputName);
  try {
    const meta = await stitchCameraSequenceFiles({ outputPath, inputPaths: localPaths });
    const updated = await updateVideoTake(take.id, userId, {
      status: "available",
      videoKey: outputName,
      videoUrl: `/api/videos/${outputName}`,
      durationSec: meta.durationSec,
      extractionCapability: "available",
      errorMessage: null,
      parameterSnapshot: {
        ...snap,
        childStatuses,
        sourceWidth: meta.width,
        sourceHeight: meta.height,
      },
    });
    return { status: "ok", take: updated ?? take };
  } catch (error) {
    const msg = `分段已保留，拼接失败：${error instanceof Error ? error.message : "未知错误"}`;
    const failed = await updateVideoTake(take.id, userId, {
      status: "failed",
      errorMessage: msg,
      parameterSnapshot: { ...snap, childStatuses, assemblyFailed: true },
    });
    return { status: "ok", take: failed ?? take };
  }
}
