import sharp from "sharp";
import { TRPCError } from "@trpc/server";
import { ENV } from "../_core/env";
import { normalize302BaseUrl } from "./api302Base";
import { runInference } from "../_core/inferenceOrchestrator";
import type { Message, MessageContent } from "../_core/llm";
import { parseJsonLoose } from "../_core/llmJson";
import { getStoryById } from "../repositories/stories";
import { getGeneratedImageById } from "../repositories/images";
import { mutateBookWorkflow } from "../repositories/bookWorkflow";
import { getStoryMaterialState } from "./storyMaterials";
import { updateStoryTimeline } from "../repositories/timelines";
import { readOwnedImageBytes } from "./ownedImageBytes";
import { activeArtSystemRecipe } from "../../shared/artSystem";
import {
  renderContextFromStory,
  renderContextPackText,
} from "../../shared/renderContextPack";
import {
  buildShotFrameDescriptionsBlock,
  extractImageFrameDescription,
  resolveTimelineShotContext,
} from "../../shared/storyArcTimeline";
import {
  confirmedShotScene,
  formatSpatialRelationsBlock,
  latestShotSceneIssues,
  UNIVERSAL_DIRECTOR_MECHANICS_CONTRACT,
  UNIVERSAL_SPATIAL_ANALYSIS_CONTRACT,
  UNIVERSAL_WORLD_SPACE_AND_AXIS_CONTRACT,
} from "../../shared/shotSceneDirection";
import { storyEmotion } from "./creationEmotion";
import { estimateStoryboardImageCost } from "../../shared/imageRenderCost";
import {
  estimateShotVideoCost,
  isKlingVideoRenderMode,
  shotVideoPriceProfileForMode,
} from "../../shared/shotDirector";
import {
  estimateShotVideoCameraPlanCost,
  normalizeShotVideoCameraPlan,
  orderedShotVideoFrameIds,
  type ShotVideoCameraPlan,
} from "../../shared/shotVideoCameraPlan";
import {
  getVideoModelCapability,
  stripImageGenOnlyDirectives,
} from "../../shared/videoModelCapabilities";
import { suggestBookPictureSequence } from "../../shared/bookShotActions";
import { getShotVideoProviderStatus } from "./videoGen";
import {
  collectStoryCharacterPortraitIds,
  formatStoryWorldContinuityBlock,
  resolveStoryWorldContinuity,
} from "./characterContinuity";
import {
  resolveShotSpatialAnchor,
  selectWidestEstablishingAnchor,
  isExplicitSceneSwitchText,
  type EstablishingAnchorCandidate,
  type SpatialAnchorSource,
} from "../../shared/shotSpatialAnchor";
import {
  findInheritedWorldStageMemory,
  findShotSpatialMemory,
  formatShotSpatialMemoryPromptBlock,
  sameSceneCameraAngleConstraint,
  upsertShotSpatialMemory,
  type ShotSpatialMemoryPatch,
} from "../../shared/shotSpatialMemory";
import {
  persistPreparedStoryBody,
  StoryBodyRevisionConflictError,
} from "./storyBodyPersistence";
import { getStoryRevision, prepareStoryBody } from "./storySync";

export { selectWidestEstablishingAnchor };
export type { EstablishingAnchorCandidate };

export async function persistShotSpatialMemoryToStory(
  storyId: number,
  userId: number,
  patch: ShotSpatialMemoryPatch
): Promise<void> {
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const latest = await getStoryById(storyId, userId);
      if (!latest) return;
      const body =
        latest.body && typeof latest.body === "object" && !Array.isArray(latest.body)
          ? (latest.body as Record<string, unknown>)
          : {};
      const nextSpatialMemory = upsertShotSpatialMemory(body, patch);
      const nextBody = prepareStoryBody(
        { ...body, shotSpatialMemory: nextSpatialMemory },
        getStoryRevision(latest.body) + 1,
        body
      );
      try {
        await persistPreparedStoryBody({
          storyId,
          userId,
          expectedRevision: getStoryRevision(latest.body),
          body: nextBody,
        });
        return;
      } catch (err) {
        if (!(err instanceof StoryBodyRevisionConflictError) || attempt === 1) throw err;
      }
    }
  } catch (err) {
    console.warn(
      "[sceneVisualHookPlan] failed to persist shot spatial memory:",
      err instanceof Error ? err.message : err
    );
  }
}

export type PlannedKeyframe = {
  index: number;
  clipId: string;
  label: string;
  summary: string;
  imagePrompt: string;
  characterPlacement?: string;
  actionMechanics?: string;
  focalLength?: string;
  cameraAngle?: string;
  cameraAngleRationale?: string;
  cameraMotion?: string;
  timelineFrame: number;
  atSec: number;
};

export type SceneVisualPlanResult = {
  shotNo: number;
  stableShotId: string;
  title: string;
  durationSec: number;
  timelineSec: number | null;
  shotStartFrame: number;
  shotDurationFrames: number;
  targetImageUrl: string | null;
  styleReferenceImageUrl: string | null;
  filmStyleImageId: number | null;
  establishingAnchorImageId?: number | null;
  spatialAnchorSource?: SpatialAnchorSource;
  spatialAnchorLabel?: string;
  styleLabel: string;
  userSummary: string;
  imagePrompt: string;
  contextSummary: string;
  picturePlanReason: string;
  worldStageMap?: string;
  emotionBeat?: string;
  narrativeGoal?: string;
  cameraAngle?: string;
  cameraAngleRationale?: string;
  plannedFrames: PlannedKeyframe[];
  imageQuote: {
    estimatedCny: number;
    candidateCount: number;
  };
};

/**
 * Allocate canonical timeline positions (at 30fps) for N planned keyframes within a shot span.
 * Guarantees >= 30 frames (1.0s) spacing between consecutive frames whenever N >= 2,
 * so adjacent pairs can always be bridged directly by `proposeExtractedFrameTransition`.
 */
export function allocateKeyframeTimelineSlots(input: {
  stableShotId: string;
  shotStartFrame: number;
  shotDurationFrames: number;
  count: number;
}): Array<{ index: number; clipId: string; timelineFrame: number; atSec: number }> {
  const safeCount = Math.max(1, Math.min(6, Math.round(input.count)));
  const start = Math.max(0, Math.round(input.shotStartFrame));
  const rawSpan = Math.max(30, Math.round(input.shotDurationFrames));
  if (safeCount === 1) {
    return [
      {
        index: 1,
        clipId: `kf-${input.stableShotId}-1`,
        timelineFrame: start,
        atSec: +(start / 30).toFixed(2),
      },
    ];
  }
  const minRequiredSpan = (safeCount - 1) * 30;
  // Leave a small tail margin (up to 15 frames) inside the shot if there is plenty of room,
  // while guaranteeing at least 30 frames (1s) between adjacent frames.
  const usableSpan =
    rawSpan >= minRequiredSpan + 30 ? rawSpan - 15 : Math.max(rawSpan, minRequiredSpan);
  const step = Math.max(30, Math.floor(usableSpan / (safeCount - 1)));
  return Array.from({ length: safeCount }, (_, i) => {
    const timelineFrame = start + i * step;
    return {
      index: i + 1,
      clipId: `kf-${input.stableShotId}-${i + 1}`,
      timelineFrame,
      atSec: +(timelineFrame / 30).toFixed(2),
    };
  });
}

export type EndFrameCandidate = {
  imageId: number;
  imageUrl: string;
  label: string;
};

