import { readStoryboardMediaBase64 } from "@/features/storyAgent/storyboardLocalMedia";
import { useAdoptPeerClip } from "@/features/storyMailbox/useCollaborationVideoTracks";
import { createPortal } from "react-dom";
import { VideoStartChoices } from "@/features/bookVideo/VideoStartChoices";
import {
  isFrameNavigationKey,
  isFrameNavigationTarget,
  PAUSED_FRAME_SHORTCUT_EVENT,
} from "../frameNavigation";
import { useChatChipSeek } from "../useChatChipSeek";
import { usePausedPreviewFrameReport } from "../usePausedPreviewFrameReport";
import { shotConversationSelection } from "@/features/storyAgent/shotConversation";
import { focusShotChat } from "@/features/storyAgent/shotChatFocus";
import { syncWarehouseShot } from "../warehouseShotMedia";
import { extractShotSfxIntent } from "../timelineMedia/videoAudioSeparationFeedback";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { Clapperboard, Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { BookVideoStartButton } from "@/features/bookVideo/BookVideoStartButton";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { toast } from "sonner";
import { isBookPacingVisualClip } from "@shared/bookVideoPacing";
import { displayShotCode } from "@shared/shotIdentity";
import type {
  StoryTimelineVisualClip,
  StoryTimelineImageClip,
  StoryTimelineOverlay,
  StoryTimelineItem,
} from "@shared/storyMaterial";
import {
  STORY_TIMELINE_FPS,
  timelineFramesToMs,
  timelineImageClipStartFrame,
  timelineMsToFrames,
  timelineOffsetMsToFrames,
} from "@shared/storyMaterial";
import { DEFAULT_TIMELINE_VIDEO_EFFECTS } from "@shared/storyMaterial";
import { resolveTimelineTransitions, timelineTransitionSeams } from "@shared/timelineCommands";
import { MIN_TRANSITION_FRAMES } from "@shared/timelineTransition";
import {
  buildTimelineLayout,
  overlayVisualLayer,
  resolveTimelineImageClipAt,
  resolveTimelineVisualFrame,
  timelineImageBeatsVisualSource,
  timelineRowVisualSpans,
} from "@shared/timelineLayout";

import type { ImperativePanelGroupHandle } from "react-resizable-panels";
import { UnifiedResizableHandle } from "@/components/ui/pane-seam-resizer";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { useStoryAgentActions } from "@/features/storyAgent/StoryAgentContext";
import { readStoryImageDragPayload } from "@/features/storyAgent/storyImageDrag";
import { readVideoTakeDragPayload } from "@/features/storyAgent/views/videoTakeDrag";
import { useStorySpine } from "@/features/storyAgent/spine/storySpine";
import { useTimelinePlaybackClock } from "../useTimelinePlaybackClock";
import { registerFeedbackEditor } from "@/features/storyAgent/timelineFeedbackLocation";
import { audioClipEndFrame } from "@shared/timelineAudioModel";
import { createStoryboardSelectionFollow } from "../storyboardSelectionFollow";
import { useCurrentFrameEditingSession } from "../currentFrameEditingSession";
import { useVisualObjectEditingSession } from "../useVisualObjectEditingSession";
import EditingStoryboardPanel from "./EditingStoryboardPanel";
import { EditionStoryboardPanel, editionBoardTimeline } from "../../bookVideo/EditionStoryboardPanel";
import type { EditionTimeline } from "../../bookVideo/editionTimeline";
import { useBookCutSeek } from "../useBookCutSeek";
import {
  storyboardAudioTimelineTotalMs,
  type StoryboardAudioClip,
} from "./StoryboardAudioWaveform";
import {
  buildStoryboardTimingRows,
  storyboardTimingTotalMs,
  storyboardTimingWinnerAt,
  formatStoryboardTimestamp,
} from "@/features/storyAgent/storyboardTiming";
import {
  chatCutBaseName,
  chatCutCueCode,
  chatCutPlaybackAudioTracks,
  chatCutSourceNameFromShot,
  type ChatCutTimelineClip,
  type ChatCutTimelineManifest,
} from "../chatCutTimeline";
import {
  creationTimelineShotId,
  resolveTimelineShots,
  type ExtractedTimelineFrameResult,
  useCreationEditor,
} from "../CreationEditorContext";
import { timelineMediaTotalFrames } from "@shared/timelineMediaDuration";
import {
  buildAudioMixPlan,
  type AudioMixPlanInput,
} from "@shared/timelineAudioModel";
import { buildSubtitleRenderPlan } from "@shared/timelineSubtitleModel";
import type { CreationEditorShot } from "../types";
import { clipPosterUrl, videoTakeAffordance, videoTakeFrameUrl } from "../videoAssetViewModel";
import {
  editedTimelineDurationMs,
  normalizeVideoClipEditDraft,
  videoClipboardPayloadFromTarget,
  videoClipboardPlannedDurationSec,
  videoClipEditorTargetForTake,
  videoClipEditorTargetForVisualClip,
  type VideoClipboardPayload,
  type VideoClipEditDraft,
  type VideoClipEditorTarget,
} from "../videoClipEditorModel";
import {
  imageClipEditorTargetForShot,
  imageClipEditorTargetForTimelineImage,
  type ImageClipEditDraft,
  type ImageClipEditorTarget,
} from "../imageClipEditorModel";
import ImageClipEditorPanel from "./ImageClipEditorPanel";
import VideoClipEditorPanel from "./VideoClipEditorPanel";
import type { StoryboardBoardTimeline } from "./StoryboardEditRow";
import { applyVisualObjectPlaybackRate, applyVisualObjectReverse } from "../timelineVideoSpeed";
import ExtractedFrameTransitionRequirementsDialog from "./ExtractedFrameTransitionRequirementsDialog";
import ShotPreview from "./ShotPreview";
import { nextPreviewVideo, previewVideoBoundaries, previewVideoKey } from "../previewVideoHandoff";
import { useTimelineMediaController } from "../timelineMedia/useTimelineMediaController";
import { buildSubtitleCandidates } from "../timelineMedia/subtitleCandidates";
import { buildLegacyAudioMixPlan, TimelineAudioEngine } from "../timelineMedia/TimelineAudioEngine";
import { buildBrowserVisualAudioSources } from "../timelineMedia/visualAudioSources";
import type { SubtitleTrackBinding } from "../timelineMedia/SubtitleTrackRow";
import type { AddTimelineMediaAction, AddTimelineMediaOptions } from "../timelineMedia/AddTimelineMediaMenu";
import { INSERT_WAREHOUSE_TIMELINE_AUDIO, type WarehouseTimelineAudioInsert } from "./WarehouseBookMedia";
import {
  TimelineAudioCreationDialog,
  type TimelineAudioCreationRequest,
} from "../timelineMedia/TimelineAudioCreationDialog";
import {
  STORYBOARD_EDIT_ARROW_SEEK_FRAMES,
  storyboardEditSelectionSummary,
  type StoryboardEditRange,
} from "../storyboardEditRow";
import { shouldHandleCreationEditorUndoShortcut } from "../timelineUndoStore";
import { useFillTimelineGapShot } from "../useFillTimelineGapShot";
const DEFAULT_STORYBOARD_PANEL_SIZE = 50;
const DEFAULT_PREVIEW_PANEL_SIZE = 50;

import {
  adoptedVideoTake,
  shotImageUrl,
  shotLabel,
  type TimelineVideoSource,
} from "../previewPlaybackModel";
export {
  canEditCurrentVideoFrame,
  extractedFrameTargetVisualLayer,
  fitProjectCanvas,
  previewMediaLayerPlan,
  shouldForwardPreviewPlay,
  shouldForwardPreviewPause,
  shouldHandleEditingShortcut,
  timelineVideoPlaybackRate,
  timelineVideoShouldHoldLastFrame,
  timelineSubtitleText,
} from "../previewPlaybackModel";
export type { TimelineVideoSource } from "../previewPlaybackModel";


/** 解析实现已经收敛到 `@shared/timelineLayout`；这里只保留调用点习惯的签名。 */
export function resolveTimelineImageClip(
  items: readonly StoryTimelineItem[],
  timelineFrame: number,
  hiddenVisualLayers: readonly number[] = []
) {
  return resolveTimelineImageClipAt({
    items,
    hiddenVisualLayers,
    frame: timelineFrame,
  });
}

export function timelineImageWinsVisualOverlap(
  image: { clip: Pick<StoryTimelineImageClip, "visualLayer"> } | null,
  video: Pick<TimelineVideoSource, "visualLayer"> | null
): boolean {
  if (!image) return false;
  return timelineImageBeatsVisualSource(
    image as Parameters<typeof timelineImageBeatsVisualSource>[0],
    video ? video.visualLayer : null
  );
}

export function duplicatedTimelineImageClipId(input: {
  imageId: number;
  timelineFrame: number;
  visualLayer: number;
  nonce?: string;
}): string {
  const nonce =
    input.nonce ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `image-clip-${input.imageId}-${Math.max(0, Math.round(input.timelineFrame))}-${Math.max(0, Math.round(input.visualLayer))}-${nonce}`;
}

/**
 * 镜头列表里带着的时间线条目。绝对帧位置和位置锚点都在这里面，
 * 没有它就只能退回「按时长依次累加」，画不出 gap 和 overlap。
 */
function timelineItemsForShots(
  shots: readonly CreationEditorShot[]
): StoryTimelineItem[] {
  return shots.flatMap(shot => (shot.timelineItem ? [shot.timelineItem] : []));
}

export function resolveTimelineVideoSource(
  shots: CreationEditorShot[],
  timelineShotIds: string[],
  playheadMs: number,
  overlays: readonly StoryTimelineOverlay[] = [],
  hiddenVisualLayers: readonly number[] = [],
  options: { ignoreImageClips?: boolean } = {}
): TimelineVideoSource | null {
  const timelineItems = timelineItemsForShots(shots);
  const timelineFrame = Math.max(0, Math.round((playheadMs * 30) / 1_000));
  const documentResolution = resolveTimelineVisualFrame({
    items: options.ignoreImageClips
      ? timelineItems.map(item =>
          item.imageClips?.length ? { ...item, imageClips: [] } : item
        )
      : timelineItems,
    overlays,
    hiddenVisualLayers,
    frame: timelineFrame,
  });
  if (documentResolution.kind === "gap" || documentResolution.kind === "image")
    return null;
  if (documentResolution.kind === "overlay") {
    const overlay = documentResolution.overlay;
    const sourceShot = shots.find(
      shot => creationTimelineShotId(shot) === overlay.sourceStableShotId
    );
    const durationFrames = overlay.mediaEndFrame - overlay.startFrame;
    const sourceTimeSec = Math.min(
      durationFrames / 30,
      Math.max(0, documentResolution.localFrame / 30)
    );
    return {
      shotNo: sourceShot?.shotNo ?? 1,
      stableShotId: overlay.sourceStableShotId,
      takeStableShotId: overlay.sourceStableShotId,
      takeId: overlay.takeId,
      rangeId: null,
      videoUrl: overlay.videoUrl,
      sourceStartSec: 0,
      sourceEndSec: durationFrames / 30,
      sourceTimeSec,
      offsetMs: 0,
      durationMs: (durationFrames * 1000) / 30,
      existingClipId: null,
      label: "抽帧生成的上层覆盖视频",
      effects: overlay.effects ?? { ...DEFAULT_TIMELINE_VIDEO_EFFECTS },
      transform: overlay.transform,
      overlayId: overlay.id,
      visualLayer: overlayVisualLayer(overlay),
    };
  }
  const timings = buildStoryboardTimingRows(
    shots,
    timelineShotIds,
    timelineItems
  );
  const totalMs = storyboardTimingTotalMs(timings);
  const lookupMs = Math.min(Math.max(0, playheadMs), Math.max(0, totalMs - 1));
  // 空档就是空档：返回 null，让预览画黑场，不要退回上一镜的画面。
  // 隐藏层不参与赢家解析，和文档解析、导出用的是同一个隐藏集合。
  const timing = storyboardTimingWinnerAt(
    timings,
    lookupMs,
    hiddenVisualLayers
  );
  if (!timing) return null;
  const shot = shots.find(item => item.shotNo === timing.shotNo);
  if (!shot) return null;
  const stableShotId = creationTimelineShotId(shot);
  const localMs = Math.max(0, lookupMs - timing.startMs);
  const localFrame = timelineOffsetMsToFrames(localMs);
  const sortedClips = [...(shot.timelineItem?.visualClips ?? [])].sort((a, b) => b.offsetMs - a.offsetMs);
  const visualClip =
    sortedClips.find(clip => localMs >= clip.offsetMs && localMs < clip.offsetMs + clip.durationMs) ??
    sortedClips.find(clip => { const sf = timelineOffsetMsToFrames(clip.offsetMs); return localFrame >= sf && localFrame < sf + timelineMsToFrames(clip.durationMs); });
  if (visualClip) {
    const clipOffsetMs = Math.min(visualClip.durationMs, Math.max(0, localMs - visualClip.offsetMs));
    const editorTarget = videoClipEditorTargetForVisualClip({
      stableShotId,
      shotNo: shot.shotNo,
      cueCode: shot.cueCode,
      label: visualClip.label,
      clip: visualClip,
      timelineItem: shot.timelineItem,
      mediaDurationSec: shot.videoTakes?.find(
        take => take.id === visualClip.takeId
      )?.durationSec,
    });
    const progress = Math.min(
      1,
      Math.max(0, clipOffsetMs / visualClip.durationMs)
    );
    const directedProgress = editorTarget.effects.reverse
      ? 1 - progress
      : progress;
    return {
      shotNo: shot.shotNo,
      stableShotId,
      takeStableShotId: visualClip.sourceStableShotId,
      takeId: visualClip.takeId,
      rangeId: visualClip.rangeId,
      videoUrl: visualClip.videoUrl,
      mediaDurationSec: editorTarget.mediaDurationSec,
      sourceStartSec: visualClip.sourceStartSec,
      sourceEndSec: visualClip.sourceEndSec,
      sourceTimeSec:
        visualClip.sourceStartSec +
        (visualClip.sourceEndSec - visualClip.sourceStartSec) *
          directedProgress,
      offsetMs: visualClip.offsetMs,
      durationMs: visualClip.durationMs,
      existingClipId: visualClip.id,
      label: visualClip.label,
      effects: editorTarget.effects,
      transform: editorTarget.transform,
      visualLayer: shot.timelineItem?.visualLayer ?? 0,
    };
  }
  if (shot.timelineItem?.visualClipsReplacePrimary) return null;

  const take = adoptedVideoTake(shot);
  if (!take?.videoUrl) return null;
  const editorTarget = videoClipEditorTargetForTake({
    stableShotId,
    shotNo: shot.shotNo,
    cueCode: shot.cueCode,
    label: shotLabel(shot),
    take,
    timelineItem: shot.timelineItem,
  });
  if (!editorTarget) return null;
  const sourceStartSec = editorTarget.sourceStartSec;
  const sourceEndSec = editorTarget.sourceEndSec;
  const progress = Math.min(1, Math.max(0, localMs / timing.durationMs));
  const directedProgress = editorTarget.effects.reverse
    ? 1 - progress
    : progress;
  return {
    shotNo: shot.shotNo,
    stableShotId,
    takeStableShotId: take.stableShotId,
    takeId: take.id,
    rangeId: editorTarget.rangeId,
    videoUrl: take.videoUrl,
    mediaDurationSec: editorTarget.mediaDurationSec,
    sourceStartSec,
    sourceEndSec,
    sourceTimeSec:
      sourceStartSec + (sourceEndSec - sourceStartSec) * directedProgress,
    offsetMs: 0,
    durationMs: timing.durationMs,
    existingClipId: null,
    label: shotLabel(shot),
    effects: editorTarget.effects,
    transform: editorTarget.transform,
    visualLayer: shot.timelineItem?.visualLayer ?? 0,
  };
}

function chatCutClipIdFromShot(shot: CreationEditorShot | null): string | null {
  if (shot?.chatCutMapping?.itemId) return shot.chatCutMapping.itemId;
  if (!shot?.note) return null;
  return /^ChatCut XML\s+([^｜\s]+)/.exec(shot.note)?.[1] ?? null;
}

function mediaMime(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "mov") return "video/quicktime";
  if (extension === "webm") return "video/webm";
  return "video/mp4";
}

