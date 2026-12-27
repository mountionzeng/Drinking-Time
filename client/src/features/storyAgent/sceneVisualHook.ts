import { explicitReferenceShotNumber } from "@shared/chatFrameReference";
import type { ShotVideoCameraPlan } from "@shared/shotVideoCameraPlan";
import { isWholeFilmDialogueRewriteRequest } from "./dialogueHookPipeline";
import { parseShotSpeedIntent } from "./shotSpeedChat";

export type SceneHookStepId =
  | "plan_image"
  | "render_image"
  | "plan_video"
  | "render_video";

export type SceneHookStepStatus =
  | "pending"
  | "in_progress"
  | "awaiting_confirm"
  | "done"
  | "error";

export type SceneHookStep = {
  id: SceneHookStepId;
  title: string;
  status: SceneHookStepStatus;
  detail?: string;
};

export type SceneImageCandidate = {
  imageId: number;
  imageUrl: string;
  index: number;
  isNew?: boolean;
};

export type PlannedKeyframeSlot = {
  index: number;
  clipId: string;
  label: string;
  summary: string;
  imagePrompt: string;
  cameraAngleRationale?: string;
  timelineFrame: number;
  atSec: number;
  imageId?: number | null;
  imageUrl?: string | null;
};

export type TimelineImageClipSnapshot = {
  clipId: string;
  ownerStableShotId: string;
  imageId: number;
  imageUrl: string;
  label: string;
  timelineFrame: number;
  atSec: number;
  visualLayer: number;
};

export type SyncedKeyframeItem = PlannedKeyframeSlot & {
  /** True when this keyframe currently exists as a real imageClip on the editing timeline. */
  onTimeline: boolean;
  visualLayer?: number;
};

export type KeyframeGapItem = {
  id: string;
  left: SyncedKeyframeItem;
  right: SyncedKeyframeItem;
  intervalSec: number;
  requestedDurationSec: number;
  canBridge: boolean;
};

export type SceneVisualHookState = {
  id: string;
  instruction: string;
  shotNo?: number;
  stableShotId?: string;
  title?: string;
  durationSec?: number;
  timelineSec?: number | null;
  shotStartFrame?: number;
  shotDurationFrames?: number;
  anchorTimelineFrame?: number | null;
  targetImageUrl?: string | null;
  styleReferenceImageUrl?: string | null;
  filmStyleImageId?: number | null;
  spatialAnchorImageId?: number | null;
  spatialAnchorSource?: "user" | "auto-widest" | "none";
  spatialAnchorLabel?: string;
  worldStageMap?: string;
  baseCandidateImageId?: number | null;
  pinnedReferenceImageIds?: number[];
  styleLabel?: string;
  steps: SceneHookStep[];
  /** Human-readable visual plan shown to the user (separate from model prompt). */
  imageUserSummary?: string;
  /** Why this beat needs N keyframe images. */
  picturePlanReason?: string;
  /** Multi-keyframe plan synced 1:1 with timeline imageClips. */
  plannedFrames?: PlannedKeyframeSlot[];
  /** Currently focused keyframe clipId (either clicked in chat or clicked on the timeline). */
  activeKeyframeClipId?: string | null;
  /** Underlying engineering prompt sent to the image model (folded by default). */
  imagePrompt?: string;
  /** Clean user-authored per-frame descriptions (1–4 frames) preserved for reopening & retry. */
  savedFramePrompts?: string[];
  imageQuote?: { estimatedCny: number; candidateCount: number };
  candidates: SceneImageCandidate[];
  selectedImageId?: number;
  startImageUrl?: string | null;
  endImageId?: number | null;
  endImageUrl?: string | null;
  middleReferenceFrames?: Array<{ imageId: number; imageUrl: string }>;
  endFrameCandidates?: Array<{ imageId: number; imageUrl: string; label: string }>;
  /** Human-readable video plan shown to the user (separate from model prompt). */
  videoUserSummary?: string;
  /** Underlying engineering prompt sent to the video model (folded by default). */
  videoPrompt?: string;
  /** Shared-space AI camera plan covering every selected keyframe across 1–4 segments. */
  videoCameraPlan?: ShotVideoCameraPlan;
  videoQuote?: { estimatedCny: number; durationSec: number };
  videoTakeId?: number;
  videoUrl?: string | null;
  videoAdopted?: boolean;
  v2StableShotId?: string | null;
  error?: string;
};

