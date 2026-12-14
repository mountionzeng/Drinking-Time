import { submitRender } from "./render/submitRender";
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import fs from "node:fs";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  applyStoryTimelineOverlayAtomic,
  applyGeneratedVisualShotAtomic,
  claimEditingTransitionSubmission,
  createVideoTakeIdempotently,
  findVideoTakeByIdempotencyKey,
  getStoryById,
  insertTransitionShotAtomic,
  updateVideoTake,
} from "../db";
import type { VideoTake } from "../../drizzle/schema";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  timelineMsToFrames,
  type StoryTimelineItem,
  type StoryTimelineOverlay,
} from "../../shared/storyMaterial";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { planExtractedFrameTargetLayer } from "../../shared/timelineVisualLayers";
import { getStoryRevision, prepareStoryBody } from "./storySync";
import { getStoryImageAssets, localImagePathForUrl } from "./imageAssets";
import { getStoryMaterialState } from "./storyMaterials";
import {
  ossConfigFromEnv,
  publicReferenceKey,
  putPublicReference,
} from "./publicReferenceHost";
import { localVideoDir } from "./videoMedia";
import { probeVideoFileMetadata } from "./videoConform";
import { selectVideoTimelineSegment } from "./videoTimeline";
import {
  proposeExtractedFrameTransition,
  transitionEndpointForShot,
  type TimelineTransitionCandidate,
  type TimelineTransitionEndpoint,
} from "./timelineEditAgent";
import { renderTransitionVideoFrame } from "./videoEndpointFrames";
import {
  downloadVideoToFile,
  estimateViduQ2TransitionCny,
  estimateViduQ2TransitionCost,
  hardCutToLastFrame,
  hasDirectViduConfig,
  submit302V2TransitionVideo,
  submitDirectViduTransition,
  submitWanTransitionVideo,
  submitWavespeedViduTransition,
  type Unified302V2Model,
  uploadFileToVidu,
  ViduSubmissionError,
  waitFor302V2Transition,
  waitForDirectViduTransition,
  waitForViduTransition,
  waitForWanTransition,
  waitForWavespeedViduTransition,
} from "./videoTransition302";
import { displayShotCode } from "../../shared/shotIdentity";

type RecordValue = Record<string, unknown>;

const IMAGE_PAIR_DURATION_BOUNDARY_TOLERANCE_SEC = 0.15;
const IMAGE_PAIR_QUOTED_DURATION_TOLERANCE_SEC = 0.35;

function validateImagePairMediaDuration(
  candidate: TimelineTransitionCandidate,
  durationSec: number | null | undefined
) {
  if (candidate.placement?.kind !== "story-shot" || durationSec == null) return;
  if (
    !Number.isFinite(durationSec) ||
    durationSec < 1 - IMAGE_PAIR_DURATION_BOUNDARY_TOLERANCE_SEC ||
    durationSec > 8 + IMAGE_PAIR_DURATION_BOUNDARY_TOLERANCE_SEC ||
    Math.abs(durationSec - candidate.durationSec) >
      IMAGE_PAIR_QUOTED_DURATION_TOLERANCE_SEC
  ) {
    throw new Error("生成结果没有通过 1–8 秒 / 报价时长成片校验");
  }
}

export type ConfirmEditingTransitionResult =
  | {
      status: "applied";
      reply: string;
      takeId: number;
      insertedStableShotId: string;
      storyShots: RecordValue[];
      storyRevision: number;
      timelineVersion: number;
      videoUrl: string;
    }
  | {
      status: "processing";
      reply: string;
      takeId: number;
      taskId?: string;
    }
  | {
      status: "error";
      error: string;
      takeId?: number;
      retryable: boolean;
      submissionUnknown?: boolean;
    };

const activeConfirmations = new Map<
  string,
  Promise<ConfirmEditingTransitionResult>
>();

const MAX_TRANSITION_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_REDIRECTS = 3;
const SUBMISSION_CLAIM_STALE_MS = 10 * 60 * 1_000;

function record(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
}

function storyShots(body: unknown): RecordValue[] {
  const shots = record(body).shots;
  return Array.isArray(shots)
    ? shots.filter((shot): shot is RecordValue =>
        Boolean(shot && typeof shot === "object" && !Array.isArray(shot))
      )
    : [];
}

