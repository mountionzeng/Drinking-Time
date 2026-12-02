import {
  bookBlockNumbers,
  chineseBookNumber,
} from "@shared/bookBlockNumbering";
import { bookPictureSlots } from "@shared/bookShotActions";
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
type Request = { shot?: string; picture?: string; description?: string };
export type BookShotPictureTarget = Request & {
  storyId: number;
  accountId: number;
  action: string;
  basis?: string;
  origin?: string;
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
  return {
    ...target,
    basis,
    origin,
    description: first && pictureChatRequest(first.content)?.description,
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
  const { shot: shotNumber, picture: pictureNumber } = request;
  const candidates = shotNumber
    ? shots.filter(s => matchesBookOrdinal(shotNumber, s.number))
    : shots;
  if (!request.shot && candidates.length > 1)
    return {
      basis,
      pick: 0,
      reply:
        "想先做第几镜的图？也可以直接回复「第几镜第几张」。\n" +
        shots
          .map(s => "第 " + s.number + " 镜 · " + s.row.text.split("\n")[0])
          .join("\n"),
    };
  if (candidates.length !== 1)
    return { basis, pick:0, reply: "这份分镜里找不到对应的镜头，请重新说一次镜号。" };
  const shot = candidates[0];
  const slots = bookPictureSlots(shot.rows, shot.row.id);
  if (!request.picture && slots.length > 1)
    return {
      basis,
      pick: shot.number,
      reply:
        "第 " +
        shot.number +
        " 镜想先做哪张？\n" +
        slots.map(p => "第 " + p.number + " 张 · " + p.prompt).join("\n"),
    };
  const pictures = pictureNumber
    ? slots.filter(p => matchesBookOrdinal(pictureNumber, p.number))
    : slots;
  if (request.picture && pictures.length !== 1)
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
    chapterId: shot.chapterId,
    originTrialId: shot.originTrialId,
  };
}
