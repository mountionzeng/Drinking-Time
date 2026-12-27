import { describe, expect, it } from "vitest";
import { collectStoryPortraitLabels, resolveShotSpatialAnchor } from "./shotSpatialAnchor";

const baseShots = [
  {
    shotNo: 9,
    stableShotId: "sh09",
    currentImage: {
      id: 2755,
      imageUrl: "/api/images/2755.png",
      prompt: "广角全景定场镜头，城门与西北城角同时入画",
    },
    imageVersions: [
      {
        id: 2755,
        imageUrl: "/api/images/2755.png",
        prompt: "广角全景定场镜头，城门与西北城角同时入画",
      },
      {
        id: 2754,
        imageUrl: "/api/images/2754.png",
        prompt: "城头俯拍反打特写，reverse-angle close-up",
      },
    ],
  },
  {
    shotNo: 10,
    stableShotId: "sh10",
    currentImage: {
      id: 2792,
      imageUrl: "/api/images/2792.png",
      prompt: "广角全景",
    },
  },
];

describe("resolveShotSpatialAnchor", () => {
  it("uses user-supplied references strictly without overriding them with an older anchor", () => {
    const resolved = resolveShotSpatialAnchor({
      userReferenceImageIds: [2754, 2431],
      shots: baseShots,
      currentShotNo: 10,
      currentStableShotId: "sh10",
      instruction: "西北城角举起白旗",
    });

    expect(resolved).toEqual({
      source: "user",
      imageIds: [2754, 2431],
      anchorImageId: 2754,
      anchorImageUrl: "/api/images/2754.png",
      anchorShotNo: null,
      label: "用户指定参考 #2754、#2431",
    });
  });

  it("auto-selects the widest earlier establishing frame when the user supplies no reference", () => {
    const resolved = resolveShotSpatialAnchor({
      shots: baseShots,
      currentShotNo: 10,
      currentStableShotId: "sh10",
      instruction: "西北城角终于举起了白旗，守军放下步枪",
    });

    expect(resolved).toEqual({
      source: "auto-widest",
      imageIds: [2755],
      anchorImageId: 2755,
      anchorImageUrl: "/api/images/2755.png",
      anchorShotNo: 9,
      label: "第 09 镜最广定场图 #2755",
    });
  });

  it("returns none when the user explicitly switches to a brand-new scene", () => {
    const resolved = resolveShotSpatialAnchor({
      shots: baseShots,
      currentShotNo: 10,
      currentStableShotId: "sh10",
      instruction: "换场景，现代咖啡馆里两个人对坐聊天",
    });

    expect(resolved.source).toBe("none");
    expect(resolved.imageIds).toEqual([]);
    expect(resolved.anchorImageId).toBeNull();
  });

  it("falls back to earlier shots when immediate previous shots have no images, and returns none on shot 1", () => {
    const fallback = resolveShotSpatialAnchor({
      shots: [
        {
          shotNo: 6,
          stableShotId: "sh06",
          currentImage: { id: 2600, imageUrl: "/api/images/2600.png", prompt: "远景城墙" },
        },
        { shotNo: 8, stableShotId: "sh08", currentImage: null, imageVersions: [] },
        { shotNo: 9, stableShotId: "sh09", currentImage: null, imageVersions: [] },
      ],
      currentShotNo: 10,
      currentStableShotId: "sh10",
      instruction: "继续拍城墙",
    });
    expect(fallback.source).toBe("auto-widest");
    expect(fallback.anchorImageId).toBe(2600);
    expect(fallback.anchorShotNo).toBe(6);

    const shot1 = resolveShotSpatialAnchor({
      shots: [
        {
          shotNo: 1,
          stableShotId: "sh01",
          currentImage: { id: 100, imageUrl: "/api/images/100.png", prompt: "全景" },
        },
      ],
      currentShotNo: 1,
      currentStableShotId: "sh01",
      instruction: "开场镜头",
    });
    expect(shot1.source).toBe("none");
    expect(shot1.anchorImageId).toBeNull();
  });

  it("collects deduplicated character portrait labels from visualAssets and characters", () => {
    const labels = collectStoryPortraitLabels({
      visualAssets: {
        assets: [
          {
            kind: "character",
            name: "伪军",
            portraitVersionId: "v2",
            versions: [
              { id: "v1", status: "draft", references: [{ imageId: 2430, role: "character-identity" }] },
              { id: "v2", status: "draft", references: [{ imageId: 2431, role: "character-identity" }] },
            ],
          },
          {
            kind: "character",
            name: "守军",
            portraitVersionId: "v1",
            versions: [
              { id: "v1", status: "draft", references: [{ imageId: 2444, role: "character-identity" }] },
            ],
          },
        ],
      },
      characters: [
        { name: "伪军", identityImageId: 9999 },
        { name: "战士", outfitReference: { imageId: 2515 } },
      ],
    });
    expect(labels).toEqual(["伪军 #2431", "守军 #2444", "战士 #2515"]);
  });
});
