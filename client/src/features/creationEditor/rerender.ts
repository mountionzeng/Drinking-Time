import { PendingShotImageError } from "@shared/shotImageRender";
import { formatComputeQuote } from "@shared/computeMoney";
import type { ShotRenderReferences } from "@shared/shotImageRender";
import type { CreationEditorShot } from "./types";
import { compilePromptRecipe } from "./promptTable/promptRecipe";
import type { PromptRow } from "./promptTable/types";
import {
  estimateStoryboardImageCost,
  STORYBOARD_IMAGE_CANDIDATE_COUNT,
} from "@shared/imageRenderCost";
import type { ImageProvider } from "@shared/imageProvider";

export type RerenderReference = {
  selection?: ShotRenderReferences;
  referenceRevision?: boolean;
  conversationRevision?: boolean;
  parentImageId?: number;
  /** Full frame sent to FLUX Kontext as the visual/style reference. */
  imageUrl?: string;
  /** Cropped face/lower-face anchor used only for identity analysis. */
  identityImageUrl?: string;
  /** Neighboring storyboard frames used only for continuity context. */
  contextImageUrls?: string[];
  /** Publishing cover used for story-wide palette/material/style only. */
  storyStyleImageUrl?: string;
};

export type GenerateForMobileInput = {
  shotImageRequestId?: string;
  multiFrameSlot?: number;
  renderReferences?: ShotRenderReferences;
  referenceRevision?: boolean;
  conversationRevision?: boolean;
  storyId: number;
  shotNo: number;
  prompt: string;
  imageProvider?: ImageProvider;
  gptImageModel?: "gpt-image-2";
  gptImageQuality?: "medium" | "high";
  remixEdit?: boolean;
  draftImageId?: number;
  explicitInstruction?: string;
  exactFrameEdit?: boolean;
  costConfirmation?: {
    accepted: true;
    estimatedCny: number; continueAfterUnknownRequestId?: string;
  };
  styleHint?: string;
  autoSelect?: boolean;
  referenceImageUrl?: string;
  referenceIdentityImageUrl?: string;
  referenceContextImageUrls?: string[];
  storyStyleReferenceImageUrl?: string;
  /** Transparent pixels identify the only region GPT-image may edit. */
  editMaskImageUrl?: string;
};

export type GenerateForMobileResult = {
  timelinePlacementWarning?: string;
  status: "ok" | "error";
  imageUrl?: string;
  imageId?: number;
  /**
   * 这一次供应商任务产出的全部候选（含首张）。一个 MJ turbo 任务原生出四宫格，
   * 只读 imageUrl 会把付过钱的另外三张丢掉。
   */
  candidates?: Array<{ imageId: number; imageUrl: string }>;
  prompt?: string;
  error?: string;
  /** 已被服务商受理但结果尚未回传的任务收据；禁止盲目重复提交。 */
  providerTaskId?: string;
  recoveryPending?: boolean;
  /** 连接在拿到服务商任务号前中断，无法确认是否已受理。 */
  submissionUncertain?: boolean;
};

const MAX_INLINE_REFERENCE_URL_CHARS = 2_500_000;

function isNetworkFetchError(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  return (
    normalized === "failed to fetch" ||
    normalized === "load failed" ||
    normalized.includes("networkerror") ||
    normalized === "fetch failed"
  );
}

export function readableRerenderError(
  error: unknown,
  fallback = "图片生成失败"
): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  if (!message) return fallback;
  if (!isNetworkFetchError(message)) return message;
  return "图片请求在返回前中断，暂时无法判断生成服务是否已经接单。请勿立即重试；没有新候选也不能证明任务未提交，需先检查服务端任务或供应商记录，避免重复付费。";
}

function safeReferenceUrl(value: string | undefined): string | undefined {
  if (!value?.startsWith("data:")) return value;
  return value.length <= MAX_INLINE_REFERENCE_URL_CHARS ? value : undefined;
}

export function buildRerenderPrompt(params: {
  shot: CreationEditorShot;
  rows: readonly PromptRow[];
}): string {
  return compilePromptRecipe(params).finalPrompt;
}

export function createGenerateForMobileInput(params: {
  storyId: number;
  shot: CreationEditorShot;
  rows: readonly PromptRow[];
  autoSelect?: boolean;
  reference?: RerenderReference;
  explicitInstruction?: string;
  exactFrameEdit?: boolean;
  costConfirmation?: {
    accepted: true;
    estimatedCny: number; continueAfterUnknownRequestId?: string;
  };
  imageProvider?: ImageProvider;
  gptImageQuality?: "medium" | "high";
  remixEdit?: boolean;
  editMaskImageUrl?: string;
  multiFrameSlot?: number;
}): GenerateForMobileInput {
  const basePrompt = buildRerenderPrompt({
    shot: params.shot,
    rows: params.rows,
  });
  const isGptRemix =
    params.imageProvider === "gpt-image" && Boolean(params.remixEdit);
  const isGptDirect =
    params.imageProvider === "gpt-image" && !params.reference?.referenceRevision;
  const trimmedInstruction = params.explicitInstruction?.trim() || undefined;
  return {
    shotImageRequestId: crypto.randomUUID(),
    ...(params.multiFrameSlot ? { multiFrameSlot: params.multiFrameSlot } : {}),
    ...(isGptDirect
      ? {
          gptImageModel: "gpt-image-2" as const,
          gptImageQuality: params.gptImageQuality,
        }
      : {}),
    ...(isGptRemix
      ? {
          remixEdit: true,
        }
      : {
          renderReferences: params.reference?.selection,
        }),
    ...(params.reference?.parentImageId && !params.reference?.referenceRevision
      ? { draftImageId: params.reference.parentImageId }
      : {}),
    referenceRevision: params.reference?.referenceRevision,
    conversationRevision: params.reference?.conversationRevision,
    storyId: params.storyId,
    shotNo: params.shot.shotNo,
    imageProvider: params.imageProvider ?? "midjourney",
    prompt: isGptDirect ? trimmedInstruction || basePrompt : basePrompt,
    explicitInstruction: trimmedInstruction,
    exactFrameEdit: params.exactFrameEdit,
    costConfirmation: params.costConfirmation,
    styleHint: params.shot.styleRef || undefined,
    autoSelect: params.reference?.selection ? false : (params.autoSelect ?? true),
    referenceImageUrl: safeReferenceUrl(params.reference?.imageUrl),
    referenceIdentityImageUrl: safeReferenceUrl(
      params.reference?.identityImageUrl
    ),
    referenceContextImageUrls: params.reference?.contextImageUrls
      ?.map(safeReferenceUrl)
      .filter((url): url is string => Boolean(url)),
    storyStyleReferenceImageUrl: safeReferenceUrl(
      params.reference?.storyStyleImageUrl
    ),
    editMaskImageUrl: safeReferenceUrl(params.editMaskImageUrl),
  };
}

