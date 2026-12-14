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

export type NarrationQuoteItem = {
  shotNo: number;
  stableShotId: string;
  title: string;
  chapterId: number;
  moduleId: string;
  spokenText: string;
  startFrame: number;
  endFrame: number;
  estimatedCny: number;
  quoteToken: string;
  subtitleCueId: string;
};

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
    provenance?: { kind?: string; stableShotId?: string };
  }>;
  narrationClips: ReadonlyArray<{
    timelineStartFrame: number;
    durationFrames: number;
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
    const cuesInSlot = input.subtitleCues.filter(
      c => c.startFrame >= startF && c.startFrame < endF
    );
    const cueMismatch = cuesInSlot.some(
      c =>
        c.provenance?.stableShotId &&
        c.provenance.stableShotId !== it.stableShotId
    );
    const nar = input.narrationClips.find(
      c => c.timelineStartFrame >= startF && c.timelineStartFrame < endF
    );
    const mus = input.musicClips.find(
      c => c.timelineStartFrame >= startF && c.timelineStartFrame < endF
    );

    const shotDurSec = +(durMs / 1000).toFixed(1);
    const narDurSec = nar ? +(nar.durationFrames / 30).toFixed(1) : null;
    const visualStatus: MediaAlignmentRow["visualStatus"] = !hasVisual
      ? "blank"
      : cueMismatch
        ? "misaligned"
        : "matched";
    const overflow = narDurSec != null && narDurSec > shotDurSec;
    const needsAttention =
      visualStatus !== "matched" || overflow || !mus;

    const note =
      visualStatus === "blank"
        ? "画面空白（可保留，或补画面）"
        : visualStatus === "misaligned"
          ? "画面与字幕/旁白错位，需重新对齐"
          : overflow
            ? `旁白 ${narDurSec}s 超出画面 ${shotDurSec}s`
            : !mus
              ? "缺少对应配乐"
              : narDurSec != null
                ? `旁白 ${narDurSec}s / 画面 ${shotDurSec}s · 已对齐`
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
  steps: DialogueHookStep[];
  proposals: DialogueProposalRow[];
  narrationQuote?: {
    totalCny: number;
    items: NarrationQuoteItem[];
  };
  mediaAlignment?: MediaAlignmentRow[];
  error?: string;
};

/**
 * Matches natural user requests asking to rework / polish whole-film dialogue or narration
 * (while leaving single-shot edits like "第 3 镜台词改成..." to the single-shot field editor).
 */
export function isWholeFilmDialogueRewriteRequest(raw: string): boolean {
  const text = raw.trim();
  if (!text) return false;
  // Single-shot explicit edits belong to parseShotFieldEdits
  if (/第\s*\d+\s*镜/.test(text) && !/全片|整片|整个台词|所有镜头|这版|本的台词/.test(text)) {
    return false;
  }
  const mentionsDialogue = /台词|旁白|解说词/.test(text);
  if (!mentionsDialogue) return false;
  return /不流畅|重新改|重写|梳理|改顺|润色|重做|重配|优化|精简|太啰嗦|只(?:需要)?出现一次|顺一顺/.test(
    text
  );
}

export function createDialogueHookPipeline(
  instruction: string,
  id = `hook-${Date.now()}`
): DialogueHookPipelineState {
  return {
    id,
    instruction,
    steps: [
      { id: "draft", title: "梳理全片台词", status: "in_progress", detail: "正在读取全片镜头并整理修订稿…" },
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
  proposals: DialogueProposalRow[]
): DialogueHookPipelineState {
  const changedCount = proposals.filter(p => p.changed).length;
  return {
    ...updateHookStep(state, "draft", {
      status: "awaiting_confirm",
      detail: changedCount
        ? `已整理 ${proposals.length} 镜（${changedCount} 镜有改动），请确认后写入剪辑栏`
        : `已核对 ${proposals.length} 镜，可直接编辑任意一句后确认`,
    }),
    summary,
    proposals,
    error: undefined,
  };
}

export function editProposalText(
  state: DialogueHookPipelineState,
  stableShotId: string,
  newDialogue: string
): DialogueHookPipelineState {
  return {
    ...state,
    proposals: state.proposals.map(row =>
      row.stableShotId === stableShotId
        ? { ...row, newDialogue, changed: newDialogue.trim() !== row.oldDialogue.trim() }
        : row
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
