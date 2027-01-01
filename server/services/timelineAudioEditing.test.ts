import { beforeEach, describe, expect, it } from "vitest";
import {
  createStory,
  createStoryAudioAssetRow,
  getStoryTimeline,
  resetMemoryStateForTesting,
  updateStoryTimeline,
} from "../db";
import { clearVisualEditUndoForTesting } from "./visualEditUndoJournal";
import { clearVisualEditSessionsForTesting } from "./visualEditSessionRegistry";
import { NEW_MUSIC_TRACK_TARGET, REPLACE_MUSIC_TRACK_TARGET } from "../../shared/timelineAudioModel";
import {
  adjustAudioRangeForStory,
  bindSpeechForStory,
  deleteAudioClipForStory,
  insertAudioClipForStory,
  reuseBookMusicForStory,
  insertGeneratedAudioClipForStory,
  moveAudioClipForStory,
  moveBoundSpeechForStory,
  reclassifyAudioClipForStory,
  setAudioClipGainForStory,
  splitAudioClipForStory,
  trimAudioClipForStory,
  undoLatestTimelineMediaEditForStory,
  unbindSpeechForStory,
} from "./timelineAudioEditing";
import {
  editSubtitleTextForStory,
  initializeSubtitlesForStory,
} from "./timelineSubtitleEditing";

const USER_ID = 1;
const EPOCH = "tab-a";
let opCounter = 0;
const nextOp = () => ({
  editorSessionEpoch: EPOCH,
  operationId: `op-${++opCounter}`,
});

async function seedStory(): Promise<number> {
  const story = await createStory({
    userId: USER_ID,
    title: "audio-edit",
    body: { _revision: 1, shots: [] },
  });
  await updateStoryTimeline({
    storyId: story.id,
    userId: USER_ID,
    expectedVersion: 0,
    items: [],
    visualLayerState: { count: 1, hidden: [] },
  });
  return story.id;
}

async function seedReadyAsset(
  storyId: number,
  durationFrames = 300
): Promise<number> {
  const asset = await createStoryAudioAssetRow({
    storyId,
    userId: USER_ID,
    storageKey: "a".repeat(32),
    displayName: "music.mp3",
    sourceKind: "local-upload",
    status: "ready",
    durationFrames,
    durationSeconds: durationFrames / 30,
    sampleRate: 44100,
    channels: 2,
    checksum: "c".repeat(64),
  });
  return asset.id;
}

async function audioState(storyId: number) {
  const row = (await getStoryTimeline(storyId, USER_ID)) as {
    extensions?: {
      audioTracks?: { tracks: { kind: string; clips: unknown[] }[] };
    };
  } | null;
  return row?.extensions?.audioTracks ?? null;
}
async function subtitleCues(storyId: number) {
  const row = (await getStoryTimeline(storyId, USER_ID)) as {
    extensions?: {
      subtitleTracks?: {
        tracks: {
          cues: Array<{
            id: string;
            textRevision: number;
            speechBindingId?: string;
          }>;
        }[];
      };
    };
  } | null;
  return row?.extensions?.subtitleTracks?.tracks?.[0]?.cues ?? [];
}
async function narrationClips(storyId: number) {
  const state = await audioState(storyId);
  return (
    (state?.tracks.find(t => t.kind === "narration")?.clips as Array<{
      id: string;
      timelineStartFrame: number;
      textStale?: boolean;
      speechBindingId?: string;
    }>) ?? []
  );
}
async function version(storyId: number) {
  const row = await getStoryTimeline(storyId, USER_ID);
  return (row as { version: number }).version;
}

beforeEach(() => {
  resetMemoryStateForTesting();
  clearVisualEditUndoForTesting();
  clearVisualEditSessionsForTesting();
  opCounter = 0;
});

