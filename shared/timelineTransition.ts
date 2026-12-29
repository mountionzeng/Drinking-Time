import type { TimelineJoinTransition, TimelineTransitionKind } from "./storyMaterial";

/**
 * 镜头之间的转场。时长不改变时间线：转场窗口以接缝为中心，前半段混合前一镜
 * 的末尾，后半段混合后一镜的开头，缺失的另一侧画面停在边缘帧上。
 * 预览和导出共用这里的窗口与进度，两边看到的是同一个画面。
 */
export const TIMELINE_TRANSITION_KINDS = [
  "crossfade",
  "dipBlack",
  "dipWhite",
  "blink",
  "slide",
] as const satisfies readonly TimelineTransitionKind[];

export const MIN_TRANSITION_FRAMES = 6;
export const MAX_TRANSITION_FRAMES = 60;

const DEFAULT_FRAMES: Record<TimelineTransitionKind, number> = {
  crossfade: 18,
  dipBlack: 18,
  dipWhite: 18,
  blink: 12,
  slide: 18,
};

export const defaultTransitionFrames = (kind: TimelineTransitionKind) =>
  DEFAULT_FRAMES[kind];

export type ResolvedTimelineTransition = {
  leftStableShotId: string;
  rightStableShotId: string;
  boundaryFrame: number;
  kind: TimelineTransitionKind;
  /** Always even, so each side of the seam gets the same number of frames. */
  durationFrames: number;
};

export const evenFloor = (value: number) => Math.floor(value / 2) * 2;

export function normalizeTimelineTransition(value: unknown): TimelineJoinTransition | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { kind, durationFrames } = value as { kind?: unknown; durationFrames?: unknown };
  if (!TIMELINE_TRANSITION_KINDS.includes(kind as TimelineTransitionKind)) return undefined;
  const typedKind = kind as TimelineTransitionKind;
  const requested =
    typeof durationFrames === "number" && Number.isFinite(durationFrames)
      ? durationFrames
      : DEFAULT_FRAMES[typedKind];
  const clamped = Math.min(MAX_TRANSITION_FRAMES, Math.max(MIN_TRANSITION_FRAMES, requested));
  return { kind: typedKind, durationFrames: Math.max(MIN_TRANSITION_FRAMES, evenFloor(clamped)) };
}

/** 0 at the first blended frame, approaching 1 at the last; null outside the window. */
export function transitionProgress(
  join: Pick<ResolvedTimelineTransition, "boundaryFrame" | "durationFrames">,
  frame: number
): number | null {
  const start = join.boundaryFrame - join.durationFrames / 2;
  const offset = frame - start;
  if (offset < 0 || offset >= join.durationFrames) return null;
  return offset / join.durationFrames;
}