export async function rerenderShotImage(params: {
  storyId: number;
  shot: CreationEditorShot;
  rows: readonly PromptRow[];
  autoSelect?: boolean;
  reference?: RerenderReference;
  explicitInstruction?: string;
  exactFrameEdit?: boolean;
  costConfirmation?: {
    accepted: true;
    estimatedCny: number; continueAfterUnknownRequestId?: string;
  };
  imageProvider?: ImageProvider;
  gptImageQuality?: "medium" | "high";
  remixEdit?: boolean;
  editMaskImageUrl?: string;
  multiFrameSlot?: number;
  generate: (input: GenerateForMobileInput) => Promise<GenerateForMobileResult>;
}): Promise<GenerateForMobileResult> {
  const input = createGenerateForMobileInput(params);
  let result: GenerateForMobileResult;
  try {
    // Keep the accepted mutation attached until the server returns. The old
    // 20-second Promise.race only stopped the UI from observing the response;
    // it did not cancel the paid provider job, so late candidates were saved
    // without reaching the query refresh below.
    result = await params.generate(input);
  } catch (error) {
    throw new Error(readableRerenderError(error, "重渲请求失败"));
  }
  if (result.status !== "ok" || !result.imageUrl) {
    if ((result.providerTaskId || result.recoveryPending) && input.shotImageRequestId && (!input.referenceRevision || input.conversationRevision)) {
      throw new PendingShotImageError(result.error || "图片任务已受理，请恢复原任务", input.shotImageRequestId);
    }
    throw new Error(readableRerenderError(result.error, "图片生成失败"));
  }
  return result;
}

export type RerenderShotImageCandidatesResult = {
  results: GenerateForMobileResult[];
  generatedCount: number;
  failedCount: number;
  errors: string[];
};

export function summarizeRerenderBatch(batch: {
  results: GenerateForMobileResult[];
  generatedCount: number;
  failedCount: number;
}, candidateCount?: number) {
  const result = batch.results.at(-1);
  if (!result) throw new Error("图片生成没有返回候选结果");
  if (result.timelinePlacementWarning) {
    throw new Error(`新图已保存在仓库，但未放入图层：${result.timelinePlacementWarning}。请从仓库拖入，不必重新生成。`);
  }
  return {
    generatedCount: candidateCount === 4 ? batch.generatedCount : batch.results[0]?.candidates?.length || 1,
    failedCount: batch.failedCount,
    imageId: result.imageId,
    imageUrl: result.imageUrl,
  };
}

export async function rerenderShotImageCandidates(params: {
  storyId: number;
  shot: CreationEditorShot;
  rows: readonly PromptRow[];
  reference?: RerenderReference;
  explicitInstruction: string;
  exactFrameEdit?: boolean;
  candidateCount: typeof STORYBOARD_IMAGE_CANDIDATE_COUNT;
  costConfirmation: {
    accepted: true;
    estimatedCny: number; continueAfterUnknownRequestId?: string;
  };
  multiFrameSlot?: number;
  generate: (input: GenerateForMobileInput) => Promise<GenerateForMobileResult>;
}): Promise<RerenderShotImageCandidatesResult> {
  const estimate = estimateStoryboardImageCost();
  if (
    params.candidateCount !== estimate.candidateCount ||
    Math.abs(params.costConfirmation.estimatedCny - estimate.estimatedCny) >
      0.001
  ) {
    throw new Error(
      `费用预估已变化，请重新确认预计${formatComputeQuote(estimate.estimatedCny)}`
    );
  }

  const result = await rerenderShotImage({
    storyId: params.storyId,
    shot: params.shot,
    rows: params.rows,
    autoSelect: false,
    reference: params.reference,
    explicitInstruction: params.explicitInstruction,
    exactFrameEdit: params.exactFrameEdit,
    costConfirmation: params.costConfirmation,
    multiFrameSlot: params.multiFrameSlot,
    generate: params.generate,
  });
  // The provider may return one complete fallback frame instead of a four-up
  // grid. Report what actually came back so the board never clones one asset
  // into four fake candidates — but when the task really did produce four,
  // surface all four instead of silently dropping the three we paid for.
  const candidates = result.candidates ?? [];
  const results =
    candidates.length > 1
      ? candidates.map((candidate, index) =>
          index === 0
            ? result
            : {
                ...result,
                imageId: candidate.imageId,
                imageUrl: candidate.imageUrl,
              }
        )
      : [result];
  return {
    results,
    generatedCount: results.length,
    failedCount: 0,
    errors: [],
  };
}
