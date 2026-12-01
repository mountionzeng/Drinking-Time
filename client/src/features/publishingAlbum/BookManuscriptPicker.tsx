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
import { BookFrameChip, MotionPictureChip } from "./BookFrameChip";
import { bookMotionPictures } from "./bookMotionPictures";
import { inlineFrameText, type InlineFrame } from "./BookFrameText";
import { trialComparisonLabel } from "./ManuscriptComparison";
import { shotActionHeading, type ShotOutput } from "@shared/bookShotActions";
import { ShotCueButton } from "./ShotCueButton";
import { shotCueSourceKey } from "./savedShotCue";

type PickerProps = {
  value: string;
  kind: ManuscriptKind;
  versions: ManuscriptVersion[];
  readings: ConversionDraft[];
  disabled: boolean;
  shotDraftNumber?: number;
  onSelect(value: string): void;
};

export function BookManuscriptPicker({ value, kind, versions, readings, disabled, shotDraftNumber, onSelect }: PickerProps) {
  const ui = useUiText();
  const order = [kind, kind === "text" ? "storyboard" : "text"] as const;
  const selected = versions.find(v => v.id === value);
  const trial = readings.find(d => d.id === value);
  const kindName = ui(kind === "text" ? "文字版" : "分镜版");
  const workingName = (k: ManuscriptKind) => k === "storyboard" && shotDraftNumber
    ? ui("第 {0} 镜工作稿", [String(shotDraftNumber).padStart(2,"0")]) : ui("当前工作稿");
  const caption = selected ? kindName + " V" + selected.number : trial ? trialComparisonLabel(trial)
    : value === "text" || value === "storyboard" ? kindName + " · " + workingName(kind) : ui("选择版本");
  return <Select value={value} disabled={disabled} onValueChange={onSelect}>
    <SelectTrigger size="sm" aria-label={ui("查看稿件版本")} className="max-w-full">
      <span className="text-muted-foreground">{ui("版本")}</span><span className="truncate">{caption}</span>
    </SelectTrigger>
    <SelectContent align="start" className="max-h-[min(65dvh,28rem)] max-w-[min(90vw,30rem)]">
      {order.map(k => {
        const name = ui(k === "storyboard" ? "分镜版" : "文字版");
        return <SelectGroup key={k}>
          <SelectLabel>{name}</SelectLabel>
          <SelectItem value={k}>{name} · {workingName(k)}</SelectItem>
          {k === "storyboard" && shotDraftNumber && <SelectItem value="storyboard:main">{name} · {ui("全片工作稿")}</SelectItem>}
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
    </SelectContent>
  </Select>;
}

export type SavedShotCue = { moduleId: string; output: ShotOutput; sourceKey: string; originTrialId?: string };

export function SavedManuscriptReader({ version, onProduce, busy, pictureVersions }: {
  pictureVersions?(moduleId:string,chapterId?:number,inlineIds?:ReadonlySet<string>):React.ReactNode;
  version: ManuscriptVersion;
  onProduce?(cue: SavedShotCue): void;
  busy?: boolean;
}) {
  const ui = useUiText();
  let preceding = 0;
  const label = ui(version.kind === "text" ? "文字版" : "分镜版") + " V" + version.number;
  return <article aria-label={label} className="space-y-6 break-words">
    <header><h2 className="text-base font-semibold">{label} · {ui("已保存")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{version.summary}</p></header>
    {version.chapters.map((chapter, i) => {
      const { body, writingStyle, shotTextOrigin } = chapter.blocks;
      const texts = writingModuleTexts(body, writingStyle);
      const rows = (writingStyle ?? []).map((row, index) => ({...row, text: texts[index]}));
      const parents = new Map<string,string>();
      const slots = new Map<string,{index:number;url:string}[]>();
      rows.forEach((row,index)=>{
        const shot = row.format==="shot" ? row.id : parents.get(row.parentId ?? "");
        if (!shot) return;
        parents.set(row.id,shot);
        const image=readBookImage(row.text);
        if (!image || image.videoUrl) return;
        const images=slots.get(shot) ?? [];
        images.push({index,url:image.url});
        slots.set(shot,images);
      });
      const anchored = new Map<string, InlineFrame[]>();
      const planned = version.kind === "storyboard" ? bookMotionPictures(rows) : undefined;
      for (const [id, cues] of planned?.hosts ?? []) {
        anchored.set(id, cues.map(({picture, offset, replace}) => ({
          id: picture.moduleId + ":" + offset, offset, replace,
          chip: <MotionPictureChip picture={picture} onOpen={!busy && onProduce ? () => {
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
          frames.push({id:image.id,offset:anchor.offset,chip:<BookFrameChip blockId={image.id} url={url} index={i} atFrame={image.pictureAtFrame}/>});
          anchored.set(anchor.moduleId,frames); inlineIds.add(image.id);
        });
      }
      const placed = new Map(rows.filter(r=>r.format==="shot").map(r=>[r.id,!shotTextOrigin && pictureVersions?.(r.id,undefined,inlineIds)]));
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
            if (placed.get(owner) || inlineIds.has(row.id)) return null;
            return <BookFrameChip key={key} blockId={row.id} url={still.url}
              index={slots.get(owner)?.findIndex(i=>i.index===index) ?? 0} atFrame={row.pictureAtFrame}/>;
          }
          if (still) return <div key={key} className="h-48 max-w-md"><BookInlineImage text={text}/></div>;
          const audio = readBookAudio(text);
          if (audio) return <MediaPlayer key={key} kind="audio" controls preload="none" aria-label={audio.title} src={audio.url}/>;
          const field = readShotField(text);
          const cue = onProduce && version.kind === "storyboard" && row?.format === "text" &&
            row.parentId && rows.some(parent => parent.id === row.parentId && parent.format === "shot") && shotActionHeading(text);
          if (cue && (row?.videoRole !== "dialogue" || cue.output === "narration")) {
            const label = cue.label.split(/[｜|（(]/u)[0];
            return <div key={key} className="whitespace-pre-wrap leading-relaxed">
              <ShotCueButton label={label} detail={cue.detail} output={cue.output} disabled={busy} onClick={() => {
                const sourceKey = shotCueSourceKey(rows, index, cue.output);
                if (sourceKey) onProduce({moduleId: row.id, output: cue.output, sourceKey, originTrialId: shotTextOrigin?.trialId});
              }}/>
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
