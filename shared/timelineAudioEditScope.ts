import {
  NEW_MUSIC_TRACK_TARGET,
  REPLACE_MUSIC_TRACK_TARGET,
  type AudioTrackKind,
} from "./timelineAudioModel";

export type TimelineAudioGenerationScope = "clip" | "shot" | "from-shot" | "story";

export type AudioEditRangeMode = "spot" | "clip" | "shot" | "from-shot" | "story";

export type AudioMixRange = "from-playhead" | "window" | "clip" | "track";

export type AudioMixOperation =
  | { type: "gain-relative"; multiplier: number }
  | { type: "gain-absolute"; gain: number }
  | { type: "mute"; muted: boolean }
  | { type: "fade"; edge: "in" | "out"; seconds: number };

export type ResolvedAudioMixEdit = {
  kind: "mix-edit";
  trackId: string;
  range: AudioMixRange;
  startFrame: number;
  endFrame?: number;
  operation: AudioMixOperation;
  actionLabel: string;
  summaryLabel: string;
};

export type ResolveAudioEditScopeInput = {
  trackKind: "music" | "ambience" | "sfx";
  trackId: string;
  instruction: string;
  playheadFrame: number;
  selectedClip: {
    id: string;
    timelineStartFrame: number;
    durationFrames: number;
    linkedShotId?: string;
    gain?: number;
  } | null;
  fps?: number;
};

export type ResolvedAudioEditPlan = {
  rangeMode: AudioEditRangeMode;
  scope: TimelineAudioGenerationScope;
  targetFrame: number;
  windowDurationFrames?: number;
  replaceClipId?: string;
  trackId?: string;
  reasonLabel: string;
};

export type ResolvedAudioInlineAction =
  | ResolvedAudioMixEdit
  | { kind: "generate"; plan: ResolvedAudioEditPlan; actionLabel: string };

const WHOLE_STORY_RE =
  /全片|整片|整个故事|整首|整条(?:音乐|配乐|轨)|全部(?:音乐|配乐|重做)|从头到尾/;
const FROM_SHOT_RE =
  /从(?:这(?:边|里|儿|个(?:位置|地方|点))?|此(?:处)?|现在|当前(?:位置|这里)?)?(?:开始|起|往后|以后|之后)|后面|往后|之后|以后|接下来|从这里到结尾|一直到结尾|后半段|剩余部分/;
const LOCAL_HERE_RE = /这边|这里|这儿|此处|这个位置|这个地方|当前位置/;
const CURRENT_SHOT_RE =
  /这一镜|当前镜头|本镜|整镜|这个镜头/;
const SPOT_OR_SECONDS_RE =
  /这\s*[1一]\s*秒|这一秒|这秒|当前这秒|这一刻|这一瞬间|这\s*(\d+(?:\.\d+)?)\s*秒|这里(?:加|补|插|点缀|加上)|此处(?:加|补)/;
const EXPLICIT_SECONDS_RE = /这\s*(\d+(?:\.\d+)?)\s*秒/;
const PURELY_ADDITIVE_RE = /^(?!.*(?:换|改|重做|重配|替换)).*(?:加|叠加|插|点缀|补上)/;
const MUSIC_SEGMENT_RE = /这段|这里|这一段/;

const GENERATION_INTENT_RE =
  /(?:换(?:一[首段版个]|成|掉|个)|重做|重新生成|重配|生成|补(?:齐|一段|个)|加(?:一点|一个|一段)?(?:马蹄|风|雨|鼓|钢琴|弦乐|炮|脚步|关门|音乐|音效|环境))/;
const EXPLICIT_PERCENT_RE =
  /(?:音量|声音)?\s*(?:调到|调成|改到|改成|降到|降至|提到|升到|设为|到)\s*(\d+(?:\.\d+)?)\s*[%％]/;
