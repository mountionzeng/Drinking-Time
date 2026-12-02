import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { UserRound } from "lucide-react";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useUiText } from "@/features/uiLanguage/UiLanguage";
import { castBasis, characterReviewBasis, characterSuggestions, pictureCastKey, pictureCastNames, readChapterCast, type PictureCastReading, type BookCharacter, type BookCharacterEdit, type BookPortrait, type PictureCastTarget } from "@shared/bookCharacters";
import type { ManuscriptVersion } from "@shared/bookWorkflow";
import { writingModuleTexts } from "@shared/bookWritingStyle";
import { bookActionReceipt } from "./bookProductionChat";
import { BookCharacterPortrait } from "./BookCharacterPortrait";
import { BookOutfitField } from "./BookOutfitField";
import { bookImageSources, mightContainBookImages, type BookImageSource } from "./bookImageImport";

type Workflow = RouterOutputs["bookWorkflow"]["get"];
type Review = { scope: string; revision: number; expected: string; profileBasis: string; priorSelection?: Parameters<typeof characterReviewBasis>[1]; selectionConfirmed?: boolean; picture?: PictureCastTarget; reading?: PictureCastReading; versionId?: string; people: BookCharacter[]; selected: string[] };
type CastContext = {
  workflow: Workflow; chapterId?: number; version?: ManuscriptVersion; scope: string; candidates: BookCharacter[];
  portraits?: BookPortrait[]; open(picture?: PictureCastTarget, focusName?: string): void;
  reading(picture:PictureCastTarget): PictureCastReading | undefined;
  remove(picture:PictureCastTarget,name:string,index:number):void;
  undoControl(picture:PictureCastTarget):ReactNode;
  busy:boolean;
};
const BookCast = createContext<CastContext | null>(null);
const smallButton = "rounded-md border px-2 py-1 text-xs hover:border-current focus-visible:outline";
const emptyRoster: BookCharacter[] = [];

function reviewedNames(workflow: Workflow, version?: ManuscriptVersion) {
  const review = version && workflow.state.characterReviewedVersions?.[version.kind];
  return review && review.versionId === version?.id ? review.names : undefined;
}

function readCast(chapters:readonly {id?:number;blocks:ManuscriptVersion["chapters"][number]["blocks"]}[], roster:BookCharacter[], selections:Workflow["state"]["pictureCast"], removed?:string[]) {
  const found = new Map<string, BookCharacter>();
  const readings = new Map<string,PictureCastReading>();
  for (const {id,blocks} of chapters) {
    const texts = writingModuleTexts(blocks.body, blocks.writingStyle);
    const rows = (blocks.writingStyle ?? []).map((row, i) => ({ ...row, text: texts[i] }));
    const frames = readChapterCast(rows,roster,id ? moduleId=>selections?.[pictureCastKey(id,moduleId)] : undefined,undefined,removed);
    for (const [moduleId,frame] of frames) {
      if (id) readings.set(pictureCastKey(id,moduleId),frame);
      for (const person of frame.people) found.set(person.name,person);
    }
    if (!frames.size) for (const p of characterSuggestions(blocks.body,roster)) found.set(p.name,p);
  }
  return {found:[...found.values()],readings};
}