function isVisualFile(file: File) {
  return /^(image|video)\//.test(mediaMime(file));
}


type TimelineClipMoveTarget =
  | { kind: "shot"; stableShotId: string }
  | { kind: "image"; clipId: string; sourceStableShotId: string }
  | { kind: "video"; clipId: string; sourceStableShotId: string };

export type TimelineLane = {
  id: string;
  label: string;
  icon: "captions" | "video" | "voice" | "music" | "audio";
  domain: "visual" | "audio";
  /** Present for visual editing layers; higher values render above lower ones. */
  visualLayer?: number;
  tone: "blue" | "green" | "teal" | "amber" | "gray";
  clips: Array<{
    id: string;
    label: string;
    title: string;
    startMs: number;
    endMs: number;
    shotNo?: number;
    imageUrl?: string | null;
    stableShotId?: string;
    visualClip?: StoryTimelineVisualClip;
    videoEditTarget?: VideoClipEditorTarget;
    imageEditTarget?: ImageClipEditorTarget;
    moveTarget?: TimelineClipMoveTarget;
  }>;
};

export function timelineClipPointerPlacement(input: {
  startClientX: number;
  releaseClientX: number;
  pixelsPerSecond: number;
  targetVisualLayer: number;
}): { deltaFrames: number; visualLayer: number } {
  const pixelsPerSecond = Number.isFinite(input.pixelsPerSecond)
    ? Math.max(0, input.pixelsPerSecond)
    : 0;
  return {
    deltaFrames:
      pixelsPerSecond === 0
        ? 0
        : Math.round(
            ((input.releaseClientX - input.startClientX) / pixelsPerSecond) * 30
          ),
    visualLayer: Math.max(0, Math.round(input.targetVisualLayer)),
  };
}

const TIMELINE_IMAGE_CLIP_MIN_INTERACTION_WIDTH_PX = 28;

export function timelineClipInteractionWidth(input: {
  renderedWidth: number;
  moveKind?: TimelineClipMoveTarget["kind"];
}): number {
  const renderedWidth = Number.isFinite(input.renderedWidth)
    ? Math.max(0, input.renderedWidth)
    : 0;
  return input.moveKind === "image"
    ? Math.max(TIMELINE_IMAGE_CLIP_MIN_INTERACTION_WIDTH_PX, renderedWidth)
    : renderedWidth;
}

export function timelinePointerDragExceededThreshold(input: {
  startClientX: number;
  startClientY: number;
  clientX: number;
  clientY: number;
  thresholdPx?: number;
}): boolean {
  const threshold = Math.max(0, input.thresholdPx ?? 4);
  return (
    Math.hypot(
      input.clientX - input.startClientX,
      input.clientY - input.startClientY
    ) >= threshold
  );
}

export function timelineClipKeyboardPlacement(input: {
  key: string;
  shiftKey: boolean;
  visualLayer: number;
}): { deltaFrames: number; visualLayer: number } | null {
  const step = input.shiftKey ? 15 : 1;
  if (input.key === "ArrowLeft") {
    return { deltaFrames: -step, visualLayer: input.visualLayer };
  }
  if (input.key === "ArrowRight") {
    return { deltaFrames: step, visualLayer: input.visualLayer };
  }
  if (input.key === "ArrowUp") {
    return { deltaFrames: 0, visualLayer: input.visualLayer + 1 };
  }
  if (input.key === "ArrowDown") {
    return { deltaFrames: 0, visualLayer: Math.max(0, input.visualLayer - 1) };
  }
  return null;
}

/** 字幕、旁白、音乐和原声只属于听觉编辑域，不跟随视觉镜头选中。 */
export function timelineLaneDomain(laneId: string): TimelineLane["domain"] {
  return ["captions", "voice", "music", "source-audio"].includes(laneId)
    ? "audio"
    : "visual";
}

function cueText(clip: ChatCutTimelineClip, manifest: ChatCutTimelineManifest) {
  const code = chatCutCueCode(clip.name);
  const scripted = code
    ? manifest.scriptCues.find(cue => cue.code === code)?.text
    : null;
  return scripted ? `${code}｜${scripted}` : code || clip.name;
}

export function timelineVoiceLaneLabel(
  manifest: ChatCutTimelineManifest
): string {
  const voiceTracks = chatCutPlaybackAudioTracks(manifest).filter(track =>
    track.clips.some(clip => Boolean(chatCutCueCode(clip.name)))
  );
  const voiceClips = voiceTracks.flatMap(track =>
    track.clips.filter(clip => Boolean(chatCutCueCode(clip.name)))
  );
  const trackLabel =
    voiceTracks.length > 0
      ? voiceTracks.map(track => `A${track.index}`).join("+")
      : "旁白";
  const languageLabel =
    voiceClips.length > 0 &&
    voiceClips.every(clip => /^FR(?:[-_ ]|$)/i.test(clip.name))
      ? "法语旁白"
      : "旁白";
  return trackLabel === "旁白" ? trackLabel : `${trackLabel} ${languageLabel}`;
}

export function storyboardAudioClipsFromManifest(
  manifest: ChatCutTimelineManifest | null,
  storyId: number | null = null
): StoryboardAudioClip[] {
  if (!manifest) return [];
  return chatCutPlaybackAudioTracks(manifest).flatMap(track =>
    track.clips.map(clip => ({
      id: clip.id,
      name: clip.name,
      kind: chatCutCueCode(clip.name)
        ? "voice"
        : /bgm|music|配乐|音乐/i.test(clip.name)
          ? "music"
          : "source",
      audioUrl:
        storyId != null && clip.audioUrl
          ? `/api/story-audio/${storyId}/${encodeURIComponent(clip.id)}`
          : clip.audioUrl,
      startMs: clip.startMs,
      endMs: clip.endMs,
      sourceInMs: clip.sourceInMs,
      sourceOutMs: clip.sourceOutMs,
    }))
  );
}

function findShotAtTime(
  timings: ReturnType<typeof buildStoryboardTimingRows>,
  timeMs: number
) {
  // 重叠时跟着统一的 winner 走，别只挑故事顺序上第一个盖住这一刻的镜头。
  return storyboardTimingWinnerAt(timings, timeMs)?.shotNo;
}

export function buildTimelineLanes(
  shots: CreationEditorShot[],
  timelineShotIds: string[],
  manifest: ChatCutTimelineManifest | null,
  requestedVisualLayerCount = 0
): TimelineLane[] {
  const timings = buildStoryboardTimingRows(
    shots,
    timelineShotIds,
    timelineItemsForShots(shots)
  );
  const shotsByNo = new Map(shots.map(shot => [shot.shotNo, shot]));
  const lanes: TimelineLane[] = [];
  const playbackAudioTracks = manifest
    ? chatCutPlaybackAudioTracks(manifest)
    : [];
  const voiceClips = playbackAudioTracks.flatMap(track =>
    track.clips.filter(clip => Boolean(chatCutCueCode(clip.name)))
  );
  if (voiceClips.length > 0 && manifest) {
    lanes.push({
      id: "captions",
      label: "台词",
      icon: "captions",
      domain: "audio",
      tone: "blue",
      clips: voiceClips.map(clip => ({
        id: `cue-${clip.id}`,
        label: cueText(clip, manifest),
        title: cueText(clip, manifest),
        startMs: clip.startMs,
        endMs: clip.endMs,
      })),
    });
  }

  const primaryIndex = manifest?.primaryVideoTrackIndex ?? null;
  const otherVideoTracks =
    manifest?.videoTracks
      .filter(track => track.index !== primaryIndex)
      .sort((left, right) => right.index - left.index) ?? [];
  for (const track of otherVideoTracks) {
    lanes.push({
      id: `video-${track.index}`,
      label: `V${track.index}`,
      icon: "video",
      domain: "visual",
      tone: "gray",
      clips: track.clips.map(clip => ({
        id: clip.id,
        label: clip.name,
        title: `${clip.name} · ${formatStoryboardTimestamp(clip.startMs)}–${formatStoryboardTimestamp(clip.endMs)}`,
        startMs: clip.startMs,
        endMs: clip.endMs,
        shotNo: findShotAtTime(timings, clip.startMs),
      })),
    });
  }

  const visualClips = timings.flatMap(timing => {
    const shot = shotsByNo.get(timing.shotNo);
    const baseVisualLayer = Math.max(
      0,
      Math.round(shot?.timelineItem?.visualLayer ?? 0)
    );
    const baseClip = {
      id: timing.stableShotId,
      label: shot
        ? chatCutSourceNameFromShot(shot)
        : displayShotCode({ shotNo: timing.shotNo }),
      title: shot
        ? `${shotLabel(shot)} · ${chatCutSourceNameFromShot(shot)}`
        : displayShotCode({ shotNo: timing.shotNo }),
      startMs: timing.startMs,
      endMs: timing.endMs,
      shotNo: timing.shotNo,
      imageUrl: shot ? shotImageUrl(shot) : null,
      stableShotId: timing.stableShotId,
      visualLayer: baseVisualLayer,
      moveTarget: {
        kind: "shot" as const,
        stableShotId: timing.stableShotId,
      },
      videoEditTarget: shot
        ? (() => {
            const take =
              shot.selectedVideoTake ??
              shot.videoTakes?.find(
                item =>
                  Boolean(item.videoUrl) &&
                  videoTakeAffordance(item.status).canPlay
              );
            return take
              ? (videoClipEditorTargetForTake({
                  stableShotId: timing.stableShotId,
                  shotNo: shot.shotNo,
                  cueCode: shot.cueCode,
                  label: `${shotLabel(shot)} · Take ${take.id}`,
                  take,
                  timelineItem: shot.timelineItem,
                  posterUrl: videoTakeFrameUrl(take, "start"),
                }) ?? undefined)
              : undefined;
          })()
        : undefined,
      imageEditTarget:
        shot?.imageId && shotImageUrl(shot)
          ? imageClipEditorTargetForShot({
              shot,
              stableShotId: timing.stableShotId,
              imageId: shot.imageId,
              imageUrl: shotImageUrl(shot) ?? "",
              label: `${shotLabel(shot)} · 图片 #${shot.imageId}`,
            })
          : undefined,
    };
    const derivedVideoClips = (shot?.timelineItem?.visualClips ?? []).filter(clip => !isBookPacingVisualClip(clip)).map(clip => {
        const take = shot?.videoTakes?.find(item => item.id === clip.takeId);
        const posterUrl = clipPosterUrl(clip) ?? shot?.imageUrl;
        return {
          id: clip.id,
          label: clip.label,
          title: `${shot ? shotLabel(shot) : timing.stableShotId} · ${clip.label}`,
          startMs: timing.startMs + clip.offsetMs,
          endMs: timing.startMs + clip.offsetMs + clip.durationMs,
          shotNo: timing.shotNo,
          imageUrl: posterUrl,
          stableShotId: timing.stableShotId,
          visualLayer: Math.max(
            0,
            Math.round(clip.visualLayer ?? baseVisualLayer)
          ),
          visualClip: clip,
          moveTarget: {
            kind: "video" as const,
            clipId: clip.id,
            sourceStableShotId: timing.stableShotId,
          },
          videoEditTarget: shot
            ? videoClipEditorTargetForVisualClip({
                stableShotId: timing.stableShotId,
                shotNo: shot.shotNo,
                cueCode: shot.cueCode,
                label: `${shotLabel(shot)} · ${clip.label}`,
                clip,
                timelineItem: shot.timelineItem,
                mediaDurationSec: take?.durationSec,
                posterUrl,
              })
            : undefined,
        };
      }
    );
    const derivedImageClips = (shot?.timelineItem?.imageClips ?? []).map(
      clip => {
        const startFrame = timelineImageClipStartFrame(clip, timing.startFrame);
        return {
          id: clip.id,
          label: clip.label,
          title: `${shot ? shotLabel(shot) : timing.stableShotId} · ${clip.label}`,
          startMs: timelineFramesToMs(startFrame),
          endMs: timelineFramesToMs(startFrame + clip.durationFrames),
          shotNo: timing.shotNo,
          imageUrl: clip.imageUrl,
          stableShotId: timing.stableShotId,
          visualLayer: Math.max(0, Math.round(clip.visualLayer)),
          imageEditTarget: undefined,
          moveTarget: {
            kind: "image" as const,
            clipId: clip.id,
            sourceStableShotId: timing.stableShotId,
          },
        };
      }
    );
    return shot?.timelineItem?.visualClipsReplacePrimary && derivedVideoClips.length > 0
      ? [...derivedVideoClips, ...derivedImageClips]
      : [baseClip, ...derivedVideoClips, ...derivedImageClips];
  });
  const maxVisualLayer = Math.max(
    0,
    ...visualClips.map(clip => clip.visualLayer)
  );
  // Always leave one empty layer above the highest occupied layer. Dropping into it
  // immediately promotes it into a normal layer, so visual stacking never has a cap.
  const topVisualLayer = Math.max(
    maxVisualLayer + 1,
    Math.max(0, Math.round(requestedVisualLayerCount) - 1)
  );
  for (let visualLayer = topVisualLayer; visualLayer >= 0; visualLayer -= 1) {
    lanes.push({
      id: visualLayer === 0 ? "primary-video" : `visual-${visualLayer}`,
      label:
        visualLayer === 0
          ? primaryIndex
            ? `V${primaryIndex}`
            : "画面 1"
          : `画面 ${visualLayer + 1}`,
      icon: "video",
      domain: "visual",
      visualLayer,
      tone: visualLayer === 0 ? "green" : "gray",
      clips: visualClips.filter(clip => clip.visualLayer === visualLayer),
    });
  }

  const musicClips = playbackAudioTracks.flatMap(track =>
    track.clips.filter(clip => /bgm|music|配乐|音乐/i.test(clip.name))
  );
  if (musicClips.length > 0) {
    lanes.push({
      id: "music",
      label: "A2 音乐",
      icon: "music",
      domain: "audio",
      tone: "teal",
      clips: musicClips.map(clip => ({
        id: clip.id,
        label: clip.name.replace(/\.[^.]+$/, ""),
        title: clip.name,
        startMs: clip.startMs,
        endMs: clip.endMs,
      })),
    });
  }

  const usedAudioIds = new Set(
    [...voiceClips, ...musicClips].map(clip => clip.id)
  );
  const sourceAudio = playbackAudioTracks.flatMap(track =>
    track.clips.filter(clip => !usedAudioIds.has(clip.id))
  );
  if (sourceAudio.length > 0) {
    lanes.push({
      id: "source-audio",
      label: "A3 原声",
      icon: "audio",
      domain: "audio",
      tone: "amber",
      clips: sourceAudio.map(clip => ({
        id: clip.id,
        label: clip.name,
        title: clip.name,
        startMs: clip.startMs,
        endMs: clip.endMs,
      })),
    });
  }
  // 旁白目前只作为独立听觉参考，不参与画面组移动。放在最底部，避免它夹在
  // 视频轨之间时给人「会随镜头一起走」的错觉；时间仍完全来自音频清单。
  if (voiceClips.length > 0) {
    lanes.push({
      id: "voice",
      label: manifest ? timelineVoiceLaneLabel(manifest) : "旁白",
      icon: "voice",
      domain: "audio",
      tone: "green",
      clips: voiceClips.map(clip => ({
        id: clip.id,
        label: chatCutCueCode(clip.name) || clip.name,
        title: manifest ? cueText(clip, manifest) : clip.name,
        startMs: clip.startMs,
        endMs: clip.endMs,
      })),
    });
  }
  return lanes;
}

