import { useCallback } from "react";
import { toast } from "sonner";
import { timelineFramesToMs } from "@shared/storyMaterial";
import {
  summarizeUncoveredSubtitlesInRange,
  type PlayheadVisualGap,
} from "@shared/timelineVisualGaps";
import { trpc } from "@/lib/trpc";

export function useFillTimelineGapShot(params: {
  storyId: number | null;
  shots: ReadonlyArray<{
    stableShotId?: string | null;
    shotIdentity?: string | null;
  }>;
  subtitleTracks: unknown;
  commitInsertedTimelineShotUndo: (stableShotId: string) => void;
  setSelectedShotNo: (shotNo: number | null) => void;
  onSeek: (ms: number) => void;
  isEditingStorySessionCurrent: () => boolean;
}) {
  const {
    storyId,
    shots,
    subtitleTracks,
    commitInsertedTimelineShotUndo,
    setSelectedShotNo,
    onSeek,
    isEditingStorySessionCurrent,
  } = params;
  const utils = trpc.useUtils();
  const insertShotMut = trpc.storyAgent.insertStoryShotAfter.useMutation();
  const renumberShotsMut = trpc.storyAgent.renumberShotsByTimeline.useMutation();

  return useCallback(
    async (
      gap: PlayheadVisualGap
    ): Promise<{ applied: boolean; reason?: string }> => {
      if (storyId == null) {
        return { applied: false, reason: "故事未加载" };
      }
      const anchorStableShotId =
        gap.beforeStableShotId ??
        gap.afterStableShotId ??
        shots[0]?.stableShotId ??
        shots[0]?.shotIdentity ??
        null;
      if (!anchorStableShotId) {
        return { applied: false, reason: "找不到可插入的参考镜头" };
      }
      const startFrame = Math.max(0, Math.round(gap.startFrame));
      const durationFrames = Math.max(
        15,
        Math.min(3600, Math.round(gap.durationFrames))
      );
      const gapDialogue = summarizeUncoveredSubtitlesInRange(
        subtitleTracks,
        startFrame,
        startFrame + durationFrames
      );
      const subject = gapDialogue
        ? gapDialogue.slice(0, 24)
        : gap.kind === "leading"
          ? "片头空白镜头"
          : "空白补位镜头";

      try {
        const inserted = await insertShotMut.mutateAsync({
          storyId,
          stableShotId: anchorStableShotId,
          timelineFrame: startFrame,
          durationFrames,
          visualLayer: 0,
          rippleFollowingItems: false,
          subject,
          ...(gapDialogue ? { dialogue: gapDialogue, scriptText: gapDialogue } : {}),
        });
        if (inserted.status !== "ok" || !inserted.insertedStableShotId) {
          const reason =
            inserted.status === "error" ? inserted.error : "新建空白镜头失败";
          if (isEditingStorySessionCurrent()) toast.error(reason);
          return { applied: false, reason };
        }
        const newShotId = inserted.insertedStableShotId;
        const renumbered = await renumberShotsMut.mutateAsync({ storyId });
        const finalShotNo =
          renumbered.order.find(o => o.stableShotId === newShotId)?.shotNo ??
          inserted.insertedShotNo;
        commitInsertedTimelineShotUndo(newShotId);
        await Promise.all([
          utils.storyAgent.storyGet.invalidate({ id: storyId }),
          utils.storyAgent.storyList.invalidate(),
          utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        ]);
        if (isEditingStorySessionCurrent()) {
          setSelectedShotNo(finalShotNo);
          onSeek(timelineFramesToMs(startFrame));
          toast.success(
            `已新建第 ${String(finalShotNo).padStart(2, "0")} 镜填满空白（${(durationFrames / 30).toFixed(1)}s）`
          );
        }
        return { applied: true };
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "新建空白镜头失败";
        if (isEditingStorySessionCurrent()) toast.error(reason);
        return { applied: false, reason };
      }
    },
    [
      commitInsertedTimelineShotUndo,
      insertShotMut,
      isEditingStorySessionCurrent,
      onSeek,
      renumberShotsMut,
      setSelectedShotNo,
      shots,
      storyId,
      subtitleTracks,
      utils,
    ]
  );
}
