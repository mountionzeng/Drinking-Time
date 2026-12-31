import { TimelinePositionView, useTimelinePosition, type TimelinePosition } from "../useTimelinePlaybackClock";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import {
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Eye,
  EyeOff,
  GripVertical,
  Loader2,
  Pause,
  Play,
  Plus,
  SkipBack,
  Trash2,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { isBookPacingVisualClip } from "@shared/bookVideoPacing";
import type { PlayheadVisualGap } from "@shared/timelineVisualGaps";
import type {
  StoryTimelineItem,
  StoryTimelineOverlay,
  TimelineJoinTransition,
  TimelineTransitionKind,
} from "@shared/storyMaterial";
import { timelineImageClipStartFrame } from "@shared/storyMaterial";
import {
  imageClipId,
  shotClipId,
  videoClipId,
  visualTrackId,
} from "@shared/visualClipModel";
import type { SubtitleTrackBinding } from "../timelineMedia/SubtitleTrackRow";
import type { AudioTrackBinding } from "../timelineMedia/AudioTrackRow";
import type { AddTimelineMediaMenuBinding } from "../timelineMedia/AddTimelineMediaMenu";
import type { VisualObjectRef } from "@shared/visualObject";
import type { VisualObjectCommand } from "@shared/visualObjectCapabilities";
import {
  type ResolvedTimelineVisualLayerState,
  type TimelineVisualLayerAction,
} from "@shared/timelineVisualLayers";
import {
  formatTimelineTimecode,
  frameToPx,
  msToPx,
  pxToFrame,
  pxToMs,
  pxToSnappedMs,
  type TimelineViewport,
} from "@shared/timelineViewport";
import {
  hasCanonicalImageClipIdentity,
  selectExtractedFrameCandidate,
  selectExtractedFrameCandidates,
  selectExtractedFramePair,
  type ExtractedFrameCandidateResult,
} from "@shared/extractedFrameTransition";
import {
  formatStoryboardTimestamp,
  type StoryboardTimingRow,
} from "@/features/storyAgent/storyboardTiming";
import {
  focusStoryboardClipForDrag,
  isStoryboardPointerOwner,
  storyboardEditFilmstripFrameUrls,
  storyboardEditPlayheadPx,
  storyboardEditSegments,
  storyboardMagnetThresholdFrames,
  storyboardRollingBoundaryFrame,
  storyboardTrimmedBoundaryFrame,
  storyboardTrimmedDurationMs,
  consumeStoryboardVisualPasteContextMenu,
  storyboardGroupDragDeltaFrames,
  storyboardVisualClipShotTimingPreview,
  storyboardOwnedClipVisualLayer,
  type StoryboardEditFrameSource,
  type StoryboardEditRange,
  type StoryboardShotTimingPreview,
} from "../storyboardEditRow";
import type { StoryboardAudioClip } from "./StoryboardAudioWaveform";
import { STORY_IMAGE_DRAG_MIME } from "@/features/storyAgent/storyImageDrag";
import { VIDEO_TAKE_DRAG_MIME } from "@/features/storyAgent/views/videoTakeDrag";

import { StoryboardEditFilmstrip } from "./StoryboardEditFilmstrip";
import { StoryboardOwnedVideoClipBlock } from "./StoryboardOwnedVideoClipBlock";
import { storyboardVisualClipArrowMove } from "../storyboardVisualObjectInteraction";
import {
  STORYBOARD_IMAGE_CLIP_DRAG_MIME,
  STORYBOARD_SHOT_DRAG_MIME,
  STORYBOARD_VIDEO_CLIP_DRAG_MIME,
  STORYBOARD_VISUAL_LAYER_DRAG_MIME,
} from "../storyboardVisualDragProtocol";
import {
  useTrackHeaderRail,
  useTrackHeaderRailPin,
} from "./StoryboardHeaderRailContext";

export type StoryboardBoardTimeline = {
  version?: number;
  onAdoptPeerClip?: (input: import("@shared/collaborationVideoTrack").AdoptPeerClip) => Promise<void>;
  position?: TimelinePosition;
  /** Changes whenever the active Story/editor session changes. */
  storySessionKey?: string;
  /** False once the render that supplied this timeline is no longer current. */
  isStorySessionCurrent?: () => boolean;
  playheadMs: number;
  isPlaying: boolean;
  totalMs: number;
  audioClips: StoryboardAudioClip[];
  /** Presence of the formal audio slice, including an intentional empty slice. */
  formalAudioPresent?: boolean;
  /** 听觉轨道自己的时间范围，不随视觉镜头时长重排。 */
  audioTotalMs?: number;
  /**
   * 字幕轨绑定（U3 窄命令的界面投影）。缺省表示这个故事还没接上字幕控制器，
   * 字幕行不渲染 —— 视觉行为完全不变。
   */
  subtitle?: SubtitleTrackBinding;
  /** Formal five-track Timeline audio. Legacy manifest audio remains fallback-only. */
  audio?: AudioTrackBinding;
  /** The one explicit media-add menu shared by the sticky header and empty audio row. */
  addMedia?: AddTimelineMediaMenuBinding;
  /** 全片绝对毫秒 */
  onSeek: (ms: number) => void;
  onTogglePlay: (playing: boolean) => void;
  /** 不依赖渲染快照的原子播放/暂停切换，供 Space 使用。 */
  onTogglePlayback?: () => void;
  onSelectRange: (
    range:
      | (StoryboardEditRange & { stableShotId: string; shotNo: number })
      | null
  ) => void;
  selectedRange: StoryboardEditRange | null;
  /** 这个时间点上有没有可切的视频。 */
  canSplitAt: (ms: number) => boolean;
  /** 这个时间点上有没有可继续抽取的图片或视频。 */
  canExtractAt: (ms: number) => boolean;
  onTrimShotDuration: (input: {
    shotNo: number;
    stableShotId: string;
    durationMs: number;
  }) => Promise<void> | void;
  /**
   * 锚点安全的帧级裁剪：给出这次拖动/微调之后另一头锚定不动时对应的绝对帧边界。
   * 有它就走它——旧的 onTrimShotDuration 只改毫秒，改动会被已经写死的
   * durationFrames 盖掉，松手瞬间又弹回原状。
   */
  onTrimTimelineEdge?: (input: {
    stableShotId: string;
    edge: "start" | "end";
    requestedBoundaryFrame: number;
  }) => Promise<{ applied: boolean; reason?: string }>;
  magneticJoins?: readonly StoryboardMagneticJoin[];
  /** 首尾相接、能放转场的接缝；和吸附滚动用的 magneticJoins 各管各的。 */
  transitionSeams?: readonly StoryboardTransitionSeam[];
  onSetTimelineTransition?: (input: {
    leftStableShotId: string;
    rightStableShotId: string;
    transition: TimelineJoinTransition | null;
  }) => Promise<{ applied: boolean; reason?: string }>;
  onRollTimelineJoin?: (
    input: StoryboardMagneticJoin & {
      requestedBoundaryFrame: number;
    }
  ) => Promise<{ applied: boolean; reason?: string }>;
  onDetachTimelineMagnet?: (
    input: Pick<
      StoryboardMagneticJoin,
      "leftStableShotId" | "rightStableShotId"
    >
  ) => Promise<{ applied: boolean; reason?: string }>;
  onSplitAt: (ms: number, stableShotId?: string) => Promise<void>;
  onExtractFrameAt: (ms: number, operationLayer: number) => Promise<void>;
  onReorderShot: (input: {
    sourceStableShotId: string;
    targetStableShotId: string;
  }) => Promise<void> | void;
  /**
   * 位置锚点与方向批量移动。都是可选的：还没接上的调用点保持原有行为，
   * 抓手默认移动单镜；按住 Shift 才进入方向批量移动。
   */
  anchors?: readonly StoryboardTimelineAnchor[];
  /** 拖之前先问一句：这次会带上哪些镜头、被谁挡住。 */
  previewGroupMove?: (input: {
    stableShotId: string;
    direction: "left" | "right";
  }) => StoryboardGroupPreview;
  onMoveTimelineGroup?: (input: {
    stableShotId: string;
    direction: "left" | "right";
    deltaFrames: number;
  }) => Promise<{ applied: boolean; reason?: string }>;
  onMoveTimelineSelection?: (
    selection: import("@shared/timelineSelectionMove").TimelineMultiSelection,
    deltaFrames: number
  ) => Promise<{ applied: boolean; reason?: string }>;
  /**
   * 拖镜头本体：只移动这一镜，同方向的邻居原地不动。批量移动是六点抓手的
   * 单独手势（onMoveTimelineGroup），两者不共用同一个拖动入口。
   */
  onMoveTimelineShot?: (input: {
    stableShotId: string;
    deltaFrames: number;
    snapThresholdFrames: number;
    visualLayer?: number;
  }) => Promise<{ applied: boolean; reason?: string }>;
  onAddAnchor?: (
    timelineFrame: number
  ) => Promise<{ applied: boolean; reason?: string }>;
  /**
   * 空档右键「自动创建镜头」：用前一镜的末帧和后一镜的首帧生成过渡提案。
   * 只生成待确认卡片（注入聊天），真正调用模型和扣费仍要等用户在卡片上点确认。
   */
  onFillGapWithShot?: (
    gap: PlayheadVisualGap
  ) => Promise<{ applied: boolean; reason?: string }>;
  onCreateGapTransition?: (input: {
    beforeStableShotId: string;
    afterStableShotId: string;
  }) => Promise<{ applied: boolean; reason?: string }>;
  onCreateExtractedFrameTransition?: (input: {
    leftImageId: number;
    rightImageId: number;
    leftClipId: string;
    rightClipId: string;
  }) => Promise<{ applied: boolean; reason?: string }>;
  onDeleteExtractedFrame?: (imageId: number) => Promise<{
    applied: boolean;
    reason?: string;
  }>;
  /** 唯一的素材移动命令：图片和视频共用同一条提交路径。 */
  onMoveVisualClip?: (input: {
    clipId: string;
    toTrackId: string;
    toStartFrame: number;
  }) => Promise<void>;
  /** Adjust video playback speed (0.25x–4.0x) on a video-backed shot or owned video clip. */
  onSetVideoPlaybackRate?: (
    target: VisualObjectRef,
    playbackRate: number
  ) => Promise<void>;
  /** Toggle reverse playback on a video-backed shot or owned video clip. */
  onToggleVideoReverse?: (
    target: VisualObjectRef,
    nextReverse: boolean
  ) => Promise<void>;
  /** Narrow U2 facade; commands without an implementation remain visibly disabled. */
  onVisualObjectCommand?: (
    object: VisualObjectRef,
    command: VisualObjectCommand,
    context: { timelineFrame: number; visualLayer: number }
  ) => Promise<void>;
  onDeleteSelectedVisualObjects?: (objects: VisualObjectRef[], visualLayer: number) => Promise<void>;
  multipleSelectedKeys?: ReadonlySet<string>;
  onPasteVisualObject?: (context: {
    timelineFrame: number;
    visualLayer?: number;
  }) => Promise<void>;
  canPasteVisualObject?: boolean;
  isVisualObjectCommandAvailable?: (
    object: VisualObjectRef,
    command: VisualObjectCommand,
    context?: { timelineFrame: number; visualLayer: number }
  ) => boolean;
  onPlaceExternalVisual?: (
    dataTransfer: DataTransfer,
    timelineFrame: number,
    visualLayer: number
  ) => Promise<{ shotNo: number }>;
  overlays?: readonly StoryTimelineOverlay[];
  /** 渲染形态的图层状态：`count` 已含派生的空白投放层，`explicitCount` 是落库值。 */
  visualLayerState?: ResolvedTimelineVisualLayerState;
  onManageVisualLayer?: (action: TimelineVisualLayerAction) => Promise<void>;
  onRemoveAnchor?: (input: {
    stableShotId: string;
    anchorId: string;
  }) => Promise<{ applied: boolean; reason?: string }>;
  /** 正在保存时阻止新拖拽；方向键微调由队列合并，不会丢输入。 */
  writePending?: boolean;
  /** Read-only editions (manuscript projection / frozen cut) set this so menus can jump to the editable current cut instead of showing a wall of disabled items. */
  onOpenInCurrentCut?: () => void;
  /** Clicking an image clip on the timeline surfaces it in the chat composer, like clicking a storyboard thumbnail. */
  onSelectImageClipForChat?: (input: { clipId: string; ownerStableShotId: string }) => void;
};

export type StoryboardVisualLayerTrackGeometry = {
  visualLayer: number;
  rect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
  };
};

/**
 * Pointer capture and translated drag previews make `elementFromPoint()`
 * unreliable: the returned child can still belong to the source layer. The
 * Storyboard owns the layer tracks, so resolve the destination from their
 * visible geometry instead of the DOM ancestry of whichever child is on top.
 */
export function storyboardVisualLayerAtPoint(input: {
  clientX: number;
  clientY: number;
  tracks: readonly StoryboardVisualLayerTrackGeometry[];
}): StoryboardVisualLayerTrackGeometry | null {
  return (
    input.tracks.find(
      track =>
        Number.isFinite(track.visualLayer) &&
        track.rect.width > 0 &&
        input.clientX >= track.rect.left &&
        input.clientX <= track.rect.right &&
        input.clientY >= track.rect.top &&
        input.clientY <= track.rect.bottom
    ) ?? null
  );
}

/**
 * Resolve the command frame without treating an enlarged one-frame image
 * thumbnail as real timeline duration. Image callers pass the canonical frame;
 * video/shot callers intentionally use the pointer position within the track.
 */
export function storyboardVisualObjectMenuTimelineFrame(input: {
  explicitTimelineFrame?: number;
  clientX: number;
  trackLeft: number | null;
  viewport: TimelineViewport;
  playheadMs: number;
}): number {
  if (
    input.explicitTimelineFrame != null &&
    Number.isFinite(input.explicitTimelineFrame)
  ) {
    return Math.max(0, Math.round(input.explicitTimelineFrame));
  }
  if (input.trackLeft != null && Number.isFinite(input.trackLeft)) {
    return Math.max(
      0,
      pxToFrame(input.viewport, input.clientX - input.trackLeft)
    );
  }
  return Math.max(0, Math.round((input.playheadMs * 30) / 1_000));
}

export function storyboardVisualLayerAtDocumentPoint(
  clientX: number,
  clientY: number
): StoryboardVisualLayerTrackGeometry | null {
  return storyboardVisualLayerAtPoint({
    clientX,
    clientY,
    tracks: Array.from(
      document.querySelectorAll<HTMLElement>("[data-storyboard-visual-layer]")
    ).map(track => {
      const rect = track.getBoundingClientRect();
      return {
        visualLayer: Number(track.dataset.storyboardVisualLayer),
        rect: {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
        },
      };
    }),
  });
}

