import { describe, expect, it } from "vitest";
import { buildShotProgressSummary } from "./shotProgressSummary";
import type { StoryMaterialState } from "@shared/storyMaterial";

function baseMaterialState(): StoryMaterialState {
  return {
    storyId: 1226,
    timeline: {
      storyId: 1226,
      version: 10,
      items: [
        {
          stableShotId: "shot-v2-3",
          included: true,
          position: 3,
          plannedDurationMs: 9000,
          durationFrames: 270,
          timelineStartFrame: 540,
          visualLayer: 1,
          transform: {
            cropX: 0,
            cropY: 0,
            cropWidth: 1,
            cropHeight: 1,
            zoom: 1,
            panX: 0,
            panY: 0,
            rotationDeg: 0,
            flipX: false,
            flipY: false,
          },
          primaryVideoEdit: {
            takeId: 1761,
            sourceStartSec: 0,
            sourceEndSec: 9,
            effects: {
              playbackRate: 1,
              reverse: false,
              volume: 1,
              muted: false,
            },
          },
          imageClips: [
            {
              id: "kf-shot-v2-3-1",
              imageId: 2739,
              imageUrl: "/api/images/2739.png",
              label: "起势",
              offsetFrames: 0,
              timelineStartFrame: 540,
              durationFrames: 1,
              visualLayer: 1,
            },
            {
              id: "kf-shot-v2-3-2",
              imageId: 2497,
              imageUrl: "/api/images/2497.png",
              label: "落点",
              offsetFrames: 150,
              timelineStartFrame: 690,
              durationFrames: 1,
              visualLayer: 1,
            },
          ],
        },
      ],
      extensions: {
        subtitleTracks: {
          tracks: [
            {
              id: "subtitle",
              cues: [
                {
                  id: "cue-3",
                  startFrame: 545,
                  durationFrames: 90,
                  text: "夜色压近城墙",
                  provenance: { kind: "shot-dialogue", stableShotId: "shot-v2-3" },
                  sourceTextRevision: 1,
                  textEdited: false,
                  timingEdited: false,
                  textRevision: 1,
                },
              ],
            },
          ],
        },
        audioTracks: {
          tracks: [
            {
              kind: "narration",
              muted: false,
              defaultGain: 1,
              clips: [
                {
                  id: "a1-3",
                  assetId: 66,
                  timelineStartFrame: 545,
                  sourceInFrame: 0,
                  sourceOutFrame: 90,
                  durationFrames: 90,
                  gain: 1,
                  muted: false,
                  fadeInFrames: 0,
                  fadeOutFrames: 0,
                },
              ],
            },
            {
              kind: "music",
              muted: false,
              defaultGain: 1,
              clips: [
                {
                  id: "a2-3",
                  assetId: 80,
                  timelineStartFrame: 500,
                  sourceInFrame: 0,
                  sourceOutFrame: 300,
                  durationFrames: 300,
                  gain: 1,
                  muted: false,
                  fadeInFrames: 0,
                  fadeOutFrames: 0,
                },
              ],
            },
          ],
        },
      },
    },
    shots: [
      {
        stableShotId: "shot-v2-3",
        shotNo: 3,
        currentImage: null,
        imageVersions: [
          {
            id: 2740,
            storyId: 1226,
            userId: 1,
            shotIdentity: "shot-v2-3",
            imageUrl: "/api/images/2740.png",
            prompt: "",
            assignment: "shot",
            availability: "available",
          } as any,
          {
            id: 2739,
            storyId: 1226,
            userId: 1,
            shotIdentity: "shot-v2-3",
            imageUrl: "/api/images/2739.png",
            prompt: "",
            assignment: "shot",
            availability: "available",
          } as any,
        ],
        currentVideo: null,
        videoTakes: [
          {
            id: 1761,
            storyId: 1226,
            stableShotId: "shot-v2-3",
            status: "available",
            videoUrl: "/api/videos/take-1761.mp4",
          } as any,
          {
            id: 1765,
            storyId: 1226,
            stableShotId: "shot-v2-3",
            status: "failed",
            videoUrl: null,
          } as any,
        ],
        timelineItem: null,
      },
    ],
    unassignedImages: [],
    unassignedVideoTakes: [],
    reusableVideoTakes: [],
  };
}

