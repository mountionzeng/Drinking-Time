import { generatedSubtitleSpans } from "./generatedSubtitles";
import { spokenBookDialogue } from "./bookSound";
import { explicitScreenText } from "./bookScreenText";
import { readShotField, splitSoundSpeechTiming } from "./bookShotFormat";
import { readBookImage } from "./bookImageBlock";
import { readBookAudio } from "./bookAudioBlock";
import { pictureDirections } from "./stillVisualDescription";
import { pictureSourcePages } from "./pictureSourcePages";
import { sameBookBeat, visualBookBeats } from "./bookPictureBeats";
import { selectionContentFingerprint } from "./selectionContext";
import type { BookWritingStyle } from "./bookWritingStyle";

export const shotOutputLabels = {
  image: {name:"画面描述", hint:"渲染成图片"},
  video: {name:"视频", hint:"渲染成视频"},
  subtitle: {name:"字幕", hint:"生成字幕"},
  narration: {name:"台词", hint:"生成配音"},
  music: {name:"音乐", hint:"渲染成音乐"},
  sfx: {name:"音效", hint:"渲染成音效"},
} as const;
export type ShotOutput = keyof typeof shotOutputLabels;

function firstCue(text: string) {
  const first = text.split("\n", 1)[0];
  const line = first.trim().replace(/\\$/, "").replace(/\*\*/g, "").replace(/^#{1,6}\s+/, "").trim();
  const field = readShotField(line);
  if (!field || field.kind === "source" || field.kind === "timing" || field.kind === "emotion") return;
  const label = line.split(/[:：]/)[0].trim();
  if (/^(素材待准备|参考素材)/.test(label)) return;
  const output: ShotOutput = { picture: "image", motion: "video", voice: "narration", subtitle: "subtitle", music: "music", sound: "sfx" }[field.kind] as ShotOutput;
  const qualifier = label.match(/[｜|（(].*$/u)?.[0] ?? "";
  const role = label.match(/^(开场|结束|参考)画面/u)?.[1];
  const colon = first.search(/[:：]/);
  const delimiter = colon < 0 ? first + "\n" : first.slice(0, colon + 1);
  const closeBold = colon >= 0 && first.slice(0, colon).split("**").length % 2 === 0 && first.slice(colon + 1).startsWith("**");
  const prefix = delimiter + (closeBold ? "**" : "");
  return { kind: field.kind, output, label, detail: (role ? " · " + role : "") + qualifier, prefix };
}

/** Keep the original prefix for saving and cursor offsets. A nested legacy alias is one heading. */
export function shotActionHeading(text: string) {
  const first = firstCue(text);
  if (!first) return;
  let { prefix, detail } = first;
  let body = text.slice(prefix.length);
  while (body) {
    const nested = firstCue(body);
    if (!nested || nested.output !== first.output || nested.label === first.label || nested.detail && detail) break;
    detail ||= nested.detail;
    prefix += nested.prefix;
    body = body.slice(nested.prefix.length);
  }
  return { ...first, detail, prefix, inline: body.trim() };
}

type Row = {id: string; text: string; format: string; parentId: string | null; videoRole?: string; pictureBeat?: BookWritingStyle[number]["pictureBeat"]};
/** The same stills, in manuscript order, that can be placed on this shot. */
function shotStillFrames(rows: readonly Row[], shotId: string) {
  const members = new Set<string>([shotId]);
  return rows.filter(row => {
    if (row.format === "shot" || !row.parentId || !members.has(row.parentId)) return false;
    members.add(row.id);
    const media = readBookImage(row.text);
    return media && !media.videoUrl;
  });
}
export type PictureDescriptionField = { id: string; start: number; value: string };

/** A dedicated screen-text field may contain several sentences or physical lines. */
function captionContent(content: string) {
  const text = content.trim().replace(/^(?:「([\s\S]*)」|“([\s\S]*)”|"([\s\S]*)"|『([\s\S]*)』)$/u,
    (_, ...matches) => matches.slice(0,4).find(value=>value !== undefined) ?? "");
  return /^(?:无|无字幕|不显示|留白|none)$/iu.test(text) ? "" : text;
}

export function resolveShotAction(rows: Row[], index: number) {
  const row = rows[index];
  const field = row && shotActionHeading(row.text);
  if (!field || row.format !== "text" || (row.videoRole==="dialogue" && field.kind!=="voice") || !rows.some(r => r.id === row.parentId && r.format === "shot")) return;
  const parts = [];
  if (field.inline) parts.push({id: row.id, text: row.text, content: field.inline});
  for (const next of rows.slice(index + 1)) {
    if (next.parentId !== row.parentId || next.format !== "text") break;
    if (readShotField(next.text.split("\n")[0])) {
      const body = shotActionHeading(next.text);
      if (!parts.length && body?.output === field.output && body.inline && !body.detail) {
        parts.push({id: next.id, text: next.text, content: body.inline});
        continue;
      }
      break;
    }
    if (next.videoRole === "dialogue" && field.kind !== "voice") break;
    if (readBookImage(next.text) || readBookAudio(next.text)) continue;
    if (next.text.trim()) parts.push({id: next.id, text: next.text, content: next.text});
  }
  const content = parts.map(p => p.content).join("\n\n");
  const directions = field.output === "image" ? pictureDirections(content) : undefined;
  const prompt = field.output === "sfx" ? content.split("\n").map(line => splitSoundSpeechTiming(line).sound).join("\n").trim() : directions?.picture ?? content;
  return {...field, parts, prompt, embeddedMotion: directions?.motion};
}

/** The manuscript menu addresses an actual shot, including when opened on one of its children. */
export function shotOutputSource(rows:Row[], index:number, kind:ShotOutput, includePictureFields = false) {
  // Older manuscripts can keep several labelled fields inside one editable module.
  // Split only the read projection. Saving and source checks still use the full original row.
  if (!rows[index]) return;
  const projected: Row[] = [];
  const original = new Map<string, {row: Row; start: number}>();
  let selected = 0;
  for (const [i, row] of rows.entries()) {
    if (i === index) selected = projected.length;
    const pieces: string[] = [];
    if (row.format === "text" && row.videoRole !== "dialogue" && row.text.includes("\n")) {
      for (const line of row.text.split("\n")) {
        if (!pieces.length || readShotField(line)) pieces.push(line);
        else pieces[pieces.length - 1] += "\n" + line;
      }
    }
    if (pieces.length < 2) projected.push(row);
    else {
      let start = 0;
      for (const [part, text] of pieces.entries()) {
        const id = JSON.stringify([row.id, part]);
        projected.push({ ...row, id, text });
        original.set(id, {row, start});
        start += text.length + 1;
      }
    }
  }
  const result = readOutputSource(projected, selected, kind);
  if (!result) return;
  const pictureFields = kind === "image" && includePictureFields ? result.parts.map(part => {
    const segment = original.get(part.id);
    const prefix = shotActionHeading(part.text)?.prefix.length ?? 0;
    const start = part.text.indexOf(part.content, prefix);
    const leading = pictureSourcePages(part.content).leading;
    return {id: segment?.row.id ?? part.id, start: (segment?.start ?? 0) + start + leading, value: part.content.slice(leading)};
  }) : undefined;
  const editing = pictureFields ? {pictureFields} : {};
  if (!original.size) return { ...result, ...editing };
  const parts: typeof result.parts = [];
  for (const part of result.parts) {
    const row = original.get(part.id)?.row;
    const source = row ? { ...part, id: row.id, text: row.text } : part;
    if (!parts.some(p => p.id === source.id)) parts.push(source);
  }
  return { ...result, moduleId: original.get(result.moduleId)?.row.id ?? result.moduleId, parts, ...editing };
}

/** The numbered picture fields are individual render targets inside one shot. */
export function numberedBookPictureSources(rows: Row[], shotId: string) {
  const pictures = rows.flatMap((row, index) => {
    if (row.parentId !== shotId || row.format !== "text") return [];
    const heading = shotActionHeading(row.text);
    const ordinal = heading?.output === "image" && /[｜|]\s*第\s*(\d+)\s*张$/u.exec(heading.label)?.[1];
    const picture = ordinal && shotOutputSource(rows, index, "image");
    return picture ? [{ ...picture, number: Number(ordinal) }] : [];
  });
  // Earlier unnumbered cues retain their ordinal and task identity when new numbered cues are appended.
  const firstNumber = pictures[0]?.number;
  if (firstNumber > 1) {
    const existing = new Set(pictures.map(p=>p.moduleId));
    const legacy = rows.flatMap((row,i)=>{
      if (row.parentId!==shotId || shotActionHeading(row.text)?.output!=="image" || existing.has(row.id)) return [];
      const source = shotOutputSource(rows,i,"image");
      return source ? [source] : [];
    }).slice(0,firstNumber-1);
    pictures.unshift(...legacy.map((source,i)=>({...source,number:i+1})));
  }
  return pictures;
}

export function bookPictureSlots(rows: Row[], shotId: string, numbered=numberedBookPictureSources(rows,shotId)) {
  const fields = numbered.length ? numbered : rows.flatMap((row, index) => {
    if (row.parentId !== shotId || shotActionHeading(row.text)?.output !== "image") return [];
    const source = shotOutputSource(rows, index, "image");
    return source ? [source] : [];
  }).map((source, index) => ({ ...source, number: index + 1 }));
  return fields.map(field => {
    const partIds = new Set([field.moduleId, ...field.parts.map(p => p.id)]);
    const anchor = rows.findLastIndex(row => partIds.has(row.id));
    let placed: typeof rows[number] | undefined;
    for (const row of rows.slice(anchor + 1)) {
      if (row.parentId !== shotId || shotActionHeading(row.text)) break;
      const image = readBookImage(row.text);
      if (image && !image.videoUrl) { placed=row; break; }
    }
    if (!placed && field.number===1 && !/[｜|]\s*第\s*1\s*张/u.test(field.label)) {
      placed=rows.slice(0,rows.findIndex(row=>row.id===field.moduleId)).find(row=>{
        const image=row.parentId===shotId && readBookImage(row.text);
        return image && !image.videoUrl;
      });
    }
    return { number: field.number, moduleId: field.moduleId, prompt: field.prompt, authored:field.parts.map(p=>p.content).join("\n"), partIds, anchor, placed,
      pictureBeat:rows.find(row=>row.id===field.moduleId)?.pictureBeat,
      singleUnnumbered: !numbered.length && fields.length === 1 };
  });
}

/** Prepare only what the author has described. Unspecified pictures stay blank for review. */
export function bookPictureSplitRequest(text: string): string[] | null {
  const split = /(?:拆(?:成|为)|分(?:成|为))\s*([2-9两二三四五六七八九])\s*[张幅](?:图片|图|画面)/u.exec(text);
  if (!split) return null;
  const count = ({ 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 } as Record<string, number>)[split[1]] ?? Number(split[1]);
  const descriptions = [...text.slice(split.index + split[0].length).matchAll(
    /(?:^|[，,。；;\n])\s*(?:一张|第\s*[1-9一二三四五六七八九]\s*张)(?:先|再)?(?:讲的是|讲|拍|画|表现|呈现)?\s*[：:]?\s*([^，,。；;\n][^。；;\n]*?)(?=[，,。；;\n]\s*(?:一张|第\s*[1-9一二三四五六七八九]\s*张)|[。；;\n]|$)/gu,
  )].map(match => match[1].trim());
  return Array.from({ length: count }, (_, index) => descriptions[index] ?? "");
}

export function bookPictureAddRequest(text: string): { shotNo?: number; description: string } | null {
  const match = /^(?:请\s*)?(?:帮我|给我|我想|咱们)?\s*(?:(?:在|给|为)\s*)?(?:第?\s*(\d+)\s*镜\s*(?:里|中)?\s*|本镜\s*|这一镜\s*)?(?:再)?(?:加|补|增加|添加)\s*(?:(?:一|1)?\s*[张幅])?(?:图片|图|画面)\s*(?:(?:[,，：:、]\s*|(?=画|拍|表现|交代))([^\n]*?))?\s*[。！!]?$/u.exec(text.trim());
  return match ? { shotNo: match[1] ? Number(match[1]) : undefined, description: (match[2] ?? "").replace(/^(?:画|拍)\s*(?!面|摄)/u, "").trim() } : null;
}

export const maxExtraBookPictures = 8;

/** The selected picture still covers the opening. Group the remaining sentences in reading order. */
export function extraBookPictureDescriptions(source: string, requested = 0) {
  const sentences = source.split(/(?<=[。！？；])|\n+|[，,](?=(?:随后|然后|接着|最后))/u).map(s => s.trim()).filter(Boolean);
  const continuation = sentences.slice(1);
  const count = requested || Math.min(maxExtraBookPictures, Math.max(1, continuation.length));
  if (!Number.isInteger(count) || count < 1 || count > maxExtraBookPictures)
    throw new Error("每次可以增加 1 到 8 张图。");
  return Array.from({length:count}, (_, i) => {
    if (count >= continuation.length) return continuation[i] ?? "";
    return continuation.slice(Math.floor(i * continuation.length / count), Math.floor((i + 1) * continuation.length / count)).join("");
  });
}

export function suggestBookPictureSequence(source: string) {
  const text = source.trim();
  if (!text) return null;
  const declared = bookPictureSplitRequest(text);
  if (declared?.every(Boolean)) return { descriptions: declared, reason: "原文已分开描述各张画面。" };
  if (/(?:同一[张幅](?:画面|画|图)(?:里|中)?(?:同时|并列)|(?:只用|只画|仅用)一[张幅]|双联画|三联画|四格漫画)/u.test(text))
    return {descriptions:[pictureDirections(text).picture],reason:"按作者指定的单幅构图制作。"};
  const descriptions = text.split(/\s*(?:[。；，;,]\s*|\n+)(?:然后|再|随后|接着|最后)?(?:切(?:换)?[到回向至]|(?:镜头|画面)转[到向])\s*/u)
    .map(part => pictureDirections(part).picture.trim()).filter(Boolean);
  if (descriptions.length > 1 && descriptions.length <= 9 && descriptions.every(description => description.length <= 2000))
    return { descriptions, reason: "原文有明确切换的画面，按出现顺序分开会更清楚。" };
  const picture = pictureDirections(text).picture.trim();
  const beats = visualBookBeats(picture);
  if (beats.length > 1 && beats.length <= 1+maxExtraBookPictures && beats.every(s=>s.length<=2000))
    return { descriptions:beats, reason:"原文里有先后发生的动作或状态变化。" };
  return picture ? { descriptions: [picture], reason: "可以先从一张画面开始。" } : null;
}

type SequenceSlot = Pick<ReturnType<typeof bookPictureSlots>[number],"moduleId"|"number"|"prompt"> & Pick<Row,"pictureBeat"> & {authored?:string};
export function bookPictureCoverage(slots: SequenceSlot[], moduleId: string, description?:string) {
  const at=slots.findIndex(p=>p.moduleId===moduleId);
  if (at<0) return;
  const plan=suggestBookPictureSequence(description ?? slots[at].authored ?? slots[at].prompt);
  if (!plan || plan.descriptions.length<2) return;
  const used = new Set<number>([at]);
  const openings = slots.map((p,j)=>j>at && !p.pictureBeat ? suggestBookPictureSequence(p.authored ?? p.prompt)?.descriptions[0] ?? p.prompt : "");
  const frames=plan.descriptions.map((text,i)=>{
    const key=selectionContentFingerprint(text);
    const target = i===0 ? at : slots.findIndex((p,j)=>j>at && !used.has(j) && (
      p.pictureBeat ? p.pictureBeat.sourceId===moduleId && p.pictureBeat.key===key : sameBookBeat(text,openings[j])));
    if (target>=0) used.add(target);
    return {text,key,number:target<0 ? undefined : slots[target].number};
  });
  return {reason:plan.reason,frames};
}

/** Older editions kept the author's captions but did not yet store a link to the opening. */
export function bookBeatOpening(slots:SequenceSlot[], moduleId:string) {
  const at=slots.findIndex(s=>s.moduleId===moduleId);
  if (at<=0) return;
  const current=slots[at];
  const matches=slots.slice(0,at).flatMap(s=>{
    if (current.pictureBeat && s.moduleId!==current.pictureBeat.sourceId) return [];
    const sequence=bookPictureCoverage(slots,s.moduleId);
    return sequence?.frames.slice(1).some(frame=>frame.number===current.number &&
      (!current.pictureBeat || frame.key===current.pictureBeat.key)) ? [sequence.frames[0].text] : [];
  });
  return matches.length===1 ? matches[0] : undefined;
}

export function bookBeatContinuity(slots:SequenceSlot[], moduleId:string) {
  const opening=bookBeatOpening(slots,moduleId);
  if (!opening) return;
  return "同段开场（供辨认人物、地点和光向）：" + opening +
    "\n本张承接同一人物的衣着、物件和来向，只呈现本张描述的动作。";
}

function readOutputSource(rows:Row[], index:number, kind:ShotOutput) {
  let owner = rows[index];
  const parents = new Set<string>();
  while (owner && owner.format !== "shot" && owner.parentId && !parents.has(owner.id)) {
    parents.add(owner.id);
    const parent = rows.find(r=>r.id===owner.parentId);
    if (!parent) return;
    owner = parent;
  }
  if (owner?.format !== "shot") return;
  const children = rows.filter(r=>r.parentId===owner.id && r.format==="text");
  const selected = resolveShotAction(rows,index);
  const scoped = selected?.output===kind;
  const output = kind==="subtitle" && !scoped ? "narration" : kind;
  const headings = scoped ? [rows[index]] : children.filter(r=>shotActionHeading(r.text)?.output===output);
  let parts: {id:string;text:string;content:string}[] = [];
  let label = "";
  for (const heading of headings) {
    const pos = rows.indexOf(heading);
    const action = resolveShotAction(rows,pos);
    if (action) { parts.push(...action.parts.filter(part => !parts.some(p => p.id === part.id))); label ||= action.label; }
  }
  if (!parts.length && kind === "video") {
    for (const child of children) {
      const action = resolveShotAction(rows, rows.indexOf(child));
      if (action?.embeddedMotion) parts.push({id:child.id,text:child.text,content:action.embeddedMotion});
    }
  }
  if (!scoped && (kind==="subtitle" || kind==="narration")) {
    for (const r of children) if(r.videoRole==="dialogue" && !parts.some(p=>p.id===r.id)) parts.push({...r,content:spokenBookDialogue(r.text)});
    parts.sort((a,b)=>children.findIndex(r=>r.id===a.id)-children.findIndex(r=>r.id===b.id));
  }
  if (scoped && kind==="subtitle") {
    parts = parts.map(p=>({...p,content:captionContent(p.content)})).filter(p=>p.content);
    label = "屏幕文字";
  } else if (!parts.length && kind==="subtitle") {
    const screen = children.flatMap(r=>{
      if (r.videoRole === "dialogue") return [];
      if (shotActionHeading(r.text)?.output === "subtitle") {
        const field = resolveShotAction(rows,rows.indexOf(r));
        return (field?.parts ?? []).map(p=>({...p,content:captionContent(p.content)})).filter(p=>p.content);
      }
      return explicitScreenText(r.text).map(content=>({...r,content}));
    });
    parts.push(...screen);
    if (screen.length) label="屏幕文字";
  }
  const images = kind === "video" ? shotStillFrames(rows,owner.id) : children.filter(r=>readBookImage(r.text));
  const content = parts.map(p=>p.content).join("\n\n").trim();
  if ((kind === "narration" || (kind === "subtitle" && label !== "屏幕文字")) && !/第\s*\d+\s*秒/.test(label)) {
    const sound = children.flatMap(row => shotActionHeading(row.text)?.output === "sfx" ? [resolveShotAction(rows, rows.indexOf(row))] : []);
    const speech = sound.flatMap(action => action?.parts.flatMap(part => part.content.split("\n").map(line => splitSoundSpeechTiming(line).speech)) ?? []).find(Boolean);
    if (speech) label = (label || "旁白") + "｜" + speech;
  }
  const prompt = kind === "image" ? pictureDirections(content).picture : kind === "sfx" ? content.split("\n").map(line => splitSoundSpeechTiming(line).sound).join("\n").trim() : content;
  return {owner,moduleId:scoped ? rows[index].id : owner.id,parts,label,images,prompt};
}

export function requestsSilentTrack(kind: ShotOutput, prompt: string) {
  const text = prompt.trim().replace(/[。.!！]+$/u, "");
  if (kind === "narration") return /^(?:本镜|全程)?(?:无旁白|无台词|没有旁白|无人声|留白|静音)$/u.test(text);
  if (kind !== "music" && kind !== "sfx") return false;
  if (/^(?:本镜|全程|整镜)?(?:留白|静音|无声|保持安静|无)$/u.test(text)) return true;
  return kind === "music"
    ? /^(?:本镜|全程|整镜)?(?:无|不加|不需要|不要|不用|没有)(?:任何)?(?:背景)?(?:配乐|音乐)$/u.test(text)
    : /^(?:本镜|全程|整镜)?(?:无|不加|不要|不用)(?:环境声|音效)$/u.test(text);
}

/** Use the manuscript's explicit spoken interval, otherwise the shot span. */
export function shotCaptionSpans(text:string, heading:string, frames:number) {
  const seconds = (match:RegExpMatchArray|null) => match ? Math.round(Number(match[1])*30) : undefined;
  const start = seconds(heading.match(/第\s*(\d+(?:\.\d+)?)\s*秒\s*(?:开始|开口|起)/)) ?? 0;
  const end = seconds(heading.match(/第\s*(\d+(?:\.\d+)?)\s*秒(?:前)?\s*(?:收住|结束|停止)/)) ?? frames;
  return generatedSubtitleSpans(text,start,Math.min(end,frames)-start);
}
