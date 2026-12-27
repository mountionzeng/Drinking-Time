import { parseNarrationCandidateResult } from "@/lib/narrationCandidateClient";

export type HookStepId =
  | "draft"
  | "apply_dialogue"
  | "sync_subtitles"
  | "narration"
  | "media_check";

export type HookStepStatus =
  | "pending"
  | "in_progress"
  | "awaiting_confirm"
  | "done"
  | "skipped"
  | "error";

export type DialogueHookStep = {
  id: HookStepId;
  title: string;
  status: HookStepStatus;
  detail?: string;
};

export type DialogueProposalRow = {
  shotNo: number;
  stableShotId: string;
  title: string;
  durationMs: number;
  oldDialogue: string;
  newDialogue: string;
  changed: boolean;
};

export type DialogueRewriteScope = "segment" | "whole-film";

export type DialogueRewriteFocus = {
  stableShotId?: string;
  shotNo?: number;
  timeSec?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
  selectedText?: string;
};

export type DialogueProposalOption = {
  id: string;
  label: string;
  rationale: string;
  proposals: DialogueProposalRow[];
};

export type NarrationQuoteItem = {
  shotNo: number;
  stableShotId: string;
  title: string;
  chapterId?: number;
  moduleId?: string;
  spokenText: string;
  startFrame: number;
  endFrame: number;
  estimatedCny: number;
  quoteToken: string;
  subtitleCueId: string;
  mode: "book-shot" | "subtitle-cue";
  expectedTextRevision?: number;
  expiresAt?: number;
  assetId?: number;
  placed?: boolean;
};

export type NarrationGenerateOutcome =
  | { ok: true; assetId: number }
  | { ok: false; submissionUnknown: boolean; message: string };

export function resolveNarrationGenerateResult(
  result: unknown,
  shotNo: number
): NarrationGenerateOutcome {
  const outcome = parseNarrationCandidateResult(result, `第 ${shotNo} 镜`);
  if (outcome.ok) return { ok: true, assetId: outcome.assetId };
  return {
    ok: false,
    submissionUnknown: outcome.submissionUnknown,
    message: outcome.message,
  };
}

export type MediaAlignmentRow = {
  shotNo: number;
  title: string;
  startSec: number;
  endSec: number;
  shotDurSec: number;
  narrationDurSec: number | null;
  musicAligned: boolean;
  visualStatus: "matched" | "blank" | "misaligned";
  status: "ok" | "needs_attention";
  note: string;
};

