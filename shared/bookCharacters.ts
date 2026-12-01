import { z } from "zod";
import { selectionContentFingerprint } from "./selectionContext";
import { pictureSourcePages } from "./pictureSourcePages";
import { stillVisualDescription } from "./stillVisualDescription";
import { writtenActorSubjects } from "./textSceneIntent";
import type { StoryMaterialState } from "./storyMaterial";
import { selectedCharacterPortrait } from "./visualAssets";
import { inlineChatParts, inlineImageToken } from "./inlineChatImages";

export type BookPortrait = {name: string; imageId: number; imageUrl: string};

/** Resolve an author's adoption against the same owned warehouse rows in the book and at render time. */
export function adoptedBookPortraits(material: StoryMaterialState, storyId: number, userId: number): BookPortrait[] {
  const assets = material.visualAssets?.assets ?? [];
  if (!assets.some(a => a.kind === "character" && a.portraitVersionId)) return [];
  const images = new Map([...(material.warehouseImages ?? []), ...(material.visualAssets?.images ?? [])]
    .filter(i => i.storyId === storyId && i.userId === userId && i.imageUrl && i.status !== "rejected" && i.availability !== "missing")
    .map(i => [i.id, i]));
  return assets.flatMap(asset => {
    const id = selectedCharacterPortrait(asset);
    const image = id && images.get(id);
    return image ? [{name:asset.name, imageId:image.id, imageUrl:image.imageUrl}] : [];
  });
}

const outfitReference = z.object({imageId:z.number().int().positive(), offset:z.number().int().min(0).max(1000)});
export const bookCharacterInput = z.object({
  name: z.string().trim().min(1).max(100), role: z.string().trim().max(300), oneLiner: z.string().trim().max(1000),
  outfitReference: outfitReference.nullable().optional(),
});
export type BookCharacter = z.infer<typeof bookCharacterInput> & { confirmedAt?: number };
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
export type PictureCast = { basis: string; names: string[] };
export type PictureCastTarget = { chapterId: number; moduleId: string; description: string };

export function storyCharactersForBook(raw: unknown): BookCharacter[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(row => row && typeof row.name === "string" && row.name.trim() ? [{
    name: row.name.trim(), role: typeof row.role === "string" ? row.role : "",
    oneLiner: String(row.description || row.oneLiner || ""),
    ...(outfitReference.safeParse(row.outfitReference).success ? {outfitReference:outfitReference.parse(row.outfitReference)} : {}),
    ...(Number.isFinite(row.confirmedAt) && row.confirmedAt > 0 ? {confirmedAt: row.confirmedAt as number} : {}),
  }] : []);
}
export const pictureCastKey = (chapterId: number, moduleId: string) => JSON.stringify([chapterId,moduleId]);
export const castBasis = selectionContentFingerprint;
export const characterReviewBasis = (roster: readonly BookCharacter[], selection?: PictureCast | {versionId: string; names: string[]}) =>
  castBasis(JSON.stringify([roster, selection ?? null]));
export function pictureCastDescription(parts: {content: string}[], prompt: string) {
  const {text, pages} = pictureSourcePages(parts.map(p => p.content).join("\n"));
  return {description:text.trim() || prompt, pages};
}
/** Suggestions quote the manuscript. Only a user confirmation can add a person to the story. */
export function characterSuggestions(text: string, roster: readonly BookCharacter[]): BookCharacter[] {
  const visual = stillVisualDescription(text).replace(/「[^」]*」|“[^”]*”|"[^"]*"|『[^』]*』/gu, "");
  const clauses = visual.split(/[。！？；，,;\n]/u).filter(clause => !/画外|未出场|没有出现|不入画|不出场|旁白|想起|提到/u.test(clause));
  const present = (term: string) => {
    if (!term) return false;
    if (/^[a-z][a-z '-]*$/i.test(term)) {
      const words = new RegExp("\\b" + term + "\\b", "i");
      return clauses.some(clause => words.test(clause));
    }
    return clauses.some(clause => clause.includes(term));
  };
  const matches = roster.filter(c => present(c.name) || (present(c.role) && roster.filter(r=>r.role===c.role).length===1));
  const names = writtenActorSubjects(clauses.join("。"));
  return [...matches, ...names.filter(name => !matches.some(c => c.name === name || c.role === name || name.includes(c.name)))
    .map(name => ({name, role:"", oneLiner:""}))];
}
