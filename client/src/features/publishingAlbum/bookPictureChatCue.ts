import {
  bookBlockNumbers,
  chineseBookNumber,
} from "@shared/bookBlockNumbering";
import { bookPictureAddRequest, bookPictureSlots, bookPictureSplitRequest, maxExtraBookPictures } from "@shared/bookShotActions";
import { writingModuleTexts } from "@shared/bookWritingStyle";
import { selectionContentFingerprint } from "@shared/selectionContext";
import type { ManuscriptContent } from "@shared/bookWorkflow";
import { shotCueSourceKey } from "./savedShotCue";

type Chapter = {
  id?: number;
  blocks: Pick<
    ManuscriptContent["blocks"],
    "body" | "writingStyle" | "shotTextOrigin"
  >;
};
type Request = { shot?: string; picture?: string; description?: string; extraPictures?: number };
export type BookPicturePlacement = {
  chapterId: number;
  shotId: string;
  title: string;
  pictureModuleId: string;
  shotNo: number;
  number: number;
  revision: number;
  sourceKey?: string;
  pendingDraft?: boolean;
  workingChapterId?: number;
};
export type BookShotPictureTarget = Request & {
  storyId: number;
  accountId: number;
  action: string;
  basis?: string;
  origin?: string;
  focusedCue?: {chapterId: number; moduleId: string};
  edition?: {version: string; reading: string};
  placement?: (target: BookPicturePlacement | string) => void;
};
const number = "([0-9一二两三四五六七八九十百零]+)";
const shotAndPicture = new RegExp(
  "^第?\\s*" +
    number +
    "\\s*镜(?:头)?\\s*(?:的)?\\s*(?:第?\\s*" +
    number +
    "\\s*[张幅])?\\s*(?:图片|图像|画面|图)?$",
  "u"
);
export const matchesBookOrdinal = (requested: string, n: number) =>
  Number(requested) === n ||
  chineseBookNumber(n) === requested.replace("两", "二");

export function pictureChatRequest(text: string): Request | undefined {
  const addition = extraPictureRequest(text);
  if (addition) return addition;
  const separator = text.search(/[：:]/u);
  const head = separator < 0 ? text : text.slice(0, separator);
  const description = separator < 0 ? "" : text.slice(separator + 1).trim();
  const command = head
    .trim()
    .replace(/^(?:请帮我|请|帮我)\s*/u, "")
    .replace(/[吧。！!]+$/u, "")
    .trim();
  if (
    /^(?:打开|开始|调出)?(?:文字生成图片|文字生图|文生图|文字转图片|生成图片|制作图片|生成画面|出图|把这段文字生成图片)$/u.test(
      command
    )
  )
    return description ? { description } : {};
  const action = /^(?:先做|制作|准备|渲染|重新生成|生成|打开|画)\s*(.+)$/u.exec(
    command
  );
  const afterShot =
    /^(?:把|将)?\s*(.+?)(?:渲染成(?:画面|图片|图像)|生成图片|出图)$/u.exec(
      command
    );
  const words =
    afterShot?.[1] ??
    (action && /[张幅]|图片|图像|画面|图$/u.test(action[1]) ? action[1] : "");
  if (!words) return;
  const target = shotAndPicture.exec(words.trim());
  if (target)
    return {
      shot: target[1],
      picture: target[2],
      description: description || undefined,
    };
}

