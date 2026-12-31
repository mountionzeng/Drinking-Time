import { inspectSourceFrame, type FrameReading } from "./sourceFrameReading";
import { bookMotionCost, type BookMotionProfile } from "../../shared/bookMotionModels";
import { submitRender } from "./render/submitRender";
import { isWarehouseVideoSequence, refreshWarehouseVideoSequence } from "./warehouseVideoSequence";
import { directionFromTimeline, readVideoTimelineCues, type VideoTimelineCue } from "./videoTimelineCues";
import { hasUnreviewedFrameRefinement } from "../../shared/chatImageRevision";
import { isKlingVideoRenderMode, shotVideoPriceProfile, shotVideoPriceProfileForMode, type ShotVideoRenderMode } from "../../shared/shotDirector";
import { getVideoModelCapability } from "../../shared/videoModelCapabilities";
import { bookMediaTargetIsCurrent } from "./bookMediaTarget";
import { VIDEO_TASK_POLL_WINDOW_MS } from "../../shared/mediaTask";
import {
  mediaTaskAsyncSubmitEnabled,
  registerVideoMediaTask,
} from "./mediaTaskSwitch";
import {
  mediaBillingEnabled,
  mediaOperationId,
  reserveMedia,
  recordMediaResult,
  finishVideoBilling,
  recoverVideoReceipt,
} from "./mediaComputeBilling";
import { settleOperation } from "./computeLedger";
import { fromYuan } from "../../shared/computeMoney";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { createHash } from "node:crypto";
import { activeArtSystemRecipe, artSystemVideoPrompt, withArtSystemVideoPrompt } from "../../shared/artSystem";
import path from "node:path";
import { probeVideoAudioPresence } from "./videoAudioSeparation";
import {
  clearVideoTimelineSelection,
  createVideoTake,
  findVideoTakeByIdempotencyKey,
  getStoryVideoTimelineSelections,
  getStoryById,
  getVideoTakeById,
  setVideoTimelineSelection,
  updateVideoTake,
} from "../db";
import { ENV } from "../_core/env";
import { getStoryImageAssets, materializeImageInput } from "./imageAssets";
import { buildRenderSnapshot, type RenderProfileSnapshot } from "./render/snapshot";
import {
  getShotVideoProviderStatus,
  shotVideoRenderProfileId,
  refreshShotVideoTask,
  submitShotVideo,
} from "./videoGen";
import { canonicalizeShotNo } from "../../shared/imageAsset";
import { normalizeShotIdentity } from "../../shared/shotIdentity";
import type { VideoTakeStatus } from "../../shared/videoAsset";
import type { VideoTake } from "../../drizzle/schema";
import type { ImageAsset } from "../../shared/imageAsset";
import { VIDEO_TARGET_ASPECT_RATIOS } from "../../shared/videoConform";
import { SHOT_VIDEO_ASPECT_RATIO } from "../../shared/shotDirector";
import {
  decideVideoRenderStrategy,
  VIDEO_ELEMENT_RULE,
  withVideoElementRule,
} from "../../shared/videoMotionPolicy";
import { adaptPromptForVideoModel } from "./videoPromptCondense";
import { localVideoDir, materializeVideoUrl } from "./videoMedia";
import {
  finalizeExpandedVideoFile,
  isRunwayExpandTake,
  refreshRunwayVideoExpandTask,
  runwayPaidResultFailurePatch,
} from "./videoConform";
import {
  directVideoPrompt,
  mjSafeVideoPrompt,
  type VideoPromptDirectorResult,
} from "./videoPromptDirector";
import {
  adaptApprovedPromptForKling45,
  adaptStartEndApprovedPrompt,
  compileKling45Prompt,
  compileMjVideoProviderPrompt,
  compileViduSinglePrompt,
  compileVideoPromptEngineering,
  finalizeVideoPromptEngineering,
  VIDEO_PROMPT_ENGINEERING_VERSION,
} from "./videoPromptEngineering";
import { storyVideoContext } from "./videoShotContext";
import { getStoryMaterialState } from "./storyMaterials";
import {
  submitWavespeedViduShotVideo,
  submitWavespeedViduSingleVideo,
  WAVESPEED_VIDU_START_END_PATH,
  WAVESPEED_VIDU_I2V_PATH,
  WAVESPEED_POLL_PATH,
} from "./videoTransition302";
import { createVideoTakeIdempotently } from "../repositories/videos";
import {
  isShotCameraSequenceTake,
  refreshShotCameraSequenceTake,
} from "./shotVideoSequence";
import {
  isStartEndShotVideoTake,
  refreshStartEndShotVideoTake,
} from "./startEndShotVideoWorkflow";
import {
  createLocalMotionVideoTake,
  isLocalMotionVideoTake,
  refreshLocalMotionVideoTake,
} from "./localMotionVideo";
import {
  PromptLineageValidationError,
  resolveGenerationPromptCompilation,
} from "./promptLineage";

type VideoSubmissionPromptDirectorResult = Omit<
  VideoPromptDirectorResult,
  "source"
> & {
  source: VideoPromptDirectorResult["source"] | "editor-approved";
};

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

function safeParameterValue(key: string, value: unknown, depth = 0): unknown {
  if (typeof value === "string") {
    if (/^data:image\//i.test(value)) return "[source-image]";
    if (/image|url/i.test(key) && (value.length > 200 || /^data:/i.test(value))) return "[source-image]";
    if (/image|url/i.test(key)) return "[source-image]";
    if (value.length > 200) {
      const compact = value.replace(/\s+/g, "");
      if (compact.length > 200 && /^[A-Za-z0-9+/=]+$/.test(compact)) return "[base64]";
    }
    if (value.length > 4096 && !/prompt|text|instruction|dialogue/i.test(key)) {
      return "[omitted-large-payload]";
    }
    return value;
  }
  if (depth >= 8) return "[omitted-deep-payload]";
  if (Array.isArray(value)) {
    return value.map(item => safeParameterValue(key, item, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [subKey, subVal] of Object.entries(value as Record<string, unknown>)) {
      out[subKey] = safeParameterValue(subKey, subVal, depth + 1);
    }
    return out;
  }
  return value;
}

function safeSubmittedParameters(
  parameters: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parameters)) {
    safe[key] = safeParameterValue(key, value);
  }
  return safe;
}

function parameterSnapshotRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isMjVideoTake(take: VideoTake): boolean {
  if (take.model === "mj-video") return true;
  const parameters = parameterSnapshotRecord(take.parameterSnapshot);
  return parameters.submitPath === "/mj/submit/video";
}

