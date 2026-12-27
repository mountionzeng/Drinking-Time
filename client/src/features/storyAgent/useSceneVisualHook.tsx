import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { estimateShotVideoCost, shotVideoPriceProfileForMode } from "@shared/shotDirector";
import { recommendImageModel } from "@shared/imageModelRecommendation";
import {
  estimateShotVideoCameraPlanCost,
  type ShotVideoCameraPlan,
} from "@shared/shotVideoCameraPlan";
import { resolveTimelineShotContext } from "@shared/storyArcTimeline";
import { confirmedShotScene, latestShotSceneIssues } from "@shared/shotSceneDirection";
import {
  collectStoryPortraitLabels,
  isExplicitSceneSwitchText,
  resolveShotSpatialAnchor,
} from "@shared/shotSpatialAnchor";
import { findShotSpatialMemory } from "@shared/shotSpatialMemory";
import type { ShotRenderReferences } from "@shared/shotImageRender";
import type { ImageAsset } from "@shared/imageAsset";
import type { StoryTimelineItem } from "@shared/storyMaterial";
import { visualTrackId } from "@shared/visualClipModel";
import { isBookPacingVisualClip } from "@shared/bookVideoPacing";
import {
  detectTimelineVisualGaps,
  findTrailingVisualGapForShot,
} from "@shared/timelineVisualGaps";
import { getRememberedFrameSeekDetail } from "@/features/creationEditor/frameNavigation";
import { syncWarehouseShot } from "@/features/creationEditor/warehouseShotMedia";
import {
  buildKeyframeGaps,
  createSceneVisualHook,
  extractContinuationAnchorShotNo,
  isSingleImageNewShotRequest,
  isTrailingContinuationOrGapShotRequest,
  planGapDurationAdjustment,
  reconcileKeyframesWithTimeline,
  resolveShotAtTimelineFrame,
  updateSceneStep,
  type KeyframeGapItem,
  type PlannedKeyframeSlot,
  type SceneImageCandidate,
  type SceneVisualHookState,
  type SyncedKeyframeItem,
  type TimelineImageClipSnapshot,
} from "./sceneVisualHook";
import {
  ImageGenerationComposer,
  type ImageGenerationComposerRequest,
} from "./views/ImageGenerationComposer";
import {
  ShotVideoComposer,
  type ShotVideoComposerRequest,
  type ShotVideoComposerSubmitPayload,
} from "./views/ShotVideoComposer";
import {
  clampShotVideoDuration,
  collectShotVideoImages,
  collectShotVideoTakes,
  type ShotVideoRenderMode,
} from "./views/shotVideoDraft";
import {
  composerDraftStorageKey,
  formatParallelFrameProgress,
  sanitizeEditablePromptSeed,
  type ImageGenerationDraft,
  type ImageGenerationFrameDraft,
  type ParallelFrameRenderStatus,
} from "./views/imageGenerationDraft";
import { pollStoryboardImage } from "./views/pollStoryboardImage";
import {
  SavedSceneVisualHooksBar,
  SceneVisualHookTodoCard,
} from "./views/SceneVisualHookTodoCard";

function materializePlannedFrames(
  prevPlanned: PlannedKeyframeSlot[] | undefined,
  visible: readonly SyncedKeyframeItem[]
): PlannedKeyframeSlot[] {
  if (prevPlanned && prevPlanned.length > 0) return prevPlanned;
  return visible.map(({ onTimeline: _onTimeline, visualLayer: _visualLayer, ...slot }) => slot);
}

function readPersistedSceneHook(storyId: number | null): SceneVisualHookState | null {
  if (!storyId || storyId <= 0) return null;
  try {
    const raw =
      window.localStorage.getItem(`dt:scene-hook:${storyId}`) ??
      window.sessionStorage.getItem(`dt:scene-hook:${storyId}`);
    return raw ? (JSON.parse(raw) as SceneVisualHookState) : null;
  } catch {
    return null;
  }
}

function readSavedSceneHooks(storyId: number | null): SceneVisualHookState[] {
  if (!storyId || storyId <= 0) return [];
  try {
    const raw = window.localStorage.getItem(`dt:scene-hook-saved:${storyId}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as SceneVisualHookState[]) : [];
  } catch {
    return [];
  }
}

function readHooksByShot(
  storyId: number | null
): Record<string, SceneVisualHookState> {
  if (!storyId || storyId <= 0) return {};
  try {
    const raw = window.localStorage.getItem(`dt:scene-hooks-by-shot:${storyId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, SceneVisualHookState>;
      }
    }
  } catch {}
  // One-time migration from legacy active + parked keys
  const migrated: Record<string, SceneVisualHookState> = {};
  const legacyActive = readPersistedSceneHook(storyId);
  const legacySaved = readSavedSceneHooks(storyId);
  for (const item of [...legacySaved, ...(legacyActive ? [legacyActive] : [])]) {
    if (item?.stableShotId) {
      migrated[item.stableShotId] = item;
    }
  }
  return migrated;
}

