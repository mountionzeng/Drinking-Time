import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { selectWidestEstablishingAnchor } from "./sceneVisualHookPlan";

it("adds the fixed-object constraint only to the same-scene camera-angle prompt", () => {
  const source = readFileSync(resolve(process.cwd(), "server/services/sceneVisualHookPlan.ts"), "utf8");
  expect(source).toContain("sameSceneCameraAngleConstraint(input.instruction, retainScene ? existingSpatialMemory : null)");
  expect(source).toContain("${staticObjectConstraint ?");
});

describe("selectWidestEstablishingAnchor", () => {
  it("picks the widest confirmed earlier-shot current image over a tight/reverse draft", () => {
    const picked = selectWidestEstablishingAnchor({
      currentShotNo: 10,
      currentStableShotId: "sh10",
      shots: [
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
      ],
    });

    expect(picked).toEqual({
      imageId: 2755,
      imageUrl: "/api/images/2755.png",
      shotNo: 9,
      label: "第 09 镜最广定场图 #2755",
    });
  });

  it("skips excluded image IDs and ignores the current shot itself", () => {
    const picked = selectWidestEstablishingAnchor({
      currentShotNo: 10,
      currentStableShotId: "sh10",
      excludeImageIds: [2755],
      shots: [
        {
          shotNo: 9,
          stableShotId: "sh09",
          currentImage: { id: 2755, imageUrl: "/api/images/2755.png", prompt: "广角全景" },
          imageVersions: [
            { id: 2755, imageUrl: "/api/images/2755.png", prompt: "广角全景" },
            { id: 2754, imageUrl: "/api/images/2754.png", prompt: "反打视角" },
          ],
        },
        {
          shotNo: 10,
          stableShotId: "sh10",
          currentImage: { id: 2792, imageUrl: "/api/images/2792.png", prompt: "广角全景" },
        },
      ],
    });

    expect(picked?.imageId).toBe(2754);
    expect(picked?.shotNo).toBe(9);
  });

  it("returns null when no earlier shot has an available image", () => {
    expect(
      selectWidestEstablishingAnchor({
        currentShotNo: 1,
        currentStableShotId: "sh01",
        shots: [
          {
            shotNo: 1,
            stableShotId: "sh01",
            currentImage: { id: 100, imageUrl: "/api/images/100.png", prompt: "广角全景" },
          },
        ],
      })
    ).toBeNull();
  });
});
