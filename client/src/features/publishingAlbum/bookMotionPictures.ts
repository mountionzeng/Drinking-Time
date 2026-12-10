import { chineseBookNumber } from "@shared/bookBlockNumbering";
import { readBookImage } from "@shared/bookImageBlock";
import { bookPictureCoverage, bookPictureSlots, resolveShotAction, shotActionHeading } from "@shared/bookShotActions";
import { readShotField } from "@shared/bookShotFormat";
import type { PicturePage } from "@shared/pictureSourcePages";
import type { WritingBlock } from "./chapterBlockTree";
import { pictureCastDescription } from "@shared/bookCharacters";

export type MotionPicture = {
  moduleId: string; shotId: string; number: number; description: string;
  partIds: string[]; editId: string; beat?: string; url?: string; placementId?: string; pages: PicturePage[];
};
type Position = { picture: MotionPicture; offset: number; replace: number };

/** Offsets refer to the author's text even when an ordinal is displayed as a chip. */
export function pictureBeats(text: string, pictures: MotionPicture[]): Position[] {
  const ordinals = new Map(pictures.flatMap(p => [[String(p.number), p], [chineseBookNumber(p.number), p]] as const));
  const positions: Position[] = [];
  for (const match of text.matchAll(/第\s*(\d+|[一二三四五六七八九十百]+)\s*[张幅](?:图像|图片|画面|图|(?=$|[\s。！？；，、：.!?;,:]|切|开始|结束|跟|拍|展示|呈现|又回))/gu)) {
    const picture = ordinals.get(match[1]);
    if (picture) positions.push({ picture, offset: match.index!, replace: match[0].length });
  }
  const cuts = Array.from(text.matchAll(/(?:切换|切)(?:到|回|至|向)|切(?=近景|远景|全景|特写|中景)/gu), m => m.index! + m[0].length);
  const sentences = Array.from(text.matchAll(/[。！？；.!?;\n]+\s*/gu), m => m.index! + m[0].length);
  const clauses = Array.from(text.matchAll(/[,，]\s*/gu), m => m.index! + m[0].length);
  const explicit = new Set(positions.map(p => p.picture));
  let last = -1;
  for (const [i, picture] of pictures.entries()) {
    if (explicit.has(picture)) {
      last = positions.find(p => p.picture === picture)!.offset;
      continue;
    }
    const next = pictures.slice(i + 1).find(p => explicit.has(p));
    const limit = positions.find(p => p.picture === next)?.offset ?? text.length;
    const available = (offset: number) => offset > last && offset < limit;
    const offset = i === 0 ? 0 : cuts.find(available) ?? sentences.find(available) ?? clauses.find(available) ?? limit;
    positions.push({ picture, offset, replace: 0 });
    last = offset;
  }
  return positions.sort((a, b) => a.offset - b.offset || a.replace - b.replace);
}

/** Project the saved modules for reading. All editing and rendering still use their original IDs. */
export function bookMotionPictures(rows: WritingBlock[]) {
  const shots = new Map<string, WritingBlock[]>();
  const hidden = new Set<string>();
  const hosts = new Map<string, Position[]>();
  const groups = new Map<string, { motion: string; pictures: MotionPicture[] }>();
  for (const row of rows) {
    if (row.format === "shot") shots.set(row.id, [row]);
    else if (row.parentId) shots.get(row.parentId)?.push(row);
  }
  const anchoredHosts = new Set(rows.flatMap(row => row.pictureTextAnchor ? [row.pictureTextAnchor.moduleId] : []));
  for (const [shotId, members] of shots) {
    const slots = bookPictureSlots(members,shotId);
    const pictures: MotionPicture[] = [];
    const motion: { id: string; text: string; start: number }[] = [];
    const absorbed = new Set<string>();
    let complete = true;
    for (const [i, row] of members.entries()) {
      if (absorbed.has(row.id)) continue;
      const cue = shotActionHeading(row.text);
      if (cue?.output !== "image" && cue?.output !== "video") continue;
      const source = resolveShotAction(members, i);
      if (!source?.parts.length) {
        if (cue.output === "video" && row.videoRole !== "dialogue") motion.push({id: row.id, text: "", start: row.text.length});
        else complete = false;
        continue;
      }
      // A legacy mixed module or custom column keeps its full editable representation.
      if (source.parts.some(p => p.text.split("\n").slice(1).some(line => readShotField(line)))) { complete = false; continue; }
      if (cue.output === "video") {
        for (const part of source.parts) {
          motion.push({ id: part.id, text: part.content, start: part.text.lastIndexOf(part.content) });
          absorbed.add(part.id);
        }
      } else if (source.prompt) {
        const partIds = [...new Set([row.id, ...source.parts.map(p => p.id)])];
        if (members.some(r => partIds.includes(r.id) && (r.columnGroup || anchoredHosts.has(r.id)))) { complete = false; continue; }
        const number = Number(cue.detail.match(/第\s*(\d+)\s*张/u)?.[1]) || pictures.length + 1;
        const placed = slots.find(slot => slot.moduleId === row.id)?.placed;
        const beat=bookPictureCoverage(slots,row.id)?.frames[0]?.text;
        pictures.push({ moduleId: row.id, shotId, number, ...pictureCastDescription(source.parts,source.prompt), beat, partIds, editId:source.parts[0].id,
          url: placed ? readBookImage(placed.text)?.url : undefined, placementId: placed?.id });
        partIds.forEach(id => absorbed.add(id));
      } else complete = false;
    }
    if (!pictures.length || !motion.length) continue;
    const text = motion.map(m => m.text).join("\n");
    const positions = pictureBeats(text, pictures);
    if (complete) groups.set(shotId, { motion: text, pictures });
    pictures.forEach(p => p.partIds.forEach(id => hidden.add(id)));
    let start = 0;
    for (const part of motion) {
      const end = start + part.text.length;
      const local = positions.filter(p => p.offset >= start && p.offset <= end);
      if (local.length) hosts.set(part.id, local.map(p => ({ ...p, offset: part.start + p.offset - start })));
      start = end + 1;
    }
  }
  return { hidden, hosts, groups };
}