export function storyboardVisualLayerTrackGeometry(
  visualLayer: number
): StoryboardVisualLayerTrackGeometry | null {
  const track = document.querySelector<HTMLElement>(
    `[data-storyboard-visual-layer="${visualLayer}"]`
  );
  if (!track) return null;
  const rect = track.getBoundingClientRect();
  return {
    visualLayer,
    rect: {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
    },
  };
}

/**
 * Exact hit first, otherwise snap vertically to the nearest visual layer within
 * 44px so releasing on a 1–2px track border or slightly above/below a narrow
 * track still moves the clip instead of failing silently.
 */
export function resolveVisualTrackWithVerticalSnap(
  clientX: number,
  clientY: number
): StoryboardVisualLayerTrackGeometry | null {
  const exact = storyboardVisualLayerAtDocumentPoint(clientX, clientY);
  if (exact) return exact;
  let best: StoryboardVisualLayerTrackGeometry | null = null;
  let bestDistance = 44;
  for (const track of Array.from(
    document.querySelectorAll<HTMLElement>("[data-storyboard-visual-layer]")
  )) {
    const visualLayer = Number(track.dataset.storyboardVisualLayer);
    const rect = track.getBoundingClientRect();
    if (
      !Number.isFinite(visualLayer) ||
      rect.width <= 0 ||
      clientX < rect.left ||
      clientX > rect.right
    ) {
      continue;
    }
    const distance =
      clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
    if (distance <= bestDistance) {
      bestDistance = distance;
      best = {
        visualLayer,
        rect: {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
        },
      };
    }
  }
  return best;
}

/**
 * Promise callbacks may outlive the Story that started them.  A key alone is
 * not enough here because A -> B -> A must not make the first A current again.
 */
export function createStoryboardAsyncSessionGuard(initialToken: symbol) {
  let committedToken = initialToken;
  return {
    commit(nextToken: symbol) {
      committedToken = nextToken;
    },
    isCurrent(candidate: symbol) {
      return candidate === committedToken;
    },
  };
}

/**
 * 把一次移动交给唯一命令，并保证失败一定被用户看见。
 *
 * 拖拽、外部拖放和键盘微调都走这里：它们各自只负责算出「哪个 clip、去哪一层、
 * 去哪一帧」，不再各自决定素材归属哪个镜头。
 */
export function submitVisualClipMove(input: {
  clipId: string;
  visualLayer: number;
  toStartFrame: number;
  onMoveVisualClip?: (move: {
    clipId: string;
    toTrackId: string;
    toStartFrame: number;
  }) => Promise<void>;
  isStorySessionCurrent?: () => boolean;
}): Promise<void> {
  const move = input.onMoveVisualClip;
  if (!move) return Promise.resolve();
  return move({
    clipId: input.clipId,
    toTrackId: visualTrackId(input.visualLayer),
    toStartFrame: Math.max(0, Math.round(input.toStartFrame)),
  }).catch((error: unknown) => {
    if (input.isStorySessionCurrent?.() === false) return;
    toast.error(error instanceof Error ? error.message : "素材没有移动成功");
  });
}

/**
 * 剪辑块自己渲染出来的起点像素。
 *
 * 一帧图片的抓取盒是固定 40px 并且 -translate-x-1/2 居中，所以它的
 * getBoundingClientRect().left 比真实帧位置左半个盒子。行内 left 像素才是
 * 渲染时用的那个真实起点，拿它当锚点还顺带免疫拖动过程中的横向滚动。
 */
export function clipAnchorPx(element: HTMLElement): number | null {
  const raw = element.style.left;
  if (!raw.endsWith("px")) return null;
  const px = Number.parseFloat(raw);
  return Number.isFinite(px) ? px : null;
}

/**
 * 拖拽提交的唯一出口。
 *
 * 像素 → (轨道, 绝对帧) 换算完就交给服务端命令，客户端不再决定素材归属哪个
 * 镜头、也不再算相对偏移。任何一步失败都必须让用户看见，不能像以前那样直接
 * return 掉，看上去就是「拖了没反应」。
 */
export function commitVisualClipDrag(input: {
  clipId: string;
  /** 抓取瞬间这个剪辑块渲染出来的起点像素；拿不到时回退到它的左边缘。 */
  startLeftPx: number | null;
  startRectLeft: number;
  startClientX: number;
  releaseClientX: number;
  releaseClientY: number;
  viewport: TimelineViewport;
  onMoveVisualClip?: (move: {
    clipId: string;
    toTrackId: string;
    toStartFrame: number;
  }) => Promise<void>;
  isStorySessionCurrent?: () => boolean;
  /** 命中哪条轨道。默认查真实 DOM；测试注入几何，好让换算本身可验证。 */
  resolveTrack?: (
    clientX: number,
    clientY: number
  ) => StoryboardVisualLayerTrackGeometry | null;
}): Promise<void> {
  const move = input.onMoveVisualClip;
  if (!move) return Promise.resolve();
  const resolveTrack =
    input.resolveTrack ?? storyboardVisualLayerAtDocumentPoint;
  const targetTrack = resolveTrack(input.releaseClientX, input.releaseClientY);
  if (!targetTrack || targetTrack.rect.width <= 0) {
    toast.error("没落在任何图层上，位置没有改变");
    return Promise.resolve();
  }
  // 保住抓取点：跟着走的是这个剪辑块自己的起点，不是鼠标。
  const startPx =
    input.startLeftPx ?? input.startRectLeft - targetTrack.rect.left;
  const movedPx = startPx + (input.releaseClientX - input.startClientX);
  return submitVisualClipMove({
    clipId: input.clipId,
    visualLayer: targetTrack.visualLayer,
    toStartFrame: pxToFrame(input.viewport, movedPx),
    onMoveVisualClip: move,
    isStorySessionCurrent: input.isStorySessionCurrent,
  });
}