export function useSceneVisualHook(input: {
  storyId: number | null;
  timelineItems?: readonly StoryTimelineItem[] | null;
  warehouseImages?: readonly ImageAsset[] | null;
  selectedTimelineClipId?: string | null;
  focusedStableShotId?: string | null;
  focusedShotNo?: number | null;
  onProposeGapTransition?: (params: {
    storyId: number;
    leftImageId: number;
    rightImageId: number;
    leftClipId: string;
    rightClipId: string;
    instruction?: string;
    movementAmplitude?: "auto" | "small" | "medium" | "large";
    stableShotId?: string;
  }) => Promise<{ applied: boolean; reason?: string; replyMessageId?: string }>;
  onGapTransitionCreated?: (replyMessageId?: string) => void;
  onSynced?: () => Promise<void> | void;
  onFocusComposer?: () => void;
  onShotCompleted?: (info: {
    shotNo?: number;
    takeId?: number;
    stableShotId?: string;
  }) => void;
}) {
  const {
    storyId,
    timelineItems,
    warehouseImages,
    selectedTimelineClipId,
    focusedStableShotId,
    focusedShotNo,
    onProposeGapTransition,
    onGapTransitionCreated,
    onSynced,
    onShotCompleted,
  } = input;
  const [hooksByShot, setHooksByShot] = useState<
    Record<string, SceneVisualHookState>
  >(() => readHooksByShot(storyId));
  const [state, setState] = useState<SceneVisualHookState | null>(() => {
    const map = readHooksByShot(storyId);
    if (focusedStableShotId) {
      return map[focusedStableShotId] ?? null;
    }
    return readPersistedSceneHook(storyId);
  });
  const savedHooks = useMemo(
    () =>
      Object.values(hooksByShot).filter(
        item => item.stableShotId && item.stableShotId !== state?.stableShotId
      ),
    [hooksByShot, state?.stableShotId]
  );
  const [busy, setBusy] = useState(false);
  const [gapRenderStatus, setGapRenderStatus] = useState<
    Record<
      string,
      {
        status: "rendering" | "applied" | "error";
        message?: string;
        takeId?: number;
      }
    >
  >({});
  const [composerRequest, setComposerRequest] =
    useState<ImageGenerationComposerRequest | null>(null);
  const [videoComposerCtx, setVideoComposerCtx] = useState<{
    storyId: number;
    stableShotId?: string;
    label: string;
    storyContext?: ShotVideoComposerRequest["storyContext"];
    confirmedScene?: string;
    observedIssues?: string[];
    images: ShotVideoComposerRequest["images"];
    takes: ShotVideoComposerRequest["takes"];
  } | null>(null);
  const ephemeralComposerHookIdRef = useRef<string | null>(null);

  const utils = trpc.useUtils();
  const proposeVisualMut = trpc.storyAgent.proposeSceneVisualPlan.useMutation();
  const generateImageMut = trpc.storyAgent.generateForMobile.useMutation();
  const recoverImageMut = trpc.storyAgent.recoverStoryboardImage.useMutation();
  const proposeVideoMut = trpc.storyAgent.proposeSceneVideoPlan.useMutation();
  const insertShotMut = trpc.storyAgent.insertStoryShotAfter.useMutation();
  const renumberShotsMut = trpc.storyAgent.renumberShotsByTimeline.useMutation();
  const generateVideoMut = trpc.creationAgent.generateShotVideo.useMutation();
  const generateVideoSequenceMut = trpc.creationAgent.generateShotVideoSequence.useMutation();
  const refreshShotVideoStatusMut =
    trpc.creationAgent.refreshShotVideoStatus.useMutation();
  const adoptVideoTakeMut = trpc.creationAgent.adoptVideoTake.useMutation();
  const promoteStoryImageMut = trpc.creationAgent.promoteStoryImage.useMutation();
  const autoAdoptedTakeIdsRef = useRef<Set<number>>(new Set());
  const refreshShotVideoStatusMutRef = useRef(refreshShotVideoStatusMut);
  refreshShotVideoStatusMutRef.current = refreshShotVideoStatusMut;
  const importMaterialMut = trpc.creationAgent.importStoryMaterial.useMutation();
  const insertVisualImageClipMut = trpc.creationAgent.insertVisualImageClip.useMutation();
  const proposeExtractedTransitionMut =
    trpc.creationAgent.proposeExtractedFrameTransition.useMutation();
  const confirmTimelineTransitionMut =
    trpc.creationAgent.confirmTimelineTransition.useMutation();

  const liveTimelineClips = useMemo<TimelineImageClipSnapshot[]>(() => {
    const items = timelineItems ?? [];
    const out: TimelineImageClipSnapshot[] = [];
    for (const item of items) {
      const baseStart = item.timelineStartFrame ?? 0;
      for (const clip of item.imageClips ?? []) {
        const timelineFrame = Math.max(
          0,
          Math.round(clip.timelineStartFrame ?? baseStart + clip.offsetFrames)
        );
        out.push({
          clipId: clip.id,
          ownerStableShotId: item.stableShotId,
          imageId: clip.imageId,
          imageUrl: clip.imageUrl,
          label: clip.label || `图 #${clip.imageId}`,
          timelineFrame,
          atSec: +(timelineFrame / 30).toFixed(2),
          visualLayer: clip.visualLayer ?? 1,
        });
      }
    }
    return out;
  }, [timelineItems]);

  const syncedKeyframes = useMemo<SyncedKeyframeItem[]>(() => {
    if (!state) return [];
    const shotItem = (timelineItems ?? []).find(
      it => it.stableShotId === (state.v2StableShotId ?? state.stableShotId)
    );
    const resolvedStartFrame =
      shotItem?.timelineStartFrame ?? state.shotStartFrame ?? 0;
    const resolvedDurationFrames =
      (shotItem?.durationFrames && shotItem.durationFrames > 0
        ? shotItem.durationFrames
        : null) ??
      state.shotDurationFrames ??
      Math.max(30, Math.round(((shotItem?.plannedDurationMs ?? (state.durationSec ?? 8) * 1000) / 1000) * 30));

    let effectivePlanned = state.plannedFrames ?? [];
    const hasClipsInSpan = liveTimelineClips.some(
      clip =>
        clip.timelineFrame >= Math.max(0, resolvedStartFrame - 15) &&
        clip.timelineFrame <= resolvedStartFrame + resolvedDurationFrames + 15
    );
    // Backfill keyframe slots only when a persisted Todo card has neither plannedFrames nor real clips on the timeline.
    if (effectivePlanned.length === 0 && !hasClipsInSpan && state.stableShotId) {
      const shotKey = state.stableShotId;
      const startImgUrl =
        state.startImageUrl ??
        state.candidates.find(c => c.imageId === state.selectedImageId)?.imageUrl ??
        null;
      const secondFrame = resolvedStartFrame + Math.max(30, Math.floor((resolvedDurationFrames - 15) / 1));
      effectivePlanned = [
        {
          index: 1,
          clipId: `kf-${shotKey}-1`,
          label: "第 1 张 · 起势画面",
          summary: state.imageUserSummary || state.instruction || "起势关键帧",
          imagePrompt: state.imagePrompt || state.instruction || "",
          timelineFrame: resolvedStartFrame,
          atSec: +(resolvedStartFrame / 30).toFixed(2),
          imageId: state.selectedImageId ?? null,
          imageUrl: startImgUrl,
        },
        {
          index: 2,
          clipId: `kf-${shotKey}-2`,
          label: "第 2 张 · 落点画面",
          summary: state.endImageId
            ? `已关联尾帧参考 #${state.endImageId}，点「放到时间线」或「改这张/换一张」即可同步剪辑栏`
            : "落点关键帧：放上或生成第二张图后，可直接把两张图之间的空白连成视频",
          imagePrompt: state.imagePrompt || state.instruction || "",
          timelineFrame: secondFrame,
          atSec: +(secondFrame / 30).toFixed(2),
          imageId: state.endImageId ?? null,
          imageUrl: state.endImageUrl ?? null,
        },
      ];
    }

    return reconcileKeyframesWithTimeline({
      plannedFrames: effectivePlanned,
      timelineClips: liveTimelineClips,
      stableShotId: state.stableShotId,
      shotStartFrame: resolvedStartFrame,
      shotDurationFrames: resolvedDurationFrames,
    });
  }, [
    state,
    timelineItems,
    liveTimelineClips,
  ]);

  const keyframeGaps = useMemo<KeyframeGapItem[]>(
    () => buildKeyframeGaps(syncedKeyframes),
    [syncedKeyframes]
  );

  // Bi-directional timeline click sync: clicking an image clip on the editing timeline
  // highlights that exact keyframe in chat.
  useEffect(() => {
    if (!selectedTimelineClipId || !state) return;
    const match = syncedKeyframes.find(k => k.clipId === selectedTimelineClipId);
    if (match && state.activeKeyframeClipId !== match.clipId) {
      setState(prev =>
        prev ? { ...prev, activeKeyframeClipId: match.clipId } : prev
      );
    }
  }, [selectedTimelineClipId, syncedKeyframes, state?.activeKeyframeClipId]);

  const activeWarehouseShotId = state?.v2StableShotId ?? state?.stableShotId ?? null;
  const activeWarehouseShotNo = state?.shotNo ?? null;
  useEffect(() => {
    if (storyId && storyId > 0) {
      syncWarehouseShot(storyId, activeWarehouseShotId, activeWarehouseShotNo);
    }
  }, [storyId, activeWarehouseShotId, activeWarehouseShotNo]);

  const renderStepStatus = state?.steps.find(s => s.id === "render_image")?.status;
  const renderVideoStatus = state?.steps.find(s => s.id === "render_video")?.status;

  // Self-heal: never allow Step 4 to stay "done" without an actual videoTakeId.
  useEffect(() => {
    if (state && renderVideoStatus === "done" && !state.videoTakeId) {
      setState(prev =>
        prev
          ? {
              ...updateSceneStep(prev, "render_video", {
                status: "error",
                detail: "上次视频未成功提交（未扣费），已修复首帧图绑定，请重新提交",
              }),
              error: "首帧图不存在或不属于当前镜头",
            }
          : null
      );
    }
  }, [state, renderVideoStatus]);

  const autoAdoptVideoTake = useCallback(
    async (params: {
      targetShotId: string;
      takeId: number;
      videoUrl: string;
      plannedSec: number;
      shotNo?: number;
    }) => {
      if (
        !storyId ||
        !params.targetShotId ||
        !params.takeId ||
        autoAdoptedTakeIdsRef.current.has(params.takeId)
      ) {
        return;
      }
      autoAdoptedTakeIdsRef.current.add(params.takeId);
      try {
        await adoptVideoTakeMut.mutateAsync({
          storyId,
          stableShotId: params.targetShotId,
          takeId: params.takeId,
          plannedDurationSec: params.plannedSec,
          replacePrimary: true,
        });
        await utils.storyAgent.storyMaterialState.invalidate({ storyId });
        await onSynced?.();
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(
                  updateSceneStep(prev, "plan_video", {
                    status: "done",
                    detail: "已生成并确认视频",
                  }),
                  "render_video",
                  {
                    status: "done",
                    detail: `已生成并自动放到 V2 上层轨（Take #${params.takeId}）`,
                  }
                ),
                videoTakeId: params.takeId,
                videoUrl: params.videoUrl,
                videoAdopted: true,
                v2StableShotId: params.targetShotId,
                error: undefined,
              }
            : prev
        );
        onShotCompleted?.({
          shotNo: params.shotNo,
          takeId: params.takeId,
          stableShotId: params.targetShotId,
        });
        toast.success(`新镜头已生成并自动放到 V2 上层轨（Take #${params.takeId}）`);
      } catch {
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "render_video", {
                  status: "awaiting_confirm",
                  detail: `视频已渲染完成（Take #${params.takeId}），点「确认放入剪辑栏」即可上轨`,
                }),
                videoTakeId: params.takeId,
                videoUrl: params.videoUrl,
                videoAdopted: false,
                v2StableShotId: params.targetShotId,
              }
            : prev
        );
      }
    },
    [storyId, adoptVideoTakeMut, utils, onSynced, onShotCompleted]
  );
  const autoAdoptVideoTakeRef = useRef(autoAdoptVideoTake);
  autoAdoptVideoTakeRef.current = autoAdoptVideoTake;

  const activeVideoTakeId = state?.videoTakeId ?? null;
  useEffect(() => {
    if (renderVideoStatus !== "in_progress" || !activeVideoTakeId || !storyId) {
      return;
    }
    let cancelled = false;
    let inFlight = false;
    const pollOnce = () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      void refreshShotVideoStatusMutRef.current
        .mutateAsync({ takeId: activeVideoTakeId })
        .then(() => utils.storyAgent.storyMaterialState.invalidate({ storyId }))
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    };
    const timer = window.setInterval(pollOnce, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [renderVideoStatus, activeVideoTakeId, storyId, utils]);

  const shouldPollVideoTake = Boolean(
    storyId &&
      storyId > 0 &&
      ((state?.videoTakeId && renderVideoStatus === "in_progress") ||
        (state?.selectedImageId && !state.videoUrl && renderVideoStatus !== "done") ||
        (renderVideoStatus === "error" &&
          Boolean(state?.v2StableShotId || state?.stableShotId || state?.selectedImageId)))
  );
  const videoTakeSyncQuery = trpc.storyAgent.storyMaterialState.useQuery(
    { storyId: storyId ?? 0 },
    {
      enabled: shouldPollVideoTake,
      refetchInterval: renderVideoStatus === "in_progress" ? 4000 : false,
    }
  );

  useEffect(() => {
    if (!shouldPollVideoTake || !state || !videoTakeSyncQuery.data) return;
    const mat = videoTakeSyncQuery.data;
    const targetShotId = state.v2StableShotId ?? state.stableShotId ?? null;
    const targetShot = targetShotId
      ? (mat.shots ?? []).find(s => s.stableShotId === targetShotId)
      : undefined;
    const allTakes = (mat.shots ?? []).flatMap(s => s.videoTakes ?? []);
    const byId = state.videoTakeId
      ? allTakes.find(t => t.id === state.videoTakeId)
      : undefined;
    const latestAvailableForImage = allTakes
      .filter(
        t =>
          t.status === "available" &&
          Boolean(t.videoUrl) &&
          t.sourceImageId === state.selectedImageId
      )
      .sort((a, b) => b.id - a.id)[0];
    const latestAvailableForShot =
      (targetShot?.currentVideo?.status === "available" && targetShot.currentVideo.videoUrl
        ? targetShot.currentVideo
        : null) ??
      (targetShot?.videoTakes ?? [])
        .filter(t => t.status === "available" && Boolean(t.videoUrl))
        .sort((a, b) => b.id - a.id)[0] ??
      latestAvailableForImage;
    const take = state.videoTakeId ? byId : latestAvailableForShot;
    if (!take && !latestAvailableForShot) return;
    if (
      take &&
      (take.status === "failed" ||
        take.status === "timeout" ||
        take.status === "unfollowable") &&
      latestAvailableForShot &&
      latestAvailableForShot.videoUrl &&
      (latestAvailableForShot.id > (state.videoTakeId ?? 0) ||
        targetShot?.currentVideo?.id === latestAvailableForShot.id)
    ) {
      const adopted = targetShot?.currentVideo?.id === latestAvailableForShot.id;
      setState(prev =>
        prev
          ? {
              ...updateSceneStep(
                updateSceneStep(prev, "plan_video", {
                  status: "done",
                  detail: adopted ? "已生成并确认视频" : "已生成视频，等待预览确认",
                }),
                "render_video",
                {
                  status: adopted ? "done" : "awaiting_confirm",
                  detail: adopted
                    ? `已上 V2 轨（Take #${latestAvailableForShot.id}）`
                    : `视频已渲染完成（Take #${latestAvailableForShot.id}），请预览确认`,
                }
              ),
              videoTakeId: latestAvailableForShot.id,
              videoUrl: latestAvailableForShot.videoUrl,
              videoAdopted: adopted,
              v2StableShotId:
                latestAvailableForShot.stableShotId || prev.v2StableShotId || null,
              error: undefined,
            }
          : prev
      );
      return;
    }
    if (!take) return;
    if (take.status === "available" && take.videoUrl) {
      if (renderVideoStatus === "in_progress") {
        const targetShotId =
          take.stableShotId || state.v2StableShotId || state.stableShotId || "";
        const plannedSec = Math.max(
          0.1,
          Math.min(45, Number(state.videoQuote?.durationSec ?? 5))
        );
        void autoAdoptVideoTakeRef.current({
          targetShotId,
          takeId: take.id,
          videoUrl: take.videoUrl,
          plannedSec,
          shotNo: state.shotNo,
        });
      } else {
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(
                  updateSceneStep(prev, "plan_video", {
                    status: "done",
                    detail: "已生成视频，等待预览确认",
                  }),
                  "render_video",
                  {
                    status: "awaiting_confirm",
                    detail: `视频已渲染完成（Take #${take.id}），请预览：满意点「确认放入剪辑栏 · 改下一镜」，不满意可调运镜重渲`,
                  }
                ),
                videoTakeId: take.id,
                videoUrl: take.videoUrl,
                v2StableShotId: take.stableShotId || prev.v2StableShotId || null,
                error: undefined,
              }
            : prev
        );
      }
    } else if (
      take.status === "failed" ||
      take.status === "timeout" ||
      take.status === "unfollowable"
    ) {
      const errMsg = take.errorMessage || "视频渲染失败，请重试或调整运镜提示词";
      setState(prev =>
        prev && prev.videoTakeId === take.id
          ? {
              ...updateSceneStep(prev, "render_video", {
                status: "error",
                detail: errMsg,
              }),
              error: errMsg,
            }
          : prev
      );
    }
  }, [shouldPollVideoTake, renderVideoStatus, state?.videoTakeId, state?.selectedImageId, state?.v2StableShotId, state?.stableShotId, videoTakeSyncQuery.data]);
  const shouldSyncNewShotImages = Boolean(
    storyId && storyId > 0 && state?.stableShotId && state.candidates.length > 0
  );
  const shotImagesSyncQuery = trpc.storyAgent.storyMaterialState.useQuery(
    { storyId: storyId ?? 0 },
    { enabled: shouldSyncNewShotImages }
  );

  useEffect(() => {
    if (!shouldSyncNewShotImages || !state?.stableShotId || !shotImagesSyncQuery.data) return;
    const shot = (shotImagesSyncQuery.data.shots ?? []).find(
      s => s.stableShotId === state.stableShotId
    );
    if (!shot?.imageVersions?.length) return;
    const existingIds = new Set(state.candidates.map(c => c.imageId));
    const maxExistingId = Math.max(...state.candidates.map(c => c.imageId), 0);
    const newer = shot.imageVersions
      .filter(img => img.id > maxExistingId && img.imageUrl && !existingIds.has(img.id))
      .sort((a, b) => b.id - a.id)
      .slice(0, 4);
    if (!newer.length) return;
    setState(prev => {
      if (!prev || prev.stableShotId !== state.stableShotId) return prev;
      const prevIds = new Set(prev.candidates.map(c => c.imageId));
      const fresh = newer
        .filter(img => !prevIds.has(img.id))
        .map((img, idx) => ({
          imageId: img.id,
          imageUrl: img.imageUrl,
          index: idx,
          isNew: true,
        }));
      if (!fresh.length) return prev;
      const merged = [
        ...fresh,
        ...prev.candidates.map(c => ({ ...c, isNew: false })),
      ]
        .slice(0, 8)
        .map((c, idx) => ({ ...c, index: idx }));
      return {
        ...updateSceneStep(prev, "render_image", {
          status: "awaiting_confirm",
          detail: `新图已出（${fresh.map(f => `#${f.imageId}`).join("、")}），已置顶到候选列表`,
        }),
        candidates: merged,
        error: undefined,
      };
    });
  }, [shouldSyncNewShotImages, state?.stableShotId, state?.candidates, shotImagesSyncQuery.data]);

  const shouldSyncWarehouseCandidates = Boolean(
    storyId &&
      storyId > 0 &&
      state?.stableShotId &&
      (!state.candidates || state.candidates.length === 0) &&
      (renderStepStatus === "error" || renderStepStatus === "in_progress")
  );
  const storySyncQuery = trpc.storyAgent.storyGet.useQuery(
    { id: storyId ?? 0 },
    {
      enabled: shouldSyncWarehouseCandidates,
      refetchInterval: renderStepStatus === "in_progress" ? 4000 : false,
    }
  );

  useEffect(() => {
    if (!shouldSyncWarehouseCandidates || !state?.stableShotId) return;
    const body = storySyncQuery.data?.body as
      | {
          storyboardImageTasks?: Array<{
            createdAt?: number;
            shotIdentity?: string;
            status?: string;
            result?: {
              status?: string;
              candidates?: Array<{ imageId?: number; imageUrl?: string }>;
            };
          }>;
        }
      | undefined;
    const tasks = Array.isArray(body?.storyboardImageTasks)
      ? body.storyboardImageTasks.filter(t => t.shotIdentity === state.stableShotId)
      : [];
    if (!tasks.length) return;
    tasks.sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0));
    const latest = tasks[0];
    if (
      latest?.status === "succeeded" &&
      latest.result?.status === "ok" &&
      Array.isArray(latest.result.candidates)
    ) {
      const candidates: SceneImageCandidate[] = latest.result.candidates
        .map((c, idx) => ({
          imageId: Number(c.imageId ?? 0),
          imageUrl: String(c.imageUrl ?? ""),
          index: idx,
        }))
        .filter(c => c.imageId > 0 && c.imageUrl);
      if (candidates.length > 0) {
        setState(prev => {
          if (!prev || prev.stableShotId !== state.stableShotId) return prev;
          if (prev.candidates && prev.candidates.length > 0) return prev;
          const stepDone = updateSceneStep(prev, "plan_image", {
            status: "done",
            detail: "已确认画面方案与报价",
          });
          return {
            ...updateSceneStep(stepDone, "render_image", {
              status: "awaiting_confirm",
              detail: `已同步仓库中最新生成的 ${candidates.length} 张候选图，点选一张后自动推导视频方案`,
            }),
            candidates,
            error: undefined,
          };
        });
      }
    }
  }, [shouldSyncWarehouseCandidates, state?.stableShotId, storySyncQuery.data]);

  useEffect(() => {
    const map = readHooksByShot(storyId);
    setHooksByShot(map);
    setState(
      focusedStableShotId
        ? map[focusedStableShotId] ?? null
        : readPersistedSceneHook(storyId)
    );
    setBusy(false);
  }, [storyId]);

  useEffect(() => {
    if (!storyId || storyId <= 0) return;
    try {
      if (state) {
        window.localStorage.setItem(`dt:scene-hook:${storyId}`, JSON.stringify(state));
        window.sessionStorage.setItem(`dt:scene-hook:${storyId}`, JSON.stringify(state));
      } else {
        window.localStorage.removeItem(`dt:scene-hook:${storyId}`);
        window.sessionStorage.removeItem(`dt:scene-hook:${storyId}`);
      }
    } catch {}
    if (state?.stableShotId) {
      setHooksByShot(prev => {
        if (prev[state.stableShotId!] === state) return prev;
        return { ...prev, [state.stableShotId!]: state };
      });
    }
  }, [storyId, state]);

  useEffect(() => {
    if (!storyId || storyId <= 0) return;
    try {
      if (Object.keys(hooksByShot).length > 0) {
        window.localStorage.setItem(
          `dt:scene-hooks-by-shot:${storyId}`,
          JSON.stringify(hooksByShot)
        );
      } else {
        window.localStorage.removeItem(`dt:scene-hooks-by-shot:${storyId}`);
      }
      if (savedHooks.length) {
        window.localStorage.setItem(
          `dt:scene-hook-saved:${storyId}`,
          JSON.stringify(savedHooks)
        );
      } else {
        window.localStorage.removeItem(`dt:scene-hook-saved:${storyId}`);
      }
    } catch {}
  }, [storyId, hooksByShot, savedHooks]);

  // Auto-switch active Todo state when the user focuses a different shot on the timeline.
  // Progress for the previous shot stays automatically persisted under its own stableShotId.
  const hooksByShotRef = useRef(hooksByShot);
  hooksByShotRef.current = hooksByShot;
  const startVideoPlanForShotRef = useRef<
    ((params: {
      stableShotId: string;
      shotNo: number;
      title?: string;
      instruction?: string;
      firstImageId: number;
      firstImageUrl?: string | null;
      endImageId?: number | null;
      endImageUrl?: string | null;
      middleReferenceFrames?: Array<{ imageId: number; imageUrl: string }>;
      durationSec?: number;
      anchorTimelineFrame?: number | null;
      autoOpenComposer?: boolean;
    }) => Promise<boolean>) | null
  >(null);
  const launchComposerWithStateRef = useRef<
    ((targetHook: SceneVisualHookState) => Promise<void>) | null
  >(null);
  const prevFocusedShotRef = useRef<string | null>(focusedStableShotId ?? null);
  useEffect(() => {
    const nextId = focusedStableShotId ?? null;
    const focusChanged = prevFocusedShotRef.current !== nextId;
    prevFocusedShotRef.current = nextId;
    if (!nextId) return;

    setState(curr => {
      if (!focusChanged) {
        if (
          curr?.stableShotId === nextId &&
          typeof focusedShotNo === "number" &&
          focusedShotNo > 0 &&
          curr.shotNo !== focusedShotNo
        ) {
          return { ...curr, shotNo: focusedShotNo };
        }
        return curr;
      }
      const target =
        curr?.stableShotId === nextId ? curr : hooksByShotRef.current[nextId] ?? null;
      if (!target) return null;
      if (
        typeof focusedShotNo === "number" &&
        focusedShotNo > 0 &&
        target.shotNo !== focusedShotNo
      ) {
        return { ...target, shotNo: focusedShotNo };
      }
      return target;
    });
  }, [focusedStableShotId, focusedShotNo]);

  const parkCurrent = useCallback(() => {
    setState(prev => {
      if (prev?.stableShotId) {
        setHooksByShot(map => ({ ...map, [prev.stableShotId!]: prev }));
      }
      return null;
    });
  }, []);

  const resumeSaved = useCallback(
    (id: string) => {
      const found = Object.values(hooksByShot).find(item => item.id === id);
      if (found) {
        setState(found);
      }
    },
    [hooksByShot]
  );

  const removeSaved = useCallback(
    (id: string) => {
      setHooksByShot(map => {
        const next = { ...map };
        for (const [k, v] of Object.entries(next)) {
          if (v.id === id) delete next[k];
        }
        return next;
      });
    },
    []
  );

  const continueIntoTrailingGap = useCallback(
    async (params: {
      anchorStableShotId?: string;
      timelineFrame?: number;
      referenceImageIds?: number[];
      instruction?: string;
      onShotFocused?: (info: { stableShotId: string; shotNo: number; timelineFrame: number }) => void;
      onAssistantReply?: (replyText: string) => void;
    }): Promise<boolean> => {
      if (!storyId || storyId <= 0) return false;
      const mat = await utils.storyAgent.storyMaterialState
        .fetch({ storyId })
        .catch(() => null);
      const matItems = mat?.timeline?.items ?? timelineItems ?? [];
      if (!matItems.length) return false;

      const onTimelineIds = new Set(matItems.map(it => it.stableShotId));
      const refIds = Array.from(
        new Set((params.referenceImageIds ?? []).filter(id => id > 0))
      ).slice(0, 4);
      const remembered = refIds.length ? getRememberedFrameSeekDetail(refIds[0]) : null;
      const matchedClip = refIds.length
        ? liveTimelineClips.find(c => c.imageId === refIds[0])
        : undefined;

      // 7-level owner shot resolution so referencing any image/frame works regardless of playhead position or reload
      const explicitShotNo = params.instruction
        ? extractContinuationAnchorShotNo(params.instruction)
        : null;
      const explicitShotId =
        explicitShotNo != null && mat?.shots?.length
          ? mat.shots.find(s => s.shotNo === explicitShotNo)?.stableShotId ?? null
          : null;
      const resolveOwnerShotIdForImage = (imgId: number): string | null => {
        const fromItem = matItems.find(it => it.referencedImageId === imgId);
        if (fromItem) return fromItem.stableShotId;
        const fromShotMat = mat?.shots?.find(
          s =>
            onTimelineIds.has(s.stableShotId) &&
            (s.currentImage?.id === imgId ||
              s.imageVersions.some(v => v.id === imgId) ||
              (s.relatedImages ?? []).some(v => v.id === imgId) ||
              (s.videoTakes ?? []).some(t => t.sourceImageId === imgId))
        );
        if (fromShotMat) return fromShotMat.stableShotId;
        const fromWarehouse = mat?.warehouseImages?.find(w => w.id === imgId);
        if (fromWarehouse) {
          if (fromWarehouse.shotIdentity && onTimelineIds.has(fromWarehouse.shotIdentity)) {
            return fromWarehouse.shotIdentity;
          }
          const libHit = (fromWarehouse.libraryShotIds ?? []).find(id =>
            onTimelineIds.has(id)
          );
          if (libHit) return libHit;
        }
        return null;
      };
      const imageOwnerShotId = refIds.length ? resolveOwnerShotIdForImage(refIds[0]) : null;
      const anchorFrame =
        remembered?.timelineFrame ??
        matchedClip?.timelineFrame ??
        (typeof params.timelineFrame === "number" ? params.timelineFrame : undefined);
      const anchorFromFrame =
        typeof anchorFrame === "number"
          ? resolveShotAtTimelineFrame(matItems, anchorFrame)
          : null;
      const anchorShotId =
        (explicitShotId && onTimelineIds.has(explicitShotId) ? explicitShotId : null) ??
        (remembered?.stableShotId && onTimelineIds.has(remembered.stableShotId)
          ? remembered.stableShotId
          : null) ??
        (matchedClip?.ownerStableShotId && onTimelineIds.has(matchedClip.ownerStableShotId)
          ? matchedClip.ownerStableShotId
          : null) ??
        imageOwnerShotId ??
        params.anchorStableShotId ??
        anchorFromFrame?.stableShotId ??
        matItems[0]?.stableShotId;
      if (!anchorShotId) return false;

      const anchorItem = matItems.find(it => it.stableShotId === anchorShotId);
      const anchorStartFrame = Math.max(0, anchorItem?.timelineStartFrame ?? 0);
      const anchorDurationFrames = Math.max(
        1,
        anchorItem?.durationFrames ??
          Math.round(((anchorItem?.plannedDurationMs ?? 8000) / 1000) * 30)
      );
      const anchorEndFrame = anchorStartFrame + anchorDurationFrames;
      const maxTimelineEndFrame = matItems.reduce((max, it) => {
        const end =
          (it.timelineStartFrame ?? 0) +
          Math.max(
            1,
            it.durationFrames ?? Math.round(((it.plannedDurationMs ?? 8000) / 1000) * 30)
          );
        return Math.max(max, end);
      }, 0);

      const gaps = detectTimelineVisualGaps({
        items: matItems,
        subtitleTracks: mat?.timeline?.extensions?.subtitleTracks,
        audioTracks: mat?.timeline?.extensions?.audioTracks,
        minGapFrames: 30,
      });
      const trailingGap = findTrailingVisualGapForShot(
        gaps,
        anchorShotId,
        anchorEndFrame,
        15
      );

      // Pick continuity reference images: explicit refs first, else anchor shot's tail/current image
      const effectiveRefIds = [...refIds];
      if (!effectiveRefIds.length && mat) {
        const anchorMat = mat.shots.find(s => s.stableShotId === anchorShotId);
        const tailClip = (anchorItem?.visualClips ?? [])
          .filter(c => !isBookPacingVisualClip(c) && (c.takeId > 0 || Boolean(c.videoUrl)))
          .slice(-1)[0];
        const tailTake = tailClip?.takeId
          ? anchorMat?.videoTakes?.find(t => t.id === tailClip.takeId)
          : anchorMat?.currentVideo;
        const fallbackImgId =
          tailTake?.sourceImageId ??
          anchorMat?.currentImage?.id ??
          anchorItem?.referencedImageId ??
          null;
        if (typeof fallbackImgId === "number" && fallbackImgId > 0) {
          effectiveRefIds.push(fallbackImgId);
        }
      }

      const gapStartFrame = trailingGap?.startFrame ?? anchorEndFrame;
      const gapDurationFrames = trailingGap
        ? Math.max(30, Math.min(3600, trailingGap.durationFrames))
        : 150;
      const shouldRipple = !trailingGap && anchorEndFrame < maxTimelineEndFrame;
      const gapDialogue = trailingGap?.dialogueSummary?.trim() || "";
      const userHint = params.instruction?.trim() || "";
      const subjectLabel = gapDialogue
        ? gapDialogue.slice(0, 24)
        : userHint
          ? userHint.slice(0, 24)
          : "承接空白镜头";

      setBusy(true);
      try {
        // Insert a real shot spanning the trailing blank gap (do NOT set referencedImageId
        // to the previous shot's frame; pass it as continuity reference to the planner instead).
        const inserted = await insertShotMut.mutateAsync({
          storyId,
          stableShotId: anchorShotId,
          timelineFrame: gapStartFrame,
          durationFrames: gapDurationFrames,
          visualLayer: 0,
          rippleFollowingItems: shouldRipple,
          subject: subjectLabel,
          ...(gapDialogue ? { dialogue: gapDialogue, scriptText: gapDialogue } : {}),
        });
        if (inserted.status !== "ok" || !inserted.insertedStableShotId) {
          throw new Error(
            inserted.status === "error" ? inserted.error : "创建后方空白镜头失败"
          );
        }
        const newShotId = inserted.insertedStableShotId;
        const renumbered = await renumberShotsMut.mutateAsync({ storyId });
        const newShotNo =
          renumbered.order.find(o => o.stableShotId === newShotId)?.shotNo ??
          inserted.insertedShotNo;
        await Promise.all([
          utils.storyAgent.storyGet.invalidate({ id: storyId }),
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        ]);
        await onSynced?.();

        if (params.onShotFocused) {
          params.onShotFocused({
            stableShotId: newShotId,
            shotNo: newShotNo,
            timelineFrame: gapStartFrame,
          });
        } else {
          syncWarehouseShot(storyId, newShotId, newShotNo);
        }

        const planInstruction = [
          userHint || "沿用上一镜参考画面的机位角度与画风，自然承接后方空白段",
          gapDialogue
            ? `本段空白对应的台词与剧情：「${gapDialogue}」`
            : "",
          effectiveRefIds.length
            ? `请严格延续参考画面 ${effectiveRefIds.map(id => `#${id}`).join("、")} 的机位视角、空间朝向与美术风格。`
            : "",
        ]
          .filter(Boolean)
          .join("\n");

        const initial: SceneVisualHookState = {
          ...createSceneVisualHook(planInstruction, newShotId),
          shotNo: newShotNo,
          stableShotId: newShotId,
          title: subjectLabel,
          shotStartFrame: gapStartFrame,
          shotDurationFrames: gapDurationFrames,
          durationSec: Math.max(2, Math.min(45, Math.round(gapDurationFrames / 30))),
          timelineSec: +(gapStartFrame / 30).toFixed(2),
          anchorTimelineFrame: gapStartFrame,
          ...(effectiveRefIds.length ? { pinnedReferenceImageIds: effectiveRefIds } : {}),
        };
        setState(initial);

        const plan = await proposeVisualMut.mutateAsync({
          storyId,
          stableShotId: newShotId,
          timelineFrame: gapStartFrame,
          ...(effectiveRefIds.length ? { referenceImageIds: effectiveRefIds } : {}),
          instruction: planInstruction.slice(0, 1000),
        });
        const plannedFrames: PlannedKeyframeSlot[] = (plan.plannedFrames ?? []).map(
          frame => ({
            index: frame.index,
            clipId: frame.clipId,
            label: frame.label,
            summary: frame.summary,
            imagePrompt: frame.imagePrompt,
            timelineFrame: frame.timelineFrame,
            atSec: frame.atSec,
          })
        );
        const frameCount = plannedFrames.length || 1;
        setState({
          ...updateSceneStep(initial, "plan_image", {
            status: "awaiting_confirm",
            detail: trailingGap
              ? `已在 ${trailingGap.startSec}s–${trailingGap.endSec}s 空白段建好第 ${String(newShotNo).padStart(2, "0")} 镜并规划 ${frameCount} 张承接关键帧（免费规划，确认报价后再出图）`
              : `已新建第 ${String(newShotNo).padStart(2, "0")} 镜并规划 ${frameCount} 张承接关键帧`,
          }),
          shotNo: plan.shotNo || newShotNo,
          stableShotId: plan.stableShotId || newShotId,
          title: plan.title || subjectLabel,
          durationSec: plan.durationSec,
          timelineSec: plan.timelineSec,
          shotStartFrame: plan.shotStartFrame,
          shotDurationFrames: plan.shotDurationFrames,
          targetImageUrl: plan.targetImageUrl,
          styleReferenceImageUrl: plan.styleReferenceImageUrl,
          filmStyleImageId: plan.filmStyleImageId,
          pinnedReferenceImageIds: effectiveRefIds.length ? effectiveRefIds : undefined,
          styleLabel: plan.styleLabel,
          imageUserSummary: plan.userSummary,
          picturePlanReason: plan.picturePlanReason,
          plannedFrames,
          activeKeyframeClipId: plannedFrames[0]?.clipId ?? null,
          imagePrompt: plan.imagePrompt,
          imageQuote: plan.imageQuote,
        });
        const code = String(newShotNo).padStart(2, "0");
        const replySummary = trailingGap
          ? `已在 ${trailingGap.startSec}s–${trailingGap.endSec}s 空白段建好第 ${code} 镜（${trailingGap.durationSec}s，未移动后续音画）${gapDialogue ? `，对应台词：「${gapDialogue}」` : ""}，并规划了 ${frameCount} 张承接关键帧（待你确认报价后再出图）。`
          : `已新建第 ${code} 镜（${(gapDurationFrames / 30).toFixed(1)}s${shouldRipple ? "，后续镜头已顺移避免重叠" : ""}），并规划了 ${frameCount} 张承接关键帧（待你确认报价后再出图）。`;
        params.onAssistantReply?.(replySummary);
        toast.success(
          trailingGap
            ? `已定位空白段并创建第 ${code} 镜，已生成免费分帧方案`
            : `已创建第 ${code} 镜，已生成免费分帧方案`
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "承接后方空白镜头失败";
        toast.error(msg);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [
      storyId,
      timelineItems,
      liveTimelineClips,
      insertShotMut,
      renumberShotsMut,
      proposeVisualMut,
      utils,
      onSynced,
    ]
  );

  const start = useCallback(
    async (params: {
      instruction: string;
      stableShotId?: string;
      timelineFrame?: number;
      referenceImageIds?: number[];
      autoOpenComposer?: boolean;
      onShotFocused?: (info: { stableShotId: string; shotNo: number; timelineFrame: number }) => void;
      onAssistantReply?: (replyText: string) => void;
    }) => {
      if (!storyId || storyId <= 0) return false;
      const refIds = (params.referenceImageIds ?? []).slice(0, 4);
      const remembered = refIds.length ? getRememberedFrameSeekDetail(refIds[0]) : null;
      const matchedClip =
        refIds.length === 1
          ? liveTimelineClips.find(c => c.imageId === refIds[0])
          : undefined;
      const refMatchesExplicitTarget =
        !params.stableShotId ||
        !remembered?.stableShotId ||
        remembered.stableShotId === params.stableShotId;
      const anchorFrame = refMatchesExplicitTarget
        ? (remembered?.timelineFrame ?? matchedClip?.timelineFrame ?? params.timelineFrame)
        : params.timelineFrame;
      const anchorShot =
        typeof anchorFrame === "number" && timelineItems?.length
          ? resolveShotAtTimelineFrame(timelineItems, anchorFrame)
          : null;
      const resolvedShotId =
        params.stableShotId ?? anchorShot?.stableShotId ?? remembered?.stableShotId;
      const effectiveTimelineFrame =
        typeof anchorFrame === "number" &&
        (!params.stableShotId || anchorShot?.stableShotId === params.stableShotId)
          ? anchorFrame
          : undefined;

      if (isTrailingContinuationOrGapShotRequest(params.instruction)) {
        return continueIntoTrailingGap({
          anchorStableShotId: resolvedShotId,
          timelineFrame: anchorFrame,
          referenceImageIds: refIds,
          instruction: params.instruction,
          onShotFocused: params.onShotFocused,
          onAssistantReply: params.onAssistantReply,
        });
      }

      if (refIds.length === 1 && isSingleImageNewShotRequest(params.instruction, 1)) {
        const fallbackFirst = (timelineItems ?? [])[0];
        const targetStableShotId =
          resolvedShotId ?? fallbackFirst?.stableShotId ?? "";
        const targetShotNo =
          anchorShot?.shotNo ??
          (targetStableShotId && timelineItems?.length
            ? Math.max(
                1,
                timelineItems.findIndex(it => it.stableShotId === targetStableShotId) + 1
              )
            : 1);
        const targetStartFrame =
          typeof anchorFrame === "number"
            ? anchorFrame
            : anchorShot?.shotStartFrame ?? fallbackFirst?.timelineStartFrame ?? 0;
        const warehouseMatch = (warehouseImages ?? []).find(
          w => w.id === refIds[0]
        );
        const firstImageUrl =
          matchedClip?.imageUrl ?? warehouseMatch?.imageUrl ?? null;
        if (targetStableShotId && startVideoPlanForShotRef.current) {
          const started = await startVideoPlanForShotRef.current({
            stableShotId: targetStableShotId,
            shotNo: targetShotNo,
            firstImageId: refIds[0],
            firstImageUrl,
            endImageId: null,
            anchorTimelineFrame: targetStartFrame,
            instruction: params.instruction,
            autoOpenComposer: true,
          });
          if (started) return true;
        }
      }

      // Preserve any existing shot progress before starting a new shot.
      if (state && state.stableShotId && state.stableShotId !== resolvedShotId) {
        setHooksByShot(map => ({ ...map, [state.stableShotId!]: state }));
      }
      const initial = {
        ...createSceneVisualHook(params.instruction, resolvedShotId),
        ...(refIds.length ? { pinnedReferenceImageIds: refIds } : {}),
        ...(typeof effectiveTimelineFrame === "number"
          ? { anchorTimelineFrame: effectiveTimelineFrame }
          : {}),
      };
      setState(initial);
      setBusy(true);
      try {
        const plan = await proposeVisualMut.mutateAsync({
          storyId,
          instruction: params.instruction,
          ...(resolvedShotId ? { stableShotId: resolvedShotId } : {}),
          ...(typeof effectiveTimelineFrame === "number"
            ? { timelineFrame: effectiveTimelineFrame }
            : {}),
          ...(refIds.length ? { referenceImageIds: refIds } : {}),
        });
        const plannedFrames: PlannedKeyframeSlot[] = (plan.plannedFrames ?? []).map(
          frame => ({
            index: frame.index,
            clipId: frame.clipId,
            label: frame.label,
            summary: frame.summary,
            imagePrompt: frame.imagePrompt,
            ...(frame.cameraAngleRationale
              ? { cameraAngleRationale: frame.cameraAngleRationale }
              : {}),
            timelineFrame: frame.timelineFrame,
            atSec: frame.atSec,
          })
        );
        const frameCount = plannedFrames.length || 1;
        const planDetail = refIds.length
          ? `已提取你引用的 ${refIds.length} 张参考图，规划了 ${frameCount} 张关键帧（与剪辑栏时间点同步），可逐张生图/改图/换图`
          : plan.spatialAnchorSource === "auto-widest" && plan.spatialAnchorLabel
            ? `未指定素材，已自动锚定 ${plan.spatialAnchorLabel} 推导场景与人物站位，规划 ${frameCount} 张关键帧`
            : `已为第 ${String(plan.shotNo).padStart(2, "0")} 镜规划 ${frameCount} 张关键帧，每张都可随时生图、改图或换图，放上时间线后可直接连成视频`;
        const nextState: SceneVisualHookState = {
          ...updateSceneStep(initial, "plan_image", {
            status: "awaiting_confirm",
            detail: planDetail,
          }),
          shotNo: plan.shotNo,
          stableShotId: plan.stableShotId,
          title: plan.title,
          durationSec: plan.durationSec,
          timelineSec: plan.timelineSec,
          shotStartFrame: plan.shotStartFrame,
          shotDurationFrames: plan.shotDurationFrames,
          anchorTimelineFrame: effectiveTimelineFrame,
          targetImageUrl: plan.targetImageUrl,
          styleReferenceImageUrl: plan.styleReferenceImageUrl,
          filmStyleImageId: plan.filmStyleImageId,
          spatialAnchorImageId: plan.establishingAnchorImageId ?? null,
          spatialAnchorSource: plan.spatialAnchorSource,
          spatialAnchorLabel: plan.spatialAnchorLabel,
          ...(plan.worldStageMap ? { worldStageMap: plan.worldStageMap } : {}),
          pinnedReferenceImageIds: refIds.length ? refIds : undefined,
          styleLabel: plan.styleLabel,
          imageUserSummary: plan.userSummary,
          picturePlanReason: plan.picturePlanReason,
          plannedFrames,
          activeKeyframeClipId: plannedFrames[0]?.clipId ?? null,
          imagePrompt: plan.imagePrompt,
          imageQuote: plan.imageQuote,
        };
        setState(nextState);
        params.onShotFocused?.({
          stableShotId: plan.stableShotId,
          shotNo: plan.shotNo,
          timelineFrame: plan.shotStartFrame,
        });
        params.onAssistantReply?.(
          `已建立第 ${String(plan.shotNo).padStart(2, "0")} 镜生图流程${refIds.length ? `（已带入 ${refIds.length} 张参考图）` : ""}，规划 ${frameCount} 张画面${params.autoOpenComposer ? "并打开生图工作台" : ""}，确认描述与算力后即可直接生成并放入该镜。`
        );
        if (params.autoOpenComposer && launchComposerWithStateRef.current) {
          await launchComposerWithStateRef.current(nextState);
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "推导画面方案失败";
        setState({
          ...updateSceneStep(initial, "plan_image", {
            status: "error",
            detail: msg,
          }),
          error: msg,
        });
        return true;
      } finally {
        setBusy(false);
      }
    },
    [storyId, state, liveTimelineClips, timelineItems, warehouseImages, proposeVisualMut, continueIntoTrailingGap]
  );

  const refineWithFeedback = useCallback(
    async (params: { feedback: string; referenceImageIds?: number[] }) => {
      if (!storyId || !state) return false;
      const refIds = (params.referenceImageIds ?? []).slice(0, 4);
      const combinedInstruction = refIds.length
        ? `${params.feedback}（参考已选图片：${refIds.map(id => `#${id}`).join("、")}）`
        : params.feedback;
      const working: SceneVisualHookState = {
        ...updateSceneStep(
          updateSceneStep(state, "render_image", { status: "pending", detail: undefined }),
          "plan_image",
          { status: "in_progress", detail: "正在按你的最新想法重新梳理画面方案与提示词…" }
        ),
        instruction: combinedInstruction,
        candidates: [],
        selectedImageId: undefined,
        baseCandidateImageId: refIds[0] ?? null,
        pinnedReferenceImageIds: refIds.length ? refIds : undefined,
        error: undefined,
      };
      setState(working);
      setBusy(true);
      try {
        const plan = await proposeVisualMut.mutateAsync({
          storyId,
          instruction: combinedInstruction,
          ...(state.stableShotId ? { stableShotId: state.stableShotId } : {}),
        });
        setState({
          ...updateSceneStep(working, "plan_image", {
            status: "awaiting_confirm",
            detail: refIds.length
              ? `已按你的想法结合 ${refIds.length} 张参考图重新梳理方案，请确认生图`
              : "已按你的最新想法重新梳理方案与提示词，请确认生图",
          }),
          imageUserSummary: plan.userSummary,
          imagePrompt: plan.imagePrompt,
          imageQuote: plan.imageQuote,
          filmStyleImageId: plan.filmStyleImageId,
          pinnedReferenceImageIds: refIds.length ? refIds : undefined,
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "重新梳理画面方案失败";
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "plan_image", { status: "error", detail: msg }),
                error: msg,
              }
            : null
        );
        return true;
      } finally {
        setBusy(false);
      }
    },
    [storyId, state, liveTimelineClips, timelineItems, warehouseImages, proposeVisualMut, continueIntoTrailingGap]
  );

  const submitRenderImage = useCallback(
    async (params: {
      instruction: string;
      references: ShotRenderReferences;
      referenceUrls?: string[];
      imageProvider?: "midjourney" | "gpt-image";
      gptImageQuality?: "medium" | "high";
      estimatedCny?: number;
      textStyleOnly?: boolean;
      frames?: ImageGenerationFrameDraft[];
    }) => {
      if (!storyId || !state || !state.imageQuote) return;
      const frameList: ImageGenerationFrameDraft[] =
        params.frames && params.frames.length > 0
          ? params.frames
          : [
              {
                index: 1,
                roleLabel: "",
                userDescription: params.instruction.trim(),
                instruction: params.instruction.trim(),
                references: params.references,
                referenceUrls: params.referenceUrls,
              },
            ];
      if (!frameList[0]?.instruction.trim()) return;
      setBusy(true);
      const provider = params.imageProvider ?? "midjourney";
      const isGpt = provider === "gpt-image";
      const gptQuality = params.gptImageQuality ?? "medium";
      const totalEstimatedCny = params.estimatedCny ?? state.imageQuote.estimatedCny;
      const unitEstimatedCny = +(totalEstimatedCny / frameList.length).toFixed(2);
      const textOnly = Boolean(params.textStyleOnly);
      const isParallel = frameList.length > 1;
      const statuses: ParallelFrameRenderStatus[] = frameList.map(frame => ({
        index: frame.index,
        roleLabel: frame.roleLabel,
        state: "running",
      }));
      let working = updateSceneStep(
        {
          ...state,
          imagePrompt:
            frameList[0].userDescription || sanitizeEditablePromptSeed(frameList[0].instruction),
          savedFramePrompts: frameList.map(
            f => f.userDescription || sanitizeEditablePromptSeed(f.instruction)
          ),
          pinnedReferenceImageIds: frameList[0].references.imageIds,
        },
        "plan_image",
        {
          status: "done",
          detail: isParallel
            ? `已确认 ${frameList.length} 张分帧画面描述与报价`
            : "已确认画面方案与报价",
        }
      );
      working = updateSceneStep(working, "render_image", {
        status: "in_progress",
        detail: isParallel
          ? formatParallelFrameProgress(statuses, false)
          : isGpt
            ? gptQuality === "medium"
              ? "正在用 GPT Image 快改生成 1 张图（预计 25-40 秒）…"
              : "正在用 GPT Image 精修生成 1 张图（预计 90-150 秒）…"
            : textOnly
              ? "正在按文字风格重新生成 4 张候选图…"
              : "正在用 MJ 生成 4 张候选图…",
      });
      setState({ ...working, error: undefined });

      const mergeCandidates = (
        base: readonly SceneImageCandidate[],
        incoming: readonly SceneImageCandidate[]
      ): SceneImageCandidate[] => {
        const freshIds = new Set(incoming.map(c => c.imageId));
        return [
          ...incoming,
          ...base
            .filter(c => !freshIds.has(c.imageId))
            .map(c => ({ ...c, isNew: false })),
        ]
          .slice(0, 12)
          .map((c, idx) => ({ ...c, index: idx }));
      };

      const storyBodyCached = utils.storyAgent.storyGet.getData({ id: storyId })?.body;
      const isBookSquareStory = Boolean(
        storyBodyCached &&
          typeof storyBodyCached === "object" &&
          !Array.isArray(storyBodyCached) &&
          "bookWorkflow" in storyBodyCached
      );

      const runOneFrame = async (
        frame: ImageGenerationFrameDraft,
        arrayIdx: number,
        serialAnchor?: { imageId: number; imageUrl: string; prevIndex: number }
      ) => {
        const requestId = crypto.randomUUID();
        const gptUrls = (frame.referenceUrls ?? []).filter(Boolean);
        const useSerialAnchor =
          isGpt &&
          Boolean(serialAnchor) &&
          !isExplicitSceneSwitchText(frame.instruction);
        const effectiveGptUrls =
          useSerialAnchor && serialAnchor
            ? [
                serialAnchor.imageUrl,
                ...gptUrls.filter(url => url !== serialAnchor.imageUrl),
              ].slice(0, 4)
            : gptUrls;
        const axisPrefix =
          useSerialAnchor &&
          serialAnchor &&
          !frame.instruction.includes(`#${serialAnchor.imageId}`)
            ? `图1＝本镜刚生成的第 ${serialAnchor.prevIndex} 帧（#${serialAnchor.imageId}），请保留与图1一致的三维建筑结构、内外方位与同一侧摄影机轴线，严禁 180° 越轴或翻转内外。\n`
            : "";
        const effectiveInstruction = `${axisPrefix}${frame.instruction}`;
        const isGptImageEdit = isGpt && effectiveGptUrls.length >= 1;
        try {
          const res = await generateImageMut.mutateAsync({
            storyId,
            shotNo: state.shotNo,
            conversationShotId: state.stableShotId,
            shotImageRequestId: requestId,
            ...(isParallel ? { multiFrameSlot: frame.index } : {}),
            imageProvider: provider,
            ...(isGpt ? { gptImageQuality: gptQuality, gptImageModel: "gpt-image-2" as const } : {}),
            prompt: effectiveInstruction,
            explicitInstruction: effectiveInstruction,
            ...(state.styleLabel ? { styleHint: state.styleLabel } : {}),
            ...(isGpt
              ? isGptImageEdit
                ? {
                    remixEdit: true,
                    ...(isBookSquareStory ? { bookSquareEdit: true } : {}),
                    referenceImageUrl: effectiveGptUrls[0],
                    ...(effectiveGptUrls.length > 1
                      ? { referenceContextImageUrls: effectiveGptUrls.slice(1) }
                      : {}),
                  }
                : {}
              : { renderReferences: frame.references }),
            autoSelect: false,
            costConfirmation: {
              accepted: true,
              estimatedCny: unitEstimatedCny,
            },
          });
          let raw = res as {
            status?: string;
            error?: string;
            providerTaskId?: string;
            recoveryPending?: boolean;
            candidates?: Array<{ imageId?: number; id?: number; imageUrl?: string }>;
            images?: Array<{ imageId?: number; id?: number; imageUrl?: string }>;
            imageId?: number;
            imageUrl?: string;
          };
          if (raw.status !== "ok" && (raw.providerTaskId || raw.recoveryPending)) {
            if (!isParallel) {
              working = updateSceneStep(working, "render_image", {
                status: "in_progress",
                detail: "任务已受理，正在等待生成完成…",
              });
              setState({ ...working, error: undefined });
            }
            const recovered = await pollStoryboardImage(
              () => recoverImageMut.mutateAsync({ storyId, requestId }),
              new AbortController().signal
            );
            if (recovered.status === "ok") {
              raw = {
                status: "ok",
                imageId: recovered.imageId,
                imageUrl: recovered.imageUrl,
                candidates: recovered.candidates,
              };
            } else {
              throw new Error(
                recovered.status === "error"
                  ? recovered.error
                  : "等待时间较长，原任务仍在后台生成，请稍后在仓库查看，不要重复提交。"
              );
            }
          }
          if (raw.status === "error") {
            throw new Error(raw.error || "生图未提交，请重试或打开原有渲染界面");
          }
          const list = Array.isArray(raw.candidates)
            ? raw.candidates
            : Array.isArray(raw.images)
              ? raw.images
              : [];
          const freshCandidates: SceneImageCandidate[] = list.length
            ? list
                .map((c, idx) => ({
                  imageId: Number(c.imageId ?? c.id ?? 0),
                  imageUrl: String(c.imageUrl ?? ""),
                  index: idx,
                  isNew: true,
                }))
                .filter(c => c.imageId > 0 && c.imageUrl)
            : raw.imageId && raw.imageUrl
              ? [{ imageId: raw.imageId, imageUrl: raw.imageUrl, index: 0, isNew: true }]
              : [];

          if (!freshCandidates.length) {
            throw new Error("生图已提交，暂未返回候选图列表，可点击下方按钮打开原有渲染界面查看");
          }

          if (isParallel) {
            statuses[arrayIdx] = {
              index: frame.index,
              roleLabel: frame.roleLabel,
              state: "done",
              imageId: freshCandidates[0]!.imageId,
            };
            const liveDetail = formatParallelFrameProgress(statuses, false);
            setState(prev =>
              prev
                ? {
                    ...updateSceneStep(prev, "render_image", {
                      status: "in_progress",
                      detail: liveDetail,
                    }),
                    candidates: mergeCandidates(prev.candidates ?? [], freshCandidates),
                    error: undefined,
                  }
                : null
            );
            void utils.storyAgent.storyMaterialState.invalidate({ storyId });
          }

          return {
            frame,
            imageId: freshCandidates[0]!.imageId,
            imageUrl: freshCandidates[0]!.imageUrl,
            freshCandidates,
          };
        } catch (frameErr) {
          const msg = frameErr instanceof Error ? frameErr.message : "生图失败";
          if (isParallel) {
            statuses[arrayIdx] = {
              index: frame.index,
              roleLabel: frame.roleLabel,
              state: "error",
              error: msg,
            };
            const liveDetail = formatParallelFrameProgress(statuses, false);
            setState(prev =>
              prev
                ? {
                    ...updateSceneStep(prev, "render_image", {
                      status: "in_progress",
                      detail: liveDetail,
                    }),
                  }
                : null
            );
          }
          throw new Error(msg);
        }
      };

      try {
        let settled: PromiseSettledResult<
          Awaited<ReturnType<typeof runOneFrame>>
        >[];
        if (isGpt && isParallel) {
          // Serial same-axis chaining for GPT Image multi-frame renders:
          // frame N inherits frame N-1 as 图1 so opposing sides never flip 180°.
          settled = [];
          let lastAnchor:
            | { imageId: number; imageUrl: string; prevIndex: number }
            | undefined;
          let abortedError: unknown = null;
          for (let arrayIdx = 0; arrayIdx < frameList.length; arrayIdx += 1) {
            const frame = frameList[arrayIdx]!;
            if (abortedError !== null) {
              const msg = "前置关键帧未成功，已停止后续同轴出图避免浪费算力";
              statuses[arrayIdx] = {
                index: frame.index,
                roleLabel: frame.roleLabel,
                state: "error",
                error: msg,
              };
              settled.push({ status: "rejected", reason: new Error(msg) });
              continue;
            }
            try {
              const out = await runOneFrame(frame, arrayIdx, lastAnchor);
              lastAnchor = {
                imageId: out.imageId,
                imageUrl: out.imageUrl,
                prevIndex: frame.index,
              };
              settled.push({ status: "fulfilled", value: out });
            } catch (err) {
              abortedError = err;
              settled.push({ status: "rejected", reason: err });
            }
          }
        } else {
          settled = await Promise.allSettled(
            frameList.map((frame, arrayIdx) => runOneFrame(frame, arrayIdx))
          );
        }
        const generatedPerFrame = settled
          .flatMap(item => (item.status === "fulfilled" ? [item.value] : []))
          .sort((a, b) => a.frame.index - b.frame.index);

        if (generatedPerFrame.length === 0) {
          if (!isParallel) {
            const firstRejected = settled.find(item => item.status === "rejected");
            throw firstRejected?.reason ?? new Error("生图失败");
          }
          const finalError = formatParallelFrameProgress(statuses, true);
          setState(prev => {
            const base = prev ?? working;
            return {
              ...updateSceneStep(base, "render_image", {
                status: "error",
                detail: finalError,
              }),
              error: finalError,
            };
          });
          return;
        }

        const orderedFreshCandidates = generatedPerFrame.flatMap(item => item.freshCandidates);
        const hasError = statuses.some(s => s.state === "error");
        const finalDetail = isParallel
          ? formatParallelFrameProgress(statuses, true)
          : `新图已出（${orderedFreshCandidates.map(c => `#${c.imageId}`).join("、")}），已置顶到候选列表`;

        const updatedPlannedFrames =
          generatedPerFrame.length >= 2
            ? generatedPerFrame.map((item, idx) => {
                const startF = working.shotStartFrame ?? 0;
                const spanF = Math.max(30, working.shotDurationFrames ?? 90);
                const stepF = Math.floor(spanF / Math.max(1, generatedPerFrame.length - 1));
                const timelineFrame = startF + idx * stepF;
                return {
                  index: idx + 1,
                  clipId: `kf-${working.stableShotId ?? working.id}-${idx + 1}`,
                  label: item.frame.roleLabel
                    ? `第 ${idx + 1} 张 · ${item.frame.roleLabel}`
                    : `第 ${idx + 1} 张`,
                  summary: item.frame.userDescription,
                  imagePrompt: item.frame.instruction,
                  timelineFrame,
                  atSec: +(timelineFrame / 30).toFixed(2),
                  imageId: item.imageId,
                  imageUrl: item.imageUrl,
                };
              })
            : working.plannedFrames;

        const videoHandoff =
          generatedPerFrame.length >= 2
            ? {
                selectedImageId: generatedPerFrame[0]!.imageId,
                startImageUrl: generatedPerFrame[0]!.imageUrl,
                endImageId: generatedPerFrame[generatedPerFrame.length - 1]!.imageId,
                endImageUrl: generatedPerFrame[generatedPerFrame.length - 1]!.imageUrl,
                middleReferenceFrames: generatedPerFrame
                  .slice(1, -1)
                  .map(item => ({ imageId: item.imageId, imageUrl: item.imageUrl })),
              }
            : {};

        setState(prev => {
          const base = prev ?? working;
          return {
            ...updateSceneStep(base, "render_image", {
              status: hasError ? "error" : "awaiting_confirm",
              detail: finalDetail,
            }),
            ...videoHandoff,
            plannedFrames: updatedPlannedFrames,
            candidates: mergeCandidates(base.candidates ?? [], orderedFreshCandidates),
            error: hasError ? finalDetail : undefined,
          };
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "生图失败";
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "render_image", {
                  status: "error",
                  detail: msg,
                }),
                error: msg,
              }
            : null
        );
      } finally {
        setBusy(false);
        void Promise.allSettled([
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
          utils.storyAgent.pendingStoryboardImages.invalidate({ storyId }),
          utils.storyAgent.storyGet.invalidate({ id: storyId }),
        ]);
      }
    },
    [storyId, state, generateImageMut, recoverImageMut, utils]
  );

  const launchComposerWithState = useCallback(
    async (
      targetHook: SceneVisualHookState,
      override?: {
        referenceImageIds?: number[];
        instruction?: string;
        defaultProvider?: "midjourney" | "gpt-image";
      }
    ) => {
      if (!storyId) return;
      setBusy(true);
      try {
        const [material, story] = await Promise.all([
          utils.storyAgent.storyMaterialState.fetch({ storyId }),
          Promise.resolve(utils.storyAgent.storyGet.getData({ id: storyId })).then(
            cached => cached ?? utils.storyAgent.storyGet.fetch({ id: storyId }).catch(() => null)
          ),
        ]);
        if (!material) {
          throw new Error("当前故事素材库尚未加载完成，请稍后重试");
        }
        const filmStyle = material.filmStyleReference;
        const explicitRefIds = (
          override?.referenceImageIds ??
          targetHook.pinnedReferenceImageIds ??
          (targetHook.baseCandidateImageId ? [targetHook.baseCandidateImageId] : [])
        ).slice(0, 4);
        const targetShotIdForImport =
          targetHook.v2StableShotId ?? targetHook.stableShotId ?? null;
        const resolvedStoryCtx = resolveTimelineShotContext({
          body: story?.body,
          timeline: material.timeline,
          stableShotId: targetShotIdForImport,
          shotNo: targetHook.shotNo,
          timelineFrame: targetHook.anchorTimelineFrame,
        });
        const rawInitialPrompt = sanitizeEditablePromptSeed(
          override?.instruction ??
            targetHook.imagePrompt ??
            targetHook.instruction ??
            ""
        );
        const editCandidateId =
          override && override.instruction === "" && override.referenceImageIds?.length === 1
            ? override.referenceImageIds[0]
            : null;
        const draftKey =
          composerDraftStorageKey(
            storyId,
            targetShotIdForImport,
            `shot-${targetHook.shotNo ?? 0}`,
            editCandidateId
          ) ?? undefined;
        const plannedFrameSeeds =
          targetHook.plannedFrames && targetHook.plannedFrames.length > 1
            ? targetHook.plannedFrames
                .map(f => sanitizeEditablePromptSeed(f.imagePrompt || f.summary))
                .filter(Boolean)
            : [];
        const initialFrameDescriptions =
          !editCandidateId && !override?.instruction
            ? targetHook.savedFramePrompts && targetHook.savedFramePrompts.length > 1
              ? targetHook.savedFramePrompts
              : plannedFrameSeeds.length > 1
                ? plannedFrameSeeds
                : undefined
            : undefined;
        const isBareDefaultPrompt =
          !rawInitialPrompt.trim() ||
          /^第\s*\d+\s*镜(?:\s*·\s*新增镜头)?[：:]\s*延续全片既有美术风格与\s*1:1\s*画幅\s*$/.test(
            rawInitialPrompt.trim()
          );
        const initialPromptText = isBareDefaultPrompt
          ? resolvedStoryCtx.imageContext.defaultDraftSeed || rawInitialPrompt
          : rawInitialPrompt;
        const spatialAnchor = resolveShotSpatialAnchor({
          userReferenceImageIds: explicitRefIds,
          instruction: initialPromptText,
          shots: material.shots,
          currentShotNo: targetHook.shotNo ?? 0,
          currentStableShotId: targetShotIdForImport ?? "",
        });
        const refIds = spatialAnchor.imageIds.slice(0, 4);
        const references: ShotRenderReferences = {
          imageIds: refIds,
          assets: {},
          ...(filmStyle ? { filmStyleVersion: filmStyle.version } : {}),
        };
        const defaultProvider =
          override?.defaultProvider ??
          recommendImageModel({
            instruction: initialPromptText,
            referenceCount: refIds.length,
          }).provider;
        const shotNoLabel = String(targetHook.shotNo ?? 0).padStart(2, "0");
        const storyBodyRec =
          story?.body && typeof story.body === "object" && !Array.isArray(story.body)
            ? (story.body as Record<string, unknown>)
            : {};
        const targetShotRec = { stableShotId: targetShotIdForImport ?? "" };
        const savedSpatialMemory = findShotSpatialMemory(storyBodyRec, {
          stableShotId: targetShotIdForImport,
          shotNo: targetHook.shotNo,
        });
        const mergedWorldStageMap =
          targetHook.worldStageMap || savedSpatialMemory?.worldStageMap || "";
        const cameraAngleSummary = savedSpatialMemory
          ? [
              savedSpatialMemory.emotionBeat ? `情绪：${savedSpatialMemory.emotionBeat}` : "",
              savedSpatialMemory.narrativeGoal ? `叙事：${savedSpatialMemory.narrativeGoal}` : "",
              savedSpatialMemory.cameraAngle
                ? `机位：${savedSpatialMemory.cameraAngle}${savedSpatialMemory.cameraAngleRationale ? `（${savedSpatialMemory.cameraAngleRationale}）` : ""}`
                : savedSpatialMemory.cameraAngleRationale
                  ? `机位依据：${savedSpatialMemory.cameraAngleRationale}`
                  : "",
            ]
              .filter(Boolean)
              .join("；")
          : "";
        const autoCharacterPortraits = collectStoryPortraitLabels(storyBodyRec);
        setComposerRequest({
          label: `第 ${shotNoLabel} 镜${targetHook.title ? ` · ${targetHook.title}` : ""}`,
          instruction: initialPromptText,
          references,
          material,
          storyContext: resolvedStoryCtx.imageContext,
          spatialBlocking: {
            storyId,
            stableShotId: targetShotIdForImport ?? undefined,
            confirmedScene: confirmedShotScene(storyBodyRec, targetShotRec),
            observedIssues: latestShotSceneIssues(storyBodyRec, targetShotRec),
            spatialAnchorSource: spatialAnchor.source,
            spatialAnchorLabel: spatialAnchor.label,
            ...(mergedWorldStageMap ? { worldStageMap: mergedWorldStageMap } : {}),
            ...(cameraAngleSummary ? { cameraAngleSummary } : {}),
            ...(autoCharacterPortraits.length ? { autoCharacterPortraits } : {}),
          },
          estimatedCny: targetHook.imageQuote?.estimatedCny ?? 0.68,
          language: "zh-CN",
          defaultCopyConsent: true,
          allowProviderSwitch: true,
          defaultProvider,
          draftKey,
          initialFrameDescriptions,
          onImportImage: async file => {
            const res = await importMaterialMut.mutateAsync({
              storyId,
              fileName: file.fileName,
              mimeType: file.mimeType,
              fileBase64: file.fileBase64,
              targetStableShotId: targetShotIdForImport,
              note: `第 ${shotNoLabel} 镜外部导入参考图：${file.fileName}`,
            });
            if (res.status !== "ok" || res.kind !== "image") {
              throw new Error(res.status === "error" ? res.error : "外部图片导入失败");
            }
            await Promise.allSettled([
              utils.storyAgent.storyMaterialState.invalidate({ storyId }),
              utils.storyAgent.storyImages.invalidate({ storyId }),
            ]);
            return {
              imageId: res.imageId,
              imageUrl: res.imageUrl,
              label: `本镜导入 · #${res.imageId}`,
              normalizedForModels: res.normalizedForModels,
            };
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "无法打开图片生成界面，请稍后重试";
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "render_image", {
                  status: "error",
                  detail: msg,
                }),
                error: msg,
              }
            : null
        );
      } finally {
        setBusy(false);
      }
    },
    [storyId, utils, importMaterialMut]
  );
  launchComposerWithStateRef.current = launchComposerWithState;

  const openImageComposer = useCallback(
    async (override?: {
      referenceImageIds?: number[];
      instruction?: string;
      defaultProvider?: "midjourney" | "gpt-image";
    }) => {
      if (!storyId || !state) return;
      ephemeralComposerHookIdRef.current = null;
      const fallbackPrompt =
        override?.instruction?.trim() ||
        state.imagePrompt?.trim() ||
        state.instruction?.trim() ||
        `第 ${String(state.shotNo ?? 0).padStart(2, "0")} 镜${state.title ? ` · ${state.title}` : ""}：延续全片既有美术风格与 1:1 画幅`;
      const effectiveState: SceneVisualHookState = {
        ...state,
        imagePrompt: state.imagePrompt?.trim() || fallbackPrompt,
        imageQuote: state.imageQuote ?? { estimatedCny: 0.68, candidateCount: 1 },
      };
      await launchComposerWithState(effectiveState, override);
    },
    [storyId, state, launchComposerWithState]
  );

  const openComposerForShot = useCallback(
    async (params: {
      stableShotId: string;
      shotNo: number;
      title?: string;
      instruction?: string;
      referenceImageIds?: number[];
    }) => {
      if (!storyId || !params.stableShotId) return;
      const existing =
        (state?.stableShotId === params.stableShotId ? state : null) ??
        hooksByShot[params.stableShotId] ??
        null;
      const promptText =
        params.instruction?.trim() ||
        existing?.imagePrompt ||
        existing?.instruction ||
        `第 ${String(params.shotNo).padStart(2, "0")} 镜${params.title ? ` · ${params.title}` : ""}：延续全片既有美术风格与 1:1 画幅`;
      const targetHook: SceneVisualHookState = existing
        ? { ...existing, shotNo: params.shotNo }
        : {
            ...createSceneVisualHook(promptText),
            shotNo: params.shotNo,
            stableShotId: params.stableShotId,
            title: params.title,
            imagePrompt: promptText,
            imageQuote: { estimatedCny: 0.68, candidateCount: 4 },
            ...(params.referenceImageIds?.length
              ? { pinnedReferenceImageIds: params.referenceImageIds.slice(0, 4) }
              : {}),
          };
      if (!existing) {
        ephemeralComposerHookIdRef.current = targetHook.id;
        setState(targetHook);
      } else {
        ephemeralComposerHookIdRef.current = null;
        if (state?.stableShotId !== params.stableShotId) {
          setState(targetHook);
        }
      }
      await launchComposerWithState(targetHook, {
        referenceImageIds: params.referenceImageIds,
        instruction: promptText,
      });
    },
    [storyId, state, hooksByShot, launchComposerWithState]
  );

  const handleComposerResolve = useCallback(
    (draft: ImageGenerationDraft | null) => {
      setComposerRequest(null);
      const ephemeralId = ephemeralComposerHookIdRef.current;
      ephemeralComposerHookIdRef.current = null;
      if (!draft) {
        if (ephemeralId) {
          setState(prev => (prev?.id === ephemeralId ? null : prev));
          setHooksByShot(prev => {
            const next = { ...prev };
            for (const [k, v] of Object.entries(next)) {
              if (v.id === ephemeralId) delete next[k];
            }
            return next;
          });
        }
        return;
      }
      void submitRenderImage({
        instruction: draft.instruction,
        references: draft.references,
        referenceUrls: draft.referenceUrls,
        imageProvider: draft.imageProvider,
        gptImageQuality: draft.gptImageQuality,
        estimatedCny: draft.estimatedCny,
        frames: draft.frames,
      });
    },
    [submitRenderImage]
  );

  const deriveVideoPlan = useCallback(
    async (
      imageId: number,
      endImageId?: number | null,
      overrideMiddleIds?: number[],
      options?: { instruction?: string; durationSec?: number; renderMode?: ShotVideoRenderMode }
    ): Promise<{
      videoUserSummary?: string;
      videoPrompt?: string;
      cameraPlan?: ShotVideoCameraPlan;
      durationSec?: number;
    } | null> => {
      if (!storyId || !state || !state.stableShotId) return null;
      setBusy(true);
      let working: SceneVisualHookState = {
        ...updateSceneStep(state, "render_image", {
          status: "done",
          detail: `已选定首帧 #${imageId}`,
        }),
        selectedImageId: imageId,
        ...(endImageId !== undefined ? { endImageId } : {}),
        error: undefined,
      };
      working = updateSceneStep(working, "plan_video", {
        status: "in_progress",
        detail:
          endImageId === null
            ? "正在看首帧画面推导视频运镜方案与提示词…"
            : "正在对比首尾两张参考帧，推导情节衔接与运镜方案…",
      });
      setState(working);

      try {
        const middleIds =
          overrideMiddleIds ?? (state.middleReferenceFrames ?? []).map(f => f.imageId);
        const frameDescriptions = (state.plannedFrames ?? [])
          .filter(f => f.imageId && f.summary?.trim())
          .map(f => ({
            imageId: f.imageId!,
            label: f.label,
            description: f.summary.trim().slice(0, 800),
          }));
        const plan = await proposeVideoMut.mutateAsync({
          storyId,
          stableShotId: state.stableShotId,
          selectedImageId: imageId,
          ...(endImageId !== undefined ? { endImageId } : {}),
          ...(middleIds.length ? { referenceImageIds: middleIds } : {}),
          ...(frameDescriptions.length ? { frameDescriptions } : {}),
          instruction: options?.instruction?.trim() || state.instruction,
          visualSummary: state.imageUserSummary,
          ...(options?.durationSec ? { durationSec: options.durationSec } : {}),
          ...(options?.renderMode ? { renderMode: options.renderMode } : {}),
        });
        setState({
          ...updateSceneStep(working, "plan_video", {
            status: "awaiting_confirm",
            detail: plan.endImageId
              ? `已结合首帧 #${imageId}${middleIds.length ? ` + ${middleIds.length} 张中间参考` : ""} → 尾帧 #${plan.endImageId} 推导 ${plan.durationSec}s 衔接方案，请确认`
              : `已结合首帧 #${imageId} 推导 ${plan.durationSec}s 运镜方案，请确认`,
          }),
          startImageUrl: plan.startImageUrl,
          endImageId: plan.endImageId,
          endImageUrl: plan.endImageUrl,
          ...(plan.referenceFrames?.length
            ? { middleReferenceFrames: plan.referenceFrames }
            : {}),
          endFrameCandidates: plan.endFrameCandidates,
          videoUserSummary: plan.userSummary,
          videoPrompt: plan.videoPrompt,
          videoCameraPlan: plan.cameraPlan,
          videoQuote: plan.videoQuote,
        });
        return {
          videoUserSummary: plan.userSummary,
          videoPrompt: plan.videoPrompt,
          cameraPlan: plan.cameraPlan,
          durationSec: plan.durationSec,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "推导视频方案失败";
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "plan_video", {
                  status: "error",
                  detail: msg,
                }),
                error: msg,
              }
            : null
        );
        throw err;
      } finally {
        setBusy(false);
      }
    },
    [storyId, state, proposeVideoMut]
  );

  const openVideoComposer = useCallback(async () => {
    if (!storyId || !state) return;
    setBusy(true);
    try {
      const [material, story] = await Promise.all([
        utils.storyAgent.storyMaterialState.fetch({ storyId }),
        Promise.resolve(utils.storyAgent.storyGet.getData({ id: storyId })).then(
          cached => cached ?? utils.storyAgent.storyGet.fetch({ id: storyId }).catch(() => null)
        ),
      ]);
      if (!material) {
        toast.error("当前故事素材库尚未加载完成，请稍后重试");
        return;
      }
      const primaryShotId = state.stableShotId ?? state.v2StableShotId ?? undefined;
      const resolvedStoryCtx = resolveTimelineShotContext({
        body: story?.body,
        timeline: material.timeline,
        stableShotId: state.v2StableShotId ?? state.stableShotId ?? null,
        shotNo: state.shotNo,
        timelineFrame: state.anchorTimelineFrame,
        durationFrames: state.shotDurationFrames,
      });
      const storyBodyRec =
        story?.body && typeof story.body === "object" && !Array.isArray(story.body)
          ? (story.body as Record<string, unknown>)
          : {};
      const targetShotRec = { stableShotId: primaryShotId ?? "" };
      const shotNoLabel = String(state.shotNo ?? 0).padStart(2, "0");
      setVideoComposerCtx({
        storyId,
        stableShotId: primaryShotId,
        label: `第 ${shotNoLabel} 镜${state.title ? ` · ${state.title}` : ""}`,
        storyContext: resolvedStoryCtx.imageContext,
        confirmedScene: confirmedShotScene(storyBodyRec, targetShotRec),
        observedIssues: latestShotSceneIssues(storyBodyRec, targetShotRec),
        images: collectShotVideoImages(material, primaryShotId, "zh-CN"),
        takes: collectShotVideoTakes(material, primaryShotId, state.v2StableShotId),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "无法打开视频制作台，请稍后重试");
    } finally {
      setBusy(false);
    }
  }, [storyId, state, utils]);

  const startVideoPlanForShot = useCallback(
    async (params: {
      stableShotId: string;
      shotNo: number;
      title?: string;
      instruction?: string;
      firstImageId: number;
      firstImageUrl?: string | null;
      endImageId?: number | null;
      endImageUrl?: string | null;
      middleReferenceFrames?: Array<{ imageId: number; imageUrl: string }>;
      durationSec?: number;
      anchorTimelineFrame?: number | null;
      autoOpenComposer?: boolean;
    }) => {
      if (!storyId || storyId <= 0 || !params.stableShotId || !params.firstImageId) {
        return false;
      }
      if (state && state.stableShotId && state.stableShotId !== params.stableShotId) {
        setHooksByShot(map => ({ ...map, [state.stableShotId!]: state }));
      }
      const existing =
        (state?.stableShotId === params.stableShotId ? state : null) ??
        hooksByShot[params.stableShotId] ??
        null;
      const anchorFrame =
        typeof params.anchorTimelineFrame === "number"
          ? Math.max(0, Math.round(params.anchorTimelineFrame))
          : existing?.anchorTimelineFrame ?? null;
      const resolvedAnchorShot =
        anchorFrame != null && timelineItems?.length
          ? resolveShotAtTimelineFrame(timelineItems, anchorFrame)
          : (timelineItems ?? []).find(
              it => it.stableShotId === params.stableShotId
            ) ?? null;
      const shotStartFrame =
        resolvedAnchorShot && "shotStartFrame" in resolvedAnchorShot
          ? resolvedAnchorShot.shotStartFrame
          : (resolvedAnchorShot?.timelineStartFrame ?? existing?.shotStartFrame);
      const shotDurationFrames =
        resolvedAnchorShot && "shotDurationFrames" in resolvedAnchorShot
          ? resolvedAnchorShot.shotDurationFrames
          : resolvedAnchorShot?.durationFrames && resolvedAnchorShot.durationFrames > 0
            ? resolvedAnchorShot.durationFrames
            : existing?.shotDurationFrames;
      const cleanedPlannedFrames = existing?.plannedFrames?.filter(f =>
        liveTimelineClips.some(c => c.clipId === f.clipId)
      );
      const instruction =
        params.instruction?.trim() ||
        existing?.instruction ||
        `结合第 ${String(params.shotNo).padStart(2, "0")} 镜已选参考帧生成连贯动态视频`;
      const middleFrames = params.middleReferenceFrames ?? [];
      const middleIds = middleFrames.map(f => f.imageId);
      const refDesc = [
        `首帧 #${params.firstImageId}`,
        ...(middleIds.length ? [`中间参考 ${middleIds.map(id => `#${id}`).join("、")}`] : []),
        ...(params.endImageId ? [`尾帧 #${params.endImageId}`] : []),
      ].join(" · ");

      const baseHook = existing ?? createSceneVisualHook(instruction);
      let working: SceneVisualHookState = {
        ...baseHook,
        shotNo: params.shotNo,
        stableShotId: params.stableShotId,
        v2StableShotId: null,
        title: params.title ?? existing?.title,
        instruction,
        ...(typeof shotStartFrame === "number" ? { shotStartFrame } : {}),
        ...(typeof shotDurationFrames === "number" ? { shotDurationFrames } : {}),
        anchorTimelineFrame: anchorFrame,
        timelineSec:
          anchorFrame != null
            ? +(anchorFrame / 30).toFixed(2)
            : existing?.timelineSec ?? null,
        plannedFrames: cleanedPlannedFrames,
        imagePrompt: existing?.imagePrompt || instruction,
        imageQuote: existing?.imageQuote ?? { estimatedCny: 0.68, candidateCount: 1 },
        selectedImageId: params.firstImageId,
        startImageUrl: params.firstImageUrl ?? existing?.startImageUrl ?? null,
        targetImageUrl: params.firstImageUrl ?? existing?.targetImageUrl ?? null,
        endImageId: params.endImageId ?? null,
        endImageUrl: params.endImageUrl ?? null,
        middleReferenceFrames: middleFrames,
        error: undefined,
      };
      working = updateSceneStep(working, "plan_image", {
        status: "done",
        detail: "已直接沿用本镜现有关键帧，跳过图片阶段",
      });
      working = updateSceneStep(working, "render_image", {
        status: "done",
        detail: `已就绪参考帧：${refDesc}`,
      });
      working = updateSceneStep(working, "plan_video", {
        status: "in_progress",
        detail: "正在结合本镜已选参考帧推导视频运镜方案与报价…",
      });
      working = updateSceneStep(working, "render_video", {
        status: "pending",
        detail: undefined,
      });

      ephemeralComposerHookIdRef.current = null;
      setState(working);
      setBusy(true);
      try {
        const clampedDurationSec =
          typeof params.durationSec === "number" && Number.isFinite(params.durationSec)
            ? Math.max(2, Math.min(10, Math.round(params.durationSec)))
            : undefined;
        // Open ShotVideoComposer immediately with 0-cost local prefill (never auto-fire billed LLM derivation on open).
        if (params.autoOpenComposer) {
          const cachedMat = utils.storyAgent.storyMaterialState.getData({ storyId });
          const cachedStory = utils.storyAgent.storyGet.getData({ id: storyId });
          const openWithData = (
            material: NonNullable<typeof cachedMat>,
            story: typeof cachedStory
          ) => {
            const resolvedStoryCtx = resolveTimelineShotContext({
              body: story?.body,
              timeline: material.timeline,
              stableShotId: params.stableShotId,
              shotNo: params.shotNo,
              timelineFrame: anchorFrame,
              durationFrames: (clampedDurationSec || 5) * 30,
            });
            const storyBodyRec =
              story?.body && typeof story.body === "object" && !Array.isArray(story.body)
                ? (story.body as Record<string, unknown>)
                : {};
            const targetShotRec = { stableShotId: params.stableShotId };
            const shotNoLabel = String(params.shotNo || 0).padStart(2, "0");
            const localSeed =
              instruction ||
              resolvedStoryCtx.alignedDialogue ||
              `沿用首帧 #${params.firstImageId} 画面，平稳自然演绎本镜动态。`;
            setState(curr => {
              const base = curr && curr.id === working.id ? curr : working;
              return {
                ...updateSceneStep(base, "plan_video", {
                  status: "awaiting_confirm",
                  detail: `已直接打开视频制作台（首帧 #${params.firstImageId} · 0 算力），可随时点「AI 重新推导整理」`,
                }),
                videoUserSummary: localSeed,
                videoPrompt: base.videoPrompt || localSeed,
                videoQuote: {
                  estimatedCny: estimateShotVideoCost({
                    durationSec: Math.max(2, Math.min(10, clampedDurationSec || 5)),
                    motion: "low",
                    priceProfile: "vidu-economy",
                  }).estimatedCny,
                  durationSec: Math.max(2, Math.min(10, clampedDurationSec || 5)),
                },
              };
            });
            setVideoComposerCtx({
              storyId,
              stableShotId: params.stableShotId,
              label: `第 ${shotNoLabel} 镜${params.title ? ` · ${params.title}` : ""}`,
              storyContext: resolvedStoryCtx.imageContext,
              confirmedScene: confirmedShotScene(storyBodyRec, targetShotRec),
              observedIssues: latestShotSceneIssues(storyBodyRec, targetShotRec),
              images: collectShotVideoImages(material, params.stableShotId, "zh-CN"),
              takes: collectShotVideoTakes(material, params.stableShotId, null),
            });
          };
          if (cachedMat) {
            openWithData(cachedMat, cachedStory);
          } else {
            const [material, story] = await Promise.all([
              utils.storyAgent.storyMaterialState.fetch({ storyId }).catch(() => null),
              utils.storyAgent.storyGet.fetch({ id: storyId }).catch(() => null),
            ]);
            if (material) openWithData(material, story ?? undefined);
          }
          return true;
        }
        const frameDescriptions = (existing?.plannedFrames ?? [])
          .filter(f => f.imageId && f.summary?.trim())
          .map(f => ({
            imageId: f.imageId!,
            label: f.label,
            description: f.summary.trim().slice(0, 800),
          }));
        const plan = await proposeVideoMut.mutateAsync({
          storyId,
          stableShotId: params.stableShotId,
          selectedImageId: params.firstImageId,
          ...(params.endImageId !== undefined ? { endImageId: params.endImageId } : {}),
          ...(middleIds.length ? { referenceImageIds: middleIds } : {}),
          ...(frameDescriptions.length ? { frameDescriptions } : {}),
          ...(clampedDurationSec != null ? { durationSec: clampedDurationSec } : {}),
          renderMode: "economy",
          instruction,
          visualSummary: existing?.imageUserSummary,
        });
        setState(curr => {
          const base = curr && curr.id === working.id ? curr : working;
          const resolvedMiddle =
            plan.referenceFrames?.length ? plan.referenceFrames : middleFrames;
          return {
            ...updateSceneStep(base, "plan_video", {
              status: "awaiting_confirm",
              detail: plan.endImageId
                ? `已结合首帧 #${params.firstImageId}${resolvedMiddle.length ? ` + ${resolvedMiddle.length} 张中间参考` : ""} → 尾帧 #${plan.endImageId} 推导 ${plan.durationSec}s 视频方案，请确认`
                : `已结合首帧 #${params.firstImageId} 推导 ${plan.durationSec}s 运镜方案，请确认`,
            }),
            shotNo: plan.shotNo || base.shotNo,
            title: plan.title || base.title,
            startImageUrl: plan.startImageUrl ?? working.startImageUrl,
            targetImageUrl: plan.startImageUrl ?? working.targetImageUrl,
            endImageId: plan.endImageId,
            endImageUrl: plan.endImageUrl,
            middleReferenceFrames: resolvedMiddle,
            endFrameCandidates: plan.endFrameCandidates,
            videoUserSummary: plan.userSummary,
            videoPrompt: plan.videoPrompt,
            videoCameraPlan: plan.cameraPlan,
            videoQuote: plan.videoQuote,
          };
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "推导视频方案失败";
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "plan_video", {
                  status: "error",
                  detail: msg,
                }),
                error: msg,
              }
            : null
        );
        return false;
      } finally {
        setBusy(false);
      }
    },
    [storyId, state, hooksByShot, timelineItems, liveTimelineClips, proposeVideoMut, utils]
  );
  startVideoPlanForShotRef.current = startVideoPlanForShot;

  const confirmRenderVideo = useCallback(
    async (override?: Partial<ShotVideoComposerSubmitPayload>) => {
      const effectiveStartImageId = override?.startImageId ?? state?.selectedImageId;
      const effectiveEndImageId =
        override?.endImageId !== undefined ? override.endImageId : state?.endImageId;
      const effectivePrompt = override?.prompt?.trim() || state?.videoPrompt?.trim();
      const effectiveDuration = override?.durationSec ?? state?.videoQuote?.durationSec ?? 5;
      const effectiveRenderMode: ShotVideoRenderMode = override?.renderMode ?? "economy";
      if (!storyId || !state) {
        toast.error("当前镜头状态尚未就绪，请重新打开制作台后再试");
        return;
      }
      if (!effectiveStartImageId) {
        const msg = "请先在右侧素材库选择一张首帧图片";
        toast.error(msg);
        setState(prev => (prev ? { ...prev, error: msg } : prev));
        return;
      }
      if (!effectivePrompt) {
        const msg = "请先填写制作内容或点击「AI 重新推导整理」生成视频描述";
        toast.error(msg);
        setState(prev => (prev ? { ...prev, error: msg } : prev));
        return;
      }
      const fallbackShotNo =
        state.shotNo ??
        (state.stableShotId && timelineItems?.length
          ? Math.max(
              1,
              timelineItems.findIndex(it => it.stableShotId === state.stableShotId) + 1
            )
          : 1);
      setBusy(true);
      let working = updateSceneStep(
        {
          ...state,
          selectedImageId: effectiveStartImageId,
          endImageId: effectiveEndImageId ?? null,
          ...(override?.middleReferenceFrames
            ? { middleReferenceFrames: override.middleReferenceFrames }
            : {}),
          videoPrompt: effectivePrompt,
          videoQuote: {
            estimatedCny: estimateShotVideoCost({
              durationSec: clampShotVideoDuration(effectiveDuration, effectiveRenderMode),
              motion: "low",
              priceProfile: shotVideoPriceProfileForMode(effectiveRenderMode),
            }).estimatedCny,
            durationSec: clampShotVideoDuration(effectiveDuration, effectiveRenderMode),
          },
        },
        "plan_video",
        {
          status: "done",
          detail: "已确认视频方案与报价",
        }
      );
      working = updateSceneStep(working, "render_video", {
        status: "in_progress",
        detail: "正在提交视频渲染…",
      });
      setState({ ...working, error: undefined });

      try {
        // Place the newly created shot on V2 (visualLayer: 1) at the same timelineStartFrame
        // so V1 stays preserved and playback automatically plays the new V2 shot on top.
        // Reuse an existing empty V2 shot at the same startFrame + referencedImageId so retries never duplicate shots.
        let targetShotId = state.v2StableShotId ?? state.stableShotId;
        let targetShotNo = fallbackShotNo;
        if (state.stableShotId) {
          const mat = await utils.storyAgent.storyMaterialState.fetch({ storyId });
          const matTimelineItems = mat?.timeline?.items ?? [];
          const shotOwnsImage = (shotId: string | null | undefined, imageId: number) => {
            if (!shotId) return false;
            const shotRec = mat?.shots.find(s => s.stableShotId === shotId);
            if (
              shotRec &&
              (shotRec.currentImage?.id === imageId ||
                shotRec.imageVersions.some(v => v.id === imageId))
            ) {
              return true;
            }
            return Boolean(
              mat?.warehouseImages?.some(
                w =>
                  w.id === imageId &&
                  (w.shotIdentity === shotId || w.libraryShotIds?.includes(shotId))
              )
            );
          };
          const baseItem = matTimelineItems.find(
            it => it.stableShotId === state.stableShotId
          );
          const baseAlreadyHasVideo =
            Boolean(baseItem?.primaryVideoEdit?.takeId) ||
            Boolean(
              baseItem?.visualClips?.some(
                c =>
                  !isBookPacingVisualClip(c) &&
                  ((typeof c.takeId === "number" && c.takeId > 0) || Boolean(c.videoUrl))
              )
            );
          const startFrame =
            typeof state.anchorTimelineFrame === "number" &&
            state.anchorTimelineFrame >= 0
              ? Math.round(state.anchorTimelineFrame)
              : (baseItem?.timelineStartFrame ?? 0);
          const baseOwnsStart = baseItem
            ? shotOwnsImage(baseItem.stableShotId, effectiveStartImageId)
            : false;
          // Static-image / empty shots convert to video IN PLACE rather than spawning a duplicate V2 shot.
          if (baseItem && !baseAlreadyHasVideo) {
            targetShotId = baseItem.stableShotId;
          } else {
            const existingV2 =
              baseItem &&
              (baseItem.visualLayer ?? 0) > 0 &&
              (baseItem.timelineStartFrame ?? 0) === startFrame &&
              (baseItem.referencedImageId === effectiveStartImageId || baseOwnsStart)
                ? baseItem
                : matTimelineItems.find(
                    it =>
                      (it.visualLayer ?? 0) > 0 &&
                      (it.timelineStartFrame ?? 0) === startFrame &&
                      it.referencedImageId === effectiveStartImageId
                  );
            if (existingV2?.stableShotId) {
              targetShotId = existingV2.stableShotId;
            } else {
              const inserted = await insertShotMut.mutateAsync({
                storyId,
                stableShotId: state.stableShotId,
                timelineFrame: startFrame,
                visualLayer: 1,
                referencedImageId: effectiveStartImageId,
              });
              const ins = inserted as {
                status?: string;
                error?: string;
                insertedStableShotId?: string;
                stableShotId?: string;
              };
              if (ins.status === "error") {
                throw new Error(ins.error || "在 V2 轨插入新镜头失败");
              }
              const newShotId = ins.insertedStableShotId ?? ins.stableShotId;
              if (newShotId) {
                targetShotId = newShotId;
              }
            }
          }
          const targetShotRec = mat?.shots.find(s => s.stableShotId === targetShotId);
          if (
            shotOwnsImage(targetShotId, effectiveStartImageId) &&
            targetShotRec?.currentImage?.id !== effectiveStartImageId
          ) {
            const promoted = await promoteStoryImageMut.mutateAsync({
              storyId,
              imageId: effectiveStartImageId,
            });
            if (promoted.status === "error") {
              throw new Error(promoted.error || "设为本镜首帧失败");
            }
          }
          const renumbered = await renumberShotsMut.mutateAsync({ storyId });
          const matched = renumbered.order.find(o => o.stableShotId === targetShotId);
          if (matched) targetShotNo = matched.shotNo;
        }

        const durationSec = clampShotVideoDuration(effectiveDuration, effectiveRenderMode);
        const priceProfile = shotVideoPriceProfileForMode(effectiveRenderMode);
        const estimatedCny = estimateShotVideoCost({
          durationSec,
          motion: "low",
          priceProfile,
        }).estimatedCny;
        const storyCached = utils.storyAgent.storyGet.getData({ id: storyId });
        const matForCtx = await utils.storyAgent.storyMaterialState.fetch({ storyId }).catch(() => null);
        const videoStoryCtx = resolveTimelineShotContext({
          body: storyCached?.body,
          timeline: matForCtx?.timeline,
          stableShotId: targetShotId,
          shotNo: targetShotNo,
          timelineFrame: state.anchorTimelineFrame,
          durationFrames: durationSec * 30,
        });
        const mainVideoPrompt =
          effectivePrompt.split("【渲染前信息包】")[0]?.trim() || effectivePrompt;
        const hasEmbeddedArcBlock = mainVideoPrompt.includes("【时间轴情绪与节奏】");
        const cleanVideoPrompt = hasEmbeddedArcBlock
          ? mainVideoPrompt
          : [
              mainVideoPrompt,
              videoStoryCtx.arcPoint
                ? `【时间轴情绪与节奏】${videoStoryCtx.arcPoint.beat} · ${videoStoryCtx.arcPoint.emotion}（${videoStoryCtx.arcPoint.intensity}/100 · ${videoStoryCtx.arcPoint.trend}）；${videoStoryCtx.pacingInstruction}`
                : "",
            ]
              .filter(Boolean)
              .join("\n\n");

        const multiPlan =
          override?.cameraPlan?.segments &&
          override.cameraPlan.segments.length >= 2 &&
          targetShotId
            ? override.cameraPlan
            : null;
        const res = multiPlan
          ? await generateVideoSequenceMut.mutateAsync({
              storyId,
              shotNo: targetShotNo,
              stableShotId: targetShotId!,
              renderMode: effectiveRenderMode,
              sharedSpaceSummary: multiPlan.sharedSpaceSummary,
              cameraArcSummary: multiPlan.cameraArcSummary,
              ...(videoStoryCtx.alignedDialogue ? { subtitle: videoStoryCtx.alignedDialogue } : {}),
              rerenderRequestId: crypto.randomUUID(),
              segments: multiPlan.segments,
              costConfirmation: {
                accepted: true,
                estimatedCny: estimateShotVideoCameraPlanCost({
                  segments: multiPlan.segments,
                  renderMode: effectiveRenderMode,
                }).totalEstimatedCny,
              },
            })
          : await generateVideoMut.mutateAsync({
              renderMode: effectiveRenderMode,
              storyId,
              shotNo: targetShotNo,
              stableShotId: targetShotId,
              imageId: effectiveStartImageId,
              ...(effectiveEndImageId ? { nextReferenceImageId: effectiveEndImageId } : {}),
              ...(videoStoryCtx.alignedDialogue ? { subtitle: videoStoryCtx.alignedDialogue } : {}),
              prompt: cleanVideoPrompt,
              durationSec,
              directorPromptApproved: true,
              rerenderRequestId: crypto.randomUUID(),
              costConfirmation: {
                accepted: true,
                estimatedCny,
              },
            });
      const vRes = res as {
        status?: string;
        error?: string;
        take?: { id?: number; status?: string; videoUrl?: string; errorMessage?: string | null };
      };
      if (vRes.status === "error" || !vRes.take?.id) {
        throw new Error(vRes.error || "视频渲染未提交，请检查参数后重试");
      }
      if (vRes.take.status === "failed" || vRes.take.status === "unfollowable") {
        throw new Error(vRes.take.errorMessage || "视频渲染未提交，请检查参数后重试");
      }
      const takeId = vRes.take.id;
      const alreadyDone =
        (vRes.take.status === "available" || vRes.take.status === "succeeded") &&
        Boolean(vRes.take.videoUrl);
      setState({
        ...updateSceneStep(working, "render_video", {
          status: alreadyDone ? "done" : "in_progress",
          detail: alreadyDone
            ? `已生成视频（Take #${takeId}），正在自动放到 V2 上层轨…`
            : `已提交视频渲染（Take #${takeId}，V2 镜号 #${String(targetShotNo).padStart(2, "0")}），完成后将自动放到 V2 轨…`,
        }),
        shotNo: targetShotNo,
        v2StableShotId: targetShotId ?? null,
        videoTakeId: takeId,
        videoUrl: alreadyDone ? vRes.take.videoUrl : null,
        error: undefined,
      });
      await utils.storyAgent.storyMaterialState.invalidate({ storyId });
      await onSynced?.();
      if (alreadyDone && vRes.take.videoUrl && targetShotId) {
        await autoAdoptVideoTake({
          targetShotId,
          takeId,
          videoUrl: vRes.take.videoUrl,
          plannedSec: durationSec,
          shotNo: targetShotNo,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "提交视频渲染失败";
      toast.error(msg);
      setState(prev =>
        prev
          ? {
              ...updateSceneStep(prev, "render_video", {
                status: "error",
                detail: msg,
              }),
              error: msg,
            }
          : null
      );
    } finally {
      setBusy(false);
    }
  }, [storyId, state, timelineItems, insertShotMut, promoteStoryImageMut, renumberShotsMut, generateVideoMut, generateVideoSequenceMut, utils, onSynced]);

  const bridgeKeyframeGap = useCallback(
    async (gap: KeyframeGapItem, instruction?: string) => {
      if (!storyId || !gap.canBridge || !gap.left.imageId || !gap.right.imageId) {
        return;
      }
      if (!onProposeGapTransition) {
        const msg = "当前页面未挂载剪辑栏衔接入口，请直接在时间线两张图之间右键连成视频";
        toast.error(msg);
        setState(prev =>
          prev
            ? {
                ...prev,
                error: msg,
              }
            : prev
        );
        return;
      }
      setBusy(true);
      try {
        const cleanGapSummary = (raw: string | undefined) => {
          const text = raw?.trim() || "";
          if (
            !text ||
            /可随时点「(?:改这张|改图)」|可点「生成\/(?:改这张|改图)」|点「放到时间线」|新增关键帧（/.test(
              text
            )
          ) {
            return "";
          }
          return text;
        };
        const gapPairSummary = [
          cleanGapSummary(gap.left.summary),
          cleanGapSummary(gap.right.summary),
        ]
          .filter(Boolean)
          .join(" → ");
        const res = await onProposeGapTransition({
          storyId,
          leftImageId: gap.left.imageId,
          rightImageId: gap.right.imageId,
          leftClipId: gap.left.clipId,
          rightClipId: gap.right.clipId,
          instruction:
            instruction?.trim() ||
            gapPairSummary ||
            state?.imageUserSummary?.trim() ||
            state?.instruction?.trim() ||
            "",
          movementAmplitude: "auto",
          stableShotId: state?.v2StableShotId ?? state?.stableShotId,
        });
        if (!res.applied) {
          throw new Error(res.reason || "未能生成首尾帧衔接方案");
        }
        setState(prev =>
          prev
            ? {
                ...updateSceneStep(prev, "plan_video", {
                  status: "done",
                  detail: `已基于剪辑栏 ${gap.left.atSec}s → ${gap.right.atSec}s 两张图生成视频衔接卡片（请在上方确认费用并渲染）`,
                }),
                error: undefined,
              }
            : prev
        );
        toast.success(
          `已生成 ${gap.left.atSec}s → ${gap.right.atSec}s 衔接视频卡片，请在上方确认费用并渲染`
        );
        onGapTransitionCreated?.(res.replyMessageId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "生成视频衔接卡片失败";
        toast.error(msg);
        setState(prev => (prev ? { ...prev, error: msg } : prev));
      } finally {
        setBusy(false);
      }
    },
    [
      storyId,
      onProposeGapTransition,
      onGapTransitionCreated,
      state?.imageUserSummary,
      state?.instruction,
      state?.v2StableShotId,
      state?.stableShotId,
    ]
  );

  const placeImageForShot = useCallback(
    async (params: {
      stableShotId: string;
      shotNo: number;
      clipId?: string;
      label?: string;
      imageId: number;
      imageUrl: string;
      timelineFrame: number;
    }) => {
      if (!storyId || !params.imageId || !params.imageUrl) return;
      setBusy(true);
      try {
        const res = await insertVisualImageClipMut.mutateAsync({
          storyId,
          clipId: params.clipId || `kf-${params.stableShotId}-1`,
          imageId: params.imageId,
          imageUrl: params.imageUrl,
          label:
            params.label ||
            `第 ${String(params.shotNo).padStart(2, "0")} 镜 · 关键帧`,
          toTrackId: visualTrackId(1),
          toStartFrame: Math.max(0, Math.round(params.timelineFrame)),
          durationFrames: 1,
        });
        if (res.status !== "ok") {
          throw new Error(res.error || "放入时间线失败");
        }
        toast.success(`已将图片 #${params.imageId} 放到剪辑栏`);
        await utils.storyAgent.storyMaterialState.invalidate({ storyId });
        await onSynced?.();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "放入时间线失败";
        toast.error(msg);
        setState(prev => (prev ? { ...prev, error: msg } : prev));
      } finally {
        setBusy(false);
      }
    },
    [storyId, insertVisualImageClipMut, utils, onSynced]
  );

  const existingGapTakes = useMemo(() => {
    const out: Record<string, { takeId: number; stableShotId: string }> = {};
    const items = timelineItems ?? [];
    for (const gap of keyframeGaps) {
      let best: { takeId: number; stableShotId: string; stackOrder: number } | null =
        null;
      for (const item of items) {
        if (
          !item.stableShotId.startsWith("transition-shot-") ||
          typeof item.timelineStartFrame !== "number" ||
          Math.abs(item.timelineStartFrame - gap.left.timelineFrame) > 2
        ) {
          continue;
        }
        const takeId = item.primaryVideoEdit?.takeId;
        if (typeof takeId !== "number" || takeId <= 0) continue;
        const stackOrder = item.stackOrder ?? 0;
        if (
          !best ||
          stackOrder > best.stackOrder ||
          (stackOrder === best.stackOrder && takeId > best.takeId)
        ) {
          best = { takeId, stableShotId: item.stableShotId, stackOrder };
        }
      }
      if (best) {
        out[gap.id] = { takeId: best.takeId, stableShotId: best.stableShotId };
      }
    }
    return out;
  }, [keyframeGaps, timelineItems]);

  const renderGapDirectly = useCallback(
    async (
      gap: KeyframeGapItem,
      options: {
        instruction?: string;
        modelEngine: "wan-2.7" | "seedance-2.0" | "vidu-q2-v2";
      }
    ) => {
      if (!storyId || !gap.canBridge || !gap.left.imageId || !gap.right.imageId) {
        return;
      }
      const cleanGapSummary = (raw: string | undefined) => {
        const text = raw?.trim() || "";
        if (
          !text ||
          /可随时点「(?:改这张|改图)」|可点「生成\/(?:改这张|改图)」|点「放到时间线」|新增关键帧（/.test(
            text
          )
        ) {
          return "";
        }
        return text;
      };
      const gapPairSummary = [
        cleanGapSummary(gap.left.summary),
        cleanGapSummary(gap.right.summary),
      ]
        .filter(Boolean)
        .join(" → ");
      const resolvedInstruction =
        options.instruction?.trim() ||
        gapPairSummary ||
        state?.imageUserSummary?.trim() ||
        state?.instruction?.trim() ||
        undefined;
      const engineLabel =
        options.modelEngine === "seedance-2.0"
          ? "Seedance 2.0 Fast"
          : options.modelEngine === "vidu-q2-v2"
            ? "Vidu Q2 Turbo"
            : "Wan 2.7 首尾帧";

      setBusy(true);
      setGapRenderStatus(prev => ({
        ...prev,
        [gap.id]: {
          status: "rendering",
          message: `正在用 ${engineLabel} 生成 ${gap.requestedDurationSec}s 视频并自动上轨…`,
        },
      }));
      try {
        const proposed = await proposeExtractedTransitionMut.mutateAsync({
          storyId,
          leftImageId: gap.left.imageId,
          rightImageId: gap.right.imageId,
          leftClipId: gap.left.clipId,
          rightClipId: gap.right.clipId,
          instruction: resolvedInstruction,
          movementAmplitude: "auto",
        });
        if (proposed.status !== "ok") {
          throw new Error(proposed.reply || "未能生成首尾帧衔接方案");
        }
        const { imageUrl: _srcImg, ...source } = proposed.proposal.source;
        const { imageUrl: _tgtImg, ...target } = proposed.proposal.target;
        void _srcImg;
        void _tgtImg;
        const result = await confirmTimelineTransitionMut.mutateAsync({
          candidate: {
            ...proposed.proposal,
            modelEngine: options.modelEngine,
            source,
            target,
          },
        });
        if (result.status === "applied") {
          setGapRenderStatus(prev => ({
            ...prev,
            [gap.id]: {
              status: "applied",
              takeId: result.takeId,
              message: `已生成 Take #${result.takeId} 并上轨预览（旧版本保留在仓库）`,
            },
          }));
          setState(prev =>
            prev
              ? {
                  ...updateSceneStep(prev, "render_video", {
                    status: "done",
                    detail: `已生成衔接视频 Take #${result.takeId}，并放到时间线最上层`,
                  }),
                  videoTakeId: result.takeId,
                  videoUrl: result.videoUrl,
                  videoAdopted: true,
                  error: undefined,
                }
              : prev
          );
          await utils.storyAgent.storyMaterialState.invalidate({ storyId });
          await onSynced?.();
          toast.success(`视频已生成（Take #${result.takeId}），已放到时间线最上层`);
        } else if (result.status === "processing") {
          setGapRenderStatus(prev => ({
            ...prev,
            [gap.id]: {
              status: "rendering",
              takeId: result.takeId,
              message: result.reply,
            },
          }));
          toast.info(result.reply);
        } else {
          throw new Error(result.error || "视频生成失败");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "视频生成失败";
        setGapRenderStatus(prev => ({
          ...prev,
          [gap.id]: { status: "error", message: msg },
        }));
        toast.error(msg);
      } finally {
        setBusy(false);
      }
    },
    [
      storyId,
      state?.imageUserSummary,
      state?.instruction,
      proposeExtractedTransitionMut,
      confirmTimelineTransitionMut,
      utils,
      onSynced,
    ]
  );

  const changeGapDuration = useCallback(
    async (gap: KeyframeGapItem, targetDurationSec: number) => {
      const plan = planGapDurationAdjustment(
        syncedKeyframes,
        gap,
        targetDurationSec
      );
      if (plan.updates.length === 0) return;
      const movedOnTimeline = plan.updates.some(
        u => storyId && u.slot.onTimeline && u.slot.imageId && u.slot.imageUrl
      );
      setBusy(true);
      try {
        for (const u of plan.updates) {
          if (storyId && u.slot.onTimeline && u.slot.imageId && u.slot.imageUrl) {
            const res = await insertVisualImageClipMut.mutateAsync({
              storyId,
              clipId: u.slot.clipId,
              imageId: u.slot.imageId,
              imageUrl: u.slot.imageUrl,
              label: u.slot.label || `第 ${u.slot.index} 张`,
              toTrackId: visualTrackId(u.slot.visualLayer ?? 1),
              toStartFrame: u.nextTimelineFrame,
              durationFrames: 1,
            });
            if (res.status !== "ok") {
              throw new Error(res.error || "调整关键帧时长失败");
            }
          }
        }
        const byClipId = new Map(
          plan.updates.map(u => [u.slot.clipId, u] as const)
        );
        setState(prev => {
          if (!prev) return prev;
          const nextPlanned = materializePlannedFrames(
            prev.plannedFrames,
            syncedKeyframes
          ).map(frame => {
            const hit = byClipId.get(frame.clipId);
            return hit
              ? {
                  ...frame,
                  timelineFrame: hit.nextTimelineFrame,
                  atSec: hit.nextAtSec,
                }
              : frame;
          });
          return {
            ...prev,
            plannedFrames: nextPlanned,
            error: undefined,
          };
        });
        if (movedOnTimeline && storyId) {
          await utils.storyAgent.storyMaterialState.invalidate({ storyId });
          await onSynced?.();
        }
        toast.success(
          `已将该段视频时长调整为 ${plan.durationSec}s（${gap.left.atSec}s → ${plan.newRightAtSec}s）`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "调整视频时长失败";
        toast.error(msg);
        setState(prev => (prev ? { ...prev, error: msg } : prev));
      } finally {
        setBusy(false);
      }
    },
    [storyId, syncedKeyframes, insertVisualImageClipMut, utils, onSynced]
  );

  const bridgeFirstGap = useCallback(() => {
    const readyGap = keyframeGaps.find(g => g.canBridge);
    if (readyGap) {
      void bridgeKeyframeGap(readyGap);
    }
  }, [keyframeGaps, bridgeKeyframeGap]);

  const panel: ReactNode =
    state || savedHooks.length > 0 ? (
      <>
        <SavedSceneVisualHooksBar
          items={savedHooks}
          onResume={resumeSaved}
          onRemove={removeSaved}
        />
        {state && (
          <SceneVisualHookTodoCard
            state={state}
            busy={busy}
            onOpenImageComposer={() => void openImageComposer()}
            onOpenVideoComposer={() => void openVideoComposer()}
            onParkCurrent={parkCurrent}
            onDismiss={() => setState(null)}
          />
        )}
        {composerRequest && (
          <ImageGenerationComposer
            request={composerRequest}
            onResolve={handleComposerResolve}
          />
        )}
        {videoComposerCtx && state && (
          <ShotVideoComposer
            key={`${videoComposerCtx.storyId}:${videoComposerCtx.stableShotId ?? state.id}`}
            request={{
              ...videoComposerCtx,
              timelineSec: state.timelineSec,
              spatialBlocking: {
                confirmedScene: videoComposerCtx.confirmedScene,
                observedIssues: videoComposerCtx.observedIssues,
              },
              initialStartImageId: state.selectedImageId,
              initialEndImageId: state.endImageId,
              initialMiddleImageIds: (state.middleReferenceFrames ?? []).map(m => m.imageId),
              initialPrompt: state.videoPrompt,
              initialSummary: state.videoUserSummary,
              initialCameraPlan: state.videoCameraPlan,
              initialDurationSec: state.videoQuote?.durationSec ?? state.durationSec,
              rendering:
                state.steps.find(s => s.id === "render_video")?.status === "in_progress",
              renderingTakeId: state.videoTakeId,
              currentVideoUrl: state.videoUrl,
              currentVideoTakeId: state.videoTakeId,
              currentVideoAdopted: state.videoAdopted,
              keyframeGaps,
              existingGapTakes,
              gapRenderStatus,
              busy,
              error: state.error ?? null,
              language: "zh-CN",
            }}
            onClose={() => setVideoComposerCtx(null)}
            onSubmit={payload => void confirmRenderVideo(payload)}
            onDerivePlan={({ startImageId, endImageId, middleImageIds, durationSec, renderMode, userContent }) =>
              deriveVideoPlan(startImageId, endImageId, middleImageIds, {
                instruction: userContent,
                durationSec,
                renderMode,
              })
            }
            onAcceptCurrentVideo={() => {
              if (!storyId || !state) return;
              const targetShotId = state.v2StableShotId ?? state.stableShotId;
              const takeId = state.videoTakeId;
              if (!targetShotId || !takeId) return;
              setBusy(true);
              void (async () => {
                try {
                  const plannedSec = Math.max(
                    0.1,
                    Math.min(45, Number(state.videoQuote?.durationSec ?? 10))
                  );
                  await adoptVideoTakeMut.mutateAsync({
                    storyId,
                    stableShotId: targetShotId,
                    takeId,
                    plannedDurationSec: plannedSec,
                    replacePrimary: true,
                  });
                  await utils.storyAgent.storyMaterialState.invalidate({ storyId });
                  await onSynced?.();
                  setState(prev =>
                    prev
                      ? {
                          ...updateSceneStep(prev, "render_video", {
                            status: "done",
                            detail: `已确认放入剪辑栏 V2 上层轨（Take #${takeId}）`,
                          }),
                          videoAdopted: true,
                          error: undefined,
                        }
                      : null
                  );
                  onShotCompleted?.({
                    shotNo: state.shotNo,
                    takeId,
                    stableShotId: targetShotId,
                  });
                } finally {
                  setBusy(false);
                }
              })();
            }}
            onAdoptTake={(takeId, sec) => {
              if (!storyId || !state) return;
              const targetShotId = state.v2StableShotId ?? state.stableShotId;
              if (!targetShotId) return;
              setBusy(true);
              void (async () => {
                try {
                  await adoptVideoTakeMut.mutateAsync({
                    storyId,
                    stableShotId: targetShotId,
                    takeId,
                    plannedDurationSec: Math.max(0.1, Math.min(30, sec)),
                    replacePrimary: true,
                  });
                  await utils.storyAgent.storyMaterialState.invalidate({ storyId });
                  await onSynced?.();
                  toast.success(`已采用 Take #${takeId} 上轨`);
                  const freshMat = await utils.storyAgent.storyMaterialState
                    .fetch({ storyId })
                    .catch(() => null);
                  if (freshMat) {
                    setVideoComposerCtx(prev =>
                      prev
                        ? {
                            ...prev,
                            takes: collectShotVideoTakes(
                              freshMat,
                              prev.stableShotId,
                              state.v2StableShotId
                            ),
                          }
                        : null
                    );
                  }
                } finally {
                  setBusy(false);
                }
              })();
            }}
            onRenderGapDirectly={(gap, opts) => void renderGapDirectly(gap, opts)}
            onChangeGapDuration={(gap, sec) => void changeGapDuration(gap, sec)}
          />
        )}
      </>
    ) : null;

  return {
    start,
    continueIntoTrailingGap,
    refineWithFeedback,
    parkCurrent,
    openComposerForShot,
    placeImageForShot,
    startVideoPlanForShot,
    bridgeFirstGap,
    hasHookForShot: (stableShotId: string) => Boolean(hooksByShot[stableShotId]),
    savedCount: savedHooks.length,
    resumeFirstSaved: () => {
      if (savedHooks[0]) resumeSaved(savedHooks[0].id);
    },
    busy,
    state,
    panel,
    active: Boolean(state),
  };
}
