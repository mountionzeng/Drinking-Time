import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatTimelineTimecode,
  msToPx,
  pxToMs,
  type TimelineViewport,
} from "@shared/timelineViewport";

/**
 * 分镜表的时间标尺与缩放控件。
 *
 * 单独成文件不是为了让 StoryboardReviewBoard 的行数好看，而是因为这两样
 * 东西只依赖一个时间视口——它们和分镜表其余部分（镜头、素材、生成流程）
 * 没有任何共享状态，堆在一起只会让那个文件更难改。
 */

/**
 * 分镜表的时间视口。
 *
 * 横轴一直是时间正比的（列宽 = 本镜时长 / 总时长 × 总宽），但总宽此前由
 * 「镜头数 × 固定列宽」定，跟时间无关——于是「每秒多少像素」这个量不存在，
 * 缩放和标尺都无从谈起。把总宽交给时间视口之后，横轴才真正是时间轴。
 */
export function storyboardZoomViewport(totalMs: number, availableWidth: number, zoom: number): TimelineViewport {
  const duration = Math.max(1000 / 30, totalMs);
  const width = Math.max(1, availableWidth);
  const fitScale = width * 1000 / duration;
  // At maximum zoom even one frame has room for a full information column.
  const maxScale = Math.max(fitScale, 248 * 30);
  const scale = fitScale * Math.pow(maxScale / fitScale, Math.max(0, Math.min(100, zoom)) / 100);
  return { totalMs: Math.max(0, totalMs), scale, contentWidth: duration * scale / 1000 };
}

/** Inverse of the existing logarithmic slider, used by pointer-anchored gestures. */
export function storyboardZoomForScale(totalMs: number, availableWidth: number, scale: number): number {
  const min = storyboardZoomViewport(totalMs, availableWidth, 0).scale;
  const max = storyboardZoomViewport(totalMs, availableWidth, 100).scale;
  if (!Number.isFinite(scale) || max <= min) return 0;
  return Math.max(0, Math.min(100, 100 * Math.log(Math.max(min, scale) / min) / Math.log(max / min)));
}

export function useStoryboardTimelineViewport(totalMs: number, availableWidth = 720) {
  const [scale, setScale] = useState(0);
  const viewport = useMemo(
    () => storyboardZoomViewport(totalMs, availableWidth, scale),
    [scale, totalMs, availableWidth]
  );
  return { viewport, scale, setScale };
}

/** 表格上方的工具条：总时长 + 缩放。 */
export function StoryboardTimelineZoomBar({
  viewport,
  scale,
  onScaleChange,
  simplified = false,
  onSimplifiedChange,
  inline = false,
}: {
  viewport: TimelineViewport;
  scale: number;
  onScaleChange: (next: number) => void;
  simplified?: boolean;
  onSimplifiedChange?: (next: boolean) => void;
  inline?: boolean;
}) {
  const _ui = useDesktopUiText();
  const step = (delta: number) =>
    onScaleChange(
      Math.min(100, Math.max(0, scale + delta))
    );
  const controls = (
    <>
      <button
        type="button"
        onClick={() => step(-4)}
        className={`flex shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground ${inline ? "h-5 w-5 text-[11px]" : "h-6 w-6"}`}
        aria-label={_ui("缩小分镜表")}
      >
        −
      </button>
      <input
        type="range"
        min={0}
        max={100}
        step={0.1}
        value={scale}
        onChange={event => onScaleChange(Number(event.currentTarget.value))}
        className={`${inline ? "w-8" : "w-24"} shrink-0 accent-[var(--primary)]`}
        aria-label={_ui("分镜表缩放")}
        title="双指捏合缩放，双指左右滑动 / Pinch to zoom, swipe to pan"
        aria-valuetext={scale === 0 ? _ui("整片适应窗口") : scale === 100 ? _ui("一帧完整信息") : `${Number(scale.toFixed(1))}%`}
      />
      <button
        type="button"
        onClick={() => step(4)}
        className={`flex shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground hover:text-foreground ${inline ? "h-5 w-5 text-[11px]" : "h-6 w-6"}`}
        aria-label={_ui("放大分镜表")}
      >
        +
      </button>
      {onSimplifiedChange && (
        <button type="button" aria-pressed={simplified}
          onClick={() => onSimplifiedChange(!simplified)}
          className="shrink-0 whitespace-nowrap rounded-md border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground">
          {inline ? _ui("简化") : _ui("简化显示")}</button>
      )}
    </>
  );
  if (inline) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
        {controls}
      </span>
    );
  }
  return (
    <div className="flex shrink-0 items-center justify-end gap-2 border-b px-2 py-1">
      <span className="mr-auto font-mono text-[20px] font-semibold tabular-nums text-red-600" data-testid="storyboard-total-duration">
        {formatTimelineTimecode(viewport.totalMs)}
      </span>
      {controls}
    </div>
  );
}

