import { ENV } from "../_core/env";
import { normalize302BaseUrl } from "./api302Base";
import { runInference } from "../_core/inferenceOrchestrator";
import type { Message } from "../_core/llm";
import type { ShotVideoRenderMode } from "../../shared/shotDirector";
import {
  getVideoModelCapability,
  stripImageGenOnlyDirectives,
  trimPromptAtSentenceBoundary,
} from "../../shared/videoModelCapabilities";
import {
  VIDEO_ELEMENT_RULE,
  withVideoElementRule,
} from "../../shared/videoMotionPolicy";

export type AdaptPromptResult = {
  prompt: string;
  strippedImageDirectives: boolean;
  condensedByAi: boolean;
  trimmedAtBoundary: boolean;
};

export async function adaptPromptForVideoModel(input: {
  prompt: string;
  renderMode?: ShotVideoRenderMode;
  maxTotalChars?: number;
  allowAiCondense?: boolean;
  condenseFn?: (rawPrompt: string, maxChars: number, modelLabel: string) => Promise<string | null>;
}): Promise<AdaptPromptResult> {
  const cap = getVideoModelCapability(input.renderMode);
  const maxTotalChars = input.maxTotalChars ?? cap.maxTotalPromptChars;
  const maxAuthorChars = Math.max(1, maxTotalChars - VIDEO_ELEMENT_RULE.length - 1);

  const cleaned = stripImageGenOnlyDirectives(input.prompt);
  const strippedImageDirectives = cleaned.length < input.prompt.trim().length;

  if (withVideoElementRule(cleaned).length <= maxTotalChars) {
    return {
      prompt: cleaned,
      strippedImageDirectives,
      condensedByAi: false,
      trimmedAtBoundary: false,
    };
  }

  let candidate = cleaned;
  let condensedByAi = false;

  const canRunAi =
    input.allowAiCondense !== false &&
    (Boolean(input.condenseFn) || (Boolean(ENV.api302Key) && process.env.VITEST !== "true"));

  if (canRunAi) {
    try {
      const condensed = input.condenseFn
        ? await input.condenseFn(cleaned, maxAuthorChars, cap.label)
        : await condenseWithLlm(cleaned, maxAuthorChars, cap.label);
      const safeCondensed = stripImageGenOnlyDirectives(condensed ?? "").trim();
      if (safeCondensed && safeCondensed.length < candidate.length) {
        candidate = safeCondensed;
        condensedByAi = true;
      }
    } catch (error) {
      console.warn(
        "[videoPromptCondense] AI semantic condensation failed; falling back to boundary trim:",
        error instanceof Error ? error.message : error
      );
    }
  }

  let trimmedAtBoundary = false;
  if (withVideoElementRule(candidate).length > maxTotalChars) {
    const overBy = withVideoElementRule(candidate).length - maxTotalChars;
    const budget = Math.max(1, candidate.length - overBy);
    candidate = trimPromptAtSentenceBoundary(candidate, budget);
    if (withVideoElementRule(candidate).length > maxTotalChars) {
      candidate = trimPromptAtSentenceBoundary(candidate, maxAuthorChars);
    }
    trimmedAtBoundary = true;
  }

  return {
    prompt: candidate,
    strippedImageDirectives,
    condensedByAi,
    trimmedAtBoundary,
  };
}

async function condenseWithLlm(
  prompt: string,
  maxChars: number,
  modelLabel: string
): Promise<string | null> {
  const baseUrl = normalize302BaseUrl(ENV.api302BaseUrl);
  const messages: Message[] = [
    {
      role: "system",
      content: `你是视频生成提示词精炼助手。目标模型是「${modelLabel}」，要求正文严格不超过 ${maxChars} 个字符。
请将输入提示词压缩为紧凑、可直接用于图生视频/首尾帧生成的描述，必须优先保留：
1. 物体/人物动作与朝向（禁止背对目标做定向动作）；
2. 相机位置、焦段与运动轨迹（明确区分物体运动与相机运动）；
3. 情绪节奏、光线与画风连续性；
删除重复说明、生图专用覆写词、冗余标签与机器噪声。不要输出任何解释或 markdown，只输出精炼后的提示词正文。`,
    },
    {
      role: "user",
      content: prompt,
    },
  ];
  const outcome = await runInference({
    useCase: "text",
    messages,
    candidates: {
      fallback302Model: "gpt-4o-mini",
      fallback302ApiKey: ENV.api302Key,
      fallback302BaseUrl: baseUrl,
    },
    ...(ENV.api302Key
      ? {
          explicitCandidates: [
            {
              id: "302",
              label: "302",
              baseUrl,
              chatCompletionsUrl: `${baseUrl}/v1/chat/completions`,
              apiKey: ENV.api302Key,
              model: "gpt-4o-mini",
            },
          ],
        }
      : {}),
    maxTokens: 700,
    replaySafe: true,
    retryRejected: true,
    deadlineMs: 12_000,
  });
  const content = outcome.result.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim() || null;
  if (Array.isArray(content)) {
    const joined = content
      .map(p => (typeof p === "string" ? p : "text" in p ? p.text : ""))
      .join("")
      .trim();
    return joined || null;
  }
  return null;
}
