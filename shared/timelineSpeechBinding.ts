/**
 * The subtitle-cue ↔ narration-clip binding (U9).
 *
 * A binding is a *relation*, not object nesting: a shared `speechBindingId`
 * lives on one subtitle cue and one narration audio clip. Moving either side
 * applies the same frame delta to both, atomically — a partner that is missing
 * or would go out of bounds fails the whole command, never a half-move.
 * Unbinding drops the id from both sides and they become independent again.
 *
 * Editing a bound cue's text marks the narration `textStale` here; it never
 * deletes audio and never calls TTS.
 *
 * Pure: takes the subtitle state and audio state, returns the next pair.
 */
import {
  audioClipEndFrame,
  trimAudioClipEnd,
  trimAudioClipStart,
  type AudioClip,
  type TimelineAudioState,
} from "./timelineAudioModel";
import {
  DEFAULT_NARRATION_FADE_IN_FRAMES,
  DEFAULT_NARRATION_FADE_OUT_FRAMES,
} from "./continuousNarrationPlan";
import {
  MIN_SUBTITLE_CUE_FRAMES,
  SCREEN_TEXT_TRACK_ID,
  type SubtitleCue,
  type TimelineSubtitleState,
} from "./timelineSubtitleModel";

export type SpeechBindingOk = {
  status: "ok";
  subtitleState: TimelineSubtitleState;
  audioState: TimelineAudioState;
  changed: boolean;
};
export type SpeechBindingError = { status: "error"; message: string };
export type SpeechBindingResult = SpeechBindingOk | SpeechBindingError;

const ok = (
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  changed: boolean
): SpeechBindingOk => ({ status: "ok", subtitleState, audioState, changed });
const err = (message: string): SpeechBindingError => ({
  status: "error",
  message,
});

function sortCues(cues: SubtitleCue[]): SubtitleCue[] {
  return [...cues].sort(
    (left, right) =>
      left.startFrame - right.startFrame ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
  );
}

function subtitleCues(state: TimelineSubtitleState) {
  return state.tracks.flatMap(track => track.cues);
}

function dialogueSubtitleCues(state: TimelineSubtitleState) {
  return state.tracks
    .filter(track => track.id !== SCREEN_TEXT_TRACK_ID)
    .flatMap(track => track.cues);
}

function findNarrationClip(state: TimelineAudioState, bindingId: string) {
  const narration = state.tracks.find(t => t.kind === "narration");
  return narration?.clips.find(c => c.speechBindingId === bindingId) ?? null;
}

export function findCuesByBinding(
  state: TimelineSubtitleState,
  bindingId: string
): SubtitleCue[] {
  return sortCues(
    subtitleCues(state).filter(c => c.speechBindingId === bindingId)
  );
}

function visualTextWidth(value: string): number {
  return Math.max(
    1,
    Array.from(value.trim()).reduce(
      (sum, char) => sum + (/^[\x00-\x7f]$/.test(char) ? 0.5 : 1),
      0
    )
  );
}

function allocateCuesToSpan(
  cues: readonly SubtitleCue[],
  startFrame: number,
  durationFrames: number
): Array<{ id: string; startFrame: number; durationFrames: number }> {
  const ordered = sortCues([...cues]);
  if (ordered.length === 0) return [];
  const totalFrames = Math.max(ordered.length * MIN_SUBTITLE_CUE_FRAMES, Math.round(durationFrames));
  const weights = ordered.map(cue => visualTextWidth(cue.text));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  let elapsed = 0;
  let weightAcc = 0;
  return ordered.map((cue, index) => {
    weightAcc += weights[index];
    const remaining = ordered.length - index - 1;
    const end =
      index === ordered.length - 1
        ? totalFrames
        : Math.min(
            totalFrames - remaining * MIN_SUBTITLE_CUE_FRAMES,
            Math.max(
              elapsed + MIN_SUBTITLE_CUE_FRAMES,
              Math.round((totalFrames * weightAcc) / totalWeight)
            )
          );
    const result = {
      id: cue.id,
      startFrame: startFrame + elapsed,
      durationFrames: Math.max(MIN_SUBTITLE_CUE_FRAMES, end - elapsed),
    };
    elapsed = end;
    return result;
  });
}