export interface StoryboardRulerTick {
  ms: number;
  left: number;
  kind: "major" | "mid" | "minor";
  label?: string;
}

const MAJOR_TICK_SECONDS = [0.5, 1, 2, 5, 10, 15, 30, 60] as const;

const RULER_SUBDIVISIONS: Record<
  (typeof MAJOR_TICK_SECONDS)[number],
  { minorSec: number; midSec?: number }
> = {
  60: { minorSec: 10, midSec: 30 },
  30: { minorSec: 5, midSec: 15 },
  15: { minorSec: 5 },
  10: { minorSec: 2, midSec: 5 },
  5: { minorSec: 1 },
  2: { minorSec: 0.5, midSec: 1 },
  1: { minorSec: 0.2, midSec: 0.5 },
  0.5: { minorSec: 0.1 },
};

/**
 * 按当前时间视口缩放动态生成标尺主刻度、中刻度与细刻度。
 * 目标主刻度间距 >= 52px，避免大段留白，也避免数字互相重叠。
 */
export function storyboardRulerTicks(
  viewport: TimelineViewport
): StoryboardRulerTick[] {
  if (viewport.totalMs < 0 || !Number.isFinite(viewport.scale) || viewport.scale <= 0) {
    return [{ ms: 0, left: 0, kind: "major", label: formatTimelineTimecode(0) }];
  }
  const majorSec =
    MAJOR_TICK_SECONDS.find(step => step * viewport.scale >= 52) ?? 60;
  const { minorSec, midSec } = RULER_SUBDIVISIONS[majorSec];
  const byMs = new Map<number, StoryboardRulerTick>();

  const addSteps = (stepSec: number, kind: StoryboardRulerTick["kind"]) => {
    const stepMs = Math.max(1, Math.round(stepSec * 1000));
    const count = Math.floor(viewport.totalMs / stepMs);
    for (let i = 0; i <= count; i++) {
      const ms = i * stepMs;
      const left = msToPx(viewport, ms);
      if (left > viewport.contentWidth + 0.5) break;
      const prev = byMs.get(ms);
      if (prev && (prev.kind === "major" || (prev.kind === "mid" && kind === "minor"))) {
        continue;
      }
      byMs.set(ms, {
        ms,
        left,
        kind,
        label: kind === "major" ? formatTimelineTimecode(ms) : undefined,
      });
    }
  };

  addSteps(minorSec, "minor");
  if (midSec !== undefined) addSteps(midSec, "mid");
  addSteps(majorSec, "major");

  return Array.from(byMs.values()).sort((a, b) => a.ms - b.ms);
}

/** 根据标尺上的指针 X 坐标反算时间点，并钳位在总时长内。 */
export function rulerMsFromClientX(
  clientX: number,
  rectLeft: number,
  viewport: TimelineViewport
): number {
  const maxMs = Math.max(0, viewport.totalMs);
  const raw = pxToMs(viewport, clientX - rectLeft);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(maxMs, Math.round(raw)));
}

/**
 * 标尺行：左边一格 sticky 标签，右边跨全部镜头列的刻度带。
 * 无边框轻量设计：支持高密刻度、悬浮时间预览，以及点击任意时间点后让红线落位并播放。
 */
/** 刻度条高度。有情绪曲线行时，刻度条贴在曲线行底部，两者共用网格第一行（见 TimelineEmotionArcRow）。 */
export const STORYBOARD_RULER_HEIGHT = 14;

