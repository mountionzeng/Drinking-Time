import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  type StoryTimelineItem,
} from "./storyMaterial";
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
import {
  planTimelineSelectionMove,
  resolveTimelineSelectionAutoLinks,
} from "./timelineSelectionMove";
import type { VisualEditDocument } from "./visualClipModel";

function shot(
  id: string,
  position: number,
  startFrame: number,
  durationFrames: number,
  extra: Partial<StoryTimelineItem> = {}
): StoryTimelineItem {
  return {
    stableShotId: id,
    included: true,
    position,
    plannedDurationMs: Math.round((durationFrames * 1000) / 30),
    durationFrames,
    timelineStartFrame: startFrame,
    visualLayer: 0,
    stackOrder: position,
    transform: DEFAULT_TIMELINE_TRANSFORM,
    ...extra,
  };
}

function cue(partial: Partial<SubtitleCue> & { id: string; startFrame: number; durationFrames: number }): SubtitleCue {
  return {
    text: partial.text ?? partial.id,
    provenance: { kind: "manual" },
    textRevision: 1,
    sourceTextRevision: 1,
    textEdited: false,
    timingEdited: false,
    ...partial,
  };
}

function setupScene() {
  const doc: VisualEditDocument = {
    items: [
      shot("sh-1", 0, 100, 120), // [100, 220)
      shot("sh-2", 1, 220, 120), // [220, 340)
    ],
  };
  const subtitleState: TimelineSubtitleState = {
    tracks: [
      {
        id: SUBTITLE_TRACK_ID,
        cues: [
          cue({ id: "c1", startFrame: 100, durationFrames: 80, text: "第一句" }),
          cue({ id: "c2", startFrame: 190, durationFrames: 60, text: "第二句" }),
          cue({ id: "c3", startFrame: 260, durationFrames: 90, text: "第三句" }),
        ],
      },
      {
        id: SCREEN_TEXT_TRACK_ID,
        cues: [
          cue({ id: "scr-1", startFrame: 120, durationFrames: 40, text: "一九四五" }),
        ],
      },
    ],
  };
  let audio: TimelineAudioState = emptyAudioState();
  const r1 = insertAudioClip(audio, {
    id: "nar-long",
    kind: "narration",
    assetId: 92,
    timelineStartFrame: 100,
    sourceInFrame: 500,
    sourceOutFrame: 750, // dur 250 -> [100, 350)
  });
  if (r1.status !== "ok") throw new Error("nar setup");
  const r2 = insertAudioClip(r1.state, {
    id: "sfx-1",
    kind: "sfx",
    assetId: 77,
    timelineStartFrame: 110,
    sourceInFrame: 0,
    sourceOutFrame: 45,
    linkedShotId: "sh-1",
  });
  if (r2.status !== "ok") throw new Error("sfx setup");
  audio = r2.state;
  return { doc, subtitleState, audio };
}

