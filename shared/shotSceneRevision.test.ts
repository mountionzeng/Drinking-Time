import { expect, it } from "vitest";
import * as spatial from "./shotSpatialMemory";
import { resolveShotSpatialAnchor } from "./shotSpatialAnchor";

it("records an adopted static revision without letting planner guesses replace its baseline", () => {
  const patch = spatial.sceneRevisionFromAdoptedImage({ id: 2832, parentImageId: 2831, prompt: "保留城墙，地面增加防御工事" });
  const initial = spatial.upsertShotSpatialMemory({}, { stableShotId: "s", shotNo: 2, ...patch }, 1);
  const next = spatial.upsertShotSpatialMemory({ shotSpatialMemory: initial }, { stableShotId: "s", shotNo: 2, anchorImageId: 2831 }, 2);
  expect(next[0]).toMatchObject({ confirmedSceneImageId: 2832, sceneParentImageId: 2831, sceneRevision: 1, staticSceneChange: "保留城墙，地面增加防御工事" });
  const opts = { shots: [{ shotNo: 2, stableShotId: "s", imageVersions: [{ id: 2832, imageUrl: "/image/2832" }] }], currentShotNo: 2, currentStableShotId: "s", confirmedSceneImageId: 2832 };
  expect(resolveShotSpatialAnchor({ ...opts, instruction: "俯拍另一机位" }).anchorImageId).toBe(2832);
  expect(resolveShotSpatialAnchor({ ...opts, instruction: "换成另一个场景" }).anchorImageId).toBeNull();
  expect(resolveShotSpatialAnchor({ ...opts, userReferenceImageIds: [2831], instruction: "去掉城墙" }).anchorImageId).toBe(2831);
});

it("keeps the human scene prose and removes only the known system wrapper", () => {
  expect(spatial.cleanScenePromptDraft("Compose a NEW camera angle, shot scale, and spatial layout using the supplied reference image(s) for visual continuity ONLY.\n图1 provides ONLY art style.\n\n城门前的战士回头。\n\nSingle continuous full-bleed film frame only; no split-screen.")).toBe("城门前的战士回头。");
  expect(spatial.cleanScenePromptDraft("A soldier looks back.")).toBe("A soldier looks back.");
  expect(spatial.cleanScenePromptDraft("Compose a NEW camera angle, shot scale, and spatial layout using the supplied reference image(s) for visual continuity ONLY. 图1 provides ONLY art style, color palette, costume/character design, and architectural world continuity — DO NOT copy 图1's framing, sin")).toBe("");
});

it("pins registered static objects when the user only asks for another camera angle", () => {
  const entry = spatial.upsertShotSpatialMemory({}, {
    stableShotId: "s", shotNo: 2,
    ...spatial.sceneRevisionFromAdoptedImage({ id: 2832, parentImageId: 2831, prompt: "保留城墙，地面增加防御工事" }),
  }, 1)[0]!;
  expect(spatial.sameSceneCameraAngleConstraint("拉远到城门下", entry)).toContain("严禁物件消失或凭空增删");
  expect(spatial.sameSceneCameraAngleConstraint("俯拍另一机位", entry)).toContain("已定稿");
  expect(spatial.sameSceneCameraAngleConstraint("换成另一个场景", entry)).toBe("");
  expect(spatial.sameSceneCameraAngleConstraint("地面增加拒马", entry)).toBe("");
  expect(spatial.sameSceneCameraAngleConstraint("战士回头", entry)).toBe("");
  expect(spatial.sameSceneCameraAngleConstraint("换机位俯拍", null)).toBe("");
});
