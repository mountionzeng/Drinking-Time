import { parseSmallNumber } from "./colorTransferIntent";
import { visualBookBeats, sameBookBeat } from "./bookPictureBeats";
import { bookPictureSlots, shotActionHeading } from "./bookShotActions";
import {
  readBookShotChapter,
  shotDirections,
  type BookShotChapter,
} from "./bookShotDocument";
import { readShotField } from "./bookShotFormat";
import { SHOT_TRANSITION_LIBRARY as cuts } from "./shotTransitionLibrary";

type Chapter = { id?: number; blocks: BookShotChapter["blocks"] };
type CatalogShot = {
  chapterId: number;
  moduleId: string;
  choices: readonly {
    id: number;
    url: string;
    sourceModuleIds?: readonly string[];
  }[];
};
type Frame = {
  id: string;
  number: number;
  caption: string;
  url?: string;
  candidates: number;
  purpose?: string;
  laterBeats?: string[];
  candidateUrl?: string;
  atFrame?: number;
  incoming?: string;
  overlap?: boolean;
};
type Shot = {
  id: string;
  number: number;
  title: string;
  frames: Frame[];
  incoming?: string;
  cutNotes: string[];
  unlinked: string[];
};

/** A legacy text block can contain a complete production sheet. Split only its read projection. */
function fieldRows<
  T extends { id: string; text: string; format: string; videoRole?: string },
>(row: T): T[] {
  if (
    row.format !== "text" ||
    row.videoRole === "dialogue" ||
    !row.text.includes("\n")
  )
    return [row];
  const pieces: string[] = [];
  for (const line of row.text.split("\n")) {
    if (!pieces.length || readShotField(line)) pieces.push(line);
    else pieces[pieces.length - 1] += "\n" + line;
  }
  return pieces.map((text, i) => ({
    ...row,
    id: i ? row.id + "\u0000" + i : row.id,
    text,
  }));
}

// Keep the actual visible event, including negation. Pure format instructions do not tell a story.
function narrativeCaption(text: string) {
  return text
    .split(/(?<=[，,。！？；])|\n/u)
    .map(s => s.trim())
    .filter(
      s =>
        s &&
        !/^(?:画幅|焦距|宽高比|分辨率|(?:沿用|保持|继承).{0,14}(?:画幅|尺寸|宽高比))|^\d+\s*mm\b/iu.test(
          s
        )
    )
    .join("");
}

const nextShot = /(?:下(?:一|个)镜(?:头)?|上一镜(?:头)?)/u;
const editCue =
  /(?:切(?:换|到|回|至|向|入|出|远景|近景|特写|第)|接(?:到|至)\s*第|硬切|叠化|淡入|淡出|溶解|转场|遮挡切|动作匹配|视线匹配|声音桥)/u;
const held = /不(?:用|要|再)?切|别切|一镜到底|保持长镜头/u;
function motionNotes(notes: string) {
  return shotDirections(notes).motion.flatMap(line =>
    (shotActionHeading(line)?.inline ?? line)
      .split(/(?<=[。！？；])|\n/u)
      .map(s => s.trim())
      .filter(Boolean)
  );
}

function cueTargets(notes: string[], frames: Frame[]) {
  const result = new Map<Frame, string>();
  const cutNotes: string[] = [];
  let next = 1;
  for (const note of notes) {
    if (nextShot.test(note) || (!editCue.test(note) && !held.test(note)))
      continue;
    // Only bind a numbered cue to that frame; an ordinal outside this edition has no target.
    const ordinal =
      /(?:切(?:换)?(?:到|至|向|入|回)?|叠化(?:到|至)?|接(?:到|至))\s*第\s*([\d一二两三四五六七八九十]+)\s*[张幅]/u.exec(
        note
      )?.[1];
    const index = ordinal
      ? frames.findIndex(f => f.number === parseSmallNumber(ordinal))
      : next;
    if (!ordinal && /一镜到底|全程.{0,5}不切|全程长镜头/u.test(note)) {
      frames.slice(1).forEach(frame => result.set(frame, note));
      if (frames.length < 2) cutNotes.push(note);
      continue;
    }
    if (index < 1 || !frames[index]) {
      cutNotes.push(note);
      continue;
    }
    const target = frames[index];
    result.set(target, [result.get(target), note].filter(Boolean).join(" "));
    next = Math.max(next, index + 1);
  }
  return { result, cutNotes };
}

function repeatedBeat(a: Frame, b: Frame) {
  const clean = (text: string) => text.replace(/[\p{P}\s]/gu, "");
  const left = clean(a.caption),
    right = clean(b.caption);
  return (
    left &&
    right &&
    (left === right ||
      (Math.min(left.length, right.length) >= 8 &&
        (left.startsWith(right) || right.startsWith(left))))
  );
}

