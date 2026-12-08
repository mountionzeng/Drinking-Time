import { ImageOff, Minus, Pencil, Play, Plus } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CollaborationVideoClip, CollaborationVideoTrack } from "@shared/collaborationVideoTrack";
import { TIMELINE_FPS, frameToPx, type TimelineViewport } from "@shared/timelineViewport";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

function placeClips(clips: readonly CollaborationVideoClip[]) {
  const laneEnds: number[] = [];
  const placements = clips.map(clip => {
    const freeLane = laneEnds.findIndex(end => end <= clip.startFrame);
    const lane = freeLane === -1 ? laneEnds.length : freeLane;
    laneEnds[lane] = clip.startFrame + clip.durationFrames;
    return { clip, lane };
  });
  return { placements, laneCount: laneEnds.length, endFrame: laneEnds.reduce((a, b) => Math.max(a, b), 0) };
}

const CLIP_ROW_HEIGHT = 32;

const changes = {
  added: { label: "新增", Icon: Plus, style: "border-emerald-600/50 bg-emerald-500/15" },
  updated: { label: "修改", Icon: Pencil, style: "border-sky-600/50 bg-sky-500/15" },
  removed: { label: "已移除", Icon: Minus, style: "border-dashed border-rose-600/50 bg-rose-500/10 text-rose-800 dark:text-rose-200" },
};

function PeerAvatar({ src, name }: { src?: string; name: string }) {
  const t = useUiText();
  const [failed, setFailed] = useState(false);
  const style = "size-7 shrink-0 rounded-full bg-muted object-cover";
  return src && !failed
    ? <img src={src} alt={t("{0}的头像", [name])} className={style} onError={() => setFailed(true)} />
    : <span title={t("头像暂不可用")} className={`${style} grid place-items-center text-muted-foreground`}>
        <ImageOff aria-hidden="true" className="size-3.5" />
      </span>;
}

