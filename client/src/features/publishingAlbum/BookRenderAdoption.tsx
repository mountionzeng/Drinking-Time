import { trpc } from "@/lib/trpc";

/** Every book-video receipt adopts the candidate being previewed into its source shot. */
export function BookRenderAdoption({ storyId, stableShotId, takeId, warehouse, segment }: {
  storyId: number; stableShotId: string; takeId: number; warehouse?: boolean; segment?: boolean;
}) {
  const chapterId = Number(stableShotId.split(":")[1]);
  const utils = trpc.useUtils();
  const placement = trpc.bookVideo.renderPlacements.useQuery({ storyId, chapterId }, {
    enabled: Number.isSafeInteger(chapterId) && chapterId > 0, retry: false, refetchOnWindowFocus: "always",
    select: bySource => bySource[stableShotId] ?? null,
  });
  const save = trpc.bookVideo.confirmRender.useMutation({
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        utils.bookVideo.renderPlacement.invalidate({ storyId }),
        utils.bookVideo.renderPlacements.invalidate({ storyId }),
        utils.chapters.shotPictures.invalidate({ storyId }),
        utils.storyAgent.storyMaterialState.invalidate({ storyId }),
        utils.storyAgent.storyGet.invalidate({ id: storyId }),
        utils.videoWorkflow.get.invalidate({ storyId }),
      ]);
    },
    onError: () => { void placement.refetch(); },
  });
  const target = placement.data;
  if (placement.isError) return <button type="button" className="text-xs underline" onClick={() => void placement.refetch()}>重新读取本镜的采用状态</button>;
  if (!target) return <p role="status" className="text-xs text-muted-foreground">{placement.isLoading ? "正在定位原分镜…" : "原分镜已变更，无法定位这条候选。"}</p>;
  const shot = "第 " + String(target.shotNo).padStart(2, "0") + " 镜";
  if (target.expectedTakeId === takeId) return <p role="status" className="text-xs font-medium">已采用到{shot} · 文章和剪辑栏已同步</p>;
  return <div className="space-y-1">
    <button type="button" data-chat-result-action data-book-confirm-render={takeId}
      className="rounded-md bg-primary px-2 py-1 text-xs font-normal text-primary-foreground disabled:opacity-50"
      disabled={save.isPending} onClick={event => { event.stopPropagation(); save.mutate({ storyId, takeId, ...target }); }}>
      {save.isPending ? "正在采用…" : warehouse ? (segment ? "仅将这段放入" : "放入") + shot : "确认采用"}
    </button>
    {(!warehouse || target.expectedTakeId) && <p className="text-xs text-muted-foreground">{shot} · {target.expectedTakeId ? "替换当前视频 #" + target.expectedTakeId + "，同步到文章和剪辑栏" : "同步到文章和剪辑栏"}</p>}
    {save.error && <p role="alert" className="text-xs">{save.error.message}</p>}
  </div>;
}