export type SceneVideoPlanResult = {
  shotNo: number;
  stableShotId: string;
  title: string;
  durationSec: number;
  selectedImageId: number;
  startImageUrl: string | null;
  endImageId: number | null;
  endImageUrl: string | null;
  referenceFrames?: Array<{ imageId: number; imageUrl: string }>;
  endFrameCandidates: EndFrameCandidate[];
  userSummary: string;
  videoPrompt: string;
  cameraPlan?: ShotVideoCameraPlan;
  contextSummary: string;
  videoQuote: {
    estimatedCny: number;
    durationSec: number;
  };
};

async function loadSmallVisionDataUrl(
  imageUrl: string | null | undefined,
  userId: number
): Promise<string | null> {
  if (!imageUrl) return null;
  try {
    const owned = await readOwnedImageBytes(imageUrl, userId);
    if (!owned?.bytes?.byteLength) return null;
    const jpeg = await sharp(owned.bytes, { limitInputPixels: 64_000_000 })
      .rotate()
      .resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}

async function resolveTargetShot(input: {
  storyId: number;
  userId: number;
  stableShotId?: string;
  timelineFrame?: number;
  medium: "image" | "video";
}) {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) throw new TRPCError({ code: "NOT_FOUND", message: "故事不存在" });
  const body = (story.body ?? {}) as Record<string, unknown>;
  const rawShots = Array.isArray(body.shots)
    ? (body.shots as Array<Record<string, unknown>>)
    : [];
  const mat = await getStoryMaterialState(input.storyId, input.userId).catch(
    () => null
  );
  const orderedItems = [...(mat?.timeline?.items ?? [])].sort(
    (a, b) =>
      (a.timelineStartFrame ?? 0) - (b.timelineStartFrame ?? 0) ||
      (a.visualLayer ?? 0) - (b.visualLayer ?? 0)
  );
  const itemDurFrames = (it: (typeof orderedItems)[number]) =>
    Math.max(1, it.durationFrames ?? Math.round(((it.plannedDurationMs ?? 8000) / 1000) * 30));

  let targetShotId = input.stableShotId;
  let shotNo = 1;
  let durationMs = 8000;
  let shotStartFrame = 0;
  let matchedByFrame = false;

  if (targetShotId && orderedItems.length) {
    const idx = orderedItems.findIndex(it => it.stableShotId === targetShotId);
    if (idx >= 0) {
      shotNo = idx + 1;
      durationMs = orderedItems[idx].plannedDurationMs ?? durationMs;
      shotStartFrame = orderedItems[idx].timelineStartFrame ?? shotStartFrame;
      matchedByFrame = true;
    }
  }

  if (!matchedByFrame && typeof input.timelineFrame === "number" && orderedItems.length) {
    const pickIndex = (preferPrimary: boolean) =>
      orderedItems.findIndex(it => {
        if (preferPrimary && (it.visualLayer ?? 0) !== 0) return false;
        const sf = it.timelineStartFrame ?? 0;
        const durF = itemDurFrames(it);
        return input.timelineFrame! >= sf && input.timelineFrame! < sf + durF;
      });
    const hitIdx = (() => {
      const v1Idx = pickIndex(true);
      return v1Idx >= 0 ? v1Idx : pickIndex(false);
    })();
    if (hitIdx >= 0) {
      const it = orderedItems[hitIdx];
      targetShotId = it.stableShotId;
      shotNo = hitIdx + 1;
      durationMs = it.plannedDurationMs ?? 8000;
      shotStartFrame = it.timelineStartFrame ?? 0;
      matchedByFrame = true;
    }
  }

  if (!targetShotId && orderedItems.length) {
    targetShotId = orderedItems[0].stableShotId;
    shotNo = 1;
    durationMs = orderedItems[0].plannedDurationMs ?? 8000;
    shotStartFrame = orderedItems[0].timelineStartFrame ?? 0;
  }
  const shotDurationFrames = Math.max(30, Math.round((durationMs / 1000) * 30));

  const shotObj =
    rawShots.find(
      s => String(s.stableShotId ?? s.shotIdentity ?? "") === targetShotId
    ) ?? rawShots[shotNo - 1];
  if (!shotObj) {
    throw new TRPCError({ code: "NOT_FOUND", message: "未找到对应镜头" });
  }
  if (typeof shotObj.shotNo === "number" && shotObj.shotNo > 0) {
    shotNo = Math.round(shotObj.shotNo);
  }
  const finalShotId = String(
    shotObj.stableShotId ?? shotObj.shotIdentity ?? targetShotId ?? ""
  );
  const title =
    String(shotObj.scriptText ?? "").split("\n")[0]?.trim().slice(0, 24) ||
    `第 ${shotNo} 镜`;
  const timelineCtx = resolveTimelineShotContext({
    body,
    timeline: mat?.timeline,
    stableShotId: finalShotId,
    shotNo,
    timelineFrame: input.timelineFrame ?? shotStartFrame,
    durationFrames: shotDurationFrames,
  });
  const dialogue = timelineCtx.alignedDialogue || String(shotObj.dialogue ?? "").trim();

  const pack = renderContextFromStory({
    body,
    stableShotId: finalShotId,
    shotNo,
    medium: input.medium,
    creationEmotion: storyEmotion(body, { shotId: finalShotId }),
  });
  const baseContextText = pack ? renderContextPackText(pack.pack) : "";
  const arcBlock =
    input.medium === "video"
      ? timelineCtx.videoDirectorBlock
      : timelineCtx.imageContext.promptContextBlock;
  const contextText = [baseContextText, arcBlock].filter(Boolean).join("\n\n");

  const shotMat = (mat?.shots ?? []).find(s => s.stableShotId === finalShotId);
  const firstMat = mat?.shots?.[0];
  const establishingAnchor = selectWidestEstablishingAnchor({
    shots: mat?.shots ?? [],
    currentShotNo: shotNo,
    currentStableShotId: finalShotId,
  });
  const targetImageUrl =
    shotMat?.imageVersions?.[0]?.imageUrl ?? null;
  const styleReferenceImageUrl =
    firstMat?.imageVersions?.[0]?.imageUrl ?? targetImageUrl ?? null;
  const filmStyleImageId =
    activeArtSystemRecipe(body)?.system?.filmStyleImageId ?? null;
  const timelineSec =
    typeof input.timelineFrame === "number"
      ? +(input.timelineFrame / 30).toFixed(2)
      : null;

  return {
    story,
    body,
    shotObj,
    shotNo,
    stableShotId: finalShotId,
    title,
    dialogue,
    durationSec: Math.max(3, Math.min(input.medium === "video" ? 45 : 10, Math.round(durationMs / 1000))),
    timelineSec,
    shotStartFrame,
    shotDurationFrames,
    targetImageUrl,
    styleReferenceImageUrl,
    filmStyleImageId,
    matShots: mat?.shots ?? [],
    establishingAnchor,
    styleLabel: "延续全片既有美术风格、色调与笔触质感",
    contextText,
    timelineCtx,
  };
}