describe("timelineAudioEditing", () => {
  it("writes both halves in one undoable, replay-safe operation", async () => {
    const storyId = await seedStory();
    const scope = { storyId, userId: USER_ID };
    const assetId = await seedReadyAsset(storyId);
    await insertAudioClipForStory({ ...scope, operation: nextOp(), kind: "sfx", assetId, timelineStartFrame: 10 });
    const before = await audioState(storyId);
    const [clip] = before!.tracks.find(t => t.kind === "sfx")!.clips as { id: string }[];
    const v = await version(storyId);
    const command = { ...scope, clipId: clip.id, atFrame: 61, operation: nextOp() };
    expect(await splitAudioClipForStory(command)).toMatchObject({ status: "ok", timelineVersion: v + 1 });
    await splitAudioClipForStory(command);
    expect(await version(storyId)).toBe(v + 1);
    expect((await audioState(storyId))!.tracks.find(t => t.kind === "sfx")!.clips).toHaveLength(2);
    await undoLatestTimelineMediaEditForStory({ ...scope, operation: nextOp() });
    expect(await audioState(storyId)).toEqual(before);
  });
  it("atomically stacks a music clip onto a newly created music track when trackId is NEW_MUSIC_TRACK_TARGET", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 180);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 0,
    });
    const res = await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      trackId: NEW_MUSIC_TRACK_TARGET,
      assetId,
      timelineStartFrame: 30,
    });
    expect(res.status).toBe("ok");
    const tracks = (await audioState(storyId))!.tracks.filter(t => t.kind === "music") as Array<{
      id?: string;
      clips: Array<{ timelineStartFrame: number }>;
    }>;
    expect(tracks).toHaveLength(2);
    expect(tracks[0].clips).toHaveLength(1);
    expect(tracks[1].clips).toHaveLength(1);
    expect(tracks[1].clips[0].timelineStartFrame).toBe(30);
    await undoLatestTimelineMediaEditForStory({ storyId, userId: USER_ID, operation: nextOp() });
    const afterUndo = (await audioState(storyId))!.tracks.filter(t => t.kind === "music");
    expect(afterUndo).toHaveLength(1);
  });
  it("atomically replaces all existing clips on the music track when trackId is REPLACE_MUSIC_TRACK_TARGET and restores them on undo", async () => {
    const storyId = await seedStory();
    const oldAsset = await seedReadyAsset(storyId, 150);
    const newAsset = await seedReadyAsset(storyId, 600);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId: oldAsset,
      timelineStartFrame: 0,
    });
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId: oldAsset,
      timelineStartFrame: 150,
    });
    const before = await audioState(storyId);
    expect(before!.tracks.find(t => t.kind === "music")!.clips).toHaveLength(2);

    const res = await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      trackId: REPLACE_MUSIC_TRACK_TARGET,
      assetId: newAsset,
      timelineStartFrame: 0,
    });
    expect(res.status).toBe("ok");
    const after = (await audioState(storyId))!.tracks.find(t => t.kind === "music")!.clips as Array<{
      assetId: number;
      durationFrames: number;
    }>;
    expect(after).toHaveLength(1);
    expect(after[0].assetId).toBe(newAsset);
    expect(after[0].durationFrames).toBe(600);

    await undoLatestTimelineMediaEditForStory({ storyId, userId: USER_ID, operation: nextOp() });
    expect(await audioState(storyId)).toEqual(before);
  });
  it("atomically replaces only the targeted clip when replaceClipId is provided and restores it on undo", async () => {
    const storyId = await seedStory();
    const keepAsset = await seedReadyAsset(storyId, 90);
    const oldAsset = await seedReadyAsset(storyId, 60);
    const newAsset = await seedReadyAsset(storyId, 45);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "sfx",
      assetId: keepAsset,
      timelineStartFrame: 0,
    });
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "sfx",
      assetId: oldAsset,
      timelineStartFrame: 120,
    });
    const before = await audioState(storyId);
    const beforeClips = before!.tracks.find(t => t.kind === "sfx")!.clips as Array<{
      id: string;
      assetId: number;
      timelineStartFrame: number;
    }>;
    expect(beforeClips).toHaveLength(2);
    const targetClip = beforeClips.find(clip => clip.assetId === oldAsset)!;

    const replaced = await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "sfx",
      replaceClipId: targetClip.id,
      assetId: newAsset,
      timelineStartFrame: targetClip.timelineStartFrame,
    });
    expect(replaced.status).toBe("ok");
    const afterClips = (await audioState(storyId))!.tracks.find(t => t.kind === "sfx")!.clips as Array<{
      id: string;
      assetId: number;
      timelineStartFrame: number;
      durationFrames: number;
    }>;
    expect(afterClips).toHaveLength(2);
    expect(afterClips.find(clip => clip.assetId === keepAsset)).toBeTruthy();
    expect(afterClips.find(clip => clip.assetId === oldAsset)).toBeUndefined();
    expect(afterClips.find(clip => clip.assetId === newAsset)).toMatchObject({
      timelineStartFrame: 120,
      durationFrames: 45,
    });

    await undoLatestTimelineMediaEditForStory({ storyId, userId: USER_ID, operation: nextOp() });
    expect(await audioState(storyId)).toEqual(before);
  });
  it("atomically splits at playhead and lowers gain for from-playhead mix edits, restoring intact clip on undo", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 2970);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 0,
      gain: 1,
    });
    const before = await audioState(storyId);
    const adjusted = await adjustAudioRangeForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      trackId: "music",
      range: "from-playhead",
      startFrame: 2010,
      mixOperation: { type: "gain-relative", multiplier: 0.55 },
    });
    expect(adjusted.status).toBe("ok");
    const afterClips = (await audioState(storyId))!.tracks.find(t => t.kind === "music")!.clips as Array<{
      timelineStartFrame: number;
      durationFrames: number;
      gain: number;
    }>;
    expect(afterClips).toHaveLength(2);
    expect(afterClips[0]).toMatchObject({ timelineStartFrame: 0, durationFrames: 2010, gain: 1 });
    expect(afterClips[1]).toMatchObject({ timelineStartFrame: 2010, durationFrames: 960, gain: 0.55 });

    await undoLatestTimelineMediaEditForStory({ storyId, userId: USER_ID, operation: nextOp() });
    expect(await audioState(storyId)).toEqual(before);
  });
  it("splits twice for window mix edits and mutates only the targeted middle window", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 1200);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 0,
      gain: 1,
    });
    const adjusted = await adjustAudioRangeForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      trackId: "music",
      range: "window",
      startFrame: 600,
      endFrame: 690,
      mixOperation: { type: "mute", muted: true },
    });
    expect(adjusted.status).toBe("ok");
    const clips = (await audioState(storyId))!.tracks.find(t => t.kind === "music")!.clips as Array<{
      timelineStartFrame: number;
      durationFrames: number;
      muted: boolean;
    }>;
    expect(clips).toHaveLength(3);
    expect(clips[0]).toMatchObject({ timelineStartFrame: 0, durationFrames: 600, muted: false });
    expect(clips[1]).toMatchObject({ timelineStartFrame: 600, durationFrames: 90, muted: true });
    expect(clips[2]).toMatchObject({ timelineStartFrame: 690, durationFrames: 510, muted: false });
  });
  it("insert requires a ready, owned asset and defaults the source range to the asset length", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 300);

    const denied = await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId: 999999,
      timelineStartFrame: 0,
    });
    expect(denied).toMatchObject({ status: "error", errorKind: "invalid" });

    const inserted = await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 30,
    });
    expect(inserted).toMatchObject({ status: "ok", changed: true });
    const state = await audioState(storyId);
    const clip = state!.tracks.find(t => t.kind === "music")!.clips[0] as {
      sourceInFrame: number;
      sourceOutFrame: number;
      durationFrames: number;
      timelineStartFrame: number;
    };
    expect(clip).toMatchObject({
      sourceInFrame: 0,
      sourceOutFrame: 300,
      durationFrames: 300,
      timelineStartFrame: 30,
    });
  });

  it("move / trim / gain / reclassify / delete each bump the version once; no-op returns changed:false", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 0,
    });
    let v = await version(storyId);
    const clipId = (
      (await audioState(storyId))!.tracks.find(t => t.kind === "music")!
        .clips[0] as { id: string }
    ).id;

    for (const run of [
      () =>
        moveAudioClipForStory({
          storyId,
          userId: USER_ID,
          operation: nextOp(),
          clipId,
          toStartFrame: 45,
        }),
      () =>
        trimAudioClipForStory({
          storyId,
          userId: USER_ID,
          operation: nextOp(),
          clipId,
          edge: "end",
          deltaFrames: -30,
        }),
      () =>
        setAudioClipGainForStory({
          storyId,
          userId: USER_ID,
          operation: nextOp(),
          clipId,
          gain: 0.18,
        }),
      () =>
        reclassifyAudioClipForStory({
          storyId,
          userId: USER_ID,
          operation: nextOp(),
          clipId,
          toKind: "ambience",
        }),
    ]) {
      const result = await run();
      expect(result).toMatchObject({
        status: "ok",
        changed: true,
        timelineVersion: v + 1,
      });
      v += 1;
    }

    const noop = await moveAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId,
      toStartFrame: 45,
    });
    expect(noop).toMatchObject({
      status: "ok",
      changed: false,
      timelineVersion: v,
    });

    const deleted = await deleteAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId,
    });
    expect(deleted).toMatchObject({ status: "ok", timelineVersion: v + 1 });
  });

  it("round-trips generated dialogue metadata and keeps it through free clip edits", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 120);
    const inserted = await insertGeneratedAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "dialogue",
      assetId,
      timelineStartFrame: 30,
      speakerId: "character-mother",
      speakerLabel: "母亲",
      soundPlanVersionId: "version-1",
      soundPlanRowId: "row-1",
    });
    expect(inserted).toMatchObject({ status: "ok", changed: true });
    const dialogue = (await audioState(storyId))!.tracks.find(
      track => track.kind === "dialogue"
    )!.clips[0] as {
      id: string;
      assetId: number;
      speakerId: string;
      speakerLabel: string;
      soundPlanVersionId: string;
      soundPlanRowId: string;
    };
    expect(dialogue).toMatchObject({
      assetId,
      speakerId: "character-mother",
      speakerLabel: "母亲",
      soundPlanVersionId: "version-1",
      soundPlanRowId: "row-1",
    });

    await moveAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId: dialogue.id,
      toStartFrame: 90,
    });
    await setAudioClipGainForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId: dialogue.id,
      gain: 0.5,
    });
    expect(
      (await audioState(storyId))!.tracks.find(
        track => track.kind === "dialogue"
      )!.clips[0]
    ).toMatchObject({
      assetId,
      timelineStartFrame: 90,
      gain: 0.5,
      speakerId: "character-mother",
      soundPlanVersionId: "version-1",
      soundPlanRowId: "row-1",
    });
  });

  it("no-speed invariant: trim-left syncs sourceIn and shifts start; the source range is never stretched by a move", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 300);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 60,
    });
    const clipId = (
      (await audioState(storyId))!.tracks.find(t => t.kind === "music")!
        .clips[0] as { id: string }
    ).id;
    await trimAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId,
      edge: "start",
      deltaFrames: 40,
    });
    await moveAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId,
      toStartFrame: 200,
    });
    const clip = (await audioState(storyId))!.tracks.find(
      t => t.kind === "music"
    )!.clips[0] as {
      sourceInFrame: number;
      sourceOutFrame: number;
      durationFrames: number;
      timelineStartFrame: number;
    };
    expect(clip).toMatchObject({
      sourceInFrame: 40,
      sourceOutFrame: 300,
      durationFrames: 260,
      timelineStartFrame: 200,
    });

    const beforeRejectedTrim = await version(storyId);
    const beyondAsset = await trimAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      clipId,
      edge: "end",
      deltaFrames: 1,
    });
    expect(beyondAsset).toMatchObject({
      status: "error",
      errorKind: "invalid",
    });
    expect(await version(storyId)).toBe(beforeRejectedTrim);
    expect(
      (await audioState(storyId))!.tracks.find(t => t.kind === "music")!
        .clips[0]
    ).toMatchObject({ sourceOutFrame: 300, durationFrames: 260 });
  });

  it("binding: bind then move-bound shifts both cue and narration by the same delta; a partner out of bounds fails whole", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 90);
    await initializeSubtitlesForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      candidates: [
        {
          startFrame: 60,
          durationFrames: 45,
          text: "第一句",
          provenance: { kind: "manual" },
          sourceTextRevision: 0,
        },
      ],
    });
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "narration",
      assetId,
      timelineStartFrame: 60,
    });
    const cueId = (await subtitleCues(storyId))[0].id;
    const narrId = (await narrationClips(storyId))[0].id;

    const bound = await bindSpeechForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      subtitleCueId: cueId,
      narrationClipId: narrId,
    });
    expect(bound).toMatchObject({ status: "ok", changed: true });
    const bindingId = (await subtitleCues(storyId))[0].speechBindingId!;
    expect((await narrationClips(storyId))[0].speechBindingId).toBe(bindingId);

    const moved = await moveBoundSpeechForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      bindingId,
      deltaFrames: 30,
    });
    expect(moved).toMatchObject({ status: "ok", changed: true });
    expect((await subtitleCues(storyId))[0]).toMatchObject({ startFrame: 90 });
    expect((await narrationClips(storyId))[0].timelineStartFrame).toBe(90);

    const outOfBounds = await moveBoundSpeechForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      bindingId,
      deltaFrames: -999,
    });
    expect(outOfBounds).toMatchObject({ status: "error" });
    // Nothing moved.
    expect((await subtitleCues(storyId))[0]).toMatchObject({ startFrame: 90 });

    const unbound = await unbindSpeechForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      bindingId,
    });
    expect(unbound).toMatchObject({ status: "ok", changed: true });
    expect((await subtitleCues(storyId))[0].speechBindingId).toBeUndefined();
    expect((await narrationClips(storyId))[0].speechBindingId).toBeUndefined();
  });

  it("editing a bound cue's text marks the narration text-stale in the same CAS — zero provider calls", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId, 90);
    await initializeSubtitlesForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      candidates: [
        {
          startFrame: 0,
          durationFrames: 45,
          text: "旧文字",
          provenance: { kind: "manual" },
          sourceTextRevision: 0,
        },
      ],
    });
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "narration",
      assetId,
      timelineStartFrame: 0,
    });
    const cue = (await subtitleCues(storyId))[0];
    const narrId = (await narrationClips(storyId))[0].id;
    await bindSpeechForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      subtitleCueId: cue.id,
      narrationClipId: narrId,
    });

    expect((await narrationClips(storyId))[0].textStale).toBeFalsy();
    const edited = await editSubtitleTextForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      cueId: cue.id,
      text: "改过的文字",
      expectedTextRevision: cue.textRevision,
    });
    expect(edited).toMatchObject({ status: "ok", changed: true });
    expect((await narrationClips(storyId))[0].textStale).toBe(true);
    // The narration clip itself is untouched otherwise (not deleted, not moved).
    expect((await narrationClips(storyId))[0]).toMatchObject({
      id: narrId,
      timelineStartFrame: 0,
    });
  });

  it("a media undo of an audio command restores both slices from the pre-command snapshot", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 0,
    });
    expect(
      (await audioState(storyId))!.tracks.find(t => t.kind === "music")!.clips
    ).toHaveLength(1);

    const undo = await undoLatestTimelineMediaEditForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
    });
    expect(undo).toMatchObject({ status: "ok", changed: true });
    const after = await audioState(storyId);
    expect(
      after?.tracks.find(t => t.kind === "music")?.clips ?? []
    ).toHaveLength(0);
  });

  it("does not read a cross-Story or non-ready asset", async () => {
    const storyA = await seedStory();
    const storyB = await createStory({
      userId: USER_ID,
      title: "b",
      body: { _revision: 1, shots: [] },
    });
    await updateStoryTimeline({
      storyId: storyB.id,
      userId: USER_ID,
      expectedVersion: 0,
      items: [],
    });
    const assetInA = await seedReadyAsset(storyA);
    const pendingInB = await createStoryAudioAssetRow({
      storyId: storyB.id,
      userId: USER_ID,
      storageKey: "b".repeat(32),
      displayName: "pending",
      sourceKind: "local-upload",
      status: "pending",
    });

    expect(
      await insertAudioClipForStory({
        storyId: storyB.id,
        userId: USER_ID,
        operation: nextOp(),
        kind: "music",
        assetId: assetInA,
        timelineStartFrame: 0,
      })
    ).toMatchObject({ status: "error" });
    expect(
      await insertAudioClipForStory({
        storyId: storyB.id,
        userId: USER_ID,
        operation: nextOp(),
        kind: "music",
        assetId: pendingInB.id,
        timelineStartFrame: 0,
      })
    ).toMatchObject({ status: "error" });
  });

  it("does not reapply an old relative command after more than 200 later edits and a restart", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId);
    await insertAudioClipForStory({
      storyId,
      userId: USER_ID,
      operation: nextOp(),
      kind: "music",
      assetId,
      timelineStartFrame: 0,
    });
    const clipId = (
      (await audioState(storyId))!.tracks.find(track => track.kind === "music")!
        .clips[0] as { id: string }
    ).id;
    const oldOperation = {
      editorSessionEpoch: EPOCH,
      operationId: "old-relative-move",
    };
    await expect(
      moveAudioClipForStory({
        storyId,
        userId: USER_ID,
        operation: oldOperation,
        clipId,
        toStartFrame: 1,
      })
    ).resolves.toMatchObject({ status: "ok", changed: true });

    for (let index = 0; index < 205; index += 1) {
      await expect(
        moveAudioClipForStory({
          storyId,
          userId: USER_ID,
          operation: nextOp(),
          clipId,
          toStartFrame: index + 2,
        })
      ).resolves.toMatchObject({ status: "ok", changed: true });
    }
    clearVisualEditUndoForTesting();

    await expect(
      moveAudioClipForStory({
        storyId,
        userId: USER_ID,
        operation: oldOperation,
        clipId,
        toStartFrame: 1,
      })
    ).resolves.toMatchObject({ status: "ok", changed: false });
    expect(
      (await audioState(storyId))!.tracks.find(track => track.kind === "music")!
        .clips[0]
    ).toMatchObject({ timelineStartFrame: 206 });
  });
});