function overlapFrames(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function splitTextAtRatio(text: string, ratio: number): [string, string] | null {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  const chars = Array.from(normalized);
  if (chars.length < 2) return null;
  const clamped = Math.max(0.1, Math.min(0.9, ratio));
  const ideal = Math.max(1, Math.min(chars.length - 1, Math.round(chars.length * clamped)));
  const searchRadius = Math.min(6, Math.max(2, Math.floor(chars.length / 4)));
  let splitIdx = ideal;
  let bestDist = Infinity;
  for (
    let i = Math.max(1, ideal - searchRadius);
    i <= Math.min(chars.length - 1, ideal + searchRadius);
    i += 1
  ) {
    if (/[，。！？；：、,.!?;:\s]/u.test(chars[i - 1])) {
      const dist = Math.abs(i - ideal);
      if (dist < bestDist) {
        bestDist = dist;
        splitIdx = i;
      }
    }
  }
  const left = chars.slice(0, splitIdx).join("").trim();
  const right = chars.slice(splitIdx).join("").trim();
  if (!left || !right) return null;
  return [left, right];
}

export function bindSpeech(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: { subtitleCueId: string; narrationClipId: string; bindingId: string }
): SpeechBindingResult {
  const cue = subtitleCues(subtitleState).find(
    c => c.id === input.subtitleCueId
  );
  if (!cue) return err("字幕块不存在");
  const narration = audioState.tracks.find(t => t.kind === "narration");
  const clip = narration?.clips.find(c => c.id === input.narrationClipId);
  if (!clip) return err("旁白片段不存在");
  if (cue.speechBindingId || clip.speechBindingId) {
    return err("字幕或旁白已经绑定，请先解除");
  }
  return ok(
    {
      tracks: subtitleState.tracks.map(track => ({
        ...track,
        cues: track.cues.map(c =>
          c.id === cue.id ? { ...c, speechBindingId: input.bindingId } : c
        ),
      })),
    },
    {
      tracks: audioState.tracks.map(t =>
        t.kind === "narration"
          ? {
              ...t,
              clips: t.clips.map(c =>
                c.id === clip.id
                  ? { ...c, speechBindingId: input.bindingId }
                  : c
              ),
            }
          : t
      ),
    },
    true
  );
}

export function unbindSpeech(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: { bindingId: string }
): SpeechBindingResult {
  const cues = findCuesByBinding(subtitleState, input.bindingId);
  const clip = findNarrationClip(audioState, input.bindingId);
  if (cues.length === 0 && !clip) return ok(subtitleState, audioState, false);
  return ok(
    {
      tracks: subtitleState.tracks.map(track => ({
        ...track,
        cues: track.cues.map(c =>
          c.speechBindingId === input.bindingId
            ? { ...c, speechBindingId: undefined }
            : c
        ),
      })),
    },
    {
      tracks: audioState.tracks.map(t => ({
        ...t,
        clips: t.clips.map(c =>
          c.speechBindingId === input.bindingId
            ? { ...c, speechBindingId: undefined, textStale: undefined }
            : c
        ),
      })),
    },
    true
  );
}

/**
 * Align 1..N subtitle cues tightly to one narration clip's real timeline span
 * `[timelineStartFrame, timelineStartFrame + durationFrames]` using visual
 * character-width weights, binding them under one shared `speechBindingId` and
 * clearing `textStale`.
 */
export function alignSubtitlesToNarrationClip(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: {
    narrationClipId: string;
    subtitleCueIds: readonly string[];
    bindingId: string;
  }
): SpeechBindingResult {
  const narration = audioState.tracks.find(t => t.kind === "narration");
  const clip = narration?.clips.find(c => c.id === input.narrationClipId);
  if (!clip) return err("旁白片段不存在");
  const targetIds = new Set(input.subtitleCueIds);
  const cues = sortCues(
    dialogueSubtitleCues(subtitleState).filter(c => targetIds.has(c.id))
  );
  if (cues.length === 0) return ok(subtitleState, audioState, false);
  const allocations = new Map(
    allocateCuesToSpan(cues, clip.timelineStartFrame, clip.durationFrames).map(
      row => [row.id, row]
    )
  );
  let changed =
    clip.speechBindingId !== input.bindingId || clip.textStale === true;
  const nextSubtitle: TimelineSubtitleState = {
    tracks: subtitleState.tracks.map(track => ({
      ...track,
      cues: sortCues(
        track.cues.map(c => {
          const alloc = allocations.get(c.id);
          if (!alloc) return c;
          if (
            c.startFrame !== alloc.startFrame ||
            c.durationFrames !== alloc.durationFrames ||
            c.speechBindingId !== input.bindingId
          ) {
            changed = true;
          }
          return {
            ...c,
            startFrame: alloc.startFrame,
            durationFrames: alloc.durationFrames,
            speechBindingId: input.bindingId,
          };
        })
      ),
    })),
  };
  if (!changed) return ok(subtitleState, audioState, false);
  const nextAudio: TimelineAudioState = {
    tracks: audioState.tracks.map(t =>
      t.kind === "narration"
        ? {
            ...t,
            clips: t.clips.map(c =>
              c.id === clip.id
                ? { ...c, speechBindingId: input.bindingId, textStale: undefined }
                : c
            ),
          }
        : t
    ),
  };
  return ok(nextSubtitle, nextAudio, true);
}

/**
 * Resolve the paired narration clip and 1..N dialogue subtitle cues for either
 * side. Explicit `speechBindingId` always wins; for legacy unbound clips/cues
 * (e.g. existing timelines created before unified binding), match strictly by
 * strong temporal overlap or tight start proximity. Returns `null` when there
 * is no unambiguous partner.
 */
export function resolveImplicitSpeechPartnerIds(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: { cueId?: string; narrationClipId?: string }
): {
  bindingId: string | null;
  narrationClipId: string;
  subtitleCueIds: string[];
  explicit: boolean;
} | null {
  const narrationClips =
    audioState.tracks.find(t => t.kind === "narration")?.clips ?? [];
  const cues = dialogueSubtitleCues(subtitleState);

  if (input.narrationClipId) {
    const clip = narrationClips.find(c => c.id === input.narrationClipId);
    if (!clip) return null;
    if (clip.speechBindingId) {
      const boundCues = findCuesByBinding(subtitleState, clip.speechBindingId);
      if (boundCues.length === 0) return null;
      return {
        bindingId: clip.speechBindingId,
        narrationClipId: clip.id,
        subtitleCueIds: boundCues.map(c => c.id),
        explicit: true,
      };
    }
    const unboundClips = narrationClips.filter(c => !c.speechBindingId);
    const clipEnd = audioClipEndFrame(clip);
    const matched = cues.filter(cue => {
      if (cue.speechBindingId) return false;
      const cueEnd = cue.startFrame + cue.durationFrames;
      const myOverlap = overlapFrames(cue.startFrame, cueEnd, clip.timelineStartFrame, clipEnd);
      const bestForCue = unboundClips.reduce(
        (best, other) => {
          const ov = overlapFrames(
            cue.startFrame,
            cueEnd,
            other.timelineStartFrame,
            audioClipEndFrame(other)
          );
          const dist = Math.abs(cue.startFrame - other.timelineStartFrame);
          if (ov > best.ov || (ov === best.ov && dist < best.dist)) {
            return { clip: other, ov, dist };
          }
          return best;
        },
        { clip: null as AudioClip | null, ov: 0, dist: Infinity }
      );
      if (bestForCue.clip?.id !== clip.id) return false;
      const ratio = cue.durationFrames > 0 ? myOverlap / cue.durationFrames : 0;
      const startDiff = Math.abs(cue.startFrame - clip.timelineStartFrame);
      return ratio >= 0.4 || startDiff <= 6;
    });
    if (matched.length === 0) return null;
    return {
      bindingId: null,
      narrationClipId: clip.id,
      subtitleCueIds: sortCues(matched).map(c => c.id),
      explicit: false,
    };
  }

  if (input.cueId) {
    const cue = cues.find(c => c.id === input.cueId);
    if (!cue) return null;
    if (cue.speechBindingId) {
      const clip = findNarrationClip(audioState, cue.speechBindingId);
      if (!clip) return null;
      const boundCues = findCuesByBinding(subtitleState, cue.speechBindingId);
      return {
        bindingId: cue.speechBindingId,
        narrationClipId: clip.id,
        subtitleCueIds: boundCues.map(c => c.id),
        explicit: true,
      };
    }
    const unboundClips = narrationClips.filter(c => !c.speechBindingId);
    const cueEnd = cue.startFrame + cue.durationFrames;
    let bestClip: AudioClip | null = null;
    let bestOverlap = 0;
    let bestDist = Infinity;
    for (const clip of unboundClips) {
      const ov = overlapFrames(cue.startFrame, cueEnd, clip.timelineStartFrame, audioClipEndFrame(clip));
      const dist = Math.abs(cue.startFrame - clip.timelineStartFrame);
      if (ov > bestOverlap || (ov === bestOverlap && dist < bestDist)) {
        bestClip = clip;
        bestOverlap = ov;
        bestDist = dist;
      }
    }
    if (!bestClip || (bestOverlap < 15 && bestDist > 6)) return null;
    return resolveImplicitSpeechPartnerIds(subtitleState, audioState, {
      narrationClipId: bestClip.id,
    });
  }

  return null;
}

/**
 * Move a narration clip and ALL subtitle cues sharing `bindingId` by the same
 * frame delta, atomically. Fails whole if the clip or any cue is missing or
 * would cross below frame 0.
 */
export function moveBoundSpeech(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: {
    bindingId: string;
    deltaFrames: number;
  }
): SpeechBindingResult {
  const cues = findCuesByBinding(subtitleState, input.bindingId);
  const clip = findNarrationClip(audioState, input.bindingId);
  if (cues.length === 0 || !clip) {
    return err("绑定的一端已不存在，无法成对移动");
  }
  if (input.deltaFrames === 0) return ok(subtitleState, audioState, false);
  const nextClipStart = clip.timelineStartFrame + input.deltaFrames;
  if (nextClipStart < 0 || cues.some(c => c.startFrame + input.deltaFrames < 0)) {
    return err("成对移动会越过时间线开头");
  }
  const movedCueIds = new Set(cues.map(c => c.id));
  return ok(
    {
      tracks: subtitleState.tracks.map(track => ({
        ...track,
        cues: sortCues(
          track.cues.map(c =>
            movedCueIds.has(c.id)
              ? { ...c, startFrame: c.startFrame + input.deltaFrames, timingEdited: true }
              : c
          )
        ),
      })),
    },
    {
      tracks: audioState.tracks.map(t =>
        t.kind === "narration"
          ? {
              ...t,
              clips: t.clips
                .map(c =>
                  c.id === clip.id
                    ? { ...c, timelineStartFrame: nextClipStart }
                    : c
                )
                .sort((a, b) => a.timelineStartFrame - b.timelineStartFrame),
            }
          : t
      ),
    },
    true
  );
}

/**
 * Trim a bound narration clip and clamp/drop its bound subtitle cues to stay
 * aligned within the trimmed audio span `[nextStart, nextEnd]` in one step.
 */
export function trimBoundSpeech(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: { narrationClipId: string; edge: "start" | "end"; deltaFrames: number }
): SpeechBindingResult {
  const trimmed =
    input.edge === "start"
      ? trimAudioClipStart(audioState, {
          clipId: input.narrationClipId,
          deltaFrames: input.deltaFrames,
        })
      : trimAudioClipEnd(audioState, {
          clipId: input.narrationClipId,
          deltaFrames: input.deltaFrames,
        });
  if (trimmed.status === "error") return trimmed;
  if (!trimmed.changed) return ok(subtitleState, audioState, false);
  const nextClip = trimmed.state.tracks
    .find(t => t.kind === "narration")
    ?.clips.find(c => c.id === input.narrationClipId);
  if (!nextClip || !nextClip.speechBindingId) {
    return ok(subtitleState, trimmed.state, true);
  }
  const bindingId = nextClip.speechBindingId;
  const nextStart = nextClip.timelineStartFrame;
  const nextEnd = audioClipEndFrame(nextClip);
  const nextSubtitle: TimelineSubtitleState = {
    tracks: subtitleState.tracks.map(track => {
      const nextCues: SubtitleCue[] = [];
      for (const cue of track.cues) {
        if (cue.speechBindingId !== bindingId) {
          nextCues.push(cue);
          continue;
        }
        const cueEnd = cue.startFrame + cue.durationFrames;
        const clampedStart = Math.max(nextStart, cue.startFrame);
        const clampedEnd = Math.min(nextEnd, cueEnd);
        if (clampedEnd - clampedStart < MIN_SUBTITLE_CUE_FRAMES) continue;
        nextCues.push({
          ...cue,
          startFrame: clampedStart,
          durationFrames: clampedEnd - clampedStart,
          timingEdited: true,
        });
      }
      return { ...track, cues: sortCues(nextCues) };
    }),
  };
  return ok(nextSubtitle, trimmed.state, true);
}

/**
 * Split a bound narration clip and its bound subtitle cues at `atFrame`.
 * Left retains the original `speechBindingId`; right gets `rightBindingId`.
 * A cue straddling `atFrame` is split proportionally by text length when both
 * halves stay non-empty, otherwise kept on the larger side.
 */
export function splitBoundSpeech(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: {
    narrationClipId: string;
    atFrame: number;
    rightClipId: string;
    rightBindingId: string;
    rightCueId: string;
  }
): SpeechBindingResult {
  const narration = audioState.tracks.find(t => t.kind === "narration");
  const clip = narration?.clips.find(c => c.id === input.narrationClipId);
  if (!clip) return err("旁白片段不存在");
  if (!clip.speechBindingId) return err("旁白片段未绑定字幕");
  const offset = input.atFrame - clip.timelineStartFrame;
  if (!Number.isInteger(offset) || offset <= 0 || offset >= clip.durationFrames) {
    return err("切点须在音频片段内部");
  }
  if (audioState.tracks.some(t => t.clips.some(c => c.id === input.rightClipId))) {
    return err("音频片段 ID 已存在");
  }
  const leftBindingId = clip.speechBindingId;
  const sourceFrame = clip.sourceInFrame + offset;
  const leftClip: AudioClip = {
    ...clip,
    sourceOutFrame: sourceFrame,
    durationFrames: offset,
    fadeOutFrames: 0,
    speechBindingId: leftBindingId,
  };
  const rightClip: AudioClip = {
    ...clip,
    id: input.rightClipId,
    timelineStartFrame: input.atFrame,
    sourceInFrame: sourceFrame,
    durationFrames: clip.durationFrames - offset,
    fadeInFrames: 0,
    speechBindingId: input.rightBindingId,
  };
  const nextAudio: TimelineAudioState = {
    tracks: audioState.tracks.map(track =>
      track.kind === "narration"
        ? {
            ...track,
            clips: track.clips
              .flatMap(item => (item.id === clip.id ? [leftClip, rightClip] : [item]))
              .sort((a, b) => a.timelineStartFrame - b.timelineStartFrame),
          }
        : track
    ),
  };
  const nextSubtitle: TimelineSubtitleState = {
    tracks: subtitleState.tracks.map(track => {
      const nextCues: SubtitleCue[] = [];
      for (const cue of track.cues) {
        if (cue.speechBindingId !== leftBindingId) {
          nextCues.push(cue);
          continue;
        }
        const cueEnd = cue.startFrame + cue.durationFrames;
        if (cueEnd <= input.atFrame) {
          nextCues.push(cue);
        } else if (cue.startFrame >= input.atFrame) {
          nextCues.push({ ...cue, speechBindingId: input.rightBindingId });
        } else {
          const leftFrames = input.atFrame - cue.startFrame;
          const rightFrames = cueEnd - input.atFrame;
          const splitText = splitTextAtRatio(cue.text, leftFrames / cue.durationFrames);
          if (splitText) {
            nextCues.push(
              {
                ...cue,
                text: splitText[0],
                durationFrames: leftFrames,
                speechBindingId: leftBindingId,
                timingEdited: true,
                textEdited: true,
                textRevision: cue.textRevision + 1,
              },
              {
                ...cue,
                id: input.rightCueId,
                text: splitText[1],
                startFrame: input.atFrame,
                durationFrames: rightFrames,
                speechBindingId: input.rightBindingId,
                timingEdited: true,
                textEdited: true,
                textRevision: 1,
              }
            );
          } else if (leftFrames >= rightFrames) {
            nextCues.push({
              ...cue,
              durationFrames: leftFrames,
              speechBindingId: leftBindingId,
              timingEdited: true,
            });
          } else {
            nextCues.push({
              ...cue,
              startFrame: input.atFrame,
              durationFrames: rightFrames,
              speechBindingId: input.rightBindingId,
              timingEdited: true,
            });
          }
        }
      }
      return { ...track, cues: sortCues(nextCues) };
    }),
  };
  return ok(nextSubtitle, nextAudio, true);
}

/** Mark the narration bound to `bindingId` as out of date with its subtitle text. */
export function markBoundNarrationTextStale(
  audioState: TimelineAudioState,
  input: { bindingId: string }
): { state: TimelineAudioState; changed: boolean } {
  const clip = findNarrationClip(audioState, input.bindingId);
  if (!clip || clip.textStale) return { state: audioState, changed: false };
  return {
    state: {
      tracks: audioState.tracks.map(t =>
        t.kind === "narration"
          ? {
              ...t,
              clips: t.clips.map(c =>
                c.speechBindingId === input.bindingId
                  ? { ...c, textStale: true }
                  : c
              ),
            }
          : t
      ),
    },
    changed: true,
  };
}

/**
 * Adopt one immutable TTS candidate as the narration for a subtitle cue.
 *
 * The candidate asset itself remains outside the Timeline. Replacing a clip
 * only swaps its non-owning asset reference and source range; existing gain,
 * mute, fades, and the user's chosen Timeline start are preserved. A first
 * adoption starts with the cue. Subtitles sharing the binding that have never
 * been timing-edited follow the real media duration proportionally.
 */
export function adoptNarrationCandidate(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  input: {
    subtitleCueId: string;
    expectedTextRevision: number;
    bindingId: string;
    narrationClipId: string;
    assetId: number;
    assetDurationFrames: number;
  }
): SpeechBindingResult {
  const cue = subtitleCues(subtitleState).find(
    candidate => candidate.id === input.subtitleCueId
  );
  if (!cue) return err("字幕块不存在或已被删除");
  if (cue.textRevision !== input.expectedTextRevision) {
    return err("字幕文字已经更新，请重新生成旁白");
  }
  if (
    !Number.isInteger(input.assetDurationFrames) ||
    input.assetDurationFrames < 1
  ) {
    return err("旁白音频时长不可用");
  }
  if (cue.speechBindingId && cue.speechBindingId !== input.bindingId) {
    return err("字幕绑定已经更新，请重新生成旁白");
  }

  const narration = audioState.tracks.find(track => track.kind === "narration");
  if (!narration) return err("旁白轨不存在");
  const existing = cue.speechBindingId
    ? narration.clips.find(clip => clip.speechBindingId === cue.speechBindingId)
    : undefined;
  if (cue.speechBindingId && !existing) {
    return err("字幕绑定的旁白已经不存在，请先解除绑定");
  }
  if (
    !cue.speechBindingId &&
    narration.clips.some(clip => clip.speechBindingId === input.bindingId)
  ) {
    return err("这条旁白绑定已经被其它字幕使用");
  }

  const nextClip: AudioClip = existing
    ? {
        ...existing,
        assetId: input.assetId,
        sourceInFrame: 0,
        sourceOutFrame: input.assetDurationFrames,
        durationFrames: input.assetDurationFrames,
        speechBindingId: input.bindingId,
        textStale: false,
      }
    : {
        id: input.narrationClipId,
        assetId: input.assetId,
        timelineStartFrame: cue.startFrame,
        sourceInFrame: 0,
        sourceOutFrame: input.assetDurationFrames,
        durationFrames: input.assetDurationFrames,
        gain: 1,
        muted: false,
        fadeInFrames: DEFAULT_NARRATION_FADE_IN_FRAMES,
        fadeOutFrames: DEFAULT_NARRATION_FADE_OUT_FRAMES,
        speechBindingId: input.bindingId,
        textStale: false,
      };

  const groupCues = sortCues([
    cue,
    ...(cue.speechBindingId
      ? findCuesByBinding(subtitleState, cue.speechBindingId).filter(c => c.id !== cue.id)
      : []),
  ]);
  const autoTimedCues = groupCues.filter(c => !c.timingEdited);
  const allocations =
    autoTimedCues.length > 0 && autoTimedCues.length === groupCues.length
      ? new Map(
          allocateCuesToSpan(
            groupCues,
            nextClip.timelineStartFrame,
            input.assetDurationFrames
          ).map(row => [row.id, row])
        )
      : new Map<string, { id: string; startFrame: number; durationFrames: number }>();

  const singleCueUnchanged =
    allocations.size > 0
      ? groupCues.every(c => {
          const alloc = allocations.get(c.id);
          return (
            c.speechBindingId === input.bindingId &&
            alloc != null &&
            c.startFrame === alloc.startFrame &&
            c.durationFrames === alloc.durationFrames
          );
        })
      : cue.speechBindingId === input.bindingId &&
        (cue.timingEdited || cue.durationFrames === input.assetDurationFrames);

  const unchanged =
    existing?.assetId === input.assetId &&
    existing.sourceInFrame === 0 &&
    existing.sourceOutFrame === input.assetDurationFrames &&
    existing.durationFrames === input.assetDurationFrames &&
    existing.textStale !== true &&
    singleCueUnchanged;
  if (unchanged) return ok(subtitleState, audioState, false);

  return ok(
    {
      tracks: subtitleState.tracks.map(track => ({
        ...track,
        cues: sortCues(
          track.cues.map(candidate => {
            const alloc = allocations.get(candidate.id);
            if (alloc) {
              return {
                ...candidate,
                speechBindingId: input.bindingId,
                startFrame: alloc.startFrame,
                durationFrames: alloc.durationFrames,
              };
            }
            if (candidate.id === cue.id) {
              return {
                ...candidate,
                speechBindingId: input.bindingId,
                ...(candidate.timingEdited
                  ? {}
                  : { durationFrames: input.assetDurationFrames }),
              };
            }
            return candidate;
          })
        ),
      })),
    },
    {
      tracks: audioState.tracks.map(track =>
        track.kind === "narration"
          ? {
              ...track,
              clips: existing
                ? track.clips.map(clip =>
                    clip.id === existing.id ? nextClip : clip
                  )
                : [...track.clips, nextClip].sort(
                    (left, right) =>
                      left.timelineStartFrame - right.timelineStartFrame
                  ),
            }
          : track
      ),
    },
    true
  );
}

/**
 * Pure, zero-cost alignment and continuous narration flow:
 * 1. Binds every narration clip with its matching dialogue subtitle cues
 *    (explicit or legacy implicit overlap) and snaps subtitles tightly to the
 *    real audio duration.
 * 2. When `flowContinuous` is true, keeps the first narration clip's start and
 *    compresses mechanical pauses longer than `maxGapFrames` (default 45 / 1.5s)
 *    down to `targetGapFrames` (default 18 / 0.6s), shifting bound subtitles
 *    together so narration flows smoothly across video cuts (J-cut / L-cut).
 */
export function alignAndFlowSpeechTrack(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  options?: {
    flowContinuous?: boolean;
    targetGapFrames?: number;
    maxGapFrames?: number;
    nextBindingId?: () => string;
  }
): SpeechBindingResult & {
  alignedClips: number;
  shiftedClips: number;
  boundCues: number;
} {
  const narrationTrack = audioState.tracks.find(t => t.kind === "narration");
  const clips = [...(narrationTrack?.clips ?? [])].sort(
    (a, b) => a.timelineStartFrame - b.timelineStartFrame
  );
  if (clips.length === 0) {
    return {
      status: "ok",
      subtitleState,
      audioState,
      changed: false,
      alignedClips: 0,
      shiftedClips: 0,
      boundCues: 0,
    };
  }
  const flowContinuous = options?.flowContinuous !== false;
  const targetGap = Math.max(0, Math.round(options?.targetGapFrames ?? 18));
  const maxGap = Math.max(targetGap, Math.round(options?.maxGapFrames ?? 45));
  let counter = 0;
  const mintBindingId =
    options?.nextBindingId ?? (() => `speech-bind-${++counter}`);

  let nextSubtitle = subtitleState;
  let nextAudio = audioState;
  let changed = false;
  let alignedClips = 0;
  let shiftedClips = 0;
  let boundCues = 0;

  // Step 1: bind & align each narration clip's subtitles to real audio timing.
  for (const clip of clips) {
    const partner = resolveImplicitSpeechPartnerIds(nextSubtitle, nextAudio, {
      narrationClipId: clip.id,
    });
    if (!partner || partner.subtitleCueIds.length === 0) continue;
    const bindingId = partner.bindingId ?? mintBindingId();
    const aligned = alignSubtitlesToNarrationClip(nextSubtitle, nextAudio, {
      narrationClipId: clip.id,
      subtitleCueIds: partner.subtitleCueIds,
      bindingId,
    });
    if (aligned.status === "ok") {
      if (aligned.changed) changed = true;
      nextSubtitle = aligned.subtitleState;
      nextAudio = aligned.audioState;
      alignedClips += 1;
      boundCues += partner.subtitleCueIds.length;
    }
  }

  // Step 2: flow consecutive narration clips continuously across video cuts.
  if (flowContinuous) {
    const orderedAfterAlign = [
      ...(nextAudio.tracks.find(t => t.kind === "narration")?.clips ?? []),
    ].sort((a, b) => a.timelineStartFrame - b.timelineStartFrame);
    let prevEnd: number | null = null;
    for (const clip of orderedAfterAlign) {
      if (prevEnd === null) {
        prevEnd = audioClipEndFrame(clip);
        continue;
      }
      const gap: number = clip.timelineStartFrame - prevEnd;
      if (gap > maxGap) {
        const delta: number = prevEnd + targetGap - clip.timelineStartFrame;
        if (delta !== 0) {
          if (clip.speechBindingId && findCuesByBinding(nextSubtitle, clip.speechBindingId).length > 0) {
            const moved = moveBoundSpeech(nextSubtitle, nextAudio, {
              bindingId: clip.speechBindingId,
              deltaFrames: delta,
            });
            if (moved.status === "ok" && moved.changed) {
              nextSubtitle = moved.subtitleState;
              nextAudio = moved.audioState;
              changed = true;
              shiftedClips += 1;
              prevEnd = clip.timelineStartFrame + delta + clip.durationFrames;
              continue;
            }
          } else {
            const nextStart = Math.max(0, clip.timelineStartFrame + delta);
            nextAudio = {
              tracks: nextAudio.tracks.map(t =>
                t.kind === "narration"
                  ? {
                      ...t,
                      clips: t.clips
                        .map(c =>
                          c.id === clip.id
                            ? { ...c, timelineStartFrame: nextStart }
                            : c
                        )
                        .sort((a, b) => a.timelineStartFrame - b.timelineStartFrame),
                    }
                  : t
              ),
            };
            changed = true;
            shiftedClips += 1;
            prevEnd = nextStart + clip.durationFrames;
            continue;
          }
        }
      }
      prevEnd = Math.max(prevEnd, audioClipEndFrame(clip));
    }
  }

  return {
    status: "ok",
    subtitleState: nextSubtitle,
    audioState: nextAudio,
    changed,
    alignedClips,
    shiftedClips,
    boundCues,
  };
}

export function speechBindingSummary(
  subtitleState: TimelineSubtitleState,
  audioState: TimelineAudioState,
  bindingId: string
): {
  cueId: string | null;
  narrationClipId: string | null;
  narrationEndFrame: number | null;
  textStale: boolean;
} {
  const cues = findCuesByBinding(subtitleState, bindingId);
  const clip = findNarrationClip(audioState, bindingId);
  return {
    cueId: cues[0]?.id ?? null,
    narrationClipId: clip?.id ?? null,
    narrationEndFrame: clip ? audioClipEndFrame(clip) : null,
    textStale: clip?.textStale === true,
  };
}