function transition(before: Frame, after: Frame) {
  if (!before.caption || !after.caption)
    return "切点待定，先补齐相邻画面的描述";
  if (before.url && before.url === after.url)
    return "同一张已采用图，是否换构图待定";
  if (repeatedBeat(before, after)) return "两张交代了同一个动作，切点待定";
  if (/翌日|次日|多年后|多年以前|回到今天/u.test(after.caption))
    return "建议用新时段的开场交代时间变化";
  if (/同一(?:个|处|间|扇|条)|仍从|机位不变/u.test(after.caption))
    return "建议沿用前图的方位，让观众看清同一处发生的变化";
  return (
    "建议" +
    cuts.hardCut.name +
    "，下一眼先看「" +
    focusOf(after.caption) +
    "」"
  );
}

function focusOf(caption: string) {
  const sentences = caption
    .split(/[。！？；\n]/u)
    .map(s => s.trim())
    .filter(Boolean);
  return (
    sentences.find(s =>
      /视线.{0,8}对上|目光.{0,6}相遇|两人.{0,6}对视/u.test(s)
    ) ??
    sentences.find(
      s =>
        /[递接拿抬望跑走送看转伸推拉开停亮落藏赶挥端放回举]|最左|最右/u.test(
          s
        ) &&
        !/^(?:机位|镜头|保持|沿用|用作者提供)|^(?:仍)?从[^，,]+(?:看|望|仰拍|俯拍)$/u.test(
          s
        )
    ) ??
    sentences[0] ??
    caption
  );
}

export function framePurpose(caption: string) {
  if (!caption) return "稿中尚无对应的画面描述";
  const event = focusOf(caption);
  if (/视线.{0,8}对上|目光.{0,6}相遇|两人.{0,6}对视/u.test(event))
    return "交代两人的视线关系 · " + event;
  if (/最左|最右/u.test(event)) return "辨认人物位置 · " + event;
  // Keep the event as well as its setting when the caption opens with a time or location.
  return caption.trim().replace(/[，,；;]$/u, "。");
}

/** Read one selected edition in manuscript order. Planning and candidate receipts never alter the cut. */
export function bookStoryboardSequence(
  chapters: readonly Chapter[],
  catalog: readonly CatalogShot[] = []
) {
  const shots: Shot[] = [];
  let previousNotes: string[] = [];
  for (const [chapterIndex, chapter] of chapters.entries()) {
    const document = readBookShotChapter({
      id: chapter.id ?? -(chapterIndex + 1),
      blocks: chapter.blocks,
    });
    const rows = (chapter.blocks.writingStyle ?? []).map((row, i) => ({
      ...row,
      text: document.texts[i],
    }));
    const first = chapter.blocks.shotTextOrigin?.shotNo ?? shots.length + 1;
    for (const [shotIndex, shot] of document.shots.entries()) {
      const members = rows
        .filter(row => document.nodes.get(row.id)?.shot === shot.moduleId)
        .flatMap(row => fieldRows(row));
      const placed = new Set<string>();
      const choices = catalog.find(
        s => s.chapterId === chapter.id && s.moduleId === shot.moduleId
      )?.choices;
      const slots = bookPictureSlots(members, shot.moduleId);
      const entries = slots.map((slot, index) => {
        if (slot.placed) placed.add(slot.placed.id);
        const image =
          slot.placed && shot.images.find(i => i.moduleId === slot.placed?.id);
        const candidates =
          choices?.filter(c =>
            c.sourceModuleIds?.some(id => slot.partIds.has(id))
          ) ?? [];
        const candidate = candidates.reduce<
          (typeof candidates)[number] | undefined
        >((best, c) => (!best || c.id > best.id ? c : best), undefined);
        const caption = narrativeCaption(slot.prompt);
        const beats = visualBookBeats(caption);
        const laterCaptions = slots
          .slice(index + 1)
          .map(later => narrativeCaption(later.prompt));
        const unassigned = beats
          .slice(1)
          .filter(
            beat => !laterCaptions.some(later => sameBookBeat(beat, later))
          );
        return {
          order: members.findIndex(r => r.id === slot.moduleId),
          frame: {
            id: slot.moduleId,
            number: slot.number,
            caption: beats.length > 1 ? beats[0] : caption,
            laterBeats: unassigned,
            url: image?.url,
            candidates: candidates.length,
            candidateUrl: candidate?.url,
            atFrame: image?.atFrame,
          },
        };
      });
      const unlinked: string[] = [];
      for (const image of shot.images) {
        if (image.videoUrl || placed.has(image.moduleId)) continue;
        if (slots.length) {
          unlinked.push(image.url);
          continue;
        }
        entries.push({
          order: members.findIndex(r => r.id === image.moduleId),
          frame: {
            id: image.moduleId,
            number: 0,
            caption: "",
            url: image.url,
            candidates: 0,
            candidateUrl: undefined,
            laterBeats: [],
            atFrame: image.atFrame,
          },
        });
      }
      const frames: Frame[] = entries
        .sort((a, b) => a.order - b.order)
        .map(e => e.frame);
      let free = Math.max(0, ...frames.map(f => f.number));
      for (const frame of frames) if (!frame.number) frame.number = ++free;
      const timing = shotDirections(shot.notes).timing.join("\n");
      for (const match of timing.matchAll(
        /第\s*([\d一二两三四五六七八九十]+)\s*[张幅]\s*(?:交代|说明|揭示|表现|呈现)[：:\s]*([^。；;\n]+?)(?=[，,]?\s*第\s*[\d一二两三四五六七八九十]+\s*[张幅]|[。；;\n]|$)/gu
      )) {
        const frame = frames.find(f => f.number === parseSmallNumber(match[1]));
        if (frame) frame.purpose = match[2].trim();
      }
      const notes = motionNotes(shot.notes);
      const { result: cues, cutNotes } = cueTargets(notes, frames);
      for (let i = 1; i < frames.length; i++) {
        const a = frames[i - 1],
          b = frames[i],
          given = cues.get(b);
        b.incoming = given ? "稿中切点 · " + given : transition(a, b);
        b.overlap = Boolean(repeatedBeat(a, b));
      }
      const prior = shots.at(-1);
      const bridge = [
        ...previousNotes.filter(n => /下(?:一|个)镜/u.test(n)),
        ...notes.filter(n => /上一镜/u.test(n)),
      ].join(" ");
      const incoming = !prior
        ? undefined
        : bridge
          ? "稿中衔接 · " + bridge
          : prior.frames.length && frames.length
            ? transition(prior.frames.at(-1)!, frames[0])
            : "镜间切点待定";
      shots.push({
        id: shot.id,
        number: first + shotIndex,
        title: shot.title,
        frames,
        incoming,
        cutNotes,
        unlinked,
      });
      previousNotes = notes;
    }
  }
  const frames = shots.flatMap(s => s.frames);
  return {
    shots,
    frameCount: frames.length,
    placedCount: frames.filter(f => f.url).length,
  };
}

