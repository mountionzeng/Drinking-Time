import { useContext, useMemo } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from "@/components/ui/select";
import { MediaPlayer } from "@/components/ui/media-player";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import type { ConversionDraft, ManuscriptKind, ManuscriptVersion } from "@shared/bookWorkflow";
import { writingModuleTexts } from "@shared/bookWritingStyle";
import { bookBlockNumbers } from "@shared/bookBlockNumbering";
import { readBookImage } from "@shared/bookImageBlock";
import { readBookAudio } from "@shared/bookAudioBlock";
import { readShotField } from "@shared/bookShotFormat";
import { BookInlineImage } from "./BookImageCrop";
import { BookStoryboardTable, storyboardTableBlocks } from "./BookStoryboardTable";
import { BookFrameCatalog, BookFrameChip, MotionPictureChip, type BookPictureChatSource } from "./BookFrameChip";
import { bookMotionPictures } from "./bookMotionPictures";
import { inlineFrameText, type InlineFrame } from "./BookFrameText";
import { trialComparisonLabel } from "./ManuscriptComparison";
import { resolveShotAction, shotActionHeading, type ShotOutput } from "@shared/bookShotActions";
import { pictureCastDescription } from "@shared/bookCharacters";
import { PictureCharacterChips } from "./BookCharacterReview";
import { ShotCueButton } from "./ShotCueButton";
import { BookConfirmedShotVideo } from "./BookConfirmedShotVideo";
import type { storyboardChapterChoices } from "./workingManuscripts";
import { savedStoryboardChapterLookup, shotCueSourceKey } from "./savedShotCue";

/** 「协作版本」用 collab:<entryId> 作为下拉值；选中它只打开对照，不改当前稿件版本。 */
export function routeManuscriptSelection(
  next: string,
  onSelect: (value: string) => void,
  onSelectCollaboration?: (entryId: string) => void
) {
  if (next.startsWith("collab:")) onSelectCollaboration?.(next.slice(7));
  else onSelect(next);
}

export type CollaborationVersionOption = {
  entryId: string;
  authorName: string;
  savedAt: string;
  joined: boolean;
};

type PickerProps = {
  value: string;
  kind: ManuscriptKind;
  versions: ManuscriptVersion[];
  readings: ConversionDraft[];
  disabled: boolean;
  chapterChoices: ReturnType<typeof storyboardChapterChoices>;
  storyboardOnly?: boolean;
  /** 好友保存过的协作版本；只有作者侧才有数据。 */
  collaborationVersions?: readonly CollaborationVersionOption[];
  onSelect(value: string): void;
  onSelectCollaboration?(entryId: string): void;
};

