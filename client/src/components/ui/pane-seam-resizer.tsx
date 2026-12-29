import React, { useEffect, useRef } from "react";
import type { ImperativePanelGroupHandle } from "react-resizable-panels";
import { approach, inkDirection } from "@/features/nayin/views/WatercolorScrollInk";
import { cn } from "@/lib/utils";

const DEFAULT_SCROLL_TARGET_SELECTORS = [
  '[data-testid="storyboard-scroll-viewport"]',
  ".story-chat-scroll-surface",
  ".creation-board-panel-body.overflow-y-auto",
  ".monitor-panel-body.overflow-y-auto",
] as const;

const SEAM_DRAG_LOCK_PX = 4;
const INK_IDLE_MS = 240;
const INK_RISE_TAU_MS = 280;
const INK_FALL_TAU_MS = 900;
const INK_DONE = 0.01;

export type SeamThumbMetrics = {
  visible: boolean;
  height: number;
  top: number;
  maxScrollTop: number;
  maxThumbTravel: number;
};

export function computeSeamThumb({
  scrollTop,
  scrollHeight,
  clientHeight,
  trackHeight,
  minThumbHeight = 28,
}: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  trackHeight: number;
  minThumbHeight?: number;
}): SeamThumbMetrics {
  if (scrollHeight <= clientHeight + 1 || trackHeight <= 0 || clientHeight <= 0) {
    return {
      visible: false,
      height: 0,
      top: 0,
      maxScrollTop: 0,
      maxThumbTravel: 0,
    };
  }
  const maxScrollTop = Math.max(0, scrollHeight - clientHeight);
  const rawHeight = (clientHeight / scrollHeight) * trackHeight;
  const height = Math.min(trackHeight, Math.max(minThumbHeight, rawHeight));
  const maxThumbTravel = Math.max(0, trackHeight - height);
  const progress =
    maxScrollTop > 0 ? Math.min(1, Math.max(0, scrollTop / maxScrollTop)) : 0;
  return {
    visible: true,
    height,
    top: progress * maxThumbTravel,
    maxScrollTop,
    maxThumbTravel,
  };
}

export function resolveSeamDragAxis(
  dx: number,
  dy: number,
  deadzonePx = SEAM_DRAG_LOCK_PX
): "pending" | "resize" | "scroll" {
  if (Math.hypot(dx, dy) < deadzonePx) return "pending";
  return Math.abs(dx) > Math.abs(dy) ? "resize" : "scroll";
}

export function scrollTopFromThumbDrag(
  startScrollTop: number,
  deltaY: number,
  maxScrollTop: number,
  maxThumbTravel: number
): number {
  if (maxThumbTravel <= 0 || maxScrollTop <= 0) return 0;
  return Math.min(
    maxScrollTop,
    Math.max(0, startScrollTop + (deltaY / maxThumbTravel) * maxScrollTop)
  );
}

export function clampPaneWidth(
  width: number,
  minWidth: number,
  maxWidth: number
): number {
  return Math.round(Math.min(maxWidth, Math.max(minWidth, width)));
}

export function computeSplitLayoutFromDelta(
  startLeftPct: number,
  deltaPx: number,
  containerWidthPx: number,
  minLeftPct: number,
  maxLeftPct: number
): [number, number] {
  if (containerWidthPx <= 0) {
    const clamped = Math.min(maxLeftPct, Math.max(minLeftPct, startLeftPct));
    return [clamped, 100 - clamped];
  }
  const nextLeft = Math.min(
    maxLeftPct,
    Math.max(minLeftPct, startLeftPct + (deltaPx / containerWidthPx) * 100)
  );
  return [nextLeft, 100 - nextLeft];
}

function findActiveScrollTarget(
  container: HTMLElement | null,
  selectors: readonly string[]
): HTMLElement | null {
  if (!container) return null;
  for (const selector of selectors) {
    const candidates = container.querySelectorAll<HTMLElement>(selector);
    for (let i = 0; i < candidates.length; i += 1) {
      const el = candidates[i];
      if (el.offsetHeight > 0 || el.getBoundingClientRect().height > 0) {
        return el;
      }
    }
  }
  return null;
}

type DragSession = {
  pointerId: number;
  startX: number;
  startY: number;
  mode: "pending" | "resize" | "scroll";
  scrollEl: HTMLElement | null;
  startScrollTop: number;
  thumbMetrics: SeamThumbMetrics;
};

