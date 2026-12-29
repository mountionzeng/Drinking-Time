import { ComputeAccessError } from "../services/computeRequestAccess";
import { creativeChatDirection } from "../../shared/creativeConversation";
import { initialVisualIntentReply, visualIntentChoiceReply, visualIntentChatDirection } from "../services/visualWorkIntent";
import { CREATIVE_EXPLORATION_RULE, leaveRepeatedQuestionUnasked } from "../../shared/creativeExploration";
import { type Message } from "../_core/llm";
import { storyMemoryReferenceRule } from "../../shared/storyMemoryDocument";
import { INHERITED_STORY_REFERENCE_RULE } from "../../shared/storyContextShare";
import { parseJsonLoose } from "../_core/llmJson";
import { hasStoryAgentCompute, invokeAgent } from "../_core/agentChannel";
import { getRecentAnnotations } from "../services/editContext";
import {
  formatRecurringEditSignalBlock,
  getRecurringEditSignalsForProject,
} from "../services/recurringEditSignal";
import { createImageSignal } from "../db";
import {
  asCleanString,
  asCleanStringArray,
  asEmotionOptions,
  asIntensity,
} from "./storyAgent.parsing";
import {
  buildAgentSystemPrompt,
  formatEditContextBlock,
  buildCardExtractionPrompt,
  buildShotDimensionDigest,
} from "./storyAgent.prompts";
import type {
  ChatTurn,
  HumanityRead,
  HumanityTrait,
  SimilarStoryCardPayload,
  ShotDraft,
  StoryAgentChatResult,
  StoryCardContextPayload,
  StoryCardPayload,
  StoryChatIntentPayload,
  ToolCall,
} from "./storyAgent.types";
import { canonicalDimension } from "@shared/promptDimensions";
import { UTTERANCE_ELIGIBLE_DIMENSIONS } from "@shared/promptRevisionAttribution";
import {
  fallbackStoryTitleFromText,
  normalizeSuggestedStoryTitle,
} from "@shared/storyTitle";
import {
  type TextTitleKind,
  validateGeneratedTitle,
} from "@shared/textTitle";

const HUMANITY_TRAITS: HumanityTrait[] = [
  "defensive",
  "performing",
  "numb",
  "romantic",
  "reflecting",
  "nostalgic",
  "conflicted",
];

// 第一步「回话」拿到的是纯文本。但模型偶尔仍会习惯性地包一层 JSON 或 ``` 代码块 ```，
// 这里做一次温柔的解包：是代码块就剥围栏；像 { "reply": "..." } 就取出 reply；否则原样用。
// 目的：让用户看到的永远是干净的一段话，而不是一串 JSON。
function extractReplyText(raw: string): string {
  let text = (raw ?? "").trim();
  if (!text) return "";
  // 剥掉 markdown 代码块围栏（```json ... ``` 或 ``` ... ```）
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) text = fence[1].trim();
  // 如果整段就是一个带 reply 字段的 JSON 对象，把 reply 取出来
  if (text.startsWith("{") && text.includes('"reply"')) {
    try {
      const obj = JSON.parse(text) as { reply?: unknown };
      if (typeof obj.reply === "string" && obj.reply.trim()) {
        return obj.reply.trim();
      }
    } catch {
      // 不是合法 JSON，按原文用就好
    }
  }
  return text;
}

function validateExtractedTitle(params: {
  kind: Extract<TextTitleKind, "story" | "card">;
  value: unknown;
  anchor: unknown;
  sourceTexts: readonly string[];
}): string | undefined {
  const validation = validateGeneratedTitle({
    ...params,
    requireAnchor: true,
  });
  if (validation.hardFailures.length > 0) return undefined;
  if (params.kind === "story") {
    return normalizeSuggestedStoryTitle(validation.normalizedTitle) ?? undefined;
  }
  return validation.normalizedTitle || undefined;
}

