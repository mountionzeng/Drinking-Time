import { describe, expect, it } from "vitest";
import type { StoryTimelineItem } from "./storyMaterial";
import { emptyAudioState, insertAudioClip, type TimelineAudioState } from "./timelineAudioModel";
import {
  bindUnlinkedSfxToVideoShots,
  parseLinkedVisualTarget,
  restoreVisualLinkedAudioTracks,
  syncVisualLinkedAudio,
} from "./timelineVisualAudioSync";

function shot(
  stableShotId: string,
  startFrame: number,
  durationFrames: number,
  extra?: Partial<StoryTimelineItem>
): StoryTimelineItem {
  return {
    stableShotId,
    included: true,
    position: 0,
    timelineStartFrame: startFrame,
    durationFrames,
    plannedDurationMs: Math.round((durationFrames * 1000) / 30),
    transform: { scale: 1, x: 0, y: 0 },
    ...extra,
  } as StoryTimelineItem;
}

function addClip(
  state: TimelineAudioState,
  input: Parameters<typeof insertAudioClip>[1]
): TimelineAudioState {
  const res = insertAudioClip(state, input);
  if (res.status !== "ok") throw new Error(res.message);
  return res.state;
}

describe("timelineVisualAudioSync", () => {
  it("parses linkedVisualSourceId and linkedShotId cleanly", () => {
    expect(
      parseLinkedVisualTarget({ linkedVisualSourceId: "primary:shot-a:take-12" })
    ).toEqual({ kind: "shot", stableShotId: "shot-a" });
    expect(
      parseLinkedVisualTarget({ linkedVisualSourceId: "clip:camera-seg:1" })
    ).toEqual({ kind: "clip", clipId: "camera-seg:1" });
    expect(parseLinkedVisualTarget({ linkedShotId: "shot-b" })).toEqual({
      kind: "shot",
      stableShotId: "shot-b",
    });
    expect(parseLinkedVisualTarget({})).toBeNull();
  });

  it("moves, trims, splits, and deletes linked sfx/source while NEVER touching narration, dialogue, or music", () => {
    const before = [
      shot("s1", 0, 150, { position: 0 }),
      shot("s2", 150, 150, { position: 1 }),
    ];
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-1",
      kind: "sfx",
      assetId: 1,
      timelineStartFrame: 0,
      sourceOutFrame: 150,
      linkedShotId: "s1",
    });
    audio = addClip(audio, {
      id: "src-1",
      kind: "source",
      assetId: 2,
      timelineStartFrame: 150,
      sourceOutFrame: 150,
      linkedVisualSourceId: "primary:s2:take-9",
    });
    audio = addClip(audio, {
      id: "narr-1",
      kind: "narration",
      assetId: 3,
      timelineStartFrame: 10,
      sourceOutFrame: 200,
    });
    audio = addClip(audio, {
      id: "mus-1",
      kind: "music",
      assetId: 4,
      timelineStartFrame: 0,
      sourceOutFrame: 300,
    });
    audio = addClip(audio, {
      id: "dlg-1",
      kind: "dialogue",
      assetId: 5,
      timelineStartFrame: 30,
      sourceOutFrame: 90,
      speakerId: "unassigned",
    });

    // Move s1 right by 60 frames and shrink s2 tail by 50 frames
    const afterMoveTrim = [
      shot("s1", 60, 150, { position: 0 }),
      shot("s2", 150, 100, { position: 1 }),
    ];
    const moved = syncVisualLinkedAudio({
      beforeItems: before,
      afterItems: afterMoveTrim,
      audioState: audio,
    });
    expect(moved.changed).toBe(true);
    expect(moved.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 60,
      durationFrames: 150,
    });
    expect(moved.state.tracks.find(t => t.kind === "source")!.clips[0]).toMatchObject({
      timelineStartFrame: 150,
      sourceOutFrame: 100,
      durationFrames: 100,
    });
    // Isolated tracks untouched
    expect(moved.state.tracks.find(t => t.kind === "narration")).toEqual(
      audio.tracks.find(t => t.kind === "narration")
    );
    expect(moved.state.tracks.find(t => t.kind === "music")).toEqual(
      audio.tracks.find(t => t.kind === "music")
    );
    expect(moved.state.tracks.find(t => t.kind === "dialogue")).toEqual(
      audio.tracks.find(t => t.kind === "dialogue")
    );

    // Split s1 at frame 120
    const splitRes = syncVisualLinkedAudio({
      beforeItems: afterMoveTrim,
      afterItems: [
        shot("s1", 60, 60, { position: 0 }),
        shot("s1-r", 120, 90, { position: 1 }),
        shot("s2", 150, 100, { position: 2 }),
      ],
      audioState: moved.state,
      splitHint: { sourceStableShotId: "s1", rightStableShotId: "s1-r", cutFrame: 120 },
      nextClipId: () => "sfx-1-r",
    });
    expect(splitRes.changed).toBe(true);
    expect(splitRes.state.tracks.find(t => t.kind === "sfx")!.clips).toMatchObject([
      { id: "sfx-1", timelineStartFrame: 60, sourceInFrame: 0, sourceOutFrame: 60, durationFrames: 60, linkedShotId: "s1" },
      { id: "sfx-1-r", timelineStartFrame: 120, sourceInFrame: 60, sourceOutFrame: 150, durationFrames: 90, linkedShotId: "s1-r" },
    ]);

    // Delete s2 -> removes src-1, leaves narration/music/dialogue intact
    const deleted = syncVisualLinkedAudio({
      beforeItems: [
        shot("s1", 60, 60, { position: 0 }),
        shot("s1-r", 120, 90, { position: 1 }),
        shot("s2", 150, 100, { position: 2 }),
      ],
      afterItems: [
        shot("s1", 60, 60, { position: 0 }),
        shot("s1-r", 120, 90, { position: 1 }),
      ],
      audioState: splitRes.state,
    });
    expect(deleted.state.tracks.find(t => t.kind === "source")!.clips).toEqual([]);
    expect(deleted.state.tracks.find(t => t.kind === "narration")!.clips).toHaveLength(1);
    expect(deleted.state.tracks.find(t => t.kind === "music")!.clips).toHaveLength(1);
  });

  it("handles head trims and restores only visual-linked tracks on undo", () => {
    const before = [shot("s1", 0, 150)];
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-1",
      kind: "sfx",
      assetId: 1,
      timelineStartFrame: 0,
      sourceOutFrame: 150,
      linkedShotId: "s1",
    });
    audio = addClip(audio, {
      id: "narr-1",
      kind: "narration",
      assetId: 2,
      timelineStartFrame: 0,
      sourceOutFrame: 100,
    });

    const trimmed = syncVisualLinkedAudio({
      beforeItems: before,
      afterItems: [shot("s1", 30, 120)],
      audioState: audio,
    });
    expect(trimmed.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 30,
      sourceInFrame: 30,
      sourceOutFrame: 150,
      durationFrames: 120,
    });

    // Suppose narration was moved independently before visual undo.
    const currentWithNarrEdit: TimelineAudioState = {
      tracks: trimmed.state.tracks.map(t =>
        t.kind === "narration"
          ? { ...t, clips: t.clips.map(c => ({ ...c, timelineStartFrame: 45 })) }
          : t
      ),
    };
    const restored = restoreVisualLinkedAudioTracks(currentWithNarrEdit, audio);
    expect(restored.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 0,
      sourceInFrame: 0,
      durationFrames: 150,
    });
    expect(restored.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(45);
  });

  it("binds legacy unlinked sfx clips to their covering visual shot and clamps overflow", () => {
    const items = [
      shot("s1", 0, 150, { position: 0 }),
      shot("s2", 150, 90, { position: 1 }),
    ];
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-legacy",
      kind: "sfx",
      assetId: 1,
      timelineStartFrame: 0,
      sourceOutFrame: 180,
    });
    const res = bindUnlinkedSfxToVideoShots(items, audio);
    expect(res.changed).toBe(true);
    expect(res.boundCount).toBe(1);
    expect(res.clampedCount).toBe(1);
    expect(res.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      linkedShotId: "s1",
      durationFrames: 150,
      sourceOutFrame: 150,
    });
  });

  it("reveals head-trimmed audio on head-extend and never shifts untrimmed audio earlier", () => {
    const baseItems = [shot("s1", 0, 300)];
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-trim",
      kind: "sfx",
      assetId: 10,
      timelineStartFrame: 0,
      sourceOutFrame: 300,
      linkedShotId: "s1",
    });

    const headTrimmed = syncVisualLinkedAudio({
      beforeItems: baseItems,
      afterItems: [shot("s1", 60, 240)],
      audioState: audio,
    });
    expect(headTrimmed.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 60,
      sourceInFrame: 60,
      sourceOutFrame: 300,
      durationFrames: 240,
    });

    // Extending head back from 60..300 -> 30..300 reveals 30 frames of trimmed source audio.
    const headExtended = syncVisualLinkedAudio({
      beforeItems: [shot("s1", 60, 240)],
      afterItems: [shot("s1", 30, 270)],
      audioState: headTrimmed.state,
    });
    expect(headExtended.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 30,
      sourceInFrame: 30,
      sourceOutFrame: 300,
      durationFrames: 270,
    });

    // Extending an untrimmed clip (sourceInFrame = 0) leaves it anchored to picture.
    const untrimmedAudio = addClip(emptyAudioState(), {
      id: "sfx-orig",
      kind: "sfx",
      assetId: 11,
      timelineStartFrame: 60,
      sourceOutFrame: 240,
      linkedShotId: "s1",
    });
    const noShift = syncVisualLinkedAudio({
      beforeItems: [shot("s1", 60, 240)],
      afterItems: [shot("s1", 0, 300)],
      audioState: untrimmedAudio,
    });
    expect(noShift.changed).toBe(false);
    expect(noShift.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 60,
      sourceInFrame: 0,
      durationFrames: 240,
    });
  });

  it("reveals tail-trimmed audio up to asset duration on tail-extend and handles rolling trim", () => {
    const assetDurations = new Map([[1, 300], [2, 150]]);
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-1",
      kind: "sfx",
      assetId: 1,
      timelineStartFrame: 0,
      sourceOutFrame: 200,
      linkedShotId: "s1",
    });
    audio = addClip(audio, {
      id: "sfx-2",
      kind: "sfx",
      assetId: 2,
      timelineStartFrame: 200,
      sourceOutFrame: 100,
      linkedShotId: "s2",
    });

    // Tail-extend s1 from 0..200 -> 0..260 (cap at 300 asset duration)
    const extended = syncVisualLinkedAudio({
      beforeItems: [shot("s1", 0, 200, { position: 0 }), shot("s2", 200, 100, { position: 1 })],
      afterItems: [shot("s1", 0, 260, { position: 0 }), shot("s2", 260, 100, { position: 1 })],
      audioState: audio,
      assetDurationFramesById: assetDurations,
    });
    expect(extended.state.tracks.find(t => t.kind === "sfx")!.clips).toMatchObject([
      { id: "sfx-1", timelineStartFrame: 0, sourceOutFrame: 260, durationFrames: 260 },
      { id: "sfx-2", timelineStartFrame: 260, sourceOutFrame: 100, durationFrames: 100 },
    ]);

    // Extending further to 0..360 caps at asset duration 300
    const capped = syncVisualLinkedAudio({
      beforeItems: [shot("s1", 0, 260, { position: 0 }), shot("s2", 260, 100, { position: 1 })],
      afterItems: [shot("s1", 0, 360, { position: 0 }), shot("s2", 360, 100, { position: 1 })],
      audioState: extended.state,
      assetDurationFramesById: assetDurations,
    });
    expect(capped.state.tracks.find(t => t.kind === "sfx")!.clips[0]).toMatchObject({
      timelineStartFrame: 0,
      sourceOutFrame: 300,
      durationFrames: 300,
    });

    // Rolling trim: boundary 150 -> 120 (s1 tail-trimmed, s2 head-extended when previously trimmed)
    const preRoll = addClip(
      addClip(emptyAudioState(), {
        id: "r1",
        kind: "sfx",
        assetId: 1,
        timelineStartFrame: 0,
        sourceOutFrame: 150,
        linkedShotId: "s1",
      }),
      {
        id: "r2",
        kind: "sfx",
        assetId: 2,
        timelineStartFrame: 150,
        sourceInFrame: 30,
        sourceOutFrame: 150,
        linkedShotId: "s2",
      }
    );
    const rolled = syncVisualLinkedAudio({
      beforeItems: [shot("s1", 0, 150, { position: 0 }), shot("s2", 150, 150, { position: 1 })],
      afterItems: [shot("s1", 0, 120, { position: 0 }), shot("s2", 120, 180, { position: 1 })],
      audioState: preRoll,
      assetDurationFramesById: assetDurations,
    });
    expect(rolled.state.tracks.find(t => t.kind === "sfx")!.clips).toMatchObject([
      { id: "r1", timelineStartFrame: 0, sourceOutFrame: 120, durationFrames: 120 },
      { id: "r2", timelineStartFrame: 120, sourceInFrame: 0, sourceOutFrame: 150, durationFrames: 150 },
    ]);
  });

  it("swaps sfx on shot reorder, clamps fades on trim, and stamps linkedShotId on legacy unlinked sfx", () => {
    const before = [
      shot("s1", 0, 120, { position: 0 }),
      shot("s2", 120, 180, { position: 1 }),
    ];
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-legacy-1",
      kind: "sfx",
      assetId: 1,
      timelineStartFrame: 0,
      sourceOutFrame: 120,
      fadeInFrames: 60,
      fadeOutFrames: 60,
    });
    audio = addClip(audio, {
      id: "sfx-2",
      kind: "sfx",
      assetId: 2,
      timelineStartFrame: 120,
      sourceOutFrame: 180,
      linkedShotId: "s2",
    });
    audio = addClip(audio, {
      id: "narr-stay",
      kind: "narration",
      assetId: 3,
      timelineStartFrame: 15,
      sourceOutFrame: 200,
    });

    // Swap order: s2 moves to 0..180, s1 moves to 180..220 (and shrinks to 40f -> fades clamp to 40f)
    const after = [
      shot("s2", 0, 180, { position: 0 }),
      shot("s1", 180, 40, { position: 1 }),
    ];
    const synced = syncVisualLinkedAudio({
      beforeItems: before,
      afterItems: after,
      audioState: audio,
    });
    const sfxClips = synced.state.tracks.find(t => t.kind === "sfx")!.clips;
    expect(sfxClips).toMatchObject([
      { id: "sfx-2", timelineStartFrame: 0, durationFrames: 180, linkedShotId: "s2" },
      {
        id: "sfx-legacy-1",
        timelineStartFrame: 180,
        durationFrames: 40,
        fadeInFrames: 40,
        fadeOutFrames: 40,
        linkedShotId: "s1",
      },
    ]);
    // Narration stays put
    expect(synced.state.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(15);
  });

  it("splits shot-linked SFX into clip-bound halves on bindShotToClipSplit so deleting 01段 removes only the left half", () => {
    const before = [shot("sh-03", 300, 240)];
    let audio = emptyAudioState();
    audio = addClip(audio, {
      id: "sfx-80",
      kind: "sfx",
      assetId: 80,
      timelineStartFrame: 300,
      sourceOutFrame: 240,
      linkedShotId: "sh-03",
    });
    const afterSplit = [
      shot("sh-03", 300, 240, {
        visualClipsReplacePrimary: true,
        visualClips: [
          {
            id: "seg-1",
            takeId: 1707,
            rangeId: 0,
            sourceStableShotId: "sh-03",
            videoUrl: "/v.mp4",
            visualLayer: 0,
            label: "01段",
            sourceStartSec: 0,
            sourceEndSec: 95 / 30,
            offsetMs: 0,
            durationMs: Math.round((95 / 30) * 1000),
          },
          {
            id: "seg-2",
            takeId: 1707,
            rangeId: 0,
            sourceStableShotId: "sh-03",
            videoUrl: "/v.mp4",
            visualLayer: 0,
            label: "02段",
            sourceStartSec: 95 / 30,
            sourceEndSec: 8,
            offsetMs: Math.round((95 / 30) * 1000),
            durationMs: Math.round((145 / 30) * 1000),
          },
        ],
      }),
    ];
    const split = syncVisualLinkedAudio({
      beforeItems: before,
      afterItems: afterSplit,
      audioState: audio,
      splitHint: {
        sourceStableShotId: "sh-03",
        rightStableShotId: "sh-03",
        cutFrame: 395,
        clipSplit: { sourceClipId: "seg-1", rightClipId: "seg-2" },
        bindShotToClipSplit: true,
      },
      nextClipId: () => "sfx-80-r",
    });
    const splitSfx = split.state.tracks.find(t => t.kind === "sfx")!.clips;
    expect(splitSfx).toMatchObject([
      { id: "sfx-80", timelineStartFrame: 300, durationFrames: 95, linkedVisualSourceId: "clip:seg-1", linkedShotId: "sh-03" },
      { id: "sfx-80-r", timelineStartFrame: 395, durationFrames: 145, linkedVisualSourceId: "clip:seg-2", linkedShotId: "sh-03" },
    ]);

    const afterDeleteLeft = [
      {
        ...afterSplit[0],
        visualClips: [afterSplit[0].visualClips![1]],
      },
    ];
    const deleted = syncVisualLinkedAudio({
      beforeItems: afterSplit,
      afterItems: afterDeleteLeft,
      audioState: split.state,
    });
    expect(deleted.state.tracks.find(t => t.kind === "sfx")!.clips).toMatchObject([
      { id: "sfx-80-r", timelineStartFrame: 395, durationFrames: 145, linkedVisualSourceId: "clip:seg-2" },
    ]);
  });
});
