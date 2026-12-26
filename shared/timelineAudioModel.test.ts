import { describe, expect, it } from "vitest";
import {
  AUDIO_TRACK_KINDS,
  addMusicTrack,
  audioMixInputGainAtFrame,
  audioStateEndFrame,
  audioStateSpeedInvariantHolds,
  audioTrackId,
  buildAudioMixPlan,
  deleteAudioClip,
  emptyAudioState,
  insertAudioClip,
  moveAudioClip,
  normalizeAudioState,
  reclassifyAudioClip,
  removeMusicTrack,
  resolveAudioClipsAtFrame,
  resolveAudioMixPlanAtFrame,
  setAudioClipFade,
  setAudioClipGain,
  setAudioClipMuted,
  setAudioTrackGain,
  setAudioTrackMuted,
  splitAudioClip,
  trimAudioClipEnd,
  trimAudioClipStart,
  type TimelineAudioState,
} from "./timelineAudioModel";

function withMusicClip(): TimelineAudioState {
  const result = insertAudioClip(emptyAudioState(), {
    id: "clip-1",
    kind: "music",
    assetId: 42,
    timelineStartFrame: 30,
    sourceInFrame: 0,
    sourceOutFrame: 300,
  });
  if (result.status !== "ok") throw new Error(result.message);
  return result.state;
}

const musicClip = (state: TimelineAudioState) =>
  state.tracks.find(t => t.kind === "music")!.clips[0];