/**
 * Recognizes natural user requests asking to see / visualize / remake a scene
 * (e.g., "这一幕我希望看到双方打仗的情景", "这一帧画成城墙交火", "第5镜我想看到...").
 */
export function isSceneVisualRequest(
  raw: string,
  hasPausedFrame: boolean
): boolean {
  const text = raw.trim();
  if (!text) return false;
  if (isWholeFilmDialogueRewriteRequest(text)) return false;
  if (parseShotSpeedIntent(text)) return false;
  // Don't hijack pure audio/music/subtitle edits
  if (/配乐|背景音|音乐|旁白|配音|字幕/.test(text) && !/画面|情景|场景|看到|画成|重画/.test(text)) {
    return false;
  }
  const hasVisualIntent =
    /希望看到|想看到|我想看|画成|重画|重新画|补(?:一个|个)?画面|(?:先|重新|再)?出(?:一|几|\d+)?张.{0,8}图|重新出图|出一张|(?:先|重新|再)?(?:画|出|生成).{0,12}放[在到进].{0,10}(?:第\s*[\d一二两三四五六七八九十]+\s*(?:个)?镜|镜头|开头|片头)|(?:再|新|多)?(?:加|添|插|插入|新增|补)(?:一|个|一个|段|一段)?(?:镜头|画面|场景|分镜)|换成.*(?:画面|情景|场景)|的情景|的画面|这一幕.*(?:看到|画|拍|表现|呈现)/.test(
      text
    );
  if (hasVisualIntent) return true;
  if (
    hasPausedFrame &&
    /这一幕|这一帧|这里|这个地方|这地方|这个位置|当前画面/.test(text) &&
    text.length >= 6
  ) {
    return !/放大|缩小|裁剪|变快|变慢|删除|撤销/.test(text);
  }
  return false;
}

/**
 * Extracts deduplicated positive image IDs embedded via inline composer chips
 * such as `[[ref:image%3A2748]]` or `[[ref:image:2748]]`.
 */
