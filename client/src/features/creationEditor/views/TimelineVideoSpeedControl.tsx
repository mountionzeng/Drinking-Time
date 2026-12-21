import { useEffect, useRef, useState } from "react";
import type { VisualObjectRef } from "@shared/visualObject";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import {
  clampVideoPlaybackRate,
  formatVideoSpeedButtonLabel,
  stepVideoPlaybackRate,
  VIDEO_PLAYBACK_RATE_MAX,
  VIDEO_PLAYBACK_RATE_MIN,
  VIDEO_PLAYBACK_RATE_STEP,
} from "../timelineVideoSpeed";

export function TimelineVideoSpeedControl({
  target,
  playbackRate,
  disabled = false,
  buttonClassName,
  testId = "context-bar-video-speed",
  onChangeRate,
}: {
  target: VisualObjectRef;
  playbackRate: number;
  disabled?: boolean;
  buttonClassName: string;
  testId?: string;
  onChangeRate: (
    target: VisualObjectRef,
    nextRate: number
  ) => Promise<void> | void;
}) {
  const ui = useUiText();
  const [open, setOpen] = useState(false);
  const [draftRate, setDraftRate] = useState(() =>
    clampVideoPlaybackRate(playbackRate)
  );
  const [saving, setSaving] = useState(false);
  const draggingRef = useRef(false);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef(clampVideoPlaybackRate(playbackRate));
  const pendingRateRef = useRef<number | null>(null);

  useEffect(() => {
    const normalized = clampVideoPlaybackRate(playbackRate);
    lastCommittedRef.current = normalized;
    if (!draggingRef.current && wheelTimerRef.current == null) {
      setDraftRate(normalized);
    }
  }, [playbackRate, open]);

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current != null) {
        clearTimeout(wheelTimerRef.current);
      }
    };
  }, []);

  const commitRate = (nextRaw: number) => {
    const next = clampVideoPlaybackRate(nextRaw);
    if (wheelTimerRef.current != null) {
      clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = null;
    }
    pendingRateRef.current = null;
    setDraftRate(next);
    if (Math.abs(next - lastCommittedRef.current) < 0.005) return;
    lastCommittedRef.current = next;
    setSaving(true);
    void Promise.resolve(onChangeRate(target, next)).finally(() => {
      setSaving(false);
    });
  };

  const scheduleWheelCommit = (next: number) => {
    pendingRateRef.current = next;
    if (wheelTimerRef.current != null) {
      clearTimeout(wheelTimerRef.current);
    }
    wheelTimerRef.current = setTimeout(() => {
      wheelTimerRef.current = null;
      if (pendingRateRef.current != null) {
        commitRate(pendingRateRef.current);
      }
    }, 220);
  };

  return (
    <Popover
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen && pendingRateRef.current != null) {
          commitRate(pendingRateRef.current);
        }
        setOpen(nextOpen);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId}
          className={buttonClassName}
          disabled={disabled || saving}
          title={ui("点击打开倍速滑轮，支持拖动滑块或滚动滚轮调速")}
        >
          {ui(formatVideoSpeedButtonLabel(draftRate))}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        data-testid="context-bar-video-speed-popover"
        className="z-[120] w-56 rounded-lg border border-[var(--panel-border)] bg-background p-2.5 text-foreground shadow-lg"
        onPointerDown={event => event.stopPropagation()}
        onWheel={event => {
          event.preventDefault();
          event.stopPropagation();
          if (disabled || saving || event.deltaY === 0) return;
          const step = event.deltaY < 0 ? VIDEO_PLAYBACK_RATE_STEP : -VIDEO_PLAYBACK_RATE_STEP;
          setDraftRate(current => {
            const next = stepVideoPlaybackRate(current, step);
            scheduleWheelCommit(next);
            return next;
          });
        }}
      >
        <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-foreground">{ui("视频倍速")}</span>
          <div className="flex items-center gap-1.5">
            <span
              data-testid="context-bar-video-speed-value"
              className="font-mono font-semibold text-[var(--nayin-accent)]"
            >
              {draftRate.toFixed(2)}x
            </span>
            {Math.abs(draftRate - 1) >= 0.01 ? (
              <button
                type="button"
                data-testid="context-bar-video-speed-reset"
                className="rounded-full border border-[var(--panel-border)] px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => commitRate(1)}
              >
                {ui("重置")}
              </button>
            ) : null}
          </div>
        </div>
        <input
          type="range"
          data-testid="context-bar-video-speed-slider"
          aria-label={ui("视频倍速滑块")}
          min={VIDEO_PLAYBACK_RATE_MIN}
          max={VIDEO_PLAYBACK_RATE_MAX}
          step={VIDEO_PLAYBACK_RATE_STEP}
          value={draftRate}
          disabled={disabled || saving}
          className="h-2 w-full cursor-pointer accent-[var(--nayin-accent)]"
          onPointerDown={() => {
            draggingRef.current = true;
          }}
          onChange={event => {
            const next = clampVideoPlaybackRate(Number(event.target.value));
            setDraftRate(next);
          }}
          onPointerUp={event => {
            draggingRef.current = false;
            commitRate(Number(event.currentTarget.value));
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            setDraftRate(lastCommittedRef.current);
          }}
          onKeyUp={event => {
            if (
              event.key === "ArrowLeft" ||
              event.key === "ArrowRight" ||
              event.key === "ArrowUp" ||
              event.key === "ArrowDown" ||
              event.key === "Home" ||
              event.key === "End"
            ) {
              commitRate(Number(event.currentTarget.value));
            }
          }}
        />
        <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
          <span>0.25x</span>
          <span>1.0x</span>
          <span>4.0x</span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
