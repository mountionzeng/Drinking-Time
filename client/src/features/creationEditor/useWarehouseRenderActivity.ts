import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import { trpc } from "@/lib/trpc";
import { storySpineStore } from "@/features/storyAgent/spine/storySpine";
import { isImageReceiptRecoveryNotice } from "@shared/imageOrderAdmission";
import { bookRenderChatId, updateBookRenderChat } from "../publishingAlbum/bookRenderChat";
import {
  renderJobResult, restoreRenderJobs, watchWarehouseRenders,
  type WarehouseRenderJob,
} from "./warehouseRenderActivity";

/** Keep receipts across a refresh, scoped to the signed-in account. No prompt/quote is stored. */
export function useWarehouseRenderActivity(
  accountId: number | undefined,
  storyId: number | null,
  onStart: (job: WarehouseRenderJob) => void,
) {
  const client = useQueryClient();
  const {language} = useUiLanguage();
  const {mutateAsync:refreshVideo} = trpc.creationAgent.refreshShotVideoStatus.useMutation();
  const utils = trpc.useUtils();
  const [snapshot, setSnapshot] = useState<{ accountId?: number; jobs: WarehouseRenderJob[] }>({ jobs: [] });
  const jobsRef = useRef<WarehouseRenderJob[]>([]);
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const publishRef = useRef<(jobs: WarehouseRenderJob[]) => void>(() => {});

  useEffect(() => {
    const key = `dt:warehouse-renders:${accountId}`;
    let jobs: WarehouseRenderJob[] = [];
    if (accountId) {
      try { jobs = restoreRenderJobs(localStorage.getItem(key)); } catch { /* Storage may be disabled. */ }
    }
    const publish = (next: WarehouseRenderJob[]) => {
      jobsRef.current = next.sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id)).slice(-50);
      setSnapshot({ accountId, jobs: jobsRef.current });
      if (accountId) {
        try { localStorage.setItem(key, JSON.stringify(jobsRef.current)); } catch { /* Keep in memory. */ }
      }
    };
    publishRef.current = publish;
    publish(jobs);
    if (!accountId) return;
    return watchWarehouseRenders(client, (job, started) => {
      const previous = jobsRef.current.find(j => j.id === job.id);
      job.shotId ??= previous?.shotId;
      if (job.bookPicture && job.requestId && !job.bookChatEdit) {
        const spine = storySpineStore.getState();
        const row = spine.activeStoryId === job.storyId && spine.accountId === accountId
          ? spine.messages.find(m => m.id === bookRenderChatId(job.storyId, job.requestId!)) : undefined;
        job.bookPicture.receiptHeading = row?.content.split("\n", 1)[0] ?? previous?.bookPicture?.receiptHeading;
      }
      if (started && !job.shotId) {
        const mutation = client.getMutationCache().getAll().find(m => `render:${m.state.submittedAt}:${m.mutationId}` === job.id);
        const variables = mutation?.state.variables as { shotNo?: number } | undefined;
        const spine = storySpineStore.getState();
        const shot = spine.activeStoryId === job.storyId ? spine.storyShots.find(s => s.shotNo === variables?.shotNo) : undefined;
        job.shotId = shot?.stableShotId ?? shot?.shotIdentity;
      }
      publish([...jobsRef.current.filter(j => j.id !== job.id), job]);
      if (started) onStartRef.current(job);
      if (job.state === "ready" || job.state === "failed") {
        if (job.bookPicture) {
          void utils.chapters.shotPictures.invalidate({storyId:job.storyId, accountId});
          if (job.state === "ready") void utils.bookMedia.feedbackHistory.invalidate({storyId:job.storyId});
        }
        // Refresh only this story. Finishing a background job must not switch the editor.
        void utils.storyAgent.storyMaterialState.invalidate({ storyId: job.storyId });
        void utils.timelineMedia.audioAssetLibrary.invalidate({ storyId: job.storyId });
        void utils.storyAgent.chatImageRevisions.invalidate({ storyId: job.storyId });
      }
    });
  }, [accountId, client, utils]);

  const jobs = snapshot.accountId === accountId
    ? snapshot.jobs.filter(j => j.storyId === storyId) : [];
  const needsPolling = jobs.some(j => j.state === "rendering" || j.state === "ready" || (j.state === "unknown" && (j.mediaTaskId || j.imageTaskId || j.requestId || j.takeId || j.compositionId)));
  useEffect(() => {
    if (!accountId || !storyId || !needsPolling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const epoch = storySpineStore.getState().storyScopeEpoch;
      const current = jobsRef.current.filter(j => j.storyId === storyId && j.state !== "failed");
      try {
        const [materialRead, audioRead, revisionsRead] = await Promise.allSettled([
          utils.storyAgent.storyMaterialState.fetch({ storyId }),
          utils.timelineMedia.audioAssetLibrary.fetch({ storyId }),
          utils.storyAgent.chatImageRevisions.fetch({ storyId }),
        ]);
        const material = materialRead.status === "fulfilled" ? materialRead.value : undefined;
        const audio = audioRead.status === "fulfilled" ? audioRead.value : [];
        const revisions = revisionsRead.status === "fulfilled" ? revisionsRead.value : [];
        const takes = [...(material?.shots.flatMap(s => s.videoTakes) ?? []), ...(material?.unassignedVideoTakes ?? [])];
        const images = [...(material?.warehouseImages ?? []), ...(material?.shots.flatMap(s => s.imageVersions) ?? [])];
        const updates = await Promise.allSettled(current.map(async job => {
          let next = job;
          if (job.imageTaskId && !(job.bookPicture && job.requestId && !job.bookChatEdit)) {
            const view = await utils.storyAgent.imageTaskStatus.fetch({ imageTaskId: job.imageTaskId });
            if (view.storyId === storyId) next = renderJobResult(job, view);
          }
          if (job.compositionId) {
            const history = await utils.bookMedia.compositionHistory.fetch({ storyId });
            const task = history.find(t => t.id === job.compositionId);
            if (task) next = renderJobResult(job, task);
            if (!stopped && task?.status === "accepted" && task.composition && task.providerTaskId) {
              const receipt = await utils.client.bookMedia.refreshComposition.mutate({storyId,chapterId:task.chapterId,moduleIds:task.composition.sources.map(s=>s.id),taskId:task.id});
              if (receipt?.id === task.id) next = renderJobResult(job,receipt);
            }
            if (!stopped && next.state!==job.state && (next.state==='ready' || next.state==='failed')) {
              void utils.bookMedia.compositionHistory.invalidate({storyId});
              void utils.storyAgent.storyMaterialState.invalidate({storyId});
            }
          }
          if (job.mediaTaskId) {
            const view = await utils.timelineMedia.mediaTaskStatus.fetch({ mediaTaskId: job.mediaTaskId });
            if (view.state === "done") next = renderJobResult(job, view.result);
            else next = { ...job, state: view.state === "pending" ? "rendering" as const : "unknown" as const };
          }
          if (job.sequence && job.requestId) {
            const result = await utils.warehouseVideoSequence.status.fetch({storyId,requestId:job.requestId});
            if (result.take) next = renderJobResult(job,result);
            if (next.takeId && ["rendering","unknown"].includes(next.state)) next = renderJobResult(next,await refreshVideo({takeId:next.takeId}));
          }
          if (job.bookChatEdit && job.requestId && (job.state === "rendering" || job.state === "unknown")) {
            const receipt = await utils.client.storyAgent.recoverStoryboardImage.mutate({storyId,requestId:job.requestId});
            if (receipt.status === "ok") next = renderJobResult(job,receipt);
          } else if (job.bookPicture && job.requestId && !job.bookChatEdit) {
            const {chapterId,moduleId,previousTaskId} = job.bookPicture;
            const receipt = await utils.storyAgent.bookModuleImageTask.fetch({storyId,chapterId,moduleId,
              attempt:{requestId:job.requestId,previousTaskId}}, {staleTime:0});
            if (receipt) next = renderJobResult(job, receipt);
            if (!stopped && receipt) {
              const scope = {storyId, accountId, epoch, requestId:job.requestId, startedAt:job.startedAt};
              const heading = job.bookPicture.receiptHeading;
              if (receipt.status === "preparing") updateBookRenderChat(scope, "preparing", "正在准备参考图，等待模型接单。", heading);
              if (receipt.status === "accepted") updateBookRenderChat(scope, "accepted", receipt.candidates?.length
                ? `已取回 ${receipt.candidates.length}/4 张，可以先选图。其余候选按原单继续取回。` : isImageReceiptRecoveryNotice(receipt.error) ? receipt.error! : "模型已接单，正在生成候选图。", heading);
              if (receipt.status === "failed") updateBookRenderChat(scope, "failed", receipt.error || "图片生成失败。", heading);
              if (receipt.status === "unknown") updateBookRenderChat(scope, "unknown", receipt.error || "正在核对提交回执，请勿重复生成。", heading);
              if (receipt.status === "succeeded") updateBookRenderChat(scope, "succeeded", `${receipt.candidates.length} 张候选图已生成。`, heading);
            }
            if (!stopped && receipt?.status === "succeeded" && job.state !== "ready") {
              await Promise.all([
                utils.chapters.shotPictures.invalidate({storyId,accountId}),
                utils.bookMedia.feedbackHistory.invalidate({storyId}),
              ]);
            }
          } else if (job.requestId && !job.sequence && !job.compositionId) {
            const revision = revisions.find(r => r.requestId === job.requestId);
            if (revision) next = renderJobResult(job, revision);
            else {
              // Non-chat renders use the same saved story receipts, without a chat revision.
              const story = await utils.storyAgent.storyGet.fetch({ id: storyId });
              const body = story?.body as Record<string, unknown> | undefined;
              const receipts = [body?.storyboardImageTasks, body?.bookModuleImageTasks].flatMap(value => Array.isArray(value) ? value : []);
              const receipt = receipts.find(r => r?.requestId === job.requestId);
              if (receipt) next = renderJobResult(job, receipt.status === "succeeded" && receipt.result ? receipt.result : receipt);
            }
          }
          const take = takes.find(t => t.id === next.takeId);
          if (take && !job.sequence) next = renderJobResult(next, { take });
          if (job.videoRetry && next.takeId && ["rendering", "unknown"].includes(next.state)) {
            next = renderJobResult(next, await refreshVideo({ takeId: next.takeId }));
            if (next.state === "ready" || next.state === "failed") {
              void utils.bookMedia.latestVideo.invalidate({ storyId });
              void utils.storyAgent.storyVideoAssets.invalidate({ storyId });
              void utils.storyAgent.storyMaterialState.invalidate({ storyId });
            }
          }
          if (job.sequence && next.state === "ready" && next.takeId && !stopped) {
            const spine=storySpineStore.getState();
            if (spine.activeStoryId===storyId && spine.storyScopeEpoch===epoch) {
              const id=`warehouse-video-${next.takeId}-ready`;
              const content=language==="en"?`Video Take ${next.takeId} is ready and saved in Warehouse. Review it before adding it to the timeline.`:`连续视频 Take ${next.takeId} 已完成并保存到仓库，可先查看，再决定是否放入剪辑线。`;
              spine.setMessages(rows=>rows.some(row=>row.id===id)?rows:[...rows,{id,role:"assistant",content,timestamp:Date.now(),selectionQuote:job.shotId?{sourceType:"shot",sourceId:job.shotId,storyId,stableShotId:job.shotId,selectedText:content}:undefined}]);
            }
          }
          // Remove a placeholder only when its saved asset is actually present.
          const visible = next.kind === "image" ? images.some(i => i.id === next.assetId)
            : next.kind === "audio" ? audio.some(a => a.id === next.assetId)
              : Boolean(take?.videoUrl && take.status === "available");
          const libraryRead = next.kind === "audio" ? audioRead : materialRead;
          if (next.state === "ready" && (visible || (libraryRead.status === "fulfilled" && job.state === "ready" && !next.assetId && !next.takeId))) return { before: job, after: null };
          // A completed request without an asset reference cannot spin indefinitely.
          if (Date.now() - job.startedAt > 35 * 60_000 && next.state === "rendering") next = { ...next, state: "unknown" };
          return { before: job, after: next };
        }));
        if (stopped) return;
        let next = jobsRef.current;
        for (const result of updates) {
          // A missing/failed receipt must not block another render's completion.
          if (result.status !== "fulfilled") continue;
          const update = result.value;
          // Do not overwrite a mutation that finished while these reads were in flight.
          if (next.find(j => j.id === update.before.id) !== update.before) continue;
          next = next.filter(j => j.id !== update.before.id);
          if (update.after) next = [...next, update.after];
        }
        next = next.map(j => j.storyId === storyId && j.state === "rendering" && Date.now() - j.startedAt > 35 * 60_000 ? { ...j, state: "unknown" as const } : j);
        if (JSON.stringify(next) !== JSON.stringify(jobsRef.current)) publishRef.current(next);
      } catch {
        // A failed status read is not proof of a failed render. Stop indefinite spinners.
        if (!stopped) publishRef.current(jobsRef.current.map(j =>
          j.storyId === storyId && j.state === "rendering" && Date.now() - j.startedAt > 35 * 60_000 ? { ...j, state: "unknown" } : j));
      }
      if (!stopped) timer = setTimeout(poll, jobsRef.current.some(j => j.storyId === storyId && (j.state === "rendering" || j.state === "ready")) ? 3000 : 15000);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [accountId, storyId, needsPolling, utils, refreshVideo, language]);
  return jobs;
}
