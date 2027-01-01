import { WarehouseFiles } from "./WarehouseFiles";
import { useUiText as useDesktopUiText } from "@/features/uiLanguage/UiLanguage";
import React, { useState } from "react";
import { trpc } from "@/lib/trpc";
import { bookAudioText } from "@shared/bookAudioBlock";
import {
  INSERT_WAREHOUSE_BOOK,
  type WarehouseBookInsert,
} from "@/features/publishingAlbum/warehouseBookInsert";
import { toast } from "sonner";
import { isPersistedStoryId } from "@shared/persistedStoryId";

export const INSERT_WAREHOUSE_TIMELINE_AUDIO = "dt:insert-warehouse-audio";

export type WarehouseTimelineAudioInsert = {
  storyId: number;
  assetId: number;
  mediaKind: "music" | "sfx" | "ambience" | "narration";
  durationFrames: number;
  displayName: string;
  accepted?: boolean;
};

type AudioFilterKind = "all" | "sfx" | "ambience" | "music" | "narration";

const AUDIO_FILTER_TABS: readonly { value: AudioFilterKind; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "sfx", label: "音效" },
  { value: "ambience", label: "环境声" },
  { value: "music", label: "配乐" },
  { value: "narration", label: "旁白" },
];

const AUDIO_KIND_LABEL: Record<string, string> = {
  sfx: "音效",
  ambience: "环境声",
  music: "配乐",
  narration: "旁白",
  source: "原声",
};

export function buildWarehouseTimelineAudioDetail(
  storyId: number,
  asset: {
    id: number;
    mediaKind: string;
    durationFrames: number;
    displayName: string;
  }
): WarehouseTimelineAudioInsert {
  const mediaKind: WarehouseTimelineAudioInsert["mediaKind"] =
    asset.mediaKind === "sfx" ||
    asset.mediaKind === "ambience" ||
    asset.mediaKind === "narration"
      ? asset.mediaKind
      : "music";
  return {
    storyId,
    assetId: asset.id,
    mediaKind,
    durationFrames: Math.max(1, asset.durationFrames),
    displayName: asset.displayName,
  };
}

export function dispatchWarehouseTimelineAudio(
  storyId: number,
  asset: {
    id: number;
    mediaKind: string;
    durationFrames: number;
    displayName: string;
  }
): WarehouseTimelineAudioInsert {
  const detail = buildWarehouseTimelineAudioDetail(storyId, asset);
  window.dispatchEvent(
    new CustomEvent(INSERT_WAREHOUSE_TIMELINE_AUDIO, { detail })
  );
  return detail;
}