function stableShotIdOf(shot: RecordValue): string {
  for (const value of [shot.stableShotId, shot.shotIdentity, shot.shotKey]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function currentSnapshot(take: VideoTake): RecordValue {
  return record(take.parameterSnapshot);
}

function normalizeCandidateEndpoint(
  value: TimelineTransitionEndpoint | RecordValue
): TimelineTransitionEndpoint {
  const endpoint = value as RecordValue;
  if (
    endpoint.mediaKind === "video" &&
    typeof endpoint.stableShotId === "string" &&
    typeof endpoint.shotNo === "number" &&
    typeof endpoint.videoTakeId === "number" &&
    (endpoint.rangeId === null || typeof endpoint.rangeId === "number") &&
    (endpoint.selectionType === "full_take" ||
      endpoint.selectionType === "range") &&
    typeof endpoint.atSec === "number" &&
    typeof endpoint.mediaRevision === "string"
  ) {
    return {
      mediaKind: "video",
      stableShotId: endpoint.stableShotId,
      shotNo: endpoint.shotNo,
      videoTakeId: endpoint.videoTakeId,
      rangeId: endpoint.rangeId,
      selectionType: endpoint.selectionType,
      atSec: endpoint.atSec,
      mediaRevision: endpoint.mediaRevision,
      imageUrl: typeof endpoint.imageUrl === "string" ? endpoint.imageUrl : "",
    };
  }
  // 已创建的旧图片任务没有 mediaKind；继续按 imageId 恢复，避免刷新后失联。
  if (
    typeof endpoint.stableShotId === "string" &&
    typeof endpoint.shotNo === "number" &&
    typeof endpoint.imageId === "number"
  ) {
    return {
      mediaKind: "image",
      stableShotId: endpoint.stableShotId,
      shotNo: endpoint.shotNo,
      imageId: endpoint.imageId,
      imageUrl: typeof endpoint.imageUrl === "string" ? endpoint.imageUrl : "",
    };
  }
  throw new Error("衔接首尾素材无效，请重新生成确认卡");
}

function v2ModelForEngine(
  engine?: TimelineTransitionCandidate["modelEngine"]
): Unified302V2Model | null {
  if (engine === "vidu-q2-v2") return "viduq2-turbo";
  if (engine === "wan-2.7") return "wan2.7-i2v";
  if (engine === "seedance-2.0") return "doubao-seedance-2.0-fast";
  return null;
}

function isPreSubmissionImageUploadError(take: VideoTake): boolean {
  return (
    !take.taskId &&
    take.status === "unfollowable" &&
    /dash-api\.302\.ai\/gpt\/api\/upload\//i.test(take.errorMessage ?? "")
  );
}

function transitionIdempotencyKey(candidate: TimelineTransitionCandidate): string {
  if (
    candidate.modelEngine === "vidu-q2-v2" ||
    candidate.modelEngine === "wan-2.7" ||
    candidate.modelEngine === "seedance-2.0" ||
    candidate.modelEngine === "wan-2.2"
  ) {
    return `editing-transition:${candidate.candidateId}:${candidate.modelEngine}`;
  }
  return `editing-transition:${candidate.candidateId}`;
}

function normalizeCandidate(
  candidate: TimelineTransitionCandidate
): TimelineTransitionCandidate {
  return {
    ...candidate,
    source: normalizeCandidateEndpoint(candidate.source),
    target: normalizeCandidateEndpoint(candidate.target),
  };
}

async function patchTake(
  take: VideoTake,
  userId: number,
  patch: Parameters<typeof updateVideoTake>[2],
  snapshotPatch?: RecordValue
): Promise<VideoTake> {
  const updated = await updateVideoTake(take.id, userId, {
    ...patch,
    ...(snapshotPatch
      ? {
          parameterSnapshot: {
            ...currentSnapshot(take),
            ...snapshotPatch,
          },
        }
      : {}),
  });
  if (!updated) {
    throw new Error("衔接视频任务状态持久化失败，已停止后续付费操作");
  }
  return updated;
}

function verifyCandidateShape(candidate: TimelineTransitionCandidate) {
  const placement = candidate.placement;
  const imagePlacement = placement?.kind === "timeline-overlay" || placement?.kind === "story-shot";
  if (imagePlacement) {
    const estimate = estimateViduQ2TransitionCost({
      durationSec: candidate.durationSec,
      resolution: candidate.resolution,
      uploadCount: 2,
    });
    const cny = estimateViduQ2TransitionCny({
      durationSec: candidate.durationSec,
      resolution: candidate.resolution,
      uploadCount: 2,
    });
    if (
      candidate.cutAtSec !== null ||
      candidate.estimatedCredits !== estimate.credits ||
      candidate.estimatedCny !== cny.estimatedCny ||
      candidate.source.mediaKind !== "image" ||
      candidate.target.mediaKind !== "image"
    ) {
      throw new Error("覆盖视频参数已经变化，请重新生成确认卡");
    }
    if (placement.kind === "timeline-overlay" && (
      placement.startFrame < 0 || placement.targetEndFrame <= placement.startFrame ||
      candidate.durationSec !== Math.min(8, Math.floor((placement.targetEndFrame - placement.startFrame) / 30)) ||
      candidate.source.imageId !== placement.leftImageId || candidate.target.imageId !== placement.rightImageId
    )) throw new Error("覆盖视频参数已经变化，请重新生成确认卡");
    if (placement.kind === "story-shot" && (
      placement.right.timelineFrame <= placement.left.timelineFrame ||
      candidate.durationSec !== Math.min(8, Math.floor((placement.right.timelineFrame - placement.left.timelineFrame) / 30)) ||
      candidate.source.imageId !== placement.left.imageId || candidate.target.imageId !== placement.right.imageId ||
      !placement.left.clipId || !placement.right.clipId
    )) throw new Error("图片视频参数已经变化，请重新生成确认卡");
  } else if (
    candidate.durationSec !== 2 ||
    candidate.resolution !== "720p" ||
    candidate.cutAtSec !== 1.4 ||
    candidate.estimatedCredits !== 10 ||
    candidate.estimatedCny !== 0.35
  ) {
    throw new Error("衔接参数已经变化，请让聊聊重新生成确认卡");
  }
  if (
    !candidate.candidateId.startsWith("transition-") ||
    !candidate.provisionalStableShotId.startsWith("transition-shot-") ||
    (!imagePlacement && candidate.source.stableShotId === candidate.target.stableShotId)
  ) {
    throw new Error("衔接确认卡无效，请重新选择镜头");
  }
  const endpointIsValid = (endpoint: TimelineTransitionEndpoint) =>
    endpoint.mediaKind === "image"
      ? Number.isInteger(endpoint.imageId) && endpoint.imageId > 0
      : endpoint.mediaKind === "video" &&
        Number.isInteger(endpoint.videoTakeId) &&
        endpoint.videoTakeId > 0 &&
        Number.isFinite(endpoint.atSec) &&
        endpoint.atSec >= 0 &&
        (endpoint.selectionType === "full_take" ||
          endpoint.selectionType === "range") &&
        (endpoint.rangeId == null ||
          (Number.isInteger(endpoint.rangeId) && endpoint.rangeId > 0)) &&
        Boolean(endpoint.mediaRevision.trim());
  if (
    !endpointIsValid(candidate.source) ||
    !endpointIsValid(candidate.target)
  ) {
    throw new Error("衔接首尾素材无效，请重新生成确认卡");
  }
}

function overlayCandidateMatchesCanonical(
  requested: TimelineTransitionCandidate,
  canonical: TimelineTransitionCandidate,
  allowTimelineVersionRefresh: boolean
): boolean {
  if (allowTimelineVersionRefresh) {
    return (
      requested.storyId === canonical.storyId &&
      isDeepStrictEqual(requested.placement, canonical.placement) &&
      requested.source.mediaKind === "image" &&
      canonical.source.mediaKind === "image" &&
      requested.source.stableShotId === canonical.source.stableShotId &&
      requested.source.shotNo === canonical.source.shotNo &&
      requested.source.imageId === canonical.source.imageId &&
      requested.target.mediaKind === "image" &&
      canonical.target.mediaKind === "image" &&
      requested.target.stableShotId === canonical.target.stableShotId &&
      requested.target.shotNo === canonical.target.shotNo &&
      requested.target.imageId === canonical.target.imageId
    );
  }
  const { modelEngine: _reqEngine, ...requestedCore } = requested;
  const { modelEngine: _canEngine, ...canonicalCore } = canonical;
  const requestedWithTrustedFields = {
    ...requestedCore,
    source: { ...requestedCore.source, imageUrl: canonicalCore.source.imageUrl },
    target: { ...requestedCore.target, imageUrl: canonicalCore.target.imageUrl },
  };
  return isDeepStrictEqual(requestedWithTrustedFields, canonicalCore);
}

function storedCandidateForTake(
  take: VideoTake,
  requested: TimelineTransitionCandidate
): TimelineTransitionCandidate {
  const stored = currentSnapshot(take).candidate;
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    throw new Error("已有衔接任务缺少锁定参数，为避免串用视频已停止处理");
  }
  const candidate = stored as TimelineTransitionCandidate;
  const normalized = normalizeCandidate(candidate);
  verifyCandidateShape(normalized);
  if (
    normalized.candidateId !== requested.candidateId ||
    normalized.storyId !== requested.storyId ||
    normalized.provisionalStableShotId !== take.stableShotId
  ) {
    throw new Error("衔接任务与确认卡不一致，为避免串用视频已停止处理");
  }
  if (normalized.placement?.kind === "timeline-overlay" || normalized.placement?.kind === "story-shot") {
    const requestedPlacement = requested.placement;
    if (
      requestedPlacement?.kind !== normalized.placement.kind ||
      JSON.stringify(normalized.placement) !== JSON.stringify(requestedPlacement)
    ) {
      throw new Error("覆盖视频落点与已付费任务不一致，已停止采用");
    }
    return {
      ...normalized,
      expectedTimelineVersion: requested.expectedTimelineVersion,
      source:
        normalized.source.stableShotId === requested.source.stableShotId
          ? { ...normalized.source, shotNo: requested.source.shotNo }
          : normalized.source,
      target:
        normalized.target.stableShotId === requested.target.stableShotId
          ? { ...normalized.target, shotNo: requested.target.shotNo }
          : normalized.target,
    };
  }
  return normalized;
}

function adjacentIncludedPair(
  items: StoryTimelineItem[],
  sourceStableShotId: string,
  targetStableShotId: string
) {
  const included = [...items]
    .sort((left, right) => left.position - right.position)
    .filter(item => item.included);
  const sourceIndex = included.findIndex(
    item => item.stableShotId === sourceStableShotId
  );
  return (
    sourceIndex >= 0 &&
    included[sourceIndex + 1]?.stableShotId === targetStableShotId
  );
}

async function validateBeforePaidSubmission(
  candidate: TimelineTransitionCandidate,
  userId: number
): Promise<TimelineTransitionCandidate> {
  const material = await getStoryMaterialState(candidate.storyId, userId);
  if (!material) throw new Error("故事不存在或无权操作");
  if (material.timeline.version !== candidate.expectedTimelineVersion) {
    throw new Error("时间轴已经更新，请让聊聊重新确认衔接位置");
  }
  if (candidate.placement?.kind === "story-shot") {
    const placement = candidate.placement;
    const canonicalResult = await proposeExtractedFrameTransition({
      storyId: candidate.storyId,
      userId,
      leftImageId: placement.left.imageId,
      rightImageId: placement.right.imageId,
      leftClipId: placement.left.clipId,
      rightClipId: placement.right.clipId,
      instruction:
        candidate.instruction === "用两张时间线抽帧生成上层覆盖视频"
          ? undefined
          : candidate.instruction,
      movementAmplitude: candidate.movementAmplitude,
    });
    if (canonicalResult.status !== "ok") {
      throw new Error(canonicalResult.reply);
    }
    const canonical = normalizeCandidate(canonicalResult.proposal);
    if (!overlayCandidateMatchesCanonical(candidate, canonical, false)) {
      throw new Error("覆盖视频参数已经变化，请重新生成确认卡");
    }
    return candidate.modelEngine
      ? { ...canonical, modelEngine: candidate.modelEngine }
      : canonical;
  }
  // Persisted paid legacy overlay candidates retain their original recovery
  // path. New proposals are never created with this placement kind.
  if (candidate.placement?.kind === "timeline-overlay") return candidate;
  if (
    !adjacentIncludedPair(
      material.timeline.items,
      candidate.source.stableShotId,
      candidate.target.stableShotId
    )
  ) {
    throw new Error("这两镜已经不再相邻，请重新选择衔接位置");
  }
  const source = material.shots.find(
    shot => shot.stableShotId === candidate.source.stableShotId
  );
  const target = material.shots.find(
    shot => shot.stableShotId === candidate.target.stableShotId
  );
  const sourceItem = material.timeline.items.find(
    item => item.stableShotId === candidate.source.stableShotId
  );
  const targetItem = material.timeline.items.find(
    item => item.stableShotId === candidate.target.stableShotId
  );
  if (!source || !target || !sourceItem || !targetItem) {
    throw new Error("首帧或尾帧对应镜头已经不存在，请重新选择衔接位置");
  }
  const canonicalSource = transitionEndpointForShot(source, sourceItem, "end");
  const canonicalTarget = transitionEndpointForShot(
    target,
    targetItem,
    "start"
  );
  const endpointStillCurrent = (
    requested: TimelineTransitionEndpoint,
    canonical: TimelineTransitionEndpoint | null
  ) => {
    if (!canonical || requested.mediaKind !== canonical.mediaKind) return false;
    if (
      requested.stableShotId !== canonical.stableShotId ||
      requested.shotNo !== canonical.shotNo
    ) {
      return false;
    }
    if (requested.mediaKind === "image" && canonical.mediaKind === "image") {
      return requested.imageId === canonical.imageId;
    }
    if (requested.mediaKind === "video" && canonical.mediaKind === "video") {
      return (
        requested.videoTakeId === canonical.videoTakeId &&
        requested.rangeId === canonical.rangeId &&
        requested.selectionType === canonical.selectionType &&
        Math.abs(requested.atSec - canonical.atSec) < 0.001 &&
        requested.mediaRevision === canonical.mediaRevision
      );
    }
    return false;
  };
  if (
    !endpointStillCurrent(candidate.source, canonicalSource) ||
    !endpointStillCurrent(candidate.target, canonicalTarget)
  ) {
    throw new Error("首帧或尾帧已经更换，请让聊聊重新生成确认卡");
  }
  return {
    ...candidate,
    // 确认请求里的 URL 只用于界面预览。付费提交永远重新读取当前归属已校验的服务端资产，
    // 避免客户端把相同 imageId 换成任意远程地址。
    source: canonicalSource!,
    target: canonicalTarget!,
  };
}

function decodeDataUrl(value: string): {
  bytes: Uint8Array;
  contentType: string;
} | null {
  const match =
    /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(value);
  if (!match) return null;
  const bytes = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength >= MAX_TRANSITION_IMAGE_BYTES
  ) {
    throw new Error("衔接首尾帧为空或超过 10MB");
  }
  return { bytes, contentType: match[1] };
}

function isPrivateNetworkAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(normalized) === 4) {
    const [a, b] = normalized.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (isIP(normalized) === 6) {
    if (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      /^fe[89ab]/.test(normalized)
    ) {
      return true;
    }
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
    return mapped ? isPrivateNetworkAddress(mapped[1]) : false;
  }
  return true;
}

async function assertPublicImageUrl(url: URL): Promise<void> {
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local")
  ) {
    throw new Error("首尾帧远程地址不能指向本机或私有网络");
  }
  if (isIP(hostname)) {
    if (isPrivateNetworkAddress(hostname)) {
      throw new Error("首尾帧远程地址不能指向本机或私有网络");
    }
    return;
  }
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error("首尾帧远程地址无法解析");
  }
  if (
    addresses.length === 0 ||
    addresses.some(entry => isPrivateNetworkAddress(entry.address))
  ) {
    throw new Error("首尾帧远程地址不能指向本机或私有网络");
  }
}

async function fetchPublicImage(
  url: URL,
  redirectCount = 0
): Promise<Response> {
  await assertPublicImageUrl(url);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30_000),
    redirect: "manual",
  });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => undefined);
    if (!location || redirectCount >= MAX_IMAGE_REDIRECTS) {
      throw new Error("首尾帧远程地址重定向过多或无效");
    }
    return fetchPublicImage(new URL(location, url), redirectCount + 1);
  }
  return response;
}

async function readLimitedResponse(response: Response, maxBytes = MAX_TRANSITION_IMAGE_BYTES): Promise<Uint8Array> {
  if (!response.body) throw new Error("首尾帧响应为空");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size >= maxBytes) {
        await reader.cancel();
        throw new Error("图片超过大小上限 " + Math.round(maxBytes / 1024 / 1024) + "MB");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  if (size === 0) throw new Error("衔接首尾帧为空");
  return Buffer.concat(
    chunks.map(chunk => Buffer.from(chunk)),
    size
  );
}

export async function imageBytesForAsset(imageUrl: string, maxBytes = MAX_TRANSITION_IMAGE_BYTES): Promise<{
  bytes: Uint8Array;
  contentType: string;
}> {
  const localPath = localImagePathForUrl(imageUrl);
  if (localPath) {
    const metadata = await fs.promises.stat(localPath);
    if (metadata.size === 0 || metadata.size >= MAX_TRANSITION_IMAGE_BYTES) {
      throw new Error("衔接首尾帧为空或超过 10MB");
    }
    const extension = path.extname(localPath).toLowerCase();
    const contentType =
      extension === ".jpg" || extension === ".jpeg"
        ? "image/jpeg"
        : extension === ".webp"
          ? "image/webp"
          : "image/png";
    return { bytes: await fs.promises.readFile(localPath), contentType };
  }

  const inline = decodeDataUrl(imageUrl);
  if (inline) return inline;

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    throw new Error("首尾帧地址无效");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("首尾帧只支持本地图片或 HTTP(S) 地址");
  }
  const response = await fetchPublicImage(parsed);
  if (!response.ok) throw new Error(`首尾帧读取失败 HTTP ${response.status}`);
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim();
  if (
    !(["image/png", "image/jpeg", "image/webp"] as string[]).includes(
      contentType
    )
  ) {
    throw new Error("首尾帧格式必须是 PNG、JPEG 或 WEBP");
  }
  const declaredLength = Number(response.headers.get("content-length"));
  if (
    Number.isFinite(declaredLength) &&
    declaredLength >= maxBytes
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("图片超过大小上限 " + Math.round(maxBytes / 1024 / 1024) + "MB");
  }
  const bytes = await readLimitedResponse(response, maxBytes);
  return { bytes, contentType };
}

function runProcess(
  command: string,
  args: string[],
  timeoutMs = 60_000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error(`${path.basename(command)} 图片预处理超时`));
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

async function squareFrame(
  source: { bytes: Uint8Array; contentType: string },
  inputPath: string,
  outputPath: string,
  size = 720
) {
  await fs.promises.writeFile(inputPath, source.bytes);
  const ffmpegPath = process.env.FFMPEG_PATH ?? "ffmpeg";
  await runProcess(ffmpegPath, [
    "-y",
    "-i",
    inputPath,
    "-vf",
    `scale=${size}:${size}:force_original_aspect_ratio=increase,crop=${size}:${size}`,
    "-frames:v",
    "1",
    outputPath,
  ]);
  const bytes = new Uint8Array(await fs.promises.readFile(outputPath));
  return { bytes, contentType: "image/png", path: outputPath };
}

export async function prepareStoryImagePairForVidu(input: {
  storyId: number;
  userId: number;
  firstImageId: number;
  lastImageId: number;
  stableShotId?: string;
  size: 540 | 720 | 1080;
}) {
  const assets = await getStoryImageAssets(input.storyId, input.userId);
  const shot = input.stableShotId
    ? (await getStoryMaterialState(input.storyId, input.userId))?.shots.find(item => item.stableShotId === input.stableShotId)
    : undefined;
  const referencedIds = new Set([...(shot?.imageVersions ?? []), ...(shot?.relatedImages ?? [])].map(asset => asset.id));
  const temporaryDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "xiaozhuo-shot-start-end-")
  );
  try {
    const prepareImage = async (imageId: number, name: "first" | "last") => {
      const asset = assets.find(item => item.id === imageId);
      if (
        !asset ||
        (asset.assignment !== "shot" && !referencedIds.has(asset.id)) ||
        asset.availability === "missing" || asset.status === "rejected"
      ) {
        throw new Error("锁定的首帧或尾帧文件已经不存在");
      }
      return squareFrame(
        await imageBytesForAsset(asset.imageUrl),
        path.join(temporaryDir, `${name}-input`),
        path.join(temporaryDir, `${name}.png`),
        input.size
      );
    };
    const [firstFrame, lastFrame] = await Promise.all([
      prepareImage(input.firstImageId, "first"),
      prepareImage(input.lastImageId, "last"),
    ]);
    return {
      temporaryDir,
      firstFrame,
      lastFrame,
      cleanup: () =>
        fs.promises.rm(temporaryDir, { recursive: true, force: true }),
    };
  } catch (error) {
    await fs.promises.rm(temporaryDir, { recursive: true, force: true });
    throw error;
  }
}