export function StoryboardTimelineRulerRow({
  viewport,
  columnSpan,
  playheadMs,
  position,
  onSeek,
  onTogglePlay,
  compact = false,
}: {
  /** 编辑视图里每镜竖线底部已标开始时间，标尺只留细刻度，不再画数字。 */
  compact?: boolean;
  viewport: TimelineViewport;
  columnSpan: number;
  playheadMs?: number;
  position?: { subscribe: (listener: () => void) => () => void; getTimeMs: () => number };
  onSeek?: (ms: number) => void;
  onTogglePlay?: (playing: boolean) => void;
}) {
  const _ui = useDesktopUiText();
  const ticks = useMemo(() => storyboardRulerTicks(viewport), [viewport]);
  const playheadRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; moved: boolean } | null>(null);
  const [hoverState, setHoverState] = useState<{ left: number; ms: number } | null>(null);

  useEffect(() => {
    const sync = () => {
      const el = playheadRef.current;
      if (!el) return;
      const ms = position ? position.getTimeMs() : playheadMs ?? 0;
      const clampedMs = Math.max(0, Math.min(Math.max(0, viewport.totalMs), ms));
      const x = msToPx(viewport, clampedMs);
      el.style.transform = `translate3d(${x}px, 0, 0)`;
    };
    sync();
    return position?.subscribe(sync);
  }, [position, playheadMs, viewport]);

  const computeMs = useCallback(
    (clientX: number, target: HTMLDivElement) => {
      const rect = target.getBoundingClientRect();
      return {
        ms: rulerMsFromClientX(clientX, rect.left, viewport),
        left: Math.max(0, Math.min(viewport.contentWidth, clientX - rect.left)),
      };
    },
    [viewport]
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !onSeek) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may omit capture support.
    }
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, moved: false };
    const { ms } = computeMs(event.clientX, event.currentTarget);
    onSeek(ms);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const { ms, left } = computeMs(event.clientX, event.currentTarget);
    setHoverState({ left, ms });
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !onSeek) return;
    if (!drag.moved && Math.abs(event.clientX - drag.startX) >= 3) {
      drag.moved = true;
      onTogglePlay?.(false);
    }
    onSeek(ms);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture wasn't active.
    }
    const wasDrag = drag.moved;
    dragRef.current = null;
    const { ms } = computeMs(event.clientX, event.currentTarget);
    onSeek?.(ms);
    if (!wasDrag) {
      onTogglePlay?.(true);
    }
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
    }
  };

  return (
    <>
      <div
        role="rowheader"
        className="sticky left-0 z-40 flex items-center bg-background px-2 text-[10px] font-medium text-muted-foreground/80 select-none"
        style={{ gridRow: 1, gridColumn: 1, height: STORYBOARD_RULER_HEIGHT, alignSelf: "end" }}
      >
        {_ui("时间")}
      </div>
      <div
        role="cell"
        data-testid="storyboard-timeline-ruler"
        aria-label={_ui("时间标尺")}
        tabIndex={onSeek ? 0 : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => setHoverState(null)}
        className={`relative z-30 select-none overflow-hidden bg-transparent outline-none ${onSeek ? "cursor-pointer" : ""}`}
        style={{
          gridRow: 1,
          gridColumn: `2 / span ${Math.max(1, columnSpan)}`,
          height: STORYBOARD_RULER_HEIGHT,
          alignSelf: "end",
        }}
      >
        {ticks.map(tick => (
          <div
            key={`${tick.kind}-${tick.ms}`}
            className="pointer-events-none absolute top-0 bottom-0"
            style={{ left: tick.left }}
          >
            {tick.label && !compact ? (
              <span className="block pl-1 pt-0.5 font-mono text-[10px] leading-none tabular-nums text-muted-foreground">
                {tick.label}
              </span>
            ) : null}
            <span
              className={`absolute bottom-0 left-0 w-px ${
                tick.kind === "major"
                  ? compact ? "h-1 bg-foreground/35" : "h-2.5 bg-foreground/30"
                  : tick.kind === "mid"
                    ? compact ? "h-[3px] bg-foreground/25" : "h-1.5 bg-foreground/20"
                    : compact ? "h-[2px] bg-foreground/15" : "h-1 bg-foreground/12"
              }`}
            />
          </div>
        ))}
        {hoverState ? (
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-10"
            style={{ left: hoverState.left }}
          >
            <div className="h-full w-px bg-rose-500/35" />
            <span
              className="absolute top-0.5 -translate-x-1/2 rounded bg-foreground/85 px-1 py-0 font-mono text-[9px] leading-tight tabular-nums text-background shadow-xs"
            >
              {formatTimelineTimecode(hoverState.ms)}
            </span>
          </div>
        ) : null}
        {onSeek || position || playheadMs !== undefined ? (
          <div
            ref={playheadRef}
            data-testid="storyboard-ruler-playhead"
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 will-change-transform"
          >
            <div
              className="h-2.5 w-2.5 -translate-x-1/2 rounded-b-sm bg-rose-600 shadow-xs"
              style={{ clipPath: "polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)" }}
            />
            <div className="h-full w-px -translate-x-1/2 bg-rose-600/90" />
          </div>
        ) : null}
      </div>
    </>
  );
}
