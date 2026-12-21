import type { ChatFrameReference, PausedFrameSnapshot, WarehouseVideoFrame } from "@shared/chatFrameReference";
import { STORY_TIMELINE_FPS, timelineImageClipStartFrame } from "@shared/storyMaterial";
import { buildTimelineLayout } from "@shared/timelineLayout";

/** Plain arrows step the preview when focus belongs to a navigation surface. */
export function isFrameNavigationKey(event: {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}) {
  return (
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
  );
}
export function isFrameNavigationTarget(target: Element | null) {
  return (
    Boolean(
      target?.closest(
        '[data-frame-navigation="true"], [data-playback-space="true"], [data-storyboard-visual-layer]'
      )
    ) &&
    !target?.closest(
      '[data-visual-clip-move-target="true"], input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="dialog"], [role="menu"], [role="combobox"]'
    )
  );
}
export const PAUSED_FRAME_SHORTCUT_EVENT = "dt:paused-frame-reference";
/** 时间轴操作栏「引用到对话」：把播放头这一帧放进对话框，和输入框里的播放头按钮是同一件事。 */
export const PLAYHEAD_FRAME_TO_CHAT_EVENT = "dt:playhead-frame-to-chat";
export type PlayheadFrameToChatDetail = { handled: boolean };

/** 同步派发；对话框接住并引用成功时返回 true，否则调用方走原来的选中逻辑。 */
export function sendPlayheadFrameToChat(): boolean {
  if (typeof window === "undefined") return false;
  const detail: PlayheadFrameToChatDetail = { handled: false };
  window.dispatchEvent(new CustomEvent<PlayheadFrameToChatDetail>(PLAYHEAD_FRAME_TO_CHAT_EVENT, { detail }));
  return detail.handled;
}
export const CHAT_CHIP_SEEK_EVENT = "dt:chat-chip-seek";

export type ChatChipSeekDetail = {
  imageId?: number;
  atMs?: number;
  timelineFrame?: number;
  stableShotId?: string;
  shotTimeSec?: number;
  autoPlay?: boolean;
};

const rememberedFrameSeekDetails = new Map<number, ChatChipSeekDetail>();

export function rememberFrameSeekDetail(imageId: number, detail: ChatChipSeekDetail | null) {
  if (!Number.isFinite(imageId) || !detail) return;
  rememberedFrameSeekDetails.set(imageId, { ...detail, imageId });
}

export function getRememberedFrameSeekDetail(imageId: number): ChatChipSeekDetail | undefined {
  return rememberedFrameSeekDetails.get(imageId);
}

export function frameReferenceSeekDetail(
  frame: Pick<ChatFrameReference, "imageId" | "origin" | "timelineFrame" | "stableShotId" | "shotTimeSec">
): ChatChipSeekDetail | null {
  if (frame.origin === "warehouse-video") return null;
  const hasFrame = typeof frame.timelineFrame === "number" && Number.isFinite(frame.timelineFrame) && frame.timelineFrame >= 0;
  return {
    imageId: frame.imageId,
    ...(hasFrame ? { atMs: Math.round((frame.timelineFrame! * 1000) / STORY_TIMELINE_FPS), timelineFrame: frame.timelineFrame } : {}),
    stableShotId: frame.stableShotId,
    shotTimeSec: frame.shotTimeSec,
  };
}

export function pausedSnapshotSeekDetail(
  snapshot: Pick<PausedFrameSnapshot, "timelineFrame" | "displaySeconds">
): ChatChipSeekDetail {
  const hasDisplay = typeof snapshot.displaySeconds === "number" && Number.isFinite(snapshot.displaySeconds) && snapshot.displaySeconds >= 0;
  const atMs = hasDisplay
    ? Math.round(snapshot.displaySeconds! * 1000)
    : Math.round((snapshot.timelineFrame * 1000) / STORY_TIMELINE_FPS);
  return { atMs, timelineFrame: snapshot.timelineFrame };
}