export type PaneSeamResizerProps = {
  leftPaneRef: React.RefObject<HTMLElement | null>;
  scrollTargetSelectors?: readonly string[];
  className?: string;
  disabled?: boolean;
  ariaLabel: string;
  title?: string;
  dataSlot?: string;
  onResizeStart?: () => void;
  onResizeDelta?: (deltaX: number) => void;
  onResizeEnd?: () => void;
  onResizeStep?: (direction: -1 | 1) => void;
};

export function PaneSeamResizer({
  leftPaneRef,
  scrollTargetSelectors = DEFAULT_SCROLL_TARGET_SELECTORS,
  className,
  disabled = false,
  ariaLabel,
  title,
  dataSlot,
  onResizeStart,
  onResizeDelta,
  onResizeEnd,
  onResizeStep,
}: PaneSeamResizerProps) {
  const seamRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const scrollElRef = useRef<HTMLElement | null>(null);
  const thumbMetricsRef = useRef<SeamThumbMetrics>({
    visible: false,
    height: 0,
    top: 0,
    maxScrollTop: 0,
    maxThumbTravel: 0,
  });
  const dragRef = useRef<DragSession | null>(null);
  const savedBodyStyleRef = useRef<{ cursor: string; userSelect: string } | null>(null);
  const disabledRef = useRef(disabled);
  const callbacksRef = useRef({
    onResizeStart,
    onResizeDelta,
    onResizeEnd,
    onResizeStep,
  });

  disabledRef.current = disabled;
  callbacksRef.current = {
    onResizeStart,
    onResizeDelta,
    onResizeEnd,
    onResizeStep,
  };

  useEffect(() => {
    const seamEl = seamRef.current;
    const trackEl = trackRef.current;
    const thumbEl = thumbRef.current;
    if (!seamEl || !trackEl || !thumbEl) return;

    let observedScrollEl: HTMLElement | null = null;
    let observedContentEl: Element | null = null;
    let inkRaf = 0;
    let lastInkFrame = 0;
    let inkK = 0;
    let lastScrollAt = 0;
    let lastScrollTop = 0;

    const prefersReducedMotion = () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const stepInk = (now: number) => {
      const dt = Math.min(64, lastInkFrame ? now - lastInkFrame : 16);
      lastInkFrame = now;
      const target = now - lastScrollAt < INK_IDLE_MS ? 1 : 0;
      inkK = approach(inkK, target, dt, target > inkK ? INK_RISE_TAU_MS : INK_FALL_TAU_MS);
      if (target === 0 && inkK < INK_DONE) {
        inkK = 0;
        thumbEl.style.removeProperty("--ink-k");
        thumbEl.removeAttribute("data-ink-y");
        inkRaf = 0;
        lastInkFrame = 0;
      } else {
        thumbEl.style.setProperty("--ink-k", inkK.toFixed(3));
        inkRaf = requestAnimationFrame(stepInk);
      }
    };

    const syncThumb = () => {
      const scrollEl = observedScrollEl;
      if (!scrollEl || disabledRef.current) {
        thumbMetricsRef.current = {
          visible: false,
          height: 0,
          top: 0,
          maxScrollTop: 0,
          maxThumbTravel: 0,
        };
        thumbEl.dataset.visible = "false";
        trackEl.style.height = "0px";
        return;
      }
      const seamRect = seamEl.getBoundingClientRect();
      const scrollRect = scrollEl.getBoundingClientRect();
      if (seamRect.height <= 0 || scrollRect.height <= 0) {
        thumbEl.dataset.visible = "false";
        return;
      }
      const trackTop = Math.max(0, scrollRect.top - seamRect.top);
      const trackBottom = Math.min(seamRect.height, scrollRect.bottom - seamRect.top);
      const trackHeight = Math.max(0, trackBottom - trackTop);
      trackEl.style.top = `${trackTop}px`;
      trackEl.style.height = `${trackHeight}px`;

      const metrics = computeSeamThumb({
        scrollTop: scrollEl.scrollTop,
        scrollHeight: scrollEl.scrollHeight,
        clientHeight: scrollEl.clientHeight,
        trackHeight,
      });
      thumbMetricsRef.current = metrics;
      if (!metrics.visible) {
        thumbEl.dataset.visible = "false";
        return;
      }
      thumbEl.dataset.visible = "true";
      thumbEl.style.height = `${metrics.height}px`;
      thumbEl.style.transform = `translate(-50%, ${metrics.top}px)`;
    };

    const onScroll = () => {
      const scrollEl = observedScrollEl;
      if (scrollEl) {
        const dir = inkDirection(lastScrollTop, scrollEl.scrollTop, "y");
        lastScrollTop = scrollEl.scrollTop;
        if (dir && !prefersReducedMotion()) {
          thumbEl.setAttribute("data-ink-y", dir);
          lastScrollAt = performance.now();
          if (!inkRaf) inkRaf = requestAnimationFrame(stepInk);
        }
      }
      syncThumb();
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncThumb) : null;
    resizeObserver?.observe(seamEl);

    const bindScrollTarget = () => {
      const next = findActiveScrollTarget(leftPaneRef.current, scrollTargetSelectors);
      const nextContent = next?.firstElementChild ?? null;
      if (next === observedScrollEl && nextContent === observedContentEl) {
        syncThumb();
        return;
      }
      if (observedScrollEl && observedScrollEl !== next) {
        observedScrollEl.removeEventListener("scroll", onScroll);
        resizeObserver?.unobserve(observedScrollEl);
      }
      if (observedContentEl && observedContentEl !== nextContent) {
        resizeObserver?.unobserve(observedContentEl);
      }
      observedScrollEl = next;
      observedContentEl = nextContent;
      scrollElRef.current = next;
      if (next) {
        lastScrollTop = next.scrollTop;
        next.addEventListener("scroll", onScroll, { passive: true });
        resizeObserver?.observe(next);
        if (nextContent) resizeObserver?.observe(nextContent);
      }
      syncThumb();
    };

    const mutationObserver =
      typeof MutationObserver !== "undefined" && leftPaneRef.current
        ? new MutationObserver(bindScrollTarget)
        : null;
    if (mutationObserver && leftPaneRef.current) {
      mutationObserver.observe(leftPaneRef.current, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "hidden", "style"],
      });
    }

    const onWheel = (event: WheelEvent) => {
      const scrollEl = observedScrollEl;
      if (disabledRef.current || !scrollEl) return;
      if (scrollEl.scrollHeight <= scrollEl.clientHeight + 1) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      scrollEl.scrollTop += event.deltaY;
      event.preventDefault();
    };

    seamEl.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", syncThumb);
    bindScrollTarget();
    const rafInit = requestAnimationFrame(bindScrollTarget);

    return () => {
      cancelAnimationFrame(rafInit);
      if (inkRaf) cancelAnimationFrame(inkRaf);
      window.removeEventListener("resize", syncThumb);
      seamEl.removeEventListener("wheel", onWheel);
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      if (observedScrollEl) {
        observedScrollEl.removeEventListener("scroll", onScroll);
      }
      if (savedBodyStyleRef.current) {
        document.body.style.cursor = savedBodyStyleRef.current.cursor;
        document.body.style.userSelect = savedBodyStyleRef.current.userSelect;
        savedBodyStyleRef.current = null;
      }
      dragRef.current = null;
    };
  }, [leftPaneRef, scrollTargetSelectors, disabled]);

  const lockBodyStyle = (cursor: string) => {
    if (!savedBodyStyleRef.current) {
      savedBodyStyleRef.current = {
        cursor: document.body.style.cursor,
        userSelect: document.body.style.userSelect,
      };
    }
    document.body.style.cursor = cursor;
    document.body.style.userSelect = "none";
  };

  const unlockBodyStyle = () => {
    if (!savedBodyStyleRef.current) return;
    document.body.style.cursor = savedBodyStyleRef.current.cursor;
    document.body.style.userSelect = savedBodyStyleRef.current.userSelect;
    savedBodyStyleRef.current = null;
  };

  const finishDrag = (target: HTMLDivElement, pointerId: number) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== pointerId) return;
    dragRef.current = null;
    delete target.dataset.seamActive;
    unlockBodyStyle();
    try {
      if (target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
    } catch {
      // Synthetic pointer events may not have an active capture.
    }
    if (session.mode === "resize") {
      callbacksRef.current.onResizeEnd?.();
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const startedOnThumb = Boolean(target?.closest('[data-seam-thumb="true"]'));
    const scrollEl = scrollElRef.current;
    const seamEl = event.currentTarget;

    event.preventDefault();
    try {
      seamEl.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events may throw on setPointerCapture.
    }

    const mode = startedOnThumb && scrollEl ? "pending" : "resize";
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      mode,
      scrollEl,
      startScrollTop: scrollEl?.scrollTop ?? 0,
      thumbMetrics: thumbMetricsRef.current,
    };

    if (mode === "resize") {
      seamEl.dataset.seamActive = "resize";
      lockBodyStyle("col-resize");
      callbacksRef.current.onResizeStart?.();
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const dx = event.clientX - session.startX;
    const dy = event.clientY - session.startY;
    const seamEl = event.currentTarget;

    if (session.mode === "pending") {
      const resolved = resolveSeamDragAxis(dx, dy);
      if (resolved === "pending") return;
      session.mode = resolved;
      seamEl.dataset.seamActive = resolved;
      if (resolved === "resize") {
        lockBodyStyle("col-resize");
        callbacksRef.current.onResizeStart?.();
      } else {
        lockBodyStyle("ns-resize");
      }
    }

    if (session.mode === "resize") {
      callbacksRef.current.onResizeDelta?.(dx);
    } else if (session.mode === "scroll" && session.scrollEl) {
      session.scrollEl.scrollTop = scrollTopFromThumbDrag(
        session.startScrollTop,
        dy,
        session.thumbMetrics.maxScrollTop,
        session.thumbMetrics.maxThumbTravel
      );
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    finishDrag(event.currentTarget, event.pointerId);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      callbacksRef.current.onResizeStep?.(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      callbacksRef.current.onResizeStep?.(1);
    }
  };

  return (
    <div
      ref={seamRef}
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      title={title}
      tabIndex={disabled ? -1 : 0}
      data-slot={dataSlot}
      data-disabled={disabled ? "true" : undefined}
      className={cn("pane-seam-resizer", className)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <div className="pane-seam-hit-area" aria-hidden="true" />
      <div ref={trackRef} className="pane-seam-thumb-track" aria-hidden="true">
        <div ref={thumbRef} data-seam-thumb="true" data-visible="false" className="pane-seam-thumb" />
      </div>
    </div>
  );
}

export type UnifiedResizableHandleProps = {
  panelGroupRef: React.RefObject<ImperativePanelGroupHandle | null>;
  leftPaneRef: React.RefObject<HTMLElement | null>;
  leftMinPct: number;
  leftMaxPct: number;
  stepPct?: number;
  className?: string;
  disabled?: boolean;
  "aria-label": string;
  title?: string;
};

export function UnifiedResizableHandle({
  panelGroupRef,
  leftPaneRef,
  leftMinPct,
  leftMaxPct,
  stepPct = 2,
  className,
  disabled = false,
  "aria-label": ariaLabel,
  title,
}: UnifiedResizableHandleProps) {
  const dragStateRef = useRef<{ startLeftPct: number; containerWidth: number } | null>(null);

  return (
    <PaneSeamResizer
      leftPaneRef={leftPaneRef}
      className={className}
      disabled={disabled}
      ariaLabel={ariaLabel}
      title={title}
      dataSlot="resizable-handle"
      onResizeStart={() => {
        const group = panelGroupRef.current;
        const layout = group?.getLayout();
        const startLeftPct = layout?.[0] ?? 50;
        const groupEl = leftPaneRef.current?.closest('[data-slot="resizable-panel-group"]');
        const containerWidth = groupEl?.getBoundingClientRect().width ?? 0;
        dragStateRef.current = { startLeftPct, containerWidth };
      }}
      onResizeDelta={deltaX => {
        const state = dragStateRef.current;
        const group = panelGroupRef.current;
        if (!state || !group) return;
        group.setLayout(
          computeSplitLayoutFromDelta(
            state.startLeftPct,
            deltaX,
            state.containerWidth,
            leftMinPct,
            leftMaxPct
          )
        );
      }}
      onResizeEnd={() => {
        dragStateRef.current = null;
      }}
      onResizeStep={dir => {
        const group = panelGroupRef.current;
        if (!group) return;
        const current = group.getLayout()[0] ?? 50;
        const nextLeft = Math.min(leftMaxPct, Math.max(leftMinPct, current + dir * stepPct));
        group.setLayout([nextLeft, 100 - nextLeft]);
      }}
    />
  );
}
