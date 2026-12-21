/**
 * 时间轴剧情与情绪起伏单一权威模块。
 *
 * 职责：
 * - 将 `storyIntentProfile`、`creationEmotion`、`narrativeRhythm`、`subtitleTracks`
 *   与时间轴上的镜头区间（含 V2 新增/抽帧镜头）对齐汇总为同一份只读视图。
 * - 为时间轴情绪曲带提供平滑起伏节点（未手动标注时按台词语义、位置与意图节奏做本地初版推算；
 *   绝不覆盖用户手动写入的 beat / emotion / emotionCharge / emotionDelta）。
 * - 为改图弹窗与视频规划/渲染提供一致的「本段台词 + 情绪节点 + 前后起伏 + 节奏指引」。
 */
import {
  analyzeCreationEmotion,
  emotionStateSchema,
  resolveCreationEmotion,
  type CreationEmotionSnapshot,
} from "./creationEmotion";
import {
  rhythmProfileFromIntent,
  type RhythmIntentInput,
  type RhythmProfile,
} from "./narrativeRhythm";
import { storyIntentProfileFromLegacy } from "./storyIntentProfile";
import { SPATIAL_RELATIONS_MARKER } from "./shotSceneDirection";

export const STORY_ARC_FPS = 30;
/**
 * 叙事阶段。前五个是最初的「核心阶段」；其余是更细的情节位置。
 * 库里 beat 是自由文本，新增阶段不需要迁移；旧数据里的核心阶段原样可用。
 */
export const STORY_ARC_CORE_BEATS = ["开场", "起势", "转折", "高潮", "收束"] as const;
export type StoryArcCoreBeat = (typeof STORY_ARC_CORE_BEATS)[number];
export const STORY_ARC_BEATS = [
  "开场",
  "铺垫",
  "起势",
  "冲突",
  "受挫",
  "悬念",
  "转折",
  "反转",
  "高潮",
  "释然",
  "收束",
  "余韵",
] as const;
export type StoryArcBeat = (typeof STORY_ARC_BEATS)[number];

/**
 * 细阶段归到哪个核心阶段。节奏提示、走势判断这些按「开场/起势/转折/高潮/收束」
 * 写的逻辑只认核心阶段，所以新增阶段只扩展显示和提示词，不改变节奏计算。
 */
const STORY_ARC_BEAT_CORE: Record<StoryArcBeat, StoryArcCoreBeat> = {
  开场: "开场",
  铺垫: "起势",
  起势: "起势",
  冲突: "起势",
  受挫: "转折",
  悬念: "起势",
  转折: "转折",
  反转: "转折",
  高潮: "高潮",
  释然: "收束",
  收束: "收束",
  余韵: "收束",
};

export function storyArcCoreBeat(beat: StoryArcBeat): StoryArcCoreBeat {
  return STORY_ARC_BEAT_CORE[beat];
}
export type StoryArcTrend = "蓄势" | "拉升" | "顶点" | "转折" | "缓落" | "平缓";
export type StoryArcSource = "manual" | "creation-emotion" | "inferred";

export const STORY_CONTEXT_MARKER = "【时间轴剧情与情绪】";
export const VIDEO_ARC_PACING_MARKER = "【时间轴情绪与节奏】";
export const SHOT_FRAME_DESCRIPTION_MARKER = "【本镜用户画面描述与分帧意图】";

const FRAME_MANIFEST_SUFFIX_RE =
  /\n*参考图片按图1至图\d+的顺序提供[，,]?\s*仅使用描述中要求的内容[。.]?\s*$/;
const FRAME_MANIFEST_GLOBAL_RE =
  /\n*参考图片按图1至图\d+的顺序提供[，,]?\s*仅使用描述中要求的内容[。.]?(?=\s|$)/g;
const FRAME_CARRYOVER_RE =
  /(?:^|\n)(?:本轮新增修改要求|New changes for this round)(?:[（(][^）)]*[)）])?[：:]\s*\n/;
