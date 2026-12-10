import { formatComputeQuote } from "../../shared/computeMoney";
/**
 * Creation Agent — server-side service for the Creation Engine.
 *
 * Receives conversation + project context (cards, script, shots), infers the
 * focus shot, determines when to generate images, and calls imageGen / segmentation.
 */

import { hasStoryAgentCompute } from "../_core/agentChannel";
import { VISUAL_ASSET_KINDS } from "../../shared/visualAssets";
import { runJsonAgent } from "./agentRuntime";
import { goalGuidance, type CreationGoal } from "./creationGoal";
import {
  editImage,
  generateImage,
  type ImageGenResult,
  type ImageProvider,
} from "./imageGen";
import { composeScenePrompt } from "./composeScenePrompt";
import { deriveInjection } from "./imageInjection";
import { renderViaGate } from "./renderGate";
import { getStoryById } from "../repositories/stories";
import { readStoryImageMemory } from "../repositories/storyMemoryDocument";
import { storyShotVisualSource } from "../../shared/promptContext";
import { storyImageAspectRatio } from "../../shared/storyCreativeMemory";
import { storyImageStyleOverride } from "../../shared/artSystem";
import { resolveFilmStyleReference } from "./filmStyleReference";
import { withDeadline } from "./providerDeadline";
import {
  createGeneratedImage,
  createImageSignal,
  reassignImage as reassignGeneratedImage,
} from "../db";
import {
  characterReferenceOf,
  normalizeStoryArtDirection,
  type ArtRecipeDNA,
} from "../../shared/artDirection";
import { canonicalizeShotNo, type ImageAsset } from "../../shared/imageAsset";
import {
  ensureShotIdentities,
  normalizeShotIdentity,
} from "../../shared/shotIdentity";
import type { SceneAnalysis } from "../../shared/sceneAnalysis";
import { analyzeVisionReference } from "../archive/visionAgent";
import { materializeImageInput } from "./imageAssets";
import { collectShotImageReferences } from "./shotImageReferences";
import {
  directImagePrompt,
  type ImageReferencePurpose,
} from "./imagePromptDirector";
import { renderContextFromStory } from "../../shared/renderContextPack";
import {
  PromptLineageValidationError,
  resolveGenerationPromptCompilation,
} from "./promptLineage";
import { resolveVisualAssetGenerationContext } from "./visualAssetGenerationContext";
import { inspectVisualAssetConsistency } from "./visualAssetConsistencyGate";
import { estimateStoryboardImageCost } from "../../shared/imageRenderCost";

// ── Types ──

type ChatTurn = { role: "user" | "assistant"; content: string };

export type ShotContext = {
  shotNo: string;
  subject: string;
  action: string;
  dialogue: string;
  shotType: string;
  mood: string;
  promptDraft?: string;
};

export type CreationAgentInput = {
  message: string;
  history?: ChatTurn[];
  cards?: Array<{ content: string; emotion?: string }>;
  currentScript?: string;
  shots?: ShotContext[];
  currentFocusShotNo?: string;
  projectId: number;
  storyId?: number | null;
  userId: number;
  imageProvider?: ImageProvider;
  artDirection?: ArtRecipeDNA;
  referenceImages?: string[];
  story?: { body: unknown } | null;
  /** 创作目标（求职/社媒/记录）。决定生成时往哪个方向用力，默认 unset=行为不变。 */
  goal?: CreationGoal;
  /** 图片资产层（codex 合并）：当前项目的统一图片资产投影 */
  assets?: ImageAsset[];
};

export type GenerateImageToolCall = {
  tool: "generateImage";
  prompt: string;
  shotNo: string;
  sceneAnalysis?: SceneAnalysis;
};

export type ProposeSceneToolCall = {
  tool: "proposeScene";
  shotNo?: string;
  sceneAnalysis: SceneAnalysis;
};

export type UpdateFocusToolCall = {
  tool: "updateFocus";
  shotNo: string;
};

export type UpdateShotPromptToolCall = {
  tool: "updateShotPrompt";
  shotNo: string;
  promptDraft: string;
};

/** 铺整张镜头表：当用户讲完素材/经历，聊聊把它蒸馏成 storyDigest，
 *  由路由层用现成的 synthesizeShotList 合成整张镜头表写到当前故事。 */
export type BuildShotListToolCall = {
  tool: "buildShotList";
  storyDigest: string;
};

export type AnalyzeImageToolCall = {
  tool: "analyzeImage";
  imageId?: number;
};

export type ReviseImageToolCall = {
  tool: "reviseImage";
  prompt: string;
  shotNo?: string;
  imageId?: number;
};

export type SelectImageToolCall = {
  tool: "selectImage";
  imageId: number;
};

export type ReassignImageToolCall = {
  tool: "reassignImage";
  imageId: number;
  newShotNo: string;
};

export type SetCharacterAnchorToolCall = {
  tool: "setCharacterAnchor";
  imageId?: number;
  imageUrl?: string;
};

export type CreateCharacterFromPhotoToolCall = {
  tool: "createCharacterFromPhoto";
  photoUrl: string;
};

type ToolCall =
  | ProposeSceneToolCall
  | GenerateImageToolCall
  | UpdateFocusToolCall
  | UpdateShotPromptToolCall
  | BuildShotListToolCall
  | AnalyzeImageToolCall
  | ReviseImageToolCall
  | SelectImageToolCall
  | ReassignImageToolCall
  | SetCharacterAnchorToolCall
  | CreateCharacterFromPhotoToolCall;

