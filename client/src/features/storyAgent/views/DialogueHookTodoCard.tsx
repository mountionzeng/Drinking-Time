import { useState } from "react";
import { CheckCircle2, Circle, Clock, Loader2, AlertCircle, X } from "lucide-react";
import type {
  DialogueHookPipelineState,
  DialogueHookStep,
} from "../dialogueHookPipeline";

function StepIcon({ status }: { status: DialogueHookStep["status"] }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />;
    case "in_progress":
      return <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--nayin-accent)]" />;
    case "awaiting_confirm":
      return <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />;
    case "error":
      return <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />;
    case "skipped":
      return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />;
    default:
      return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />;
  }
}

export function DialogueHookTodoCard({
  state,
  busy,
  onSelectOption,
  onEditProposal,
  onConfirmDialogue,
  onConfirmNarration,
  onSkipNarration,
  onKeepBlanks,
  onDismiss,
}: {
  state: DialogueHookPipelineState;
  busy: boolean;
  onSelectOption?: (optionId: string) => void;
  onEditProposal: (stableShotId: string, text: string) => void;
  onConfirmDialogue: () => void;
  onConfirmNarration: () => void;
  onSkipNarration: () => void;
  onKeepBlanks?: () => void;
  onDismiss: () => void;
}) {
  const [showAllShots, setShowAllShots] = useState(false);

  const doneCount = state.steps.filter(
    s => s.status === "done" || s.status === "skipped"
  ).length;
  const draftStep = state.steps.find(s => s.id === "draft");
  const narrationStep = state.steps.find(s => s.id === "narration");
  const mediaStep = state.steps.find(s => s.id === "media_check");

  const activeOption = state.options?.find(opt => opt.id === state.activeOptionId);
  const focusSet = new Set(state.focusShotIds ?? []);
  const primaryRows =
    state.scope === "segment" && focusSet.size > 0
      ? state.proposals.filter(row => row.changed || focusSet.has(row.stableShotId))
      : state.proposals.some(row => row.changed)
        ? state.proposals.filter(row => row.changed)
        : state.proposals;
  const hiddenCount = state.proposals.length - primaryRows.length;
  const visibleRows = showAllShots || hiddenCount <= 0 ? state.proposals : primaryRows;

  return (
    <section
      aria-label="联动任务 Todo"
      data-testid="dialogue-hook-todo-card"
      className="my-2 space-y-2.5 rounded-xl border border-border bg-background/95 p-3 text-xs shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-medium text-foreground">联动任务 Todo</span>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {doneCount} / {state.steps.length}
          </span>
        </div>
        <button
          type="button"
          aria-label="关闭联动任务"
          disabled={busy}
          onClick={onDismiss}
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Real-time Todo checklist */}
      <ol className="space-y-1.5">
        {state.steps.map((step, idx) => (
          <li key={step.id} className="flex items-start gap-2">
            <StepIcon status={step.status} />
            <div className="min-w-0 flex-1">
              <div
                className={`leading-4 ${
                  step.status === "done"
                    ? "text-muted-foreground line-through"
                    : step.status === "in_progress" || step.status === "awaiting_confirm"
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                }`}
              >
                {idx + 1}. {step.title}
              </div>
              {step.detail && (
                <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                  {step.detail}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>

      {state.error &&
        !state.steps.some(s => s.status === "error" && s.detail === state.error) && (
        <p role="alert" className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {state.error}
        </p>
      )}

      {/* Step 1: Diagnosis, option switcher, and editable dialogue review */}
      {draftStep?.status === "awaiting_confirm" && state.proposals.length > 0 && (
        <div className="space-y-2 border-t border-border/70 pt-2">
          {(state.locationReason || state.diagnosis) && (
            <div className="space-y-1 rounded-md bg-muted/40 px-2.5 py-1.5 text-[11px] leading-4 text-foreground/85">
              {state.locationReason && <p className="font-medium text-foreground">{state.locationReason}</p>}
              {state.diagnosis && <p>{state.diagnosis}</p>}
            </div>
          )}
          {state.options && state.options.length > 1 && onSelectOption && (
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="台词方案">
              {state.options.map(opt => {
                const selected = opt.id === state.activeOptionId;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={busy}
                    onClick={() => onSelectOption(opt.id)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] transition disabled:opacity-40 ${
                      selected
                        ? "border-[var(--nayin-accent)] bg-[var(--nayin-accent)]/10 font-medium text-foreground"
                        : "border-border text-muted-foreground hover:bg-muted/60"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}
          {(activeOption?.rationale || state.summary) && (
            <p className="text-[11px] text-muted-foreground">
              {activeOption?.rationale || state.summary}
            </p>
          )}
          <div className="max-h-64 space-y-2 overflow-auto pr-1">
            {visibleRows.map(row => (
              <div
                key={row.stableShotId}
                className="space-y-1 rounded-lg border border-border/70 bg-muted/20 p-2"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-foreground">
                    第 {String(row.shotNo).padStart(2, "0")} 镜 · {row.title}
                  </span>
                  <span className="text-muted-foreground">
                    {(row.durationMs / 1000).toFixed(0)}s
                    {row.changed ? " · 已改" : ""}
                  </span>
                </div>
                {row.changed && row.oldDialogue && (
                  <p className="text-[11px] text-muted-foreground line-through">
                    {row.oldDialogue}
                  </p>
                )}
                <textarea
                  rows={2}
                  aria-label={`第 ${row.shotNo} 镜新台词`}
                  disabled={busy}
                  value={row.newDialogue}
                  onChange={e => onEditProposal(row.stableShotId, e.target.value)}
                  className="w-full resize-none rounded border border-border bg-background px-2 py-1 text-xs leading-relaxed text-foreground focus:outline-none focus:ring-1 focus:ring-[var(--nayin-accent)]"
                />
              </div>
            ))}
          </div>
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAllShots(prev => !prev)}
              className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {showAllShots ? "收起未改镜头" : `展开其余 ${hiddenCount} 镜`}
            </button>
          )}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10px] text-muted-foreground">
              不满意可直接继续发消息补充感受
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onDismiss}
                className="rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onConfirmDialogue}
                className="rounded-md bg-[var(--nayin-accent)] px-3 py-1 text-xs font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
              >
                确认采纳到剪辑栏
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Paid TTS quote confirmation & error recovery */}
      {(narrationStep?.status === "awaiting_confirm" ||
        narrationStep?.status === "error") &&
        state.narrationQuote && (() => {
          const wf = state.narrationQuote.wholeFilm;
          const isError = narrationStep.status === "error";
          const remainingItems = state.narrationQuote.items.filter(it => !it.placed);
          const pendingCount = wf
            ? wf.lineCount
            : remainingItems.length || state.narrationQuote.items.length;
          const remainingCny = wf
            ? wf.estimatedCny
            : (
                remainingItems.length > 0
                  ? remainingItems
                  : state.narrationQuote.items
              ).reduce((sum, it) => sum + (it.assetId ? 0 : it.estimatedCny), 0);
          return (
            <div
              className={`space-y-2 rounded-lg border p-2.5 ${
                isError
                  ? "border-destructive/40 bg-destructive/5"
                  : "border-amber-500/40 bg-amber-500/5"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-medium text-foreground">
                <span>
                  {isError
                    ? wf
                      ? `全片连贯旁白未完成（${pendingCount} 句待处理）`
                      : `重配旁白未完成（${pendingCount} 镜待处理）`
                    : wf
                      ? `全片连贯旁白报价（${wf.lineCount} 句 · ${wf.charCount} 字 · 男声）`
                      : `重配旁白报价（${state.narrationQuote.items.length} 镜 · 男声）`}
                </span>
                {!isError && <span>¥{state.narrationQuote.totalCny.toFixed(2)}</span>}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {isError
                  ? state.narrationSubmissionUnknown
                    ? "上一次请求结果未确认，系统不会自动重试以避免重复扣费；可稍后在素材库核对，或先跳过进入音画核对。"
                    : "本次未扣费。你可以重新尝试重配，或先跳过旁白直接核对配乐与画面。"
                  : wf
                    ? "确认后将单次连续合成整片旁白，本地执行 -16 LUFS 母带响度、Whisper 字幕对齐与跨切点气口挂轨，保持音色与音量完全一致。"
                    : "字幕已同步完成。确认后将逐镜重配新旁白并自动挂轨，随后核对配乐与画面时长。"}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onSkipNarration}
                  className="rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  暂不重配
                </button>
                {(!isError || !state.narrationSubmissionUnknown) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onConfirmNarration}
                    className="rounded-md bg-[var(--nayin-accent)] px-3 py-1 text-xs font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                  >
                    {isError
                      ? `重试重配旁白 (¥${remainingCny.toFixed(2)})`
                      : `确认重配旁白 (¥${state.narrationQuote.totalCny.toFixed(2)})`}
                  </button>
                )}
              </div>
            </div>
          );
        })()}

      {/* Step 5: Alignment summary & optional blank-slot prompt */}
      {(mediaStep?.status === "done" || mediaStep?.status === "awaiting_confirm") &&
        state.mediaAlignment &&
        state.mediaAlignment.length > 0 && (
        <div className="space-y-2 border-t border-border/70 pt-2">
          <p className="text-[11px] font-medium text-foreground">音画核对结果</p>
          <ul className="max-h-36 space-y-1 overflow-auto text-[11px]">
            {state.mediaAlignment.map((row, idx) => (
              <li
                key={`${row.shotNo}-${row.startSec}-${idx}`}
                className="flex items-center justify-between gap-2 text-muted-foreground"
              >
                <span className="truncate">
                  {row.title} ({row.startSec}s–{row.endSec}s)
                </span>
                <span
                  className={
                    row.status === "ok"
                      ? "shrink-0 text-emerald-600"
                      : "shrink-0 text-amber-600"
                  }
                >
                  {row.note}
                </span>
              </li>
            ))}
          </ul>
          {mediaStep.status === "awaiting_confirm" && onKeepBlanks && (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onKeepBlanks}
                className="rounded-md border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40"
              >
                保留空白
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