async function materializeMjVideoVariants(input: {
  take: VideoTake;
  candidateVideoUrls: readonly string[];
  previewVideoUrl?: string;
  userId: number;
}): Promise<VideoTake> {
  const { take, userId } = input;
  const candidateVideoUrls = Array.from(new Set(input.candidateVideoUrls));
  const parentSnapshot = parameterSnapshotRecord(take.parameterSnapshot);
  const candidateTakeIds: number[] = [];

  for (let index = 0; index < candidateVideoUrls.length; index += 1) {
    const providerVideoUrl = candidateVideoUrls[index];
    const idempotencyKey = hashParts(
      "mj-video-variant",
      take.storyId,
      take.id,
      index,
      providerVideoUrl
    );
    let candidate = await findVideoTakeByIdempotencyKey(
      take.storyId,
      userId,
      idempotencyKey
    );
    if (!candidate) {
      candidate = await createVideoTake({
        storyId: take.storyId,
        userId,
        stableShotId: take.stableShotId,
        sourceImageId: take.sourceImageId,
        promptCompilationId: take.promptCompilationId,
        status: "processing",
        taskId: null,
        provider: take.provider,
        model: take.model,
        prompt: take.prompt,
        subtitle: take.subtitle,
        durationSec: take.durationSec,
        aspectRatio: take.aspectRatio,
        videoUrl: null,
        videoKey: null,
        errorMessage: null,
        parameterSnapshot: {
          ...parentSnapshot,
          sourceTakeId: take.id,
          providerTaskId: take.taskId,
          providerVideoUrl,
          mjVideoVariantIndex: index,
          mjVideoVariantLabel: `V${index + 1}`,
          mjVideoVariantCount: candidateVideoUrls.length,
          resultSelectionRule: "user-select-variant",
        },
        idempotencyKey,
        extractionCapability: "unavailable",
      });
    }

    if (candidate.status !== "available" || !candidate.videoUrl) {
      const managed = await materializeVideoUrl(providerVideoUrl, candidate.id);
      candidate =
        (await updateVideoTake(candidate.id, userId, {
          status: "available",
          videoUrl:
            managed.status === "ok" ? managed.videoUrl : providerVideoUrl,
          videoKey: managed.status === "ok" ? managed.videoKey : null,
          extractionCapability:
            managed.status === "ok" ? "available" : "unavailable",
          errorMessage: null,
        })) ?? candidate;
    }
    candidateTakeIds.push(candidate.id);
  }

  const selections = await getStoryVideoTimelineSelections(
    take.storyId,
    userId
  );
  if (selections.some(selection => selection.takeId === take.id)) {
    await clearVideoTimelineSelection(take.storyId, userId, take.stableShotId);
  }

  return (
    (await updateVideoTake(take.id, userId, {
      status: "unfollowable",
      videoUrl: input.previewVideoUrl ?? take.videoUrl,
      errorMessage: "四宫格仅供比较，请从 V1-V4 中选择一个版本。",
      parameterSnapshot: {
        ...parentSnapshot,
        previewVideoUrl: input.previewVideoUrl ?? take.videoUrl,
        candidateTakeIds,
        candidateVideoCount: candidateVideoUrls.length,
        resultSelectionRule: "user-select-variant",
        candidatesMaterializedAt: new Date().toISOString(),
      },
    })) ?? take
  );
}

function videoReferenceAsset(
  assets: readonly ImageAsset[],
  imageId: number | null | undefined,
  sourceImageId: number
): ImageAsset | null {
  if (imageId == null || imageId === sourceImageId) return null;
  const asset = assets.find(candidate => candidate.id === imageId);
  if (
    !asset ||
    asset.assignment !== "shot" ||
    !isCurrentImageAsset(asset) ||
    asset.availability === "missing"
  ) {
    return null;
  }
  return asset;
}

function isCurrentImageAsset(asset: ImageAsset): boolean {
  return (
    asset.isPrimary ||
    asset.selectionSource === "explicit" ||
    asset.selectionSource === "legacy" ||
    asset.status === "selected"
  );
}

function videoReferenceLabel(asset: ImageAsset): string {
  const shotLabel = asset.canonicalShotNo ?? asset.shotIdentity ?? "UNKNOWN";
  const prompt = asset.prompt?.trim();
  const publicUrl = /^https?:\/\//i.test(asset.imageUrl)
    ? `；公网图：${asset.imageUrl}`
    : "";
  return `${shotLabel} image #${asset.id}${publicUrl}${prompt ? `；画面提示：${prompt}` : ""}`;
}

/**
 * 清洗 prompt 使其适合 MJ-Video API。
 * 首帧已经定义主体和美术风格，视频端只需要运动相关信息。把整份镜头设计、
 * 台词和负面词一并提交，会增加 MJ 参数校验和内容审核误判的概率。
 */
export function sanitizeVideoPrompt(raw: string): string {
  const motionLabelPriority = new Map([
    ["动作", 0],
    ["表演", 1],
    ["环境变化", 2],
    ["相机运动", 3],
    ["主体运动路径", 4],
    ["起始画面", 5],
    ["结束状态", 6],
    ["接上一镜", 7],
    ["接下一镜", 8],
    ["核心视频提示", 9],
  ]);
  const motionLines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .flatMap(line => {
      const match = line.match(/^([^：:]{1,20})[：:]\s*(.+)$/);
      const label = match?.[1].trim() ?? "";
      const priority = motionLabelPriority.get(label);
      if (!match || priority == null) return [];
      return [{ value: match[2].trim(), priority }];
    })
    .sort((left, right) => left.priority - right.priority);
  const source =
    motionLines.length > 0
      ? motionLines.map(line => line.value).join(", ")
      : raw;
  let prompt = source
    .replace(/连续性参考[：:].*/g, "") // 去掉连续性参考指令行
    .replace(/前一镜参考图[：:].*/g, "") // 去掉前一镜参考
    .replace(/后一镜参考图[：:].*/g, "") // 去掉后一镜参考
    .replace(/画面提示[：:].*/g, "") // 去掉画面提示引用
    .replace(/https?:\/\/\S+/gi, "") // MJ 会单独接收 image，不在 prompt 里重复 URL
    .replace(/--[a-z][\w-]*(?:\s+\S+)?/gi, "") // 不接受用户注入 MJ 命令参数
    .replace(/[\r\n]+/g, ", ") // 换行 -> 逗号分隔
    .replace(/[，。；：！？、""''【】（）《》]/g, " ") // 中文标点 -> 空格
    .replace(/[""'']/g, " ") // 引号 -> 空格
    .replace(/[{]/g, "(")
    .replace(/[}]/g, ")") // 花括号 -> 圆括号
    .replace(/\s{2,}/g, " ") // 多个空格合并
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
  if (prompt.length > 320) {
    const head = prompt.slice(0, 320);
    const boundary = Math.max(head.lastIndexOf(","), head.lastIndexOf(" "));
    prompt = (boundary >= 240 ? head.slice(0, boundary) : head).trim();
  }
  return (
    prompt ||
    "subtle natural motion, stable camera, preserve subject and composition"
  );
}

export function explainVideoProviderError(message: string): string {
  if (
    message
      .trim()
      .toLowerCase()
      .includes("prompt parameter error or image not approved")
  ) {
    return "302/MJ 未通过视频提示词或首帧审核。请简化动作描述；若仍失败，请更换当前主图后重试。";
  }
  return message;
}

export function isUnknownVideoSubmissionFailure(message: string): boolean {
  return /timeout|timed out|fetch failed|network|aborted|socket|econnreset/i.test(
    message.trim()
  );
}

