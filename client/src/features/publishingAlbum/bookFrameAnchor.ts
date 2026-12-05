import { readBookImage } from "@shared/bookImageBlock";
import { readBookAudio } from "@shared/bookAudioBlock";
import { blockSubtreeEnd, type WritingBlock } from "./chapterBlockTree";

export type FrameAnchor = NonNullable<WritingBlock["pictureTextAnchor"]>;

export function frameShotOwners(rows: WritingBlock[]) {
  const owners = new Map<string, string>();
  for (const row of rows) {
    const owner = row.format === "shot" ? row.id : owners.get(row.parentId ?? "");
    if (owner) owners.set(row.id, owner);
  }
  return owners;
}

export function placeFrameInText(rows: WritingBlock[], frameId: string, anchor: FrameAnchor) {
  const frame = rows.find(row => row.id === frameId);
  const target = rows.find(row => row.id === anchor.moduleId);
  const image = frame && readBookImage(frame.text);
  if (!frame || !image || image.videoUrl || !target || readBookImage(target.text) || readBookAudio(target.text)) return rows;
  const owners = frameShotOwners(rows);
  // Introductory and inter-shot prose can cue a frame without changing its shot.
  const owner = owners.get(target.id) ?? owners.get(frameId);
  if (!owner || !owners.has(frameId)) return rows;
  const offset = Math.min(target.text.length, Math.max(0, anchor.offset));
  const placed = {...frame, pictureTextAnchor: {moduleId: target.id, offset}};
  if (owners.get(frameId) === owner) return rows.map(row => row === frame ? placed : row);
  const rest = rows.filter(row => row !== frame);
  const end = blockSubtreeEnd(rest, rest.findIndex(row => row.id === owner));
  rest.splice(end, 0, {...placed, parentId: owner, columnGroup: undefined, pictureAtFrame: undefined});
  return rest;
}

// Anchors address UTF-16 offsets, the same coordinates as the author's textarea.
function editedOffset(before: string, after: string, offset: number) {
  let prefix = 0, suffix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  while (suffix < before.length-prefix && suffix < after.length-prefix &&
    before[before.length-suffix-1] === after[after.length-suffix-1]) suffix++;
  if (offset <= prefix) return offset;
  if (offset >= before.length-suffix) return offset + after.length-before.length;
  return prefix + Math.min(offset-prefix, after.length-prefix-suffix);
}

export function reconcileFrameAnchors(before: WritingBlock[], after: WritingBlock[], textManuscript=false) {
  if (!after.some(row => row.pictureTextAnchor)) return after;
  const previous = new Map(before.map(row => [row.id, row]));
  const current = new Map(after.map((row, index) => [row.id, {row, index}]));
  const owners = frameShotOwners(after);
  return after.map(frame => {
    const anchor = frame.pictureTextAnchor;
    if (!anchor) return frame;
    const target = current.get(anchor.moduleId);
    const old = previous.get(anchor.moduleId);
    let moduleId = anchor.moduleId;
    let offset = anchor.offset;
    if (target && old && target.row.text !== old.text) {
      const right = after[target.index + 1];
      if (right && !previous.has(right.id) && target.row.text + right.text === old.text && offset > target.row.text.length) {
        moduleId = right.id; offset -= target.row.text.length;
      } else offset = editedOffset(old.text, target.row.text, offset);
    } else if (!target && old) {
      const left = before[before.indexOf(old)-1];
      if (left && current.get(left.id)?.row.text === left.text + old.text) {
        moduleId = left.id; offset += left.text.length;
      }
    }
    const host = current.get(moduleId)?.row;
    if (!host || (textManuscript ? host.format!=='text' : !owners.has(frame.id)) || (owners.has(host.id) && owners.get(frame.id) !== owners.get(host.id)) || readBookImage(host.text) || readBookAudio(host.text))
      return {...frame, pictureTextAnchor: undefined};
    offset = Math.min(offset, host.text.length);
    return moduleId === anchor.moduleId && offset === anchor.offset ? frame : {...frame, pictureTextAnchor:{moduleId,offset}};
  });
}

