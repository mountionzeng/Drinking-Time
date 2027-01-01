import { compileCreationEmotion, storyboardEmotionBrief, type CreationEmotionSnapshot } from "../../shared/creationEmotion";
import { readShotField, splitSoundSpeechTiming } from "../../shared/bookShotFormat";
import { bookModuleEmotion, storyEmotion } from "./creationEmotion";
import { resolveBookModuleSource, describeBookModule, type BookModuleTarget } from "./bookModuleSource";
import { listChapters } from "../repositories/chapters";
import { formatComputeQuote } from "../../shared/computeMoney";
/**
 * Paid scene-audio generation for music, ambience and sound effects.
 *
 * The browser supplies only a target frame, semantic kind and optional intent.
 * The server resolves the authoritative shot and derives its placement,
 * duration and emotional prompt before signing a short-lived quote. A paid
 * request can therefore never smuggle in price, ownership or an arbitrary
 * Timeline range.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { StoryAudioAsset } from "../../drizzle/schema";
import { canonicalJsonStringify } from "../../shared/canonicalJson";
import { fromYuan, toYuan } from "../../shared/computeMoney";
import {
  STORY_TIMELINE_FPS,
  type StoryTimelineItem,
} from "../../shared/storyMaterial";
import {
  buildTimelineLayout,
  resolveTimelineFrame,
} from "../../shared/timelineLayout";
import type { VisualEditOperationRef } from "../../shared/visualEditReceipt";
import { ENV } from "../_core/env";
import {
  loadOwnedStory,
  loadOwnedStoryTimelineEnvelope,
} from "../persistence/storyVisualPersistence";
import {
  listOperationProviderAttempts,
  recordOperationProviderAttempt,
  reserveForOperation,
  settleOperation,
} from "./computeLedger";
import { findReusableReadyStoryAudioAsset } from "./storyAudioAssets";
import {
  materializeRemoteAudio,
  type MaterializeRemoteAudioInput,
} from "./storyAudioImport";
import {
  generateStoryAudio302,
  requireStoryAudioService,
  StoryAudio302Error,
  type GeneratedStoryAudioKind,
  type StoryAudio302Result,
} from "./storyAudio302";
import {
  insertGeneratedAudioClipForStory,
  type TimelineMediaCommandResult,
} from "./timelineAudioEditing";
import { findDurableTimelineMediaOperation } from "./timelineMediaOperationLedger";
import { renderContextFromStory } from "../../shared/renderContextPack";
import {
  analyzeVideoWindowForFoley,
  isPlaceholderShotText,
  readTimelineWindowContext,
} from "./timelineWindowContext";
import { syncShotSoundFromGeneratedAudio } from "./shotStoryboardSync";
import { visionChannelConfigured } from "./visionChannel";

const OPERATION_TYPE = "audio.scene-generation";
const QUOTE_TTL_MS = 15 * 60 * 1_000;
const PREPARED_RECOVERY_GRACE_MS = 10 * 60 * 1_000;
const PRICE_VERSION = "scene-audio-302-cny-v2";
function maxCostMinor(
  kind: GeneratedStoryAudioKind,
  durationFrames: number
): number {
  if (kind !== "music") return fromYuan(0.06);
  if (/^music-/i.test(ENV.audio302MusicModel.trim())) {
    return fromYuan(0.15);
  }
  const providerSeconds = Math.min(
    300,
    Math.max(10, Math.ceil(durationFrames / STORY_TIMELINE_FPS))
  );
  return fromYuan(providerSeconds * 0.01);
}

type StoryRecord = Record<string, unknown>;

export type StorySceneAudioContext = {
  creationEmotion?: CreationEmotionSnapshot;
  /** 渲染前信息包：本镜台词、前后镜音乐衔接、全片位置。 */
  dialogue?: string;
  previousShotMusic?: string;
  nextShotMusic?: string;
  filmPosition?: string;
  timelineWindowSummary?: string;
  activeVideoSummary?: string;
  emotionTargets?: string[];
  emotionSequence?: Array<{ startFrame: number; durationFrames: number; emotion: CreationEmotionSnapshot }>;
  stableShotId: string;
  shotNo: number;
  endShotNo: number;
  startFrame: number;
  durationFrames: number;
  emotionSummary: string;
  sceneSummary: string;
  actionSummary: string;
  soundSummary: string;
};

export type StorySceneAudioScope = "clip" | "shot" | "from-shot" | "story" | "book";

type SceneAudioQuoteClaims = {
  version: 1;
  userId: number;
  storyId: number;
  kind: GeneratedStoryAudioKind;
  targetFrame: number;
  scope: StorySceneAudioScope;
  intent: string;
  trackId?: string;
  replaceClipId?: string;
  bookTarget?: BookModuleTarget & {fingerprint:string};
  context: StorySceneAudioContext;
  promptHash: string;
  provider: string;
  model: string;
  maxCostMinor: number;
  priceVersion: string;
  requestedAt: number;
  expiresAt: number;
};

export type StorySceneAudioQuote = {
  quoteToken: string;
  kind: GeneratedStoryAudioKind;
  context: StorySceneAudioContext;
  prompt: string;
  provider: string;
  model: string;
  currency: "CNY";
  estimatedCny: number;
  expiresAt: number;
};

type AlignedAudioWindow = {
  startOffsetFrames: number;
  durationFrames: number;
  fadeOutFrames: number;
  activeStartSec: number;
  activeEndSec: number;
  visualTimeline?: string;
};

type SceneAudioProvenance = {
  bookTarget?: BookModuleTarget;
  creationEmotion?: CreationEmotionSnapshot;
  emotionSequence?: StorySceneAudioContext["emotionSequence"];
  emotionTargets?: string[];
  kind: "story-scene-audio";
  operationId: string;
  storyId: number;
  stableShotId: string;
  audioKind: GeneratedStoryAudioKind;
  intent: string;
  prompt: string;
  startFrame: number;
  durationFrames: number;
  alignedWindow?: AlignedAudioWindow;
  foleyPrompt?: string;
  provider: string;
  model: string;
  priceVersion: string;
  requestedAt: number;
};

type StoryAudioGenerationDependencies = {
  now: () => number;
  generate: typeof generateStoryAudio302;
  analyzeVideoForFoley?: typeof analyzeVideoWindowForFoley;
  importRemote: (
    input: MaterializeRemoteAudioInput
  ) => ReturnType<typeof materializeRemoteAudio>;
  reserve: typeof reserveForOperation;
  settle: typeof settleOperation;
  recordAttempt: typeof recordOperationProviderAttempt;
  listAttempts: typeof listOperationProviderAttempts;
  insert: typeof insertGeneratedAudioClipForStory;
};

const defaultDependencies: StoryAudioGenerationDependencies = {
  now: Date.now,
  generate: generateStoryAudio302,
  importRemote: materializeRemoteAudio,
  reserve: reserveForOperation,
  settle: settleOperation,
  recordAttempt: recordOperationProviderAttempt,
  listAttempts: listOperationProviderAttempts,
  insert: insertGeneratedAudioClipForStory,
};

function record(value: unknown): StoryRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as StoryRecord)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