export function seekChatReference(detail: ChatChipSeekDetail | null | undefined) {
  if (!detail || typeof window === "undefined") return;
  const enriched =
    detail.atMs == null && detail.timelineFrame == null && detail.imageId != null
      ? { ...getRememberedFrameSeekDetail(detail.imageId), ...detail }
      : detail;
  window.dispatchEvent(new CustomEvent<ChatChipSeekDetail>(CHAT_CHIP_SEEK_EVENT, { detail: enriched }));
}

export function resolveChatChipSeekMs(
  detail: ChatChipSeekDetail | null | undefined,
  context: {
    edition: boolean;
    timelineItems: Parameters<typeof buildTimelineLayout>[0];
    shots: ReadonlyArray<{ imageId?: number | null; stableShotId?: string | null; shotIdentity?: string | null; shotNo?: number }>;
    timings: ReadonlyArray<{ stableShotId: string; startMs: number; endMs: number }>;
    fps: number;
    totalMs?: number;
    shotIdOf?: (shot: { stableShotId?: string | null; shotIdentity?: string | null; shotNo?: number }) => string;
  }
): number | null {
  if (!detail) return null;
  const clamp = (ms: number) =>
    Math.max(0, context.totalMs != null && context.totalMs > 0 ? Math.min(context.totalMs, ms) : ms);
  const resolveShotOffset = () => {
    if (!detail.stableShotId || typeof detail.shotTimeSec !== "number" || !Number.isFinite(detail.shotTimeSec)) return null;
    const stripped = detail.stableShotId.replace(/^edition-/, "");
    const timing =
      context.timings.find(row => row.stableShotId === detail.stableShotId) ??
      context.timings.find(row => row.stableShotId.replace(/^edition-/, "") === stripped);
    if (!timing) return null;
    return clamp(Math.min(timing.endMs, timing.startMs + Math.max(0, detail.shotTimeSec) * 1000));
  };
  if (typeof detail.atMs === "number" && Number.isFinite(detail.atMs) && detail.atMs >= 0) {
    if (context.edition) {
      const mapped = resolveShotOffset();
      if (mapped != null) return mapped;
    }
    return clamp(detail.atMs);
  }
  if (typeof detail.timelineFrame === "number" && Number.isFinite(detail.timelineFrame) && detail.timelineFrame >= 0) {
    if (context.edition) {
      const mapped = resolveShotOffset();
      if (mapped != null) return mapped;
    }
    return clamp((detail.timelineFrame * 1000) / context.fps);
  }
  const byShotOffset = resolveShotOffset();
  if (byShotOffset != null) return byShotOffset;
  if (typeof detail.imageId === "number" && Number.isFinite(detail.imageId)) {
    const remembered = getRememberedFrameSeekDetail(detail.imageId);
    if (remembered && (remembered.atMs != null || remembered.timelineFrame != null || remembered.stableShotId)) {
      return resolveChatChipSeekMs({ ...remembered, imageId: undefined }, context);
    }
    for (const row of buildTimelineLayout(context.timelineItems)) {
      const clip = (row.item.imageClips ?? []).find(item => item.imageId === detail.imageId);
      if (clip) {
        return clamp((timelineImageClipStartFrame(clip, row.startFrame) * 1000) / context.fps);
      }
    }
    const shot = context.shots.find(item => item.imageId === detail.imageId);
    if (shot) {
      const id = context.shotIdOf ? context.shotIdOf(shot) : (shot.stableShotId ?? shot.shotIdentity ?? "");
      const timing = context.timings.find(row => row.stableShotId === id);
      if (timing) return clamp(timing.startMs);
    }
  }
  return null;
}

export type FrameReferenceEvent =
  | { kind: "clear"; storyId: number }
  | { kind: "warehouse"; source: WarehouseVideoFrame; extraction?: Promise<ChatFrameReference>; editKeyframe?: true }
  | { kind: "capture"; snapshot: PausedFrameSnapshot; extraction?: Promise<ChatFrameReference>; editKeyframe?: true };

/** Both timeline entry points hand the already placed asset to chat. */
export function referenceExtractedFrame(snapshot: PausedFrameSnapshot, extraction: Promise<ChatFrameReference>) {
  window.dispatchEvent(new CustomEvent<FrameReferenceEvent>(PAUSED_FRAME_SHORTCUT_EVENT, {
    detail: { kind: "capture", snapshot, extraction },
  }));
}
