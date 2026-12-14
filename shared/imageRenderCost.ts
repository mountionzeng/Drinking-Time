export const STORYBOARD_IMAGE_CANDIDATE_COUNT = 4;

const MJ_TURBO_TASK_PTC = 0.1;
const REFERENCE_PTC = 0.052;
const REFERENCE_CNY = 0.35;

export type StoryboardImageCostEstimate = {
  currency: "CNY";
  estimatedCny: number;
  candidateCount: typeof STORYBOARD_IMAGE_CANDIDATE_COUNT;
};

export type StoryboardMaskedEditCostEstimate = {
  currency: "CNY";
  estimatedCny: number;
  candidateCount: 1;
};

export type PublishingCoverCostEstimate = {
  currency: "CNY";
  estimatedCny: number;
  candidateCount: typeof STORYBOARD_IMAGE_CANDIDATE_COUNT;
};

export type PublishingCoverFallbackCostEstimate = {
  currency: "CNY";
  estimatedCny: number;
  candidateCount: 1;
};

export const PUBLISHING_COVER_PROFILE = {
  provider: "midjourney",
  aspectRatio: "3:4",
  candidateCount: STORYBOARD_IMAGE_CANDIDATE_COUNT,
  // 302 的 MJ 任务偶尔会在队列中停留超过默认三分钟；封面任务必须等到
  // 供应商明确失败或完成，不能把已被接受、随后会成功的四图任务误报为失败。
  mjTimeoutMs: 10 * 60 * 1000,
  // 封面轮次是「粗选四张试方向」，不是终稿。MJ v7 Draft Mode 官方约 10 倍速度、
  // 半价，且与正式版同源——换方向的成本降下来，画风不会变成另一个模型。
  mjDraft: true,
} as const;

/** MJ v7 Draft Mode 官方定价为标准档的一半。 */
const MJ_DRAFT_COST_RATIO = 0.5;

export const STORYBOARD_MASKED_EDIT_PROFILE = {
  model: "gpt-image-2",
  size: "1024x1024",
  quality: "high",
} as const;

export function estimateStoryboardImageCost(legnextOmniReference = false): StoryboardImageCostEstimate {
  // Legnext V7 Fast with --oref costs 160 credits at 1000 credits/USD.
  const unitCost = legnextOmniReference ? 0.16 : MJ_TURBO_TASK_PTC;
  return {
    currency: "CNY",
    estimatedCny:
      Math.ceil((unitCost * REFERENCE_CNY * 100) / REFERENCE_PTC) /
      100,
    candidateCount: STORYBOARD_IMAGE_CANDIDATE_COUNT,
  };
}

export function estimatePublishingCoverCost(): PublishingCoverCostEstimate {
  const storyboardEstimate = estimateStoryboardImageCost();
  const estimatedCny = PUBLISHING_COVER_PROFILE.mjDraft
    ? Math.ceil(storyboardEstimate.estimatedCny * MJ_DRAFT_COST_RATIO * 100) /
      100
    : storyboardEstimate.estimatedCny;
  return {
    currency: "CNY",
    estimatedCny,
    candidateCount: PUBLISHING_COVER_PROFILE.candidateCount,
  };
}

export function estimatePublishingCoverFallbackCost(): PublishingCoverFallbackCostEstimate {
  const estimate = estimateStoryboardMaskedEditCost();
  return {
    currency: estimate.currency,
    estimatedCny: estimate.estimatedCny,
    candidateCount: 1,
  };
}

/**
 * 302 GPT-image 2 masked edit, 1024²/high.
 * The quote follows 302's documented sample token usage and the existing
 * PTC→CNY conversion used by storyboard image estimates. Actual billing is
 * token based, so the confirmation UI presents this as an estimate.
 */
export function estimatedMaskedEditPtc(): number {
  const inputImageTokens = 10_917;
  const outputImageTokens = 4_160;
  const inputPtcPerMillionTokens = 8;
  const outputPtcPerMillionTokens = 30;
  return (
    (inputImageTokens * inputPtcPerMillionTokens +
      outputImageTokens * outputPtcPerMillionTokens) /
    1_000_000
  );
}

export function estimateStoryboardMaskedEditCost(): StoryboardMaskedEditCostEstimate {
  const estimatedPtc = estimatedMaskedEditPtc();
  const ptcToCny = REFERENCE_CNY / REFERENCE_PTC;
  return {
    currency: "CNY",
    estimatedCny: Math.ceil(estimatedPtc * ptcToCny * 100) / 100,
    candidateCount: 1,
  };
}

/** 302 GPT-image 2 edit: medium (1,056 output tokens, ~25-40s) vs high (4,160 output tokens, ~90-150s). */
export function estimateGptImageEditCost(
  quality: "medium" | "high" = "high"
): StoryboardMaskedEditCostEstimate {
  if (quality === "high") return estimateStoryboardMaskedEditCost();
  const inputImageTokens = 4_000;
  const outputImageTokens = 1_056;
  const estimatedPtc = (inputImageTokens * 8 + outputImageTokens * 30) / 1_000_000;
  const ptcToCny = REFERENCE_CNY / REFERENCE_PTC;
  return {
    currency: "CNY",
    estimatedCny: Math.ceil(estimatedPtc * ptcToCny * 100) / 100,
    candidateCount: 1,
  };
}