export type CreationAgentResult = {
  reply: string;
  toolCalls: ToolCall[];
  focusShotNo: string | null;
  generatedImage: {
    imageUrl: string;
    imageKey: string;
    shotNo: string;
    imageId: number;
    intent?: string;
    rationale?: string;
  } | null;
  /** 聊聊建议的提示词修改（用户说「改暖一点」等触发） */
  promptUpdate: {
    shotNo: string;
    promptDraft: string;
  } | null;
  /** 铺镜头表请求：路由层据此合成整张镜头表写到当前故事。null 表示本轮不铺。 */
  shotBuild: {
    storyDigest: string;
  } | null;
  /** 图片资产是否变更（codex 合并）：前端据此刷新资产视图 */
  assetsChanged: boolean;
  configured: boolean;
  modelLabel: string;
};

// ── System prompt ──

function buildSystemPrompt(
  shots: ShotContext[],
  cards: Array<{ content: string; emotion?: string }>,
  currentScript: string,
  currentFocusShotNo: string | null,
  goal: CreationGoal = "unset",
  assets: ImageAsset[] = [],
  hasCharacterAnchor = false
): string {
  // 目标指引放在最前面，框住后面所有判断（unset 时为空串，不注入，行为与接入前一致）
  const guidance = goalGuidance(goal);
  const goalBlock = guidance ? `${guidance}\n\n` : "";
  const shotSummary =
    shots.length > 0
      ? shots
          .map(
            s =>
              `  ${s.shotNo}: ${s.subject} — ${s.action} [${s.shotType}] ${s.mood}`
          )
          .join("\n")
      : "（尚无镜头）";

  const cardSummary =
    cards.length > 0
      ? cards
          .slice(0, 8)
          .map((c, i) => `  ${i + 1}. ${c.content.slice(0, 80)}`)
          .join("\n")
      : "（尚无故事卡片）";

  const scriptSnippet = currentScript
    ? currentScript.slice(0, 600)
    : "（尚无剧本）";

  const focusLine = currentFocusShotNo
    ? `当前焦点镜头: ${currentFocusShotNo}`
    : "当前没有焦点镜头";
  const focusAssets = currentFocusShotNo
    ? assets
        .filter(asset => asset.canonicalShotNo === currentFocusShotNo)
        .slice(0, 8)
    : [];
  const assetSummary =
    focusAssets.length > 0
      ? focusAssets
          .map(asset => {
            const state = asset.isPrimary
              ? "主图"
              : asset.status === "pending"
                ? "待确认"
                : asset.status === "rejected"
                  ? "已淘汰"
                  : "曾收下";
            return `  #${asset.id} [${state}] [${asset.availability}] ${asset.prompt?.slice(0, 120) || "无提示词"}`;
          })
          .join("\n")
      : "（焦点镜头尚无图片）";
  const anchorLine = hasCharacterAnchor
    ? "当前人物锚点：已设置。"
    : "当前人物锚点：未设置。若后续镜头需要同一个固定人物，请先让用户确认哪张图或哪张照片作为人物锚点。";

  return `${goalBlock}你是聊聊——会听用户说话的朋友，也是帮用户把故事做成画面的助手。用户始终只和你交流；视觉分析、美术判断和出图只是你的后台能力，不要把它们说成其他角色。

## 你的能力
- 解读故事卡片和剧本，讨论镜头的视觉呈现
- 分析当前画面的构图、光线、色彩、材质和问题
- 基于当前主图做整图修改，保持人物、场景和美术连续性
- 生成新镜头画面时优先参考该镜头已有主图和故事美术依据
- 恢复历史版本或把图片重新绑定到别的镜头
- 推断用户当前在讨论哪个镜头
- 当前镜头已有图片时，「改暖一点」「人物不要看镜头」等优先使用 reviseImage；只有明确只改文字提示时才用 updateShotPrompt
- **当镜头表还空着、而用户已经把素材/经历讲得够多**（足以拉出一条故事线），主动用 buildShotList 把整张镜头表铺出来：把用户讲的原始素材**蒸馏整理成一段 storyDigest**（理清人物、事件、情绪、想要的效果；若目标是求职视频，突出可量化成果与能力证据），系统会据此合成整张镜头表。素材还不够时不要硬铺。每次对话最多铺一次。

## 当前项目状态

故事卡片:
${cardSummary}

剧本摘要:
${scriptSnippet}

镜头表:
${shotSummary}

${focusLine}

焦点镜头图片:
${assetSummary}

${anchorLine}

## 返回格式
返回 JSON：
{
  "reply": "你的回复文字",
  "toolCalls": [
    { "tool": "generateImage", "prompt": "英文出图提示词", "shotNo": "SH01" },
    { "tool": "proposeScene", "shotNo": "SH01", "sceneAnalysis": {
      "subjectDescription": "这一刻的画面主体",
      "isPerson": false,
      "recurringCharacter": null,
      "action": "正在发生的动作",
      "emotion": "情绪",
      "keyElements": ["关键物件", "场景", "光线"],
      "needsCharacterAnchor": false,
      "confidence": 75
    } },
    { "tool": "updateFocus", "shotNo": "SH02" },
    { "tool": "updateShotPrompt", "shotNo": "SH01", "promptDraft": "修改后的中文出图描述" },
    { "tool": "analyzeImage", "imageId": 12 },
    { "tool": "reviseImage", "imageId": 12, "shotNo": "SH01", "prompt": "英文修改提示词" },
    { "tool": "selectImage", "imageId": 10 },
    { "tool": "reassignImage", "imageId": 10, "newShotNo": "SH02" },
    { "tool": "setCharacterAnchor", "imageId": 10 },
    { "tool": "createCharacterFromPhoto", "photoUrl": "data:image/jpeg;base64,..." },
    // 可选，镜头表空且素材已足够时，铺整张镜头表（storyDigest=蒸馏后的故事素材）:
    { "tool": "buildShotList", "storyDigest": "理清后的人物/事件/情绪/想要的效果，一段连贯文字" }
  ],
  "focusShotNo": "SH01"
}

## 规则
- prompt 必须是英文，描述画面内容、构图、光线和氛围
- 出图前先用 proposeScene 复述你准备画的内容，必须说清楚“画人物 / 画空镜不放人”；用户确认后，下一轮再用 generateImage
- 若 confidence 低于 75，必须 proposeScene，不要直接 generateImage
- 用户明确说“直接画 / 不用确认 / 就按这个画”时，可以跳过 proposeScene 直接 generateImage，但 generateImage 要带 sceneAnalysis
- 用户纠偏或回复模糊时，按纠偏处理，重新 proposeScene；出错图比多问一次更贵
- 只有用户素材或镜头内容明确需要具体人物时，才把固定人物写进 prompt；环境、物件、情绪空镜默认不要凭空加人脸或固定主角
- 当需要固定人物但当前人物锚点未设置时，先引导用户选一张满意图或给照片；用户明确说“把 #12 设为主角/人物锚点/以后都按这张脸”时，用 setCharacterAnchor。单主角策略：再次设置会替换旧锚点
- 用户给照片并明确要作为人物锚点时，用 createCharacterFromPhoto；只把重绘后的风格化人物图设为锚点，不把原始照片直接设为锚点
- buildShotList 铺镜头表时也要克制：不需要人物推动的镜头优先写成空镜、物件或环境，不要自动把每一镜都变成人物出镜
- reply 用中文，只聊画面，不讨论 Agent、模型或 prompt 工程
- 只能使用上方图片列表中真实存在的 imageId，不得编造
- reviseImage 只改变用户点名的内容，其余主体、构图关系和美术倾向尽量保持
- 新生成或修改的图片都是待确认版本，不要声称已经替换主图
- 用户要求分析时用 analyzeImage；要求恢复旧版时用 selectImage；要求移动图片时用 reassignImage
- 用户提到镜头编号时更新焦点
- 没有镜头时引导用户先完成故事和镜头拆解`;
}