const FRAME_BOILERPLATE_PREFIX_RE =
  /^(?:本次只修改图片 #\d+[（(][^）)]*[)）][：:]\s*|在候选图 #\d+\s*基础上修改画面[（(][^）)]*[)）][：:]\s*)/;

export function defaultFrameRoleLabel(index: number, total: number, zh = true): string {
  if (total <= 1) return "";
  const zhRoles =
    total === 2
      ? ["起势", "落点"]
      : total === 3
        ? ["起势", "推进", "落点"]
        : ["起势", "推进", "转折", "落点"];
  const enRoles =
    total === 2
      ? ["Opening", "Landing"]
      : total === 3
        ? ["Opening", "Development", "Landing"]
        : ["Opening", "Build", "Turn", "Landing"];
  const table = zh ? zhRoles : enRoles;
  return table[index] ?? (zh ? `画面${index + 1}` : `Frame ${index + 1}`);
}

export function formatShotFrameTag(index: number, total: number, roleLabel?: string): string {
  if (total <= 1) return "";
  const role = roleLabel?.trim();
  return `【分帧 ${index}/${total}${role ? ` · ${role}` : ""}】`;
}

const FRAME_SERVER_PREAMBLE_RE =
  /^Compose (?:one new image|a NEW camera angle)[\s\S]*?Create exactly one cinematic key frame for [A-Za-z0-9_-]+\.\s*/i;
const FRAME_SERVER_TAIL_RE = /\n*Director intent:[\s\S]*$/i;

/**
 * 从已保存的图片 prompt 中提取用户描述（保留分帧标记，剔除固定尾注、服务端前导词与上下文模板）。
 */
export function extractImageFrameDescription(rawPrompt: string | null | undefined): string {
  if (!rawPrompt) return "";
  let text = rawPrompt
    .trim()
    .replace(FRAME_SERVER_PREAMBLE_RE, "")
    .replace(FRAME_SERVER_TAIL_RE, "")
    .replace(new RegExp(`\\n*${STORY_CONTEXT_MARKER}[\\s\\S]*$`), "")
    .replace(new RegExp(`\\n*${SPATIAL_RELATIONS_MARKER}[\\s\\S]*$`), "")
    .replace(/\n*【渲染前信息包】[\s\S]*$/, "")
    .replace(FRAME_MANIFEST_GLOBAL_RE, "")
    .replace(FRAME_MANIFEST_SUFFIX_RE, "")
    .trim();
  for (let i = 0; i < 6; i += 1) {
    const carryover = FRAME_CARRYOVER_RE.exec(text);
    if (!carryover) break;
    text = text.slice(carryover.index + carryover[0].length).trim();
  }
  text = text.replace(FRAME_BOILERPLATE_PREFIX_RE, "").trim();
  if (!text) return "";
  if (
    text === "本地只调亮度" ||
    text === "视频参考帧" ||
    /^时间线抽帧\s*[·:：]/.test(text) ||
    /^外部导入[：:]/.test(text) ||
    /^图\d+(?:\s+图\d+)*$/.test(text)
  ) {
    return "";
  }
  return text.replace(/\s+/g, " ").trim().slice(0, 320);
}

export function buildShotFrameDescriptionsBlock(
  frames: ReadonlyArray<{
    imageId?: number | null;
    role?: string;
    label?: string;
    description?: string | null;
    rawPrompt?: string | null;
  }>,
  maxItems = 6
): string {
  const seenKey = new Set<string>();
  const seenText = new Set<string>();
  const lines: string[] = [];

  for (const frame of frames) {
    if (lines.length >= maxItems) break;
    const desc =
      cleanText(frame.description, 320) || extractImageFrameDescription(frame.rawPrompt);
    if (!desc) continue;
    const idKey = frame.imageId ? `id:${frame.imageId}` : "";
    if (idKey && seenKey.has(idKey)) continue;
    if (seenText.has(desc)) continue;
    if (idKey) seenKey.add(idKey);
    seenText.add(desc);

    const head = [
      frame.role?.trim() || "本镜画面",
      frame.imageId ? `#${frame.imageId}` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const labelPart = frame.label?.trim() ? `（${frame.label.trim()}）` : "";
    lines.push(`- ${head}${labelPart}：${desc}`);
  }

  if (!lines.length) return "";
  return `${SHOT_FRAME_DESCRIPTION_MARKER}\n${lines.join("\n")}`;
}

export type SubtitleCueLike = {
  startFrame: number;
  durationFrames: number;
  text: string;
  provenance?: { stableShotId?: string } | { kind?: string; [key: string]: unknown };
};

export type NormalizedSubtitleCue = {
  startFrame: number;
  endFrame: number;
  text: string;
  stableShotId?: string;
};

export type StoryArcPoint = {
  stableShotId: string;
  shotNo: number;
  visualLayer: number;
  startFrame: number;
  endFrame: number;
  startMs: number;
  endMs: number;
  centerMs: number;
  durationMs: number;
  beat: StoryArcBeat;
  emotion: string;
  intensity: number;
  trend: StoryArcTrend;
  alignedDialogue: string;
  emotionDelta: string;
  pacingHint: string;
  source: StoryArcSource;
};

export type StoryArcTimeline = {
  points: StoryArcPoint[];
  intentSummary: string;
  rhythmProfile: RhythmProfile;
  rhythmSummary: string;
  totalMs: number;
};

export type TimelineImageStoryContext = {
  timeRangeLabel: string;
  dialogue: string;
  beat: StoryArcBeat;
  emotion: string;
  intensity: number;
  trend: StoryArcTrend;
  pacingHint: string;
  intentSummary: string;
  rhythmSummary: string;
  promptContextBlock: string;
  defaultDraftSeed: string;
};

export type ResolvedTimelineShotContext = {
  stableShotId: string;
  shotNo: number;
  startFrame: number;
  endFrame: number;
  timeRangeLabel: string;
  alignedDialogue: string;
  arcPoint: StoryArcPoint | null;
  previousPoint: StoryArcPoint | null;
  nextPoint: StoryArcPoint | null;
  storyArc: StoryArcTimeline;
  pacingInstruction: string;
  imageContext: TimelineImageStoryContext;
  videoDirectorBlock: string;
};

type GenericRecord = Record<string, unknown>;

function asRecord(value: unknown): GenericRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as GenericRecord)
    : {};
}

function cleanText(value: unknown, max = 600): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function clampIntensity(value: number): number {
  return Math.max(10, Math.min(95, Math.round(value)));
}

function framesToMs(frames: number): number {
  return Math.round((Math.max(0, frames) * 1000) / STORY_ARC_FPS);
}

function formatSec(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function formatTimeRangeLabel(startFrame: number, endFrame: number): string {
  return `${formatSec(framesToMs(startFrame))}–${formatSec(framesToMs(endFrame))}`;
}

function shotIdentityOf(shot: GenericRecord): string {
  return (
    cleanText(shot.stableShotId, 200) ||
    cleanText(shot.shotIdentity, 200) ||
    cleanText(shot.shotKey, 200)
  );
}

function isPlaceholderEmotion(value: string): boolean {
  const t = value.trim();
  return !t || t === "未标" || t === "待标" || t === "无" || t === "-";
}

function isPlaceholderBeat(value: string): boolean {
  const t = value.trim();
  return !t || t === "补充镜头" || t === "未标" || t === "新增镜头";
}

function normalizeBeat(value: string): StoryArcBeat | null {
  const t = value.trim();
  if (!t || isPlaceholderBeat(t)) return null;
  if ((STORY_ARC_BEATS as readonly string[]).includes(t)) return t as StoryArcBeat;
  // 更具体的说法先判，免得被下面宽泛的词吞掉。
  if (/反转|逆转|反杀|真相大白|意外/.test(t)) return "反转";
  if (/受挫|挫败|失利|失败|牺牲/.test(t)) return "受挫";
  if (/悬念|伏笔|疑云|未知|悬而/.test(t)) return "悬念";
  if (/释然|释怀|和解|宽慰|温暖/.test(t)) return "释然";
  if (/余韵|余味|回味|回望/.test(t)) return "余韵";
  if (/冲突|对峙|交锋|对抗|争执/.test(t)) return "冲突";
  if (/铺垫|交代背景|背景/.test(t)) return "铺垫";
  if (/开场|序幕|引入|交代/.test(t)) return "开场";
  if (/起势|发展|推进|逼近|蓄势/.test(t)) return "起势";
  if (/转折|突变|反击/.test(t)) return "转折";
  if (/高潮|爆发|突破|决战|投降|释放|胜利/.test(t)) return "高潮";
  if (/收束|结尾|落定|尾声|反思|升华/.test(t)) return "收束";
  return null;
}

export function parseEmotionChargeToIntensity(value?: string | null): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ratio = trimmed.match(/(\d{1,3}(?:\.\d+)?)\s*\/\s*100/);
  if (ratio) return clampIntensity(Number(ratio[1]));
  const pct = trimmed.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
  if (pct) return clampIntensity(Number(pct[1]));
  const raw = trimmed.match(/^(\d{1,3}(?:\.\d+)?)$/);
  if (raw) {
    const num = Number(raw[1]);
    if (num >= 0 && num <= 10) return clampIntensity(num * 10);
    if (num <= 100) return clampIntensity(num);
  }
  if (/极强|爆发|顶点|巅峰|炸裂/.test(trimmed)) return 92;
  if (/极低|很克制|极轻|低谷|静谧/.test(trimmed)) return 25;
  if (/较强|紧绷|强|高|激烈|沉重|昂扬/.test(trimmed)) return 76;
  if (/轻|微|柔和|淡淡|克制/.test(trimmed)) return 35;
  if (/中|平稳|适中|均衡/.test(trimmed)) return 50;
  return null;
}

