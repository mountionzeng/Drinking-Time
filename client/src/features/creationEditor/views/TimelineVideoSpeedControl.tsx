import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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

function visualTargetKey(target: VisualObjectRef): string {
  if (target.type === "owned-video-clip") {
    return `clip:${target.ownerStableShotId}:${target.clipId}`;
  }
  if (target.type === "story-shot") {
    return `shot:${target.stableShotId}`;
  }
  return `img:${target.ownerStableShotId}:${target.clipId}`;
}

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
  const [popoverEl, setPopoverEl] = useState<HTMLDivElement | null>(null);

  const draggingRef = useRef(false);
  const savingRef = useRef(false);
  const queuedRateRef = useRef<number | null>(null);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef(clampVideoPlaybackRate(playbackRate));
  const pendingRateRef = useRef<number | null>(null);
  const windowCleanupRef = useRef<(() => void) | null>(null);
  const targetRef = useRef(target);
  const onChangeRateRef = useRef(onChangeRate);
  const disabledRef = useRef(disabled);

  targetRef.current = target;
  onChangeRateRef.current = onChangeRate;
  disabledRef.current = disabled;

  const targetKey = visualTargetKey(target);

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current != null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, []);

  const detachWindowRelease = useCallback(() => {
    if (windowCleanupRef.current) {
      windowCleanupRef.current();
      windowCleanupRef.current = null;
    }
  }, []);

  const commitRate = useCallback(
    (nextRaw: number) => {
      const next = clampVideoPlaybackRate(nextRaw);
      clearCommitTimer();
      pendingRateRef.current = null;
      setDraftRate(next);
      if (savingRef.current) {
        queuedRateRef.current = next;
        return;
      }
      if (Math.abs(next - lastCommittedRef.current) < 0.005) return;

      const prevCommitted = lastCommittedRef.current;
      lastCommittedRef.current = next;
      savingRef.current = true;
      setSaving(true);

      void Promise.resolve(onChangeRateRef.current(targetRef.current, next))
        .catch(error => {
          lastCommittedRef.current = prevCommitted;
          setDraftRate(prevCommitted);
          toast.error(
            error instanceof Error ? error.message : ui("调整倍速失败")
          );
        })
        .finally(() => {
          savingRef.current = false;
          const queued = queuedRateRef.current;
          queuedRateRef.current = null;
          if (
            queued != null &&
            Math.abs(queued - lastCommittedRef.current) >= 0.005
          ) {
            commitRate(queued);
            return;
          }
          setSaving(false);
        });
    },
    [clearCommitTimer, ui]
  );

  const scheduleCommit = useCallback(
    (next: number, delayMs: number) => {
      pendingRateRef.current = next;
      clearCommitTimer();
      commitTimerRef.current = setTimeout(() => {
        commitTimerRef.current = null;
        if (pendingRateRef.current != null) {
          commitRate(pendingRateRef.current);
        }
      }, delayMs);
    },
    [clearCommitTimer, commitRate]
  );

  const finishDrag = useCallback(
    (explicitValue?: number) => {
      const wasDragging = draggingRef.current;
      draggingRef.current = false;
      detachWindowRelease();
      const candidate =
        explicitValue !== undefined ? explicitValue : pendingRateRef.current;
      if (candidate != null) {
        commitRate(candidate);
      } else if (wasDragging) {
        pendingRateRef.current = null;
      }
    },
    [commitRate, detachWindowRelease]
  );

  const attachWindowRelease = useCallback(() => {
    detachWindowRelease();
    const handleRelease = () => finishDrag();
    window.addEventListener("pointerup", handleRelease, { once: true });
    window.addEventListener("mouseup", handleRelease, { once: true });
    window.addEventListener("touchend", handleRelease, { once: true });
    windowCleanupRef.current = () => {
      window.removeEventListener("pointerup", handleRelease);
      window.removeEventListener("mouseup", handleRelease);
      window.removeEventListener("touchend", handleRelease);
    };
  }, [detachWindowRelease, finishDrag]);

  useEffect(() => {
    const normalized = clampVideoPlaybackRate(playbackRate);
    if (
      !draggingRef.current &&
      commitTimerRef.current == null &&
      pendingRateRef.current == null &&
      !savingRef.current
    ) {
      lastCommittedRef.current = normalized;
      setDraftRate(normalized);
    }
  }, [targetKey, playbackRate, open]);

  useEffect(() => {
    return () => {
      clearCommitTimer();
      detachWindowRelease();
    };
  }, [clearCommitTimer, detachWindowRelease]);

  useEffect(() => {
    if (!open || !popoverEl) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (disabledRef.current || event.deltaY === 0) return;
      const step =
        event.deltaY < 0 ? VIDEO_PLAYBACK_RATE_STEP : -VIDEO_PLAYBACK_RATE_STEP;
      setDraftRate(current => {
        const next = stepVideoPlaybackRate(current, step);
        scheduleCommit(next, 220);
        return next;
      });
    };
    popoverEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      popoverEl.removeEventListener("wheel", handleWheel);
    };
  }, [open, popoverEl, scheduleCommit]);

  return (
    <Popover
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) {
          if (draggingRef.current) {
            finishDrag();
          } else if (pendingRateRef.current != null) {
            commitRate(pendingRateRef.current);
          }
        }
        setOpen(nextOpen);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId}
          className={buttonClassName}
          disabled={disabled}
          aria-busy={saving || undefined}
          title={ui("点击打开倍速滑轮，支持拖动滑块或滚动滚轮调速")}
        >
          {ui(formatVideoSpeedButtonLabel(draftRate))}
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={setPopoverEl}
        align="start"
        side="top"
        sideOffset={8}
        collisionPadding={8}
        data-testid="context-bar-video-speed-popover"
        className="z-[120] w-56 rounded-lg border border-[var(--panel-border)] bg-background p-2.5 text-foreground shadow-lg"
        onPointerDown={event => event.stopPropagation()}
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
          disabled={disabled}
          className="h-2 w-full cursor-pointer accent-[var(--nayin-accent)]"
          onPointerDown={event => {
            draggingRef.current = true;
            attachWindowRelease();
            try {
              event.currentTarget.setPointerCapture?.(event.pointerId);
            } catch {
              // Ignore browsers/tests that do not support pointer capture here.
            }
          }}
          onChange={event => {
            const next = clampVideoPlaybackRate(Number(event.target.value));
            setDraftRate(next);
            pendingRateRef.current = next;
            if (!draggingRef.current) {
              scheduleCommit(next, 120);
            }
          }}
          onPointerUp={event => {
            finishDrag(Number(event.currentTarget.value));
          }}
          onPointerCancel={() => {
            finishDrag();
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