const UNMUTE_RE = /取消静音|恢复声音|打开声音/;
const MUTE_RE = /静音|关掉|关闭声音|消音|别响|不要声音|去掉声音/;
const FADE_RE = /(淡出|渐弱|慢慢小|淡入|渐强)(?:\s*(\d+(?:\.\d+)?)\s*秒)?/;
const LOWER_GAIN_RE =
  /降低|调低|调小|小一点|小一些|轻一点|轻一些|低一点|低一些|压低|减弱|减小|太吵|有点吵|很吵|太响|太大声|盖过|抢人声|刺耳|音量.{0,4}(?:小|低|降|减)/;
const RAISE_GAIN_RE =
  /提高|调大|调高|大一点|大一些|响一点|重一点|增强|放大|听不清|太小声|太轻|音量.{0,4}(?:大|高|提|增)/;

export function formatTimelineSecond(frame: number, fps = 30): string {
  const safeFps = fps > 0 ? fps : 30;
  const totalSeconds = Math.max(0, Math.floor(frame / safeFps));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatDurationSeconds(frames: number, fps: number): string {
  const safeFps = fps > 0 ? fps : 30;
  return `${Math.max(0.1, frames / safeFps).toFixed(1)}s`;
}

function formatClipRange(
  startFrame: number,
  durationFrames: number,
  fps: number
): string {
  const endFrame = startFrame + Math.max(1, durationFrames);
  return `${formatTimelineSecond(startFrame, fps)}–${formatTimelineSecond(endFrame, fps)}（${formatDurationSeconds(durationFrames, fps)}）`;
}

function clampFrames(frames: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(frames)));
}

function parseSpotFrames(
  text: string,
  fps: number,
  clipDuration: number
): number {
  const secMatch = EXPLICIT_SECONDS_RE.exec(text);
  const parsedSec = secMatch ? Number(secMatch[1]) : NaN;
  if (Number.isFinite(parsedSec)) {
    return clampFrames(
      Math.min(30, Math.max(0.5, parsedSec)) * fps,
      Math.round(0.5 * fps),
      30 * fps
    );
  }
  return clipDuration > 0 && clipDuration <= Math.round(1.2 * fps)
    ? Math.round(1.0 * fps)
    : Math.round(1.5 * fps);
}