function extractSuggestedTitle(raw: string, sourceText: string): string | undefined {
  try {
    const parsed = parseJsonLoose<{
      suggestedTitle?: unknown;
      suggestedTitleAnchor?: unknown;
    }>(raw);
    return validateExtractedTitle({
      kind: "story",
      value: parsed.suggestedTitle,
      anchor: parsed.suggestedTitleAnchor,
      sourceTexts: [sourceText],
    });
  } catch {
    return fallbackStoryTitleFromText(sourceText) ?? undefined;
  }
}

/**
 * 轻量级视觉修正检测：判断用户消息是否包含对画面/风格/视觉的修正指令。
 * 返回修正摘要或 null（非视觉修正）。
 * 单独一次 LLM 调用，prompt 极短，延迟低。
 */
async function detectVisualCorrection(
  message: string,
  history: Array<{ role: string; content: string }>
): Promise<string | null> {
  try {
    const recentContext = history
      .slice(-4)
      .map(t => `${t.role === "user" ? "用户" : "聊聊"}：${t.content}`)
      .join("\n");

    const { text } = await invokeAgent(
      [
        {
          role: "system",
          content:
            "你是视觉修正检测器。判断用户最新消息是否包含对画面、风格、色调、构图、人物外貌、氛围等视觉元素的修正或明确要求。" +
            "注意：内容创意指令（如「我要一个雨天场景」）不算视觉修正；只有对已有或将有画面的修改指令才算（如「不要太亮」「人物太瘦了」「换冷色调」）。" +
            '返回 JSON：{"correction":"修正摘要"} 或 {"correction":null}。仅返回 JSON。',
        },
        ...(recentContext
          ? [{ role: "user" as const, content: `近期对话：\n${recentContext}` }]
          : []),
        { role: "user" as const, content: `用户最新消息：${message}` },
      ],
      128
    );

    const parsed = parseJsonLoose<{ correction?: string | null }>(text);
    return typeof parsed.correction === "string" && parsed.correction.trim()
      ? parsed.correction.trim()
      : null;
  } catch {
    // 检测失败不影响对话，静默跳过
    return null;
  }
}

export function historyBeforeCurrentMessage(
  history: readonly ChatTurn[] | undefined,
  currentMessage: string
): ChatTurn[] {
  const current = currentMessage.trim();
  const cleaned = (history ?? [])
    .filter(turn => turn.content?.trim())
    .map(turn => ({ role: turn.role, content: turn.content.trim() }));
  while (
    current &&
    cleaned[cleaned.length - 1]?.role === "user" &&
    cleaned[cleaned.length - 1]?.content === current
  ) {
    cleaned.pop();
  }
  return cleaned;
}

export function isReadOnlyStoryChatRequest(message: string): boolean {
  const normalized = message.replace(/\s+/g, "");
  if (!normalized) return false;
  return [
    /(?:先|暂时)?(?:不要|别)(?:直接|自动|先)?(?:修改|改动|执行|生成|覆盖|保存|入册|出卡|落库|操作)/,
    /(?:只|仅)(?:需要|要|想)?(?:告诉我|回答|分析|判断|解释|给建议|提建议|看看)/,
  ].some(pattern => pattern.test(normalized));
}

const WEB_NEXT_STEP = "用户明确要做作品或操作时，根据这次实际进展给出一个可以马上做的具体下一步。一句就够。已有确认、预览或重试入口时指向该操作；缺少决定时只问一个具体问题。只描述当前已知可用的操作。用户明确收尾时尊重他的决定。";