async function prepareCandidateFrames(
  candidate: TimelineTransitionCandidate,
  userId: number
) {
  const assets = await getStoryImageAssets(candidate.storyId, userId);
  const temporaryDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "xiaozhuo-transition-")
  );
  try {
    const prepareEndpoint = async (
      endpoint: TimelineTransitionEndpoint,
      name: "first" | "last"
    ) => {
      const outputPath = path.join(temporaryDir, `${name}.png`);
      if (endpoint.mediaKind === "video") {
        await renderTransitionVideoFrame({
          takeId: endpoint.videoTakeId,
          userId,
          rangeId: endpoint.rangeId,
          atSec: endpoint.atSec,
          outputPath,
        });
        return {
          bytes: new Uint8Array(await fs.promises.readFile(outputPath)),
          contentType: "image/png" as const,
          path: outputPath,
        };
      }
      const asset = assets.find(item => item.id === endpoint.imageId);
      if (!asset || asset.availability === "missing") {
        throw new Error("锁定的首帧或尾帧文件已经不存在");
      }
      const bytes = await imageBytesForAsset(asset.imageUrl);
      return squareFrame(
        bytes,
        path.join(temporaryDir, `${name}-input`),
        outputPath
      );
    };
    const [firstFrame, lastFrame] = await Promise.all([
      prepareEndpoint(candidate.source, "first"),
      prepareEndpoint(candidate.target, "last"),
    ]);
    return {
      temporaryDir,
      firstFrame,
      lastFrame,
      cleanup: () =>
        fs.promises.rm(temporaryDir, { recursive: true, force: true }),
    };
  } catch (error) {
    await fs.promises.rm(temporaryDir, { recursive: true, force: true });
    throw error;
  }
}

/** 可替换的本地媒体边界，便于在单测里证明付费幂等而不启动 ffmpeg。 */
function durableLastFramePath(takeId: number) {
  return path.join(localVideoDir(), `take-${takeId}.transition-last.png`);
}

async function persistDurableLastFrame(takeId: number, sourcePath: string) {
  const outputPath = durableLastFramePath(takeId);
  await fs.promises.mkdir(localVideoDir(), { recursive: true });
  await fs.promises.copyFile(sourcePath, outputPath);
  return outputPath;
}

async function findDurableLastFrame(takeId: number): Promise<string | null> {
  const outputPath = durableLastFramePath(takeId);
  try {
    await fs.promises.access(outputPath);
    return outputPath;
  } catch {
    return null;
  }
}

/** 可替换的本地媒体边界，便于在单测里证明付费幂等而不启动 ffmpeg。 */
export const editingTransitionRuntime = {
  prepareCandidateFrames,
  persistDurableLastFrame,
  findDurableLastFrame,
};

function insertedTransitionShot(params: {
  candidate: TimelineTransitionCandidate;
  source: RecordValue;
  target: RecordValue;
  shotNo: number;
  takeId: number;
}): RecordValue {
  const { candidate, source, target, shotNo, takeId } = params;
  const inherited = (key: string) => target[key] ?? source[key] ?? "";
  const sourceCode = displayShotCode({
    cueCode: source.cueCode,
    shotKey: source.shotKey,
    shotNo: candidate.source.shotNo,
  });
  const targetCode = displayShotCode({
    cueCode: target.cueCode,
    shotKey: target.shotKey,
    shotNo: candidate.target.shotNo,
  });
  return {
    stableShotId: candidate.provisionalStableShotId,
    shotIdentity: candidate.provisionalStableShotId,
    shotKey: candidate.provisionalStableShotId,
    shotNo,
    sceneNo: inherited("sceneNo"),
    sceneTitle: inherited("sceneTitle"),
    sceneArtBrief: inherited("sceneArtBrief"),
    subject: `${sourceCode} 到 ${targetCode} 的衔接`,
    action: candidate.instruction,
    dialogue: "",
    shotType: "转场镜头",
    beat: inherited("beat") || "转折",
    cameraAngle: inherited("cameraAngle"),
    cameraMove: "首尾帧快速连续转场",
    location: inherited("location"),
    timeLight: inherited("timeLight"),
    mood: inherited("mood"),
    sound: inherited("sound"),
    styleRef: inherited("styleRef"),
    note: "由聊聊创作对话确认后生成并插入",
    emotion: inherited("emotion"),
    sourceCardContent: inherited("sourceCardContent"),
    intent: "连接相邻镜头，同时保持人物、场景和画风连续",
    rationale: candidate.instruction,
    videoStart: `继承 ${sourceCode} 当前画面的末帧`,
    videoEnd: `准确落在 ${targetCode} 当前画面的首帧`,
    transitionIn: candidate.instruction,
    transitionOut: "尾帧与下一镜当前主图一致，可直接硬切",
    videoPrompt: candidate.prompt,
    durationMs: candidate.durationSec * 1000,
    sourceTransition: {
      candidateId: candidate.candidateId,
      sourceStableShotId: candidate.source.stableShotId,
      targetStableShotId: candidate.target.stableShotId,
      firstImageId:
        candidate.source.mediaKind === "image"
          ? candidate.source.imageId
          : null,
      lastImageId:
        candidate.target.mediaKind === "image"
          ? candidate.target.imageId
          : null,
      firstVideoTakeId:
        candidate.source.mediaKind === "video"
          ? candidate.source.videoTakeId
          : null,
      lastVideoTakeId:
        candidate.target.mediaKind === "video"
          ? candidate.target.videoTakeId
          : null,
      takeId,
      provider: "302",
      model: "viduq2-turbo",
    },
  };
}

