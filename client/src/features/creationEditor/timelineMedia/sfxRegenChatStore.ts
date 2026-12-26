import { formatComputeQuote, formatComputeUnits, fromYuan, toYuan } from "@shared/computeMoney";
import { normalizeAudioState } from "@shared/timelineAudioModel";
import { buildTimelineLayout, timelineRowVisualPriority } from "@shared/timelineLayout";
import { compareVisualPriority } from "@shared/timelineVisualPriority";
import type { StoryTimelineItem } from "@shared/storyMaterial";
import { extractShotSfxIntent } from "./videoAudioSeparationFeedback";
import type { SceneAudioGenerateResultLike, SceneAudioQuoteLike } from "./musicRegenChatStore";

export type PendingSfxGenItem = {
  shotNo: number;
  stableShotId: string;
  targetFrame: number;
  durationSec: number;
  intent: string;
  quoteToken: string;
  operationId: string;
  model: string;
  estimatedCny: number;
  expiresAt: number;
};

export type PendingSfxGenQuote = {
  storyId: number;
  items: PendingSfxGenItem[];
  totalCny: number;
  expiresAt: number;
};

const pendingSfxQuotes = new Map<number, PendingSfxGenQuote>();

export function getPendingSfxGenQuote(storyId: number): PendingSfxGenQuote | null {
  const quote = pendingSfxQuotes.get(storyId);
  if (!quote) return null;
  if (quote.expiresAt <= Date.now()) {
    pendingSfxQuotes.delete(storyId);
    return null;
  }
  return quote;
}

export function setPendingSfxGenQuote(quote: PendingSfxGenQuote): void {
  pendingSfxQuotes.set(quote.storyId, quote);
}

export function clearPendingSfxGenQuote(storyId: number): void {
  pendingSfxQuotes.delete(storyId);
}

export function isSfxGenConfirm(text: string): boolean {
  return /^(?:确认|确定)(?:方案\s*[12一二]|(?:生成|补|补齐|提交)?(?:全部|缺失)?(?:音效|声音)?)?[。！!]?$/u.test(
    text.trim()
  );
}

export function isSfxGenCancel(text: string): boolean {
  return /^(?:取消|先不(?:生成|补)|取消(?:生成|补)?(?:音效|声音))[。！!]?$/u.test(
    text.trim()
  );
}

type ShotLike = {
  stableShotId: string;
  shotNo: number;
  sound?: string | null;
  dialogue?: string | null;
  promptDraft?: string | null;
  videoPrompt?: string | null;
  scriptText?: string | null;
  hasCurrentVideo?: boolean;
};

function cleanShotText(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  return trimmed === "新增镜头" || trimmed === "补充镜头" ? "" : trimmed;
}