export function useWindowPointerContinuation(input: {
  active: boolean;
  onMove: (event: PointerEvent) => void;
  onFinish: (event: PointerEvent) => void;
  onCancel: (event: PointerEvent) => void;
}) {
  const handlersRef = useRef(input);
  handlersRef.current = input;
  useEffect(() => {
    if (!input.active) return;
    const move = (event: PointerEvent) => handlersRef.current.onMove(event);
    const finish = (event: PointerEvent) => handlersRef.current.onFinish(event);
    const cancel = (event: PointerEvent) => handlersRef.current.onCancel(event);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [input.active]);
}

export type StoryboardMagneticJoin = {
  leftStableShotId: string;
  rightStableShotId: string;
  boundaryFrame: number;
};

export type StoryboardTransitionSeam = StoryboardMagneticJoin & {
  kind?: TimelineTransitionKind;
  disabledReason: string | null;
};

/** 右键落点附近（阈值帧内）、属于这个镜头的那条接缝。 */
export function seamNearFrame<T extends StoryboardMagneticJoin>(
  seams: readonly T[] | undefined,
  stableShotId: string,
  atFrame: number,
  thresholdFrames: number
): T | null {
  return (
    (seams ?? []).find(
      seam =>
        (seam.leftStableShotId === stableShotId ||
          seam.rightStableShotId === stableShotId) &&
        Math.abs(seam.boundaryFrame - atFrame) <= thresholdFrames
    ) ?? null
  );
}

export type StoryboardTimelineAnchor = {
  id: string;
  stableShotId: string;
  timelineFrame: number;
};

type StoryboardGroupPreview =
  | {
      kind: "ok";
      stableShotIds: string[];
      boundaryStableShotId: string | null;
    }
  | { kind: "blocked"; reason: string };

/** 镜头本身的增删由故事版看板提供，不走时间线那套接口。 */
export type StoryboardEditShotActions = {
  onInsertShotAfter?: (input: {
    shotNo: number;
    stableShotId: string;
  }) => Promise<void> | void;
  onDeleteShot?: (input: {
    shotNo: number;
    stableShotId: string;
  }) => Promise<void> | void;
  onUpdateShotFields?: (
    stableShotId: string,
    patch: Partial<Record<import("@shared/shotDirector").StoryShotEditableField, string>>
  ) => Promise<void>;
};

export type StoryboardEditShot = {
  timing: StoryboardTimingRow;
  shotLabel: string;
  shotNo: number;
  stableShotId: string;
  timelineItem: StoryTimelineItem | null;
  posterUrl: string | null;
  /** Optional story-arc metadata projected onto the timeline emotion curve. */
  storyArc?: {
    dialogue?: string | null;
    emotion?: string | null;
    beat?: string | null;
    emotionCharge?: string | null;
    emotionDelta?: string | null;
    mood?: string | null;
    intent?: string | null;
  };
  /** 当前主视频在成片里的真实来源范围，用来画出随时间变化的缩略帧。 */
  primaryFrameSource?: StoryboardEditFrameSource | null;
  /** 通过右键“抽帧”保存的时间线画面，显示在剪辑行上方的独立轨道。 */
  extractedFrames?: readonly {
    id: string;
    imageId: number;
    imageUrl: string;
    atMs: number;
  }[];
};

export function hasExternalVisualPayload(dataTransfer: DataTransfer): boolean {
  const types = Array.from(dataTransfer.types);
  return (
    types.includes("Files") ||
    types.includes(STORY_IMAGE_DRAG_MIME) ||
    types.includes(VIDEO_TAKE_DRAG_MIME)
  );
}

export function StoryboardEditTransport({
  timeline,
  totalMs,
}: {
  timeline: StoryboardBoardTimeline;
  totalMs?: number;
}) {
  const playheadMs = useTimelinePosition(timeline.position, timeline.playheadMs);
  const _ui = useDesktopUiText();
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
      aria-label={_ui("故事版走带控制")}
      data-testid="storyboard-edit-transport"
    >
      <button
        type="button"
        onClick={() => timeline.onSeek(0)}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
        aria-label={_ui("回到开头")}
        title={_ui("回到开头")}
      >
        <SkipBack className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={() => timeline.onTogglePlay(!timeline.isPlaying)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-rose-500/45 bg-rose-500/10 text-rose-600 transition hover:bg-rose-500/20"
        aria-label={timeline.isPlaying ? _ui("暂停") : _ui("播放")}
        title={timeline.isPlaying ? _ui("暂停") : _ui("播放")}
      >
        {timeline.isPlaying ? (
          <Pause className="h-6 w-6" />
        ) : (
          <Play className="h-6 w-6 fill-current" />
        )}
      </button>
      <span className="inline-flex shrink-0 items-baseline gap-0.5 font-mono text-[10px] font-semibold tabular-nums text-rose-600 whitespace-nowrap">
        <span>{totalMs != null ? formatTimelineTimecode(playheadMs) : formatStoryboardTimestamp(playheadMs)}</span>
        {totalMs != null ? (
          <>
            <span className="text-rose-400/70">/</span>
            <span data-testid="storyboard-total-duration" className="text-[10px] font-medium text-rose-500">
              {formatTimelineTimecode(totalMs)}
            </span>
          </>
        ) : null}
      </span>
    </span>
  );
}

/**
 * 画面轨之间（以及最上方）的插入缝。平时只占 6px，鼠标移上去或键盘聚焦时展开成
 * 一条整行宽的「+ 插入画面轨」，点一下就在这个位置新增一条空轨。
 * 不再常驻一条空白轨，也不用先找到某条轨道的右键菜单。
 */
export function StoryboardVisualLayerGap({
  at,
  disabled,
  onInsert,
}: {
  /** 新轨道插入后的层号；该层及以上的轨道整体上移一层。 */
  at: number;
  disabled: boolean;
  onInsert: (at: number) => void;
}) {
  const _ui = useDesktopUiText();
  const label = _ui("在此插入画面轨");
  return (
    <div
      role="cell"
      data-testid={`storyboard-visual-layer-gap-${at + 1}`}
      style={{ gridColumn: "1 / -1" }}
      className="group/gap pointer-events-none relative z-20 h-0 overflow-visible"
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={label}
        title={label}
        onClick={() => onInsert(at)}
        className="pointer-events-auto sticky left-0 flex h-2 w-12 -translate-y-1/2 items-center justify-start gap-1 overflow-hidden rounded-[2px] border border-dashed border-transparent pl-1.5 text-[10px] leading-none text-transparent transition-all hover:h-5 hover:w-36 hover:border-primary/50 hover:bg-background/95 hover:text-primary focus-visible:h-5 focus-visible:w-36 focus-visible:border-primary/50 focus-visible:bg-background/95 focus-visible:text-primary focus-visible:outline-none disabled:pointer-events-none"
      >
        <Plus className="h-3 w-3" aria-hidden />
        {label}
      </button>
    </div>
  );
}

/**
 * 拖动画面素材时才在最上方浮现的新建画面轨投放区。
 * 使用零高度占位行 + 向上浮层，出现与消失都不会把已有轨道往下推，避免拖动过程中指针偏移。
 */
export function StoryboardVisualLayerDropZone({
  targetLayer,
  columnSpan,
  viewport,
  totalMs,
  timeline,
  shots,
  onSelectShot,
  onDropComplete,
}: {
  targetLayer: number;
  columnSpan: number;
  viewport: TimelineViewport;
  totalMs: number;
  timeline: StoryboardBoardTimeline;
  shots: readonly StoryboardEditShot[];
  onSelectShot: (shotNo: number) => void;
  onDropComplete?: () => void;
}) {
  const _ui = useDesktopUiText();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const isCurrentStorySession = () =>
    timeline.isStorySessionCurrent?.() !== false;
  return (
    <>
      <div
        role="rowheader"
        className="sticky left-0 z-[60] h-0 overflow-visible p-0"
      >
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-9 items-center gap-1.5 border-b border-r border-primary/60 bg-background/95 px-2 text-[11px] font-medium text-primary shadow-sm backdrop-blur-sm">
          <span className="rounded-sm bg-primary/15 px-1.5 py-0.5 font-mono font-semibold text-primary">
            V{targetLayer + 1}
          </span>
          <span className="truncate">{_ui("新建画面轨")}</span>
        </div>
      </div>
      <div
        role="cell"
        className="relative z-[60] h-0 overflow-visible p-0"
        style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}
      >
        <div
          ref={trackRef}
          data-testid="storyboard-new-visual-layer-drop"
          data-storyboard-visual-layer={targetLayer}
          aria-label={_ui("拖到这里新建画面轨")}
          className={`absolute inset-x-0 bottom-0 flex h-9 items-center rounded-[2px] border border-dashed px-3 text-[11px] font-medium backdrop-blur-sm transition-colors ${
            dragOver
              ? "border-primary bg-primary/20 text-primary"
              : "border-primary/65 bg-background/90 text-primary"
          }`}
          onDragOver={event => {
            if (
              timeline.onPlaceExternalVisual &&
              hasExternalVisualPayload(event.dataTransfer)
            ) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setDragOver(true);
              return;
            }
            if (
              !event.dataTransfer.types.includes(
                STORYBOARD_IMAGE_CLIP_DRAG_MIME
              ) &&
              !event.dataTransfer.types.includes(
                STORYBOARD_VIDEO_CLIP_DRAG_MIME
              ) &&
              !event.dataTransfer.types.includes(STORYBOARD_SHOT_DRAG_MIME)
            )
              return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={event => {
            setDragOver(false);
            const rect = trackRef.current?.getBoundingClientRect();
            if (!rect || rect.width <= 0) return;
            const targetMs = Math.max(
              0,
              Math.min(totalMs, pxToMs(viewport, event.clientX - rect.left))
            );
            const targetFrame = Math.round((targetMs * 30) / 1000);
            if (
              timeline.onPlaceExternalVisual &&
              hasExternalVisualPayload(event.dataTransfer)
            ) {
              event.preventDefault();
              event.stopPropagation();
              onDropComplete?.();
              void timeline
                .onPlaceExternalVisual(event.dataTransfer, targetFrame, targetLayer)
                .then(result => {
                  if (isCurrentStorySession()) onSelectShot(result.shotNo);
                })
                .catch(error => {
                  if (!isCurrentStorySession()) return;
                  toast.error(
                    error instanceof Error ? error.message : "素材落位失败"
                  );
                });
              return;
            }
            const imagePayload = event.dataTransfer.getData(
              STORYBOARD_IMAGE_CLIP_DRAG_MIME
            );
            if (imagePayload && timeline.onMoveVisualClip) {
              event.preventDefault();
              event.stopPropagation();
              onDropComplete?.();
              const parsed = JSON.parse(imagePayload) as { clipId: string };
              submitVisualClipMove({
                clipId: imageClipId(parsed.clipId),
                visualLayer: targetLayer,
                toStartFrame: targetFrame,
                onMoveVisualClip: timeline.onMoveVisualClip,
                isStorySessionCurrent: timeline.isStorySessionCurrent,
              });
              return;
            }
            const videoPayload = event.dataTransfer.getData(
              STORYBOARD_VIDEO_CLIP_DRAG_MIME
            );
            if (videoPayload && timeline.onMoveVisualClip) {
              event.preventDefault();
              event.stopPropagation();
              onDropComplete?.();
              const parsed = JSON.parse(videoPayload) as { clipId: string };
              submitVisualClipMove({
                clipId: videoClipId(parsed.clipId),
                visualLayer: targetLayer,
                toStartFrame: targetFrame,
                onMoveVisualClip: timeline.onMoveVisualClip,
                isStorySessionCurrent: timeline.isStorySessionCurrent,
              });
              return;
            }
            const stableShotId = event.dataTransfer.getData(
              STORYBOARD_SHOT_DRAG_MIME
            );
            const sourceShot = shots.find(
              shot => shot.stableShotId === stableShotId
            );
            if (sourceShot && timeline.onMoveVisualClip) {
              event.preventDefault();
              event.stopPropagation();
              onDropComplete?.();
              submitVisualClipMove({
                clipId: shotClipId(stableShotId),
                visualLayer: targetLayer,
                toStartFrame: targetFrame,
                onMoveVisualClip: timeline.onMoveVisualClip,
                isStorySessionCurrent: timeline.isStorySessionCurrent,
              });
            }
          }}
        >
          <Plus className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {_ui("拖到这里新建画面轨")}（V{targetLayer + 1}）
        </div>
      </div>
    </>
  );
}

/** 行首保持纯标签；切割和提帧仍保留在右键菜单与 S / F 快捷键里。 */
export function StoryboardVisualLayerHeader({
  visualLayer,
  hidden,
  onToggleHidden,
  onAddAbove,
  onAddBelow,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  canDelete,
  onDelete,
  onDropLayer,
}: {
  visualLayer: number;
  hidden: boolean;
  onToggleHidden: () => void;
  onAddAbove: () => void;
  onAddBelow: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canDelete: boolean;
  onDelete: () => void;
  onDropLayer: (sourceLayer: number) => void;
}) {
  const _ui = useDesktopUiText();
  const [menuOpen, setMenuOpen] = useState(false);
  const rail = useTrackHeaderRail();
  useTrackHeaderRailPin(menuOpen);
  const expanded = rail.expanded;
  const layerLabel = _ui("画面 Video");
  return (
    <div
      role="rowheader"
      data-testid={`storyboard-visual-header-${visualLayer + 1}`}
      data-storyboard-header-rail="true"
      data-header-expanded={expanded ? "true" : "false"}
      className={`sticky left-0 min-w-0 border-b border-r text-[11px] font-medium text-muted-foreground ${
        expanded ? "z-50" : "z-20"
      }`}
      style={{
        borderColor: "color-mix(in srgb, var(--panel-border) 62%, transparent)",
        background: "var(--background)",
      }}
      onPointerEnter={rail.onPointerEnter}
      onPointerLeave={rail.onPointerLeave}
      onFocusCapture={rail.onFocusCapture}
      onBlurCapture={rail.onBlurCapture}
      onDragOver={event => {
        if (
          !event.dataTransfer.types.includes(STORYBOARD_VISUAL_LAYER_DRAG_MIME)
        )
          return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={event => {
        const value = event.dataTransfer.getData(
          STORYBOARD_VISUAL_LAYER_DRAG_MIME
        );
        if (!value) return;
        event.preventDefault();
        onDropLayer(Number(value));
      }}
    >
      <div
        className={`absolute inset-y-0 left-0 flex items-center gap-0.5 border-r transition-[width,box-shadow] duration-150 ${
          expanded
            ? "w-[176px] px-1.5 py-0.5 shadow-md"
            : "w-12 justify-center overflow-hidden px-1 py-0.5"
        }`}
        style={{
          borderColor: expanded
            ? "color-mix(in srgb, var(--panel-border) 72%, transparent)"
            : "transparent",
          background: "var(--background)",
        }}
      >
        <div
          className={`flex min-w-0 items-center gap-0.5 ${
            expanded ? "flex-1" : "justify-center"
          }`}
        >
          <span
            draggable
            onDragStart={event => {
              event.dataTransfer.setData(
                STORYBOARD_VISUAL_LAYER_DRAG_MIME,
                String(visualLayer)
              );
              event.dataTransfer.effectAllowed = "move";
            }}
            className="flex shrink-0 cursor-grab items-center gap-0.5 active:cursor-grabbing"
            title={_ui("拖动可调整整层顺序")}
          >
            <GripVertical
              className={`h-3 w-3 shrink-0 ${expanded ? "" : "hidden"}`}
            />
            <span className="font-mono text-[10px] font-medium text-muted-foreground">
              V{visualLayer + 1}
            </span>
          </span>
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={`min-w-0 flex-1 items-center gap-0.5 py-1 text-left hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${
                  expanded ? "flex opacity-100" : "sr-only"
                }`}
                aria-label={_ui("视觉层 {0} 排列控制", [visualLayer + 1])}
              >
                <span className="truncate whitespace-nowrap text-[10px]">{layerLabel}</span>
                <ChevronDown className="size-3 shrink-0" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="z-[110] w-56 bg-[var(--background)] p-1 text-foreground">
              {[
                { label: "在上方插入图层 / Add above", icon: Plus, action: onAddAbove, disabled: false, ariaLabel: _ui("在上方插入图层") },
                { label: "在下方插入图层 / Add below", icon: Plus, action: onAddBelow, disabled: false, ariaLabel: _ui("在下方插入图层") },
                { label: "整层上移 / Move up", icon: ArrowUp, action: onMoveUp, disabled: !canMoveUp, ariaLabel: _ui("视觉层 {0} 上移", [visualLayer + 1]) },
                { label: "整层下移 / Move down", icon: ArrowDown, action: onMoveDown, disabled: !canMoveDown, ariaLabel: _ui("视觉层 {0} 下移", [visualLayer + 1]) },
              ].map(item => <button key={item.label} type="button" disabled={item.disabled}
                onClick={() => { setMenuOpen(false); item.action(); }}
                aria-label={item.ariaLabel}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30">
                <item.icon className="size-3.5 shrink-0" />{_ui(item.label)}
              </button>)}
              <button type="button" disabled={!canDelete} onClick={() => { setMenuOpen(false); onDelete(); }}
                aria-label={_ui("删除视觉层 {0}", [visualLayer + 1])}
                title={canDelete ? _ui("删除图层；非空层会先确认并把素材合并到相邻层") : _ui("至少保留两条画面轨，这条删不掉")}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-xs text-destructive hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30">
                <Trash2 className="size-3.5 shrink-0" />{_ui("删除图层 / Delete track")}
              </button>
            </PopoverContent>
          </Popover>
          <button
            type="button"
            className={`size-5 shrink-0 items-center justify-center rounded-sm transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring ${
              expanded ? "flex opacity-100" : "sr-only"
            }`}
            onClick={onToggleHidden}
            aria-label={_ui("{0}视觉层 {1}", [hidden ? _ui("显示") : _ui("隐藏"), visualLayer + 1])}
            title={_ui("{0}视觉层 {1}", [hidden ? _ui("显示") : _ui("隐藏"), visualLayer + 1])}
          >
            {hidden ? (
              <EyeOff className="h-3 w-3" />
            ) : (
              <Eye className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            data-testid={`storyboard-visual-header-delete-${visualLayer + 1}`}
            className={`size-5 shrink-0 items-center justify-center rounded-sm text-destructive transition hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring ${
              expanded ? "flex opacity-100" : "sr-only"
            }`}
            onClick={onDelete}
            aria-label={_ui("删除视觉层 {0}", [visualLayer + 1])}
            title={
              canDelete
                ? _ui("删除图层；非空层会先确认并把素材合并到相邻层")
                : _ui("至少保留两条画面轨，这条删不掉")
            }
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

export type VisualPasteMenuState = {
  clientX: number;
  clientY: number;
  timelineFrame: number;
  visualLayer: number;
};

export type VisualObjectMenuState = {
  object: VisualObjectRef;
  clientX: number;
  clientY: number;
  timelineFrame?: number;
  visualLayer?: number;
};

type MenuState = {
  shot: StoryboardEditShot;
  atMs: number;
  clientX: number;
  clientY: number;
  magneticJoin: StoryboardMagneticJoin | null;
  transitionSeam: StoryboardTransitionSeam | null;
};

const FRAME_THUMBNAIL_WIDTH_PX = 40;
/** 所有画面层统一行高：44px（2.75rem），缩略图自 0.25rem 起、高 2rem（32px），镜头块撑满固定行高。 */
const VISUAL_TRACK_BASE_REM = 2.75;
const FRAME_THUMBNAIL_TOP_REM = 0.25;

/** 所有画面层共用的镜头修剪（左/右边缘与磁吸边界滚动）。 */
export function useStoryboardShotTrim({
  shots,
  timeline,
  viewport,
  trackRef,
  onStatusMessage,
  isCurrentStorySession,
}: {
  shots: readonly StoryboardEditShot[];
  timeline: StoryboardBoardTimeline;
  viewport: TimelineViewport;
  trackRef: RefObject<HTMLDivElement | null>;
  onStatusMessage?: (message: string | null) => void;
  isCurrentStorySession: () => boolean;
}) {
  const trimStartRef = useRef<{
    clientX: number;
    baseDurationMs: number;
    maxDurationMs?: number;
    edge: "start" | "end";
    shotNo: number;
    stableShotId: string;
    startFrame: number;
    durationFrames: number;
    rollingJoin: StoryboardMagneticJoin | null;
    rollingLeftStartFrame: number | null;
    rollingRightEndFrame: number | null;
  } | null>(null);
  const [draftTrim, setDraftTrim] = useState<{
    stableShotId: string;
    durationMs: number;
    edge: "start" | "end";
  } | null>(null);
  const [draftRollingJoin, setDraftRollingJoin] = useState<
    | (StoryboardMagneticJoin & {
        requestedBoundaryFrame: number;
        leftStartFrame: number;
        rightEndFrame: number;
      })
    | null
  >(null);

  const startTrim = (
    event: ReactPointerEvent<HTMLButtonElement>,
    shot: StoryboardEditShot,
    edge: "start" | "end"
  ) => {
    if (event.button !== 0 || timeline.writePending) return;
    event.preventDefault();
    event.stopPropagation();
    if (!trackRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    timeline.onTogglePlay(false);
    const rollingJoin = timeline.onRollTimelineJoin
      ? ((timeline.magneticJoins ?? []).find(join =>
          edge === "end"
            ? join.leftStableShotId === shot.stableShotId
            : join.rightStableShotId === shot.stableShotId
        ) ?? null)
      : null;
    const rollingLeft = rollingJoin
      ? shots.find(item => item.stableShotId === rollingJoin.leftStableShotId)
      : null;
    const rollingRight = rollingJoin
      ? shots.find(item => item.stableShotId === rollingJoin.rightStableShotId)
      : null;
    trimStartRef.current = {
      clientX: event.clientX,
      baseDurationMs: shot.timing.durationMs,
      maxDurationMs: edge === "start" ? shot.timing.endMs : undefined,
      edge,
      shotNo: shot.shotNo,
      stableShotId: shot.stableShotId,
      startFrame: shot.timing.startFrame,
      durationFrames: shot.timing.durationFrames,
      rollingJoin,
      rollingLeftStartFrame: rollingLeft?.timing.startFrame ?? null,
      rollingRightEndFrame:
        rollingRight == null
          ? null
          : rollingRight.timing.startFrame + rollingRight.timing.durationFrames,
    };
    if (rollingJoin && rollingLeft && rollingRight) {
      setDraftTrim(null);
      setDraftRollingJoin({
        ...rollingJoin,
        requestedBoundaryFrame: rollingJoin.boundaryFrame,
        leftStartFrame: rollingLeft.timing.startFrame,
        rightEndFrame:
          rollingRight.timing.startFrame + rollingRight.timing.durationFrames,
      });
    } else {
      setDraftRollingJoin(null);
      setDraftTrim({
        stableShotId: shot.stableShotId,
        durationMs: shot.timing.durationMs,
        edge,
      });
    }
  };

  const moveTrim = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = trimStartRef.current;
    if (!start) return;
    if (
      start.rollingJoin &&
      start.rollingLeftStartFrame != null &&
      start.rollingRightEndFrame != null
    ) {
      setDraftRollingJoin({
        ...start.rollingJoin,
        requestedBoundaryFrame: storyboardRollingBoundaryFrame({
          baseBoundaryFrame: start.rollingJoin.boundaryFrame,
          leftStartFrame: start.rollingLeftStartFrame,
          rightEndFrame: start.rollingRightEndFrame,
          startClientX: start.clientX,
          currentClientX: event.clientX,
          viewport,
        }),
        leftStartFrame: start.rollingLeftStartFrame,
        rightEndFrame: start.rollingRightEndFrame,
      });
      return;
    }
    setDraftTrim({
      stableShotId: start.stableShotId,
      durationMs: storyboardTrimmedDurationMs({
        baseDurationMs: start.baseDurationMs,
        viewport,
        deltaPx: event.clientX - start.clientX,
        edge: start.edge,
        maxDurationMs: start.maxDurationMs,
      }),
      edge: start.edge,
    });
  };

  const endTrim = async (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = trimStartRef.current;
    trimStartRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const trim =
      start && !start.rollingJoin
        ? {
            stableShotId: start.stableShotId,
            durationMs: storyboardTrimmedDurationMs({
              baseDurationMs: start.baseDurationMs,
              viewport,
              deltaPx: event.clientX - start.clientX,
              edge: start.edge,
              maxDurationMs: start.maxDurationMs,
            }),
            edge: start.edge,
          }
        : draftTrim;
    const rolling =
      start?.rollingJoin &&
      start.rollingLeftStartFrame != null &&
      start.rollingRightEndFrame != null
        ? {
            ...start.rollingJoin,
            requestedBoundaryFrame: storyboardRollingBoundaryFrame({
              baseBoundaryFrame: start.rollingJoin.boundaryFrame,
              leftStartFrame: start.rollingLeftStartFrame,
              rightEndFrame: start.rollingRightEndFrame,
              startClientX: start.clientX,
              currentClientX: event.clientX,
              viewport,
            }),
            leftStartFrame: start.rollingLeftStartFrame,
            rightEndFrame: start.rollingRightEndFrame,
          }
        : draftRollingJoin;
    if (
      start?.rollingJoin &&
      rolling &&
      rolling.requestedBoundaryFrame !== start.rollingJoin.boundaryFrame
    ) {
      try {
        const result = await timeline.onRollTimelineJoin?.({
          leftStableShotId: rolling.leftStableShotId,
          rightStableShotId: rolling.rightStableShotId,
          boundaryFrame: rolling.boundaryFrame,
          requestedBoundaryFrame: rolling.requestedBoundaryFrame,
        });
        if (!isCurrentStorySession()) return;
        if (result && !result.applied && result.reason) {
          onStatusMessage?.(result.reason);
        }
      } finally {
        if (isCurrentStorySession()) setDraftRollingJoin(null);
      }
      return;
    }
    if (!start || !trim || trim.durationMs === start.baseDurationMs) {
      setDraftTrim(null);
      setDraftRollingJoin(null);
      return;
    }
    try {
      if (timeline.onTrimTimelineEdge) {
        const result = await timeline.onTrimTimelineEdge({
          stableShotId: start.stableShotId,
          edge: start.edge,
          requestedBoundaryFrame: storyboardTrimmedBoundaryFrame({
            startFrame: start.startFrame,
            durationFrames: start.durationFrames,
            edge: start.edge,
            newDurationMs: trim.durationMs,
          }),
        });
        if (!isCurrentStorySession()) return;
        if (!result.applied && result.reason) onStatusMessage?.(result.reason);
        return;
      }
      await timeline.onTrimShotDuration({
        shotNo: start.shotNo,
        stableShotId: start.stableShotId,
        durationMs: trim.durationMs,
      });
    } finally {
      if (isCurrentStorySession()) {
        setDraftTrim(null);
        setDraftRollingJoin(null);
      }
    }
  };

  const cancelTrim = () => {
    trimStartRef.current = null;
    setDraftTrim(null);
    setDraftRollingJoin(null);
  };

  const shotGeometry = (
    shot: StoryboardEditShot,
    leftPx: number,
    widthPx: number
  ) => {
    const trimming =
      draftTrim?.stableShotId === shot.stableShotId ? draftTrim : null;
    const rollingSide =
      draftRollingJoin?.leftStableShotId === shot.stableShotId
        ? "left"
        : draftRollingJoin?.rightStableShotId === shot.stableShotId
          ? "right"
          : null;
    const rollingDurationFrames =
      rollingSide === "left" && draftRollingJoin
        ? draftRollingJoin.requestedBoundaryFrame -
          draftRollingJoin.leftStartFrame
        : rollingSide === "right" && draftRollingJoin
          ? draftRollingJoin.rightEndFrame -
            draftRollingJoin.requestedBoundaryFrame
          : null;
    const durationMs =
      rollingDurationFrames == null
        ? (trimming?.durationMs ?? shot.timing.durationMs)
        : (rollingDurationFrames * 1000) / 30;
    const drawnWidthPx = msToPx(viewport, durationMs);
    const drawnLeftPx =
      rollingSide === "right" && draftRollingJoin
        ? frameToPx(viewport, draftRollingJoin.requestedBoundaryFrame)
        : trimming?.edge === "start"
          ? leftPx + widthPx - drawnWidthPx
          : leftPx;
    return { durationMs, drawnLeftPx, drawnWidthPx };
  };

  return { draftTrim, startTrim, moveTrim, endTrim, cancelTrim, shotGeometry };
}

/**
 * 所有画面层（V1 及以上）共用的故事镜头剪辑块：统一缩略图条、底部标签、选中态、
 * 锚点标记与左右修剪/顶部六点抓手。
 */
export function StoryboardShotBlock({
  shot,
  visualLayer,
  drawnLeftPx,
  drawnWidthPx,
  durationMs,
  selected,
  selectedVisualObject,
  batchSelected,
  dropTarget,
  anchors,
  timeline,
  singleMoveEnabled,
  groupEnabled,
  pointerClipMove,
  pointerTransform,
  testId,
  filmstripTestIdMode,
  title,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture,
  onClick,
  onKeyDown,
  onContextMenu,
  onDragOver,
  onDragLeave,
  onDrop,
  onSelectVisualObject,
  onNudgeVisualClip,
  onOpenObjectMenu,
  onStartTrim,
  onMoveTrim,
  onEndTrim,
  onCancelTrim,
  gripProps,
}: {
  shot: StoryboardEditShot;
  visualLayer: number;
  drawnLeftPx: number;
  drawnWidthPx: number;
  durationMs: number;
  selected: boolean;
  selectedVisualObject?: VisualObjectRef | null;
  batchSelected: boolean;
  dropTarget: boolean;
  anchors: readonly StoryboardTimelineAnchor[];
  timeline: StoryboardBoardTimeline;
  singleMoveEnabled: boolean;
  groupEnabled: boolean;
  pointerClipMove?: boolean;
  pointerTransform?: string;
  testId: string;
  filmstripTestIdMode: "v1" | "upper";
  title: string;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onLostPointerCapture?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onClick?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onDragOver?: (event: ReactDragEvent<HTMLDivElement>) => void;
  onDragLeave?: (event: ReactDragEvent<HTMLDivElement>) => void;
  onDrop?: (event: ReactDragEvent<HTMLDivElement>) => void;
  onSelectVisualObject: (
    object: VisualObjectRef,
    target: HTMLElement,
    followShot?: boolean
  ) => void;
  onNudgeVisualClip: (input: {
    clipId: string;
    startVisualLayer: number;
    deltaVisualLayers: number;
    startFrame: number;
    deltaFrames: number;
  }) => void;
  onOpenObjectMenu: (menu: VisualObjectMenuState) => void;
  onStartTrim: (
    event: ReactPointerEvent<HTMLButtonElement>,
    shot: StoryboardEditShot,
    edge: "start" | "end"
  ) => void;
  onMoveTrim: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onEndTrim: (event: ReactPointerEvent<HTMLButtonElement>) => Promise<void> | void;
  onCancelTrim: () => void;
  gripProps: {
    draggable: boolean;
    onDragStart?: (event: ReactDragEvent<HTMLButtonElement>) => void;
    onDragEnd?: (event: ReactDragEvent<HTMLButtonElement>) => void;
    onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onPointerMove?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onPointerUp?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onPointerCancel?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onLostPointerCapture?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  };
}) {
  const _ui = useDesktopUiText();
  const segments = storyboardEditSegments({
    durationMs,
    label: shot.shotLabel,
    visualClips: (shot.timelineItem?.visualClips ?? []).filter(clip =>
      isBookPacingVisualClip(clip)
        ? true
        : visualLayer === 0 && storyboardOwnedClipVisualLayer(clip) === 0
    ),
    visualClipsReplacePrimary: shot.timelineItem?.visualClipsReplacePrimary,
  });

  return (
    <div
      tabIndex={0}
      className={`absolute bottom-0 top-0 overflow-visible rounded-[2px] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        pointerClipMove ? "touch-none cursor-grab active:cursor-grabbing" : ""
      } ${selected ? "z-20 border-primary ring-1 ring-primary" : "z-10 border-white/40"} ${
        dropTarget ? "outline-dashed outline-2 outline-primary" : ""
      }`}
      style={{
        left: drawnLeftPx,
        width: drawnWidthPx,
        transform: pointerTransform,
      }}
      title={title}
      data-pointer-clip-move={pointerClipMove ? "true" : undefined}
      data-visual-clip-move-target="true"
      data-visual-object-type="story-shot"
      data-visual-object-id={shot.stableShotId}
      data-batch-selected={batchSelected || undefined}
      aria-selected={selected || batchSelected}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+F10 ContextMenu"
      aria-label={_ui("{0} 视频剪辑，方向键左右移动、上下换层，按住 Shift 加速", [shot.shotLabel])}
      data-testid={testId}
      data-storyboard-edit-shot-no={shot.shotNo}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostPointerCapture}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {segments.map(segment => {
        const segmentDurationMs = durationMs * (segment.widthPct / 100);
        const source: StoryboardEditFrameSource | null = segment.clip
          ? {
              takeId: segment.clip.takeId,
              rangeId: segment.clip.rangeId,
              sourceStartSec: segment.clip.sourceStartSec,
              sourceEndSec: segment.clip.sourceEndSec,
              reverse: segment.clip.effects?.reverse,
            }
          : (shot.primaryFrameSource ?? null);
        const frameUrls = storyboardEditFilmstripFrameUrls({
          source,
          durationMs: segmentDurationMs,
        });
        const filmstripTestId =
          filmstripTestIdMode === "upper" && segment.kind === "primary"
            ? `storyboard-upper-shot-filmstrip-${shot.stableShotId}`
            : `storyboard-edit-filmstrip-${shot.stableShotId}-${segment.id}`;
        const isStandaloneClip = Boolean(
          segment.clip && !isBookPacingVisualClip(segment.clip)
        );
        const clipKey = isStandaloneClip
          ? `owned-video-clip:${shot.stableShotId}:${segment.clip!.id}`
          : null;
        const clipBatchSelected = Boolean(
          clipKey && timeline.multipleSelectedKeys?.has(clipKey)
        );
        const clipSelected = Boolean(
          isStandaloneClip &&
            selectedVisualObject?.type === "owned-video-clip" &&
            selectedVisualObject.ownerStableShotId === shot.stableShotId &&
            selectedVisualObject.clipId === segment.clip!.id
        );
        return (
          <span
            key={segment.id}
            className={`absolute bottom-0 top-0 overflow-hidden ${
              !isStandaloneClip
                ? "bg-emerald-500/25"
                : "border-l border-white/40 bg-sky-500/45"
            }`}
            style={{
              left: `${segment.leftPct}%`,
              width: `${segment.widthPct}%`,
            }}
          >
            <StoryboardEditFilmstrip
              frameUrls={frameUrls}
              posterUrl={segment.kind === "primary" ? shot.posterUrl : null}
              testId={filmstripTestId}
            />
            {isStandaloneClip && segment.clip ? (
              <>
                {segment.clip.label.trim() ? (
                  <span className="pointer-events-none absolute left-1 top-0.5 z-20 max-w-[calc(100%-8px)] truncate rounded bg-black/65 px-1 py-px font-mono text-[8px] leading-tight text-white">
                    {segment.clip.label.trim()}
                  </span>
                ) : null}
                <button
                type="button"
                className={`absolute inset-0 min-w-6 rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  clipSelected || clipBatchSelected
                    ? "z-20 border border-primary ring-1 ring-primary"
                    : "z-10"
                }`}
                data-visual-object-type="owned-video-clip"
                data-visual-object-id={segment.clip.id}
                data-visual-owner={shot.stableShotId}
                data-batch-selected={clipBatchSelected || undefined}
                aria-selected={clipBatchSelected || clipSelected}
                aria-label={_ui("{0}，视频片段", [segment.clip.label])}
                aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+F10 ContextMenu"
                data-visual-clip-move-target="true"
                onPointerDown={event => {
                  event.stopPropagation();
                  if (event.button !== 0) return;
                  onSelectVisualObject(
                    {
                      type: "owned-video-clip",
                      clipId: segment.clip!.id,
                      ownerStableShotId: shot.stableShotId,
                    },
                    event.currentTarget
                  );
                }}
                draggable={Boolean(timeline.onMoveVisualClip)}
                onDragStart={event => {
                  event.stopPropagation();
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData(
                    STORYBOARD_VIDEO_CLIP_DRAG_MIME,
                    JSON.stringify({ clipId: segment.clip!.id })
                  );
                }}
                onClick={event => {
                  event.stopPropagation();
                  timeline.onTogglePlay(false);
                  onSelectVisualObject(
                    {
                      type: "owned-video-clip",
                      clipId: segment.clip!.id,
                      ownerStableShotId: shot.stableShotId,
                    },
                    event.currentTarget
                  );
                }}
                onContextMenu={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  onSelectVisualObject(
                    {
                      type: "owned-video-clip",
                      clipId: segment.clip!.id,
                      ownerStableShotId: shot.stableShotId,
                    },
                    event.currentTarget
                  );
                  onOpenObjectMenu({
                    object: {
                      type: "owned-video-clip",
                      clipId: segment.clip!.id,
                      ownerStableShotId: shot.stableShotId,
                    },
                    clientX: event.clientX,
                    clientY: event.clientY,
                  });
                }}
                onKeyDown={event => {
                  if (
                    storyboardVisualClipArrowMove({
                      event,
                      onMove: (deltaFrames, deltaVisualLayers) => {
                        onNudgeVisualClip({
                          clipId: videoClipId(segment.clip!.id),
                          startVisualLayer: visualLayer,
                          deltaVisualLayers,
                          startFrame:
                            shot.timing.startFrame +
                            Math.round(
                              ((segment.clip!.offsetMs ?? 0) * 30) / 1000
                            ),
                          deltaFrames,
                        });
                      },
                    })
                  )
                    return;
                  if (
                    !(
                      event.key === "ContextMenu" ||
                      (event.shiftKey && event.key === "F10")
                    )
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  onSelectVisualObject(
                    {
                      type: "owned-video-clip",
                      clipId: segment.clip!.id,
                      ownerStableShotId: shot.stableShotId,
                    },
                    event.currentTarget
                  );
                  const rect = event.currentTarget.getBoundingClientRect();
                  onOpenObjectMenu({
                    object: {
                      type: "owned-video-clip",
                      clipId: segment.clip!.id,
                      ownerStableShotId: shot.stableShotId,
                    },
                    clientX: rect.left + rect.width / 2,
                    clientY: rect.top + rect.height / 2,
                  });
                }}
              />
              </>
            ) : null}
          </span>
        );
      })}
      {anchors
        .filter(anchor => anchor.stableShotId === shot.stableShotId)
        .map(anchor => {
          const localPct =
            shot.timing.durationFrames > 0
              ? ((anchor.timelineFrame - shot.timing.startFrame) /
                  shot.timing.durationFrames) *
                100
              : 0;
          if (localPct < 0 || localPct > 100) return null;
          return (
            <span
              key={anchor.id}
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 top-0 z-30 w-0.5 bg-amber-400"
              style={{ left: `${localPct}%` }}
              data-testid={`storyboard-edit-shot-anchor-${anchor.id}`}
            />
          );
        })}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex h-4 items-end justify-center bg-gradient-to-t from-black/70 to-transparent px-1 pb-0.5 font-mono text-[8px] leading-none text-white drop-shadow-sm">
        <span className="truncate">
          {shot.shotLabel}
          {shot.timing.anchorFrames.length > 0 ? _ui(" · 锁") : ""}
        </span>
      </span>
      {selected ? (
        <>
          <button
            type="button"
            onPointerDown={event => onStartTrim(event, shot, "start")}
            onPointerMove={onMoveTrim}
            onPointerUp={event => void onEndTrim(event)}
            onPointerCancel={onCancelTrim}
            className={`absolute bottom-0 left-0 top-0 z-20 ${drawnWidthPx < 28 ? "w-1" : "w-2"} cursor-ew-resize touch-none bg-primary/70`}
            aria-label={_ui("拖动左边缘修剪 {0} 的时长", [shot.shotLabel])}
            title={_ui("拖动左边缘修剪时长 · 当前 {0}s", [
              (durationMs / 1000).toFixed(1),
            ])}
            data-testid={`storyboard-edit-trim-start-${shot.stableShotId}`}
          />
          <button
            type="button"
            draggable={gripProps.draggable}
            onDragStart={gripProps.onDragStart}
            onDragEnd={gripProps.onDragEnd}
            onPointerDown={gripProps.onPointerDown}
            onPointerMove={gripProps.onPointerMove}
            onPointerUp={gripProps.onPointerUp}
            onPointerCancel={gripProps.onPointerCancel}
            onLostPointerCapture={gripProps.onLostPointerCapture}
            disabled={timeline.writePending === true}
            className="absolute -top-4 left-1/2 z-30 flex h-4 w-8 -translate-x-1/2 cursor-grab touch-none items-center justify-center rounded-t-[2px] bg-primary/70 text-[var(--background)] shadow-sm active:cursor-grabbing disabled:cursor-wait"
            aria-label={
              singleMoveEnabled
                ? _ui(
                    "拖动只移动 {0}；按住 Shift 拖动才整体移动连续镜头；改顺序用 ⌥← / ⌥→ 或右键菜单",
                    [shot.shotLabel]
                  )
                : groupEnabled
                  ? _ui(
                      "拖动 {0} 整体移动它和同侧连续的镜头；改顺序用 ⌥← / ⌥→ 或右键菜单",
                      [shot.shotLabel]
                    )
                  : _ui("拖动 {0} 调整镜头顺序", [shot.shotLabel])
            }
            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
            title={
              singleMoveEnabled
                ? _ui(
                    "拖动：只移动这一镜 · Shift+拖动：整体移动连续镜头 · 改顺序用 ⌥← / ⌥→"
                  )
                : groupEnabled
                  ? _ui(
                      "向左/向右拖：整体移动这一镜和同侧连续的镜头，遇到锚定镜头为止 · 改顺序用 ⌥← / ⌥→"
                    )
                  : _ui("拖到别的镜头上改顺序 · ⌥← / ⌥→")
            }
            data-testid={
              groupEnabled
                ? `storyboard-edit-group-grip-${shot.stableShotId}`
                : `storyboard-edit-reorder-${shot.stableShotId}`
            }
          >
            <GripVertical className="h-2.5 w-2.5" />
          </button>
          <button
            type="button"
            onPointerDown={event => onStartTrim(event, shot, "end")}
            onPointerMove={onMoveTrim}
            onPointerUp={event => void onEndTrim(event)}
            onPointerCancel={onCancelTrim}
            className={`absolute bottom-0 right-0 top-0 z-10 ${drawnWidthPx < 28 ? "w-1" : "w-2"} cursor-ew-resize touch-none bg-primary/70`}
            aria-label={_ui("拖动修剪 {0} 的时长", [shot.shotLabel])}
            title={_ui("拖动修剪时长 · 当前 {0}s · , / .", [
              (durationMs / 1000).toFixed(1),
            ])}
            data-testid={`storyboard-edit-trim-${shot.stableShotId}`}
          />
        </>
      ) : null}
    </div>
  );
}

export function StoryboardVisualLayerRow({
  shots,
  timeline,
  viewport,
  columnSpan,
  onSelectShot,
  visualLayer,
  showTopPlayhead,
  hidden,
  canDelete,
  onManageLayer,
  onNudgeVisualClip,
  onShotTimingPreviewChange,
  selectedVisualObject,
  onSelectVisualObject,
  onOpenMenu,
  onOpenObjectMenu,
  onOpenPasteMenu,
  onStatusMessage,
  disableGroupMove = false,
  onVisualDragActiveChange,
}: {
  shots: readonly StoryboardEditShot[];
  timeline: StoryboardBoardTimeline;
  viewport: TimelineViewport;
  columnSpan: number;
  onSelectShot: (shotNo: number) => void;
  visualLayer: number;
  showTopPlayhead: boolean;
  hidden: boolean;
  canDelete: boolean;
  onManageLayer: (action: TimelineVisualLayerAction) => void;
  onNudgeVisualClip: (input: {
    clipId: string;
    startVisualLayer: number;
    deltaVisualLayers: number;
    startFrame: number;
    deltaFrames: number;
  }) => void;
  onShotTimingPreviewChange?: (
    preview: StoryboardShotTimingPreview | null,
    gestureId: symbol
  ) => void;
  selectedVisualObject: VisualObjectRef | null;
  onSelectVisualObject: (object: VisualObjectRef | null, target: HTMLElement, followShot?: boolean) => void;
  onOpenMenu: (menu: MenuState) => void;
  onOpenObjectMenu: (menu: VisualObjectMenuState) => void;
  onOpenPasteMenu: (menu: VisualPasteMenuState) => void;
  onStatusMessage?: (message: string | null) => void;
  disableGroupMove?: boolean;
  onVisualDragActiveChange?: (active: boolean) => void;
}) {
  const _ui = useDesktopUiText();
  const totalMs = viewport.totalMs;
  const isCurrentStorySession = () =>
    timeline.isStorySessionCurrent?.() !== false;
  const groupEnabled =
    !disableGroupMove &&
    Boolean(timeline.previewGroupMove && timeline.onMoveTimelineGroup);
  const singleMoveEnabled =
    !disableGroupMove && Boolean(timeline.onMoveVisualClip);
  const [dropTargetShotId, setDropTargetShotId] = useState<string | null>(null);
  const anchors = useMemo(
    () =>
      [...(timeline.anchors ?? [])].sort(
        (left, right) =>
          left.timelineFrame - right.timelineFrame ||
          left.id.localeCompare(right.id)
      ),
    [timeline.anchors]
  );
  const frames = useMemo(
    () => {
      // A moved clip can retain its extraction record on the source shot. That
      // record is warehouse provenance, not another timeline object on V2.
      const persistedImageIds = new Set(shots.flatMap(shot =>
        (shot.timelineItem?.imageClips ?? []).map(clip => clip.imageId)));
      return shots
        .flatMap(shot => {
          const extractedFrames = shot.extractedFrames ?? [];
          const imageClips = shot.timelineItem?.imageClips ?? [];
          const persisted = imageClips.map(clip => {
            const frame = extractedFrames.find(
              item => item.imageId === clip.imageId
            );
            const timelineFrame = timelineImageClipStartFrame(
              clip,
              shot.timing.startFrame
            );
            return {
              id: frame?.id ?? clip.id,
              clipId: clip.id,
              imageId: clip.imageId,
              imageUrl: clip.imageUrl,
              timelineFrame,
              visualLayer: clip.visualLayer,
              atMs: (timelineFrame * 1000) / 30,
              clip,
              shot,
            };
          });
          // An explicit clip list (including []) is the placement authority.
          // Archive images survive deletion and must not recreate deleted clips.
          // Only pre-clip documents may fall back to extraction provenance.
          const legacy = (shot.timelineItem?.imageClips != null
            ? []
            : extractedFrames)
            .filter(frame => !persistedImageIds.has(frame.imageId))
            .map(frame => ({ ...frame, clip: undefined, shot }));
          return [...persisted, ...legacy];
        })
        .filter(
          frame =>
            frame.clip?.visualLayer === visualLayer ||
            (!frame.clip && visualLayer === 1)
        )
        .sort(
          (left, right) =>
            left.atMs - right.atMs || left.id.localeCompare(right.id)
        );
    },
    [shots, visualLayer]
  );
  // 固定单行高度（与 V1 一致）：缩略图按时间戳横向排布并用 z-index 叠放，不再撑高整条轨道。
  const frameLayout = useMemo(
    () => ({
      placements: frames.map(frame => ({
        frame,
        x: msToPx(viewport, frame.atMs),
      })),
    }),
    [frames, viewport]
  );
  const [transitionMenu, setTransitionMenu] = useState<{
    clientX: number;
    clientY: number;
    leftImageId: number;
    rightImageId: number;
    leftClipId: string;
    rightClipId: string;
    durationSec: number;
    timelineFrame: number;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [frameMenu, setFrameMenu] = useState<{
    clientX: number;
    clientY: number;
    frames: Array<{
      imageId: number;
      shotLabel: string;
      atMs: number;
    }>;
  } | null>(null);
  const [deletingImageId, setDeletingImageId] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pairingStart, setPairingStart] = useState<{
    id: string;
    imageId: number;
    atMs: number;
  } | null>(null);
  const [pairingCandidate, setPairingCandidate] =
    useState<ExtractedFrameCandidateResult | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const { startTrim, moveTrim, endTrim, cancelTrim, shotGeometry } =
    useStoryboardShotTrim({
      shots,
      timeline,
      viewport,
      trackRef,
      onStatusMessage,
      isCurrentStorySession,
    });
  const clipPointerDragRef = useRef<
    | {
        kind: "image";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        /** 抓取瞬间这个剪辑块自己的左边缘，用来保住抓取点的相对位置。 */
        startRectLeft: number;
        startLeftPx: number | null;
        viewport: TimelineViewport;
        moved: boolean;
        clipId: string;
        sourceStableShotId: string;
      }
    | {
        kind: "shot";
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startRectLeft: number;
        startLeftPx: number | null;
        viewport: TimelineViewport;
        moved: boolean;
        gestureId: symbol;
        stableShotId: string;
        startFrame: number;
        durationFrames: number;
      }
    | null
  >(null);
  const suppressClipClickRef = useRef(false);
  const [clipPointerPreview, setClipPointerPreview] = useState<{
    kind: "image" | "shot";
    id: string;
    deltaX: number;
    deltaY: number;
  } | null>(null);
  const clipPointerCommitPendingRef = useRef(false);
  const [clipPointerCommitPreview, setClipPointerCommitPreview] = useState<{
    kind: "image" | "shot";
    id: string;
    deltaX: number;
    deltaY: number;
  } | null>(null);
  const visibleClipPointerPreview =
    clipPointerPreview ?? clipPointerCommitPreview;
  const [highlightMs, setHighlightMs] = useState(timeline.playheadMs);
  useEffect(() => {
    const position = timeline.position;
    if (!position || !frames.length) return;
    let active: string | undefined;
    const update = () => {
      const ms = position.getTimeMs();
      const flags = frames.map(frame => Math.abs(ms - frame.atMs) <= 50 ? "1" : "0").join("");
      if (flags !== active) { active = flags; setHighlightMs(ms); }
    };
    update();
    return position.subscribe(update);
  }, [frames, timeline.position]);
  const seekFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    timeline.onSeek(Math.min(totalMs, pxToSnappedMs(viewport, clientX - rect.left)));
  };
  const startClipPointerDrag = (
    event: ReactPointerEvent<HTMLElement>,
    payload:
      | { kind: "image"; clipId: string; sourceStableShotId: string }
      | {
          kind: "shot";
          stableShotId: string;
          startFrame: number;
          durationFrames: number;
        }
  ) => {
    if (
      event.button !== 0 ||
      timeline.writePending ||
      clipPointerCommitPendingRef.current
    )
      return;
    focusStoryboardClipForDrag(event.currentTarget);
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClipClickRef.current = false;
    const dragBase = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRectLeft: event.currentTarget.getBoundingClientRect().left,
      startLeftPx: clipAnchorPx(event.currentTarget),
      viewport,
      moved: false,
    };
    clipPointerDragRef.current =
      payload.kind === "shot"
        ? {
            ...payload,
            ...dragBase,
            gestureId: Symbol("upper-shot-drag"),
          }
        : { ...payload, ...dragBase };
    setClipPointerPreview({
      kind: payload.kind,
      id: payload.kind === "image" ? payload.clipId : payload.stableShotId,
      deltaX: 0,
      deltaY: 0,
    });
  };
  const moveClipPointerDrag = (
    event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">
  ) => {
    const drag = clipPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (
      !drag.moved &&
      Math.hypot(
        event.clientX - drag.startClientX,
        event.clientY - drag.startClientY
      ) >= 4
    ) {
      drag.moved = true;
      suppressClipClickRef.current = true;
      onVisualDragActiveChange?.(true);
    }
    if (!drag.moved) return;
    if (drag.kind === "shot") {
      onShotTimingPreviewChange?.(
        storyboardVisualClipShotTimingPreview({
          kind: "shot",
          stableShotId: drag.stableShotId,
          startFrame: drag.startFrame,
          durationFrames: drag.durationFrames,
          deltaFrames: storyboardGroupDragDeltaFrames({
            deltaPx: event.clientX - drag.startClientX,
            viewport: drag.viewport,
          }),
        }),
        drag.gestureId
      );
    }
    setClipPointerPreview({
      kind: drag.kind,
      id: drag.kind === "image" ? drag.clipId : drag.stableShotId,
      deltaX: event.clientX - drag.startClientX,
      deltaY: event.clientY - drag.startClientY,
    });
  };
  const finishClipPointerDragAt = async (
    event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">
  ) => {
    const drag = clipPointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    clipPointerDragRef.current = null;
    if (drag.moved) onVisualDragActiveChange?.(false);
    if (!drag.moved) {
      setClipPointerPreview(null);
      if (drag.kind === "shot")
        onShotTimingPreviewChange?.(null, drag.gestureId);
      return;
    }
    const releasePreview = {
      kind: drag.kind,
      id: drag.kind === "image" ? drag.clipId : drag.stableShotId,
      deltaX: event.clientX - drag.startClientX,
      deltaY: event.clientY - drag.startClientY,
    };
    // pointerup 可能早于最后一个 pointermove；以真实释放点固定最终预览。
    // 活跃手势与提交中预览分开，窗口监听随前者结束，不会重复 finish。
    setClipPointerPreview(null);
    setClipPointerCommitPreview(releasePreview);
    if (drag.kind === "shot") {
      onShotTimingPreviewChange?.(
        storyboardVisualClipShotTimingPreview({
          kind: "shot",
          stableShotId: drag.stableShotId,
          startFrame: drag.startFrame,
          durationFrames: drag.durationFrames,
          deltaFrames: storyboardGroupDragDeltaFrames({
            deltaPx: event.clientX - drag.startClientX,
            viewport: drag.viewport,
          }),
        }),
        drag.gestureId
      );
    }
    clipPointerCommitPendingRef.current = true;
    try {
      await commitVisualClipDrag({
        clipId:
          drag.kind === "image"
            ? imageClipId(drag.clipId)
            : shotClipId(drag.stableShotId),
        startRectLeft: drag.startRectLeft,
        startLeftPx: drag.startLeftPx,
        startClientX: drag.startClientX,
        releaseClientX: event.clientX,
        releaseClientY: event.clientY,
        viewport: drag.viewport,
        onMoveVisualClip: timeline.onMoveVisualClip,
        isStorySessionCurrent: timeline.isStorySessionCurrent,
        resolveTrack: resolveVisualTrackWithVerticalSnap,
      });
    } finally {
      if (isCurrentStorySession()) {
        clipPointerCommitPendingRef.current = false;
        setClipPointerCommitPreview(null);
        if (drag.kind === "shot")
          onShotTimingPreviewChange?.(null, drag.gestureId);
      }
    }
  };
  const finishClipPointerDrag = (event: ReactPointerEvent<HTMLElement>) => {
    // 先同步取走 active drag 并标记 pending，再释放 capture；否则浏览器可能在
    // releasePointerCapture 期间派发取消/窗口事件，把最终预览提前清掉或重复提交。
    const pendingMove = finishClipPointerDragAt(event);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.preventDefault();
    event.stopPropagation();
    void pendingMove;
  };
  const cancelClipPointerDrag = (event: Pick<PointerEvent, "pointerId">) => {
    const drag = clipPointerDragRef.current;
    if (!drag || !isStoryboardPointerOwner(drag.pointerId, event.pointerId))
      return;
    clipPointerDragRef.current = null;
    if (drag.moved) onVisualDragActiveChange?.(false);
    if (drag.kind === "shot") onShotTimingPreviewChange?.(null, drag.gestureId);
    suppressClipClickRef.current = false;
    setClipPointerPreview(null);
  };
  useWindowPointerContinuation({
    active: clipPointerPreview != null,
    onMove: moveClipPointerDrag,
    onFinish: event => void finishClipPointerDragAt(event),
    onCancel: cancelClipPointerDrag,
  });
  const consumeSuppressedClipClick = () => {
    if (!suppressClipClickRef.current) return false;
    suppressClipClickRef.current = false;
    return true;
  };
  useEffect(() => {
    if (!transitionMenu && !frameMenu && !pairingStart) return;
    const close = (event?: Event) => {
      if (deletingImageId != null) return;
      if (
        pairingStart &&
        event?.target instanceof Node &&
        trackRef.current?.contains(event.target)
      )
        return;
      setTransitionMenu(null);
      setFrameMenu(null);
      setDeleteError(null);
      setPairingStart(null);
      setPairingCandidate(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [deletingImageId, frameMenu, pairingStart, transitionMenu]);
  const startPairing = (frame: {
    id: string;
    imageId: number;
    atMs: number;
    clipId?: string;
  }) => {
    if (!frame.clipId) return;
    setTransitionMenu(null);
    setFrameMenu(null);
    setDeleteError(null);
    setPairingStart(frame);
    const nearest = selectExtractedFrameCandidates({
      frames: frames.filter(hasCanonicalImageClipIdentity),
      start: frame,
    }).sort(
      (left, right) =>
        Math.abs(left.frame.atMs - frame.atMs) -
          Math.abs(right.frame.atMs - frame.atMs) ||
        left.frame.atMs - right.frame.atMs
    )[0];
    setPairingCandidate(
      nearest
        ? { kind: "ok", candidate: nearest.frame, pair: nearest.pair }
        : { kind: "blocked", reason: "起始抽帧附近没有间隔至少 1 秒的抽帧" }
    );
  };
  const updatePairingCandidate = (clientX: number) => {
    if (!pairingStart) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const atMs = Math.min(totalMs, pxToMs(viewport, clientX - rect.left));
    setPairingCandidate(
      selectExtractedFrameCandidate({
        frames: frames.filter(hasCanonicalImageClipIdentity),
        start: pairingStart,
        atMs,
      })
    );
  };
  const finishPairing = async (pair: {
    leftImageId: number;
    rightImageId: number;
    leftClipId: string;
    rightClipId: string;
  }) => {
    if (!timeline.onCreateExtractedFrameTransition) return;
    setPending(true);
    try {
      const result = await timeline.onCreateExtractedFrameTransition(pair);
      if (!isCurrentStorySession()) return;
      if (result.applied) {
        setPairingStart(null);
        setPairingCandidate(null);
      }
    } finally {
      if (isCurrentStorySession()) setPending(false);
    }
  };
  const openAtMs = (atMs: number, clientX: number, clientY: number) => {
    const selected = selectExtractedFramePair({
      frames: frames.filter(hasCanonicalImageClipIdentity),
      atMs,
    });
    if (selected.kind !== "ok") return false;
    if (!selected.pair.left.clipId || !selected.pair.right.clipId) return false;
    setFrameMenu(null);
    setDeleteError(null);
    setTransitionMenu({
      clientX,
      clientY,
      leftImageId: selected.pair.left.imageId,
      rightImageId: selected.pair.right.imageId,
      leftClipId: selected.pair.left.clipId,
      rightClipId: selected.pair.right.clipId,
      durationSec: selected.pair.requestedDurationSec,
      timelineFrame: Math.max(0, Math.round((atMs * 30) / 1000)),
    });
    return true;
  };
  const layerHasSelection =
    visibleClipPointerPreview != null ||
    shots.some(shot => {
      if (
        selectedVisualObject?.type === "story-shot" &&
        selectedVisualObject.stableShotId === shot.stableShotId &&
        (shot.timelineItem?.visualLayer ?? 0) === visualLayer
      ) {
        return true;
      }
      if (
        selectedVisualObject?.type === "owned-video-clip" &&
        selectedVisualObject.ownerStableShotId === shot.stableShotId
      ) {
        return (shot.timelineItem?.visualClips ?? []).some(
          clip =>
            clip.id === selectedVisualObject.clipId &&
            storyboardOwnedClipVisualLayer(clip) === visualLayer
        );
      }
      if (
        selectedVisualObject?.type === "image-clip" &&
        selectedVisualObject.ownerStableShotId === shot.stableShotId
      ) {
        return (shot.timelineItem?.imageClips ?? []).some(
          clip =>
            clip.id === selectedVisualObject.clipId &&
            clip.visualLayer === visualLayer
        );
      }
      return false;
    });
  return (
    <>
      <StoryboardVisualLayerHeader
        visualLayer={visualLayer}
        hidden={hidden}
        onToggleHidden={() =>
          onManageLayer({ kind: "toggle-hidden", layer: visualLayer })
        }
        onAddAbove={() =>
          onManageLayer({ kind: "insert", at: visualLayer + 1 })
        }
        onAddBelow={() => onManageLayer({ kind: "insert", at: visualLayer })}
        onMoveUp={() =>
          onManageLayer({
            kind: "move",
            from: visualLayer,
            to: visualLayer + 1,
          })
        }
        onMoveDown={() =>
          onManageLayer({
            kind: "move",
            from: visualLayer,
            to: visualLayer - 1,
          })
        }
        canMoveUp={
          visualLayer <
          (timeline.visualLayerState?.count ?? visualLayer + 1) - 1
        }
        canMoveDown={visualLayer > 0}
        canDelete={canDelete}
        onDelete={() => onManageLayer({ kind: "remove", layer: visualLayer })}
        onDropLayer={sourceLayer =>
          onManageLayer({ kind: "move", from: sourceLayer, to: visualLayer })
        }
      />
      <div
        role="cell"
        className={`relative isolate border-b border-r border-border/60 py-0 transition-opacity ${layerHasSelection ? "z-30" : "z-10"} ${hidden ? "opacity-35 grayscale" : ""}`}
        style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}
      >
        <div
          ref={trackRef}
          className="relative isolate h-11 rounded-none bg-muted/30"
          style={{ height: `${VISUAL_TRACK_BASE_REM}rem` }}
          data-testid={`storyboard-visual-layer-track-${visualLayer + 1}`}
          data-storyboard-visual-layer={visualLayer}
          data-timeline-marquee-surface="true"
          aria-label={_ui("视觉层 {0} 时间线", [visualLayer + 1])}
          role="button"
          tabIndex={0}
          aria-keyshortcuts="Shift+F10 ContextMenu"
          onContextMenu={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            const atMs = Math.max(
              0,
              Math.min(totalMs, pxToMs(viewport, event.clientX - rect.left))
            );
            if (
              timeline.onCreateExtractedFrameTransition &&
              openAtMs(atMs, event.clientX, event.clientY)
            ) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            if (timeline.canPasteVisualObject) {
              consumeStoryboardVisualPasteContextMenu(event);
              onOpenPasteMenu({
                clientX: event.clientX,
                clientY: event.clientY,
                timelineFrame: Math.max(0, Math.round((atMs * 30) / 1000)),
                visualLayer,
              });
              return;
            }
            return;
          }}
          onPointerMove={event => updatePairingCandidate(event.clientX)}
          onDragOver={event => {
            if (
              timeline.onPlaceExternalVisual &&
              hasExternalVisualPayload(event.dataTransfer)
            ) {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              return;
            }
            if (
              !event.dataTransfer.types.includes(
                STORYBOARD_IMAGE_CLIP_DRAG_MIME
              ) &&
              !event.dataTransfer.types.includes(
                STORYBOARD_VIDEO_CLIP_DRAG_MIME
              ) &&
              !event.dataTransfer.types.includes(STORYBOARD_SHOT_DRAG_MIME)
            )
              return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }}
          onDrop={event => {
            const rect = trackRef.current?.getBoundingClientRect();
            if (!rect || rect.width <= 0) return;
            const targetMs = Math.max(
              0,
              Math.min(totalMs, pxToMs(viewport, event.clientX - rect.left))
            );
            if (
              timeline.onPlaceExternalVisual &&
              hasExternalVisualPayload(event.dataTransfer)
            ) {
              event.preventDefault();
              event.stopPropagation();
              void timeline
                .onPlaceExternalVisual(
                  event.dataTransfer,
                  Math.round((targetMs * 30) / 1000),
                  visualLayer
                )
                .then(result => {
                  if (isCurrentStorySession()) onSelectShot(result.shotNo);
                })
                .catch(error => {
                  if (!isCurrentStorySession()) return;
                  toast.error(
                    error instanceof Error ? error.message : "素材落位失败"
                  );
                });
              return;
            }
            const imagePayload = event.dataTransfer.getData(
              STORYBOARD_IMAGE_CLIP_DRAG_MIME
            );
            if (imagePayload && timeline.onMoveVisualClip) {
              event.preventDefault();
              const parsed = JSON.parse(imagePayload) as { clipId: string };
              // 落点就是绝对帧，不再要求那一刻恰好压在某个镜头上。
              submitVisualClipMove({
                clipId: imageClipId(parsed.clipId),
                visualLayer,
                toStartFrame: Math.round((Math.max(0, targetMs) * 30) / 1000),
                onMoveVisualClip: timeline.onMoveVisualClip,
                isStorySessionCurrent: timeline.isStorySessionCurrent,
              });
              return;
            }
            const videoPayload = event.dataTransfer.getData(
              STORYBOARD_VIDEO_CLIP_DRAG_MIME
            );
            if (videoPayload && timeline.onMoveVisualClip) {
              event.preventDefault();
              const parsed = JSON.parse(videoPayload) as { clipId: string };
              submitVisualClipMove({
                clipId: videoClipId(parsed.clipId),
                visualLayer,
                toStartFrame: Math.round((Math.max(0, targetMs) * 30) / 1000),
                onMoveVisualClip: timeline.onMoveVisualClip,
                isStorySessionCurrent: timeline.isStorySessionCurrent,
              });
              return;
            }
            const stableShotId = event.dataTransfer.getData(
              STORYBOARD_SHOT_DRAG_MIME
            );
            const sourceShot = shots.find(
              shot => shot.stableShotId === stableShotId
            );
            if (sourceShot && timeline.onMoveVisualClip) {
              event.preventDefault();
              submitVisualClipMove({
                clipId: shotClipId(stableShotId),
                visualLayer,
                toStartFrame: Math.round((Math.max(0, targetMs) * 30) / 1000),
                onMoveVisualClip: timeline.onMoveVisualClip,
                isStorySessionCurrent: timeline.isStorySessionCurrent,
              });
            }
          }}
          onPointerLeave={() => {
            if (pairingStart) setPairingCandidate(null);
          }}
          onClick={event => {
            // Space 在聚焦的 role=button 轨道上会补发 detail=0、clientX=0 的
            // 键盘 click；它只负责播放/暂停，不能被误当成鼠标定位到片头。
            if (event.detail === 0) return;
            if (pairingStart && event.target === event.currentTarget) {
              setPairingStart(null);
              setPairingCandidate(null);
              return;
            }
            if (event.target === event.currentTarget) {
              timeline.onTogglePlay(false);
              seekFromClientX(event.clientX);
            }
          }}
          onKeyDown={event => {
            if (
              !timeline.onCreateExtractedFrameTransition ||
              !(
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10")
              )
            )
              return;
            event.preventDefault();
            const rect = trackRef.current?.getBoundingClientRect();
            openAtMs(
              timeline.playheadMs,
              rect ? rect.left + rect.width / 2 : 0,
              rect ? rect.top + rect.height / 2 : 0
            );
          }}
        >
          {frames.length === 0 &&
          !shots.some(
            shot => (shot.timelineItem?.visualLayer ?? 0) === visualLayer
          ) ? (
            <span className="pointer-events-none absolute inset-0 flex items-center px-2 text-[8px] text-muted-foreground/65">
              {_ui("在剪辑条上右键，选择“抽帧”")}</span>
          ) : null}
          {shots
            .filter(
              shot =>
                (shot.timelineItem?.visualLayer ?? 0) === visualLayer &&
                !(
                  shot.timelineItem?.visualClipsReplacePrimary &&
                  (shot.timelineItem?.visualClips ?? []).some(
                    clip => !isBookPacingVisualClip(clip)
                  )
                )
            )
            .map(shot => {
              const leftPx = msToPx(viewport, shot.timing.startMs);
              const widthPx = msToPx(viewport, shot.timing.durationMs);
              const { durationMs, drawnLeftPx, drawnWidthPx } = shotGeometry(
                shot,
                leftPx,
                widthPx
              );
              const selected =
                selectedVisualObject?.type === "story-shot" &&
                selectedVisualObject.stableShotId === shot.stableShotId;
              const batchSelected = Boolean(
                timeline.multipleSelectedKeys?.has(
                  `story-shot:${shot.stableShotId}`
                )
              );
              const pointerTransform =
                visibleClipPointerPreview?.kind === "shot" &&
                visibleClipPointerPreview.id === shot.stableShotId
                  ? `translate(${visibleClipPointerPreview.deltaX}px, ${visibleClipPointerPreview.deltaY}px)`
                  : undefined;
              const shotTitle = _ui(
                "{0} · {1} · {2}s · 方向键左右移动、上下换层，Shift+左右移动 15 帧 · 右键出剪辑菜单",
                [
                  shot.shotLabel,
                  formatStoryboardTimestamp(shot.timing.startMs),
                  (durationMs / 1000).toFixed(1),
                ]
              );
              const dragPayload = {
                kind: "shot" as const,
                stableShotId: shot.stableShotId,
                startFrame: shot.timing.startFrame,
                durationFrames: shot.timing.durationFrames,
              };
              return (
                <StoryboardShotBlock
                  key={`upper-shot-${shot.stableShotId}`}
                  shot={shot}
                  visualLayer={visualLayer}
                  drawnLeftPx={drawnLeftPx}
                  drawnWidthPx={drawnWidthPx}
                  durationMs={durationMs}
                  selected={selected}
                  selectedVisualObject={selectedVisualObject}
                  batchSelected={batchSelected}
                  dropTarget={dropTargetShotId === shot.stableShotId}
                  anchors={anchors}
                  timeline={timeline}
                  singleMoveEnabled={singleMoveEnabled}
                  groupEnabled={groupEnabled}
                  pointerClipMove
                  pointerTransform={pointerTransform}
                  testId={`storyboard-visual-layer-shot-${visualLayer + 1}-${shot.stableShotId}`}
                  filmstripTestIdMode="upper"
                  title={shotTitle}
                  onPointerDown={event => {
                    if (event.button !== 0) return;
                    onSelectVisualObject(
                      {
                        type: "story-shot",
                        stableShotId: shot.stableShotId,
                        shotNo: shot.shotNo,
                      },
                      event.currentTarget
                    );
                    startClipPointerDrag(event, dragPayload);
                  }}
                  onPointerMove={moveClipPointerDrag}
                  onPointerUp={finishClipPointerDrag}
                  onPointerCancel={cancelClipPointerDrag}
                  onLostPointerCapture={cancelClipPointerDrag}
                  onClick={event => {
                    if (event.detail === 0) return;
                    if (consumeSuppressedClipClick()) return;
                    timeline.onTogglePlay(false);
                    seekFromClientX(event.clientX);
                    onSelectVisualObject(
                      {
                        type: "story-shot",
                        stableShotId: shot.stableShotId,
                        shotNo: shot.shotNo,
                      },
                      event.currentTarget
                    );
                  }}
                  onKeyDown={event => {
                    if (
                      storyboardVisualClipArrowMove({
                        event,
                        onMove: (deltaFrames, deltaVisualLayers) => {
                          onNudgeVisualClip({
                            clipId: shotClipId(shot.stableShotId),
                            startVisualLayer: visualLayer,
                            deltaVisualLayers,
                            startFrame: shot.timing.startFrame,
                            deltaFrames,
                          });
                        },
                      })
                    )
                      return;
                    if (
                      !(
                        event.key === "ContextMenu" ||
                        (event.shiftKey && event.key === "F10")
                      )
                    )
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    onSelectVisualObject(
                      {
                        type: "story-shot",
                        stableShotId: shot.stableShotId,
                        shotNo: shot.shotNo,
                      },
                      event.currentTarget,
                      false
                    );
                    const rect = event.currentTarget.getBoundingClientRect();
                    onOpenMenu({
                      shot,
                      atMs: shot.timing.startMs,
                      clientX: rect.left + rect.width / 2,
                      clientY: rect.top + rect.height / 2,
                      magneticJoin: null,
                      transitionSeam: null,
                    });
                  }}
                  onContextMenu={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    timeline.onTogglePlay(false);
                    onSelectVisualObject(
                      {
                        type: "story-shot",
                        stableShotId: shot.stableShotId,
                        shotNo: shot.shotNo,
                      },
                      event.currentTarget,
                      false
                    );
                    const rect = event.currentTarget.getBoundingClientRect();
                    const progress =
                      rect.width > 0
                        ? Math.max(
                            0,
                            Math.min(
                              1,
                              (event.clientX - rect.left) / rect.width
                            )
                          )
                        : 0;
                    const atMs =
                      shot.timing.startMs + progress * shot.timing.durationMs;
                    const atFrame = Math.round((atMs * 30) / 1000);
                    const thresholdFrames = storyboardMagnetThresholdFrames({
                      viewport,
                    });
                    const magneticJoin = seamNearFrame(
                      timeline.magneticJoins,
                      shot.stableShotId,
                      atFrame,
                      thresholdFrames
                    );
                    const transitionSeam = seamNearFrame(
                      timeline.transitionSeams,
                      shot.stableShotId,
                      atFrame,
                      thresholdFrames
                    );
                    onOpenMenu({
                      shot,
                      atMs,
                      clientX: event.clientX,
                      clientY: event.clientY,
                      magneticJoin,
                      transitionSeam,
                    });
                  }}
                  onDragOver={event => {
                    if (
                      timeline.onPlaceExternalVisual &&
                      hasExternalVisualPayload(event.dataTransfer)
                    ) {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "copy";
                      setDropTargetShotId(shot.stableShotId);
                      return;
                    }
                    if (
                      event.dataTransfer.types.includes(
                        STORYBOARD_VIDEO_CLIP_DRAG_MIME
                      )
                    ) {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDropTargetShotId(shot.stableShotId);
                      return;
                    }
                    if (
                      !event.dataTransfer.types.includes(
                        STORYBOARD_SHOT_DRAG_MIME
                      )
                    )
                      return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDropTargetShotId(shot.stableShotId);
                  }}
                  onDragLeave={() => setDropTargetShotId(null)}
                  onDrop={event => {
                    setDropTargetShotId(null);
                    if (
                      timeline.onPlaceExternalVisual &&
                      hasExternalVisualPayload(event.dataTransfer)
                    ) {
                      const rect = trackRef.current?.getBoundingClientRect();
                      if (!rect || rect.width <= 0) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const targetMs = Math.max(
                        0,
                        Math.min(
                          totalMs,
                          pxToMs(viewport, event.clientX - rect.left)
                        )
                      );
                      void timeline
                        .onPlaceExternalVisual(
                          event.dataTransfer,
                          Math.round((targetMs * 30) / 1000),
                          visualLayer
                        )
                        .then(result => {
                          if (isCurrentStorySession())
                            onSelectShot(result.shotNo);
                        })
                        .catch(error => {
                          if (!isCurrentStorySession()) return;
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : "素材落位失败"
                          );
                        });
                      return;
                    }
                    const videoPayload = event.dataTransfer.getData(
                      STORYBOARD_VIDEO_CLIP_DRAG_MIME
                    );
                    if (videoPayload && timeline.onMoveVisualClip) {
                      const rect = trackRef.current?.getBoundingClientRect();
                      if (!rect || rect.width <= 0) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const targetMs = Math.max(
                        0,
                        Math.min(
                          totalMs,
                          pxToMs(viewport, event.clientX - rect.left)
                        )
                      );
                      const parsed = JSON.parse(videoPayload) as { clipId: string };
                      submitVisualClipMove({
                        clipId: videoClipId(parsed.clipId),
                        visualLayer,
                        toStartFrame: Math.round((Math.max(0, targetMs) * 30) / 1000),
                        onMoveVisualClip: timeline.onMoveVisualClip,
                        isStorySessionCurrent: timeline.isStorySessionCurrent,
                      });
                      return;
                    }
                    const sourceStableShotId = event.dataTransfer.getData(
                      STORYBOARD_SHOT_DRAG_MIME
                    );
                    if (
                      !sourceStableShotId ||
                      sourceStableShotId === shot.stableShotId
                    )
                      return;
                    event.preventDefault();
                    event.stopPropagation();
                    void timeline.onReorderShot({
                      sourceStableShotId,
                      targetStableShotId: shot.stableShotId,
                    });
                  }}
                  onSelectVisualObject={onSelectVisualObject}
                  onNudgeVisualClip={onNudgeVisualClip}
                  onOpenObjectMenu={onOpenObjectMenu}
                  onStartTrim={startTrim}
                  onMoveTrim={moveTrim}
                  onEndTrim={endTrim}
                  onCancelTrim={cancelTrim}
                  gripProps={{
                    draggable: !groupEnabled && !singleMoveEnabled,
                    onDragStart:
                      !groupEnabled && !singleMoveEnabled
                        ? event => {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData(
                              STORYBOARD_SHOT_DRAG_MIME,
                              shot.stableShotId
                            );
                            event.dataTransfer.setData(
                              "text/plain",
                              shot.shotLabel
                            );
                          }
                        : undefined,
                    onDragEnd:
                      !groupEnabled && !singleMoveEnabled
                        ? () => setDropTargetShotId(null)
                        : undefined,
                    onPointerDown: singleMoveEnabled
                      ? event => startClipPointerDrag(event, dragPayload)
                      : undefined,
                    onPointerMove: singleMoveEnabled
                      ? moveClipPointerDrag
                      : undefined,
                    onPointerUp: singleMoveEnabled
                      ? finishClipPointerDrag
                      : undefined,
                    onPointerCancel: singleMoveEnabled
                      ? cancelClipPointerDrag
                      : undefined,
                    onLostPointerCapture: singleMoveEnabled
                      ? cancelClipPointerDrag
                      : undefined,
                  }}
                />
              );
            })}
          {shots.flatMap(shot =>
            (shot.timelineItem?.visualClips ?? [])
              .filter(
                clip =>
                  !isBookPacingVisualClip(clip) &&
                  storyboardOwnedClipVisualLayer(clip) === visualLayer
              )
              .map(clip => (
                <StoryboardOwnedVideoClipBlock
                  key={`owned-video-${shot.stableShotId}-${clip.id}`}
                  shot={shot}
                  clip={clip}
                  visualLayer={visualLayer}
                  viewport={viewport}
                  timeline={timeline}
                  selectedVisualObject={selectedVisualObject}
                  onSelectVisualObject={onSelectVisualObject}
                  onNudgeVisualClip={onNudgeVisualClip}
                  onOpenObjectMenu={onOpenObjectMenu}
                  onVisualDragActiveChange={onVisualDragActiveChange}
                />
              ))
          )}
          {frameLayout.placements.map(({ frame, x }) => {
            const { shot, clip } = frame;
            const active = Math.abs((timeline.position ? highlightMs : timeline.playheadMs) - frame.atMs) <= 50;
            return (
              <div
                key={`${shot.stableShotId}-${clip?.id ?? frame.id}-${visualLayer}`}
                role="button"
                tabIndex={0}
                data-pointer-clip-move={clip ? "true" : undefined}
                className={`absolute h-8 -translate-x-1/2 overflow-hidden rounded-[2px] border bg-background shadow-sm transition hover:z-20 hover:scale-105 focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  clip
                    ? "touch-none cursor-grab active:cursor-grabbing"
                    : "cursor-pointer"
                } ${
                  active || (clip != null && selectedVisualObject?.type === "image-clip" && selectedVisualObject.clipId === clip.id)
                    ? "z-30 border-primary ring-1 ring-primary"
                    : "z-10 border-sky-400/80"
                }`}
                style={{
                  left: x,
                  top: `${FRAME_THUMBNAIL_TOP_REM}rem`,
                  width: FRAME_THUMBNAIL_WIDTH_PX,
                  transform:
                    visibleClipPointerPreview?.kind === "image" &&
                    visibleClipPointerPreview.id === clip?.id
                      ? `translate(calc(-50% + ${visibleClipPointerPreview.deltaX}px), ${visibleClipPointerPreview.deltaY}px)`
                      : undefined,
                }}
                onPointerDown={
                  clip
                    ? event => {
                        onSelectVisualObject(
                          {
                            type: "image-clip",
                            clipId: clip.id,
                            ownerStableShotId: shot.stableShotId,
                          },
                          event.currentTarget
                        );
                        startClipPointerDrag(event, {
                          kind: "image",
                          clipId: clip.id,
                          sourceStableShotId: shot.stableShotId,
                        });
                      }
                    : undefined
                }
                onPointerMove={clip ? moveClipPointerDrag : undefined}
                onPointerUp={clip ? finishClipPointerDrag : undefined}
                onPointerCancel={clip ? cancelClipPointerDrag : undefined}
                onClick={event => {
                  if (consumeSuppressedClipClick()) return;
                  if (pairingStart) {
                    if (pairingStart.id === frame.id) {
                      setPairingStart(null);
                      setPairingCandidate(null);
                      return;
                    }
                    const candidate = selectExtractedFrameCandidates({
                      frames: frames.filter(hasCanonicalImageClipIdentity),
                      start: pairingStart,
                    }).find(item => item.frame.id === frame.id);
                    if (
                      candidate?.pair.left.clipId &&
                      candidate.pair.right.clipId
                    )
                      void finishPairing({
                        leftImageId: candidate.pair.left.imageId,
                        rightImageId: candidate.pair.right.imageId,
                        leftClipId: candidate.pair.left.clipId,
                        rightClipId: candidate.pair.right.clipId,
                      });
                    return;
                  }
                  onSelectVisualObject(
                    clip
                      ? {
                          type: "image-clip",
                          clipId: clip.id,
                          ownerStableShotId: shot.stableShotId,
                        }
                      : null,
                    event.currentTarget
                  );
                  timeline.onTogglePlay(false);
                  timeline.onSeek(frame.atMs);
                  if (clip) timeline.onSelectImageClipForChat?.({ clipId: clip.id, ownerStableShotId: shot.stableShotId });
                  startPairing({
                    id: frame.id,
                    imageId: frame.imageId,
                    atMs: frame.atMs,
                  });
                }}
                onContextMenu={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  setTransitionMenu(null);
                  setDeleteError(null);
                  onSelectVisualObject(
                    clip
                      ? {
                          type: "image-clip",
                          clipId: clip.id,
                          ownerStableShotId: shot.stableShotId,
                        }
                      : null,
                    event.currentTarget
                  );
                  if (clip) {
                    setFrameMenu(null);
                    onOpenObjectMenu({
                      object: {
                        type: "image-clip",
                        clipId: clip.id,
                        ownerStableShotId: shot.stableShotId,
                      },
                      clientX: event.clientX,
                      clientY: event.clientY,
                      timelineFrame: timelineImageClipStartFrame(
                        clip,
                        shot.timing.startFrame
                      ),
                      visualLayer,
                    });
                    return;
                  }
                  const overlappingFrames = frames.filter(candidate => {
                    if (candidate.clip) return false;
                    if (totalMs <= 0) {
                      return candidate.imageId === frame.imageId;
                    }
                    return (
                      Math.abs(
                        msToPx(viewport, candidate.atMs) -
                          msToPx(viewport, frame.atMs)
                      ) < 38
                    );
                  });
                  setFrameMenu({
                    clientX: event.clientX,
                    clientY: event.clientY,
                    frames: overlappingFrames.map(candidate => ({
                      imageId: candidate.imageId,
                      shotLabel: candidate.shot.shotLabel,
                      atMs: candidate.atMs,
                    })),
                  });
                }}
                onKeyDown={event => {
                  if (
                    clip &&
                    timeline.onMoveVisualClip &&
                    storyboardVisualClipArrowMove({
                      event,
                      onMove: (deltaFrames, deltaVisualLayers) => {
                        onNudgeVisualClip({
                          clipId: imageClipId(clip.id),
                          startVisualLayer: visualLayer,
                          deltaVisualLayers,
                          startFrame: timelineImageClipStartFrame(
                            clip,
                            shot.timing.startFrame
                          ),
                          deltaFrames,
                        });
                      },
                    })
                  )
                    return;
                  if (
                    !(
                      event.key === "ContextMenu" ||
                      (event.shiftKey && event.key === "F10")
                    )
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  onSelectVisualObject(
                    clip
                      ? {
                          type: "image-clip",
                          clipId: clip.id,
                          ownerStableShotId: shot.stableShotId,
                        }
                      : null,
                    event.currentTarget
                  );
                  const rect = event.currentTarget.getBoundingClientRect();
                  if (clip) {
                    setFrameMenu(null);
                    onOpenObjectMenu({
                      object: {
                        type: "image-clip",
                        clipId: clip.id,
                        ownerStableShotId: shot.stableShotId,
                      },
                      clientX: rect.left + rect.width / 2,
                      clientY: rect.top + rect.height / 2,
                      timelineFrame: timelineImageClipStartFrame(
                        clip,
                        shot.timing.startFrame
                      ),
                      visualLayer,
                    });
                    return;
                  }
                  setTransitionMenu(null);
                  setDeleteError(null);
                  setFrameMenu({
                    clientX: rect.left + rect.width / 2,
                    clientY: rect.top + rect.height / 2,
                    frames: [
                      {
                        imageId: frame.imageId,
                        shotLabel: shot.shotLabel,
                        atMs: frame.atMs,
                      },
                    ],
                  });
                }}
                data-visual-clip-move-target={clip ? "true" : undefined}
                data-visual-object-type={clip ? "image-clip" : undefined}
                data-visual-object-id={clip?.id}
                data-visual-owner={shot.stableShotId}
                data-batch-selected={clip && (timeline.multipleSelectedKeys?.has(`image-clip:${shot.stableShotId}:${clip.id}`) || undefined)}
                aria-selected={
                  clip
                    ? timeline.multipleSelectedKeys?.has(`image-clip:${shot.stableShotId}:${clip.id}`) || (selectedVisualObject?.type === "image-clip" &&
                      selectedVisualObject.clipId === clip.id)
                    : false
                }
                aria-keyshortcuts={
                  clip
                    ? "ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+F10 ContextMenu"
                    : "Shift+F10 ContextMenu"
                }
                aria-label={_ui("查看抽帧 {0} {1}{2}", [shot.shotLabel, formatStoryboardTimestamp(frame.atMs), clip ? _ui("，方向键左右移动、上下换层，按住 Shift 加速") : ""])}
                title={_ui("{0} · 抽帧 {1} · 图片 #{2}{3}", [shot.shotLabel, formatStoryboardTimestamp(frame.atMs), frame.imageId, clip ? _ui(" · 方向键左右移动、上下换层，Shift+左右移动 15 帧") : ""])}
                data-testid={`storyboard-extracted-frame-${frame.imageId}`}
              >
                <img
                  src={frame.imageUrl}
                  alt=""
                  draggable={false}
                  className="h-full w-full select-none object-cover"
                />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/65 px-0.5 font-mono text-[6px] leading-3 text-white">
                  {formatStoryboardTimestamp(frame.atMs)}
                </span>
              </div>
            );
          })}
          {pairingStart && pairingCandidate?.kind === "ok" ? (
            <button
              type="button"
              aria-label={_ui("选择候选抽帧 {0}", [formatStoryboardTimestamp(pairingCandidate.candidate.atMs)])}
              data-testid="storyboard-extracted-frame-pair-candidate"
              className="absolute z-[30] -translate-x-1/2 rounded-full border border-primary bg-primary p-1 text-primary-foreground shadow-lg"
              style={{
                left: msToPx(viewport, pairingCandidate.candidate.atMs),
                top: "0.1rem",
              }}
              onClick={event => {
                event.stopPropagation();
                if (
                  !pairingCandidate.pair.left.clipId ||
                  !pairingCandidate.pair.right.clipId
                )
                  return;
                void finishPairing({
                  leftImageId: pairingCandidate.pair.left.imageId,
                  rightImageId: pairingCandidate.pair.right.imageId,
                  leftClipId: pairingCandidate.pair.left.clipId,
                  rightClipId: pairingCandidate.pair.right.clipId,
                });
              }}
            >
              {pairingCandidate.candidate.atMs < pairingStart.atMs ? (
                <ArrowLeft className="h-3 w-3" />
              ) : (
                <ArrowRight className="h-3 w-3" />
              )}
            </button>
          ) : null}
          {visualLayer === 1
            ? (timeline.overlays ?? [])
                .filter(
                  overlay =>
                    !shots.some(
                      shot =>
                        shot.stableShotId === overlay.sourceStableShotId &&
                        (shot.timelineItem?.visualLayer ?? 0) > 0
                    )
                )
                .map(overlay => {
                  const leftPx = frameToPx(viewport, overlay.startFrame);
                  const mediaWidthPx = frameToPx(
                    viewport,
                    overlay.mediaEndFrame - overlay.startFrame
                  );
                  const gapWidthPx = frameToPx(
                    viewport,
                    overlay.endFrame - overlay.mediaEndFrame
                  );
                  return (
                    <div
                      key={overlay.id}
                      data-testid={`storyboard-overlay-${overlay.id}`}
                    >
                      <video
                        src={overlay.videoUrl}
                        muted
                        preload="metadata"
                        className="pointer-events-none absolute bottom-0 top-0 z-[5] rounded-[2px] border border-white/40 bg-black object-cover"
                        style={{
                          left: leftPx,
                          width: Math.max(mediaWidthPx, 1),
                        }}
                      />
                      {gapWidthPx > 0 ? (
                        <span
                          className="pointer-events-none absolute bottom-0 top-0 z-[4] border border-dashed border-white/40 bg-black"
                          style={{
                            left: leftPx + mediaWidthPx,
                            width: gapWidthPx,
                          }}
                          title={_ui("未生成区间 · 留空")}
                        />
                      ) : null}
                    </div>
                  );
                })
            : null}
          {showTopPlayhead && <TimelinePositionView fallbackMs={timeline.playheadMs}>{ms => {
            const playheadPx = storyboardEditPlayheadPx(ms, viewport);
            return playheadPx != null ? (
            <div
              role="slider"
              tabIndex={0}
              aria-label={_ui("拖动顶层播放头")}
              aria-valuemin={0}
              aria-valuemax={Math.round(totalMs)}
              aria-valuenow={Math.round(ms)}
              aria-valuetext={formatStoryboardTimestamp(ms)}
              title={_ui("播放头位于所有视觉剪辑层最上方")}
              className="group absolute bottom-0 top-0 z-50 w-5 -translate-x-1/2 cursor-ew-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60"
              style={{ left: playheadPx }}
              data-testid="storyboard-top-playhead"
              onPointerDown={event => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                timeline.onTogglePlay(false);
                event.currentTarget.setPointerCapture(event.pointerId);
                seekFromClientX(event.clientX);
              }}
              onPointerMove={event => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  seekFromClientX(event.clientX);
                }
              }}
              onPointerUp={event => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
              }}
              onPointerCancel={event => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
              }}
            >
              <span className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rounded-b-sm bg-rose-500 shadow-sm ring-1 ring-white/80 transition group-hover:scale-110" />
              <span className="absolute bottom-0 left-1/2 top-2 w-px -translate-x-1/2 bg-rose-500 shadow-[0_0_0_1px_rgb(244_63_94_/_0.18)]" />
            </div>
          ) : null;
          }}</TimelinePositionView>}
        </div>
        {transitionMenu ? (
          <div
            role="menu"
            className="fixed z-[100] min-w-52 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
            style={{
              left: transitionMenu.clientX,
              top: transitionMenu.clientY,
            }}
            onPointerDown={event => event.stopPropagation()}
            data-testid="storyboard-extracted-frame-transition-menu"
          >
            <button
              type="button"
              role="menuitem"
              disabled={pending}
              className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
              onClick={async () => {
                if (!timeline.onCreateExtractedFrameTransition) return;
                setPending(true);
                try {
                  const result =
                    await timeline.onCreateExtractedFrameTransition({
                      leftImageId: transitionMenu.leftImageId,
                      rightImageId: transitionMenu.rightImageId,
                      leftClipId: transitionMenu.leftClipId,
                      rightClipId: transitionMenu.rightClipId,
                    });
                  if (!isCurrentStorySession()) return;
                  if (result.applied) setTransitionMenu(null);
                } finally {
                  if (isCurrentStorySession()) setPending(false);
                }
              }}
            >
              {pending
                ? _ui("正在生成确认卡…")
                : _ui("用左右抽帧生成 {0} 秒覆盖视频…", [transitionMenu.durationSec])}
            </button>
            {timeline.canPasteVisualObject ? (
              <button
                type="button"
                role="menuitem"
                disabled={pending}
                className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50"
                onClick={() => {
                  setTransitionMenu(null);
                  onOpenPasteMenu({
                    clientX: transitionMenu.clientX,
                    clientY: transitionMenu.clientY,
                    timelineFrame: transitionMenu.timelineFrame,
                    visualLayer,
                  });
                }}
              >
                {_ui("粘贴到这一层")}</button>
            ) : null}
          </div>
        ) : null}
        {frameMenu ? (
          <div
            role="menu"
            aria-label={_ui("抽帧操作")}
            className="fixed z-[110] min-w-48 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
            style={{
              left: Math.min(frameMenu.clientX, window.innerWidth - 208),
              top: Math.min(frameMenu.clientY, window.innerHeight - 120),
            }}
            onPointerDown={event => event.stopPropagation()}
            onContextMenu={event => event.preventDefault()}
            data-testid="storyboard-extracted-frame-delete-menu"
          >
            <div className="border-b border-border/60 px-2 pb-1 text-[9px] text-muted-foreground">
              {frameMenu.frames.length > 1
                ? _ui("此处有 {0} 张重叠抽帧", [frameMenu.frames.length])
                : _ui("{0} · {1} · 图片 #{2}", [frameMenu.frames[0]?.shotLabel ?? _ui("抽帧"), formatStoryboardTimestamp(frameMenu.frames[0]?.atMs ?? 0), frameMenu.frames[0]?.imageId ?? "-"])}
            </div>
            {frameMenu.frames.map(candidate => (
              <button
                key={candidate.imageId}
                type="button"
                role="menuitem"
                disabled={
                  deletingImageId != null || !timeline.onDeleteExtractedFrame
                }
                className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-destructive transition enabled:hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                data-testid={`storyboard-extracted-frame-delete-action-${candidate.imageId}`}
                onClick={async () => {
                  if (
                    !timeline.onDeleteExtractedFrame ||
                    deletingImageId != null
                  )
                    return;
                  setDeletingImageId(candidate.imageId);
                  setDeleteError(null);
                  try {
                    const result = await timeline.onDeleteExtractedFrame(
                      candidate.imageId
                    );
                    if (!isCurrentStorySession()) return;
                    if (result.applied) {
                      setFrameMenu(current => {
                        if (!current) return null;
                        const remaining = current.frames.filter(
                          item => item.imageId !== candidate.imageId
                        );
                        return remaining.length > 0
                          ? { ...current, frames: remaining }
                          : null;
                      });
                    } else {
                      setDeleteError(result.reason ?? "删除抽帧失败");
                    }
                  } finally {
                    if (isCurrentStorySession()) setDeletingImageId(null);
                  }
                }}
              >
                {deletingImageId === candidate.imageId ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                {deletingImageId === candidate.imageId
                  ? _ui("正在删除…")
                  : frameMenu.frames.length > 1
                    ? _ui("删除 {0} {1} · 图片 #{2}", [candidate.shotLabel, formatStoryboardTimestamp(candidate.atMs), candidate.imageId])
                    : _ui("删除这张抽帧")}
              </button>
            ))}
            {deleteError ? (
              <p
                role="alert"
                className="max-w-52 px-2 py-1 text-[9px] text-destructive"
              >
                {deleteError}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