async function applyGeneratedTransition(
  candidate: TimelineTransitionCandidate,
  take: VideoTake,
  userId: number
) {
  const [story, material] = await Promise.all([
    getStoryById(candidate.storyId, userId),
    getStoryMaterialState(candidate.storyId, userId),
  ]);
  if (!story || !material) throw new Error("故事不存在或无权操作");
  const body = record(story.body);
  const shots = storyShots(story.body);
  if (candidate.placement?.kind === "story-shot") {
    validateImagePairMediaDuration(candidate, take.durationSec);
    const placement = candidate.placement;
    const actualDurationSec =
      typeof take.durationSec === "number" && take.durationSec > 0
        ? take.durationSec
        : candidate.durationSec;
    const durationFrames = Math.max(1, Math.round(actualDurationSec * 30));
    const mediaEndFrame = placement.left.timelineFrame + durationFrames;
    const anchoredConflict = buildTimelineLayout(material.timeline.items).find(
      row => (row.item.anchors?.length ?? 0) > 0 &&
        row.startFrame < mediaEndFrame && row.endFrame > placement.left.timelineFrame
    );
    if (anchoredConflict) {
      throw new Error("视频已经生成，但实际完整时长碰到位置锚点；已保留素材，没有自动采用");
    }
    const existing = shots.find(shot => stableShotIdOf(shot) === candidate.provisionalStableShotId);
    const existingItem = material.timeline.items.find(item => item.stableShotId === candidate.provisionalStableShotId);
    if (existing && existingItem) {
      if (existingItem.primaryVideoEdit?.takeId === take.id) {
        return { storyShots: shots, storyRevision: getStoryRevision(story.body), timelineVersion: material.timeline.version, applied: false, overlay: false };
      }
      const minLayer =
        Math.max(placement.left.visualLayer, placement.right.visualLayer) + 1;
      const updatedItems = material.timeline.items.map(item => {
        const nextImageClips = item.imageClips?.map(clip => {
          if (clip.id === placement.left.clipId && clip.imageId === placement.left.imageId) {
            return { ...clip, timelineStartFrame: placement.left.timelineFrame };
          }
          if (clip.id === placement.right.clipId && clip.imageId === placement.right.imageId) {
            return { ...clip, timelineStartFrame: mediaEndFrame };
          }
          return clip;
        });
        if (item.stableShotId !== candidate.provisionalStableShotId) {
          return nextImageClips ? { ...item, imageClips: nextImageClips } : item;
        }
        return {
          ...item,
          ...(nextImageClips ? { imageClips: nextImageClips } : {}),
          plannedDurationMs: Math.max(100, Math.round(actualDurationSec * 1_000)),
          durationFrames,
          timelineStartFrame: placement.left.timelineFrame,
          visualLayer: Math.max(item.visualLayer ?? 0, minLayer),
          primaryVideoEdit: {
            takeId: take.id,
            sourceStartSec: 0,
            sourceEndSec: actualDurationSec,
            effects: item.primaryVideoEdit?.effects ?? { ...DEFAULT_TIMELINE_VIDEO_EFFECTS },
          },
        };
      });
      const saved = await applyGeneratedVisualShotAtomic({
        storyId: candidate.storyId,
        userId,
        takeId: take.id,
        stableShotId: candidate.provisionalStableShotId,
        expectedStoryRevision: getStoryRevision(story.body),
        expectedVersion: candidate.expectedTimelineVersion,
        nextStoryBody: story.body,
        nextTimelineItems: updatedItems,
        nextTimelineOverlays: material.timeline.overlays,
        nextVisualLayerState: material.timeline.visualLayerState,
        replaceExistingTimelineItem: true,
      });
      return { storyShots: storyShots(saved.story.body), storyRevision: getStoryRevision(saved.story.body), timelineVersion: saved.timeline.version, applied: saved.applied, overlay: false };
    }
    const supersededShotIds = new Set(
      material.timeline.items
        .filter(
          item =>
            item.stableShotId !== candidate.provisionalStableShotId &&
            item.stableShotId.startsWith("transition-shot-") &&
            typeof item.timelineStartFrame === "number" &&
            Math.abs(item.timelineStartFrame - placement.left.timelineFrame) <= 2 &&
            (item.visualLayer ?? 0) >= 1
        )
        .map(item => item.stableShotId)
    );
    const activeShots =
      supersededShotIds.size > 0
        ? shots.filter(shot => !supersededShotIds.has(stableShotIdOf(shot)))
        : shots;
    const activeTimelineItems =
      supersededShotIds.size > 0
        ? material.timeline.items.filter(
            item => !supersededShotIds.has(item.stableShotId)
          )
        : material.timeline.items;
    const sourceIndex = activeShots.findIndex(shot => stableShotIdOf(shot) === candidate.source.stableShotId);
    const targetIndex = activeShots.findIndex(shot => stableShotIdOf(shot) === candidate.target.stableShotId);
    if (sourceIndex < 0 || targetIndex < 0) throw new Error("视频已生成，但来源图片所属镜头已经不存在");
    const startByStableId = new Map(buildTimelineLayout(activeTimelineItems).map(row => [row.item.stableShotId, row.startFrame] as const));
    const laterShotIndex = activeShots.findIndex(shot => (startByStableId.get(stableShotIdOf(shot)) ?? Number.POSITIVE_INFINITY) > placement.left.timelineFrame);
    const insertionIndex = laterShotIndex < 0 ? activeShots.length : laterShotIndex;
    const inserted = insertedTransitionShot({ candidate, source: activeShots[sourceIndex], target: activeShots[targetIndex], shotNo: insertionIndex + 1, takeId: take.id });
    const nextShots = (existing ? activeShots : [...activeShots.slice(0, insertionIndex), inserted, ...activeShots.slice(insertionIndex)])
      .map((shot, index) => ({ ...shot, shotNo: index + 1 }));
    const nextBody = existing && supersededShotIds.size === 0 ? story.body : prepareStoryBody({ ...body, shots: nextShots }, getStoryRevision(story.body) + 1, story.body);
    const operationLayer = Math.max(placement.left.visualLayer, placement.right.visualLayer);
    const layerPlan = planExtractedFrameTargetLayer({
      items: activeTimelineItems,
      overlays: material.timeline.overlays,
      state: material.timeline.visualLayerState,
      operationLayer,
    });
    if (layerPlan.status === "error") throw new Error("来源图片图层已经变化，请重新选择抽帧");
    let foundLeft = false;
    let foundRight = false;
    const boundaryItems: StoryTimelineItem[] = layerPlan.change.items.map(item => ({
      ...item,
      imageClips: item.imageClips?.map(clip => {
        if (clip.id === placement.left.clipId && clip.imageId === placement.left.imageId) {
          foundLeft = true;
          return { ...clip, timelineStartFrame: placement.left.timelineFrame };
        }
        if (clip.id === placement.right.clipId && clip.imageId === placement.right.imageId) {
          foundRight = true;
          return { ...clip, timelineStartFrame: mediaEndFrame };
        }
        return clip;
      }),
    }));
    if (!foundLeft || !foundRight) throw new Error("来源图片块已经失效，请重新选择抽帧");
    const stackOrder = Math.max(-1, ...boundaryItems.map(item => item.stackOrder ?? item.position), ...layerPlan.change.overlays.map(overlay => overlay.stackOrder)) + 1;
    const timelineItems = [...boundaryItems].sort((a, b) => a.position - b.position);
    if (!existingItem) timelineItems.splice(insertionIndex, 0, {
      stableShotId: candidate.provisionalStableShotId,
      included: true,
      position: insertionIndex,
      plannedDurationMs: Math.max(100, Math.round(actualDurationSec * 1_000)),
      durationFrames,
      timelineStartFrame: placement.left.timelineFrame,
      stackOrder,
      visualLayer: layerPlan.targetLayer,
      transform: { ...DEFAULT_TIMELINE_TRANSFORM },
      primaryVideoEdit: { takeId: take.id, sourceStartSec: 0, sourceEndSec: actualDurationSec, effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS } },
    });
    const nextTimelineItems = timelineItems.map((item, position) => ({ ...item, position }));
    const saved = await applyGeneratedVisualShotAtomic({
      storyId: candidate.storyId, userId, takeId: take.id,
      stableShotId: candidate.provisionalStableShotId,
      expectedStoryRevision: getStoryRevision(story.body), expectedVersion: candidate.expectedTimelineVersion,
      nextStoryBody: nextBody, nextTimelineItems,
      nextTimelineOverlays: layerPlan.change.overlays,
      nextVisualLayerState: layerPlan.change.state,
    });
    return { storyShots: storyShots(saved.story.body), storyRevision: getStoryRevision(saved.story.body), timelineVersion: saved.timeline.version, applied: saved.applied, overlay: false };
  }
  if (candidate.placement?.kind === "timeline-overlay") {
    const placement = candidate.placement;
    const actualDurationSec =
      typeof take.durationSec === "number" && take.durationSec > 0
        ? take.durationSec
        : candidate.durationSec;
    const mediaEndFrame =
      placement.startFrame + Math.max(1, Math.round(actualDurationSec * 30));
    const anchoredConflict = buildTimelineLayout(material.timeline.items).find(
      row =>
        (row.item.anchors?.length ?? 0) > 0 &&
        row.startFrame < mediaEndFrame &&
        row.endFrame > placement.startFrame
    );
    if (anchoredConflict) {
      throw new Error(
        "视频已经生成，但实际完整时长碰到位置锚点；已保留素材，没有自动覆盖"
      );
    }
    const existingOverlays = material.timeline.overlays ?? [];
    const stackOrder =
      Math.max(
        -1,
        ...material.timeline.items.map(item => item.stackOrder ?? item.position),
        ...existingOverlays.map(overlay => overlay.stackOrder)
      ) + 1;
    const overlay: StoryTimelineOverlay = {
      id: `overlay-${candidate.candidateId.slice("transition-".length)}`,
      kind: "generated-video",
      takeId: take.id,
      sourceStableShotId: candidate.provisionalStableShotId,
      videoUrl: take.videoUrl!,
      startFrame: placement.startFrame,
      targetEndFrame: placement.targetEndFrame,
      mediaEndFrame,
      endFrame: Math.max(placement.targetEndFrame, mediaEndFrame),
      stackOrder,
      leftImageId: placement.leftImageId,
      rightImageId: placement.rightImageId,
      transform: { ...DEFAULT_TIMELINE_TRANSFORM },
    };

    const existing = shots.find(
      shot => stableShotIdOf(shot) === candidate.provisionalStableShotId
    );
    let nextBody = story.body;
    if (!existing) {
      const sourceIndex = shots.findIndex(
        shot => stableShotIdOf(shot) === candidate.source.stableShotId
      );
      const targetIndex = shots.findIndex(
        shot => stableShotIdOf(shot) === candidate.target.stableShotId
      );
      if (sourceIndex < 0 || targetIndex < 0) {
        throw new Error("视频已生成，但故事版中的来源或目标镜头已经不存在");
      }
      const inserted = insertedTransitionShot({
        candidate,
        source: shots[sourceIndex],
        target: shots[targetIndex],
        shotNo: targetIndex + 1,
        takeId: take.id,
      });
      const nextShots = [
        ...shots.slice(0, targetIndex),
        inserted,
        ...shots.slice(targetIndex),
      ].map((shot, index) => ({ ...shot, shotNo: index + 1 }));
      nextBody = prepareStoryBody(
        { ...body, shots: nextShots },
        getStoryRevision(story.body) + 1,
        story.body
      );
    }
    const timelineItems = [...material.timeline.items].sort(
      (left, right) => left.position - right.position
    );
    const timelineItemExists = timelineItems.some(
      item => item.stableShotId === candidate.provisionalStableShotId
    );
    if (!timelineItemExists) {
      const targetTimelineIndex = timelineItems.findIndex(
        item => item.stableShotId === candidate.target.stableShotId
      );
      if (targetTimelineIndex < 0) {
        throw new Error("视频已生成，但目标镜头已经不在时间轴中");
      }
      const durationMs = Math.max(100, Math.round(actualDurationSec * 1000));
      timelineItems.splice(targetTimelineIndex, 0, {
        stableShotId: candidate.provisionalStableShotId,
        included: true,
        position: targetTimelineIndex,
        plannedDurationMs: durationMs,
        durationFrames: mediaEndFrame - placement.startFrame,
        timelineStartFrame: placement.startFrame,
        stackOrder: Math.max(0, stackOrder - 1),
        visualLayer: 1,
        transform: { ...DEFAULT_TIMELINE_TRANSFORM },
        primaryVideoEdit: {
          takeId: take.id,
          sourceStartSec: 0,
          sourceEndSec: actualDurationSec,
          effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS },
        },
      });
    }
    const nextTimelineItems = timelineItems.map((item, position) => ({
      ...item,
      position,
    }));
    const saved = await applyStoryTimelineOverlayAtomic({
      storyId: candidate.storyId,
      userId,
      takeId: take.id,
      stableShotId: candidate.provisionalStableShotId,
      expectedStoryRevision: getStoryRevision(story.body),
      expectedVersion: candidate.expectedTimelineVersion,
      nextStoryBody: nextBody,
      nextTimelineItems,
      overlay,
    });
    return {
      storyShots: storyShots(saved.story.body),
      storyRevision: getStoryRevision(saved.story.body),
      timelineVersion: saved.timeline.version,
      applied: saved.applied,
      overlay: true,
    };
  }
  const existing = shots.find(
    shot => stableShotIdOf(shot) === candidate.provisionalStableShotId
  );
  if (existing) {
    return {
      storyShots: shots,
      storyRevision: getStoryRevision(story.body),
      timelineVersion: material.timeline.version,
      applied: false,
      overlay: false,
    };
  }

  const sourceIndex = shots.findIndex(
    shot => stableShotIdOf(shot) === candidate.source.stableShotId
  );
  const targetIndex = shots.findIndex(
    shot => stableShotIdOf(shot) === candidate.target.stableShotId
  );
  if (sourceIndex < 0 || targetIndex < 0) {
    throw new Error("视频已生成，但故事版中的来源或目标镜头已经不存在");
  }
  if (
    !adjacentIncludedPair(
      material.timeline.items,
      candidate.source.stableShotId,
      candidate.target.stableShotId
    )
  ) {
    throw new Error("视频已生成，但时间轴中的两镜位置已变化；没有自动插错位置");
  }

  const inserted = insertedTransitionShot({
    candidate,
    source: shots[sourceIndex],
    target: shots[targetIndex],
    shotNo: targetIndex + 1,
    takeId: take.id,
  });
  const nextShots = [
    ...shots.slice(0, targetIndex),
    inserted,
    ...shots.slice(targetIndex),
  ].map((shot, index) => ({ ...shot, shotNo: index + 1 }));
  const nextBody = prepareStoryBody(
    { ...body, shots: nextShots },
    getStoryRevision(story.body) + 1,
    story.body
  );

  const timelineItems = [...material.timeline.items].sort(
    (left, right) => left.position - right.position
  );
  const targetTimelineIndex = timelineItems.findIndex(
    item => item.stableShotId === candidate.target.stableShotId
  );
  if (targetTimelineIndex < 0) {
    throw new Error("视频已生成，但目标镜头已经不在时间轴中");
  }
  const targetItem = timelineItems[targetTimelineIndex];
  const durationMs = candidate.durationSec * 1000;
  timelineItems.splice(targetTimelineIndex, 0, {
    stableShotId: candidate.provisionalStableShotId,
    included: true,
    position: targetTimelineIndex,
    plannedDurationMs: durationMs,
    durationFrames: timelineMsToFrames(durationMs),
    timelineStartFrame: targetItem?.timelineStartFrame ?? 0,
    transform: { ...DEFAULT_TIMELINE_TRANSFORM },
  });
  const nextTimelineItems = timelineItems.map((item, position) => ({
    ...item,
    position,
  }));
  const saved = await insertTransitionShotAtomic({
    storyId: candidate.storyId,
    userId,
    stableShotId: candidate.provisionalStableShotId,
    expectedStoryRevision: getStoryRevision(story.body),
    expectedTimelineVersion: material.timeline.version,
    nextStoryBody: nextBody,
    nextTimelineItems,
  });
  return {
    storyShots: storyShots(saved.story.body),
    storyRevision: getStoryRevision(saved.story.body),
    timelineVersion: saved.timeline.version,
    applied: saved.applied,
    overlay: false,
  };
}

