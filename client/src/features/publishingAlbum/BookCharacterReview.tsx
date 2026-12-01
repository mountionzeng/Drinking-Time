import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { UserRound } from "lucide-react";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { castBasis, characterReviewBasis, characterSuggestions, pictureCastKey, type BookCharacter, type BookPortrait, type PictureCastTarget } from "@shared/bookCharacters";
import type { ManuscriptVersion } from "@shared/bookWorkflow";
import { writingModuleTexts } from "@shared/bookWritingStyle";
import { resolveShotAction, shotActionHeading } from "@shared/bookShotActions";
import { bookActionReceipt } from "./bookProductionChat";
import { BookCharacterPortrait } from "./BookCharacterPortrait";
import { BookOutfitField } from "./BookOutfitField";
import { bookImageSources, mightContainBookImages, type BookImageSource } from "./bookImageImport";

type Workflow = RouterOutputs["bookWorkflow"]["get"];
type Review = { scope: string; expected: string; selectionConfirmed?: boolean; picture?: PictureCastTarget; versionId?: string; people: BookCharacter[]; selected: string[] };
type CastContext = {
  workflow: Workflow; chapterId?: number; version?: ManuscriptVersion; scope: string; candidates: BookCharacter[];
  portraits?: BookPortrait[]; open(picture?: PictureCastTarget, focusName?: string): void;
};
const BookCast = createContext<CastContext | null>(null);
const smallButton = "rounded-md border px-2 py-1 text-xs hover:border-current focus-visible:outline";
const emptyRoster: BookCharacter[] = [];

function reviewedNames(workflow: Workflow, version?: ManuscriptVersion) {
  const review = version && workflow.state.characterReviewedVersions?.[version.kind];
  return review && review.versionId === version?.id ? review.names : undefined;
}

function versionSuggestions(version: ManuscriptVersion, roster: BookCharacter[]) {
  const found = new Map<string, BookCharacter>();
  for (const { blocks } of version.chapters) {
    const texts = writingModuleTexts(blocks.body, blocks.writingStyle);
    const rows = (blocks.writingStyle ?? []).map((row, i) => ({ ...row, text: texts[i] }));
    const pictures = version.kind === "storyboard" ? rows.flatMap((row, i) => {
      if (shotActionHeading(row.text)?.output !== "image") return [];
      const cue = resolveShotAction(rows, i);
      return cue?.output === "image" ? [cue.prompt] : [];
    }) : [];
    for (const text of pictures.length ? pictures : [blocks.body]) {
      for (const person of characterSuggestions(text, roster)) found.set(person.name, person);
    }
  }
  return [...found.values()];
}