export function resolveAudioEditScope(
  input: ResolveAudioEditScopeInput
): ResolvedAudioEditPlan {
  const fps = input.fps && input.fps > 0 ? input.fps : 30;
  const text = input.instruction.trim();
  const clampedPlayhead = Math.max(0, Math.round(input.playheadFrame));
  const clip = input.selectedClip;
  const clipDuration = clip ? Math.max(1, Math.round(clip.durationFrames)) : 0;
  const secondText = formatTimelineSecond(clampedPlayhead, fps);

  // 1. Whole-story cues
  if (WHOLE_STORY_RE.test(text)) {
    return {
      rangeMode: "story",
      scope: "story",
      targetFrame: 0,
      trackId:
        input.trackKind === "music" ? REPLACE_MUSIC_TRACK_TARGET : input.trackId,
      reasonLabel:
        input.trackKind === "music"
          ? "已自动识别范围：整片配乐（替换当前音乐轨）"
          : "已自动识别范围：整个故事",
    };
  }

  // 2. From-here-to-end cues (e.g. "从这边开始", "从这里起", "后面")
  if (FROM_SHOT_RE.test(text)) {
    const startsBeforePlayhead =
      Boolean(clip) &&
      input.trackKind === "music" &&
      clip!.timelineStartFrame < clampedPlayhead;
    return {
      rangeMode: "from-shot",
      scope: "from-shot",
      targetFrame: clampedPlayhead,
      trackId: startsBeforePlayhead ? NEW_MUSIC_TRACK_TARGET : input.trackId,
      reasonLabel: `已自动识别范围：从 ${secondText} 到片尾`,
    };
  }

  // 3. Current-shot cues
  if (CURRENT_SHOT_RE.test(text)) {
    return {
      rangeMode: "shot",
      scope: "shot",
      targetFrame: clampedPlayhead,
      trackId: input.trackId,
      reasonLabel: "已自动识别范围：当前镜头",
    };
  }

  // 4. Explicit 1-second / instant-spot / explicit-seconds cues
  if (SPOT_OR_SECONDS_RE.test(text)) {
    const spotFrames = parseSpotFrames(text, fps, clipDuration);
    const purelyAdditive = PURELY_ADDITIVE_RE.test(text);
    const canReplaceShortSfxClip =
      Boolean(clip) &&
      input.trackKind === "sfx" &&
      clipDuration <= 5 * fps &&
      !purelyAdditive;

    if (canReplaceShortSfxClip && clip) {
      const replaceFrames = clampFrames(clipDuration, Math.round(0.5 * fps), 30 * fps);
      return {
        rangeMode: "clip",
        scope: "clip",
        replaceClipId: clip.id,
        targetFrame: Math.max(0, Math.round(clip.timelineStartFrame)),
        windowDurationFrames: replaceFrames,
        trackId: input.trackId,
        reasonLabel: `已自动识别范围：替换当前片段 ${formatClipRange(
          clip.timelineStartFrame,
          replaceFrames,
          fps
        )}`,
      };
    }

    return {
      rangeMode: "spot",
      scope: "clip",
      targetFrame: clampedPlayhead,
      windowDurationFrames: spotFrames,
      trackId: input.trackId,
      reasonLabel: `已自动识别范围：当前点位 ${secondText}（${formatDurationSeconds(spotFrames, fps)}）`,
    };
  }

  // 5. Default when instruction has no explicit scope keywords
  if (input.trackKind === "sfx" && clip) {
    const windowFrames = clampFrames(clipDuration, Math.round(0.5 * fps), 30 * fps);
    return {
      rangeMode: "clip",
      scope: "clip",
      replaceClipId: clip.id,
      targetFrame: Math.max(0, Math.round(clip.timelineStartFrame)),
      windowDurationFrames: windowFrames,
      trackId: input.trackId,
      reasonLabel: `已自动识别范围：替换当前音效片段 ${formatClipRange(
        clip.timelineStartFrame,
        windowFrames,
        fps
      )}`,
    };
  }

  if (input.trackKind === "ambience" && clip && clipDuration <= 15 * fps) {
    const windowFrames = clampFrames(clipDuration, Math.round(0.5 * fps), 30 * fps);
    return {
      rangeMode: "clip",
      scope: "clip",
      replaceClipId: clip.id,
      targetFrame: Math.max(0, Math.round(clip.timelineStartFrame)),
      windowDurationFrames: windowFrames,
      trackId: input.trackId,
      reasonLabel: `已自动识别范围：替换当前环境声片段 ${formatClipRange(
        clip.timelineStartFrame,
        windowFrames,
        fps
      )}`,
    };
  }

  if (input.trackKind === "music") {
    if (clip && clipDuration < 30 * fps && MUSIC_SEGMENT_RE.test(text)) {
      const windowFrames = clampFrames(clipDuration, Math.round(0.5 * fps), 30 * fps);
      return {
        rangeMode: "clip",
        scope: "clip",
        replaceClipId: clip.id,
        targetFrame: Math.max(0, Math.round(clip.timelineStartFrame)),
        windowDurationFrames: windowFrames,
        trackId: input.trackId,
        reasonLabel: `已自动识别范围：替换当前音乐片段 ${formatClipRange(
          clip.timelineStartFrame,
          windowFrames,
          fps
        )}`,
      };
    }
    if (text && clipDuration >= 10 * fps && LOCAL_HERE_RE.test(text)) {
      return {
        rangeMode: "shot",
        scope: "shot",
        targetFrame: clampedPlayhead,
        trackId: input.trackId,
        reasonLabel: `已自动识别范围：当前位置 ${secondText} 所在镜头`,
      };
    }
    return {
      rangeMode: "story",
      scope: "story",
      targetFrame: 0,
      trackId: REPLACE_MUSIC_TRACK_TARGET,
      reasonLabel: "已自动识别范围：整片配乐（替换当前音乐轨）",
    };
  }

  return {
    rangeMode: "shot",
    scope: "shot",
    targetFrame: clampedPlayhead,
    trackId: input.trackId,
    reasonLabel: "已自动识别范围：当前镜头",
  };
}