describe("planTimelineSelectionMove", () => {
  it("moves selected shots + linked SFX + selected contiguous 1:N subtitles & carved narration atomically without double-moving", () => {
    const { doc, subtitleState, audio } = setupScene();
    const selection = {
      visualObjects: [{ type: "story-shot" as const, stableShotId: "sh-1" }],
      subtitleCueIds: ["c1", "c2"],
      audioClipIds: ["sfx-1"], // explicitly selected too -> must NOT double-move!
    };

    const autoLinks = resolveTimelineSelectionAutoLinks({
      document: doc,
      subtitleState,
      audioState: audio,
      selection,
    });
    expect(autoLinks.carvedNarrationSlices).toEqual([
      { narrationClipId: "nar-long", sliceStart: 100, sliceEnd: 255 },
    ]);
    expect(autoLinks.linkedAudioClipIds).toEqual([]); // sfx-1 already selected
    expect(autoLinks.minStartFrame).toBe(100);

    let seq = 0;
    const moved = planTimelineSelectionMove({
      document: doc,
      subtitleState,
      audioState: audio,
      selection,
      deltaFrames: 30,
      nextId: () => `id-${++seq}`,
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(moved.changed).toBe(true);
    expect(moved.appliedDeltaFrames).toBe(30);

    // Visual: sh-1 moved +30, sh-2 stayed at 220
    expect(moved.document.items.find(i => i.stableShotId === "sh-1")?.timelineStartFrame).toBe(130);
    expect(moved.document.items.find(i => i.stableShotId === "sh-2")?.timelineStartFrame).toBe(220);

    // SFX: linked to sh-1 AND explicitly selected -> shifted ONCE (+30: 110 -> 140)
    const sfx = moved.audioState.tracks.find(t => t.kind === "sfx")!.clips[0];
    expect(sfx.timelineStartFrame).toBe(140);

    // Narration: 1 unbroken carved slice for [c1, c2] shifted +30; c3 remainder untouched
    const narrs = moved.audioState.tracks.find(t => t.kind === "narration")!.clips;
    expect(narrs).toHaveLength(2);
    expect(narrs[0]).toMatchObject({
      timelineStartFrame: 130,
      sourceInFrame: 500,
      sourceOutFrame: 655,
      durationFrames: 155,
    });
    expect(narrs[1]).toMatchObject({
      id: "nar-long",
      timelineStartFrame: 255,
      sourceInFrame: 655,
      sourceOutFrame: 750,
      durationFrames: 95,
    });

    // Subtitles: c1, c2 moved +30; c3 untouched; scr-1 untouched
    const cues = moved.subtitleState.tracks[0].cues;
    expect(cues.find(c => c.id === "c1")?.startFrame).toBe(130);
    expect(cues.find(c => c.id === "c2")?.startFrame).toBe(220);
    expect(cues.find(c => c.id === "c3")?.startFrame).toBe(260);
    expect(moved.subtitleState.tracks[1].cues[0].startFrame).toBe(120);
  });

  it("clamps uniformly at frame 0 so selected and linked items keep exact relative offsets", () => {
    const { doc, subtitleState, audio } = setupScene();
    let seq = 0;
    const moved = planTimelineSelectionMove({
      document: doc,
      subtitleState,
      audioState: audio,
      selection: {
        visualObjects: [{ type: "story-shot", stableShotId: "sh-1" }],
        subtitleCueIds: ["c1", "c2", "c3"],
        audioClipIds: [],
      },
      deltaFrames: -250, // clamps to -100
      nextId: () => `c-${++seq}`,
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(moved.appliedDeltaFrames).toBe(-100);
    expect(moved.document.items.find(i => i.stableShotId === "sh-1")?.timelineStartFrame).toBe(0);
    expect(moved.audioState.tracks.find(t => t.kind === "sfx")!.clips[0].timelineStartFrame).toBe(10);
    expect(moved.audioState.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(0);
    expect(moved.subtitleState.tracks[0].cues.map(c => c.startFrame)).toEqual([0, 90, 160]);
  });

  it("rejects moving an anchored shot without changing anything", () => {
    const { doc, subtitleState, audio } = setupScene();
    doc.items[0].anchors = [
      {
        id: "anc-1",
        timelineFrame: 120,
        sourceType: "primary-video",
        sourceId: "take-1",
        sourceTimeSec: 1,
      },
    ];
    const moved = planTimelineSelectionMove({
      document: doc,
      subtitleState,
      audioState: audio,
      selection: {
        visualObjects: [{ type: "story-shot", stableShotId: "sh-1" }],
        subtitleCueIds: ["c1"],
        audioClipIds: [],
      },
      deltaFrames: 20,
      nextId: () => "unused",
    });
    expect(moved.status).toBe("error");
    if (moved.status === "error") {
      expect(moved.message).toContain("锚点");
    }
  });

  it("auto-moves linked subtitles when a narration clip is selected directly", () => {
    const { doc, subtitleState, audio } = setupScene();
    const autoLinks = resolveTimelineSelectionAutoLinks({
      document: doc,
      subtitleState,
      audioState: audio,
      selection: {
        visualObjects: [],
        subtitleCueIds: [],
        audioClipIds: ["nar-long"],
      },
    });
    expect(autoLinks.linkedSubtitleCueIds).toEqual(["c1", "c2", "c3"]);

    let seq = 0;
    const moved = planTimelineSelectionMove({
      document: doc,
      subtitleState,
      audioState: audio,
      selection: {
        visualObjects: [],
        subtitleCueIds: [],
        audioClipIds: ["nar-long"],
      },
      deltaFrames: 25,
      nextId: () => `n-${++seq}`,
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(moved.audioState.tracks.find(t => t.kind === "narration")!.clips[0].timelineStartFrame).toBe(125);
    expect(moved.subtitleState.tracks[0].cues.map(c => c.startFrame)).toEqual([125, 215, 285]);
  });

  it("moves owned-video-clip and image-clip together with their owner shot without double-moving owned video", () => {
    const doc: VisualEditDocument = {
      items: [
        shot("sh-1", 0, 100, 120, {
          visualClips: [
            {
              id: "vc-1",
              takeId: 1,
              rangeId: 1,
              sourceStableShotId: "sh-1",
              videoUrl: "/api/videos/take-1.mp4",
              label: "01段",
              visualLayer: 0,
              sourceStartSec: 0,
              sourceEndSec: 4,
              offsetMs: 0,
              durationMs: 4000,
            },
          ],
          imageClips: [
            {
              id: "img-1",
              imageId: 5,
              imageUrl: "/5.png",
              label: "帧",
              offsetFrames: 10,
              timelineStartFrame: 110,
              durationFrames: 30,
              visualLayer: 1,
            },
          ],
        }),
      ],
    };
    const moved = planTimelineSelectionMove({
      document: doc,
      subtitleState: { tracks: [] },
      audioState: emptyAudioState(),
      selection: {
        visualObjects: [
          { type: "story-shot", stableShotId: "sh-1" },
          { type: "owned-video-clip", clipId: "vc-1", ownerStableShotId: "sh-1" },
          { type: "image-clip", clipId: "img-1", ownerStableShotId: "sh-1" },
        ],
        subtitleCueIds: [],
        audioClipIds: [],
      },
      deltaFrames: 20,
      nextId: () => "unused",
    });
    expect(moved.status).toBe("ok");
    if (moved.status !== "ok") return;
    expect(moved.document.items[0].timelineStartFrame).toBe(120);
    expect(moved.document.items[0].visualClips![0].offsetMs).toBe(0);
    expect(moved.document.items[0].imageClips![0].timelineStartFrame).toBe(130);
  });
});
