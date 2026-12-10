import { formatComputeQuote } from "../../shared/computeMoney";
import {
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  STORY_TIMELINE_FPS,
  type ShotMaterialState,
  type StoryMaterialState,
  type StoryTimelineItem,
  timelineFramesToMs,
  withTimelineDurationMs,
} from "../../shared/storyMaterial";
import { displayShotCode } from "../../shared/shotIdentity";
import {
  parseShotPaceEdit,
  parseTimestampBridgeEdit,
} from "../../shared/timelineChatIntents";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import {
  editSubtitleText,
  normalizeSubtitleState,
  type SubtitleCue,
} from "../../shared/timelineSubtitleModel";
import { updateStoryTimeline } from "../db";
import { quoteStoryNarration } from "./storyNarration";
import { applyStoryShotFieldPatch } from "./storyShotFieldPatch";
import type {
  TimelineEditResult,
  TimelineEditSelectionContext,
} from "./timelineEditAgent";

const GENERIC_ROLE_NAMES = new Set([
  "通讯员",
  "伪军",
  "担架员",
  "战士",
  "队员",
  "士兵",
  "群众",
  "路人",
  "旁白",
  "长辈",
  "前辈",
  "团长",
  "连长",
  "村长",
  "村民",
  "敌人",
  "百姓",
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatSec(frame: number): string {
  return (frame / STORY_TIMELINE_FPS).toFixed(2);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 从故事角色表和相邻字幕里提取真实人名（避免硬编码单个作品）。 */
function extractProtagonistNames(
  storyBody: unknown,
  surroundingText: string
): string[] {
  const body = asRecord(storyBody);
  const rawChars = Array.isArray(body?.characters) ? body.characters : [];
  const names: string[] = [];
  for (const entry of rawChars) {
    const rec = asRecord(entry);
    const name = typeof rec?.name === "string" ? rec.name.trim() : "";
    if (!name || GENERIC_ROLE_NAMES.has(name)) continue;
    // 中文姓名通常 2-4 字且不含标点/数字
    if (/^[\u4e00-\u9fa5]{2,4}$/u.test(name) && !names.includes(name)) {
      names.push(name);
    }
  }
  if (names.length >= 2) return names.slice(0, 2);
  // 若角色表不足两位，从相邻字幕里的称谓/人名提取（如「称呼彭正谟」「问那位长辈」）
  const mentioned = /(?:称呼|叫|记住|纪念|关于)([\u4e00-\u9fa5]{2,4})/gu;
  for (const m of surroundingText.matchAll(mentioned)) {
    const candidate = m[1]?.trim();
    if (candidate && !GENERIC_ROLE_NAMES.has(candidate) && !names.includes(candidate)) {
      names.push(candidate);
    }
  }
  if (names.length === 1 && /长辈|前辈/.test(surroundingText)) {
    return [names[0], "那位长辈"];
  }
  return names.slice(0, 2);
}

function buildBridgeLine(params: {
  explicitText: string | null;
  currentText: string;
  prevText: string;
  nextText: string;
  namesAtEnd: boolean;
  storyBody: unknown;
}): string {
  if (params.explicitText) return params.explicitText;
  const base = params.currentText.trim().replace(/[。！？!?]+$/u, "");
  const surrounding = `${params.prevText} ${params.currentText} ${params.nextText}`;
  const names = extractProtagonistNames(params.storyBody, surrounding);
  if (params.namesAtEnd && names.length >= 2) {
    const nameTail = `${names[0]}与${names[1]}`;
    if (base) {
      return `${base}，这份换来的安稳，让我们始终记着${nameTail}的名字。`;
    }
    return `正因为前辈把勇气和智慧用在了让枪声停下来这件事上，后来的人们才一直记着${nameTail}的名字。`;
  }
  if (params.namesAtEnd && names.length === 1) {
    return base
      ? `${base}，这份来之不易的和平，让我们始终记着${names[0]}的名字。`
      : `正因为前辈的付出，后来的人们才一直记着${names[0]}的名字。`;
  }
  if (base) {
    return `${base}，这份用勇气换来的安稳，就这样接到了我们这一代手里。`;
  }
  return "枪声停下来之后，这份用勇气换来的安稳，就这样接到了我们这一代手里。";
}

function rippleContiguousItems(
  items: StoryTimelineItem[],
  changedIndex: number
): StoryTimelineItem[] {
  const result = items.map(item => ({ ...item }));
  for (let i = changedIndex; i < result.length - 1; i++) {
    const cur = result[i];
    const next = result[i + 1];
    if (
      typeof cur.timelineStartFrame !== "number" ||
      typeof cur.durationFrames !== "number" ||
      typeof next.timelineStartFrame !== "number"
    ) {
      continue;
    }
    const curEnd = cur.timelineStartFrame + cur.durationFrames;
    if (next.timelineStartFrame < curEnd) {
      next.timelineStartFrame = curEnd;
    } else {
      // 遇到后续空档或已无重叠，不再扰动后面更远镜头
      break;
    }
  }
  return result;
}

/**
 * A. 按时间点（如「在93秒那里加一句承接，把两个名字放到最后」）执行：
 * 1) 修复该时间点处的画面空档（免费、可撤销，且不打乱后续音画对齐）；
 * 2) 同步改写该时间点对应的字幕与镜头台词（免费、可撤销）；
 * 3) 对更新后的字幕做免费旁白重录报价（不调用真实付费 TTS，等用户确认）。
 */
export async function applyTimestampBridgeEdit(input: {
  storyId: number;
  userId: number;
  storyBody: unknown;
  instruction: string;
  material: StoryMaterialState;
  items: StoryTimelineItem[];
  shotsByIdentity: Map<string, ShotMaterialState>;
}): Promise<TimelineEditResult | null> {
  const parsed = parseTimestampBridgeEdit(input.instruction);
  if (!parsed) return null;

  const targetFrame = Math.round(parsed.targetSec * STORY_TIMELINE_FPS);
  const layout = buildTimelineLayout(input.items);
  const sortedRows = [...layout].sort((a, b) => a.startFrame - b.startFrame);

  // 1. 检测目标时间点是否落在画面空档
  let gapBeforeRow: (typeof sortedRows)[number] | null = null;
  let gapAfterRow: (typeof sortedRows)[number] | null = null;
  let coveringRow: (typeof sortedRows)[number] | null = null;

  for (let i = 0; i < sortedRows.length; i++) {
    const row = sortedRows[i];
    if (targetFrame >= row.startFrame && targetFrame < row.endFrame) {
      coveringRow = row;
      break;
    }
    const next = sortedRows[i + 1];
    if (next && targetFrame >= row.endFrame && targetFrame < next.startFrame) {
      gapBeforeRow = row;
      gapAfterRow = next;
      break;
    }
  }

  const workingItems = input.items.map(item => ({ ...item }));
  let gapSummary: string | null = null;
  let ownerStableShotId: string | null =
    coveringRow?.item.stableShotId ??
    gapBeforeRow?.item.stableShotId ??
    gapAfterRow?.item.stableShotId ??
    sortedRows[0]?.item.stableShotId ??
    null;

  if (parsed.wantsGapFix && gapBeforeRow && gapAfterRow) {
    const gapFrames = gapAfterRow.startFrame - gapBeforeRow.endFrame;
    const prevIdx = workingItems.findIndex(
      item => item.stableShotId === gapBeforeRow!.item.stableShotId
    );
    if (prevIdx >= 0 && gapFrames > 0) {
      const extendedFrames = gapBeforeRow.durationFrames + gapFrames;
      const extendedMs = timelineFramesToMs(extendedFrames);
      workingItems[prevIdx] = {
        ...withTimelineDurationMs(workingItems[prevIdx], extendedMs),
        durationFrames: extendedFrames,
        plannedDurationMs: extendedMs,
        timelineStartFrame: gapBeforeRow.startFrame,
      };
      const prevShot = input.shotsByIdentity.get(
        gapBeforeRow.item.stableShotId
      );
      const nextShot = input.shotsByIdentity.get(gapAfterRow.item.stableShotId);
      gapSummary = `已修补 ${formatSec(gapBeforeRow.endFrame)}–${formatSec(gapAfterRow.startFrame)}s 的 ${(gapFrames / STORY_TIMELINE_FPS).toFixed(1)} 秒画面空档（延长 ${displayShotCode(prevShot ?? { shotNo: prevIdx + 1 })} 覆盖空档，${displayShotCode(nextShot ?? { shotNo: prevIdx + 2 })} 保持在 ${formatSec(gapAfterRow.startFrame)}s，后续音画不错位）`;
      ownerStableShotId = gapBeforeRow.item.stableShotId;
    }
  }

  // 2. 定位时间点对应的字幕 cue
  const subtitleState = normalizeSubtitleState(
    input.material.timeline.extensions?.subtitleTracks
  );
  const allCues: SubtitleCue[] = subtitleState.tracks
    .flatMap(track => track.cues)
    .sort((a, b) => a.startFrame - b.startFrame);

  let targetCueIndex = allCues.findIndex(
    cue =>
      targetFrame >= cue.startFrame &&
      targetFrame < cue.startFrame + cue.durationFrames
  );
  if (targetCueIndex < 0 && allCues.length > 0) {
    // 找距离目标时间点 5 秒内最近的一条字幕
    let bestIdx = -1;
    let bestDist = 5 * STORY_TIMELINE_FPS;
    allCues.forEach((cue, idx) => {
      const center = cue.startFrame + cue.durationFrames / 2;
      const dist = Math.abs(center - targetFrame);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    targetCueIndex = bestIdx;
  }

  const targetCue = targetCueIndex >= 0 ? allCues[targetCueIndex] : null;
  const prevCue = targetCueIndex > 0 ? allCues[targetCueIndex - 1] : null;
  const nextCue =
    targetCueIndex >= 0 && targetCueIndex + 1 < allCues.length
      ? allCues[targetCueIndex + 1]
      : null;

  const newLine = buildBridgeLine({
    explicitText: parsed.explicitText,
    currentText: targetCue?.text ?? "",
    prevText: prevCue?.text ?? "",
    nextText: nextCue?.text ?? "",
    namesAtEnd: parsed.namesAtEnd,
    storyBody: input.storyBody,
  });

  let nextSubtitleState = subtitleState;
  let updatedCueId: string | null = null;
  let oldSubtitleText: string | null = null;

  if (targetCue) {
    oldSubtitleText = targetCue.text;
    const edited = editSubtitleText(subtitleState, {
      cueId: targetCue.id,
      text: newLine,
      expectedTextRevision: targetCue.textRevision,
    });
    if (edited.status === "ok" && edited.changed) {
      nextSubtitleState = edited.state;
      updatedCueId = targetCue.id;
    }
  }

  // 3. 原子保存时间线（画面空档修复 + 字幕文字更新）
  const timelineChanged = Boolean(gapSummary) || Boolean(updatedCueId);
  if (timelineChanged) {
    await updateStoryTimeline({
      storyId: input.storyId,
      userId: input.userId,
      expectedVersion: input.material.timeline.version,
      items: workingItems.map((item, position) => ({ ...item, position })),
      ...(updatedCueId
        ? {
            extensions: { subtitleTracks: nextSubtitleState },
            mediaVersionIntent: `对话补承接字幕（${parsed.targetSec}s）`,
          }
        : {}),
    });
  }

  // 4. 同步写入归属镜头的台词字段（免费，让右侧分镜表立即可见新文字）
  let patchedShotLabel: string | null = null;
  if (ownerStableShotId) {
    const patchRes = await applyStoryShotFieldPatch({
      storyId: input.storyId,
      userId: input.userId,
      stableShotId: ownerStableShotId,
      patch: { dialogue: newLine },
    });
    if (patchRes.status === "ok") {
      const ownerShot = input.shotsByIdentity.get(ownerStableShotId);
      patchedShotLabel = displayShotCode(ownerShot ?? { shotNo: 1 });
    }
  }

  // 5. 旁白音频重录报价（免费计算，不调用付费供应商）
  let narrationQuoteBlock =
    "旁白音频重录属于付费动作（TTS），本次尚未调用供应商；如需重录请确认对应字幕报价。";
  let narrationQuotePayload:
    | {
        subtitleCueId: string;
        quoteToken: string;
        provider: string;
        voice: string;
        estimatedCny: number;
        expiresAt: number;
        text: string;
      }
    | undefined;

  if (updatedCueId) {
    try {
      const quote = await quoteStoryNarration({
        storyId: input.storyId,
        userId: input.userId,
        subtitleCueId: updatedCueId,
      });
      narrationQuotePayload = {
        subtitleCueId: quote.subtitleCueId,
        quoteToken: quote.quoteToken,
        provider: quote.provider,
        voice: quote.voice,
        estimatedCny: quote.estimatedCny,
        expiresAt: quote.expiresAt,
        text: newLine,
      };
      const renderContext =
        "renderContext" in quote && Array.isArray((quote as { renderContext?: unknown }).renderContext)
          ? ((quote as { renderContext: string[] }).renderContext)
          : [];
      const contextLine = renderContext.length
        ? `（依据：${renderContext.slice(0, 3).join("；")}）`
        : "";
      narrationQuoteBlock = `旁白重录报价（未扣费、未生成）：${quote.provider} / ${quote.voice}，预计 ${formatComputeQuote(quote.estimatedCny)}（约 ¥${quote.estimatedCny.toFixed(2)}）${contextLine}。如需按新词重录旁白请回复「确认生成旁白」。`;
    } catch {
      narrationQuoteBlock =
        "旁白音频重录属于付费动作（TTS），本次未扣费、未调用供应商；文字与画面已先免费改好。";
    }
  }

  const lines: string[] = [
    `已处理 ${parsed.targetSec} 秒处的承接与空档（免费部分已生效）：`,
  ];
  if (gapSummary) lines.push(`- 画面空档：${gapSummary}`);
  if (targetCue) {
    lines.push(
      `- 字幕更新（${formatSec(targetCue.startFrame)}–${formatSec(targetCue.startFrame + targetCue.durationFrames)}s）：「${oldSubtitleText ?? ""}」→「${newLine}」`
    );
  }
  if (patchedShotLabel) {
    lines.push(`- 分镜台词：已同步写入 ${patchedShotLabel} 台词列，右侧分镜表可见。`);
  }
  lines.push(`- ${narrationQuoteBlock}`);
  lines.push("- 可随时说「撤销」恢复时间线。");

  return {
    handled: true,
    reply: lines.join("\n"),
    appliedCount: timelineChanged || patchedShotLabel ? 1 : 0,
    undoSnapshot: timelineChanged ? input.items : undefined,
    storyUpdated: Boolean(patchedShotLabel),
    narrationQuote: narrationQuotePayload,
  };
}

/**
 * B. 按镜号执行自然语言速度/节奏/时长调整（免手动先选中视频）：
 * - 有视频素材的镜头：直接改 primaryVideoEdit.effects.playbackRate 并同步更新时长帧数；
 * - 尚无视频素材的镜头（如《满城》第8镜）：直接调整时间线 plannedDurationMs/durationFrames + 同步故事 durationMs，并避免重叠；
 * - 同时向用户说明「变速 playbackRate」与「拉长 durationMs」两种方式，随时可说「撤销」。
 */
export async function applyShotPaceEdit(input: {
  storyId: number;
  userId: number;
  instruction: string;
  selectionContext?: TimelineEditSelectionContext;
  material: StoryMaterialState;
  items: StoryTimelineItem[];
  shotsByIdentity: Map<string, ShotMaterialState>;
}): Promise<TimelineEditResult | null> {
  const parsed = parseShotPaceEdit(input.instruction);
  if (!parsed) return null;

  const shots = Array.from(input.shotsByIdentity.values());
  const targetShot =
    (parsed.shotNo != null
      ? shots.find(s => s.shotNo === parsed.shotNo)
      : null) ??
    (input.selectionContext?.stableShotId
      ? input.shotsByIdentity.get(input.selectionContext.stableShotId)
      : null) ??
    (input.selectionContext?.shotNo != null
      ? shots.find(s => s.shotNo === input.selectionContext!.shotNo)
      : null);

  if (!targetShot) {
    return {
      handled: true,
      appliedCount: 0,
      reply:
        parsed.shotNo != null
          ? `没有找到第 ${parsed.shotNo} 镜，未做修改。`
          : "请指明要调整节奏的镜头号（例如「第8镜画面放慢一点」），未做修改。",
    };
  }

  const itemIndex = input.items.findIndex(
    item => item.stableShotId === targetShot.stableShotId
  );
  if (itemIndex < 0) {
    return {
      handled: true,
      appliedCount: 0,
      reply: `${displayShotCode(targetShot)} 不在当前时间线上，未做修改。`,
    };
  }

  const working = input.items.map(item => ({
    ...item,
    transform: { ...item.transform },
    primaryVideoEdit: item.primaryVideoEdit
      ? {
          ...item.primaryVideoEdit,
          effects: { ...item.primaryVideoEdit.effects },
        }
      : item.primaryVideoEdit,
  }));
  const item = working[itemIndex];
  const oldDurationMs = Math.max(
    100,
    item.durationFrames
      ? timelineFramesToMs(item.durationFrames)
      : item.plannedDurationMs
  );
  const oldSec = (oldDurationMs / 1000).toFixed(1);

  const activeTake =
    targetShot.currentVideo && targetShot.currentVideo.status === "available"
      ? targetShot.currentVideo
      : null;

  if (activeTake) {
    const currentEdit =
      item.primaryVideoEdit?.takeId === activeTake.id
        ? item.primaryVideoEdit
        : null;
    const sourceStartSec = currentEdit?.sourceStartSec ?? 0;
    const sourceEndSec =
      currentEdit?.sourceEndSec ??
      activeTake.durationSec ??
      Math.max(sourceStartSec + 1, oldDurationMs / 1000);
    const sourceDurationSec = Math.max(0.1, sourceEndSec - sourceStartSec);
    const currentRate =
      currentEdit?.effects.playbackRate ??
      clamp(sourceDurationSec / Math.max(0.1, oldDurationMs / 1000), 0.25, 4);

    let nextRate = currentRate;
    let nextDurationMs = oldDurationMs;

    if (parsed.mode === "speed" && parsed.playbackRate != null) {
      nextRate = clamp(parsed.playbackRate, 0.25, 4);
      nextDurationMs = Math.max(
        100,
        Math.round((sourceDurationSec * 1000) / nextRate)
      );
    } else if (parsed.mode === "slower" || parsed.mode === "faster") {
      nextRate = Number(
        clamp(currentRate * (parsed.factor ?? 0.75), 0.25, 4).toFixed(2)
      );
      nextDurationMs = Math.max(
        100,
        Math.round((sourceDurationSec * 1000) / nextRate)
      );
    } else if (parsed.mode === "duration" && parsed.durationSec != null) {
      nextDurationMs = Math.round(clamp(parsed.durationSec, 0.1, 30) * 1000);
      nextRate = Number(
        clamp(sourceDurationSec / (nextDurationMs / 1000), 0.25, 4).toFixed(2)
      );
    } else {
      const mult = parsed.factor ?? (parsed.mode === "lengthen" ? 4 / 3 : 0.75);
      nextDurationMs = Math.round(clamp((oldDurationMs * mult) / 1000, 0.1, 30) * 1000);
      nextRate = Number(
        clamp(sourceDurationSec / (nextDurationMs / 1000), 0.25, 4).toFixed(2)
      );
    }

    const updatedItem = withTimelineDurationMs(item, nextDurationMs);
    working[itemIndex] = {
      ...updatedItem,
      primaryVideoEdit: {
        takeId: activeTake.id,
        sourceStartSec,
        sourceEndSec,
        effects: {
          ...DEFAULT_TIMELINE_VIDEO_EFFECTS,
          ...(currentEdit?.effects ?? {}),
          playbackRate: nextRate,
        },
      },
    };
    const rippled = rippleContiguousItems(working, itemIndex);
    await updateStoryTimeline({
      storyId: input.storyId,
      userId: input.userId,
      expectedVersion: input.material.timeline.version,
      items: rippled.map((entry, position) => ({ ...entry, position })),
    });
    const newSec = (nextDurationMs / 1000).toFixed(1);
    return {
      handled: true,
      appliedCount: 1,
      undoSnapshot: input.items,
      reply: `已调整 ${displayShotCode(targetShot)} 播放速度：${currentRate}x → ${nextRate}x（时长 ${oldSec}s → ${newSec}s，已写入时间线与预览）。如需改用指定倍速或秒数，可直接说「第${targetShot.shotNo}镜0.5倍速」或「第${targetShot.shotNo}镜拉长到12秒」，也可说「撤销」恢复。`,
    };
  }

  // 无视频 Take 的镜头（如《满城》第8镜）：通过调整镜头时长实现节奏放慢/拉长，并同步故事 durationMs
  let nextDurationMs = oldDurationMs;
  let paceNote = "";
  if (parsed.mode === "duration" && parsed.durationSec != null) {
    nextDurationMs = Math.round(clamp(parsed.durationSec, 0.1, 30) * 1000);
    paceNote = `时长 ${oldSec}s → ${(nextDurationMs / 1000).toFixed(1)}s`;
  } else if (parsed.mode === "speed" && parsed.playbackRate != null) {
    nextDurationMs = Math.round(
      clamp(oldDurationMs / parsed.playbackRate, 100, 30_000)
    );
    paceNote = `按 ${parsed.playbackRate}x 节奏放慢，时长 ${oldSec}s → ${(nextDurationMs / 1000).toFixed(1)}s`;
  } else if (parsed.mode === "slower") {
    const factor = parsed.factor ?? 0.75;
    nextDurationMs = Math.round(clamp(oldDurationMs / factor, 100, 30_000));
    paceNote = `按 ${factor}x 节奏放慢，时长 ${oldSec}s → ${(nextDurationMs / 1000).toFixed(1)}s`;
  } else if (parsed.mode === "faster") {
    const factor = parsed.factor ?? 1.25;
    nextDurationMs = Math.round(clamp(oldDurationMs / factor, 100, 30_000));
    paceNote = `按 ${factor}x 节奏加快，时长 ${oldSec}s → ${(nextDurationMs / 1000).toFixed(1)}s`;
  } else {
    const mult = parsed.factor ?? (parsed.mode === "lengthen" ? 4 / 3 : 0.75);
    nextDurationMs = Math.round(clamp(oldDurationMs * mult, 100, 30_000));
    paceNote = `时长 ${oldSec}s → ${(nextDurationMs / 1000).toFixed(1)}s`;
  }

  working[itemIndex] = withTimelineDurationMs(item, nextDurationMs);
  const rippled = rippleContiguousItems(working, itemIndex);

  await updateStoryTimeline({
    storyId: input.storyId,
    userId: input.userId,
    expectedVersion: input.material.timeline.version,
    items: rippled.map((entry, position) => ({ ...entry, position })),
  });

  // 同步写入故事镜头 durationMs（限制在 storyShot schema 100-12000ms 内）
  let storyUpdated = false;
  if (nextDurationMs <= 12_000) {
    const patchRes = await applyStoryShotFieldPatch({
      storyId: input.storyId,
      userId: input.userId,
      stableShotId: targetShot.stableShotId,
      metadata: { durationMs: nextDurationMs },
    });
    storyUpdated = patchRes.status === "ok";
  }

  return {
    handled: true,
    appliedCount: 1,
    undoSnapshot: input.items,
    storyUpdated,
    reply: `已调整 ${displayShotCode(targetShot)} 画面节奏：${paceNote}（当前该镜尚无绑定视频素材，已直接调整时间线与预览时长；生成或绑定视频后也支持直接「变速 playbackRate」）。若希望改用指定秒数或恢复原速，可直接说「第${targetShot.shotNo}镜拉长到10秒」或「撤销」。`,
  };
}