function normalizedTimelineItems(value: unknown): StoryTimelineItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw, index) => {
    const item = record(raw);
    const stableShotId = text(item.stableShotId);
    if (!stableShotId) return [];
    const durationFrames = positiveInteger(item.durationFrames, 90);
    return [
      {
        ...(item as StoryTimelineItem),
        stableShotId,
        included: item.included !== false,
        position:
          typeof item.position === "number" && Number.isInteger(item.position)
            ? item.position
            : index,
        plannedDurationMs:
          typeof item.plannedDurationMs === "number" &&
          Number.isFinite(item.plannedDurationMs) &&
          item.plannedDurationMs > 0
            ? item.plannedDurationMs
            : Math.round((durationFrames * 1_000) / STORY_TIMELINE_FPS),
        durationFrames,
      },
    ];
  });
}

function extractScriptLineText(raw: unknown, prefix: string): string {
  if (typeof raw !== "string") return "";
  return raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => new RegExp(`^${prefix}(?:描述)?(?:[｜|][^：:]*)?[：:]`, "u").test(l))
    .map(l => l.replace(new RegExp(`^${prefix}(?:描述)?(?:[｜|][^：:]*)?[：:]\\s*`, "u"), "").trim())
    .filter(Boolean)
    .join("；");
}

function joined(values: unknown[], fallback: string): string {
  const unique = Array.from(
    new Set(values.map(text).filter(v => v && !isPlaceholderShotText(v)))
  );
  return unique.join(" · ") || fallback;
}

/** Keep plain legacy prose; in a labelled shot only the selected sound track is a source. */
function audioTrackText(value: string, kind: GeneratedStoryAudioKind) {
  const lines = value.split("\n");
  const labelled = lines.some(line => readShotField(line));
  let include = !labelled;
  const selected = lines.flatMap(line => {
    const field = readShotField(line);
    if (!field) return include ? [line] : [];
    include = field.kind === (kind === "music" ? "music" : "sound");
    return include && field.inline ? [field.inline] : [];
  });
  return (kind === "music" ? selected : selected.map(line => splitSoundSpeechTiming(line).sound)).join("\n").trim();
}

export function resolveStorySceneAudioContext(input: {
  kind?: GeneratedStoryAudioKind;
  timelineItems: unknown;
  storyBody: unknown;
  targetFrame: number;
  stableShotId?: string;
  scope?: StorySceneAudioScope;
  windowDurationFrames?: number;
}): StorySceneAudioContext {
  const items = normalizedTimelineItems(input.timelineItems);
  const layout = buildTimelineLayout(items);
  if (layout.length === 0) {
    throw new Error("当前时间线上还没有镜头，请先添加镜头");
  }
  const scope = input.scope ?? "shot";
  const clampedFrame = Math.max(0, Math.floor(input.targetFrame));
  const explicitRow = input.stableShotId
    ? layout.find(row => row.item.stableShotId === input.stableShotId)
    : undefined;
  let anchorRow = explicitRow;
  if (!anchorRow) {
    if (scope === "story") {
      anchorRow = layout[0];
    } else {
      const resolution = resolveTimelineFrame(layout, clampedFrame);
      if (resolution.kind === "shot") {
        anchorRow = resolution.row;
      } else if (scope === "from-shot" || scope === "clip") {
        anchorRow =
          layout.find(row => row.endFrame > clampedFrame) ??
          layout[layout.length - 1];
      } else {
        throw new Error("当前播放头没有命中镜头，请把播放头移到一个镜头内");
      }
    }
  }
  const body = record(input.storyBody);
  const shots = Array.isArray(body.shots) ? body.shots.map(record) : [];
  const anchorIndex = layout.findIndex(
    row => row.item.stableShotId === anchorRow!.item.stableShotId
  );
  const selectedRows =
    scope === "story"
      ? layout
      : scope === "from-shot"
        ? layout.slice(anchorIndex)
        : [anchorRow!];
  const resolution = { kind: "shot" as const, row: anchorRow! };
  const selectedShots = selectedRows.map(row =>
    (shots.find(
      candidate => text(candidate.stableShotId) === row.item.stableShotId
    ) ??
      shots.find(
        candidate =>
          positiveInteger(candidate.shotNo, -1) === row.item.position + 1
      ) ??
      {})
  );
  const firstRow = selectedRows[0] ?? resolution.row;
  const lastRow = selectedRows.at(-1) ?? resolution.row;
  const firstShot = selectedShots[0] ?? {};
  const lastShot = selectedShots.at(-1) ?? firstShot;
  const creationEmotion = storyEmotion(body);
  const emotionSequence = selectedRows.flatMap(row => {
    const resolved = storyEmotion(body, { shotId: row.item.stableShotId });
    const local = resolved?.layers.filter(layer => layer.scope.kind === "shot") ?? [];
    return local.length ? [{ startFrame: row.startFrame - firstRow.startFrame, durationFrames: row.durationFrames,
      emotion: { schemaVersion: 1 as const, layers: local } }] : [];
  });
  return {
    ...(creationEmotion ? { creationEmotion } : {}),
    ...(emotionSequence.length ? { emotionSequence } : {}),
    ...(creationEmotion || emotionSequence.length ? { emotionTargets: selectedRows.map(row => row.item.stableShotId) } : {}),
    stableShotId: firstRow.item.stableShotId,
    shotNo: positiveInteger(
      firstShot.shotNo,
      Math.max(1, firstRow.item.position + 1)
    ),
    endShotNo: positiveInteger(
      lastShot.shotNo,
      Math.max(1, lastRow.item.position + 1)
    ),
    startFrame: scope === "clip" ? clampedFrame : firstRow.startFrame,
    durationFrames:
      scope === "clip"
        ? Math.max(
            15,
            Math.min(
              (input.kind === "music" ? 300 : 30) * STORY_TIMELINE_FPS,
              Math.round(input.windowDurationFrames ?? 60)
            )
          )
        : lastRow.startFrame + lastRow.durationFrames - firstRow.startFrame,
    emotionSummary: joined(
      selectedShots.flatMap(shot => [
        shot.emotion,
        shot.mood,
        shot.emotionCharge,
        shot.emotionDelta,
        shot.beat,
      ]),
      "克制、贴合叙事"
    ),
    sceneSummary: joined(
      selectedShots.flatMap(shot => {
        const structured = [shot.sceneTitle, shot.location, shot.timeLight, shot.lighting];
        return structured.some(v => !isPlaceholderShotText(v))
          ? structured
          : [shot.promptDraft, extractScriptLineText(shot.scriptText, "画面")];
      }),
      "沿用当前镜头空间"
    ),
    actionSummary: joined(
      selectedShots.flatMap(shot => {
        const structured = [shot.subject, shot.action, shot.performance];
        return structured.some(v => !isPlaceholderShotText(v))
          ? structured
          : [shot.videoPrompt, shot.cameraMove, extractScriptLineText(shot.scriptText, "视频")];
      }),
      "跟随当前镜头动作"
    ),
    soundSummary: joined(
      selectedShots.flatMap(shot => [shot.sound, shot.soundBridge])
        .map(value => input.kind ? audioTrackText(text(value), input.kind) : value),
      "无额外声音说明"
    ),
  };
}