export function evaluateTimelineAlignment(input: {
  items: ReadonlyArray<{
    stableShotId: string;
    timelineStartFrame?: number;
    plannedDurationMs?: number;
  }>;
  shotVisualIds: ReadonlySet<string>;
  subtitleCues: ReadonlyArray<{
    startFrame: number;
    durationFrames?: number;
    speechBindingId?: string;
    provenance?: { kind?: string; stableShotId?: string };
  }>;
  narrationClips: ReadonlyArray<{
    timelineStartFrame: number;
    durationFrames: number;
    speechBindingId?: string;
  }>;
  musicClips: ReadonlyArray<{
    timelineStartFrame: number;
    durationFrames: number;
  }>;
  titleById: ReadonlyMap<string, string>;
}): MediaAlignmentRow[] {
  const sorted = [...input.items].sort(
    (a, b) => (a.timelineStartFrame ?? 0) - (b.timelineStartFrame ?? 0)
  );
  const orderedNarr = [...input.narrationClips].sort(
    (a, b) => a.timelineStartFrame - b.timelineStartFrame
  );
  const rows: MediaAlignmentRow[] = [];
  let prevEndF = 0;

  for (let i = 0; i < sorted.length; i++) {
    const it = sorted[i];
    const durMs = it.plannedDurationMs ?? 8000;
    const durFrames = Math.round((durMs / 1000) * 30);
    const startF = it.timelineStartFrame ?? prevEndF;
    const endF = startF + durFrames;

    // Detect explicit visual blank gap before this shot
    if (startF > prevEndF + 15) {
      const gapStart = +(prevEndF / 30).toFixed(1);
      const gapEnd = +(startF / 30).toFixed(1);
      rows.push({
        shotNo: i + 1,
        title: `画面空白段 (${gapStart}s–${gapEnd}s)`,
        startSec: gapStart,
        endSec: gapEnd,
        shotDurSec: +(gapEnd - gapStart).toFixed(1),
        narrationDurSec: null,
        musicAligned: true,
        visualStatus: "blank",
        status: "needs_attention",
        note: "当前为空白画面（可保留，或补画面）",
      });
    }
    prevEndF = Math.max(prevEndF, endF);

    const title = input.titleById.get(it.stableShotId) || `第 ${i + 1} 镜`;
    const hasVisual = input.shotVisualIds.has(it.stableShotId);
    // Speech and subtitles form an independent continuous group (J-cut / L-cut
    // across video cuts is valid). Check speech ↔ subtitle alignment and long
    // mechanical gaps between consecutive narration clips instead.
    const nar = orderedNarr.find(
      c => c.timelineStartFrame >= startF && c.timelineStartFrame < endF
    );
    const narIdx = nar ? orderedNarr.indexOf(nar) : -1;
    const prevNar = narIdx > 0 ? orderedNarr[narIdx - 1] : null;
    const speechGapFrames =
      nar && prevNar
        ? nar.timelineStartFrame - (prevNar.timelineStartFrame + prevNar.durationFrames)
        : 0;
    const longSpeechGap = speechGapFrames > 75; // > 2.5s mechanical break
    const hasMatchingSubtitle = nar
      ? input.subtitleCues.some(c => {
          if (nar.speechBindingId && c.speechBindingId === nar.speechBindingId) {
            return true;
          }
          const cueStart = c.startFrame;
          const cueEnd = cueStart + (c.durationFrames ?? 30);
          const narEnd = nar.timelineStartFrame + nar.durationFrames;
          return Math.min(cueEnd, narEnd) - Math.max(cueStart, nar.timelineStartFrame) > 0;
        })
      : true;
    const mus = input.musicClips.find(
      c => c.timelineStartFrame >= startF && c.timelineStartFrame < endF
    );

    const shotDurSec = +(durMs / 1000).toFixed(1);
    const narDurSec = nar ? +(nar.durationFrames / 30).toFixed(1) : null;
    const visualStatus: MediaAlignmentRow["visualStatus"] = !hasVisual
      ? "blank"
      : !hasMatchingSubtitle
        ? "misaligned"
        : "matched";
    const needsAttention =
      visualStatus !== "matched" || longSpeechGap || !mus;

    const note =
      visualStatus === "blank"
        ? "画面空白（可保留，或补画面）"
        : visualStatus === "misaligned"
          ? "旁白与字幕未对齐，建议执行「人声和字幕对齐」"
          : longSpeechGap
            ? `与前段人声间隔 ${(speechGapFrames / 30).toFixed(1)}s，建议消除停顿让人声更连贯`
            : !mus
              ? "缺少对应配乐"
              : narDurSec != null
                ? `人声 ${narDurSec}s（支持跨镜连贯）· 字幕已对齐`
                : `画面 ${shotDurSec}s · 已对齐`;

    rows.push({
      shotNo: i + 1,
      title,
      startSec: +(startF / 30).toFixed(1),
      endSec: +(endF / 30).toFixed(1),
      shotDurSec,
      narrationDurSec: narDurSec,
      musicAligned: Boolean(mus),
      visualStatus,
      status: needsAttention ? "needs_attention" : "ok",
      note,
    });
  }
  return rows;
}

export type DialogueHookPipelineState = {
  id: string;
  instruction: string;
  summary?: string;
  diagnosis?: string;
  locationReason?: string;
  scope?: DialogueRewriteScope;
  focusShotIds?: string[];
  options?: DialogueProposalOption[];
  activeOptionId?: string;
  focus?: DialogueRewriteFocus;
  history?: string[];
  steps: DialogueHookStep[];
  proposals: DialogueProposalRow[];
  narrationQuote?: {
    totalCny: number;
    items: NarrationQuoteItem[];
    wholeFilm?: {
      quoteToken: string;
      provider: string;
      voice: string;
      charCount: number;
      lineCount: number;
      shotCount: number;
      estimatedCny: number;
      expiresAt: number;
      assetId?: number;
      placed?: boolean;
    };
  };
  narrationSubmissionUnknown?: boolean;
  mediaAlignment?: MediaAlignmentRow[];
  error?: string;
};

