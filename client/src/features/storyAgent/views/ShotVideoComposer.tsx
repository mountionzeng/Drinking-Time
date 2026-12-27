import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  type ShotVideoCameraPlan,
} from "@shared/shotVideoCameraPlan";
import { getVideoModelCapability } from "@shared/videoModelCapabilities";
import type { SceneHookStepId } from "../sceneVisualHook";
import {
  loadRecentWarehouseKeys,
  recordRecentWarehouseKeys,
  sortWarehouseImagesForComposer,
  type ComposerImage,
} from "./imageGenerationDraft";
import { InlineImagePrompt, type InlineImagePromptHandle } from "./InlineImagePrompt";
import {
  ShotStudioAdjacentStepCard,
  getAdjacentStudioSteps,
  type ShotStudioStepCardItem,
} from "./ShotStudioStepCards";
import {
  buildInitialVideoPromptDoc,
  clampShotVideoDuration,
  estimateShotVideoComposerCost,
  extractVideoPromptReferences,
  getVideoModelFrameLimitState,
  loadShotVideoDraft,
  saveShotVideoDraft,
  videoComposerDraftStorageKey,
  type ShotVideoAssetImage,
  type ShotVideoRenderMode,
  type ShotVideoSubmitPayload,
  type ShotVideoTakeItem,
} from "./shotVideoDraft";

export type ShotVideoComposerRequest = {
  storyId: number;
  stableShotId?: string;
  label: string;
  timelineSec?: number | null;
  images: ShotVideoAssetImage[];
  takes: ShotVideoTakeItem[];
  initialStartImageId?: number | null;
  initialEndImageId?: number | null;
  initialMiddleImageIds?: number[];
  initialSummary?: string;
  initialPrompt?: string;
  initialCameraPlan?: ShotVideoCameraPlan;
  initialDurationSec?: number;
  initialRenderMode?: ShotVideoRenderMode;
  rendering?: boolean;
  renderingTakeId?: number;
  currentVideoUrl?: string | null;
  currentVideoTakeId?: number;
  currentVideoAdopted?: boolean;
  busy?: boolean;
  error?: string | null;
};

type VideoModelOption = {
  mode: ShotVideoRenderMode;
  title: string;
  subtitle: string;
};

const VIDEO_MODEL_OPTIONS: readonly VideoModelOption[] = [
  { mode: "economy", title: "Vidu 经济", subtitle: "720p · 默认" },
  { mode: "wan-2.7", title: "Wan 2.7", subtitle: "720p" },
  { mode: "kling-4.5-480p", title: "Kling 4.5 480p", subtitle: "3–45s · 含音效" },
  { mode: "kling-4.5-1080p", title: "Kling 4.5 1080p", subtitle: "3–45s · 含音效" },
];

function positiveId(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : null;
}