describe("book soundtrack reuse", () => {
  it("places multiple tracks sequentially, clips to film length, and deduplicates concurrent requests", async () => {
    const storyId = await seedStory();
    const first = await seedReadyAsset(storyId, 90);
    const second = await seedReadyAsset(storyId, 300);
    const input = {storyId, userId: USER_ID, planId: "confirmed-a", assetIds: [first, second, first], durationFrames: 210};
    const results = await Promise.all([reuseBookMusicForStory(input), reuseBookMusicForStory(input)]);
    expect(results.every(r => r.status === "ok")).toBe(true);
    const state = await audioState(storyId);
    expect(state?.tracks.find(t => t.kind === "music")?.clips).toMatchObject([
      {assetId: first, timelineStartFrame: 0, durationFrames: 90},
      {assetId: second, timelineStartFrame: 90, durationFrames: 120},
    ]);
  });
  it("preserves manual music and never resurrects music deleted after adoption", async () => {
    const storyId = await seedStory();
    const assetId = await seedReadyAsset(storyId);
    const input = {storyId, userId: USER_ID, planId: "original", assetIds: [assetId], durationFrames: 150};
    await reuseBookMusicForStory(input);
    const clip = (await audioState(storyId))!.tracks.find(t => t.kind === "music")!.clips[0] as {id: string};
    await deleteAudioClipForStory({storyId, userId: USER_ID, operation: nextOp(), clipId: clip.id});
    await reuseBookMusicForStory({...input, planId: "revision"});
    expect((await audioState(storyId))!.tracks.find(t => t.kind === "music")!.clips).toEqual([]);
    await insertAudioClipForStory({storyId, userId: USER_ID, operation: nextOp(), kind: "music", assetId, timelineStartFrame: 20, gain: 0.7});
    const before = await audioState(storyId);
    const newAsset = await seedReadyAsset(storyId);
    await reuseBookMusicForStory({...input, planId: "another", assetIds: [newAsset]});
    expect(await audioState(storyId)).toEqual(before);
  });
  it("rejects foreign and not-ready assets without touching the timeline", async () => {
    const storyId = await seedStory();
    const foreign = await seedStory();
    const assetId = await seedReadyAsset(foreign);
    const before = await version(storyId);
    expect(await reuseBookMusicForStory({storyId, userId: USER_ID, planId: "forged", assetIds: [assetId], durationFrames: 210})).toMatchObject({status: "error"});
    expect(await version(storyId)).toBe(before);
  });
});