export function composeStorySceneAudioPrompt(input: {
  kind: GeneratedStoryAudioKind;
  context: StorySceneAudioContext;
  intent?: string;
}): string {
  const duration = Math.max(
    0.5,
    input.context.durationFrames / STORY_TIMELINE_FPS
  ).toFixed(1);
  const rawIntent = text(input.intent);
  const intent = rawIntent || "服从镜头情绪，不喧宾夺主";
  const soundTiming = (snapshot?: CreationEmotionSnapshot) => storyboardEmotionBrief(snapshot)?.flatMap(layer =>
    layer.beats.flatMap(beat => beat.suggestions.sound ? [beat.stage + " · " + beat.suggestions.sound] : [])).join(" / ");
  if (input.kind === "music") {
    const isBook = input.context.stableShotId.startsWith("book:");
    const MAX_MUSIC_PROMPT_CHARS = 3_600;
    const clip = (val: string | undefined, max: number) => {
      const s = text(val);
      return s.length <= max ? s : `${s.slice(0, max - 1).trim()}…`;
    };
    const header = "Instrumental cinematic underscore only; no vocals and no spoken words.";
    const footer = "Support the selected story range without overpowering narration. Use a clean beginning and a natural ending suitable for editing.";
    if (isBook) {
      const facts = [
        `Duration: ${duration} seconds.`,
        `Emotional direction: ${input.context.emotionSummary}.`,
        `Creator request: ${intent}.`,
        `Scene: ${input.context.sceneSummary}.`,
        `On-screen action: ${input.context.actionSummary}.`,
        `Sound direction: ${input.context.soundSummary}.`,
        compileCreationEmotion(input.context.creationEmotion, "music"),
      ]
        .filter(Boolean)
        .join(" ");
      return `${header} ${facts} ${footer}`;
    }
    const coreFacts = [
      `Duration: ${duration} seconds.`,
      `Creator request: ${intent}.`,
      `Emotional direction: ${clip(input.context.emotionSummary, 220)}.`,
      input.context.filmPosition ? `全片位置：${clip(input.context.filmPosition, 80)}.` : "",
      input.context.previousShotMusic ? `前一镜音乐衔接：${clip(input.context.previousShotMusic, 140)}.` : "",
      input.context.nextShotMusic ? `后一镜音乐衔接：${clip(input.context.nextShotMusic, 140)}.` : "",
      compileCreationEmotion(input.context.creationEmotion, "music"),
      ...(input.context.emotionSequence ?? []).map(step =>
        `仅在 ${(step.startFrame / STORY_TIMELINE_FPS).toFixed(1)}–${((step.startFrame + step.durationFrames) / STORY_TIMELINE_FPS).toFixed(1)} 秒使用本镜变化：${compileCreationEmotion(step.emotion, "music")}`),
    ].filter(Boolean);
    const secondaryFacts = [
      input.context.dialogue ? `Dialogue (do not sing or speak it): ${clip(input.context.dialogue, 400)}.` : "",
      `Scene: ${clip(input.context.sceneSummary, 320)}.`,
      `On-screen action: ${clip(input.context.actionSummary, 320)}.`,
      `Sound direction: ${clip(input.context.soundSummary, 240)}.`,
      input.context.timelineWindowSummary ? `同期时间轴信息：${clip(input.context.timelineWindowSummary, 500)}.` : "",
    ].filter(Boolean);
    const full = `${header} ${[...coreFacts, ...secondaryFacts].join(" ")} ${footer}`;
    if (full.length <= MAX_MUSIC_PROMPT_CHARS) return full;
    const budget = Math.max(200, MAX_MUSIC_PROMPT_CHARS - header.length - footer.length - 2);
    const packed = [...coreFacts, ...secondaryFacts].join(" ").slice(0, budget);
    const cut = Math.max(
      packed.lastIndexOf("。"),
      packed.lastIndexOf("."),
      packed.lastIndexOf("；"),
      packed.lastIndexOf(" ")
    );
    const trimmed = (cut >= Math.floor(budget * 0.7) ? packed.slice(0, cut + 1) : packed).trim();
    return `${header} ${trimmed} ${footer}`;
  }

  // ElevenLabs text-to-sound-v2 enforces a hard 450-char limit on `text`.
  // Omit music-bridging/dialogue tails, drop generic placeholders, and deduplicate.
  const MAX_SOUND_PROMPT_CHARS = 420;
  const trimAtBoundary = (value: string, maxChars: number): string => {
    const clean = value.trim();
    if (clean.length <= maxChars) return clean;
    const slice = clean.slice(0, maxChars);
    const floor = Math.floor(maxChars * 0.6);
    const cut = Math.max(
      slice.lastIndexOf("。"),
      slice.lastIndexOf("."),
      slice.lastIndexOf("，"),
      slice.lastIndexOf(","),
      slice.lastIndexOf(" ")
    );
    return (cut >= floor ? slice.slice(0, cut + 1) : slice).trim();
  };
  const specificSound =
    input.context.soundSummary && input.context.soundSummary !== "无额外声音说明"
      ? text(input.context.soundSummary)
      : "";
  const specificScene =
    input.context.sceneSummary && input.context.sceneSummary !== "沿用当前镜头空间"
      ? text(input.context.sceneSummary)
      : "";
  const specificAction =
    input.context.actionSummary && input.context.actionSummary !== "跟随当前镜头动作"
      ? text(input.context.actionSummary)
      : "";
  const primaryRequest = rawIntent || specificSound || intent;
  const duplicateSound =
    specificSound &&
    primaryRequest.replace(/[\s。.，,]+/g, "") === specificSound.replace(/[\s。.，,]+/g, "");
  const header =
    input.kind === "ambience"
      ? "Seamless loopable environmental ambience; no music or speech."
      : "Focused synchronized sound effect; no music or speech.";
  const footer =
    input.kind === "ambience"
      ? "Stable perspective."
      : "Clean mix-ready event.";
  const coreParts = [
    `Duration: ${duration}s.`,
    `Sound: ${primaryRequest}.`,
    !duplicateSound && specificSound ? `Direction: ${specificSound}.` : "",
    input.context.emotionSummary ? `Mood: ${input.context.emotionSummary}.` : "",
    specificScene ? `Visual: ${specificScene.slice(0, 120)}.` : "",
    specificAction ? `Action: ${specificAction.slice(0, 120)}.` : "",
    soundTiming(input.context.creationEmotion) || "",
  ].filter(Boolean);
  const full = `${header} ${coreParts.join(" ")} ${footer}`.replace(/\s+/g, " ").trim();
  if (full.length <= MAX_SOUND_PROMPT_CHARS) return full;
  const budget = Math.max(40, MAX_SOUND_PROMPT_CHARS - header.length - footer.length - 2);
  return `${header} ${trimAtBoundary(coreParts.join(" "), budget)} ${footer}`.trim();
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function quoteSigningKey(): string {
  const key = ENV.cookieSecret || ENV.api302Key;
  if (!key && ENV.isProduction) {
    throw new Error("服务器尚未配置声音报价签名密钥");
  }
  return key || "local-story-audio-generation-quote-key";
}

function encodeQuote(claims: SceneAudioQuoteClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", quoteSigningKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function decodeQuote(token: string): SceneAudioQuoteClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", quoteSigningKey())
    .update(payload)
    .digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as SceneAudioQuoteClaims;
    return parsed?.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

function providerFor(kind: GeneratedStoryAudioKind) {
  const musicModel = ENV.audio302MusicModel.trim();
  return kind === "music"
    ? {
        provider: /^music-/i.test(musicModel)
          ? "302-minimax"
          : "302-elevenlabs",
        model: musicModel,
      }
    : { provider: "302-elevenlabs", model: ENV.audio302SoundModel.trim() };
}

export const readStorySceneAudioContext = currentContext;

async function currentContext(input: {
  kind?: GeneratedStoryAudioKind;
  storyId: number;
  userId: number;
  targetFrame: number;
  stableShotId?: string;
  scope: StorySceneAudioScope;
  windowDurationFrames?: number;
}) {
  if (input.scope === "book") {
    const story = await loadOwnedStory(input);
    if (!story) throw new Error("故事不存在");
    const chapters = await listChapters(input.storyId, input.userId, "all");
    const body = chapters.map(chapter => chapter.blocks.body).join("\n").replace(/!\[[^\]]*\]\([^\n]*\)/g, "").trim();
    if (!body) throw new Error("请先保存书中的文字，再生成音乐");
    return { ...(storyEmotion(story.body) ? { creationEmotion: storyEmotion(story.body) } : {}), stableShotId: "book", shotNo: 0, endShotNo: 0, startFrame: 0, durationFrames: 900,
      emotionSummary: "Follow the mood of the manuscript", sceneSummary: body.slice(0, 1800),
      actionSummary: "Background music for reading", soundSummary: "Instrumental music, no speech" };
  }
  const [story, timeline] = await Promise.all([
    loadOwnedStory({ storyId: input.storyId, userId: input.userId }),
    loadOwnedStoryTimelineEnvelope({
      storyId: input.storyId,
      userId: input.userId,
    }),
  ]);
  if (!story || !timeline) throw new Error("故事或时间线不存在，无法生成声音");
  const context = resolveStorySceneAudioContext({
    timelineItems: timeline.items,
    kind: input.kind,
    storyBody: story.body,
    targetFrame: input.targetFrame,
    stableShotId: input.stableShotId,
    scope: input.scope,
    windowDurationFrames: input.windowDurationFrames,
  });
  // 读取当前这几秒内全部重叠轨道（V1/V2 视频画面与描述、C1 字幕、A1/A2+ 音轨），0 付费调用。
  const windowCtx = await readTimelineWindowContext({
    storyId: input.storyId,
    userId: input.userId,
    startFrame: context.startFrame,
    endFrame: context.startFrame + context.durationFrames,
    timelineItems: timeline.items,
    extensions: timeline.extensions,
    storyBody: story.body,
  });
  if (windowCtx.summary) context.timelineWindowSummary = windowCtx.summary;
  const activeVideoDesc = windowCtx.visuals
    .map(v => [v.visualDescription, v.videoDirection, v.prompt].filter(Boolean).join("｜"))
    .filter(Boolean)
    .join(" / ")
    .slice(0, 300);
  if (activeVideoDesc) context.activeVideoSummary = activeVideoDesc;
  const topVisual = windowCtx.visuals[0];
  if (topVisual) {
    if (context.sceneSummary === "沿用当前镜头空间") {
      const fallbackScene = topVisual.visualDescription || topVisual.prompt;
      if (fallbackScene) context.sceneSummary = fallbackScene.slice(0, 220);
    }
    if (context.actionSummary === "跟随当前镜头动作") {
      const fallbackAction = topVisual.videoDirection || topVisual.prompt;
      if (fallbackAction) context.actionSummary = fallbackAction.slice(0, 220);
    }
  }

  // 渲染前现取信息包：台词、前后镜音乐衔接、全片位置、同期时间轴全轨；报价会带上它。
  const { entry } = renderContextFromStory({
    body: story.body,
    stableShotId: context.stableShotId,
    shotNo: context.shotNo,
    medium: "music",
    creationEmotion: context.creationEmotion,
    timelineWindow: windowCtx.summary || undefined,
  });
  if (entry.shotContext.dialogue) context.dialogue = entry.shotContext.dialogue;
  if (entry.previousShotContext?.music) context.previousShotMusic = entry.previousShotContext.music;
  if (entry.nextShotContext?.music) context.nextShotMusic = entry.nextShotContext.music;
  if (entry.position) {
    const where = entry.position.index != null && entry.position.total != null
      ? `第 ${entry.position.index}/${entry.position.total} 镜`
      : "";
    context.filmPosition = [where, entry.position.stage ? `阶段：${entry.position.stage}` : ""].filter(Boolean).join(" · ");
  }
  return context;
}

