import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import type { StoryShotEditableField } from "@shared/shotDirector";
import type { SubtitleCue } from "@shared/timelineSubtitleModel";
import { formatTimelineTimecode, msToPx, type TimelineViewport } from "@shared/timelineViewport";
import {
  STORY_ARC_BEATS,
  buildStoryArcTimeline,
  formatIntensityAsEmotionCharge,
  type StoryArcBeat,
  type StoryArcPoint,
} from "@shared/storyArcTimeline";
import { STORYBOARD_RULER_HEIGHT } from "@/features/storyAgent/views/StoryboardTimelineRuler";
import { useTrackHeaderRail } from "./StoryboardHeaderRailContext";
import type { StoryboardEditShot } from "./StoryboardVisualLayerRow";

/**
 * 一条带子从上到下：阶段文字 → 节点与竖线 → 时间刻度数字（见 StoryboardTimelineRuler，贴在底部）。
 * 竖线从刻度线向上长到该镜头的张力高度。
 */
export const EMOTION_ARC_HEIGHT = 52;
const ARC_PAD_TOP = 16;
const ARC_PAD_BOTTOM = STORYBOARD_RULER_HEIGHT + 2;
const DRAG_THRESHOLD_PX = 3;
const TIME_LABEL_MIN_GAP_PX = 32;

export function emotionArcY(intensity: number): number {
  const clamped = Math.max(10, Math.min(95, intensity));
  const t = (clamped - 10) / 85;
  return EMOTION_ARC_HEIGHT - ARC_PAD_BOTTOM - t * (EMOTION_ARC_HEIGHT - ARC_PAD_TOP - ARC_PAD_BOTTOM);
}

export function intensityFromArcY(localY: number): number {
  const usable = EMOTION_ARC_HEIGHT - ARC_PAD_TOP - ARC_PAD_BOTTOM;
  const t = (EMOTION_ARC_HEIGHT - ARC_PAD_BOTTOM - localY) / usable;
  return Math.max(10, Math.min(95, Math.round(10 + t * 85)));
}

export function buildEmotionArcPath(points: readonly { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i]!;
    const p1 = points[i + 1]!;
    const dx = (p1.x - p0.x) * 0.42;
    d += ` C ${(p0.x + dx).toFixed(1)} ${p0.y.toFixed(1)}, ${(p1.x - dx).toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function buildEmotionArcAreaPath(
  points: readonly { x: number; y: number }[],
  height = EMOTION_ARC_HEIGHT
): string {
  if (points.length < 2) return "";
  const stroke = buildEmotionArcPath(points);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${stroke} L ${last.x.toFixed(1)} ${height} L ${first.x.toFixed(1)} ${height} Z`;
}

export function buildEmotionArcSavePatch(draft: {
  beat: StoryArcBeat;
  emotion: string;
  intensity: number;
  emotionDelta: string;
}): Partial<Record<StoryShotEditableField, string>> {
  return {
    beat: draft.beat,
    emotion: draft.emotion.trim(),
    emotionCharge: formatIntensityAsEmotionCharge(draft.intensity),
    emotionDelta: draft.emotionDelta.trim(),
  };
}

export const EMOTION_ARC_RESET_PATCH: Partial<Record<StoryShotEditableField, string>> = {
  beat: "",
  emotion: "",
  emotionCharge: "",
  emotionDelta: "",
};

function formatRange(startMs: number, endMs: number): string {
  return `${(startMs / 1000).toFixed(1)}s–${(endMs / 1000).toFixed(1)}s`;
}

function sourceBadgeLabel(source: StoryArcPoint["source"]): string {
  if (source === "manual") return "已手动调整";
  if (source === "creation-emotion") return "作品情绪";
  return "自动推算";
}