export function formatIntensityAsEmotionCharge(intensity: number): string {
  return `${clampIntensity(intensity)}/100`;
}

function normalizeCueRecord(raw: unknown): NormalizedSubtitleCue | null {
  const rec = asRecord(raw);
  const text = cleanText(rec.text, 500);
  if (!text) return null;
  const startFrame = Number(rec.startFrame);
  const durationFrames = Number(rec.durationFrames);
  if (!Number.isFinite(startFrame) || !Number.isFinite(durationFrames) || durationFrames <= 0) {
    return null;
  }
  const provenance = asRecord(rec.provenance);
  const stableShotId = cleanText(provenance.stableShotId, 200) || undefined;
  return {
    startFrame: Math.max(0, Math.round(startFrame)),
    endFrame: Math.max(0, Math.round(startFrame + durationFrames)),
    text,
    ...(stableShotId ? { stableShotId } : {}),
  };
}

export function extractSubtitleCuesFromTimeline(timeline: unknown): NormalizedSubtitleCue[] {
  const doc = asRecord(timeline);
  const ext = asRecord(doc.extensions);
  const subSlice = asRecord(ext.subtitleTracks ?? doc.subtitleTracks);
  const rawCues: unknown[] = [];

  if (Array.isArray(subSlice.tracks)) {
    for (const track of subSlice.tracks) {
      const tr = asRecord(track);
      if (Array.isArray(tr.cues)) rawCues.push(...tr.cues);
    }
  }
  if (Array.isArray(doc.cues)) rawCues.push(...doc.cues);

  return rawCues
    .map(normalizeCueRecord)
    .filter((c): c is NormalizedSubtitleCue => Boolean(c))
    .sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame);
}

export function overlappingDialogueForRange(
  cues: readonly NormalizedSubtitleCue[],
  startFrame: number,
  endFrame: number,
  fallback?: string | null
): string {
  const safeStart = Math.max(0, startFrame);
  const safeEnd = Math.max(safeStart + 1, endFrame);
  const seen = new Set<string>();
  const matched: string[] = [];
  for (const cue of cues) {
    if (cue.endFrame > safeStart && cue.startFrame < safeEnd) {
      if (!seen.has(cue.text)) {
        seen.add(cue.text);
        matched.push(cue.text);
      }
    }
  }
  if (matched.length > 0) return matched.join(" ");
  return cleanText(fallback, 600);
}

function purposeLabelZh(purpose?: RhythmIntentInput["primaryPurpose"]): string {
  switch (purpose) {
    case "preserve":
      return "留存纪念";
    case "gift":
      return "赠予表达";
    case "share":
      return "分享传播";
    case "persuade":
      return "说服阐明";
    case "create":
      return "艺术创作";
    default:
      return "";
  }
}

export function summarizeRhythmProfile(profile: RhythmProfile): string {
  const parts: string[] = [];
  if (profile.entryPace >= 0.65) parts.push("快切开场");
  else if (profile.entryPace <= 0.35) parts.push("慢入留白");
  if (profile.amplitude >= 0.65) parts.push("强起伏");
  else if (profile.amplitude <= 0.38) parts.push("克制起伏");
  if (profile.turnCharacter >= 0.62) parts.push("短促翻转");
  else if (profile.turnCharacter <= 0.38) parts.push("承重转折");
  if (profile.landingHold >= 0.65) parts.push("长留余韵");
  else if (profile.landingHold <= 0.35) parts.push("干脆收束");
  return parts.length ? parts.slice(0, 3).join(" · ") : "均衡叙事节奏";
}

export function extractStoryIntentSummary(body: unknown): {
  intentInput: RhythmIntentInput;
  intentSummary: string;
  rhythmProfile: RhythmProfile;
  rhythmSummary: string;
} {
  const rec = asRecord(body);
  const legacyRaw =
    asRecord(rec.intentProfile).primaryPurpose || asRecord(rec.intentProfile).purpose
      ? (rec.intentProfile as GenericRecord)
      : Object.keys(asRecord(rec.confirmedIntent)).length > 0
        ? (rec.confirmedIntent as GenericRecord)
        : null;
  const profile = legacyRaw ? storyIntentProfileFromLegacy(legacyRaw, { now: 0 }) : null;

  const memory = asRecord(rec.storyCreativeMemory);
  const decisions = Array.isArray(memory.decisions) ? memory.decisions : [];
  const memoryHints: string[] = [];
  for (const item of decisions) {
    const d = asRecord(item);
    const kind = cleanText(d.kind, 40);
    const value = cleanText(d.value, 60);
    if ((kind === "format" || kind === "artStyle") && value && !memoryHints.includes(value)) {
      memoryHints.push(value);
    }
  }

  const parsedEmotion = emotionStateSchema.safeParse(rec.creationEmotion);
  const storyEmotionSnap = parsedEmotion.success
    ? resolveCreationEmotion(parsedEmotion.data)
    : undefined;
  const storyEmotionRaw = cleanText(storyEmotionSnap?.layers?.[0]?.intent?.raw, 120);

  const intentInput: RhythmIntentInput = {
    primaryPurpose: profile?.primaryPurpose ?? null,
    tone: profile?.expression?.tone || storyEmotionRaw || null,
    desiredEffect: profile?.expression?.desiredEffect || null,
  };
  const rhythmProfile = rhythmProfileFromIntent(intentInput);
  const rhythmSummary = summarizeRhythmProfile(rhythmProfile);

  const summaryParts: string[] = [];
  const pLabel = purposeLabelZh(profile?.primaryPurpose);
  if (pLabel) summaryParts.push(pLabel);
  if (profile?.expression?.tone) summaryParts.push(profile.expression.tone);
  if (profile?.expression?.desiredEffect) summaryParts.push(profile.expression.desiredEffect);
  if (!summaryParts.length && storyEmotionRaw) summaryParts.push(storyEmotionRaw);
  if (!summaryParts.length && memoryHints.length) summaryParts.push(memoryHints.slice(0, 2).join(" / "));

  return {
    intentInput,
    intentSummary: summaryParts.join(" · "),
    rhythmProfile,
    rhythmSummary,
  };
}

