import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { STORY_TIMELINE_FPS, timelineOffsetMsToFrames, type StoryTimelineItem } from "../../shared/storyMaterial";
import { normalizeAudioState, type AudioTrackKind } from "../../shared/timelineAudioModel";
import { buildTimelineLayout, effectiveItemVisualLayer, timelineRowVisualPriority } from "../../shared/timelineLayout";
import { compareVisualPriority } from "../../shared/timelineVisualPriority";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { VIDEO_ELEMENT_RULE } from "../../shared/videoMotionPolicy";
import { ENV } from "../_core/env";
import { getStoryVideoTakes, getStoryVideoTimelineSelections } from "../repositories/videos";
import { hasCjkSpeechRisk, sanitizeFoleyEnglishPrompt } from "./sfxPromptCompiler";
import { resolveLocalVideoPathForTake } from "./videoAudioSeparation";
import { invokeVisionJson, visionChannelConfigured } from "./visionChannel";

const runExecFile = promisify(execFile);

export type TimelineWindowVisual = {
  stableShotId: string;
  shotNo: number;
  takeId: number | null;
  prompt: string;
  visualDescription: string;
  videoDirection: string;
  timelineStartSec: number;
  timelineEndSec: number;
  sourceStartSec: number;
  sourceEndSec: number;
  localVideoPath: string | null;
};

export type TimelineWindowSubtitle = {
  fromSec: number;
  toSec: number;
  text: string;
};

export type TimelineWindowAudio = {
  kind: AudioTrackKind;
  fromSec: number;
  toSec: number;
};

export type TimelineWindowContext = {
  startFrame: number;
  endFrame: number;
  durationSec: number;
  visuals: TimelineWindowVisual[];
  primaryLocalVideo: {
    localVideoPath: string;
    sourceStartSec: number;
    sourceEndSec: number;
    takeId: number;
  } | null;
  subtitles: TimelineWindowSubtitle[];
  audio: TimelineWindowAudio[];
  summary: string;
};

export type SampledVideoFrame = {
  sec: number;
  dataUrl: string;
};

export type VideoFoleyAnalysis = {
  visualTimeline: string;
  activeStartSec: number;
  activeEndSec: number;
  foleyPrompt: string;
};

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown, max = 300): string {
  return typeof value === "string"
    ? value
        .replace(/\/api\/[\w./-]+/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
}

function extractScriptField(raw: unknown, prefix: string): string {
  if (typeof raw !== "string") return "";
  return raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => new RegExp(`^${prefix}(?:描述)?(?:[｜|][^：:]*)?[：:]`, "u").test(l))
    .map(l => l.replace(new RegExp(`^${prefix}(?:描述)?(?:[｜|][^：:]*)?[：:]\\s*`, "u"), "").trim())
    .filter(Boolean)
    .join("；");
}

function round1(value: number): number {
  return Number(value.toFixed(1));
}

const PLACEHOLDER_SHOT_TEXTS = new Set([
  "新增镜头",
  "补充镜头",
  "未标",
  "手动添加，等待补充。",
  "手动添加的承接镜头。",
  "承接上一镜，等待补充画面任务。",
  "手动添加，等待补充导演理由。",
]);

/** True when a shot text field is empty or holds an auto-inserted placeholder. */
export function isPlaceholderShotText(value: unknown): boolean {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  return !trimmed || PLACEHOLDER_SHOT_TEXTS.has(trimmed);
}

/**
 * Extract the clean creator-authored visual/motion description from a VideoTake,
 * preferring `promptDirector.engineering.userRequirement` and stripping internal
 * `VIDEO_ELEMENT_RULE` / timing cues / `【渲染前信息包】` boilerplate.
 */
export function extractCleanTakePrompt(
  take: { prompt?: unknown; parameterSnapshot?: unknown } | undefined | null,
  max = 220
): string {
  if (!take) return "";
  const userReq = rec(rec(rec(take.parameterSnapshot).promptDirector).engineering).userRequirement;
  if (typeof userReq === "string" && userReq.trim()) {
    const cleaned = userReq.split("【渲染前信息包】")[0] ?? "";
    const out = str(cleaned, max);
    if (out) return out;
  }
  const raw = typeof take.prompt === "string" ? take.prompt : "";
  if (!raw.trim()) return "";
  const withoutRule = (raw.split("【渲染前信息包】")[0] ?? "")
    .replaceAll(VIDEO_ELEMENT_RULE, "")
    .replace(/Treat the supplied source frames as visual truth\.[\s\S]*$/i, "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => {
      if (!line) return false;
      if (/^同期剪辑参考（片段内秒数）/.test(line)) return false;
      if (/^字幕仅供理解/.test(line)) return false;
      if (/^\d+(?:\.\d+)?[–-]\d+(?:\.\d+)?秒\s/.test(line)) return false;
      return true;
    })
    .join(" ");
  return str(withoutRule, max);
}

