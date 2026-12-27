import { describe, expect, it } from "vitest";
import {
  alignAndFlowSpeechTrack,
  alignSubtitlesToNarrationClip,
  bindSpeech,
  findCuesByBinding,
  markBoundNarrationTextStale,
  moveBoundSpeech,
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
});
