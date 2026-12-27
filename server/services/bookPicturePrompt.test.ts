import { expect, it } from "vitest";
import { bookFrameComposition } from "../../shared/bookFrameComposition";
import { bookFrameParameters } from "../../shared/bookFrameParameters";
import { bookMjFramePrompt, sanitizeMidjourneyVisualPrompt } from "./bookPicturePrompt";

// 原在 shared/bookFrameParameters.test.ts：shared 层不得依赖 server，故移到 server 侧。
it("leaves the original image prompt untouched when frame parameters are supplied", () => {
  const precise = bookFrameComposition({
    frame: "吊带贴着外墙慢慢往下走。",
    dialogue: "护理员用吊带，从楼上送下来两只药箱。",
  })!;
  const parameters = bookFrameParameters(precise);
  expect(bookMjFramePrompt("原图", true, false, [], [], parameters)).toBe(
    "原图"
  );
});

it("sanitizes polluted Midjourney v7 prompts and restores concrete shot subject, world continuity, and anti-split/era negatives", () => {
  const polluted = [
    "图1图2 我希望是第二张图的视角，但是细节的刻画以及颜色参考第一张图",
    "时间位置：56.9s–68.0s · 阶段：高潮 · 情绪：转机释放（张力 74/100 · 缓落）",
    "对应",
    "整片意图与节奏：暖色墨线插画 / 竖屏短片｜均衡叙事节奏",
    "视觉情绪指引：张力缓落：动作放缓放松，情绪自然沉淀衔接下镜",
    "Camera rebuild: construct the requested camera vantage from scratch; inherit only art style from 图1.",
    "Multi-reference role lock: keep the exact camera angle.",
    "Source observations: ref1 960x960 luma(TL/TR/BL/BR)=55/78/73/70 controls. Inspect joins in the supplied images.",
  ].join("\n");

  const cleaned = sanitizeMidjourneyVisualPrompt({
    prompt: polluted,
    shotFallback: "西北城角终于举起了白旗。守军用绳子，从墙头送下来四十多支步枪。",
    worldContinuityVisual: "1945年冀中满城, 城墙, 战士 (软布短檐帽，灰色粗布有领军上衣)",
    artEnglishPrompt:
      "Hand-drawn narrative illustration with expressive black ink contours and hatching.",
  });

  expect(cleaned).toContain("西北城角终于举起了白旗");
  expect(cleaned).toContain("1945年冀中满城");
  expect(cleaned).toContain("Hand-drawn narrative illustration");
  expect(cleaned).not.toContain("时间位置");
  expect(cleaned).not.toContain("整片意图与节奏");
  expect(cleaned).not.toContain("Camera rebuild");
  expect(cleaned).not.toContain("Multi-reference role lock");
  expect(cleaned).not.toContain("Source observations");
  expect(cleaned).not.toContain("luma(");
  expect(cleaned).not.toContain("controls");
  expect(cleaned.length).toBeLessThanOrEqual(1200);

  const framed = bookMjFramePrompt(
    cleaned,
    false,
    false,
    ["摄影写实"],
    [],
    undefined,
    undefined,
    undefined,
    ["modern clothing", "sci-fi", "cyborg"]
  );
  expect(framed).toContain("split screen, diptych, collage");
  expect(framed).toContain("photography, photorealism");
  expect(framed).toContain("modern clothing, sci-fi, cyborg");
});

it("strips flattened single-line metadata from real Plan A frame-3 output", () => {
  const flattened =
    "时间位置：56. 9s–68. 0s · 阶段：高潮 · 情绪：转机释放（张力 74/100 · 缓落） 对应 整片意图与节奏：暖色墨线插画 / 竖屏短片｜均衡叙事节奏 视觉情绪指引：张力缓落：动作放缓放松，情绪自然沉淀衔接下镜 机位重构：按新视角重建三维空间与机位，底图仅延续画风、服装与建筑世界观，不照搬原机位构图。多图角色分工：严格沿用指定视角参考图的机位、透视与构图。Camera rebuild: construct the requested camera vantage from scratch. Multi-reference role lock: keep the exact camera angle. 参考图片按 至 的顺序提供，仅使用描述中要求的内容。";

  const cleaned = sanitizeMidjourneyVisualPrompt({
    prompt: flattened,
    shotFallback: "西北城角终于举起了白旗。守军用绳子，从墙头送下来四十多支步枪。",
    worldContinuityVisual: "1945年冀中满城, 伪军, 战士 (软布短檐帽，灰色粗布有领军上衣)",
    artEnglishPrompt: "Hand-drawn narrative illustration with expressive black ink contours and hatching.",
  });

  expect(cleaned).toContain("西北城角终于举起了白旗");
  expect(cleaned).toContain("1945年冀中满城");
  expect(cleaned).toContain("Hand-drawn narrative illustration");
  expect(cleaned).not.toContain("时间位置");
  expect(cleaned).not.toContain("整片意图与节奏");
  expect(cleaned).not.toContain("Camera rebuild");
  expect(cleaned).not.toContain("Multi-reference role lock");
  expect(cleaned).not.toContain("参考图片按");
});

it("strips parenthetical negations and numeric lens/dimension specs for MJ v7", () => {
  const cleaned = sanitizeMidjourneyVisualPrompt({
    prompt:
      "8-12米高青灰砖城墙外侧，35-50mm墙侧斜俯，城垛守军垂下1.2米步枪捆（比例真实，绝不拉长变形）（满幅构图，无任何米白边框）。",
    artEnglishPrompt: "Hand-drawn narrative illustration.",
  });
  expect(cleaned).toContain("青灰砖城墙外侧");
  expect(cleaned).toContain("城垛守军垂下");
  expect(cleaned).not.toContain("绝不拉长变形");
  expect(cleaned).not.toContain("无任何米白边框");
  expect(cleaned).not.toContain("8-12米");
  expect(cleaned).not.toContain("35-50mm");
  expect(cleaned).not.toContain("1.2米");
});