function resolveLayerEmotionRaw(
  body: unknown,
  shotObj: GenericRecord | undefined,
  stableShotId: string
): { snapshot: CreationEmotionSnapshot | undefined; shotRaw: string; storyRaw: string } {
  const rec = asRecord(body);
  const parsed = emotionStateSchema.safeParse(rec.creationEmotion);
  if (!parsed.success) return { snapshot: undefined, shotRaw: "", storyRaw: "" };
  const linkedDraft = asRecord(shotObj?.publishingVideo);
  const draftShotId = cleanText(linkedDraft.draftShotId, 200);
  const chapterId = /^book-shot-(\d+)-/.exec(draftShotId)?.[1];
  const snapshot = resolveCreationEmotion(parsed.data, {
    chapterId,
    shotId: stableShotId || undefined,
  });
  const shotLayer = snapshot?.layers.find(l => l.scope.kind === "shot");
  const storyLayer = snapshot?.layers.find(l => l.scope.kind === "story");
  return {
    snapshot,
    shotRaw: cleanText(shotLayer?.intent?.raw, 80),
    storyRaw: cleanText(storyLayer?.intent?.raw, 80),
  };
}

type TimelineItemLike = {
  stableShotId: string;
  visualLayer: number;
  startFrame: number;
  endFrame: number;
  durationMs: number;
  position: number;
};

function normalizeTimelineItems(
  timeline: unknown,
  shots: readonly GenericRecord[]
): TimelineItemLike[] {
  const doc = asRecord(timeline);
  const rawItems = Array.isArray(doc.items) ? doc.items : [];
  if (rawItems.length > 0) {
    return rawItems
      .map((raw, idx) => {
        const it = asRecord(raw);
        const id = cleanText(it.stableShotId, 200);
        if (!id) return null;
        const startFrame = Math.max(0, Math.round(Number(it.timelineStartFrame) || 0));
        const durationFrames =
          Number.isFinite(Number(it.durationFrames)) && Number(it.durationFrames) > 0
            ? Math.round(Number(it.durationFrames))
            : Math.max(30, Math.round(((Number(it.plannedDurationMs) || 8000) / 1000) * STORY_ARC_FPS));
        return {
          stableShotId: id,
          visualLayer: Math.max(0, Math.round(Number(it.visualLayer) || 0)),
          startFrame,
          endFrame: startFrame + durationFrames,
          durationMs: framesToMs(durationFrames),
          position: Number.isFinite(Number(it.position)) ? Number(it.position) : idx,
        };
      })
      .filter((it): it is TimelineItemLike => Boolean(it))
      .sort((a, b) => a.startFrame - b.startFrame || a.visualLayer - b.visualLayer || a.position - b.position);
  }

  // Fallback when caller provides shots with timing metadata instead of timeline.items
  let cursorFrame = 0;
  return shots.map((shot, idx) => {
    const timing = asRecord(shot.timing);
    const tlItem = asRecord(shot.timelineItem);
    const durationMs =
      Number(timing.durationMs) ||
      Number(shot.durationMs) ||
      Number(tlItem.plannedDurationMs) ||
      (Number(shot.durationSec) ? Number(shot.durationSec) * 1000 : 8000);
    const durationFrames =
      Number.isFinite(Number(tlItem.durationFrames)) && Number(tlItem.durationFrames) > 0
        ? Math.round(Number(tlItem.durationFrames))
        : Math.max(30, Math.round((durationMs / 1000) * STORY_ARC_FPS));
    const hasStart =
      Number.isFinite(Number(tlItem.timelineStartFrame)) ||
      Number.isFinite(Number(timing.startMs));
    const startFrame = Number.isFinite(Number(tlItem.timelineStartFrame))
      ? Math.max(0, Math.round(Number(tlItem.timelineStartFrame)))
      : Number.isFinite(Number(timing.startMs))
        ? Math.max(0, Math.round((Number(timing.startMs) / 1000) * STORY_ARC_FPS))
        : cursorFrame;
    cursorFrame = hasStart ? Math.max(cursorFrame, startFrame + durationFrames) : startFrame + durationFrames;
    return {
      stableShotId: shotIdentityOf(shot) || `shot-${idx + 1}`,
      visualLayer: Math.max(0, Math.round(Number(tlItem.visualLayer ?? shot.visualLayer) || 0)),
      startFrame,
      endFrame: startFrame + durationFrames,
      durationMs: framesToMs(durationFrames),
      position: idx,
    };
  });
}

