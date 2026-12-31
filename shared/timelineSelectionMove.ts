/**
 * Unified cross-track marquee / multi-select move planner.
 *
 * Moves any mix of visual objects (`story-shot`, `owned-video-clip`, `image-clip`),
 * subtitle cues (`subtitle` / `screen-text`), and audio clips together with all
 * of their associated content (video-linked `sfx`/`source`/`ambience`,
 * subtitle-linked `narration`, and narration-linked subtitles) in one atomic
 * frame delta with uniform frame-0 clamping and zero double-moves.
 */
import { isBookPacingVisualClip } from "./bookVideoPacing";
import {
  DEFAULT_NARRATION_FADE_IN_FRAMES,
  DEFAULT_NARRATION_FADE_OUT_FRAMES,
} from "./continuousNarrationPlan";
import {
  audioClipEndFrame,
  type AudioClip,
  type AudioTrack,
  type TimelineAudioState,
} from "./timelineAudioModel";
import {
  computeCueSpeechSliceRange,
  resolveImplicitSpeechPartnerIds,
} from "./timelineSpeechBinding";
import {
  SCREEN_TEXT_TRACK_ID,
  type SubtitleCue,
  type TimelineSubtitleState,
} from "./timelineSubtitleModel";
import {
  parseLinkedVisualTarget,
  syncVisualLinkedAudio,
} from "./timelineVisualAudioSync";
import {
  imageClipId,
  materializeAbsolutePlacements,
  moveVisualClip,
  projectVisualClips,
  shotClipId,
  videoClipId,
  type VisualClip,
  type VisualEditDocument,
} from "./visualClipModel";
import { visualObjectRefKey, type VisualObjectRef } from "./visualObject";

export type TimelineMultiSelection = {
  visualObjects: VisualObjectRef[];
  subtitleCueIds: string[];
  audioClipIds: string[];
};

export type TimelineCarvedNarrationSlice = {
  narrationClipId: string;
  sliceStart: number;
  sliceEnd: number;
};

export type TimelineSelectionAutoLinks = {
  linkedAudioClipIds: string[];
  linkedSubtitleCueIds: string[];
  carvedNarrationSlices: TimelineCarvedNarrationSlice[];
  minStartFrame: number;
};

export type TimelineSelectionMoveResult =
  | { status: "error"; message: string }
  | {
      status: "ok";
      document: VisualEditDocument;
      subtitleState: TimelineSubtitleState;
      audioState: TimelineAudioState;
      appliedDeltaFrames: number;
      changed: boolean;
      visualChanged: boolean;
      subtitleChanged: boolean;
      audioChanged: boolean;
    };

function sortCues(cues: SubtitleCue[]): SubtitleCue[] {
  return [...cues].sort(
    (left, right) =>
      left.startFrame - right.startFrame ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
  );
}

