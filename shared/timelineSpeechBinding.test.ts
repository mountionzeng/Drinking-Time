import { describe, expect, it } from "vitest";
import {
  alignAndFlowSpeechTrack,
  alignSubtitlesToNarrationClip,
  bindSpeech,
  findCuesByBinding,
  markBoundNarrationTextStale,
  moveBoundSpeech,
  moveSubtitleCueWithSpeech,
  previewSubtitleCueSpeechMove,
  resolveImplicitSpeechPartnerIds,
  speechBindingSummary,
  splitBoundSpeech,
  trimBoundSpeech,
  unbindSpeech,
} from "./timelineSpeechBinding";
import {
  emptyAudioState,
  insertAudioClip,
  type TimelineAudioState,
} from "./timelineAudioModel";
import {
  SCREEN_TEXT_TRACK_ID,
  SUBTITLE_TRACK_ID,
  type SubtitleCue,
  type TimelineSubtitleState,
} from "./timelineSubtitleModel";

function subtitle(cues: Partial<SubtitleCue>[]): TimelineSubtitleState {
  return {
    tracks: [
      {
        id: SUBTITLE_TRACK_ID,
        cues: cues.map((c, i) => ({
          id: c.id ?? `cue-${i}`,
          startFrame: c.startFrame ?? 0,
          durationFrames: c.durationFrames ?? 45,
          text: c.text ?? "台词",
          provenance: { kind: "manual" },
          sourceTextRevision: 0,
          textEdited: false,
          timingEdited: false,
          textRevision: c.textRevision ?? 1,
          ...(c.speechBindingId ? { speechBindingId: c.speechBindingId } : {}),
        })),
      },
    ],
  };
}

function audioWithNarration(startFrame = 0): TimelineAudioState {
  const result = insertAudioClip(emptyAudioState(), {
    id: "narr-1",
    kind: "narration",
    assetId: 9,
    timelineStartFrame: startFrame,
    sourceOutFrame: 90,
  });
  if (result.status !== "ok") throw new Error(result.message);
  return result.state;
}

