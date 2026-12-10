import { ENV } from "../_core/env";
import { InferenceError, runInference, type InferenceRequest } from "../_core/inferenceOrchestrator";
import { resolveComputeCandidates } from "../_core/textComputeProvider";
import { freezeInferenceQuote } from "../_core/inferenceBilling";
import type { Message } from "../_core/llm";

/** Short art-brief translation uses the existing image-prompt model, not the
 * general conversation model. Keep the shared admission and billing boundary. */
export async function invokeImagePromptCompiler(messages: Message[], approval?: { key: string; maxCostMinor: number }) {
  const model = ENV.imagePrompt302Model.trim();
  if (!model) throw new Error("图片提示词模型未配置");
  const configuredTimeout = Number(ENV.imagePrompt302TimeoutMs);
  const deadlineMs =
    Number.isFinite(configuredTimeout) && configuredTimeout > 0
      ? Math.floor(configuredTimeout)
      : 30_000;
  const billingReceipt: { operationId?: string; chargeMinor?: number } = {};
  const request: InferenceRequest = {
    billingReceipt,
    useCase: "text",
    messages,
    candidates: {
      preferredNextModel: model,
      fallback302Model: model,
      fallback302ApiKey: ENV.api302Key,
      fallback302BaseUrl: ENV.api302BaseUrl,
    },
    maxTokens: 800,
    deadlineMs,
    // A text timeout can still have incurred a charge. Never silently replay.
    replaySafe: false,
    // A rejected 429 can use the existing fallback; uncertain submissions cannot.
    retryRejected: true,
  };
  if (approval) {
    const candidates = resolveComputeCandidates("text", request.candidates);
    // The configured visual-language model also accepts manuscript-only prompts.
    candidates.push(...resolveComputeCandidates("vision", {fallback302Model: ""}).filter(c => c.id === "openai-next"));
    const fallbackModel = process.env.SHOT_TEXT_302_MODEL?.trim();
    if (fallbackModel) candidates.push(...resolveComputeCandidates("text", {fallback302Model:fallbackModel}).filter(c=>c.id==="302"));
    request.explicitCandidates = candidates.filter((candidate, i) => {
      const quote = freezeInferenceQuote(request, [candidate]);
      return candidates.findIndex(c=>c.id===candidate.id && c.model===candidate.model)===i && quote && quote.maxCostMinor <= approval.maxCostMinor;
    });
    if (!request.explicitCandidates.length) throw new Error("画面提炼暂时没有符合本轮报价的文字模型，本轮未提交出图");
    request.approvedQuote = approval;
    request.maxAttempts = 2;
  }
  const outcome = await runInference(request);
  const choice = outcome.result.choices[0];
  const content = choice?.message.content;
  const text = (
    typeof content === "string"
      ? content
      : (content
          ?.map(part => (part.type === "text" ? part.text : ""))
          .join("\n") ?? "")
  ).trim();
  if (!text || choice?.finish_reason === "length") {
    throw new Error("配图提示词未完整生成，本次未提交图片生成");
  }
  return {
    text,
    modelLabel: outcome.result.model || outcome.model,
    billing:
      billingReceipt.operationId && (billingReceipt.chargeMinor ?? 0) > 0
        ? { operationId: billingReceipt.operationId, chargeMinor: billingReceipt.chargeMinor! }
        : null,
  };
}

export function imagePromptPreparationError(error: unknown): string {
  if (error instanceof InferenceError && error.category === "rate_limit") {
    return "配图文字服务当前繁忙，尚未提交出图，请稍后重试。";
  }
  const timeout =
    (error instanceof InferenceError && error.category === "timeout") ||
    (error instanceof Error && error.name === "TimeoutError");
  return timeout
    ? "配图文字准备超时，尚未提交出图，请稍后重试。"
    : "配图准备失败，尚未提交出图，请重试。";
}