function promptWithVideoReferences(params: {
  prompt: string;
  previousReference: ImageAsset | null;
  nextReference: ImageAsset | null;
  forMjVideo?: boolean;
}): string {
  const cleaned = params.forMjVideo
    ? sanitizeVideoPrompt(params.prompt)
    : params.prompt.trim();
  if (params.forMjVideo) return cleaned;
  const lines = [cleaned];
  if (params.previousReference || params.nextReference) {
    lines.push(
      "连续性参考：当前 image 字段只使用本镜已选首帧；以下相邻镜头只用于运动和接镜参考。"
    );
  }
  if (params.previousReference) {
    lines.push(
      `前一镜参考图：${videoReferenceLabel(params.previousReference)}`
    );
  }
  if (params.nextReference) {
    lines.push(`后一镜参考图：${videoReferenceLabel(params.nextReference)}`);
  }
  return lines.filter(Boolean).join("\n");
}

function sanitizeApprovedVideoPrompt(raw: string): string {
  const prompt = mjSafeVideoPrompt(raw.trim())
    .replace(/连续性参考[：:].*/g, "")
    .replace(/前一镜参考图[：:].*/g, "")
    .replace(/后一镜参考图[：:].*/g, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/--[a-z][\w-]*(?:\s+\S+)?/gi, "")
    .trim();
  return (
    prompt ||
    "subtle natural motion, stable camera, preserve subject and composition"
  );
}

function snapshot(input: {
  reviewedRetry?: StartShotVideoJobInput["reviewedRetry"];
  fingerprint?: string;
  timelineCue?: VideoTimelineCue | null;
  renderMode?: ShotVideoRenderMode;
  computeOperationId?: string | null;
  submitUrl?: string;
  submittedParameters?: Record<string, unknown>;
  sourceImageId: number;
  sourceFrameReading?: FrameReading;
  characterReferenceImageUrl?: string;
  storyStyleReferenceImageUrl?: string;
  previousReference?: ImageAsset | null;
  nextReference?: ImageAsset | null;
  durationSec: number;
  aspectRatio: string;
  motion: "low" | "high";
  rerenderRequestId?: string;
  taskId?: string | null;
  promptDirector: VideoSubmissionPromptDirectorResult;
  artSystem?: { version: number; name: string; confirmedImageId?: number; rules: string };
  /** Frozen at submission; poll/recovery read this, never the current VIDEO_302_* config. */
  renderProfile?: RenderProfileSnapshot;
}) {
  const providerStatus = getShotVideoProviderStatus(input.renderMode, input.reviewedRetry?.profile);
  const characterReferenceImageUrl =
    input.characterReferenceImageUrl?.startsWith("data:")
      ? "inline-image"
      : input.characterReferenceImageUrl;
  const storyStyleReferenceImageUrl =
    input.storyStyleReferenceImageUrl?.startsWith("data:")
      ? "inline-image"
      : input.storyStyleReferenceImageUrl;
  return {
    renderMode: input.renderMode,
    ...(input.reviewedRetry && { retryOfTakeId: input.reviewedRetry.sourceTakeId, resolution: "480p" }),
    ...(input.fingerprint ? { fingerprint: input.fingerprint, kind: "chat-cue-opening" } : {}),
    ...(input.timelineCue ? { timelineCue: input.timelineCue } : {}),
    ...(input.renderMode === "economy" ? { resolution: "720p", candidateCount: 1 } : {}),
    computeOperationId: input.computeOperationId,
    provider: "302",
    model: providerStatus.model,
    durationSec: input.durationSec,
    aspectRatio: input.aspectRatio,
    sourceImageId: input.sourceImageId,
    ...(input.sourceFrameReading ? { sourceFrameReading: input.sourceFrameReading } : {}),
    characterReferenceImageUrl,
    storyStyleReferenceImageUrl,
    previousReferenceImageId: input.previousReference?.id,
    previousReferenceShotNo: input.previousReference?.canonicalShotNo,
    nextReferenceImageId: input.nextReference?.id,
    nextReferenceShotNo: input.nextReference?.canonicalShotNo,
    submitPath: providerStatus.submitPath,
    pollPath: providerStatus.pollPath || undefined,
    imageField: providerStatus.imageField,
    motion: input.motion,
    ...(input.renderProfile ? { renderProfile: input.renderProfile } : {}),
    ...(input.artSystem ? { artSystem: input.artSystem } : {}),
    rerenderRequestId: input.rerenderRequestId,
    promptDirector: {
      source: input.promptDirector.source,
      model: input.promptDirector.model,
      analysis: input.promptDirector.analysis,
      materialProfile: input.promptDirector.materialProfile,
      engineering: input.promptDirector.engineering,
      fallbackReason: input.promptDirector.fallbackReason,
    },
    taskId: input.taskId ?? undefined,
    generatedAt: new Date().toISOString(),
    resultSelectionRule: "first-valid-url",
    submitUrl: input.submitUrl,
    submittedParameters: input.submittedParameters
      ? safeSubmittedParameters(input.submittedParameters)
      : undefined,
  };
}

function statusForRefresh(
  status: "failed" | "timeout" | "unfollowable"
): VideoTakeStatus {
  return status;
}

import { resolveStartEndFrameOrder } from "../../shared/startEndFrameConsistency";
import { frameRiskMessage, startEndFramePreflight } from "./startEndFramePreflight";

export type StartShotVideoJobInput = {
  /** Set only after the server rechecks a failed receipt and its confirmed alternative quote. */
  reviewedRetry?: { key: string; sourceTakeId: number; profile: BookMotionProfile };
  /** Verified by the warehouse quote service. Never accepted from the public generator. */
  reviewedOpening?: { key: string; fingerprint: string; sourceImage: string; timelineCue: VideoTimelineCue | null };
  renderMode?: ShotVideoRenderMode;
  bookTarget?: { chapterId: number; moduleId: string; candidateClip?: true };
  bookStoryLook?: string;
  storyId: number;
  shotNo: number;
  stableShotId?: string | null;
  promptCompilationId?: number | null;
  imageId: number;
  characterReferenceImageUrl?: string;
  storyStyleReferenceImageUrl?: string;
  previousReferenceImageId?: number | null;
  nextReferenceImageId?: number | null;
  /** Ordered image asset IDs for native multi-image Reference-to-Video (3..N images). */
  referenceImageIds?: number[];
  prompt: string;
  subtitle?: string;
  durationSec?: number;
  aspectRatio?: string;
  motion?: "low" | "high";
  /** Internal server-only flag for child segments of a confirmed shot camera sequence. Never exposed via tRPC. */
  allowStoryImageFrame?: boolean;
  directorPromptApproved?: boolean;
  rerenderRequestId?: string;
};

export async function resolveShotVideoRenderDecision(
  input: Pick<
    StartShotVideoJobInput,
    "storyId" | "shotNo" | "stableShotId" | "prompt"
  >,
  userId: number
) {
  const stableShotId = normalizeShotIdentity(input.stableShotId);
  const story = await getStoryById(input.storyId, userId);
  if (!story) throw new Error("故事不存在或无权操作");
  const context = stableShotId
    ? storyVideoContext(story.body, stableShotId, input.shotNo)
    : {};
  return decideVideoRenderStrategy({
    ...context.currentShot,
    videoPrompt: context.currentShot?.videoPrompt || input.prompt,
  });
}

