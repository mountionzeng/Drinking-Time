import { useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Film,
  Image as ImageIcon,
  Loader2,
  X,
} from "lucide-react";
import { shotConversationImages } from "../shotConversation";
import {
  openShotWarehouse,
  UNASSIGNED_MEDIA,
} from "@/features/creationEditor/warehouseShotMedia";
import { trpc } from "@/lib/trpc";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { shotChangeHistory, type ShotChange } from "@shared/shotChangeHistory";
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

/** The existing composer is the edit box; this supplies its target and saved history. */
export function ShotChatInspector({
  storyId,
  shot,
  fields,
  videoHistory,
  messages,
  imageUrl,
  onSelectImage,
  onClose,
  selectedImageId,
  archiveImages = [],
  relatedImageIds = [],
  progress,
  hasActiveTodo,
  busy = false,
  onJumpToShotTime,
  onStartKeyframePlan,
  onOpenImageProducer,
  onPlaceImageOnTimeline,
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
  const revisions = trpc.storyAgent.chatImageRevisions.useQuery(
    { storyId },
    { refetchInterval: 5000 }
  );
  const stableShotId = shot.stableShotId ?? shot.shotIdentity ?? "";
  const history = shotChangeHistory({
    storyId,
    stableShotId,
    fields,
    videoHistory,
    messages,
    images: revisions.data,
    takes: shot.videoTakes,
  });
  const label = displayShotCode(shot);
  const images = shotConversationImages(
    archiveImages,
    stableShotId,
    relatedImageIds
  );
  const allImages = new Map(
    images.map(image => [
      image.id,
      { imageId: image.id, imageUrl: image.imageUrl },
    ])
  );
  for (const revision of revisions.data ?? [])
    if (revision.stableShotId === stableShotId)
      for (const image of revision.candidates)
        allImages.set(image.imageId, image);
  const unassigned = archiveImages.filter(
    image => image.assignment === "unassigned" && !image.libraryShotIds?.length && !allImages.has(image.id)
  );
  const renderImage = (image: { imageId: number; imageUrl: string }) => (
    <figure key={image.imageId}>
      <button
        type="button"
        aria-pressed={selectedImageId === image.imageId}
        aria-label={ui("选择图片 #{0}", [image.imageId])}
        className="block w-full rounded focus-visible:outline focus-visible:outline-2 aria-pressed:ring-2 aria-pressed:ring-[var(--nayin-accent)]"
        onClick={() =>
          onSelectImage?.({ ...image, stableShotId, shotNo: shot.shotNo })
        }
      >
        <img
          src={image.imageUrl}
          alt={ui("图片 #{0}", [image.imageId])}
          loading="lazy"
          className="h-28 w-full rounded object-contain"
        />
      </button>
      <figcaption className="text-[10px] text-muted-foreground">
        #{image.imageId}
      </figcaption>
    </figure>
  );
  const renderChange = (change: ShotChange) => (
    <details key={change.id} className="border-t border-border/50 py-1.5">
      <summary className="cursor-pointer text-[11px] leading-5">
        {ui(change.title)}
        {change.revision ? ` · V${change.revision}` : ""}
        {change.snapshot && <span> · {ui("剪辑快照")}</span>}
        <span className="ml-1 text-[9px] text-muted-foreground">
          {change.at ? new Date(change.at).toLocaleString() : ui("时间未记录")}
        </span>
      </summary>
      <div className="space-y-1.5 pt-1.5 text-[11px] leading-5 whitespace-pre-wrap break-words">
        <p className="text-[10px] text-muted-foreground">
          {change.editorUserId
            ? ui("编辑者：用户 #{0}", [change.editorUserId])
            : ui("此记录未保存编辑者")}
        </p>
        {change.instruction && <p>{change.instruction}</p>}
        {change.before !== undefined && (
          <div>
            <span className="text-muted-foreground">{ui("修改前")}</span>
            <p className="opacity-60">{change.before || ui("空内容")}</p>
          </div>
        )}
        {change.after !== undefined && (
          <div>
            <span className="text-muted-foreground">
              {ui(change.before === undefined ? "保留的内容" : "修改后")}
            </span>
            <p>{change.after || ui("空内容")}</p>
          </div>
        )}
        {change.images && (
          <div className="grid grid-cols-2 gap-2">
            {change.images.map(renderImage)}
          </div>
        )}
        {change.video && (
          <figure>
            <video
              src={change.video.url}
              controls
              preload="none"
              className="max-h-40 w-full rounded"
              aria-label={ui("视频 Take {0}", [change.video.takeId])}
            />
            <figcaption>
              {ui(
                change.video.selected
                  ? "视频 Take {0} · 当前已采用"
                  : "视频 Take {0} · 可回复“采用 Take {0}”放入本镜",
                [change.video.takeId]
              )}
            </figcaption>
          </figure>
        )}
      </div>
    </details>
  );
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
                    {busy ? (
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
                      <p className="truncate text-[10px] text-muted-foreground">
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

          {/* Actionable Inline Warehouse Strip */}
          {progress.warehouseMedia.length > 0 && (
            <div
              data-testid="shot-inline-warehouse"
              className="space-y-1.5 border-t border-border/50 pt-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span>
                  本镜仓库素材（{progress.totalWarehouseCount} 项 · 点图引用）
                </span>
                <button
                  type="button"
                  disabled={!stableShotId}
                  onClick={() => openShotWarehouse(storyId, stableShotId)}
                  className="shrink-0 font-medium text-[var(--nayin-accent)] underline underline-offset-2 hover:brightness-95 disabled:opacity-40"
                >
                  在仓库展开全部
                </button>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {progress.warehouseMedia.map(item => (
                  <div
                    key={item.key}
                    className={`flex shrink-0 flex-col gap-1 rounded border bg-background p-1 ${
                      item.inUse
                        ? "border-emerald-500 ring-1 ring-emerald-500/40"
                        : "border-border"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!stableShotId}
                      onClick={() => {
                        if (item.kind === "image" && onSelectImage) {
                          onSelectImage({
                            imageId: item.id,
                            imageUrl: item.url,
                            stableShotId,
                            shotNo: shot.shotNo,
                          });
                        } else if (stableShotId) {
                          openShotWarehouse(storyId, stableShotId);
                        }
                      }}
                      title={
                        item.kind === "image"
                          ? `点击将 ${item.label} 引入对话框参考`
                          : `点击在仓库查看 ${item.label}`
                      }
                      className="group relative block overflow-hidden rounded-sm text-left disabled:opacity-60"
                    >
                      {item.kind === "image" ? (
                        <img
                          src={item.url}
                          alt={item.label}
                          loading="lazy"
                          className="h-12 w-12 rounded-sm object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 flex-col items-center justify-center rounded-sm bg-muted/70 text-[9px] text-foreground">
                          <Film className="h-3.5 w-3.5 text-muted-foreground" />
                          <span>#{item.id}</span>
                        </div>
                      )}
                      {item.inUse ? (
                        <span className="pointer-events-none absolute left-0.5 top-0.5 rounded bg-emerald-600 px-1 text-[9px] font-medium text-white">
                          使用中
                        </span>
                      ) : (
                        <span className="pointer-events-none absolute bottom-0.5 right-0.5 rounded bg-black/60 px-1 text-[9px] text-white">
                          {item.kind === "image" ? (
                            <ImageIcon className="inline h-2.5 w-2.5" />
                          ) : (
                            "视频"
                          )}
                        </span>
                      )}
                    </button>
                    {item.kind === "image" ? (
                      <div className="flex items-center gap-0.5 text-[9px]">
                        {onOpenImageProducer && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              onOpenImageProducer({
                                imageId: item.id,
                                imageUrl: item.url,
                              })
                            }
                            className="flex-1 rounded border border-border px-1 py-0.5 text-foreground hover:bg-muted disabled:opacity-40"
                          >
                            改图
                          </button>
                        )}
                        {onPlaceImageOnTimeline && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              onPlaceImageOnTimeline({
                                imageId: item.id,
                                imageUrl: item.url,
                              })
                            }
                            className="flex-1 rounded bg-[var(--nayin-accent)] px-1 py-0.5 font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
                          >
                            上轨
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!stableShotId}
                        onClick={() => openShotWarehouse(storyId, stableShotId)}
                        className="rounded border border-border px-1 py-0.5 text-[9px] text-muted-foreground hover:bg-muted disabled:opacity-40"
                      >
                        在仓库查看
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        );
      })()}
      {!progress && (
        <div className="mt-2 flex flex-col items-start gap-1 text-xs">
          <button
            type="button"
            disabled={!stableShotId}
            className="py-1 text-left underline underline-offset-4 focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
            onClick={() => openShotWarehouse(storyId, stableShotId)}
          >
            {ui("在仓库查看本镜图片 · {0} 张 / Warehouse", [allImages.size])}
          </button>
          {unassigned.length > 0 && (
            <button
              type="button"
              className="py-1 text-left text-muted-foreground underline underline-offset-4 focus-visible:outline focus-visible:outline-2"
              onClick={() => openShotWarehouse(storyId, UNASSIGNED_MEDIA)}
            >
              {ui("在仓库查看未归类图片 · {0} 张 / Warehouse", [unassigned.length])}
            </button>
          )}
        </div>
      )}
      <div className="mt-2">
        <details className="text-[11px]">
          <summary className="cursor-pointer py-1">
            {ui("当前镜头内容")}
          </summary>
          {(
            [
              ["剧本", shot.scriptText],
              ["图片要求", shot.promptDraft],
              ["视频要求", shot.videoPrompt],
              ["台词", shot.dialogue],
              ["声音", shot.sound],
            ] as const
          )
            .filter(([, text]) => text)
            .map(([title, text]) => (
              <div key={title} className="py-1">
                <span className="text-muted-foreground">{ui(title)}</span>
                <p className="whitespace-pre-wrap break-words leading-5">
                  {text}
                </p>
              </div>
            ))}
        </details>
        <p className="py-1 text-[10px] text-muted-foreground">
          {ui("修改历史 · {0} 条", [history.length])}
        </p>
        {history.slice(0, 3).map(renderChange)}
        {history.length > 3 && (
          <details>
            <summary className="cursor-pointer py-1 text-[11px]">
              {ui("更早的修改 · {0} 条", [history.length - 3])}
            </summary>
            {history.slice(3).map(renderChange)}
          </details>
        )}
        {!history.length && (
          <p className="text-[10px] text-muted-foreground">
            {ui("还没有这个镜头的修改记录。")}
          </p>
        )}
        {revisions.error && (
          <p role="status" className="text-[10px]">
            {ui("图片历史暂未读到，文字历史仍可查看。")}
          </p>
        )}
      </div>
    </section>
  );
}