export function BookManuscriptPicker({ value, kind, versions, readings, disabled, chapterChoices, storyboardOnly, collaborationVersions, onSelect, onSelectCollaboration }: PickerProps) {
  const ui = useUiText();
  const order: ManuscriptKind[] = storyboardOnly ? ["storyboard"] : [kind, kind === "text" ? "storyboard" : "text"];
  const selected = versions.find(v => v.id === value);
  const trial = readings.find(d => d.id === value);
  const kindName = ui(kind === "text" ? "文字版" : "分镜版");
  const chapter = chapterChoices.find(choice => choice.value === value);
  const caption = selected ? kindName + " V" + selected.number : trial ? trialComparisonLabel(trial)
    : chapter ? chapter.label : value === "text" || value === "storyboard" ? kindName + " · " + ui("当前工作稿") : ui("选择版本");
  const collaborationValue = (entryId: string) => `collab:${entryId}`;
  return <Select value={value} disabled={disabled} onValueChange={next =>
    routeManuscriptSelection(next, onSelect, onSelectCollaboration)}>
    <SelectTrigger size="sm" aria-label={ui("查看稿件版本")} className="max-w-full">
      <span className="text-muted-foreground">{ui("版本")}</span><span className="truncate">{caption}</span>
    </SelectTrigger>
    <SelectContent align="start" className="max-h-[min(65dvh,28rem)] max-w-[min(90vw,30rem)]">
      {order.map(k => {
        const name = ui(k === "storyboard" ? "分镜版" : "文字版");
        return <SelectGroup key={k}>
          <SelectLabel>{name}</SelectLabel>
          {k === "storyboard" && chapterChoices.length ? chapterChoices.map(choice =>
            <SelectItem key={choice.value} value={choice.value}>{choice.label}</SelectItem>
          ) : <SelectItem value={k}>{name} · {ui("当前工作稿")}</SelectItem>}
          {versions.filter(v => v.kind === k).sort((a,b) => b.number - a.number).map(v =>
            <SelectItem key={v.id} value={v.id} textValue={name+" V"+v.number}>
              <span className="shrink-0">{name} V{v.number}</span>
              <span className="truncate text-xs text-muted-foreground">{v.summary}</span>
            </SelectItem>)}
          {k === "storyboard" && readings.map(d => <SelectItem key={d.id} value={d.id}>
            {trialComparisonLabel(d)} · {ui("试稿")}
          </SelectItem>)}
        </SelectGroup>;
      })}
      {!!collaborationVersions?.length && <SelectGroup>
        <SelectLabel>{ui("协作版本")}</SelectLabel>
        {collaborationVersions.map(option => <SelectItem key={option.entryId} value={collaborationValue(option.entryId)}
          textValue={option.authorName + " " + new Date(option.savedAt).toLocaleString()}>
          <span className="shrink-0">{option.authorName}</span>
          <span className="truncate text-xs text-muted-foreground">
            {ui(option.joined ? "加入了协作" : "更新了版本")} · {new Date(option.savedAt).toLocaleString()}
          </span>
        </SelectItem>)}
      </SelectGroup>}
    </SelectContent>
  </Select>;
}

export type SavedShotCue = { moduleId: string; output: ShotOutput; sourceKey: string; originTrialId?: string };