export async function startShotVideoJob(
  input: StartShotVideoJobInput,
  userId: number
): Promise<
  | { status: "ok"; take: VideoTake }
  | { status: "error"; error: string; take?: VideoTake }
> {
  const story = await getStoryById(input.storyId, userId);
  if (!story) return { status: "error", error: "故事不存在或无权操作" };
  const assets = await getStoryImageAssets(input.storyId, userId);
  if (!input.reviewedOpening && !input.reviewedRetry && (input.referenceImageIds?.length ?? 0) < 3 && input.nextReferenceImageId && input.nextReferenceImageId !== input.imageId &&
    (input.renderMode === "wan-2.7" || input.renderMode === "economy" || isKlingVideoRenderMode(input.renderMode))) {
    const first = assets.find(candidate => candidate.id === input.imageId);
    const last = assets.find(candidate => candidate.id === input.nextReferenceImageId);
    if (first && last) {
      const warning = await startEndFramePreflight(first, last, assets);
      if (warning) return { status: "error", error: `${frameRiskMessage(warning)} 如仍需生成，请使用首尾帧报价确认。` };
      const order = resolveStartEndFrameOrder({ prompt: input.prompt, firstImageId: first.id, lastImageId: last.id });
      input = { ...input, imageId: order.firstImageId, nextReferenceImageId: order.lastImageId, prompt: order.prompt };
    }
  }
  const asset = assets.find(candidate => candidate.id === input.imageId);
  const canonicalShotNo = canonicalizeShotNo(input.shotNo);
  const stableShotId =
    normalizeShotIdentity(input.stableShotId) ??
    normalizeShotIdentity(asset?.shotIdentity) ??
    (canonicalShotNo
      ? normalizeShotIdentity(`legacy-${canonicalShotNo}`)
      : null);
  if (!input.bookTarget && stableShotId && hasUnreviewedFrameRefinement((story.body as Record<string, unknown>)?.storyboardImageTasks, stableShotId))
    return { status: "error", error: "请先在对话中查看原图与新版，回复采用哪张或保留原图，再生成视频。本次未提交。" };
  const isOwnedBookImage = Boolean(input.bookTarget && await bookMediaTargetIsCurrent({ storyId: input.storyId, userId, imageId: input.imageId, ...input.bookTarget }));
  if (input.bookTarget && !isOwnedBookImage) return { status: "error", error: "书内图片已变化，请重新选择" };
  const storyMaterial = isOwnedBookImage
    ? null
    : await getStoryMaterialState(input.storyId, userId).catch(() => null);
  // Any available, non-rejected image belonging to this story/user may serve
  // as the first frame regardless of its current shot classification.
  if (
    !asset ||
    asset.availability === "missing" ||
    asset.status === "rejected"
  ) {
    return { status: "error", error: "首帧图不存在或不可用" };
  }
  if (!stableShotId) {
    return { status: "error", error: "当前镜头缺少稳定身份，无法追踪视频任务" };
  }
  let promptCompilationId = input.promptCompilationId ?? null;
  try {
    const resolved = isOwnedBookImage ? { compilationId: null } : await resolveGenerationPromptCompilation({
      storyId: input.storyId,
      userId,
      stableShotId,
      modality: "video",
      expectedCompilationId: input.promptCompilationId,
    });
    promptCompilationId = resolved.compilationId;
  } catch (error) {
    if (error instanceof PromptLineageValidationError) {
      return { status: "error", error: error.message };
    }
    throw error;
  }

  let durationSec = input.durationSec ?? 5;
  const aspectRatio = input.aspectRatio ?? SHOT_VIDEO_ASPECT_RATIO;
  const shotImageVersions = storyMaterial?.shots.find(
    shot => shot.stableShotId === stableShotId
  )?.imageVersions;
  const context = isOwnedBookImage
    ? {}
    : storyVideoContext(
        story.body,
        stableShotId,
        input.shotNo,
        storyMaterial?.timeline,
        shotImageVersions
      );
  const artBody = story.body && typeof story.body === "object" && !Array.isArray(story.body) ? story.body as Record<string, unknown> : {};
  const artRecipe = activeArtSystemRecipe(artBody);
  const artBrief = artSystemVideoPrompt(artBody);
  const renderDecision = decideVideoRenderStrategy({
    ...context.currentShot,
    videoPrompt: context.currentShot?.videoPrompt || input.prompt,
  });
  if (!input.reviewedOpening && !input.reviewedRetry && renderDecision.strategy === "local-transform") {
    return createLocalMotionVideoTake({
      storyId: input.storyId,
      userId,
      stableShotId,
      sourceImage: asset,
      promptCompilationId,
      prompt: input.prompt,
      subtitle: input.subtitle,
      durationSec,
      decision: renderDecision,
      aspectRatio: isOwnedBookImage ? input.aspectRatio : undefined,
      rerenderRequestId: input.rerenderRequestId,
    });
  }
  const providerStatus = getShotVideoProviderStatus(input.renderMode, input.reviewedRetry?.profile);
  const motion = input.motion ?? providerStatus.motion;
  if (shotVideoPriceProfile(providerStatus.submitPath) === "mj-turbo") durationSec = 5;
  const previousReference = videoReferenceAsset(
    assets,
    input.previousReferenceImageId,
    input.imageId
  );
  const nextReference = videoReferenceAsset(
    assets,
    input.nextReferenceImageId,
    input.imageId
  );
  const isMjVideo = shotVideoPriceProfile(providerStatus.submitPath) === "mj-turbo";
  const uploadRefOptions = { maxUploadEdge: 1536, jpegQuality: 88 };
  const [identityImageInput, storyStyleImageInput] = await Promise.all([
    input.characterReferenceImageUrl
      ? materializeImageInput(input.characterReferenceImageUrl, userId, uploadRefOptions)
      : Promise.resolve(undefined),
    input.storyStyleReferenceImageUrl
      ? materializeImageInput(input.storyStyleReferenceImageUrl, userId, uploadRefOptions).catch(
          error => {
            console.warn(
              "[videoJobs] story style cover unavailable; continuing from current frame:",
              error instanceof Error ? error.message : error
            );
            return undefined;
          }
        )
      : Promise.resolve(undefined),
  ]);
  const deterministicPrompt = input.directorPromptApproved
    ? sanitizeApprovedVideoPrompt([input.prompt,isOwnedBookImage && input.bookStoryLook].filter(Boolean).join("\n"))
    : promptWithVideoReferences({
        prompt: input.prompt,
        previousReference,
        nextReference,
        forMjVideo: isMjVideo,
      });
  const baseEngineering = compileVideoPromptEngineering({
    fallbackPrompt: deterministicPrompt,
    shotNo: input.shotNo,
    cueCode: context.cueCode,
    draftPrompt: input.prompt,
    subtitle: input.subtitle,
    previousReferenceNote:
      !isMjVideo && previousReference
        ? `前一镜参考图：${videoReferenceLabel(previousReference)}`
        : undefined,
    nextReferenceNote:
      !isMjVideo && nextReference
        ? `后一镜参考图：${videoReferenceLabel(nextReference)}`
        : undefined,
    currentShot: context.currentShot,
    previousShot: context.previousShot,
    nextShot: context.nextShot,
  });
  const preparedEngineering = input.directorPromptApproved
    ? finalizeVideoPromptEngineering(
        baseEngineering,
        deterministicPrompt,
        "editor-approved"
      )
    : baseEngineering;
  const resolvedReferenceIds = Array.isArray(input.referenceImageIds)
    ? [...new Set(input.referenceImageIds.filter(id => Number.isSafeInteger(id) && id > 0))]
    : [];
  const isMultiRefMode = resolvedReferenceIds.length >= 3;
  if (isMultiRefMode) {
    const modelCap = getVideoModelCapability(input.renderMode);
    if (resolvedReferenceIds.length > modelCap.maxFramesPerCall) {
      return {
        status: "error",
        error: `已达到图像上限（${modelCap.label} 最多支持 ${modelCap.maxFramesPerCall} 张参考图，当前已选 ${resolvedReferenceIds.length} 张）`,
      };
    }
  }
  const idempotencyKey = input.reviewedRetry?.key ?? input.reviewedOpening?.key ?? hashParts(
    input.storyId,
    stableShotId,
    input.imageId,
    preparedEngineering.fingerprint,
    artBrief,
    VIDEO_PROMPT_ENGINEERING_VERSION,
    input.subtitle,
    durationSec,
    aspectRatio,
    providerStatus.model,
    providerStatus.submitPath,
    input.renderMode,
    motion,
    input.directorPromptApproved ? "editor-approved" : "auto-directed",
    ENV.videoPrompt302Model,
    previousReference?.id,
    nextReference?.id,
    resolvedReferenceIds.join(","),
    input.characterReferenceImageUrl,
    input.storyStyleReferenceImageUrl,
    input.rerenderRequestId
  );
  const existing = await findVideoTakeByIdempotencyKey(
    input.storyId,
    userId,
    idempotencyKey
  );
  const matchesOpening = (take: VideoTake) => !input.reviewedOpening ||
    parameterSnapshotRecord(take.parameterSnapshot).fingerprint === input.reviewedOpening.fingerprint;
  if (existing && !matchesOpening(existing)) return {status:"error",error:"此请求已有其他回执，请查看原任务"};
  if (existing && (input.reviewedOpening || input.reviewedRetry || existing.status !== "failed")) {
    return { status: "ok", take: existing };
  }

  let sourceImage: string;
  let sourceFrameReading: FrameReading;
  try {
    sourceImage =
      input.reviewedOpening?.sourceImage ??
      (await materializeImageInput(asset.imageUrl, userId, uploadRefOptions));
    sourceFrameReading = await inspectSourceFrame(sourceImage, userId);
  } catch {
    return { status: "error", error: "无法读取本镜首帧，本次未提交视频生成。" };
  }
  const isKlingMode = isKlingVideoRenderMode(input.renderMode);
  const explicitEndAsset =
    !isMultiRefMode &&
    (input.renderMode === "wan-2.7" || input.renderMode === "economy" || isKlingMode) &&
    input.nextReferenceImageId &&
    input.nextReferenceImageId !== input.imageId
      ? nextReference ??
        assets.find(
          candidate =>
            candidate.id === input.nextReferenceImageId &&
            candidate.availability !== "missing" &&
            candidate.status !== "rejected"
        ) ??
        null
      : null;
  const [refResult, timelineCueList, preloadedEndImage] = await Promise.all([
    isMultiRefMode
      ? Promise.all(
          resolvedReferenceIds.map(async refId => {
            const refAsset = assets.find(
              candidate =>
                candidate.id === refId &&
                candidate.availability !== "missing" &&
                candidate.status !== "rejected"
            );
            if (!refAsset) {
              return { error: `参考图 #${refId} 不存在或不可用，本次未提交视频生成。` } as const;
            }
            try {
              const url =
                refId === input.imageId
                  ? sourceImage
                  : await materializeImageInput(refAsset.imageUrl, userId, uploadRefOptions);
              return { url } as const;
            } catch {
              return { error: `无法读取参考图 #${refId}，本次未提交视频生成。` } as const;
            }
          })
        )
      : Promise.resolve(null),
    input.reviewedOpening
      ? Promise.resolve([input.reviewedOpening.timelineCue])
      : isOwnedBookImage
        ? Promise.resolve([null])
        : readVideoTimelineCues(input.storyId, userId, stableShotId, [durationSec]),
    explicitEndAsset?.imageUrl
      ? materializeImageInput(explicitEndAsset.imageUrl, userId, uploadRefOptions).catch(error => {
          console.warn(
            "[videoJobs] end frame unavailable; continuing with start frame only:",
            error instanceof Error ? error.message : error
          );
          return undefined;
        })
      : Promise.resolve(undefined),
  ]);
  let referenceImages: string[] | undefined;
  if (refResult) {
    const failedError = refResult.find(item => typeof item.error === "string")?.error;
    if (failedError) {
      return { status: "error", error: failedError };
    }
    referenceImages = refResult.map(item => (typeof item.url === "string" ? item.url : ""));
  }
  const [timelineCue] = timelineCueList;
  const timelineDirection = directionFromTimeline(timelineCue, isMjVideo, {
    nativeAudioFoleyOnly: isKlingMode,
  });

  const computeOperationId = mediaBillingEnabled()
    ? mediaOperationId("video", userId, `${input.storyId}:${idempotencyKey}`)
    : null;
  if (computeOperationId) {
    try {
      const reservation = await reserveMedia({
        operationId: computeOperationId,
        userId,
        storyId: input.storyId,
        requestHash: idempotencyKey,
        maxCostMinor: fromYuan(
          input.reviewedRetry ? bookMotionCost(input.reviewedRetry.profile, durationSec) :
            estimateShotVideoCost({ durationSec, motion, priceProfile: shotVideoPriceProfileForMode(input.renderMode, providerStatus.submitPath) }).estimatedCny
        ),
      });
      if (reservation.outcome === "replayed") {
        const previous = await findVideoTakeByIdempotencyKey(
          input.storyId,
          userId,
          idempotencyKey
        );
        return previous && matchesOpening(previous)
          ? { status: "ok", take: previous }
          : {
              status: "error",
              error: "视频正在生成或结果待核对，不会重复提交",
            };
      }
    } catch (error) {
      return {
        status: "error",
        error: error instanceof Error ? error.message : "视频预占失败",
      };
    }
  }
  let providerStarted = false;
  try {
    const promptDirector: VideoSubmissionPromptDirectorResult =
      input.directorPromptApproved
        ? {
            prompt: deterministicPrompt,
            source: "editor-approved",
            model: "",
            analysis: null,
            materialProfile: null,
            engineering: preparedEngineering,
            fallbackReason: "用户已在故事版确认并应用导演方案",
          }
        : isMjVideo
          ? await directVideoPrompt({
              imageInput: sourceImage,
              identityImageInput,
              storyStyleImageInput,
              fallbackPrompt: deterministicPrompt,
              shotNo: input.shotNo,
              draftPrompt: [input.prompt, artBrief].filter(Boolean).join("\n"),
              subtitle: input.subtitle,
              storyTitle: story?.title,
              ...context,
            })
          : {
              prompt: preparedEngineering.finalPrompt,
              source: "deterministic-fallback",
              model: "",
              analysis: null,
              materialProfile: null,
              engineering: preparedEngineering,
              fallbackReason: "当前视频供应商不是 MJ-Video",
            };
    const hasEndFrame = Boolean(
      input.nextReferenceImageId && input.nextReferenceImageId !== input.imageId
    );
    const directedVideoPrompt =
      isMjVideo && !input.directorPromptApproved
        ? compileMjVideoProviderPrompt(promptDirector.engineering)
        : input.renderMode === "economy" && !input.directorPromptApproved
          ? compileViduSinglePrompt(promptDirector.engineering, { hasEndFrame })
          : isKlingMode
            ? input.directorPromptApproved
              ? adaptApprovedPromptForKling45(
                  promptDirector.prompt,
                  promptDirector.engineering,
                  { durationSec, hasEndFrame, artBrief }
                )
              : compileKling45Prompt(promptDirector.engineering, {
                  durationSec,
                  hasEndFrame,
                })
            : hasEndFrame || isMultiRefMode
              ? adaptStartEndApprovedPrompt(promptDirector.prompt, {
                  hasEndFrame,
                  isMultiRef: isMultiRefMode,
                })
              : promptDirector.prompt;
    const localDirection = sourceFrameReading.boundaries.length
      ? "Track the existing boundaries through motion; keep their contrast and material continuous."
      : "Carry local shading and fine texture through the motion.";
    const isLimitedPromptMode = input.renderMode === "economy" || input.renderMode === "wan-2.7";
    const maxAuthorChars = isLimitedPromptMode
      ? Math.max(1, 2000 - VIDEO_ELEMENT_RULE.length - 1)
      : isKlingMode
        ? Math.max(1, 20000 - VIDEO_ELEMENT_RULE.length - 1)
        : isMjVideo
          ? 500
          : 5000;
    const measuredMotion = !input.directorPromptApproved && directedVideoPrompt.length + localDirection.length + 1 <= maxAuthorChars
      ? directedVideoPrompt + "\n" + localDirection : directedVideoPrompt;
    const authoredPrompt = withArtSystemVideoPrompt(measuredMotion, artBody, maxAuthorChars);
    const rawVideoPrompt = input.reviewedOpening || input.reviewedRetry
      ? input.prompt
      : timelineDirection
        ? hasEndFrame || isMultiRefMode
          ? authoredPrompt + "\n" + timelineDirection
          : timelineDirection + "\n" + authoredPrompt
        : authoredPrompt;
    const adaptedPrompt = isLimitedPromptMode
      ? await adaptPromptForVideoModel({
          prompt: rawVideoPrompt,
          renderMode: input.renderMode,
        })
      : { prompt: rawVideoPrompt };
    const videoPrompt = adaptedPrompt.prompt;

    const renderProfile = buildRenderSnapshot(input.reviewedRetry?.profile ?? shotVideoRenderProfileId(input.renderMode), {
      endpoint: providerStatus.submitPath,
      pollPath: providerStatus.pollPath || undefined,
      baseUrl: providerStatus.baseUrl,
      model: providerStatus.model || undefined,
      params: { durationSec, motion, aspectRatio },
      quoteInput: { durationSec, motion },
      promptChars: videoPrompt.length,
    });
    const takeInput = {
      storyId: input.storyId,
      userId,
      stableShotId,
      sourceImageId: input.imageId,
      promptCompilationId,
      status: "submitted" as const,
      provider: providerStatus.provider,
      model: providerStatus.model || "unconfigured",
      prompt: videoPrompt,
      subtitle: input.subtitle ?? null,
      durationSec,
      aspectRatio,
      parameterSnapshot: snapshot({
        reviewedRetry: input.reviewedRetry,
        sourceFrameReading,
        fingerprint:input.reviewedOpening?.fingerprint,
        timelineCue,
        renderMode: input.renderMode,
        computeOperationId,
        sourceImageId: input.imageId,
        ...(resolvedReferenceIds.length ? { referenceImageIds: resolvedReferenceIds } : {}),
        previousReference,
        nextReference,
        characterReferenceImageUrl: input.characterReferenceImageUrl,
        storyStyleReferenceImageUrl: input.storyStyleReferenceImageUrl,
        durationSec,
        aspectRatio,
        motion,
        rerenderRequestId: input.rerenderRequestId,
        promptDirector,
        renderProfile,
        ...(artRecipe?.system ? { artSystem: { version: artRecipe.version, name: artRecipe.system.name, confirmedImageId: artRecipe.system.confirmedImageId, rules: artBrief } } : {}),
      }),
      idempotencyKey,
      extractionCapability: "unavailable" as const,
    };
    const claim = input.reviewedOpening || input.reviewedRetry ? await createVideoTakeIdempotently(takeInput) : { take:await createVideoTake(takeInput), created:true };
    const take = claim.take;
    if (!claim.created) return matchesOpening(take) ? {status:"ok",take} : {status:"error",error:"此请求已有其他回执，请查看原任务"};

    providerStarted = true;
    const endImage = preloadedEndImage;
    const shotInput = {
      renderMode: input.renderMode,
      prompt: videoPrompt,
      sourceImage,
      ...(referenceImages ? { referenceImages } : endImage ? { endImage } : {}),
      subtitle: input.subtitle,
      durationSec,
      aspectRatio,
      motion,
    };
    let submitted = input.reviewedRetry
      ? await submitRender(input.reviewedRetry.profile, { input: shotInput })
      : await submitShotVideo(shotInput);
    let fallbackRoute: { submitPath: string; pollPath: string; model: string } | null = null;
    if (
      !input.reviewedRetry &&
      input.renderMode === "economy" &&
      submitted.status !== "ok" &&
      submitted.submissionState === "not_submitted" &&
      /404/.test(submitted.message)
    ) {
      const safeDuration = Math.min(8, Math.max(1, Math.round(durationSec)));
      const ruledPrompt = withVideoElementRule(videoPrompt);
      if (endImage) {
        submitted = await submitWavespeedViduShotVideo({
          prompt: ruledPrompt,
          sourceImage,
          endImage,
          durationSec: safeDuration,
          resolution: "720p",
        });
        if (submitted.status === "ok") {
          fallbackRoute = {
            submitPath: WAVESPEED_VIDU_START_END_PATH,
            pollPath: WAVESPEED_POLL_PATH,
            model: "viduq2-turbo",
          };
        }
      } else {
        submitted = await submitWavespeedViduSingleVideo({
          prompt: ruledPrompt,
          sourceImage,
          durationSec: safeDuration,
          resolution: "720p",
        });
        if (submitted.status === "ok") {
          fallbackRoute = {
            submitPath: WAVESPEED_VIDU_I2V_PATH,
            pollPath: WAVESPEED_POLL_PATH,
            model: "viduq2-turbo",
          };
        }
      }
    }

    if (submitted.status !== "ok") {
      const error = explainVideoProviderError(submitted.message);
      const unknownSubmission = submitted.submissionState !== "not_submitted";
      if (computeOperationId)
        await settleOperation({
          operationId: computeOperationId,
          outcome: {
            kind: unknownSubmission
              ? "submission_unknown"
              : "not_charged_failure",
          },
        });
      const errorMessage = unknownSubmission
        ? `${error}；付费提交结果未知，为避免重复扣费，请不要直接重试。`
        : error;
      const failed = await updateVideoTake(take.id, userId, {
        status: unknownSubmission ? "unfollowable" : "failed",
        errorMessage,
        taskId: submitted.taskId ?? null,
        parameterSnapshot: { ...parameterSnapshotRecord(take.parameterSnapshot),
          ...(submitted.providerError && { providerError: submitted.providerError }),
          ...(!unknownSubmission && { generationState: "submit_rejected" }) },
      });
      return { status: "error", error: errorMessage, take: failed ?? take };
    }

    if (computeOperationId) {
      await recordMediaResult(computeOperationId, providerStatus.provider, {
        taskId: submitted.taskId,
        videoUrl: submitted.videoUrl,
        takeId: take.id,
      });
      if (submitted.videoUrl)
        await finishVideoBilling(take, { videoUrl: submitted.videoUrl });
    }
    const effectiveRoute =
      fallbackRoute ??
      (submitted.submitPath && submitted.pollPath
        ? {
            submitPath: submitted.submitPath,
            pollPath: submitted.pollPath,
            model: submitted.providerModel ?? providerStatus.model,
          }
        : null);
    // Persist the task before downloading; a failed download cannot lose its receipt.
    await updateVideoTake(take.id, userId, {
      taskId: submitted.taskId ?? null,
      status: "processing",
      ...(effectiveRoute ? { model: effectiveRoute.model } : {}),
      ...(submitted.submitUrl || effectiveRoute
        ? {
            parameterSnapshot: {
              ...parameterSnapshotRecord(take.parameterSnapshot),
              ...(submitted.submitUrl ? { submitUrl: submitted.submitUrl } : {}),
              ...(effectiveRoute
                ? {
                    submitPath: effectiveRoute.submitPath,
                    pollPath: effectiveRoute.pollPath,
                    model: effectiveRoute.model,
                  }
                : {}),
            },
          }
        : {}),
    });
    if (submitted.taskId && !submitted.videoUrl && mediaTaskAsyncSubmitEnabled()) {
      // Background worker fetches/downloads/settles even if nobody keeps the page open.
      await registerVideoMediaTask({
        userId,
        storyId: input.storyId,
        takeId: take.id,
        providerTaskId: submitted.taskId,
      }).catch(error =>
        console.warn("[video-task] register failed; client polling still works", {
          takeId: take.id,
          error: error instanceof Error ? error.message : "unknown",
        })
      );
    }
    const managed = submitted.videoUrl
      ? await materializeVideoUrl(submitted.videoUrl, take.id)
      : null;
    const submittedPrompt =
      typeof submitted.submittedParameters?.prompt === "string"
        ? submitted.submittedParameters.prompt
        : videoPrompt;
    const updated = await updateVideoTake(take.id, userId, {
      status: submitted.videoUrl ? "available" : "processing",
      ...(effectiveRoute ? { model: effectiveRoute.model } : {}),
      prompt: submittedPrompt,
      taskId: submitted.taskId ?? null,
      videoUrl:
        managed?.status === "ok"
          ? managed.videoUrl
          : (submitted.videoUrl ?? null),
      videoKey: managed?.status === "ok" ? managed.videoKey : null,
      extractionCapability:
        managed?.status === "ok" ? "available" : "unavailable",
      parameterSnapshot: {
        ...snapshot({
          reviewedRetry: input.reviewedRetry,
          sourceFrameReading,
          fingerprint:input.reviewedOpening?.fingerprint,
          rerenderRequestId:input.rerenderRequestId,
          timelineCue,
          renderMode: input.renderMode,
          computeOperationId,
          submitUrl: submitted.submitUrl,
          submittedParameters: submitted.submittedParameters,
          sourceImageId: input.imageId,
          ...(resolvedReferenceIds.length ? { referenceImageIds: resolvedReferenceIds } : {}),
          previousReference,
          nextReference,
          characterReferenceImageUrl: input.characterReferenceImageUrl,
          storyStyleReferenceImageUrl: input.storyStyleReferenceImageUrl,
          durationSec,
          aspectRatio,
          motion,
          taskId: submitted.taskId,
          promptDirector,
          renderProfile,
          ...(artRecipe?.system ? { artSystem: { version: artRecipe.version, name: artRecipe.system.name, confirmedImageId: artRecipe.system.confirmedImageId, rules: artBrief } } : {}),
        }),
        ...(effectiveRoute
          ? {
              submitPath: effectiveRoute.submitPath,
              pollPath: effectiveRoute.pollPath,
              model: effectiveRoute.model,
            }
          : {}),
      },
    });

    return { status: "ok", take: updated ?? take };
  } catch (error) {
    if (computeOperationId)
      await settleOperation({
        operationId: computeOperationId,
        outcome: {
          kind: providerStarted ? "submission_unknown" : "not_charged_failure",
        },
      });
    return {
      status: "error",
      error: error instanceof Error ? error.message : "视频提交失败",
    };
  }
}

