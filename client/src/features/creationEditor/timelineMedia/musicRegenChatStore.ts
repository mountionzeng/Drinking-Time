import { formatComputeQuote } from "@shared/computeMoney";

export type PendingMusicRegenQuote = {
  storyId: number;
  quoteToken: string;
  operationId: string;
  provider: string;
  model: string;
  estimatedCny: number;
  expiresAt: number;
  scope: "story" | "shot";
  shotNo?: number;
  intent: string;
  prompt: string;
};

export type PendingNarrationRegenQuote = {
  storyId: number;
  subtitleCueId: string;
  quoteToken: string;
  operationId: string;
  provider: string;
  voice: string;
  estimatedCny: number;
  expiresAt: number;
  text: string;
  mode?: "single-cue" | "whole-film";
  lineCount?: number;
  charCount?: number;
};

const pendingMusicQuotes = new Map<number, PendingMusicRegenQuote>();
const pendingNarrationQuotes = new Map<number, PendingNarrationRegenQuote>();

export function getPendingMusicRegenQuote(
  storyId: number
): PendingMusicRegenQuote | null {
  const quote = pendingMusicQuotes.get(storyId);
  if (!quote) return null;
  if (quote.expiresAt <= Date.now()) {
    pendingMusicQuotes.delete(storyId);
    return null;
  }
  return quote;
}

export function setPendingMusicRegenQuote(quote: PendingMusicRegenQuote) {
  pendingMusicQuotes.set(quote.storyId, quote);
}

export function clearPendingMusicRegenQuote(storyId: number) {
  pendingMusicQuotes.delete(storyId);
}

export function getPendingNarrationRegenQuote(
  storyId: number
): PendingNarrationRegenQuote | null {
  const quote = pendingNarrationQuotes.get(storyId);
  if (!quote) return null;
  if (quote.expiresAt <= Date.now()) {
    pendingNarrationQuotes.delete(storyId);
    return null;
  }
  return quote;
}

export function setPendingNarrationRegenQuote(
  quote: PendingNarrationRegenQuote
) {
  pendingNarrationQuotes.set(quote.storyId, quote);
}

export function clearPendingNarrationRegenQuote(storyId: number) {
  pendingNarrationQuotes.delete(storyId);
}

export function isMusicRegenConfirm(text: string): boolean {
  return /^(?:确认|确定)(?:生成|换|更换|提交)?(?:背景)?(?:音乐|配乐)[。！!]?$/u.test(
    text.trim()
  );
}

export function isNarrationRegenConfirm(text: string): boolean {
  return /^(?:确认|确定)(?:生成|重录|重配|重新生成|提交)?(?:全片|整片|连贯)?(?:旁白|配音|有声书)(?:和字幕)?[。！!]?$/u.test(
    text.trim()
  );
}

export function isMusicRegenCancel(text: string): boolean {
  return /^(?:取消|先不(?:生成|换)|取消(?:生成)?(?:音乐|配乐|旁白))[。！!]?$/u.test(
    text.trim()
  );
}

export type SceneAudioQuoteLike = {
  quoteToken: string;
  kind: string;
  provider: string;
  model: string;
  currency: string;
  estimatedCny: number;
  expiresAt: number;
  prompt: string;
  context: {
    shotNo?: number;
    endShotNo?: number;
    startFrame?: number;
    durationFrames?: number;
    dialogue?: string;
    previousShotMusic?: string;
    nextShotMusic?: string;
    filmPosition?: string;
    emotionSummary?: string;
    sceneSummary?: string;
    soundSummary?: string;
  };
};

export type SceneAudioGenerateResultLike =
  | {
      status: "ready";
      assetId: number;
      replayed?: boolean;
      timeline?: { status: string; timelineVersion?: number; changed?: boolean } | null;
    }
  | { status: string; message?: string };

