import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Loader2,
} from "lucide-react";
import type {
  SceneHookStepId,
  SceneHookStepStatus,
  SceneVisualHookState,
} from "../sceneVisualHook";

export type ShotStudioStepCardItem = {
  id: SceneHookStepId;
  order: 1 | 2 | 3 | 4;
  title: string;
  status: SceneHookStepStatus;
  summary: string;
};

function StepStatusIcon({ status }: { status: SceneHookStepStatus }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />;
    case "in_progress":
      return (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--nayin-accent)]" />
      );
    case "awaiting_confirm":
      return <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />;
    case "error":
      return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />;
    default:
      return <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />;
  }
}

export function buildShotStudioSteps(
  state: SceneVisualHookState
): ShotStudioStepCardItem[] {
  const byId = new Map(state.steps.map(s => [s.id, s]));
  const planImage = byId.get("plan_image");
  const renderImage = byId.get("render_image");
  const planVideo = byId.get("plan_video");
  const renderVideo = byId.get("render_video");

  const latestCandidateId = state.candidates[0]?.imageId;
  const renderImageSummary =
    (renderImage?.status === "in_progress" || renderImage?.status === "error") &&
    renderImage.detail?.trim()
      ? renderImage.detail.trim()
      : state.candidates.length > 0 && latestCandidateId
        ? `已有 ${state.candidates.length} 张（#${latestCandidateId}）`
        : renderImage?.detail?.trim() || "待生成";

  const planVideoSummary =
    (planVideo?.status === "in_progress" || planVideo?.status === "error") &&
    planVideo.detail?.trim()
      ? planVideo.detail.trim()
      : state.selectedImageId
        ? `首帧 #${state.selectedImageId}${state.endImageId ? ` → #${state.endImageId}` : ""}${state.videoQuote?.durationSec ? ` · ${state.videoQuote.durationSec}s` : ""}`
        : "选图并生成";

  const renderVideoSummary =
    renderVideo?.status === "in_progress"
      ? `渲染中 #${state.videoTakeId ?? "…"}`
      : state.videoUrl
        ? state.videoAdopted
          ? `已上 V2 #${state.videoTakeId ?? ""}`
          : `待上轨 #${state.videoTakeId ?? ""}`
        : renderVideo?.status === "error" && renderVideo.detail?.trim()
          ? renderVideo.detail.trim()
          : "预览与上轨";

  return [
    {
      id: "plan_image",
      order: 1,
      title: "1. 画面规划",
      status: planImage?.status ?? "pending",
      summary: planImage?.detail?.trim() || "按剧情规划画面",
    },
    {
      id: "render_image",
      order: 2,
      title: "2. 生成图片",
      status: renderImage?.status ?? "pending",
      summary: renderImageSummary,
    },
    {
      id: "plan_video",
      order: 3,
      title: "3. 生成视频",
      status: planVideo?.status ?? "pending",
      summary: planVideoSummary,
    },
    {
      id: "render_video",
      order: 4,
      title: "4. 成片上轨",
      status: renderVideo?.status ?? "pending",
      summary: renderVideoSummary,
    },
  ];
}

export function getAdjacentStudioSteps(
  steps: readonly ShotStudioStepCardItem[],
  activeStep: SceneHookStepId
): {
  prev: ShotStudioStepCardItem | null;
  next: ShotStudioStepCardItem | null;
} {
  const idx = steps.findIndex(step => step.id === activeStep);
  if (idx === -1) return { prev: null, next: null };
  return {
    prev: idx > 0 ? steps[idx - 1]! : null,
    next: idx < steps.length - 1 ? steps[idx + 1]! : null,
  };
}

export function ShotStudioAdjacentStepCard({
  direction,
  step,
  busy = false,
  onClick,
}: {
  direction: "prev" | "next";
  step: ShotStudioStepCardItem;
  busy?: boolean;
  onClick: () => void;
}) {
  const isPrev = direction === "prev";
  const Icon = isPrev ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      data-testid={isPrev ? "studio-prev-step-card" : "studio-next-step-card"}
      data-step-id={step.id}
      disabled={busy}
      onClick={onClick}
      className="flex w-full shrink-0 items-center justify-between gap-3 rounded-xl border border-border/90 bg-background/95 px-4 py-2.5 text-left shadow-md backdrop-blur-sm transition hover:border-primary hover:bg-background disabled:opacity-50"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
          <Icon className="h-3 w-3" />
          {isPrev ? "上一步" : "下一步"}
        </span>
        <StepStatusIcon status={step.status} />
        <span className="shrink-0 text-xs font-medium text-foreground">
          {step.title}
        </span>
        <span className="min-w-0 truncate text-[11px] text-muted-foreground">
          {step.summary}
        </span>
      </div>
      <span className="shrink-0 text-[11px] text-muted-foreground">点击切换</span>
    </button>
  );
}