export async function replyFromStoryAgent(params: {
  expressionLearning?: { prompt: string; data: string; receive: (value: unknown) => Promise<void> };
  streamExtraction?: boolean;
  message: string;
  history?: ChatTurn[];
  existingCardCount?: number;
  summary?: string;
  guideNextStep?: boolean;
  referenceContext?: string;
  storyMemory?: string;
  currentShots?: ShotDraft[];
  similarCards?: SimilarStoryCardPayload[];
  storyCards?: StoryCardContextPayload[];
  projectId?: number;
  userId?: number;
  enableImageGen?: boolean; // 手机端出图开关
  inlineImageContent?: import("../_core/llm").MessageContent[];
  photoUrl?: string; // 用户上传的照片 URL，传给 LLM 做多模态理解
  confirmedIntent?: StoryChatIntentPayload;
  interactionMode?: "story" | "publishing";
  allowStoryTitleSuggestion?: boolean;
}): Promise<StoryAgentChatResult & { whenExtracted?: Promise<StoryAgentChatResult> }> {
  const existingCardCount = params.existingCardCount ?? 0;
  const summary = params.summary?.trim() || "";
  const referenceMessages: Message[] = params.referenceContext ? [
    { role: "system", content: INHERITED_STORY_REFERENCE_RULE },
    { role: "user", content: params.referenceContext },
  ] : [];
  if (params.storyMemory) referenceMessages.push(
    { role: "system", content: storyMemoryReferenceRule },
    { role: "user", content: params.storyMemory },
  );
  const currentShots = Array.isArray(params.currentShots)
    ? params.currentShots
    : [];
  const similarCards = Array.isArray(params.similarCards)
    ? params.similarCards.slice(0, 3)
    : [];
  const readOnlyRequest = Boolean(params.inlineImageContent) || isReadOnlyStoryChatRequest(params.message);
  const userTurnNumber =
    historyBeforeCurrentMessage(params.history, params.message).filter(
      turn => turn.role === "user"
    ).length + 1;
  const allowStoryTitleSuggestion =
    params.allowStoryTitleSuggestion ?? userTurnNumber === 1;

  const cleanedHistory = historyBeforeCurrentMessage(params.history, params.message);
  if (!params.photoUrl && !params.inlineImageContent) {
    const emptyBrief = !cleanedHistory.length && !summary && !params.confirmedIntent && !params.storyMemory && !params.referenceContext &&
      !params.storyCards?.length && !existingCardCount && !similarCards.length && !currentShots.length && params.interactionMode !== "publishing";
    const reply = visualIntentChoiceReply(params.message, cleanedHistory) ?? (emptyBrief && initialVisualIntentReply(params.message));
    if (reply) return { configured: true, modelLabel: "作品用途", reply, card: null, read: null, toolCalls: [], suggestImage: false };
  }
  if (!hasStoryAgentCompute()) {
    return {
      configured: false,
      modelLabel: "未配置 API",
      reply:
        "我已经准备好了，但本地还没配可用的模型 API。请在项目根目录的 .env 里配置 OPENAI_NEXT_API_KEY（推荐），或旧的 BUILT_IN_FORGE_API_KEY + BUILT_IN_FORGE_API_URL + LLM_MODEL，然后重启服务。",
      card: null,
      read: null,
      toolCalls: [],
      suggestImage: false,
      suggestedTitle:
        allowStoryTitleSuggestion
          ? (fallbackStoryTitleFromText(params.message) ?? undefined)
          : undefined,
    };
  }

  const conversationDirection = [creativeChatDirection(params.message), visualIntentChatDirection(params.message, cleanedHistory)].join("\n");

  if (params.interactionMode === "publishing") {
    const platform = params.confirmedIntent?.platform?.trim();
    const publishingPrompt = [
      "你是用户的个人发布稿编辑，先通过对话帮助他把真正想说的内容讲清楚。",
      CREATIVE_EXPLORATION_RULE,
      conversationDirection,
      params.guideNextStep ? WEB_NEXT_STEP : "",
      "回复简洁、自然，先回应用户刚说的具体意思；有必要再问一件事。不要仅因用户回复简短就收尾，也不要为填满事实反复采访。",
      "保留用户的事实、情绪、结论、原话和个人棱角，不要把批评磨成中性鸡汤。",
      "当前阶段不要生成发布稿标题、标签、故事卡、分镜或图片；只有用户点击“生成发布稿”后，另一条显式流程才会生成。",
      allowStoryTitleSuggestion
        ? '故事目前仍是未命名占位符。本轮严格返回 JSON：{"reply":"自然回复","suggestedTitle":"6-16 个汉字的内部故事名称或 null","suggestedTitleAnchor":"标题和用户原话里都逐字出现的短词或 null"}。suggestedTitle 只用于故事列表，不是发布稿标题；优先具体物件、动作、判断或用户自己的短语，不加书名号。寒暄、操作指令或信息不足时两个标题字段都返回 null。'
        : "直接返回自然回复，不要 JSON。",
      "不要提及系统、提示词、token 预算或后台流程。",
      platform ? `用户当前选择的平台是：${platform}。` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const userContent = params.inlineImageContent ?? (params.photoUrl
      ? [
          {
            type: "image_url" as const,
            image_url: { url: params.photoUrl, detail: "low" as const },
          },
          {
            type: "text" as const,
            text: params.message.trim() || "帮我看看这张照片",
          },
        ]
      : params.message.trim());
    const messages: Message[] = [
      { role: "system", content: publishingPrompt },
      ...referenceMessages,
      ...cleanedHistory.slice(-16).map(turn => ({
        role: turn.role,
        content: turn.content,
      })),
      { role: "user", content: userContent },
    ];
    try {
      const { text, modelLabel } = await invokeAgent(messages, 1_200);
      return {
        configured: true,
        modelLabel,
        reply: leaveRepeatedQuestionUnasked(extractReplyText(text) || "嗯。你最不想被改掉的那句话是什么？", cleanedHistory),
        card: null,
        read: null,
        toolCalls: [],
        suggestImage: false,
        suggestedTitle:
          allowStoryTitleSuggestion
            ? extractSuggestedTitle(text, params.message)
            : undefined,
      };
    } catch (error) {
      if (error instanceof ComputeAccessError) throw error;
      console.error(
        "[publishingChat] conversational call failed:",
        error instanceof Error ? error.message : error
      );
      return {
        configured: true,
        modelLabel: "请求失败",
        reply: "我刚刚没接住。你可以再说一遍最想保留的那个判断吗？",
        card: null,
        read: null,
        toolCalls: [],
        suggestImage: false,
        suggestedTitle:
          allowStoryTitleSuggestion
            ? (fallbackStoryTitleFromText(params.message) ?? undefined)
            : undefined,
      };
    }
  }

  const turns: Message[] = cleanedHistory
    .slice(-16)
    .map(t => ({ role: t.role, content: t.content.trim() }));

  // 拉取最近编辑标注 + 重复修正信号，分别降级：其中一路失败不能抹掉另一路已拿到的上下文。
  let editContextBlock: string | undefined;
  if (params.projectId != null) {
    const blocks: string[] = [];
    try {
      const annotations = await getRecentAnnotations(params.projectId, 5);
      const annotationBlock = formatEditContextBlock(annotations);
      if (annotationBlock) blocks.push(annotationBlock);
    } catch (err) {
      console.error("[storyAgent] Failed to fetch edit annotations:", err);
    }

    try {
      const recurringSignals = await getRecurringEditSignalsForProject(
        params.projectId,
      );
      const recurringBlock = formatRecurringEditSignalBlock(recurringSignals);
      if (recurringBlock) blocks.push(recurringBlock);
    } catch (err) {
      console.error("[storyAgent] Failed to fetch recurring edit signals:", err);
    }

    editContextBlock = blocks.length > 0 ? blocks.join("\n\n") : undefined;
  }

  // 构建用户消息：如果有照片就用多模态格式（image_url + text）
  const userContent:
    | import("../_core/llm").MessageContent
    | import("../_core/llm").MessageContent[] = params.inlineImageContent ?? (params.photoUrl
    ? [
        {
          type: "image_url" as const,
          image_url: { url: params.photoUrl, detail: "low" as const },
        },
        {
          type: "text" as const,
          text: params.message.trim() || "帮我看看这张照片",
        },
      ]
    : params.message.trim());

  const messages: Message[] = [
    {
      role: "system",
      content: buildAgentSystemPrompt(
        existingCardCount,
        userTurnNumber,
        summary,
        currentShots,
        similarCards,
        editContextBlock,
        params.enableImageGen,
        Boolean(params.photoUrl || params.inlineImageContent), // 有照片 → 注入「先看图」指令
        params.confirmedIntent,
        params.storyCards
      ) + "\n" + conversationDirection + (params.guideNextStep ? "\n" + WEB_NEXT_STEP : ""),
    },
    ...referenceMessages,
    ...turns,
    { role: "user", content: userContent },
  ];

  // 给足 token 预算，从源头防截断。
  // gemini-2.5-flash 默认开启 thinking，经 OpenAI 兼容代理（302.ai）时这些推理 token 会算进
  // max_tokens；700 会被推理吃掉大半 → 回话写半句就断、抽取的 16 字段大卡 JSON 配不平括号 →
  // 解析失败、出不了卡。回话这步短，2048 足够（gemini-2.5-flash 输出上限 8192，余量充足）。
  const AGENT_MAX_TOKENS = 2048;
  // 抽取那一步要吐 16 字段大卡，且 gemini-2.5-flash 默认 thinking 会先吃掉一大块预算
  // （实测 2048 时模型已经在认真写卡，但写到 content 就被截断 → JSON 配不平 → 解析失败、丢卡）。
  // 给抽取单独更高的预算，让「推理 + 完整卡」都装得下；回话那步短，仍用 2048 即可。
  const EXTRACTION_MAX_TOKENS = 4096;

  // 阶段 C：镜头维度速览，喂给抽取器判断「这一轮是否给某个维度带来了新信息」。
  // 空故事（还没有镜头）时返回空串，buildCardExtractionPrompt 据此不生成
  // proposePromptRevision 的工具说明——没有镜头就没有可以提议修改的目标。
  const shotDimensionDigest = buildShotDimensionDigest(currentShots);
  const hasProposeTool = Boolean(shotDimensionDigest);

  const extractionMessages: Message[] = [
    {
      role: "system",
      content: buildCardExtractionPrompt(
        existingCardCount,
        userTurnNumber,
        params.enableImageGen,
        Boolean(params.photoUrl || params.inlineImageContent),
        params.confirmedIntent,
        shotDimensionDigest,
        allowStoryTitleSuggestion
      ),
    },
    ...(params.expressionLearning ? [
      { role: "system" as const, content: params.expressionLearning.prompt },
      { role: "user" as const, content: params.expressionLearning.data },
    ] : []),
    ...(params.referenceContext ? [{ role: "system" as const, content: INHERITED_STORY_REFERENCE_RULE }] : []),
    ...turns,
    { role: "user", content: userContent }, // 对方这一轮（带图时含图）
    {
      role: "user",
      content:
        "（以上是刚刚的对话。请只针对对方最后这一轮，按系统提示输出严格 JSON：{ read, card, suggestedTitle, suggestedTitleAnchor" +
        (params.enableImageGen || hasProposeTool ? ", toolCalls" : "") +
        (params.expressionLearning ? ", expressionFeedback" : "") +
        " }。）",
    },
  ];

  // 回话和后台抽取没有数据依赖：并行发起，避免一轮对话串行等两次模型。
  const replyPromise = invokeAgent(messages, AGENT_MAX_TOKENS);
  const extractionPromise = readOnlyRequest
    ? null
    : invokeAgent(extractionMessages, EXTRACTION_MAX_TOKENS)
        .then(result => ({ ok: true as const, result }))
        .catch((error: unknown) => ({ ok: false as const, error }));

  // ── B 改造 · 第一步：回话（robust，纯人话，不背 JSON）──
  let text: string;
  let modelLabel: string;
  try {
    ({ text, modelLabel } = await replyPromise);
  } catch (err) {
    // Admission failures are actionable; do not disguise them as a model/network hiccup.
    if (err instanceof ComputeAccessError) throw err;
    // 通道层已对临时性错误自动重试；走到这里说明仍然没接上。
    // 不向上抛错——否则前端只会弹一句吞掉真实原因的「Agent 暂时没接上」并断掉对话。
    // 改为优雅兜底：用聊聊的口吻说一句「刚刚没接住」，对话不中断；真实原因记进服务端日志供排查。
    console.error("[storyAgent] invokeAgent failed after retries:", err);
    return {
      configured: true,
      modelLabel: "请求失败",
      reply: "回复服务暂时未返回结果。原消息和引用已保留。",
      card: null,
      read: null,
      toolCalls: [],
      suggestImage: false,
      suggestedTitle:
        allowStoryTitleSuggestion
          ? (fallbackStoryTitleFromText(params.message) ?? undefined)
          : undefined,
    };
  }

  // 用户看到的「回话」：第一步已经拿到，温柔解包成干净的一段话（剥代码块 / 取 reply 字段）。
  const reply = leaveRepeatedQuestionUnasked(extractReplyText(text), cleanedHistory);

  const finishExtraction = async (): Promise<StoryAgentChatResult> => {
    // ── B 改造 · 第二步：后台抽取（非致命）──
    // 把同一段对话 + 聊聊刚说的回话，交给无人设的「后台分析器」抽出 read / card / toolCalls。
    // 任何失败（调用失败 / 不是合法 JSON）都【不致命】：card=null、read=null、toolCalls=[]，
    // 绝不回头影响上面已经拿到的 reply —— 这正是把「出卡」从「回话」里解耦出来的全部意义。
    let card: StoryCardPayload | null = null;
    let read: HumanityRead | null = null;
    let suggestedTitle: string | undefined;
    const toolCalls: ToolCall[] = [];
    if (extractionPromise)
      try {
        const extractionResult = await extractionPromise;
        if (!extractionResult.ok) throw extractionResult.error;
        const { text: extractionText } = extractionResult.result;
        const parsed = parseJsonLoose<{
          expressionFeedback?: unknown;
          card?: Record<string, unknown> | null;
          read?: { trait?: unknown; note?: unknown } | null;
          toolCalls?: Array<{
            name?: string;
            prompt?: string;
            shotNo?: number;
            dimension?: string;
            content?: string;
          }> | null;
          suggestedTitle?: unknown;
          suggestedTitleAnchor?: unknown;
        }>(extractionText);

        if (params.expressionLearning && parsed.expressionFeedback) {
          await params.expressionLearning.receive(parsed.expressionFeedback).catch(() => {
            console.warn("[storyAgent] 作品表达反馈未保存，保留原有设定");
          });
        }

        if (allowStoryTitleSuggestion) {
          suggestedTitle = validateExtractedTitle({
            kind: "story",
            value: parsed.suggestedTitle,
            anchor: parsed.suggestedTitleAnchor,
            sourceTexts: [params.message],
          });
        }

        // 校验 card 形状：只强制 content
        if (
          parsed.card &&
          typeof parsed.card.content === "string" &&
          (parsed.card.content as string).trim().length > 0
        ) {
          const rawTextRaw =
            typeof parsed.card.rawText === "string"
              ? (parsed.card.rawText as string)
              : params.message;
          card = {
            title: validateExtractedTitle({
              kind: "card",
              value: parsed.card.title,
              anchor: parsed.card.titleAnchor,
              sourceTexts: [params.message],
            }),
            content: (parsed.card.content as string).trim(),
            rawText: rawTextRaw.trim(),
            sourceQuote: asCleanString(parsed.card.sourceQuote),
            emotion: asCleanString(parsed.card.emotion),
            emotionOptions: asEmotionOptions(parsed.card.emotionOptions),
            emotionBlend: asCleanStringArray(parsed.card.emotionBlend),
            intensity: asIntensity(parsed.card.intensity),
            direction: asCleanString(parsed.card.direction),
            complexity: asCleanString(parsed.card.complexity),
            trigger: asCleanString(parsed.card.trigger),
            dramaticFunction: asCleanString(parsed.card.dramaticFunction),
            personalTrace: asCleanString(parsed.card.personalTrace),
            retrievalQuery: asCleanString(parsed.card.retrievalQuery),
            themeHints: asCleanStringArray(parsed.card.themeHints),
            outlierSignal: asCleanString(parsed.card.outlierSignal),
            softMembership: asCleanStringArray(parsed.card.softMembership),
          };
        }

        // 校验 read 形状：trait 必须是 7 个已知 key 之一
        if (parsed.read && typeof parsed.read === "object") {
          const traitRaw =
            typeof parsed.read.trait === "string"
              ? parsed.read.trait.trim().toLowerCase()
              : "";
          const noteRaw =
            typeof parsed.read.note === "string" ? parsed.read.note.trim() : "";
          if ((HUMANITY_TRAITS as string[]).includes(traitRaw)) {
            read = {
              trait: traitRaw as HumanityTrait,
              note: noteRaw.slice(0, 80), // 硬截断，避免模型话太多溢出
            };
          }
        }

        if (Array.isArray(parsed.toolCalls)) {
          // generateImage：仅在手机端出图模式下有意义
          if (params.enableImageGen) {
            for (const tc of parsed.toolCalls) {
              if (
                tc.name === "generateImage" &&
                typeof tc.prompt === "string" &&
                tc.prompt.trim()
              ) {
                toolCalls.push({
                  name: "generateImage",
                  prompt: tc.prompt.trim(),
                  shotNo: typeof tc.shotNo === "number" ? tc.shotNo : undefined,
                });
              }
            }
          }

          // proposePromptRevision（阶段 C）：模型只是提议，这里做三层防御——
          // shotNo 必须对应真实存在的镜头（防幻觉镜头号）、dimension 必须落在
          // UTTERANCE_ELIGIBLE_DIMENSIONS 白名单内（防止绕开白名单去提议运镜/负面
          // 提示词这类不该被聊天随口改的维度）、每轮最多 2 条（防止模型不听指挥、
          // 一轮吐一长串导致候选洪水——落成真正的候选修订这一步在客户端做，这里
          // 只是把「值得提议」的信号收窄到可信范围）。
          if (hasProposeTool) {
            const validShotNos = new Set(currentShots.map(shot => shot.shotNo));
            let proposed = 0;
            const MAX_PROPOSE_PER_TURN = 2;
            for (const tc of parsed.toolCalls) {
              if (proposed >= MAX_PROPOSE_PER_TURN) break;
              if (tc.name !== "proposePromptRevision") continue;
              if (typeof tc.shotNo !== "number" || !validShotNos.has(tc.shotNo))
                continue;
              const dimension =
                typeof tc.dimension === "string"
                  ? canonicalDimension(tc.dimension.trim())
                  : "";
              if (!UTTERANCE_ELIGIBLE_DIMENSIONS.includes(dimension)) continue;
              const content =
                typeof tc.content === "string"
                  ? tc.content.trim().slice(0, 300)
                  : "";
              if (!content) continue;
              toolCalls.push({
                name: "proposePromptRevision",
                shotNo: tc.shotNo,
                dimension,
                content,
              });
              proposed += 1;
            }
          }
        }
      } catch (err) {
        // 抽取这一步失败完全不影响对话：这一轮就当没出卡，reply 照常返回。
        console.warn(
          "[storyAgent] 后台抽取失败，本轮按无卡片降级（不影响回复）：",
          err instanceof Error ? err.message : err
        );
      }

    // 如果有 generateImage toolCall，说明聊聊建议出图
    const suggestImage = toolCalls.some(tc => tc.name === "generateImage");

    // 矫正循环：检测用户消息中的视觉修正，写入 image_signals 供出图网关消费
    if (!readOnlyRequest && params.userId != null && params.projectId != null) {
      detectVisualCorrection(params.message, cleanedHistory)
        .then(async correction => {
          if (!correction) return;
          // 从 currentShots 中找第一个镜头的 shotNo 作为关联
          const firstShotNo =
            currentShots[0]?.shotNo != null
              ? String(currentShots[0].shotNo)
              : undefined;
          await createImageSignal({
            userId: params.userId!,
            storyId: 0, // 聊天矫正不关联特定故事
            imageId: null,
            action: "chat_correction",
            metadata: {
              source: "chat",
              projectId: params.projectId,
              shotNo: firstShotNo ?? null,
              correction,
              userMessage: params.message,
            },
          });
        })
        .catch(() => {
          // 检测或写入失败不影响对话
        });
    }

    return {
      configured: true,
      modelLabel,
      reply: reply || "嗯。",
      card,
      read,
      toolCalls,
      suggestImage,
      suggestedTitle:
        allowStoryTitleSuggestion ? suggestedTitle : undefined,
    };
  };
  if (!params.streamExtraction || !extractionPromise) return finishExtraction();
  return {
    configured: true, modelLabel, reply: reply || "嗯。",
    card: null, read: null, toolCalls: [], suggestImage: false,
    whenExtracted: finishExtraction(),
  };
}

/**
 * 从最近对话现编一条英文出图 prompt —— 供手机端「画出来」按钮手动出图用。
 *
 * 背景：正常出图依赖聊聊主动在 toolCalls 里吐 generateImage（带英文 prompt）。
 * 手动「画出来」时没有这个 prompt，这里复用同一个 LLM 通道，把对话里最值得画的
 * 那个瞬间现编成一行英文 prompt。任何失败都返回空串（调用处据此报错降级，绝不抛）。
 */
export async function deriveMobileImagePrompt(params: {
  history?: ChatTurn[];
  cardHint?: string;
  storyTheme?: string;
  artStyle?: string;
}): Promise<string> {
  if (!hasStoryAgentCompute()) return "";
  const recent = (params.history ?? [])
    .filter(t => t.content?.trim())
    .slice(-12);
  if (recent.length === 0 && !params.cardHint?.trim()) return "";

  const contextLines: string[] = [
    "你是聊聊的「出图描述师」。从给你的这段对话里，挑出最值得定格成一帧画面的那个瞬间，",
    "把它写成 ONE 行英文出图 prompt，必须包含：场景、光线、氛围、人物动作或神态。",
    "风格偏电影感、温暖、写实的情绪影像。",
  ];
  if (params.storyTheme?.trim()) {
    contextLines.push(`故事主题：${params.storyTheme.trim()}`);
  }
  if (params.artStyle?.trim()) {
    contextLines.push(`美术风格：${params.artStyle.trim()}`);
  }
  contextLines.push(
    "只输出这一行英文 prompt 本身 —— 不要解释、不要引号、不要 JSON、不要中文。"
  );

  const sys = contextLines.join("\n");

  const turns: Message[] = recent.map(t => ({
    role: t.role,
    content: t.content.trim(),
  }));
  const tail = params.cardHint?.trim()
    ? `（请把以上对话画成一帧画面，重点抓住这一刻：${params.cardHint.trim()}。只回一行英文 prompt。）`
    : "（请把以上对话里最值得画的那个瞬间，写成一行英文出图 prompt。只回这一行英文。）";

  try {
    const { text } = await invokeAgent(
      [
        { role: "system", content: sys },
        ...turns,
        { role: "user", content: tail },
      ],
      400
    );
    let p = (text ?? "").trim();
    // 剥代码块围栏与首尾引号，只取第一行，避免模型多嘴
    const fence = p.match(/^```(?:\w+)?\s*([\s\S]*?)\s*```$/);
    if (fence) p = fence[1].trim();
    p = p.replace(/^["'「『\s]+|["'」』\s]+$/g, "").trim();
    p = p.split(/\r?\n/)[0].trim();
    return p.slice(0, 600);
  } catch (err) {
    console.warn(
      "[deriveMobileImagePrompt] 现编出图 prompt 失败：",
      err instanceof Error ? err.message : err
    );
    return "";
  }
}