export function BookCharacterReview({ storyId, accountId, chapterId, workflow, version, portraits, children }: {
  storyId: number; accountId?: number | null; chapterId?: number; workflow?: Workflow; version?: ManuscriptVersion; portraits?: BookPortrait[]; children: ReactNode;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const scope = JSON.stringify([accountId, storyId, version?.id]);
  const roster = workflow?.characters ?? emptyRoster;
  const fromText = useMemo(() => workflow && version ? versionSuggestions(version, roster) : emptyRoster, [Boolean(workflow), version, roster]);
  const candidates = useMemo(() => [...new Map([...fromText,...roster].map(p => [p.name,p])).values()], [fromText, roster]);
  function open(picture?: PictureCastTarget, focusName?: string) {
    if (!workflow || (!version && !picture)) return;
    const saved = picture && workflow.state.pictureCast?.[pictureCastKey(picture.chapterId, picture.moduleId)];
    const suggestions = picture ? characterSuggestions(picture.description, candidates) : fromText;
    const reviewed = reviewedNames(workflow, version);
    const suggested = suggestions.map(p => p.name);
    const selected = picture ? (saved?.basis === castBasis(picture.description) ? saved.names : suggested.filter(name => !reviewed || reviewed.includes(name))) : reviewed ?? suggested;
    const people = [...new Map([...suggestions, ...candidates].map(p => [p.name, p])).values()];
    if (focusName) people.sort((a,b) => Number(b.name === focusName) - Number(a.name === focusName));
    const priorSelection = !picture && version ? workflow.state.characterReviewedVersions?.[version.kind] : saved;
    const selectionConfirmed = picture ? saved?.basis === castBasis(picture.description) : Boolean(reviewed);
    setReview({scope, picture, versionId: version?.id, people, selected, selectionConfirmed, expected: characterReviewBasis(roster, priorSelection)});
  }
  return <BookCast.Provider value={workflow ? {workflow, chapterId, version, scope, open, candidates, portraits} : null}>
    {children}
    {workflow && review?.scope === scope && <CharacterDialog storyId={storyId} storyboard={version?.kind === "storyboard"} review={review}
      onSaved={next => setReview(current => current === review ? next : current)}
      close={() => setReview(current => current === review ? null : current)}/>}
  </BookCast.Provider>;
}

export function BookCharacterInvite() {
  const ctx = useContext(BookCast);
  const ui = useUiText();
  const [skipped, setSkipped] = useState("");
  if (!ctx?.version) return null;
  const key = "book-character-invite:" + ctx.scope;
  let deferred = skipped === key;
  try { deferred ||= localStorage.getItem(key) === "later"; } catch { /* storage is optional */ }
  const done = reviewedNames(ctx.workflow, ctx.version);
  const portraits = ctx.portraits?.filter(p => !done || done.includes(p.name)) ?? [];
  const reviewButton = <button type="button" className={smallButton+" inline-flex flex-wrap items-center gap-2"}
    onClick={()=>ctx.open()} aria-haspopup="dialog">
    {portraits.map(p => <span key={p.imageId+":"+p.name} className="inline-flex items-center gap-1" title={ui("已采用造型 #{0}",[p.imageId])}>
      <img src={p.imageUrl} alt="" draggable={false} loading="lazy" className="size-6 rounded-full object-cover"/>{p.name}
    </span>)}{ui("核对人物")}
  </button>;
  if (deferred || done) return reviewButton;
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span>{ui("这版文字已确认，要核对出场人物吗？")}</span>
    {reviewButton}
    <button type="button" className="px-1 text-xs text-muted-foreground underline" onClick={() => {
      setSkipped(key);
      try { localStorage.setItem(key, "later"); } catch { /* retain the choice for this visit */ }
    }}>{ui("稍后")}</button>
  </div>;
}

export function PictureCharacterChips({ chapterId, moduleId, description }: {chapterId?: number; moduleId: string; description: string}) {
  const ctx = useContext(BookCast);
  const ui = useUiText();
  const chapter = chapterId ?? ctx?.chapterId;
  if (!ctx || !chapter) return null;
  const saved = ctx.workflow.state.pictureCast?.[pictureCastKey(chapter, moduleId)];
  const verified = saved?.basis === castBasis(description);
  const roster = ctx.workflow.characters ?? [];
  const reviewed = reviewedNames(ctx.workflow, ctx.version);
  const people = verified ? saved.names : characterSuggestions(description, ctx.candidates).map(p => p.name).filter(name => !reviewed || reviewed.includes(name));
  return <>{(people.length ? people : [""]).map(name => {
    const label = name || ui(verified ? "无出场人物" : "人物");
    const person = roster.find(p => p.name === name);
    const portrait = ctx.portraits?.find(p => p.name === name);
    const hint = [ui(verified ? "已确认本图人物" : person?.confirmedAt ? "已确认身份，核对本图出场" : "核对本图人物"), name, person?.role, person?.oneLiner,
      portrait && ui("已采用造型 #{0}", [portrait.imageId])].filter(Boolean).join(" · ");
    return <button type="button" key={name} title={hint} aria-label={hint} aria-haspopup="dialog"
      data-book-character={moduleId} className={"mr-1 inline-flex max-w-[12em] items-center gap-1 rounded-full border px-1.5 py-0.5 align-middle text-xs hover:border-current " +
        (verified ? "bg-muted" : "border-dashed text-muted-foreground")}
      onKeyDown={e => { if (e.key === "Delete" || e.key === "Backspace") {e.preventDefault(); e.stopPropagation();} }}
      onClick={e => { e.stopPropagation(); ctx.open({chapterId: chapter, moduleId, description}, name); }}>
      {portrait ? <img src={portrait.imageUrl} alt="" draggable={false} loading="lazy"
        className="size-7 shrink-0 rounded-full object-cover" /> : <UserRound aria-hidden="true" size={12}/>}
      <span className="truncate">{label}</span>
    </button>;
  })}</>;
}

function CharacterDialog({ storyId, storyboard, review, onSaved, close }: {
  storyId: number; storyboard: boolean; review: Review; onSaved(next: Review): void; close(): void;
}) {
  const ui = useUiText();
  const utils = trpc.useUtils();
  const save = trpc.bookWorkflow.confirmCharacters.useMutation();
  const [rows, setRows] = useState<(BookCharacter & {selected:boolean; importing?:boolean; drop?:BookImageSource})[]>(() => review.people.map(p => ({...p, selected: review.selected.includes(p.name)})));
  const [editing, setEditing] = useState<number | null>(() => review.selected.length === 1
    ? review.people.findIndex(p => p.name === review.selected[0]) : null);
  const [error, setError] = useState("");
  const update = (index: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(previous => previous.map((row, i) => i === index ? {...row, ...patch} : row));
  const people = rows.flatMap(({selected, name, role, oneLiner, outfitReference}, i) => {
    const original = review.people[i]?.name;
    const alias = original && original !== name.trim() ? original : "";
    const ref = outfitReference && {...outfitReference,offset:Math.max(0,Math.min(oneLiner.trim().length,outfitReference.offset-(oneLiner.length-oneLiner.trimStart().length)))};
    return selected ? [{name: name.trim(), role: role.trim() || alias, oneLiner: oneLiner.trim(),outfitReference:ref}] : [];
  });
  const needsSave = !review.selectionConfirmed || people.length !== review.selected.length || people.some(person => {
    const saved = review.people.find(p => p.name === person.name && p.confirmedAt);
    return !review.selected.includes(person.name) || !saved || saved.role !== person.role || saved.oneLiner !== person.oneLiner ||
      saved.outfitReference?.imageId !== person.outfitReference?.imageId || saved.outfitReference?.offset !== person.outfitReference?.offset;
  });
  const castInputs = JSON.stringify(people.map(p => [p.name, p.role, p.oneLiner, p.outfitReference?.imageId, p.outfitReference?.offset]));
  const importing = rows.some(row => row.selected && row.importing);
  async function confirm(keepOpen: boolean) {
    if (save.isPending || importing) return false;
    if (!needsSave) {
      if (!keepOpen) close();
      return true;
    }
    setError("");
    if (people.some(p => !p.name) || new Set(people.map(p => p.name)).size !== people.length) {
      setError(ui("请为勾选的人物填写不同的称呼。")); return false;
    }
    if (people.some(p=>p.oneLiner.length>1000)) { setError(ui("外观特征最多 1000 字。")); return false; }
    const report = bookActionReceipt(storyId);
    try {
      const updated = await save.mutateAsync({storyId, expected: review.expected, versionId: review.versionId, picture: review.picture, people});
      const names = people.map(p => p.name).join("、");
      const subject = review.picture ? "这张画面" : "这版稿件";
      const receipt = names ? `${subject}的出场人物已确认为${names}。` : `已确认${subject}没有出场人物。`;
      void report(receipt + (!storyboard && !review.picture ? "接下来可以核对正文里的出场描写。" : ""),
        storyboard || review.picture ? () => utils.client.bookWorkflow.nextStep.query({storyId}) : undefined, "cast:" + updated.revision);
      utils.bookWorkflow.get.setData({storyId}, previous => previous && previous.state.revision <= updated.revision ? {
        ...previous, characters: updated.characters, state: {...previous.state, revision: updated.revision,
          pictureCast: updated.pictureCast, characterReviewedVersions: updated.characterReviewedVersions},
      } : previous);
      void utils.storyAgent.bookModuleVisualBasis.invalidate({storyId});
      if (keepOpen) {
        const priorSelection = review.picture ? updated.pictureCast?.[pictureCastKey(review.picture.chapterId, review.picture.moduleId)]
          : updated.characterReviewedVersions?.[storyboard ? "storyboard" : "text"];
        const savedRows = rows.map((row,i) => (row.selected && updated.characters.find(person => person.name === row.name.trim()))
          || review.people[i] || {name:"", role:"", oneLiner:""});
        setRows(current => current.map((row,i) => row === rows[i] && row.selected ? {...savedRows[i], selected:true} : row));
        onSaved({...review, expected:characterReviewBasis(updated.characters, priorSelection), people:savedRows,
          selected:people.map(p => p.name), selectionConfirmed:true});
      } else close();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("人物保存失败，请重试。"));
      return false;
    } finally { void utils.bookWorkflow.get.invalidate({storyId}); }
  }
  return <Dialog open onOpenChange={open => {if (!open) close();}}>
    <DialogContent className="max-h-[85dvh] overflow-y-auto"
      onDragOver={event => {
        if (!mightContainBookImages(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDrop={event => {
        if (!mightContainBookImages(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        const sources = bookImageSources(event.dataTransfer);
        if (sources.length !== 1) { setError(ui("请拖入一张图片作为装束参考。")); return; }
        if (!rows.length) {
          setError("");
          setRows([{name:"", role:"", oneLiner:"", selected:true, importing:true, drop:sources[0]}]);
          setEditing(0);
          return;
        }
        const hit = event.target instanceof Element ? event.target.closest("[data-cast-row]")?.getAttribute("data-cast-row") : null;
        let index = -1;
        if (hit != null) index = Number(hit);
        else if (editing != null && rows[editing]?.selected) index = editing;
        else if (rows.length === 1) index = 0;
        else if (rows.filter(row => row.selected).length === 1) index = rows.findIndex(row => row.selected);
        if (index < 0) { setError(ui("请把装束图拖到要使用它的人物上。")); return; }
        setError("");
        setEditing(index);
        update(index, {selected:true, importing:true, drop:sources[0]});
      }}>
      <DialogTitle>{ui(review.picture ? "核对本图人物" : "核对稿件人物")}</DialogTitle>
      <DialogDescription>{ui(review.picture ? "勾选这张图里出场的人物。身份与外观会供同一故事的后续画面使用。" : "勾选要记入这个故事的人物，可补充他们的身份与外观。")}</DialogDescription>
      {review.picture && <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-sm">{review.picture.description}</p>}
      <form className="space-y-3" onSubmit={e => {e.preventDefault(); void confirm(false);}}>
        {rows.map((row,i) => <fieldset key={i} data-cast-row={i} disabled={save.isPending} className="space-y-2 rounded-md border p-2">
          <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.selected} onChange={e => update(i,{selected:e.target.checked})}/>
            {row.name || ui("新人物")}</label>
            {row.selected && <button type="button" className="px-1 text-xs text-muted-foreground underline" aria-expanded={editing === i}
              aria-label={ui("编辑人物") + " · " + row.name} onClick={() => setEditing(editing === i ? null : i)}>{ui(editing === i ? "收起" : "编辑")}</button>}</div>
          {row.selected && (editing === i || row.importing) && <div className={editing === i ? "grid gap-2" : "hidden"}>
            <label className="text-xs">{ui("称呼")}<input className="mt-1 block w-full rounded border p-1.5 text-sm" value={row.name} maxLength={100}
              readOnly={Boolean(review.people[i]?.confirmedAt)} onChange={e => update(i,{name:e.target.value})}/></label>
            <label className="text-xs">{ui("身份或文中称呼")}<input className="mt-1 block w-full rounded border p-1.5 text-sm" value={row.role} maxLength={300} onChange={e => update(i,{role:e.target.value})}/></label>
            <BookOutfitField storyId={storyId} person={row} importing={row.importing} drop={row.drop}
              onImporting={importing => update(i,importing ? {importing} : {importing,drop:undefined})} onChange={appearance=>update(i,appearance)}/>
          </div>}
          {row.selected && <BookCharacterPortrait key={row.name.trim()} storyId={storyId} name={row.name.trim()}
            confirmed={Boolean(review.people[i]?.confirmedAt)} needsSave={needsSave} castInputs={castInputs}
            importing={importing} saveSelection={() => confirm(true)} />}
        </fieldset>)}
        <button type="button" className={smallButton} onClick={() => {setEditing(rows.length);setRows([...rows,{name:"",role:"",oneLiner:"",selected:true}]);}}>{ui("添加人物")}</button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={smallButton} onClick={close}>{ui("关闭")}</button>
          <button type="submit" disabled={save.isPending || importing} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
            {ui(save.isPending ? "保存中…" : !needsSave ? "完成" : review.picture && !rows.some(r=>r.selected) ? "确认本图无人" : "确认人物")}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