async function finishAndApply(params: {
  candidate: TimelineTransitionCandidate;
  take: VideoTake;
  userId: number;
  providerVideoUrl?: string;
}): Promise<ConfirmEditingTransitionResult> {
  let take = params.take;
  let candidate = params.candidate;
  const outputName = `take-${take.id}.mp4`;
  const outputPath = path.join(localVideoDir(), outputName);
  if (take.status !== "available" || !take.videoUrl || !take.videoKey) {
    if (!params.providerVideoUrl) {
      return {
        status: "error",
        error: "生成任务没有返回可下载的视频",
        takeId: take.id,
        retryable: Boolean(take.taskId),
      };
    }
    let frames: Awaited<ReturnType<typeof prepareCandidateFrames>> | null = null;
    const isOverlay = candidate.placement?.kind === "timeline-overlay";
    const isImagePair = isOverlay || candidate.placement?.kind === "story-shot";
    const savedLastFrame = durableLastFramePath(take.id);
    let lastFramePath: string | null = null;
    if (!isImagePair) {
      lastFramePath = await editingTransitionRuntime.findDurableLastFrame(take.id);
      if (!lastFramePath) {
        frames = await editingTransitionRuntime.prepareCandidateFrames(
          candidate,
          params.userId
        );
        lastFramePath = await editingTransitionRuntime.persistDurableLastFrame(
          take.id,
          frames.lastFrame.path
        );
      }
    }
    const rawPath = path.join(
      localVideoDir(),
      `take-${take.id}.vidu-source.mp4`
    );
    try {
      await downloadVideoToFile(params.providerVideoUrl, rawPath);
      if (isImagePair) {
        await fs.promises.copyFile(rawPath, outputPath);
      } else {
        await hardCutToLastFrame({
          generatedVideoPath: rawPath,
          lastFramePath: lastFramePath!,
          outputPath,
          totalDurationSec: candidate.durationSec,
          cutAtSec: candidate.cutAtSec!,
          fps: 30,
        });
      }
      const metadata = await probeVideoFileMetadata(outputPath);
      validateImagePairMediaDuration(candidate, metadata.durationSec);
      if (
        Math.abs(metadata.width - metadata.height) > 2 ||
        (!isImagePair && metadata.durationSec != null &&
          Math.abs(metadata.durationSec - candidate.durationSec) > 0.15)
      ) {
        throw new Error("生成结果没有通过 1:1 / 时长成片校验");
      }
      take = await patchTake(
        take,
        params.userId,
        {
          status: "available",
          videoKey: outputName,
          videoUrl: `/api/videos/${outputName}`,
          durationSec: metadata.durationSec ?? candidate.durationSec,
          aspectRatio: "1:1",
          extractionCapability: "available",
          errorMessage: null,
        },
        {
          providerVideoUrl: params.providerVideoUrl,
          providerSubmissionAccepted: true,
          generationState: "available",
        }
      );
      await Promise.all([
        fs.promises.rm(rawPath, { force: true }),
        ...(isImagePair
          ? []
          : [fs.promises.rm(savedLastFrame, { force: true })]),
      ]).catch(() => undefined);
    } catch (error) {
      take = await patchTake(
        take,
        params.userId,
        {
          status: "failed",
          errorMessage: error instanceof Error ? error.message : "视频落盘失败",
        },
        { generationState: "postprocess_failed" }
      );
      return {
        status: "error",
        error: take.errorMessage ?? "视频落盘失败",
        takeId: take.id,
        retryable: true,
      };
    } finally {
      await frames?.cleanup().catch(() => undefined);
    }
  }

  try {
    if (candidate.placement?.kind === "story-shot") {
      const material = await getStoryMaterialState(candidate.storyId, params.userId);
      if (!material) throw new Error("故事不存在或无权操作");
      const timelineAdopted = material.timeline.items.some(
        item => item.stableShotId === candidate.provisionalStableShotId
      );
      const storyAdopted = material.shots.some(
        shot => shot.stableShotId === candidate.provisionalStableShotId
      );
      // Only a fully published aggregate may skip source revalidation. A
      // half-published recovery must never replay stale image coordinates.
      if (timelineAdopted && storyAdopted) {
        candidate = { ...candidate, expectedTimelineVersion: material.timeline.version };
      } else {
        const refreshed = await proposeExtractedFrameTransition({
          storyId: candidate.storyId,
          userId: params.userId,
          leftImageId: candidate.placement.left.imageId,
          rightImageId: candidate.placement.right.imageId,
          leftClipId: candidate.placement.left.clipId,
          rightClipId: candidate.placement.right.clipId,
          instruction: candidate.instruction === "用两张时间线抽帧生成上层覆盖视频" ? undefined : candidate.instruction,
          movementAmplitude: candidate.movementAmplitude,
        });
        if (refreshed.status !== "ok" || !overlayCandidateMatchesCanonical(candidate, refreshed.proposal, true)) {
          throw new Error(refreshed.status === "blocked" ? refreshed.reply : "图片视频位置已经变化，请重新选择抽帧");
        }
        const normalizedRefreshed = normalizeCandidate(refreshed.proposal);
        candidate = candidate.modelEngine
          ? { ...normalizedRefreshed, modelEngine: candidate.modelEngine }
          : normalizedRefreshed;
      }
    } else if (candidate.placement?.kind === "timeline-overlay") {
      const material = await getStoryMaterialState(
        candidate.storyId,
        params.userId
      );
      if (!material) throw new Error("故事不存在或无权操作");
      // Compatibility-only recovery for already paid legacy candidates. New
      // proposals are story-shot placements and are revalidated by clip id.
      candidate = { ...candidate, expectedTimelineVersion: material.timeline.version };
    }
    const applied = await applyGeneratedTransition(
      candidate,
      take,
      params.userId
    );
    await selectVideoTimelineSegment(
      {
        storyId: candidate.storyId,
        stableShotId: candidate.provisionalStableShotId,
        takeId: take.id,
        selectionType: "full_take",
      },
      params.userId
    );
    take = await patchTake(
      take,
      params.userId,
      { errorMessage: null },
      { appliedToTimeline: true }
    );
    return {
      status: "applied",
      reply: applied.applied
        ? applied.overlay
          ? "覆盖视频已经生成，已放到最上层并创建对应镜头列；未生成的余段保持为空。"
          : "衔接视频已经生成，并放进两镜之间了。我也替你定位到了新镜头。"
        : applied.overlay
          ? "这条覆盖视频已经在上层，我没有重复采用。"
          : "这条衔接已经在两镜之间，我没有重复插入。",
      takeId: take.id,
      insertedStableShotId: candidate.provisionalStableShotId,
      storyShots: applied.storyShots,
      storyRevision: applied.storyRevision,
      timelineVersion: applied.timelineVersion,
      videoUrl: take.videoUrl!,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "衔接镜头插入失败";
    const persistedTake = await findVideoTakeByIdempotencyKey(
      candidate.storyId,
      params.userId,
      transitionIdempotencyKey(candidate)
    );
    const alreadyApplied = persistedTake
      ? currentSnapshot(persistedTake).appliedToTimeline === true
      : currentSnapshot(take).appliedToTimeline === true;
    await patchTake(persistedTake ?? take, params.userId, { errorMessage: message },
      alreadyApplied ? undefined : { appliedToTimeline: false });
    return {
      status: "error",
      error: message,
      takeId: take.id,
      retryable: true,
    };
  }
}

async function runConfirmation(
  candidate: TimelineTransitionCandidate,
  userId: number
): Promise<ConfirmEditingTransitionResult> {
  candidate = normalizeCandidate(candidate);
  verifyCandidateShape(candidate);
  const idempotencyKey = transitionIdempotencyKey(candidate);
  let take = await findVideoTakeByIdempotencyKey(
    candidate.storyId,
    userId,
    idempotencyKey
  );

  if (take) {
    // 任务一旦创建，首尾帧与提示词以服务端持久化快照为准，客户端只携带 candidateId。
    candidate = storedCandidateForTake(take, candidate);
  }

  if (!take) {
    candidate = await validateBeforePaidSubmission(candidate, userId);
    const reserved = await createVideoTakeIdempotently({
      storyId: candidate.storyId,
      userId,
      stableShotId: candidate.provisionalStableShotId,
      sourceImageId:
        candidate.source.mediaKind === "image"
          ? candidate.source.imageId
          : null,
      promptCompilationId: null,
      status: "submitted",
      provider: "302",
      model:
        v2ModelForEngine(candidate.modelEngine) ??
        (candidate.modelEngine === "wan-2.2" ? "wan-2.2-i2v-fast" : "viduq2-turbo"),
      prompt: candidate.prompt,
      subtitle: candidate.instruction,
      durationSec: candidate.durationSec,
      aspectRatio: "1:1",
      parameterSnapshot: {
        kind: "editing-transition",
        candidate,
        submissionState: "not_started",
        appliedToTimeline: false,
      },
      idempotencyKey,
      extractionCapability: "unavailable",
    });
    take = reserved.take;
    if (!reserved.created) {
      candidate = storedCandidateForTake(take, candidate);
    }
  }

  if (take.status === "available" && take.videoUrl && take.videoKey) {
    return finishAndApply({ candidate, take, userId });
  }
  const snapshot = currentSnapshot(take);
  const claimedAtMs =
    typeof snapshot.submissionClaimedAt === "string"
      ? Date.parse(snapshot.submissionClaimedAt)
      : Number.NaN;
  if (
    !take.taskId &&
    snapshot.submissionState === "submitting" &&
    Number.isFinite(claimedAtMs) &&
    Date.now() - claimedAtMs >= SUBMISSION_CLAIM_STALE_MS
  ) {
    const message =
      "提交权已取得，但服务重启前没有保存 302 任务号；是否扣费无法确认，已停止自动重提。";
    take = await patchTake(
      take,
      userId,
      { status: "unfollowable", errorMessage: message },
      { submissionState: "unknown" }
    );
    return {
      status: "error",
      error: message,
      takeId: take.id,
      retryable: false,
      submissionUnknown: true,
    };
  }
  if (isPreSubmissionImageUploadError(take)) {
    take = await patchTake(
      take,
      userId,
      { status: "submitted", errorMessage: null },
      { submissionState: "not_submitted" }
    );
  }
  const snapshotAfterUploadCheck = currentSnapshot(take);
  if (
    !take.taskId &&
    (take.status === "unfollowable" ||
      snapshotAfterUploadCheck.submissionState === "unknown")
  ) {
    return {
      status: "error",
      error:
        take.errorMessage ??
        "302 是否已收单无法确认，为避免重复扣费已禁止自动重提。",
      takeId: take.id,
      retryable: false,
      submissionUnknown: true,
    };
  }

  let taskId = take.taskId;
  if (!taskId) {
    const claim = await claimEditingTransitionSubmission({
      takeId: take.id,
      storyId: candidate.storyId,
      userId,
    });
    take = claim.take;
    if (!claim.claimed) {
      return {
        status: "processing",
        reply:
          claim.reason === "slot_occupied"
            ? "这个镜头位置已有另一条衔接任务在处理。为避免重复扣费，我没有再次提交 302。"
            : "这条衔接已由另一个请求取得提交权。为避免重复扣费，我会继续等待同一任务状态。",
        takeId: take.id,
        taskId: take.taskId ?? undefined,
      };
    }
    let frames: Awaited<ReturnType<typeof prepareCandidateFrames>> | null =
      null;
    try {
      candidate = await validateBeforePaidSubmission(candidate, userId);
      frames = await editingTransitionRuntime.prepareCandidateFrames(
        candidate,
        userId
      );
      await editingTransitionRuntime.persistDurableLastFrame(
        take.id,
        frames.lastFrame.path
      );
      // 本机代理会把 302 域名解析到 fake-IP；并发建立两条 TLS 连接时，
      // 两张图容易一起在握手阶段断开。上传不计视频任务费用，串行后可复用
      // keep-alive 连接，也避免两次即时重试形成惊群。
      const summarizeMediaRef = (url: unknown): unknown => {
        if (typeof url === "string" && url.startsWith("data:")) {
          return `inline-data:${url.length}b`;
        }
        if (Array.isArray(url)) return url.map(summarizeMediaRef);
        if (url && typeof url === "object") {
          return Object.fromEntries(
            Object.entries(url as Record<string, unknown>).map(([k, v]) => [
              k,
              summarizeMediaRef(v),
            ])
          );
        }
        return url;
      };
      const useDirectVidu =
        (candidate.modelEngine === "vidu-q2-v2" ||
          candidate.modelEngine === "vidu-q2" ||
          !candidate.modelEngine) &&
        hasDirectViduConfig();
      const useWavespeedVidu =
        !useDirectVidu && candidate.modelEngine === "vidu-q2-v2";
      const v2Model =
        useDirectVidu || useWavespeedVidu
          ? null
          : v2ModelForEngine(candidate.modelEngine);
      const useWanDirect =
        !useDirectVidu &&
        !useWavespeedVidu &&
        candidate.modelEngine === "wan-2.2";
      const takeId = take.id;
      const toDataUri = (frame: { bytes: Uint8Array; contentType: string }) =>
        `data:${frame.contentType};base64,${Buffer.from(frame.bytes).toString("base64")}`;
      const uploadFrameFor302V2 = async (
        frame: { bytes: Uint8Array; contentType: string },
        label: "first" | "last"
      ): Promise<string> => {
        const ossConfig = ossConfigFromEnv();
        if (!ossConfig) return toDataUri(frame);
        const ext =
          frame.contentType === "image/jpeg"
            ? "jpg"
            : frame.contentType === "image/webp"
              ? "webp"
              : "png";
        const bytes = Buffer.from(frame.bytes);
        const publicUrl = await putPublicReference({
          key: publicReferenceKey(`transition-${takeId}-${label}.${ext}`, bytes),
          bytes,
          contentType: frame.contentType,
          config: ossConfig,
        });
        if (publicUrl && /^https:\/\//i.test(publicUrl)) {
          return publicUrl;
        }
        throw new ViduSubmissionError(
          "OSS 上传首尾帧未返回公网地址，本次未提交付费任务",
          "not_submitted"
        );
      };
      const needsPublicFrameUrl =
        Boolean(v2Model) || useDirectVidu || useWavespeedVidu;
      const firstImageUrl = needsPublicFrameUrl
        ? await uploadFrameFor302V2(frames.firstFrame, "first")
        : useWanDirect
          ? toDataUri(frames.firstFrame)
          : await uploadFileToVidu(frames.firstFrame);
      const lastImageUrl = needsPublicFrameUrl
        ? await uploadFrameFor302V2(frames.lastFrame, "last")
        : useWanDirect
          ? toDataUri(frames.lastFrame)
          : await uploadFileToVidu(frames.lastFrame);
      let pollProvider:
        | "vidu-direct"
        | "302-wavespeed"
        | "302-v2"
        | "wan"
        | "vidu" = useDirectVidu
        ? "vidu-direct"
        : useWavespeedVidu
          ? "302-wavespeed"
          : v2Model
            ? "302-v2"
            : useWanDirect
              ? "wan"
              : "vidu";
      take = await patchTake(
        take,
        userId,
        { status: "submitted", errorMessage: null },
        {
          submissionState: "submitting",
          pollProvider,
          uploadedFirstImage: summarizeMediaRef(firstImageUrl),
          uploadedLastImage: summarizeMediaRef(lastImageUrl),
          durableLastFrameKey: path.basename(durableLastFramePath(take.id)),
        }
      );
      let submitted: {
        taskId: string;
        submitUrl: string;
        submittedParameters: Record<string, unknown>;
      };
      if (useDirectVidu) {
        submitted = await submitDirectViduTransition({
          prompt: candidate.prompt,
          firstImageUrl,
          lastImageUrl,
          durationSec: candidate.durationSec,
          resolution: candidate.resolution,
          movementAmplitude: candidate.movementAmplitude ?? "auto",
        });
      } else if (useWavespeedVidu) {
        submitted = await submitWavespeedViduTransition({
          prompt: candidate.prompt,
          firstImageUrl,
          lastImageUrl,
          durationSec: candidate.durationSec,
          resolution: candidate.resolution,
          movementAmplitude: candidate.movementAmplitude ?? "auto",
        });
      } else if (v2Model) {
        submitted = await submit302V2TransitionVideo({
          prompt: candidate.prompt,
          firstImageUrl,
          lastImageUrl,
          durationSec: candidate.durationSec,
          resolution: candidate.resolution,
          movementAmplitude: candidate.movementAmplitude ?? "auto",
          v2Model,
        });
      } else if (useWanDirect) {
        submitted = await submitWanTransitionVideo({
          prompt: candidate.prompt,
          firstImageUrl,
          lastImageUrl,
          durationSec: candidate.durationSec,
          resolution: candidate.resolution,
          movementAmplitude: candidate.movementAmplitude ?? "auto",
        });
      } else {
        try {
          submitted = await submitRender("video.vidu-q2-turbo-start-end", {
            spec: {
              prompt: candidate.prompt,
              firstImageUrl,
              lastImageUrl,
              durationSec: candidate.durationSec,
              resolution: candidate.resolution,
              movementAmplitude: candidate.movementAmplitude ?? "auto",
            },
          });
        } catch (viduErr) {
          if (
            viduErr instanceof ViduSubmissionError &&
            viduErr.submissionState === "not_submitted" &&
            /404/.test(viduErr.message)
          ) {
            pollProvider = "302-wavespeed";
            const fallbackFirstUrl = await uploadFrameFor302V2(
              frames.firstFrame,
              "first"
            );
            const fallbackLastUrl = await uploadFrameFor302V2(
              frames.lastFrame,
              "last"
            );
            submitted = await submitWavespeedViduTransition({
              prompt: candidate.prompt,
              firstImageUrl: fallbackFirstUrl,
              lastImageUrl: fallbackLastUrl,
              durationSec: candidate.durationSec,
              resolution: candidate.resolution,
              movementAmplitude: candidate.movementAmplitude ?? "auto",
            });
          } else {
            throw viduErr;
          }
        }
      }
      taskId = submitted.taskId;
      take = await patchTake(
        take,
        userId,
        { status: "processing", taskId, errorMessage: null },
        {
          submissionState: "accepted",
          pollProvider,
          submitUrl: submitted.submitUrl,
          submittedParameters: summarizeMediaRef(submitted.submittedParameters),
          taskId,
        }
      );
    } catch (error) {
      const acceptedWithTaskId = Boolean(taskId);
      const unknown =
        !acceptedWithTaskId &&
        error instanceof ViduSubmissionError &&
        error.submissionState === "unknown";
      take = await patchTake(
        take,
        userId,
        {
          status: acceptedWithTaskId
            ? "processing"
            : unknown
              ? "unfollowable"
              : "failed",
          taskId: taskId ?? null,
          errorMessage:
            error instanceof Error ? error.message : "302 衔接视频提交失败",
        },
        {
          submissionState: acceptedWithTaskId
            ? "accepted"
            : unknown
              ? "unknown"
              : "not_submitted",
          taskId: taskId ?? undefined,
        }
      );
      if (acceptedWithTaskId) {
        return {
          status: "processing",
          reply:
            "302 已返回 taskId，但本次响应链路中断。我已保存同一任务，继续查询不会重复提交。",
          takeId: take.id,
          taskId: taskId!,
        };
      }
      return {
        status: "error",
        error: unknown
          ? `${take.errorMessage}；为避免重复扣费已禁止自动重提。`
          : (take.errorMessage ?? "302 衔接视频提交失败"),
        takeId: take.id,
        retryable: !unknown,
        submissionUnknown: unknown,
      };
    } finally {
      await frames?.cleanup().catch(() => undefined);
    }
  }

  const pollProviderSnapshot = currentSnapshot(take).pollProvider;
  const refreshed =
    pollProviderSnapshot === "vidu-direct"
      ? await waitForDirectViduTransition(taskId)
      : pollProviderSnapshot === "302-wavespeed"
        ? await waitForWavespeedViduTransition(taskId)
        : pollProviderSnapshot === "302-v2"
          ? await waitFor302V2Transition(taskId)
          : pollProviderSnapshot === "wan"
            ? await waitForWanTransition(taskId)
            : await waitForViduTransition(taskId);
  if (refreshed.status === "available") {
    return finishAndApply({
      candidate,
      take,
      userId,
      providerVideoUrl: refreshed.videoUrl,
    });
  }
  if (refreshed.status === "timed_out" || refreshed.status === "query_error") {
    take = await patchTake(
      take,
      userId,
      { status: "timeout", errorMessage: refreshed.message },
      { generationState: "processing" }
    );
    return {
      status: "processing",
      reply:
        refreshed.status === "query_error"
          ? "Vidu 任务暂时查询不到结果。我保留了同一个 taskId，继续查询不会重复提交扣费。"
          : "Vidu 还在生成。我保留了同一个任务，下次继续查询，不会重复提交扣费。",
      takeId: take.id,
      taskId,
    };
  }
  take = await patchTake(
    take,
    userId,
    { status: "failed", errorMessage: refreshed.message },
    { generationState: refreshed.status }
  );
  return {
    status: "error",
    error: take.errorMessage ?? "Vidu 视频生成失败",
    takeId: take.id,
    retryable: false,
  };
}

/**
 * 用户点下确认后的唯一付费入口。同一 candidate 在同一进程内共享同一个 Promise，
 * 持久层再用 videoTake.idempotencyKey 续查同一 task，双层避免重复扣费。
 */
export function confirmEditingTransition(
  candidate: TimelineTransitionCandidate,
  userId: number
): Promise<ConfirmEditingTransitionResult> {
  const lockKey = `${userId}:${candidate.storyId}:${candidate.candidateId}:${candidate.modelEngine ?? "default"}`;
  const active = activeConfirmations.get(lockKey);
  if (active) return active;
  const promise = runConfirmation(candidate, userId).finally(() => {
    if (activeConfirmations.get(lockKey) === promise) {
      activeConfirmations.delete(lockKey);
    }
  });
  activeConfirmations.set(lockKey, promise);
  return promise;
}
