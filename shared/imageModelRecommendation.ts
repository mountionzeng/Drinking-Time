export type RecommendedImageOption =
  | "gpt-medium"
  | "gpt-high"
  | "midjourney";

export type ImageModelRecommendation = {
  option: RecommendedImageOption;
  provider: "gpt-image" | "midjourney";
  gptQuality: "medium" | "high";
  reasonZh: string;
  reasonEn: string;
  scenario: "face_or_identity" | "local_or_multi_ref" | "fresh_exploration";
};

const FACE_OR_IDENTITY_RE =
  /人脸|换脸|长相|五官|脸部|面部|肖像|头像|证件照|照片.*(?:人物|主角|脸)|按.*(?:肖像|照片|脸)|替换.*(?:人脸|脸|头像|五官)|face|portrait|likeness|identity/i;

const LOCAL_OR_PRECISE_EDIT_RE =
  /只改|局部|微调|保留.*(?:构图|背景|姿势|画面|光影|场景|其余)|保持.*(?:一致|不变)|在.*基础上|把.*换成|替换为|加上|去掉|删掉|融合.*图|多图|combine|replace|keep\s+composition|local\s+edit/i;

const HIGH_DETAIL_RE =
  /精修|高清|极致细节|最终定稿|高画质|最高质量|high\s+quality|final\s+polish/i;

const COMPLEX_PHYSICS_OR_SPATIAL_RE =
  /用绳|垂下|送下|递给|接住|接应|抬着|扛着|俯视|俯拍|仰视|高差|城垛|墙头|墙脚|捆|绑|托住|扶稳|多[人名]|群像|视角.*参考|参考.*视角/u;

/**
 * Recommends the most suitable image generation model & quality tier based on
 * the user's instruction and reference images:
 * - Face/portrait/identity edits, user-imported photos, or local/multi-ref edits -> GPT Image
 *   (medium by default for fast 25-40s iteration; high if user asks for final polish).
 * - Text-only fresh scene exploration (no references, no face/edit keywords) -> Midjourney (4 candidates).
 */
export function recommendImageModel(input: {
  instruction: string;
  referenceCount: number;
  hasUserImportedRef?: boolean;
  isEdit?: boolean;
}): ImageModelRecommendation {
  const text = (input.instruction ?? "").trim();
  const wantsHigh = HIGH_DETAIL_RE.test(text);
  const gptQuality: "medium" | "high" = wantsHigh ? "high" : "medium";
  const gptOption: RecommendedImageOption = wantsHigh ? "gpt-high" : "gpt-medium";

  if (FACE_OR_IDENTITY_RE.test(text) || input.hasUserImportedRef) {
    return {
      option: gptOption,
      provider: "gpt-image",
      gptQuality,
      scenario: "face_or_identity",
      reasonZh:
        "检测到你在改人脸/人物长相或使用外部肖像参考，系统推荐 GPT Image（五官还原与局部保真明显优于 MJ，且直传参考图不依赖中转图床）。",
      reasonEn:
        "Detected face/portrait fidelity or external photo reference — GPT Image preserves facial identity far better than MJ.",
    };
  }

  if (
    input.isEdit ||
    input.referenceCount >= 1 ||
    LOCAL_OR_PRECISE_EDIT_RE.test(text)
  ) {
    return {
      option: gptOption,
      provider: "gpt-image",
      gptQuality,
      scenario: "local_or_multi_ref",
      reasonZh:
        input.referenceCount >= 2
          ? "检测到多图组合或定向修改，系统推荐 GPT Image（可精准按指令融合多张参考图，保留原有构图与光影）。"
          : "检测到基于参考图做局部修改，系统推荐 GPT Image（局部忠实度高于 MJ，快改约 25–40 秒出图）。",
      reasonEn:
        "Detected reference-based or local edit — GPT Image follows targeted edit instructions more faithfully than MJ.",
    };
  }

  if (COMPLEX_PHYSICS_OR_SPATIAL_RE.test(text)) {
    return {
      option: gptOption,
      provider: "gpt-image",
      gptQuality,
      scenario: "local_or_multi_ref",
      reasonZh:
        "检测到复杂的人-物物理交互或高低空间视角（如垂绳、递接、俯仰高差），系统推荐 GPT Image（空间比例与力学准确性明显优于 MJ）。",
      reasonEn:
        "Detected complex human-object physics or elevation/perspective constraints — GPT Image models spatial mechanics far more reliably than MJ.",
    };
  }

  return {
    option: "midjourney",
    provider: "midjourney",
    gptQuality: "medium",
    scenario: "fresh_exploration",
    reasonZh:
      "当前为纯文字探索新画面，系统推荐 MJ 一次出 4 张候选，方便挑构图与光影氛围。",
    reasonEn:
      "Text-only fresh scene exploration — MJ generates 4 candidates to explore composition and mood.",
  };
}
