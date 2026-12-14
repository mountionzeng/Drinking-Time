import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Compass, Play, Sparkles } from "lucide-react";
import type {
  ShortFilmNextAction,
  ShortFilmProgressionPlan,
} from "../shortFilmProgression";

export function ShortFilmProgressionCard({
  plan,
  onSelectAction,
}: {
  plan: ShortFilmProgressionPlan;
  onSelectAction: (action: ShortFilmNextAction) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <div className="mt-1 flex items-center justify-between rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--nayin-accent)]" />
          <span className="truncate font-medium text-foreground">
            {plan.headline}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[var(--nayin-accent)] hover:underline"
        >
          <span>展开下一步</span>
          <ChevronUp className="h-3 w-3" />
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="短片制作推进建议"
      className="mt-2 space-y-2 rounded-xl border border-border/80 bg-card/95 p-3 text-xs shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {plan.stage === "ready" ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--nayin-accent)]" />
          )}
          <span className="truncate font-semibold text-foreground">
            {plan.headline}
          </span>
        </div>
        <button
          type="button"
          aria-label="收起推进建议"
          onClick={() => setCollapsed(true)}
          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <span>收起</span>
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1 text-[10px]">
        <span className="rounded-full bg-muted px-2 py-0.5 text-foreground/90">
          视频 {plan.metrics.videoShots}/{plan.metrics.totalShots}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 ${
            plan.metrics.hasNarration
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
          }`}
        >
          旁白 {plan.metrics.hasNarration ? "✓" : "待补"}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 ${
            plan.metrics.hasSubtitles
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "bg-muted text-muted-foreground"
          }`}
        >
          字幕 {plan.metrics.hasSubtitles ? "✓" : "待补"}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 ${
            plan.metrics.hasMusic
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
          }`}
        >
          配乐 {plan.metrics.hasMusic ? "✓" : "待补"}
        </span>
        {plan.metrics.tailGapSec > 0 && (
          <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-amber-700 dark:text-amber-400">
            片尾留白 {plan.metrics.tailGapSec.toFixed(1)}s
          </span>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {plan.subline}
      </p>

      <div className="grid grid-cols-1 gap-1.5">
        {plan.actions.map(action => (
          <button
            key={action.id}
            type="button"
            onClick={() => onSelectAction(action)}
            className={`group flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
              action.primary
                ? "border-[var(--nayin-accent)]/50 bg-[var(--nayin-accent)]/5 hover:border-[var(--nayin-accent)] hover:bg-[var(--nayin-accent)]/10"
                : "border-border/70 bg-background hover:border-border hover:bg-muted/50"
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground">
                {action.kind === "preview_film" && (
                  <Play className="h-3 w-3 shrink-0 text-[var(--nayin-accent)]" />
                )}
                <span className="truncate">{action.label}</span>
              </div>
              <p className="truncate text-[10.5px] text-muted-foreground">
                {action.description}
              </p>
            </div>
            <span className="shrink-0 text-[11px] font-medium text-[var(--nayin-accent)] opacity-80 group-hover:opacity-100">
              去处理 →
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
