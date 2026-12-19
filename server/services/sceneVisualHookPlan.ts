import sharp from "sharp";
import { TRPCError } from "@trpc/server";
import { ENV } from "../_core/env";
import { runInference } from "../_core/inferenceOrchestrator";
import type { Message, MessageContent } from "../_core/llm";
import { parseJsonLoose } from "../_core/llmJson";
import { getStoryById } from "../repositories/stories";
import { getGeneratedImageById } from "../repositories/images";
import { mutateBookWorkflow } from "../repositories/bookWorkflow";
import { getStoryMaterialState } from "./storyMaterials";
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
  UNIVERSAL_SPATIAL_ANALYSIS_CONTRACT,
} from "../../shared/shotSceneDirection";
import { storyEmotion } from "./creationEmotion";
import { estimateStoryboardImageCost } from "../../shared/imageRenderCost";
import {
  estimateShotVideoCost,
} from "../../shared/shotDirector";
import { suggestBookPictureSequence } from "../../shared/bookShotActions";
import { getShotVideoProviderStatus } from "./videoGen";

export type PlannedKeyframe = {
  index: number;
  clipId: string;
  label: string;
  summary: string;
  imagePrompt: string;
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
  styleLabel: string;
  userSummary: string;
  imagePrompt: string;
  contextSummary: string;
  picturePlanReason: string;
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

  if (typeof input.timelineFrame === "number" && orderedItems.length) {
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

  if (!matchedByFrame && targetShotId && orderedItems.length) {
    const idx = orderedItems.findIndex(it => it.stableShotId === targetShotId);
    if (idx >= 0) {
      shotNo = idx + 1;
      durationMs = orderedItems[idx].plannedDurationMs ?? durationMs;
      shotStartFrame = orderedItems[idx].timelineStartFrame ?? shotStartFrame;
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
    shotNo,
    stableShotId: finalShotId,
    title,
    dialogue,
    durationSec: Math.max(3, Math.min(10, Math.round(durationMs / 1000))),
    timelineSec,
    shotStartFrame,
    shotDurationFrames,
    targetImageUrl,
    styleReferenceImageUrl,
    filmStyleImageId,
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
  instruction: string;
}): Promise<SceneVisualPlanResult> {
  const target = await resolveTargetShot({ ...input, medium: "image" });
  const quote = estimateStoryboardImageCost();
  const sequenceClues = suggestBookPictureSequence(input.instruction);

  let userSummary = "";
  let rawPrompt = "";
  let picturePlanReason = "";
  let rawFrames: Array<{ label?: string; summary: string; imagePrompt: string }> = [];

  try {
    const messages: Message[] = [
      {
        role: "system",
        content: `你是影视美术与分镜导演助手。用户在「文生图 → 关键帧落时间线 → 相邻图之间连成视频」流程里对某一幕提出了想法。
请你先判断：用最少几张静态关键帧图能让观众看懂这一幕/这段视频情节？
- 单张静态画面能完整交代就给 1 张；
- 如果用户想做一段视频，或情节里有先后发生的动作、位置变化、视角切换或前后状态对比，请在 picturePlan 按剧情顺序列出每张可画的独立关键帧（通常 2-4 张，最多 6 张）；
- 用 picturePlanReason 一句中文说明为什么需要这几张图（例如“先交代起势状态，再交代转折动作，最后落在结果画面，共 3 张图，每两张之间可直接连成视频”）；
- 每张图给出：label（如“第 1 张 · 起势”）、summary（1-2句给用户看的人话画面描述）、imagePrompt（发给生图模型的精准视觉提示词，延续全片画风与 1:1 画幅，不新增与史实冲突的人物或血腥画面）。
${UNIVERSAL_SPATIAL_ANALYSIS_CONTRACT}
同时给出整体 userSummary（2句人话总结）和第一张的 imagePrompt。
仅返回 JSON：{"userSummary":"...","imagePrompt":"...","picturePlanReason":"...","picturePlan":[{"label":"...","summary":"...","imagePrompt":"..."}]}`,
      },
      {
        role: "user",
        content: `目标镜头：第 ${String(target.shotNo).padStart(2, "0")} 镜 · ${target.title}（时长约 ${target.durationSec} 秒）
用户需求：${input.instruction}
${sequenceClues && sequenceClues.descriptions.length > 1 ? `系统初步拆段线索（共 ${sequenceClues.descriptions.length} 段，${sequenceClues.reason}）：\n${sequenceClues.descriptions.map((d, i) => `${i + 1}. ${d}`).join("\n")}` : ""}
${target.contextText ? `\n${target.contextText}` : ""}`,
      },
    ];
    const vision302Base = (ENV.api302BaseUrl || "https://api.302.ai").replace(/\/+$/, "");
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
      imagePrompt?: string;
      picturePlanReason?: string;
      picturePlan?: Array<{
        label?: string;
        summary?: string;
        imagePrompt?: string;
      }>;
    }>(text);
    userSummary = parsed?.userSummary?.trim() || "";
    rawPrompt = parsed?.imagePrompt?.trim() || "";
    picturePlanReason = parsed?.picturePlanReason?.trim() || "";
    if (Array.isArray(parsed?.picturePlan)) {
      rawFrames = parsed.picturePlan
        .slice(0, 6)
        .map(f => ({
          label: f?.label?.trim() || undefined,
          summary: f?.summary?.trim() || "",
          imagePrompt: f?.imagePrompt?.trim() || f?.summary?.trim() || "",
        }))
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

  const slots = allocateKeyframeTimelineSlots({
    stableShotId: target.stableShotId,
    shotStartFrame: target.shotStartFrame,
    shotDurationFrames: target.shotDurationFrames,
    count: rawFrames.length,
  });

  const plannedFrames: PlannedKeyframe[] = slots.map((slot, i) => {
    const frame = rawFrames[i] ?? rawFrames[0];
    const basePrompt = frame.imagePrompt || rawPrompt || frame.summary;
    return {
      index: slot.index,
      clipId: slot.clipId,
      label: frame.label || `第 ${slot.index} 张`,
      summary: frame.summary || frame.imagePrompt,
      imagePrompt: target.contextText
        ? `${basePrompt}\n\n${target.contextText}`
        : basePrompt,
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
    styleLabel: target.styleLabel,
    userSummary,
    imagePrompt,
    contextSummary: target.contextText || "已绑定当前镜头台词与全片画风基准",
    picturePlanReason:
      picturePlanReason || `共规划 ${plannedFrames.length} 张关键帧。`,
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
}): Promise<SceneVideoPlanResult> {
  const target = await resolveTargetShot({ ...input, medium: "video" });
  const provider = getShotVideoProviderStatus("wan-2.7");
  const durationSec = Math.max(2, Math.min(10, Math.round(input.durationSec ?? target.durationSec)));
  const videoEstimate = estimateShotVideoCost({
    durationSec,
    motion: provider.motion,
    priceProfile: "wan-2.7",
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

  let userSummary = "";
  let rawPrompt = "";

  try {
    const hasEndFrame = Boolean(resolvedEndId && endDataUrl);
    const hasMiddleFrames = referenceFrames.length > 0;
    const middleHint = hasMiddleFrames
      ? `中间参考帧：${referenceFrames.map(r => `#${r.imageId}`).join("、")}（见中间附图，表示过渡中段需要经过的状态/视角）`
      : "";
    const userContentParts: MessageContent[] = [
      {
        type: "text",
        text: [
          `目标镜头：第 ${String(target.shotNo).padStart(2, "0")} 镜 · ${target.title}（${durationSec}秒）`,
          `首帧图片：#${input.selectedImageId}${startDataUrl ? "（见图1）" : ""}`,
          middleHint,
          hasEndFrame
            ? `尾帧图片：#${resolvedEndId}（见最后一张图）——请认真观察首帧${hasMiddleFrames ? "、中间参考帧" : ""}和尾帧的画面构图、人物站位/动作/表情与光线差异，推导出如何用 ${durationSec} 秒把首帧${hasMiddleFrames ? "经过中间参考" : ""}自然连贯地过渡、演进到尾帧，讲清楚这段情节！`
            : "尾帧：未指定（单首帧演进）——请认真观察首帧里的具体人物、道具、环境与情绪，结合本镜台词和前后镜衔接，设计具体的表演与运镜。",
          `用户原始需求：${input.instruction}`,
          input.visualSummary ? `已确认画面说明：${input.visualSummary}` : "",
          frameDescriptionsBlock ? `\n${frameDescriptionsBlock}` : "",
          spatialBlock ? `\n${spatialBlock}` : "",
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
        content: `你是影视动态分镜导演助手。你现在能直接看到用户选定的首帧（以及可选的尾帧）真实画面，并掌握本镜的重叠台词、在整片情绪曲线上的位置/趋势、创作意图与前后镜上下文。
请务必紧扣图里真实可见的人物、动作、道具与环境来写，严禁套用“烟尘自然动起来”之类与当前画面无关的空泛模板！
同时必须严格对齐整片情绪起伏与节奏（低谷/承重转折段放慢克制、留停顿与余震；蓄势/拉升段由静入动渐紧；高潮顶点推进有力、关键瞬间凝滞；收束段平稳放慢留余韵）。
如果提供了【本镜用户画面描述与分帧意图】，说明用户已经明确写出了这几张图分别想表达的画面与感受，请务必把这些分帧描述串联进动作演进与运镜方案中，不能忽略或篡改用户本意。
如果提供了【人-物空间关系与朝向】，必须严格遵守每个人物的正面朝向与目标物体空间关系；若首帧存在背对目标的朝向偏差，动作起势必须先自然转身或抬头面向目标，绝不允许背对目标做定向动作。
输出两份内容：
1. userSummary（给用户看的人话视频方案）：3-4句具体自然的中文，说清楚：① 从首帧的哪个具体画面/人物状态切入；② 中间 ${durationSec} 秒内人物怎么动、节奏快慢与停顿如何对齐本镜台词和情绪起伏（参考【时间轴情绪与节奏】）；③ ${hasEndFrame ? "最后如何自然衔接并落定到尾帧的画面状态" : "最后落在什么情绪与画面状态衔接下一镜"}。不要写机器参数。
2. videoPrompt（发给图生视频/首尾帧模型的工程提示词）：精确描述从首帧${hasEndFrame ? "到尾帧" : "出发"}的连续物理动作、速度与停顿节奏、人物五官与服装一致性、机位轨迹、光影细节，保持全片画风一致、动作稳健不畸变。
仅返回 JSON：{"userSummary":"...","videoPrompt":"..."}`,
      },
      {
        role: "user",
        content: userContentParts,
      },
    ];
    const vision302Base = (ENV.api302BaseUrl || "https://api.302.ai").replace(/\/+$/, "");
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
      maxTokens: 1024,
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
    }>(text);
    userSummary = parsed?.userSummary?.trim() || "";
    rawPrompt = parsed?.videoPrompt?.trim() || "";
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

  const videoPrompt = [rawPrompt, spatialBlock, frameDescriptionsBlock, target.timelineCtx.videoDirectorBlock]
    .filter(Boolean)
    .join("\n\n");

  return {
    shotNo: target.shotNo,
    stableShotId: target.stableShotId,
    title: target.title,
    durationSec,
    selectedImageId: input.selectedImageId,
    startImageUrl,
    endImageId: resolvedEndId,
    endImageUrl: resolvedEndUrl,
    ...(referenceFrames.length > 0 ? { referenceFrames } : {}),
    endFrameCandidates,
    userSummary,
    videoPrompt,
    contextSummary:
      [spatialBlock, frameDescriptionsBlock, target.contextText].filter(Boolean).join("\n\n") ||
      "已绑定当前镜头台词、首尾帧与前后镜上下文",
    videoQuote: {
      estimatedCny: videoEstimate.estimatedCny,
      durationSec,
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
  const orderedItems = [...(mat.timeline?.items ?? [])].sort((a, b) => {
    const sfDiff = (a.timelineStartFrame ?? 0) - (b.timelineStartFrame ?? 0);
    if (sfDiff !== 0) return sfDiff;
    return (b.visualLayer ?? 0) - (a.visualLayer ?? 0);
  });
  const rank = new Map<string, number>();
  orderedItems.forEach((it, idx) => rank.set(it.stableShotId, idx));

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
