import { Eye, EyeOff, ImageOff, Minus, Pencil, Play, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CollaborationVideoClip, CollaborationVideoTrack } from "@shared/collaborationVideoTrack";
import { TIMELINE_FPS, frameToPx, type TimelineViewport } from "@shared/timelineViewport";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { timelineMediaKindProfile } from "../timelineMedia/timelineMediaCapabilities";

type PeerPreview = {
  author: string;
  shot: string;
  url: string;
  kind?: "image" | "audio" | "video";
  cut?: CollaborationVideoClip["audioEdit"];
};

function PeerAudioPreview({ preview, onError }: { preview: PeerPreview; onError(): void }) {
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);
  const { cut, url } = preview;
  if (!cut) return <audio controls autoPlay src={url} className="w-full" onError={onError} />;
  const start = cut.sourceInFrame / TIMELINE_FPS;
  const end = cut.sourceOutFrame / TIMELINE_FPS;
  // Chrome's fragment end is polled too coarsely for adjacent lines of speech.
  function schedule(audio: HTMLAudioElement) {
    cancel();
    if (audio.paused || audio.seeking) return;
    const remaining = end - audio.currentTime;
    if (remaining <= 0.002) {
      audio.pause();
      return;
    }
    timer.current = window.setTimeout(() => schedule(audio), Math.max(4, remaining * 1000 / audio.playbackRate));
  }
  return <audio controls autoPlay src={`${url}#t=${start},${end}`} className="w-full" onError={onError}
    onPlay={({ currentTarget: audio }) => {
      if (audio.readyState && (audio.currentTime < start || audio.currentTime >= end - 0.002)) audio.currentTime = start;
    }}
    onSeeking={({ currentTarget: audio }) => {
      cancel();
      if (audio.currentTime < start) audio.currentTime = start;
      if (audio.currentTime >= end) audio.pause();
    }}
    onPlaying={e => schedule(e.currentTarget)} onSeeked={e => schedule(e.currentTarget)}
    onRateChange={e => schedule(e.currentTarget)} onPause={cancel} onWaiting={cancel} />;
}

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

/** 好友没上传头像时用昵称首字兜底，不再显示破图图标。 */
function PeerAvatar({ src, name }: { src?: string; name: string }) {
  const t = useUiText();
  const [failed, setFailed] = useState(false);
  const style = "size-7 shrink-0 rounded-full bg-muted object-cover";
  const initial = name.trim().slice(0, 1);
  if (src && !failed)
    return <img src={src} alt={t("{0}的头像", [name])} className={style} onError={() => setFailed(true)} />;
  return (
    <span aria-hidden="true" className={`${style} grid place-items-center text-xs font-medium text-muted-foreground`}>
      {initial || <ImageOff className="size-3.5" />}
    </span>
  );
}

/** 每条协作画面轨独立记住"隐藏/显示"，和本机其它偏好一样按故事存 localStorage。 */
const hiddenKey = (storyId: number | null | undefined) => `dt:collab-track-hidden:${storyId ?? 0}`;
function readHidden(storyId: number | null | undefined): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(hiddenKey(storyId));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}
function writeHidden(storyId: number | null | undefined, value: Record<string, boolean>) {
  try {
    window.localStorage.setItem(hiddenKey(storyId), JSON.stringify(value));
  } catch {
    // 隐私模式等写不进去时只是刷新后回到显示状态。
  }
}

function assetUrl(storyId: number | null | undefined, track: string, asset: { id: string; revision: string }) {
  return `/api/collaboration-clips/${storyId}/${track}?clip=${encodeURIComponent(asset.id)}&revision=${encodeURIComponent(asset.revision)}`;
}