type SceneAudioPlacement = {
  startFrame: number;
  durationFrames: number;
};

function placementFromUsage(value: unknown): SceneAudioPlacement | null {
  const placement = record(record(value).placement);
  return Number.isInteger(placement.startFrame) &&
    (placement.startFrame as number) >= 0 &&
    Number.isInteger(placement.durationFrames) &&
    (placement.durationFrames as number) > 0
    ? {
        startFrame: placement.startFrame as number,
        durationFrames: placement.durationFrames as number,
      }
    : null;
}

async function currentPlacement(input: {
  storyId: number;
  userId: number;
  stableShotId: string;
  scope: StorySceneAudioScope;
  targetFrame?: number;
  durationFrames: number;
}): Promise<SceneAudioPlacement | null> {
  if (input.scope === "book") return { startFrame: 0, durationFrames: input.durationFrames };
  if (input.scope === "clip") {
    return {
      startFrame: Math.max(0, Math.floor(input.targetFrame ?? 0)),
      durationFrames: Math.max(15, Math.round(input.durationFrames)),
    };
  }
  const timeline = await loadOwnedStoryTimelineEnvelope({
    storyId: input.storyId,
    userId: input.userId,
  });
  if (!timeline) return null;
  const layout = buildTimelineLayout(normalizedTimelineItems(timeline.items));
  const rowIndex = layout.findIndex(
    candidate =>
      candidate.item.included !== false &&
      candidate.item.stableShotId === input.stableShotId
  );
  if (rowIndex < 0) return null;
  const selectedRows =
    input.scope === "story"
      ? layout
      : input.scope === "from-shot"
        ? layout.slice(rowIndex)
        : [layout[rowIndex]];
  const first = selectedRows[0];
  const last = selectedRows.at(-1);
  return first && last
    ? {
        startFrame: first.startFrame,
        durationFrames: last.startFrame + last.durationFrames - first.startFrame,
      }
    : null;
}

