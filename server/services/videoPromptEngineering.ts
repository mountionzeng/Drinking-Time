import { createHash } from "node:crypto";
import { cleanScenePromptDraft } from "../../shared/shotSpatialMemory";
import { resolveStartEndFrameOrder } from "../../shared/startEndFrameConsistency";

import {
  VIDEO_VISUAL_FIDELITY_CLAUSE_EN,
  withVideoVisualFidelity,
} from "../../shared/videoMotionPolicy";
import {
  compileVideoMaterialLock,
  splitVideoMaterialLock,
} from "./videoMaterialProfile";

export const VIDEO_PROMPT_ENGINEERING_VERSION =
  "video-prompt-engineering/v3" as const;

const START_END_SPATIAL_MARKER = "同一3D实景与统一天空定位";

/**
 * Strip raw chat slot-reference chatter (e.g. "图1 图2 就这两个图片作为前后帧，")
 * and duplicate internal UI bracket headers ("【时间轴情绪与节奏】...") so the
 * video model receives clean camera/action direction instead of treating the
 * anchor frames as two pasted pictures.
 */
export function sanitizeStartEndUserPrompt(raw: string): string {
  const original = resolveStartEndFrameOrder({ prompt: raw, firstImageId: 1, lastImageId: 2 }).prompt.trim();
  if (!original) return "";
  const cleaned = original
    .replace(/【时间轴情绪与节奏】[\s\S]*?(?=\n{2,}|Art\s*V\d+:|$)/gi, " ")
    .replace(
      /(?:^|[\s，,。；;])(?:就|把|用|拿)?(?:图\s*1\s*(?:和|与|、|到|至|,|，|\s)*图\s*2\s*)?(?:就)?(?:这)?(?:两|2)(?:张|个)?(?:图片?|照片|画面)?\s*(?:作为|当成|当做|用作|做)(?:前后帧|首尾帧)[，,。；;：:\s]*/gu,
      " "
    )
    .replace(/^\s*图\s*1\s*(?:和|与|、|,|，|\s)+\s*图\s*2[，,。；;：:\s]*/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || original;
}

/**
 * Build a concise, trajectory-aware unified 3D scene & sky dome continuity lock
 * for start-end / multi-frame transitions to prevent two-sky splicing or
 * cross-dissolved background seams.
 */
export function compileStartEndSpatialDirective(input: {
  motionText: string;
  hasEndFrame: boolean;
  isMultiRef?: boolean;
}): string {
  if (!input.hasEndFrame && !input.isMultiRef) return "";
  const isPullBack =
    /拉远|往后拉|向后拉|后拉|拉轨|后撤|拉镜|dolly\s*out|pull\s*back|zoom\s*out/i.test(
      input.motionText
    );
  const isPushIn =
    !isPullBack &&
    /推近|往前推|向前推|推镜|推轨|dolly\s*in|push\s*in/i.test(input.motionText);
  const motionClause = isPullBack
    ? "摄影机沿连续3D物理路径平稳快速后撤拉远，产生真实透视视差，由首帧局部自然展开到尾帧更广阔的同一片天空与地形"
    : isPushIn
      ? "摄影机沿连续3D物理路径推进，产生真实透视视差，在尾帧中始终位于同一片天空与建筑空间内"
      : "摄影机与主体在同一个刚性3D空间内连续运动并产生真实视差，首帧与尾帧只是同一场景的连续位置变化";
  return `${START_END_SPATIAL_MARKER}：首尾帧处于同一连续真实3D空间，共享同一穹顶天空、云层走向与亮度渐变、地平线高度、主光方向及地形建筑结构。${motionClause}。严禁两片天空拼接、云层错位溶图、背景贴图滑动接缝、色温骤变或中途硬切。`;
}

/**
 * Clean an editor-approved prompt for start-end / multi-frame video submission
 * and append the unified 3D scene & sky lock once (idempotent).
 */
export function adaptStartEndApprovedPrompt(
  rawPrompt: string,
  options: { hasEndFrame: boolean; isMultiRef?: boolean }
): string {
  const cleaned = options.hasEndFrame || options.isMultiRef
    ? sanitizeStartEndUserPrompt(rawPrompt)
    : rawPrompt.trim();
  if (
    (!options.hasEndFrame && !options.isMultiRef) ||
    cleaned.includes(START_END_SPATIAL_MARKER)
  ) {
    return cleaned;
  }
  const spatial = compileStartEndSpatialDirective({
    motionText: cleaned,
    hasEndFrame: options.hasEndFrame,
    isMultiRef: options.isMultiRef,
  });
  return [cleaned, spatial].filter(Boolean).join("\n");
}

/** Single-image or start-end Vidu has a 2000-character limit. Omit repeated
 * director scaffolding, keep user requirements and visual constraints intact;
 * adapter rejects overflow. */
export function compileViduSinglePrompt(
  engineering: VideoPromptEngineering,
  options?: { hasEndFrame?: boolean }
): string {
  const hasEndFrame = Boolean(options?.hasEndFrame);
  const userReq = hasEndFrame
    ? sanitizeStartEndUserPrompt(engineering.userRequirement)
    : engineering.userRequirement;
  const hardConstraints = hasEndFrame
    ? sanitizeStartEndUserPrompt(engineering.editorHardConstraints)
    : engineering.editorHardConstraints;
  const spatialLock = hasEndFrame
    ? compileStartEndSpatialDirective({
        motionText: `${userReq} ${hardConstraints} ${engineering.cameraPlan}`,
        hasEndFrame: true,
      })
    : "";
  const prompt = [
    engineering.materialLock,
    `用户要求：${userReq}`,
    spatialLock,
    `画面与动作：${hardConstraints}`,
    `运镜：${engineering.cameraPlan}`,
    `保持：${engineering.preservationPlan}`,
    `视觉：${engineering.visualContinuity}`,
    `避免：${engineering.negativeConstraints}`,
  ]
    .filter(Boolean)
    .join("\n");
  const pacing = engineering.emotionPacing
    ? `作品节拍，仅调节本段动作与停留，不生成声音或跨镜剪切：${engineering.emotionPacing}`
    : "";
  return pacing && prompt.length + pacing.length + 1 <= 2000 ? `${prompt}\n${pacing}` : prompt;
}

const SILENT_SOUND_PLACEHOLDER = "不生成可视化声音元素；仅按画面动作的因果节拍控制速度";

/**
 * Strip internal asset metadata (audiobook/music links, dialogue timing headers)
 * and silent-model placeholders from shot sound cues so Kling 4.5 only receives
 * clean physical Foley & ambient audio direction.
 */
export function sanitizeKlingFoleyCue(raw: string): string {
  if (!raw) return "";
  const cleanedLines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(
      line =>
        Boolean(line) &&
        line !== SILENT_SOUND_PLACEHOLDER &&
        !/^(?:有声书|音乐|配乐|配音|旁白|台词)[：:｜|]/.test(line)
    )
    .join(" ");
  return cleanedLines
    .replaceAll(SILENT_SOUND_PLACEHOLDER, "")
    .replace(/(?:^|\s)(?:有声书|音乐|配乐|配音|旁白|台词)[：:｜|].*$/u, "")
    .replace(/\/api\/story-audio-asset\/\S+/gi, "")
    .replace(/^(?:声音|声音桥|音效)[：:\s]+/u, "")
    .replace(/^(?:声音|声音桥|音效)[：:\s]+/u, "")
    .replace(/；\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildKlingNativeAudioLine(soundRhythm: string): string {
  const foleyCue = sanitizeKlingFoleyCue(soundRhythm);
  return `Native Audio (diegetic ambient & Foley only): ${
    foleyCue ||
    "Subtle realistic environmental ambience and physical action Foley matching visible on-screen motion."
  } Strictly NO human speech, NO voiceover, NO narration, NO background music.`;
}

function buildKlingMediumLock(text: string): string {
  return /手绘|墨线|水彩|插画|纸面|排线|ink|illustration|watercolor|paper/i.test(text)
    ? "Medium lock: Keep the exact 2D hand-drawn illustration look, ink contours, hatching, color blocks, and paper grain on every frame; do NOT drift into photorealism, 3D CGI, or live-action textures."
    : "";
}

function buildKlingTimingLine(options: {
  durationSec?: number;
  hasEndFrame?: boolean;
}): string {
  if (!options.durationSec) return "";
  return `Total duration: ${options.durationSec}s (${
    options.hasEndFrame
      ? "start-to-end anchor frames; interpolate smoothly across the shared space"
      : "single starting anchor frame; stay within this shot's scene and framing"
  }).`;
}

function buildKlingStageAxisGuard(hasEndFrame?: boolean): string {
  return hasEndFrame
    ? "3D stage & 180° axis lock: Maintain one rigid 3D architectural geometry and strict inside/outside separation throughout the transition; NEVER flip walls inside out, invert opposing groups across sides, or morph through solid masonry."
    : "3D stage lock: Maintain rigid 3D architectural geometry, real wall thickness, and strict inside/outside separation with zero geometry warping.";
}

function extractSpatialGuardFromPacing(emotionPacing?: string): string {
  if (!emotionPacing?.trim()) return "";
  return emotionPacing
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => Boolean(line) && /空间关系|人-物|朝向|高差/.test(line))
    .join("\n");
}

/**
 * Compile VideoPromptEngineering specifically for Kling 4.5 Preview:
 * - Keeps full director scaffolding (up to 19k chars, well inside 20k budget).
 * - Reinforces 2D/hand-drawn medium preservation when materialLock specifies it.
 * - Converts silent sound cues into diegetic ambient & Foley-only Native Audio
 *   while strictly forbidding speech, voiceover, narration, and background music.
 */
export function compileKling45Prompt(
  engineering: VideoPromptEngineering,
  options: { durationSec?: number; hasEndFrame?: boolean } = {}
): string {
  const nativeAudioLine = buildKlingNativeAudioLine(engineering.soundRhythm);
  const mediumLock = buildKlingMediumLock(
    `${engineering.materialLock} ${engineering.visualContinuity}`
  );
  const timingLine = buildKlingTimingLine(options);
  const pacingLine = engineering.emotionPacing
    ? `Silent pacing cue (adjust motion timing only; do not speak or cut): ${engineering.emotionPacing}`
    : "";

  const compiled = withVideoVisualFidelity(
    [
      engineering.materialLock,
      mediumLock,
      buildKlingStageAxisGuard(options.hasEndFrame),
      timingLine,
      `Latest user video requirement: ${engineering.userRequirement}`,
      `Editor hard constraints: ${engineering.editorHardConstraints}`,
      `Preservation: ${engineering.preservationPlan}`,
      `Visual continuity: ${engineering.visualContinuity}`,
      `Causal three-beat motion: ${engineering.threeBeatMotion}`,
      `Camera plan: ${engineering.cameraPlan}`,
      `Clip ending: ${engineering.clipEnding}`,
      nativeAudioLine,
      pacingLine,
      `Negative constraints: ${engineering.negativeConstraints}`,
    ]
      .filter(Boolean)
      .join("\n")
  );
  return compiled.length <= 19_000 ? compiled : clipAtBoundary(compiled, 19_000);
}

/**
 * Adapt an editor-approved prompt (e.g. from ShotVideoComposer / shotVideoSequence
 * where `directorPromptApproved: true`) for Kling 4.5 Preview without losing
 * medium lock, spatial blocking, timing anchors, or Foley-only Native Audio guards.
 */
export function adaptApprovedPromptForKling45(
  approvedPrompt: string,
  engineering: VideoPromptEngineering,
  options: { durationSec?: number; hasEndFrame?: boolean; artBrief?: string } = {}
): string {
  const core = options.hasEndFrame
    ? sanitizeStartEndUserPrompt(approvedPrompt)
    : approvedPrompt.trim();
  const materialLock =
    engineering.materialLock && !core.includes(engineering.materialLock.slice(0, 24))
      ? engineering.materialLock
      : "";
  const mediumLock = buildKlingMediumLock(
    `${engineering.materialLock} ${engineering.visualContinuity} ${options.artBrief ?? ""} ${core}`
  );
  const timingLine =
    options.durationSec && !core.includes(`Total duration: ${options.durationSec}s`)
      ? buildKlingTimingLine(options)
      : "";
  const spatialGuardRaw = extractSpatialGuardFromPacing(engineering.emotionPacing);
  const spatialGuard =
    spatialGuardRaw && !/人-物空间关系|空间关系/.test(core)
      ? spatialGuardRaw
      : "";
  const unifiedSkyGuard =
    options.hasEndFrame && !core.includes(START_END_SPATIAL_MARKER)
      ? compileStartEndSpatialDirective({
          motionText: core,
          hasEndFrame: true,
        })
      : "";
  const nativeAudioLine = !/Strictly NO human speech/i.test(core)
    ? buildKlingNativeAudioLine(engineering.soundRhythm)
    : "";

  const stageAxisGuard = !core.includes("3D stage")
    ? buildKlingStageAxisGuard(options.hasEndFrame)
    : "";
  const compiled = withVideoVisualFidelity(
    [
      materialLock,
      mediumLock && !core.includes("Medium lock:") ? mediumLock : "",
      stageAxisGuard,
      unifiedSkyGuard,
      timingLine,
      core,
      spatialGuard,
      nativeAudioLine,
    ]
      .filter(Boolean)
      .join("\n")
  );
  return compiled.length <= 19_000 ? compiled : clipAtBoundary(compiled, 19_000);
}

export type VideoPromptEngineeringShot = Partial<{
  shotType: string;
  cameraAngle: string;
  cameraHeight: string;
  lens: string;
  intent: string;
  emotionPacing: string;
  subject: string;
  action: string;
  performance: string;
  environmentMotion: string;
  cameraMove: string;
  cameraPath: string;
  subjectPath: string;
  videoStart: string;
  videoEnd: string;
  dialogue: string;
  transitionIn: string;
  transitionOut: string;
  transitionIntent: string;
  videoPrompt: string;
  negativePrompt: string;
  materialTexture: string;
  mood: string;
  timeLight: string;
  lighting: string;
  colorPalette: string;
  sound: string;
  soundBridge: string;
}>;

export type VideoPromptEngineering = {
  version: typeof VIDEO_PROMPT_ENGINEERING_VERSION;
  cueCode: string;
  userRequirement: string;
  narrativeBeat: string;
  emotionPacing?: string;
  editorHardConstraints: string;
  continuityIn: string;
  threeBeatMotion: string;
  cameraPlan: string;
  framing?: string;
  continuityOut: string;
  clipEnding: string;
  preservationPlan: string;
  materialLock: string;
  visualContinuity: string;
  soundRhythm: string;
  negativeConstraints: string;
  deterministicPrompt: string;
  finalPrompt: string;
  source: "deterministic" | "vision-directed" | "editor-approved";
  fingerprint: string;
};

export type VideoPromptEngineeringInput = {
  shotNo: number;
  cueCode?: string;
  draftPrompt: string;
  fallbackPrompt: string;
  subtitle?: string;
  previousReferenceNote?: string;
  nextReferenceNote?: string;
  currentShot?: VideoPromptEngineeringShot;
  previousShot?: VideoPromptEngineeringShot;
  nextShot?: VideoPromptEngineeringShot;
};

function clean(value: unknown, max = 600): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, max);
}

