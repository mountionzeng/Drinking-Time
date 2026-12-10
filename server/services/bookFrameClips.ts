import { durationFramesForItem } from "../../shared/timelineLayout";
import type { StoryTimelineItem, StoryTimelineImageClip } from "../../shared/storyMaterial";
import { timelineImageClipStartFrame } from "../../shared/storyMaterial";
import { TRPCError } from "@trpc/server";

export type BookFrameCue = { moduleId: string; imageId: number; url: string; atFrame: number };

export function checkBookFrameTimes(frames: number[], duration?: number) {
  if (new Set(frames).size !== frames.length || frames.some(frame =>
    !Number.isSafeInteger(frame) || frame < 0 || (duration !== undefined && frame >= duration))) {
    throw new TRPCError({code:"BAD_REQUEST",message:"请在镜头时长内为每张出场图片选择不同的时间点。"});
  }
}

/** A book picture occupies its authored point through the next cue or the end of this shot. */
export function withBookFrameClips(item: StoryTimelineItem, cues: BookFrameCue[], previous: ReadonlyMap<string, number>, startFrame: number) {
  const duration = durationFramesForItem(item);
  const existing = item.imageClips ?? [];
  const sorted = cues.flatMap(cue => {
    const current = existing.find(c => c.id === "book-frame:" + cue.moduleId);
    if (previous.get(cue.moduleId) !== cue.atFrame) return [cue];
    // An unchanged manuscript point follows any subsequent move/removal in the editor.
    return current ? [{...cue,atFrame:timelineImageClipStartFrame(current,startFrame)-startFrame}] : [];
  }).sort((a,b) => a.atFrame - b.atFrame);
  checkBookFrameTimes(sorted.map(c=>c.atFrame),duration);
  const clips: StoryTimelineImageClip[] = sorted.map((cue, index) => {
    const id = "book-frame:" + cue.moduleId;
    const old = existing.find(c => c.id === id);
    return { ...old, id, imageId: cue.imageId, imageUrl: cue.url, label: old?.label ?? "分镜关键帧",
      offsetFrames: cue.atFrame, timelineStartFrame: old?.timelineStartFrame === startFrame + cue.atFrame ? old.timelineStartFrame : undefined,
      durationFrames: (sorted[index+1]?.atFrame ?? duration) - cue.atFrame,
      visualLayer: old?.visualLayer ?? item.visualLayer ?? 0 };
  });
  return { ...item, imageClips: [...existing.filter(c => !c.id.startsWith("book-frame:")), ...clips] };
}