export function extractInlineImageRefIds(raw: string): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const match of raw.matchAll(/\[\[ref:image(?:%3A|:)(\d+)\]\]/gi)) {
    const id = Number(match[1]);
    if (Number.isSafeInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * Removes inline `[[ref:image...]]` chip tokens and auto-appended timeline chip captions
 * so user intent classification runs on the clean natural language instruction.
 */
export function stripInlineImageRefTokens(raw: string): string {
  const cleaned = raw
    .replace(/\[\[ref:image(?:%3A|:)\d+\]\]/gi, " ")
    .replace(/(?:^|\s)\d{1,2}\s*·\s*时间线图片(?:\s*$|\s+)/g, " ")
    .replace(/\s+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return cleaned.replace(/\s*时间线图$/, "").trim();
}

function parseShotNoToken(raw: string): number | null {
  const normalized = raw.trim().replace(/两/g, "二");
  if (/^\d+$/.test(normalized)) {
    const n = Number(normalized);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const digits = "零一二三四五六七八九";
  if (normalized.includes("十")) {
    const [tensRaw, onesRaw] = normalized.split("十");
    const tens = tensRaw ? digits.indexOf(tensRaw) : 1;
    const ones = onesRaw ? digits.indexOf(onesRaw) : 0;
    if (tens < 0 || ones < 0) return null;
    const value = tens * 10 + ones;
    return value > 0 ? value : null;
  }
  const idx = digits.indexOf(normalized);
  return idx > 0 ? idx : null;
}

/**
 * Extracts an explicit destination shot number from natural generation/placement
 * requests (e.g. "先出一张风景图，我想放在第一个镜头里面" -> 1, "放到片头" -> 1).
 * Destination clauses take priority over any referenced source shot number.
 */
export function extractExplicitTargetShotNo(raw: string): number | null {
  const text = stripInlineImageRefTokens(raw);
  if (!text) return null;
  const destMatch =
    /(?:放[在到进回]|插[在到入进]|给|用于|作为|替换|改到|加[到在进]|设[为成]).{0,10}(?:第\s*)?([0-9零一二两三四五六七八九十]+)\s*(?:个)?镜(?:头)?/u.exec(
      text
    );
  if (destMatch) {
    const parsed = parseShotNoToken(destMatch[1]);
    if (parsed != null) return parsed;
  }
  if (/(?:放[在到进回]|插[在到入进]|加[到在进]|用于|作为).{0,6}(?:片头|开头|最前面|开场)/u.test(text)) {
    return 1;
  }
  try {
    const n = explicitReferenceShotNumber(text);
    return n != null && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/**
 * Extracts an explicit anchor shot number from continuation requests such as
 * "顺着第8镜往后做" or "在第 08 镜后面加一个镜头".
 */
export function extractContinuationAnchorShotNo(raw: string): number | null {
  const text = stripInlineImageRefTokens(raw);
  const match = text.match(/第\s*0?(\d{1,2})\s*镜/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Recognizes natural requests asking to continue from the current frame/angle
 * into the trailing blank gap or next shot (e.g. "我希望就这个角度开始制作后面的镜头",
 * "继续开始做后面的空白", "顺着这个画面往后加一个镜头", "按这张图的视角接着拍下一镜").
 */
export function isTrailingContinuationOrGapShotRequest(raw: string): boolean {
  const text = stripInlineImageRefTokens(raw);
  if (!text || text.length > 240) return false;
  if (isWholeFilmDialogueRewriteRequest(text) || parseShotSpeedIntent(text)) {
    return false;
  }
  if (
    /配乐|背景音|音乐|旁白|配音|字幕/.test(text) &&
    !/镜头|画面|空白|空档|下一镜/.test(text)
  ) {
    return false;
  }
  if (/书稿|文章|正文|绘本/.test(text)) return false;
  const refersAfter =
    /(?:后面|后方|之后|往后|接下来|接着|紧接着|顺着|这后面).{0,12}(?:镜头|空白|空档|画面|下一镜|一镜|这一段|那一段|段|内容)|下一(?:个)?镜|后一(?:个)?镜/.test(
      text
    );
  const wantsMakeOrContinue =
    /(?:开始|继续|着手|尝试|帮我|新|再)?(?:制作|做|拍|补|填|画|生成|加|添|插|来|弄|搞|衔接|接上)|就(?:用|按|从|以)?(?:这个|这|该|此)?(?:角度|画面|构图|视角|帧|位置)|(?:基于|按|沿着|顺着)(?:这|该|此)(?:一)?(?:张图|帧|画面|角度|视角)/.test(
      text
    );
  return refersAfter && wantsMakeOrContinue;
}

/**
 * Recognizes single-image requests asking to generate a brand-new shot/video
 * directly from the pinned or selected timeline image (e.g. "就这一张图从新的再生成一个镜头出来").
 */
export function isSingleImageNewShotRequest(
  raw: string,
  refImageCount: number
): boolean {
  const text = stripInlineImageRefTokens(raw);
  if (!text || refImageCount !== 1) return false;
  if (isWholeFilmDialogueRewriteRequest(text) || parseShotSpeedIntent(text)) {
    return false;
  }
  if (isTrailingContinuationOrGapShotRequest(text)) {
    return false;
  }
  const hasNewShotIntent =
    /(?:重新|从新|再|新)?(?:制作|生成|做|建|来)(?:一|个|一个|段|一段|个新|一个新)?(?:新)?(?:镜头|视频)|(?:就|用|拿|基于|按)(?:这|该|此)?(?:一)?(?:张|个)(?:图|画面|抽帧|角度|构图|视角).*(?:镜头|视频|动起来)|动起来|转(?:成)?视频|做成视频|变成视频/.test(
      text
    );
  if (!hasNewShotIntent) return false;
  const pureImageEditOnly =
    /(?:改|修|换)(?:这张|这图|这个图|一下|一点)|重画|去水印|修手/.test(text) &&
    !/镜头|视频|动起来/.test(text);
  return !pureImageEditOnly;
}

export interface TimelineShotSpanInput {
  stableShotId: string;
  timelineStartFrame?: number | null;
  durationFrames?: number | null;
  plannedDurationMs?: number | null;
  visualLayer?: number | null;
}

export interface ResolvedTimelineShot {
  stableShotId: string;
  shotNo: number;
  shotStartFrame: number;
  shotDurationFrames: number;
}

/**
 * Resolves the authoritative timeline shot covering a given frame, preferring V1 primary track
 * over upper layers when spans overlap or share a start frame.
 */
export function resolveShotAtTimelineFrame(
  timelineItems: readonly TimelineShotSpanInput[],
  timelineFrame: number
): ResolvedTimelineShot | null {
  if (!timelineItems.length) return null;
  const targetFrame = Math.max(0, Math.round(timelineFrame));
  const ordered = [...timelineItems].sort(
    (a, b) =>
      (a.timelineStartFrame ?? 0) - (b.timelineStartFrame ?? 0) ||
      (a.visualLayer ?? 0) - (b.visualLayer ?? 0)
  );
  const durOf = (item: TimelineShotSpanInput) =>
    Math.max(
      1,
      typeof item.durationFrames === "number" && item.durationFrames > 0
        ? Math.round(item.durationFrames)
        : Math.round(((item.plannedDurationMs ?? 8000) / 1000) * 30)
    );

  const findCovering = (primaryOnly: boolean) =>
    ordered.findIndex(item => {
      if (primaryOnly && (item.visualLayer ?? 0) !== 0) return false;
      const sf = item.timelineStartFrame ?? 0;
      return targetFrame >= sf && targetFrame < sf + durOf(item);
    });

  let hitIdx = findCovering(true);
  if (hitIdx < 0) hitIdx = findCovering(false);
  if (hitIdx < 0) {
    const pickNearest = (primaryOnly: boolean) => {
      let bestIdx = -1;
      let bestDist = Number.POSITIVE_INFINITY;
      ordered.forEach((item, idx) => {
        if (primaryOnly && (item.visualLayer ?? 0) !== 0) return;
        const dist = Math.abs((item.timelineStartFrame ?? 0) - targetFrame);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = idx;
        }
      });
      return bestIdx;
    };
    hitIdx = pickNearest(true);
    if (hitIdx < 0) hitIdx = pickNearest(false);
  }
  if (hitIdx < 0) return null;
  const hit = ordered[hitIdx];
  return {
    stableShotId: hit.stableShotId,
    shotNo: hitIdx + 1,
    shotStartFrame: hit.timelineStartFrame ?? 0,
    shotDurationFrames: Math.max(30, durOf(hit)),
  };
}

/**
 * Prevents moved extracted frames (whose legacy label records their source cut timestamp,
 * e.g. "抽帧 45333ms") from showing a stale time that conflicts with their current timeline position.
 */
export function formatSyncedClipLabel(
  rawLabel: string | undefined,
  imageId: number,
  liveAtSec: number
): string {
  const trimmed = rawLabel?.trim() || "";
  if (!trimmed) return `时间线图 #${imageId}`;
  const match = trimmed.match(/^抽帧\s*(\d+(?:\.\d+)?)\s*ms$/i);
  if (match) {
    const originalSec = Number(match[1]) / 1000;
    if (Number.isFinite(originalSec) && Math.abs(originalSec - liveAtSec) >= 0.2) {
      return `抽帧 · #${imageId}`;
    }
  }
  return trimmed;
}

export function createSceneVisualHook(
  instruction: string,
  id = `scene-hook-${Date.now()}`
): SceneVisualHookState {
  return {
    id,
    instruction,
    steps: [
      { id: "plan_image", title: "梳理画面方案（人话）与生图提示词", status: "in_progress", detail: "正在结合本镜台词与全片画风推导方案…" },
      { id: "render_image", title: "生成候选图并由你挑图", status: "pending" },
      { id: "plan_video", title: "推导视频运镜方案与提示词", status: "pending" },
      { id: "render_video", title: "提交视频渲染、放到 V2 上层轨并预览确认", status: "pending" },
    ],
    candidates: [],
  };
}

export function updateSceneStep(
  state: SceneVisualHookState,
  stepId: SceneHookStepId,
  patch: Partial<Pick<SceneHookStep, "status" | "detail">>
): SceneVisualHookState {
  return {
    ...state,
    steps: state.steps.map(s => (s.id === stepId ? { ...s, ...patch } : s)),
  };
}

export function explainRenderFailure(rawError: string): {
  reason: string;
  solution: string;
  canRetryTextStyleOnly: boolean;
} {
  const msg = rawError.trim();
  if (/视频任务没有返回 taskId|submit_rejected/.test(msg)) {
    return {
      reason: "上一次提交走的是 MJ Video（仅支持 5 秒且易拒单），被供应商退回未返回 taskId，本次未生成、未扣费。",
      solution: "系统已自动切换为支持 1–10 秒中文运镜的 Vidu Q2 通道，并自动裁掉了冗余提示词，直接点下方「重新渲染视频」即可提交。",
      canRetryTextStyleOnly: false,
    };
  }
  if (/首帧图不存在或不属于当前镜头/.test(msg)) {
    return {
      reason: "视频任务绑定的镜头号与首帧图归属不一致，本次未提交渲染、未扣费。",
      solution: "已修复 V2 镜头与首帧图绑定，直接点「重新渲染视频」即可提交。",
      canRetryTextStyleOnly: false,
    };
  }
  if (/参考图片未能被供应商读取/.test(msg)) {
    return {
      reason: "生图供应商暂时无法拉取参考图地址（file.302.ai 经 Cloudflare 拦截/超时，本次未生成、未扣费）。",
      solution:
        "已切换为直连 AliyunOSS 的 file.302ai.cn 通道，请点「打开生图界面并重渲」再提交；或选「仅按文字风格重渲」不带参考图直接出图。",
      canRetryTextStyleOnly: true,
    };
  }
  if (/参考图暂时无法上传到模型可读取的位置/.test(msg)) {
    return {
      reason: "参考图未能上传到外部生图模型可读取的公网地址（本次未提交、未扣费）。",
      solution:
        "系统已切换为与书稿插图一致的压缩缩图托管链路，点「打开生图界面并重渲」即可重新提交；或选「仅按文字风格重渲」不带参考图直接出图。",
      canRetryTextStyleOnly: true,
    };
  }
  if (/请先填写图片要求/.test(msg)) {
    return {
      reason: "上次提交缺少图片要求参数（explicitInstruction），本次未提交、未扣费。",
      solution:
        "点「打开生图界面并重渲」会直接打开已填好全部参数的图片生成界面，核对后点「确认费用并生成」即可。",
      canRetryTextStyleOnly: true,
    };
  }
  if (/画风参考的缩图|画风参考/.test(msg)) {
    return {
      reason:
        "全片绑定的画风参考图需要打包缩图上传给外部生图模型，本轮尚未通过缩图托管校验（本次未提交、未扣费）。",
      solution:
        "点「打开生图界面并重渲」（已自动填好参数并勾选缩图托管），或选「仅按文字风格重渲」绕过参考图立刻出图。",
      canRetryTextStyleOnly: true,
    };
  }
  if (/算力余额不足|余额/.test(msg)) {
    return {
      reason: "当前算力余额不足，本次渲染未扣费。",
      solution: "充值算力后点「重新渲染」即可继续。",
      canRetryTextStyleOnly: false,
    };
  }
  if (/超时|timeout|网络|failed to fetch|502|503|504/i.test(msg)) {
    return {
      reason: "生图/视频网关响应超时或临时波动。",
      solution: "可以直接点「重新渲染」重试，或稍等几秒再点。",
      canRetryTextStyleOnly: false,
    };
  }
  return {
    reason: msg || "本次渲染未成功完成。",
    solution: "你可以直接「重新渲染」，或返回微调提示词、或打开原有镜头渲染界面处理。",
    canRetryTextStyleOnly: true,
  };
}

const CN_DIGIT_TO_NUM: Record<string, number> = {
  "一": 1,
  "二": 2,
  "两": 2,
  "三": 3,
  "四": 4,
};

export type ActiveSceneChatRoute =
  | { kind: "refine_candidate"; candidate: SceneImageCandidate; feedback: string }
  | { kind: "refine_all"; feedback: string }
  | { kind: "other_topic" };

/**
 * Decides whether a free-form chat message should refine the currently open Shot Todo
 * (either on a specific candidate image or as a full rethink) or be routed to another topic
 * while preserving the current shot's progress.
 */
export function classifyActiveSceneChatMessage(
  rawText: string,
  activeState: SceneVisualHookState | null,
  pinnedRefCount = 0
): ActiveSceneChatRoute {
  const text = rawText.trim();
  if (!text || !activeState) return { kind: "other_topic" };
  if (isWholeFilmDialogueRewriteRequest(text) || parseShotSpeedIntent(text)) {
    return { kind: "other_topic" };
  }
  // If the user explicitly names a different shot number (e.g. "第8镜..."), let it route elsewhere.
  const shotMention = text.match(/第\s*0?(\d{1,2})\s*镜/);
  if (shotMention && activeState.shotNo) {
    const mentionedNo = Number(shotMention[1]);
    if (Number.isFinite(mentionedNo) && mentionedNo !== activeState.shotNo) {
      return { kind: "other_topic" };
    }
  }
  // If the user pinned 1+ reference image icon chips into the chat composer,
  // treat their message as a multi-image extraction/refinement on this shot.
  if (pinnedRefCount > 0) {
    return { kind: "refine_all", feedback: text };
  }
  // Check if the user mentions a specific candidate by #id or "第N张".
  if (activeState.candidates.length > 0) {
    const idMatch = text.match(/#\s*(\d{3,8})/);
    if (idMatch) {
      const id = Number(idMatch[1]);
      const found = activeState.candidates.find(c => c.imageId === id);
      if (found) return { kind: "refine_candidate", candidate: found, feedback: text };
    }
    const idxMatch = text.match(/第\s*([1-4一二两三四])\s*张/);
    if (idxMatch) {
      const num = CN_DIGIT_TO_NUM[idxMatch[1]] ?? Number(idxMatch[1]);
      const found = activeState.candidates[num - 1];
      if (found) return { kind: "refine_candidate", candidate: found, feedback: text };
    }
  }
  // When the active card is waiting for candidate choice, plan review, or retry,
  // treat dissatisfaction / creative modification thoughts as refinements on this shot.
  const renderStep = activeState.steps.find(s => s.id === "render_image")?.status;
  const planStep = activeState.steps.find(s => s.id === "plan_image")?.status;
  const awaitingVisualDecision =
    renderStep === "awaiting_confirm" ||
    renderStep === "error" ||
    planStep === "awaiting_confirm";
  if (!awaitingVisualDecision) return { kind: "other_topic" };

  const looksLikeRefinement =
    /(不满意|重画|重来|重做|重生成|太静态|太暗|太亮|太乱|太整齐|不够|改成|换成|加上|加点|加一点|压暗|提亮|去掉|不要|希望|想要|感觉|氛围|光线|构图|画面|人物|动作|打仗|硝烟|激烈|紧张|近景|远景|特写|俯拍|仰拍|细节|表情|角度|微调|改一下|再改)/.test(
      text
    );
  if (looksLikeRefinement) {
    return { kind: "refine_all", feedback: text };
  }
  return { kind: "other_topic" };
}

export function parkSceneVisualHook(
  saved: SceneVisualHookState[],
  current: SceneVisualHookState
): SceneVisualHookState[] {
  const key = current.stableShotId ?? current.id;
  const filtered = saved.filter(item => (item.stableShotId ?? item.id) !== key);
  return [current, ...filtered].slice(0, 8);
}

export function resumeSceneVisualHook(
  saved: SceneVisualHookState[],
  id: string
): { target: SceneVisualHookState | null; remaining: SceneVisualHookState[] } {
  const target = saved.find(item => item.id === id) ?? null;
  return {
    target,
    remaining: saved.filter(item => item.id !== id),
  };
}

export function summarizeSavedHookStatus(item: SceneVisualHookState): string {
  if (item.candidates.length > 0 && !item.selectedImageId) {
    return `${item.candidates.length} 张图待选`;
  }
  const videoPlan = item.steps.find(s => s.id === "plan_video")?.status;
  if (videoPlan === "awaiting_confirm") return "视频方案待确认";
  const imagePlan = item.steps.find(s => s.id === "plan_image")?.status;
  if (imagePlan === "awaiting_confirm") return "画面方案待确认";
  const doneCount = item.steps.filter(s => s.status === "done").length;
  return `进度 ${doneCount}/${item.steps.length}`;
}

/**
 * Merges chat-planned keyframe slots with live timeline `imageClips` so the timeline
 * is always the single source of truth for timestamps and placed images.
 */
export function reconcileKeyframesWithTimeline(input: {
  plannedFrames: readonly PlannedKeyframeSlot[];
  timelineClips: readonly TimelineImageClipSnapshot[];
  stableShotId?: string;
  shotStartFrame?: number;
  shotDurationFrames?: number;
}): SyncedKeyframeItem[] {
  const byClipId = new Map<string, TimelineImageClipSnapshot>();
  for (const clip of input.timelineClips) {
    byClipId.set(clip.clipId, clip);
  }
  const matchedClipIds = new Set<string>();
  const merged: SyncedKeyframeItem[] = input.plannedFrames.map(slot => {
    const live = byClipId.get(slot.clipId);
    if (live) {
      matchedClipIds.add(live.clipId);
      return {
        ...slot,
        label: /^抽帧\s*\d/i.test(slot.label)
          ? formatSyncedClipLabel(live.label || slot.label, live.imageId, live.atSec)
          : slot.label,
        imageId: live.imageId,
        imageUrl: live.imageUrl,
        timelineFrame: live.timelineFrame,
        atSec: live.atSec,
        visualLayer: live.visualLayer,
        onTimeline: true,
      };
    }
    return {
      ...slot,
      onTimeline: false,
    };
  });

  // Also include any real timeline imageClips sitting inside this shot's span
  // (e.g. extracted frames or images dragged onto the editing bar directly).
  const spanStart =
    typeof input.shotStartFrame === "number"
      ? Math.max(0, input.shotStartFrame - 15)
      : null;
  const spanEnd =
    typeof input.shotStartFrame === "number" &&
    typeof input.shotDurationFrames === "number"
      ? input.shotStartFrame + input.shotDurationFrames + 15
      : null;

  for (const clip of input.timelineClips) {
    if (matchedClipIds.has(clip.clipId)) continue;
    const belongsToShot =
      spanStart != null && spanEnd != null
        ? clip.timelineFrame >= spanStart && clip.timelineFrame <= spanEnd
        : Boolean(input.stableShotId && clip.ownerStableShotId === input.stableShotId);
    if (!belongsToShot) continue;
    merged.push({
      index: merged.length + 1,
      clipId: clip.clipId,
      label: formatSyncedClipLabel(clip.label, clip.imageId, clip.atSec),
      summary: `已在剪辑栏 ${clip.atSec}s 放好的图片（#${clip.imageId}），可随时点「改图」或「换一张」`,
      imagePrompt: "",
      timelineFrame: clip.timelineFrame,
      atSec: clip.atSec,
      imageId: clip.imageId,
      imageUrl: clip.imageUrl,
      visualLayer: clip.visualLayer,
      onTimeline: true,
    });
  }

  const sorted = merged.sort(
    (a, b) => a.timelineFrame - b.timelineFrame || a.index - b.index
  );
  const earliestPlaced =
    sorted.find(item => item.onTimeline)?.timelineFrame ?? null;
  const filtered =
    earliestPlaced == null
      ? sorted
      : sorted.filter(item => {
          const isInvertedEmptyPlaceholder =
            !item.onTimeline &&
            !item.imageId &&
            item.timelineFrame <= earliestPlaced &&
            (item.index > 1 || /落点|尾帧/.test(item.label));
          return !isInvertedEmptyPlaceholder;
        });

  return filtered.map((item, idx) => ({ ...item, index: idx + 1 }));
}

export function buildKeyframeGaps(
  keyframes: readonly SyncedKeyframeItem[]
): KeyframeGapItem[] {
  const gaps: KeyframeGapItem[] = [];
  for (let i = 0; i < keyframes.length - 1; i++) {
    const left = keyframes[i];
    const right = keyframes[i + 1];
    const intervalMs = Math.max(
      0,
      Math.round(((right.timelineFrame - left.timelineFrame) * 1000) / 30)
    );
    const intervalSec = +(intervalMs / 1000).toFixed(1);
    const requestedDurationSec =
      intervalMs >= 1000 ? Math.min(8, Math.floor(intervalMs / 1000)) : 0;
    const canBridge = Boolean(
      left.onTimeline &&
        right.onTimeline &&
        left.imageId &&
        right.imageId &&
        left.clipId !== right.clipId &&
        requestedDurationSec >= 1
    );
    gaps.push({
      id: `${left.clipId}__${right.clipId}`,
      left,
      right,
      intervalSec,
      requestedDurationSec,
      canBridge,
    });
  }
  return gaps;
}

export interface PlannedGapDurationUpdate {
  slot: SyncedKeyframeItem;
  nextTimelineFrame: number;
  nextAtSec: number;
}

export interface GapDurationAdjustmentPlan {
  durationSec: number;
  newRightFrame: number;
  newRightAtSec: number;
  updates: PlannedGapDurationUpdate[];
}

export function planGapDurationAdjustment(
  keyframes: readonly SyncedKeyframeItem[],
  gap: KeyframeGapItem,
  targetDurationSec: number
): GapDurationAdjustmentPlan {
  const durationSec = Math.max(
    1,
    Math.min(
      8,
      Number.isFinite(targetDurationSec)
        ? Math.round(targetDurationSec)
        : Math.max(1, gap.requestedDurationSec || 3)
    )
  );
  const rightIdx = keyframes.findIndex(k => k.clipId === gap.right.clipId);
  if (rightIdx < 0) {
    return {
      durationSec,
      newRightFrame: gap.right.timelineFrame,
      newRightAtSec: gap.right.atSec,
      updates: [],
    };
  }
  const newRightFrame = Math.max(
    0,
    Math.round(gap.left.timelineFrame + durationSec * 30)
  );
  const newRightAtSec = +(newRightFrame / 30).toFixed(2);
  const deltaFrames = newRightFrame - gap.right.timelineFrame;
  const updates: PlannedGapDurationUpdate[] = [
    {
      slot: keyframes[rightIdx],
      nextTimelineFrame: newRightFrame,
      nextAtSec: newRightAtSec,
    },
  ];
  let prevFrame = newRightFrame;
  for (let i = rightIdx + 1; i < keyframes.length; i++) {
    const cur = keyframes[i];
    if (cur.timelineFrame < prevFrame + 30) {
      const shifted = Math.max(
        prevFrame + 30,
        cur.timelineFrame + Math.max(0, deltaFrames)
      );
      updates.push({
        slot: cur,
        nextTimelineFrame: shifted,
        nextAtSec: +(shifted / 30).toFixed(2),
      });
      prevFrame = shifted;
    } else {
      prevFrame = cur.timelineFrame;
    }
  }
  return { durationSec, newRightFrame, newRightAtSec, updates };
}
