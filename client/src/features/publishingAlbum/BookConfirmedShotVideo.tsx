import { Play } from "lucide-react";
import { useContext } from "react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MediaPlayer } from "@/components/ui/media-player";
import { bookPlaybackRateAtSourceTime } from "@shared/bookVideoPacing";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { RouterOutputs } from "@/lib/trpc";
import { BookFrameCatalog } from "./BookFrameChip";

type ConfirmedVideo = NonNullable<RouterOutputs["chapters"]["shotPictures"][number]["confirmedVideo"]>;

export function BookConfirmedShotVideoForShot({ moduleId, chapterId }: { moduleId: string; chapterId: number }) {
  const catalog = useContext(BookFrameCatalog);
  return <BookConfirmedShotVideo video={catalog.find(row => row.chapterId === chapterId && row.moduleId === moduleId)?.confirmedVideo}/>;
}

export function BookConfirmedShotVideo({ video }: { video?: ConfirmedVideo }) {
  const ui = useUiText();
  if (!video) return null;
  const { startSec, endSec, playbackRate, muted } = video;
  const duration = endSec === null ? null : Number(((endSec - startSec) / playbackRate).toFixed(2));
  const title = ui("已确认视频");
  const videoUrl = `${video.url.split("#")[0]}#t=${startSec}${endSec === null ? "" : `,${endSec}`}`;
  const applyPacingRate = (element: HTMLVideoElement) => {
    element.playbackRate = bookPlaybackRateAtSourceTime(
      video.pacingSegments,
      element.currentTime,
      playbackRate
    );
  };
  return <Dialog>
    <DialogTrigger asChild><button type="button" data-book-confirmed-video={video.takeId} aria-label={ui("播放已确认视频")}
      className="mb-1 mr-1 inline-flex items-center gap-2 rounded-md border bg-background px-2 py-1 align-middle text-sm hover:border-current focus-visible:outline"
      onClick={event => event.stopPropagation()}>
      <span className="relative grid size-8 place-items-center overflow-hidden rounded bg-muted">
        {video.poster && <img src={video.poster} alt="" className="absolute inset-0 size-full object-cover"/>}
        <span className="relative rounded-full bg-black/70 p-1 text-white"><Play aria-hidden size={13}/></span>
      </span>
      <span>{title}{duration !== null && <small className="ml-1.5 text-muted-foreground">{ui("{0} 秒", [String(duration)])}</small>}</span>
    </button></DialogTrigger>
    <DialogContent className="w-[min(90vw,42rem)] max-w-none" aria-describedby={undefined} onClick={event => event.stopPropagation()}>
      <DialogTitle>{title}</DialogTitle>
      <MediaPlayer kind="video" aria-label={title} src={videoUrl} controls playsInline muted={muted}
        className="mx-auto max-h-[70vh] w-full rounded bg-black object-contain"
        onLoadedMetadata={event => applyPacingRate(event.currentTarget)}
        onTimeUpdate={event => applyPacingRate(event.currentTarget)}/>
    </DialogContent>
  </Dialog>;
}