export function ShotVideoComposer({
  request,
  onClose,
  onSubmit,
  onDerivePlan,
  onAcceptCurrentVideo,
  onAdoptTake,
  studioSteps,
  activeStudioStep,
  initialRightTab,
  onSwitchStudioStep,
}: {
  request: ShotVideoComposerRequest;
  onClose: () => void;
  onSubmit: (payload: ShotVideoSubmitPayload) => void;
  onDerivePlan?: (input: {
    startImageId: number;
    endImageId: number | null;
    middleImageIds: number[];
    durationSec: number;
    renderMode: ShotVideoRenderMode;
    userContent: string;
  }) => Promise<{
    videoUserSummary?: string;
    videoPrompt?: string;
    cameraPlan?: ShotVideoCameraPlan;
    durationSec?: number;
  } | null>;
  onAcceptCurrentVideo?: () => void;
  onAdoptTake?: (takeId: number, durationSec: number) => void;
  studioSteps?: readonly ShotStudioStepCardItem[];
  activeStudioStep?: SceneHookStepId;
  initialRightTab?: "images" | "takes";
  onSwitchStudioStep?: (stepId: SceneHookStepId) => void;
}) {
  const imageMap = useMemo(
    () => new Map(request.images.map(img => [img.imageId, img])),
    [request.images]
  );
  const availableIdSet = useMemo(
    () => new Set(request.images.map(img => img.imageId)),
    [request.images]
  );
  const composerImages = useMemo<ComposerImage[]>(
    () =>
      request.images.map(img => ({
        key: `image:${img.imageId}`,
        imageId: img.imageId,
        imageUrl: img.imageUrl,
        label: img.label,
      })),
    [request.images]
  );
  const draftKey = useMemo(
    () => videoComposerDraftStorageKey(request.storyId, request.stableShotId, request.label),
    [request.storyId, request.stableShotId, request.label]
  );
  const saved = useMemo(() => loadShotVideoDraft(draftKey), [draftKey]);

  const initialSeedIds = useMemo(() => {
    if (saved?.referenceImageIds?.length) {
      const restored = [
        ...new Set(
          saved.referenceImageIds.filter(id => id > 0 && availableIdSet.has(id))
        ),
      ];
      if (restored.length) return restored;
    }
    const startId =
      positiveId(request.initialStartImageId) ??
      positiveId(saved?.startImageId) ??
      request.images[0]?.imageId ??
      null;
    const middleIds =
      request.initialMiddleImageIds !== undefined
        ? request.initialMiddleImageIds
        : saved?.middleImageIds ?? [];
    const endId =
      request.initialEndImageId !== undefined
        ? positiveId(request.initialEndImageId)
        : positiveId(saved?.endImageId);
    return [
      ...new Set(
        [startId, ...middleIds, endId].filter(
          (id): id is number => typeof id === "number" && id > 0 && availableIdSet.has(id)
        )
      ),
    ];
  }, [request, saved, availableIdSet]);

  const initialDoc = useMemo(
    () =>
      saved?.userContent?.trim()
        ? saved.userContent
        : buildInitialVideoPromptDoc({
            summary: request.initialSummary,
            imageIds: initialSeedIds,
          }),
    // Initial value is computed once per mounted dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const editorRef = useRef<InlineImagePromptHandle | null>(null);
  const [doc, setDoc] = useState<string>(initialDoc);
  const [compiledPrompt, setCompiledPrompt] = useState<string>(
    () => request.initialPrompt?.trim() || saved?.prompt?.trim() || ""
  );
  const [cameraPlan, setCameraPlan] = useState<ShotVideoCameraPlan | null>(
    () => request.initialCameraPlan ?? saved?.cameraPlan ?? null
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
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const [recentWarehouseKeys, setRecentWarehouseKeys] = useState<string[]>(() =>
    loadRecentWarehouseKeys(request.storyId)
  );
  const [draftStatus, setDraftStatus] = useState(() => (saved ? "已自动恢复草稿" : ""));
  const [rightTab, setRightTab] = useState<"images" | "takes">(() =>
    initialRightTab === "takes" && request.takes.length > 0 ? "takes" : "images"
  );
  const [search, setSearch] = useState("");
  const skipFirstSaveRef = useRef(true);
  const userEditedTextRef = useRef(false);
  const userEditedCompiledRef = useRef(false);

  const parsedRefs = useMemo(
    () => extractVideoPromptReferences(doc, availableIdSet),
    [doc, availableIdSet]
  );
  const referencedImageIds = parsedRefs.imageIds;
  const plainUserText = parsedRefs.plainText;

  const startImageId = referencedImageIds[0] ?? null;
  const endImageId =
    referencedImageIds.length >= 2
      ? referencedImageIds[referencedImageIds.length - 1]!
      : null;
  const middleImageIds =
    referencedImageIds.length >= 3 ? referencedImageIds.slice(1, -1) : [];

  const referencedOrderById = useMemo(() => {
    const map = new Map<number, number>();
    referencedImageIds.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [referencedImageIds]);

  const referencedImages = useMemo(
    () =>
      referencedImageIds
        .map(id => imageMap.get(id))
        .filter((img): img is ShotVideoAssetImage => Boolean(img)),
    [referencedImageIds, imageMap]
  );

  // Sync async AI derivation results when user hasn't manually edited text yet.
  useEffect(() => {
    if (userEditedTextRef.current) return;
    if (!plainUserText && request.initialSummary?.trim()) {
      const nextDoc = buildInitialVideoPromptDoc({
        summary: request.initialSummary,
        imageIds: referencedImageIds.length ? referencedImageIds : initialSeedIds,
      });
      setDoc(nextDoc);
      editorRef.current?.setContent(nextDoc);
    }
    if (!compiledPrompt.trim() && request.initialPrompt?.trim()) {
      setCompiledPrompt(request.initialPrompt.trim());
    }
    if (!cameraPlan && request.initialCameraPlan?.segments?.length) {
      setCameraPlan(request.initialCameraPlan);
    }
  }, [
    request.initialSummary,
    request.initialPrompt,
    request.initialCameraPlan,
    plainUserText,
    referencedImageIds,
    initialSeedIds,
    compiledPrompt,
    cameraPlan,
  ]);

  const currentModelLimit = useMemo(
    () => getVideoModelFrameLimitState(renderMode, referencedImageIds.length),
    [renderMode, referencedImageIds.length]
  );

  useEffect(() => {
    if (!currentModelLimit.exceeded && limitNotice) {
      setLimitNotice(null);
    }
  }, [currentModelLimit.exceeded, limitNotice]);

  const persistDraft = () =>
    saveShotVideoDraft(draftKey, {
      startImageId,
      endImageId,
      middleImageIds,
      referenceImageIds: referencedImageIds,
      userContent: doc,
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
      setDraftStatus("草稿已自动保存");
    }
  }, [
    draftKey,
    startImageId,
    endImageId,
    middleImageIds,
    referencedImageIds,
    doc,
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

  const modelCap = useMemo(() => getVideoModelCapability(renderMode), [renderMode]);

  // All 4 models now submit 1..maxFramesPerCall images in a single native API call.
  const maxSelectableDuration = modelCap.maxDurationSec;

  const quote = useMemo(
    () =>
      estimateShotVideoComposerCost({
        durationSec: Math.min(durationSec, modelCap.maxDurationSec),
        renderMode,
      }),
    [durationSec, renderMode, modelCap.maxDurationSec]
  );

  const visibleImages = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = (q
      ? request.images.filter(img =>
          `#${img.imageId} ${img.label} ${img.description}`.toLowerCase().includes(q)
        )
      : request.images
    ).map(img => ({ ...img, key: `image:${img.imageId}` }));
    const referencedOrderByKey = new Map<string, number>();
    referencedOrderById.forEach((order, id) => referencedOrderByKey.set(`image:${id}`, order));
    return sortWarehouseImagesForComposer(filtered, {
      referencedOrderByKey,
      recentKeys: recentWarehouseKeys,
    });
  }, [request.images, search, referencedOrderById, recentWarehouseKeys]);

  const visibleTakes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return request.takes;
    return request.takes.filter(take =>
      `#${take.id} ${take.prompt ?? ""} ${take.status}`.toLowerCase().includes(q)
    );
  }, [request.takes, search]);

  const handleInsertImage = (img: ShotVideoAssetImage) => {
    const target = composerImages.find(c => c.imageId === img.imageId);
    if (!target) return;
    setRecentWarehouseKeys(recordRecentWarehouseKeys(request.storyId, [target.key]));
    userEditedTextRef.current = true;
    editorRef.current?.insert(target);
  };

  const handleRemoveImage = (imageId: number) => {
    userEditedTextRef.current = true;
    editorRef.current?.remove(`image:${imageId}`);
  };

  const handleSelectModel = (nextMode: ShotVideoRenderMode) => {
    const nextLimit = getVideoModelFrameLimitState(nextMode, referencedImageIds.length);
    if (nextLimit.exceeded && nextLimit.limitMessage) {
      setLimitNotice(nextLimit.limitMessage);
      toast.error(nextLimit.limitMessage);
      return;
    }
    setLimitNotice(null);
    const nextCap = getVideoModelCapability(nextMode);
    setRenderMode(nextMode);
    setDurationSec(prev => Math.max(nextCap.minDurationSec, Math.min(nextCap.maxDurationSec, prev)));
  };

  const handleDerive = async () => {
    if (!onDerivePlan || !startImageId || deriving || request.busy) return;
    if (currentModelLimit.exceeded && currentModelLimit.limitMessage) {
      setLimitNotice(currentModelLimit.limitMessage);
      toast.error(currentModelLimit.limitMessage);
      return;
    }
    setDeriving(true);
    setDeriveError("");
    try {
      const result = await onDerivePlan({
        startImageId,
        endImageId,
        middleImageIds,
        durationSec,
        renderMode,
        userContent: plainUserText,
      });
      if (result) {
        if (result.videoUserSummary) {
          const nextDoc = buildInitialVideoPromptDoc({
            summary: result.videoUserSummary,
            imageIds: referencedImageIds,
          });
          setDoc(nextDoc);
          editorRef.current?.setContent(nextDoc);
        }
        if (result.videoPrompt) setCompiledPrompt(result.videoPrompt);
        if (result.cameraPlan) setCameraPlan(result.cameraPlan);
        if (result.durationSec) {
          setDurationSec(clampShotVideoDuration(result.durationSec, renderMode));
        }
      }
    } catch (err) {
      setDeriveError(err instanceof Error ? err.message : "AI 重推失败，请手动修改运镜描述");
    } finally {
      setDeriving(false);
    }
  };

  const handleClose = () => {
    persistDraft();
    onClose();
  };

  const effectiveFinalPrompt =
    userEditedTextRef.current && !userEditedCompiledRef.current
      ? plainUserText || compiledPrompt.trim()
      : compiledPrompt.trim() || plainUserText;
  const hardDisabled = Boolean(
    !startImageId || !effectiveFinalPrompt || request.busy || request.rendering
  );

  const handleSubmit = () => {
    if (hardDisabled || !startImageId) return;
    if (currentModelLimit.exceeded && currentModelLimit.limitMessage) {
      setLimitNotice(currentModelLimit.limitMessage);
      toast.error(currentModelLimit.limitMessage);
      return;
    }
    persistDraft();
    const middleFrames = middleImageIds
      .map(id => imageMap.get(id))
      .filter((img): img is ShotVideoAssetImage => Boolean(img))
      .map(img => ({ imageId: img.imageId, imageUrl: img.imageUrl }));
    onSubmit({
      startImageId,
      endImageId,
      middleReferenceFrames: middleFrames,
      referenceImageIds: referencedImageIds,
      prompt: effectiveFinalPrompt,
      durationSec: quote.durationSec,
      renderMode,
    });
  };

  const showTakesToggle = request.takes.length > 0;
  const activeTab = showTakesToggle ? rightTab : "images";
  const currentStepId: SceneHookStepId =
    activeTab === "takes" ? "render_video" : (activeStudioStep ?? "plan_video");
  const adjacentSteps =
    studioSteps && studioSteps.length > 0 && onSwitchStudioStep
      ? getAdjacentStudioSteps(studioSteps, currentStepId)
      : { prev: null, next: null };

  const activeWarning = currentModelLimit.limitMessage ?? limitNotice;

  return (
    <Dialog open onOpenChange={open => { if (!open) handleClose(); }}>
      <DialogContent
        showCloseButton={false}
        data-testid="shot-video-composer-dialog"
        className="z-[160] flex max-h-[96dvh] w-[calc(100vw-1.5rem)] max-w-5xl sm:max-w-5xl flex-col gap-2 overflow-visible border-0 bg-transparent p-0 shadow-none"
      >
        {adjacentSteps.prev && (
          <ShotStudioAdjacentStepCard
            direction="prev"
            step={adjacentSteps.prev}
            busy={request.busy}
            onClick={() => {
              if (adjacentSteps.prev!.id === "plan_video") {
                setRightTab("images");
                return;
              }
              persistDraft();
              onSwitchStudioStep?.(adjacentSteps.prev!.id);
            }}
          />
        )}
        <div
          data-testid="video-composer-main-card"
          className="relative flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden rounded-lg border bg-background p-4 shadow-lg sm:gap-4 sm:p-5"
        >
          <button
            type="button"
            aria-label="关闭"
            onClick={handleClose}
            className="absolute top-4 right-4 z-10 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-hidden focus:ring-2 focus:ring-ring focus:ring-offset-2"
          >
            <X className="size-4" />
            <span className="sr-only">关闭</span>
          </button>

          <DialogHeader className="shrink-0">
            <DialogTitle>
              生成视频
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                {request.label}
                {request.timelineSec != null ? ` · ${request.timelineSec}s` : ""}
              </span>
            </DialogTitle>
            <DialogDescription className="leading-5">
              修改运镜描述，或点击右侧仓库图片插入参考帧。
              {draftStatus ? (
                <span className="ml-1.5 inline-block text-muted-foreground/80">
                  · {draftStatus}
                </span>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          <div
            data-testid="video-composer-split"
            className="grid min-h-0 flex-1 gap-4 overflow-y-auto min-[520px]:grid-cols-[minmax(0,1fr)_210px] sm:grid-cols-[minmax(0,1fr)_250px] md:grid-cols-[minmax(0,1fr)_290px] lg:grid-cols-[minmax(0,1fr)_320px] min-[520px]:overflow-hidden"
          >
            {/* Left pane: inline reference pills, InlineImagePrompt, 4 models with caps, duration */}
            <section
              data-testid="video-composer-form-pane"
              className="min-w-0 space-y-3 min-[520px]:min-h-0 min-[520px]:overflow-y-auto min-[520px]:pr-1"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-foreground">
                      运镜与画面描述
                    </span>
                    <span
                      className={`text-[11px] ${
                        currentModelLimit.exceeded
                          ? "font-medium text-destructive"
                          : "text-muted-foreground"
                      }`}
                    >
                      {referencedImageIds.length}/{modelCap.maxFramesPerCall} 张参考
                    </span>
                  </div>
                  {onDerivePlan && (
                    <button
                      type="button"
                      data-testid="video-composer-derive-btn"
                      disabled={!startImageId || deriving || request.busy}
                      onClick={() => void handleDerive()}
                      className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/5 px-2.5 py-0.5 text-[11px] font-medium text-primary transition hover:bg-primary/10 disabled:opacity-40"
                    >
                      {deriving ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      {deriving ? "重推中…" : "AI 重推"}
                    </button>
                  )}
                </div>

                {referencedImages.length > 0 && (
                  <div
                    data-testid="video-composer-model-refs"
                    className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/80 bg-muted/25 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="text-muted-foreground">本次将发给模型：</span>
                    {referencedImages.map((img, idx) => (
                      <button
                        key={img.imageId}
                        type="button"
                        aria-label={`移除图${idx + 1} ${img.label}`}
                        onClick={() => handleRemoveImage(img.imageId)}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-1.5 py-0.5 text-[10.5px] text-foreground transition hover:border-destructive/60 hover:text-destructive"
                      >
                        <img
                          src={img.imageUrl}
                          alt=""
                          className="h-4 w-4 rounded-sm object-cover"
                        />
                        <span>
                          图{idx + 1} · {img.label}
                        </span>
                        <X className="h-2.5 w-2.5 opacity-70" />
                      </button>
                    ))}
                  </div>
                )}

                <InlineImagePrompt
                  ref={editorRef}
                  initialValue={initialDoc}
                  images={composerImages}
                  label="运镜与画面描述"
                  compact
                  onChange={nextDoc => {
                    userEditedTextRef.current = true;
                    setDoc(nextDoc);
                  }}
                  onPreview={() => {}}
                />

                {deriveError && (
                  <p role="alert" className="text-[11px] text-destructive">
                    {deriveError}
                  </p>
                )}
                <details className="text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer hover:text-foreground">
                    查看底层提示词
                  </summary>
                  <textarea
                    data-testid="video-composer-prompt"
                    rows={3}
                    disabled={request.busy}
                    value={compiledPrompt}
                    onChange={e => {
                      userEditedCompiledRef.current = true;
                      setCompiledPrompt(e.target.value);
                    }}
                    placeholder="由 AI 重推自动生成，通常无需手动修改。"
                    className="mt-1.5 w-full resize-y rounded-lg border border-border bg-background p-2 font-mono text-[11px] leading-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                  />
                </details>
              </div>

              {/* 4 video models direct picker with image limit guard */}
              <div className="space-y-2 rounded-lg border border-border/80 bg-muted/20 p-2.5">
                <div
                  role="group"
                  aria-label="选择视频模型"
                  data-testid="video-composer-model-picker"
                  className="grid grid-cols-2 gap-1.5"
                >
                  {VIDEO_MODEL_OPTIONS.map(opt => {
                    const active = renderMode === opt.mode;
                    const limitState = getVideoModelFrameLimitState(
                      opt.mode,
                      referencedImageIds.length
                    );
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        data-testid={`video-composer-model-${opt.mode}`}
                        aria-pressed={active}
                        aria-disabled={limitState.exceeded || undefined}
                        onClick={() => handleSelectModel(opt.mode)}
                        className={`flex flex-col items-start rounded-md border px-2.5 py-1.5 text-left transition ${
                          limitState.exceeded
                            ? "cursor-not-allowed border-dashed border-border bg-muted/40 opacity-50"
                            : active
                              ? "border-primary bg-primary/[0.06] text-foreground ring-1 ring-primary/30"
                              : "border-border/80 bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="text-xs font-medium leading-4 text-foreground">
                            {opt.title}
                          </span>
                          {limitState.exceeded && (
                            <span className="shrink-0 rounded bg-destructive/15 px-1 py-0.5 text-[9.5px] font-medium leading-none text-destructive">
                              已达上限
                            </span>
                          )}
                        </div>
                        <span className="text-[10.5px] leading-4 text-muted-foreground">
                          {opt.subtitle} · ≤{limitState.maxFrames}图
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeWarning && (
                  <p
                    role="alert"
                    data-testid="video-composer-limit-warning"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] leading-4 text-destructive"
                  >
                    {activeWarning}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">时长</span>
                    {([3, 5, 8, 10] as const).map(sec => {
                      const overCap = sec > modelCap.maxDurationSec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          disabled={request.busy || overCap}
                          aria-pressed={durationSec === sec}
                          onClick={() => setDurationSec(sec)}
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
                      aria-label="自定义时长（秒）"
                      disabled={request.busy}
                      min={modelCap.minDurationSec}
                      max={maxSelectableDuration}
                      value={durationSec}
                      onChange={e => {
                        const raw = Number(e.target.value);
                        if (Number.isFinite(raw)) {
                          setDurationSec(
                            Math.max(
                              modelCap.minDurationSec,
                              Math.min(maxSelectableDuration, Math.round(raw))
                            )
                          );
                        }
                      }}
                      className="ml-0.5 w-12 rounded border border-border bg-background px-1.5 py-0.5 text-center font-mono text-[11px] text-foreground"
                    />
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    上限 {modelCap.maxDurationSec}s
                  </span>
                </div>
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
                <div
                  data-testid="video-composer-rendering"
                  className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-foreground"
                >
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  <span>
                    正在渲染 {quote.durationSec}s 视频
                    {request.renderingTakeId ? `（Take #${request.renderingTakeId}）` : ""}
                    ，完成后将自动放到 V2 轨…
                  </span>
                </div>
              )}

              {request.currentVideoUrl && !request.rendering && (
                <div
                  data-testid="video-composer-preview"
                  className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">
                      {request.currentVideoAdopted
                        ? `✓ 已上 V2 轨（Take #${request.currentVideoTakeId ?? ""}）`
                        : `新成片已生成（Take #${request.currentVideoTakeId ?? ""}）`}
                    </span>
                    {!request.currentVideoAdopted && onAcceptCurrentVideo && (
                      <button
                        type="button"
                        disabled={request.busy}
                        onClick={onAcceptCurrentVideo}
                        className="rounded bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-40"
                      >
                        确认上 V2 轨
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

            {/* Right pane: persistent warehouse image library / history takes */}
            <aside
              data-testid="video-composer-warehouse-pane"
              className="min-w-0 flex flex-col border-t pt-4 min-[520px]:min-h-0 min-[520px]:overflow-hidden min-[520px]:border-t-0 min-[520px]:border-l min-[520px]:pl-4 min-[520px]:pt-0"
            >
              <div className="shrink-0 flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">
                  {activeTab === "images" ? "仓库 · 图片" : "已有视频"}{" "}
                  <span className="font-normal text-muted-foreground">
                    {activeTab === "images" ? request.images.length : request.takes.length}
                  </span>
                </h3>
                {showTakesToggle && (
                  <button
                    type="button"
                    data-testid="video-composer-takes-toggle"
                    onClick={() => setRightTab(prev => (prev === "images" ? "takes" : "images"))}
                    className="shrink-0 rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
                  >
                    {activeTab === "images" ? `已有视频 ${request.takes.length}` : "返回图片"}
                  </button>
                )}
              </div>

              <input
                type="search"
                aria-label={activeTab === "images" ? "搜索仓库图片" : "搜索已有视频"}
                placeholder="搜索镜头、编号或描述"
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="shrink-0 my-2 w-full rounded-md border bg-background px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-primary/30"
              />

              {activeTab === "images" ? (
                <>
                  <div className="grid min-h-0 flex-1 auto-rows-max content-start grid-cols-2 gap-2 overflow-y-auto pr-1">
                    {visibleImages.map(img => {
                      const refOrder = referencedOrderById.get(img.imageId);
                      return (
                        <button
                          key={img.imageId}
                          type="button"
                          data-testid={`video-library-img-${img.imageId}`}
                          aria-label={`插入 ${img.label}`}
                          title={img.label}
                          aria-pressed={refOrder !== undefined}
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => handleInsertImage(img)}
                          className={`group overflow-hidden rounded-md border text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary ${
                            refOrder !== undefined
                              ? "border-primary bg-primary/5 ring-1 ring-primary/35"
                              : "border-border/80 bg-background hover:border-primary"
                          }`}
                        >
                          <div className="relative">
                            <img
                              src={img.imageUrl}
                              alt={img.label}
                              loading="lazy"
                              className="aspect-[4/3] w-full bg-muted object-cover"
                            />
                            {refOrder !== undefined ? (
                              <span className="absolute left-1 top-1 rounded bg-primary px-1.5 py-0.5 text-[10px] font-medium leading-none text-primary-foreground shadow-xs">
                                图{refOrder}
                              </span>
                            ) : img.isCurrentShot ? (
                              <span className="absolute left-1 top-1 rounded bg-background/85 px-1.5 py-0.5 text-[10px] leading-none text-foreground/85 shadow-xs">
                                本镜
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {visibleImages.length === 0 && (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      {request.images.length ? "没有匹配的图片" : "仓库暂时没有图片"}
                    </p>
                  )}
                </>
              ) : (
                <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                  {visibleTakes.map(take => (
                    <div
                      key={take.id}
                      className={`space-y-1.5 rounded-md border p-2 text-[11px] ${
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
                            当前已采用
                          </span>
                        ) : take.videoUrl && onAdoptTake ? (
                          <button
                            type="button"
                            disabled={request.busy}
                            onClick={() => onAdoptTake(take.id, take.durationSec ?? durationSec)}
                            className="rounded border border-border px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted disabled:opacity-40"
                          >
                            采用上轨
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
                    </div>
                  ))}
                  {visibleTakes.length === 0 && (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      没有匹配的视频
                    </p>
                  )}
                </div>
              )}
            </aside>
          </div>

          <DialogFooter className="shrink-0 items-center border-t pt-4 sm:justify-between">
            <p className="mr-auto text-sm">
              {modelCap.label} ·{" "}
              {`${quote.durationSec}s · ${referencedImageIds.length} 张参考（自动上 V2 轨）`}{" "}
              · 预计 <strong>{quote.label}</strong>
              <span className="mt-1 block text-xs text-muted-foreground">
                最终以实际扣费为准；确认前不会提交渲染。
              </span>
            </p>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-md border px-4 py-2 text-sm hover:bg-muted"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="video-composer-submit-btn"
                disabled={hardDisabled}
                aria-disabled={currentModelLimit.exceeded || undefined}
                onClick={handleSubmit}
                className={`inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-40 ${
                  currentModelLimit.exceeded ? "cursor-not-allowed opacity-50" : ""
                }`}
              >
                {request.busy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    提交中…
                  </>
                ) : (
                  "确认费用并生成视频"
                )}
              </button>
            </div>
          </DialogFooter>
        </div>
        {adjacentSteps.next && (
          <ShotStudioAdjacentStepCard
            direction="next"
            step={adjacentSteps.next}
            busy={request.busy}
            onClick={() => {
              if (adjacentSteps.next!.id === "render_video" && request.takes.length > 0) {
                setRightTab("takes");
              }
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
