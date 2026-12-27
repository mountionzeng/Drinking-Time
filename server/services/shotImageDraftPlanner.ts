import { invokeLLM, type MessageContent } from "../_core/llm";
import { getGeneratedImageById } from "../repositories/images";
import { getStoryById } from "../repositories/stories";
import { materializeImageInput } from "./imageAssets";
import { shotIdentityFromShot } from "../../shared/shotIdentity";

export type PlannedShotImageFrame = {
  roleLabel: string;
  sceneAndBackground: string;
  characters: string;
  characterProps: string;
  characterActions: string;
  cameraAngle: string;
  focalLength: string;
  lighting: string;
  exclusions: string;
  editablePrompt: string;
};

export type ShotImageDraftPlanResult =
  | {
      status: "ok";
      frameCount: 1 | 2 | 3 | 4;
      rationale: string;
      frames: PlannedShotImageFrame[];
    }
  | { status: "error"; error: string };

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function formatPlannedFrameDraftText(
  frame: Omit<PlannedShotImageFrame, "editablePrompt">,
  language = "zh-CN"
): string {
  const zh = language.toLowerCase().startsWith("zh");
  const lines = zh
    ? [
        frame.sceneAndBackground ? `场景与背景：${frame.sceneAndBackground}` : "",
        frame.characters ? `人物：${frame.characters}` : "",
        frame.characterProps ? `人物身上的物体：${frame.characterProps}` : "",
        frame.characterActions ? `人物动作：${frame.characterActions}` : "",
        [frame.cameraAngle, frame.focalLength].filter(Boolean).length
          ? `角度与焦距：${[frame.cameraAngle, frame.focalLength].filter(Boolean).join(" · ")}`
          : "",
        frame.lighting ? `光线与质感：${frame.lighting}` : "",
        frame.exclusions ? `明确不要：${frame.exclusions}` : "",
      ]
    : [
        frame.sceneAndBackground ? `Scene & background: ${frame.sceneAndBackground}` : "",
        frame.characters ? `Characters: ${frame.characters}` : "",
        frame.characterProps ? `Character props & gear: ${frame.characterProps}` : "",
        frame.characterActions ? `Actions: ${frame.characterActions}` : "",
        [frame.cameraAngle, frame.focalLength].filter(Boolean).length
          ? `Angle & lens: ${[frame.cameraAngle, frame.focalLength].filter(Boolean).join(" · ")}`
          : "",
        frame.lighting ? `Lighting & texture: ${frame.lighting}` : "",
        frame.exclusions ? `Exclude: ${frame.exclusions}` : "",
      ];
  return lines.filter(Boolean).join("\n");
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map(part =>
        part && typeof part === "object" && "text" in part && typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : ""
      )
      .join("");
  }
  return "";
}

