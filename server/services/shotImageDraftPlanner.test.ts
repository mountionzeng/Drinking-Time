import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGeneratedImage, createStory, resetMemoryStateForTesting } from "../db";
import * as llmModule from "../_core/llm";
import * as imageAssetsModule from "./imageAssets";
import {
  formatPlannedFrameDraftText,
  planShotImageDraftsForStory,
} from "./shotImageDraftPlanner";

describe("shotImageDraftPlanner", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetMemoryStateForTesting();
  });

  it("formats structured 7-part cinematography draft lines cleanly", () => {
    const text = formatPlannedFrameDraftText(
      {
        roleLabel: "起势",
        sceneAndBackground: "暮色乡路，城墙在远方极淡（背景不含围墙）",
        characters: "前景彭正谟与后排队员，所有人脸部自然暖光清晰",
        characterProps: "沿用参考图步枪型号与斜挎背枪方式、旧灰军装与短檐帽",
        characterActions: "彭正谟侧身停步，队员跟上身旁",
        cameraAngle: "45°侧后过肩",
        focalLength: "50mm 中近景",
        lighting: "斜射暖暮光，纸面微颗粒",
        exclusions: "后面人物的脸不要是黑色的；第二张的背景不要有围墙",
      },
      "zh-CN"
    );
    expect(text).toContain("场景与背景：暮色乡路");
    expect(text).toContain("人物：前景彭正谟与后排队员");
    expect(text).toContain("人物身上的物体：沿用参考图步枪型号");
    expect(text).toContain("人物动作：彭正谟侧身停步");
    expect(text).toContain("角度与焦距：45°侧后过肩 · 50mm 中近景");
    expect(text).toContain("光线与质感：斜射暖暮光");
    expect(text).toContain("明确不要：后面人物的脸不要是黑色的");
  });

  it("calls invokeLLM with multimodal reference images and returns 7-part drafts", async () => {
    const story = await createStory({
      userId: 1,
      title: "满城",
      body: {
        shots: [
          {
            shotNo: 8,
            stableShotId: "shot-8",
            subject: "暮色行军",
            dialogue: "彭正谟带队前行",
          },
        ],
      },
    });
    const refImg = await createGeneratedImage({
      storyId: story.id,
      userId: 1,
      shotIdentity: "shot-8",
      imageUrl: "/api/images/ref-gun.png",
      prompt: "参考图",
      isCurrent: false,
    });
    vi.spyOn(imageAssetsModule, "materializeImageInput").mockResolvedValueOnce(
      "data:image/png;base64,AAAA"
    );
    const llmSpy = vi.spyOn(llmModule, "invokeLLM").mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              frameCount: 2,
              rationale: "先近景交代人物与枪械，再拉远看城外队列",
              frames: [
                {
                  roleLabel: "起势",
                  sceneAndBackground: "暮色土路，远方城墙轮廓极淡",
                  characters: "彭正谟与后排队员，所有人脸部清晰受光",
                  characterProps: "沿用参考图步枪与斜挎背枪方式",
                  characterActions: "侧身停步回头",
                  cameraAngle: "平视微仰",
                  focalLength: "50mm 中景",
                  lighting: "暖暮侧逆光，脸部补暖光",
                  exclusions: "后面人物的脸不要是黑色的",
                },
                {
                  roleLabel: "落点",
                  sceneAndBackground: "开阔城外土路与田野，背景不含围墙",
                  characters: "整队背影沿路走向暮色",
                  characterProps: "全队沿用同一款步枪与军装",
                  characterActions: "整齐向前行进",
                  cameraAngle: "高位平远",
                  focalLength: "28mm 远景",
                  lighting: "低角度橙色余晖",
                  exclusions: "第二张的背景不要有围墙",
                },
              ],
            }),
          },
        },
      ],
    } as never);

    const res = await planShotImageDraftsForStory({
      storyId: story.id,
      userId: 1,
      stableShotId: "shot-8",
      userIdea: "枪和参考图一致，后排脸别黑，第二张背景别有围墙",
      referenceImageIds: [refImg.id],
      language: "zh-CN",
    });
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    expect(res.frameCount).toBe(2);
    expect(res.frames[0]!.editablePrompt).toContain("人物身上的物体：沿用参考图步枪");
    expect(res.frames[1]!.editablePrompt).toContain("明确不要：第二张的背景不要有围墙");
    const userContent = llmSpy.mock.calls[0]![0].messages[1]!.content;
    expect(Array.isArray(userContent)).toBe(true);
    expect((userContent as Array<{ type: string }>).some(p => p.type === "image_url")).toBe(true);
  });

  it("rejects missing stories and malformed LLM output gracefully", async () => {
    const missing = await planShotImageDraftsForStory({
      storyId: 999999,
      userId: 1,
    });
    expect(missing.status).toBe("error");

    const story = await createStory({
      userId: 1,
      title: "bad json",
      body: { shots: [{ shotNo: 1, stableShotId: "s1" }] },
    });
    vi.spyOn(llmModule, "invokeLLM").mockResolvedValueOnce({
      choices: [{ message: { content: "not valid json" } }],
    } as never);
    const bad = await planShotImageDraftsForStory({
      storyId: story.id,
      userId: 1,
      stableShotId: "s1",
    });
    expect(bad.status).toBe("error");
  });
});