function formatMixActionLabel(
  range: AudioMixRange,
  operation: AudioMixOperation,
  secondText: string
): { actionLabel: string; summaryLabel: string } {
  const prefix =
    range === "from-playhead"
      ? `从 ${secondText} `
      : range === "window"
        ? `${secondText} 局部`
        : "";
  if (operation.type === "mute") {
    if (operation.muted) {
      return {
        actionLabel: prefix ? `${prefix}静音` : "静音片段",
        summaryLabel:
          range === "from-playhead"
            ? `已从 ${secondText} 起静音后续音频（0 算力，可 ⌘Z 撤销）`
            : range === "window"
              ? `已将 ${secondText} 局部窗口静音（0 算力，可 ⌘Z 撤销）`
              : "已静音该声音（0 算力，可 ⌘Z 撤销）",
      };
    }
    return {
      actionLabel: prefix ? `${prefix}恢复声音` : "取消静音",
      summaryLabel:
        range === "from-playhead"
          ? `已从 ${secondText} 起恢复后续音频（0 算力，可 ⌘Z 撤销）`
          : "已恢复声音（0 算力，可 ⌘Z 撤销）",
    };
  }
  if (operation.type === "fade") {
    const edgeText = operation.edge === "in" ? "淡入" : "淡出";
    return {
      actionLabel: prefix ? `${prefix}${edgeText}` : `${edgeText} ${operation.seconds}s`,
      summaryLabel: `已设置${edgeText} ${operation.seconds} 秒（0 算力，可 ⌘Z 撤销）`,
    };
  }
  if (operation.type === "gain-absolute") {
    const pct = Math.round(operation.gain * 100);
    return {
      actionLabel: prefix ? `${prefix}调到${pct}%` : `调到 ${pct}%`,
      summaryLabel:
        range === "from-playhead"
          ? `已从 ${secondText} 起把后续音量调到 ${pct}%（0 算力，可 ⌘Z 撤销）`
          : range === "window"
            ? `已把 ${secondText} 局部音量调到 ${pct}%（0 算力，可 ⌘Z 撤销）`
            : `已把音量调到 ${pct}%（0 算力，可 ⌘Z 撤销）`,
    };
  }
  const isLower = operation.multiplier < 1;
  const pct = Math.round(operation.multiplier * 100);
  if (isLower) {
    return {
      actionLabel: prefix ? `${prefix}降音量` : "降低音量",
      summaryLabel:
        range === "from-playhead"
          ? `已从 ${secondText} 起把后续音量降至 ${pct}%（0 算力，可 ⌘Z 撤销）`
          : range === "window"
            ? `已把 ${secondText} 局部音量降至 ${pct}%（0 算力，可 ⌘Z 撤销）`
            : `已将音量降至 ${pct}%（0 算力，可 ⌘Z 撤销）`,
    };
  }
  return {
    actionLabel: prefix ? `${prefix}提音量` : "提高音量",
    summaryLabel:
      range === "from-playhead"
        ? `已从 ${secondText} 起把后续音量提高至 ${pct}%（0 算力，可 ⌘Z 撤销）`
        : range === "window"
          ? `已把 ${secondText} 局部音量提高至 ${pct}%（0 算力，可 ⌘Z 撤销）`
          : `已将音量提高至 ${pct}%（0 算力，可 ⌘Z 撤销）`,
  };
}

function formatGenerateActionLabel(
  trackKind: AudioTrackKind,
  text: string,
  plan: ResolvedAudioEditPlan,
  secondText: string
): string {
  if (!text) {
    return trackKind === "music"
      ? "重做配乐"
      : trackKind === "ambience"
        ? "改环境声"
        : "改音效";
  }
  if (plan.rangeMode === "from-shot") return `从 ${secondText} 重做`;
  if (plan.rangeMode === "clip") return "原位改片段";
  if (plan.rangeMode === "spot") return `${secondText} 补点位`;
  if (plan.rangeMode === "shot") return "改当前镜";
  return "重做整片";
}