describe("timelineAudioModel", () => {
  it("splits at the absolute frame, preserving cropped source, outer fades and clip metadata", () => {
    const state = withMusicClip();
    Object.assign(musicClip(state), { sourceInFrame: 20, sourceOutFrame: 320, fadeInFrames: 3, fadeOutFrames: 8, gain: 0.4 });
    const split = (atFrame: number) => splitAudioClip(state, { clipId: "clip-1", rightId: "right", atFrame });
    const result = split(80);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error(result.message);
    expect(result.state.tracks.find(t => t.kind === "music")!.clips).toEqual([
      { ...musicClip(state), sourceOutFrame: 70, durationFrames: 50, fadeOutFrames: 0 },
      { ...musicClip(state), id: "right", timelineStartFrame: 80, sourceInFrame: 70, durationFrames: 250, fadeInFrames: 0 },
    ]);
    for (const frame of [29, 30, 330, 30.5]) expect(split(frame).status).toBe("error");
    musicClip(state).speechBindingId = "bound";
    expect(split(80).status).toBe("error");
  });
  it("adds dialogue before the five existing tracks without changing their relative order", () => {
    expect(emptyAudioState().tracks.map(t => t.kind)).toEqual([
      ...AUDIO_TRACK_KINDS,
    ]);
    expect(AUDIO_TRACK_KINDS).toEqual([
      "dialogue",
      "narration",
      "music",
      "ambience",
      "sfx",
      "source",
    ]);
  });

  it("normalizes an existing five-kind document identically and adds only an empty dialogue lane", () => {
    const legacy = {
      tracks: ["narration", "music", "ambience", "sfx", "source"].map(
        (kind, index) => ({
          kind,
          muted: kind === "source",
          defaultGain: 0.5 + index / 10,
          clips: [
            {
              id: `${kind}-legacy`,
              assetId: index + 1,
              timelineStartFrame: index * 30,
              sourceInFrame: 0,
              sourceOutFrame: 90,
              gain: 0.8,
            },
          ],
        })
      ),
    };
    const normalized = normalizeAudioState(legacy);

    expect(normalized.tracks[0]).toEqual({
      kind: "dialogue",
      muted: false,
      defaultGain: 1,
      clips: [],
    });
    expect(normalized.tracks.slice(1)).toEqual(
      legacy.tracks.map(track => ({
        ...track,
        clips: track.clips.map(clip => ({
          ...clip,
          durationFrames: 90,
          muted: false,
          fadeInFrames: 0,
          fadeOutFrames: 0,
        })),
      }))
    );
  });

  it("insert rejects an illegal kind, a duplicate id, and a sub-frame source range", () => {
    const base = withMusicClip();
    expect(
      insertAudioClip(base, {
        id: "clip-2",
        kind: "nope" as never,
        assetId: 1,
        timelineStartFrame: 0,
        sourceOutFrame: 10,
      }).status
    ).toBe("error");
    expect(
      insertAudioClip(base, {
        id: "clip-1",
        kind: "music",
        assetId: 1,
        timelineStartFrame: 0,
        sourceOutFrame: 10,
      }).status
    ).toBe("error");
    expect(
      insertAudioClip(base, {
        id: "clip-3",
        kind: "sfx",
        assetId: 1,
        timelineStartFrame: 0,
        sourceInFrame: 5,
        sourceOutFrame: 5,
      }).status
    ).toBe("error");
  });

  it("move only changes timelineStartFrame, never the source range", () => {
    const state = withMusicClip();
    const moved = moveAudioClip(state, { clipId: "clip-1", toStartFrame: 90 });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(musicClip(moved.state)).toMatchObject({
      timelineStartFrame: 90,
      sourceInFrame: 0,
      sourceOutFrame: 300,
      durationFrames: 300,
    });
    expect(audioStateSpeedInvariantHolds(moved.state)).toBe(true);
    expect(
      moveAudioClip(state, { clipId: "clip-1", toStartFrame: 30 })
    ).toMatchObject({ status: "ok", changed: false });
  });

  it("left trim raises sourceIn + shifts start; right trim lowers sourceOut; both shorten duration by the same amount and keep the no-speed invariant", () => {
    const state = withMusicClip();
    const left = trimAudioClipStart(state, {
      clipId: "clip-1",
      deltaFrames: 20,
    });
    expect(left.status).toBe("ok");
    if (left.status === "ok") {
      expect(musicClip(left.state)).toMatchObject({
        sourceInFrame: 20,
        sourceOutFrame: 300,
        durationFrames: 280,
        timelineStartFrame: 50,
      });
      expect(audioStateSpeedInvariantHolds(left.state)).toBe(true);
    }
    const right = trimAudioClipEnd(state, {
      clipId: "clip-1",
      deltaFrames: -50,
    });
    if (right.status === "ok") {
      expect(musicClip(right.state)).toMatchObject({
        sourceInFrame: 0,
        sourceOutFrame: 250,
        durationFrames: 250,
        timelineStartFrame: 30,
      });
    }
    expect(
      trimAudioClipStart(state, { clipId: "clip-1", deltaFrames: -1 }).status
    ).toBe("error"); // past media head
    expect(
      trimAudioClipEnd(state, { clipId: "clip-1", deltaFrames: -400 }).status
    ).toBe("error"); // below one frame
  });

  it("reclassify moves the same clip to another track and blocks a bound narration", () => {
    const state = withMusicClip();
    const moved = reclassifyAudioClip(state, {
      clipId: "clip-1",
      toKind: "ambience",
    });
    expect(moved.status).toBe("ok");
    if (moved.status === "ok") {
      expect(
        moved.state.tracks.find(t => t.kind === "music")!.clips
      ).toHaveLength(0);
      expect(
        moved.state.tracks.find(t => t.kind === "ambience")!.clips[0].id
      ).toBe("clip-1");
    }
    const bound: TimelineAudioState = {
      tracks: state.tracks.map(t =>
        t.kind === "music"
          ? {
              ...t,
              clips: t.clips.map(c => ({ ...c, speechBindingId: "b1" })),
            }
          : t
      ),
    };
    expect(
      reclassifyAudioClip(bound, { clipId: "clip-1", toKind: "sfx" }).status
    ).toBe("error");
  });

  it("requires an explicit speaker when reclassifying to dialogue and clears grouping metadata when leaving", () => {
    const state = withMusicClip();
    expect(
      reclassifyAudioClip(state, {
        clipId: "clip-1",
        toKind: "dialogue",
      }).status
    ).toBe("error");
    const asDialogue = reclassifyAudioClip(state, {
      clipId: "clip-1",
      toKind: "dialogue",
      speakerId: "character-mother",
      speakerLabel: "母亲",
    });
    expect(asDialogue.status).toBe("ok");
    if (asDialogue.status !== "ok") return;
    expect(asDialogue.state.tracks[0].clips[0]).toMatchObject({
      id: "clip-1",
      assetId: 42,
      speakerId: "character-mother",
      speakerLabel: "母亲",
    });
    const backToMusic = reclassifyAudioClip(asDialogue.state, {
      clipId: "clip-1",
      toKind: "music",
    });
    expect(backToMusic.status).toBe("ok");
    if (backToMusic.status !== "ok") return;
    const moved = backToMusic.state.tracks.find(t => t.kind === "music")!
      .clips[0];
    expect(moved.speakerId).toBeUndefined();
    expect(moved.speakerLabel).toBeUndefined();
    expect(moved.assetId).toBe(42);
  });

  it("keeps speaker and plan backlinks mix-neutral while dialogue uses the shared mix plan", () => {
    const inserted = insertAudioClip(emptyAudioState(), {
      id: "dialogue-1",
      kind: "dialogue",
      assetId: 77,
      timelineStartFrame: 30,
      sourceOutFrame: 90,
      speakerId: "character-mother",
      speakerLabel: "母亲",
      soundPlanVersionId: "version-1",
      soundPlanRowId: "row-1",
    });
    expect(inserted.status).toBe("ok");
    if (inserted.status !== "ok") return;
    const clip = inserted.state.tracks[0].clips[0];
    expect(clip).toMatchObject({
      speakerId: "character-mother",
      speakerLabel: "母亲",
      soundPlanVersionId: "version-1",
      soundPlanRowId: "row-1",
    });
    const plan = buildAudioMixPlan({ audioState: inserted.state });
    expect(plan.inputs).toHaveLength(1);
    expect(plan.inputs[0]).toMatchObject({
      kind: "dialogue",
      source: { kind: "asset", assetId: 77 },
      timelineStartFrame: 30,
      durationFrames: 90,
    });
    expect(plan.inputs[0]).not.toHaveProperty("speakerId");
    expect(plan.inputs[0]).not.toHaveProperty("soundPlanRowId");
  });

  it("gain / mute / fade / track-level changes each report changed and no-op correctly", () => {
    const state = withMusicClip();
    expect(
      setAudioClipGain(state, { clipId: "clip-1", gain: 0.5 })
    ).toMatchObject({
      status: "ok",
      changed: true,
    });
    expect(
      setAudioClipGain(state, { clipId: "clip-1", gain: 1 })
    ).toMatchObject({
      status: "ok",
      changed: false,
    });
    expect(
      setAudioClipGain(state, { clipId: "clip-1", gain: 99 })
    ).toMatchObject({
      status: "ok",
      changed: true,
    });
    expect(
      setAudioClipMuted(state, { clipId: "clip-1", muted: true })
    ).toMatchObject({ status: "ok", changed: true });
    const faded = setAudioClipFade(state, {
      clipId: "clip-1",
      fadeInFrames: 15,
    });
    if (faded.status === "ok") {
      expect(musicClip(faded.state).fadeInFrames).toBe(15);
      expect(musicClip(faded.state).fadeOutFrames).toBe(0);
    }
    expect(
      setAudioTrackMuted(state, { kind: "music", muted: true })
    ).toMatchObject({ status: "ok", changed: true });
    expect(
      setAudioTrackGain(state, { kind: "music", gain: 0.18 })
    ).toMatchObject({ status: "ok", changed: true });
  });

  it("delete is a no-op for an unknown id; resolve returns every overlapping clip in fixed track order regardless of mute", () => {
    let state = withMusicClip();
    const withAmbience = insertAudioClip(state, {
      id: "amb-1",
      kind: "ambience",
      assetId: 7,
      timelineStartFrame: 0,
      sourceOutFrame: 600,
    });
    if (withAmbience.status === "ok") state = withAmbience.state;
    const muted = setAudioClipMuted(state, { clipId: "amb-1", muted: true });
    if (muted.status === "ok") state = muted.state;

    const active = resolveAudioClipsAtFrame(state, 60);
    expect(active.map(a => a.kind)).toEqual(["music", "ambience"]);
    expect(active[1].clip.muted).toBe(true);

    expect(deleteAudioClip(state, { clipId: "ghost" })).toMatchObject({
      status: "ok",
      changed: false,
    });
  });

  it("audioStateEndFrame is the max clip end; normalizeAudioState rebuilds the 5 tracks and drops junk clips", () => {
    const state = withMusicClip();
    expect(audioStateEndFrame(state)).toBe(330);

    const normalized = normalizeAudioState({
      tracks: [
        {
          kind: "music",
          muted: true,
          defaultGain: 0.5,
          clips: [
            {
              id: "ok",
              assetId: 1,
              timelineStartFrame: 0,
              sourceInFrame: 0,
              sourceOutFrame: 90,
            },
            { id: "bad-no-asset", timelineStartFrame: 0 },
          ],
        },
        { kind: "not-a-track", clips: [] },
      ],
    });
    expect(normalized.tracks.map(t => t.kind)).toEqual([...AUDIO_TRACK_KINDS]);
    const music = normalized.tracks.find(t => t.kind === "music")!;
    expect(music.muted).toBe(true);
    expect(music.clips.map(c => c.id)).toEqual(["ok"]);
    expect(music.clips[0].durationFrames).toBe(90);
  });

  it("builds one deterministic mix plan for overlapping tracks, mute, gain, fade and source offsets", () => {
    let state = emptyAudioState();
    for (const input of [
      { id: "voice", kind: "narration" as const, assetId: 1, gain: 0.5 },
      { id: "music", kind: "music" as const, assetId: 2, gain: 0.8 },
      { id: "room", kind: "ambience" as const, assetId: 3, gain: 1 },
      { id: "hit", kind: "sfx" as const, assetId: 4, gain: 1 },
    ]) {
      const inserted = insertAudioClip(state, {
        ...input,
        timelineStartFrame: 30,
        sourceInFrame: 60,
        sourceOutFrame: 180,
      });
      if (inserted.status !== "ok") throw new Error(inserted.message);
      state = inserted.state;
    }
    const trackGain = setAudioTrackGain(state, { kind: "music", gain: 0.25 });
    if (trackGain.status !== "ok") throw new Error(trackGain.message);
    state = trackGain.state;
    const faded = setAudioClipFade(state, {
      clipId: "music",
      fadeInFrames: 30,
      fadeOutFrames: 30,
    });
    if (faded.status !== "ok") throw new Error(faded.message);
    state = faded.state;
    const muted = setAudioClipMuted(state, { clipId: "hit", muted: true });
    if (muted.status !== "ok") throw new Error(muted.message);
    state = muted.state;

    const plan = buildAudioMixPlan({ audioState: state });
    expect(resolveAudioMixPlanAtFrame(plan, 45).map(input => input.id)).toEqual(
      ["voice", "music", "room", "hit"]
    );
    const music = plan.inputs.find(input => input.id === "music")!;
    expect(music.source).toEqual({ kind: "asset", assetId: 2 });
    expect(music.sourceInFrame).toBe(60);
    expect(music.baseGain).toBeCloseTo(0.2);
    expect(audioMixInputGainAtFrame(music, 30)).toBe(0);
    expect(audioMixInputGainAtFrame(music, 45)).toBeCloseTo(0.1);
    expect(audioMixInputGainAtFrame(music, 75)).toBeCloseTo(0.2);
    expect(audioMixInputGainAtFrame(music, 135)).toBeCloseTo(0.1);
    expect(audioMixInputGainAtFrame(music, 150)).toBe(0);
    expect(
      audioMixInputGainAtFrame(
        plan.inputs.find(input => input.id === "hit")!,
        60
      )
    ).toBe(0);
  });

  it("only an explicit linked visual identity replaces a visual source, never a matching checksum", () => {
    let state = emptyAudioState();
    const linked = insertAudioClip(state, {
      id: "imported-source",
      kind: "source",
      assetId: 9,
      timelineStartFrame: 0,
      sourceOutFrame: 90,
      linkedVisualSourceId: "visual-a",
    });
    if (linked.status !== "ok") throw new Error(linked.message);
    state = linked.state;

    const plan = buildAudioMixPlan({
      audioState: state,
      visualSources: [
        {
          id: "visual-a",
          timelineStartFrame: 0,
          sourceInFrame: 0,
          sourceOutFrame: 90,
          durationFrames: 90,
          gain: 1,
          muted: false,
          checksum: "same-bytes",
        },
        {
          id: "visual-b",
          timelineStartFrame: 0,
          sourceInFrame: 0,
          sourceOutFrame: 90,
          durationFrames: 90,
          gain: 1,
          muted: false,
          checksum: "same-bytes",
        },
      ],
    });

    expect(plan.inputs.map(input => input.id)).toEqual([
      "visual:visual-b",
      "imported-source",
    ]);
    expect(plan.suppressedVisualSourceIds).toEqual(["visual-a"]);
  });

  it("suppresses matching visual audio when linked clip lives on sfx or is reclassified", () => {
    let state = emptyAudioState();
    const inserted = insertAudioClip(state, {
      id: "sep-sfx",
      kind: "sfx",
      assetId: 12,
      timelineStartFrame: 0,
      sourceOutFrame: 90,
      linkedVisualSourceId: "primary:shot-1:take-7",
    });
    if (inserted.status !== "ok") throw new Error(inserted.message);
    state = inserted.state;

    const sfxPlan = buildAudioMixPlan({
      audioState: state,
      visualSources: [
        {
          id: "primary:shot-1:take-7",
          timelineStartFrame: 0,
          sourceInFrame: 0,
          sourceOutFrame: 90,
          durationFrames: 90,
          gain: 1,
          muted: false,
        },
        {
          id: "primary:shot-2:take-8",
          timelineStartFrame: 90,
          sourceInFrame: 0,
          sourceOutFrame: 90,
          durationFrames: 90,
          gain: 1,
          muted: false,
        },
      ],
    });
    expect(sfxPlan.inputs.map(input => input.id)).toEqual([
      "visual:primary:shot-2:take-8",
      "sep-sfx",
    ]);
    expect(sfxPlan.suppressedVisualSourceIds).toEqual(["primary:shot-1:take-7"]);

    const moved = reclassifyAudioClip(state, {
      clipId: "sep-sfx",
      toKind: "source",
    });
    if (moved.status !== "ok") throw new Error(moved.message);
    const sourcePlan = buildAudioMixPlan({
      audioState: moved.state,
      visualSources: [
        {
          id: "primary:shot-1:take-7",
          timelineStartFrame: 0,
          sourceInFrame: 0,
          sourceOutFrame: 90,
          durationFrames: 90,
          gain: 1,
          muted: false,
        },
      ],
    });
    expect(sourcePlan.inputs.map(input => input.id)).toEqual(["sep-sfx"]);
    expect(sourcePlan.suppressedVisualSourceIds).toEqual(["primary:shot-1:take-7"]);
  });

  it("supports multiple layered music tracks without overwriting on normalize, with independent mute/gain and simultaneous mix plan", () => {
    let state = withMusicClip();
    const added = addMusicTrack(state);
    expect(added.status).toBe("ok");
    if (added.status !== "ok") throw new Error(added.message);
    state = added.state;

    const musicTracks = state.tracks.filter(t => t.kind === "music");
    expect(musicTracks).toHaveLength(2);
    expect(audioTrackId(musicTracks[0])).toBe("music");
    expect(audioTrackId(musicTracks[1])).toBe("music-2");
    expect(musicTracks[1].label).toBe("音乐 2");

    // Insert a second clip onto music-2 overlapping clip-1 on music
    const ins2 = insertAudioClip(state, {
      id: "clip-music-2",
      kind: "music",
      trackId: "music-2",
      assetId: 99,
      timelineStartFrame: 60,
      sourceOutFrame: 240,
      gain: 0.6,
    });
    expect(ins2.status).toBe("ok");
    if (ins2.status !== "ok") throw new Error(ins2.message);
    state = ins2.state;

    // Independent gain & mute per music track
    const g2 = setAudioTrackGain(state, {
      kind: "music",
      trackId: "music-2",
      gain: 0.5,
    });
    expect(g2.status).toBe("ok");
    if (g2.status !== "ok") throw new Error(g2.message);
    state = g2.state;

    // Round-trip through normalizeAudioState must preserve both music tracks
    const roundTripped = normalizeAudioState(JSON.parse(JSON.stringify(state)));
    const rtMusic = roundTripped.tracks.filter(t => t.kind === "music");
    expect(rtMusic).toHaveLength(2);
    expect(rtMusic[0].clips.map(c => c.id)).toEqual(["clip-1"]);
    expect(rtMusic[1].clips.map(c => c.id)).toEqual(["clip-music-2"]);
    expect(rtMusic[0].defaultGain).toBe(1);
    expect(rtMusic[1].defaultGain).toBe(0.5);

    // Both music tracks mix simultaneously in buildAudioMixPlan
    const plan = buildAudioMixPlan({ audioState: roundTripped });
    expect(plan.inputs.map(i => i.id)).toEqual(["clip-1", "clip-music-2"]);
    expect(plan.inputs[0].baseGain).toBeCloseTo(1);
    expect(plan.inputs[1].baseGain).toBeCloseTo(0.3);

    // Muting music-2 only mutes music-2, leaving primary music active
    const muted2 = setAudioTrackMuted(roundTripped, {
      kind: "music",
      trackId: "music-2",
      muted: true,
    });
    expect(muted2.status).toBe("ok");
    if (muted2.status !== "ok") throw new Error(muted2.message);
    const planMuted = buildAudioMixPlan({ audioState: muted2.state });
    expect(planMuted.inputs.find(i => i.id === "clip-1")?.muted).toBe(false);
    expect(planMuted.inputs.find(i => i.id === "clip-music-2")?.muted).toBe(true);

    // Removing primary music track is rejected; removing music-2 succeeds
    expect(removeMusicTrack(muted2.state, { trackId: "music" }).status).toBe(
      "error"
    );
    const removed = removeMusicTrack(muted2.state, { trackId: "music-2" });
    expect(removed.status).toBe("ok");
    if (removed.status !== "ok") throw new Error(removed.message);
    expect(removed.state.tracks.filter(t => t.kind === "music")).toHaveLength(1);
  });
});