function inferBeatAndEmotion(input: {
  dialogue: string;
  subject: string;
  progress: number;
  index: number;
  total: number;
  rhythmProfile: RhythmProfile;
  shotEmotionRaw: string;
}): { beat: StoryArcBeat; emotion: string; intensity: number } {
  const text = `${input.dialogue} ${input.subject}`.trim();
  const isFirst = input.index === 0;
  const isLast = input.index === input.total - 1;
  const ampScale = 0.78 + input.rhythmProfile.amplitude * 0.44;
  const scaleIntensity = (base: number) => clampIntensity(50 + (base - 50) * ampScale);

  // Base narrative position curve
  let beat: StoryArcBeat =
    isFirst || input.progress < 0.14
      ? "开场"
      : isLast || input.progress > 0.86
        ? "收束"
        : input.progress < 0.26
          ? "铺垫"
          : input.progress < 0.44
            ? "起势"
            : input.progress < 0.7
              ? "转折"
              : "高潮";
  let emotion = "平静推进";
  let rawIntensity =
    beat === "开场"
      ? 36
      : beat === "铺垫"
        ? 42
        : beat === "起势"
          ? 48 + Math.round(input.progress * 18)
          : beat === "转折"
            ? 68
            : beat === "高潮"
              ? 78
              : 40;

  if (text) {
    // 按台词里的情节线索判断阶段。顺序即优先级：先判反转、受挫这类强信号，
    // 再判冲突、悬念，最后才落到按位置推算的默认阶段。
    if (/原来|其实是|没想到|竟然|居然|真相|反过来|逆转|反杀|出人意料/.test(text)) {
      beat = "反转";
      emotion = "出乎意料";
      rawIntensity = 80;
    } else if (/牺牲|阵亡|负伤|受挫|倒下|流血|哭|悲|失落|失去|失败|溃败|撤退|被击退/.test(text)) {
      beat = "受挫";
      emotion = "沉重受挫";
      rawIntensity = 86;
    } else if (/释怀|和解|原谅|团聚|拥抱|相拥|笑了|松了口气|平安|活了下来/.test(text)) {
      beat = isLast ? "收束" : "释然";
      emotion = "释然宽慰";
      rawIntensity = 44;
    } else if (/喊话|冲锋|突破|攻进|打开牢门|放了出来|举起.*白旗|白旗|缴械|解放|胜利|欢呼|终于/.test(text)) {
      beat = "高潮";
      emotion = /白旗|解放|打开牢门|放了出来|终于/.test(text) ? "转机释放" : "激烈喊话";
      rawIntensity = /喊话|冲锋|突破|攻进/.test(text) ? 88 : 74;
    } else if (/强攻|攻城|炮火|激战|围攻|开火|交火|厮杀/.test(text)) {
      beat = input.progress >= 0.45 ? "高潮" : "冲突";
      emotion = "紧张激战";
      rawIntensity = 82;
    } else if (/部署|决定|商议|计划|命令|准备/.test(text)) {
      beat = "铺垫";
      emotion = "决断蓄势";
      rawIntensity = 60;
    } else if (/通牒|挡了回来|拒降|僵持|冷眼|对峙|争执|质问|谈判|交锋/.test(text)) {
      beat = isFirst ? "开场" : "冲突";
      emotion = isFirst ? "冷峻对峙" : "僵持紧绷";
      rawIntensity = isFirst ? 44 : 60;
    } else if (/不知道|不知是|谁|为什么|是否|会不会|等待|等着|悬|未知|迟迟|神秘|隐约/.test(text) && !isLast) {
      beat = "悬念";
      emotion = "不安悬着";
      rawIntensity = 56;
    } else if (/趁着暮色|悄悄|潜行|靠近|夜色|黄昏/.test(text)) {
      beat = "起势";
      emotion = "压低蓄势";
      rawIntensity = 62;
    } else if (/合影|安稳|和平|如今|我们这一代|枪声停下|纪念|回忆|温暖|多年以后|后来|至今/.test(text)) {
      beat = isLast && /多年以后|后来|至今|如今/.test(text) ? "余韵" : "收束";
      emotion = /枪声停下|安稳|和平/.test(text) ? "沉静致敬" : "温暖回望";
      rawIntensity = isLast ? 34 : 46;
    } else if (/衔接|过渡/.test(text)) {
      beat = input.progress > 0.72 ? "高潮" : input.progress > 0.35 ? "转折" : "起势";
      emotion = "过渡衔接";
      rawIntensity = 52;
    } else {
      // Fall back to shared creationEmotion analyzer when dialogue carries explicit emotion words
      const reading = analyzeCreationEmotion(text);
      const topSignal = reading.segments
        .flatMap(s => s.signals)
        .find(s => s.polarity === "express");
      if (topSignal) {
        emotion = topSignal.label;
        rawIntensity = 30 + topSignal.intensity * 16;
      }
    }
  }

  if (input.shotEmotionRaw) {
    emotion = input.shotEmotionRaw.slice(0, 12);
    const reading = analyzeCreationEmotion(input.shotEmotionRaw);
    const topSignal = reading.segments
      .flatMap(s => s.signals)
      .find(s => s.polarity === "express");
    if (topSignal) rawIntensity = Math.max(rawIntensity, 35 + topSignal.intensity * 15);
  }

  return {
    beat,
    emotion,
    intensity: scaleIntensity(rawIntensity),
  };
}

function resolveTrend(
  points: readonly { intensity: number; beat: StoryArcBeat }[],
  index: number,
  maxIntensity: number
): StoryArcTrend {
  const cur = points[index]!;
  const prev = index > 0 ? points[index - 1] : null;
  const next = index + 1 < points.length ? points[index + 1] : null;
  const deltaPrev = prev ? cur.intensity - prev.intensity : 0;
  const deltaNext = next ? next.intensity - cur.intensity : 0;

  if (cur.intensity >= maxIntensity - 2 && cur.intensity >= 72) return "顶点";
  if (storyArcCoreBeat(cur.beat) === "转折" && Math.abs(deltaPrev) >= 6) return "转折";
  if (deltaPrev >= 8) return "拉升";
  if (deltaPrev <= -8) return "缓落";
  if (deltaNext >= 10) return "蓄势";
  return "平缓";
}