function cleanDraft(value: unknown, max = 1_200): string {
  if (typeof value !== "string") return "";
  return value
    .split(/\r?\n/)
    .filter(
      line =>
        !/^\s*(?:连续性参考|前一镜参考图|后一镜参考图)[：:]/.test(line)
    )
    .join(" ")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function values(...items: unknown[]): string[] {
  return items.map(item => clean(item)).filter(Boolean);
}

function join(items: unknown[], fallback: string): string {
  const resolved = values(...items);
  return resolved.length > 0 ? resolved.join("；") : fallback;
}

function first(items: unknown[], fallback: string): string {
  for (const item of items) {
    const resolved = cleanDraft(item);
    if (resolved) return resolved;
  }
  return fallback;
}

function cameraRig(cameraText: string): string {
  if (/手持|肩扛|handheld|shoulder/i.test(cameraText)) {
    return "受控手持或轻型肩扛，保持低频低幅度的身体响应，结尾前主动收稳";
  }
  if (/跟|追|侧移|横移|环绕|tracking|follow|orbit/i.test(cameraText)) {
    return "三轴稳定器或短滑轨，沿主体或道具的明确路径运动并产生真实视差";
  }
  if (/摇|俯仰|pan|tilt/i.test(cameraText)) {
    return "三脚架配液压云台，只执行受控摇摄或俯仰，不漂移机位";
  }
  if (/升|降|crane|jib|boom/i.test(cameraText)) {
    return "小型摇臂或稳定升降支撑，沿单一垂直弧线缓入缓出";
  }
  if (/推|拉|后撤|dolly|slider|zoom/i.test(cameraText)) {
    return "短滑轨或小型摄影车，以真实位移完成推进或后撤，不用数码缩放冒充运镜";
  }
  return "锁定三脚架，保留既定构图与机位";
}

function fingerprint(finalPrompt: string): string {
  return createHash("sha256").update(finalPrompt).digest("hex").slice(0, 24);
}

function clipOnlyLines(value?: string) {
  return value?.split("\n").filter(line =>
    !/切镜|切换|硬切|切到|切回|就切|再切|跨镜|下一镜|上一镜|\b(?:cut|transition)\b/iu.test(line)
  ).join(" ");
}

function labeled(label: string, value: unknown): string {
  const resolved = clean(value);
  return resolved ? `${label}：${resolved}` : "";
}

function clipAtBoundary(value: string, max: number): string {
  const normalized = clean(value, Math.max(max * 2, 600));
  if (normalized.length <= max) return normalized;
  const head = normalized.slice(0, max);
  const punctuationBoundary = Math.max(
    head.lastIndexOf("；"),
    head.lastIndexOf(";"),
    head.lastIndexOf("，"),
    head.lastIndexOf(","),
    head.lastIndexOf(".")
  );
  const boundary =
    punctuationBoundary >= Math.floor(max * 0.62)
      ? punctuationBoundary
      : head.lastIndexOf(" ");
  return (boundary >= Math.floor(max * 0.62) ? head.slice(0, boundary) : head)
    .trim()
    .replace(/[,;:\s.]+$/g, "");
}

export function compileVideoPromptEngineering(
  input: VideoPromptEngineeringInput
): VideoPromptEngineering {
  const current = input.currentShot ?? {};
  const previous = input.previousShot ?? {};
  const next = input.nextShot ?? {};
  const fallbackDirection = first(
    [input.draftPrompt, input.fallbackPrompt],
    "保持锁定画面与已经确认的主体、道具和空间状态"
  );
  const userRequirement = clean(current.videoPrompt, 1_200) || fallbackDirection;
  const framing = join([
    labeled("景别", current.shotType),
    labeled("机位角度", current.cameraAngle),
    labeled("机位高度", current.cameraHeight),
    labeled("镜头", current.lens),
  ], "");
  const editorIntent = join(
    [
      labeled("用户视频要求（最高优先级）", current.videoPrompt),
      labeled("画面动作", current.action),
      labeled("表演", current.performance),
      labeled("环境变化", current.environmentMotion),
      labeled("主体运动路径", current.subjectPath),
      framing,
      labeled("运镜", current.cameraMove),
      labeled("摄影机路径", current.cameraPath),
      labeled("开始画面", current.videoStart),
      labeled("结束画面", current.videoEnd),
    ],
    fallbackDirection
  );
  const emotionPacing = clean(current.emotionPacing, 240);
  const clipPacing = clean(clipOnlyLines(current.emotionPacing), 240);
  const clipBeat = join(
    [cleanScenePromptDraft(current.intent), input.subtitle, current.dialogue],
    "让这一镜的动作服务当前叙事节拍，不把台词直接画进画面"
  );
  const narrativeBeat = join(
    [clipBeat,
      labeled("作品情绪走势", emotionPacing),
      labeled("两条视频之间的剪辑意图，仅作当前片段收束参考", current.transitionIntent),
    ],
    clipBeat
  );
  const continuityIn = join(
    [
      previous.videoEnd,
      previous.transitionOut,
      current.transitionIn,
      input.previousReferenceNote,
    ],
    "从锁定首帧的构图、视线和动作状态开始，不凭空改变空间关系"
  );
  const continuityOut = join(
    [
      current.videoEnd,
      current.transitionOut,
      next.transitionIn,
      next.videoStart,
      next.intent,
      input.nextReferenceNote,
    ],
    "动作与摄影机共同减速，在可直接剪入下一镜的构图和动势上停住"
  );
  const startState = clean(current.videoStart) || "锁住首帧构图";
  const clipEnding = clean(current.videoEnd) || "在当前画面内收住，保持已确认的动作和空间关系";
  const hasSubjectAction = Boolean(values(current.action, current.performance, current.subjectPath).length);
  const action = join(
    [current.action, current.performance, current.subjectPath],
    userRequirement
  );
  const response = clean(current.environmentMotion)
    ? `主体发生接触或完成发力后，环境才回应：${clean(current.environmentMotion)}`
    : "环境和道具保持已确认的状态";
  const openingBeat = hasSubjectAction
    ? `${startState}；有动作需要起势时按原有视线、呼吸和重心顺序展开`
    : startState;
  const threeBeatMotion = [
    `起势 0-25%：${openingBeat}`,
    `发展 25-75%：${action}；${response}`,
    `收束 75-100%：${clipEnding}`,
  ].join("；");
  const explicitCamera = join(
    [
      current.shotType,
      current.cameraAngle,
      current.cameraHeight,
      current.lens,
      current.cameraMove,
      current.cameraPath,
    ],
    ""
  );
  const rig = cameraRig(explicitCamera);
  const cameraPlan = explicitCamera
    ? `${rig}；执行：${explicitCamera}；只执行本镜已指定的机位或路径变化`
    : rig;
  const preservationPlan =
    "沿用当前片段实际源帧的人物、动物、道具、场景和特效。只变已有元素的动作、姿态、位置或状态，保持身份、数量、空间结构、材质和画风。";
  const materialLock = compileVideoMaterialLock({
    materialTexture: clean(current.materialTexture),
  });
  const visualContinuity = join(
    [
      labeled("情绪", clipOnlyLines(current.mood)),
      labeled("时间与基础光线", current.timeLight),
      labeled("灯光", current.lighting),
      labeled("色彩", current.colorPalette),
      labeled("材质", current.materialTexture),
    ],
    "以首帧和尾帧为视觉事实，逐帧保持明暗、色温、饱和度、材质和笔触连续"
  );
  const soundRhythm = join(
    [
      labeled("声音", current.sound),
      labeled("声音桥", current.soundBridge),
    ],
    "不生成可视化声音元素；仅按画面动作的因果节拍控制速度"
  );
  const negativeConstraints = join(
    [current.negativePrompt],
    "不新增、删除、复制或替换人物和物体；不生成字幕、可读文字、UI、水印；不做无因果的漂移、缩放或肢体变形"
  );
  const cueCode = clean(input.cueCode) || `SH${String(input.shotNo).padStart(2, "0")}`;
  const selectedReferences = values(input.previousReferenceNote, input.nextReferenceNote);
  const deterministicPrompt = withVideoVisualFidelity(
    [
      materialLock,
      `Latest user video requirement: ${userRequirement}`,
      `Editor hard constraints: ${editorIntent}`,
      `Preservation: ${preservationPlan}`,
      `Visual continuity: ${visualContinuity}`,
      `Causal three-beat motion: ${threeBeatMotion}`,
      `Camera plan: ${cameraPlan}`,
      `Clip opening: ${startState}`,
      `Clip ending: ${clipEnding}`,
      ...(selectedReferences.length ? [
        "User-selected continuity references are boundary guidance only. Keep this clip in its own source scene.",
        ...selectedReferences,
      ] : []),
      `Sound/pacing cue only; do not visualize sound: ${soundRhythm}`,
      `Negative constraints: ${negativeConstraints}`,
      `Shot ${cueCode}. Narrative beat: ${join([clipBeat, clipPacing], clipBeat)}`,
    ].join("\n")
  );
  return {
    version: VIDEO_PROMPT_ENGINEERING_VERSION,
    cueCode,
    userRequirement,
    narrativeBeat,
    ...(clipPacing ? { emotionPacing: clipPacing } : {}),
    editorHardConstraints: editorIntent,
    continuityIn,
    threeBeatMotion,
    cameraPlan,
    ...(framing ? { framing } : {}),
    continuityOut,
    clipEnding,
    preservationPlan,
    materialLock,
    visualContinuity,
    soundRhythm,
    negativeConstraints,
    deterministicPrompt,
    finalPrompt: deterministicPrompt,
    source: "deterministic",
    fingerprint: fingerprint(deterministicPrompt),
  };
}

export function finalizeVideoPromptEngineering(
  engineering: VideoPromptEngineering,
  directedPrompt: string,
  source: VideoPromptEngineering["source"]
): VideoPromptEngineering {
  const prioritized = splitVideoMaterialLock(directedPrompt);
  const authored = clean(prioritized.remainder, 2_400);
  const materialLock =
    clean(prioritized.materialLock, 600) || engineering.materialLock;
  const finalPrompt =
    source === "editor-approved"
      ? withVideoVisualFidelity(
          [materialLock, authored || engineering.deterministicPrompt]
            .filter(Boolean)
            .join("\n")
        )
      : authored
        ? withVideoVisualFidelity(
            [
              materialLock,
              `Latest user video requirement: ${engineering.userRequirement}`,
              authored,
              `Editor hard constraints that must remain: ${engineering.editorHardConstraints}`,
              `Clip ending: ${engineering.clipEnding}`,
            ].join("\n")
          )
        : engineering.deterministicPrompt;
  return {
    ...engineering,
    materialLock,
    finalPrompt,
    source,
    fingerprint: fingerprint(finalPrompt),
  };
}

export function compileMjVideoProviderPrompt(
  engineering: VideoPromptEngineering,
  maxLength = 500
): string {
  const prioritized = splitVideoMaterialLock(engineering.finalPrompt);
  const motion = prioritized.remainder
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(
      line =>
        Boolean(line) &&
        line !== VIDEO_VISUAL_FIDELITY_CLAUSE_EN &&
        !/^Latest user video requirement:/i.test(line) &&
        !/^Editor hard constraints/i.test(line) &&
        !/^Clip ending:/i.test(line)
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const material = clipAtBoundary(
    prioritized.materialLock || engineering.materialLock,
    165
  );
  const requirement = clipAtBoundary(engineering.userRequirement, 125);
  const framing = engineering.source === "editor-approved"
    ? ""
    : clipAtBoundary(engineering.framing ?? "", 80);
  const framingLine = framing ? `FRAMING: ${framing}` : "";
  const directedMotion = clipAtBoundary(motion, 160 - (framingLine ? framingLine.length + 1 : 0));
  const parts = [
    material,
    requirement ? `USER REQUIREMENT: ${requirement}` : "",
    framingLine,
    directedMotion ? `MOTION: ${directedMotion}` : "",
  ].filter(Boolean);
  let prompt = parts.join("\n");
  const exit = clipAtBoundary(engineering.clipEnding, 72);
  if (exit && prompt.length + exit.length + 7 <= maxLength) {
    prompt += `\nEXIT: ${exit}`;
  }
  return clipAtBoundary(prompt, maxLength);
}
