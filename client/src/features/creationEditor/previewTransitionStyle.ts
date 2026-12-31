import { transitionProgress, type ResolvedTimelineTransition } from "@shared/timelineTransition";

export type PreviewTransitionLayers = {
  /** 前一镜的画面（冻结帧）。 */
  outgoing: { opacity: number; translateXPercent: number };
  /** 后一镜的画面（实时视频）。 */
  incoming: { opacity: number; translateXPercent: number };
  /** 黑/白闪：盖在两层上方。 */
  veil: { color: "black" | "white"; opacity: number } | null;
  /** 眼睑闭合程度 0..1：上下两片黑幕各盖住这一比例的半屏。 */
  lids: number;
};

// 0 → 1 → 0 的三角波，进度 0.5 处为 1。
const peak = (progress: number) => 1 - Math.abs(1 - 2 * progress);

export function resolveActivePreviewTransition(input: {
  transitions: readonly ResolvedTimelineTransition[] | undefined;
  transitionFrame: number;
  activeStableShotId: string | null | undefined;
  standbyStableShotId: string | null | undefined;
}): { join: ResolvedTimelineTransition; outgoingIsMain: boolean } | null {
  const { transitions, transitionFrame, activeStableShotId, standbyStableShotId } = input;
  if (!activeStableShotId || !transitions?.length) return null;
  for (const join of transitions) {
    if (transitionProgress(join, transitionFrame) === null) continue;
    const needsStandbyBlend = join.kind === "crossfade" || join.kind === "slide";
    if (activeStableShotId === join.leftStableShotId) {
      if (!needsStandbyBlend || standbyStableShotId === join.rightStableShotId) {
        return { join, outgoingIsMain: true };
      }
    } else if (
      transitionFrame >= join.boundaryFrame &&
      activeStableShotId === join.rightStableShotId
    ) {
      return { join, outgoingIsMain: false };
    }
  }
  return null;
}

/**
 * 与导出共用 transitionProgress，所以窗口位置、时长和中点换画面的时刻完全一致；
 * 这里只负责把进度换算成 CSS 能表达的图层状态。
 */
export function previewTransitionLayers(
  join: ResolvedTimelineTransition,
  frame: number
): PreviewTransitionLayers | null {
  const progress = transitionProgress(join, frame);
  if (progress === null) return null;
  const swapped = progress >= 0.5;
  switch (join.kind) {
    case "crossfade":
      return {
        outgoing: { opacity: 1 - progress, translateXPercent: 0 },
        incoming: { opacity: progress, translateXPercent: 0 },
        veil: null,
        lids: 0,
      };
    case "dipBlack":
    case "dipWhite":
      return {
        outgoing: { opacity: swapped ? 0 : 1, translateXPercent: 0 },
        incoming: { opacity: swapped ? 1 : 0, translateXPercent: 0 },
        veil: { color: join.kind === "dipBlack" ? "black" : "white", opacity: peak(progress) },
        lids: 0,
      };
    case "blink":
      return {
        outgoing: { opacity: swapped ? 0 : 1, translateXPercent: 0 },
        incoming: { opacity: swapped ? 1 : 0, translateXPercent: 0 },
        veil: null,
        lids: peak(progress),
      };
    case "slide":
      return {
        outgoing: { opacity: 1, translateXPercent: 0 - 100 * progress },
        incoming: { opacity: 1, translateXPercent: 100 * (1 - progress) },
        veil: null,
        lids: 0,
      };
  }
}