function parseMixOperation(text: string): AudioMixOperation | null {
  if (!text || GENERATION_INTENT_RE.test(text)) return null;

  const pctMatch = EXPLICIT_PERCENT_RE.exec(text);
  if (pctMatch) {
    const parsedPct = Number(pctMatch[1]);
    if (Number.isFinite(parsedPct)) {
      return {
        type: "gain-absolute",
        gain: Math.min(2, Math.max(0, Math.round(parsedPct) / 100)),
      };
    }
  }
  if (UNMUTE_RE.test(text)) {
    return { type: "mute", muted: false };
  }
  if (MUTE_RE.test(text)) {
    return { type: "mute", muted: true };
  }
  const fadeMatch = FADE_RE.exec(text);
  if (fadeMatch) {
    const edge: "in" | "out" = /淡入|渐强/.test(fadeMatch[1]) ? "in" : "out";
    const parsedSec = fadeMatch[2] ? Number(fadeMatch[2]) : 2;
    const seconds = Number.isFinite(parsedSec)
      ? Math.min(30, Math.max(0.2, parsedSec))
      : 2;
    return { type: "fade", edge, seconds };
  }
  if (LOWER_GAIN_RE.test(text)) {
    return { type: "gain-relative", multiplier: 0.55 };
  }
  if (RAISE_GAIN_RE.test(text)) {
    return { type: "gain-relative", multiplier: 1.35 };
  }
  return null;
}

export function resolveAudioInlineAction(input: {
  trackKind: AudioTrackKind;
  trackId: string;
  trackLabel?: string;
  instruction: string;
  playheadFrame: number;
  selectedClip: {
    id: string;
    timelineStartFrame: number;
    durationFrames: number;
    linkedShotId?: string;
    gain?: number;
  } | null;
  fps?: number;
}): ResolvedAudioInlineAction | null {
  const fps = input.fps && input.fps > 0 ? input.fps : 30;
  const text = input.instruction.trim();
  const clampedPlayhead = Math.max(0, Math.round(input.playheadFrame));
  const secondText = formatTimelineSecond(clampedPlayhead, fps);
  const clip = input.selectedClip;
  const clipDuration = clip ? Math.max(1, Math.round(clip.durationFrames)) : 0;

  const mixOperation = parseMixOperation(text);
  if (mixOperation) {
    let range: AudioMixRange = "clip";
    let startFrame = clip?.timelineStartFrame ?? clampedPlayhead;
    let endFrame: number | undefined;
    if (FROM_SHOT_RE.test(text)) {
      range = "from-playhead";
      startFrame = clampedPlayhead;
    } else if (SPOT_OR_SECONDS_RE.test(text)) {
      const spotFrames = parseSpotFrames(text, fps, clipDuration);
      range = "window";
      startFrame = clampedPlayhead;
      endFrame = clampedPlayhead + spotFrames;
    } else if (WHOLE_STORY_RE.test(text)) {
      range = "track";
      startFrame = 0;
    }
    const labels = formatMixActionLabel(range, mixOperation, secondText);
    return {
      kind: "mix-edit",
      trackId: input.trackId,
      range,
      startFrame,
      ...(endFrame !== undefined ? { endFrame } : {}),
      operation: mixOperation,
      actionLabel: labels.actionLabel,
      summaryLabel: labels.summaryLabel,
    };
  }

  if (
    input.trackKind === "music" ||
    input.trackKind === "ambience" ||
    input.trackKind === "sfx"
  ) {
    const plan = resolveAudioEditScope({
      trackKind: input.trackKind,
      trackId: input.trackId,
      instruction: text,
      playheadFrame: clampedPlayhead,
      selectedClip: clip,
      fps,
    });
    return {
      kind: "generate",
      plan,
      actionLabel: formatGenerateActionLabel(
        input.trackKind,
        text,
        plan,
        secondText
      ),
    };
  }

  return null;
}
