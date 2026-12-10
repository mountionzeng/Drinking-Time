import { z } from "zod";
import { selectionContentFingerprint } from "./selectionContext";
import { pictureSourcePages } from "./pictureSourcePages";
import { stillVisualDescription } from "./stillVisualDescription";
import { writtenActorSubjects } from "./textSceneIntent";
import type { StoryMaterialState } from "./storyMaterial";
import { selectedCharacterPortrait } from "./visualAssets";
import { inlineChatParts, inlineImageToken } from "./inlineChatImages";
import { resolveShotAction, shotActionHeading } from "./bookShotActions";

export type BookPortrait = {name: string; imageId: number; imageUrl: string; source?: "identity" | "version"; version?: number};

/** Both the manuscript and the render quote use the adopted look, then the person's bound face photo. */
export function bookCastPortraits(material: StoryMaterialState, storyId: number, userId: number, roster: readonly BookCharacter[], includeVersions = false): BookPortrait[] {
  const assets = material.visualAssets?.assets ?? [];
  const images = new Map([...(material.warehouseImages ?? []), ...(material.visualAssets?.images ?? [])]
    .filter(i => i.storyId === storyId && i.userId === userId && i.imageUrl && i.status !== "rejected" && i.availability !== "missing")
    .map(i => [i.id, i]));
  const portraits = new Map<string, BookPortrait>();
  for (const asset of assets) {
    const id = selectedCharacterPortrait(asset);
    const image = id && images.get(id);
    if (image && !portraits.has(asset.name)) portraits.set(asset.name, {name:asset.name, imageId:image.id, imageUrl:image.imageUrl});
  }
  for (const person of roster) {
    const alias = person.aliases?.map(name => portraits.get(name)).find(Boolean);
    const face = person.identityImageId && images.get(person.identityImageId);
    if (alias && !portraits.has(person.name)) portraits.set(person.name, {...alias,name:person.name});
    if (face && !portraits.has(person.name)) portraits.set(person.name, {name:person.name, imageId:face.id, imageUrl:face.imageUrl, source:"identity"});
  }
  const preferred = [...portraits.values()];
  if (!includeVersions) return preferred;
  return [...preferred, ...roster.flatMap(person => {
    const variants: BookPortrait[] = [];
    const seen = new Set([portraits.get(person.name)?.imageId]);
    function add(id: number, source: "identity" | "version", version?: number) {
      const image = images.get(id);
      if (!image || seen.has(id)) return;
      seen.add(id);
      variants.push({ name: person.name, imageId: id, imageUrl: image.imageUrl, source, version });
    }
    if (person.identityImageId) add(person.identityImageId, "identity");
    for (const asset of assets) {
      if (asset.kind !== "character" || (asset.name !== person.name && !person.aliases?.includes(asset.name))) continue;
      for (const version of [...asset.versions].sort((a, b) => b.version - a.version)) {
        for (const ref of version.references) {
          if (ref.role === "character-identity") add(ref.imageId, "version", version.version);
        }
      }
    }
    return variants;
  })];
}

const outfitReference = z.object({imageId:z.number().int().positive(), offset:z.number().int().min(0).max(1000)});
export const bookCharacterInput = z.object({
  name: z.string().trim().min(1).max(100), role: z.string().trim().max(300), oneLiner: z.string().trim().max(1000),
  outfitReference: outfitReference.nullable().optional(),
  identityImageId: z.number().int().positive().nullable().optional(),
});
export type BookCharacter = z.infer<typeof bookCharacterInput> & { confirmedAt?: number; aliases?: string[] };
const characterName = z.string().trim().min(1).max(100);
export const bookCharacterEdit = z.discriminatedUnion("kind", [
  z.object({kind:z.literal("merge"),from:characterName,to:characterName}),
  z.object({kind:z.literal("rename"),from:characterName,to:characterName}),
  z.object({kind:z.literal("remove"),from:characterName}),
]);
export type BookCharacterEdit = z.infer<typeof bookCharacterEdit>;