const chipShotId = (shot: unknown) => creationTimelineShotId(shot as Parameters<typeof creationTimelineShotId>[0]);

export default function EditingNleWorkspace({
  edition,
  loadingBookPictures = false,
  presentation = "editing",
  suspended = false,
  videoEditorHandoffTarget = null,
  onVideoEditorHandoffHandled,
  videoStartHost, onOpenBook,
  onPreviewShotChange,
  musicRequest,
  onMusicRequestHandled,
}: {
  edition?: EditionTimeline;
  loadingBookPictures?: boolean;
  presentation?: "manuscript" | "editing";
  suspended?: boolean;
  videoEditorHandoffTarget?: VideoClipEditorTarget | null;
  onVideoEditorHandoffHandled?: () => void;
  videoStartHost?: HTMLElement | null;
  onOpenBook?: () => void;
  onPreviewShotChange?: (storyId: number, shotId: string | null) => void;
  musicRequest?: import("@/features/publishingDraft/StudioCreateMenu").StudioCreateRequest | null;
  onMusicRequestHandled?: () => void;
}) {
  const _ui = useDesktopUiText();
  const liveEditor = useCreationEditor({ observeShotSelection: false });
  const [editionShotNo, selectEditionShot] = useState<number | null>(null);
  const creationEditor = edition ? { ...liveEditor, ...edition, activeStoryId: null, materialState: null,
    selectedShotNo: editionShotNo, setSelectedShotNo: selectEditionShot, chatCutTimeline: null,
    editorSessionEpoch: edition.key, visualEditSessionReady: false, initialStoryLoading: false } : liveEditor;
  const mediaStoryId = edition?.storyId ?? creationEditor.activeStoryId;
  const {
    generateScript,
    setActiveSelection,
    proposeGapTransitionCard,
    proposeExtractedFrameTransitionCard,
  } = useStoryAgentActions();
  const activeSelection = useStorySpine(state => state.activeSelection);
  const confirmedIntent = useStorySpine(state => state.confirmedIntent);
  const isGeneratingScript = useStorySpine(state => state.isGeneratingScript);
  const hasConversationSource = useStorySpine(state =>
    state.messages.some(
      message => message.role === "user" && Boolean(message.content.trim())
    )
  );
  const {
    visualEditSessionReady,
    materialState,
    activeStoryId,
    shots,
    timelineShotIds,
    setSelectedShotNo,
    chatCutTimeline,
    importStoryMaterial,
    deleteExtractedFrame,
    commitInsertedTimelineShotUndo,
    discardPersistedShot,
    insertTimelineShotAt,
    adoptVideoTake,
    reuseVideoTake,
    appendTimelineVideoClip,
    undoTimeline,
    moveVisualClip,
    updateTimelineVideoEdit,
    updateTimelineImageTransform,
    updateShotDuration,
    reorderShotInTimeline,
    attachChatCutXml,
    timelineItems,
    timelineOverlays,
    timelineVisualLayerState,
    manageTimelineVisualLayer,
    previewTimelineGroup,
    moveTimelineGroup,
    moveTimelineSelection,
    moveTimelineShot,
    addTimelineAnchorAtFrame,
    removeTimelineAnchor,
    trimTimelineItemEdge,
    rollTimelineJoin,
    detachTimelineMagnet,
    setTimelineTransition,
    timelineWritePending,
    initialStoryLoading,
  } = creationEditor;
  const [relinkProgress, setRelinkProgress] = useState<string | null>(null);
  const [attachProgress, setAttachProgress] = useState<string | null>(null);
  const [videoEditorTarget, setVideoEditorTarget] =
    useState<VideoClipEditorTarget | null>(null);
  const [videoEditorPreviewDraft, setVideoEditorPreviewDraft] =
    useState<VideoClipEditDraft | null>(null);
  const [videoClipboard, setVideoClipboard] =
    useState<VideoClipboardPayload | null>(null);
  const [savingVideoEdit, setSavingVideoEdit] = useState(false);
  const [imageEditorTarget, setImageEditorTarget] =
    useState<ImageClipEditorTarget | null>(null);
  const [savingImageEdit, setSavingImageEdit] = useState(false);
  /**
   * 播放头同步进 spine，供聊聊回答「我现在看的是哪一秒」。
   *
   * 只在**暂停时**同步，有两个原因：
   *
   * 1. 播放中 rAF 每帧都会推一次播放头。每帧写一次全局 store 会触发整棵树
   *    重渲染，rAF 那个 effect 被清理重建，时钟当场停摆——表现就是「播放键
   *    亮着但时间不走」。这是 2026-08-24 实测踩到的，不是理论担心。
   * 2. 聊天开始录音或输入时按需读取独立时钟。
   */
  const [boardSelectedRange, setBoardSelectedRange] =
    useState<StoryboardEditRange | null>(null);
  const [extractedFrameRequirements, setExtractedFrameRequirements] = useState<{
    left: {
      id: string;
      clipId: string;
      imageId: number;
      atMs: number;
      timelineFrame: number;
      visualLayer: number;
      imageUrl: string;
    };
    right: {
      id: string;
      clipId: string;
      imageId: number;
      atMs: number;
      timelineFrame: number;
      visualLayer: number;
      imageUrl: string;
    };
  } | null>(null);
  const keyboardShortcutZoneRef = useRef(false);
  const storyboardSplitRef = useRef<ImperativePanelGroupHandle | null>(null);
  const storyboardPaneRef = useRef<HTMLDivElement | null>(null);
  const timelineShots = useMemo(
    () => resolveTimelineShots(shots, timelineShotIds),
    [shots, timelineShotIds]
  );
  const timings = useMemo(
    () => buildStoryboardTimingRows(shots, timelineShotIds, timelineItems),
    [shots, timelineItems, timelineShotIds]
  );
  const timingRowsRef = useRef(timings);
  useEffect(() => {
    timingRowsRef.current = timings;
  }, [timings]);

  /**
   * 字幕轨（U3 窄命令的界面投影）。控制器挂在这一层而不是 CreationEditorContext：
   * 需要的三样东西 —— extensions、会话 epoch、refetch —— 都已经在 context value 上，
   * 而这里离故事版更近，也不让那个热点文件继续长领域逻辑。
   */
  const timelineMedia = useTimelineMediaController({
    storyId: activeStoryId,
    editorSessionEpoch: creationEditor.editorSessionEpoch,
    extensions: edition ? edition.extensions : creationEditor.materialState?.timeline.extensions,
    onChanged: creationEditor.refetch,
  });
  const localAudioInputRef = useRef<HTMLInputElement | null>(null);
  const [localAudioKind, setLocalAudioKind] = useState<{ kind: "music" | "ambience" | "sfx"; trackId?: string } | null>(null);
  const [audioCreationRequest, setAudioCreationRequest] =
    useState<TimelineAudioCreationRequest | null>(null);
  /**
   * 「从当前文字生成字幕」的候选。只在用户点 CTA 时才落库 —— 这里算出来只用于
   * 显示可不可用，页面加载与刷新不产生任何写入。
   */
  const subtitleCandidates = useMemo(() => {
    const cueTexts = new Map(
      (chatCutTimeline?.scriptCues ?? []).map(cue => [cue.code, cue.text])
    );
    const chatCutCues = chatCutTimeline
      ? chatCutPlaybackAudioTracks(chatCutTimeline)
          .flatMap(track => track.clips)
          .flatMap(clip => {
            const code = chatCutCueCode(clip.name);
            const text = code ? cueTexts.get(code) : undefined;
            return code && text
              ? [{ code, text, startMs: clip.startMs, endMs: clip.endMs }]
              : [];
          })
      : [];
    return buildSubtitleCandidates({
      chatCutCues,
      shotDialogues: timings.flatMap(row => {
        const dialogue = shots.find(
          shot => shot.stableShotId === row.stableShotId
        )?.dialogue;
        return dialogue
          ? [
              {
                stableShotId: row.stableShotId,
                dialogue,
                startMs: row.startMs,
                endMs: row.endMs,
              },
            ]
          : [];
      }),
      sourceTextRevision: creationEditor.materialState?.timeline.version ?? 0,
    });
  }, [
    chatCutTimeline,
    creationEditor.materialState?.timeline.version,
    shots,
    timings,
  ]);
  const generateSubtitlesFromCurrentText = useCallback(
    () =>
      subtitleCandidates.some(c => c.provenance.kind === "chatcut-cue")
        ? timelineMedia.initializeSubtitles([...subtitleCandidates])
        : timelineMedia.syncSubtitlesFromSource({ mode: "initialize" }),
    [subtitleCandidates, timelineMedia]
  );

  const subtitleBinding = useMemo<SubtitleTrackBinding>(
    () => ({
      versions: timelineMedia.mediaVersions,
      tracks: timelineMedia.subtitleState.tracks,
      cues: timelineMedia.cues,
      selectedCueId: timelineMedia.selectedCueId,
      onSelectCue: timelineMedia.selectCue,
      pending: timelineMedia.pending,
      error: timelineMedia.lastError,
      candidates: subtitleCandidates,
      canGenerateFromText: subtitleCandidates.length > 0 || shots.length > 0,
      onGenerateFromText: generateSubtitlesFromCurrentText,
      onEditText: timelineMedia.editSubtitleText,
      onMove: timelineMedia.moveSubtitleCue,
      onTrim: timelineMedia.trimSubtitleCue,
      onSplit: timelineMedia.splitSubtitleCue,
      onMerge: timelineMedia.mergeSubtitleCue,
      onDelete: timelineMedia.deleteSubtitleCue,
    }),
    [
      generateSubtitlesFromCurrentText,
      shots.length,
      subtitleCandidates,
      timelineMedia,
    ]
  );
  const storyboardAudioClips = useMemo(
    () => storyboardAudioClipsFromManifest(chatCutTimeline, activeStoryId),
    [activeStoryId, chatCutTimeline]
  );
  /**
   * 视觉、正式字幕、正式音频和 legacy fallback 共用一个最大尾点。
   * 音频晚于最后画面时播放头仍能走完整段，不会被视觉时长截断。
   */
  const boardTimelineTotalMs = useMemo(() => {
    const visualMs = storyboardTimingTotalMs(timings);
    const visualEndFrame = Math.max(
      0,
      ...timings.map(row => Math.round((row.endMs * 30) / 1_000))
    );
    const formalMediaMs = timelineFramesToMs(
      timelineMediaTotalFrames({
        visualEndFrame,
        subtitleState: timelineMedia.subtitleState,
        audioState: timelineMedia.audioState,
      })
    );
    const legacyAudioMs = timelineMedia.audioSlicePresent
      ? 0
      : storyboardAudioTimelineTotalMs(storyboardAudioClips);
    return Math.max(visualMs, formalMediaMs, legacyAudioMs);
  }, [
    storyboardAudioClips,
    timelineMedia.audioSlicePresent,
    timelineMedia.audioState,
    timelineMedia.subtitleState,
    timings,
  ]);
  /**
   * 播放时钟提到这一层。以前它长在底部时间线里，故事版的播放键只能隔着
   * playbackRequest 这层 id 握手去「请求」它——2026-08-24 实测这条链路是断的：
   * 按下播放后状态确实变成 playing，播放头却一帧不动。
   *
   * 时钟放在父层还有一个理由：底部时间线是要删的，播放不该跟着一起没。
   */
  /**
   * 播放头跨进新镜头时同步选中它。
   *
   * 播放时镜头详情要跟着走，否则播到第五镜、右边还停在第一镜。
   * 反方向不成立：编辑文本导致的镜头选择不能移动播放头；只有时间轨上的
   * 明确 seek 手势才能改变播放位置。
   */
  const selectShotFromPlayhead = useCallback(
    (playheadMs: number) => {
      if (timingRowsRef.current.length === 0) return;
      const lastTiming = timingRowsRef.current.at(-1);
      const lookupMs = Math.min(
        playheadMs,
        Math.max(0, (lastTiming?.endMs ?? playheadMs) - 1)
      );
      const nextShotNo = findShotAtTime(timingRowsRef.current, lookupMs);
      if (nextShotNo == null) return;
      setSelectedShotNo(nextShotNo);
    },
    [setSelectedShotNo]
  );
  const subtitleRenderPlan = useMemo(
    () => buildSubtitleRenderPlan(timelineMedia.subtitleState),
    [timelineMedia.subtitleState]
  );
  const videoBoundaries = useMemo(
    () => previewVideoBoundaries(timelineItems, timelineOverlays),
    [timelineItems, timelineOverlays]
  );
  const editorBoundaries = useMemo(() => {
    const times = new Set(videoBoundaries);
    // Visual placements use the nearest frame. Millisecond video cuts also
    // keep their exact boundary for source trims and standby handoff.
    const addFrame = (frame: number) => times.add(Math.max(0, (frame - 0.5) * 1000 / STORY_TIMELINE_FPS));
    for (const row of buildTimelineLayout(timelineItems)) {
      for (const span of timelineRowVisualSpans(row)) { addFrame(span.startFrame); addFrame(span.endFrame); }
      for (const clip of row.item.imageClips ?? []) {
        const start = timelineImageClipStartFrame(clip, row.startFrame);
        addFrame(start);
        addFrame(start + clip.durationFrames);
      }
    }
    for (const overlay of timelineOverlays) {
      addFrame(overlay.startFrame);
      addFrame(overlay.mediaEndFrame);
      addFrame(overlay.endFrame);
    }
    return [...times];
  }, [timelineItems, timelineOverlays, videoBoundaries]);
  const playbackClock = useTimelinePlaybackClock({
    totalMs: boardTimelineTotalMs,
    onPlayheadCommit: selectShotFromPlayhead,
    boundaries: editorBoundaries,
    // Native video and formal subtitles already follow their own position
    // subscription. Images, intentional gaps and legacy captions need the
    // editor's new placement in the very same frame.
    canPresentBeforeEditor: ms => timelineMedia.subtitleSlicePresent && Boolean(
      resolveTimelineVideoSource(shots, timelineShotIds, ms, timelineOverlays, timelineVisualLayerState.hidden)
    ),
  });
  useEffect(() => {
    if (suspended) playbackClock.setPlaying(false);
  }, [suspended, playbackClock.setPlaying]);
  const browserVisualAudioSources = useMemo(
    () =>
      buildBrowserVisualAudioSources({
        shots,
        timings,
        overlays: timelineOverlays,
      }),
    [shots, timelineOverlays, timings]
  );
  const audioMixPlan = useMemo(
    () =>
      buildAudioMixPlan({
        audioState: timelineMedia.audioState,
        visualSources: browserVisualAudioSources,
      }),
    [browserVisualAudioSources, timelineMedia.audioState]
  );
  const formalAudioEnabled = timelineMedia.audioSlicePresent;
  const legacyAudioMix = useMemo(
    () =>
      formalAudioEnabled && mediaStoryId != null
        ? null
        : buildLegacyAudioMixPlan(chatCutTimeline, mediaStoryId),
    [chatCutTimeline, formalAudioEnabled, mediaStoryId]
  );
  const visualAudioUrlById = useMemo(
    () =>
      new Map(
        browserVisualAudioSources.map(source => [source.id, source.sourceUrl])
      ),
    [browserVisualAudioSources]
  );
  const resolveTimelineAudioSourceUrl = useCallback(
    (planned: AudioMixPlanInput) => {
      if (planned.source.kind === "visual-source") {
        return visualAudioUrlById.get(planned.source.visualSourceId) ?? null;
      }
      const assetId = planned.source.assetId;
      if (legacyAudioMix) return legacyAudioMix.sourceUrls.get(assetId) ?? null;
      return edition?.legacyAudioSources?.find(s => s.assetId === assetId)?.url ??
        (mediaStoryId == null ? null : `/api/story-audio-asset/${mediaStoryId}/${assetId}`);
    },
    [edition, legacyAudioMix, mediaStoryId, visualAudioUrlById]
  );
  const reportTimelineAudioInputError = useCallback(
    (planned: AudioMixPlanInput) => {
      toast.error(
        planned.kind === "visual-source"
          ? "当前视频原声无法读取，其他声音会继续播放"
          : "一段时间线声音无法读取，请重新导入或删除引用"
      );
    },
    []
  );
  const setSpinePlayheadMs = useStorySpine(state => state.setPlayheadMs);
  useEffect(() => {
    if (edition || playbackClock.isPlaying) return;
    setSpinePlayheadMs(Math.max(0, Math.round(playbackClock.playheadMs)));
  }, [edition, setSpinePlayheadMs, playbackClock.isPlaying, playbackClock.playheadMs]);
  useChatChipSeek(!suspended, {
    edition: Boolean(edition),
    timelineItems,
    shots,
    timings,
    fps: STORY_TIMELINE_FPS,
    totalMs: boardTimelineTotalMs,
    shotIdOf: chipShotId,
  }, playbackClock);
  const received = trpc.storyMailbox.collaborationPreferences.useQuery(
    { storyId: activeStoryId ?? 0 },
    { enabled: Boolean(activeStoryId && !edition && !shots.length && !materialState?.unassignedVideoTakes?.length), retry: false }
  );
  const films = materialState?.unassignedVideoTakes?.length ? [] :
    received.data?.flatMap(row => row.receivedFilms ?? []) ?? [];
  const pausedTimelineVersion = creationEditor.materialState?.timeline.version;
  const adoptPeerClip = useAdoptPeerClip();
  useEffect(() => {
    if (suspended || !activeStoryId || pausedTimelineVersion == null || !boardTimelineTotalMs) return;
    return registerFeedbackEditor(activeStoryId, {
      read: () => ({
        storyId: activeStoryId, version: pausedTimelineVersion, totalMs: boardTimelineTotalMs,
        positionMs: Math.round(playbackClock.position.getPlaybackTimeMs()), playing: playbackClock.isPlaying,
        range: activeSelection?.storyId === activeStoryId && activeSelection.sourceType === "timeline-range" ? boardSelectedRange : null,
        rows: timings, hidden: timelineVisualLayerState.hidden, cues: timelineMedia.cues, selectedCueId: timelineMedia.selectedCueId,
      }),
      focus: (span, tracks) => {
        playbackClock.setPlaying(false);
        playbackClock.seek(span.startMs);
        setBoardSelectedRange(span.endMs > span.startMs ? span : null);
        const audio = tracks.filter(track => track !== "visual");
        const frame = timelineOffsetMsToFrames(span.startMs);
        const endFrame = Math.max(frame + 1, timelineOffsetMsToFrames(span.endMs));
        const clips = timelineMedia.audioState.tracks
          .filter(({ kind }) => audio.some(track => track === kind || (track === "narration" && kind === "dialogue")))
          .flatMap(track => track.clips.filter(clip => clip.timelineStartFrame < endFrame && audioClipEndFrame(clip) > frame));
        timelineMedia.selectAudioClip(clips.length === 1 ? clips[0].id : null);
        if (!tracks.length) return "";
        if (audio.length && clips.length === 0) return "此处没有匹配的独立声音片段，可以继续说要定位到哪一秒。";
        if (clips.length === 1) return "对应的声音片段已选中，可在剪辑线上试听或调整。";
        if (audio.length) return "此处有多个声音片段，可以在对应轨道上试听。";
        return "可以从这里播放，检查画面节奏。";
      },
    });
  }, [activeStoryId, suspended, pausedTimelineVersion, boardTimelineTotalMs, playbackClock.position,
    playbackClock.seek, playbackClock.setPlaying, playbackClock.isPlaying, activeSelection, boardSelectedRange, timings, timelineVisualLayerState.hidden,
    timelineMedia.cues, timelineMedia.selectedCueId, timelineMedia.audioState, timelineMedia.selectAudioClip]);
  usePausedPreviewFrameReport({
    edition,
    liveStoryId: liveEditor.activeStoryId,
    liveMaterialState: liveEditor.materialState,
    activeStoryId,
    pausedTimelineVersion,
    playheadMs: playbackClock.playheadMs,
    isPlaying: playbackClock.isPlaying,
    blocked: Boolean(videoEditorTarget || imageEditorTarget || timelineWritePending),
    hiddenVisualLayers: timelineVisualLayerState.hidden,
    width: chatCutTimeline?.width ?? 1024,
    height: chatCutTimeline?.height ?? 1024,
  });
  /**
   * 转场专用的接缝清单：首尾相接的两个镜头，不依赖吸附滚动那份 magneticJoins。
   * 右键命中接缝时据此给出转场选项。
   */
  const transitionSeams = useMemo(() => {
    const rows = buildTimelineLayout(timelineItems);
    const byId = new Map(rows.map(row => [row.item.stableShotId, row] as const));
    return timelineTransitionSeams(rows, timelineVisualLayerState.hidden).map(join => {
      const right = byId.get(join.rightStableShotId);
      const tooShort = Math.min(join.leftVisibleFrames, join.rightVisibleFrames) < MIN_TRANSITION_FRAMES;
      return {
        ...join,
        kind: right?.item.joinTransition?.kind,
        disabledReason: tooShort ? "镜头太短，放不下转场" : null,
      };
    });
  }, [timelineItems, timelineVisualLayerState.hidden]);
  /** 时间尺上要画的位置锚点，按绝对帧排好。 */
  const timelineAnchors = useMemo(
    () =>
      timelineItems.flatMap(item =>
        (item.anchors ?? []).map(anchor => ({
          id: anchor.id,
          stableShotId: item.stableShotId,
          timelineFrame: anchor.timelineFrame,
        }))
      ),
    [timelineItems]
  );
  const timingByShotNo = useMemo(
    () => new Map(timings.map(timing => [timing.shotNo, timing])),
    [timings]
  );
  const defaultShotNo = timelineShots[0]?.shotNo ?? shots[0]?.shotNo ?? null;
  const previewPlayheadMs = playbackClock.playheadMs;

  const activeTimelineVisualFrame = useMemo(
    () =>
      resolveTimelineVisualFrame({
        items: timelineItems,
        overlays: timelineOverlays,
        hiddenVisualLayers: timelineVisualLayerState.hidden,
        frame: timelineOffsetMsToFrames(previewPlayheadMs),
      }),
    [
      previewPlayheadMs,
      timelineItems,
      timelineOverlays,
      timelineVisualLayerState.hidden,
    ]
  );
  const resolveActiveVideoSource = useCallback(
    (playheadMs: number) =>
      resolveTimelineVideoSource(
        shots,
        timelineShotIds,
        playheadMs,
        timelineOverlays,
        timelineVisualLayerState.hidden,
        { ignoreImageClips: true }
      ),
    [shots, timelineOverlays, timelineShotIds, timelineVisualLayerState.hidden]
  );
  const activeTimelineVideoSource = useMemo(
    () => resolveActiveVideoSource(previewPlayheadMs),
    [resolveActiveVideoSource, previewPlayheadMs]
  );
  const nextBoundaryIndex = videoBoundaries.findIndex(time => time > previewPlayheadMs);
  const activeVideoKey = activeTimelineVideoSource ? previewVideoKey(activeTimelineVideoSource) : null;
  const previewTransitions = useMemo(
    () => resolveTimelineTransitions(timelineItems, timelineVisualLayerState.hidden),
    [timelineItems, timelineVisualLayerState.hidden]
  );
  const upcomingVideo = useMemo(
    () => nextPreviewVideo(videoBoundaries, nextBoundaryIndex, activeVideoKey, resolveActiveVideoSource),
    [videoBoundaries, nextBoundaryIndex, activeVideoKey, resolveActiveVideoSource]
  );
  const previewStableShotId =
    activeTimelineVisualFrame.kind === "shot"
      ? activeTimelineVisualFrame.row.item.stableShotId
      : activeTimelineVisualFrame.kind === "image"
        ? (activeTimelineVideoSource?.stableShotId ??
          activeTimelineVisualFrame.placement.stableShotId)
        : activeTimelineVisualFrame.kind === "overlay"
          ? activeTimelineVisualFrame.overlay.sourceStableShotId
          : null;
  useEffect(() => {
    if (activeStoryId && !suspended) onPreviewShotChange?.(activeStoryId, previewStableShotId ?? null);
  }, [activeStoryId, previewStableShotId, suspended, playbackClock.isPlaying, onPreviewShotChange]);
  const previewShot =
    previewStableShotId == null
      ? null
      : (shots.find(
          shot => creationTimelineShotId(shot) === previewStableShotId
        ) ?? null);
  const previewShotTiming = previewShot
    ? timingByShotNo.get(previewShot.shotNo)
    : null;
  const previewTimelineIndex = previewShot
    ? timelineShots.findIndex(
        shot =>
          creationTimelineShotId(shot) === creationTimelineShotId(previewShot)
      )
    : -1;
  const primarySourceClips =
    chatCutTimeline?.videoTracks.find(
      track => track.index === chatCutTimeline.primaryVideoTrackIndex
    )?.clips ?? [];
  const previewSourceClipId = chatCutClipIdFromShot(previewShot);
  const previewSourceClip =
    previewShot?.shotType === "转场镜头"
      ? null
      : previewSourceClipId
        ? (primarySourceClips.find(clip => clip.id === previewSourceClipId) ??
          null)
        : previewTimelineIndex >= 0
          ? (primarySourceClips[previewTimelineIndex] ?? null)
          : null;
  const activeTimelineImageSource = useMemo(
    () =>
      activeTimelineVisualFrame.kind === "image"
        ? {
            opacityAtFrame: (frame: number) => {
              const { clip, startFrame } = activeTimelineVisualFrame.placement;
              const c = clip.composition;
              if (!c) return 1;
              const local = frame - startFrame;
              return c.opacity * Math.min(1, c.fadeInFrames ? local / c.fadeInFrames : 1,
                c.fadeOutFrames ? (clip.durationFrames - local) / c.fadeOutFrames : 1);
            },
            imageUrl: activeTimelineVisualFrame.placement.clip.imageUrl,
            transform: activeTimelineVisualFrame.placement.clip.transform,
            imageId: activeTimelineVisualFrame.placement.clip.imageId,
            clipId: activeTimelineVisualFrame.placement.clip.id,
            stableShotId: activeTimelineVisualFrame.placement.stableShotId,
          }
        : null,
    [activeTimelineVisualFrame]
  );
  useEffect(() => {
    const current = edition ? editionShotNo : liveEditor.selectedShotNo;
    if (current == null && defaultShotNo != null) setSelectedShotNo(defaultShotNo);
  }, [activeStoryId, defaultShotNo, edition, editionShotNo, liveEditor, setSelectedShotNo]);
  useBookCutSeek({
    enabled: !suspended && presentation === "editing" && !videoEditorHandoffTarget,
    loadingBookPictures, shots, timings, seek: playbackClock.seek, setSelectedShotNo,
  });

  const selectShot = useCallback(
    (shotNo: number) => {
      setSelectedShotNo(shotNo);
      const shot = shots.find(item => item.shotNo === shotNo);
      if (!shot) return;
      if (activeStoryId) setActiveSelection(shotConversationSelection(activeStoryId, shot));
      const identity = shot.stableShotId ?? shot.shotIdentity;
      if (activeStoryId && identity) {
        focusShotChat(activeStoryId, identity);
        syncWarehouseShot(activeStoryId, identity, shot.shotNo);
      }
      const timing =
        (identity
          ? timings.find(row => row.stableShotId === identity)
          : undefined) ?? timingByShotNo.get(shotNo);
      if (
        timing &&
        (playbackClock.playheadMs < timing.startMs ||
          playbackClock.playheadMs >= timing.endMs)
      ) {
        playbackClock.setPlaying(false);
        playbackClock.seek(timing.startMs);
      }
    },
    [
      activeStoryId,
      playbackClock,
      setActiveSelection,
      setSelectedShotNo,
      shots,
      timingByShotNo,
      timings,
    ]
  );

  const {
    editingStorySessionKey,
    isEditingStorySessionCurrent,
    hasVisualClipboard,
    splitAtPlayhead,
    extractFrameAtTimelineFrame,
    extractFrameAtPlayhead,
    pasteVisualObject,
    isVisualObjectCommandAvailable,
    executeVisualObjectCommand,
    deleteSelectedVisualObjects,
  } = useVisualObjectEditingSession({
    editor: creationEditor,
    timings,
    selectShot,
    setActiveSelection,
    seekTimeline: playbackClock.seek,
    resolveVideoSource: resolveActiveVideoSource,
  });
  const fillGapWithShot = useFillTimelineGapShot({ storyId: activeStoryId, shots, subtitleTracks: creationEditor.materialState?.timeline.extensions?.subtitleTracks, commitInsertedTimelineShotUndo, setSelectedShotNo, onSeek: playbackClock.seek, isEditingStorySessionCurrent });

  useEffect(() => {
    setAudioCreationRequest(null);
  }, [editingStorySessionKey]);
  useEffect(() => {
    if (!musicRequest || musicRequest.storyId !== activeStoryId) return;
    setAudioCreationRequest({ kind: "music", targetFrame: 0, initialScope: "story", initialIntent: musicRequest.instruction });
    onMusicRequestHandled?.();
  }, [musicRequest, activeStoryId, onMusicRequestHandled]);

  const copyVideo = useCallback((target: VideoClipEditorTarget) => {
    const payload = videoClipboardPayloadFromTarget(target);
    setVideoClipboard(payload);
    toast.success(`已复制 ${target.label}`);
  }, []);

  const pasteVideo = useCallback(
    async (input: {
      stableShotId: string;
      shotNo: number;
      mode?: "replace" | "append";
      targetOffsetMs?: number;
    }) => {
      if (!videoClipboard) throw new Error("请先复制一个视频");
      if (input.mode === "append") {
        await appendTimelineVideoClip({
          sourceTakeId: videoClipboard.sourceTakeId,
          targetStableShotId: input.stableShotId,
          sourceStartSec: videoClipboard.sourceStartSec,
          sourceEndSec: videoClipboard.sourceEndSec,
          effects: videoClipboard.effects,
          transform: videoClipboard.transform,
          targetOffsetMs: input.targetOffsetMs,
        });
        const targetShot = shots.find(
          shot =>
            (shot.stableShotId ?? shot.shotIdentity) === input.stableShotId
        );
        selectShot(input.shotNo);
        toast.success(
          `已将 ${videoClipboard.label} 作为新片段加入 ${targetShot ? shotLabel(targetShot) : `镜头 ${input.shotNo}`}`
        );
        return;
      }
      const plannedDurationSec =
        videoClipboardPlannedDurationSec(videoClipboard);
      const reused = await reuseVideoTake({
        sourceTakeId: videoClipboard.sourceTakeId,
        targetStableShotId: input.stableShotId,
        plannedDurationSec,
      });
      const targetShot = shots.find(
        shot => (shot.stableShotId ?? shot.shotIdentity) === input.stableShotId
      );
      if (targetShot?.timelineItem) {
        await updateTimelineVideoEdit({
          stableShotId: input.stableShotId,
          takeId: reused.takeId,
          sourceStartSec: videoClipboard.sourceStartSec,
          sourceEndSec: videoClipboard.sourceEndSec,
          effects: videoClipboard.effects,
          transform: videoClipboard.transform,
        });
      }
      selectShot(input.shotNo);
      toast.success(
        `已将 ${videoClipboard.label} 粘贴到 ${targetShot ? shotLabel(targetShot) : `镜头 ${input.shotNo}`}`
      );
    },
    [
      appendTimelineVideoClip,
      reuseVideoTake,
      selectShot,
      shots,
      updateTimelineVideoEdit,
      videoClipboard,
    ]
  );

  useEffect(() => {
    if (edition) return;
    const handleUndoShortcut = (event: KeyboardEvent) => {
      if (suspended) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        !shouldHandleCreationEditorUndoShortcut({
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          altKey: event.altKey,
          shiftKey: event.shiftKey,
          defaultPrevented: event.defaultPrevented,
          repeat: event.repeat,
          targetIsEditable: Boolean(
            target?.closest(
              'input, textarea, select, [contenteditable="true"], [role="textbox"]'
            )
          ),
        })
      ) {
        return;
      }
      event.preventDefault();
      void undoTimeline()
        .then(undone => {
          if (undone) toast.success("已撤销上一步剪辑");
          else toast.info("当前没有可撤销的剪辑");
        })
        .catch(error => {
          toast.error(error instanceof Error ? error.message : "撤销失败");
        });
    };
    window.addEventListener("keydown", handleUndoShortcut, true);
    return () =>
      window.removeEventListener("keydown", handleUndoShortcut, true);
  }, [edition, undoTimeline, suspended]);

  const openVideoEditor = useCallback(
    (target: VideoClipEditorTarget) => {
      setSelectedShotNo(target.shotNo);
      playbackClock.setPlaying(false);
      setImageEditorTarget(null);
      setVideoEditorTarget(target);
      setVideoEditorPreviewDraft(
        normalizeVideoClipEditDraft(
          {
            sourceStartSec: target.sourceStartSec,
            sourceEndSec: target.sourceEndSec,
            effects: { ...target.effects },
            transform: { ...target.transform },
          },
          target.mediaDurationSec
        )
      );
      setActiveSelection({
        sourceType: target.clipId ? "timeline-range" : "animatic-video",
        sourceId: target.clipId ?? String(target.takeId),
        selectedText: `${target.label} · ${target.sourceStartSec.toFixed(2)}–${target.sourceEndSec.toFixed(2)} 秒`,
        fullText: `${target.label}，Take ${target.takeId}，素材范围 ${target.sourceStartSec.toFixed(2)} 到 ${target.sourceEndSec.toFixed(2)} 秒`,
        storyId: activeStoryId,
        stableShotId: target.stableShotId,
        shotNo: target.shotNo,
        cueCode: target.cueCode ?? null,
        videoTakeId: target.takeId,
        rangeId: target.rangeId,
        selection: {
          kind: "time",
          startSec: target.sourceStartSec,
          endSec: target.sourceEndSec,
        },
        objectVersion: target.clipId
          ? `timeline-clip:${target.clipId}`
          : `video-take:${target.takeId}`,
        materialStatus: target.clipId
          ? "timeline-range"
          : target.isTimelineSelected
            ? "current-video"
            : "unadopted-video",
      });
    },
    [activeStoryId, setActiveSelection, setSelectedShotNo]
  );

  useEffect(() => {
    if (edition || !videoEditorHandoffTarget) return;
    openVideoEditor(videoEditorHandoffTarget);
    onVideoEditorHandoffHandled?.();
  }, [edition, onVideoEditorHandoffHandled, openVideoEditor, videoEditorHandoffTarget]);

  const selectImageForChat = useCallback(
    (
      target: ImageClipEditorTarget,
      options: { preservePlayhead?: boolean } = {}
    ) => {
      if (!options.preservePlayhead) setSelectedShotNo(target.shotNo);
      playbackClock.setPlaying(false);
      // Selecting an image on the timeline should surface it in the chat composer
      // (same chip as clicking a candidate image in the conversation).
      window.dispatchEvent(
        new CustomEvent("dt:chat-insert-image", {
          detail: { storyId: activeStoryId ?? edition?.storyId ?? null, imageId: target.imageId, label: target.label, clipId: target.clipId },
        })
      );
      const extractedTimelineFrame = Boolean(target.clipId);
      setActiveSelection({
        sourceType: "storyboard-image",
        sourceId: extractedTimelineFrame
          ? `timeline-frame:${target.clipId}`
          : String(target.imageId),
        selectedText: extractedTimelineFrame
          ? `${target.label} · 当前抽帧`
          : target.label,
        fullText: extractedTimelineFrame
          ? `${target.label}，这是从当前视频位置抽取的图片；在聊天框描述对这一帧的修改`
          : `${target.label}，在聊天框描述这张图片要如何修改`,
        storyId: activeStoryId,
        stableShotId: target.stableShotId,
        shotNo: target.shotNo,
        cueCode: target.cueCode ?? null,
        imageId: target.imageId,
        objectVersion: extractedTimelineFrame
          ? `timeline-clip:${target.clipId}`
          : `image:${target.imageId}`,
        materialStatus: "current-image",
      });
      if (activeStoryId && target.stableShotId) focusShotChat(activeStoryId, target.stableShotId);
    },
    [activeStoryId, setActiveSelection, setSelectedShotNo]
  );

  const openImageEditor = useCallback(
    (
      target: ImageClipEditorTarget,
      options: { preservePlayhead?: boolean } = {}
    ) => {
      setVideoEditorTarget(null);
      setVideoEditorPreviewDraft(null);
      setImageEditorTarget(target);
      selectImageForChat(target, options);
    },
    [selectImageForChat]
  );

  const selectTimelineImageClipForChat = useCallback(
    (input: { clipId: string; ownerStableShotId: string }) => {
      const owner = shots.find(
        shot => creationTimelineShotId(shot) === input.ownerStableShotId
      );
      const clip = owner?.timelineItem?.imageClips?.find(
        item => item.id === input.clipId
      );
      if (!owner || !clip) return;
      selectImageForChat(
        imageClipEditorTargetForTimelineImage({
          shot: owner,
          stableShotId: input.ownerStableShotId,
          imageId: clip.imageId,
          imageUrl: clip.imageUrl,
          label: `${shotLabel(owner)} · 时间线图片`,
          clipTransform: clip.transform,
          clipId: clip.id,
        }),
        { preservePlayhead: true }
      );
    },
    [shots, selectImageForChat]
  );

  const buildCurrentFrameEditorTarget = useCallback(
    (
      result: ExtractedTimelineFrameResult,
      position: { timelineFrame: number; playheadMs: number }
    ): ImageClipEditorTarget => {
      const targetOwnerShot = shots.find(
        shot => creationTimelineShotId(shot) === result.stableShotId
      );
      if (!targetOwnerShot) {
        throw new Error("当前帧已抽取，但找不到它在时间线中的位置");
      }
      return imageClipEditorTargetForTimelineImage({
        shot: targetOwnerShot,
        stableShotId: result.stableShotId,
        imageId: result.imageId,
        imageUrl: result.imageUrl,
        label: `${shotLabel(targetOwnerShot)} · 当前帧 ${formatStoryboardTimestamp(position.playheadMs)}`,
        clipTransform: result.transform,
        clipId: result.clipId,
      });
    },
    [shots]
  );

  const extractCurrentTimelineFrame = useCallback(
    (input: { timelineFrame: number; operationLayer: number }) =>
      extractFrameAtTimelineFrame(input.timelineFrame, input.operationLayer),
    [extractFrameAtTimelineFrame]
  );

  const { state: currentFrameEditingState, start: startCurrentFrameEditing } =
    useCurrentFrameEditingSession({
      sessionKey: editingStorySessionKey,
      playheadMs: previewPlayheadMs,
      timelinePlaying: playbackClock.isPlaying,
      pauseAtCurrentFrame: playbackClock.pauseAtCurrentFrame,
      resolveVideoSource: resolveActiveVideoSource,
      extractFrame: extractCurrentTimelineFrame,
      isStorySessionCurrent: isEditingStorySessionCurrent,
      buildTarget: buildCurrentFrameEditorTarget,
      seekTimeline: playbackClock.seek,
      openImageEditor,
    });

  const currentFrameSessionTarget =
    currentFrameEditingState.phase === "ready" &&
    !playbackClock.isPlaying &&
    timelineOffsetMsToFrames(previewPlayheadMs) ===
      currentFrameEditingState.position.timelineFrame
      ? currentFrameEditingState.target
      : null;
  const previewTimelineImageSource = currentFrameSessionTarget?.clipId
    ? {
        imageUrl: currentFrameSessionTarget.imageUrl,
        transform: currentFrameSessionTarget.transform,
        imageId: currentFrameSessionTarget.imageId,
        clipId: currentFrameSessionTarget.clipId,
        stableShotId: currentFrameSessionTarget.stableShotId,
      }
    : activeTimelineImageSource;

  const previewImageEditTarget = useMemo(() => {
    if (!previewShot?.imageId) return null;
    const imageUrl = shotImageUrl(previewShot);
    const stableShotId =
      previewShot.stableShotId ?? previewShot.shotIdentity ?? null;
    if (!imageUrl || !stableShotId) return null;
    return imageClipEditorTargetForShot({
      shot: previewShot,
      stableShotId,
      imageId: previewShot.imageId,
      imageUrl,
      label: `${shotLabel(previewShot)} · 图片 #${previewShot.imageId}`,
    });
  }, [previewShot]);

  const previewObjectMaskTarget = useMemo(() => {
    if (previewTimelineImageSource) {
      const ownerShot = shots.find(
        shot =>
          creationTimelineShotId(shot) ===
          previewTimelineImageSource.stableShotId
      );
      if (!ownerShot) return null;
      return imageClipEditorTargetForTimelineImage({
        shot: ownerShot,
        stableShotId: previewTimelineImageSource.stableShotId,
        imageId: previewTimelineImageSource.imageId,
        imageUrl: previewTimelineImageSource.imageUrl,
        label: `${shotLabel(ownerShot)} · 时间线图片`,
        clipTransform: previewTimelineImageSource.transform,
        clipId: previewTimelineImageSource.clipId,
      });
    }
    return activeTimelineVideoSource ? null : previewImageEditTarget;
  }, [
    activeTimelineVideoSource,
    previewImageEditTarget,
    previewTimelineImageSource,
    shots,
  ]);

  const previewHasVideo = Boolean(activeTimelineVideoSource);
  const previewWholeImageEditTarget = previewObjectMaskTarget
    ? previewObjectMaskTarget
    : previewHasVideo
      ? null
      : previewImageEditTarget;

  const editCurrentVideoFrame = useCallback(async () => {
    try {
      const target = await startCurrentFrameEditing();
      if (!target) return;
      toast.success("当前帧已抽取并打开图片编辑器");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "当前帧编辑失败");
    }
  }, [startCurrentFrameEditing]);

  const extractingCurrentVideoFrame =
    currentFrameEditingState.phase === "extracting";

  const applyImageEdit = useCallback(
    async (draft: ImageClipEditDraft) => {
      const target = imageEditorTarget;
      if (!target) return;
      setSavingImageEdit(true);
      try {
        await updateTimelineImageTransform({
          stableShotId: target.stableShotId,
          imageId: target.imageId,
          transform: draft.transform,
          textOverlay: draft.textOverlay,
        });
        const nextTarget = {
          ...target,
          transform: draft.transform,
          textOverlay: draft.textOverlay,
        };
        setImageEditorTarget(nextTarget);
        toast.success(
          draft.textOverlay
            ? `${target.label} 字幕与构图已保存`
            : `${target.label} 构图已保存`
        );
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "图片编辑保存失败"
        );
        throw error;
      } finally {
        setSavingImageEdit(false);
      }
    },
    [imageEditorTarget, updateTimelineImageTransform]
  );

  const applyVideoEdit = useCallback(
    async (draft: VideoClipEditDraft) => {
      const target = videoEditorTarget;
      if (!target) return;
      setSavingVideoEdit(true);
      try {
        const plannedDurationSec = editedTimelineDurationMs(draft) / 1_000;
        if (!target.clipId && !target.isTimelineSelected) {
          await adoptVideoTake({
            stableShotId: target.stableShotId,
            takeId: target.takeId,
            plannedDurationSec,
          });
        }
        await updateTimelineVideoEdit({
          stableShotId: target.stableShotId,
          takeId: target.takeId,
          clipId: target.clipId,
          sourceStartSec: draft.sourceStartSec,
          sourceEndSec: draft.sourceEndSec,
          effects: draft.effects,
          transform: draft.transform,
        });
        const nextTarget = {
          ...target,
          ...draft,
          isTimelineSelected: true,
        };
        setVideoEditorTarget(nextTarget);
        openVideoEditor(nextTarget);
        toast.success(`${target.label} 已更新到时间线`);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "视频编辑保存失败"
        );
      } finally {
        setSavingVideoEdit(false);
      }
    },
    [
      adoptVideoTake,
      openVideoEditor,
      updateTimelineVideoEdit,
      videoEditorTarget,
    ]
  );

  const closeVideoEditor = useCallback(() => {
    setVideoEditorTarget(null);
    setVideoEditorPreviewDraft(null);
  }, []);

  // Follow each explicit chat selection once. Playback may subsequently move
  // the selected shot without the old chat target pulling it back every frame.
  const followChatSelection = useMemo(createStoryboardSelectionFollow, []);
  useEffect(() => {
    const shotNo = followChatSelection(activeSelection, activeStoryId, shots);
    if (shotNo != null) setSelectedShotNo(shotNo);
  }, [
    activeSelection,
    activeStoryId,
    followChatSelection,
    setSelectedShotNo,
    shots,
  ]);

  const placeExternalVisual = useCallback(
    async (
      dataTransfer: DataTransfer,
      timelineFrame: number,
      visualLayer: number
    ): Promise<{ shotNo: number }> => {
      const imagePayload = readStoryImageDragPayload(dataTransfer);
      const videoPayload = readVideoTakeDragPayload(dataTransfer);
      const file = Array.from(dataTransfer.files).find(isVisualFile) ?? null;
      if (!imagePayload && !videoPayload && !file) {
        throw new Error("请拖入图片、视频或素材库里的画面");
      }
      const inserted = await insertTimelineShotAt({
        timelineFrame,
        visualLayer,
        referencedImageId: imagePayload?.imageId,
      });
      try {
        if (imagePayload) {
          // The insertion persisted a non-owning reference. Reassigning the
          // generated image row here would steal it from its source shot.
        } else if (videoPayload) {
          const take = shots
            .flatMap(shot => shot.videoTakes ?? [])
            .find(candidate => candidate.id === videoPayload.takeId) ??
            materialState?.unassignedVideoTakes?.find(candidate => candidate.id === videoPayload.takeId) ??
            materialState?.reusableVideoTakes?.find(candidate => candidate.id === videoPayload.takeId);
          await reuseVideoTake({
            sourceTakeId: videoPayload.takeId,
            targetStableShotId: inserted.stableShotId,
            plannedDurationSec: Math.max(1 / 30, take?.durationSec ?? 3),
          });
        } else if (file) {
          const imported = await importStoryMaterial({
            fileName: file.name,
            mimeType: mediaMime(file),
            fileBase64: await readStoryboardMediaBase64(file),
            targetStableShotId: inserted.stableShotId,
            note: `拖入时间线 · 第 ${visualLayer + 1} 层 · ${timelineFrame} 帧`,
          });
          if (imported.kind === "video") {
            await adoptVideoTake({
              stableShotId: inserted.stableShotId,
              takeId: imported.takeId,
              plannedDurationSec: imported.plannedDurationSec,
            });
          }
        }
        commitInsertedTimelineShotUndo(inserted.stableShotId);
        return { shotNo: inserted.shotNo };
      } catch (error) {
        // 导入失败不能在故事里遗留一个看不见、没有素材的空镜头。
        try {
          await discardPersistedShot(inserted.stableShotId);
        } catch (cleanupError) {
          const reason =
            error instanceof Error ? error.message : "素材落位失败";
          const cleanupReason =
            cleanupError instanceof Error ? cleanupError.message : "清理失败";
          throw new Error(`${reason}；未完成镜头清理失败：${cleanupReason}`);
        }
        throw error;
      }
    },
    [
      adoptVideoTake,
      commitInsertedTimelineShotUndo,
      discardPersistedShot,
      importStoryMaterial,
      insertTimelineShotAt,
      materialState,
      reuseVideoTake,
      shots,
    ]
  );

  const relinkFiles = async (files: File[]) => {
    const visualFiles = files.filter(isVisualFile);
    if (visualFiles.length === 0) {
      toast.error("请选择图片或视频文件");
      return;
    }
    const filesByName = new Map(
      visualFiles.map(file => [chatCutBaseName(file.name), file])
    );
    const matches = shots.flatMap((shot, index) => {
      const mappedClipId = chatCutClipIdFromShot(shot);
      const sourceClip = mappedClipId
        ? primarySourceClips.find(clip => clip.id === mappedClipId)
        : primarySourceClips[index];
      const sourceName = sourceClip?.name || chatCutSourceNameFromShot(shot);
      const file = filesByName.get(chatCutBaseName(sourceName));
      const stableShotId = shot.stableShotId ?? shot.shotIdentity;
      return file && stableShotId
        ? [{ shot, stableShotId, file, sourceName }]
        : [];
    });
    if (matches.length === 0) {
      toast.error("所选文件名与当前故事镜头没有匹配项");
      return;
    }

    const encodedFiles = new Map<File, string>();
    let imported = 0;
    setRelinkProgress(`正在关联 0 / ${matches.length}`);
    try {
      for (const match of matches) {
        let encoded = encodedFiles.get(match.file);
        if (!encoded) {
          encoded = await readStoryboardMediaBase64(match.file);
          encodedFiles.set(match.file, encoded);
        }
        const result = await importStoryMaterial({
          fileName: match.file.name,
          mimeType: mediaMime(match.file),
          fileBase64: encoded,
          targetStableShotId: match.stableShotId,
          note: `ChatCut XML 自动关联：${match.sourceName}`,
        });
        if (result.kind === "video") {
          await adoptVideoTake({
            stableShotId: result.stableShotId,
            takeId: result.takeId,
            plannedDurationSec: result.plannedDurationSec,
          });
        }
        imported += 1;
        setRelinkProgress(`正在关联 ${imported} / ${matches.length}`);
      }
      toast.success(`已关联 ${imported} 个镜头素材`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "素材关联失败");
    } finally {
      setRelinkProgress(null);
    }
  };

  const attachXml = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".xml")) {
      toast.error("请选择 ChatCut 导出的 XML 文件");
      return;
    }
    if (file.size > 2_000_000) {
      toast.error("XML 文件过大，请控制在 2MB 以内");
      return;
    }
    setAttachProgress("正在同步时间线与音频轨");
    try {
      const summary = await attachChatCutXml(await file.text());
      toast.success(
        `已同步 ${summary.primaryClipCount} 个镜头、${summary.audioClipCount} 段音频 · ${summary.width}×${summary.height}`
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "ChatCut XML 同步失败"
      );
    } finally {
      setAttachProgress(null);
    }
  };

  const pickTimelineMedia = useCallback(
    (action: AddTimelineMediaAction, options?: AddTimelineMediaOptions) => {
      if (action === "subtitle-from-text") {
        void generateSubtitlesFromCurrentText();
        return;
      }
      const frame = Math.max(
        0,
        Math.round((playbackClock.playheadMs * 30) / 1_000)
      );
      if (action === "narration-from-subtitle") {
        const cue =
          timelineMedia.cues.find(
            candidate => candidate.id === timelineMedia.selectedCueId
          ) ?? timelineMedia.activeCuesAtFrame(frame)[0];
        if (!cue) {
          toast.error("请先选中一条字幕，或把播放头放在字幕上");
          return;
        }
        timelineMedia.clearError();
        setAudioCreationRequest({
          kind: "narration",
          subtitleCueId: cue.id,
          targetFrame: frame,
        });
        return;
      }
      const kind =
        action === "import-music"
          ? "music"
          : action === "import-ambience"
            ? "ambience"
            : action === "import-sfx"
              ? "sfx"
              : null;
      if (kind) {
        const targetFrame = options?.targetFrame ?? frame;
        const sfxHint = options?.intent ?? (kind === "sfx" ? extractShotSfxIntent(shots.find(s => s.stableShotId === timings.find(t => targetFrame >= t.startFrame && targetFrame < t.startFrame + t.durationFrames)?.stableShotId)?.sound) || undefined : undefined);
        timelineMedia.clearError(); setAudioCreationRequest({ kind, targetFrame, ...(sfxHint ? { initialIntent: sfxHint } : {}), ...(options?.trackId ? { initialTrackId: options.trackId } : {}), ...(options?.scope ? { initialScope: options.scope } : {}), ...(options?.windowDurationFrames !== undefined ? { initialWindowDurationFrames: options.windowDurationFrames } : {}), ...(options?.replaceClipId ? { initialReplaceClipId: options.replaceClipId } : {}), ...(options?.scopeReason ? { initialScopeReason: options.scopeReason } : {}) });
      }
    },
    [generateSubtitlesFromCurrentText, playbackClock, shots, timelineMedia, timings]
  );

  useEffect(() => {
    if (activeStoryId == null) return;
    const onInsert = (event: Event) => {
      const detail = (event as CustomEvent<WarehouseTimelineAudioInsert>).detail;
      if (!detail || detail.storyId !== activeStoryId) return;
      detail.accepted = true;
      void timelineMedia.insertAudioClip({ kind: detail.mediaKind, assetId: detail.assetId, timelineStartFrame: Math.max(0, Math.round((playbackClock.playheadMs * 30) / 1_000)), sourceInFrame: 0, sourceOutFrame: Math.max(1, detail.durationFrames) }).then(() => {
        toast.success("已放回时间线播放头位置");
      });
    };
    window.addEventListener(INSERT_WAREHOUSE_TIMELINE_AUDIO, onInsert);
    return () => window.removeEventListener(INSERT_WAREHOUSE_TIMELINE_AUDIO, onInsert);
  }, [activeStoryId, playbackClock, timelineMedia]);

  const startSoundDirector = useCallback(() => {
    if (activeStoryId == null) {
      toast.error("请先打开一个故事");
      return;
    }
    window.dispatchEvent(new Event("dt:open-creation-chat"));
    window.dispatchEvent(
      new CustomEvent("dt:start-sound-director", {
        detail: { storyId: activeStoryId },
      })
    );
  }, [activeStoryId]);

  const audioCreationCue = useMemo(() => {
    if (audioCreationRequest?.kind !== "narration") return null;
    return (
      timelineMedia.cues.find(
        cue => cue.id === audioCreationRequest.subtitleCueId
      ) ?? null
    );
  }, [audioCreationRequest, timelineMedia.cues]);

  const openLocalAudioImport = useCallback((kind: "music" | "ambience" | "sfx", trackId?: string) => {
    setAudioCreationRequest(null); setLocalAudioKind(trackId ? { kind, trackId } : { kind }); localAudioInputRef.current?.click();
  }, []);
  const importLocalTimelineAudio = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    const target = localAudioKind;
    if (!file || !target) return;
    if (file.size > 16 * 1024 * 1024) { toast.error("音频文件不能超过 16MB"); setLocalAudioKind(null); return; }
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!file.type.startsWith("audio/") && !["mp3", "wav", "m4a", "aac", "ogg", "flac"].includes(extension)) { toast.error("请选择 MP3、WAV、M4A、AAC、OGG 或 FLAC 音频"); setLocalAudioKind(null); return; }
    const imported = await timelineMedia.importLocalAudio({ kind: target.kind, ...(target.trackId ? { trackId: target.trackId } : {}), file, timelineStartFrame: Math.max(0, Math.round((playbackClock.playheadMs * 30) / 1_000)) });
    setLocalAudioKind(null);
    if (imported) toast.success("声音已加入当前播放头位置"); else toast.error("音频未加入，请按提示重试");
  }, [localAudioKind, playbackClock, timelineMedia]);

  const canGenerateNarrationAtPlayhead = Boolean(
    timelineMedia.selectedCueId ||
      timelineMedia.activeCuesAtFrame(
        Math.max(0, Math.round((playbackClock.playheadMs * 30) / 1_000))
      )[0]
  );
  // 故事版看板的「剪辑」行和底部时间线共用同一份播放状态与同一批剪辑动作，
  // 所以折叠底部时间线之后，看板里依然能走带、切割、修剪和重排。
  const boardTimeline = useMemo<StoryboardBoardTimeline>(
    () => ({
      storySessionKey: editingStorySessionKey,
      version: pausedTimelineVersion,
      onAdoptPeerClip: adoptPeerClip,
      isStorySessionCurrent: isEditingStorySessionCurrent,
      position: playbackClock.position,
      get playheadMs() { return playbackClock.playheadMs; },
      isPlaying: playbackClock.isPlaying,
      totalMs: boardTimelineTotalMs,
      audioClips: storyboardAudioClips,
      formalAudioPresent: timelineMedia.audioSlicePresent,
      audioTotalMs: storyboardAudioTimelineTotalMs(storyboardAudioClips),
      subtitle: subtitleBinding,
      ...(activeStoryId == null
        ? {}
        : {
            audio: {
              versions: timelineMedia.mediaVersions,
              storyId: activeStoryId,
              audioState: timelineMedia.audioState,
              selectedClipId: timelineMedia.selectedAudioClipId,
              onSelectClip: timelineMedia.selectAudioClip,
              pending: timelineMedia.pending,
              error: timelineMedia.lastError,
              onMove: timelineMedia.moveAudioClip,
              onTrim: timelineMedia.trimAudioClip,
              onSplit: timelineMedia.splitAudioClip,
              onDelete: timelineMedia.deleteAudioClip,
              onSetGain: timelineMedia.setAudioClipGain,
              onSetMuted: timelineMedia.setAudioClipMuted,
              onSetFade: timelineMedia.setAudioClipFade,
              onAdjustAudioRange: timelineMedia.adjustAudioRange,
              onReclassify: timelineMedia.reclassifyAudioClip,
              narrationCandidates: timelineMedia.narrationCandidates,
              onGenerateNarration: timelineMedia.generateNarration,
              onAdoptNarrationCandidate: timelineMedia.adoptNarrationCandidate,
              onDiscardNarrationCandidate:
                timelineMedia.discardNarrationCandidate,
              audioAssets: timelineMedia.audioAssets,
              onInsertAsset: (asset, targetTrackId) =>
                timelineMedia.insertAudioClip({
                  kind:
                    asset.mediaKind === "music" ||
                    asset.mediaKind === "ambience" ||
                    asset.mediaKind === "sfx" ||
                    asset.mediaKind === "narration"
                      ? asset.mediaKind
                      : "source",
                  ...(targetTrackId ? { trackId: targetTrackId } : {}),
                  assetId: asset.id,
                  timelineStartFrame: Math.max(
                    0,
                    Math.round((playbackClock.playheadMs * 30) / 1_000)
                  ),
                  sourceInFrame: 0,
                  sourceOutFrame: asset.durationFrames,
                }),
              onDiscardAsset: timelineMedia.discardAudioAsset,
              onAddMusicTrack: () => timelineMedia.addMusicTrack(),
              onRemoveMusicTrack: timelineMedia.removeMusicTrack,
              onSetTrackMuted: timelineMedia.setAudioTrackMuted,
              onSetTrackGain: timelineMedia.setAudioTrackGain,
            },
          }),
      addMedia: {
        availableActions: [
          ...(timelineMedia.cues.length === 0 &&
          (subtitleCandidates.length > 0 || shots.length > 0)
            ? (["subtitle-from-text"] as const)
            : []),
          ...(canGenerateNarrationAtPlayhead
            ? (["narration-from-subtitle"] as const)
            : []),
          "import-music",
          "import-ambience",
          "import-sfx",
        ],
        disabledReasons: {
          "subtitle-from-text": "镜头里还没有可用文字",
          "narration-from-subtitle": "请先选中一条字幕，或把播放头放在字幕上",
          "import-source-from-chatcut": chatCutTimeline
            ? "当前原声仍以只读方式保留，显式导入尚未完成"
            : "请先附加 ChatCut XML 并关联原声",
        },
        pending: timelineMedia.pending,
        onPick: pickTimelineMedia,
        onStartSoundDirector: startSoundDirector,
      },
      anchors: timelineAnchors,
      overlays: timelineOverlays,
      visualLayerState: timelineVisualLayerState,
      onManageVisualLayer: manageTimelineVisualLayer,
      onMoveVisualClip: moveVisualClip,
      onSetVideoPlaybackRate: (target, nextRate) => applyVisualObjectPlaybackRate({ target, nextRate, shots, timelineItems, updateTimelineVideoEdit }),
      onToggleVideoReverse: (target, nextReverse) => applyVisualObjectReverse({ target, nextReverse, shots, timelineItems, updateTimelineVideoEdit }),
      canPasteVisualObject: hasVisualClipboard && visualEditSessionReady,
      onPasteVisualObject: pasteVisualObject,
      isVisualObjectCommandAvailable,
      onVisualObjectCommand: executeVisualObjectCommand,
      onSelectImageClipForChat: selectTimelineImageClipForChat,
      onDeleteSelectedVisualObjects: deleteSelectedVisualObjects,
      onPlaceExternalVisual: placeExternalVisual,
      writePending: timelineWritePending,
      magneticJoins: [],
      transitionSeams,
      previewGroupMove: ({ stableShotId, direction }) =>
        previewTimelineGroup(stableShotId, direction),
      onMoveTimelineSelection: moveTimelineSelection,
      onMoveTimelineGroup: async ({ stableShotId, direction, deltaFrames }) => {
        const result = await moveTimelineGroup(
          stableShotId,
          direction,
          deltaFrames
        );
        if (!isEditingStorySessionCurrent()) return result;
        if (result.applied) toast.success("已整体移动这一组镜头");
        else if (result.reason) toast.error(result.reason);
        return result;
      },
      // 拖镜头本体：只移动这一镜，同方向的邻居原地不动。批量移动仍然
      // 走上面的 onMoveTimelineGroup，由六点抓手触发。
      onMoveTimelineShot: async ({
        stableShotId,
        deltaFrames,
        snapThresholdFrames,
        visualLayer,
      }) => {
        const result = await moveTimelineShot(
          stableShotId,
          deltaFrames,
          snapThresholdFrames,
          visualLayer
        );
        if (!isEditingStorySessionCurrent()) return result;
        if (result.reason) toast.error(result.reason);
        return result;
      },
      onAddAnchor: async timelineFrame => {
        const result = await addTimelineAnchorAtFrame(timelineFrame);
        if (isEditingStorySessionCurrent()) { if (result.applied) toast.success("已钉下位置锚点"); else if (result.reason) toast.error(result.reason); }
        return result;
      },
      onRemoveAnchor: async ({ stableShotId, anchorId }) => {
        const result = await removeTimelineAnchor(stableShotId, anchorId);
        if (isEditingStorySessionCurrent()) { if (result.applied) toast.success("已取消位置锚点"); else if (result.reason) toast.error(result.reason); }
        return result;
      },
      onFillGapWithShot: fillGapWithShot,
      onCreateGapTransition: async ({ beforeStableShotId, afterStableShotId }) => {
        if (activeStoryId == null) return { applied: false, reason: "故事未加载" };
        const result = await proposeGapTransitionCard({ storyId: activeStoryId, beforeStableShotId, afterStableShotId });
        if (isEditingStorySessionCurrent()) { if (result.applied) toast.success("已在聊天里生成待确认的过渡镜头卡片"); else if (result.reason) toast.error(result.reason); }
        return result;
      },
      onCreateExtractedFrameTransition: async ({
        leftImageId,
        rightImageId,
        leftClipId,
        rightClipId,
      }) => {
        if (activeStoryId == null) {
          return { applied: false, reason: "故事未加载" };
        }
        const extracted = timelineItems.flatMap(item => {
          const timing = timings.find(
            row => row.stableShotId === item.stableShotId
          );
          if (!timing) return [];
          return (item.imageClips ?? []).map(clip => {
            const timelineFrame = timelineImageClipStartFrame(
              clip,
              timing.startFrame
            );
            return {
              id: clip.id,
              clipId: clip.id,
              imageId: clip.imageId,
              atMs: timelineFramesToMs(timelineFrame),
              timelineFrame,
              visualLayer: clip.visualLayer,
              imageUrl: clip.imageUrl,
            };
          });
        });
        const left = extracted.find(
          frame => frame.clipId === leftClipId && frame.imageId === leftImageId
        );
        const right = extracted.find(
          frame =>
            frame.clipId === rightClipId && frame.imageId === rightImageId
        );
        if (!left || !right) {
          return { applied: false, reason: "抽帧已失效，请重新选择" };
        }
        setExtractedFrameRequirements(
          left.atMs <= right.atMs
            ? { left, right }
            : { left: right, right: left }
        );
        return { applied: true };
      },
      onDeleteExtractedFrame: async imageId => {
        try {
          await deleteExtractedFrame(imageId);
          if (isEditingStorySessionCurrent()) {
            toast.success("已删除这张抽帧");
          }
          return { applied: true };
        } catch (error) {
          const reason =
            error instanceof Error ? error.message : "删除抽帧失败";
          if (isEditingStorySessionCurrent()) toast.error(reason);
          return { applied: false, reason };
        }
      },
      selectedRange: boardSelectedRange,
      // 切割和提帧都要拿到那一处的视频，没有视频就让菜单和按钮提前灰掉。
      canSplitAt: playheadMs => {
        const source = resolveTimelineVideoSource(
          shots,
          timelineShotIds,
          playheadMs,
          timelineOverlays,
          timelineVisualLayerState.hidden
        );
        return Boolean(source && !source.overlayId);
      },
      canExtractAt: playheadMs => {
        const visual = resolveTimelineVisualFrame({
          items: timelineItems,
          overlays: timelineOverlays,
          hiddenVisualLayers: timelineVisualLayerState.hidden,
          frame: timelineOffsetMsToFrames(playheadMs),
        });
        // 这里只做即时菜单提示；服务端仍会重新授权并判断素材是否可解码。
        return visual.kind !== "gap";
      },
      // 直接驱动时钟。以前要经过 playbackRequest 的 id 握手转给底部时间线，
      // 那一层随底部时间线一起删了。
      onSeek: playheadMs => playbackClock.seek(playheadMs),
      onTogglePlay: isPlaying => playbackClock.setPlaying(isPlaying),
      onTogglePlayback: playbackClock.togglePlaying,
      onSelectRange: range => {
        setBoardSelectedRange(
          range ? { startMs: range.startMs, endMs: range.endMs } : null
        );
        if (!range) {
          // 取消选区（Esc 或空点一下）要连聊聊那张卡一起撤掉，不然时间条上高亮没了，
          // 下一条消息却还挂着上一个选区。只撤自己那张，别顺手把划词选中也清了。
          if (activeSelection?.sourceType === "timeline-range") {
            setActiveSelection(null);
          }
          return;
        }
        const timing = timings.find(
          item => item.stableShotId === range.stableShotId
        );
        const shot = shots.find(item => item.shotNo === range.shotNo);
        if (!timing) return;
        // 选区可以横跨几个镜头，把跨到的镜头都点名再交给聊聊。
        const coveredLabels = timings
          .filter(
            item => item.startMs < range.endMs && item.endMs > range.startMs
          )
          .map(item => {
            const covered = shots.find(
              candidate => candidate.shotNo === item.shotNo
            );
            return covered ? shotLabel(covered) : `镜头 ${item.shotNo}`;
          });
        const summary = storyboardEditSelectionSummary({
          shotLabels:
            coveredLabels.length > 0
              ? coveredLabels
              : [shot ? shotLabel(shot) : `镜头 ${range.shotNo}`],
          range,
          timing,
        });
        setActiveSelection({
          sourceType: "timeline-range",
          sourceId: `${range.stableShotId}:${Math.round(range.startMs)}-${Math.round(range.endMs)}`,
          selectedText: summary.selectedText,
          fullText: summary.fullText,
          storyId: activeStoryId,
          stableShotId: range.stableShotId,
          shotNo: range.shotNo,
          cueCode: shot?.cueCode ?? null,
          selection: {
            kind: "time",
            startSec: range.startMs / 1000,
            endSec: range.endMs / 1000,
          },
          objectVersion: `storyboard-range:${range.stableShotId}`,
          materialStatus: "timeline-range",
        });
        toast.success("已选中这一段，在左边对话框说要怎么改就行");
      },
      onTrimShotDuration: async input => {
        try {
          await updateShotDuration(input.shotNo, input.durationMs);
        } catch (error) {
          if (isEditingStorySessionCurrent()) {
            toast.error(error instanceof Error ? error.message : "时长未保存");
          }
        }
      },
      // 帧级、锚点安全的裁剪：另一头锚定不动，裁边贴到位置锚点为止。
      // 有它就走它——旧的 onTrimShotDuration 只改 plannedDurationMs，
      // 会被已经写死的 durationFrames 盖掉，松手瞬间又弹回原状。
      onTrimTimelineEdge: async ({
        stableShotId,
        edge,
        requestedBoundaryFrame,
      }) => {
        const result = await trimTimelineItemEdge(
          stableShotId,
          edge,
          requestedBoundaryFrame
        );
        if (!isEditingStorySessionCurrent()) return result;
        if (!result.applied && result.reason) toast.error(result.reason);
        return result;
      },
      onRollTimelineJoin: async ({
        leftStableShotId,
        rightStableShotId,
        requestedBoundaryFrame,
      }) => {
        const result = await rollTimelineJoin(
          leftStableShotId,
          rightStableShotId,
          requestedBoundaryFrame
        );
        if (!isEditingStorySessionCurrent()) return result;
        if (!result.applied && result.reason) toast.error(result.reason);
        return result;
      },
      onDetachTimelineMagnet: async ({
        leftStableShotId,
        rightStableShotId,
      }) => {
        const result = await detachTimelineMagnet(
          leftStableShotId,
          rightStableShotId
        );
        if (!isEditingStorySessionCurrent()) return result;
        if (!result.applied && result.reason) toast.error(result.reason);
        return result;
      },
      onSetTimelineTransition: async ({
        leftStableShotId,
        rightStableShotId,
        transition,
      }) => {
        const result = await setTimelineTransition(
          leftStableShotId,
          rightStableShotId,
          transition
        );
        if (!isEditingStorySessionCurrent()) return result;
        if (!result.applied && result.reason) toast.error(result.reason);
        return result;
      },
      onSplitAt: async (playheadMs, stableShotId) => {
        try {
          await splitAtPlayhead(playheadMs, stableShotId);
          if (isEditingStorySessionCurrent()) {
            toast.success("已在当前帧切割视频");
          }
        } catch (error) {
          if (isEditingStorySessionCurrent()) {
            toast.error(
              error instanceof Error ? error.message : "切割当前帧失败"
            );
          }
        }
      },
      onExtractFrameAt: async (playheadMs, operationLayer) => {
        try {
          await extractFrameAtPlayhead(playheadMs, operationLayer);
          if (isEditingStorySessionCurrent()) {
            toast.success("当前帧已加入该镜头的画面");
          }
        } catch (error) {
          if (isEditingStorySessionCurrent()) {
            toast.error(
              error instanceof Error ? error.message : "提取当前帧失败"
            );
          }
        }
      },
      onReorderShot: async input => {
        try {
          await reorderShotInTimeline(
            input.sourceStableShotId,
            input.targetStableShotId
          );
          if (isEditingStorySessionCurrent()) {
            toast.success("镜头顺序已保存");
          }
        } catch (error) {
          if (isEditingStorySessionCurrent()) {
            toast.error(
              error instanceof Error ? error.message : "镜头顺序未保存"
            );
          }
        }
      },
    }),
    [
      activeSelection?.sourceType,
      activeStoryId,
      editingStorySessionKey,
      executeVisualObjectCommand,
      selectTimelineImageClipForChat,
      deleteSelectedVisualObjects,
      isEditingStorySessionCurrent,
      isVisualObjectCommandAvailable,
      addTimelineAnchorAtFrame,
      boardSelectedRange,
      extractFrameAtPlayhead,
      detachTimelineMagnet,
      setTimelineTransition,
      transitionSeams,
      moveTimelineGroup,
      moveTimelineSelection,
      manageTimelineVisualLayer,
      moveTimelineShot,
      placeExternalVisual,
      pasteVisualObject,
      previewTimelineGroup,
      removeTimelineAnchor,
      reorderShotInTimeline,
      rollTimelineJoin,
      setActiveSelection,
      shots,
      storyboardAudioClips,
      subtitleBinding,
      subtitleCandidates.length,
      timelineMedia,
      pickTimelineMedia,
      startSoundDirector,
      chatCutTimeline,
      splitAtPlayhead,
      timelineAnchors,
      playbackClock,
      canGenerateNarrationAtPlayhead,
      timelineItems,
      timelineVisualLayerState,
      timelineShotIds,
      fillGapWithShot,
      proposeGapTransitionCard,
      proposeExtractedFrameTransitionCard,
      timelineWritePending,
      pausedTimelineVersion,
      adoptPeerClip,
      hasVisualClipboard,
      timelineOverlays,
      timings,
      trimTimelineItemEdge,
      updateShotDuration,
    ]
  );

  if (initialStoryLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        {_ui("正在加载剪辑工作台…")}</div>
    );
  }

  const startChoices = videoStartHost && activeStoryId && creationEditor.materialState?.storyId === activeStoryId && createPortal(
    <VideoStartChoices key={editingStorySessionKey} storyId={activeStoryId} material={creationEditor.materialState}
      shotLabels={new Map(shots.map(s => [s.stableShotId ?? s.shotIdentity ?? "", (s.scriptText || s.action || "").trim().split("\n").at(-1) ?? ""]))}
      cues={timelineMedia.cues} candidates={subtitleCandidates} pending={timelineMedia.pending} error={timelineMedia.lastError}
      musicCount={timelineMedia.audioState.tracks.find(t => t.kind === "music")?.clips.length ?? 0}
      adoptImage={creationEditor.useImageOnTimelineShot}
      generateSubtitles={generateSubtitlesFromCurrentText}
      openMusic={() => { timelineMedia.clearError(); setAudioCreationRequest({ kind: "music", targetFrame: 0, initialScope: "story" }); }}
      openBook={() => onOpenBook?.()} />, videoStartHost);
  if (shots.length === 0 && !edition) {
    return (
      <section
        className="flex h-full flex-col items-center justify-center px-6 text-center"
        aria-label="Storyboard empty state"
      >
        {startChoices}
        <div className="w-full max-w-[31rem]">
          <div
            className="shiguang-ink-disc mx-auto flex h-11 w-11 items-center justify-center rounded-full"
            style={{ background: "var(--nayin-glow)" }}
          >
            {isGeneratingScript ? (
              <Loader2 className="h-5 w-5 animate-spin text-[var(--nayin-accent)]" />
            ) : (
              <Clapperboard className="h-5 w-5 text-[var(--nayin-accent)]" />
            )}
          </div>
          <p className="mt-4 text-base font-semibold tracking-tight text-foreground">
            {isGeneratingScript
              ? _ui("正在生成 Storyboard 表格…")
              : films.length ? _ui("剪辑好友发来的成片") : _ui("把书里的故事，变成视频")}
          </p>
          <p className="mx-auto mt-1.5 max-w-[26rem] text-xs leading-relaxed text-muted-foreground">
            {films.length ? _ui("从完整成片开始剪辑。修改只保存在你的副本里，作者的原稿不变。") : !confirmedIntent
              ? _ui("已有书稿可以直接开始。在左侧聊清用途和风格，再一起安排画面、台词与音乐。")
              : !hasConversationSource
                ? _ui("意图已经确认。请先在左侧说出要讲的内容，再直接生成表格。")
                : _ui("直接使用对话原文生成镜头表，不再要求先生成 Story Card。")}
          </p>
          {!films.length && !confirmedIntent ? (
            <ol
              className="mt-6 grid grid-cols-3 gap-2 text-left"
              aria-label={_ui("新故事步骤")}
            >
              {[
                ["01", "聊清视频用途"],
                ["02", "确认素材方案"],
                ["03", "制作镜头"],
              ].map(([step, label]) => (
                <li
                  key={step}
                  className="border-t pt-2"
                  style={{ borderColor: "var(--panel-border)" }}
                >
                  <span className="font-mono text-[9px] text-nayin-bright">
                    {step}
                  </span>
                  <span className="mt-1 block text-[10.5px] font-medium text-foreground">
                    {label}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
        <div className="mt-5">
          {/* 「直接生成 Storyboard 表格」收进这个按钮的弹窗里：直接使用对话原文生成镜头表，不再要求先生成 Story Card。 */}
          <BookVideoStartButton
            storyId={activeStoryId}
            disabled={isGeneratingScript}
            receivedFilms={films}
            onFilmStarted={creationEditor.refetch}
            directOption={{
              onGenerate: () => void generateScript(),
              busy: isGeneratingScript,
              unavailableReason: !confirmedIntent
                ? _ui("先在左侧聊清视频的用途，才能直接生成。")
                : !hasConversationSource
                  ? _ui("先在左侧说出要讲的内容，才能直接生成。")
                  : undefined,
            }}
          />
        </div>
        {!films.length && <p className="mt-2 text-xs text-muted-foreground">{_ui("讨论、方案和素材表都留在左侧聊天里，随时可以打开查看。")}</p>}
      </section>
    );
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      data-testid="editing-nle-workspace"
      data-edition={edition?.key ?? "current"}
      onKeyDownCapture={event => {
        if (suspended || event.defaultPrevented || !isFrameNavigationKey(event) || !isFrameNavigationTarget(event.target as Element)) return;
        event.preventDefault(); event.stopPropagation();
        const frozen = playbackClock.pauseAtCurrentFrame();
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          // 与时间轴快捷键一致：左右一次一秒（30 帧），步长只在 storyboardEditRow 里定义。
          playbackClock.seek(Math.max(0, frozen.timelineFrame + (event.key === "ArrowLeft" ? -STORYBOARD_EDIT_ARROW_SEEK_FRAMES : STORYBOARD_EDIT_ARROW_SEEK_FRAMES)) * 1000 / 30);
          return;
        }
        if (event.repeat) return;
        if (event.key === "ArrowDown") {
          window.dispatchEvent(new CustomEvent(PAUSED_FRAME_SHORTCUT_EVENT, {detail: {kind: "clear", storyId: activeStoryId}})); return;
        }
        if (!activeStoryId || pausedTimelineVersion == null) return;
        if (videoEditorTarget || imageEditorTarget || timelineWritePending) {
          toast.info(_ui("请先保存当前剪辑调整，再引用这一帧 / Save current edits before referencing this frame")); return;
        }
        const visible = resolveTimelineVisualFrame({ items: timelineItems, overlays: timelineOverlays,
          hiddenVisualLayers: timelineVisualLayerState.hidden, frame: frozen.timelineFrame });
        const layer = visible.kind === "shot" ? visible.row.item.visualLayer ?? 0
          : visible.kind === "image" ? visible.placement.clip.visualLayer ?? 0
          : visible.kind === "overlay" ? overlayVisualLayer(visible.overlay) : 0;
        void extractFrameAtTimelineFrame(frozen.timelineFrame, layer).catch(error => {
          if (isEditingStorySessionCurrent()) toast.error(error instanceof Error ? error.message : _ui("提取当前帧失败"));
        });
      }}
    >
      <ResizablePanelGroup
        ref={storyboardSplitRef}
        direction="horizontal"
        autoSaveId="editing-storyboard-preview-widths-v3"
        className="min-h-0 flex-1 overflow-hidden"
        data-testid="editing-storyboard-preview-split"
      >
        <ResizablePanel
          id="editing-storyboard"
          order={1}
          defaultSize={DEFAULT_STORYBOARD_PANEL_SIZE}
          minSize={30}
          maxSize={68}
          className={presentation === "manuscript" ? "min-w-0 !flex-[1_1_0%]" : "min-w-0"}
        >
          <div ref={storyboardPaneRef} className="h-full min-h-0 min-w-0">
          {edition ? <EditionStoryboardPanel edition={edition} selectedShotNo={editionShotNo}
            boardTimeline={editionBoardTimeline(boardTimeline, timelineMedia, edition.storyId)}
            onSelectShot={setSelectedShotNo} onSelectImageForChat={selectImageForChat} /> : <EditingStoryboardPanel
            presentation={presentation}
            boardTimeline={boardTimeline}
            onRelink={relinkFiles}
            relinkProgress={relinkProgress}
            onAttachXml={attachXml}
            attachProgress={attachProgress}
            onEditVideo={openVideoEditor}
            onEditImage={openImageEditor}
            onSelectImageForChat={selectImageForChat}
            onCopyVideo={copyVideo}
            onPasteVideo={pasteVideo}
            videoClipboardLabel={videoClipboard?.label ?? null}
          />}
          </div>
        </ResizablePanel>
        <UnifiedResizableHandle
          panelGroupRef={storyboardSplitRef} leftPaneRef={storyboardPaneRef} leftMinPct={30} leftMaxPct={68}
          className={`creation-board-resize-handle ${presentation === "manuscript" ? "!hidden" : ""}`}
          disabled={presentation === "manuscript"}
          aria-label="Resize Storyboard and Preview"
          title={_ui("左右拖动调整分镜与预览宽度，上下拖动滑块滚动")}
        />
        <ResizablePanel
          id="editing-preview"
          order={2}
          defaultSize={DEFAULT_PREVIEW_PANEL_SIZE}
          minSize={32}
          className={presentation === "manuscript" ? "!hidden" : "min-w-0"}
        >
          <ShotPreview
            storyId={activeStoryId}
            freezeTimelineForChat={activeStoryId && pausedTimelineVersion != null && !videoEditorTarget && !imageEditorTarget && !timelineWritePending
              ? () => ({ storyId: activeStoryId, timelineVersion: pausedTimelineVersion,
                timelineFrame: playbackClock.pauseAtCurrentFrame().timelineFrame, hiddenVisualLayers: [...timelineVisualLayerState.hidden],
                width: chatCutTimeline?.width ?? 1024, height: chatCutTimeline?.height ?? 1024 })
              : undefined}
            shot={previewShot}
            timing={previewShotTiming ?? undefined}
            sourceClip={previewSourceClip}
            timelineVideoSource={activeTimelineVideoSource}
            upcomingVideo={upcomingVideo}
            transitions={previewTransitions}
            position={playbackClock.position}
            resolveVideoAt={resolveActiveVideoSource}
            timelineImageSource={previewTimelineImageSource}
            maskEditTarget={edition ? null : previewObjectMaskTarget}
            editorPreview={
              videoEditorTarget && videoEditorPreviewDraft
                ? {
                    target: videoEditorTarget,
                    draft: videoEditorPreviewDraft,
                  }
                : null
            }
            suppressDefaultVideo
            playheadMs={previewPlayheadMs}
            playheadFrame={playbackClock.playheadFrame}
            timelinePlaying={playbackClock.isPlaying}
            format={chatCutTimeline}
            subtitlePlan={subtitleRenderPlan}
            formalSubtitlePresent={timelineMedia.subtitleSlicePresent}
            muteVisualSourceAudio={formalAudioEnabled}
            onRequestTimelinePlaying={isPlaying =>
              playbackClock.setPlaying(isPlaying)
            }
            onRequestTimelineSeek={playheadMs => {
              playbackClock.setPlaying(false);
              playbackClock.seek(playheadMs);
            }}
            keyboardShortcutZoneRef={keyboardShortcutZoneRef}
            onEditImage={
              !edition && previewWholeImageEditTarget
                ? () =>
                    openImageEditor(previewWholeImageEditTarget, {
                      preservePlayhead: true,
                    })
                : undefined
            }
            onSelectImageForChat={
              !edition && previewWholeImageEditTarget
                ? () =>
                    selectImageForChat(previewWholeImageEditTarget, {
                      preservePlayhead: true,
                    })
                : undefined
            }
            onEditCurrentVideoFrame={
              !edition && previewHasVideo && !videoEditorTarget
                ? () => void editCurrentVideoFrame()
                : undefined
            }
            onMaskAdopted={() => creationEditor.refetch()}
            extractingCurrentVideoFrame={extractingCurrentVideoFrame}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
      {/*
        底部时间线（MultiTrackTimeline，1282 行）已于 2026-08-24 删除：
        它和上方 Storyboard 是同一份数据的两个可编辑投影，标尺、缩放和图层
        操作各做了一遍。用户选择只留 Storyboard，标尺与缩放已搬过去。

        声音留在这一层：它不属于任何一个界面，跟着播放时钟走。
      */}
      <input
        ref={localAudioInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
        className="hidden"
        data-testid="timeline-local-audio-input"
        onChange={event => void importLocalTimelineAudio(event)}
      />
      {startChoices}
      <TimelineAudioCreationDialog
        storyId={activeStoryId} request={audioCreationRequest} cue={audioCreationCue} musicTracks={timelineMedia.audioState.tracks.filter(t => t.kind === "music")}
        pending={timelineMedia.pending} error={timelineMedia.lastError}
        onClose={() => { setAudioCreationRequest(null); timelineMedia.clearError(); }}
        onChangeKind={kind => setAudioCreationRequest(prev => prev && prev.kind !== "narration" ? { ...prev, kind } : prev)}
        onAddEmptyMusicTrack={() => void timelineMedia.addMusicTrack().then(() => toast.success("已新增一条空音乐轨"))}
        onGenerateNarration={async cueId => { const g = await timelineMedia.generateNarration(cueId); if (g) toast.success("旁白候选已生成，请试听后采用"); return g; }}
        onGenerateSceneAudio={async input => { const g = await timelineMedia.generateSceneAudio(input); if (g) toast.success("声音已按当前镜头范围加入时间线"); return g; }}
        onImport={openLocalAudioImport}
      />
      <TimelineAudioEngine
        storySessionKey={editingStorySessionKey}
        position={playbackClock.position}
        plan={legacyAudioMix ? legacyAudioMix.plan : audioMixPlan}
        playheadFrame={playbackClock.playheadFrame}
        isPlaying={playbackClock.isPlaying}
        resolveSourceUrl={resolveTimelineAudioSourceUrl}
        onInputError={reportTimelineAudioInputError}
      />
      {videoEditorTarget ? (
        <VideoClipEditorPanel
          target={videoEditorTarget}
          saving={savingVideoEdit}
          onClose={closeVideoEditor}
          onApply={applyVideoEdit}
          onPreviewChange={setVideoEditorPreviewDraft}
        />
      ) : null}
      {imageEditorTarget ? (
        <ImageClipEditorPanel
          target={imageEditorTarget}
          saving={savingImageEdit}
          onClose={() => setImageEditorTarget(null)}
          onApply={applyImageEdit}
          onExtractText={rotationDeg =>
            creationEditor.extractImageText({
              imageId: imageEditorTarget.imageId,
              rotationDeg,
            })
          }
        />
      ) : null}
      {extractedFrameRequirements ? (
        <ExtractedFrameTransitionRequirementsDialog
          left={extractedFrameRequirements.left}
          right={extractedFrameRequirements.right}
          onCancel={() => setExtractedFrameRequirements(null)}
          onContinue={async ({ instruction, movementAmplitude }) => {
            if (activeStoryId == null) {
              return { applied: false, reason: "故事未加载" };
            }
            const result = await proposeExtractedFrameTransitionCard({
              storyId: activeStoryId,
              leftImageId: extractedFrameRequirements.left.imageId,
              rightImageId: extractedFrameRequirements.right.imageId,
              leftClipId: extractedFrameRequirements.left.clipId,
              rightClipId: extractedFrameRequirements.right.clipId,
              instruction,
              movementAmplitude,
            });
            if (result.applied) {
              setExtractedFrameRequirements(null);
              toast.success("已在聊天里生成待确认的普通镜头视频卡片");
            }
            return result;
          }}
        />
      ) : null}
    </div>
  );
}