export async function proposeSceneVisualPlan(input: {
  storyId: number;
  userId: number;
  stableShotId?: string;
  timelineFrame?: number;
  referenceImageIds?: number[];
  instruction: string;
}): Promise<SceneVisualPlanResult> {
  const target = await resolveTargetShot({ ...input, medium: "image" });
  const quote = estimateStoryboardImageCost();
  const sequenceClues = suggestBookPictureSequence(input.instruction);
  const refIds = Array.from(
    new Set((input.referenceImageIds ?? []).filter(id => id > 0))
  ).slice(0, 4);
  const refLoaded = (
    await Promise.all(
      refIds.map(async id => {
        const rec = await getGeneratedImageById(id).catch(() => null);
        if (!rec?.imageUrl || rec.storyId !== input.storyId) return null;
        const dataUrl = await loadSmallVisionDataUrl(rec.imageUrl, input.userId);
        return dataUrl ? { imageId: rec.id, dataUrl } : null;
      })
    )
  ).filter((item): item is { imageId: number; dataUrl: string } => Boolean(item));

  const portraitIds = collectStoryCharacterPortraitIds(target.body);
  const portraitEntries = await Promise.all(
    portraitIds.map(async id => {
      const rec = await getGeneratedImageById(id).catch(() => null);
      if (!rec?.prompt || rec.storyId !== input.storyId) return null;
      return [id, rec.prompt] as const;
    })
  );
  const portraitDescriptions: Record<number, string> = {};
  for (const entry of portraitEntries) {
    if (entry) portraitDescriptions[entry[0]] = entry[1];
  }
  const worldContinuity = resolveStoryWorldContinuity({
    body: target.body,
    shot: target.shotObj,
    shotNo: target.shotNo,
    promptText: target.dialogue,
    explicitInstruction: input.instruction,
    portraitDescriptions,
  });
  const worldContinuityBlock = formatStoryWorldContinuityBlock(
    worldContinuity,
    "instruction"
  );
  const portraitRefSummary = worldContinuity.characters
    .filter(c => c.portraitImageId)
    .map(c => `${c.name} #${c.portraitImageId}`)
    .join("、");
  const existingSpatialMemory = findShotSpatialMemory(target.body, { stableShotId: target.stableShotId });
  const spatialAnchor = resolveShotSpatialAnchor({
    confirmedSceneImageId: existingSpatialMemory?.confirmedSceneImageId,
    userReferenceImageIds: refLoaded.map(r => r.imageId),
    sceneOverridden: worldContinuity.sceneOverridden,
    instruction: input.instruction,
    shots: target.matShots,
    currentShotNo: target.shotNo,
    currentStableShotId: target.stableShotId,
  });
  if (
    spatialAnchor.source === "auto-widest" &&
    spatialAnchor.anchorImageId &&
    spatialAnchor.anchorImageUrl &&
    refLoaded.length < 3 &&
    !refLoaded.some(r => r.imageId === spatialAnchor.anchorImageId)
  ) {
    const anchorDataUrl = await loadSmallVisionDataUrl(
      spatialAnchor.anchorImageUrl,
      input.userId
    );
    if (anchorDataUrl) {
      refLoaded.push({ imageId: spatialAnchor.anchorImageId, dataUrl: anchorDataUrl });
    }
  }

  const retainScene = !worldContinuity.sceneOverridden && !isExplicitSceneSwitchText(input.instruction);
  const inheritedSpatialMemory = retainScene
    ? findInheritedWorldStageMemory(target.body, target.shotNo, target.stableShotId)
    : null;
  const spatialMemoryPromptBlock = formatShotSpatialMemoryPromptBlock(
    retainScene ? existingSpatialMemory : null,
    inheritedSpatialMemory
  );
  const staticObjectConstraint = sameSceneCameraAngleConstraint(input.instruction, retainScene ? existingSpatialMemory : null);

  let userSummary = "";
  let rawPrompt = "";
  let picturePlanReason = "";
  let worldStageMap = "";
  let emotionBeat = "";
  let narrativeGoal = "";
  let rawFrames: Array<{
    label?: string;
    summary: string;
    imagePrompt: string;
    characterPlacement?: string;
    actionMechanics?: string;
    focalLength?: string;
    cameraAngle?: string;
    cameraAngleRationale?: string;
    cameraMotion?: string;
  }> = [];

  try {
    const anchorPromptLine =
      spatialAnchor.source === "user"
        ? `空间定位依据（用户指定素材）：严格按用户提供的参考画面 ${refLoaded.map(r => `#${r.imageId}`).join("、")} 推导本镜三维场景结构与人物站位，不擅自切回其他历史定场图。`
        : spatialAnchor.source === "auto-widest"
          ? `自动空间定位依据（用户未指定素材，自动沿用此前最广镜头）：${spatialAnchor.label}（见附图）。请严格从此最广视角中推导本镜三维场景走向与双方人物站位，再结合本镜情绪与叙事目的选定最合适的仰/平/俯镜头角度。`
          : "";
    const userText = `目标镜头：第 ${String(target.shotNo).padStart(2, "0")} 镜 · ${target.title}（时长约 ${target.durationSec} 秒）
用户需求：${input.instruction}
${anchorPromptLine}
${spatialMemoryPromptBlock ? `\n${spatialMemoryPromptBlock}` : ""}
${staticObjectConstraint ? `\n${staticObjectConstraint}` : ""}
${worldContinuityBlock ? `\n${worldContinuityBlock}` : ""}
${portraitRefSummary ? `已定妆角色参考图：${portraitRefSummary}` : ""}
${sequenceClues && sequenceClues.descriptions.length > 1 ? `系统初步拆段线索（共 ${sequenceClues.descriptions.length} 段，${sequenceClues.reason}）：\n${sequenceClues.descriptions.map((d, i) => `${i + 1}. ${d}`).join("\n")}` : ""}
${target.contextText ? `\n${target.contextText}` : ""}`;
    const userContent: MessageContent | MessageContent[] = refLoaded.length
      ? [
          { type: "text", text: userText },
          ...refLoaded.map(r => ({
            type: "image_url" as const,
            image_url: { url: r.dataUrl, detail: "low" as const },
          })),
        ]
      : userText;
    const messages: Message[] = [
      {
        role: "system",
        content: `你是影视美术与分镜导演助手。用户在「文生图 → 关键帧落时间线 → 相邻图之间连成视频」流程里对某一幕提出了想法。
请你先判断：用最少几张静态关键帧图能让观众看懂这一幕/这段视频情节？
- 单张静态画面能完整交代就给 1 张；
- 如果用户想做一段视频，或情节里有先后发生的动作、位置变化、视角切换或前后状态对比，请在 picturePlan 按剧情顺序列出每张可画的独立关键帧（通常 2-4 张，最多 6 张）；
- 用 picturePlanReason 一句中文说明为什么需要这几张图（例如“先交代起势状态，再交代转折动作，最后落在结果画面，共 3 张图，每两张之间可直接连成视频”）；
- 每张图给出：label（如“第 1 张 · 起势”）、summary（1-2句给用户看的人话画面描述）、characterPlacement（人物身份与空间分区定位，逐区标明谁在哪个位置、分别穿哪套已确认衣着与帽型）、actionMechanics（物理动作与人-物力学拆解）、focalLength（等效焦距与景深）、cameraAngle（简短机位名称，如“城外低角度仰拍”“平视过肩中景”）、cameraAngleRationale（说明为何选用该仰/平/俯镜头角度来服务当前情绪与叙事共情主体，严禁默认上帝俯视角）、cameraMotion（对应视频镜头运动）、imagePrompt（发给生图模型的精准视觉提示词，必须把 characterPlacement、actionMechanics 与 focalLength 自然写进画面描述里，延续全片画风与 1:1 画幅，不新增与史实冲突的人物或血腥画面）。
${UNIVERSAL_SPATIAL_ANALYSIS_CONTRACT}
${UNIVERSAL_DIRECTOR_MECHANICS_CONTRACT}
${UNIVERSAL_WORLD_SPACE_AND_AXIS_CONTRACT}
同时给出整体 userSummary（2句人话总结）、本镜情绪阶段 emotionBeat、叙事目的 narrativeGoal、全镜唯一三维空间平面图 worldStageMap（写清立体建筑结构、内外阵营分区与统一摄影轴线侧）和第一张的 imagePrompt。
仅返回 JSON：{"userSummary":"...","emotionBeat":"...","narrativeGoal":"...","worldStageMap":"...","imagePrompt":"...","picturePlanReason":"...","picturePlan":[{"label":"...","summary":"...","characterPlacement":"...","actionMechanics":"...","focalLength":"...","cameraAngle":"...","cameraAngleRationale":"...","cameraMotion":"...","imagePrompt":"..."}]}`,
      },
      {
        role: "user",
        content: userContent,
      },
    ];
    const vision302Base = normalize302BaseUrl(ENV.api302BaseUrl);
    const outcome = await runInference({
      useCase: "vision",
      messages,
      candidates: {
        fallback302Model: "gemini-2.5-flash",
        fallback302ApiKey: ENV.api302Key,
        fallback302BaseUrl: vision302Base,
      },
      ...(ENV.api302Key
        ? {
            explicitCandidates: [
              {
                id: "302",
                label: "302",
                baseUrl: vision302Base,
                chatCompletionsUrl: `${vision302Base}/v1/chat/completions`,
                apiKey: ENV.api302Key,
                model: "gpt-4o",
              },
              {
                id: "302",
                label: "302",
                baseUrl: vision302Base,
                chatCompletionsUrl: `${vision302Base}/v1/chat/completions`,
                apiKey: ENV.api302Key,
                model: "gpt-4o-mini",
              },
            ],
          }
        : {}),
      maxTokens: 1600,
      responseFormat: { type: "json_object" },
      replaySafe: true,
      retryRejected: true,
      deadlineMs: 30_000,
    });
    const content = outcome.result.choices?.[0]?.message?.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .map(p => (typeof p === "string" ? p : "text" in p ? p.text : ""))
              .join("")
          : "";
    const parsed = parseJsonLoose<{
      userSummary?: string;
      emotionBeat?: string;
      narrativeGoal?: string;
      worldStageMap?: string;
      imagePrompt?: string;
      picturePlanReason?: string;
      picturePlan?: Array<{
        label?: string;
        summary?: string;
        characterPlacement?: string;
        actionMechanics?: string;
        focalLength?: string;
        cameraAngle?: string;
        cameraAngleRationale?: string;
        cameraMotion?: string;
        imagePrompt?: string;
      }>;
    }>(text);
    userSummary = parsed?.userSummary?.trim() || "";
    emotionBeat = parsed?.emotionBeat?.trim() || "";
    narrativeGoal = parsed?.narrativeGoal?.trim() || "";
    worldStageMap = parsed?.worldStageMap?.trim() || "";
    rawPrompt = parsed?.imagePrompt?.trim() || "";
    picturePlanReason = parsed?.picturePlanReason?.trim() || "";
    if (Array.isArray(parsed?.picturePlan)) {
      rawFrames = parsed.picturePlan
        .slice(0, 6)
        .map(f => {
          const characterPlacement = f?.characterPlacement?.trim() || undefined;
          const actionMechanics = f?.actionMechanics?.trim() || undefined;
          const focalLength = f?.focalLength?.trim() || undefined;
          const cameraAngle = f?.cameraAngle?.trim() || undefined;
          const cameraAngleRationale = f?.cameraAngleRationale?.trim() || undefined;
          const cameraMotion = f?.cameraMotion?.trim() || undefined;
          let promptText = f?.imagePrompt?.trim() || f?.summary?.trim() || "";
          if (characterPlacement && !promptText.includes(characterPlacement.slice(0, 10))) {
            promptText = [promptText, characterPlacement].filter(Boolean).join("。");
          }
          if (actionMechanics && !promptText.includes(actionMechanics.slice(0, 10))) {
            promptText = [promptText, actionMechanics].filter(Boolean).join("。");
          }
          if (focalLength && !promptText.includes(focalLength.slice(0, 6))) {
            promptText = [promptText, focalLength].filter(Boolean).join("。");
          }
          return {
            label: f?.label?.trim() || undefined,
            summary: f?.summary?.trim() || "",
            imagePrompt: promptText,
            ...(characterPlacement ? { characterPlacement } : {}),
            ...(actionMechanics ? { actionMechanics } : {}),
            ...(focalLength ? { focalLength } : {}),
            ...(cameraAngle ? { cameraAngle } : {}),
            ...(cameraAngleRationale ? { cameraAngleRationale } : {}),
            ...(cameraMotion ? { cameraMotion } : {}),
          };
        })
        .filter(f => Boolean(f.summary || f.imagePrompt));
    }
  } catch {
    // Graceful local derivation when text model pricing is not configured
  }

  if (!rawFrames.length) {
    if (sequenceClues && sequenceClues.descriptions.length > 1) {
      rawFrames = sequenceClues.descriptions.slice(0, 6).map((desc, idx) => ({
        label: `第 ${idx + 1} 张`,
        summary: desc,
        imagePrompt: `${desc}。严格继承全片既有美术风格、色彩基调、笔触材质与 1:1 画幅，克制写实。`,
      }));
      picturePlanReason ||= sequenceClues.reason;
    } else {
      const wantsVideoMotion = /视频|动起来|衔接|过渡|再加|新增|插入/.test(
        input.instruction
      );
      if (wantsVideoMotion) {
        rawFrames = [
          {
            label: "第 1 张 · 起势画面",
            summary: `先交代起势状态：${input.instruction}`,
            imagePrompt: `起势画面：${input.instruction}。严格继承全片既有美术风格、色彩基调、笔触材质与 1:1 画幅，呼应镜头「${target.title}」。`,
          },
          {
            label: "第 2 张 · 落点画面",
            summary: `承接动作后的落点状态，与上一张形成清晰变化，便于在两张图之间直接连成视频。`,
            imagePrompt: `落点画面：承接「${input.instruction}」的动作推进与情绪落点，保持同一人物、服装、空间与全片画风基准，1:1 画幅。`,
          },
        ];
        picturePlanReason ||=
          "这段内容包含动态过程，先准备起势和落点 2 张关键帧放到时间线上，满意后直接把两张图之间的空白连成视频。";
      } else {
        rawFrames = [
          {
            label: "第 1 张",
            summary: `只修改这一幕的画面内容为「${input.instruction}」`,
            imagePrompt: `只替换画面内容为：${input.instruction}。严格继承全片既有美术风格、色彩基调、笔触材质与 1:1 画幅，呼应镜头「${target.title}」的叙事氛围，克制写实、不血腥夸张。`,
          },
        ];
        picturePlanReason ||= "单张关键帧即可完整交代这一幕。";
      }
    }
  }

  const wantsSingleImage =
    /(?:先|只|重新|再)?(?:出|画|生成|来)\s*[一1]\s*张/.test(input.instruction) &&
    !/两张|2张|三张|3张|多张|首尾帧/.test(input.instruction);
  if (wantsSingleImage && rawFrames.length > 1) {
    rawFrames = rawFrames.slice(0, 1);
  }

  const slots = allocateKeyframeTimelineSlots({
    stableShotId: target.stableShotId,
    shotStartFrame: target.shotStartFrame,
    shotDurationFrames: target.shotDurationFrames,
    count: rawFrames.length,
  });

  const plannedFrames: PlannedKeyframe[] = slots.map((slot, i) => {
    const frame = rawFrames[i] ?? rawFrames[0];
    const frameCore = frame.imagePrompt || rawPrompt || frame.summary;
    const basePrompt =
      worldStageMap && !frameCore.includes(worldStageMap.slice(0, 12))
        ? `【三维空间与摄影轴线】${worldStageMap}\n${frameCore}`
        : frameCore;
    return {
      index: slot.index,
      clipId: slot.clipId,
      label: frame.label || `第 ${slot.index} 张`,
      summary: frame.summary || frame.imagePrompt,
      imagePrompt: target.contextText
        ? `${basePrompt}\n\n${target.contextText}`
        : basePrompt,
      ...(frame.characterPlacement ? { characterPlacement: frame.characterPlacement } : {}),
      ...(frame.actionMechanics ? { actionMechanics: frame.actionMechanics } : {}),
      ...(frame.focalLength ? { focalLength: frame.focalLength } : {}),
      ...(frame.cameraAngle ? { cameraAngle: frame.cameraAngle } : {}),
      ...(frame.cameraAngleRationale ? { cameraAngleRationale: frame.cameraAngleRationale } : {}),
      ...(frame.cameraMotion ? { cameraMotion: frame.cameraMotion } : {}),
      timelineFrame: slot.timelineFrame,
      atSec: slot.atSec,
    };
  });

  if (!userSummary) {
    const timeTag =
      target.timelineSec != null ? `（${target.timelineSec}s 处）` : "";
    userSummary = `已定位到第 ${String(target.shotNo).padStart(2, "0")} 镜「${target.title}」${timeTag}，建议先用 ${plannedFrames.length} 张关键帧交代这段情节：${picturePlanReason}`;
  }
  if (!rawPrompt) {
    rawPrompt = plannedFrames[0]?.imagePrompt || input.instruction;
  }

  const imagePrompt =
    plannedFrames[0]?.imagePrompt ??
    (target.contextText ? `${rawPrompt}\n\n${target.contextText}` : rawPrompt);
  const primaryPlacement = plannedFrames[0]?.characterPlacement ?? "";
  const primaryCameraAngle = plannedFrames[0]?.cameraAngle ?? "";
  const primaryCameraRationale = plannedFrames[0]?.cameraAngleRationale ?? "";
  if (
    spatialAnchor.anchorImageId ||
    worldStageMap ||
    primaryPlacement ||
    primaryCameraAngle ||
    primaryCameraRationale ||
    emotionBeat ||
    narrativeGoal
  ) {
    await persistShotSpatialMemoryToStory(input.storyId, input.userId, {
      stableShotId: target.stableShotId,
      shotNo: target.shotNo,
      anchorSource: spatialAnchor.source,
      anchorImageId: spatialAnchor.anchorImageId,
      anchorLabel: spatialAnchor.label,
      worldStageMap,
      characterPlacement: primaryPlacement,
      emotionBeat,
      narrativeGoal,
      cameraAngle: primaryCameraAngle,
      cameraAngleRationale: primaryCameraRationale,
    });
  }

  return {
    shotNo: target.shotNo,
    stableShotId: target.stableShotId,
    title: target.title,
    durationSec: target.durationSec,
    timelineSec: target.timelineSec,
    shotStartFrame: target.shotStartFrame,
    shotDurationFrames: target.shotDurationFrames,
    targetImageUrl: target.targetImageUrl,
    styleReferenceImageUrl: target.styleReferenceImageUrl,
    filmStyleImageId: target.filmStyleImageId,
    establishingAnchorImageId: spatialAnchor.anchorImageId,
    spatialAnchorSource: spatialAnchor.source,
    spatialAnchorLabel: spatialAnchor.label,
    styleLabel: target.styleLabel,
    userSummary,
    imagePrompt,
    contextSummary: target.contextText || "已绑定当前镜头台词与全片画风基准",
    picturePlanReason:
      picturePlanReason || `共规划 ${plannedFrames.length} 张关键帧。`,
    ...(worldStageMap ? { worldStageMap } : {}),
    ...(emotionBeat ? { emotionBeat } : {}),
    ...(narrativeGoal ? { narrativeGoal } : {}),
    ...(primaryCameraAngle ? { cameraAngle: primaryCameraAngle } : {}),
    ...(primaryCameraRationale ? { cameraAngleRationale: primaryCameraRationale } : {}),
    plannedFrames,
    imageQuote: {
      estimatedCny: quote.estimatedCny,
      candidateCount: quote.candidateCount,
    },
  };
}

