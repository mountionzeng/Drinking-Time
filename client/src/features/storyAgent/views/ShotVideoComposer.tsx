import { useEffect, useMemo, useRef, useState } from "react";
import { Film, Loader2, Sparkles, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatComputeQuote } from "@shared/computeMoney";
import { extractSpatialRelationsGuidance } from "@shared/shotSceneDirection";
import {
  cameraPlanMatchesFrames,
  estimateShotVideoCameraPlanCost,
  normalizeShotVideoCameraPlan,
  orderedShotVideoFrameIds,
  type ShotVideoCameraPlan,
} from "@shared/shotVideoCameraPlan";
import { getVideoModelCapability } from "@shared/videoModelCapabilities";
import type { TimelineImageStoryContext } from "@shared/storyArcTimeline";
import { estimateViduQ2TransitionCny } from "@shared/videoRenderCost";
import type { KeyframeGapItem } from "../sceneVisualHook";
import {
  clampShotVideoDuration,
  estimateShotVideoComposerCost,
  loadShotVideoDraft,
  saveShotVideoDraft,
  videoComposerDraftStorageKey,
  type ShotVideoAssetImage,
  type ShotVideoGapModel,
  type ShotVideoRenderMode,
  type ShotVideoTakeItem,
} from "./shotVideoDraft";

export type ShotVideoComposerRequest = {
  storyId: number;
  stableShotId?: string;
  label: string;
  timelineSec?: number | null;
  storyContext?: TimelineImageStoryContext;
  spatialBlocking?: {
    confirmedScene?: string;
    observedIssues?: string[];
  };
  images: ShotVideoAssetImage[];
  takes: ShotVideoTakeItem[];
  initialStartImageId?: number | null;
  initialEndImageId?: number | null;
  initialMiddleImageIds?: number[];
  initialPrompt?: string;
  initialSummary?: string;
  initialCameraPlan?: ShotVideoCameraPlan;
  initialDurationSec?: number;
  initialRenderMode?: ShotVideoRenderMode;
  rendering?: boolean;
  renderingTakeId?: number;
  currentVideoUrl?: string | null;
  currentVideoTakeId?: number;
  currentVideoAdopted?: boolean;
  keyframeGaps?: KeyframeGapItem[];
  existingGapTakes?: Record<string, { takeId: number; stableShotId: string }>;
  gapRenderStatus?: Record<
    string,
    { status: "rendering" | "applied" | "error"; message?: string; takeId?: number }
  >;
  busy?: boolean;
  error?: string | null;
  language?: string;
};

export type ShotVideoComposerSubmitPayload = {
  startImageId: number;
  endImageId: number | null;
  middleReferenceFrames: Array<{ imageId: number; imageUrl: string }>;
  prompt: string;
  cameraPlan?: ShotVideoCameraPlan;
  durationSec: number;
  renderMode: ShotVideoRenderMode;
};

type FrameSlotKey = "start" | "middle" | "end";

