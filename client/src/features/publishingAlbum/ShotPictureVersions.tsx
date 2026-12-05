import { useState } from "react";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { BookFrameChip, type BookPictureChatSource } from "./BookFrameChip";
import { BookPageOrImage } from "./BookPageExcerpt";
import { bookActionReceipt } from "./bookProductionChat";
import ImageRefToggleButton from "../storyAgent/views/ImageRefToggleButton";

export type PictureShot = RouterOutputs["chapters"]["shotPictures"][number];
export type PictureScope = {
  storyId: number;
  accountId: number;
  versionId?: string;
};
export const pictureChosenEvent = "book:shot-picture-chosen";

export function ShotPictureVersions({
  scope,
  shot,
  inlineIds,
  showPlacements = false,
  showChatReferences = true,
  onEditImage,
}: {
  scope: PictureScope;
  shot: PictureShot;
  showPlacements?: boolean;
  showChatReferences?: boolean;
  inlineIds?:ReadonlySet<string>;
  onEditImage?(source: BookPictureChatSource): void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const save = trpc.chapters.chooseShotPicture.useMutation({ retry: false });
  const placement = trpc.chapters.editShotPlacement.useMutation({retry:false});
  const utils = trpc.useUtils();
  const current = shot.choices.find(i => i.status === "current");
  if (!shot.choices.length && !shot.placements?.length) return null;
  const busy = save.isPending || placement.isPending;
  async function change(operation: number | Parameters<typeof placement.mutateAsync>[0]["action"]) {
    if (busy) return;
    const report = bookActionReceipt(scope.storyId);
    setError("");
    try {
      const target = {
        accountId: scope.accountId,
        storyId: scope.storyId,
        chapterId: shot.chapterId,
        moduleId: shot.moduleId,
        expectedVersion: shot.revision,
      };
      const {version} = typeof operation==="number"
        ? await save.mutateAsync({...target,timelineVersion:shot.timelineVersion,imageId:operation})
        : await placement.mutateAsync({...target,action:operation});
      const action = typeof operation === "number" ? `采用了图片 #${operation}`
        : operation.kind === "replace" ? `换用了图片 #${operation.imageId}`
        : operation.kind === "append" ? `追加了图片 #${operation.imageId}`
        : operation.kind === "time" ? "调整了图片的出场时间" : "移除了图片";
      void report(`「${shot.title}」${action}。`, () => utils.client.bookWorkflow.nextStep.query({storyId: scope.storyId}),
        `picture:${shot.chapterId}:${version}`);
      window.dispatchEvent(
        new CustomEvent(pictureChosenEvent, {
          detail: { ...scope, chapterId: shot.chapterId, version },
        })
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "未能采用这张图片。");
    } finally {
      await Promise.all([
        utils.chapters.shotPictures.invalidate({
          storyId: scope.storyId,
          accountId: scope.accountId,
        }),
        utils.storyAgent.storyMaterialState.invalidate({
          storyId: scope.storyId,
        }),
      ]);
    }
  }
  return (
    <div className="mt-1 text-xs">
      {showPlacements && <div className="flex flex-wrap gap-1.5">{shot.placements.map((p,index)=>{
        if (inlineIds?.has(p.blockId)) return null;
        return <BookPageOrImage key={p.blockId} blockId={p.blockId} url={p.url} context={shot.title}>
          <BookFrameChip {...p} index={index} durationFrames={shot.durationFrames}
            usedFrames={shot.placements.filter(other=>other.blockId!==p.blockId).map(other=>other.atFrame)}
            primary={index===0 && shot.currentUrl===p.url} versions={shot.choices}
            onEdit={onEditImage ? () => onEditImage(p) : undefined}
            onVersion={busy ? undefined : v=>void change({kind:"replace",blockId:p.blockId,imageId:v.id})}
            onRemove={busy ? undefined : ()=>void change({kind:"remove",blockId:p.blockId})}
            onTime={busy || !p.imageId ? undefined : atFrame=>void change({kind:"time",blockId:p.blockId,atFrame})}/>
        </BookPageOrImage>;
      })}</div>}
      {shot.choices.length>0 && <button
        type="button"
        className="underline underline-offset-2"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {showPlacements ? "选择图片版本" : <>{current
          ? "当前用图 " + current.name + " (#" + current.id + ")"
          : "本镜尚未选图"}{" "}
        · 选择图片版本</>}
      </button>}
      {open && (
        <div
          className="mt-2 flex max-w-full flex-wrap gap-2"
          aria-label={shot.title + "的图片版本"}
        >
          {[...shot.choices]
            .sort(
              (a, b) =>
                Number(b.status === "current") -
                  Number(a.status === "current") || b.id - a.id
            )
            .map(i => (
              <div key={i.id} className="w-24"><button
                type="button"
                key={i.id}
                disabled={
                  busy ||
                  (i.status === "current" && shot.pageUrl === i.url)
                }
                onClick={() => void change(i.id)}
                className="w-24 rounded text-left focus-visible:outline-offset-2"
                aria-label={
                  i.status === "current"
                    ? "当前采用 #" + i.id
                    : "本镜采用 #" + i.id
                }
              >
                <img
                  src={i.url}
                  loading="lazy"
                  alt=""
                  className="h-16 w-full rounded object-contain"
                />
                <span>
                  {i.name} ·{" "}
                  {i.status === "current"
                    ? "当前采用"
                    : i.status === "previous"
                      ? "历史版本"
                      : i.status === "page"
                        ? "文内图片"
                        : "候选"}{" "}
                  #{i.id}
                </span>
              </button>
              {showChatReferences && <ImageRefToggleButton showLabel storyId={scope.storyId} imageId={i.id}
                imageUrl={i.url} label={shot.title + " #" + i.id} />}
              {showPlacements && <button type="button" disabled={busy} onClick={()=>void change({kind:"append",imageId:i.id})}
                className="mt-1 underline underline-offset-2" aria-label={"追加为本镜素材 "+i.name}>追加到本镜</button>}</div>
            ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