export async function quoteStorySceneAudio(input: {
  storyId: number;
  userId: number;
  kind: GeneratedStoryAudioKind;
  targetFrame: number;
  stableShotId?: string;
  scope?: StorySceneAudioScope;
  trackId?: string;
  windowDurationFrames?: number;
  replaceClipId?: string;
  intent?: string;
  bookTarget?: BookModuleTarget;
  soundEffectSeconds?: number;
  now?: () => number;
}): Promise<StorySceneAudioQuote> {
  requireStoryAudioService();
  const intent = text(input.intent).slice(0, 800);
  const scope = input.scope ?? "shot";
  if (input.bookTarget && scope !== "book") throw new Error("模块音乐必须在书中生成");
  const source = input.bookTarget ? await resolveBookModuleSource({...input,...input.bookTarget}) : null;
  const effect = Boolean(source && input.kind === "sfx");
  const rawSeconds = source?.sound
    ? (source.sound.endFrame - source.sound.startFrame) / STORY_TIMELINE_FPS
    : input.soundEffectSeconds ?? (effect ? 10 : 30);
  const seconds = effect && source?.sound
    ? Math.min(30, Math.max(0.5, rawSeconds))
    : rawSeconds;
  if (input.soundEffectSeconds !== undefined && (!effect || !Number.isInteger(seconds) || seconds < 1 || seconds > 30))
    throw new Error("书稿音效时长须为 1 至 30 秒");
  if (effect && (source?.image || source?.parts?.some(part => part.image))) throw new Error("请选择文字音效提示词");
  const context: StorySceneAudioContext = source ? {
    stableShotId: `book:${input.bookTarget!.chapterId}:${input.bookTarget!.moduleId}`, shotNo:0,endShotNo:0,startFrame:source.sound?.startFrame ?? 0,durationFrames:Math.round(seconds * STORY_TIMELINE_FPS),
    emotionSummary:source.musicContext?.emotion.slice(0, 600) || (source.parts ? "Follow the mood of the selected modules" : "Follow the mood of the selected module"),
    sceneSummary: source.sound ? [source.sound.title, source.sound.content,
      `镜内 ${source.sound.startFrame / STORY_TIMELINE_FPS}–${source.sound.endFrame / STORY_TIMELINE_FPS} 秒`].join(" · ") :
      audioTrackText(await describeBookModule(source), input.kind).slice(0, source.parts ? undefined : 1800),
    actionSummary:source.musicContext?.action.slice(0, 1000) || (effect ? "Follow the timing in this passage" : source.parts ? "Background music inspired only by the selected modules" : "Background music inspired only by this module"),
    soundSummary:effect
      ? (source.sound?.content || "Use the sound described in the selected passage, no music or speech")
      : "Instrumental music, no speech"
  } : await currentContext({ ...input, scope });
  if (source) {
    const emotionStory = await loadOwnedStory(input);
    const target = input.bookTarget!;
    const creationEmotion = bookModuleEmotion(emotionStory?.body, target.chapterId, target.moduleIds ?? [target.moduleId]);
    if (creationEmotion) context.creationEmotion = creationEmotion;
  }
  const prompt = composeStorySceneAudioPrompt({
    kind: input.kind,
    context,
    intent,
  });
  if (prompt.length > 10_000) throw new Error("所选素材过长，请减少模块后再生成音乐");
  const { provider, model } = providerFor(input.kind);
  if (!model || !/^[\w.+-]+$/i.test(model)) {
    throw new Error("302 声音模型尚未配置或配置无效");
  }
  const requestedAt = (input.now ?? Date.now)();
  const claims: SceneAudioQuoteClaims = {
    version: 1,
    userId: input.userId,
    storyId: input.storyId,
    kind: input.kind,
    targetFrame: Math.max(0, Math.floor(input.targetFrame)),
    scope,
    intent,
    ...(input.trackId ? { trackId: input.trackId } : {}),
    ...(input.replaceClipId ? { replaceClipId: input.replaceClipId } : {}),
    context,
    bookTarget: source ? {...input.bookTarget!,fingerprint:source.fingerprint} : undefined,
    promptHash: sha256(prompt),
    provider,
    model,
    maxCostMinor: maxCostMinor(input.kind, context.durationFrames),
    priceVersion: PRICE_VERSION,
    requestedAt,
    expiresAt: requestedAt + QUOTE_TTL_MS,
  };
  return {
    quoteToken: encodeQuote(claims),
    kind: input.kind,
    context,
    prompt,
    provider,
    model,
    currency: "CNY",
    estimatedCny: toYuan(claims.maxCostMinor),
    expiresAt: claims.expiresAt,
  };
}

export type GenerateStorySceneAudioResult =
  | {
      status: "ready";
      assetId: number;
      timeline: TimelineMediaCommandResult | null;
      replayed: boolean;
    }
  | { status: "pending" | "submission-unknown" | "error"; message: string };

/** Download attempts of one provider result before we refund it. */
export const STORY_AUDIO_MAX_DOWNLOAD_ATTEMPTS = 3;
const RETRYABLE_AUDIO_DOWNLOAD_FAILURES = new Set([
  "download-failed",
  "dns-failed",
  "dns-empty",
  "resolved-not-public",
  "upstream-status",
]);

/** Network-type failures where the provider result is likely still fetchable. */
export function isRetryableAudioDownloadFailure(code: string): boolean {
  return RETRYABLE_AUDIO_DOWNLOAD_FAILURES.has(code);
}

function importOperationId(operationId: string): string {
  return `scene-audio-${sha256(operationId).slice(0, 48)}`;
}

async function insertGeneratedAsset(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  claims: SceneAudioQuoteClaims;
  placement: SceneAudioPlacement;
  asset: StoryAudioAsset;
  alignedWindow?: AlignedAudioWindow;
  insert: typeof insertGeneratedAudioClipForStory;
}): Promise<TimelineMediaCommandResult | null> {
  if (input.claims.scope === "book") return null;
  const isClipScope = input.claims.scope === "clip";
  const rawAligned =
    isClipScope
      ? undefined
      : input.alignedWindow ??
        ((input.asset.provenance as { alignedWindow?: AlignedAudioWindow } | null)
          ?.alignedWindow ?? undefined);
  const startOffset =
    rawAligned && Number.isFinite(rawAligned.startOffsetFrames)
      ? Math.max(0, Math.min(input.placement.durationFrames - 1, Math.round(rawAligned.startOffsetFrames)))
      : 0;
  const remainingFrames = Math.max(1, input.placement.durationFrames - startOffset);
  const alignedDur =
    rawAligned && Number.isFinite(rawAligned.durationFrames)
      ? Math.min(remainingFrames, Math.max(1, Math.round(rawAligned.durationFrames)))
      : remainingFrames;
  const sourceOutFrame = Math.min(
    alignedDur,
    Math.max(1, input.asset.durationFrames ?? 1)
  );
  const fadeOutFrames =
    rawAligned && Number.isFinite(rawAligned.fadeOutFrames) && rawAligned.fadeOutFrames > 0
      ? Math.min(sourceOutFrame, Math.round(rawAligned.fadeOutFrames))
      : undefined;
  const shouldLinkShot =
    input.claims.kind === "sfx" ||
    (input.claims.kind === "ambience" && input.claims.scope === "shot");
  return input.insert({
    storyId: input.storyId,
    userId: input.userId,
    operation: input.operation,
    kind: input.claims.kind,
    ...(input.claims.trackId ? { trackId: input.claims.trackId } : {}),
    ...(input.claims.replaceClipId ? { replaceClipId: input.claims.replaceClipId } : {}),
    assetId: input.asset.id,
    timelineStartFrame: input.placement.startFrame + startOffset,
    sourceInFrame: 0,
    sourceOutFrame,
    ...(fadeOutFrames ? { fadeOutFrames } : {}),
    ...(shouldLinkShot ? { linkedShotId: input.claims.context.stableShotId } : {}),
  });
}