export function BookCharacterReview({ storyId, accountId, chapterId, workflow, version, chapters, portraits, children }: {
  storyId: number; accountId?: number | null; chapterId?: number; workflow?: Workflow; version?: ManuscriptVersion; chapters?: Parameters<typeof readCast>[0]; portraits?: BookPortrait[]; children: ReactNode;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const utils = trpc.useUtils();
  const ui = useUiText();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [undo,setUndo] = useState<{scope:string;picture:PictureCastTarget;name:string;index:number;expected:string}|null>(null);
  const scope = JSON.stringify([accountId, storyId, version?.id]);
  const roster = workflow?.characters ?? emptyRoster;
  const enabled = Boolean(workflow);
  const selections = workflow?.state.pictureCast;
  const removed = workflow?.state.removedCharacterNames;
  const {found:fromText,readings} = useMemo(() => readCast(enabled ? chapters ?? version?.chapters ?? [] : [],roster,selections,removed),[enabled,chapters,version,roster,selections,removed]);
  const candidates = useMemo(() => [...new Map([...fromText,...roster].map(p => [p.name,p])).values()], [fromText, roster]);
  function reading(picture:PictureCastTarget) {
    const found = readings.get(pictureCastKey(picture.chapterId,picture.moduleId));
    return found?.description === picture.description ? found : undefined;
  }
  async function changePicture(picture:PictureCastTarget,name:string,index:number,restoreExpected?:string) {
    if (!workflow || busy) return;
    const key = pictureCastKey(picture.chapterId,picture.moduleId);
    setBusy(true); setError("");
    try {
      const result = await utils.client.bookWorkflow.confirmCharacters.mutate({storyId,picture,versionId:version?.id,people:[],
        expected:restoreExpected ?? characterReviewBasis(roster,workflow.state.pictureCast?.[key]),
        pictureEdit:{name,...(restoreExpected && {restoreAt:index})}});
      utils.bookWorkflow.get.setData({storyId},current => current && current.state.revision <= result.revision
        ? {...current,state:{...current.state,revision:result.revision,pictureCast:result.pictureCast}} : current);
      setUndo(restoreExpected ? null : {scope,picture,name,index,expected:characterReviewBasis(result.characters,result.pictureCast?.[key])});
      void utils.storyAgent.bookModuleVisualBasis.invalidate({storyId});
    } catch (cause) { setError(cause instanceof Error ? cause.message : ui("人物保存失败，请重试。")); }
    finally { setBusy(false); void utils.bookWorkflow.get.invalidate({storyId}); }
  }
  function open(picture?: PictureCastTarget, focusName?: string) {
    if (!workflow || (!version && !picture)) return;
    const saved = picture && workflow.state.pictureCast?.[pictureCastKey(picture.chapterId, picture.moduleId)];
    const frame = picture && reading(picture);
    const suggestions = picture ? frame?.people ?? characterSuggestions(picture.description, candidates,true,removed) : fromText;
    const reviewed = reviewedNames(workflow, version);
    const suggested = suggestions.map(p => p.name);
    const selected = picture ? pictureCastNames(picture.description,saved,suggested.filter(name => !reviewed || reviewed.includes(name))) : reviewed ?? suggested;
    const mentioned = [...selected,...(saved?.excludedNames ?? [])].map(name=>({name,role:"",oneLiner:""}));
    const people = [...new Map([...suggestions, ...mentioned, ...candidates].map(p => [p.name, p])).values()];
    if (focusName) people.sort((a,b) => Number(b.name === focusName) - Number(a.name === focusName));
    const priorSelection = !picture && version ? workflow.state.characterReviewedVersions?.[version.kind] : saved;
    const selectionConfirmed = picture ? Boolean(saved?.names && saved.basis === castBasis(picture.description)) : Boolean(reviewed);
    setReview({scope, revision:workflow.state.revision, picture, reading:frame, versionId: version?.id, people, selected, selectionConfirmed, priorSelection,
      profileBasis:characterReviewBasis(roster), expected: characterReviewBasis(roster, priorSelection)});
  }
  function undoControl(picture:PictureCastTarget) {
    if (!undo || undo.scope!==scope || undo.picture.chapterId!==picture.chapterId || undo.picture.moduleId!==picture.moduleId ||
        undo.picture.description!==picture.description) return null;
    return <span contentEditable={false} className="mr-1 inline-flex items-center gap-1 text-xs" role="status">
      {ui("已从本图移除「{0}」",[undo.name])}
      <button type="button" className={smallButton} disabled={busy} onClick={e=>{
        e.stopPropagation();void changePicture(undo.picture,undo.name,undo.index,undo.expected);
      }}>{ui("撤销移除")}</button>
    </span>;
  }
  return <BookCast.Provider value={workflow ? {workflow, chapterId, version, scope, open, candidates, portraits, reading, remove:changePicture,undoControl,busy} : null}>
    {error && <p role="alert">{error}</p>}
    {children}
    {workflow && review?.scope === scope && <CharacterDialog storyId={storyId} storyboard={version?.kind === "storyboard"} review={review}
      onSaved={next => setReview(current => current === review ? next : current)}
      close={() => setReview(current => current === review ? null : current)}/>}
  </BookCast.Provider>;
}

const portraitLabel = (portrait: BookPortrait) => portrait.source === "identity" ? "本人面部参考图 #{0}" : "已采用造型 #{0}";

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
    {portraits.map(p => <span key={p.imageId+":"+p.name} className="inline-flex items-center gap-1" title={ui(portraitLabel(p),[p.imageId])}>
      <img src={p.imageUrl} alt={ui(portraitLabel(p),[p.imageId])} draggable={false} loading="lazy" className="size-6 rounded-full object-cover"/>{p.name}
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
  const verified = Boolean(saved?.names && saved.basis === castBasis(description));
  const roster = ctx.workflow.characters ?? [];
  const reviewed = reviewedNames(ctx.workflow, ctx.version);
  const picture = {chapterId:chapter,moduleId,description};
  const suggested = ctx.reading(picture)?.people ?? characterSuggestions(description,ctx.candidates,true,ctx.workflow.state.removedCharacterNames);
  const people = pictureCastNames(description,saved,suggested.map(p=>p.name).filter(name=>!reviewed || reviewed.includes(name)));
  return <>{(people.length ? people : [""]).map((name,index) => {
    const label = name || ui(verified ? "无出场人物" : "人物");
    const person = roster.find(p => p.name === name);
    const portrait = ctx.portraits?.find(p => p.name === name);
    const reference = portrait && ui(portraitLabel(portrait), [portrait.imageId]);
    const hint = [ui(verified ? "已确认本图人物" : person?.confirmedAt ? "已确认身份，核对本图出场" : "核对本图人物"), name, person?.role, person?.oneLiner,
      reference].filter(Boolean).join(" · ");
    return <span key={name} contentEditable={false} className={"mr-1 inline-flex max-w-[14em] items-center rounded-full border align-middle text-xs " +
      (verified ? "bg-muted" : "border-dashed text-muted-foreground")}>
      <button type="button" title={hint} aria-label={hint} aria-haspopup="dialog"
      data-book-character={moduleId} className="inline-flex min-w-0 items-center gap-1 rounded-full px-1.5 py-0.5 hover:text-foreground"
      onKeyDown={e => { if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault(); e.stopPropagation(); if (name && !e.repeat) ctx.remove(picture,name,index);
      } }}
      onClick={e => { e.stopPropagation(); ctx.open(picture, name); }}>
      {portrait ? <img src={portrait.imageUrl} alt={reference} draggable={false} loading="lazy"
        className="size-7 shrink-0 rounded-full object-cover" /> : <UserRound aria-hidden="true" size={12}/>}
      <span className="truncate">{label}</span>
    </button>
    {name && <button type="button" className="shrink-0 rounded-full px-1.5 hover:bg-muted focus-visible:outline" disabled={ctx.busy}
      title={ui("从本图移除「{0}」",[name])} aria-label={ui("从本图移除「{0}」",[name])}
      onClick={e=>{e.preventDefault();e.stopPropagation();ctx.remove(picture,name,index);}}>×</button>}
    </span>;
  })}{ctx.undoControl(picture)}</>;
}

function CharacterDialog({ storyId, storyboard, review, onSaved, close }: {
  storyId: number; storyboard: boolean; review: Review; onSaved(next: Review): void; close(): void;
}) {
  const ui = useUiText();
  const utils = trpc.useUtils();
  const save = trpc.bookWorkflow.confirmCharacters.useMutation();
  const [managing, setManaging] = useState(false);
  const [rows, setRows] = useState<(BookCharacter & {selected:boolean; importing?:boolean; drop?:BookImageSource})[]>(() => review.people.map(p => ({...p, selected: review.selected.includes(p.name)})));
  const [editing, setEditing] = useState<number | null>(() => review.selected.length === 1
    ? review.people.findIndex(p => p.name === review.selected[0]) : null);
  const [error, setError] = useState("");
  const update = (index: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(previous => previous.map((row, i) => i === index ? {...row, ...patch} : row));
  function profileInput({name,role,oneLiner,outfitReference,identityImageId}: (typeof rows)[number], i: number) {
    const original = review.people[i]?.name;
    const alias = original && original !== name.trim() ? original : "";
    const ref = outfitReference && {...outfitReference,offset:Math.max(0,Math.min(oneLiner.trim().length,outfitReference.offset-(oneLiner.length-oneLiner.trimStart().length)))};
    return {name:name.trim(),role:role.trim() || alias,oneLiner:oneLiner.trim(),outfitReference:ref,identityImageId};
  }
  const people = rows.flatMap((row,i)=>row.selected ? [profileInput(row,i)] : []);
  function profileChanged(person: (typeof people)[number]) {
    const saved = review.people.find(p => p.name === person.name && p.confirmedAt);
    return !saved || saved.role !== person.role || saved.oneLiner !== person.oneLiner ||
      saved.outfitReference?.imageId !== person.outfitReference?.imageId || saved.outfitReference?.offset !== person.outfitReference?.offset ||
      (saved.identityImageId ?? null) !== (person.identityImageId ?? null);
  }
  const needsSave = !review.selectionConfirmed || people.length !== review.selected.length ||
    people.some(person => !review.selected.includes(person.name) || profileChanged(person));
  const castInputs = JSON.stringify(people.map(p => [p.name, p.role, p.oneLiner, p.outfitReference?.imageId, p.outfitReference?.offset, p.identityImageId]));
  const importing = rows.some(row => row.selected && row.importing);
  async function manage(edit: BookCharacterEdit) {
    if (managing || save.isPending || importing) return;
    setManaging(true);
    setError("");
    try {
      const result = await utils.client.bookWorkflow.editCharacter.mutate({storyId,expected:review.revision,edit});
      await Promise.all([
        utils.bookWorkflow.get.invalidate({storyId}),
        utils.storyAgent.bookModuleVisualBasis.invalidate({storyId}),
      ]);
      void bookActionReceipt(storyId)(result.kept
        ? ui("已更新人物称呼「{0}」，原称呼「{1}」已保留为别名。",[result.kept,result.from])
        : ui("已从故事移除「{0}」。",[result.from]),undefined,"cast-edit:"+result.revision);
      close();
    } catch (cause) { setError(cause instanceof Error ? cause.message : ui("人物保存失败，请重试。")); }
    finally { setManaging(false); }
  }
  async function saveProfile(index: number) {
    const name = rows[index].name.trim();
    const person = profileInput(rows[index],index);
    if (!review.versionId || !name || importing || save.isPending) return;
    if (rows.some((row,i)=>i!==index && row.selected && row.name.trim()===name)) {
      setError(ui("请为勾选的人物填写不同的称呼。")); return;
    }
    setError("");
    try {
      const result = await save.mutateAsync({storyId, versionId:review.versionId, profileOnly:true, expected:review.profileBasis, people:[person]});
      const saved = result.characters.find(p => p.name === name)!;
      const nextPeople = [...review.people];
      nextPeople[index] = saved;
      onSaved({...review, revision:result.revision, people:nextPeople, profileBasis:characterReviewBasis(result.characters),
        expected:characterReviewBasis(result.characters,review.priorSelection)});
      void bookActionReceipt(storyId)("已保存"+name+"的人物资料。", undefined, "cast-profile:"+result.revision);
      void utils.storyAgent.bookModuleVisualBasis.invalidate({storyId});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : ui("人物保存失败，请重试。"));
    } finally { void utils.bookWorkflow.get.invalidate({storyId}); }
  }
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
        onSaved({...review, revision:updated.revision, priorSelection, profileBasis:characterReviewBasis(updated.characters), expected:characterReviewBasis(updated.characters, priorSelection), people:savedRows,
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
      {review.reading?.narrative && <p className="text-xs text-muted-foreground"><strong>{ui("本镜台词")}</strong>　{review.reading.narrative}</p>}
      {Boolean(review.reading?.background.length) && <p className="text-xs text-muted-foreground"><strong>{ui("背景人物调度")}</strong>　{review.reading?.background.join("。")}</p>}
      <form className="space-y-3" onSubmit={e => {e.preventDefault(); void confirm(false);}}>
        <button type="button" className={smallButton} disabled={managing || save.isPending}
          onClick={() => {setEditing(rows.length);setRows([...rows,{name:"",role:"",oneLiner:"",selected:true}]);}}>{ui("添加人物")}</button>
        {rows.map((row,i) => {
          const canEdit = row.selected || !review.picture && Boolean(review.people[i]?.confirmedAt);
          return <fieldset key={i} data-cast-row={i} disabled={save.isPending || managing} className="space-y-2 rounded-md border p-2">
          <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.selected} onChange={e => update(i,{selected:e.target.checked})}/>
            {row.name || ui("新人物")}</label>
            {canEdit && <button type="button" className="px-1 text-xs text-muted-foreground underline" aria-expanded={editing === i}
              aria-label={ui("编辑人物") + " · " + row.name} onClick={() => setEditing(editing === i ? null : i)}>{ui(editing === i ? "收起" : "编辑")}</button>}</div>
          {row.selected && review.reading && <p className="text-xs text-muted-foreground">{
            review.reading.evidence.get(row.name) ?? ui("手动列入本图，画面原文未明确这个称呼。")}</p>}
          {canEdit && (editing === i || row.importing) && <div className={editing === i ? "grid gap-2" : "hidden"}>
            <label className="text-xs">{ui("称呼")}<input className="mt-1 block w-full rounded border p-1.5 text-sm" value={row.name} maxLength={100}
              autoFocus={!review.people[i]} readOnly={Boolean(review.people[i]?.confirmedAt)} onChange={e => update(i,{name:e.target.value})}/></label>
            {review.people[i]?.confirmedAt && <CharacterIdentityActions key={review.people[i].name} person={review.people[i]}
              roster={review.people.filter(p=>Boolean(p.confirmedAt))} canRemove={!review.picture} apply={manage}/>}
            <label className="text-xs">{ui("身份或文中称呼")}<input className="mt-1 block w-full rounded border p-1.5 text-sm" value={row.role} maxLength={300} onChange={e => update(i,{role:e.target.value})}/></label>
            <BookOutfitField storyId={storyId} person={row} importing={row.importing} drop={row.drop}
              onImporting={importing => update(i,importing ? {importing} : {importing,drop:undefined})} onChange={appearance=>update(i,appearance)}/>
            {review.versionId && <button type="button" className={smallButton} disabled={save.isPending || importing || !row.name.trim()}
              onClick={() => void saveProfile(i)}>{ui("仅保存此人物资料")}</button>}
          </div>}
          {row.selected && <BookCharacterPortrait key={row.name.trim()} storyId={storyId} name={row.name.trim()}
            identityImageId={row.identityImageId ?? undefined} onChangeIdentity={id => update(i,{identityImageId:id ?? null})}
            confirmed={Boolean(review.people[i]?.confirmedAt)} needsSave={people.some(p=>p.name===row.name.trim() && profileChanged(p))} castInputs={castInputs}
            importing={importing} saveSelection={() => confirm(true)} />}
          </fieldset>;
        })}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className={smallButton} onClick={close}>{ui("关闭")}</button>
          <button type="submit" disabled={save.isPending || importing || managing} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
            {ui(save.isPending ? "保存中…" : !needsSave ? "完成" : review.picture && !rows.some(r=>r.selected) ? "确认本图无人" : "确认人物")}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}

function CharacterIdentityActions({person,roster,canRemove,apply}: {
  person:BookCharacter;roster:BookCharacter[];canRemove:boolean;apply(edit:BookCharacterEdit):void;
}) {
  const ui = useUiText();
  const [name,setName] = useState(person.name);
  const [destination,setDestination] = useState("");
  const [remove,setRemove] = useState(false);
  return <details className="space-y-2 text-xs">
    <summary className="cursor-pointer underline">{ui("更改称呼或合并人物")}</summary>
    <p>{ui("称呼和合并会应用到整个故事。")}</p>
    {Boolean(person.aliases?.length) && <p>{ui("别名 · {0}",[person.aliases!.join("、")])}</p>}
    <div className="flex flex-wrap items-end gap-2">
      <label>{ui("新称呼")}<input className="block rounded border bg-transparent p-1" value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
      <button type="button" className={smallButton} disabled={!name.trim() || name.trim()===person.name}
        onClick={()=>apply({kind:"rename",from:person.name,to:name.trim()})}>{ui("保存新称呼")}</button>
    </div>
    <div className="flex flex-wrap items-end gap-2">
      <label>{ui("合并后保留的人物")}<select className="block rounded border bg-transparent p-1" value={destination} onChange={e=>setDestination(e.target.value)}>
        <option value="">{ui("选择人物")}</option>{roster.filter(p=>p.name!==person.name).map(p=><option key={p.name}>{p.name}</option>)}
      </select></label>
      <button type="button" className={smallButton} disabled={!destination}
        onClick={()=>apply({kind:"merge",from:person.name,to:destination})}>{ui("合并人物")}</button>
    </div>
    {canRemove && (remove ? <div className="flex gap-2"><button type="button" className={smallButton}
      onClick={()=>apply({kind:"remove",from:person.name})}>{ui("确认从故事移除")}</button><button type="button" className={smallButton}
      onClick={()=>setRemove(false)}>{ui("取消")}</button></div> : <button type="button" className={smallButton}
      onClick={()=>setRemove(true)}>{ui("从故事移除")}</button>)}
  </details>;
}
