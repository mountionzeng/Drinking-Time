import { useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Loader2,
  X,
} from "lucide-react";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { displayShotCode } from "@shared/shotIdentity";
import type { StoryboardFieldVersions } from "@shared/storyboardFieldVersions";
import type { ShotProgressSummary } from "../shotProgressSummary";
import type { ChatMessage } from "../types";
import type { VideoTakeAsset } from "@shared/videoAsset";

type Shot = {
  stableShotId?: string | null;
  shotIdentity?: string | null;
  shotNo: number;
  cueCode?: string | null;
  subject?: string | null;
  dialogue?: string | null;
  sound?: string | null;
  scriptText?: string | null;
  promptDraft?: string | null;
  videoPrompt?: string | null;
  videoTakes?: VideoTakeAsset[];
};

/** The existing composer is the edit box; this supplies its target and compact action entry. */
export function ShotChatInspector({
  shot,
  imageUrl,
  onClose,
  progress,
  hasActiveTodo,
  busy = false,
  planning,
  onJumpToShotTime,
  onStartKeyframePlan,
  onOpenImageProducer,
  onStartVideoBridge,
  onContinueTrailingGap,
  onPrefillChatPrompt,
}: {
  storyId: number;
  shot: Shot;
  fields: StoryboardFieldVersions;
  messages?: readonly ChatMessage[];
  videoHistory?: unknown;
  imageUrl?: string;
  archiveImages?: readonly {
    id: number;
    imageUrl: string;
    shotIdentity?: string | null;
    parentImageId?: number | null;
    assignment?: string;
    libraryShotIds?: readonly string[];
  }[];
  relatedImageIds?: readonly number[];
  selectedImageId?: number | null;
  onSelectImage?: (image: {
    imageId: number;
    imageUrl: string;
    stableShotId: string;
    shotNo: number;
  }) => void;
  onClose?: () => void;
  progress?: ShotProgressSummary | null;
  hasActiveTodo?: boolean;
  busy?: boolean;
  planning?: boolean;
  onJumpToShotTime?: () => void;
  onStartKeyframePlan?: () => void;
  onOpenImageProducer?: (refImage?: { imageId: number; imageUrl: string }) => void;
  onPlaceImageOnTimeline?: (image: { imageId: number; imageUrl: string }) => void;
  onStartVideoBridge?: () => void;
  onContinueTrailingGap?: () => void;
  onPrefillChatPrompt?: (text: string) => void;
}) {
  const [showAudioTools, setShowAudioTools] = useState(false);
  const ui = useUiText();
  const label = displayShotCode(shot);
  return (
    <section
      aria-label={ui("第 {0} 镜 · 修改与历史", [label])}
      className="mt-2 rounded-md border-l-2 border-[var(--nayin-accent)] bg-[var(--nayin-glow)] px-2.5 py-2"
    >
      <div className="flex items-start gap-2">
        {imageUrl && (
          <img
            src={imageUrl}
            alt={ui("当前镜头画面")}
            className="h-12 w-16 shrink-0 rounded object-contain"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="text-xs">
              {progress
                ? `${ui("第 {0} 镜", [label])} · ${progress.trackLabel}`
                : ui("第 {0} 镜 · 记录", [label])}
            </strong>
            {progress?.startSec != null && progress.endSec != null && (
              onJumpToShotTime ? (
                <button
                  type="button"
                  onClick={onJumpToShotTime}
                  title="定位到这一镜的时间点"
                  className="inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[10px] text-foreground/80 ring-1 ring-border/70 hover:bg-background"
                >
                  <Clock className="h-2.5 w-2.5" />
                  {progress.startSec}s–{progress.endSec}s
                </button>
              ) : (
                <span className="inline-flex items-center gap-0.5 rounded bg-background/85 px-1.5 py-0.5 font-mono text-[10px] text-foreground/80 ring-1 ring-border/70">
                  <Clock className="h-2.5 w-2.5" />
                  {progress.startSec}s–{progress.endSec}s
                </span>
              )
            )}
          </div>
          <p className="truncate text-[11px] text-muted-foreground">
            {shot.subject}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={ui("收起")}
            title={ui("收起")}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition hover:bg-background hover:text-foreground focus-visible:outline focus-visible:outline-2"
          >
            <X className="size-3" aria-hidden="true" />
            <span>{ui("收起")}</span>
          </button>
        )}
      </div>

      {progress && (() => {
        const readyFrames = progress.keyframes.readyFrames ?? [];
        const videoAdopted = progress.video.status === "adopted";
        const hasAudioAll =
          progress.tracks.hasDialogue &&
          progress.tracks.hasNarration &&
          progress.tracks.hasMusic;
        const recommendedStep: 1 | 2 | 3 | 4 | null = videoAdopted
          ? !hasAudioAll
            ? 4
            : null
          : progress.keyframes.placedCount === 0 && progress.keyframes.plannedCount === 0
            ? 1
            : progress.keyframes.placedCount === 0 && progress.keyframes.plannedCount > 0
              ? 2
              : 3;
        const stepClass = (step: 1 | 2 | 3 | 4) =>
          recommendedStep === step
            ? "flex w-full items-center justify-between gap-2 rounded border border-[var(--nayin-accent)]/70 bg-[var(--nayin-accent)]/5 px-2 py-1.5 text-left transition hover:border-[var(--nayin-accent)] hover:bg-[var(--nayin-accent)]/10 disabled:opacity-50"
            : "flex w-full items-center justify-between gap-2 rounded border border-border/60 bg-background px-2 py-1.5 text-left transition hover:border-[var(--nayin-accent)] hover:bg-muted/40 disabled:opacity-50";
        const recommendedBadge = (
          <span
            data-testid="shot-todo-recommended-badge"
            className="rounded-full bg-[var(--nayin-accent)]/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--nayin-accent)]"
          >
            当前一步
          </span>
        );
        const diagnosisAction = (() => {
          const d = progress.diagnosis;
          if (!d.actionLabel) return null;
          if (d.kind === "trailing_blank_gap" && onContinueTrailingGap) {
            return { label: d.actionLabel, onClick: onContinueTrailingGap };
          }
          if (
            (d.kind === "image_only_ready_for_video" ||
              d.kind === "candidate_video_ready") &&
            onStartVideoBridge
          ) {
            return { label: d.actionLabel, onClick: onStartVideoBridge };
          }
          if (d.kind === "planned_needs_image" && onOpenImageProducer) {
            return { label: d.actionLabel, onClick: () => onOpenImageProducer() };
          }
          if (d.kind === "empty_shot" && onStartKeyframePlan) {
            return { label: d.actionLabel, onClick: onStartKeyframePlan };
          }
          return null;
        })();
        return (
        <div
          data-testid="shot-live-progress"
          className="mt-2 space-y-2 rounded-md border border-border/60 bg-background/80 p-2 text-[11px]"
        >
          {/* Proactive context-aware shot diagnosis */}
          <div
            data-testid="shot-diagnosis-banner"
            className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 ${
              progress.diagnosis.tone === "warning"
                ? "border-amber-500/45 bg-amber-500/10"
                : progress.diagnosis.tone === "action"
                  ? "border-[var(--nayin-accent)]/45 bg-[var(--nayin-accent)]/10"
                  : progress.diagnosis.tone === "ok"
                    ? "border-emerald-500/35 bg-emerald-500/10"
                    : "border-border/60 bg-muted/40"
            }`}
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium leading-4 text-foreground">
                {progress.diagnosis.headline}
              </p>
              {progress.diagnosis.detail && (
                <p className="mt-0.5 truncate text-[10px] leading-4 text-muted-foreground">
                  {progress.diagnosis.detail}
                </p>
              )}
            </div>
            {diagnosisAction && (
              <button
                type="button"
                data-testid="shot-diagnosis-action-btn"
                disabled={busy}
                onClick={diagnosisAction.onClick}
                className="shrink-0 rounded-md bg-[var(--nayin-accent)] px-2 py-1 text-[10px] font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
              >
                {diagnosisAction.label}
              </button>
            )}
          </div>

          {/* Interactive 4-Step Shot Production Todo */}
          <div data-testid="shot-todo-steps" className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>本镜制作清单 · 点击任意一步直达对应环节</span>
            </div>

            {/* Step 1: Visual / Multi-keyframe planning */}
            {(() => {
              const done =
                videoAdopted ||
                progress.keyframes.plannedCount > 0 ||
                progress.keyframes.placedCount > 0 ||
                Boolean(hasActiveTodo);
              const isInProduction =
                done ||
                progress.video.status === "rendering" ||
                progress.video.status === "candidates_ready";
              const showPlanningSpinner =
                !isInProduction &&
                (planning !== undefined ? planning : Boolean(busy));
              return (
                <button
                  type="button"
                  data-testid="shot-todo-step-1"
                  disabled={busy || !onStartKeyframePlan}
                  onClick={() => onStartKeyframePlan?.()}
                  className={stepClass(1)}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-foreground">
                          1. 确定画面与关键帧
                        </p>
                        {recommendedStep === 1 && recommendedBadge}
                      </div>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {readyFrames.length > 0
                          ? `已确定 ${readyFrames.map(f => f.roleLabel).join(" · ")}（共 ${readyFrames.length} 张）`
                          : progress.keyframes.plannedCount > 0
                            ? `已规划 ${progress.keyframes.plannedCount} 张关键帧（已在下方展开）`
                            : videoAdopted
                              ? "已由当前上轨成片承载 · 如需重做可重新规划"
                              : "点击自动拆分本镜需要几张图，并同步时间点"}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-[var(--nayin-accent)]">
                    {showPlanningSpinner ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        规划中…
                      </>
                    ) : (
                      <>
                        {done ? "重新规划" : "进入规划"}
                        <ChevronRight className="h-3 w-3" />
                      </>
                    )}
                  </span>
                </button>
              );
            })()}

            {/* Step 2: Produce / edit images and place onto timeline */}
            {(() => {
              const placed = videoAdopted || progress.keyframes.placedCount > 0;
              const imageCount = progress.warehouseMedia.filter(
                m => m.kind === "image"
              ).length;
              return (
                <button
                  type="button"
                  data-testid="shot-todo-step-2"
                  disabled={busy || !onOpenImageProducer}
                  onClick={() => onOpenImageProducer?.()}
                  className={stepClass(2)}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {placed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-foreground">
                          2. 制作 / 改图并放上剪辑栏
                        </p>
                        {recommendedStep === 2 && recommendedBadge}
                      </div>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {readyFrames.length > 0
                          ? `已就绪：${readyFrames.map(f => `${f.roleLabel} #${f.imageId}`).join(" / ")} · 可随时改图`
                          : progress.keyframes.placedCount > 0
                            ? `剪辑栏已放 ${progress.keyframes.placedCount}/${Math.max(1, progress.keyframes.plannedCount)} 张关键帧，可随时改图`
                            : videoAdopted
                              ? "成片已上轨 · 点击可基于本镜抽帧或素材改图"
                              : imageCount > 0
                                ? `已有 ${imageCount} 张关联图，可直接点开生图/改图界面或下方点「上轨」`
                                : "点击直接打开生图/改图界面（可拖入外部参考图）"}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-[var(--nayin-accent)]">
                    {placed ? "继续改图" : "去生图/改图"}
                    <ChevronRight className="h-3 w-3" />
                  </span>
                </button>
              );
            })()}

            {/* Step 3: Bridge keyframes into video */}
            {(() => {
              const adopted = videoAdopted;
              const rendering = progress.video.status === "rendering";
              const canBridge = progress.keyframes.bridgeableGapCount > 0;
              const canMakeVideo = readyFrames.length >= 1 || canBridge;
              const isSingleImageShot =
                progress.isImageOnlyShot && readyFrames.length === 1;
              return (
                <button
                  type="button"
                  data-testid="shot-todo-step-3"
                  disabled={busy || !onStartVideoBridge}
                  onClick={() => onStartVideoBridge?.()}
                  className={stepClass(3)}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {adopted ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : rendering ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-600" />
                    ) : (
                      <Circle
                        className={`h-3.5 w-3.5 shrink-0 ${
                          recommendedStep === 3
                            ? "text-[var(--nayin-accent)]"
                            : "text-muted-foreground/70"
                        }`}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-foreground">
                          {isSingleImageShot
                            ? "3. 把当前图片做成视频"
                            : "3. 把关键帧连成视频"}
                        </p>
                        {recommendedStep === 3 && recommendedBadge}
                      </div>
                      <p className="whitespace-normal text-[10px] text-muted-foreground">
                        {adopted
                          ? progress.video.summary
                          : rendering
                            ? progress.video.summary
                            : readyFrames.length >= 2
                              ? `已识别 ${readyFrames.map(f => f.roleLabel).join(" → ")}，点击直接打开视频制作台`
                              : readyFrames.length === 1
                                ? `已识别首帧 #${readyFrames[0].imageId}，点击直接打开视频制作台`
                                : canBridge
                                  ? `已放好前后图（${progress.keyframes.bridgeableGapCount} 段），点此生成视频方案`
                                  : progress.video.status === "candidates_ready"
                                    ? `${progress.video.summary}（点此去仓库采用）`
                                    : "先放好前后 2 张关键帧，再把中间空白连成视频"}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-[var(--nayin-accent)]">
                    {adopted
                      ? "重新生成"
                      : progress.video.status === "candidates_ready"
                        ? "去采用"
                        : canMakeVideo
                          ? "进入视频方案"
                          : "去准备"}
                    <ChevronRight className="h-3 w-3" />
                  </span>
                </button>
              );
            })()}

            {/* Step 4: Dialogue / narration / music */}
            {(() => {
              const allReady = hasAudioAll;
              return (
                <div className="space-y-1">
                  <button
                    type="button"
                    data-testid="shot-todo-step-4"
                    aria-expanded={showAudioTools}
                    onClick={() => setShowAudioTools(v => !v)}
                    className={stepClass(4)}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      {allReady ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">
                          4. 核对台词 · 旁白 · 配乐
                        </p>
                        <p className="truncate text-[10px] text-muted-foreground">
                          {progress.tracks.hasDialogue ? "✓ 台词" : "缺台词"} ·{" "}
                          {progress.tracks.hasNarration ? "✓ 旁白" : "缺旁白"} ·{" "}
                          {progress.tracks.hasMusic ? "✓ 配乐" : "缺配乐"}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-[var(--nayin-accent)]">
                      {showAudioTools ? "收起" : "去调整"}
                      <ChevronRight className="h-3 w-3" />
                    </span>
                  </button>
                  {showAudioTools && (
                    <div
                      data-testid="shot-todo-step-4-actions"
                      className="flex flex-wrap items-center gap-1.5 rounded bg-muted/40 px-2 py-1.5"
                    >
                      {onPrefillChatPrompt && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onPrefillChatPrompt(
                                `把第 ${label} 镜的台词与字幕改成：`
                              )
                            }
                            className="rounded border border-border bg-background px-2 py-0.5 text-[10px] text-foreground hover:bg-muted"
                          >
                            改台词/字幕
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onPrefillChatPrompt(
                                `调整第 ${label} 镜的旁白语气或配乐氛围：`
                              )
                            }
                            className="rounded border border-border bg-background px-2 py-0.5 text-[10px] text-foreground hover:bg-muted"
                          >
                            调旁白/配乐
                          </button>
                        </>
                      )}
                      {onJumpToShotTime && (
                        <button
                          type="button"
                          onClick={onJumpToShotTime}
                          className="rounded border border-border bg-background px-2 py-0.5 text-[10px] text-foreground hover:bg-muted"
                        >
                          定位到本镜预览
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
        );
      })()}
    </section>
  );
}
