import { useState } from "react";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Circle,
  Clock,
  Film,
  ImagePlus,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  explainRenderFailure,
  summarizeSavedHookStatus,
  type KeyframeGapItem,
  type SceneHookStep,
  type SceneImageCandidate,
  type SceneVisualHookState,
  type SyncedKeyframeItem,
} from "../sceneVisualHook";

function StepIcon({ status }: { status: SceneHookStep["status"] }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />;
    case "in_progress":
      return <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--nayin-accent)]" />;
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
  syncedKeyframes = [],
  keyframeGaps = [],
  onFocusKeyframe,
  onEditKeyframe,
  onPlaceImageOnKeyframe,
  onAddKeyframe,
  onRemoveKeyframe,
  onBridgeKeyframeGap,
  onEditImagePrompt,
  onConfirmRenderImage,
  onRetryTextStyleOnly,
  onBackToEditPlan,
  onSelectCandidate,
  onEditCandidate,
  onToggleCandidateRef,
  pinnedImageIds,
  onFocusChatForFeedback,
  onParkCurrent,
  onEditVideoPrompt,
  onSelectEndFrame,
  onRederiveVideoPlan,
  onConfirmRenderVideo,
  onAcceptVideo,
  onAcceptAndNext,
  onRetryVideoPlan,
  onOpenStudioRender,
  onDismiss,
}: {
  state: SceneVisualHookState;
  busy: boolean;
  syncedKeyframes?: SyncedKeyframeItem[];
  keyframeGaps?: KeyframeGapItem[];
  onFocusKeyframe?: (clipId: string) => void;
  onEditKeyframe?: (slot: SyncedKeyframeItem) => void;
  onPlaceImageOnKeyframe?: (
    slot: SyncedKeyframeItem,
    imageId: number,
    imageUrl: string
  ) => void;
  onAddKeyframe?: () => void;
  onRemoveKeyframe?: (slot: SyncedKeyframeItem) => void;
  onBridgeKeyframeGap?: (gap: KeyframeGapItem, instruction?: string) => void;
  onEditImagePrompt: (prompt: string) => void;
  onConfirmRenderImage: () => void;
  onRetryTextStyleOnly?: () => void;
  onBackToEditPlan?: () => void;
  onSelectCandidate: (imageId: number) => void;
  onEditCandidate?: (candidate: SceneImageCandidate) => void;
  onToggleCandidateRef?: (candidate: SceneImageCandidate) => void;
  pinnedImageIds?: number[];
  onFocusChatForFeedback?: () => void;
  onParkCurrent?: () => void;
  onEditVideoPrompt: (prompt: string) => void;
  onSelectEndFrame?: (endImageId: number | null) => void;
  onRederiveVideoPlan?: () => void;
  onConfirmRenderVideo: () => void;
  onAcceptVideo?: () => void;
  onAcceptAndNext?: () => void;
  onRetryVideoPlan?: () => void;
  onOpenStudioRender?: () => void;
  onDismiss: () => void;
}) {
  const [swapPickerClipId, setSwapPickerClipId] = useState<string | null>(null);
  const [gapNotes, setGapNotes] = useState<Record<string, string>>({});
  const doneCount = state.steps.filter(s => s.status === "done").length;
  const imagePlanStep = state.steps.find(s => s.id === "plan_image");
  const renderImageStep = state.steps.find(s => s.id === "render_image");
  const videoPlanStep = state.steps.find(s => s.id === "plan_video");
  const renderVideoStep = state.steps.find(s => s.id === "render_video");

  const activeKeyframeSlot =
    syncedKeyframes.find(k => k.clipId === state.activeKeyframeClipId) ??
    syncedKeyframes[0] ??
    null;

  // Pool of existing images that can be swapped onto any keyframe slot in 1 click.
  const swappableImages = (() => {
    const map = new Map<number, { imageId: number; imageUrl: string; label: string }>();
    for (const c of state.candidates) {
      if (c.imageId && c.imageUrl) {
        map.set(c.imageId, {
          imageId: c.imageId,
          imageUrl: c.imageUrl,
          label: `候选 #${c.imageId}`,
        });
      }
    }
    for (const e of state.endFrameCandidates ?? []) {
      if (e.imageId && e.imageUrl && !map.has(e.imageId)) {
        map.set(e.imageId, e);
      }
    }
    return [...map.values()];
  })();

  return (
    <section
      aria-label="画面与视频联动 Todo"
      data-testid="scene-visual-hook-todo-card"
      className="my-2 space-y-2.5 rounded-xl border border-border bg-background/95 p-3 text-xs shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-foreground">
            {state.shotNo
              ? `第 ${String(state.shotNo).padStart(2, "0")} 镜 · 画面与视频 Todo`
              : "画面与视频 Todo"}
          </span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {doneCount} / {state.steps.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onParkCurrent && (
            <button
              type="button"
              disabled={busy}
              onClick={onParkCurrent}
              title="保留当前镜头进度，先去修改其他镜头或内容，随时可以切回继续"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <Bookmark className="h-3 w-3" />
              先改别的 · 保留进度
            </button>
          )}
          <button
            type="button"
            aria-label="关闭画面联动任务"
            disabled={busy}
            onClick={onDismiss}
            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Locked-in target frame preview + art style inheritance badge */}
      {state.shotNo && (
        <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-muted/30 p-2">
          {state.targetImageUrl ? (
            <img
              src={state.targetImageUrl}
              alt={`已定位第 ${state.shotNo} 镜画面`}
              className="h-11 w-11 shrink-0 rounded-md border border-border object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-[10px] text-muted-foreground">
              空白
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="truncate font-medium text-foreground">
              已定位：第 {String(state.shotNo).padStart(2, "0")} 镜 · {state.title}
              {state.timelineSec != null ? ` · ${state.timelineSec}s` : ""}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="rounded bg-emerald-600/10 px-1.5 py-0.5 text-[10px] text-emerald-700">
                ✓ 仅改内容 · 继承全片美术风格
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 4-step Todo checklist */}
      <ol className="space-y-1.5">
        {state.steps.map((step, idx) => (
          <li key={step.id} className="flex items-start gap-2">
            <StepIcon status={step.status} />
            <div className="min-w-0 flex-1">
              <div
                className={`leading-4 ${
                  step.status === "done"
                    ? "text-muted-foreground line-through"
                    : step.status === "in_progress" ||
                        step.status === "awaiting_confirm"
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

      {state.error && state.steps.some(s => s.status === "error") && (() => {
        const explained = explainRenderFailure(state.error);
        const isVideoError =
          state.steps.find(s => s.id === "render_video")?.status === "error";
        return (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 text-[11px]"
          >
            <div className="space-y-1">
              <p className="font-medium text-destructive">失败原因：{explained.reason}</p>
              <p className="text-muted-foreground">解决方案：{explained.solution}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={busy}
                onClick={isVideoError ? onConfirmRenderVideo : onConfirmRenderImage}
                className="rounded-md bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
              >
                {isVideoError
                  ? `重新渲染视频 (¥${(state.videoQuote?.estimatedCny ?? 0).toFixed(2)})`
                  : `打开生图界面并重渲 (¥${(state.imageQuote?.estimatedCny ?? 0.68).toFixed(2)})`}
              </button>
              {!isVideoError && explained.canRetryTextStyleOnly && onRetryTextStyleOnly && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRetryTextStyleOnly}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                >
                  仅按文字风格重渲
                </button>
              )}
              {!isVideoError && onBackToEditPlan && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onBackToEditPlan}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  返回修改方案
                </button>
              )}
              {onOpenStudioRender && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onOpenStudioRender}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  打开原有渲染界面
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Unified Image-First Keyframe Track (1:1 synced with editing timeline V2 imageClips) */}
      {syncedKeyframes.length > 0 && (
        <div
          data-testid="synced-keyframe-track"
          className="space-y-2 rounded-lg border border-border/80 bg-muted/20 p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-medium text-foreground">
                本段关键帧规划（共 {syncedKeyframes.length} 张 · 与剪辑栏实时同步）
              </p>
              {state.picturePlanReason && (
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {state.picturePlanReason}
                </p>
              )}
            </div>
            {onAddKeyframe && (
              <button
                type="button"
                disabled={busy}
                onClick={onAddKeyframe}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
              >
                <Plus className="h-3 w-3" />
                加一张关键帧
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {syncedKeyframes.map((slot, idx) => {
              const isFocused = activeKeyframeSlot?.clipId === slot.clipId;
              const gapAfter = keyframeGaps[idx];
              const isSwapping = swapPickerClipId === slot.clipId;
              return (
                <div key={slot.clipId} className="space-y-1.5">
                  <div
                    data-testid={`keyframe-slot-${slot.index}`}
                    onClick={() => onFocusKeyframe?.(slot.clipId)}
                    className={`rounded-lg border bg-background p-2 transition ${
                      isFocused
                        ? "border-[var(--nayin-accent)] ring-1 ring-[var(--nayin-accent)]"
                        : "border-border/80 hover:border-foreground/30"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {slot.imageUrl ? (
                        <img
                          src={slot.imageUrl}
                          alt={slot.label}
                          className="h-14 w-14 shrink-0 rounded-md border border-border object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-md border border-dashed border-border bg-muted/40 text-[10px] text-muted-foreground">
                          <ImagePlus className="h-3.5 w-3.5 opacity-60" />
                          <span>待放图</span>
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground">
                            {slot.label}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {slot.atSec}s
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              slot.onTimeline
                                ? "bg-emerald-500/15 text-emerald-700"
                                : "bg-amber-500/15 text-amber-700"
                            }`}
                          >
                            {slot.onTimeline
                              ? `已同步剪辑栏${slot.imageId ? ` · #${slot.imageId}` : ""}`
                              : "尚未放到剪辑栏"}
                          </span>
                        </div>
                        {slot.summary && (
                          <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                            {slot.summary}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {onPlaceImageOnKeyframe &&
                            slot.imageId &&
                            slot.imageUrl &&
                            !slot.onTimeline && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={e => {
                                  e.stopPropagation();
                                  onPlaceImageOnKeyframe(
                                    slot,
                                    slot.imageId!,
                                    slot.imageUrl!
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
                              >
                                放到剪辑栏 ({slot.atSec}s)
                              </button>
                            )}
                          {onEditKeyframe && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={e => {
                                e.stopPropagation();
                                onEditKeyframe(slot);
                              }}
                              className="inline-flex items-center gap-1 rounded bg-[var(--nayin-accent)] px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                              {slot.imageUrl ? "改这张" : "生成这张"}
                            </button>
                          )}
                          {onPlaceImageOnKeyframe && swappableImages.length > 0 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={e => {
                                e.stopPropagation();
                                setSwapPickerClipId(isSwapping ? null : slot.clipId);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                            >
                              <RefreshCw className="h-2.5 w-2.5" />
                              {slot.imageUrl ? "换一张" : "选已有图放上"}
                            </button>
                          )}
                          {onRemoveKeyframe && syncedKeyframes.length > 1 && (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`移除${slot.label}`}
                              onClick={e => {
                                e.stopPropagation();
                                onRemoveKeyframe(slot);
                              }}
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-40"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                              移除
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {isSwapping && onPlaceImageOnKeyframe && (
                      <div
                        onClick={e => e.stopPropagation()}
                        className="mt-2 space-y-1 border-t border-border/60 pt-2"
                      >
                        <p className="text-[10px] text-muted-foreground">
                          点选任意一张图，立即放到剪辑栏 {slot.atSec}s（{slot.label}）：
                        </p>
                        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                          {swappableImages.map(img => (
                            <button
                              key={img.imageId}
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                onPlaceImageOnKeyframe(slot, img.imageId, img.imageUrl);
                                setSwapPickerClipId(null);
                              }}
                              className="flex shrink-0 flex-col items-center gap-0.5 rounded border border-border bg-background p-1 hover:border-[var(--nayin-accent)] disabled:opacity-40"
                            >
                              <img
                                src={img.imageUrl}
                                alt={img.label}
                                className="h-10 w-10 rounded object-cover"
                              />
                              <span className="max-w-[56px] truncate text-[10px] text-muted-foreground">
                                #{img.imageId}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Gap-to-Video Bridge Connector (reuses editing timeline's proposeExtractedFrameTransition) */}
                  {gapAfter && onBridgeKeyframeGap && (
                    <div
                      data-testid={`keyframe-gap-${idx + 1}`}
                      className="ml-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border/80 bg-background/70 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                        <Film className="h-3 w-3 shrink-0 text-muted-foreground" />
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {gapAfter.left.atSec}s → {gapAfter.right.atSec}s
                          {gapAfter.requestedDurationSec >= 1
                            ? `（${gapAfter.requestedDurationSec}s）`
                            : `（${gapAfter.intervalSec}s）`}
                        </span>
                        {gapAfter.canBridge ? (
                          <input
                            type="text"
                            disabled={busy}
                            placeholder="可选：补充这两张图之间的动作/转场描述…"
                            value={gapNotes[gapAfter.id] ?? ""}
                            onChange={e =>
                              setGapNotes(prev => ({
                                ...prev,
                                [gapAfter.id]: e.target.value,
                              }))
                            }
                            className="min-w-[140px] flex-1 rounded border border-border/70 bg-background px-2 py-0.5 text-[11px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 focus:ring-[var(--nayin-accent)]"
                          />
                        ) : (
                          <span className="text-[10px] text-muted-foreground">
                            先放好前后两张图到剪辑栏（间隔 ≥ 1 秒），即可把这段空白连成视频
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busy || !gapAfter.canBridge}
                        onClick={() =>
                          onBridgeKeyframeGap(gapAfter, gapNotes[gapAfter.id])
                        }
                        className="shrink-0 rounded-md bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                      >
                        把这段空白连成视频
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Stage 1: Human-readable image plan + folded engineering prompt + quote confirm */}
      {imagePlanStep?.status === "awaiting_confirm" && state.imageUserSummary && (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-foreground">
              给你的画面方案
            </p>
            <p className="leading-relaxed text-foreground/90">
              {state.imageUserSummary}
            </p>
          </div>
          {state.imagePrompt && (
            <details className="text-[11px] text-muted-foreground">
              <summary className="cursor-pointer hover:text-foreground">
                查看 / 微调底层生图提示词（已带渲染前信息包）
              </summary>
              <textarea
                rows={4}
                aria-label="底层生图提示词"
                disabled={busy}
                value={state.imagePrompt}
                onChange={e => onEditImagePrompt(e.target.value)}
                className="mt-1.5 w-full resize-none rounded border border-border bg-background p-2 text-[11px] leading-relaxed text-foreground focus:outline-none focus:ring-1 focus:ring-[var(--nayin-accent)]"
              />
            </details>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              预计出图 {state.imageQuote?.candidateCount ?? 4} 张 · ¥
              {(state.imageQuote?.estimatedCny ?? 0.68).toFixed(2)}
            </span>
            <div className="flex items-center gap-1.5">
              {onOpenStudioRender && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onOpenStudioRender}
                  className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  打开渲染界面
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={onDismiss}
                className="rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-muted disabled:opacity-40"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onConfirmRenderImage}
                className="rounded-md bg-[var(--nayin-accent)] px-3 py-1 text-xs font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
              >
                打开生图界面 (¥{(state.imageQuote?.estimatedCny ?? 0.68).toFixed(2)})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage 2: Candidate image selection — pin as chat icon, edit on image, use directly, rethink in chat, or park */}
      {state.candidates.length > 0 && (
        <div className="space-y-2 border-t border-border/70 pt-2">
          <p className="text-[11px] font-medium text-foreground">
            {renderImageStep?.status === "in_progress"
              ? "正在生成新一轮候选图，完成后自动更新下方列表…"
              : state.selectedImageId
                ? `已选中候选图 #${state.selectedImageId}`
                : "点图可变成对话框小图标（可跨镜多选提取元素），点「改这张」直接改图，点「用这张」推导视频"}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {state.candidates.map(cand => {
              const selected = state.selectedImageId === cand.imageId;
              const pinned = Boolean(pinnedImageIds?.includes(cand.imageId));
              return (
                <div
                  key={cand.imageId}
                  className={`group overflow-hidden rounded-lg border bg-background transition ${
                    selected || pinned
                      ? "border-[var(--nayin-accent)] ring-2 ring-[var(--nayin-accent)]"
                      : "border-border hover:border-foreground/40"
                  }`}
                >
                  <button
                    type="button"
                    disabled={busy}
                    title="点击这张图，加入下方对话框小图标（可多选组合提取元素）"
                    onClick={() =>
                      onToggleCandidateRef
                        ? onToggleCandidateRef(cand)
                        : onEditCandidate
                          ? onEditCandidate(cand)
                          : onSelectCandidate(cand.imageId)
                    }
                    className="relative block w-full overflow-hidden text-left disabled:opacity-60"
                  >
                    <img
                      src={cand.imageUrl}
                      alt={`候选图 ${cand.index + 1}`}
                      className="aspect-square w-full object-cover transition group-hover:scale-[1.02]"
                    />
                    {cand.isNew && (
                      <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm">
                        新图
                      </span>
                    )}
                    <span
                      className={`pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-white ${
                        pinned ? "bg-[var(--nayin-accent)]" : "bg-black/60 opacity-90 group-hover:opacity-100"
                      }`}
                    >
                      <Pencil className="h-2.5 w-2.5" />
                      {pinned ? "✓ 已入对话框" : "点图引用"}
                    </span>
                  </button>
                  <div className="space-y-1 px-2 py-1.5 text-[11px]">
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>
                        第 {cand.index + 1} 张 · #{cand.imageId}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {activeKeyframeSlot && onPlaceImageOnKeyframe ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onPlaceImageOnKeyframe(
                              activeKeyframeSlot,
                              cand.imageId,
                              cand.imageUrl
                            )
                          }
                          className="flex-1 rounded bg-[var(--nayin-accent)] px-1.5 py-1 text-center text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                        >
                          放到第 {activeKeyframeSlot.index} 张 ({activeKeyframeSlot.atSec}s)
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onSelectCandidate(cand.imageId)}
                          className="flex-1 rounded bg-[var(--nayin-accent)] px-1.5 py-1 text-center text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                        >
                          {selected ? "已选" : "用这张"}
                        </button>
                      )}
                      {onEditCandidate && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onEditCandidate(cand)}
                          className="rounded border border-border bg-background px-1.5 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                        >
                          改这张
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {renderImageStep?.status === "awaiting_confirm" && (
            <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/35 p-2 text-[11px]">
              <p className="leading-relaxed text-muted-foreground">
                都不满意或有新想法？直接到下方对话框说出想怎么改（例如「第 2 张加点硝烟」或「都不满意，要双方冲锋对打的感觉」），我会帮你重新梳理方案。
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {onFocusChatForFeedback && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onFocusChatForFeedback}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                  >
                    <MessageSquare className="h-3 w-3" />
                    都不满意 · 去对话框说想法
                  </button>
                )}
                {onParkCurrent && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onParkCurrent}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                  >
                    <Bookmark className="h-3 w-3" />
                    先改别的 · 保留进度
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stage 3: Start/End frame pair + Human-readable video plan + folded engineering prompt + quote confirm */}
      {videoPlanStep?.status === "awaiting_confirm" && state.videoUserSummary && (
        <div className="space-y-2.5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
          {/* Start -> End frame preview & switcher */}
          <div className="space-y-1.5 rounded-md border border-border/70 bg-background/80 p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                首尾参考帧（AI 按两张图推导情节衔接）
              </span>
              {onRederiveVideoPlan && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRederiveVideoPlan}
                  className="text-[11px] font-medium text-[var(--nayin-accent)] hover:underline disabled:opacity-40"
                >
                  结合首尾帧重推方案
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded border border-border/60 bg-muted/30 p-1">
                {(state.startImageUrl || state.candidates.find(c => c.imageId === state.selectedImageId)?.imageUrl) ? (
                  <img
                    src={state.startImageUrl || state.candidates.find(c => c.imageId === state.selectedImageId)?.imageUrl}
                    alt="首帧"
                    className="h-11 w-11 shrink-0 rounded object-cover"
                  />
                ) : null}
                <div className="min-w-0">
                  <div className="text-[10px] font-medium text-foreground">首帧</div>
                  <div className="truncate text-[10px] text-muted-foreground">#{state.selectedImageId}</div>
                </div>
              </div>
              <span className="shrink-0 text-xs font-semibold text-muted-foreground">→</span>
              <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded border border-border/60 bg-muted/30 p-1">
                {state.endImageUrl ? (
                  <img
                    src={state.endImageUrl}
                    alt="尾帧"
                    className="h-11 w-11 shrink-0 rounded object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded bg-muted text-[10px] text-muted-foreground">
                    自由
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[10px] font-medium text-foreground">尾帧</div>
                  <div className="truncate text-[10px] text-muted-foreground">
                    {state.endImageId ? `#${state.endImageId}` : "不锁尾帧"}
                  </div>
                </div>
              </div>
            </div>
            {onSelectEndFrame && (state.endFrameCandidates?.length ?? 0) > 0 && (
              <div className="space-y-1 pt-0.5">
                <span className="text-[10px] text-muted-foreground">
                  点击切换尾帧（切换后自动按首尾两图重推情节与运镜）：
                </span>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSelectEndFrame(null)}
                    className={`shrink-0 rounded border px-2 py-1 text-[10px] transition ${
                      !state.endImageId
                        ? "border-primary bg-primary/10 font-medium text-primary"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    单首帧
                  </button>
                  {(state.endFrameCandidates ?? []).map(cand => {
                    const active = state.endImageId === cand.imageId;
                    return (
                      <button
                        key={cand.imageId}
                        type="button"
                        disabled={busy}
                        onClick={() => onSelectEndFrame(cand.imageId)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded border p-0.5 pr-1.5 text-[10px] transition ${
                          active
                            ? "border-primary bg-primary/10 font-medium text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <img src={cand.imageUrl} alt={cand.label} className="h-6 w-6 rounded object-cover" />
                        <span className="max-w-[78px] truncate">{cand.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-foreground">
              给你的视频运镜方案（{state.videoQuote?.durationSec ?? 5}s{state.endImageId ? " · 首尾帧衔接" : " · 单首帧"}）
            </p>
            <p className="leading-relaxed text-foreground/90">
              {state.videoUserSummary}
            </p>
          </div>
          {state.videoPrompt && (
            <details className="text-[11px] text-muted-foreground">
              <summary className="cursor-pointer hover:text-foreground">
                查看 / 微调底层视频提示词（已带渲染前信息包）
              </summary>
              <textarea
                rows={4}
                aria-label="底层视频提示词"
                disabled={busy}
                value={state.videoPrompt}
                onChange={e => onEditVideoPrompt(e.target.value)}
                className="mt-1.5 w-full resize-none rounded border border-border bg-background p-2 text-[11px] leading-relaxed text-foreground focus:outline-none focus:ring-1 focus:ring-[var(--nayin-accent)]"
              />
            </details>
          )}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              视频渲染预计 ¥
              {(state.videoQuote?.estimatedCny ?? 0).toFixed(2)}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirmRenderVideo}
              className="rounded-md bg-[var(--nayin-accent)] px-3 py-1 text-xs font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
            >
              确认渲染视频 (¥{(state.videoQuote?.estimatedCny ?? 0).toFixed(2)})
            </button>
          </div>
        </div>
      )}

      {/* Stage 4: Rendered video preview & review (accept, refine motion, or park) */}
      {state.videoUrl && renderVideoStep?.status !== "in_progress" && (
        <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2.5">
          <p className="text-[11px] font-medium text-foreground">
            {state.videoAdopted
              ? `✓ 已确认放入剪辑栏 V2 上层轨（Take #${state.videoTakeId}）`
              : `V2 新镜头视频已生成（Take #${state.videoTakeId}），请预览确认`}
          </p>
          <video
            src={state.videoUrl}
            controls
            playsInline
            className="w-full rounded-lg border border-border bg-black"
          />
          {state.videoAdopted ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={busy}
                onClick={onDismiss}
                className="rounded-md bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
              >
                完成 · 查看下一步建议
              </button>
              {onRetryVideoPlan && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRetryVideoPlan}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                >
                  仍想微调运镜重渲
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {onAcceptAndNext && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAcceptAndNext}
                  className="rounded-md bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                >
                  确认放入剪辑栏 · 改下一镜
                </button>
              )}
              {onAcceptVideo && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAcceptVideo}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                >
                  仅确认放入剪辑栏
                </button>
              )}
              {onRetryVideoPlan && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRetryVideoPlan}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-muted disabled:opacity-40"
                >
                  不满意 · 调运镜重渲
                </button>
              )}
              {onParkCurrent && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onParkCurrent}
                  className="rounded-md border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
                >
                  先改别的 · 保留进度
                </button>
              )}
            </div>
          )}
        </div>
      )}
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