describe("timelineSpeechBinding", () => {
  it("binds a cue and a narration clip via a shared id, and refuses a double bind", () => {
    const result = bindSpeech(
      subtitle([{ id: "cue-a" }]),
      audioWithNarration(),
      { subtitleCueId: "cue-a", narrationClipId: "narr-1", bindingId: "b1" }
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.subtitleState.tracks[0].cues[0].speechBindingId).toBe("b1");
    expect(
      result.audioState.tracks.find(t => t.kind === "narration")!.clips[0]
        .speechBindingId
    ).toBe("b1");

    expect(
      bindSpeech(result.subtitleState, result.audioState, {
        subtitleCueId: "cue-a",
        narrationClipId: "narr-1",
        bindingId: "b2",
      }).status
    ).toBe("error");
  });

  it("moving a binding applies the same frame delta to both sides atomically", () => {
    const bound = bindSpeech(
      subtitle([{ id: "cue-a", startFrame: 60 }]),
      audioWithNarration(60),
      { subtitleCueId: "cue-a", narrationClipId: "narr-1", bindingId: "b1" }
    );
    if (bound.status !== "ok") throw new Error("setup");
    const moved = moveBoundSpeech(bound.subtitleState, bound.audioState, {
      bindingId: "b1",
      deltaFrames: 30,
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(moved.subtitleState.tracks[0].cues[0].startFrame).toBe(90);
    expect(
      moved.audioState.tracks.find(t => t.kind === "narration")!.clips[0]
        .timelineStartFrame
    ).toBe(90);
  });

  it("a move that would take either side below frame 0 fails atomically (no half-move)", () => {
    const bound = bindSpeech(
      subtitle([{ id: "cue-a", startFrame: 10 }]),
      audioWithNarration(10),
      { subtitleCueId: "cue-a", narrationClipId: "narr-1", bindingId: "b1" }
    );
    if (bound.status !== "ok") throw new Error("setup");
    const moved = moveBoundSpeech(bound.subtitleState, bound.audioState, {
      bindingId: "b1",
      deltaFrames: -50,
    });
    expect(moved.status).toBe("error");
  });

  it("a move whose partner is gone fails rather than moving one side", () => {
    const bound = bindSpeech(
      subtitle([{ id: "cue-a" }]),
      audioWithNarration(),
      { subtitleCueId: "cue-a", narrationClipId: "narr-1", bindingId: "b1" }
    );
    if (bound.status !== "ok") throw new Error("setup");
    const audioNoNarration = emptyAudioState();
    expect(
      moveBoundSpeech(bound.subtitleState, audioNoNarration, {
        bindingId: "b1",
        deltaFrames: 30,
      }).status
    ).toBe("error");
  });

  it("markBoundNarrationTextStale flags the narration; unbind clears both sides and the stale flag", () => {
    const bound = bindSpeech(
      subtitle([{ id: "cue-a" }]),
      audioWithNarration(),
      { subtitleCueId: "cue-a", narrationClipId: "narr-1", bindingId: "b1" }
    );
    if (bound.status !== "ok") throw new Error("setup");
    const stale = markBoundNarrationTextStale(bound.audioState, {
      bindingId: "b1",
    });
    expect(stale.changed).toBe(true);
    expect(
      stale.state.tracks.find(t => t.kind === "narration")!.clips[0].textStale
    ).toBe(true);
    // idempotent
    expect(
      markBoundNarrationTextStale(stale.state, { bindingId: "b1" }).changed
    ).toBe(false);

    const unbound = unbindSpeech(bound.subtitleState, stale.state, {
      bindingId: "b1",
    });
    if (unbound.status !== "ok") return;
    expect(unbound.subtitleState.tracks[0].cues[0].speechBindingId).toBeUndefined();
    const narr = unbound.audioState.tracks.find(t => t.kind === "narration")!
      .clips[0];
    expect(narr.speechBindingId).toBeUndefined();
    expect(narr.textStale).toBeUndefined();
  });

  it("speechBindingSummary reports the pair and stale state", () => {
    const bound = bindSpeech(
      subtitle([{ id: "cue-a" }]),
      audioWithNarration(),
      { subtitleCueId: "cue-a", narrationClipId: "narr-1", bindingId: "b1" }
    );
    if (bound.status !== "ok") throw new Error("setup");
    expect(
      speechBindingSummary(bound.subtitleState, bound.audioState, "b1")
    ).toEqual({
      cueId: "cue-a",
      narrationClipId: "narr-1",
      narrationEndFrame: 90,
      textStale: false,
    });
  });

  it("supports 1-to-N subtitle alignment, move, trim, split, and legacy implicit overlap pairing", () => {
    const subs = subtitle([
      { id: "c1", startFrame: 0, durationFrames: 60, text: "第一句比较短" },
      { id: "c2", startFrame: 60, durationFrames: 120, text: "第二句的字数稍微多一点点" },
    ]);
    const audio = audioWithNarration(30); // [30, 120)
    const aligned = alignSubtitlesToNarrationClip(subs, audio, {
      narrationClipId: "narr-1",
      subtitleCueIds: ["c1", "c2"],
      bindingId: "b-multi",
    });
    expect(aligned.status).toBe("ok");
    if (aligned.status !== "ok") return;
    const boundCues = findCuesByBinding(aligned.subtitleState, "b-multi");
    expect(boundCues).toHaveLength(2);
    expect(boundCues[0].startFrame).toBe(30);
    expect(boundCues[1].startFrame + boundCues[1].durationFrames).toBe(120);
    expect(boundCues[1].durationFrames).toBeGreaterThan(boundCues[0].durationFrames);

    const moved = moveBoundSpeech(aligned.subtitleState, aligned.audioState, {
      bindingId: "b-multi",
      deltaFrames: 20,
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(findCuesByBinding(moved.subtitleState, "b-multi")[0].startFrame).toBe(50);
    expect(moved.audioState.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(50);

    const trimmed = trimBoundSpeech(moved.subtitleState, moved.audioState, {
      narrationClipId: "narr-1",
      edge: "end",
      deltaFrames: -20,
    });
    expect(trimmed.status).toBe("ok");
    if (trimmed.status !== "ok") return;
    const trimmedCues = findCuesByBinding(trimmed.subtitleState, "b-multi");
    expect(trimmedCues.at(-1)!.startFrame + trimmedCues.at(-1)!.durationFrames).toBeLessThanOrEqual(120);

    const split = splitBoundSpeech(aligned.subtitleState, aligned.audioState, {
      narrationClipId: "narr-1",
      atFrame: 75,
      rightClipId: "narr-2",
      rightBindingId: "b-right",
      rightCueId: "c-split-r",
    });
    expect(split.status).toBe("ok");
    if (split.status !== "ok") return;
    const narrs = split.audioState.tracks.find(t => t.kind === "narration")!.clips;
    expect(narrs).toHaveLength(2);
    expect(narrs[0]).toMatchObject({ timelineStartFrame: 30, durationFrames: 45, speechBindingId: "b-multi" });
    expect(narrs[1]).toMatchObject({ id: "narr-2", timelineStartFrame: 75, durationFrames: 45, speechBindingId: "b-right" });
    expect(findCuesByBinding(split.subtitleState, "b-multi").length).toBeGreaterThanOrEqual(1);
    expect(findCuesByBinding(split.subtitleState, "b-right").length).toBeGreaterThanOrEqual(1);

    // Implicit legacy pairing
    const partner = resolveImplicitSpeechPartnerIds(subs, audio, { cueId: "c1" });
    expect(partner).not.toBeNull();
    expect(partner?.explicit).toBe(false);
    expect(partner?.narrationClipId).toBe("narr-1");
    expect(partner?.subtitleCueIds).toContain("c1");
  });

  it("alignAndFlowSpeechTrack aligns legacy unbound subtitles and compresses long mechanical gaps", () => {
    const subs = subtitle([
      { id: "c1", startFrame: 60, durationFrames: 240, text: "第一句。" },
      { id: "c2", startFrame: 330, durationFrames: 240, text: "第二句。" },
    ]);
    let audio = audioWithNarration(60); // [60, 150)
    const second = insertAudioClip(audio, {
      id: "narr-2",
      kind: "narration",
      assetId: 10,
      timelineStartFrame: 330, // 180f gap (> 45f maxGap)
      sourceOutFrame: 120,
    });
    if (second.status !== "ok") throw new Error("setup");
    audio = second.state;

    const flowed = alignAndFlowSpeechTrack(subs, audio, {
      flowContinuous: true,
      targetGapFrames: 18,
      maxGapFrames: 45,
    });
    expect(flowed.status).toBe("ok");
    if (flowed.status !== "ok") return;
    expect(flowed.changed).toBe(true);
    expect(flowed.shiftedClips).toBe(1);
    const narrs = flowed.audioState.tracks.find(t => t.kind === "narration")!.clips;
    expect(narrs[0]).toMatchObject({ timelineStartFrame: 60, durationFrames: 90 });
    expect(narrs[1]).toMatchObject({ timelineStartFrame: 168, durationFrames: 120 });
    const allCues = flowed.subtitleState.tracks[0].cues;
    expect(allCues[0]).toMatchObject({ startFrame: 60, durationFrames: 90 });
    expect(allCues[1]).toMatchObject({ startFrame: 168, durationFrames: 120 });
  });

  it("moves 1:1 cue together with its narration clip and clamps cleanly at frame 0", () => {
    let seq = 0;
    const subs = subtitle([{ id: "c1", startFrame: 30, durationFrames: 90, text: "单句字幕" }]);
    const audio = audioWithNarration(30); // [30, 120)
    const preview = previewSubtitleCueSpeechMove(subs, audio, {
      cueId: "c1",
      deltaFrames: 25,
    });
    expect(preview).toEqual({
      narrationClipId: "narr-1",
      sliceStart: 30,
      sliceEnd: 120,
      movedStart: 55,
      movedEnd: 145,
      deltaFrames: 25,
      isFullClip: true,
    });

    const moved = moveSubtitleCueWithSpeech(subs, audio, {
      cueId: "c1",
      toStartFrame: 55,
      nextId: () => `id-${++seq}`,
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(moved.changed).toBe(true);
    const movedCue = moved.subtitleState.tracks[0].cues[0];
    const movedClip = moved.audioState.tracks.find(t => t.kind === "narration")!.clips[0];
    expect(movedCue.startFrame).toBe(55);
    expect(movedCue.timingEdited).toBe(true);
    expect(movedClip.timelineStartFrame).toBe(55);
    expect(movedCue.speechBindingId).toBe("id-1");
    expect(movedClip.speechBindingId).toBe("id-1");

    // Moving left past frame 0 clamps both cue and clip cleanly at 0.
    const clamped = moveSubtitleCueWithSpeech(
      subtitle([{ id: "c1", startFrame: 20, durationFrames: 60, text: "靠前" }]),
      audioWithNarration(10),
      { cueId: "c1", toStartFrame: 0, nextId: () => `id-${++seq}` }
    );
    expect(clamped.status).toBe("ok");
    if (clamped.status !== "ok") return;
    expect(clamped.subtitleState.tracks[0].cues[0].startFrame).toBe(10);
    expect(clamped.audioState.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(0);
  });

  it("carves and moves only the dragged cue's audio slice for a 1:N multi-cue narration clip", () => {
    const makeMultiState = () => {
      const subs = subtitle([
        { id: "c1", startFrame: 2328, durationFrames: 114, text: "这张合影里" },
        { id: "c2", startFrame: 2454, durationFrames: 67, text: "最右是彭正谟" },
        { id: "c3", startFrame: 2535, durationFrames: 126, text: "能这样安安稳稳" },
      ]);
      const inserted = insertAudioClip(emptyAudioState(), {
        id: "narr-long",
        kind: "narration",
        assetId: 92,
        timelineStartFrame: 2328,
        sourceInFrame: 1326,
        sourceOutFrame: 1665, // dur 339 -> [2328, 2667)
      });
      if (inserted.status !== "ok") throw new Error("setup");
      return { subs, audio: inserted.state };
    };

    // Moving the FIRST cue carves [2328, 2448] (midpoint between 2442 and 2454).
    const firstCase = makeMultiState();
    const previewFirst = previewSubtitleCueSpeechMove(firstCase.subs, firstCase.audio, {
      cueId: "c1",
      deltaFrames: -30,
    });
    expect(previewFirst).toEqual({
      narrationClipId: "narr-long",
      sliceStart: 2328,
      sliceEnd: 2448,
      movedStart: 2298,
      movedEnd: 2418,
      deltaFrames: -30,
      isFullClip: false,
    });

    let seq = 0;
    const movedFirst = moveSubtitleCueWithSpeech(firstCase.subs, firstCase.audio, {
      cueId: "c1",
      toStartFrame: 2298,
      nextId: () => `f-${++seq}`,
    });
    expect(movedFirst.status).toBe("ok");
    if (movedFirst.status !== "ok") return;
    const firstClips = movedFirst.audioState.tracks.find(t => t.kind === "narration")!.clips;
    expect(firstClips).toHaveLength(2);
    expect(firstClips[0]).toMatchObject({
      timelineStartFrame: 2298,
      sourceInFrame: 1326,
      sourceOutFrame: 1446,
      durationFrames: 120,
      fadeOutFrames: 3,
    });
    expect(firstClips[1]).toMatchObject({
      id: "narr-long",
      timelineStartFrame: 2448,
      sourceInFrame: 1446,
      sourceOutFrame: 1665,
      durationFrames: 219,
      fadeInFrames: 2,
    });
    const firstCues = movedFirst.subtitleState.tracks[0].cues;
    expect(firstCues.find(c => c.id === "c1")?.startFrame).toBe(2298);
    expect(firstCues.find(c => c.id === "c2")?.startFrame).toBe(2454);
    expect(firstCues.find(c => c.id === "c3")?.startFrame).toBe(2535);
    expect(firstCues.find(c => c.id === "c1")?.speechBindingId).toBe(firstClips[0].speechBindingId);
    expect(firstCues.find(c => c.id === "c2")?.speechBindingId).toBe(firstClips[1].speechBindingId);
    expect(firstCues.find(c => c.id === "c3")?.speechBindingId).toBe(firstClips[1].speechBindingId);

    // Moving the MIDDLE cue carves [2448, 2528] leaving left and right remainders untouched.
    const midCase = makeMultiState();
    let midSeq = 0;
    const movedMid = moveSubtitleCueWithSpeech(midCase.subs, midCase.audio, {
      cueId: "c2",
      toStartFrame: 2484, // +30
      nextId: () => `m-${++midSeq}`,
    });
    expect(movedMid.status).toBe("ok");
    if (movedMid.status !== "ok") return;
    const midClips = movedMid.audioState.tracks.find(t => t.kind === "narration")!.clips;
    expect(midClips).toHaveLength(3);
    expect(midClips[0]).toMatchObject({
      id: "narr-long",
      timelineStartFrame: 2328,
      sourceInFrame: 1326,
      sourceOutFrame: 1446,
      durationFrames: 120,
    });
    expect(midClips[1]).toMatchObject({
      timelineStartFrame: 2478,
      sourceInFrame: 1446,
      sourceOutFrame: 1526,
      durationFrames: 80,
    });
    expect(midClips[2]).toMatchObject({
      timelineStartFrame: 2528,
      sourceInFrame: 1526,
      sourceOutFrame: 1665,
      durationFrames: 139,
    });
    const midCues = movedMid.subtitleState.tracks[0].cues;
    expect(midCues.find(c => c.id === "c1")?.startFrame).toBe(2328);
    expect(midCues.find(c => c.id === "c2")?.startFrame).toBe(2484);
    expect(midCues.find(c => c.id === "c3")?.startFrame).toBe(2535);
    expect(midCues.find(c => c.id === "c1")?.speechBindingId).toBe(midClips[0].speechBindingId);
    expect(midCues.find(c => c.id === "c2")?.speechBindingId).toBe(midClips[1].speechBindingId);
    expect(midCues.find(c => c.id === "c3")?.speechBindingId).toBe(midClips[2].speechBindingId);
  });

  it("keeps screen-text moves audio-untouched and pairs short (<15f) cues inside narration", () => {
    const subs: TimelineSubtitleState = {
      tracks: [
        {
          id: SUBTITLE_TRACK_ID,
          cues: [
            {
              id: "short-cue",
              startFrame: 45,
              durationFrames: 10,
              text: "走！",
              provenance: { kind: "manual" },
              textRevision: 1,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
        {
          id: SCREEN_TEXT_TRACK_ID,
          cues: [
            {
              id: "screen-1",
              startFrame: 30,
              durationFrames: 60,
              text: "1945年",
              provenance: { kind: "manual" },
              textRevision: 1,
              sourceTextRevision: 1,
              textEdited: false,
              timingEdited: false,
            },
          ],
        },
      ],
    };
    const audio = audioWithNarration(30); // [30, 120)

    const screenMoved = moveSubtitleCueWithSpeech(subs, audio, {
      cueId: "screen-1",
      toStartFrame: 80,
      nextId: () => "unused",
    });
    expect(screenMoved.status).toBe("ok");
    if (screenMoved.status !== "ok") return;
    expect(screenMoved.audioState).toBe(audio);
    expect(screenMoved.subtitleState.tracks[1].cues[0].startFrame).toBe(80);

    const shortMoved = moveSubtitleCueWithSpeech(subs, audio, {
      cueId: "short-cue",
      toStartFrame: 75, // +30
      nextId: () => "b-short",
    });
    expect(shortMoved.status).toBe("ok");
    if (shortMoved.status !== "ok") return;
    expect(shortMoved.subtitleState.tracks[0].cues[0].startFrame).toBe(75);
    expect(shortMoved.audioState.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(60);
  });
});