function buildPacingHint(
  detailedBeat: StoryArcBeat,
  intensity: number,
  trend: StoryArcTrend,
  rhythmProfile: RhythmProfile
): string {
  const beat = storyArcCoreBeat(detailedBeat);
  if (detailedBeat === "悬念") return "悬念：节奏放缓收紧，留出未解的停顿，不急着给答案";
  if (detailedBeat === "反转") return "反转：前一镜铺好预期，这一镜干脆揭开，给观众半拍反应的时间";
  if (detailedBeat === "余韵") return "余韵：画面慢慢淡出，声音比画面多停留一会儿";
  if (beat === "开场") {
    return rhythmProfile.entryPace <= 0.4
      ? "开场慢入稳推，给观众建立空间与气氛的停顿"
      : "开场干脆切入，快速交代冲突前提";
  }
  if (beat === "收束") {
    return rhythmProfile.landingHold >= 0.6
      ? "收束放慢克制，结尾留出呼吸与余韵停顿"
      : "收束平稳落定，动作干净收住";
  }
  if (trend === "顶点" || intensity >= 80) {
    return "情绪高点：动作有力度、机位克制推进，关键瞬间短暂凝滞";
  }
  if (beat === "转折" || trend === "转折") {
    return rhythmProfile.turnCharacter <= 0.4
      ? "承重转折：前摇微停一拍再落下，保留余震"
      : "转折干脆利落，眼神与机位果断切换";
  }
  if (trend === "拉升" || trend === "蓄势") {
    return "蓄势推进：动作由静入动、节奏渐紧，为后镜留出势能";
  }
  if (trend === "缓落") {
    return "张力缓落：动作放缓放松，情绪自然沉淀衔接下镜";
  }
  return "节奏平稳流畅，保持自然呼吸感与前后镜连贯";
}

function mergeShotArcRecord(raw: GenericRecord): {
  beat?: string;
  emotion?: string;
  emotionCharge?: string;
  emotionDelta?: string;
  dialogue?: string;
  subject?: string;
  mood?: string;
  intent?: string;
  shotNo?: number;
} {
  const nested = asRecord(raw.storyArc);
  return {
    beat: cleanText(raw.beat ?? nested.beat, 40),
    emotion: cleanText(raw.emotion ?? nested.emotion, 60),
    emotionCharge: cleanText(raw.emotionCharge ?? nested.emotionCharge, 40),
    emotionDelta: cleanText(raw.emotionDelta ?? nested.emotionDelta, 160),
    dialogue: cleanText(raw.dialogue ?? nested.dialogue, 800),
    subject: cleanText(raw.subject, 160),
    mood: cleanText(raw.mood ?? nested.mood, 80),
    intent: cleanText(raw.intent ?? nested.intent, 120),
    shotNo: Number.isFinite(Number(raw.shotNo)) ? Number(raw.shotNo) : undefined,
  };
}

export function buildStoryArcTimeline(input: {
  body?: unknown;
  shots?: readonly GenericRecord[];
  timeline?: unknown;
  subtitleCues?: readonly SubtitleCueLike[];
}): StoryArcTimeline {
  const bodyRec = asRecord(input.body);
  const bodyShots = Array.isArray(bodyRec.shots)
    ? bodyRec.shots.filter((s): s is GenericRecord => Boolean(s) && typeof s === "object" && !Array.isArray(s))
    : [];
  const providedShots = Array.isArray(input.shots) ? input.shots : [];
  const shotMap = new Map<string, GenericRecord>();
  for (const s of bodyShots) {
    const id = shotIdentityOf(s);
    if (id) shotMap.set(id, s);
  }
  for (const s of providedShots) {
    const id = shotIdentityOf(s);
    if (id) shotMap.set(id, { ...(shotMap.get(id) ?? {}), ...s });
  }
  const sourceShots = providedShots.length > 0 ? providedShots : bodyShots;

  const { intentSummary, rhythmProfile, rhythmSummary } = extractStoryIntentSummary(input.body);
  const cues: NormalizedSubtitleCue[] = [
    ...extractSubtitleCuesFromTimeline(input.timeline),
    ...(input.subtitleCues ?? [])
      .map(normalizeCueRecord)
      .filter((c): c is NormalizedSubtitleCue => Boolean(c)),
  ].sort((a, b) => a.startFrame - b.startFrame);

  // Deduplicate identical cues (when caller passes both timeline and subtitleCues)
  const dedupedCues: NormalizedSubtitleCue[] = [];
  const seenCue = new Set<string>();
  for (const c of cues) {
    const key = `${c.startFrame}:${c.endFrame}:${c.text}`;
    if (!seenCue.has(key)) {
      seenCue.add(key);
      dedupedCues.push(c);
    }
  }

  const allItems = normalizeTimelineItems(input.timeline, sourceShots);
  const primaryItems = allItems.filter(it => it.visualLayer === 0);
  const spineItems = primaryItems.length > 0 ? primaryItems : allItems;
  const totalMs = spineItems.reduce((max, it) => Math.max(max, framesToMs(it.endFrame)), 0);

  // Detect uniform unauthored legacy defaults (e.g. every shot seeded as beat="起势", emotion="未标")
  const spineRecords = spineItems.map(it => mergeShotArcRecord(shotMap.get(it.stableShotId) ?? {}));
  const distinctBeats = new Set(spineRecords.map(r => r.beat || "").filter(Boolean));
  const allUnmarkedEmotion = spineRecords.length > 0 && spineRecords.every(r => isPlaceholderEmotion(r.emotion ?? ""));
  const allUniformDefaultBeat =
    spineRecords.length >= 3 &&
    distinctBeats.size === 1 &&
    distinctBeats.has("起势") &&
    allUnmarkedEmotion &&
    spineRecords.every(r => parseEmotionChargeToIntensity(r.emotionCharge) == null);

  const prePoints = spineItems.map((it, idx) => {
    const rawObj = shotMap.get(it.stableShotId) ?? {};
    const rec = mergeShotArcRecord(rawObj);
    const alignedDialogue = overlappingDialogueForRange(dedupedCues, it.startFrame, it.endFrame, rec.dialogue);
    const progress = spineItems.length > 1 ? idx / (spineItems.length - 1) : 0;
    const { shotRaw } = resolveLayerEmotionRaw(input.body, rawObj, it.stableShotId);
    const inferred = inferBeatAndEmotion({
      dialogue: alignedDialogue,
      subject: rec.subject ?? "",
      progress,
      index: idx,
      total: spineItems.length,
      rhythmProfile,
      shotEmotionRaw: shotRaw,
    });

    const parsedManualCharge = parseEmotionChargeToIntensity(rec.emotionCharge);
    const manualBeat = allUniformDefaultBeat ? null : normalizeBeat(rec.beat ?? "");
    const manualEmotion = !isPlaceholderEmotion(rec.emotion ?? "") ? rec.emotion! : "";
    const hasManual = parsedManualCharge != null || manualBeat != null || Boolean(manualEmotion);
    const source: StoryArcPoint["source"] = hasManual
      ? "manual"
      : shotRaw
        ? "creation-emotion"
        : "inferred";

    const beat: StoryArcBeat = manualBeat ?? inferred.beat;
    const emotion = manualEmotion || inferred.emotion;
    const intensity = parsedManualCharge ?? inferred.intensity;
    const startMs = framesToMs(it.startFrame);
    const endMs = framesToMs(it.endFrame);
    return {
      stableShotId: it.stableShotId,
      shotNo: rec.shotNo ?? idx + 1,
      visualLayer: it.visualLayer,
      startFrame: it.startFrame,
      endFrame: it.endFrame,
      startMs,
      endMs,
      centerMs: Math.round((startMs + endMs) / 2),
      durationMs: Math.max(0, endMs - startMs),
      beat,
      emotion,
      intensity,
      alignedDialogue,
      emotionDelta: rec.emotionDelta ?? "",
      source,
    };
  });

  const maxIntensity = prePoints.reduce((m, p) => Math.max(m, p.intensity), 0);
  const points: StoryArcPoint[] = prePoints.map((p, idx) => {
    const trend = resolveTrend(prePoints, idx, maxIntensity);
    const pacingHint = p.emotionDelta || buildPacingHint(p.beat, p.intensity, trend, rhythmProfile);
    return { ...p, trend, pacingHint };
  });

  return { points, intentSummary, rhythmProfile, rhythmSummary, totalMs };
}