describe("buildShotProgressSummary", () => {
  it("computes V2 track, timestamps, placed keyframes, adopted video, tracks, and excludes failed media", () => {
    const summary = buildShotProgressSummary({
      shot: {
        stableShotId: "shot-v2-3",
        shotNo: 3,
        dialogue: "夜色压近城墙",
      },
      materialState: baseMaterialState(),
      archiveImages: [
        { id: 2739, imageUrl: "/api/images/2739.png", shotIdentity: "shot-v2-3" },
        { id: 2740, imageUrl: "/api/images/2740.png", shotIdentity: "shot-v2-3" },
        { id: 2741, imageUrl: "/api/images/2741.png", shotIdentity: "other-shot" },
      ],
    });

    expect(summary.displayCode).toBe("03");
    expect(summary.trackLabel).toBe("V2 上层");
    expect(summary.startSec).toBe(18);
    expect(summary.endSec).toBe(27);
    expect(summary.keyframes).toMatchObject({
      plannedCount: 2,
      placedCount: 2,
      bridgeableGapCount: 1,
    });
    expect(summary.video).toMatchObject({
      status: "adopted",
      adoptedTakeId: 1761,
      succeededCount: 1,
    });
    expect(summary.tracks).toEqual({
      hasDialogue: true,
      hasNarration: true,
      hasMusic: true,
    });
    // inUse items sorted first; failed take 1765 and other-shot image 2741 excluded
    expect(summary.warehouseMedia.map(m => m.key)).toEqual([
      "image:2739",
      "video:1761",
      "image:2740",
    ]);
    expect(summary.warehouseMedia[0].inUse).toBe(true);
    expect(summary.warehouseMedia[1].inUse).toBe(true);
    expect(summary.warehouseMedia[2].inUse).toBe(false);
  });

  it("follows shot renumbering via stableShotId and detects bridgeable gaps before video adoption", () => {
    const mat = baseMaterialState();
    delete mat.timeline.items[0].primaryVideoEdit;
    mat.shots[0].videoTakes = [];

    const summary = buildShotProgressSummary({
      shot: {
        stableShotId: "shot-v2-3",
        shotNo: 4, // renumbered after inserting a shot earlier
      },
      materialState: mat,
    });

    expect(summary.displayCode).toBe("04");
    expect(summary.video.status).toBe("none");
    expect(summary.nextActionHint).toContain("第 3 步");
  });

  it("recognizes ordered 首帧 / 中间参考 / 尾帧 from shot imageVersions and generationParams", () => {
    const summary = buildShotProgressSummary({
      shot: {
        shotKey: "shot-3",
        stableShotId: "shot-3",
        shotNo: 3,
        generationParams: JSON.stringify({
          firstFrameImageId: 301,
          referenceFrameImageIds: [302],
          lastFrameImageId: 303,
        }),
        imageVersions: [
          { id: 303, shotNo: 3, imageUrl: "/303.png", status: "selected" },
          { id: 301, shotNo: 3, imageUrl: "/301.png", status: "selected" },
          { id: 302, shotNo: 3, imageUrl: "/302.png", status: "selected" },
        ],
      },
    });
    expect(summary.keyframes.placedCount).toBe(3);
    expect(summary.keyframes.bridgeableGapCount).toBe(2);
    expect(summary.keyframes.firstFrameImageId).toBe(301);
    expect(summary.keyframes.referenceFrameImageIds).toEqual([302]);
    expect(summary.keyframes.lastFrameImageId).toBe(303);
    expect(summary.keyframes.readyFrames.map(f => `${f.roleLabel}:${f.imageId}`)).toEqual([
      "首帧:301",
      "中间参考:302",
      "尾帧:303",
    ]);
    expect(summary.nextActionHint).toContain("直接点第 3 步进入视频方案");
  });

  it("includes sourceImageId and overlapping V1 base shot images for V2 upper-layer shots", () => {
    const mat = baseMaterialState();
    // V1 base shot at the same 18s (540 frames) window owns #2737 and #2739
    mat.timeline.items.push({
      stableShotId: "shot-v1-base",
      included: true,
      position: 4,
      plannedDurationMs: 10000,
      durationFrames: 300,
      timelineStartFrame: 540,
      visualLayer: 0,
      transform: mat.timeline.items[0].transform,
    });
    mat.shots.push({
      stableShotId: "shot-v1-base",
      shotNo: 4,
      currentImage: null,
      imageVersions: [
        {
          id: 2737,
          storyId: 1226,
          userId: 1,
          shotIdentity: "shot-v1-base",
          imageUrl: "/api/images/2737.png",
          prompt: "",
          assignment: "shot",
          availability: "available",
        } as any,
      ],
      currentVideo: null,
      videoTakes: [],
      timelineItem: null,
    });
    const summary = buildShotProgressSummary({
      shot: {
        stableShotId: "shot-v2-3",
        shotNo: 3,
      },
      materialState: mat,
      archiveImages: [
        { id: 2737, imageUrl: "/api/images/2737.png", shotIdentity: "shot-v1-base" },
        { id: 2739, imageUrl: "/api/images/2739.png", shotIdentity: "shot-v2-3" },
      ],
    });
    expect(summary.warehouseMedia.map(m => m.key)).toContain("image:2737");
    expect(summary.warehouseMedia.map(m => m.key)).toContain("image:2739");
  });
});