function extraPictureRequest(text: string): Request | undefined {
  if (/(?:不要|不用|不需要|无需|不想|别|取消|暂缓).{0,8}(?:加|补|配|拆|分成)|(?:参考图|候选)/u.test(text)) return;
  // Leave existing commands with authored captions to the manuscript editor.
  if (bookPictureAddRequest(text)?.description || bookPictureSplitRequest(text)?.some(Boolean)) return;
  const add = /(?:增加|添加|加|补充|补|多配|配上|配(?=\s*[0-9一两二三四五六七八九几])|多放)\s*([0-9零一两二三四五六七八九十百]+|几|多)?\s*[张幅]?\s*(?:图片|图像|插图|画面|图)(?:数量)?(?=$|[\s，。；！？、：:,;!?]|吧|吗|就|来|以便)/u.exec(text.trim());
  const split = /(?:拆成|拆为|分成|分为)\s*([0-9零一两二三四五六七八九十百]+|几|多)\s*[张幅](?:图片|插图|画面|图)?/u.exec(text);
  const insufficient = /一张图.{0,10}(?:(?:讲|说|交代|表现|画)不(?:清|完|下)|(?:没办法|不能|无法).{0,12}(?:交代|讲|说|表现))/u.test(text);
  if (!add && !split && !insufficient) return;
  const quantity = (add ?? split)?.[1];
  let extraPictures = 0;
  if (quantity && !["几","多"].includes(quantity)) {
    const n = /^\d+$/u.test(quantity) ? Number(quantity) :
      Array.from({length:100}, (_,i)=>i+1).find(i=>matchesBookOrdinal(quantity,i)) ?? Infinity;
    extraPictures = add ? n : n - 1;
    if (extraPictures <= 0) return;
  }
  const shot = new RegExp("第?\\s*"+number+"\\s*镜","u").exec(text)?.[1];
  const picture = new RegExp("第\\s*"+number+"\\s*[张幅]","u").exec(text)?.[1];
  return {shot, picture, extraPictures};
}

// The prompt stays in the original user turn. Only the current edition and shot selection travel in the receipt ID.
export function pictureChatAnswer(
  text: string,
  messages: readonly { id: string; role: string; content: string }[]
) {
  const latest = messages.at(-1);
  if (latest?.role !== "assistant" || !latest.id.startsWith("book-draw|"))
    return;
  const [, basis, shot, origin] = latest.id.split("|");
  const answer = text
    .trim()
    .replace(/^(?:先做|选|用)\s*/u, "")
    .replace(/[吧。！!]+$/u, "");
  const scoped = shotAndPicture.exec(answer);
  const ordinal =
    /^第?\s*([0-9一二两三四五六七八九十百零]+)\s*(张|幅|镜)?(?:图)?$/u.exec(
      answer
    );
  let target: Request | undefined;
  if (scoped) target = { shot: scoped[1], picture: scoped[2] };
  else if (
    ordinal &&
    shot === "0" &&
    ordinal[2] !== "张" &&
    ordinal[2] !== "幅"
  )
    target = { shot: ordinal[1] };
  else if (ordinal && shot !== "0" && ordinal[2] !== "镜")
    target = { shot, picture: ordinal[1] };
  if (!target) return;
  const first = messages.find(
    row => row.role === "user" && row.id === "book-production:" + origin
  );
  const original = first && pictureChatRequest(first.content);
  return {
    ...target,
    basis,
    origin,
    description: original?.description,
    extraPictures: original?.extraPictures,
  };
}

