import { validWritingStyle, writingModuleTexts, type BookWritingStyle } from "@shared/bookWritingStyle";
import { shotOutputSource, type PictureDescriptionField } from "@shared/bookShotActions";
import { pictureSourcePages } from "@shared/pictureSourcePages";
import { readBookShotChapter } from "@shared/bookShotDocument";
import type { BookShotLink } from "@shared/bookShotLinks";
import type { WritingBlock } from "./chapterBlockTree";

type PicturePart = { id: string; text: string };
export type PictureSelection = PicturePart & {
  prompt?: string; selectionId?: string; parts?: PicturePart[];
  shotOwner?: string; sceneLink?: BookShotLink; precedingShots?: number;
};

/** Edit only the authored spans. Headings, page citations and adjacent cues keep their original module IDs. */
export function revisePictureDescription(rows: WritingBlock[], source: PictureSelection, fields: PictureDescriptionField[], values: string[]) {
  const index = rows.findIndex(row => row.id === source.selectionId);
  const read = shotOutputSource(rows, index, "image", true);
  const parts = source.parts ?? [source];
  if (!read || (source.shotOwner && read.owner.id !== source.shotOwner) || read.prompt !== source.prompt ||
      read.parts.length !== parts.length || !read.parts.every((p,i) => p.id === parts[i].id && p.text === parts[i].text) ||
      JSON.stringify(read.pictureFields) !== JSON.stringify(fields))
    throw new Error("原画面描述已变化，请重新打开。");
  if (values.length !== fields.length) throw new Error("画面段落已变化，请重新打开。");
  const next = [...rows];
  // Replace from the end when two picture sections share one legacy text block.
  for (let i = fields.length - 1; i >= 0; i--) {
    const {id, start, value} = fields[i];
    const at = next.findIndex(row => row.id === id);
    const row = next[at];
    if (start < 0 || row.text.slice(start,start+value.length) !== value) throw new Error("原画面描述已变化，请重新打开。");
    if (value !== values[i]) next[at] = { ...row, text: row.text.slice(0,start) + values[i] + row.text.slice(start+value.length) };
  }
  const revised = shotOutputSource(next, index, "image", true);
  const expectedFields = fields.flatMap((field,i) => {
    const value = values[i].trim();
    return value ? [[field.id,value.slice(pictureSourcePages(value).leading).trim()]] : [];
  });
  const actualFields = revised?.pictureFields?.filter(field=>field.value.trim()).map(field=>[field.id,field.value.trim()]);
  if (!revised?.prompt || !expectedFields.length || !revised.parts.every(p=>parts.some(part=>part.id===p.id)) ||
      JSON.stringify(actualFields) !== JSON.stringify(expectedFields)) throw new Error("请在原段落中填写画面描述。");
  const newParts = revised.parts.map(({id,text}) => ({id,text}));
  return { rows: next, selection: { ...source, ...newParts[0], parts: newParts.length > 1 ? newParts : undefined,
    prompt: revised.prompt, pictureFields: revised.pictureFields } };
}
type Writing = { body: string; writingStyle?: BookWritingStyle };

export function matchesPictureScene(source: PictureSelection, writing: Writing) {
  if (!source.shotOwner) return true;
  const shot = readBookShotChapter({ id: 0, blocks: writing }, undefined, source.precedingShots)
    .shots.find(s => s.moduleId === source.shotOwner);
  return Boolean(shot) && JSON.stringify(shot?.link?.reason === "同一场景" ? shot.link : undefined) === JSON.stringify(source.sceneLink);
}

function pictureRows(doc: Writing) {
  if (!doc.writingStyle || !validWritingStyle(doc.body, doc.writingStyle)) return [];
  const texts = writingModuleTexts(doc.body, doc.writingStyle);
  return doc.writingStyle.map((row, i) => ({ ...row, text: texts[i] }));
}

/** Read the selected saved input without granting an old draft a new save token. */
export function matchesSavedPictureSource(source: PictureSelection, local: Writing, saved: Writing) {
  if (!matchesPictureScene(source, local) || !matchesPictureScene(source, saved)) return false;
  const before = pictureRows(local);
  const after = pictureRows(saved);
  const parts = source.parts ?? [source];
  if (!parts.length || !parts.some(p => p.id === source.id && p.text === source.text)) return false;
  for (const part of parts) {
    const left = before.find(row => row.id === part.id);
    const right = after.find(row => row.id === part.id);
    if (!left || !right || left.text !== part.text || right.text !== part.text ||
        left.parentId !== right.parentId || left.format !== right.format || left.videoRole !== right.videoRole) return false;
  }
  if (source.prompt === undefined) return true;
  const project = (rows: typeof before) => shotOutputSource(rows, rows.findIndex(r => r.id === source.selectionId), "image");
  const l = project(before), r = project(after);
  return Boolean(l && r && l.owner.id === r.owner.id && [l,r].every(s =>
    s.prompt === source.prompt && s.parts.length === parts.length &&
    s.parts.every((p,i) => p.id === parts[i].id && p.text === parts[i].text)));
}
