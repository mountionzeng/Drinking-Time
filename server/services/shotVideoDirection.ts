import fs from "node:fs/promises";

import type {
  ShotContinuityRisk,
  ShotDirectorAnalysis,
  ShotDirectorReferenceFrame,
  ShotDirectorResult,
} from "../../shared/shotDirector";
import { parseStartEndVideoConfig } from "../../shared/startEndVideo";
import { SHOT_TRANSITION_LIBRARY } from "../../shared/shotTransitionLibrary";
import {
  normalizeShotIdentity,
  shotIdentityFromShot,
} from "../../shared/shotIdentity";
import {
  VIDEO_VISUAL_FIDELITY_CLAUSE_EN,
  VIDEO_VISUAL_FIDELITY_CLAUSE_ZH,
} from "../../shared/videoMotionPolicy";
import { getStoryById } from "../db";
import { getStoryImageAssets, materializeImageInput } from "./imageAssets";
import { getStoryMaterialState } from "./storyMaterials";
import {
  directVideoPrompt,
  type VideoPromptAnalysis,
  type VideoPromptDirectorResult,
  type VideoPromptShotContext,
} from "./videoPromptDirector";
import { compileVideoPromptEngineering } from "./videoPromptEngineering";
import { getShotVideoProviderStatus } from "./videoGen";
import { sanitizeVideoPrompt } from "./videoJobs";
import { storyVideoContext } from "./videoShotContext";
import { renderContextFromStory } from "../../shared/renderContextPack";
import { renderTransitionVideoFrame } from "./videoEndpointFrames";
import {
  transitionEndpointForShot,
  type TimelineTransitionEndpoint,
} from "./timelineEditAgent";

type ShotRecord = Record<string, unknown>;

function record(value: unknown): ShotRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as ShotRecord)
    : {};
}