export async function handleSfxGenChat(params: {
  storyId: number;
  instruction: string;
  scope: "story" | "shot";
  shotNo?: number;
  missingOnly: boolean;
  timelineItems?: readonly StoryTimelineItem[];
  shots?: readonly ShotLike[];
  audioTracks?: unknown;
  confirm?: boolean;
  editorSessionEpoch?: string;
  quoteSceneAudio: (input: {
    storyId: number;
    kind: "sfx";
    scope: "shot";
    targetFrame: number;
    stableShotId?: string;
    intent: string;
  }) => Promise<SceneAudioQuoteLike>;
  generateSceneAudio: (input: {
    storyId: number;
    operation: { editorSessionEpoch: string; operationId: string };
    quoteToken: string;
  }) => Promise<SceneAudioGenerateResultLike>;
}): Promise<{ handled: true; reply: string; changed?: boolean }> {
  if (params.confirm || isSfxGenConfirm(params.instruction)) {
    const pending = getPendingSfxGenQuote(params.storyId);
    if (!pending || pending.items.length === 0) {
      return {
        handled: true,
        reply: "当前没有待确认的音效生成报价。可以说「补齐缺失音效」或「给第 1 镜生成音效」，我会先列出明细和费用。",
      };
    }
    const epoch = params.editorSessionEpoch ?? `sfx-chat-${params.storyId}`;
    const outcomes: string[] = [];
    const remaining: PendingSfxGenItem[] = [];
    let changed = false;
    for (const item of pending.items) {
      try {
        const res = await params.generateSceneAudio({
          storyId: params.storyId,
          operation: { editorSessionEpoch: epoch, operationId: item.operationId },
          quoteToken: item.quoteToken,
        });
        if (res.status === "ready" && "assetId" in res) {
          changed = true;
          outcomes.push(`第 ${String(item.shotNo).padStart(2, "0")} 镜音效已生成并放入「音效」轨（素材 #${res.assetId}）`);
        } else {
          remaining.push(item);
          const reason = "message" in res && res.message ? res.message : "请稍后重试";
          outcomes.push(`第 ${String(item.shotNo).padStart(2, "0")} 镜未完成：${reason}`);
        }
      } catch (err) {
        remaining.push(item);
        outcomes.push(
          `第 ${String(item.shotNo).padStart(2, "0")} 镜失败：${err instanceof Error ? err.message : "请稍后重试"}`
        );
      }
    }
    const allOk = remaining.length === 0;
    if (allOk) {
      clearPendingSfxGenQuote(params.storyId);
    } else {
      const remMinor = remaining.reduce((sum, i) => sum + fromYuan(i.estimatedCny), 0);
      setPendingSfxGenQuote({
        storyId: params.storyId,
        items: remaining,
        totalCny: toYuan(remMinor),
        expiresAt: Math.min(...remaining.map(i => i.expiresAt)),
      });
    }
    return {
      handled: true,
      changed,
      reply: [
        ...outcomes,
        allOk ? "可以在时间线「音效」轨试听、移动或裁剪。" : "已成功项已从待办移除，未完成项已保留；若提示报价过期，请重新说「把缺的音效补出来」。",
      ].join("\n"),
    };
  }

  const items = (params.timelineItems ?? []).filter(i => i.included !== false);
  const layout = buildTimelineLayout(items);
  if (layout.length === 0) {
    return {
      handled: true,
      reply: "当前时间线还没有镜头，请先放入镜头再生成音效。",
    };
  }
  const shotsById = new Map((params.shots ?? []).map(s => [s.stableShotId, s]));
  const sfxClips =
    normalizeAudioState(params.audioTracks).tracks.find(t => t.kind === "sfx")
      ?.clips ?? [];

  const hasSfxCoverage = (startFrame: number, endFrame: number) =>
    sfxClips.some(clip => {
      const ov =
        Math.min(clip.timelineStartFrame + clip.durationFrames, endFrame) -
        Math.max(clip.timelineStartFrame, startFrame);
      return ov >= 15;
    });

  const rawCandidates = layout.filter(row => {
    const shot = shotsById.get(row.item.stableShotId);
    const shotNo = shot?.shotNo ?? row.item.position + 1;
    if (params.shotNo != null) return shotNo === params.shotNo;
    if (params.missingOnly && hasSfxCoverage(row.startFrame, row.endFrame)) {
      return false;
    }
    if (params.scope === "story") {
      if (extractShotSfxIntent(shot?.sound)) return true;
      const hasVideo = Boolean(
        row.item.primaryVideoEdit ||
          (row.item.visualClips?.length ?? 0) > 0 ||
          shot?.hasCurrentVideo
      );
      const hasContextText = Boolean(
        cleanShotText(shot?.dialogue) ||
          cleanShotText(shot?.promptDraft) ||
          cleanShotText(shot?.videoPrompt) ||
          cleanShotText(shot?.scriptText)
      );
      return row.durationFrames >= 90 && (hasVideo || hasContextText);
    }
    return true;
  });

  // Deduplicate heavily overlapping visual rows (overlap >= 70% of shorter row):
  // higher visual layer / stackOrder (e.g. visible V2 over buried V1) always wins.
  // Only fall back to explicit SFX text / duration within the same visual priority.
  const candidates = params.shotNo != null
    ? rawCandidates
    : rawCandidates.filter((row, idx) => {
        const rowSfx = Boolean(extractShotSfxIntent(shotsById.get(row.item.stableShotId)?.sound));
        const rowPriority = timelineRowVisualPriority(row);
        return !rawCandidates.some((other, oIdx) => {
          if (oIdx === idx) return false;
          const ov = Math.min(row.endFrame, other.endFrame) - Math.max(row.startFrame, other.startFrame);
          const minDur = Math.min(row.durationFrames, other.durationFrames);
          if (ov <= 0 || minDur <= 0 || ov / minDur < 0.7) return false;
          const prioDiff = compareVisualPriority(timelineRowVisualPriority(other), rowPriority);
          if (prioDiff !== 0) return prioDiff > 0;
          const otherSfx = Boolean(extractShotSfxIntent(shotsById.get(other.item.stableShotId)?.sound));
          if (otherSfx !== rowSfx) return otherSfx;
          if (other.durationFrames !== row.durationFrames) return other.durationFrames > row.durationFrames;
          return oIdx < idx;
        });
      });

  if (candidates.length === 0) {
    return {
      handled: true,
      reply:
        params.shotNo != null
          ? `当前时间线里没有找到第 ${String(params.shotNo).padStart(2, "0")} 镜。`
          : "当前有音效说明的镜头都已经覆盖「音效」轨（含从视频中自动分离的音效），没有缺口需要补齐。",
    };
  }

  const quotedItems: PendingSfxGenItem[] = [];
  for (const row of candidates) {
    const shot = shotsById.get(row.item.stableShotId);
    const shotNo = shot?.shotNo ?? row.item.position + 1;
    const shotIntent = extractShotSfxIntent(shot?.sound);
    const fallbackText =
      cleanShotText(shot?.promptDraft) ||
      cleanShotText(shot?.videoPrompt) ||
      cleanShotText(shot?.dialogue) ||
      cleanShotText(shot?.scriptText) ||
      "";
    const intent =
      params.shotNo != null
        ? (params.instruction || shotIntent || fallbackText || "根据当前视频画面动作与场景生成克制的现场物理音效")
        : (shotIntent || (fallbackText ? `根据画面与情节生成克制的现场物理音效：${fallbackText.slice(0, 120)}` : "根据当前视频画面动作与场景生成克制的现场物理音效"));
    const quote = await params.quoteSceneAudio({
      storyId: params.storyId,
      kind: "sfx",
      scope: "shot",
      targetFrame: row.startFrame,
      stableShotId: row.item.stableShotId,
      intent: intent.slice(0, 800),
    });
    quotedItems.push({
      shotNo,
      stableShotId: row.item.stableShotId,
      targetFrame: row.startFrame,
      durationSec: Number((row.durationFrames / 30).toFixed(1)),
      intent,
      quoteToken: quote.quoteToken,
      operationId: crypto.randomUUID(),
      model: quote.model,
      estimatedCny: quote.estimatedCny,
      expiresAt: quote.expiresAt,
    });
  }

  const totalMinor = quotedItems.reduce((sum, i) => sum + fromYuan(i.estimatedCny), 0);
  const totalCny = toYuan(totalMinor);
  const expiresAt = Math.min(...quotedItems.map(i => i.expiresAt));
  setPendingSfxGenQuote({
    storyId: params.storyId,
    items: quotedItems,
    totalCny,
    expiresAt,
  });

  const lines = quotedItems.map(
    i =>
      `- 第 ${String(i.shotNo).padStart(2, "0")} 镜 · ${i.durationSec}s · ${i.intent.slice(0, 60)}（${i.model}，${formatComputeQuote(i.estimatedCny)}）`
  );
  return {
    handled: true,
    reply: [
      `已排查并整理 ${quotedItems.length} 镜待补音效（未扣费）：`,
      ...lines,
      `合计 ${formatComputeUnits(totalMinor)}。确认后回复「确认生成音效」，或回复「取消」放弃。`,
    ].join("\n"),
  };
}
