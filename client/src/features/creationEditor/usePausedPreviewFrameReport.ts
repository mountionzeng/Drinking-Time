import { useEffect } from "react";
import { useStorySpine } from "@/features/storyAgent/spine/storySpine";
import { projectionFrameToStoryFrame, type EditionTimeline } from "../bookVideo/editionTimeline";
import type { StoryMaterialState } from "@shared/storyMaterial";

/**
 * 把「暂停时看到的这一帧」报给聊天（供「引用这一帧」使用）。从 EditingNleWorkspace 抽出，行为不变。
 *
 * 投影（分镜版/历史版本）本身没有故事绑定：用实时剪辑的故事 id 与时间线版本，
 * 并把投影播放头按 stableShotId 映射到故事时间线上的同一镜内偏移。
 * 映射不到同一镜就不写——猜一个位置会把用户看不见的另一帧当成「这一帧」。
 */
export function usePausedPreviewFrameReport(input: {
  edition?: EditionTimeline;
  liveStoryId: number | null | undefined;
  liveMaterialState: StoryMaterialState | null | undefined;
  activeStoryId: number | null | undefined;
  pausedTimelineVersion: number | null | undefined;
  playheadMs: number;
  isPlaying: boolean;
  /** 正在编辑视频/图片或时间线写入中：不报告暂停帧。 */
  blocked: boolean;
  hiddenVisualLayers: readonly number[];
  width: number;
  height: number;
}) {
  const setPausedPreviewFrame = useStorySpine(state => state.setPausedPreviewFrame);
  const setPausedFrameUnavailable = useStorySpine(state => state.setPausedFrameUnavailable);
  const { edition, liveStoryId, liveMaterialState, activeStoryId, pausedTimelineVersion, playheadMs, isPlaying, blocked, hiddenVisualLayers, width, height } = input;
  useEffect(() => {
    const pausedStoryId = edition ? liveStoryId : activeStoryId;
    const pausedVersion = edition ? liveMaterialState?.timeline.version ?? null : pausedTimelineVersion;
    const playedFrame = Math.max(0, Math.round(playheadMs * 30 / 1000));
    const pausedFrameValue = edition
      ? projectionFrameToStoryFrame({
          projectionFrame: playedFrame,
          projectionItems: edition.timelineItems,
          storyItems: liveMaterialState?.timeline.items ?? [],
        })
      : playedFrame;
    setPausedPreviewFrame(!isPlaying && !blocked && pausedStoryId && pausedVersion != null && pausedFrameValue != null ? {
      storyId: pausedStoryId,
      timelineVersion: pausedVersion,
      timelineFrame: pausedFrameValue,
      displaySeconds: playheadMs / 1000,
      hiddenVisualLayers: [...hiddenVisualLayers],
      width,
      height,
    } : null);
    // 投影播放头映射不到同一镜时，明确说「无法对应」，不静默不显示、不猜帧。
    setPausedFrameUnavailable(edition && !isPlaying && pausedFrameValue == null ? "这一帧无法对应到当前剪辑" : null);
    return () => { setPausedPreviewFrame(null); setPausedFrameUnavailable(null); };
  }, [setPausedPreviewFrame, setPausedFrameUnavailable, edition, liveStoryId, liveMaterialState, activeStoryId, pausedTimelineVersion, isPlaying, blocked, playheadMs, hiddenVisualLayers, width, height]);
}
