import { describe, expect, it } from "vitest";
import type { CreationEditorShot } from "@/features/creationEditor/types";
import type { StoryMaterialState } from "@shared/storyMaterial";
import { inferImageEditTargetShot } from "./inferImageEditTargetShot";

function makeMaterial(): StoryMaterialState {
  return {
    storyId: 1226,
    timeline: {
      storyId: 1226,
      version: 1,
      items: [
        {
          stableShotId: "manual-v2-sh03",
          included: true,
          position: 3,
          plannedDurationMs: 3000,
          durationFrames: 90,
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
        },
        {
          stableShotId: "book-v1-sh04",
          included: true,
          position: 4,
          plannedDurationMs: 10000,
          durationFrames: 300,
          timelineStartFrame: 540,
          visualLayer: 0,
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
        },
        {
          stableShotId: "book-v1-sh05",
          included: true,
          position: 5,
          plannedDurationMs: 8000,
          durationFrames: 240,
          timelineStartFrame: 840,
          visualLayer: 0,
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
        },
      ],
    },
    shots: [
      {
        stableShotId: "manual-v2-sh03",
        shotNo: 3,
        currentImage: null,
        imageVersions: [],
        relatedImages: [],
        currentVideo: null,
        videoTakes: [
          {
            id: 1762,
            storyId: 1226,
            stableShotId: "manual-v2-sh03",
            sourceImageId: 2739,
            status: "unfollowable",
          } as any,
        ],
        timelineItem: null,
      },
      {
        stableShotId: "book-v1-sh04",
        shotNo: 4,
        currentImage: null,
        imageVersions: [
          { id: 2739, storyId: 1226, shotIdentity: "book-v1-sh04", imageUrl: "/2739.png" } as any,
          { id: 2740, storyId: 1226, shotIdentity: "book-v1-sh04", imageUrl: "/2740.png" } as any,
        ],
        relatedImages: [],
        currentVideo: null,
        videoTakes: [],
        timelineItem: null,
      },
      {
        stableShotId: "book-v1-sh05",
        shotNo: 5,
        currentImage: null,
        imageVersions: [
          { id: 2750, storyId: 1226, shotIdentity: "book-v1-sh05", imageUrl: "/2750.png" } as any,
        ],
        relatedImages: [],
        currentVideo: null,
        videoTakes: [],
        timelineItem: null,
      },
    ],
    unassignedImages: [],
    unassignedVideoTakes: [],
    reusableVideoTakes: [],
  };
}

const shots = [
  { stableShotId: "manual-v2-sh03", shotNo: 3, subject: "新增镜头" },
  { stableShotId: "book-v1-sh04", shotNo: 4, subject: "劝降" },
  { stableShotId: "book-v1-sh05", shotNo: 5, subject: "副攻队伍" },
] as CreationEditorShot[];

describe("inferImageEditTargetShot", () => {
  it("routes #2739 and #2740 to Shot 03 V2 when Shot 03 is active or even when no shot is active", () => {
    const materialState = makeMaterial();

    // Active Shot 03 selected
    const withActive = inferImageEditTargetShot({
      refImageIds: [2739, 2740],
      shots,
      materialState,
      activeStableShotId: "manual-v2-sh03",
    });
    expect(withActive).toMatchObject({
      stableShotId: "manual-v2-sh03",
      shotNo: 3,
    });

    // No shot selected: still promotes V1 co-located refs to covering V2 Shot 03
    const withoutActive = inferImageEditTargetShot({
      refImageIds: [2739, 2740],
      shots,
      materialState,
      activeStableShotId: null,
    });
    expect(withoutActive).toMatchObject({
      stableShotId: "manual-v2-sh03",
      shotNo: 3,
    });
  });

  it("overrides a mismatched active shot when both references clearly belong to Shot 05", () => {
    const materialState = makeMaterial();
    const inferred = inferImageEditTargetShot({
      refImageIds: [2750],
      shots,
      materialState,
      activeStableShotId: "manual-v2-sh03",
    });
    expect(inferred).toMatchObject({
      stableShotId: "book-v1-sh05",
      shotNo: 5,
    });
  });

  it("prioritizes an explicit destination shot in the instruction over active or reference shots", () => {
    const materialState = makeMaterial();
    const allShots = [
      { stableShotId: "book-v1-sh01", shotNo: 1, subject: "开场风景" },
      ...shots,
    ] as CreationEditorShot[];
    const inferred = inferImageEditTargetShot({
      refImageIds: [2750],
      shots: allShots,
      materialState,
      activeStableShotId: "manual-v2-sh03",
      instruction: "先出一张风景图，我想放在第一个镜头里面",
    });
    expect(inferred).toMatchObject({
      stableShotId: "book-v1-sh01",
      shotNo: 1,
    });
  });
});
