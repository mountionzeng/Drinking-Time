import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useBookVideoWorkspace } from "../bookVideo/BookVideoWorkspace";
import { ShotSoundOrder } from "../bookVideo/ShotSoundOrder";
import { shotSoundSelection } from "@shared/bookShotSound";
import { readBookShotChapter } from "@shared/bookShotDocument";
import { selectedPictureBlock, useBookCutSelection } from "../bookVideo/bookCutSelection";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { MediaPlayer } from "@/components/ui/media-player";
import { readBookAudio } from "@shared/bookAudioBlock";
import { readBookImage } from "@shared/bookImageBlock";
import { readShotField, type ShotField } from "@shared/bookShotFormat";
import { writingModuleTexts, type BookWritingStyle } from "@shared/bookWritingStyle";
import { shotActionHeading, type ShotOutput } from "@shared/bookShotActions";
import { BookInlineImage } from "./BookImageCrop";
import type { WritingBlock } from "./chapterBlockTree";
import { bookMotionPictures, type MotionPicture } from "./bookMotionPictures";
import { MotionPictureChip, type BookPictureChatSource } from "./BookFrameChip";

const columns = ["镜头与说明", "画面与素材", "运镜与时长", "台词与字幕", "音乐与音效"] as const;
type Column = (typeof columns)[number];
const newFieldLabels: Partial<Record<Column, string>> = {
  画面与素材: "画面描述",
  运镜与时长: "视频",
  台词与字幕: "台词",
  音乐与音效: "音效",
};
type Block = WritingBlock;
const columnFor: Record<ShotField, Column> = {
  picture: "画面与素材",
  motion: "运镜与时长",
  timing: "运镜与时长",
  voice: "台词与字幕",
  subtitle: "台词与字幕",
  music: "音乐与音效",
  sound: "音乐与音效",
  source: "镜头与说明",
  emotion: "镜头与说明",
};

/** Legacy manuscripts may only have plain lines. Their order and full text still belong to the edition. */
export function storyboardTableBlocks(body: string, style?: BookWritingStyle): Block[] {
  return writingModuleTexts(body, style).map((text, index) => ({
    ...(style?.[index] ?? {
      id: String(index),
      format: "text" as const,
      parentId: null,
      collapsed: false,
    }),
    text,
  }));
}