export async function refreshVideoTakeStatus(
  takeId: number,
  userId: number
): Promise<
  { status: "ok"; take: VideoTake } | { status: "error"; error: string }
> {
  let take = await getVideoTakeById(takeId, userId);
  if (!take) return { status: "error", error: "视频任务不存在或无权操作" };
  if (isWarehouseVideoSequence(take)) return refreshWarehouseVideoSequence(take, userId);
  take = await recoverVideoReceipt(take);
  if (isLocalMotionVideoTake(take)) {
    return refreshLocalMotionVideoTake(take, userId);
  }
  if (isStartEndShotVideoTake(take)) {
    return refreshStartEndShotVideoTake(take, userId);
  }
  if (isShotCameraSequenceTake(take)) {
    return refreshShotCameraSequenceTake(take, userId);
  }
  if (!take.taskId) {
    // The take is persisted before submitting to the provider. A concurrent
    // warehouse refresh must not terminate the chat watcher during submission.
    if (take.status === "submitted" && Date.now() - new Date(take.createdAt).getTime() < 5 * 60_000) {
      return { status: "ok", take };
    }
    if (take.status === "available" || take.status === "failed") {
      return { status: "ok", take };
    }
    const updated = await updateVideoTake(take.id, userId, {
      status: "unfollowable",
      errorMessage: "视频任务没有返回 taskId，无法继续查询。",
    });
    return { status: "ok", take: updated ?? take };
  }

  const refreshed = isRunwayExpandTake(take)
    ? await refreshRunwayVideoExpandTask(take.taskId)
    : await refreshShotVideoTask(take.taskId, {
        renderMode: parameterSnapshotRecord(take.parameterSnapshot).renderMode === "economy" ? "economy" : "existing",
        // Poll the vendor/route this take was submitted to, not today's config.
        snapshot: parameterSnapshotRecord(take.parameterSnapshot),
      });
  if (refreshed.status === "available") {
    await finishVideoBilling(take, { videoUrl: refreshed.videoUrl });
    const mjCandidateVideoUrls =
      "candidateVideoUrls" in refreshed &&
      Array.isArray(refreshed.candidateVideoUrls)
        ? refreshed.candidateVideoUrls
        : undefined;
    if (
      isMjVideoTake(take) &&
      mjCandidateVideoUrls &&
      mjCandidateVideoUrls.length > 1
    ) {
      const parent = await materializeMjVideoVariants({
        take,
        candidateVideoUrls: mjCandidateVideoUrls,
        previewVideoUrl:
          "previewVideoUrl" in refreshed &&
          typeof refreshed.previewVideoUrl === "string"
            ? refreshed.previewVideoUrl
            : undefined,
        userId,
      });
      return { status: "ok", take: parent };
    }
    const managed = await materializeVideoUrl(refreshed.videoUrl, take.id);
    let finalVideo =
      managed.status === "ok"
        ? { videoUrl: managed.videoUrl, videoKey: managed.videoKey }
        : { videoUrl: refreshed.videoUrl, videoKey: null };
    if (isRunwayExpandTake(take)) {
      if (managed.status !== "ok") {
        const failure = runwayPaidResultFailurePatch(managed.message);
        const failed = await updateVideoTake(take.id, userId, {
          ...failure,
          parameterSnapshot: {
            ...parameterSnapshotRecord(take.parameterSnapshot),
            providerVideoUrl: refreshed.videoUrl,
            providerSubmissionAccepted: true,
          },
        });
        return { status: "ok", take: failed ?? take };
      }
      const targetAspectRatio = VIDEO_TARGET_ASPECT_RATIOS.find(
        ratio => ratio === take.aspectRatio
      );
      if (!targetAspectRatio) {
        const failure = runwayPaidResultFailurePatch(
          `不支持的目标比例：${take.aspectRatio}`
        );
        const failed = await updateVideoTake(take.id, userId, {
          ...failure,
          parameterSnapshot: {
            ...parameterSnapshotRecord(take.parameterSnapshot),
            providerVideoUrl: refreshed.videoUrl,
            providerVideoKey: managed.videoKey,
            providerSubmissionAccepted: true,
          },
        });
        return { status: "ok", take: failed ?? take };
      }
      try {
        finalVideo = await finalizeExpandedVideoFile({
          sourcePath: path.join(localVideoDir(), managed.videoKey),
          takeId: take.id,
          targetAspectRatio,
        });
      } catch (error) {
        const failure = runwayPaidResultFailurePatch(
          error instanceof Error ? error.message : "AI 外扩结果尺寸统一失败"
        );
        const failed = await updateVideoTake(take.id, userId, {
          ...failure,
          parameterSnapshot: {
            ...parameterSnapshotRecord(take.parameterSnapshot),
            providerVideoUrl: refreshed.videoUrl,
            providerVideoKey: managed.videoKey,
            providerSubmissionAccepted: true,
          },
        });
        return { status: "ok", take: failed ?? take };
      }
    }
    const embeddedAudio = finalVideo.videoKey
      ? await probeVideoAudioPresence(path.join(localVideoDir(), finalVideo.videoKey)).catch(() => undefined)
      : undefined;
    const updated = await updateVideoTake(take.id, userId, {
      status: "available",
      videoUrl: finalVideo.videoUrl,
      videoKey: finalVideo.videoKey,
      extractionCapability: finalVideo.videoKey ? "available" : "unavailable",
      errorMessage: null,
      ...(embeddedAudio
        ? {
            parameterSnapshot: {
              ...parameterSnapshotRecord(take.parameterSnapshot),
              embeddedAudio,
            },
          }
        : {}),
    });
    const ready = updated ?? take;
    if (isRunwayExpandTake(take) && ready.status === "available") {
      await setVideoTimelineSelection({
        storyId: ready.storyId,
        userId,
        stableShotId: ready.stableShotId,
        takeId: ready.id,
        rangeId: null,
        selectionType: "full_take",
      });
    }
    return { status: "ok", take: ready };
  }
  if (refreshed.status === "processing") {
    const updated = await updateVideoTake(take.id, userId, {
      status: "processing",
      errorMessage: null,
    });
    return { status: "ok", take: updated ?? take };
  }

  // Switch off = original behaviour (any non-ok refresh freezes the hold as unknown).
  const decision = mediaTaskAsyncSubmitEnabled()
    ? decideVideoRefreshFailure(
        refreshed,
        Date.now() - new Date(take.createdAt).getTime()
      )
    : "unknown";
  if (decision === "keep_processing") {
    // Our query failed or timed out; the provider task is still alive. Keep the hold, retry later.
    console.warn("[video-task] status query failed; kept processing", {
      takeId: take.id,
      taskId: take.taskId,
      status: refreshed.status,
      message: refreshed.message,
    });
    const updated = await updateVideoTake(take.id, userId, {
      status: "processing",
      errorMessage: "视频仍在生成，暂时查不到进度，稍后会自动重试。",
    });
    return { status: "ok", take: updated ?? take };
  }
  await finishVideoBilling(
    take,
    decision === "failed" ? { failed: true } : { unknown: true }
  );
  const providerError = "providerError" in refreshed ? refreshed.providerError : undefined;
  const updated = await updateVideoTake(take.id, userId, {
    status: statusForRefresh(refreshed.status),
    errorMessage: explainVideoProviderError(refreshed.message),
    parameterSnapshot: { ...parameterSnapshotRecord(take.parameterSnapshot), ...(providerError ? { providerError } : {}),
      generationState: refreshed.status === "failed" && "providerConfirmed" in refreshed && refreshed.providerConfirmed ? "task_failed" : "query_error" },
  });
  return { status: "ok", take: updated ?? take };
}

/**
 * A non-ok status refresh. Only a provider-confirmed FAILURE releases the hold; our own
 * query errors/timeouts keep the take processing until the poll window ends, after which
 * the hold stays frozen for reconciliation (never released by time).
 */
export function decideVideoRefreshFailure(
  refreshed: { status: string; providerConfirmed?: true; queryFailed?: true },
  ageMs: number
): "keep_processing" | "failed" | "unknown" {
  if (refreshed.status === "failed" && refreshed.providerConfirmed) return "failed";
  const transient =
    refreshed.status === "timeout" ||
    (refreshed.status === "failed" && refreshed.queryFailed === true);
  if (transient && ageMs < VIDEO_TASK_POLL_WINDOW_MS) return "keep_processing";
  return "unknown";
}