const FEELING_OR_REWRITE_RE =
  /不流畅|重新改|重写|梳理|改顺|润色|重做|重配|优化|精简|太啰嗦|只(?:需要)?出现一次|顺一顺|僵硬|生硬|干巴|突兀|断层|接不上|不自然|太硬|太书面|像背书|说教|官腔|平淡|没感情|不走心|不够走心|怪怪的|别扭|感觉不对|缺过渡|过渡|承前启后|衔接|补充|补一句|补一段|组织文字|组织一下|换种说法|更自然|更顺耳|更有感染力|更克制|更深沉|太跳|太仓促|太直白|不够顺/;

/**
 * Matches natural user requests asking to rework / polish / bridge dialogue or narration
 * (including subjective feeling expressions like "这段台词太僵硬"), while leaving
 * literal single-shot replacements like "第 3 镜台词改成明天见" to `parseShotFieldEdits`.
 */
export function isWholeFilmDialogueRewriteRequest(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  const mentionsDialogue =
    /台词|旁白|解说词|字幕|对白|文案|这(?:一段|几句|句)话|文字/.test(text) ||
    /承前启后/.test(text);
  if (!mentionsDialogue) return false;
  const hasFeelingOrRewrite = FEELING_OR_REWRITE_RE.test(text);
  const isLiteralSingleShotReplace =
    /第\s*\d+\s*镜/.test(text) &&
    /(?:改成|改为|换成|设为)/.test(text) &&
    !hasFeelingOrRewrite &&
    !/全片|整片|整个台词|所有镜头|这版|本的台词/.test(text);
  if (isLiteralSingleShotReplace) return false;
  return hasFeelingOrRewrite;
}

/**
 * Matches standalone or subtitle-selected dialogue / narration / subtitle writing
 * and polishing requests (e.g. "给第8镜后面写一句台词", "帮我写一段旁白词",
 * "把这里的字幕润色一下", or with a selected cue: "太书面了，改得口语自然一点").
 */