function string(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function storyShotRecords(body: unknown): ShotRecord[] {
  const shots = record(body).shots;
  return Array.isArray(shots)
    ? shots.filter(
        (shot): shot is ShotRecord =>
          Boolean(shot) && typeof shot === "object" && !Array.isArray(shot)
      )
    : [];
}

function stableId(shot: ShotRecord, index: number): string {
  return shotIdentityFromShot(shot, index) ?? `legacy-sh${index + 1}`;
}

function contextValue(
  shot: VideoPromptShotContext | undefined,
  key: keyof VideoPromptShotContext
): string {
  const value = shot?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function hasFixedCamera(current?: VideoPromptShotContext): boolean {
  return [contextValue(current, "cameraMove"), contextValue(current, "cameraPath")].some(value =>
    /^(?:(?:全程|保持|继续)\s*)?(?:固定机位|固定镜头|机位固定|锁定机位|镜头不动|fixed camera|locked.off)/iu.test(value)
  );
}

function heuristicCameraRig(current?: VideoPromptShotContext): string {
  const movement = [
    contextValue(current, "cameraMove"),
    contextValue(current, "cameraPath"),
  ].join(" ");
  if (hasFixedCamera(current)) return "用锁定的机位保留既定构图，节拍由已有动作或停留承担。";
  if (/手持|handheld|肩扛|shoulder/i.test(movement)) {
    return "受控手持或轻型肩扛：只保留低频、低幅度的呼吸感位移，水平线基本稳定；人物动作起势后再轻微响应，并在结束画面前收稳。";
  }
  if (/跟|追|随|tracking|follow|orbit|环绕|侧移|横移/i.test(movement)) {
    return "三轴稳定器或短滑轨/摄影车：保持运动路径可重复，避免漂浮感；根据主体速度启动和减速。";
  }
  if (/摇|俯仰|pan|tilt/i.test(movement)) {
    return "三脚架配液压云台：机位不漂移，只执行受控的摇摄或俯仰，并在动作终点锁住构图。";
  }
  if (/升|降|crane|jib|boom/i.test(movement)) {
    return "小型摇臂或稳定升降支撑：沿单一垂直弧线运动，速度前缓、中稳、后缓，避免同时无理由推拉。";
  }
  if (/推|拉|dolly|slider|zoom/i.test(movement)) {
    return "短滑轨或小型摄影车：使用真实的前后位移产生视差，不用数码缩放冒充运镜，起止都做缓入缓出。";
  }
  return "锁定三脚架，以已有构图为准。等有明确的运镜需要再设计机位变化。";
}

function heuristicMotionTimeline(current?: VideoPromptShotContext): string {
  const start = contextValue(current, "videoStart") || "锁住首帧构图";
  const action =
    contextValue(current, "action") ||
    contextValue(current, "subjectPath") ||
    "保留已知的主体状态与画面关系";
  const end =
    contextValue(current, "videoEnd") ||
    "在当前画面和空间里收住";
  const camera = hasFixedCamera(current) ? "机位和构图保持" : "只执行已确认的运镜";
  return `起势 0-25%：${start}；中段 25-75%：${action}，${camera}；收束 75-100%：${end}。`;
}

function heuristicAnalysis(input: {
  current?: VideoPromptShotContext;
  previous?: VideoPromptShotContext;
  next?: VideoPromptShotContext;
}): ShotDirectorAnalysis {
  const current = input.current;
  const previous = input.previous;
  const next = input.next;
  const currentSubject = contextValue(current, "subject") || "当前主体";
  const currentAction = contextValue(current, "action");
  const currentLocation = contextValue(current, "location");
  const previousLocation = contextValue(previous, "location");
  const currentTimeLight = contextValue(current, "timeLight");
  const previousTimeLight = contextValue(previous, "timeLight");
  const risks: ShotContinuityRisk[] = [];
  if (
    contextValue(previous, "shotType") &&
    contextValue(previous, "shotType") === contextValue(current, "shotType") &&
    contextValue(previous, "cameraAngle") ===
      contextValue(current, "cameraAngle")
  ) {
    risks.push({
      kind: "jump-cut",
      detail: "前后景别和机位接近，若动作幅度也相近，直接切换容易形成跳切。",
    });
  }
  if (
    ((previousLocation && currentLocation && previousLocation !== currentLocation) ||
      (previousTimeLight && currentTimeLight && previousTimeLight !== currentTimeLight)) &&
    !contextValue(current, "transitionIn")
  ) {
    risks.push({
      kind: "space",
      detail:
        "相邻镜头的时间、光线或空间描述不同。核对观众能否从现有方位或声源理解这次变化。",
    });
  }
  if (!currentAction) {
    risks.push({
      kind: "action",
      detail: "当前镜头没有指定动作。可以用停留承担节拍，有依据再加入画内动作。",
    });
  }
  if (risks.length === 0) {
    risks.push({
      kind: "none",
      detail: "文字层面未发现明确连续性冲突，仍需以首尾帧复核。",
    });
  }

  const shotScale = [
    contextValue(previous, "shotType") || "前镜未标",
    contextValue(current, "shotType") || "本镜未标",
    contextValue(next, "shotType") || "后镜未标",
  ].join(" → ");
  const transitionStrategy =
    contextValue(current, "transitionIntent") ||
    contextValue(current, "transitionIn") ||
    contextValue(current, "transitionOut") ||
    (hasFixedCamera(current)
      ? `可先保留${SHOT_TRANSITION_LIBRARY.hold.name}。结合相邻画面再判断切点和观众需要看见的变化。`
      : "切法与切点待核对。先确定当前画面停在什么状态、下一画面要揭示什么。");

  return {
    visualSummary: `当前缺少可供视觉模型读取的首尾帧，先依据镜头表分析 ${currentSubject}。`,
    narrativeIntent:
      contextValue(current, "intent") || "让当前动作服务这一句台词的叙事节拍。",
    subjectPosition: "需要结合当前首帧确认主体在画面中的具体位置。",
    facingGazeDirection:
      contextValue(current, "subjectPath") ||
      "需要结合首帧确认朝向、视线与运动方向。",
    shotScaleChange: shotScale,
    lightColorMaterial:
      [
        contextValue(current, "timeLight"),
        contextValue(current, "lighting"),
        contextValue(current, "colorPalette"),
        contextValue(current, "materialTexture"),
      ]
        .filter(Boolean)
        .join("；") || "光线、色温、饱和度和材质尚待补充。",
    actionContinuity:
      [
        contextValue(previous, "videoEnd"),
        contextValue(current, "videoStart"),
        contextValue(current, "action"),
      ]
        .filter(Boolean)
        .join(" → ") || "尚未形成可接续的动作链。",
    continuity:
      [
        contextValue(previous, "transitionOut"),
        contextValue(current, "transitionIn"),
        contextValue(current, "transitionOut"),
      ]
        .filter(Boolean)
        .join("；") || "相邻镜头的进入和退出关系尚待明确。",
    transitionStrategy,
    subjectMotion:
      contextValue(current, "subjectPath") ||
      contextValue(current, "action") ||
      "Keep the visible subject and its position still.",
    cameraMotion:
      contextValue(current, "cameraPath") ||
      contextValue(current, "cameraMove") ||
      "Hold a stable frame until there is a specific reason to move.",
    cameraRig: heuristicCameraRig(current),
    motionTimeline: heuristicMotionTimeline(current),
    cameraSubjectCoordination: hasFixedCamera(current)
      ? "摄影机保持固定，已确认的人物动作和停留承担节拍。"
      : "人物动作承担叙事。摄影机按已确认的动作和机位变化响应。",
    preservationConstraints: VIDEO_VISUAL_FIDELITY_CLAUSE_ZH,
    risks,
    recommendedMotion: /快速|冲|跑|甩|剧烈|rapid|fast/i.test(
      [currentAction, contextValue(current, "cameraMove")].join(" ")
    )
      ? "high"
      : "low",
    confidence: 0.45,
  };
}

function mergeAnalysis(
  directed: VideoPromptAnalysis | null,
  fallback: ShotDirectorAnalysis
): ShotDirectorAnalysis {
  if (!directed) return fallback;
  const value = <K extends keyof ShotDirectorAnalysis>(key: K) =>
    directed[key] || fallback[key];
  return {
    visualSummary: value("visualSummary") as string,
    narrativeIntent: value("narrativeIntent") as string,
    subjectPosition: value("subjectPosition") as string,
    facingGazeDirection: value("facingGazeDirection") as string,
    shotScaleChange: value("shotScaleChange") as string,
    lightColorMaterial: value("lightColorMaterial") as string,
    actionContinuity: value("actionContinuity") as string,
    continuity: value("continuity") as string,
    transitionStrategy: value("transitionStrategy") as string,
    subjectMotion: value("subjectMotion") as string,
    cameraMotion: value("cameraMotion") as string,
    cameraRig: value("cameraRig") as string,
    motionTimeline: value("motionTimeline") as string,
    cameraSubjectCoordination: value("cameraSubjectCoordination") as string,
    preservationConstraints: value("preservationConstraints") as string,
    risks: directed.risks.length > 0 ? directed.risks : fallback.risks,
    recommendedMotion: directed.recommendedMotion,
    confidence: directed.confidence,
  };
}

async function endpointImageInput(
  endpoint: TimelineTransitionEndpoint | null,
  userId: number
): Promise<string | undefined> {
  if (!endpoint) return undefined;
  if (endpoint.mediaKind === "image") {
    return materializeImageInput(endpoint.imageUrl);
  }
  const frame = await renderTransitionVideoFrame({
    takeId: endpoint.videoTakeId,
    userId,
    rangeId: endpoint.rangeId,
    atSec: endpoint.atSec,
  });
  const bytes = await fs.readFile(frame.path);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

function previewFrame(
  endpoint: TimelineTransitionEndpoint | null,
  role: ShotDirectorReferenceFrame["role"]
): ShotDirectorReferenceFrame | null {
  if (!endpoint) return null;
  return {
    role,
    stableShotId: endpoint.stableShotId,
    shotNo: endpoint.shotNo,
    mediaKind: endpoint.mediaKind,
    imageUrl: endpoint.imageUrl,
    label:
      role === "previous-end"
        ? "前一镜尾帧"
        : role === "next-start"
          ? "后一镜首帧"
          : role === "current-end"
            ? "当前镜目标尾帧"
            : "当前镜首帧",
  };
}

export async function analyzeShotVideoDirection(
  input: {
    storyId: number;
    shotNo: number;
    stableShotId: string;
    draftPrompt: string;
    subtitle?: string;
  },
  userId: number
): Promise<ShotDirectorResult> {
  const [story, material, imageAssets] = await Promise.all([
    getStoryById(input.storyId, userId),
    getStoryMaterialState(input.storyId, userId),
    getStoryImageAssets(input.storyId, userId),
  ]);
  if (!story || !material) throw new Error("故事不存在或无权操作");

  const requestedId = normalizeShotIdentity(input.stableShotId);
  const records = storyShotRecords(story.body);
  const currentIndex = records.findIndex(
    (shot, index) => stableId(shot, index) === requestedId
  );
  if (currentIndex < 0) throw new Error("当前镜头不存在或稳定 ID 已变化");

  const currentId = stableId(records[currentIndex], currentIndex);
  const previousId =
    currentIndex > 0
      ? stableId(records[currentIndex - 1], currentIndex - 1)
      : null;
  const nextId =
    currentIndex + 1 < records.length
      ? stableId(records[currentIndex + 1], currentIndex + 1)
      : null;
  const byId = new Map(material.shots.map(shot => [shot.stableShotId, shot]));
  const itemById = new Map(
    material.timeline.items.map(item => [item.stableShotId, item])
  );
  const endpoint = (stableShotId: string | null, role: "start" | "end") => {
    if (!stableShotId) return null;
    const shot = byId.get(stableShotId);
    const item = itemById.get(stableShotId);
    return shot && item ? transitionEndpointForShot(shot, item, role) : null;
  };
  const previousEndpoint = endpoint(previousId, "end");
  const currentEndpoint = endpoint(currentId, "start");
  const nextEndpoint = endpoint(nextId, "start");
  const currentShot = records[currentIndex];
  const durationSec =
    typeof currentShot.durationMs === "number" &&
    Number.isFinite(currentShot.durationMs)
      ? currentShot.durationMs / 1_000
      : 5;
  const startEndConfig = parseStartEndVideoConfig(
    currentShot.generationParams,
    durationSec
  );
  const lockedFrameAsset = (imageId: number | undefined) => {
    if (imageId == null) return null;
    const asset = imageAssets.find(candidate => candidate.id === imageId);
    if (
      !asset ||
      asset.assignment !== "shot" ||
      asset.availability === "missing" ||
      (asset.shotIdentity && asset.shotIdentity !== currentId)
    ) {
      return null;
    }
    return asset;
  };
  const lockedStartFrame = lockedFrameAsset(startEndConfig?.firstFrameImageId);
  const lockedEndFrame = lockedFrameAsset(startEndConfig?.lastFrameImageId);
  const context = storyVideoContext(story.body, currentId, input.shotNo);
  // 渲染前现取全片位置（本镜/前后镜由 storyVideoContext 提供）。
  const { entry: renderEntry } = renderContextFromStory({
    body: story.body,
    stableShotId: currentId,
    shotNo: input.shotNo,
    medium: "video",
  });
  const fallbackAnalysis = heuristicAnalysis({
    current: context.currentShot,
    previous: context.previousShot,
    next: context.nextShot,
  });
  const fallbackPrompt = sanitizeVideoPrompt(input.draftPrompt);
  const fallbackEngineering = compileVideoPromptEngineering({
    fallbackPrompt,
    shotNo: input.shotNo,
    cueCode: context.cueCode,
    draftPrompt: input.draftPrompt,
    subtitle: input.subtitle,
    currentShot: context.currentShot,
    previousShot: context.previousShot,
    nextShot: context.nextShot,
  });
  const provider = getShotVideoProviderStatus();

  let directed: VideoPromptDirectorResult = {
    prompt: fallbackEngineering.finalPrompt,
    source: "deterministic-fallback" as const,
    model: provider.promptDirectorModel,
    analysis: null as VideoPromptAnalysis | null,
    materialProfile: null,
    engineering: fallbackEngineering,
    fallbackReason: "当前镜头没有可分析的首帧或已采用视频",
  };
  const [currentImageInput, endImageInput, previousImageInput, nextImageInput] =
    await Promise.all([
      lockedStartFrame
        ? materializeImageInput(lockedStartFrame.imageUrl).catch(
            () => undefined
          )
        : endpointImageInput(currentEndpoint, userId).catch(() => undefined),
      lockedEndFrame
        ? materializeImageInput(lockedEndFrame.imageUrl).catch(() => undefined)
        : Promise.resolve(undefined),
      endpointImageInput(previousEndpoint, userId).catch(() => undefined),
      endpointImageInput(nextEndpoint, userId).catch(() => undefined),
    ]);
  if (currentImageInput) {
    directed = await directVideoPrompt({
      imageInput: currentImageInput,
      endImageInput,
      previousImageInput,
      nextImageInput,
      fallbackPrompt,
      shotNo: input.shotNo,
      draftPrompt: input.draftPrompt,
      subtitle: input.subtitle,
      storyTitle: story.title,
      position: renderEntry.position,
      ...context,
    });
  }
  const analysis = mergeAnalysis(directed.analysis, fallbackAnalysis);
  const existingTransition = string(currentShot.transitionIntent);
  const transitionIn = string(currentShot.transitionIn);
  const transitionOut = string(currentShot.transitionOut);
  const lockedFramePreview = (
    role: "current-start" | "current-end",
    asset: typeof lockedStartFrame
  ): ShotDirectorReferenceFrame | null =>
    asset
      ? {
          role,
          stableShotId: currentId,
          shotNo: input.shotNo,
          mediaKind: "image",
          imageUrl: asset.imageUrl,
          label: role === "current-start" ? "当前镜首帧" : "当前镜目标尾帧",
        }
      : null;
  const referenceFrames = [
    previewFrame(previousEndpoint, "previous-end"),
    lockedFramePreview("current-start", lockedStartFrame) ??
      previewFrame(currentEndpoint, "current-start"),
    lockedFramePreview("current-end", lockedEndFrame),
    previewFrame(nextEndpoint, "next-start"),
  ].filter((frame): frame is ShotDirectorReferenceFrame => frame != null);

  return {
    source: directed.source,
    model: directed.model,
    prompt: directed.prompt,
    analysis,
    referenceFrames,
    fallbackReason: directed.fallbackReason,
    suggestedFields: {
      cameraMove:
        [analysis.cameraRig, analysis.cameraMotion]
          .filter(Boolean)
          .join("；") || string(currentShot.cameraMove),
      cameraPath: analysis.motionTimeline || string(currentShot.cameraPath),
      subjectPath:
        [analysis.subjectMotion, analysis.cameraSubjectCoordination]
          .filter(Boolean)
          .join("；") || string(currentShot.subjectPath),
      videoStart:
        string(currentShot.videoStart) ||
        `${string(currentShot.subject) || "主体"}保持当前构图，动作从静止状态开始。`,
      videoEnd:
        string(currentShot.videoEnd) ||
        `${string(currentShot.action) || "动作"}完成后停在可接下一镜的状态。`,
      ...(transitionIn ? { transitionIn } : {}),
      ...(transitionOut ? { transitionOut } : {}),
      ...(directed.analysis?.transitionStrategy || existingTransition
        ? { transitionIntent: analysis.transitionStrategy }
        : {}),
      videoPrompt: directed.prompt,
      negativePrompt: [
        string(currentShot.negativePrompt),
        directed.materialProfile?.prohibitedDrift
          ? `Material drift forbidden: ${directed.materialProfile.prohibitedDrift}.`
          : "",
        VIDEO_VISUAL_FIDELITY_CLAUSE_EN,
      ]
        .filter(Boolean)
        .join(" "),
    },
  };
}
