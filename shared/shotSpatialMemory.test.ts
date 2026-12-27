import { describe, expect, it } from "vitest";
import {
  findInheritedWorldStageMemory,
  findShotSpatialMemory,
  formatShotSpatialMemoryLine,
  formatShotSpatialMemoryPromptBlock,
  upsertShotSpatialMemory,
} from "./shotSpatialMemory";

describe("shotSpatialMemory", () => {
  it("upserts and merges per-shot spatial, emotion, and camera angle memory without wiping existing fields", () => {
    const first = upsertShotSpatialMemory(
      {},
      {
        stableShotId: "sh09",
        shotNo: 9,
        anchorSource: "auto-widest",
        anchorImageId: 2755,
        anchorLabel: "第 09 镜最广定场图 #2755",
        worldStageMap: "左侧西北城角折角高墙，右侧拱形城门与重檐城楼，墙外是我军碎石阵地",
        characterPlacement: "城上伪军守城，城下我军仰攻",
      },
      1000
    );

    const updated = upsertShotSpatialMemory(
      { shotSpatialMemory: first },
      {
        stableShotId: "sh10",
        shotNo: 10,
        anchorSource: "auto-widest",
        anchorImageId: 2755,
        anchorLabel: "第 09 镜最广定场图 #2755",
        emotionBeat: "骤然屏息、释然",
        narrativeGoal: "交代西北城角举白旗投降",
        cameraAngle: "城外低角度广角仰拍",
        cameraAngleRationale: "站在我军仰望视角凸显高墙压迫转为释然",
      },
      2000
    );

    // Updating shot 10 preserves shot 10's earlier emotion/anchor while updating camera angle
    const refined = upsertShotSpatialMemory(
      { shotSpatialMemory: updated },
      {
        stableShotId: "sh10",
        shotNo: 10,
        cameraAngle: "城外墙脚仰拍推近",
      },
      3000
    );

    const sh10 = findShotSpatialMemory({ shotSpatialMemory: refined }, { stableShotId: "sh10" });
    expect(sh10).toMatchObject({
      anchorImageId: 2755,
      emotionBeat: "骤然屏息、释然",
      narrativeGoal: "交代西北城角举白旗投降",
      cameraAngle: "城外墙脚仰拍推近",
      cameraAngleRationale: "站在我军仰望视角凸显高墙压迫转为释然",
      updatedAt: 3000,
    });

    const inherited = findInheritedWorldStageMemory({ shotSpatialMemory: refined }, 10, "sh10");
    expect(inherited?.shotNo).toBe(9);
    expect(inherited?.worldStageMap).toContain("重檐城楼");

    const line = formatShotSpatialMemoryLine(sh10!);
    expect(line).toContain("第 10 镜");
    expect(line).toContain("情绪：骤然屏息、释然");
    expect(line).toContain("机位：城外墙脚仰拍推近");

    const block = formatShotSpatialMemoryPromptBlock(sh10, inherited);
    expect(block).toContain("【镜头空间与情绪机位记忆】");
    expect(block).toContain("承接前序第 09 镜记忆");
    expect(block).toContain("本镜最新记忆");
  });
});