export function resolvePictureChat(
  chapters: readonly Chapter[],
  scope: string,
  request: BookShotPictureTarget
) {
  let preceding = 0;
  const allShots = chapters.flatMap(({ blocks, id }) => {
    const style = blocks.writingStyle ?? [];
    const texts = writingModuleTexts(blocks.body, style);
    const rows = style.map((row, i) => ({ ...row, text: texts[i] }));
    const origin = blocks.shotTextOrigin;
    const numbers = bookBlockNumbers(
      style,
      origin ? (origin.shotNo ?? 1) - 1 : preceding
    );
    const owners = rows.filter(r => r.format === "shot");
    if (!origin) preceding += owners.length;
    return owners.map(row => ({
      row,
      rows,
      number: numbers.get(row.id)!.shotNumber!,
      chapterId: id,
      originTrialId: origin?.trialId,
      shotDraft: Boolean(origin),
    }));
  });
  // A full edition may also contain alternate single-shot drafts with the same on-screen number.
  const primaryNumbers = new Set(
    allShots.filter(s => !s.shotDraft).map(s => s.number)
  );
  const shots = allShots.filter(
    s => !s.shotDraft || !primaryNumbers.has(s.number)
  );
  const basis = selectionContentFingerprint(
    JSON.stringify([
      scope,
      chapters.map(c => [
        c.id,
        c.blocks.shotTextOrigin?.trialId,
        c.blocks.body,
        c.blocks.writingStyle,
      ]),
    ])
  );
  if (request.basis && request.basis !== basis)
    return { reply: "分镜已切换或修改，请重新指定要制作的镜头。" };
  if (!shots.length) return { reply: "这份分镜还没有镜头。" };
  if (request.extraPictures !== undefined && request.extraPictures > maxExtraBookPictures)
    return { reply: "每次可以增加 1 到 8 张图，请指定这次要补几张。" };
  const cue = request.extraPictures !== undefined && !request.basis ? request.focusedCue : undefined;
  const focus = cue && shots.find(s => s.chapterId === cue.chapterId &&
      (!request.shot || matchesBookOrdinal(request.shot,s.number)) &&
      s.rows.some(row=>row.id===cue.moduleId && row.parentId===s.row.id));
  const focusedSlot = focus && bookPictureSlots(focus.rows,focus.row.id).find(p=>p.moduleId===cue?.moduleId);
  const shotNumber = request.shot ?? (focus && focusedSlot ? String(focus.number) : undefined);
  const pictureNumber = request.picture ?? (focusedSlot ? String(focusedSlot.number) : undefined);
  const candidates = shotNumber
    ? shots.filter(s => matchesBookOrdinal(shotNumber, s.number))
    : shots;
  if (!shotNumber && candidates.length > 1)
    return {
      basis,
      pick: 0,
      reply:
        (request.extraPictures !== undefined ? "想给哪一镜的文字增加配图？" : "想先做第几镜的图？") + "也可以直接回复「第几镜第几张」。\n" +
        shots
          .map(s => "第 " + s.number + " 镜 · " + s.row.text.split("\n")[0])
          .join("\n"),
    };
  if (candidates.length !== 1)
    return { basis, pick:0, reply: "这份分镜里找不到对应的镜头，请重新说一次镜号。" };
  const shot = candidates[0];
  const slots = bookPictureSlots(shot.rows, shot.row.id);
  if (!pictureNumber && slots.length > 1)
    return {
      basis,
      pick: shot.number,
      reply:
        "第 " +
        shot.number +
        (request.extraPictures !== undefined ? " 镜，想给哪一段增加配图？\n" : " 镜想先做哪张？\n") +
        slots.map(p => "第 " + p.number + " 张 · " + p.prompt).join("\n"),
    };
  const pictures = pictureNumber
    ? slots.filter(p => matchesBookOrdinal(pictureNumber, p.number))
    : slots;
  if (pictures.length > 1)
    return { reply: "本镜有多个同号图位，请回到分镜稿按画面描述选择。" };
  if (pictureNumber && pictures.length !== 1)
    return {
      basis,
      pick: shot.number,
      reply:
        "第 " +
        shot.number +
        " 镜没有这张图。" +
        (slots.length
          ? "可以选 " +
            slots.map(p => "第 " + p.number + " 张").join("、") +
            "。"
          : "请先补充分镜画面。"),
    };
  const moduleId = pictures[0]?.moduleId ?? shot.row.id;
  if (!moduleId || shot.rows.filter(r => r.id === moduleId).length !== 1 || shot.rows.filter(r => r.id === shot.row.id).length !== 1)
    return { reply: "镜头或图位缺少唯一标识，请回到分镜稿重新选择。" };
  const sourceKey = shotCueSourceKey(
    shot.rows,
    shot.rows.findIndex(row => row.id === moduleId),
    "image"
  );
  if (!sourceKey)
    return { reply: "这镜还没有画面描述，请先在分镜里添加画面。" };
  return {
    moduleId,
    sourceKey,
    shotId: shot.row.id,
    title: shot.row.text,
    shotNo: shot.number,
    number: pictures[0]?.number,
    chapterId: shot.chapterId,
    originTrialId: shot.originTrialId,
  };
}
