import React from "react";
import { ImageIcon } from "lucide-react";
import { useUiLanguage } from "@/features/uiLanguage/UiLanguage";
import type { ChatFrameReference } from "@shared/chatFrameReference";
import { frameReferenceSeekDetail, seekChatReference } from "@/features/creationEditor/frameNavigation";

/** Compact in the conversation; the image is only expanded on request. */
export function PausedFrameBadge({
  frame,
  expanded = false,
  shotCode,
  canSeek = true,
  onSelect,
}: {
  frame: ChatFrameReference;
  expanded?: boolean;
  shotCode?: string;
  canSeek?: boolean;
  onSelect?: (frame: ChatFrameReference) => void;
}) {
  const { language } = useUiLanguage();
  const label =
    language === "en" ? "Referenced frame" : "引用画面 / Referenced frame";
  const seekDetail = canSeek ? frameReferenceSeekDetail(frame) : null;
  const triggerSeek = () => {
    if (seekDetail) seekChatReference(seekDetail);
  };
  const buttonLabel = onSelect
    ? enLabel(language)
    : language === "en"
      ? "Jump to this frame"
      : "跳转到这一帧 / Jump to this frame";
  const picture = (
    <figure className="mt-2">
      <button
        type="button"
        disabled={!onSelect && !seekDetail}
        onClick={() => {
          triggerSeek();
          onSelect?.(frame);
        }}
        title={buttonLabel}
        aria-label={buttonLabel}
        className={onSelect || seekDetail ? "cursor-pointer" : undefined}
      >
        <img
          src={frame.imageUrl}
          alt={label}
          className="max-h-48 max-w-full rounded object-contain"
        />
      </button>
      <figcaption className="mt-1 text-[10px] text-muted-foreground">
        {frame.caption ? <span className="mr-1.5 font-medium text-foreground/80">{frame.caption}</span> : null}
        {language === "en" ? "Shot" : "镜头"}{" "}
        {shotCode ?? String(frame.shotNo).padStart(2, "0")} · #{frame.imageId} ·
        {frame.takeId ? ` Take ${frame.takeId} ·` : ""}{" "}
        {frame.origin === "warehouse-video" ? `${language === "en" ? "Source video" : "源视频"} ${frame.sourceTimeSec.toFixed(2)}s` : `${language === "en" ? "Timeline revision" : "剪辑修订"} ${frame.timelineVersion}`}
        {frame.imageSize && <> · {frame.imageSize.width}×{frame.imageSize.height} · {language === "en" ? "Source frame" : "原素材帧"}</>}
      </figcaption>
    </figure>
  );
  if (expanded) return picture;
  return (
    <details className="my-1 text-xs" data-testid="paused-frame-reference">
      <summary
        aria-label={frame.caption ? `${label} · ${frame.caption}` : label}
        title={frame.caption ? `${label} · ${frame.caption}` : label}
        onClick={triggerSeek}
        className="inline-flex max-w-full cursor-pointer list-none items-center gap-1.5 text-muted-foreground"
      >
        <ImageIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span className="shrink-0 text-[10px]">
          {frame.origin === "warehouse-video" ? `${language === "en" ? "Source" : "源视频"} ${frame.sourceTimeSec.toFixed(2)}` : ((frame.timelineFrame ?? 0) / 30).toFixed(2)}s
        </span>
        {frame.caption && (
          <span
            data-testid="paused-frame-caption"
            className="max-w-[28ch] truncate text-[11px] text-foreground/85"
          >
            {frame.caption}
          </span>
        )}
      </summary>
      {picture}
    </details>
  );
}

function enLabel(language: string) {
  return language === "en"
    ? "Select reference image"
    : "选择参考图 / Select reference image";
}