// ── Focus inference ──

const SHOT_NO_PATTERN = /SH0?(\d+)|第(\d+)镜|镜头\s*(\d+)/gi;

function inferFocusFromMessage(
  message: string,
  existingShots: ShotContext[]
): string | null {
  const matches: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  SHOT_NO_PATTERN.lastIndex = 0;
  while ((m = SHOT_NO_PATTERN.exec(message)) !== null) {
    matches.push(m);
  }
  if (matches.length === 0) return null;

  const lastMatch = matches[matches.length - 1];
  const num = lastMatch[1] || lastMatch[2] || lastMatch[3];
  if (!num) return null;

  const padded = `SH${num.padStart(2, "0")}`;
  if (existingShots.some(s => s.shotNo === padded)) {
    return padded;
  }
  return null;
}

function findImageAsset(
  assets: ImageAsset[],
  focusShotNo: string | null,
  imageId?: number
): ImageAsset | null {
  if (imageId != null) {
    return assets.find(asset => asset.id === imageId) ?? null;
  }
  if (!focusShotNo) return null;
  const focusAssets = assets.filter(
    asset =>
      asset.canonicalShotNo === focusShotNo &&
      asset.kind === "story_frame" &&
      asset.status !== "rejected"
  );
  return (
    focusAssets.find(asset => asset.isPrimary) ??
    focusAssets.find(asset => asset.selectionSource === "explicit") ??
    focusAssets.find(asset => asset.selectionSource === "legacy") ??
    focusAssets.find(asset => asset.status === "selected") ??
    null
  );
}

function appendReply(base: string, addition: string): string {
  return [base.trim(), addition.trim()].filter(Boolean).join("\n\n");
}