export function isContextualSubtitleOrDialogueWriteRequest(
  raw: string,
  hasSelectedSubtitleCue: boolean
): boolean {
  const text = raw.trim();
  if (!text) return false;
  if (
    /\[\[ref:image/i.test(text) ||
    /改图|重画|重绘|画成|重新画|生成视频|渲染视频|做成视频|转成视频|变成视频|动起来|(?:换|加).{0,6}(?:配乐|音乐|bgm)|音效|淡入|淡出|放慢|变慢|加快|变快|加速|倍速|放[在到进].*(?:之间|中间|后面|前面|空白)/i.test(
      text
    )
  ) {
    return false;
  }
  const hasCueFeelingOrRewrite =
    FEELING_OR_REWRITE_RE.test(text) ||
    /口语|书面|自然一点|顺口|短一点|长一点|精炼|沉稳|克制|深情|温暖|平实|有力|煽情|重说|改写|改一下|换一句|换个说法/.test(
      text
    );
  const isLiteralSingleShotReplace =
    /第\s*\d+\s*镜/.test(text) &&
    /(?:改成|改为|换成|设为)/.test(text) &&
    !hasCueFeelingOrRewrite &&
    !/全片|整片|整个台词|所有镜头|这版|本的台词/.test(text);
  if (isLiteralSingleShotReplace) return false;

  if (hasSelectedSubtitleCue && hasCueFeelingOrRewrite) {
    return true;
  }

  const mentionsWritingTarget =
    /台词|旁白|解说词|字幕|对白|文案|过渡词|开场白|结语/.test(text);
  const hasWritingAction =
    /(?:写|补|添|加|拟|编|起草|组织|润色|改写|重写|改顺|优化|精简|调整|改一下|改得)/.test(
      text
    );
  return mentionsWritingTarget && (hasWritingAction || hasCueFeelingOrRewrite);
}

/**
 * Recognizes follow-up guidance while a dialogue proposal card is open for review
 * (e.g., "我希望这个承前启后的关系是……", "再克制一点", "不要太像口号").
 */
export function isDialogueHookFollowUp(raw: string): boolean {
  const text = raw.trim();
  if (text.length < 2) return false;
  if (
    /\[\[ref:image/i.test(text) ||
    /改图|重画|画成|重新画|(?:换|加).{0,6}(?:配乐|音乐|bgm)|音乐轨|变快|变慢|放慢|加速|倍速|删(?:掉|除)?(?:这|第).*镜|撤销|回滚/i.test(
      text
    ) ||
    /放[在到进].*(?:之间|中间|后面|前面|空白)|作为.*镜头/.test(text) ||
    /制作后面的镜头|做后面的(?:镜头|空白)|做成视频|转成视频|变成视频|加一个镜头|插一个镜头|补一个镜头/.test(
      text
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Distributes rewritten dialogue evenly across existing C1 subtitle cues.
 * Trailing empty slots return `""` so callers can remove stale leftover cues.
 */
export function distributeDialogueAcrossCues(
  dialogue: string,
  cueCount: number
): string[] {
  const trimmed = dialogue.trim();
  if (cueCount <= 0) return [];
  if (cueCount === 1) return [trimmed];
  if (!trimmed) return Array.from({ length: cueCount }, () => "");

  const clauses = trimmed
    .split(/(?<=[。！？；，——、])/)
    .map(part => part.trim())
    .filter(Boolean);

  if (clauses.length >= cueCount) {
    const totalLen = clauses.reduce((sum, part) => sum + part.length, 0);
    const result: string[] = [];
    let cursor = 0;
    let consumed = 0;
    for (let slot = 0; slot < cueCount; slot += 1) {
      const remainingSlots = cueCount - slot;
      if (remainingSlots === 1) {
        result.push(clauses.slice(cursor).join(""));
        break;
      }
      const targetLen = (totalLen - consumed) / remainingSlots;
      let bucket = "";
      while (cursor < clauses.length - (remainingSlots - 1)) {
        const next = clauses[cursor];
        if (
          bucket.length > 0 &&
          Math.abs(bucket.length + next.length - targetLen) >
            Math.abs(bucket.length - targetLen)
        ) {
          break;
        }
        bucket += next;
        cursor += 1;
        consumed += next.length;
      }
      result.push(bucket);
    }
    return result;
  }

  if (trimmed.length >= cueCount * 4) {
    const result: string[] = [];
    let start = 0;
    for (let slot = 0; slot < cueCount; slot += 1) {
      if (slot === cueCount - 1) {
        result.push(trimmed.slice(start).trim());
        break;
      }
      const remaining = trimmed.length - start;
      const remainingSlots = cueCount - slot;
      const idealEnd = start + Math.round(remaining / remainingSlots);
      let splitAt = idealEnd;
      const windowStart = Math.max(start + 2, idealEnd - 6);
      const windowEnd = Math.min(trimmed.length - (remainingSlots - 1) * 2, idealEnd + 6);
      const slice = trimmed.slice(windowStart, windowEnd);
      const puncMatch = /[。！？；，、——\s]/.exec(slice);
      if (puncMatch) {
        splitAt = windowStart + puncMatch.index + 1;
      }
      result.push(trimmed.slice(start, splitAt).trim());
      start = splitAt;
    }
    return result;
  }

  return Array.from({ length: cueCount }, (_, idx) => clauses[idx] ?? "");
}

export function createDialogueHookPipeline(
  instruction: string,
  id = `hook-${Date.now()}`,
  focus?: DialogueRewriteFocus
): DialogueHookPipelineState {
  return {
    id,
    instruction,
    focus,
    history: [instruction],
    steps: [
      { id: "draft", title: "梳理台词方案", status: "in_progress", detail: "正在读取上下文与节奏，分析并整理修订方案…" },
      { id: "apply_dialogue", title: "写入剪辑栏台词", status: "pending" },
      { id: "sync_subtitles", title: "同步更新 C1 字幕", status: "pending" },
      { id: "narration", title: "联动重配旁白（A1）", status: "pending" },
      { id: "media_check", title: "联动核对配乐与画面", status: "pending" },
    ],
    proposals: [],
  };
}

export function updateHookStep(
  state: DialogueHookPipelineState,
  stepId: HookStepId,
  patch: Partial<Pick<DialogueHookStep, "status" | "detail">>
): DialogueHookPipelineState {
  return {
    ...state,
    steps: state.steps.map(step =>
      step.id === stepId ? { ...step, ...patch } : step
    ),
  };
}

export function withDraftProposals(
  state: DialogueHookPipelineState,
  summary: string,
  proposals: DialogueProposalRow[],
  meta?: {
    diagnosis?: string;
    locationReason?: string;
    scope?: DialogueRewriteScope;
    focusShotIds?: string[];
    options?: DialogueProposalOption[];
    activeOptionId?: string;
  }
): DialogueHookPipelineState {
  const options =
    meta?.options && meta.options.length > 0
      ? meta.options
      : [
          {
            id: "opt-1",
            label: "推荐方案",
            rationale: summary,
            proposals,
          },
        ];
  const activeOptionId =
    meta?.activeOptionId && options.some(opt => opt.id === meta.activeOptionId)
      ? meta.activeOptionId
      : options[0].id;
  const activeProposals =
    options.find(opt => opt.id === activeOptionId)?.proposals ?? proposals;
  const changedCount = activeProposals.filter(p => p.changed).length;
  const scopeLabel = meta?.scope === "segment" ? "本段" : "全片";
  const optionHint = options.length > 1 ? ` · 共 ${options.length} 套方案` : "";
  return {
    ...updateHookStep(state, "draft", {
      status: "awaiting_confirm",
      detail: changedCount
        ? `已整理${scopeLabel}方案（${changedCount} 镜有改动${optionHint}），请确认后写入剪辑栏`
        : `已核对${scopeLabel} ${activeProposals.length} 镜，可直接编辑或补充你的感受`,
    }),
    summary,
    diagnosis: meta?.diagnosis,
    locationReason: meta?.locationReason,
    scope: meta?.scope,
    focusShotIds: meta?.focusShotIds,
    options,
    activeOptionId,
    proposals: activeProposals,
    error: undefined,
  };
}

export function selectProposalOption(
  state: DialogueHookPipelineState,
  optionId: string
): DialogueHookPipelineState {
  const target = state.options?.find(opt => opt.id === optionId);
  if (!target) return state;
  const changedCount = target.proposals.filter(p => p.changed).length;
  return {
    ...updateHookStep(state, "draft", {
      status: "awaiting_confirm",
      detail: changedCount
        ? `已切换「${target.label}」（${changedCount} 镜有改动），请确认后写入剪辑栏`
        : `已切换「${target.label}」，可直接编辑或补充你的感受`,
    }),
    activeOptionId: optionId,
    proposals: target.proposals,
  };
}

export function editProposalText(
  state: DialogueHookPipelineState,
  stableShotId: string,
  newDialogue: string
): DialogueHookPipelineState {
  const updateRow = (row: DialogueProposalRow): DialogueProposalRow =>
    row.stableShotId === stableShotId
      ? { ...row, newDialogue, changed: newDialogue.trim() !== row.oldDialogue.trim() }
      : row;
  return {
    ...state,
    proposals: state.proposals.map(updateRow),
    options: state.options?.map(opt =>
      opt.id === state.activeOptionId
        ? { ...opt, proposals: opt.proposals.map(updateRow) }
        : opt
    ),
  };
}

export function extractBookShotTarget(
  stableShotId: string
): { chapterId: number; moduleId: string } | null {
  const match = /^book-shot-(\d+)-(.+)$/.exec(stableShotId);
  if (!match) return null;
  return { chapterId: Number(match[1]), moduleId: match[2] };
}