export async function generateStorySceneAudio(input: {
  storyId: number;
  userId: number;
  operation: VisualEditOperationRef;
  quoteToken: string;
  dependencies?: Partial<StoryAudioGenerationDependencies>;
}): Promise<GenerateStorySceneAudioResult> {
  const dependencies = { ...defaultDependencies, ...input.dependencies };
  const claims = decodeQuote(input.quoteToken);
  if (!claims) return { status: "error", message: "声音报价无效，请重新确认" };
  const now = dependencies.now();
  if (
    claims.userId !== input.userId ||
    claims.storyId !== input.storyId ||
    claims.priceVersion !== PRICE_VERSION
  ) {
    return { status: "error", message: "声音报价已过期或作用域不匹配" };
  }

  const priorAttempts = await dependencies.listAttempts(
    input.operation.operationId
  );
  const recoveringAcceptedOperation = priorAttempts.length > 0;
  let context: StorySceneAudioContext;
  if (recoveringAcceptedOperation) {
    context = claims.context;
  } else {
    try {
      requireStoryAudioService();
      if (claims.bookTarget) {
        const source = await resolveBookModuleSource({...claims.bookTarget,storyId:input.storyId,userId:input.userId});
        if (source.fingerprint !== claims.bookTarget.fingerprint) throw new Error("原模块已修改，请重新确认音乐生成");
        const emotionStory = await loadOwnedStory(input);
        const target = claims.bookTarget;
        const creationEmotion = bookModuleEmotion(emotionStory?.body, target.chapterId, target.moduleIds ?? [target.moduleId]);
        const { creationEmotion: _oldEmotion, ...facts } = claims.context;
        context = { ...facts, ...(creationEmotion ? { creationEmotion } : {}) };
      } else context = await currentContext({
        storyId: input.storyId,
        userId: input.userId,
        targetFrame: claims.targetFrame,
        stableShotId: claims.context.stableShotId,
        kind: claims.kind,
        scope: claims.scope,
        ...(claims.scope === "clip"
          ? { windowDurationFrames: claims.context.durationFrames }
          : {}),
      });
    } catch (error) {
      return {
        status: "error",
        message: error instanceof Error ? error.message : "镜头上下文不可用",
      };
    }
  }
  const prompt = composeStorySceneAudioPrompt({
    kind: claims.kind,
    context,
    intent: claims.intent,
  });
  const stripVolatileWindow = (ctx: StorySceneAudioContext) => {
    const { timelineWindowSummary: _w, activeVideoSummary: _v, ...rest } = ctx;
    return rest;
  };
  const promptForHash =
    claims.kind === "music"
      ? composeStorySceneAudioPrompt({
          kind: claims.kind,
          context: {
            ...context,
            ...(claims.context.timelineWindowSummary
              ? { timelineWindowSummary: claims.context.timelineWindowSummary }
              : { timelineWindowSummary: undefined }),
          },
          intent: claims.intent,
        })
      : prompt;
  const provider = recoveringAcceptedOperation
    ? { provider: claims.provider, model: claims.model }
    : providerFor(claims.kind);
  if (
    canonicalJsonStringify(stripVolatileWindow(context)) !==
      canonicalJsonStringify(stripVolatileWindow(claims.context)) ||
    sha256(promptForHash) !== claims.promptHash ||
    provider.provider !== claims.provider ||
    provider.model !== claims.model ||
    maxCostMinor(claims.kind, context.durationFrames) !== claims.maxCostMinor
  ) {
    return { status: "error", message: "镜头或声音方案已经更新，请重新确认" };
  }

  const requestHash = sha256(
    canonicalJsonStringify({
      operationType: OPERATION_TYPE,
      storyId: input.storyId,
      kind: claims.kind,
      context,
      promptHash: claims.promptHash,
      provider: claims.provider,
      model: claims.model,
      priceVersion: claims.priceVersion,
    })
  );
  const provenance: SceneAudioProvenance = {
    kind: "story-scene-audio",
    ...(claims.bookTarget?.shotSound && { bookTarget: claims.bookTarget }),
    ...(context.creationEmotion ? { creationEmotion: context.creationEmotion } : {}),
    ...(context.emotionSequence ? { emotionSequence: context.emotionSequence } : {}),
    ...(context.emotionTargets ? { emotionTargets: context.emotionTargets } : {}),
    operationId: input.operation.operationId,
    storyId: input.storyId,
    stableShotId: context.stableShotId,
    audioKind: claims.kind,
    intent: claims.intent,
    prompt,
    startFrame: context.startFrame,
    durationFrames: context.durationFrames,
    provider: claims.provider,
    model: claims.model,
    priceVersion: claims.priceVersion,
    requestedAt: claims.requestedAt,
  };
  const reservation = await dependencies.reserve({
    userId: input.userId,
    operationId: input.operation.operationId,
    operationType: OPERATION_TYPE,
    requestHash,
    maxCostMinor: claims.maxCostMinor,
    storyId: input.storyId,
    quoteExpiresAt: new Date(claims.expiresAt),
    now: new Date(now),
  });
  if (reservation.outcome === "conflict") {
    return { status: "error", message: "这个生成操作已用于另一段声音" };
  }
  if (reservation.outcome === "insufficient_balance") {
    return {
      status: "error",
      message: `算力余额不足，需要 ${formatComputeQuote(toYuan(reservation.requiredMinor))}`,
    };
  }
  if (reservation.outcome === "no_trusted_max_cost") {
    return { status: "error", message: "声音费用上界不可用" };
  }
  if (reservation.outcome === "quote_expired") {
    return { status: "error", message: "声音报价已过期，请重新确认" };
  }

  if (reservation.outcome === "replayed") {
    const asset = await findReusableReadyStoryAudioAsset({
      scope: { storyId: input.storyId, userId: input.userId },
      sourceKind: "tts",
      sourceKey: input.operation.operationId,
    });
    const attempts = priorAttempts;
    if (asset) {
      const succeeded = [...attempts]
        .reverse()
        .find(attempt => attempt.status === "succeeded");
      const timelineEnvelope = await loadOwnedStoryTimelineEnvelope({
        storyId: input.storyId,
        userId: input.userId,
      });
      const insertionCommitted = Boolean(
        timelineEnvelope &&
          findDurableTimelineMediaOperation(
            timelineEnvelope.extensions,
            input.operation
          )
      );
      const placement = insertionCommitted
        ? placementFromUsage(succeeded?.usage)
        : await currentPlacement({
            storyId: input.storyId,
            userId: input.userId,
            stableShotId: claims.context.stableShotId,
            targetFrame: claims.targetFrame,
            durationFrames: claims.context.durationFrames,
            scope: claims.scope,
          });
      if (!placement) {
        return {
          status: "error",
          message: "声音已经生成，但原镜头已被删除，未自动写入时间线",
        };
      }
      const timeline = await insertGeneratedAsset({
        storyId: input.storyId,
        userId: input.userId,
        operation: input.operation,
        claims,
        placement,
        asset,
        insert: dependencies.insert,
      });
      if (timeline?.status === "error") {
        return { status: "error", message: timeline.error };
      }
      if (reservation.status !== "settled") {
        await dependencies.recordAttempt({
          operationId: input.operation.operationId,
          attemptIndex: 1,
          provider: claims.provider,
          model: claims.model,
          status: "succeeded",
          costMinor: claims.maxCostMinor,
          usage: { ...provenance, assetId: asset.id, placement },
        });
        await dependencies.settle({
          operationId: input.operation.operationId,
          outcome: {
            kind: "succeeded",
            verifiedCostMinor: claims.maxCostMinor,
          },
        });
      }
      return {
        status: "ready",
        assetId: asset.id,
        timeline,
        replayed: true,
      };
    }
    if (reservation.status === "submission_unknown") {
      return {
        status: "submission-unknown",
        message: "上一次声音请求结果未知，已保留预占且不会自动重试",
      };
    }
    if (
      reservation.status === "released" ||
      reservation.status === "exception"
    ) {
      return { status: "error", message: "这次声音生成已经结束，请重新发起" };
    }
    const submitted = [...attempts]
      .reverse()
      .find(attempt => attempt.status === "submitted");
    const usage = submitted?.usage as Record<string, unknown> | null;
    const providerAudioUrl =
      typeof usage?.providerAudioUrl === "string"
        ? usage.providerAudioUrl
        : null;
    if (providerAudioUrl) {
      return continueWithProviderResult({
        input,
        claims,
        provenance,
        providerResult: {
          provider: claims.provider as StoryAudio302Result["provider"],
          model: claims.model,
          source: { kind: "url", url: providerAudioUrl },
        },
        dependencies,
        replayed: true,
        priorDownloadFailures:
          typeof usage?.downloadFailures === "number"
            ? usage.downloadFailures
            : 0,
      });
    }
    const lastAttempt =
      submitted ??
      [...attempts].reverse().find(attempt => attempt.status === "prepared");
    const attemptedAt = lastAttempt
      ? new Date(lastAttempt.updatedAt ?? lastAttempt.createdAt).getTime()
      : Number.NaN;
    if (
      lastAttempt &&
      Number.isFinite(attemptedAt) &&
      now - attemptedAt >= PREPARED_RECOVERY_GRACE_MS
    ) {
      const message =
        "上一次声音请求可能已经提交，但结果未能确认；已冻结操作且不会自动重试";
      await dependencies.recordAttempt({
        operationId: input.operation.operationId,
        attemptIndex: 1,
        provider: claims.provider,
        model: claims.model,
        status: "submission_unknown",
        usage: provenance,
      });
      await dependencies.settle({
        operationId: input.operation.operationId,
        outcome: { kind: "submission_unknown" },
        reason: message,
      });
      return { status: "submission-unknown", message };
    }
    return { status: "pending", message: "这段声音正在生成，请勿重复提交" };
  }

  let effectivePrompt = prompt;
  let effectiveDurationSeconds = context.durationFrames / STORY_TIMELINE_FPS;
  let alignedWindow: AlignedAudioWindow | undefined;
  let timelineWindowSummary = context.timelineWindowSummary;

  if (
    (claims.kind === "sfx" || claims.kind === "ambience") &&
    claims.scope !== "book"
  ) {
    try {
      const [storyRow, tlRow] = await Promise.all([
        loadOwnedStory({ storyId: input.storyId, userId: input.userId }),
        loadOwnedStoryTimelineEnvelope({ storyId: input.storyId, userId: input.userId }),
      ]);
      if (storyRow && tlRow) {
        const winCtx = await readTimelineWindowContext({
          storyId: input.storyId,
          userId: input.userId,
          startFrame: context.startFrame,
          endFrame: context.startFrame + context.durationFrames,
          timelineItems: tlRow.items,
          extensions: tlRow.extensions,
          storyBody: storyRow.body,
        });
        if (winCtx.summary) timelineWindowSummary = winCtx.summary;
        const canAnalyzeVideo =
          Boolean(winCtx.primaryLocalVideo) &&
          (Boolean(dependencies.analyzeVideoForFoley) ||
            (process.env.VITEST !== "true" && visionChannelConfigured()));
        if (canAnalyzeVideo && winCtx.primaryLocalVideo) {
          const shotDurationSec = context.durationFrames / STORY_TIMELINE_FPS;
          const analyzer = dependencies.analyzeVideoForFoley ?? analyzeVideoWindowForFoley;
          const analysis = await analyzer({
            localVideoPath: winCtx.primaryLocalVideo.localVideoPath,
            sourceStartSec: winCtx.primaryLocalVideo.sourceStartSec,
            sourceEndSec: winCtx.primaryLocalVideo.sourceEndSec,
            shotDurationSec,
            soundBrief: claims.intent || context.soundSummary,
            timelineWindowSummary: winCtx.summary,
            kind: claims.kind,
          });
          if (analysis) {
            effectivePrompt = analysis.foleyPrompt;
            effectiveDurationSeconds = Math.max(
              0.5,
              Math.min(30, analysis.activeEndSec - analysis.activeStartSec)
            );
            const startOffsetFrames = Math.round(
              analysis.activeStartSec * STORY_TIMELINE_FPS
            );
            const alignedDurFrames = Math.max(
              1,
              Math.round(effectiveDurationSeconds * STORY_TIMELINE_FPS)
            );
            const fadeOutFrames =
              analysis.activeEndSec < shotDurationSec - 0.3 ? 15 : 0;
            alignedWindow = {
              startOffsetFrames,
              durationFrames: alignedDurFrames,
              fadeOutFrames,
              activeStartSec: analysis.activeStartSec,
              activeEndSec: analysis.activeEndSec,
              ...(analysis.visualTimeline
                ? { visualTimeline: analysis.visualTimeline }
                : {}),
            };
          }
        }
      }
    } catch {
      // Non-fatal: fall back to text-only Foley compilation with timelineWindowSummary.
    }
  }

  const effectiveProvenance: SceneAudioProvenance = {
    ...provenance,
    ...(alignedWindow ? { alignedWindow, foleyPrompt: effectivePrompt } : {}),
  };

  await dependencies.recordAttempt({
    operationId: input.operation.operationId,
    attemptIndex: 1,
    provider: claims.provider,
    model: claims.model,
    status: "prepared",
    usage: effectiveProvenance,
  });
  let providerResult: StoryAudio302Result;
  try {
    providerResult = await dependencies.generate({
      kind: claims.kind,
      prompt: effectivePrompt,
      durationSeconds: effectiveDurationSeconds,
      timelineWindowSummary,
    });
  } catch (error) {
    const providerError =
      error instanceof StoryAudio302Error
        ? error
        : new StoryAudio302Error(
            "submission_unknown",
            error instanceof Error ? error.message : "声音请求结果未知"
          );
    await dependencies.recordAttempt({
      operationId: input.operation.operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: claims.model,
      status: providerError.outcome,
      usage: effectiveProvenance,
      ...(providerError.outcome === "charged_failure"
        ? { costMinor: claims.maxCostMinor }
        : {}),
    });
    await dependencies.settle({
      operationId: input.operation.operationId,
      outcome:
        providerError.outcome === "submission_unknown"
          ? { kind: "submission_unknown" }
          : providerError.outcome === "charged_failure"
            ? {
                kind: "charged_failure",
                verifiedCostMinor: claims.maxCostMinor,
              }
            : { kind: "not_charged_failure" },
      reason: providerError.message,
    });
    return providerError.outcome === "submission_unknown"
      ? { status: "submission-unknown", message: providerError.message }
      : { status: "error", message: providerError.message };
  }
  await dependencies.recordAttempt({
    operationId: input.operation.operationId,
    attemptIndex: 1,
    provider: claims.provider,
    model: claims.model,
    status: "submitted",
    usage: {
      ...effectiveProvenance,
      providerAudioUrl: providerResult.source.url,
    },
  });
  return continueWithProviderResult({
    input,
    claims,
    provenance: effectiveProvenance,
    providerResult,
    dependencies,
    replayed: false,
  });
}

