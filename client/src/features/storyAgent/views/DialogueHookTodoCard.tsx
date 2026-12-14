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
  onEditProposal,
  onConfirmDialogue,
  onConfirmNarration,
  onSkipNarration,
  onKeepBlanks,
  onDismiss,
}: {
  state: DialogueHookPipelineState;
  busy: boolean;
  onEditProposal: (stableShotId: string, text: string) => void;
  onConfirmDialogue: () => void;
  onConfirmNarration: () => void;
  onSkipNarration: () => void;
  onKeepBlanks?: () => void;
  onDismiss: () => void;
}) {
  const doneCount = state.steps.filter(
    s => s.status === "done" || s.status === "skipped"
  ).length;
  const draftStep = state.steps.find(s => s.id === "draft");
  const narrationStep = state.steps.find(s => s.id === "narration");
  const mediaStep = state.steps.find(s => s.id === "media_check");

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

      {state.error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {state.error}
        </p>
      )}

      {/* Step 1: Editable dialogue review before writing to timeline */}
      {draftStep?.status === "awaiting_confirm" && state.proposals.length > 0 && (
        <div className="space-y-2 border-t border-border/70 pt-2">
          {state.summary && (
            <p className="text-[11px] text-muted-foreground">{state.summary}</p>
          )}
          <div className="max-h-64 space-y-2 overflow-auto pr-1">
            {state.proposals.map(row => (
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
          <div className="flex items-center justify-end gap-2 pt-1">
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
      )}

      {/* Step 4: Paid TTS quote confirmation */}
      {narrationStep?.status === "awaiting_confirm" && state.narrationQuote && (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
          <div className="flex items-center justify-between text-xs font-medium text-foreground">
            <span>重配旁白报价（{state.narrationQuote.items.length} 镜 · 男声）</span>
            <span>¥{state.narrationQuote.totalCny.toFixed(2)}</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            字幕已同步完成。确认后将逐镜重配新旁白并自动挂轨，随后核对配乐与画面时长。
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
            <button
              type="button"
              disabled={busy}
              onClick={onConfirmNarration}
              className="rounded-md bg-[var(--nayin-accent)] px-3 py-1 text-xs font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
            >
              确认重配旁白 (¥{state.narrationQuote.totalCny.toFixed(2)})
            </button>
          </div>
        </div>
      )}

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
          {mediaStep?.status === "awaiting_confirm" && (
            <div className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2">
              <p className="text-[11px] text-foreground">
                画面可以留白；如果需要把空白的地方补上画面或渲染视频，告诉我具体镜号，我先为你出报价。
              </p>
              {onKeepBlanks && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onKeepBlanks}
                    className="rounded-md border px-2.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    先保留空白，完成本次 Todo
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