export async function handleMusicRegenChat(params: {
  storyId: number;
  instruction: string;
  scope: "story" | "shot";
  shotNo?: number;
  targetFrame: number;
  musicClipsCount: number;
  musicCoverageSummary?: string;
  confirm?: boolean;
  editorSessionEpoch?: string;
  quoteSceneAudio: (input: {
    storyId: number;
    kind: "music";
    scope: "story" | "shot";
    targetFrame: number;
    intent: string;
  }) => Promise<SceneAudioQuoteLike>;
  generateSceneAudio: (input: {
    storyId: number;
    operation: { editorSessionEpoch: string; operationId: string };
    quoteToken: string;
  }) => Promise<SceneAudioGenerateResultLike>;
}): Promise<{ handled: true; reply: string; changed?: boolean }> {
  if (params.confirm || isMusicRegenConfirm(params.instruction)) {
    const pending = getPendingMusicRegenQuote(params.storyId);
    if (!pending) {
      return {
        handled: true,
        reply: "当前没有待确认的音乐生成报价。请先告诉我想要怎样的配乐层次，我会先给出方案和报价。",
      };
    }
    const result = await params.generateSceneAudio({
      storyId: params.storyId,
      operation: {
        editorSessionEpoch:
          params.editorSessionEpoch ?? `music-chat-${params.storyId}`,
        operationId: pending.operationId,
      },
      quoteToken: pending.quoteToken,
    });
    if (result.status === "ready" && "assetId" in result) {
      clearPendingMusicRegenQuote(params.storyId);
      return {
        handled: true,
        changed: true,
        reply: `已生成新配乐（素材 #${result.assetId}）并写入时间线音乐轨，旧版本可在声音版本菜单恢复或说「撤销」。`,
      };
    }
    return {
      handled: true,
      reply: `音乐生成未完成：${"message" in result && result.message ? result.message : "请稍后重试"}（原音轨未改动）。`,
    };
  }

  const quote = await params.quoteSceneAudio({
    storyId: params.storyId,
    kind: "music",
    scope: params.scope,
    targetFrame: params.targetFrame,
    intent: params.instruction,
  });
  const operationId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `music-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  setPendingMusicRegenQuote({
    storyId: params.storyId,
    quoteToken: quote.quoteToken,
    operationId,
    provider: quote.provider,
    model: quote.model,
    estimatedCny: quote.estimatedCny,
    expiresAt: quote.expiresAt,
    scope: params.scope,
    shotNo: params.shotNo,
    intent: params.instruction,
    prompt: quote.prompt,
  });

  const startSec = ((quote.context.startFrame ?? 0) / 30).toFixed(1);
  const endSec = (
    ((quote.context.startFrame ?? 0) + (quote.context.durationFrames ?? 0)) /
    30
  ).toFixed(1);
  const scopeLabel =
    params.scope === "shot" && params.shotNo != null
      ? `第 ${String(params.shotNo).padStart(2, "0")} 镜`
      : `全片（${startSec}–${endSec}s）`;
  const diagnosis =
    params.musicClipsCount > 0
      ? `当前音乐轨有 ${params.musicClipsCount} 段独立素材${params.musicCoverageSummary ? `（${params.musicCoverageSummary}）` : ""}，逐镜拼接易显单调。`
      : "当前音乐轨暂无背景配乐。";
  const basisLines = [
    quote.context.filmPosition ? `全片位置：${quote.context.filmPosition}` : "",
    quote.context.dialogue ? `台词/旁白参考：${quote.context.dialogue.slice(0, 60)}` : "",
    quote.context.previousShotMusic ? `前段衔接：${quote.context.previousShotMusic}` : "",
    quote.context.nextShotMusic ? `后段衔接：${quote.context.nextShotMusic}` : "",
    !quote.context.filmPosition && quote.context.emotionSummary
      ? `情绪基调：${quote.context.emotionSummary.slice(0, 60)}`
      : "",
    !quote.context.dialogue && quote.context.sceneSummary
      ? `场景摘要：${quote.context.sceneSummary.slice(0, 60)}`
      : "",
    !quote.context.previousShotMusic && quote.context.soundSummary
      ? `声音方向：${quote.context.soundSummary.slice(0, 60)}`
      : "",
  ].filter(Boolean);

  const reply = [
    `已识别背景音乐重做方案（${scopeLabel}）：`,
    `- 现状诊断：${diagnosis}`,
    `- 层次方案：按「开场铺陈（低频弦乐/留白）→ 中段叙事递进（加入钢琴/木管呼应旁白）→ 解放/高潮情绪抬升 → 尾声克制收束」重做一版更有层次的配乐，避让旁白人声频段。`,
    ...(basisLines.length ? [`- 渲染依据：${basisLines.join("；")}`] : []),
    `- 供应商与报价：${quote.provider} / ${quote.model}，预计 ${formatComputeQuote(quote.estimatedCny)}（约 ¥${quote.estimatedCny.toFixed(2)}）。`,
    `- 费用确认：本步仅报价，尚未调用付费供应商、未扣费、未改动原音轨。确认这一单请回复「确认生成音乐」，放弃请回复「取消」。`,
  ].join("\n");

  return { handled: true, reply };
}

export async function handleWholeFilmNarrationChat(params: {
  storyId: number;
  voiceGender?: "male" | "female";
  quoteWholeFilmNarration: (input: {
    storyId: number;
    voiceGender?: "male" | "female";
  }) => Promise<{
    quoteToken: string;
    provider: string;
    voice: string;
    charCount: number;
    lineCount: number;
    shotCount: number;
    estimatedCny: number;
    expiresAt: number;
  }>;
}): Promise<{ handled: true; reply: string }> {
  const quote = await params.quoteWholeFilmNarration({
    storyId: params.storyId,
    voiceGender: params.voiceGender,
  });
  const operationId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `wf-narr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  setPendingNarrationRegenQuote({
    storyId: params.storyId,
    subtitleCueId: "whole-film",
    quoteToken: quote.quoteToken,
    operationId,
    provider: quote.provider,
    voice: quote.voice,
    estimatedCny: quote.estimatedCny,
    expiresAt: quote.expiresAt,
    text: `全片 ${quote.lineCount} 句（${quote.charCount} 字）`,
    mode: "whole-film",
    lineCount: quote.lineCount,
    charCount: quote.charCount,
  });
  const voiceLabel =
    params.voiceGender === "female"
      ? "女声（seed-tts-2.0）"
      : params.voiceGender === "male"
        ? "男声（seed-tts-2.0）"
        : `${quote.provider} / ${quote.voice}`;
  const reply = [
    `已准备好全片连贯旁白与字幕重录方案：`,
    `- 范围：${quote.shotCount} 镜 / ${quote.lineCount} 句 / 共 ${quote.charCount} 字`,
    `- 处理方式：单次连续合成（消除逐镜音色与频率跳变）→ 本地 FFmpeg -16 LUFS 母带响度 → Whisper 字幕逐句对齐 → 跨切点气口挂轨（旧素材保留在素材库，支持一键撤销）`,
    `- 音色与报价：${voiceLabel}，预计 ${formatComputeQuote(quote.estimatedCny)}（约 ¥${quote.estimatedCny.toFixed(2)}）`,
    `- 费用确认：本步仅报价，尚未调用付费供应商、未扣费。确认这一单请回复「确认生成旁白」，放弃请回复「取消」。`,
  ].join("\n");
  return { handled: true, reply };
}