export function CollaborationVideoTrackRows({ tracks, viewport, columnSpan, syncFailed, storyId, onStartCopy, onEndCopy, copyDisabledHint }: {
  tracks: readonly CollaborationVideoTrack[];
  viewport: TimelineViewport;
  columnSpan: number;
  syncFailed?: boolean;
  storyId?: number | null;
  onStartCopy?: (trackId: string, clip: Pick<CollaborationVideoClip, "id" | "revision">, transfer: DataTransfer) => void;
  onEndCopy?: () => void;
  /** 当前不能拖入时的原因，必须写成用户能看懂的整句。 */
  copyDisabledHint?: string;
}) {
  const t = useUiText();
  const [preview, setPreview] = useState<{ author: string; shot: string; url: string; kind?: "image" | "audio" | "video" } | null>(null);
  const [failed, setFailed] = useState(false);
  return <>
    <Dialog open={Boolean(preview)} onOpenChange={open => { if (!open) setPreview(null); }}>
      {preview && <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{preview.author} · {preview.shot}</DialogTitle>
          <DialogDescription>{t("协作片段预览")}</DialogDescription>
        </DialogHeader>
        {failed ? <p className="text-sm text-destructive" role="alert">{t("暂时无法预览，请稍后再试。")}</p>
          : preview.kind === "image" ? <img src={preview.url} alt={preview.shot} className="max-h-[65vh] w-full object-contain" onError={() => setFailed(true)} />
          : preview.kind === "audio" ? <audio controls autoPlay src={preview.url} className="w-full" onError={() => setFailed(true)} />
          : <video key={preview.url} src={preview.url} controls autoPlay playsInline className="max-h-[65vh] w-full bg-black" onError={() => setFailed(true)} />}
      </DialogContent>}
    </Dialog>
    {syncFailed && <div role="cell" style={{ gridColumn: "1 / -1" }} className="border-b py-1 pl-2 text-xs text-amber-800 dark:text-amber-200">
      <span role="status">{t("协作画面暂时无法同步")}</span>
    </div>}
    {!syncFailed && copyDisabledHint && tracks.length > 0 && <div role="cell" style={{ gridColumn: "1 / -1" }} className="border-b py-1 pl-2 text-xs text-muted-foreground">
      <span role="status" data-testid="collaboration-copy-disabled">{t(copyDisabledHint)}</span>
    </div>}
    {tracks.map(track => {
    const { placements, laneCount, endFrame } = placeClips(track.clips);
    return <div className="contents" role="row" key={track.id} aria-label={t("{0}的协作画面", [track.authorName])}>
      <div role="rowheader" className="sticky left-0 z-20 flex min-w-0 items-center gap-2 border-b border-r border-border/60 bg-background px-2 py-1 text-xs">
        <PeerAvatar key={track.avatarUrl} src={track.avatarUrl} name={track.authorName} />
        <span className="min-w-0">
          <span className="block truncate font-medium" title={track.authorName}>{track.authorName}</span>
          <span className="block truncate text-[10px] text-muted-foreground">{t(track.isStoryAuthor ? "作者的剪辑" : "协作画面")}</span>
        </span>
      </div>
      <div role="cell" className="min-w-0 border-b border-r border-border/60 py-1"
        style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}>
        {!!track.assets?.length && <div className="flex flex-wrap items-center gap-1 px-1 pb-1 text-[11px]">
          <span className="text-muted-foreground">{t("新素材")}</span>
          {track.assets.map(asset => {
            const label = t(asset.kind === "image" ? "图片" : asset.kind === "video" ? "视频" : "声音") + " " + asset.label;
            const url = `/api/collaboration-clips/${storyId}/${track.id}?clip=${encodeURIComponent(asset.id)}&revision=${asset.revision}`;
            return <button key={asset.id} type="button" draggable={Boolean(onStartCopy && !syncFailed)} disabled={!storyId || syncFailed}
              onClick={() => { setFailed(false); setPreview({ author: track.authorName, shot: label, kind: asset.kind, url }); }}
            className="inline-flex cursor-grab items-center gap-1 rounded border bg-background px-1.5 py-0.5"
            title={t(asset.kind === "audio" ? "拖到自己的声音轨" : "拖到自己的画面轨")}
            onDragStart={onStartCopy && !syncFailed ? e => onStartCopy(track.id, asset, e.dataTransfer) : undefined}
            onDragEnd={onEndCopy}>{asset.kind === "image" && storyId && <img loading="lazy" draggable={false} alt="" src={url} className="size-6 object-contain" />}{label}</button>;
          })}
        </div>}
        <div className="relative min-w-full rounded-sm bg-muted/15 ring-1 ring-inset ring-border/70"
          style={{ width: frameToPx(viewport, endFrame), height: laneCount * CLIP_ROW_HEIGHT + 4 }}>
          {placements.map(({ clip, lane }) => {
            const { label: action, Icon, style } = changes[clip.change];
            const media = clip.mediaKind && t(clip.mediaKind === "image" ? "图片" : clip.mediaKind === "audio" ? "声音" : "字幕");
            const shot = media ? [media, clip.label].filter(Boolean).join(" · ") : clip.shotNo ? t("第 {0} 镜", [clip.shotNo]) : t("视频片段");
            const status = t(action);
            const label = `${shot} · ${status}`;
            const time = `${(clip.startFrame / TIMELINE_FPS).toFixed(2)}–${((clip.startFrame + clip.durationFrames) / TIMELINE_FPS).toFixed(2)}s`;
            const canPlay = Boolean(storyId) && !clip.mediaKind && clip.change !== "removed";
            const Tag = canPlay ? "button" : "span";
            const canCopy = Boolean(canPlay && clip.revision && onStartCopy && !syncFailed);
            return <Tag type={canPlay ? "button" : undefined} key={clip.id} title={`${label} · ${time}${canCopy ? " · " + t("拖到自己的画面轨即可采用") : ""}`} aria-label={`${label} · ${time}`}
              draggable={canCopy || undefined}
              onDragStart={canCopy ? e => onStartCopy!(track.id, clip, e.dataTransfer) : undefined}
              onDragEnd={canCopy ? onEndCopy : undefined}
              className={`absolute flex h-7 items-center gap-1 overflow-hidden rounded-sm border px-1 text-left text-[10px] ${style} ${canPlay ? "cursor-pointer hover:brightness-95 focus-visible:ring-2 focus-visible:ring-primary" : ""}`}
              onClick={canPlay ? () => {
                setFailed(false);
                setPreview({ author: track.authorName, shot,
                  url: `/api/collaboration-clips/${storyId}/${track.id}?clip=${encodeURIComponent(clip.id)}` });
              } : undefined}
              style={{ left: frameToPx(viewport, clip.startFrame), width: Math.max(2, frameToPx(viewport, clip.durationFrames)),
                top: 4 + lane * CLIP_ROW_HEIGHT }}>
              <Icon aria-hidden="true" className="size-3 shrink-0" /><span className="truncate">{status} · {shot}</span>{canPlay && <Play aria-hidden="true" className="ml-auto size-3 shrink-0" />}
            </Tag>;
          })}
        </div>
      </div>
    </div>;
  })}</>;
}