function parseJsonPayload(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function planShotImageDraftsForStory(input: {
  storyId: number;
  userId: number;
  stableShotId?: string;
  shotNo?: number;
  userIdea?: string;
  referenceImageIds?: number[];
  language?: string;
}): Promise<ShotImageDraftPlanResult> {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) {
    return { status: "error", error: "故事不存在或无权访问" };
  }
  const body = asRecord(story.body);
  const shots = Array.isArray(body.shots) ? body.shots.map(asRecord) : [];
  const shotIndex = shots.findIndex((shot, idx) => {
    if (input.stableShotId && shotIdentityFromShot(shot, idx) === input.stableShotId) {
      return true;
    }
    if (input.shotNo != null && Number(shot.shotNo ?? idx + 1) === input.shotNo) {
      return true;
    }
    return false;
  });
  const targetShot = shotIndex >= 0 ? shots[shotIndex]! : null;
  const prevShot = shotIndex > 0 ? shots[shotIndex - 1]! : null;
  const nextShot = shotIndex >= 0 && shotIndex + 1 < shots.length ? shots[shotIndex + 1]! : null;
  const artDir = asRecord(body.artDirection);
  const language = input.language ?? "zh-CN";
  const zh = language.toLowerCase().startsWith("zh");

  const refIds = Array.from(new Set(input.referenceImageIds ?? [])).slice(0, 4);
  const refImageContents: MessageContent[] = [];
  if (refIds.length > 0) {
    const loaded = await Promise.all(
      refIds.map(async id => {
        const rec = await getGeneratedImageById(id).catch(() => null);
        if (!rec?.imageUrl || rec.storyId !== input.storyId || rec.userId !== input.userId) {
          return null;
        }
        const materialized = await materializeImageInput(rec.imageUrl, input.userId).catch(() => null);
        return materialized ? { id, url: materialized } : null;
      })
    );
    for (const item of loaded) {
      if (!item) continue;
      refImageContents.push({
        type: "image_url",
        image_url: { url: item.url, detail: "low" },
      });
    }
  }

  const contextLines = [
    story.title ? `故事：${story.title}` : "",
    str(artDir.style) ? `全片美术风格：${str(artDir.style)}` : "",
    prevShot ? `上一镜：${str(prevShot.subject || prevShot.action || prevShot.dialogue).slice(0, 100)}` : "",
    targetShot
      ? [
          `当前镜头：第 ${Number(targetShot.shotNo ?? shotIndex + 1)} 镜`,
          str(targetShot.subject) ? `主题：${str(targetShot.subject)}` : "",
          str(targetShot.action) ? `动作：${str(targetShot.action)}` : "",
          str(targetShot.dialogue) ? `台词/旁白：${str(targetShot.dialogue)}` : "",
          str(targetShot.shotType) ? `景别：${str(targetShot.shotType)}` : "",
          str(targetShot.cameraMovement) ? `运镜：${str(targetShot.cameraMovement)}` : "",
          str(targetShot.lighting) ? `光线：${str(targetShot.lighting)}` : "",
        ]
          .filter(Boolean)
          .join("；")
      : "",
    nextShot ? `下一镜：${str(nextShot.subject || nextShot.action || nextShot.dialogue).slice(0, 100)}` : "",
    refImageContents.length > 0
      ? `已附带 ${refImageContents.length} 张参考图：请先看清参考图里每个人物的服装、帽型、手中武器/枪械型号与持枪方式、道具和城墙/背景方位，未要求改动的部分必须逐项写明沿用，严禁更换或画反。`
      : "",
    input.userIdea?.trim() ? `用户原始想法与要求：\n${input.userIdea.trim().slice(0, 2000)}` : "",
  ].filter(Boolean);

  const systemPrompt = zh
    ? "你是分镜摄影指导。根据用户的想法、当前镜头剧情以及附带的参考图，判断这个镜头最适合拆分出几张关键画面（1到4张），并逐项整理清晰可改写的 7 个字段：场景与背景、人物、人物身上的物体（含武器/枪械型号和持枪方式）、人物动作、角度与焦距、光线与质感、明确不要。未要求改变的物体必须沿用参考图；多张之间场景方向必须统一不反转；若用户要求脸不要黑，须写清前后排人物脸部均有清晰暖色受光；否定约束必须保留完整主语。只返回合法 JSON。"
    : "You are a storyboard cinematographer. Based on the user's idea, shot context, and attached reference images, plan 1 to 4 keyframe specs with 7 explicit editable fields: sceneAndBackground, characters, characterProps (exact weapons/rifles, carry posture, uniforms, hats), characterActions, cameraAngle, focalLength, lighting, and exclusions (preserve full subject). Keep unchanged props from references and keep spatial orientation consistent across frames. Return valid JSON only.";

  const promptText = [
    ...contextLines,
    "",
    "请输出 JSON：{ frameCount: 1-4, rationale: string, frames: [{ roleLabel, sceneAndBackground, characters, characterProps, characterActions, cameraAngle, focalLength, lighting, exclusions }] }。",
    "字段要求：",
    "- sceneAndBackground：场景与背景有什么、方位如何、背景明确不含什么（多张间方向统一不反转）",
    "- characters：人物数量、位置与面部受光状态（如：前后排人物五官清晰自然受光）",
    "- characterProps：人物身上的物体（服装、帽型、枪械/武器与持枪方式、随身道具，明确沿用参考图）",
    "- characterActions：人物动作、姿态与朝向",
    "- cameraAngle：机位与角度",
    "- focalLength：焦距与景别（如 35mm 中全景 / 85mm 特写）",
    "- lighting：光线与影调质感",
    "- exclusions：明确不要出现的内容（必须带完整主语，如“第二张的背景不要有围墙”“后面人物的脸不要是黑色的”）",
  ].join("\n");

  const userContent: string | MessageContent[] =
    refImageContents.length > 0
      ? [{ type: "text", text: promptText }, ...refImageContents]
      : promptText;

  const result = await invokeLLM({
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    temperature: 0.35,
    maxTokens: 1600,
    responseFormat: {
      type: "json_schema",
      json_schema: {
        name: "shot_image_draft_plan",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["frameCount", "rationale", "frames"],
          properties: {
            frameCount: { type: "integer", minimum: 1, maximum: 4 },
            rationale: { type: "string" },
            frames: {
              type: "array",
              minItems: 1,
              maxItems: 4,
              items: {
                type: "object",
                additionalProperties: false,
                required: [
                  "roleLabel",
                  "sceneAndBackground",
                  "characters",
                  "characterProps",
                  "characterActions",
                  "cameraAngle",
                  "focalLength",
                  "lighting",
                  "exclusions",
                ],
                properties: {
                  roleLabel: { type: "string" },
                  sceneAndBackground: { type: "string" },
                  characters: { type: "string" },
                  characterProps: { type: "string" },
                  characterActions: { type: "string" },
                  cameraAngle: { type: "string" },
                  focalLength: { type: "string" },
                  lighting: { type: "string" },
                  exclusions: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  });

  const rawText = extractMessageText(result.choices?.[0]?.message?.content);
  const parsed = parseJsonPayload(rawText);
  if (!parsed || !Array.isArray(parsed.frames) || parsed.frames.length === 0) {
    return { status: "error", error: "AI 未能拆解出有效分帧初稿，请补充一句描述后重试" };
  }

  const normalizedFrames: PlannedShotImageFrame[] = parsed.frames
    .slice(0, 4)
    .map(raw => {
      const rec = asRecord(raw);
      const base = {
        roleLabel: str(rec.roleLabel),
        sceneAndBackground: str(rec.sceneAndBackground),
        characters: str(rec.characters),
        characterProps: str(rec.characterProps),
        characterActions: str(rec.characterActions),
        cameraAngle: str(rec.cameraAngle),
        focalLength: str(rec.focalLength),
        lighting: str(rec.lighting),
        exclusions: str(rec.exclusions),
      };
      return {
        ...base,
        editablePrompt: formatPlannedFrameDraftText(base, language),
      };
    })
    .filter(frame => frame.editablePrompt.length > 0);

  if (normalizedFrames.length === 0) {
    return { status: "error", error: "AI 返回的分帧初稿为空，请补充描述后重试" };
  }

  const requestedCount = Number(parsed.frameCount);
  const clampedCount = Math.max(
    1,
    Math.min(4, Number.isFinite(requestedCount) ? Math.round(requestedCount) : normalizedFrames.length)
  );
  const frameCount = Math.min(clampedCount, normalizedFrames.length) as 1 | 2 | 3 | 4;
  return {
    status: "ok",
    frameCount,
    rationale: str(parsed.rationale) || (zh ? `建议用 ${frameCount} 张图表达本镜节奏` : `Suggested ${frameCount} frame(s)`),
    frames: normalizedFrames.slice(0, frameCount),
  };
}