/** Local edits generate one low-quality context crop; transparency is applied locally. */
export const LOCAL_IMAGE_PATCH_PROFILE = {
  model: "gpt-image-2",
  size: "1024x1024",
  quality: "low",
  inputFidelity: "low",
  inputSide: 512,
  version: "local-image-patch-v1",
} as const;

export function estimateLocalImagePatchCost(): StoryboardMaskedEditCostEstimate {
  // Two <=512px references, a bounded 2000-character instruction plus style rules,
  // and one low-quality square output. Conservative token budgets, not area billing.
  const estimatedPtc = (2048 * 8 + 3072 * 5 + 272 * 30) / 1_000_000;
  return { currency: "CNY", estimatedCny: Math.ceil(estimatedPtc * (REFERENCE_CNY / REFERENCE_PTC) * 100) / 100, candidateCount: 1 };
}

/** Legnext Retexture / Style Transfer, Fast: 120 credits; $1 = 1000 credits.
 * https://legnext.ai/pricing (verified 2026-11-10). Uses the existing provider
 * quote conversion; returns the actual 1–4 outputs without buying missing ones.
 */
export function estimateStoryboardRetextureCost() {
  return { currency: "CNY" as const, estimatedCny: Math.ceil(0.12 * (REFERENCE_CNY / REFERENCE_PTC) * 100) / 100, candidateCount: 4 as const };
}

/** Supplier routing is taken from the user's explicit instruction, never model prose. */
export function mjEditSupplier(instruction = ""): "legnext" | "302" {
  const affirmative = instruction.replace(/(?:不要|不用|别|不再|do not|don't)[^，。；\n]*302[^，。；\n]*/gi, "");
  return /(?:使用|通过|改用|换用|用|use|via)\s*302(?:\s*[·/／-]?\s*(?:MJ|Midjourney))?/i.test(affirmative) ? "302" : "legnext";
}

/** 302 MJ Edits: 0.05 PTC/task. https://doc.302.ai/317861511e0 */
export function estimateMjOriginalEditCost(instruction = "") {
  return mjEditSupplier(instruction) === "302"
    ? { currency: "CNY" as const, estimatedCny: Math.ceil(0.05 * (REFERENCE_CNY / REFERENCE_PTC) * 100) / 100, candidateCount: 4 as const }
    : estimateStoryboardRetextureCost();
}

/** Only an explicit routing clause selects Kontext; artwork mentioning the name does not. */
export function fluxKontextEditModel(instruction = ""): "pro" | "dev" | null {
  const text = instruction.replace(/^以所选参考图片为基础生成新版，保留未要求修改的主体与画面内容。用户修改要求：\s*/, "");
  const match = /^(?:(?:修改这张图片[:：]\s*|修改第\s*\d+\s*镜图片\s*#\s*\d+\s*[,，]\s*)?(?:请)?(?:使用|通过|改用|换用|用)\s*(?:302\s*[·/／-]?\s*)?FLUX[\s-]+Kontext[\s-]+(Pro|Dev)\s*(?:的)?(?:原图)?(?:精修|编辑|改图|修改)|(?:use|via)\s+(?:302\s+)?FLUX[\s-]+Kontext[\s-]+(Pro|Dev)\s+(?:Edits|original image editing))(?=\s*[,，。；.;\n]|\s*$)/i.exec(text);
  return match ? (match[1] ?? match[2]).toLowerCase() as "pro" | "dev" : null;
}

export function isFluxKontextEdit(instruction = "") { return fluxKontextEditModel(instruction) !== null; }

/** 302 official BFL edit route, 0.04 PTC/image: https://doc.302.ai/304406213e0 */
export function estimateFluxKontextEditCost(model: "pro" | "dev" = "pro"): StoryboardMaskedEditCostEstimate {
  return { currency: "CNY", estimatedCny: Math.ceil((model === "dev" ? 0.03 : 0.04) * (REFERENCE_CNY / REFERENCE_PTC) * 100) / 100, candidateCount: 1 };
}

export function estimateOriginalImageEditCost(instruction: string, provider: "midjourney" | "gpt-image") {
  return provider === "midjourney" ? estimateMjOriginalEditCost(instruction)
    : isFluxKontextEdit(instruction) ? estimateFluxKontextEditCost(fluxKontextEditModel(instruction)!) : estimateStoryboardMaskedEditCost();
}

export function originalImageEditLabel(instruction: string, provider: "midjourney" | "gpt-image") {
  return provider === "midjourney" ? mjEditSupplier(instruction) === "302" ? "302 MJ Edits" : "Legnext MJ Retexture"
    : isFluxKontextEdit(instruction) ? `302 / FLUX Kontext ${fluxKontextEditModel(instruction) === "dev" ? "Dev" : "Pro"}` : "302 / GPT Image 2";
}