export function SavedManuscriptReader({ version, table, onProduce, onEditImage, busy, pictureVersions, castChapters }: {
  table?: boolean;
  pictureVersions?(moduleId:string,chapterId?:number,inlineIds?:ReadonlySet<string>):React.ReactNode;
  castChapters?: Parameters<typeof savedStoryboardChapterLookup>[0];
  version: ManuscriptVersion;
  onProduce?(cue: SavedShotCue): void;
  onEditImage?(source: BookPictureChatSource): void;
  busy?: boolean;
}) {
  const ui = useUiText();
  const pictureChapter = useMemo(() => castChapters && savedStoryboardChapterLookup(castChapters), [castChapters]);
  const catalog = useContext(BookFrameCatalog);
  let preceding = 0;
  const label = ui(version.kind === "text" ? "文字版" : "分镜版") + " V" + version.number;
  return <article aria-label={label} className="space-y-6 break-words">
    <header><h2 className="text-base font-semibold">{label} · {ui("已保存")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{version.summary}</p></header>
    {version.chapters.map((chapter, i) => {
      const { body, writingStyle, shotTextOrigin } = chapter.blocks;
      if (table && version.kind === "storyboard") {
        const offset = shotTextOrigin ? (shotTextOrigin.shotNo ?? 1) - 1 : preceding;
        if (!shotTextOrigin) preceding += writingStyle?.filter(row => row.format === "shot").length ?? 0;
        const blocks = storyboardTableBlocks(body,writingStyle);
        return <section key={i}><h3 className="mb-2 font-medium">{chapter.title}</h3>
          <BookStoryboardTable blocks={blocks} snapshotChapterId={i + 1} preceding={offset} disabled={busy} onEditImage={onEditImage}
            pictureChapter={pictureChapter && (p=>pictureChapter(shotTextOrigin?.trialId,p.moduleId,p.shotId,p.description))}
            onProduce={onProduce && ((index,output)=>{
              const sourceKey = shotCueSourceKey(blocks,index,output);
              if (sourceKey) onProduce({moduleId:blocks[index].id,output,sourceKey,originTrialId:shotTextOrigin?.trialId});
            })}/></section>;
      }
      const texts = writingModuleTexts(body, writingStyle);
      const rows = (writingStyle ?? []).map((row, index) => ({...row, text: texts[index]}));
      const liveShots = new Map(rows.filter(row => row.format === "shot").map(row => {
        const chapterId = pictureChapter?.(shotTextOrigin?.trialId,row.id,row.parentId,row.text);
        return [row.id,catalog.find(shot => shot.chapterId === chapterId && shot.moduleId === row.id)];
      }));
      const parents = new Map<string,string>();
      const slots = new Map<string,{index:number;url:string}[]>();
      rows.forEach((row,index)=>{
        const shot = row.format==="shot" ? row.id : parents.get(row.parentId ?? "");
        if (!shot) return;
        parents.set(row.id,shot);
        const image=readBookImage(row.text);
        if (!image || image.videoUrl) return;
        const images=slots.get(shot) ?? [];
        const live = liveShots.get(shot);
        const placement = live?.placements.find(p => p.blockId === row.id);
        if (live && !placement) return;
        images.push({index,url:placement?.url ?? image.url});
        slots.set(shot,images);
      });
      const anchored = new Map<string, InlineFrame[]>();
      const planned = version.kind === "storyboard" ? bookMotionPictures(rows) : undefined;
      for (const [id, cues] of planned?.hosts ?? []) {
        anchored.set(id, cues.map(({picture, offset, replace}) => ({
          id: picture.moduleId + ":" + offset, offset, replace,
          chip: <MotionPictureChip picture={picture} onEditImage={busy ? undefined : onEditImage} currentEdition={Boolean(pictureChapter)} chapterId={pictureChapter?.(shotTextOrigin?.trialId, picture.moduleId, picture.shotId, picture.description)} onOpen={!busy && onProduce ? () => {
            const sourceKey = shotCueSourceKey(rows, rows.findIndex(row => row.id === picture.moduleId), "image");
            if (sourceKey) onProduce({moduleId: picture.moduleId, sourceKey, output: "image", originTrialId: shotTextOrigin?.trialId});
          } : undefined}/>
        })));
      }
      const inlineIds = new Set<string>();
      if (version.kind === "storyboard") for (const [shot,images] of slots) {
        images.forEach(({index,url},i)=>{
          const image = rows[index], anchor = image.pictureTextAnchor;
          if (!anchor || !rows.some(r=>r.id===anchor.moduleId) || (parents.has(anchor.moduleId) && parents.get(anchor.moduleId)!==shot)) return;
          const frames = anchored.get(anchor.moduleId) ?? [];
          frames.push({id:image.id,offset:anchor.offset,chip:<BookFrameChip blockId={image.id} url={url} index={i} atFrame={image.pictureAtFrame}
            onEdit={!busy && onEditImage ? () => onEditImage({ blockId: image.id, url }) : undefined}/>});
          anchored.set(anchor.moduleId,frames); inlineIds.add(image.id);
        });
      }
      const placed = new Map([...liveShots].map(([id,shot])=>[id,shot && pictureVersions?.(id,shot.chapterId,inlineIds)]));
      const prose = (id:string|undefined, text:string, offset=0) => id && anchored.has(id)
        ? inlineFrameText(text,offset,anchored.get(id)!) : text;
      const numbers = bookBlockNumbers(writingStyle ?? [], shotTextOrigin ? (shotTextOrigin.shotNo ?? 1) - 1 : preceding);
      if (!shotTextOrigin) preceding += writingStyle?.filter(r => r.format === "shot").length ?? 0;
      return <section key={i} className="space-y-2">
        <h3 className="text-lg font-medium">{chapter.title}</h3>
        {texts.map((text,index) => {
          const row = writingStyle?.[index], key = row?.id ?? index;
          if (row && planned?.hidden.has(row.id)) return null;
          if (row?.format === "shot") return <div key={key}><h4 className="pt-4 font-semibold">
            {ui("第 {0} 镜", [String(numbers.get(row.id)?.shotNumber).padStart(2,"0")])} · {prose(row.id,text)}</h4>{placed.get(row.id)}</div>;
          const owner = row && parents.get(row.id);
          const still = readBookImage(text);
          if (version.kind==="storyboard" && owner && row && still && !still.videoUrl) {
            const live = liveShots.get(owner);
            const placement = live?.placements.find(p=>p.blockId===row.id);
            if (placed.get(owner) || inlineIds.has(row.id) || (live && !placement)) return null;
            return <BookFrameChip key={key} blockId={row.id} url={placement?.url ?? still.url}
              index={slots.get(owner)?.findIndex(i=>i.index===index) ?? 0} atFrame={row.pictureAtFrame}
              onEdit={!busy && onEditImage ? () => onEditImage({ blockId: row.id, url: placement?.url ?? still.url }) : undefined}/>;
          }
          if (still && !still.videoUrl && !busy && onEditImage) return <button key={key} type="button" data-book-edit-image
            aria-label={ui("在对话中编辑图片")} className="block h-48 max-w-md rounded focus-visible:outline"
            onClick={() => onEditImage({ blockId: row?.id, url: still.url })}><BookInlineImage text={text}/></button>;
          if (still) return <div key={key} className="h-48 max-w-md"><BookInlineImage text={text}/></div>;
          const audio = readBookAudio(text);
          if (audio) return <MediaPlayer key={key} kind="audio" controls preload="none" aria-label={audio.title} src={audio.url}/>;
          const field = readShotField(text);
          const cue = onProduce && version.kind === "storyboard" && row?.format === "text" &&
            row.parentId && rows.some(parent => parent.id === row.parentId && parent.format === "shot") && shotActionHeading(text);
          if (cue && (row?.videoRole !== "dialogue" || cue.output === "narration")) {
            const label = cue.label.split(/[｜|（(]/u)[0];
            const source = pictureChapter && cue.output === "image" ? resolveShotAction(rows,index) : undefined;
            const description = source && pictureCastDescription(source.parts,source.prompt).description;
            const castChapter = description && pictureChapter?.(shotTextOrigin?.trialId,row.id,row.parentId,description);
            return <div key={key} className="whitespace-pre-wrap leading-relaxed">
              <ShotCueButton label={label} detail={cue.detail} output={cue.output} disabled={busy} onClick={() => {
                const sourceKey = shotCueSourceKey(rows, index, cue.output, liveShots.get(row.parentId!)?.placements);
                if (sourceKey) onProduce({moduleId: row.id, output: cue.output, sourceKey, originTrialId: shotTextOrigin?.trialId});
              }}/>
              {cue.output === "video" && <BookConfirmedShotVideo video={liveShots.get(row.parentId!)?.confirmedVideo}/>}
              {castChapter && description && <PictureCharacterChips chapterId={castChapter} moduleId={row.id} description={description}/>}
              {cue.inline && <p>{prose(row.id,cue.inline,text.lastIndexOf(cue.inline))}</p>}
            </div>;
          }
          const separator = text.search(/[：:]/u);
          return <p key={key} className="whitespace-pre-wrap leading-relaxed">{field && row?.videoRole !== "dialogue"
            ? <><span className="block text-xs font-medium text-muted-foreground">{separator < 0 ? text : text.slice(0,separator)}</span>{separator >= 0 && prose(row?.id,text.slice(separator+1),separator+1)}</>
            : prose(row?.id,text)}</p>;
        })}
      </section>;
    })}
  </article>;
}