export function ShotVideoComposer({
  request,
  onClose,
  onSubmit,
  onDerivePlan,
  onAcceptCurrentVideo,
  onAdoptTake,
  onRenderGapDirectly,
  onChangeGapDuration,
}: {
  request: ShotVideoComposerRequest;
  onClose: () => void;
  onSubmit: (payload: ShotVideoComposerSubmitPayload) => void;
  onDerivePlan?: (params: {
    startImageId: number;
    endImageId: number | null;
    middleImageIds: number[];
    durationSec: number;
    renderMode: ShotVideoRenderMode;
    userContent?: string;
  }) => Promise<{
    videoUserSummary?: string;
    videoPrompt?: string;
    cameraPlan?: ShotVideoCameraPlan;
    durationSec?: number;
  } | null>;
  onAcceptCurrentVideo?: () => void;
  onAdoptTake?: (takeId: number, durationSec: number) => void;
  onRenderGapDirectly?: (
    gap: KeyframeGapItem,
    options: { instruction?: string; modelEngine: ShotVideoGapModel }
  ) => void;
  onChangeGapDuration?: (gap: KeyframeGapItem, durationSec: number) => void;
}) {
  const zh = (request.language ?? "zh-CN").toLowerCase().startsWith("zh");
  const t = (cn: string, en: string) => (zh ? cn : en);

  const draftKey = useMemo(
    () => videoComposerDraftStorageKey(request.storyId, request.stableShotId, request.label),
    [request.storyId, request.stableShotId, request.label]
  );
  const savedDraftRef = useRef<ReturnType<typeof loadShotVideoDraft> | undefined>(undefined);
  if (savedDraftRef.current === undefined) {
    savedDraftRef.current = loadShotVideoDraft(draftKey);
  }
  const saved = savedDraftRef.current;

  const imageMap = useMemo(
    () => new Map(request.images.map(img => [img.imageId, img])),
    [request.images]
  );

  const validId = (id: number | null | undefined) =>
    id && imageMap.has(id) ? id : null;

  const [startImageId, setStartImageId] = useState<number | null>(() =>
    validId(request.initialStartImageId) ?? validId(saved?.startImageId) ?? request.images[0]?.imageId ?? null
  );
  const [endImageId, setEndImageId] = useState<number | null>(() =>
    request.initialEndImageId !== undefined
      ? validId(request.initialEndImageId)
      : validId(saved?.endImageId)
  );
  const [middleImageIds, setMiddleImageIds] = useState<number[]>(() => {
    const base =
      request.initialMiddleImageIds !== undefined
        ? request.initialMiddleImageIds
        : saved?.middleImageIds ?? [];
    return [...new Set(base.filter(id => imageMap.has(id)))].slice(0, 2);
  });
  const [activeSlot, setActiveSlot] = useState<FrameSlotKey>("start");
  const [userContent, setUserContent] = useState<string>(
    () => saved?.userContent?.trim() || request.initialSummary?.trim() || ""
  );
  const [compiledPrompt, setCompiledPrompt] = useState<string>(
    () => request.initialPrompt?.trim() || saved?.prompt || ""
  );
  const [cameraPlan, setCameraPlan] = useState<ShotVideoCameraPlan | null>(
    () => request.initialCameraPlan ?? saved?.cameraPlan ?? null
  );
  const [needsRederive, setNeedsRederive] = useState<boolean>(
    () => !Boolean(request.initialPrompt?.trim() || saved?.prompt?.trim())
  );
  const [renderMode, setRenderMode] = useState<ShotVideoRenderMode>(
    () => request.initialRenderMode ?? saved?.renderMode ?? "economy"
  );
  const [durationSec, setDurationSec] = useState<number>(() =>
    clampShotVideoDuration(
      request.initialDurationSec ?? saved?.durationSec ?? 5,
      request.initialRenderMode ?? saved?.renderMode ?? "economy"
    )
  );
  const [deriving, setDeriving] = useState(false);
  const [deriveError, setDeriveError] = useState("");
  const [draftStatus, setDraftStatus] = useState(() =>
    saved ? t("已自动恢复草稿", "Draft restored") : ""
  );
  const [rightTab, setRightTab] = useState<"images" | "takes">("images");
  const [search, setSearch] = useState("");
  const [gapNotes, setGapNotes] = useState<Record<string, string>>({});
  const [gapModels, setGapModels] = useState<Record<string, ShotVideoGapModel>>({});
  const [gapDurationDrafts, setGapDurationDrafts] = useState<Record<string, string>>({});
  const [confirmingGapId, setConfirmingGapId] = useState<string | null>(null);
  const skipFirstSaveRef = useRef(true);
  const userEditedTextRef = useRef(false);

  // Backfill async AI derivation results when the composer opens immediately before the plan finishes.
  useEffect(() => {
    if (userEditedTextRef.current) return;
    if (!userContent.trim() && request.initialSummary?.trim()) {
      setUserContent(request.initialSummary.trim());
    }
    if (!compiledPrompt.trim() && request.initialPrompt?.trim()) {
      setCompiledPrompt(request.initialPrompt.trim());
      setNeedsRederive(false);
    }
    if (!cameraPlan && request.initialCameraPlan?.segments?.length) {
      setCameraPlan(request.initialCameraPlan);
    }
  }, [
    request.initialSummary,
    request.initialPrompt,
    request.initialCameraPlan,
    userContent,
    compiledPrompt,
    cameraPlan,
  ]);

  const persistDraft = () =>
    saveShotVideoDraft(draftKey, {
      startImageId,
      endImageId,
      middleImageIds,
      userContent,
      prompt: compiledPrompt,
      ...(cameraPlan ? { cameraPlan } : {}),
      durationSec,
      renderMode,
    });
  const persistRef = useRef(persistDraft);
  persistRef.current = persistDraft;

  useEffect(() => {
    if (skipFirstSaveRef.current) {
      skipFirstSaveRef.current = false;
      return;
    }
    if (persistDraft()) {
      setDraftStatus(t("草稿已自动保存", "Draft auto-saved"));
    }
  }, [
    draftKey,
    startImageId,
    endImageId,
    middleImageIds,
    userContent,
    compiledPrompt,
    cameraPlan,
    durationSec,
    renderMode,
  ]);

  useEffect(() => {
    const onUnload = () => {
      persistRef.current();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  const startImg = startImageId ? imageMap.get(startImageId) : undefined;
  const endImg = endImageId ? imageMap.get(endImageId) : undefined;
  const middleImgs = middleImageIds
    .map(id => imageMap.get(id))
    .filter((img): img is ShotVideoAssetImage => Boolean(img));

  const spatialGuidance = useMemo(() => {
    const combinedText = [
      request.spatialBlocking?.confirmedScene,
      request.storyContext?.dialogue,
      startImg?.description,
      endImg?.description,
      userContent,
      compiledPrompt,
    ]
      .filter(Boolean)
      .join("\n");
    return extractSpatialRelationsGuidance(combinedText);
  }, [
    request.spatialBlocking?.confirmedScene,
    request.storyContext?.dialogue,
    startImg?.description,
    endImg?.description,
    userContent,
    compiledPrompt,
  ]);

  const orderedFrameIds = useMemo(
    () =>
      startImageId
        ? orderedShotVideoFrameIds({ startImageId, middleImageIds, endImageId })
        : [],
    [startImageId, middleImageIds, endImageId]
  );

  const activeCameraPlan = useMemo<ShotVideoCameraPlan | null>(() => {
    if (!orderedFrameIds.length) return null;
    if (cameraPlan && cameraPlanMatchesFrames(cameraPlan, orderedFrameIds)) {
      return cameraPlan;
    }
    if (orderedFrameIds.length >= 3) {
      return normalizeShotVideoCameraPlan(
        null,
        orderedFrameIds,
        durationSec,
        compiledPrompt || userContent
      );
    }
    return null;
  }, [cameraPlan, orderedFrameIds, durationSec, compiledPrompt, userContent]);

  const multiSegmentQuote = useMemo(() => {
    if (!activeCameraPlan || activeCameraPlan.segments.length < 2) return null;
    return estimateShotVideoCameraPlanCost({
      segments: activeCameraPlan.segments,
      renderMode,
    });
  }, [activeCameraPlan, renderMode]);

  const modelCap = useMemo(() => getVideoModelCapability(renderMode), [renderMode]);
  const maxSelectableDuration = multiSegmentQuote
    ? Math.max(16, modelCap.maxDurationSec)
    : modelCap.maxDurationSec;

  const quote = useMemo(
    () =>
      multiSegmentQuote
        ? {
            durationSec: multiSegmentQuote.totalDurationSec,
            estimatedCny: multiSegmentQuote.totalEstimatedCny,
            label: multiSegmentQuote.label,
          }
        : estimateShotVideoComposerCost({
            durationSec: Math.min(durationSec, modelCap.maxDurationSec),
            renderMode,
          }),
    [multiSegmentQuote, durationSec, renderMode, modelCap.maxDurationSec]
  );

  const bridgeableGaps = useMemo(
    () => (request.keyframeGaps ?? []).filter(g => g.canBridge && g.left.imageId && g.right.imageId),
    [request.keyframeGaps]
  );

  const visibleImages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return request.images;
    return request.images.filter(img =>
      `#${img.imageId} ${img.label} ${img.description}`.toLowerCase().includes(q)
    );
  }, [request.images, search]);

  const visibleTakes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return request.takes;
    return request.takes.filter(take =>
      `#${take.id} ${take.prompt ?? ""} ${take.status}`.toLowerCase().includes(q)
    );
  }, [request.takes, search]);

  const assignImageToActiveSlot = (img: ShotVideoAssetImage) => {
    if (activeSlot === "start") {
      setStartImageId(img.imageId);
      if (endImageId === img.imageId) setEndImageId(null);
      setMiddleImageIds(prev => prev.filter(id => id !== img.imageId));
      setNeedsRederive(true);
      return;
    }
    if (activeSlot === "end") {
      setEndImageId(img.imageId);
      setMiddleImageIds(prev => prev.filter(id => id !== img.imageId));
      setNeedsRederive(true);
      return;
    }
    if (img.imageId === startImageId || img.imageId === endImageId) return;
    setMiddleImageIds(prev => {
      if (prev.includes(img.imageId)) return prev;
      setNeedsRederive(true);
      return [...prev, img.imageId].slice(-2);
    });
  };

  const roleBadgeFor = (imageId: number): string | null => {
    if (startImageId === imageId) return t("首帧", "Start");
    if (endImageId === imageId) return t("尾帧", "End");
    const midIdx = middleImageIds.indexOf(imageId);
    if (midIdx >= 0) return t(`中间${midIdx + 1}`, `Mid ${midIdx + 1}`);
    return null;
  };

  const handleDerive = async () => {
    if (!onDerivePlan || !startImageId || deriving) return;
    setDeriving(true);
    setDeriveError("");
    try {
      const result = await onDerivePlan({
        startImageId,
        endImageId,
        middleImageIds,
        durationSec,
        renderMode,
        userContent: userContent.trim() || undefined,
      });
      if (result) {
        if (result.videoUserSummary) setUserContent(result.videoUserSummary);
        if (result.videoPrompt) setCompiledPrompt(result.videoPrompt);
        if (result.cameraPlan) setCameraPlan(result.cameraPlan);
        if (result.durationSec) setDurationSec(clampShotVideoDuration(result.durationSec, renderMode));
        setNeedsRederive(false);
      }
    } catch (err) {
      setDeriveError(err instanceof Error ? err.message : t("推导失败，请手动填写运镜描述", "Derivation failed"));
    } finally {
      setDeriving(false);
    }
  };

  const handleClose = () => {
    persistDraft();
    onClose();
  };

  const effectiveFinalPrompt = compiledPrompt.trim() || userContent.trim();

  const handleSubmit = () => {
    if (!startImageId || !effectiveFinalPrompt || request.busy || request.rendering) return;
    persistDraft();
    onSubmit({
      startImageId,
      endImageId,
      middleReferenceFrames: middleImgs.map(img => ({
        imageId: img.imageId,
        imageUrl: img.imageUrl,
      })),
      prompt: effectiveFinalPrompt,
      ...(activeCameraPlan ? { cameraPlan: activeCameraPlan } : {}),
      durationSec: quote.durationSec,
      renderMode,
    });
  };

  const slotLabel =
    activeSlot === "start"
      ? t("首帧", "Start")
      : activeSlot === "end"
        ? t("尾帧", "End")
        : t("中间参考", "Middle ref");

  const modelLabel = modelCap.label;
  const observedIssues = request.spatialBlocking?.observedIssues ?? [];
  const canSubmit = Boolean(startImageId && effectiveFinalPrompt && !request.busy && !request.rendering);

  return (
    <Dialog open onOpenChange={open => { if (!open) handleClose(); }}>
      <DialogContent
        data-testid="shot-video-composer-dialog"
        className="z-[160] flex max-h-[92dvh] flex-col gap-4 overflow-hidden bg-background sm:max-w-5xl"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>
            {t("镜头视频制作台", "Shot Video Studio")}
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              {request.label}
              {request.timelineSec != null ? ` · ${request.timelineSec}s` : ""}
            </span>
          </DialogTitle>
          <DialogDescription className="leading-5">
            {t(
              "选定首帧/尾帧与运镜后统一报价生成；右侧可直接点图入槽或预览已有成片。",
              "Choose start/end frames and motion, confirm quote, and generate. Click library images on the right to assign slots."
            )}
            {draftStatus ? (
              <span className="ml-1.5 inline-block text-muted-foreground/80">· {draftStatus}</span>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto md:grid-cols-[minmax(0,1fr)_300px] md:overflow-hidden">
          {/* Left column: 4 structured steps */}
          <section className="min-w-0 space-y-3.5 md:min-h-0 md:overflow-y-auto md:pr-1">
            {/* Step 1: Story context & spatial blocking */}
            {(request.storyContext && (request.storyContext.dialogue || request.storyContext.emotion || request.storyContext.intentSummary)) ||
            request.spatialBlocking?.confirmedScene ||
            observedIssues.length > 0 ||
            spatialGuidance.summaryLines.length > 0 ? (
              <div className="space-y-1.5 rounded-lg border border-border/80 bg-muted/30 px-3 py-2 text-xs">
                {request.storyContext && (request.storyContext.dialogue || request.storyContext.emotion) && (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
                      <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                        {request.storyContext.timeRangeLabel}
                      </span>
                      <span className="rounded bg-background/80 px-1.5 py-0.5 font-medium text-foreground/85">
                        {request.storyContext.beat}
                      </span>
                      <span className="rounded bg-background/80 px-1.5 py-0.5">
                        {request.storyContext.emotion} · {request.storyContext.intensity}/100 · {request.storyContext.trend}
                      </span>
                    </div>
                    {request.storyContext.dialogue && (
                      <p className="line-clamp-2 text-[11px] leading-4 text-foreground/90">
                        <span className="text-muted-foreground">{t("台词：", "Dialogue: ")}</span>
                        {request.storyContext.dialogue}
                      </p>
                    )}
                    {request.storyContext.pacingHint && (
                      <p className="line-clamp-1 text-[10.5px] text-muted-foreground">
                        {request.storyContext.pacingHint}
                      </p>
                    )}
                  </div>
                )}
                {(observedIssues.length > 0 ||
                  request.spatialBlocking?.confirmedScene ||
                  spatialGuidance.summaryLines.length > 0) && (
                  <details className="border-t border-border/50 pt-1 text-[11px]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-foreground/85">
                      <span>{t("人-物空间调度（朝向 · 距离 · 动作）", "Spatial blocking")}</span>
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-normal text-primary">
                        {observedIssues.length > 0
                          ? t(`${observedIssues.length} 处朝向待纠偏`, `${observedIssues.length} issue(s)`)
                          : t("已自动注入视频分析", "Auto-injected")}
                      </span>
                    </summary>
                    <ul className="mt-1.5 space-y-0.5 pl-4 text-[10.5px] leading-4 text-muted-foreground list-disc">
                      {observedIssues.map((issue, idx) => (
                        <li key={`issue-${idx}`} className="text-amber-700 dark:text-amber-300">
                          {issue}
                        </li>
                      ))}
                      {request.spatialBlocking?.confirmedScene && (
                        <li className="text-foreground/85">
                          {t("已确认调度：", "Confirmed: ")}
                          {request.spatialBlocking.confirmedScene}
                        </li>
                      )}
                      {spatialGuidance.summaryLines.map((line, idx) => (
                        <li key={`rule-${idx}`}>{line}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ) : null}

            {/* Step 2: Keyframe slots (Start / Middle / End) */}
            <div className="space-y-2 rounded-lg border border-border/80 bg-background/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">
                  {t("关键帧排布", "Keyframe slots")}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {t(`点击右侧图片将填入：${slotLabel}`, `Clicking right library assigns: ${slotLabel}`)}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {/* Start slot */}
                <button
                  type="button"
                  data-testid="video-slot-start"
                  onClick={() => setActiveSlot("start")}
                  className={`flex min-w-0 flex-col gap-1.5 rounded-lg border p-2 text-left transition ${
                    activeSlot === "start"
                      ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30"
                      : "border-border/80 bg-muted/20 hover:border-border"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-foreground">{t("首帧（必选）", "Start frame")}</span>
                    {startImg && (
                      <span className="font-mono text-[10px] text-muted-foreground">#{startImg.imageId}</span>
                    )}
                  </div>
                  {startImg ? (
                    <div className="flex items-start gap-2">
                      <img
                        src={startImg.imageUrl}
                        alt={startImg.label}
                        className="h-12 w-12 shrink-0 rounded object-cover"
                      />
                      <p className="line-clamp-3 text-[10.5px] leading-3.5 text-muted-foreground">
                        {startImg.description || startImg.label}
                      </p>
                    </div>
                  ) : (
                    <p className="py-3 text-center text-[10.5px] text-muted-foreground">
                      {t("点右侧图片设为首帧", "Click image to set start")}
                    </p>
                  )}
                </button>

                {/* Middle reference slots */}
                <div
                  data-testid="video-slot-middle"
                  onClick={() => setActiveSlot("middle")}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveSlot("middle");
                    }
                  }}
                  className={`flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border p-2 text-left transition ${
                    activeSlot === "middle"
                      ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30"
                      : "border-border/80 bg-muted/20 hover:border-border"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-foreground">
                      {t(`中间参考（${middleImgs.length}/2）`, `Middle (${middleImgs.length}/2)`)}
                    </span>
                  </div>
                  {middleImgs.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {middleImgs.map(img => (
                        <div
                          key={img.imageId}
                          className="relative flex items-center gap-1 rounded border border-border/70 bg-background pr-1"
                        >
                          <img
                            src={img.imageUrl}
                            alt={img.label}
                            className="h-10 w-10 rounded-l object-cover"
                          />
                          <span className="font-mono text-[10px] text-muted-foreground">#{img.imageId}</span>
                          <button
                            type="button"
                            aria-label={t(`移除中间参考 #${img.imageId}`, `Remove #${img.imageId}`)}
                            onClick={e => {
                              e.stopPropagation();
                              setMiddleImageIds(prev => prev.filter(id => id !== img.imageId));
                              setNeedsRederive(true);
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="py-3 text-center text-[10.5px] text-muted-foreground">
                      {t("可选：点此后再选过渡帧", "Optional intermediate refs")}
                    </p>
                  )}
                </div>

                {/* End slot */}
                <div
                  data-testid="video-slot-end"
                  onClick={() => setActiveSlot("end")}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveSlot("end");
                    }
                  }}
                  className={`flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border p-2 text-left transition ${
                    activeSlot === "end"
                      ? "border-primary bg-primary/[0.04] ring-1 ring-primary/30"
                      : "border-border/80 bg-muted/20 hover:border-border"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-foreground">{t("尾帧（可选）", "End frame")}</span>
                    {endImg && (
                      <span className="flex items-center gap-1">
                        <span className="font-mono text-[10px] text-muted-foreground">#{endImg.imageId}</span>
                        <button
                          type="button"
                          aria-label={t("清除尾帧", "Clear end frame")}
                          onClick={e => {
                            e.stopPropagation();
                            setEndImageId(null);
                            setNeedsRederive(true);
                          }}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    )}
                  </div>
                  {endImg ? (
                    <div className="flex items-start gap-2">
                      <img
                        src={endImg.imageUrl}
                        alt={endImg.label}
                        className="h-12 w-12 shrink-0 rounded object-cover"
                      />
                      <p className="line-clamp-3 text-[10.5px] leading-3.5 text-muted-foreground">
                        {endImg.description || endImg.label}
                      </p>
                    </div>
                  ) : (
                    <p className="py-3 text-center text-[10.5px] text-muted-foreground">
                      {t("不选则按单首帧演进", "Single start-frame mode")}
                    </p>
                  )}
                </div>
              </div>

              {/* Migrated timeline keyframe gap bridging */}
              {bridgeableGaps.length > 0 && onRenderGapDirectly && (
                <details
                  data-testid="video-composer-gaps"
                  className="mt-2 rounded-md border border-dashed border-border/80 bg-muted/20 px-2.5 py-1.5 text-[11px]"
                >
                  <summary className="cursor-pointer font-medium text-foreground/90">
                    {t(
                      `时间线相邻关键帧衔接（${bridgeableGaps.length} 段）`,
                      `Timeline keyframe gap transitions (${bridgeableGaps.length})`
                    )}
                  </summary>
                  <div className="mt-2 space-y-2">
                    {bridgeableGaps.map((gap, idx) => {
                      const currentSec =
                        gap.requestedDurationSec >= 1
                          ? gap.requestedDurationSec
                          : Math.max(1, Math.min(8, Math.round(gap.intervalSec || 3)));
                      const draftRaw = gapDurationDrafts[gap.id];
                      const previewSec =
                        draftRaw !== undefined && Number.isFinite(Number(draftRaw))
                          ? Math.max(1, Math.min(8, Math.round(Number(draftRaw))))
                          : currentSec;
                      const selectedModel = gapModels[gap.id] ?? "wan-2.7";
                      const gapQuote = formatComputeQuote(
                        estimateViduQ2TransitionCny({
                          durationSec: previewSec,
                          resolution: "720p",
                          uploadCount: 2,
                        }).estimatedCny
                      );
                      const existingTake = request.existingGapTakes?.[gap.id];
                      const status = request.gapRenderStatus?.[gap.id];
                      const isConfirming = confirmingGapId === gap.id;
                      return (
                        <div
                          key={gap.id}
                          className="space-y-1.5 rounded border border-border/70 bg-background/80 p-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground">
                              <Film className="h-3 w-3" />
                              #{gap.left.imageId} → #{gap.right.imageId} · {gap.left.atSec}s–
                              {gap.right.atSec}s
                              {onChangeGapDuration ? (
                                <input
                                  type="number"
                                  min={1}
                                  max={8}
                                  value={draftRaw ?? String(currentSec)}
                                  onChange={e =>
                                    setGapDurationDrafts(prev => ({
                                      ...prev,
                                      [gap.id]: e.target.value,
                                    }))
                                  }
                                  onBlur={e => {
                                    const num = Number(e.target.value);
                                    setGapDurationDrafts(prev => {
                                      const next = { ...prev };
                                      delete next[gap.id];
                                      return next;
                                    });
                                    if (Number.isFinite(num)) {
                                      onChangeGapDuration(gap, Math.max(1, Math.min(8, Math.round(num))));
                                    }
                                  }}
                                  className="w-10 rounded border border-border bg-background px-1 text-center text-[10.5px] text-foreground"
                                />
                              ) : (
                                <span>({currentSec}s)</span>
                              )}
                              {existingTake && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-700">
                                  {t(`已有 #${existingTake.takeId}`, `Take #${existingTake.takeId}`)}
                                </span>
                              )}
                            </span>
                            <select
                              aria-label={t(`第 ${idx + 1} 段衔接模型`, `Gap ${idx + 1} model`)}
                              value={selectedModel}
                              onChange={e =>
                                setGapModels(prev => ({
                                  ...prev,
                                  [gap.id]: e.target.value as ShotVideoGapModel,
                                }))
                              }
                              className="rounded border border-border bg-background px-1.5 py-0.5 text-[10.5px]"
                            >
                              <option value="wan-2.7">Wan 2.7 首尾帧</option>
                              <option value="seedance-2.0">Seedance 2.0 Fast</option>
                              <option value="vidu-q2-v2">Vidu Q2 Turbo</option>
                            </select>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              placeholder={t("补充两张图之间的过渡动作…", "Describe transition motion…")}
                              value={gapNotes[gap.id] ?? ""}
                              onChange={e =>
                                setGapNotes(prev => ({ ...prev, [gap.id]: e.target.value }))
                              }
                              className="min-w-[140px] flex-1 rounded border border-border bg-background px-2 py-1 text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={request.busy}
                              onClick={() =>
                                setConfirmingGapId(prev => (prev === gap.id ? null : gap.id))
                              }
                              className="rounded bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                            >
                              {existingTake ? `重渲衔接 · ${gapQuote}` : `生成衔接 · ${gapQuote}`}
                            </button>
                          </div>
                          {isConfirming && (
                            <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px]">
                              <span>
                                #{gap.left.imageId} → #{gap.right.imageId} · {previewSec}s · {gapQuote}
                              </span>
                              <span className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={request.busy}
                                  onClick={() => {
                                    setConfirmingGapId(null);
                                    onRenderGapDirectly(gap, {
                                      instruction: gapNotes[gap.id],
                                      modelEngine: selectedModel,
                                    });
                                  }}
                                  className="rounded bg-emerald-600 px-2 py-0.5 text-white"
                                >
                                  {t("确认扣费生成", "Confirm")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmingGapId(null)}
                                  className="px-1.5 py-0.5 text-muted-foreground"
                                >
                                  {t("取消", "Cancel")}
                                </button>
                              </span>
                            </div>
                          )}
                          {status?.message && (
                            <p
                              className={`text-[10.5px] ${
                                status.status === "error"
                                  ? "text-destructive"
                                  : status.status === "applied"
                                    ? "text-emerald-700"
                                    : "text-muted-foreground"
                              }`}
                            >
                              {status.message}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>

            {/* Step 3: Editable Chinese creative direction + folded English prompt */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="shot-video-chinese-textarea"
                  className="text-xs font-medium text-foreground"
                >
                  {t("制作内容与运镜要求（可直接修改）", "Creative direction (editable)")}
                </label>
                {onDerivePlan && (
                  <button
                    type="button"
                    data-testid="video-composer-derive-btn"
                    disabled={!startImageId || deriving || request.busy}
                    onClick={() => void handleDerive()}
                    className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-40 ${
                      needsRederive
                        ? "bg-[var(--nayin-accent)] text-primary-foreground hover:brightness-95"
                        : "text-[var(--nayin-accent)] hover:bg-[var(--nayin-accent)]/10"
                    }`}
                  >
                    {deriving ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    {deriving
                      ? t("正在整理…", "Re-deriving…")
                      : t("AI 重新推导整理", "AI re-derive")}
                  </button>
                )}
              </div>
              <textarea
                id="shot-video-chinese-textarea"
                data-testid="video-composer-chinese-content"
                rows={4}
                value={userContent}
                onChange={e => {
                  userEditedTextRef.current = true;
                  setUserContent(e.target.value);
                  setNeedsRederive(true);
                }}
                placeholder={t(
                  "用中文直接写你想看到的画面变化、人物动作和镜头节奏；改完点右上角「AI 重新推导整理」，系统会帮你梳理并同步底层提示词。",
                  "Describe the desired motion, action, and pacing, then click AI re-derive to sync the underlying prompt."
                )}
                className="w-full resize-y rounded-lg border border-border bg-background p-2.5 text-xs leading-5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {needsRederive && onDerivePlan && (
                <p
                  data-testid="video-composer-rederive-hint"
                  className="text-[11px] text-amber-700 dark:text-amber-300"
                >
                  {t(
                    "内容或画面已调整，请点「AI 重新推导整理」帮您重新梳理并同步底层提示词。",
                    "Content or frames changed. Click AI re-derive to refresh the compiled prompt."
                  )}
                </p>
              )}
              {activeCameraPlan && (
                <div
                  data-testid="video-composer-camera-plan"
                  className="space-y-1.5 rounded-lg border border-border/80 bg-muted/25 px-3 py-2 text-[11px]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-medium text-foreground">
                      {t("AI 空间与机位分段方案", "AI shared-space camera plan")}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {activeCameraPlan.segments.length >= 2
                        ? t(
                            `${activeCameraPlan.segments.length} 段自动拼接 · 每张帧都会入模`,
                            `${activeCameraPlan.segments.length} segments stitched`
                          )
                        : t("单段连贯镜头", "Single continuous shot")}
                    </span>
                  </div>
                  <p className="leading-4 text-muted-foreground">
                    <span className="font-medium text-foreground/85">{t("共享空间：", "Shared space: ")}</span>
                    {activeCameraPlan.sharedSpaceSummary}
                  </p>
                  <p className="leading-4 text-muted-foreground">
                    <span className="font-medium text-foreground/85">{t("视角串联：", "Camera arc: ")}</span>
                    {activeCameraPlan.cameraArcSummary}
                  </p>
                  <div className="space-y-1 pt-0.5">
                    {activeCameraPlan.segments.map(seg => (
                      <div
                        key={seg.index}
                        data-testid={`camera-plan-seg-${seg.index}`}
                        className="rounded border border-border/70 bg-background/75 px-2 py-1.5 leading-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5 font-medium text-foreground">
                          <span>
                            {seg.transitionFromPrev === "cut_on_action"
                              ? t(`动作切镜 → 段 ${seg.index}`, `Cut → Seg ${seg.index}`)
                              : seg.transitionFromPrev === "continuous"
                                ? t(`连续衔接 → 段 ${seg.index}`, `Cont. → Seg ${seg.index}`)
                                : t(`段 ${seg.index}`, `Seg ${seg.index}`)}
                            {" · "}#{seg.startImageId}
                            {seg.endImageId ? ` → #${seg.endImageId}` : ""}
                            {" · "}
                            {seg.vantagePoint}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {seg.durationSec}s · {seg.endImageId ? t("首尾帧", "Start-End") : t("单首帧", "Single")}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted-foreground">
                          <span className="text-foreground/80">{t("物体：", "Object: ")}</span>
                          {seg.objectMotion}
                        </p>
                        <p className="text-[10.5px] text-muted-foreground">
                          <span className="text-foreground/80">{t("相机：", "Camera: ")}</span>
                          {seg.cameraMotion}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <details
                data-testid="video-composer-raw-prompt-details"
                className="text-[11px] text-muted-foreground"
              >
                <summary className="cursor-pointer hover:text-foreground">
                  {t("查看 / 微调底层视频提示词（英文）", "View / edit compiled prompt (EN)")}
                </summary>
                <textarea
                  id="shot-video-prompt-textarea"
                  data-testid="video-composer-prompt"
                  rows={4}
                  value={compiledPrompt}
                  onChange={e => {
                    userEditedTextRef.current = true;
                    setCompiledPrompt(e.target.value);
                  }}
                  placeholder={t(
                    "由「AI 重新推导整理」自动生成，通常无需手动修改。",
                    "Generated automatically by AI re-derive."
                  )}
                  className="mt-1.5 w-full resize-y rounded-lg border border-border bg-background p-2.5 font-mono text-[11px] leading-5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </details>
              {deriveError && (
                <p role="alert" className="text-[11px] text-destructive">
                  {deriveError}
                </p>
              )}
            </div>

            {/* Step 4: Duration, model & live preview */}
            <div className="space-y-1.5 rounded-lg border border-border/80 bg-muted/20 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground">{t("时长", "Duration")}</span>
                  {([3, 5, 8, 10] as const).map(sec => {
                    const overSingleCap = !multiSegmentQuote && sec > modelCap.maxDurationSec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        disabled={overSingleCap}
                        aria-pressed={durationSec === sec}
                        title={
                          overSingleCap
                            ? t(
                                `${modelCap.label} 单段最长 ${modelCap.maxDurationSec}s`,
                                `Max ${modelCap.maxDurationSec}s per call`
                              )
                            : undefined
                        }
                        onClick={() => {
                          setDurationSec(sec);
                          setNeedsRederive(true);
                        }}
                        className={`rounded px-2 py-0.5 font-mono text-[11px] transition disabled:cursor-not-allowed disabled:opacity-35 ${
                          durationSec === sec
                            ? "bg-background font-medium text-foreground shadow-xs ring-1 ring-border"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {sec}s
                      </button>
                    );
                  })}
                  <input
                    type="number"
                    min={modelCap.minDurationSec}
                    max={maxSelectableDuration}
                    aria-label={t("自定义时长（秒）", "Custom duration seconds")}
                    value={durationSec}
                    onChange={e => {
                      const raw = Number(e.target.value);
                      const clamped = Number.isFinite(raw)
                        ? Math.max(modelCap.minDurationSec, Math.min(maxSelectableDuration, Math.round(raw)))
                        : modelCap.minDurationSec;
                      setDurationSec(clamped);
                      setNeedsRederive(true);
                    }}
                    className="ml-1 w-12 rounded border border-border bg-background px-1.5 py-0.5 text-center font-mono text-[11px]"
                  />
                </div>
                <select
                  data-testid="video-composer-model-select"
                  aria-label={t("视频模型", "Video model")}
                  value={renderMode}
                  onChange={e => {
                    const nextMode = e.target.value as ShotVideoRenderMode;
                    const nextCap = getVideoModelCapability(nextMode);
                    setRenderMode(nextMode);
                    const nextMax = multiSegmentQuote
                      ? Math.max(16, nextCap.maxDurationSec)
                      : nextCap.maxDurationSec;
                    setDurationSec(prev =>
                      Math.max(nextCap.minDurationSec, Math.min(nextMax, prev))
                    );
                  }}
                  className="rounded-md border border-border/80 bg-background px-2 py-1 text-[11px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="economy">
                    {t("Vidu 经济模式（默认 · 720p）", "Vidu Economy (default · 720p)")}
                  </option>
                  <option value="wan-2.7">Wan 2.7 · 720p</option>
                  <option value="kling-4.5-480p">
                    {t("Kling 4.5 · 480p 草稿（3–45s · 原生音频）", "Kling 4.5 · 480p Draft (3–45s · Native Audio)")}
                  </option>
                  <option value="kling-4.5-1080p">
                    {t("Kling 4.5 · 1080p（3–45s · 原生音频）", "Kling 4.5 · 1080p (3–45s · Native Audio)")}
                  </option>
                </select>
              </div>
              <p
                data-testid="video-composer-model-capability"
                className="text-[10.5px] leading-4 text-muted-foreground"
              >
                {t(
                  `${modelCap.label}：单次最多接收 ${modelCap.maxFramesPerCall} 张图、单段最长 ${modelCap.maxDurationSec}s、提示词 ≤ ${modelCap.maxTotalPromptChars} 字（超长由 AI 自动精炼；3+ 张图自动分段入模并拼接）`,
                  `${modelCap.label}: max ${modelCap.maxFramesPerCall} frames/call, ${modelCap.maxDurationSec}s/seg, ${modelCap.maxTotalPromptChars} chars (auto-condensed by AI; 3+ frames stitched).`
                )}
              </p>
            </div>

            {request.error && (
              <div
                role="alert"
                data-testid="video-composer-error"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive"
              >
                {request.error}
              </div>
            )}

            {request.rendering && (
              <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-foreground">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--nayin-accent)]" />
                <span>
                  {t(
                    `正在渲染 ${durationSec}s 视频${request.renderingTakeId ? `（Take #${request.renderingTakeId}）` : ""}，完成后将自动放到 V2 轨…`,
                    `Rendering ${durationSec}s video…`
                  )}
                </span>
              </div>
            )}

            {request.currentVideoUrl && !request.rendering && (
              <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    {request.currentVideoAdopted
                      ? t(`✓ 已上 V2 轨（Take #${request.currentVideoTakeId ?? ""}）`, `On V2 track`)
                      : t(`新成片已生成（Take #${request.currentVideoTakeId ?? ""}）`, `New video ready`)}
                  </span>
                  {!request.currentVideoAdopted && onAcceptCurrentVideo && (
                    <button
                      type="button"
                      disabled={request.busy}
                      onClick={onAcceptCurrentVideo}
                      className="rounded bg-[var(--nayin-accent)] px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                    >
                      {t("确认放入剪辑栏 V2", "Place on V2 track")}
                    </button>
                  )}
                </div>
                <video
                  src={request.currentVideoUrl}
                  controls
                  playsInline
                  className="max-h-52 w-full rounded bg-black"
                />
              </div>
            )}
          </section>

          {/* Right column: Shot media library (Images | Takes) */}
          <aside className="flex min-h-0 flex-col gap-2.5 overflow-hidden border-t pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label={t("本镜素材库", "Shot media library")}
                className="inline-flex rounded-md border border-border/80 bg-muted/40 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "images"}
                  onClick={() => setRightTab("images")}
                  className={`rounded px-2.5 py-1 transition ${
                    rightTab === "images"
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t(`图片 ${request.images.length}`, `Images ${request.images.length}`)}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "takes"}
                  onClick={() => setRightTab("takes")}
                  className={`rounded px-2.5 py-1 transition ${
                    rightTab === "takes"
                      ? "bg-background font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t(`已有视频 ${request.takes.length}`, `Takes ${request.takes.length}`)}
                </button>
              </div>
            </div>

            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t("搜索编号或描述", "Search id or description")}
              className="w-full shrink-0 rounded-md border bg-background px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />

            {rightTab === "images" ? (
              <div className="grid min-h-0 flex-1 auto-rows-max content-start grid-cols-2 gap-2 overflow-y-auto pr-1">
                {visibleImages.map(img => {
                  const roleBadge = roleBadgeFor(img.imageId);
                  return (
                    <button
                      key={img.imageId}
                      type="button"
                      data-testid={`video-library-img-${img.imageId}`}
                      onClick={() => assignImageToActiveSlot(img)}
                      className={`group overflow-hidden rounded-lg border text-left transition hover:border-primary ${
                        roleBadge ? "border-primary bg-primary/[0.04]" : "border-border/80 bg-background"
                      }`}
                    >
                      <div className="relative aspect-square w-full bg-muted">
                        <img
                          src={img.imageUrl}
                          alt={img.label}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                        {img.isCurrentShot && (
                          <span className="absolute left-1 top-1 rounded bg-emerald-600/90 px-1 py-0.5 text-[9px] leading-none text-white">
                            {t("本镜", "Shot")}
                          </span>
                        )}
                        {roleBadge && (
                          <span className="absolute right-1 top-1 rounded bg-[var(--nayin-accent)] px-1.5 py-0.5 text-[9px] font-medium leading-none text-primary-foreground">
                            {roleBadge}
                          </span>
                        )}
                      </div>
                      <div className="space-y-0.5 p-1.5">
                        <div className="truncate font-mono text-[10px] text-foreground">
                          #{img.imageId}
                        </div>
                        <p className="line-clamp-1 text-[10px] text-muted-foreground">
                          {img.description || img.label}
                        </p>
                      </div>
                    </button>
                  );
                })}
                {visibleImages.length === 0 && (
                  <p className="col-span-2 py-8 text-center text-xs text-muted-foreground">
                    {t("没有匹配的图片", "No matching images")}
                  </p>
                )}
              </div>
            ) : (
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {visibleTakes.map(take => (
                  <div
                    key={take.id}
                    className={`space-y-1.5 rounded-lg border p-2 text-[11px] ${
                      take.isAdopted
                        ? "border-emerald-500/50 bg-emerald-500/5"
                        : "border-border/80 bg-background"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-foreground">
                        Take #{take.id}
                        {take.durationSec ? ` · ${take.durationSec}s` : ""}
                      </span>
                      {take.isAdopted ? (
                        <span className="rounded bg-emerald-600/15 px-1.5 py-0.5 text-[10px] text-emerald-700">
                          {t("当前已采用", "Adopted")}
                        </span>
                      ) : take.videoUrl && onAdoptTake ? (
                        <button
                          type="button"
                          disabled={request.busy}
                          onClick={() => onAdoptTake(take.id, take.durationSec ?? durationSec)}
                          className="rounded border border-border px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted disabled:opacity-40"
                        >
                          {t("采用上轨", "Adopt")}
                        </button>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">{take.status}</span>
                      )}
                    </div>
                    {take.videoUrl && (
                      <video
                        src={take.videoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="max-h-36 w-full rounded bg-black"
                      />
                    )}
                    {take.prompt && (
                      <p className="line-clamp-2 text-[10px] leading-4 text-muted-foreground">
                        {take.prompt}
                      </p>
                    )}
                  </div>
                ))}
                {visibleTakes.length === 0 && (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    {t("本镜暂无历史视频", "No video takes for this shot yet")}
                  </p>
                )}
              </div>
            )}
          </aside>
        </div>

        <DialogFooter className="shrink-0 items-center justify-between gap-3 border-t pt-3 sm:justify-between">
          <div className="text-xs leading-5">
            <p className="font-medium text-foreground">
              {modelLabel} ·{" "}
              {multiSegmentQuote
                ? t(
                    `${activeCameraPlan!.segments.length} 段共 ${quote.durationSec}s（自动拼接上 V2 轨）`,
                    `${activeCameraPlan!.segments.length} segs / ${quote.durationSec}s (Auto V2)`
                  )
                : `${quote.durationSec}s · ${endImageId ? t("首尾帧", "Start-End") : t("单首帧", "Single start")}（${t("自动上 V2 轨", "Auto V2")}）`}{" "}
              · {t("预计", "Est.")} {quote.label}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t("最终以服务商实际扣费为准；确认前不会提交渲染。", "Final charge follows provider billing.")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
            >
              {t("取消", "Cancel")}
            </button>
            <button
              type="button"
              data-testid="video-composer-submit-btn"
              disabled={!canSubmit}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--nayin-accent)] px-4 py-1.5 text-sm font-medium text-primary-foreground hover:brightness-95 disabled:opacity-40"
            >
              {request.busy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t("提交中…", "Submitting…")}
                </>
              ) : (
                t("确认费用并生成视频", "Confirm & generate video")
              )}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