function PeerTrackRow({ track, viewport, columnSpan, storyId, hidden, onToggleHidden, onPreview, onStartCopy, onEndCopy, syncFailed }: {
  track: CollaborationVideoTrack;
  viewport: TimelineViewport;
  columnSpan: number;
  storyId?: number | null;
  hidden: boolean;
  onToggleHidden(): void;
  onPreview(preview: PeerPreview): void;
  onStartCopy?: (trackId: string, clip: Pick<CollaborationVideoClip, "id" | "revision">, transfer: DataTransfer) => void;
  onEndCopy?: () => void;
  syncFailed?: boolean;
}) {
  const t = useUiText();
  const { placements, laneCount, endFrame } = placeClips(track.clips);
  const toggleLabel = t(hidden ? "显示 {0} 的协作画面" : "隐藏 {0} 的协作画面", [track.authorName]);
  return (
    <div className="contents" role="row" aria-label={t("{0}的协作画面", [track.authorName])}>
      <div role="rowheader" className="sticky left-0 z-20 flex min-w-0 items-center gap-2 border-b border-r border-border/60 bg-background px-2 py-1 text-xs">
        <PeerAvatar key={track.avatarUrl} src={track.avatarUrl} name={track.authorName} />
        <span className="min-w-0">
          <span className="block truncate font-medium" title={track.authorName}>{track.authorName}</span>
          <span className="block truncate text-[10px] text-muted-foreground">{t(track.isStoryAuthor ? "作者的剪辑" : "协作画面")}</span>
        </span>
        <button
          type="button"
          data-testid="collaboration-track-visibility"
          className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-sm transition hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onToggleHidden}
          aria-pressed={!hidden}
          aria-label={toggleLabel}
          title={toggleLabel}
        >
          {hidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
        </button>
      </div>
      {hidden ? (
        <div role="cell" className="min-w-0 border-b border-r border-border/60 py-2 pl-2 text-[11px] text-muted-foreground"
          style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}>
          <span role="status">{t("这条协作画面已隐藏，点右侧眼睛可以重新打开")}</span>
        </div>
      ) : (
        <div role="cell" className="min-w-0 border-b border-r border-border/60 py-1"
          style={{ gridColumn: `span ${Math.max(1, columnSpan)}` }}>
          {!!track.assets?.length && <div className="flex flex-wrap items-center gap-1 px-1 pb-1 text-[11px]">
            <span className="text-muted-foreground">{t("新素材")}</span>
            {track.assets.map(asset => {
              const label = t(asset.kind === "image" ? "图片" : asset.kind === "video" ? "视频" : "声音") + " " + asset.label;
              const url = assetUrl(storyId, track.id, asset);
              return <button key={asset.id} type="button" draggable={Boolean(onStartCopy && !syncFailed)} disabled={!storyId || syncFailed}
                onClick={() => onPreview({ author: track.authorName, shot: label, kind: asset.kind, url })}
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
              const media = clip.audioEdit ? t(timelineMediaKindProfile(clip.audioEdit.kind).label)
                : clip.mediaKind && t(clip.mediaKind === "image" ? "图片" : clip.mediaKind === "audio" ? "声音" : "字幕");
              const sound = clip.mediaKind === "audio" && clip.change !== "removed" && !syncFailed
                ? track.assets?.find(a => a.kind === "audio" && a.id === clip.audioAssetId) : undefined;
              const shot = media ? [media, sound?.label ?? clip.label].filter(Boolean).join(" · ") : clip.shotNo ? t("第 {0} 镜", [clip.shotNo]) : t("视频片段");
              const status = t(action);
              const label = `${shot} · ${status}`;
              const time = `${(clip.startFrame / TIMELINE_FPS).toFixed(2)}–${((clip.startFrame + clip.durationFrames) / TIMELINE_FPS).toFixed(2)}s`;
              const localSound = clip.mediaKind === "audio" && !syncFailed && clip.ownAudioId;
              const canPlay = Boolean(storyId) && (!clip.mediaKind || !!sound || !!localSound) && clip.change !== "removed";
              const Tag = canPlay ? "button" : "span";
              const subtitle = clip.mediaKind === "subtitle" && clip.change !== "removed";
              const canCopy = Boolean(storyId && (canPlay || subtitle) && clip.revision && onStartCopy && !syncFailed);
              const hint = t(subtitle ? "拖到字幕轨，保留原时间" : clip.mediaKind === "audio" ? "拖到声音轨，保留原时间和裁剪" : "拖到自己的画面轨即可采用");
              return <Tag type={canPlay ? "button" : undefined} key={clip.id} title={`${label} · ${time}${canCopy ? " · " + hint : ""}`} aria-label={`${label} · ${time}`}
                draggable={canCopy || undefined}
                onDragStart={canCopy ? e => onStartCopy!(track.id, clip, e.dataTransfer) : undefined}
                onDragEnd={canCopy ? onEndCopy : undefined}
                className={`absolute flex h-7 items-center gap-1 overflow-hidden rounded-sm border px-1 text-left text-[10px] ${style} ${canCopy ? "cursor-grab active:cursor-grabbing" : canPlay ? "cursor-pointer" : ""} ${canPlay ? "hover:brightness-95 focus-visible:ring-2 focus-visible:ring-primary" : ""}`}
                onClick={canPlay ? () => {
                  const audioUrl = localSound ? `/api/story-audio-asset/${storyId}/${localSound}` : sound && assetUrl(storyId, track.id, sound);
                  onPreview({ author: track.authorName, shot, kind: audioUrl ? "audio" : "video", cut: clip.audioEdit,
                    url: audioUrl || `/api/collaboration-clips/${storyId}/${track.id}?clip=${encodeURIComponent(clip.id)}` });
                } : undefined}
                style={{ left: frameToPx(viewport, clip.startFrame), width: Math.max(2, frameToPx(viewport, clip.durationFrames)),
                  top: 4 + lane * CLIP_ROW_HEIGHT }}>
                <Icon aria-hidden="true" className="size-3 shrink-0" /><span className="truncate">{status} · {shot}</span>{canPlay && <Play aria-hidden="true" className="ml-auto size-3 shrink-0" />}
              </Tag>;
            })}
          </div>
        </div>
      )}
    </div>
  );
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
  const [preview, setPreview] = useState<PeerPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState<Record<string, boolean>>(() => readHidden(storyId));
  const toggleHidden = (trackId: string) => {
    setHidden(current => {
      const next = { ...current, [trackId]: !current[trackId] };
      writeHidden(storyId, next);
      return next;
    });
  };
  return <>
    <Dialog open={Boolean(preview)} onOpenChange={open => { if (!open) setPreview(null); }}>
      {preview && <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{preview.author} · {preview.shot}</DialogTitle>
          <DialogDescription>{t("协作片段预览")}</DialogDescription>
        </DialogHeader>
        {failed ? <p className="text-sm text-destructive" role="alert">{t("暂时无法预览，请稍后再试。")}</p>
          : preview.kind === "image" ? <img src={preview.url} alt={preview.shot} className="max-h-[65vh] w-full object-contain" onError={() => setFailed(true)} />
          : preview.kind === "audio" ? <PeerAudioPreview preview={preview} onError={() => setFailed(true)} />
          : <video key={preview.url} src={preview.url} controls autoPlay playsInline className="max-h-[65vh] w-full bg-black" onError={() => setFailed(true)} />}
      </DialogContent>}
    </Dialog>
    {syncFailed && <div role="cell" style={{ gridColumn: "1 / -1" }} className="border-b py-1 pl-2 text-xs text-amber-800 dark:text-amber-200">
      <span role="status">{t("协作画面暂时无法同步")}</span>
    </div>}
    {!syncFailed && copyDisabledHint && tracks.length > 0 && <div role="cell" style={{ gridColumn: "1 / -1" }} className="border-b py-1 pl-2 text-xs text-muted-foreground">
      <span role="status" data-testid="collaboration-copy-disabled">{t(copyDisabledHint)}</span>
    </div>}
    {tracks.map(track => <PeerTrackRow key={track.id} track={track} viewport={viewport} columnSpan={columnSpan}
      storyId={storyId} hidden={Boolean(hidden[track.id])} onToggleHidden={() => toggleHidden(track.id)}
      onPreview={value => { setFailed(false); setPreview(value); }}
      onStartCopy={onStartCopy} onEndCopy={onEndCopy} syncFailed={syncFailed} />)}
  </>;
}