function dedupeVisualObjects(refs: readonly VisualObjectRef[]): VisualObjectRef[] {
  const seen = new Set<string>();
  const out: VisualObjectRef[] = [];
  for (const ref of refs) {
    const key = visualObjectRefKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

function visualClipIdForRef(ref: VisualObjectRef): string {
  switch (ref.type) {
    case "story-shot":
      return shotClipId(ref.stableShotId);
    case "owned-video-clip":
      return videoClipId(ref.clipId);
    case "image-clip":
      return imageClipId(ref.clipId);
  }
}

function isVisualSyncedTrack(track: AudioTrack): boolean {
  return (
    track.kind === "sfx" ||
    track.kind === "source" ||
    track.kind === "ambience"
  );
}

function allDialogueCues(state: TimelineSubtitleState): SubtitleCue[] {
  return state.tracks
    .filter(track => track.id !== SCREEN_TEXT_TRACK_ID)
    .flatMap(track => track.cues);
}

function allCuesMap(state: TimelineSubtitleState): Map<string, SubtitleCue> {
  const map = new Map<string, SubtitleCue>();
  for (const track of state.tracks) {
    for (const cue of track.cues) map.set(cue.id, cue);
  }
  return map;
}

function allAudioMap(
  state: TimelineAudioState
): Map<string, { track: AudioTrack; clip: AudioClip }> {
  const map = new Map<string, { track: AudioTrack; clip: AudioClip }>();
  for (const track of state.tracks) {
    for (const clip of track.clips) map.set(clip.id, { track, clip });
  }
  return map;
}

function findNarrationClip(
  state: TimelineAudioState,
  clipId: string
): AudioClip | null {
  return (
    state.tracks
      .find(track => track.kind === "narration")
      ?.clips.find(clip => clip.id === clipId) ?? null
  );
}

type SpeechGroupPlan = {
  clip: AudioClip;
  orderedGroupCues: SubtitleCue[];
  bindingId: string | null;
  fullClip: boolean;
  selectedCueIds: Set<string>;
};

type AnalyzedSelection = {
  visualObjects: VisualObjectRef[];
  subtitleCueIds: string[];
  audioClipIds: string[];
  selectedShotIdSet: Set<string>;
  selectedOwnedClipIdSet: Set<string>;
  visualClipsById: Map<string, VisualClip>;
  linkedVisualAudioIds: Set<string>;
  speechGroups: Map<string, SpeechGroupPlan>;
  autoLinks: TimelineSelectionAutoLinks;
};

function analyzeSelection(input: {
  document: VisualEditDocument;
  subtitleState: TimelineSubtitleState;
  audioState: TimelineAudioState;
  selection: TimelineMultiSelection;
}): AnalyzedSelection {
  const visualObjects = dedupeVisualObjects(input.selection.visualObjects);
  const subtitleCueIds = Array.from(new Set(input.selection.subtitleCueIds));
  const audioClipIds = Array.from(new Set(input.selection.audioClipIds));
  const selectedCueSet = new Set(subtitleCueIds);
  const selectedAudioSet = new Set(audioClipIds);

  const visualClipsById = new Map(
    projectVisualClips(input.document).map(clip => [clip.id, clip] as const)
  );
  const selectedShotIdSet = new Set<string>();
  const selectedOwnedClipIdSet = new Set<string>();

  let minStart = Infinity;
  const foldStart = (frame: number) => {
    if (Number.isFinite(frame) && frame < minStart) minStart = frame;
  };

  for (const ref of visualObjects) {
    if (ref.type === "story-shot") {
      selectedShotIdSet.add(ref.stableShotId);
      const item = input.document.items.find(
        candidate => candidate.stableShotId === ref.stableShotId
      );
      for (const vc of item?.visualClips ?? []) {
        if (!isBookPacingVisualClip(vc)) selectedOwnedClipIdSet.add(vc.id);
      }
    } else if (ref.type === "owned-video-clip") {
      selectedOwnedClipIdSet.add(ref.clipId);
    }
    const clip = visualClipsById.get(visualClipIdForRef(ref));
    if (clip) foldStart(clip.startFrame);
  }

  // Visual -> Audio auto-links (`sfx` / `source` / `ambience`)
  const linkedAudioClipIds = new Set<string>();
  const linkedVisualAudioIds = new Set<string>();
  for (const track of input.audioState.tracks) {
    if (!isVisualSyncedTrack(track)) continue;
    for (const clip of track.clips) {
      const target = parseLinkedVisualTarget(clip);
      if (!target) continue;
      const matches =
        target.kind === "shot"
          ? selectedShotIdSet.has(target.stableShotId)
          : selectedOwnedClipIdSet.has(target.clipId);
      if (!matches) continue;
      linkedVisualAudioIds.add(clip.id);
      if (!selectedAudioSet.has(clip.id)) linkedAudioClipIds.add(clip.id);
      foldStart(clip.timelineStartFrame);
    }
  }

  const cueMap = allCuesMap(input.subtitleState);
  const dialogueCueSet = new Set(
    allDialogueCues(input.subtitleState).map(cue => cue.id)
  );
  const audioMap = allAudioMap(input.audioState);
  const speechGroups = new Map<string, SpeechGroupPlan>();
  const linkedSubtitleCueIds = new Set<string>();
  const coveredCueIds = new Set<string>();

  // Narration clip -> Subtitle auto-links (always full clip)
  for (const clipId of audioClipIds) {
    const found = audioMap.get(clipId);
    if (!found) continue;
    if (found.track.kind !== "narration") {
      foldStart(found.clip.timelineStartFrame);
      continue;
    }
    foldStart(found.clip.timelineStartFrame);
    const partner = resolveImplicitSpeechPartnerIds(
      input.subtitleState,
      input.audioState,
      { narrationClipId: clipId }
    );
    if (!partner) continue;
    const groupCues = sortCues(
      partner.subtitleCueIds
        .map(id => cueMap.get(id))
        .filter((cue): cue is SubtitleCue => Boolean(cue))
    );
    if (groupCues.length === 0) continue;
    speechGroups.set(clipId, {
      clip: found.clip,
      orderedGroupCues: groupCues,
      bindingId: partner.bindingId,
      fullClip: true,
      selectedCueIds: new Set(groupCues.map(cue => cue.id)),
    });
    for (const cue of groupCues) {
      coveredCueIds.add(cue.id);
      if (!selectedCueSet.has(cue.id)) linkedSubtitleCueIds.add(cue.id);
      foldStart(cue.startFrame);
    }
  }

  // Subtitle -> Narration auto-links (full-clip or contiguous 1:N slice)
  const pendingCuesByClip = new Map<
    string,
    {
      clip: AudioClip;
      orderedGroupCues: SubtitleCue[];
      bindingId: string | null;
      selectedCueIds: Set<string>;
    }
  >();

  for (const cueId of subtitleCueIds) {
    const cue = cueMap.get(cueId);
    if (!cue || coveredCueIds.has(cueId)) continue;
    foldStart(cue.startFrame);
    if (!dialogueCueSet.has(cueId)) continue;
    const partner = resolveImplicitSpeechPartnerIds(
      input.subtitleState,
      input.audioState,
      { cueId }
    );
    if (!partner) continue;
    if (speechGroups.has(partner.narrationClipId)) continue;
    const clip = findNarrationClip(input.audioState, partner.narrationClipId);
    if (!clip) continue;
    let entry = pendingCuesByClip.get(clip.id);
    if (!entry) {
      const orderedGroupCues = sortCues(
        partner.subtitleCueIds
          .map(id => cueMap.get(id))
          .filter((item): item is SubtitleCue => Boolean(item))
      );
      entry = {
        clip,
        orderedGroupCues,
        bindingId: partner.bindingId,
        selectedCueIds: new Set<string>(),
      };
      pendingCuesByClip.set(clip.id, entry);
    }
    entry.selectedCueIds.add(cueId);
  }

  const carvedNarrationSlices: TimelineCarvedNarrationSlice[] = [];
  for (const [clipId, entry] of Array.from(pendingCuesByClip.entries())) {
    const allSelected =
      entry.orderedGroupCues.length > 0 &&
      entry.orderedGroupCues.every(cue => entry.selectedCueIds.has(cue.id));
    if (allSelected) {
      speechGroups.set(clipId, {
        clip: entry.clip,
        orderedGroupCues: entry.orderedGroupCues,
        bindingId: entry.bindingId,
        fullClip: true,
        selectedCueIds: entry.selectedCueIds,
      });
      if (!selectedAudioSet.has(clipId)) linkedAudioClipIds.add(clipId);
      foldStart(entry.clip.timelineStartFrame);
      continue;
    }
    speechGroups.set(clipId, {
      clip: entry.clip,
      orderedGroupCues: entry.orderedGroupCues,
      bindingId: entry.bindingId,
      fullClip: false,
      selectedCueIds: entry.selectedCueIds,
    });
    // Build contiguous selected cue runs so adjacent selected sentences carve one unbroken slice.
    const { orderedGroupCues, selectedCueIds, clip } = entry;
    let idx = 0;
    while (idx < orderedGroupCues.length) {
      if (!selectedCueIds.has(orderedGroupCues[idx].id)) {
        idx += 1;
        continue;
      }
      const runStartIdx = idx;
      while (
        idx + 1 < orderedGroupCues.length &&
        selectedCueIds.has(orderedGroupCues[idx + 1].id)
      ) {
        idx += 1;
      }
      const runEndIdx = idx;
      const startRange = computeCueSpeechSliceRange(
        clip,
        orderedGroupCues,
        orderedGroupCues[runStartIdx].id
      );
      const endRange = computeCueSpeechSliceRange(
        clip,
        orderedGroupCues,
        orderedGroupCues[runEndIdx].id
      );
      if (startRange && endRange && endRange.sliceEnd > startRange.sliceStart) {
        carvedNarrationSlices.push({
          narrationClipId: clip.id,
          sliceStart: startRange.sliceStart,
          sliceEnd: endRange.sliceEnd,
        });
        foldStart(startRange.sliceStart);
      }
      idx += 1;
    }
  }

  return {
    visualObjects,
    subtitleCueIds,
    audioClipIds,
    selectedShotIdSet,
    selectedOwnedClipIdSet,
    visualClipsById,
    linkedVisualAudioIds,
    speechGroups,
    autoLinks: {
      linkedAudioClipIds: Array.from(linkedAudioClipIds),
      linkedSubtitleCueIds: Array.from(linkedSubtitleCueIds),
      carvedNarrationSlices,
      minStartFrame: Number.isFinite(minStart) ? Math.max(0, minStart) : 0,
    },
  };
}

export function resolveTimelineSelectionAutoLinks(input: {
  document: VisualEditDocument;
  subtitleState: TimelineSubtitleState;
  audioState: TimelineAudioState;
  selection: TimelineMultiSelection;
}): TimelineSelectionAutoLinks {
  return analyzeSelection(input).autoLinks;
}

export function planTimelineSelectionMove(input: {
  document: VisualEditDocument;
  subtitleState: TimelineSubtitleState;
  audioState: TimelineAudioState;
  selection: TimelineMultiSelection;
  deltaFrames: number;
  assetDurationFramesById?: ReadonlyMap<number, number>;
  nextId: () => string;
}): TimelineSelectionMoveResult {
  const analyzed = analyzeSelection(input);
  if (
    analyzed.visualObjects.length === 0 &&
    analyzed.subtitleCueIds.length === 0 &&
    analyzed.audioClipIds.length === 0
  ) {
    return { status: "error", message: "请先选择要移动的内容" };
  }
  const requested = Math.round(input.deltaFrames);
  if (requested === 0) {
    return {
      status: "ok",
      document: input.document,
      subtitleState: input.subtitleState,
      audioState: input.audioState,
      appliedDeltaFrames: 0,
      changed: false,
      visualChanged: false,
      subtitleChanged: false,
      audioChanged: false,
    };
  }

  for (const stableShotId of Array.from(analyzed.selectedShotIdSet)) {
    const item = input.document.items.find(
      candidate => candidate.stableShotId === stableShotId
    );
    if ((item?.anchors?.length ?? 0) > 0) {
      return {
        status: "error",
        message: "所选镜头包含已锁定锚点的镜头，无法移动",
      };
    }
  }

  const clampedDelta = Math.max(-analyzed.autoLinks.minStartFrame, requested) || 0;
  if (clampedDelta === 0) {
    return {
      status: "ok",
      document: input.document,
      subtitleState: input.subtitleState,
      audioState: input.audioState,
      appliedDeltaFrames: 0,
      changed: false,
      visualChanged: false,
      subtitleChanged: false,
      audioChanged: false,
    };
  }

  // Step A: Move visual objects (skipping owned-video-clips whose owner shot is also moving).
  let workingDoc = materializeAbsolutePlacements(input.document);
  let visualChanged = false;
  for (const ref of analyzed.visualObjects) {
    if (
      ref.type === "owned-video-clip" &&
      analyzed.selectedShotIdSet.has(ref.ownerStableShotId)
    ) {
      continue;
    }
    const clipId = visualClipIdForRef(ref);
    const clip = projectVisualClips(workingDoc).find(
      candidate => candidate.id === clipId
    );
    if (!clip) continue;
    const moved = moveVisualClip(workingDoc, {
      clipId,
      toTrackId: clip.trackId,
      toStartFrame: Math.max(0, clip.startFrame + clampedDelta),
    });
    if (moved.status === "error") {
      return { status: "error", message: moved.message };
    }
    if (moved.changed) {
      workingDoc = moved.document;
      visualChanged = true;
    }
  }

  // Step B: Sync visual-linked audio (`sfx` / `source` / `ambience`) without double-moving.
  const alreadyMovedAudioIds = new Set<string>();
  let workingAudio = input.audioState;
  let audioChanged = false;
  if (visualChanged) {
    const synced = syncVisualLinkedAudio({
      beforeItems: input.document.items,
      afterItems: workingDoc.items,
      audioState: workingAudio,
      assetDurationFramesById: input.assetDurationFramesById,
      nextClipId: input.nextId,
    });
    if (synced.changed) {
      workingAudio = synced.state;
      audioChanged = true;
    }
    for (const id of Array.from(analyzed.linkedVisualAudioIds)) {
      alreadyMovedAudioIds.add(id);
    }
  }

  // Step C: Move subtitles & narration (full-clip or contiguous 1:N slice carving).
  let workingSub = input.subtitleState;
  let subtitleChanged = false;
  const alreadyMovedCueIds = new Set<string>();
  const cuePatches = new Map<
    string,
    { deltaFrames?: number; speechBindingId?: string }
  >();
  const narrationReplacements = new Map<string, AudioClip[]>();

  for (const group of Array.from(analyzed.speechGroups.values())) {
    const { clip, orderedGroupCues, fullClip, selectedCueIds } = group;
    const clipStart = clip.timelineStartFrame;
    const clipEnd = audioClipEndFrame(clip);

    if (fullClip) {
      const bindingId = group.bindingId ?? input.nextId();
      if (!alreadyMovedAudioIds.has(clip.id)) {
        narrationReplacements.set(clip.id, [
          {
            ...clip,
            timelineStartFrame: Math.max(0, clipStart + clampedDelta),
            speechBindingId: bindingId,
          },
        ]);
        alreadyMovedAudioIds.add(clip.id);
        audioChanged = true;
      }
      for (const cue of orderedGroupCues) {
        cuePatches.set(cue.id, {
          deltaFrames: clampedDelta,
          speechBindingId: bindingId,
        });
        alreadyMovedCueIds.add(cue.id);
        subtitleChanged = true;
      }
      continue;
    }

    // Partition orderedGroupCues into alternating contiguous runs (selected vs unselected).
    type CueRun = {
      selected: boolean;
      cues: SubtitleCue[];
      sliceStart: number;
      sliceEnd: number;
    };
    const runs: CueRun[] = [];
    let idx = 0;
    while (idx < orderedGroupCues.length) {
      const isSelected = selectedCueIds.has(orderedGroupCues[idx].id);
      const startIdx = idx;
      while (
        idx + 1 < orderedGroupCues.length &&
        selectedCueIds.has(orderedGroupCues[idx + 1].id) === isSelected
      ) {
        idx += 1;
      }
      const endIdx = idx;
      const startRange = computeCueSpeechSliceRange(
        clip,
        orderedGroupCues,
        orderedGroupCues[startIdx].id
      );
      const endRange = computeCueSpeechSliceRange(
        clip,
        orderedGroupCues,
        orderedGroupCues[endIdx].id
      );
      const rawSliceStart = startIdx === 0 ? clipStart : (startRange?.sliceStart ?? clipStart);
      const rawSliceEnd =
        endIdx === orderedGroupCues.length - 1 ? clipEnd : (endRange?.sliceEnd ?? clipEnd);
      runs.push({
        selected: isSelected,
        cues: orderedGroupCues.slice(startIdx, endIdx + 1),
        sliceStart: Math.max(clipStart, rawSliceStart),
        sliceEnd: Math.min(clipEnd, rawSliceEnd),
      });
      idx += 1;
    }

    // Guard valid monotonic partition; fallback to moving only selected cues if degenerate.
    const validPartition =
      runs.length > 1 &&
      runs.every(run => run.sliceEnd > run.sliceStart) &&
      runs.every((run, i) => i === 0 || run.sliceStart === runs[i - 1].sliceEnd);
    if (!validPartition) {
      for (const cue of orderedGroupCues) {
        if (!selectedCueIds.has(cue.id)) continue;
        cuePatches.set(cue.id, { deltaFrames: clampedDelta });
        alreadyMovedCueIds.add(cue.id);
        subtitleChanged = true;
      }
      continue;
    }

    const firstUnselectedIdx = runs.findIndex(run => !run.selected);
    const keepOriginalIdIdx = firstUnselectedIdx >= 0 ? firstUnselectedIdx : 0;
    const replacementClips: AudioClip[] = [];

    for (let i = 0; i < runs.length; i += 1) {
      const run = runs[i];
      const offset = run.sliceStart - clipStart;
      const durationFrames = run.sliceEnd - run.sliceStart;
      const isFirst = i === 0;
      const isLast = i === runs.length - 1;
      const bindingId =
        i === keepOriginalIdIdx && group.bindingId
          ? group.bindingId
          : input.nextId();
      const nextClipId = i === keepOriginalIdIdx ? clip.id : input.nextId();
      replacementClips.push({
        ...clip,
        id: nextClipId,
        timelineStartFrame: run.selected
          ? Math.max(0, run.sliceStart + clampedDelta)
          : run.sliceStart,
        sourceInFrame: clip.sourceInFrame + offset,
        sourceOutFrame: clip.sourceInFrame + offset + durationFrames,
        durationFrames,
        fadeInFrames: isFirst ? clip.fadeInFrames : DEFAULT_NARRATION_FADE_IN_FRAMES,
        fadeOutFrames: isLast ? clip.fadeOutFrames : DEFAULT_NARRATION_FADE_OUT_FRAMES,
        speechBindingId: bindingId,
      });
      alreadyMovedAudioIds.add(nextClipId);
      for (const cue of run.cues) {
        if (run.selected) {
          cuePatches.set(cue.id, {
            deltaFrames: clampedDelta,
            speechBindingId: bindingId,
          });
          alreadyMovedCueIds.add(cue.id);
        } else {
          cuePatches.set(cue.id, { speechBindingId: bindingId });
        }
        subtitleChanged = true;
      }
    }
    narrationReplacements.set(clip.id, replacementClips);
    alreadyMovedAudioIds.add(clip.id);
    audioChanged = true;
  }

  // Remaining selected subtitle cues (screen-text or unlinked dialogue)
  for (const cueId of analyzed.subtitleCueIds) {
    if (alreadyMovedCueIds.has(cueId)) continue;
    cuePatches.set(cueId, { deltaFrames: clampedDelta });
    alreadyMovedCueIds.add(cueId);
    subtitleChanged = true;
  }

  if (cuePatches.size > 0) {
    let anyCueUpdated = false;
    const nextTracks = workingSub.tracks.map(track => {
      let trackDirty = false;
      const nextCues = track.cues.map(cue => {
        const patch = cuePatches.get(cue.id);
        if (!patch) return cue;
        trackDirty = true;
        anyCueUpdated = true;
        const nextStart =
          patch.deltaFrames !== undefined
            ? Math.max(0, cue.startFrame + patch.deltaFrames)
            : cue.startFrame;
        return {
          ...cue,
          ...(patch.deltaFrames !== undefined
            ? { startFrame: nextStart, timingEdited: true }
            : {}),
          ...(patch.speechBindingId !== undefined
            ? { speechBindingId: patch.speechBindingId }
            : {}),
        };
      });
      return trackDirty ? { ...track, cues: sortCues(nextCues) } : track;
    });
    if (anyCueUpdated) {
      workingSub = { tracks: nextTracks };
      subtitleChanged = true;
    } else {
      subtitleChanged = false;
    }
  }

  // Step D: Move remaining explicitly selected audio clips (not already shifted above).
  const remainingAudioMoveIds = new Set(
    analyzed.audioClipIds.filter(id => !alreadyMovedAudioIds.has(id))
  );
  if (narrationReplacements.size > 0 || remainingAudioMoveIds.size > 0) {
    let anyTrackUpdated = false;
    const nextTracks = workingAudio.tracks.map(track => {
      const hasNarrationReplacement =
        track.kind === "narration" &&
        track.clips.some(clip => narrationReplacements.has(clip.id));
      const hasRemainingMove = track.clips.some(clip =>
        remainingAudioMoveIds.has(clip.id)
      );
      if (!hasNarrationReplacement && !hasRemainingMove) return track;
      anyTrackUpdated = true;
      const nextClips = track.clips
        .flatMap(clip => {
          if (track.kind === "narration" && narrationReplacements.has(clip.id)) {
            return narrationReplacements.get(clip.id)!;
          }
          if (remainingAudioMoveIds.has(clip.id)) {
            return [
              {
                ...clip,
                timelineStartFrame: Math.max(
                  0,
                  clip.timelineStartFrame + clampedDelta
                ),
              },
            ];
          }
          return [clip];
        })
        .sort((left, right) => left.timelineStartFrame - right.timelineStartFrame);
      return { ...track, clips: nextClips };
    });
    if (anyTrackUpdated) {
      workingAudio = { tracks: nextTracks };
      audioChanged = true;
    }
  }

  const changed = visualChanged || subtitleChanged || audioChanged;
  return {
    status: "ok",
    document: changed && visualChanged ? workingDoc : input.document,
    subtitleState: subtitleChanged ? workingSub : input.subtitleState,
    audioState: audioChanged ? workingAudio : input.audioState,
    appliedDeltaFrames: changed ? clampedDelta : 0,
    changed,
    visualChanged,
    subtitleChanged,
    audioChanged,
  };
}
