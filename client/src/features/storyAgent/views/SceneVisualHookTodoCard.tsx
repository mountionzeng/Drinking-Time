import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  X,
} from "lucide-react";
import {
  summarizeSavedHookStatus,
  type SceneHookStep,
  type SceneVisualHookState,
} from "../sceneVisualHook";

function StepIcon({ status }: { status: SceneHookStep["status"] }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />;
    case "in_progress":
      return (
        <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--nayin-accent)]" />
      );
    case "awaiting_confirm":
      return <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />;
    case "error":
      return <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />;
    default:
      return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />;
  }
}

export function SceneVisualHookTodoCard({
  state,
  busy,
  onOpenImageComposer,
  onOpenVideoComposer,
  onParkCurrent,
  onDismiss,
}: {
  state: SceneVisualHookState;
  busy: boolean;
  onOpenImageComposer: () => void;
  onOpenVideoComposer: () => void;
  onParkCurrent?: () => void;
  onDismiss: () => void;
}) {
  const doneCount = state.steps.filter(s => s.status === "done").length;
  const renderImageStep = state.steps.find(s => s.id === "render_image");
  const renderVideoStep = state.steps.find(s => s.id === "render_video");

  const stepMetaFor = (
    step: SceneHookStep
  ): {
    title: string;
    statusText: string;
    actionLabel: string;
    onClick: () => void;
  } => {
    switch (step.id) {
      case "plan_image":
        return {
          title: "1. 规划画面与分帧",
          statusText: step.detail?.trim() || "按剧情与时间轴规划画面",
          actionLabel: "编辑描述",
          onClick: onOpenImageComposer,
        };
      case "render_image": {
        const latestId = state.candidates[0]?.imageId;
        const statusText =
          (step.status === "in_progress" || step.status === "error") && step.detail?.trim()
            ? step.detail.trim()
            : state.candidates.length > 0 && latestId
              ? `已生成 ${state.candidates.length} 张（最新 #${latestId}）`
              : step.detail?.trim() || "待生成";
        return {
          title: "2. 生成与调整画面",
          statusText,
          actionLabel: "重新生成",
          onClick: onOpenImageComposer,
        };
      }
      case "plan_video": {
        const statusText =
          (step.status === "in_progress" || step.status === "error") && step.detail?.trim()
            ? step.detail.trim()
            : state.selectedImageId
              ? `首帧 #${state.selectedImageId}${state.endImageId ? ` → 尾帧 #${state.endImageId}` : ""}${state.videoQuote?.durationSec ? ` · ${state.videoQuote.durationSec}s` : ""}`
              : "待编排";
        return {
          title: "3. 编排视频首尾帧与运镜",
          statusText,
          actionLabel: "打开制作台",
          onClick: onOpenVideoComposer,
        };
      }
      case "render_video": {
        const statusText =
          step.status === "in_progress"
            ? `正在渲染 Take #${state.videoTakeId ?? "…"}`
            : state.videoUrl
              ? state.videoAdopted
                ? `✓ 已上 V2 轨 Take #${state.videoTakeId ?? ""}`
                : `成片就绪 Take #${state.videoTakeId ?? ""}`
              : step.status === "error" && step.detail?.trim()
                ? step.detail.trim()
                : "待渲染";
        return {
          title: "4. 渲染视频并上轨",
          statusText,
          actionLabel: "预览 / 渲染",
          onClick: onOpenVideoComposer,
        };
      }
    }
  };

  const imageReady =
    Boolean(state.selectedImageId) ||
    state.candidates.length > 0 ||
    renderImageStep?.status === "done";

  const nextStep =
    renderVideoStep?.status === "in_progress"
      ? {
          text: "视频渲染中，可在制作台查看进度",
          buttonLabel: "查看视频制作台",
          testId: "open-video-composer-btn",
          onClick: onOpenVideoComposer,
        }
      : state.videoUrl
        ? {
            text: state.videoAdopted
              ? "已上 V2 轨，点此可随时回制作台微调"
              : "成片已就绪，请打开制作台预览确认",
            buttonLabel: "预览视频",
            testId: "open-video-composer-btn",
            onClick: onOpenVideoComposer,
          }
        : imageReady
          ? {
              text: "画面已就绪，去制作台编排首尾帧与运镜",
              buttonLabel: "打开视频制作台",
              testId: "open-video-composer-btn",
              onClick: onOpenVideoComposer,
            }
          : {
              text: "先在生图工作台规划并生成画面",
              buttonLabel: "打开生图工作台",
              testId: "open-image-composer-btn",
              onClick: onOpenImageComposer,
            };

  return (
    <section
      aria-label="镜头制作清单"
      data-testid="scene-visual-hook-todo-card"
      className="my-2 space-y-2 rounded-xl border border-border bg-background/95 p-3 text-xs shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-foreground">
            {state.shotNo
              ? `第 ${String(state.shotNo).padStart(2, "0")} 镜 · 制作清单`
              : "制作清单"}
          </span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
            {doneCount}/{state.steps.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onParkCurrent && (
            <button
              type="button"
              disabled={busy}
              onClick={onParkCurrent}
              title="保留当前镜头进度，随时切回继续"
              className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              暂存
            </button>
          )}
          <button
            type="button"
            aria-label="关闭制作清单"
            disabled={busy}
            onClick={onDismiss}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <ol data-testid="scene-hook-todo-list" className="space-y-1">
        {state.steps.map(step => {
          const meta = stepMetaFor(step);
          return (
            <li key={step.id}>
              <button
                type="button"
                data-testid={`todo-step-${step.id}`}
                disabled={busy}
                onClick={meta.onClick}
                className="group flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-muted/60 disabled:opacity-50"
              >
                <StepIcon status={step.status} />
                <div className="min-w-0 flex-1">
                  <div
                    className={`truncate leading-4 ${
                      step.status === "done"
                        ? "text-foreground/75"
                        : step.status === "in_progress" ||
                            step.status === "awaiting_confirm"
                          ? "font-medium text-foreground"
                          : "text-muted-foreground"
                    }`}
                  >
                    {meta.title}
                  </div>
                  <p className="mt-0.5 truncate text-[10.5px] leading-4 text-muted-foreground">
                    {meta.statusText}
                  </p>
                </div>
                <span className="mt-0.5 shrink-0 text-[10.5px] text-muted-foreground transition group-hover:text-[var(--nayin-accent)]">
                  {meta.actionLabel}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {state.error && (
        <p
          role="alert"
          data-testid="scene-hook-inline-error"
          title={state.error}
          className="truncate rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-[11px] text-destructive"
        >
          {state.error}
        </p>
      )}

      <div
        data-testid="scene-hook-next-step-bar"
        className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-2.5 py-2"
      >
        <span className="min-w-0 truncate text-[11px] text-muted-foreground">
          {nextStep.text}
        </span>
        <button
          type="button"
          data-testid={nextStep.testId}
          disabled={busy}
          onClick={nextStep.onClick}
          className="shrink-0 rounded-md bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
        >
          {nextStep.buttonLabel}
        </button>
      </div>
    </section>
  );
}

export function SavedSceneVisualHooksBar({
  items,
  onResume,
  onRemove,
}: {
  items: SceneVisualHookState[];
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div
      aria-label="已保留的镜头进度"
      className="my-1.5 space-y-1 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-2 text-[11px]"
    >
      <div className="flex items-center gap-1.5 font-medium text-muted-foreground">
        <Bookmark className="h-3 w-3 shrink-0" />
        <span>已保留的镜头进度（随时点「继续」接着做）</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map(item => (
          <div
            key={item.id}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-[11px]"
          >
            <span className="font-medium text-foreground">
              {item.shotNo
                ? `第 ${String(item.shotNo).padStart(2, "0")} 镜`
                : "待续镜头"}
            </span>
            <span className="text-muted-foreground">
              · {summarizeSavedHookStatus(item)}
            </span>
            <button
              type="button"
              onClick={() => onResume(item.id)}
              className="font-medium text-[var(--nayin-accent)] hover:underline"
            >
              继续
            </button>
            <button
              type="button"
              aria-label="移除该保留进度"
              onClick={() => onRemove(item.id)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