export function WarehouseBookMedia({
  storyId,
  kind,
  leading,
  inTimelineEditor = false,
}: {
  storyId: number;
  kind: "music" | "text";
  leading?: import("react").ReactNode;
  inTimelineEditor?: boolean;
}) {
  const _ui = useDesktopUiText();
  const [offset, setOffset] = useState(0);
  const [audioKind, setAudioKind] = useState<AudioFilterKind>("all");
  const music = trpc.timelineMedia.audioAssetLibrary.useQuery(
    { storyId },
    { enabled: kind === "music" && isPersistedStoryId(storyId), refetchOnMount: "always" }
  );
  const text = trpc.memoryWarehouse.forStory.useQuery(
    { storyId, offset },
    { enabled: kind === "text" && isPersistedStoryId(storyId), refetchOnMount: "always" }
  );
  function insert(content: string) {
    const detail: WarehouseBookInsert = { storyId, text: content };
    window.dispatchEvent(new CustomEvent(INSERT_WAREHOUSE_BOOK, { detail }));
    if (!detail.accepted)
      toast.error("请先在“书”中打开可编辑的正文，再插入素材");
    else toast.success("已插入书中");
  }
  function insertIntoTimeline(asset: {
    id: number;
    mediaKind: string;
    durationFrames: number;
    displayName: string;
  }) {
    const detail = dispatchWarehouseTimelineAudio(storyId, asset);
    if (!detail.accepted) {
      toast.error("请先打开剪辑时间线，再放回音频");
    }
  }
  const query = kind === "music" ? music : text;
  const allAudioAssets = music.data ?? [];
  const filteredAudioAssets =
    audioKind === "all"
      ? allAudioAssets
      : allAudioAssets.filter(a => a.mediaKind === audioKind);
  const countForFilter = (filter: AudioFilterKind) =>
    filter === "all"
      ? allAudioAssets.length
      : allAudioAssets.filter(a => a.mediaKind === filter).length;
  return (
    <section aria-label={kind === "music" ? _ui("声音仓库") : _ui("文字仓库")}>
      {kind === "music" && (
        <div className="mb-2 flex flex-wrap gap-3 text-xs">
          {AUDIO_FILTER_TABS.map(({ value, label }) => {
            const count = countForFilter(value);
            return (
              <button
                key={value}
                type="button"
                aria-pressed={audioKind === value}
                data-testid={`warehouse-audio-filter-${value}`}
                className={
                  audioKind === value
                    ? "font-semibold text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }
                onClick={() => setAudioKind(value)}
              >
                {_ui(label)}
                {music.data ? ` ${count}` : ""}
              </button>
            );
          })}
        </div>
      )}
      {query.isLoading && <p role="status">{_ui("正在读取素材…")}</p>}
      {query.error && (
        <p role="alert">
          {_ui("读取失败，")}<button onClick={() => void query.refetch()}>{_ui("重新读取")}</button>
        </p>
      )}
      {kind === "music" ? (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {leading}
          {filteredAudioAssets.map(a => {
            const kindText = AUDIO_KIND_LABEL[a.mediaKind] ?? "音频";
            const durationSec = (Math.max(1, a.durationFrames) / 30).toFixed(1);
            const canInsertBook =
              a.mediaKind === "music" || a.mediaKind === "narration";
            return (
              <article
                key={a.id}
                data-testid={`warehouse-audio-card-${a.id}`}
                className="w-64 shrink-0 rounded border p-2"
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <span className="rounded bg-muted px-1 py-0.5 font-medium text-foreground/80">
                      {_ui(kindText)}
                    </span>
                    <span>{durationSec}s</span>
                  </span>
                  <span
                    className={
                      a.referenced
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-amber-700 dark:text-amber-300"
                    }
                  >
                    {a.referenced ? _ui("轨道中") : _ui("可找回")}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs" title={a.displayName}>
                  {a.displayName}
                </p>
                <audio
                  controls
                  preload="none"
                  src={a.audioUrl}
                  className="my-2 h-9 w-full"
                />
                {inTimelineEditor ? (
                  <button
                    type="button"
                    data-testid={`warehouse-audio-restore-${a.id}`}
                    className="text-xs font-medium text-primary underline"
                    onClick={() => insertIntoTimeline(a)}
                  >
                    {_ui("放回时间线")}
                  </button>
                ) : canInsertBook ? (
                  <button
                    type="button"
                    className="text-xs underline"
                    onClick={() =>
                      insert(
                        bookAudioText(
                          storyId,
                          a.id,
                          a.displayName,
                          a.mediaKind as "music" | "narration"
                        )
                      )
                    }
                  >
                    {_ui("插入书中")}
                  </button>
                ) : null}
              </article>
            );
          })}
          {music.data && filteredAudioAssets.length === 0 && !leading && (
            <p className="text-xs text-muted-foreground">
              {_ui("生成或导入的音效、环境声、配乐与旁白都会保存在这里，随时可找回。")}
            </p>
          )}
        </div>
      ) : (
        <>
          <WarehouseFiles storyId={storyId}/>
          <div className="flex gap-3 overflow-x-auto">
            {text.data?.cards.map(c => (
              <article key={c.id} className="w-64 shrink-0 rounded border p-2">
                <p className="text-xs text-muted-foreground">
                  {c.title} · {c.origin === "assistant" ? _ui("AI生成") : _ui("文字素材")}
                </p>
                <p className="max-h-24 overflow-y-auto whitespace-pre-wrap text-sm">
                  {c.content}
                </p>
                <button
                  className="text-xs underline"
                  onClick={() => insert(c.content)}
                >
                  {_ui("插入书中")}</button>
              </article>
            ))}
            {text.data && !text.data.cards.length && (
              <p className="text-xs text-muted-foreground">
                {_ui("生成的文字会保存在这里。")}</p>
            )}
          </div>
          <div className="mt-2 flex gap-3 text-xs">
            {offset > 0 && (
              <button onClick={() => setOffset(Math.max(0, offset - 50))}>
                {_ui("上一页")}</button>
            )}
            {text.data?.nextOffset != null && (
              <button onClick={() => setOffset(text.data!.nextOffset!)}>
                {_ui("下一页")}</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