export type BookStoryboardSequence = ReturnType<typeof bookStoryboardSequence>;

export function frameStatus(frame: Frame) {
  return frame.url
    ? "已放入稿件"
    : frame.candidates
      ? "有候选，待采用"
      : "待配图";
}

export function storyboardSequenceRequest(text: string) {
  const instruction = text.replace(/(?:已经|已)?(?:生成|渲染)(?:好|过|完)?的/gu, "");
  if (
    /生成|渲染|重新制作|改成|改为|改一下|调整|替换|删除|写入|保存|(?:帮我|直接)(?:剪|改)|(?:增加|添加|删减|新增)|(?:加|删)(?:一个|一张|一镜)/u.test(
      instruction
    )
  )
    return false;
  return /(?:分镜|镜头|画面)脉络|(?:几|多少)(?:个)?镜(?:头)?|(?:每(?:个镜头|一?[张幅](?:图|画面)?|镜)|(?:图像|图片|画面|镜头|图).{0,8}分别).{0,25}(?:交代|讲了|表达)|(?:图像|图片|画面|镜头|\d+\s*镜).{0,16}(?:怎么|如何|的)(?:切换|衔接|切镜)|(?:分析|梳理|看看).{0,15}(?:镜头|图片|画面).{0,10}(?:顺序|切换|衔接)|(?:分析|梳理)\s*第?\s*[\d一二两三四五六七八九十]+\s*镜(?:的画面)?[。？?\s]*$/u.test(
    text
  );
}

export function storyboardSequenceShotNumber(text: string) {
  const number = /(?:第\s*)?([\d一二两三四五六七八九十]+)\s*镜/u.exec(text)?.[1];
  return number ? parseSmallNumber(number) ?? undefined : undefined;
}

export function storyboardSequenceText(
  sequence: BookStoryboardSequence,
  shotNo?: number
) {
  const selected =
    shotNo === undefined
      ? sequence.shots
      : sequence.shots.filter(s => s.number === shotNo);
  const summary = `当前分镜共 ${sequence.shots.length} 镜、${sequence.frameCount} 个画面位置，其中 ${sequence.placedCount} 个图位已有配图。`;
  if (!selected.length)
    return summary + (shotNo ? ` 当前稿件没有第 ${shotNo} 镜。` : "");
  return [
    summary,
    ...selected.map(s =>
      [
        `第 ${String(s.number).padStart(2, "0")} 镜《${s.title}》 · ${s.frames.length} 个画面`,
        s.incoming && "接上一镜 · " + s.incoming,
        ...s.frames.map(f =>
          [
            `第 ${f.number} 张（${frameStatus(f)}）${f.purpose ?? framePurpose(f.caption)}`,
            f.incoming && "接前图 · " + f.incoming,
            f.laterBeats?.length && "同段后续动作 · " + f.laterBeats.join(""),
            f.overlap && f.incoming?.startsWith("稿中") && "相邻两张的叙事有重叠",
          ]
            .filter(Boolean)
            .join("\n")
        ),
        ...s.cutNotes.map(note => "稿中调度 · " + note),
        s.unlinked.length &&
          `另有 ${s.unlinked.length} 张随镜插图，具体图位待核对。`,
      ]
        .filter(Boolean)
        .join("\n")
    ),
  ].join("\n\n");
}
