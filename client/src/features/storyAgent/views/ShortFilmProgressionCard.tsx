import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Compass, Play, Sparkles } from "lucide-react";
import type {
  ShortFilmNextAction,
  ShortFilmProgressionPlan,
} from "../shortFilmProgression";

function actionVerb(kind: ShortFilmNextAction["kind"]): string {
  switch (kind) {
    case "focus_shot":
      return "进入制作 →";
    case "resume_parked":
      return "立即恢复 →";
    case "preview_film":
      return "立即播放 →";
    case "focus_gap":
      return "跳到留白 →";
    case "continue_gap":
      return "接着做 →";
    case "send_prompt":
      return "免费诊断 →";
  }
}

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
        {(plan.metrics.midGapCount ?? 0) > 0 && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-400">
            画面空白 {plan.metrics.midGapCount} 处（{(plan.metrics.midGapTotalSec ?? 0).toFixed(1)}s）
          </span>
        )}
      </div>

      <div
        data-testid="progression-stage-path"
        className="flex flex-wrap items-center gap-1 text-[10px]"
      >
        {[
          { step: 1, label: "1 补齐缺镜视频", active: plan.stage === "visuals" },
          {
            step: 2,
            label: "2 声画与尾端留白",
            active: plan.stage === "audio" || plan.stage === "polish",
          },
          { step: 3, label: "3 预演与导出", active: plan.stage === "ready" },
        ].map((stageItem, idx) => (
          <div key={stageItem.step} className="inline-flex items-center gap-1">
            <span
              className={`rounded-md px-1.5 py-0.5 font-medium ${
                stageItem.active
                  ? "bg-[var(--nayin-accent)]/15 text-[var(--nayin-accent)] ring-1 ring-[var(--nayin-accent)]/40"
                  : "bg-muted/60 text-muted-foreground"
              }`}
            >
              {stageItem.label}
            </span>
            {idx < 2 && <span className="text-muted-foreground/60">→</span>}
          </div>
        ))}
      </div>

      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {plan.subline}
      </p>

      {plan.shotStatuses && plan.shotStatuses.length > 0 && (
        <div
          data-testid="progression-shot-strip"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-border/60 bg-muted/25 px-2 py-1.5"
        >
          <span className="mr-0.5 text-[10px] font-medium text-muted-foreground">
            直达镜头
          </span>
          {plan.shotStatuses.map(shot => (
            <button
              key={shot.stableShotId || `shot-${shot.shotNo}`}
              type="button"
              data-testid={`progression-shot-${shot.code}`}
              title={
                shot.hasVideo
                  ? `第 ${shot.code} 镜：已生成视频${shot.subject ? `（${shot.subject}）` : ""} · 点击打开本镜进度与仓库`
                  : (shot.readyFrameCount ?? 0) > 0
                    ? `第 ${shot.code} 镜：已有 ${shot.readyFrameCount} 张画面，待连成视频${shot.subject ? `（${shot.subject}）` : ""} · 点击直接打开第 ${shot.code} 镜视频 Todo`
                    : `第 ${shot.code} 镜：待生成视频${shot.subject ? `（${shot.subject}）` : ""} · 点击进入制作`
              }
              onClick={() =>
                onSelectAction({
                  id: `jump-shot-${shot.shotNo}`,
                  kind: "focus_shot",
                  label: `打开第 ${shot.code} 镜`,
                  description: shot.subject || `定位到第 ${shot.code} 镜`,
                  shotNo: shot.shotNo,
                  stableShotId: shot.stableShotId,
                  timelineFrame: shot.timelineFrame,
                })
              }
              className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                shot.hasVideo
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:border-emerald-500/60 hover:bg-emerald-500/20 dark:text-emerald-300"
                  : "border-amber-500/45 bg-amber-500/10 text-amber-700 hover:border-amber-500/70 hover:bg-amber-500/20 dark:text-amber-300"
              }`}
            >
              <span>{shot.code}</span>
              <span className="text-[9px] opacity-80">
                {shot.hasVideo ? "✓" : "○"}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-1.5">
        {plan.actions.map(action => (
          <button
            key={action.id}
            type="button"
            data-testid={`progression-action-${action.id}`}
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
            <span className="shrink-0 text-[11px] font-medium text-[var(--nayin-accent)] opacity-85 group-hover:opacity-100">
              {actionVerb(action.kind)}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
