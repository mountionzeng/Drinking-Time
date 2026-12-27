import { describe, expect, it } from "vitest";
import { recommendImageModel } from "./imageModelRecommendation";

describe("recommendImageModel", () => {
  it("recommends GPT Image medium for face/portrait replacement and external photo references", () => {
    const faceEdit = recommendImageModel({
      instruction: "把主角的人脸换成这张照片里的人物长相，其余构图不变",
      referenceCount: 2,
      hasUserImportedRef: true,
    });
    expect(faceEdit.option).toBe("gpt-medium");
    expect(faceEdit.provider).toBe("gpt-image");
    expect(faceEdit.scenario).toBe("face_or_identity");
  });

  it("recommends GPT Image high when user explicitly requests high-detail final polish", () => {
    const highPolish = recommendImageModel({
      instruction: "按这张肖像精修人物五官，最终定稿高清出图",
      referenceCount: 2,
    });
    expect(highPolish.option).toBe("gpt-high");
    expect(highPolish.gptQuality).toBe("high");
  });

  it("recommends Midjourney 4 candidates for text-only fresh scene exploration", () => {
    const fresh = recommendImageModel({
      instruction: "1945年深秋古城墙外，雾气弥漫，远景构图",
      referenceCount: 0,
    });
    expect(fresh.option).toBe("midjourney");
    expect(fresh.provider).toBe("midjourney");
  });

  it("recommends GPT Image for text-only prompts with complex human-object physics or elevation constraints", () => {
    const physics = recommendImageModel({
      instruction: "城垛守军用绳子垂下步枪捆，墙脚战士仰望接应",
      referenceCount: 0,
    });
    expect(physics.provider).toBe("gpt-image");
    expect(physics.option).toBe("gpt-medium");

    const polishPhysics = recommendImageModel({
      instruction: "精修高差俯视城墙垂绳放枪画面",
      referenceCount: 0,
    });
    expect(polishPhysics.provider).toBe("gpt-image");
    expect(polishPhysics.option).toBe("gpt-high");
  });
});
