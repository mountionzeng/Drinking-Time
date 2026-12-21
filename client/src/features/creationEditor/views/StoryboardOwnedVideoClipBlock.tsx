import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { StoryTimelineVisualClip } from "@shared/storyMaterial";
import { videoClipId } from "@shared/visualClipModel";
import { visualObjectRefKey, type VisualObjectRef } from "@shared/visualObject";
import {
  frameToPx,
  msToPx,
  type TimelineViewport,
} from "@shared/timelineViewport";
import {
  focusStoryboardClipForDrag,
  isStoryboardClipPointerDrag,
  isStoryboardPointerOwner,
  storyboardEditFilmstripFrameUrls,
  storyboardOwnedClipNudgeBase,
} from "../storyboardEditRow";
import { storyboardVisualClipArrowMove } from "../storyboardVisualObjectInteraction";
import { StoryboardEditFilmstrip } from "./StoryboardEditFilmstrip";
import {
  clipAnchorPx,
  commitVisualClipDrag,
  resolveVisualTrackWithVerticalSnap,
  useWindowPointerContinuation,
  type StoryboardBoardTimeline,
  type StoryboardEditShot,
  type VisualObjectMenuState,
} from "./StoryboardVisualLayerRow";

export function StoryboardOwnedVideoClipBlock({
  shot,
  clip,
  visualLayer,
  viewport,
  timeline,
  selectedVisualObject,
  onSelectVisualObject,
  onNudgeVisualClip,
  onOpenObjectMenu,
  onVisualDragActiveChange,
}: {
  shot: StoryboardEditShot;
  clip: StoryTimelineVisualClip;
  visualLayer: number;
  viewport: TimelineViewport;
  timeline: StoryboardBoardTimeline;
  selectedVisualObject: VisualObjectRef | null;
  onSelectVisualObject: (object: VisualObjectRef, target: HTMLElement) => void;
  onNudgeVisualClip: (input: {
    clipId: string;
    startVisualLayer: number;
    deltaVisualLayers: number;
    startFrame: number;
    deltaFrames: number;
  }) => void;
  onOpenObjectMenu: (menu: VisualObjectMenuState) => void;
  onVisualDragActiveChange?: (active: boolean) => void;
}) {
  const object = {
    type: "owned-video-clip",
    clipId: clip.id,
    ownerStableShotId: shot.stableShotId,
  } as const;
  const nudgeBase = storyboardOwnedClipNudgeBase({
    ownerStartFrame: shot.timing.startFrame,
    clip,
  });
  const startFrame = nudgeBase.startFrame;
  const leftPx = frameToPx(viewport, startFrame);
  const widthPx = Math.max(1, msToPx(viewport, clip.durationMs));
  const selected =
    selectedVisualObject?.type === "owned-video-clip" &&
    visualObjectRefKey(selectedVisualObject) === visualObjectRefKey(object);
  const clipDetail = clip.label.trim();
  const clipTitle =
    clipDetail && clipDetail !== shot.shotLabel
      ? `${shot.shotLabel} · ${clipDetail}`
      : shot.shotLabel;
  const openMenu = (target: HTMLElement, clientX: number, clientY: number) => {
    onSelectVisualObject(object, target);
    onOpenObjectMenu({ object, clientX, clientY });
  };
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startRectLeft: number;
    startLeftPx: number | null;
    viewport: TimelineViewport;
    moved: boolean;
  } | null>(null);
  const commitPendingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const [dragPreview, setDragPreview] = useState<{
    deltaX: number;
    deltaY: number;
  } | null>(null);
  const [commitPreview, setCommitPreview] = useState<{
    deltaX: number;
    deltaY: number;
  } | null>(null);
  const activePreview = dragPreview ?? commitPreview;

  const isCurrentStorySession = () =>
    timeline.isStorySessionCurrent?.() !== false;

  const canPointerMove = Boolean(timeline.onMoveVisualClip);

  const startDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    onSelectVisualObject(object, event.currentTarget);
    if (!canPointerMove || timeline.writePending || commitPendingRef.current) {
      return;
    }
    focusStoryboardClipForDrag(event.currentTarget);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRectLeft: event.currentTarget.getBoundingClientRect().left,
      startLeftPx: clipAnchorPx(event.currentTarget),
      viewport,
      moved: false,
    };
    setDragPreview({ deltaX: 0, deltaY: 0 });
  };

  const moveDrag = (
    event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">
  ) => {
    const drag = dragRef.current;
    if (!drag || !isStoryboardPointerOwner(drag.pointerId, event.pointerId)) {
      return;
    }
    if (
      !drag.moved &&
      isStoryboardClipPointerDrag(
        { clientX: drag.startClientX, clientY: drag.startClientY },
        event
      )
    ) {
      drag.moved = true;
      suppressClickRef.current = true;
      onVisualDragActiveChange?.(true);
    }
    if (!drag.moved) return;
    setDragPreview({
      deltaX: event.clientX - drag.startClientX,
      deltaY: event.clientY - drag.startClientY,
    });
  };

  const finishDragAt = async (
    event: Pick<PointerEvent, "pointerId" | "clientX" | "clientY">
  ) => {
    const drag = dragRef.current;
    if (!drag || !isStoryboardPointerOwner(drag.pointerId, event.pointerId)) {
      return;
    }
    dragRef.current = null;
    if (drag.moved) onVisualDragActiveChange?.(false);
    setDragPreview(null);
    if (!drag.moved) return;
    const releasePreview = {
      deltaX: event.clientX - drag.startClientX,
      deltaY: event.clientY - drag.startClientY,
    };
    setCommitPreview(releasePreview);
    commitPendingRef.current = true;
    try {
      await commitVisualClipDrag({
        clipId: videoClipId(clip.id),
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
        commitPendingRef.current = false;
        setCommitPreview(null);
      }
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pending = finishDragAt(event);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    event.preventDefault();
    event.stopPropagation();
    void pending;
  };

  const cancelDrag = (event: Pick<PointerEvent, "pointerId">) => {
    const drag = dragRef.current;
    if (!drag || !isStoryboardPointerOwner(drag.pointerId, event.pointerId)) {
      return;
    }
    dragRef.current = null;
    if (drag.moved) onVisualDragActiveChange?.(false);
    suppressClickRef.current = false;
    setDragPreview(null);
  };

  useWindowPointerContinuation({
    active: dragPreview != null,
    onMove: moveDrag,
    onFinish: event => void finishDragAt(event),
    onCancel: cancelDrag,
  });

  return (
    <button
      type="button"
      className={`absolute bottom-0 top-0 touch-none cursor-grab overflow-hidden rounded-[2px] border bg-sky-500/45 text-left text-[8px] outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-primary ${
        activePreview
          ? "z-30 border-primary ring-1 ring-primary"
          : selected
            ? "z-20 border-primary ring-1 ring-primary"
            : "z-[18] border-white/40"
      }`}
      style={{
        left: leftPx,
        width: widthPx,
        transform: activePreview
          ? `translate(${activePreview.deltaX}px, ${activePreview.deltaY}px)`
          : undefined,
      }}
      data-testid={`storyboard-owned-video-clip-${visualLayer + 1}-${clip.id}`}
      data-pointer-clip-move={canPointerMove ? "true" : undefined}
      data-visual-object-type="owned-video-clip"
      data-visual-object-id={clip.id}
      data-visual-owner={shot.stableShotId}
      data-batch-selected={timeline.multipleSelectedKeys?.has(visualObjectRefKey(object)) || undefined}
      data-visual-clip-move-target="true"
      aria-selected={
        timeline.multipleSelectedKeys?.has(visualObjectRefKey(object)) ||
        selected
      }
      title={clipTitle}
      aria-label={`${clipTitle}，视频片段，视觉层 ${visualLayer + 1}`}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+F10 ContextMenu"
      draggable={false}
      onPointerDown={startDrag}
      onPointerMove={canPointerMove ? moveDrag : undefined}
      onPointerUp={canPointerMove ? finishDrag : undefined}
      onPointerCancel={canPointerMove ? cancelDrag : undefined}
      onLostPointerCapture={canPointerMove ? cancelDrag : undefined}
      onClick={event => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        event.stopPropagation();
        timeline.onTogglePlay(false);
        onSelectVisualObject(object, event.currentTarget);
      }}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
        openMenu(event.currentTarget, event.clientX, event.clientY);
      }}
      onKeyDown={event => {
        if (
          storyboardVisualClipArrowMove({
            event,
            onMove: (deltaFrames, deltaVisualLayers) => {
              onNudgeVisualClip({
                clipId: nudgeBase.clipId,
                startVisualLayer: nudgeBase.startVisualLayer,
                deltaVisualLayers,
                startFrame,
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
        const rect = event.currentTarget.getBoundingClientRect();
        openMenu(
          event.currentTarget,
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        );
      }}
    >
      <StoryboardEditFilmstrip
        frameUrls={storyboardEditFilmstripFrameUrls({
          source: {
            takeId: clip.takeId,
            rangeId: clip.rangeId,
            sourceStartSec: clip.sourceStartSec,
            sourceEndSec: clip.sourceEndSec,
            reverse: clip.effects?.reverse,
          },
          durationMs: clip.durationMs,
        })}
        posterUrl={null}
        testId={`storyboard-owned-video-filmstrip-${clip.id}`}
      />
      <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex h-4 items-end justify-center bg-gradient-to-t from-black/70 to-transparent px-1 pb-0.5 font-mono text-[8px] leading-none text-white drop-shadow-sm">
        <span className="truncate">{shot.shotLabel}</span>
      </span>
    </button>
  );
}
