import { effectiveItemVisualLayer } from "@shared/timelineLayout";
import type { StoryTimelineItem } from "@shared/storyMaterial";

export type VisualLayerRangeRow = {
  startFrame: number;
  endFrame: number;
  item: Pick<
    StoryTimelineItem,
    "visualLayer" | "timelineStartFrame" | "visualClips"
  >;
};

export type VisualLayerOverlayRange = {
  startFrame: number;
  endFrame: number;
  visualLayer?: number;
};

/**
 * Picks the lowest visual layer (0 = V1, 1 = V2, ...) with no clip overlapping
 * `[startFrame, startFrame + durationFrames)`. Placing onto an empty gap or
 * past the tail stays on V1; placing over an existing V1 shot avoids clobbering
 * it by stacking onto V2 (or the next free layer).
 */
export function pickFreeVisualLayerAtFrame(input: {
  rows: readonly VisualLayerRangeRow[];
  overlays?: readonly VisualLayerOverlayRange[];
  startFrame: number;
  durationFrames: number;
}): number {
  const startFrame = Math.max(0, Math.round(input.startFrame));
  const endFrame = startFrame + Math.max(1, Math.round(input.durationFrames));
  const overlaps = (aStart: number, aEnd: number) =>
    aStart < endFrame && aEnd > startFrame;

  const occupiedLayers = new Set<number>();
  for (const row of input.rows) {
    if (!overlaps(row.startFrame, row.endFrame)) continue;
    occupiedLayers.add(
      Math.max(0, effectiveItemVisualLayer(row.item as StoryTimelineItem))
    );
  }
  for (const overlay of input.overlays ?? []) {
    if (!overlaps(overlay.startFrame, overlay.endFrame)) continue;
    occupiedLayers.add(Math.max(0, overlay.visualLayer ?? 0));
  }

  let layer = 0;
  while (occupiedLayers.has(layer)) {
    layer += 1;
  }
  return layer;
}