export async function proposeSceneVideoPlan(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  selectedImageId: number;
  endImageId?: number | null;
  referenceImageIds?: number[];
  frameDescriptions?: Array<{ imageId: number; label?: string; description: string }>;
  instruction: string;
  visualSummary?: string;
  durationSec?: number;
  renderMode?: "wan-2.7" | "economy" | "kling-4.5-480p" | "kling-4.5-1080p";
}): Promise<SceneVideoPlanResult> {
  const target = await resolveTargetShot({ ...input, medium: "video" });
  const activeRenderMode = input.renderMode ?? "economy";
  const modelCap = getVideoModelCapability(activeRenderMode);
  const provider = getShotVideoProviderStatus(activeRenderMode);
  const durationSec = Math.max(
    modelCap.minDurationSec,
    Math.min(modelCap.maxDurationSec, Math.round(input.durationSec ?? target.durationSec))
  );
  const videoEstimate = estimateShotVideoCost({
    durationSec,
    motion: provider.motion,
    priceProfile: shotVideoPriceProfileForMode(activeRenderMode),
  });

  // Gather start frame + end-frame candidates from existing story/warehouse data
  const [startImgRecord, mat] = await Promise.all([
    getGeneratedImageById(input.selectedImageId).catch(() => null),
    getStoryMaterialState(input.storyId, input.userId).catch(() => null),
  ]);
  const startImageUrl = startImgRecord?.imageUrl ?? target.targetImageUrl ?? null;

  const endCandidateMap = new Map<number, EndFrameCandidate>();
  const addEndCand = (imageId: number | undefined | null, imageUrl: string | undefined | null, label: string) => {
    if (!imageId || !imageUrl || imageId === input.selectedImageId || endCandidateMap.has(imageId)) return;
    endCandidateMap.set(imageId, { imageId, imageUrl, label });
  };

  if (mat?.shots?.length) {
    const sortedMatShots = [...mat.shots].sort((a, b) => a.shotNo - b.shotNo);
    const curIdx = sortedMatShots.findIndex(s => s.stableShotId === target.stableShotId);
    const curMat = curIdx >= 0 ? sortedMatShots[curIdx] : undefined;
    const nextMat = curIdx >= 0 && curIdx + 1 < sortedMatShots.length ? sortedMatShots[curIdx + 1] : undefined;

    // 1. Current shot's previous/current image (often the original framing to bridge to/from)
    if (curMat?.currentImage) {
      addEndCand(curMat.currentImage.id, curMat.currentImage.imageUrl, `本镜原图 #${curMat.currentImage.id}`);
    }
    // 2. Next shot's current image (natural bridge into next shot)
    if (nextMat?.currentImage) {
      addEndCand(
        nextMat.currentImage.id,
        nextMat.currentImage.imageUrl,
        `第 ${String(nextMat.shotNo).padStart(2, "0")} 镜首帧 #${nextMat.currentImage.id}`
      );
    }
    // 3. Other recent versions of this shot
    for (const img of (curMat?.imageVersions ?? []).slice(0, 6)) {
      addEndCand(img.id, img.imageUrl, `本镜素材 #${img.id}`);
    }
    // 4. Next shot's versions if it has no currentImage
    if (nextMat && !nextMat.currentImage) {
      for (const img of (nextMat.imageVersions ?? []).slice(0, 2)) {
        addEndCand(
          img.id,
          img.imageUrl,
          `第 ${String(nextMat.shotNo).padStart(2, "0")} 镜素材 #${img.id}`
        );
      }
    }
  }

  const endFrameCandidates = Array.from(endCandidateMap.values()).slice(0, 8);
  let resolvedEndId: number | null = null;
  let resolvedEndUrl: string | null = null;
  if (input.endImageId === null) {
    resolvedEndId = null;
    resolvedEndUrl = null;
  } else if (typeof input.endImageId === "number") {
    const matched = endCandidateMap.get(input.endImageId);
    if (matched) {
      resolvedEndId = matched.imageId;
      resolvedEndUrl = matched.imageUrl;
    } else {
      const explicitEnd = await getGeneratedImageById(input.endImageId).catch(() => null);
      if (explicitEnd?.imageUrl && explicitEnd.storyId === input.storyId) {
        resolvedEndId = explicitEnd.id;
        resolvedEndUrl = explicitEnd.imageUrl;
        endFrameCandidates.unshift({
          imageId: explicitEnd.id,
          imageUrl: explicitEnd.imageUrl,
          label: `已选尾帧 #${explicitEnd.id}`,
        });
      }
    }
  } else if (endFrameCandidates.length > 0) {
    resolvedEndId = endFrameCandidates[0].imageId;
    resolvedEndUrl = endFrameCandidates[0].imageUrl;
  }

  const middleCandidateIds = Array.from(
    new Set(
      (input.referenceImageIds ?? []).filter(
        id => id > 0 && id !== input.selectedImageId && id !== resolvedEndId
      )
    )
  ).slice(0, 2);

  const [startDataUrl, endDataUrl, endImgRecord, middleLoaded] = await Promise.all([
    loadSmallVisionDataUrl(startImageUrl, input.userId),
    loadSmallVisionDataUrl(resolvedEndUrl, input.userId),
    resolvedEndId ? getGeneratedImageById(resolvedEndId).catch(() => null) : Promise.resolve(null),
    Promise.all(
      middleCandidateIds.map(async id => {
        const rec = await getGeneratedImageById(id).catch(() => null);
        if (!rec?.imageUrl || rec.storyId !== input.storyId) return null;
        const dataUrl = await loadSmallVisionDataUrl(rec.imageUrl, input.userId);
        return { imageId: rec.id, imageUrl: rec.imageUrl, prompt: rec.prompt, dataUrl };
      })
    ),
  ]);
  const referenceFrames = middleLoaded
    .filter((m): m is { imageId: number; imageUrl: string; prompt: string | null; dataUrl: string | null } => Boolean(m))
    .map(({ imageId, imageUrl }) => ({ imageId, imageUrl }));
  const middleDataUrls = middleLoaded
    .filter((m): m is { imageId: number; imageUrl: string; prompt: string | null; dataUrl: string } => Boolean(m?.dataUrl))
    .map(m => m.dataUrl);

  // Collect user descriptions across all images belonging to this shot (explicit > stored prompt).
  const explicitDescMap = new Map(
    (input.frameDescriptions ?? []).map(item => [item.imageId, item])
  );
  const curMatForDesc = (mat?.shots ?? []).find(s => s.stableShotId === target.stableShotId);
  const collectedFrameEntries: Array<{
    imageId?: number | null;
    role: string;
    label?: string;
    description?: string | null;
    rawPrompt?: string | null;
  }> = [
    {
      imageId: input.selectedImageId,
      role: "首帧",
      label: explicitDescMap.get(input.selectedImageId)?.label,
      description: explicitDescMap.get(input.selectedImageId)?.description,
      rawPrompt: startImgRecord?.prompt,
    },
    ...middleLoaded
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map(m => ({
        imageId: m.imageId,
        role: "中间参考帧",
        label: explicitDescMap.get(m.imageId)?.label,
        description: explicitDescMap.get(m.imageId)?.description,
        rawPrompt: m.prompt,
      })),
    ...(resolvedEndId
      ? [
          {
            imageId: resolvedEndId,
            role: "尾帧",
            label: explicitDescMap.get(resolvedEndId)?.label,
            description: explicitDescMap.get(resolvedEndId)?.description,
            rawPrompt: endImgRecord?.prompt,
          },
        ]
      : []),
    ...(input.frameDescriptions ?? [])
      .filter(
        d =>
          d.imageId !== input.selectedImageId &&
          d.imageId !== resolvedEndId &&
          !middleLoaded.some(m => m?.imageId === d.imageId)
      )
      .map(d => ({
        imageId: d.imageId,
        role: "本镜其他画面",
        label: d.label,
        description: d.description,
      })),
    ...(curMatForDesc?.imageVersions ?? []).slice(0, 6).map(img => ({
      imageId: img.id,
      role: "本镜其他画面",
      rawPrompt: img.prompt,
    })),
  ];
  const frameDescriptionsBlock = buildShotFrameDescriptionsBlock(collectedFrameEntries, 6);
  const startUserDesc =
    explicitDescMap.get(input.selectedImageId)?.description?.trim() ||
    extractImageFrameDescription(startImgRecord?.prompt);
  const endUserDesc = resolvedEndId
    ? explicitDescMap.get(resolvedEndId)?.description?.trim() ||
      extractImageFrameDescription(endImgRecord?.prompt)
    : "";
  const targetShotObjForScene = { stableShotId: target.stableShotId };
  const confirmedScene = confirmedShotScene(target.body, targetShotObjForScene);
  const observedIssues = latestShotSceneIssues(target.body, targetShotObjForScene);
  const spatialBlock = formatSpatialRelationsBlock({
    confirmedScene,
    sourceText: [confirmedScene, target.dialogue, input.instruction, frameDescriptionsBlock]
      .filter(Boolean)
      .join("\n"),
  });
  const spatialIssuesNote = observedIssues.length
    ? `需通过动作纠偏的原图朝向问题：\n${observedIssues.map(i => `- ${i}`).join("\n")}`
    : "";
  const videoSpatialMemoryBlock = formatShotSpatialMemoryPromptBlock(
    findShotSpatialMemory(target.body, {
      stableShotId: target.stableShotId,
      shotNo: target.shotNo,
    }),
    findInheritedWorldStageMemory(target.body, target.shotNo, target.stableShotId)
  );

  let userSummary = "";
  let rawPrompt = "";
  let rawCameraPlan: unknown = null;
  const orderedFrameIds = orderedShotVideoFrameIds({
    startImageId: input.selectedImageId,
    middleImageIds: referenceFrames.map(r => r.imageId),
    endImageId: resolvedEndId,
  });

  try {
    const hasEndFrame = Boolean(resolvedEndId && endDataUrl);
    const hasMiddleFrames = referenceFrames.length > 0;
    const frameSequenceLabel = orderedFrameIds
      .map((id, idx) => `图${idx + 1}=#${id}`)
      .join(" → ");
    const middleHint = hasMiddleFrames
      ? `中间关键帧：${referenceFrames.map(r => `#${r.imageId}`).join("、")}（见中间附图；底层视频模型一次只能吃2张图，请务必通过 cameraPlan.segments 让每一张关键帧都真实进入渲染分段，严禁跳过中间帧！）`
      : "";
    const userContentParts: MessageContent[] = [
      {
        type: "text",
        text: [
          `目标镜头：第 ${String(target.shotNo).padStart(2, "0")} 镜 · ${target.title}（总时长约 ${durationSec}秒）`,
          `全部关键帧（同一重叠 3D 空间的不同视角，按叙事顺序）：${frameSequenceLabel}`,
          `首帧图片：#${input.selectedImageId}${startDataUrl ? "（见图1）" : ""}`,
          middleHint,
          hasEndFrame
            ? `尾帧图片：#${resolvedEndId}（见最后一张图）`
            : "尾帧：未指定（单首帧演进）",
          `用户原始需求：${input.instruction}`,
          input.visualSummary ? `已确认画面说明：${input.visualSummary}` : "",
          frameDescriptionsBlock ? `\n${frameDescriptionsBlock}` : "",
          spatialBlock ? `\n${spatialBlock}` : "",
          videoSpatialMemoryBlock ? `\n${videoSpatialMemoryBlock}` : "",
          spatialIssuesNote ? `\n${spatialIssuesNote}` : "",
          target.contextText ? `\n${target.contextText}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ];
    if (startDataUrl) {
      userContentParts.push({ type: "image_url", image_url: { url: startDataUrl } });
    }
    for (const midUrl of middleDataUrls) {
      userContentParts.push({ type: "image_url", image_url: { url: midUrl } });
    }
    if (endDataUrl) {
      userContentParts.push({ type: "image_url", image_url: { url: endDataUrl } });
    }

    const messages: Message[] = [
      {
        role: "system",
        content: `你是影视动态分镜与三维空间机位导演助手。你现在能直接看到用户选定的全部关键帧真实画面，并掌握本镜台词、整片情绪曲线与创作意图。
核心导演原则：
1. **同一镜头默认是一个重叠的 3D 空间**：这些关键帧只是同一个真实场景的不同观察视角，不是割裂的画面。你必须先看清它们共享哪些空间锚点（建筑/墙体/高差/距离/光线）与人物站位/朝向，再自主判断相邻视角之间应该用「连续运镜（start_end）」还是「动作切镜/反打（cut_on_action + single_start）」。
   - 例如：同一侧由远推近适合 \`start_end\` 连续运镜；
   - 若从城下仰拍切换到城头长焦俯拍等大角度翻转/反打，优先用 \`cut_on_action\` 动作切镜（\`mode: "single_start"\`，以新视角图作首帧承接同一个正在发生的动作），绝不强行插值扭曲空间！
   - **主动校验 180° 越轴与内外翻转**：仔细对比相邻帧里建筑内外侧与敌我左右方位；若发现首尾帧发生 180° 翻转或城内/城外对调，严禁使用 \`start_end\` 强行连续插值（必须改用 \`cut_on_action\` + \`single_start\`，并在 \`userSummary\` 明确提示存在越轴风险）。
   - **统一天空穹顶、地平线与几何映射（防双天空拼接）**：每一段 \`start_end\` 必须在 \`sharedSpaceSummary\` 与该段 \`prompt\` 中明确锁定两帧共享的**同一片天空穹顶、云层走向与明暗渐变、地平线高度、主光方向及地形/建筑锚点**，写清两帧的几何包含关系（例如首帧是尾帧更广阔场景中的局部机位，拉远时是同一片天空向外连续扩展，而非替换），并显式禁止两片天空拼接、云层错位溶图、背景贴图滑动接缝或中途硬切。
${UNIVERSAL_WORLD_SPACE_AND_AXIS_CONTRACT}
2. **每一张关键帧都必须真实进入 \`cameraPlan.segments\`**（严禁漏掉任何中间帧！底层视频模型单次只吃1-2张图，有3张及以上帧时请合理拆成 2–3 段）。
3. **严格解耦「物体怎么动」与「相机怎么动」**：每段必须分别写清世界坐标里的 \`objectMotion\`（人物/道具/环境动作与朝向）和 \`cameraMotion\`（摄影机位置/焦段/运动轨迹或动作切镜点）。
4. 严格对齐整片情绪起伏与节奏；严格遵守【人-物空间关系与朝向】，严禁背对目标做定向动作；紧扣【本镜用户画面描述与分帧意图】，尊重真实物理重量、抓握/绑扎承重逻辑与等效焦距透视，所有动作和运镜都必须服务于当前情绪。
5. 目标模型能力上限（**必须严格遵守**）：当前模型「${modelCap.label}」单次最多接收 **${modelCap.maxFramesPerCall} 张图**、单段时长 **${modelCap.minDurationSec}–${modelCap.maxDurationSec} 秒**、总提示词上限 **${modelCap.maxTotalPromptChars} 字**（请将每段 \`prompt\` 精炼控制在 ${modelCap.authorPromptBudgetChars} 字以内，不要抄写静态生图覆写词，只写动态与运镜）。各段 \`durationSec\` 之和尽量接近总时长 ${durationSec}s。${
          isKlingVideoRenderMode(activeRenderMode)
            ? "此外，Kling 4.5 Preview 默认开启原生环境音与物理动作音效，请顺带点明物理动作声源（如绳索摩擦、木托碰撞、城头风声），并严禁生成人声台词、旁白或背景音乐；1–2 张关键帧若在同一空间内可连续完成动作，优先单段长镜头（3–45秒）而非硬拆多段。"
            : ""
        }

仅返回严格 JSON（不要 markdown）：
{
  "userSummary": "给用户看的人话整体视频方案（3-4句中文，说明共享空间、各视角如何串联、动作与情绪起伏）",
  "videoPrompt": "整体英文工程提示词（用于单段预览兜底）",
  "cameraPlan": {
    "sharedSpaceSummary": "一句话总结这些关键帧共享的同一空间结构、高差与主体位置朝向",
    "cameraArcSummary": "一句话总结相机如何把几个视角连成一段完整叙事",
    "segments": [
      {
        "index": 1,
        "startImageId": 0,
        "endImageId": null,
        "mode": "start_end",
        "transitionFromPrev": null,
        "durationSec": 4,
        "vantagePoint": "该段机位视角简述（中文）",
        "objectMotion": "该段物体/人物在世界坐标中怎么动（中文）",
        "cameraMotion": "该段相机怎么动或如何动作切镜（中文）",
        "prompt": "发给视频模型的该段英文/中英精炼提示词（<900字，明确区分 Object motion 与 Camera motion，只描述本段起止帧）"
      }
    ]
  }
}`,
      },
      {
        role: "user",
        content: userContentParts,
      },
    ];
    const vision302Base = normalize302BaseUrl(ENV.api302BaseUrl);
    const outcome = await runInference({
      useCase: "vision",
      messages,
      candidates: {
        fallback302Model: "gemini-2.5-flash",
        fallback302ApiKey: ENV.api302Key,
        fallback302BaseUrl: vision302Base,
      },
      ...(ENV.api302Key
        ? {
            explicitCandidates: [
              {
                id: "302",
                label: "302",
                baseUrl: vision302Base,
                chatCompletionsUrl: `${vision302Base}/v1/chat/completions`,
                apiKey: ENV.api302Key,
                model: "gpt-4o",
              },
              {
                id: "302",
                label: "302",
                baseUrl: vision302Base,
                chatCompletionsUrl: `${vision302Base}/v1/chat/completions`,
                apiKey: ENV.api302Key,
                model: "gpt-4o-mini",
              },
            ],
          }
        : {}),
      maxTokens: 2048,
      responseFormat: { type: "json_object" },
      replaySafe: true,
      retryRejected: true,
      deadlineMs: 30_000,
    });
    const content = outcome.result.choices?.[0]?.message?.content;
    const text =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .map(p => (typeof p === "string" ? p : "text" in p ? p.text : ""))
              .join("")
          : "";
    const parsed = parseJsonLoose<{
      userSummary?: string;
      videoPrompt?: string;
      cameraPlan?: unknown;
    }>(text);
    userSummary = parsed?.userSummary?.trim() || "";
    rawPrompt = parsed?.videoPrompt?.trim() || "";
    rawCameraPlan = parsed?.cameraPlan ?? null;
  } catch (err) {
    console.warn("[proposeSceneVideoPlan] multimodal LLM derivation failed:", err instanceof Error ? err.message : err);
  }

  const arcPoint = target.timelineCtx.arcPoint;
  const arcSummaryTag = arcPoint
    ? `${arcPoint.beat} · ${arcPoint.emotion}（${arcPoint.intensity}/100 · ${arcPoint.trend}）`
    : "";
  const dialogueClause = target.dialogue ? `配合台词「${target.dialogue}」` : "";
  const descBridge =
    startUserDesc && endUserDesc && startUserDesc !== endUserDesc
      ? `从「${startUserDesc.slice(0, 40)}」过渡到「${endUserDesc.slice(0, 40)}」`
      : startUserDesc
        ? `紧扣画面意图「${startUserDesc.slice(0, 50)}」`
        : "";
  if (!userSummary) {
    userSummary = resolvedEndId
      ? `以首帧 #${input.selectedImageId} 起幅${arcSummaryTag ? `（${arcSummaryTag}）` : ""}，在 ${durationSec} 秒内${dialogueClause}${descBridge ? `${descBridge}，` : ""}围绕「${target.title}」推进动作：${target.timelineCtx.pacingInstruction}，最终自然落定在尾帧 #${resolvedEndId}。`
      : `以首帧 #${input.selectedImageId} 起幅${arcSummaryTag ? `（${arcSummaryTag}）` : ""}，在 ${durationSec} 秒内${dialogueClause}${descBridge ? `${descBridge}，` : ""}围绕「${target.title}」展开人物表演：${target.timelineCtx.pacingInstruction}，收在情绪落点上衔接下一镜。`;
  }
  if (!rawPrompt) {
    rawPrompt = resolvedEndId
      ? `首帧锚定图片 #${input.selectedImageId}，尾帧锚定图片 #${resolvedEndId}。${durationSec}秒连贯镜头${arcSummaryTag ? `，情绪阶段：${arcSummaryTag}` : ""}${descBridge ? `，${descBridge}` : ""}，${target.timelineCtx.pacingInstruction}；围绕「${target.title}」平滑过渡人物姿态、表情、机位与光影，保持人物五官、服装与全片画风严格一致，无跳帧无畸变。`
      : `以图片 #${input.selectedImageId} 为首帧，${durationSec}秒连续镜头${arcSummaryTag ? `，情绪阶段：${arcSummaryTag}` : ""}${descBridge ? `，${descBridge}` : ""}，${target.timelineCtx.pacingInstruction}；围绕「${target.title}」展开自然的人物表演与契合节奏的运镜，保持人物身份、服装与全片画风一致，动作稳健不抖动。`;
  }

  const videoPrompt = stripImageGenOnlyDirectives(
    [rawPrompt, spatialBlock, target.timelineCtx.videoDirectorBlock]
      .filter(Boolean)
      .join("\n\n")
  );
  const cameraPlan = normalizeShotVideoCameraPlan(
    rawCameraPlan,
    orderedFrameIds,
    durationSec,
    rawPrompt
  );
  const sharedSpaceSummary = cameraPlan.sharedSpaceSummary?.trim() || "";
  const firstVantage = cameraPlan.segments[0]?.vantagePoint?.trim() || "";
  if (sharedSpaceSummary || firstVantage) {
    await persistShotSpatialMemoryToStory(input.storyId, input.userId, {
      stableShotId: target.stableShotId,
      shotNo: target.shotNo,
      ...(sharedSpaceSummary ? { worldStageMap: sharedSpaceSummary } : {}),
      ...(firstVantage ? { cameraAngle: firstVantage } : {}),
    });
  }
  const effectiveDurationSec =
    cameraPlan.segments.length >= 2
      ? cameraPlan.segments.reduce((sum, s) => sum + s.durationSec, 0)
      : Math.max(modelCap.minDurationSec, Math.min(modelCap.maxDurationSec, durationSec));
  const effectiveEstimatedCny =
    cameraPlan.segments.length >= 2
      ? estimateShotVideoCameraPlanCost({
          segments: cameraPlan.segments,
          renderMode: activeRenderMode,
        }).totalEstimatedCny
      : videoEstimate.estimatedCny;

  return {
    shotNo: target.shotNo,
    stableShotId: target.stableShotId,
    title: target.title,
    durationSec: effectiveDurationSec,
    selectedImageId: input.selectedImageId,
    startImageUrl,
    endImageId: resolvedEndId,
    endImageUrl: resolvedEndUrl,
    ...(referenceFrames.length > 0 ? { referenceFrames } : {}),
    endFrameCandidates,
    userSummary,
    videoPrompt,
    cameraPlan,
    contextSummary:
      [spatialBlock, frameDescriptionsBlock, target.contextText].filter(Boolean).join("\n\n") ||
      "已绑定当前镜头台词、首尾帧与前后镜上下文",
    videoQuote: {
      estimatedCny: effectiveEstimatedCny,
      durationSec: effectiveDurationSec,
    },
  };
}

/**
 * Reorders `body.shots` and assigns `shotNo = 1..N` strictly by chronological appearance order
 * (`timelineStartFrame` ascending, then upper visualLayer first on ties).
 */
export async function renumberShotsByTimeline(input: {
  storyId: number;
  userId: number;
}): Promise<{ count: number; order: Array<{ shotNo: number; stableShotId: string }> }> {
  const mat = await getStoryMaterialState(input.storyId, input.userId);
  if (!mat) throw new TRPCError({ code: "NOT_FOUND", message: "时间线不存在" });
  const rawTimelineItems = mat.timeline?.items ?? [];
  const orderedItems = [...rawTimelineItems].sort((a, b) => {
    const sfDiff = (a.timelineStartFrame ?? 0) - (b.timelineStartFrame ?? 0);
    if (sfDiff !== 0) return sfDiff;
    return (b.visualLayer ?? 0) - (a.visualLayer ?? 0);
  });
  const rank = new Map<string, number>();
  orderedItems.forEach((it, idx) => rank.set(it.stableShotId, idx));

  const needsTimelineReorder = orderedItems.some(
    (it, idx) =>
      rawTimelineItems[idx]?.stableShotId !== it.stableShotId ||
      it.position !== idx
  );
  if (needsTimelineReorder && orderedItems.length > 0) {
    await updateStoryTimeline({
      storyId: input.storyId,
      userId: input.userId,
      expectedVersion: mat.timeline.version,
      items: orderedItems.map((it, position) => ({ ...it, position })),
    }).catch(() => undefined);
  }

  return mutateBookWorkflow(input, ({ body }) => {
    const rawShots = Array.isArray(body.shots)
      ? (body.shots as Array<Record<string, unknown>>)
      : [];
    const sorted = [...rawShots].sort((a, b) => {
      const ra = rank.get(String(a.stableShotId ?? a.shotIdentity ?? "")) ?? 9999;
      const rb = rank.get(String(b.stableShotId ?? b.shotIdentity ?? "")) ?? 9999;
      return ra - rb;
    });
    const nextShots: Array<Record<string, unknown>> = sorted.map((shot, idx) => ({
      ...shot,
      shotNo: idx + 1,
    }));
    body.shots = nextShots;
    return {
      result: {
        count: nextShots.length,
        order: nextShots.map(s => ({
          shotNo: Number(s.shotNo),
          stableShotId: String(s.stableShotId ?? s.shotIdentity ?? ""),
        })),
      },
    };
  });
}