function formatImageContextBlock(ctx: {
  timeRangeLabel: string;
  dialogue: string;
  beat: StoryArcBeat;
  emotion: string;
  intensity: number;
  trend: StoryArcTrend;
  pacingHint: string;
  intentSummary: string;
  rhythmSummary: string;
}): string {
  const lines = [
    `${STORY_CONTEXT_MARKER}`,
    `时间位置：${ctx.timeRangeLabel} · 阶段：${ctx.beat} · 情绪：${ctx.emotion}（张力 ${ctx.intensity}/100 · ${ctx.trend}）`,
    ctx.dialogue ? `对应台词：${ctx.dialogue}` : "",
    ctx.intentSummary || ctx.rhythmSummary
      ? `整片意图与节奏：${[ctx.intentSummary, ctx.rhythmSummary].filter(Boolean).join("｜")}`
      : "",
    ctx.pacingHint ? `视觉情绪指引：${ctx.pacingHint}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

function formatVideoDirectorBlock(input: {
  timeRangeLabel: string;
  beat: StoryArcBeat;
  emotion: string;
  intensity: number;
  trend: StoryArcTrend;
  dialogue: string;
  pacingInstruction: string;
  intentSummary: string;
  rhythmSummary: string;
  previousPoint: StoryArcPoint | null;
  nextPoint: StoryArcPoint | null;
}): string {
  const lines = [
    `${VIDEO_ARC_PACING_MARKER}`,
    `本段位置：${input.timeRangeLabel} · ${input.beat} · 情绪「${input.emotion}」（张力 ${input.intensity}/100 · 走势：${input.trend}）`,
    input.dialogue ? `重叠台词：${input.dialogue}` : "",
    input.previousPoint
      ? `前一镜：第 ${String(input.previousPoint.shotNo).padStart(2, "0")} 镜（${input.previousPoint.beat} · ${input.previousPoint.emotion} ${input.previousPoint.intensity}/100）`
      : "",
    input.nextPoint
      ? `后一镜：第 ${String(input.nextPoint.shotNo).padStart(2, "0")} 镜（${input.nextPoint.beat} · ${input.nextPoint.emotion} ${input.nextPoint.intensity}/100）`
      : "",
    input.intentSummary || input.rhythmSummary
      ? `整片意图与节奏：${[input.intentSummary, input.rhythmSummary].filter(Boolean).join("｜")}`
      : "",
    `镜头节奏要求：${input.pacingInstruction}`,
  ].filter(Boolean);
  return lines.join("\n");
}

export function resolveTimelineShotContext(input: {
  body?: unknown;
  shots?: readonly GenericRecord[];
  timeline?: unknown;
  subtitleCues?: readonly SubtitleCueLike[];
  stableShotId?: string | null;
  shotNo?: number | null;
  timelineFrame?: number | null;
  durationFrames?: number | null;
}): ResolvedTimelineShotContext {
  const bodyRec = asRecord(input.body);
  const bodyShots = Array.isArray(bodyRec.shots)
    ? bodyRec.shots.filter((s): s is GenericRecord => Boolean(s) && typeof s === "object" && !Array.isArray(s))
    : [];
  const providedShots = Array.isArray(input.shots) ? input.shots : [];
  const sourceShots = providedShots.length > 0 ? providedShots : bodyShots;

  const storyArc = buildStoryArcTimeline({
    body: input.body,
    shots: sourceShots,
    timeline: input.timeline,
    subtitleCues: input.subtitleCues,
  });

  const cues: NormalizedSubtitleCue[] = [
    ...extractSubtitleCuesFromTimeline(input.timeline),
    ...(input.subtitleCues ?? [])
      .map(normalizeCueRecord)
      .filter((c): c is NormalizedSubtitleCue => Boolean(c)),
  ].sort((a, b) => a.startFrame - b.startFrame);

  const allItems = normalizeTimelineItems(input.timeline, sourceShots);
  const targetItem =
    (input.stableShotId
      ? allItems.find(it => it.stableShotId === input.stableShotId)
      : undefined) ??
    (typeof input.timelineFrame === "number"
      ? allItems.find(
          it => it.visualLayer === 0 && input.timelineFrame! >= it.startFrame && input.timelineFrame! < it.endFrame
        ) ??
        allItems.find(it => input.timelineFrame! >= it.startFrame && input.timelineFrame! < it.endFrame)
      : undefined);

  const targetShotObj =
    (input.stableShotId
      ? sourceShots.find(s => shotIdentityOf(s) === input.stableShotId) ??
        bodyShots.find(s => shotIdentityOf(s) === input.stableShotId)
      : undefined) ??
    (input.shotNo != null
      ? sourceShots.find(s => Number(s.shotNo) === input.shotNo) ?? sourceShots[input.shotNo - 1]
      : undefined);

  const startFrame =
    typeof input.timelineFrame === "number" && input.timelineFrame >= 0
      ? Math.round(input.timelineFrame)
      : (targetItem?.startFrame ?? 0);
  const durationFrames =
    typeof input.durationFrames === "number" && input.durationFrames > 0
      ? Math.round(input.durationFrames)
      : targetItem
        ? Math.max(1, targetItem.endFrame - targetItem.startFrame)
        : 90;
  const endFrame =
    targetItem && typeof input.timelineFrame !== "number"
      ? targetItem.endFrame
      : startFrame + durationFrames;

  const targetId = input.stableShotId || targetItem?.stableShotId || (targetShotObj ? shotIdentityOf(targetShotObj) : "");
  const spineIdx = (() => {
    const byId = storyArc.points.findIndex(p => p.stableShotId === targetId);
    if (byId >= 0) return byId;
    // Match overlapping primary (V1) point for V2 / extracted-frame shots
    let bestIdx = -1;
    let bestOverlap = 0;
    for (let i = 0; i < storyArc.points.length; i += 1) {
      const p = storyArc.points[i]!;
      const overlap = Math.min(endFrame, p.endFrame) - Math.max(startFrame, p.startFrame);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestIdx = i;
      }
    }
    return bestIdx;
  })();

  const basePoint = spineIdx >= 0 ? storyArc.points[spineIdx]! : null;
  const previousPoint = spineIdx > 0 ? storyArc.points[spineIdx - 1]! : null;
  const nextPoint = spineIdx >= 0 && spineIdx + 1 < storyArc.points.length ? storyArc.points[spineIdx + 1]! : null;

  const targetRec = targetShotObj ? mergeShotArcRecord(targetShotObj) : {};
  const alignedDialogue = overlappingDialogueForRange(
    cues,
    startFrame,
    endFrame,
    targetRec.dialogue || basePoint?.alignedDialogue || ""
  );

  // Merge any manual override on the target V2 shot over the underlying V1 spine point
  const manualCharge = parseEmotionChargeToIntensity(targetRec.emotionCharge);
  const manualBeat = normalizeBeat(targetRec.beat ?? "");
  const manualEmotion = !isPlaceholderEmotion(targetRec.emotion ?? "") ? targetRec.emotion! : "";
  const resolvedShotNo = input.shotNo ?? targetRec.shotNo ?? basePoint?.shotNo ?? 1;
  const timeRangeLabel = formatTimeRangeLabel(startFrame, endFrame);

  const mergedBeat: StoryArcBeat = manualBeat ?? basePoint?.beat ?? "起势";
  const mergedEmotion = manualEmotion || basePoint?.emotion || "平静推进";
  const mergedIntensity = manualCharge ?? basePoint?.intensity ?? 50;
  const mergedTrend: StoryArcTrend = basePoint?.trend ?? "平缓";
  const pacingInstruction =
    targetRec.emotionDelta ||
    basePoint?.pacingHint ||
    buildPacingHint(mergedBeat, mergedIntensity, mergedTrend, storyArc.rhythmProfile);

  const arcPoint: StoryArcPoint | null =
    basePoint || targetId
      ? {
          stableShotId: targetId || basePoint?.stableShotId || "",
          shotNo: resolvedShotNo,
          visualLayer: targetItem?.visualLayer ?? basePoint?.visualLayer ?? 0,
          startFrame,
          endFrame,
          startMs: framesToMs(startFrame),
          endMs: framesToMs(endFrame),
          centerMs: Math.round((framesToMs(startFrame) + framesToMs(endFrame)) / 2),
          durationMs: framesToMs(Math.max(1, endFrame - startFrame)),
          beat: mergedBeat,
          emotion: mergedEmotion,
          intensity: mergedIntensity,
          trend: mergedTrend,
          alignedDialogue,
          emotionDelta: targetRec.emotionDelta || basePoint?.emotionDelta || "",
          pacingHint: pacingInstruction,
          source: manualCharge != null || manualBeat != null || manualEmotion ? "manual" : (basePoint?.source ?? "inferred"),
        }
      : null;

  const promptContextBlock = formatImageContextBlock({
    timeRangeLabel,
    dialogue: alignedDialogue,
    beat: mergedBeat,
    emotion: mergedEmotion,
    intensity: mergedIntensity,
    trend: mergedTrend,
    pacingHint: pacingInstruction,
    intentSummary: storyArc.intentSummary,
    rhythmSummary: storyArc.rhythmSummary,
  });

  const shotLabel = `第 ${String(resolvedShotNo).padStart(2, "0")} 镜`;
  const defaultDraftSeed = alignedDialogue
    ? `${shotLabel}（${mergedBeat} · ${mergedEmotion}）：对应台词「${alignedDialogue}」。请延续全片既有美术风格与 1:1 画幅，画面情绪契合${mergedTrend}张力。`
    : `${shotLabel}（${mergedBeat} · ${mergedEmotion}）：延续全片既有美术风格与 1:1 画幅，契合${mergedTrend}张力。`;

  const videoDirectorBlock = formatVideoDirectorBlock({
    timeRangeLabel,
    beat: mergedBeat,
    emotion: mergedEmotion,
    intensity: mergedIntensity,
    trend: mergedTrend,
    dialogue: alignedDialogue,
    pacingInstruction,
    intentSummary: storyArc.intentSummary,
    rhythmSummary: storyArc.rhythmSummary,
    previousPoint,
    nextPoint,
  });

  return {
    stableShotId: targetId,
    shotNo: resolvedShotNo,
    startFrame,
    endFrame,
    timeRangeLabel,
    alignedDialogue,
    arcPoint,
    previousPoint,
    nextPoint,
    storyArc,
    pacingInstruction,
    imageContext: {
      timeRangeLabel,
      dialogue: alignedDialogue,
      beat: mergedBeat,
      emotion: mergedEmotion,
      intensity: mergedIntensity,
      trend: mergedTrend,
      pacingHint: pacingInstruction,
      intentSummary: storyArc.intentSummary,
      rhythmSummary: storyArc.rhythmSummary,
      promptContextBlock,
      defaultDraftSeed,
    },
    videoDirectorBlock,
  };
}