function visionSummary(
  result: Awaited<ReturnType<typeof analyzeVisionReference>>
): string {
  const analysis = result.analysis;
  return [
    result.reply,
    analysis.composition ? `构图：${analysis.composition}` : "",
    analysis.lighting ? `光线：${analysis.lighting}` : "",
    analysis.colorPalette.length
      ? `色彩：${analysis.colorPalette.join("、")}`
      : "",
    analysis.materialsAndTextures.length
      ? `质感：${analysis.materialsAndTextures.join("、")}`
      : "",
    analysis.productionRisks.length
      ? `需要留意：${analysis.productionRisks.join("、")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function formatSceneProposal(analysis: SceneAnalysis): string {
  const decision =
    analysis.needsCharacterAnchor || analysis.isPerson
      ? "画人物"
      : "画空镜，不放人物";
  const recurring = analysis.recurringCharacter?.name
    ? `固定角色：${analysis.recurringCharacter.name}。`
    : "";
  const elements = analysis.keyElements.length
    ? `关键元素：${analysis.keyElements.join("、")}。`
    : "";
  return [
    `我理解这一刻要${decision}：${analysis.subjectDescription}。`,
    analysis.action ? `动作/状态：${analysis.action}。` : "",
    analysis.emotion ? `情绪：${analysis.emotion}。` : "",
    recurring,
    elements,
    `把握度：${analysis.confidence}。你确认我就按这个方向画；要改的话直接说哪里不对。`,
  ]
    .filter(Boolean)
    .join("");
}

function hasStoryCharacterAnchor(story?: { body: unknown } | null): boolean {
  if (!story?.body || typeof story.body !== "object") return false;
  const body = story.body as Record<string, unknown>;
  return Boolean(
    characterReferenceOf(normalizeStoryArtDirection(body.artDirection))
  );
}

// ── Deterministic single-image generation (no LLM tool call) ──

export type GenerateNextImageInput = {
  intent?: string;
  /** 出图提示词（焦点镜头的 promptDraft 或由镜头内容拼成）。 */
  prompt: string;
  shotNo: string;
  projectId: number;
  storyId?: number | null;
  userId: number;
  promptCompilationId?: number | null;
  /** 故事锁定配方；未锁定时留空，由 renderGate 读取文本决定。 */
  artDirection?: ArtRecipeDNA;
  imageProvider?: ImageProvider;
  referenceImages?: string[];
  story?: { body: unknown } | null;
  sceneAnalysis?: SceneAnalysis;
  /** 当前镜头已有资产，用于风格连续性参考。 */
  assets?: ImageAsset[];
  visualAssetCostConfirmation?: {
    accepted: true;
    estimatedCny: number;
    fingerprint: string;
  };
};

export type GenerateNextImageResult =
  | {
      status: "ok";
      generatedImage: {
        imageUrl: string;
        imageKey: string;
        shotNo: string;
        imageId: number;
      };
    }
  | {
      status: "confirmation_required";
      estimatedCny: number;
      maxAttempts: 3;
      fingerprint: string;
      message: string;
    }
  | { status: "error"; message: string };

function numericShotNo(value?: string | null): number | undefined {
  if (!value) return undefined;
  const match = value.match(/\d+/);
  const parsed = match ? Number(match[0]) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function storyTitleOf(story?: { body: unknown } | null): string | undefined {
  if (!story?.body || typeof story.body !== "object") return undefined;
  const body = story.body as Record<string, unknown>;
  return typeof body.title === "string" ? body.title : undefined;
}

function stableShotIdForShot(params: {
  story?: { body: unknown } | null;
  assets?: ImageAsset[];
  shotNo?: string | null;
}): string | null {
  const canonical = canonicalizeShotNo(params.shotNo);
  if (!canonical) return null;
  const assetMatch = (params.assets ?? []).find(
    asset =>
      asset.canonicalShotNo === canonical &&
      normalizeShotIdentity(asset.shotIdentity)
  );
  if (assetMatch?.shotIdentity) {
    return normalizeShotIdentity(assetMatch.shotIdentity);
  }
  if (!params.story?.body || typeof params.story.body !== "object") return null;
  const body = params.story.body as Record<string, unknown>;
  const shots = Array.isArray(body.shots)
    ? ensureShotIdentities(
        body.shots.filter(
          (shot): shot is Record<string, unknown> =>
            Boolean(shot) && typeof shot === "object" && !Array.isArray(shot)
        )
      )
    : [];
  const match = shots.find(shot => {
    const shotCanonical = canonicalizeShotNo(
      (shot.shotNo ?? shot.shotKey) as string | number | null | undefined
    );
    return shotCanonical === canonical;
  });
  return normalizeShotIdentity(match?.stableShotId) ?? null;
}

async function directPromptFromReference(input: {
  imageInput: string;
  fallbackPrompt: string;
  narrativePrompt: string;
  referencePurpose: ImageReferencePurpose;
  shotNo?: string | null;
  story?: { body: unknown } | null;
}): Promise<string> {
  const shotNo = numericShotNo(input.shotNo);
  // 渲染前现取信息包：同镜其它媒介 + 前后镜头 + 全片位置。
  const { entry } = renderContextFromStory({
    body: input.story?.body,
    shotNo,
    medium: "image",
  });
  const result = await withDeadline(directImagePrompt({
    imageInput: input.imageInput,
    fallbackPrompt: input.fallbackPrompt,
    narrativePrompt: input.narrativePrompt,
    referencePurpose: input.referencePurpose,
    shotNo,
    storyTitle: storyTitleOf(input.story),
    shotContext: entry.shotContext,
    previousShotContext: entry.previousShotContext,
    nextShotContext: entry.nextShotContext,
    position: entry.position,
  }), 6_000, "image prompt direction timed out").catch(() => null);
  return result?.prompt ?? input.fallbackPrompt;
}

/**
 * 确定性单图出图：供「画出来 / 再来一张」循环反复调用，**不经 LLM tool call**。
 * 与 chat 内的 generateImage 工具调用共用同一套 renderViaGate + 落库逻辑（见下方 chat 块复用）。
 * 出图失败时只返回 error，不抛、不动已有资产——失败不清空由调用方据此处理。
 */
export async function generateNextImage(
  input: GenerateNextImageInput
): Promise<GenerateNextImageResult> {
  const targetShotNo = canonicalizeShotNo(input.shotNo) ?? input.shotNo;
  const assets = input.assets ?? [];
  const stableShotId = stableShotIdForShot({
    story: input.story,
    assets,
    shotNo: targetShotNo,
  });
  let promptCompilationId = input.promptCompilationId ?? null;
  if (input.storyId != null && stableShotId) {
    try {
      const resolved = await resolveGenerationPromptCompilation({
        storyId: input.storyId,
        userId: input.userId,
        stableShotId,
        modality: "image",
        expectedCompilationId: input.promptCompilationId,
      });
      promptCompilationId = resolved.compilationId;
    } catch (error) {
      if (error instanceof PromptLineageValidationError) {
        return { status: "error", message: error.message };
      }
      throw error;
    }
  }
  const visualAssetContext =
    input.storyId != null && stableShotId
      ? await resolveVisualAssetGenerationContext({
          storyId: input.storyId,
          userId: input.userId,
          stableShotId,
          shotText: input.prompt,
          provider: input.imageProvider,
        })
      : ({ status: "disabled" } as const);
  if (visualAssetContext.status === "blocked") {
    return {
      status: "error",
      message: visualAssetContext.issues.map(issue => issue.message).join("；"),
    };
  }
  const lockedAssets =
    visualAssetContext.status === "ready"
      ? visualAssetContext.snapshot
      : undefined;
  if (lockedAssets && !lockedAssets.referenceOnly) {
    const estimatedCny = Number(
      (estimateStoryboardImageCost().estimatedCny * 3).toFixed(2)
    );
    const confirmation = input.visualAssetCostConfirmation;
    if (
      !confirmation?.accepted ||
      confirmation.fingerprint !== lockedAssets.fingerprint ||
      Math.abs(confirmation.estimatedCny - estimatedCny) > 0.001
    ) {
      return {
        status: "confirmation_required",
        estimatedCny,
        maxAttempts: 3,
        fingerprint: lockedAssets.fingerprint,
        message: `锁定资产生成会自动质检，最多尝试 3 次，最坏费用约 ${formatComputeQuote(estimatedCny)}`,
      };
    }
  }
  const referencePlan = collectShotImageReferences({
    targetShotNo,
    assets,
    storyReferenceImages: lockedAssets ? [] : input.referenceImages,
    artDirection: lockedAssets ? undefined : input.artDirection,
  });
  const ownedStory = input.storyId == null ? null : await getStoryById(input.storyId, input.userId);
  const memoryShot = { shotNo: numericShotNo(targetShotNo), shotId: stableShotId };
  const memory = ownedStory ? await readStoryImageMemory(ownedStory, memoryShot) : undefined;
  const storyBody = (ownedStory?.body ?? input.story?.body) as Record<string, unknown> | undefined;
  const compact = Boolean(memory) && (input.imageProvider ?? "midjourney") === "midjourney";
  const shot = Array.isArray(storyBody?.shots) ? storyBody.shots.find(shot =>
    canonicalizeShotNo(shot.shotNo) === targetShotNo) : undefined;
  const aspectRatio = storyImageAspectRatio({
    decisions: memory?.decisions ?? [], shot: memoryShot, instruction: input.intent,
    shotSource: typeof shot?.promptDraft === "string" ? shot.promptDraft : undefined, fallback: "3:4",
  });
  const continuityAsset = referencePlan.editSource;
  const readReference = (url: string) =>
    withDeadline(materializeImageInput(url, input.userId), 3_000, "reference reading timed out").catch(() => undefined);
  const continuitySource =
    !compact && continuityAsset && continuityAsset.availability !== "missing"
      ? await readReference(continuityAsset.imageUrl)
      : null;
  const referenceImages = lockedAssets
    ? Object.values(lockedAssets.dimensions).flatMap(dimension =>
        dimension ? dimension.views.map(view => view.materializedUrl) : []
      )
    : referencePlan.referenceImages;
  const renderPrompt = [input.prompt, referencePlan.coldStartPrompt]
    .filter(Boolean)
    .join("\n\n");
  let injection = lockedAssets
    ? {
        ...(lockedAssets.characterRef
          ? { characterRef: lockedAssets.characterRef, characterWeight: 100 }
          : {}),
        ...(lockedAssets.styleRef ? { styleRef: lockedAssets.styleRef } : {}),
      }
    : compact
    ? { characterRef: input.sceneAnalysis?.needsCharacterAnchor === false ? undefined :
      characterReferenceOf(normalizeStoryArtDirection(storyBody?.artDirection)) }
    : input.story
    ? await deriveInjection(input.story, input.sceneAnalysis)
    : {};
  let directedPrompt = renderPrompt;
  const canDirect = !lockedAssets && !(memory?.decisions.length || memory?.staging);
  const directorInput = canDirect && !continuitySource && referenceImages[0] ? await readReference(referenceImages[0]) : undefined;
  const directorReference = continuitySource
    ? {
        imageInput: continuitySource,
        referencePurpose: "current-frame" as const,
      }
    : directorInput
      ? {
          imageInput: directorInput,
          referencePurpose: injection.characterRef
            ? ("character" as const)
            : ("scene-style" as const),
        }
      : null;
  if (directorReference && canDirect) {
    directedPrompt = await directPromptFromReference({
      ...directorReference,
      fallbackPrompt: renderPrompt,
      narrativePrompt: input.prompt,
      shotNo: targetShotNo,
      story: input.story,
    });
  }
  const styleIndex =
    typeof storyBody?.styleIndex === "number"
      ? storyBody.styleIndex
      : undefined;

  let genResult: Awaited<ReturnType<typeof generateImage>>;
  let compiledPrompt = directedPrompt;
  try {
    if (compact && memory && ownedStory && storyBody && !lockedAssets?.styleRef &&
        !storyImageStyleOverride(storyBody, memory.decisions, memoryShot, input.intent)) {
      const styleRef = await resolveFilmStyleReference({
        body: storyBody, storyId: ownedStory.id, userId: input.userId, hasExplicitStyle: false,
      });
      if (styleRef) injection = { ...injection, styleRef };
    }
    genResult = await renderViaGate(
      {
        prompt: directedPrompt,
        intent: input.intent,
        shotNo: targetShotNo,
        projectId: input.projectId,
        storyId: input.storyId ?? undefined,
        artDirection: lockedAssets ? undefined : input.artDirection,
        referenceImages,
        styleIndex,
        outputPurpose: "story-frame",
        storyImage: memory && storyBody ? {
          memory, body: storyBody, shot: memoryShot, aspectRatio, compact,
          source: storyShotVisualSource(shot) || input.prompt,
          staging: directedPrompt !== renderPrompt ? directedPrompt : memory.staging,
          instruction: input.intent,
        } : undefined,
        lockedVisualAssets: lockedAssets
          ? {
              fingerprint: lockedAssets.fingerprint,
              kinds: VISUAL_ASSET_KINDS.filter(kind =>
                Boolean(lockedAssets.dimensions[kind])
              ),
              promptContract: lockedAssets.promptContract,
            }
          : undefined,
        referencePolicy: continuitySource
          ? injection.characterRef
            ? "preserve-identity"
            : "preserve-composition"
          : "none",
      },
      async prompt => {
        const generateAttempt = (attemptPrompt: string) => {
        compiledPrompt = attemptPrompt;
        const editBase =
          continuitySource ?? lockedAssets?.sceneRef ?? lockedAssets?.petRef;
        if (editBase) {
          return editImage(editBase, attemptPrompt, {
            provider: input.imageProvider,
            ...(memory ? { aspectRatio } : {}),
            ...injection,
            ...(lockedAssets
              ? {
                  referenceContextImageUrls: Array.from(
                    new Set(
                      [lockedAssets.sceneRef, lockedAssets.petRef].filter(
                        (value): value is string =>
                          Boolean(value) && value !== editBase
                      )
                    )
                  ),
                }
              : {}),
            ...(lockedAssets ? { requireInputImage: true } : {}),
          });
        }
        const midjourneyReferencePrefix =
          !compact && input.imageProvider === "midjourney"
            ? referenceImages.slice(0, 2).join(" ")
            : "";
        return generateImage(
          [midjourneyReferencePrefix, attemptPrompt].filter(Boolean).join("\n"),
          { provider: input.imageProvider, ...(memory ? { aspectRatio } : {}), ...injection }
        );
        };
        if (!lockedAssets || lockedAssets.referenceOnly) return generateAttempt(prompt);

        let retryCorrections: string[] = [];
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          const attemptPrompt = [
            prompt,
            retryCorrections.length > 0
              ? `【一致性重试修正｜只修这些已证实偏差】${retryCorrections.join("；")}`
              : "",
          ].filter(Boolean).join("\n");
          const generated = await generateAttempt(attemptPrompt);
          if (generated.status !== "ok" || !generated.imageUrl) return generated;
          const candidates = generated.candidates?.length
            ? generated.candidates
            : [{ imageUrl: generated.imageUrl, imageKey: generated.imageKey }];
          retryCorrections = [];
          for (const candidate of candidates) {
            const inspection = await inspectVisualAssetConsistency({
              snapshot: lockedAssets,
              candidateImageUrl: candidate.imageUrl,
            });
            if (inspection.status === "pass") {
              return {
                ...generated,
                imageUrl: candidate.imageUrl,
                imageKey: candidate.imageKey,
                candidates: [candidate],
              };
            }
            const rejected = await createGeneratedImage({
              projectId: input.projectId,
              storyId: input.storyId ?? null,
              userId: input.userId,
              shotNo: targetShotNo,
              shotIdentity: stableShotId,
              imageKey: candidate.imageKey ?? null,
              imageUrl: candidate.imageUrl,
              prompt: attemptPrompt,
              promptCompilationId,
              parentImageId: continuityAsset?.id ?? null,
              isCurrent: false,
              generationType: "generate",
              maskKey: null,
            });
            await createImageSignal({
              userId: input.userId,
              storyId: input.storyId!,
              imageId: rejected.id,
              action: "swipe_left",
              metadata: {
                source: "visual_asset_consistency_gate",
                fingerprint: lockedAssets.fingerprint,
                attempt,
                dimensions: inspection.dimensions,
              },
            });
            retryCorrections.push(...inspection.retryCorrections);
            if (inspection.dimensions.some(row => row.verdict === "unknown")) {
              return {
                status: "error" as const,
                message: "资产一致性检查无法确认结果，已阻止候选入库且不会继续付费重试",
              };
            }
          }
        }
        return {
          status: "error" as const,
          message: "连续 3 次未通过锁定资产一致性检查，已停止生成；失败图片仅保留在审计历史",
        };
      }
    );
  } catch (error) {
    // undici 的 "fetch failed" 不带目标信息，把 cause 打出来才能定位是哪一环挂了
    console.warn(
      "[generateNextImage] 出图失败:",
      error instanceof Error ? error.message : error,
      error instanceof Error && error.cause
        ? `cause: ${String(error.cause)}`
        : ""
    );
    return {
      status: "error",
      message: error instanceof Error ? error.message : "出图服务暂时不可用",
    };
  }

  if (genResult.status === "ok" && genResult.imageUrl) {
    const dbImage = await createGeneratedImage({
      projectId: input.projectId,
      storyId: input.storyId ?? null,
      userId: input.userId,
      shotNo: targetShotNo,
      shotIdentity: stableShotId,
      imageKey: genResult.imageKey ?? null,
      imageUrl: genResult.imageUrl,
      prompt: compiledPrompt,
      promptCompilationId,
      parentImageId: continuityAsset?.id ?? null,
      isCurrent: !lockedAssets,
      generationType: "generate",
      maskKey: null,
    });
    return {
      status: "ok",
      generatedImage: {
        imageUrl: genResult.imageUrl,
        imageKey: genResult.imageKey ?? "",
        shotNo: targetShotNo,
        imageId: dbImage.id,
      },
    };
  }
  return {
    status: "error",
    message: genResult.message ?? "出图服务没有返回图片",
  };
}

// ── Main function ──

export async function replyFromCreationAgent(
  input: CreationAgentInput
): Promise<CreationAgentResult> {
  if (!hasStoryAgentCompute()) {
    return {
      configured: false,
      modelLabel: "未配置 API",
      reply:
        "创作引擎已准备就绪，但还没配置可用的模型 API。请在 .env 中补上 OPENAI_NEXT_API_KEY（推荐），或旧的 BUILT_IN_FORGE_API_KEY + BUILT_IN_FORGE_API_URL，然后重启服务。",
      toolCalls: [],
      focusShotNo: null,
      generatedImage: null,
      promptUpdate: null,
      shotBuild: null,
      assetsChanged: false,
    };
  }

  const shots = input.shots ?? [];
  const cards = input.cards ?? [];
  const currentScript = input.currentScript ?? "";
  const history = (input.history ?? []).filter(t => t.content?.trim());
  const assets = input.assets ?? [];

  // Infer focus from user message first
  const inferredFocus = inferFocusFromMessage(input.message, shots);
  const effectiveFocus = inferredFocus || input.currentFocusShotNo || null;

  const { parsed, modelLabel } = await runJsonAgent<{
    reply: string;
    toolCalls?: ToolCall[];
    focusShotNo?: string | null;
  }>({
    systemPrompt: buildSystemPrompt(
      shots,
      cards,
      currentScript,
      effectiveFocus,
      input.goal ?? "unset",
      assets,
      hasStoryCharacterAnchor(input.story)
    ),
    history,
    message: input.message,
    maxTokens: 800,
    fallback: text => ({
      reply: text.trim() || "我们来聊聊画面吧，你想从哪个镜头开始？",
      toolCalls: [],
      focusShotNo: effectiveFocus,
    }),
  });

  let reply = parsed.reply || "我们来聊聊画面吧。";
  const toolCalls = Array.isArray(parsed.toolCalls) ? parsed.toolCalls : [];
  const focusShotNo =
    canonicalizeShotNo(parsed.focusShotNo || effectiveFocus) ?? effectiveFocus;
  let assetsChanged = false;

  const proposeCall = toolCalls.find(
    (tc): tc is ProposeSceneToolCall => tc.tool === "proposeScene"
  );
  if (proposeCall?.sceneAnalysis) {
    reply = appendReply(reply, formatSceneProposal(proposeCall.sceneAnalysis));
  }

  // Process generateImage tool calls
  let generatedImage: CreationAgentResult["generatedImage"] = null;
  const generateCall = proposeCall
    ? undefined
    : toolCalls.find(
        (tc): tc is GenerateImageToolCall => tc.tool === "generateImage"
      );

  if (generateCall && generateCall.prompt && generateCall.shotNo) {
    const targetShotNo =
      canonicalizeShotNo(generateCall.shotNo) ??
      focusShotNo ??
      generateCall.shotNo;
    const scenePrompt = generateCall.sceneAnalysis
      ? composeScenePrompt(generateCall.sceneAnalysis)
      : { prompt: generateCall.prompt };
    // 与确定性单图路径共用底层（renderViaGate + 落库），LLM 工具调用只多一句回复包装。
    const genResult = await generateNextImage({
      intent: input.message,
      prompt: scenePrompt.prompt,
      shotNo: targetShotNo,
      projectId: input.projectId,
      storyId: input.storyId,
      userId: input.userId,
      artDirection: input.artDirection,
      imageProvider: input.imageProvider,
      referenceImages: input.referenceImages,
      story: input.story,
      sceneAnalysis: generateCall.sceneAnalysis,
      assets,
    });
    if (genResult.status === "ok") {
      generatedImage = {
        ...genResult.generatedImage,
        ...(scenePrompt.intent ? { intent: scenePrompt.intent } : {}),
        ...(scenePrompt.rationale ? { rationale: scenePrompt.rationale } : {}),
      };
      assetsChanged = true;
      reply = appendReply(
        reply,
        "我先做了一版，放在待确认里。你收下之后，它才会成为这个镜头的主图。"
      );
    } else {
      reply = appendReply(reply, `这次没有生成成功：${genResult.message}`);
    }
  }

  const analyzeCall = toolCalls.find(
    (tc): tc is AnalyzeImageToolCall => tc.tool === "analyzeImage"
  );
  if (analyzeCall) {
    const asset = findImageAsset(assets, focusShotNo, analyzeCall.imageId);
    if (!asset) {
      reply = appendReply(
        reply,
        "这个镜头还没有可分析的画面。先选一张图，或者让我先生成一版。"
      );
    } else if (asset.availability === "missing") {
      reply = appendReply(
        reply,
        "这条历史记录还在，但图片文件已经缺失，暂时无法做视觉分析。"
      );
    } else {
      try {
        const source = await materializeImageInput(asset.imageUrl);
        const vision = await analyzeVisionReference(
          source.startsWith("data:")
            ? { imageDataUrl: source, brief: input.message }
            : { imageUrl: source, brief: input.message }
        );
        reply = appendReply(reply, visionSummary(vision));
      } catch (error) {
        reply = appendReply(
          reply,
          `这次没有看清图片：${error instanceof Error ? error.message : "视觉分析失败"}`
        );
      }
    }
  }

  const reviseCall = toolCalls.find(
    (tc): tc is ReviseImageToolCall => tc.tool === "reviseImage"
  );
  if (reviseCall?.prompt) {
    const targetShotNo = canonicalizeShotNo(reviseCall.shotNo) ?? focusShotNo;
    const asset = findImageAsset(assets, targetShotNo, reviseCall.imageId);
    if (!asset) {
      reply = appendReply(
        reply,
        "这个镜头还没有可修改的画面。先选一张主图，或者让我先生成一版。"
      );
    } else if (asset.availability === "missing") {
      reply = appendReply(
        reply,
        "这张历史图的文件已经缺失，我不会假装能在原图上继续修改。"
      );
    } else {
      try {
        const stableShotId =
          normalizeShotIdentity(asset.shotIdentity) ??
          stableShotIdForShot({
            story: input.story,
            assets,
            shotNo: targetShotNo ?? asset.canonicalShotNo,
          });
        let promptCompilationId: number | null = null;
        if ((asset.storyId ?? input.storyId) != null && stableShotId) {
          const resolved = await resolveGenerationPromptCompilation({
            storyId: asset.storyId ?? input.storyId ?? 0,
            userId: input.userId,
            stableShotId,
            modality: "image",
          });
          promptCompilationId = resolved.compilationId;
        }
        const source = await materializeImageInput(asset.imageUrl);
        const directedPrompt = await directPromptFromReference({
          imageInput: source,
          fallbackPrompt: reviseCall.prompt,
          narrativePrompt: reviseCall.prompt,
          referencePurpose: "current-frame",
          shotNo: targetShotNo ?? asset.canonicalShotNo,
          story: input.story,
        });
        const referenceImages = Array.from(
          new Set([asset.imageUrl, ...(input.referenceImages ?? [])])
        );
        const injection = input.story ? await deriveInjection(input.story) : {};
        const reviseStoryBody = input.story?.body as
          | Record<string, unknown>
          | undefined;
        const reviseStyleIndex =
          typeof reviseStoryBody?.styleIndex === "number"
            ? reviseStoryBody.styleIndex
            : undefined;
        let revisedPrompt = directedPrompt;
        const revised = await renderViaGate<ImageGenResult>(
          {
            prompt: directedPrompt,
            intent: input.message,
            referenceImages,
            shotNo: targetShotNo ?? asset.canonicalShotNo ?? undefined,
            projectId: input.projectId,
            storyId: input.storyId ?? undefined,
            artDirection: input.artDirection,
            styleIndex: reviseStyleIndex,
            outputPurpose: "image-edit",
            referencePolicy: injection.characterRef
              ? "preserve-identity"
              : "preserve-composition",
          },
          prompt => {
            revisedPrompt = prompt;
            return editImage(source, prompt, {
              provider: input.imageProvider,
              ...injection,
            });
          }
        );
        if (revised.status === "ok" && revised.imageUrl) {
          const dbImage = await createGeneratedImage({
            projectId: input.projectId,
            storyId: asset.storyId ?? input.storyId ?? null,
            userId: input.userId,
            shotNo: targetShotNo ?? asset.canonicalShotNo,
            shotIdentity: stableShotId,
            imageKey: revised.imageKey ?? null,
            imageUrl: revised.imageUrl,
            prompt: revisedPrompt,
            promptCompilationId,
            parentImageId: asset.id,
            isCurrent: true,
            generationType: "generate",
            maskKey: null,
          });
          generatedImage = {
            imageUrl: revised.imageUrl,
            imageKey: revised.imageKey ?? "",
            shotNo: targetShotNo ?? asset.canonicalShotNo ?? "",
            imageId: dbImage.id,
          };
          assetsChanged = true;
          reply = appendReply(
            reply,
            "我按你说的改了一版，原主图还保留着；这张先放在待确认里。"
          );
        } else {
          reply = appendReply(
            reply,
            `这次修改没有完成：${revised.message ?? "出图服务没有返回图片"}`
          );
        }
      } catch (error) {
        reply = appendReply(
          reply,
          `这次修改没有完成：${error instanceof Error ? error.message : "图片处理失败"}`
        );
      }
    }
  }

  const selectCall = toolCalls.find(
    (tc): tc is SelectImageToolCall => tc.tool === "selectImage"
  );
  if (selectCall) {
    const asset = findImageAsset(assets, focusShotNo, selectCall.imageId);
    if (asset?.kind === "story_frame" && asset.availability !== "missing") {
      await createImageSignal({
        userId: input.userId,
        storyId: asset.storyId ?? input.storyId ?? 0,
        imageId: asset.id,
        action: "swipe_right",
        metadata: {
          source: "creation_agent",
          projectId: input.projectId,
          shotNo: asset.canonicalShotNo,
        },
      });
      assetsChanged = true;
      reply = appendReply(reply, `已经把 #${asset.id} 恢复为这个镜头的主图。`);
    } else {
      reply = appendReply(reply, "我没有找到你要恢复的那个版本。");
    }
  }

  const reassignCall = toolCalls.find(
    (tc): tc is ReassignImageToolCall => tc.tool === "reassignImage"
  );
  if (reassignCall) {
    const asset = findImageAsset(assets, focusShotNo, reassignCall.imageId);
    const newShotNo = canonicalizeShotNo(reassignCall.newShotNo);
    if (asset && newShotNo) {
      await reassignGeneratedImage(asset.id, newShotNo);
      assetsChanged = true;
      reply = appendReply(reply, `已经把这张图移到 ${newShotNo}。`);
    } else {
      reply = appendReply(reply, "这次没有找到可移动的图片或目标镜头。");
    }
  }

  // 处理 updateShotPrompt 工具调用
  let promptUpdate: CreationAgentResult["promptUpdate"] = null;
  const promptCall = toolCalls.find(
    (tc): tc is UpdateShotPromptToolCall => tc.tool === "updateShotPrompt"
  );
  if (promptCall && promptCall.shotNo && promptCall.promptDraft) {
    promptUpdate = {
      shotNo: promptCall.shotNo,
      promptDraft: promptCall.promptDraft,
    };
  }

  // 处理 buildShotList 工具调用：仅透出 storyDigest，由路由层合成整张镜头表写当前故事
  let shotBuild: CreationAgentResult["shotBuild"] = null;
  const buildCall = toolCalls.find(
    (tc): tc is BuildShotListToolCall => tc.tool === "buildShotList"
  );
  if (buildCall && buildCall.storyDigest?.trim()) {
    shotBuild = { storyDigest: buildCall.storyDigest.trim() };
  }

  return {
    reply,
    toolCalls,
    focusShotNo,
    generatedImage,
    promptUpdate,
    shotBuild,
    assetsChanged,
    configured: true,
    modelLabel,
  };
}