function TimelineEmotionArcHeader({ rhythmSummary }: { rhythmSummary: string }) {
  const _ui = useDesktopUiText();
  const rail = useTrackHeaderRail();
  const expanded = rail.expanded;
  return (
    <div
      role="rowheader"
      data-storyboard-header-rail="true"
      data-header-expanded={expanded ? "true" : "false"}
      className={`sticky left-0 min-w-0 border-b border-r text-[9px] font-semibold text-muted-foreground ${
        expanded ? "z-50" : "z-20"
      }`}
      style={{
        gridRow: 1,
        gridColumn: 1,
        alignSelf: "start",
        height: EMOTION_ARC_HEIGHT - STORYBOARD_RULER_HEIGHT,
        borderColor: "color-mix(in srgb, var(--panel-border) 56%, transparent)",
        background: "var(--background)",
      }}
      onPointerEnter={rail.onPointerEnter}
      onPointerLeave={rail.onPointerLeave}
      onFocusCapture={rail.onFocusCapture}
      onBlurCapture={rail.onBlurCapture}
      title={_ui("剧情情绪起伏 · 上下拖节点调张力，点击改阶段与情绪")}
    >
      <div
        className={`absolute inset-y-0 left-0 flex flex-col justify-center border-r transition-[width,box-shadow] duration-150 ${
          expanded
            ? "w-[176px] px-2 py-1 shadow-md"
            : "w-12 items-center overflow-hidden px-1 py-1"
        }`}
        style={{
          borderColor: expanded
            ? "color-mix(in srgb, var(--panel-border) 72%, transparent)"
            : "transparent",
          background: "var(--background)",
        }}
      >
        <span className={expanded ? "text-[9px] font-semibold text-foreground/85" : "sr-only"}>
          {_ui("剧情 · 起伏")}
        </span>
        <span className={expanded ? "mt-0.5 truncate text-[8px] font-normal text-muted-foreground" : "sr-only"}>
          {rhythmSummary || _ui("拖调张力 · 点改阶段")}
        </span>
        {!expanded ? (
          <span className="text-[10px] font-medium text-muted-foreground">
            {_ui("弧")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

type PopoverState = {
  point: StoryArcPoint;
  rect: { left: number; top: number; bottom: number };
  beat: StoryArcBeat;
  emotion: string;
  intensity: number;
  emotionDelta: string;
};

export function TimelineEmotionArcRow({
  storyId,
  storyBody,
  shots,
  subtitleCues,
  viewport,
  columnSpan,
  selectedShotNo,
  playheadMs,
  position,
  disabled = false,
  onSelectShot,
  onUpdateShotFields,
}: {
  storyId?: number | null;
  /** Optional explicit story body override (primarily for tests). */
  storyBody?: unknown;
  shots: readonly StoryboardEditShot[];
  subtitleCues?: readonly SubtitleCue[];
  viewport: TimelineViewport;
  columnSpan: number;
  selectedShotNo: number | null;
  playheadMs?: number;
  position?: { subscribe: (listener: () => void) => () => void; getTimeMs: () => number };
  disabled?: boolean;
  onSelectShot?: (shotNo: number) => void;
  onUpdateShotFields?: (
    stableShotId: string,
    patch: Partial<Record<StoryShotEditableField, string>>
  ) => Promise<void>;
}) {
  const _ui = useDesktopUiText();
  const storyQuery = trpc.storyAgent.storyGet.useQuery(
    { id: storyId! },
    { enabled: Boolean(storyId) && storyBody === undefined, staleTime: 30_000 }
  );
  const effectiveBody = storyBody !== undefined ? storyBody : storyQuery.data?.body;

  const trackRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    stableShotId: string;
    point: StoryArcPoint;
    startY: number;
    moved: boolean;
    intensity: number;
    targetEl: HTMLButtonElement;
  } | null>(null);

  const [dragOverride, setDragOverride] = useState<{
    stableShotId: string;
    intensity: number;
  } | null>(null);
  const [hovered, setHovered] = useState<{
    point: StoryArcPoint;
    rect: { left: number; bottom: number };
  } | null>(null);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [saving, setSaving] = useState(false);

  const shotRecords = useMemo(
    () =>
      shots.map(s => ({
        stableShotId: s.stableShotId,
        shotNo: s.shotNo,
        timing: s.timing,
        timelineItem: s.timelineItem,
        visualLayer: s.timelineItem?.visualLayer ?? s.timing.visualLayer ?? 0,
        storyArc: s.storyArc,
        dialogue: s.storyArc?.dialogue,
        emotion: s.storyArc?.emotion,
        beat: s.storyArc?.beat,
        emotionCharge: s.storyArc?.emotionCharge,
        emotionDelta: s.storyArc?.emotionDelta,
        mood: s.storyArc?.mood,
        intent: s.storyArc?.intent,
      })),
    [shots]
  );

  const arc = useMemo(
    () => buildStoryArcTimeline({ body: effectiveBody, shots: shotRecords, subtitleCues }),
    [effectiveBody, shotRecords, subtitleCues]
  );

  const plotted = useMemo(
    () =>
      arc.points.map(point => {
        const activeIntensity =
          dragOverride?.stableShotId === point.stableShotId
            ? dragOverride.intensity
            : point.intensity;
        return {
          point:
            activeIntensity === point.intensity
              ? point
              : { ...point, intensity: activeIntensity },
          x: Math.max(6, msToPx(viewport, point.startMs)),
          y: emotionArcY(activeIntensity),
        };
      }),
    [arc.points, dragOverride, viewport]
  );

  const strokePath = useMemo(() => buildEmotionArcPath(plotted), [plotted]);

  const stageLabels = useMemo(() => {
    const out: Array<{ key: string; label: string; x: number; y: number }> = [];
    let lastBeat = "";
    let lastX = -999;
    for (const item of plotted) {
      if (item.point.beat !== lastBeat && item.x - lastX >= 48) {
        out.push({
          key: `${item.point.stableShotId}-${item.point.beat}`,
          label: item.point.beat,
          x: item.x,
          y: item.y,
        });
        lastBeat = item.point.beat;
        lastX = item.x;
      }
    }
    return out;
  }, [plotted]);

  // 每根竖线底部标该镜头的开始时间；相邻两个标签不足 TIME_LABEL_MIN_GAP_PX 时跳过后一个，缩放放大后会逐步显示全。
  const timeLabels = useMemo(() => {
    const out: Array<{ key: string; text: string; x: number }> = [];
    let lastX = -999;
    for (const item of plotted) {
      if (item.x - lastX < TIME_LABEL_MIN_GAP_PX) continue;
      out.push({
        key: item.point.stableShotId,
        text: formatTimelineTimecode(item.point.startMs),
        x: item.x,
      });
      lastX = item.x;
    }
    return out;
  }, [plotted]);

  useEffect(() => {
    const sync = () => {
      const el = playheadRef.current;
      if (!el) return;
      const ms = position ? position.getTimeMs() : playheadMs ?? 0;
      const clampedMs = Math.max(0, Math.min(Math.max(0, viewport.totalMs), ms));
      el.style.transform = `translate3d(${msToPx(viewport, clampedMs)}px, 0, 0)`;
    };
    sync();
    return position?.subscribe(sync);
  }, [position, playheadMs, viewport]);

  useEffect(() => {
    if (!popover) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPopover(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [popover]);

  const commitDrag = useCallback(
    async (point: StoryArcPoint, finalIntensity: number) => {
      if (!onUpdateShotFields || disabled) return;
      setSaving(true);
      try {
        await onUpdateShotFields(point.stableShotId, {
          emotionCharge: formatIntensityAsEmotionCharge(finalIntensity),
          beat: point.beat,
          emotion: point.emotion,
        });
      } finally {
        setSaving(false);
      }
    },
    [onUpdateShotFields, disabled]
  );

  const openPopoverFor = useCallback(
    (point: StoryArcPoint, el: HTMLElement) => {
      onSelectShot?.(point.shotNo);
      setHovered(null);
      const rect = el.getBoundingClientRect();
      setPopover({
        point,
        rect: { left: rect.left, top: rect.top, bottom: rect.bottom },
        beat: point.beat,
        emotion: point.emotion,
        intensity: point.intensity,
        emotionDelta: point.emotionDelta,
      });
    },
    [onSelectShot]
  );

  const handleNodePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, point: StoryArcPoint) => {
      if (event.button !== 0 || disabled) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      dragRef.current = {
        pointerId: event.pointerId,
        stableShotId: point.stableShotId,
        point,
        startY: event.clientY,
        moved: false,
        intensity: point.intensity,
        targetEl: event.currentTarget,
      };
    },
    [disabled]
  );

  const handleNodePointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.abs(event.clientY - drag.startY) <= DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    setHovered(null);
    const trackRect = trackRef.current?.getBoundingClientRect();
    if (!trackRect) return;
    const nextIntensity = intensityFromArcY(event.clientY - trackRect.top);
    drag.intensity = nextIntensity;
    setDragOverride({ stableShotId: drag.stableShotId, intensity: nextIntensity });
  }, []);

  const handleNodePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      dragRef.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      setDragOverride(null);
      if (drag.moved) {
        if (drag.intensity !== drag.point.intensity) {
          void commitDrag(drag.point, drag.intensity);
        }
      } else {
        openPopoverFor(drag.point, drag.targetEl);
      }
    },
    [commitDrag, openPopoverFor]
  );

  const handleSavePopover = async () => {
    if (!popover || !onUpdateShotFields || disabled) {
      setPopover(null);
      return;
    }
    setSaving(true);
    try {
      await onUpdateShotFields(
        popover.point.stableShotId,
        buildEmotionArcSavePatch({
          beat: popover.beat,
          emotion: popover.emotion,
          intensity: popover.intensity,
          emotionDelta: popover.emotionDelta,
        })
      );
      setPopover(null);
    } finally {
      setSaving(false);
    }
  };

  const handleResetPopover = async () => {
    if (!popover || !onUpdateShotFields || disabled) {
      setPopover(null);
      return;
    }
    setSaving(true);
    try {
      await onUpdateShotFields(popover.point.stableShotId, EMOTION_ARC_RESET_PATCH);
      setPopover(null);
    } finally {
      setSaving(false);
    }
  };

  if (plotted.length === 0) return null;

  return (
    <>
      <TimelineEmotionArcHeader rhythmSummary={arc.rhythmSummary} />
      <div
        role="cell"
        ref={trackRef}
        data-testid="timeline-emotion-arc-row"
        aria-label={_ui("剧情与情绪起伏曲线")}
        className="relative overflow-hidden border-b"
        style={{
          gridRow: 1,
          gridColumn: `2 / span ${Math.max(1, columnSpan)}`,
          alignSelf: "start",
          height: EMOTION_ARC_HEIGHT,
          width: Math.max(1, viewport.contentWidth),
          borderColor: "color-mix(in srgb, var(--panel-border) 50%, transparent)",
          // 颜色跟随当前界面风格（五行五色 + 默认），见 index.css 的 --nayin-accent 系列。
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--nayin-accent) 7%, transparent) 0%, transparent 100%)",
        }}
      >
        {/* 每个镜头一根竖线：从底部长到该镜头的张力高度，平时不画连续曲线。
            拖动某个节点时才画出连起各节点的线，方便和相邻镜头比高低。 */}
        <svg
          width={Math.max(1, viewport.contentWidth)}
          height={EMOTION_ARC_HEIGHT}
          className="pointer-events-none block"
          aria-hidden="true"
        >
          {plotted.map(({ point, x, y }) => (
            <line
              key={`stem-${point.stableShotId}`}
              data-testid={`emotion-arc-stem-${point.stableShotId}`}
              x1={x}
              x2={x}
              y1={EMOTION_ARC_HEIGHT - STORYBOARD_RULER_HEIGHT}
              y2={y}
              style={{ stroke: "var(--nayin-accent)", strokeOpacity: 0.6 }}
              strokeWidth={1.25}
              strokeLinecap="round"
            />
          ))}
          {dragOverride && strokePath ? (
            <path
              data-testid="emotion-arc-drag-line"
              d={strokePath}
              fill="none"
              style={{ stroke: "var(--nayin-accent-bright)" }}
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
        </svg>

        {/* 竖线底部的开始时间：几分几秒一眼可读。 */}
        {timeLabels.map(lbl => (
          <span
            key={lbl.key}
            data-testid={`emotion-arc-time-${lbl.key}`}
            aria-hidden="true"
            className={`pointer-events-none absolute select-none whitespace-nowrap font-mono text-[9px] leading-none tabular-nums text-muted-foreground ${
              lbl.x < 14 ? "" : "-translate-x-1/2"
            }`}
            style={{
              left: Math.min(lbl.x, Math.max(0, viewport.contentWidth - 14)),
              top: EMOTION_ARC_HEIGHT - STORYBOARD_RULER_HEIGHT + 2,
            }}
          >
            {lbl.text}
          </span>
        ))}

        {/* Subtle inline beat transition labels */}
        {stageLabels.map(lbl => (
          <span
            key={lbl.key}
            aria-hidden="true"
            className="pointer-events-none absolute select-none whitespace-nowrap text-[8.5px] font-medium leading-none"
            style={{
              // 阶段文字统一放在带子最上面，节点在它下方。
              left: Math.max(4, Math.min(viewport.contentWidth - 26, lbl.x - 10)),
              top: 2,
              color: "var(--nayin-accent-dim)",
            }}
          >
            {lbl.label}
          </span>
        ))}

        {/* Interactive nodes */}
        {plotted.map(({ point, x, y }) => {
          const isSelected = selectedShotNo === point.shotNo;
          const isAuthored = point.source !== "inferred";
          return (
            <button
              key={point.stableShotId}
              type="button"
              data-testid={`emotion-arc-node-${point.stableShotId}`}
              data-source={point.source}
              aria-label={_ui("第 {0} 镜 · {1} · {2} · 张力 {3}/100", [
                String(point.shotNo).padStart(2, "0"),
                point.beat,
                point.emotion,
                point.intensity,
              ])}
              disabled={disabled}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--nayin-accent)] ${
                disabled ? "cursor-default opacity-60" : "cursor-ns-resize hover:scale-125"
              }`}
              style={{
                left: x,
                top: y,
                width: isSelected ? 11 : 9,
                height: isSelected ? 11 : 9,
                background: isAuthored ? "var(--nayin-accent)" : "var(--background)",
                border: `1.75px solid ${isSelected ? "var(--nayin-accent-dim)" : "var(--nayin-accent-bright)"}`,
                boxShadow: isSelected ? "0 0 0 3px var(--nayin-glow)" : "none",
              }}
              onPointerDown={e => handleNodePointerDown(e, point)}
              onPointerMove={handleNodePointerMove}
              onPointerUp={handleNodePointerUp}
              onPointerEnter={e => {
                if (popover || dragRef.current) return;
                const rect = e.currentTarget.getBoundingClientRect();
                setHovered({ point, rect: { left: rect.left, bottom: rect.bottom } });
              }}
              onPointerLeave={() => setHovered(null)}
            />
          );
        })}

        {/* Synced playhead hairline */}
        <div
          ref={playheadRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-px bg-red-500/75"
        />
      </div>

      {/* Lightweight hover tooltip */}
      {hovered && !popover && typeof window !== "undefined"
        ? createPortal(
            <div
              role="tooltip"
              className="pointer-events-none fixed z-[180] max-w-[260px] rounded-md border bg-popover px-2.5 py-1.5 text-[11px] leading-snug text-popover-foreground shadow-md"
              style={{
                left: Math.min(Math.max(8, hovered.rect.left - 80), window.innerWidth - 270),
                top: Math.min(hovered.rect.bottom + 8, window.innerHeight - 110),
              }}
            >
              <div className="font-medium">
                第 {String(hovered.point.shotNo).padStart(2, "0")} 镜 · {hovered.point.beat} ·{" "}
                {hovered.point.emotion}（{hovered.point.intensity}/100 · {hovered.point.trend}）
              </div>
              {hovered.point.alignedDialogue ? (
                <p className="mt-0.5 line-clamp-2 text-[10.5px] text-muted-foreground">
                  {hovered.point.alignedDialogue}
                </p>
              ) : null}
              <p className="mt-0.5 text-[10px] text-muted-foreground/80">
                {_ui("上下拖动调张力 · 点击微调")}
              </p>
            </div>,
            window.document.body
          )
        : null}

      {/* Inline anchored editor popover */}
      {popover && typeof window !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[190]"
              onPointerDown={() => setPopover(null)}
            >
              <div
                role="dialog"
                aria-label={_ui("调整镜头情绪与阶段")}
                data-testid="emotion-arc-popover"
                className="fixed w-[292px] space-y-2.5 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-xl"
                style={{
                  left: Math.min(Math.max(10, popover.rect.left - 120), window.innerWidth - 306),
                  top: Math.min(popover.rect.bottom + 8, window.innerHeight - 320),
                }}
                onPointerDown={e => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    第 {String(popover.point.shotNo).padStart(2, "0")} 镜 ·{" "}
                    {formatRange(popover.point.startMs, popover.point.endMs)}
                  </span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {_ui(sourceBadgeLabel(popover.point.source))}
                  </span>
                </div>

                {popover.point.alignedDialogue ? (
                  <p className="line-clamp-2 rounded bg-muted/50 px-2 py-1 text-[11px] leading-4 text-muted-foreground">
                    {_ui("台词：{0}", [popover.point.alignedDialogue])}
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-1" role="group" aria-label={_ui("叙事阶段")}>
                  {STORY_ARC_BEATS.map(beat => {
                    const active = popover.beat === beat;
                    return (
                      <button
                        key={beat}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPopover(prev => (prev ? { ...prev, beat } : null))}
                        className={`rounded-full px-2 py-0.5 text-[11px] transition ${
                          active
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {beat}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1">
                  <label className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{_ui("张力强度")}</span>
                    <span className="font-mono text-foreground">{popover.intensity}/100</span>
                  </label>
                  <input
                    type="range"
                    min={10}
                    max={95}
                    value={popover.intensity}
                    aria-label={_ui("张力强度")}
                    onChange={e =>
                      setPopover(prev =>
                        prev ? { ...prev, intensity: Number(e.currentTarget.value) } : null
                      )
                    }
                    className="w-full accent-[var(--primary)]"
                  />
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-muted-foreground">{_ui("情绪")}</span>
                  <input
                    type="text"
                    value={popover.emotion}
                    maxLength={40}
                    placeholder={_ui("例如：紧张对峙、沉重受挫")}
                    onChange={e =>
                      setPopover(prev => (prev ? { ...prev, emotion: e.target.value } : null))
                    }
                    className="w-full rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-primary/40"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-muted-foreground">{_ui("节奏与起伏说明")}</span>
                  <input
                    type="text"
                    value={popover.emotionDelta}
                    maxLength={120}
                    placeholder={_ui("例如：前摇微停再落下，放慢推进")}
                    onChange={e =>
                      setPopover(prev =>
                        prev ? { ...prev, emotionDelta: e.target.value } : null
                      )
                    }
                    className="w-full rounded border bg-background px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-primary/40"
                  />
                </label>

                <div className="flex items-center justify-between pt-1">
                  {popover.point.source === "manual" ? (
                    <button
                      type="button"
                      disabled={saving || disabled || !onUpdateShotFields}
                      onClick={() => void handleResetPopover()}
                      className="text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40"
                    >
                      {_ui("恢复自动")}
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">
                      {_ui("拖拽或保存后写入")}
                    </span>
                  )}
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPopover(null)}
                      className="rounded border px-2.5 py-1 text-[11px] hover:bg-muted"
                    >
                      {_ui("取消")}
                    </button>
                    <button
                      type="button"
                      disabled={saving || disabled || !onUpdateShotFields}
                      onClick={() => void handleSavePopover()}
                      className="rounded bg-primary px-2.5 py-1 text-[11px] text-primary-foreground disabled:opacity-40"
                    >
                      {saving ? _ui("保存中…") : _ui("保存")}
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            window.document.body
          )
        : null}
    </>
  );
}
