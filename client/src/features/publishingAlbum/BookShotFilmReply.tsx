import { useEffect } from "react";
import { trpc } from "@/lib/trpc";
import type { ShotFilmRequest } from "@shared/bookShotFilm";
import { BookFilmDraft } from "./BookFilmDraft";
import { BookCutRecovery } from "./BookCutModelConfirmation";
import type { ComposerImage } from "../storyAgent/views/imageGenerationDraft";
import { focusFilmShot } from "./bookFilmFocus";
import { BookRenderAdoption } from "./BookRenderAdoption";
import { MediaPlayer } from "@/components/ui/media-player";

export function BookShotFilmReply({
  request,
  images,
  messageId,
  since,
  onLocated,
  onReady,
}: {
  request: ShotFilmRequest;
  images: ComposerImage[];
  messageId: string;
  since?: number;
  onLocated?(): void;
  onReady?(): void;
}) {
  const query = trpc.warehouseVideoSequence.shotFilmPlan.useQuery(
    { ...request, since },
    {
      retry: false,
      refetchOnWindowFocus: true,
      refetchInterval: q =>
        q.state.data?.take &&
        ["submitted", "processing"].includes(q.state.data.take.status)
          ? 5000
          : false,
    }
  );
  const render = trpc.warehouseVideoSequence.renderPhotoColor.useMutation({
    onSettled: () => {
      void query.refetch();
    },
  });
  const refresh = trpc.creationAgent.refreshShotVideoStatus.useMutation();
  const { plan, take, otherTakes } = query.data ?? {};
  const active =
    take && ["submitted", "processing"].includes(take.status) ? take.id : null;
  const refreshTask = refresh.mutate;
  useEffect(() => {
    if (!active) return;
    const poll = () => refreshTask({ takeId: active });
    poll();
    const timer = setInterval(poll, 7000);
    return () => clearInterval(timer);
  }, [active, refreshTask]);
  useEffect(() => {
    if (plan && !otherTakes?.length) onLocated?.();
  }, [plan, otherTakes?.length, onLocated]);
  useEffect(() => {
    if (plan || query.error) onReady?.();
  }, [plan?.mode, take?.id, take?.status, query.error, onReady]);
  if (query.error)
    return (
      <p role="alert">
        {query.error.message}{" "}
        <button className="underline" onClick={() => void query.refetch()}>
          重新核对
        </button>
      </p>
    );
  if (!plan) return <p role="status">正在核对本镜图片和已有视频任务…</p>;
  const title =
    "第 " + String(plan.shotNo).padStart(2, "0") + " 镜 · " + plan.title;
  return (
    <section
      aria-label={title + "视频方案"}
      data-film-story={request.storyId}
      data-film-chapter={plan.chapterId}
      data-film-module={plan.moduleId}
      onPointerDownCapture={() =>
        focusFilmShot({
          storyId: request.storyId,
          chapterId: plan.chapterId,
          moduleId: plan.moduleId,
        })
      }
      data-chat-result-preview
      className="space-y-2 text-xs"
    >
      <p className="font-medium">
        {title} · 分镜 {plan.durationSec} 秒
      </p>
      {otherTakes?.length ? (
        <div role="status">
          找到同一时间的镜头任务，已取回记录。
          {otherTakes.map(t => (
            <div key={t.id}>
              {t.sequence && (t.status === "unfollowable" || t.status === "timeout" || t.status === "failed")
                ? <BookCutRecovery storyId={request.storyId} takeId={t.id} uncertain={t.status !== "failed"}
                    onUpdate={()=>void query.refetch()}/>
                : <>#{t.id} · {t.errorMessage || t.status}</>}
              {t.videoUrl && (
                <MediaPlayer
                  kind="video"
                  controls
                  playsInline
                  src={t.videoUrl}
                  className="max-h-56 w-full"
                />
              )}
            </div>
          ))}
        </div>
      ) : take ? (
        <>
          {take.sequence && (take.status==="unfollowable" || take.status==="timeout" || take.status==="failed")
          ? <BookCutRecovery storyId={request.storyId} takeId={take.id} uncertain={take.status!=="failed"}
              input={plan.mode==="coverage" ? plan.input : undefined} onUpdate={()=>void query.refetch()}/>
          : <p role="status">
            {take.status === "available"
              ? "视频候选已返回"
              : /timed?\s*out|timeout/iu.test(take.errorMessage ?? "")
                ? "上次提交超时，已提交的分段可凭原单核对"
                : take.status === "unfollowable"
                  ? "原单回执待核对"
                  : take.errorMessage || "原任务 " + take.status}{" "}
            · #{take.id}
          </p>}
          {take.videoUrl && (
            <>
              <MediaPlayer
                kind="video"
                controls
                playsInline
                src={take.videoUrl}
                className="max-h-56 w-full"
              />
              <BookRenderAdoption
                storyId={request.storyId}
                stableShotId={plan.stableShotId}
                takeId={take.id}
              />
            </>
          )}
        </>
      ) : plan.mode === "color" ? (
        <>
          <div className="flex gap-3">
            {[plan.original, plan.frame].map((f, i) => (
              <figure key={f.id}>
                <img
                  src={f.url}
                  className="h-16 w-16 object-contain"
                  alt={i ? "色彩参考" : "黑白首帧"}
                />
                <figcaption>
                  {i ? "色彩参考" : "黑白首帧"} #{f.id}
                </figcaption>
              </figure>
            ))}
          </div>
          <p>
            固定机位。保留原照的五官、明暗和构图，让彩色稿的颜色逐渐显现。本地渲染
            ¥0.00。
          </p>
          <button
            type="button"
            data-chat-result-action
            className="rounded-md border px-2 py-1"
            disabled={render.isPending || query.isFetching}
            onClick={() =>
              render.mutate({
                ...request,
                mode: "color",
                fingerprint: plan.fingerprint,
              })
            }
          >
            {render.isPending ? "正在本地显色…" : "确认本地渲染"}
          </button>
          {render.error && <p role="alert">{render.error.message}</p>}
        </>
      ) : null}
      {plan.mode === "coverage" && (
        <>
          <details>
            <summary className="cursor-pointer">本镜分镜原文</summary>
            <p>{plan.picture}</p>
            <p>{plan.videoDirection}</p>
          </details>
          <BookFilmDraft
            key={[
              messageId,
              plan.stableShotId,
              plan.chapterRevision,
              plan.frame.id,
            ].join(":")}
            plan={plan}
            messageId={messageId}
            images={images}
            hasOrder={Boolean(take || otherTakes?.length)}
            onReady={onReady}
          />
        </>
      )}
    </section>
  );
}