async function continueWithProviderResult(input: {
  input: {
    storyId: number;
    userId: number;
    operation: VisualEditOperationRef;
  };
  claims: SceneAudioQuoteClaims;
  provenance: SceneAudioProvenance;
  providerResult: StoryAudio302Result;
  dependencies: StoryAudioGenerationDependencies;
  replayed: boolean;
  priorDownloadFailures?: number;
}): Promise<GenerateStorySceneAudioResult> {
  const { claims, dependencies, providerResult, provenance } = input;
  const displayName = `${claims.kind}-SH${String(claims.context.shotNo).padStart(2, "0")}.mp3`;
  const common = {
    scope: { storyId: input.input.storyId, userId: input.input.userId },
    operationId: importOperationId(input.input.operation.operationId),
    sourceKind: "tts" as const,
    displayName,
    sourceKey: input.input.operation.operationId,
    mediaKind: claims.kind,
    provenance,
  };
  const providerAudioUrl = providerResult.source.url;
  const imported = await dependencies.importRemote({
    ...common,
    url: providerAudioUrl,
  });
  if (imported.status !== "ready") {
    const downloadFailures = (input.priorDownloadFailures ?? 0) + 1;
    if (isRetryableAudioDownloadFailure(imported.failureCode)) {
      if (downloadFailures < STORY_AUDIO_MAX_DOWNLOAD_ATTEMPTS) {
        // Keep the paid provider URL and the hold: the next call on the same
        // operation re-downloads it without a second provider submission.
        await dependencies.recordAttempt({
          operationId: input.input.operation.operationId,
          attemptIndex: 1,
          provider: claims.provider,
          model: claims.model,
          status: "submitted",
          usage: {
            ...provenance,
            providerAudioUrl,
            importFailure: imported.failureCode,
            downloadFailures,
          },
        });
        return {
          status: "error",
          message: `声音已生成，但下载到服务器失败（第 ${downloadFailures} 次），可以直接重试，不会重复扣费`,
        };
      }
      // Our side could not fetch a result the provider delivered: refund.
      await dependencies.recordAttempt({
        operationId: input.input.operation.operationId,
        attemptIndex: 1,
        provider: claims.provider,
        model: claims.model,
        status: "not_charged_failure",
        usage: {
          ...provenance,
          providerAudioUrl,
          importFailure: imported.failureCode,
          downloadFailures,
        },
      });
      const message = `声音已生成，但连续 ${downloadFailures} 次下载失败，本次费用已退回`;
      await dependencies.settle({
        operationId: input.input.operation.operationId,
        outcome: { kind: "not_charged_failure" },
        reason: message,
      });
      return { status: "error", message };
    }
    await dependencies.recordAttempt({
      operationId: input.input.operation.operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: claims.model,
      status: "charged_failure",
      costMinor: claims.maxCostMinor,
      usage: {
        ...provenance,
        providerAudioUrl,
        importFailure: imported.failureCode,
      },
    });
    await dependencies.settle({
      operationId: input.input.operation.operationId,
      outcome: {
        kind: "charged_failure",
        verifiedCostMinor: claims.maxCostMinor,
      },
      reason: imported.reason,
    });
    return { status: "error", message: imported.reason };
  }
  const placement = await currentPlacement({
    storyId: input.input.storyId,
    userId: input.input.userId,
    stableShotId: claims.context.stableShotId,
    targetFrame: claims.targetFrame,
    durationFrames: claims.context.durationFrames,
    scope: claims.scope,
  });
  if (!placement) {
    const message = "声音已经生成，但原镜头已被删除，未自动写入时间线";
    await dependencies.recordAttempt({
      operationId: input.input.operation.operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: claims.model,
      status: "charged_failure",
      costMinor: claims.maxCostMinor,
      usage: { ...provenance, assetId: imported.asset.id },
    });
    await dependencies.settle({
      operationId: input.input.operation.operationId,
      outcome: {
        kind: "charged_failure",
        verifiedCostMinor: claims.maxCostMinor,
      },
      reason: message,
    });
    return { status: "error", message };
  }
  await dependencies.recordAttempt({
    operationId: input.input.operation.operationId,
    attemptIndex: 1,
    provider: claims.provider,
    model: claims.model,
    status: "succeeded",
    costMinor: claims.maxCostMinor,
    usage: { ...provenance, assetId: imported.asset.id, placement },
  });
  const timeline = await insertGeneratedAsset({
    storyId: input.input.storyId,
    userId: input.input.userId,
    operation: input.input.operation,
    claims,
    placement,
    asset: imported.asset,
    alignedWindow: provenance.alignedWindow,
    insert: dependencies.insert,
  });
  if (timeline?.status === "error") {
    await dependencies.recordAttempt({
      operationId: input.input.operation.operationId,
      attemptIndex: 1,
      provider: claims.provider,
      model: claims.model,
      status: "charged_failure",
      costMinor: claims.maxCostMinor,
      usage: {
        ...provenance,
        assetId: imported.asset.id,
        placement,
        timelineFailure: timeline.error,
      },
    });
    await dependencies.settle({
      operationId: input.input.operation.operationId,
      outcome: {
        kind: "charged_failure",
        verifiedCostMinor: claims.maxCostMinor,
      },
      reason: timeline.error,
    });
    return { status: "error", message: timeline.error };
  }
  await dependencies.settle({
    operationId: input.input.operation.operationId,
    outcome: { kind: "succeeded", verifiedCostMinor: claims.maxCostMinor },
  });
  if (
    process.env.VITEST !== "true" &&
    claims.scope === "shot" &&
    (claims.kind === "sfx" || claims.kind === "ambience")
  ) {
    await syncShotSoundFromGeneratedAudio({
      storyId: input.input.storyId,
      userId: input.input.userId,
      stableShotId: claims.context.stableShotId,
      soundSummary: claims.intent || provenance.alignedWindow?.visualTimeline || "",
      kind: claims.kind,
    }).catch(() => undefined);
  }
  return {
    status: "ready",
    assetId: imported.asset.id,
    timeline,
    replayed: input.replayed,
  };
}