export function parseBookCharacterMerge(text: string): BookCharacterEdit | undefined {
  const request = text.trim().replace(/[「」“”"『』]/gu,"").replace(/[。！!]+$/u,"");
  const name = "[\\p{L}\\p{N}·]{1,32}";
  const preamble = "(?:请(?:帮我)?|帮我|我想)?";
  const directed = request.match(new RegExp(`^${preamble}(?:把|将)\\s*(${name})\\s*(?:合并到|并入|并到)\\s*(${name})(?:的档案)?$`,"u"));
  if (directed) return {kind:"merge",from:directed[1],to:directed[2]};
  const pair = request.match(new RegExp(`^${preamble}(?:把|将)?\\s*(${name}?)\\s*(?:和|与|跟|、)\\s*(${name}?)\\s*(?:是同一个人|改成同一个人|合并(?:为|成)同一个人|合并)(?:[，, ]*保留\\s*(${name}))?$`,"u"));
  if (!pair || pair[3] && ![pair[1],pair[2]].includes(pair[3])) return;
  return pair[3] === pair[1] ? {kind:"merge",from:pair[2],to:pair[1]} : {kind:"merge",from:pair[1],to:pair[2]};
}
export function bookAppearanceDraft(person: Pick<BookCharacter,"oneLiner"|"outfitReference">) {
  const ref = person.outfitReference;
  return ref ? person.oneLiner.slice(0,ref.offset) + inlineImageToken(ref.imageId) + person.oneLiner.slice(ref.offset) : person.oneLiner;
}
export function readBookAppearanceDraft(draft:string) {
  let oneLiner = "";
  let reference: BookCharacter["outfitReference"] = null;
  for (const part of inlineChatParts(draft)) {
    if (!part.imageId) oneLiner += part.text;
    else if (!reference) reference = {imageId:part.imageId,offset:oneLiner.length};
    else throw new Error("请先移除已有装束参考，再选择另一张图。");
  }
  return {oneLiner, outfitReference:reference};
}
export type PictureCast = { basis: string; names?: string[]; excludedNames?: string[] };
export type PictureCastTarget = { chapterId: number; moduleId: string; description: string };

export function storyCharactersForBook(raw: unknown): BookCharacter[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(row => row && !row.bookArchived && typeof row.name === "string" && row.name.trim() ? [{
    name: row.name.trim(), role: typeof row.role === "string" ? row.role : "",
    oneLiner: String(row.description || row.oneLiner || ""),
    ...(outfitReference.safeParse(row.outfitReference).success ? {outfitReference:outfitReference.parse(row.outfitReference)} : {}),
    ...(Number.isSafeInteger(row.identityImageId) && row.identityImageId > 0 ? {identityImageId:row.identityImageId as number} : {}),
    ...(Number.isFinite(row.confirmedAt) && row.confirmedAt > 0 ? {confirmedAt: row.confirmedAt as number} : {}),
    ...(Array.isArray(row.aliases) ? {aliases:[...new Set<string>(row.aliases.filter((alias:unknown)=>typeof alias==="string" && alias!==row.name && Boolean(alias.trim())))]} : {}),
  }] : []);
}
export const pictureCastKey = (chapterId: number, moduleId: string) => JSON.stringify([chapterId,moduleId]);
export const castBasis = selectionContentFingerprint;
export function pictureCastNames(description:string, saved:PictureCast | undefined, suggested:readonly string[]) {
  if (saved?.basis === castBasis(description) && saved.names) return saved.names;
  return suggested.filter(name => !saved?.excludedNames?.includes(name));
}
export const characterReviewBasis = (roster: readonly BookCharacter[], selection?: PictureCast | {versionId: string; names: string[]}) =>
  castBasis(JSON.stringify([roster, selection ?? null]));
export function pictureCastDescription(parts: {content: string}[], prompt: string) {
  const {text, pages} = pictureSourcePages(parts.map(p => p.content).join("\n"));
  return {description:text.trim() || prompt, pages};
}
/** Suggestions quote the manuscript. Only a user confirmation can add a person to the story. */
export function characterSuggestions(text: string, roster: readonly BookCharacter[], matchRoles = true, removed: readonly string[] = []): BookCharacter[] {
  const visual = stillVisualDescription(text).replace(/「[^」]*」|“[^”]*”|"[^"]*"|『[^』]*』/gu, "");
  const clauses = visual.split(/[。！？；，,;\n]/u)
    .map(clause => clause.replace(/(?:从|由|以)(?:[^。！？；，,;\n]{1,35}?)(?:的视角|的视线|的眼睛)/gu, "")
      .replace(/^(?:人物|角色|接应者)(?:入画|出镜|出现)时/u, ""))
    .filter(clause => !/画外|镜头外|未出场|没有出现|不入画|不出场|旁白|想起|提到/u.test(clause));
  const present = (term: string) => {
    if (!term) return false;
    if (/^[a-z][a-z '-]*$/i.test(term)) {
      const words = new RegExp("\\b" + term + "\\b", "i");
      return clauses.some(clause => words.test(clause));
    }
    return clauses.some(clause => clause.includes(term));
  };
  const matches = roster.filter(c => present(c.name) || c.aliases?.some(present) || (matchRoles && present(c.role) && roster.filter(r=>r.role===c.role).length===1));
  const names = writtenActorSubjects(clauses.join("。"));
  return [...matches, ...names.filter(name => !removed.includes(name) && !matches.some(c => c.name === name || c.role === name || name.includes(c.name) || c.aliases?.includes(name)))
    .map(name => ({name, role:"", oneLiner:""}))];
}

export type PictureCastReading = {
  description:string; people:BookCharacter[]; narrative:string; background:string[]; evidence:Map<string,string>;
};

/** Dialogue can disambiguate who a visible role refers to. A speaker's name alone never puts them on camera. */
export function readChapterCast(rows:Parameters<typeof resolveShotAction>[0], roster:readonly BookCharacter[],
  selections?: (moduleId:string)=>PictureCast | undefined, draft?: {moduleId:string; description:string}, removed: readonly string[] = []) {
  const narration = new Map<string,string[]>();
  const frames = [];
  const known = new Map(roster.map(p=>[p.name,p]));
  const appearances = new Map<string,number>();
  for (const [i,row] of rows.entries()) {
    const output = shotActionHeading(row.text)?.output;
    if (!row.parentId || (output !== "image" && output !== "narration")) continue;
    const cue = resolveShotAction(rows,i);
    if (!cue) continue;
    if (output === "narration") {
      const lines = narration.get(row.parentId) ?? [];
      lines.push(cue.prompt);
      narration.set(row.parentId,lines);
      continue;
    }
    let {description} = pictureCastDescription(cue.parts,cue.prompt);
    if (draft && (row.id === draft.moduleId || cue.parts.some(part => part.id === draft.moduleId)) &&
        description.replace(/\s+/gu," ") !== draft.description.trim().replace(/\s+/gu," ")) {
      description = draft.description.trim();
    }
    for (const p of characterSuggestions(description,roster,false,removed)) {
      if (!known.has(p.name)) known.set(p.name,p);
      appearances.set(p.name,(appearances.get(p.name) ?? 0)+1);
    }
    frames.push({id:row.id,shot:row.parentId,description});
  }
  const cast = [...known.values()];
  const aliases = new Set(roster.flatMap(person=>person.aliases ?? []));
  const titlesInRoster = [...new Set(roster.map(person=>person.role).filter(role=>role && !known.has(role) && !aliases.has(role) && !removed.includes(role)))];
  const surfaceNames = [...cast, ...titlesInRoster.map(name=>({name,role:"",oneLiner:""}))];
  const titles = new Map(rows.filter(r=>r.format==="shot").map(r=>[r.id,r.text]));
  const readings = new Map<string,PictureCastReading>();
  const previous = new Map<string,BookCharacter[]>();
  const storyContext = [...titles.values(), ...[...narration.values()].flat()].join("。");
  for (const frame of frames) {
    const narrative = (narration.get(frame.shot) ?? []).join(" ");
    const scene = [titles.get(frame.shot),narrative].filter(Boolean).join("。");
    const visible = stillVisualDescription(frame.description);
    const clauses = visible.split(/[，。；！？,;\n]/u).map(s=>s.trim()).filter(Boolean);
    const background = clauses.filter(clause=>/(?:屋里|室内|门外|在场|周围|附近|等候|接应|领头|后面|前面)的(?:人|众人)/u.test(clause));
    const people = new Map<string,BookCharacter>();
    const evidence = new Map<string,string>();
    for (const candidate of characterSuggestions(visible,surfaceNames,false,removed)) {
      const name = candidate.name;
      const localized = clauses.find(clause=>clause.includes("的"+name) && /近|远|门|窗|角|旁|后面|前面/u.test(clause));
      if (localized && background.length && !roster.some(p=>p.name===name) && appearances.get(name)===1 && !narrative.includes(name)) {
        if (!background.includes(localized)) background.push(localized);
        continue;
      }
      const possible = cast.filter(p => p.name !== name && !["不是","并非","并不是"].some(negation =>
        scene.includes(name+negation+p.name) || scene.includes(p.name+negation+name)));
      const linked = (context:string) => possible.filter(p=>context.includes(name+p.name) || context.includes(p.name+"担任"+name) ||
        (roster.some(knownPerson=>knownPerson.name===p.name) && (context.includes(name+"是"+p.name) || context.includes(p.name+"是"+name))));
      const local = linked(scene);
      const identities = local.length ? local : [...new Set([...linked(storyContext),...possible.filter(p=>p.role===name)])];
      const person = identities.length===1 && !roster.some(p=>p.name===name) ? identities[0] : candidate;
      people.set(person.name,person);
      const action = clauses.find(clause=>clause.includes(name) || person.aliases?.some(alias=>clause.includes(alias))) ?? "";
      const role = narrative.split(/[。！？\n]/u).find(sentence=>sentence.includes(person.name));
      evidence.set(person.name,[action,role].filter(Boolean).join("。"));
    }
    const last = previous.get(frame.shot);
    if (last?.length===1 && !people.has(last[0].name) && /^(?:他|她)(?:仍|又|转|抬|低|走|回|侧|看|伸|站|坐|停|把|轻)/u.test(visible.trim()) &&
        !/画外|旁白|并未|不入画|未出场|另一[人位]|别人/u.test(visible)) {
      people.set(last[0].name,last[0]);
      evidence.set(last[0].name,"承接本镜上一张的"+last[0].name+"。"+visible);
    }
    const onScreen = [...people.values()];
    readings.set(frame.id,{description:frame.description,people:onScreen,narrative,background,evidence});
    const next = pictureCastNames(frame.description,selections?.(frame.id),[...people.keys()]);
    previous.set(frame.shot,next.map(name=>known.get(name) ?? {name,role:"",oneLiner:""}));
  }
  return readings;
}