type Group = { id: string; number?: number; cells: Map<Column, number[]>; lastColumn: Column };
export function BookStoryboardTable({
  blocks,
  soundStoryId,
  chapterId,
  snapshotChapterId,
  preceding = 0,
  disabled,
  onChange,
  onProduce,
  onFocusBlock,
  onAddField,
  onEditImage,
  pictureChapter,
}: {
  onEditImage?(source: BookPictureChatSource): void;
  pictureChapter?(picture: MotionPicture): number | undefined;
  chapterId?: number;
  soundStoryId?: number;
  snapshotChapterId?: number;
  onAddField?(shotId: string, label: string, value: string): void;
  blocks: readonly Block[];
  preceding?: number;
  disabled?: boolean;
  onChange?(index: number, value: string): void;
  onProduce?(index: number, kind: ShotOutput): void;
  onFocusBlock?(index: number, field: HTMLTextAreaElement): void;
}) {
  const ui = useUiText();
  const video = useBookVideoWorkspace();
  const cutSelection = useBookCutSelection();
  function selectForCut(group: Group, target: EventTarget) {
    const id = chapterId ?? snapshotChapterId;
    if (cutSelection && id && group.number)
      cutSelection.current = {sourceId:`book-shot-${id}-${group.id}`, snapshot:Boolean(snapshotChapterId), pictureBlockId:selectedPictureBlock(target)};
  }
  const table = useRef<HTMLTableElement>(null);
  const soundShots = useMemo(() => {
    if (!soundStoryId || !chapterId) return [];
    const body = blocks.map(b => b.text).join("\n");
    const writingStyle = blocks.map(b => ({...b, lineCount: b.text.split("\n").length}));
    return readBookShotChapter({id: chapterId, blocks: {body, writingStyle}}).shots.map((s, i) => shotSoundSelection(s, preceding + i + 1));
  }, [soundStoryId, chapterId, blocks, preceding]);
  const pictures = useMemo(() => {
    const projection = bookMotionPictures([...blocks]);
    return new Map(
      [...projection.hosts.values()].flat().map(({ picture }) => [picture.moduleId, picture])
    );
  }, [blocks]);
  const [added, setAdded] = useState<{ shot: string; column: Column } | null>(null);
  useEffect(() => {
    const target = video?.sourceFocus;
    if (!target || target.chapterId !== chapterId || !onChange) return;
    const row = table.current?.querySelector(`[data-storyboard-row="${CSS.escape(target.shotId)}"]`);
    if (!row) return;
    const exact =
      target.moduleId &&
      row.querySelector<HTMLTextAreaElement>(
        `textarea[data-storyboard-field="${CSS.escape(target.moduleId)}"]`
      );
    const column = target.field === "title" ? columns[0] : columnFor[target.field];
    const field = exact || row.querySelector<HTMLTextAreaElement>(`[data-column="${column}"] textarea`);
    field?.focus();
    if (target.field === "picture" && (target.moduleId === target.shotId || !exact))
      toast.info(ui("已打开来源镜头，请选择要编辑的画面。"));
    video.setSourceFocus(null);
  }, [video?.sourceFocus, chapterId, blocks, onChange]);
  useEffect(() => {
    if (!added) return;
    const cell = table.current?.querySelector(
      `[data-storyboard-row="${CSS.escape(added.shot)}"] [data-column="${added.column}"]`
    );
    const inserted = Array.from(
      cell?.querySelectorAll<HTMLTextAreaElement>("textarea[data-storyboard-field]") ?? []
    ).at(-1);
    inserted?.focus();
    inserted?.setSelectionRange(inserted.value.length, inserted.value.length);
    setAdded(null);
  }, [added]);
  const [focus, setFocus] = useState<{ id: string; column: Column } | null>(null);
  const groups: Group[] = [];
  const owners = new Map<string, Group>();
  let shot = preceding;
  blocks.forEach((block, index) => {
    let group = block.parentId ? owners.get(block.parentId) : undefined;
    if (!group || block.format === "shot") {
      group = {
        id: block.id,
        number: block.format === "shot" ? ++shot : undefined,
        cells: new Map(),
        lastColumn: columns[0],
      };
      groups.push(group);
    }
    owners.set(block.id, group);
    const field = readShotField(block.text.split("\n", 1)[0]);
    let column: Column =
      block.format !== "text"
        ? columns[0]
        : block.videoRole === "dialogue"
          ? columns[3]
          : readBookImage(block.text)
            ? columns[1]
            : readBookAudio(block.text)
              ? columns[4]
              : field
                ? columnFor[field.kind]
                : group.lastColumn;
    if (focus?.id === block.id) column = focus.column;
    group.lastColumn = column;
    const cell = group.cells.get(column);
    if (cell) cell.push(index);
    else group.cells.set(column, [index]);
  });

  function beginCell(shotId: string, column: Column, input: HTMLTextAreaElement) {
    const label = newFieldLabels[column];
    if (!label || !input.value || input.dataset.inserted) return;
    input.dataset.inserted = "true";
    onAddField?.(shotId, label, input.value);
    setAdded({ shot: shotId, column });
  }
  return (
    <div className="max-w-full overflow-x-auto" tabIndex={0} aria-label={ui("分镜表格")}>
      <table
        ref={table}
        aria-label={ui("分镜表格")}
        className="w-full min-w-[48rem] table-fixed border-collapse text-sm leading-relaxed"
      >
        <colgroup>
          <col className="w-[16%]" />
          <col className="w-[26%]" />
          <col className="w-[22%]" />
          <col className="w-[19%]" />
          <col className="w-[17%]" />
        </colgroup>
        <thead>
          <tr>
            {columns.map(column => (
              <th
                key={column}
                scope="col"
                className="border-b-2 border-border bg-muted/50 px-3 py-2 text-left font-medium"
              >
                {ui(column)}
                {column === "音乐与音效" && soundStoryId && chapterId && !disabled && soundShots.length > 0 &&
                  <ShotSoundOrder table={table} storyId={soundStoryId} chapterId={chapterId} shots={soundShots} />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map(group => (
            <tr key={group.id} data-storyboard-row={group.id}
              onPointerDownCapture={e=>selectForCut(group,e.target)} onFocusCapture={e=>selectForCut(group,e.target)}>
              {columns.map((column, col) => (
                <td
                  data-column={column}
                  key={column}
                  className="border-b border-r border-border px-2 py-3 align-top last:border-r-0"
                >
                  {group.number && !group.cells.has(column) && onAddField && (
                    <textarea
                      rows={1}
                      disabled={disabled}
                      defaultValue=""
                      aria-label={ui("第 {0} 镜", [group.number]) + " · " + ui(column)}
                      className="block min-h-6 w-full resize-y rounded-sm bg-transparent px-1 hover:bg-muted/35 focus:bg-background"
                      onCompositionEnd={event => beginCell(group.id, column, event.currentTarget)}
                      onChange={event => {
                        if (!(event.nativeEvent as InputEvent).isComposing)
                          beginCell(group.id, column, event.currentTarget);
                      }}
                    />
                  )}
                  {col === 0 && group.number !== undefined && (
                    <span className="mb-1 block px-1 text-xs font-semibold tabular-nums text-muted-foreground">
                      {ui("第 {0} 镜", [String(group.number).padStart(2, "0")])}
                    </span>
                  )}
                  {group.cells.get(column)?.map(index => {
                    const block = blocks[index],
                      image = readBookImage(block.text),
                      audio = readBookAudio(block.text);
                    if (image && !image.videoUrl && onEditImage)
                      return (
                        <button
                          type="button"
                          key={block.id}
                          data-book-cut-picture={block.id}
                          aria-label={ui("在对话中编辑图片")}
                          disabled={disabled}
                          onClick={() => onEditImage({ blockId: block.id, url: image.url })}
                          className="my-1 block h-20 max-w-32"
                        >
                          <BookInlineImage text={block.text} />
                        </button>
                      );
                    if (image)
                      return (
                        <div key={block.id} data-book-cut-picture={block.id} className="my-1 h-20 max-w-32">
                          <BookInlineImage text={block.text} />
                        </div>
                      );
                    if (audio)
                      return (
                        <div key={block.id} className="my-1">
                          <small>{audio.title}</small>
                          <MediaPlayer kind="audio" controls preload="none" src={audio.url} />
                        </div>
                      );
                    const cue =
                      onProduce &&
                      block.format === "text" &&
                      !block.videoRole &&
                      shotActionHeading(block.text);
                    const picture = pictures.get(block.id);
                    return (
                      <div key={block.id} data-book-cut-picture={picture?.placementId} className="py-0.5">
                        {picture ? (
                          <MotionPictureChip
                            compact
                            picture={picture}
                            currentEdition={Boolean(chapterId || pictureChapter)}
                            chapterId={chapterId ?? pictureChapter?.(picture)}
                            onEditImage={disabled ? undefined : onEditImage}
                            onOpen={disabled || !onProduce ? undefined : () => onProduce(index, "image")}
                          />
                        ) : (
                          cue && (
                            <button
                              type="button"
                              disabled={disabled}
                              className="mb-1 px-1 text-xs text-muted-foreground underline decoration-dotted"
                              onClick={() => onProduce?.(index, cue.output)}
                            >
                              {ui(cue.label)}
                            </button>
                          )
                        )}
                        {onChange ? (
                          <textarea
                            data-storyboard-field={block.id}
                            aria-label={[
                              group.number && ui("第 {0} 镜", [group.number]),
                              ui(column),
                              String(index + 1),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            className="block min-h-6 w-full resize-y rounded-sm border-0 bg-transparent px-1 [field-sizing:content] hover:bg-muted/35 focus:bg-background focus:outline-primary"
                            rows={1}
                            maxLength={200000}
                            disabled={disabled}
                            value={block.text}
                            onFocus={e => {
                              setFocus({ id: block.id, column });
                              onFocusBlock?.(index, e.currentTarget);
                            }}
                            onSelect={e => onFocusBlock?.(index, e.currentTarget)}
                            onBlur={() => setFocus(null)}
                            onChange={e => onChange(index, e.currentTarget.value)}
                          />
                        ) : (
                          <p className="whitespace-pre-wrap break-words px-1">{block.text}</p>
                        )}
                      </div>
                    );
                  })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