function coveredFramesByIntervals(
  start: number,
  end: number,
  intervals: readonly { start: number; end: number }[]
): number {
  const clipped = intervals
    .map(iv => [Math.max(start, iv.start), Math.min(end, iv.end)] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const [s, e] of clipped) {
    if (s > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else if (e > curEnd) {
      curEnd = e;
    }
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return total;
}

function overlapRange(aStart: number, aEnd: number, wStart: number, wEnd: number): [number, number] | null {
  const start = Math.max(aStart, wStart);
  const end = Math.min(aEnd, wEnd);
  return end > start ? [start, end] : null;
}

const AUDIO_LABELS: Record<AudioTrackKind, string> = {
  dialogue: "对白",
  narration: "旁白",
  music: "配乐",
  ambience: "环境声",
  sfx: "音效",
  source: "原声",
};

/**
 * Read ALL overlapping timeline tracks (V1/V2 video & book-shot descriptions,
 * C1 subtitles, A1/A2+ audio tracks) for one exact `[startFrame, endFrame)`
 * window. Zero paid API calls.
 */
export async function readTimelineWindowContext(input: {
  storyId: number;
  userId: number;
  startFrame: number;
  endFrame: number;
  timelineItems: unknown;
  extensions: Record<string, unknown> | undefined;
  storyBody: unknown;
  loadTakes?: typeof getStoryVideoTakes;
  loadSelections?: typeof getStoryVideoTimelineSelections;
}): Promise<TimelineWindowContext> {
  const startFrame = Math.max(0, Math.floor(input.startFrame));
  const endFrame = Math.max(startFrame + 1, Math.floor(input.endFrame));
  const durationSec = round1((endFrame - startFrame) / STORY_TIMELINE_FPS);

  const items = Array.isArray(input.timelineItems)
    ? (input.timelineItems as StoryTimelineItem[]).filter(it => it && it.included !== false)
    : [];
  const layout = buildTimelineLayout(items);
  const shots = Array.isArray(rec(input.storyBody).shots)
    ? (rec(input.storyBody).shots as unknown[]).map(rec)
    : [];

  let takes: Awaited<ReturnType<typeof getStoryVideoTakes>> = [];
  let selections: Awaited<ReturnType<typeof getStoryVideoTimelineSelections>> = [];
  try {
    [takes, selections] = await Promise.all([
      (input.loadTakes ?? getStoryVideoTakes)(input.storyId, input.userId),
      (input.loadSelections ?? getStoryVideoTimelineSelections)(input.storyId, input.userId),
    ]);
  } catch {
    // Best-effort: timeline descriptions, subtitles and audio still work without takes.
  }
  const takesById = new Map(takes.map(t => [t.id, t]));
  const selectedTakeByShot = new Map(selections.map(s => [s.stableShotId, s.takeId]));

  const visuals: TimelineWindowVisual[] = [];
  let primaryLocalVideo: TimelineWindowContext["primaryLocalVideo"] = null;
  let bestLocalPriority: ReturnType<typeof timelineRowVisualPriority> | null = null;
  let bestLocalOverlap = 0;

  // Sort overlapping visual rows in descending visual priority so upper layers
  // (e.g. V2 visualLayer: 1) always win over occluded lower layers (V1 visualLayer: 0).
  const overlappingRows = layout
    .map(row => ({
      row,
      ov: overlapRange(row.startFrame, row.endFrame, startFrame, endFrame),
      priority: timelineRowVisualPriority(row),
      visualLayer: effectiveItemVisualLayer(row.item),
    }))
    .filter((entry): entry is typeof entry & { ov: [number, number] } => entry.ov !== null)
    .sort((a, b) => compareVisualPriority(b.priority, a.priority));

  const acceptedIntervals: Array<{ start: number; end: number; visualLayer: number }> = [];

  for (const { row, ov, priority, visualLayer } of overlappingRows) {
    const rowSpan = ov[1] - ov[0];
    const higherIntervals = acceptedIntervals.filter(iv => iv.visualLayer > visualLayer);
    if (higherIntervals.length > 0 && rowSpan > 0) {
      const covered = coveredFramesByIntervals(ov[0], ov[1], higherIntervals);
      if (covered / rowSpan >= 0.8) {
        continue;
      }
    }
    acceptedIntervals.push({ start: ov[0], end: ov[1], visualLayer });

    const sid = row.item.stableShotId;
    const shot = shots.find(s => str(s.stableShotId) === sid) ?? {};
    const shotNo = typeof shot.shotNo === "number" && shot.shotNo > 0 ? shot.shotNo : row.item.position + 1;
    const cleanSubject = isPlaceholderShotText(shot.subject) ? "" : str(shot.subject, 120);
    const visualDescription =
      str(shot.promptDraft, 220) ||
      str(extractScriptField(shot.scriptText, "画面"), 220) ||
      [cleanSubject, str(shot.location, 80)].filter(Boolean).join("，");
    const videoDirection =
      str(shot.videoPrompt, 200) ||
      str(shot.cameraMove, 180) ||
      str(extractScriptField(shot.scriptText, "视频"), 200) ||
      str(shot.action, 160);

    const recordPrimaryCandidate = (
      localVideoPath: string | null,
      candidate: TimelineWindowContext["primaryLocalVideo"],
      ovFrames: number
    ) => {
      if (!localVideoPath || !candidate) return;
      const prioDiff = bestLocalPriority ? compareVisualPriority(priority, bestLocalPriority) : 1;
      if (prioDiff > 0 || (prioDiff === 0 && ovFrames > bestLocalOverlap)) {
        bestLocalPriority = priority;
        bestLocalOverlap = ovFrames;
        primaryLocalVideo = candidate;
      }
    };

    // Check explicit visualClips first when they replace primary, else primary take.
    const clips = row.item.visualClips ?? [];
    let matchedClip = false;
    for (const clip of clips) {
      const cStart = row.startFrame + timelineOffsetMsToFrames(clip.offsetMs);
      const cEnd = cStart + timelineOffsetMsToFrames(clip.durationMs);
      const cov = overlapRange(cStart, cEnd, startFrame, endFrame);
      if (!cov) continue;
      matchedClip = true;
      const take = takesById.get(clip.takeId);
      const localVideoPath = take ? resolveLocalVideoPathForTake(take) : null;
      const ovFrames = cov[1] - cov[0];
      recordPrimaryCandidate(
        localVideoPath,
        localVideoPath
          ? {
              localVideoPath,
              sourceStartSec: Math.max(0, clip.sourceStartSec),
              sourceEndSec: Math.max(clip.sourceStartSec + 0.5, clip.sourceEndSec),
              takeId: clip.takeId,
            }
          : null,
        ovFrames
      );
      visuals.push({
        stableShotId: sid,
        shotNo,
        takeId: clip.takeId,
        prompt: extractCleanTakePrompt(take, 200),
        visualDescription,
        videoDirection,
        timelineStartSec: round1((cov[0] - startFrame) / STORY_TIMELINE_FPS),
        timelineEndSec: round1((cov[1] - startFrame) / STORY_TIMELINE_FPS),
        sourceStartSec: Math.max(0, clip.sourceStartSec),
        sourceEndSec: Math.max(clip.sourceStartSec + 0.5, clip.sourceEndSec),
        localVideoPath,
      });
    }

    if (!row.item.visualClipsReplacePrimary || !matchedClip) {
      const takeId = row.item.primaryVideoEdit?.takeId ?? selectedTakeByShot.get(sid) ?? null;
      const take = takeId != null ? takesById.get(takeId) : undefined;
      const localVideoPath = take ? resolveLocalVideoPathForTake(take) : null;
      const sStart = Math.max(0, row.item.primaryVideoEdit?.sourceStartSec ?? 0);
      const segDur = (row.endFrame - row.startFrame) / STORY_TIMELINE_FPS;
      const sEnd = Math.max(
        sStart + 0.5,
        row.item.primaryVideoEdit?.sourceEndSec ?? take?.durationSec ?? sStart + segDur
      );
      const ovFrames = ov[1] - ov[0];
      if (localVideoPath && takeId != null) {
        const relStart = (ov[0] - row.startFrame) / STORY_TIMELINE_FPS;
        const relEnd = (ov[1] - row.startFrame) / STORY_TIMELINE_FPS;
        recordPrimaryCandidate(
          localVideoPath,
          {
            localVideoPath,
            sourceStartSec: Math.max(0, sStart + relStart),
            sourceEndSec: Math.min(sEnd, sStart + relEnd),
            takeId,
          },
          ovFrames
        );
      }
      visuals.push({
        stableShotId: sid,
        shotNo,
        takeId,
        prompt: extractCleanTakePrompt(take, 200),
        visualDescription,
        videoDirection,
        timelineStartSec: round1((ov[0] - startFrame) / STORY_TIMELINE_FPS),
        timelineEndSec: round1((ov[1] - startFrame) / STORY_TIMELINE_FPS),
        sourceStartSec: sStart,
        sourceEndSec: sEnd,
        localVideoPath,
      });
    }
  }

  const subtitles: TimelineWindowSubtitle[] = [];
  for (const track of normalizeSubtitleState(input.extensions?.subtitleTracks).tracks) {
    for (const cue of track.cues) {
      const ov = overlapRange(cue.startFrame, cue.startFrame + cue.durationFrames, startFrame, endFrame);
      if (!ov) continue;
      const text = str(cue.text, 160);
      if (!text) continue;
      subtitles.push({
        fromSec: round1((ov[0] - startFrame) / STORY_TIMELINE_FPS),
        toSec: round1((ov[1] - startFrame) / STORY_TIMELINE_FPS),
        text,
      });
    }
  }

  const audio: TimelineWindowAudio[] = [];
  for (const track of normalizeAudioState(input.extensions?.audioTracks).tracks) {
    if (track.muted || track.defaultGain <= 0) continue;
    for (const clip of track.clips) {
      if (clip.muted || clip.gain <= 0) continue;
      const ov = overlapRange(
        clip.timelineStartFrame,
        clip.timelineStartFrame + clip.durationFrames,
        startFrame,
        endFrame
      );
      if (!ov) continue;
      audio.push({
        kind: track.kind,
        fromSec: round1((ov[0] - startFrame) / STORY_TIMELINE_FPS),
        toSec: round1((ov[1] - startFrame) / STORY_TIMELINE_FPS),
      });
    }
  }

  const summaryParts: string[] = [];
  for (const v of visuals.slice(0, 3)) {
    const desc = [v.visualDescription, v.videoDirection].filter(Boolean).join("｜");
    if (desc) {
      summaryParts.push(`画面(${v.timelineStartSec}–${v.timelineEndSec}s): ${desc.slice(0, 180)}`);
    } else if (v.prompt) {
      summaryParts.push(`视频(${v.timelineStartSec}–${v.timelineEndSec}s): ${v.prompt.slice(0, 140)}`);
    }
  }
  if (subtitles.length) {
    summaryParts.push(
      `同期字幕: ${subtitles
        .slice(0, 4)
        .map(s => `${s.fromSec}–${s.toSec}s「${s.text.slice(0, 36)}」`)
        .join(" / ")}`
    );
  }
  if (audio.length) {
    summaryParts.push(
      `同期音轨: ${audio
        .slice(0, 6)
        .map(a => `${AUDIO_LABELS[a.kind]} ${a.fromSec}–${a.toSec}s`)
        .join("、")}`
    );
  }

  return {
    startFrame,
    endFrame,
    durationSec,
    visuals,
    primaryLocalVideo,
    subtitles,
    audio,
    summary: summaryParts.join("；"),
  };
}

/** Extract evenly spaced JPEG frames from a local video window using ffmpeg. */
export async function sampleVideoWindowFrames(input: {
  localVideoPath: string;
  sourceStartSec: number;
  sourceEndSec: number;
  count?: number;
  ffmpegPath?: string;
}): Promise<SampledVideoFrame[]> {
  const count = Math.min(8, Math.max(3, Math.round(input.count ?? 6)));
  const span = Math.max(0.5, input.sourceEndSec - input.sourceStartSec);
  const ffmpegPath = input.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg";
  const dir = await mkdtemp(path.join(os.tmpdir(), "sfx-frames-"));
  try {
    const frames: SampledVideoFrame[] = [];
    for (let i = 0; i < count; i += 1) {
      const ratio = count === 1 ? 0 : i / (count - 1);
      // Avoid seeking right past the final frame EOF.
      const offset = Math.min(span - 0.05, Math.max(0, ratio * span));
      const ts = Math.max(0, input.sourceStartSec + offset);
      const outPath = path.join(dir, `f-${i}.jpg`);
      await runExecFile(
        ffmpegPath,
        [
          "-nostdin",
          "-hide_banner",
          "-loglevel",
          "error",
          "-ss",
          ts.toFixed(3),
          "-i",
          input.localVideoPath,
          "-frames:v",
          "1",
          "-vf",
          "scale='min(512,iw)':-2",
          "-q:v",
          "4",
          "-y",
          outPath,
        ],
        { timeout: 20_000, maxBuffer: 512 * 1024 }
      );
      if (fs.existsSync(outPath)) {
        const bytes = await readFile(outPath);
        if (bytes.byteLength > 0) {
          frames.push({
            sec: round1(offset),
            dataUrl: `data:image/jpeg;base64,${bytes.toString("base64")}`,
          });
        }
      }
    }
    return frames;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const foleyAnalysisCache = new Map<string, VideoFoleyAnalysis>();
const MAX_FOLEY_CACHE_ENTRIES = 64;
const VISION_COOLDOWN_MS = 2 * 60 * 1_000;
let visionCooldownUntil = 0;

function cacheKeyForFoley(input: {
  localVideoPath: string;
  sourceStartSec: number;
  sourceEndSec: number;
  shotDurationSec: number;
  soundBrief: string;
  kind: "sfx" | "ambience";
}): string {
  let mtimeMs = 0;
  try {
    mtimeMs = Math.round(fs.statSync(input.localVideoPath).mtimeMs);
  } catch {
    mtimeMs = 0;
  }
  return createHash("sha256")
    .update(
      JSON.stringify([
        input.localVideoPath,
        mtimeMs,
        round1(input.sourceStartSec),
        round1(input.sourceEndSec),
        round1(input.shotDurationSec),
        input.soundBrief.trim(),
        input.kind,
      ])
    )
    .digest("hex");
}

function parseAnalysisJson(
  rawText: string,
  shotDurationSec: number
): VideoFoleyAnalysis | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  let parsed: Record<string, unknown>;
  try {
    parsed = rec(JSON.parse(cleaned));
  } catch {
    return null;
  }
  const rawPrompt = typeof parsed.foleyPrompt === "string" ? parsed.foleyPrompt : "";
  if (!rawPrompt.trim() || hasCjkSpeechRisk(rawPrompt)) return null;
  const foleyPrompt = sanitizeFoleyEnglishPrompt(rawPrompt, 380);
  if (!foleyPrompt || hasCjkSpeechRisk(foleyPrompt)) return null;

  const rawStart = Number(parsed.activeStartSec);
  const rawEnd = Number(parsed.activeEndSec);
  const activeStartSec = Number.isFinite(rawStart)
    ? round1(Math.min(Math.max(0, shotDurationSec - 0.5), Math.max(0, rawStart)))
    : 0;
  const maxEnd = Math.min(shotDurationSec, activeStartSec + 30);
  const activeEndSec = Number.isFinite(rawEnd)
    ? round1(Math.min(maxEnd, Math.max(activeStartSec + 0.5, rawEnd)))
    : round1(maxEnd);
  const visualTimeline = str(parsed.visualTimeline, 400);
  return {
    visualTimeline,
    activeStartSec,
    activeEndSec,
    foleyPrompt,
  };
}

/**
 * Sample frames from the actual rendered video on the timeline and ask a vision
 * model to align the SFX/ambience active window and English Foley description
 * to the exact seconds where motion, stops, and cuts happen on screen.
 */
export async function analyzeVideoWindowForFoley(input: {
  localVideoPath: string;
  sourceStartSec: number;
  sourceEndSec: number;
  shotDurationSec: number;
  soundBrief: string;
  timelineWindowSummary: string;
  kind: "sfx" | "ambience";
  sampleFramesFn?: typeof sampleVideoWindowFrames;
  visionFn?: typeof invokeVisionJson;
}): Promise<VideoFoleyAnalysis | null> {
  if (!input.localVideoPath || !fs.existsSync(input.localVideoPath)) return null;
  if (!input.visionFn && Date.now() < visionCooldownUntil) return null;
  const fallbackModels = ["gemini-2.5-flash", "gpt-4o-mini", ENV.vision302Model].filter(
    (m, i, arr): m is string => Boolean(m && m.trim()) && arr.indexOf(m) === i
  );
  if (!input.visionFn && !fallbackModels.some(m => visionChannelConfigured(m))) return null;

  const cacheKey = cacheKeyForFoley(input);
  const cached = foleyAnalysisCache.get(cacheKey);
  if (cached) return cached;

  let frames: SampledVideoFrame[] = [];
  try {
    frames = await (input.sampleFramesFn ?? sampleVideoWindowFrames)({
      localVideoPath: input.localVideoPath,
      sourceStartSec: input.sourceStartSec,
      sourceEndSec: input.sourceEndSec,
      count: 6,
    });
  } catch {
    return null;
  }
  if (!frames.length) return null;

  const frameList = frames.map((f, i) => `Frame ${i + 1}: ${f.sec}s`).join(", ");
  const kindRule =
    input.kind === "ambience"
      ? "For ambience, keep the full window unless a hard cut switches to a clearly different environment."
      : "For SFX, trim activeStartSec..activeEndSec tightly to the exact seconds where the physical sound occurs on screen (e.g. if a horse trots 0–3.5s, stops at 4s, holds still 4–8s, and cuts to battlements at 8s, end activeEndSec around 4.5–5.0s so NO stray footsteps/hoofbeats play over still frames or the cut!).";

  const system = `You are a film supervising sound editor and Foley designer analyzing timestamped frames from the ACTUAL rendered video clip (length ${round1(input.shotDurationSec)}s).
Respond with ONLY a strict JSON object:
{"visualTimeline":"short factual description of motion, stops, and hard cuts by second","activeStartSec":0,"activeEndSec":${round1(input.shotDurationSec)},"foleyPrompt":"English-only physical Foley description"}
Rules:
1. Observe the REAL frames carefully: identify exactly when subjects move, stop, or hard-cut to a new angle.
2. ${kindRule}
3. foleyPrompt MUST be pure English ASCII prose (ZERO Chinese/CJK/Kana/Hangul characters), under 360 characters, describing ONLY real-world non-verbal physical sounds synchronized to the active window (tempo, surface, distance, stop, decay).
4. NEVER include speech, dialogue, narration, voice, chanting, singing, music, quotes, or meta-labels (no Duration:, Mood:, Sound:).
5. If narration overlaps the window, keep the Foley restrained and crisp so it sits cleanly underneath voice.`;

  const userText = [
    `Frames in order: ${frameList}.`,
    `Target sound brief: ${input.soundBrief}`,
    input.timelineWindowSummary ? `Other tracks in this window: ${input.timelineWindowSummary}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const imageUrls = frames.map(f => f.dataUrl);

  const cacheResult = (parsed: VideoFoleyAnalysis) => {
    if (foleyAnalysisCache.size >= MAX_FOLEY_CACHE_ENTRIES) {
      const oldest = foleyAnalysisCache.keys().next().value;
      if (oldest) foleyAnalysisCache.delete(oldest);
    }
    foleyAnalysisCache.set(cacheKey, parsed);
    return parsed;
  };

  if (input.visionFn) {
    try {
      const result = await input.visionFn({
        system,
        userText,
        imageUrls,
        preferredProvider: "302",
        requireJsonObject: true,
        maxTokens: 2000,
        timeoutMs: 12_000,
      });
      const parsed = parseAnalysisJson(result.text, input.shotDurationSec);
      return parsed ? cacheResult(parsed) : null;
    } catch {
      return null;
    }
  }

  for (const model of fallbackModels) {
    if (!visionChannelConfigured(model)) continue;
    try {
      const result = await invokeVisionJson({
        system,
        userText,
        imageUrls,
        preferredProvider: "302",
        fallback302Model: model,
        requireJsonObject: true,
        maxTokens: 2000,
        attemptTimeoutMs: 10_000,
        timeoutMs: 12_000,
      });
      const parsed = parseAnalysisJson(result.text, input.shotDurationSec);
      if (parsed) return cacheResult(parsed);
    } catch {
      // Try next fallback 302 vision model.
    }
  }
  visionCooldownUntil = Date.now() + VISION_COOLDOWN_MS;
  return null;
}
