import type { ShotSoundKind, ShotSoundSettings } from "@shared/bookShotSound";
import { createContext } from "react";

/** Text a row shows right now, including edits the user has not committed yet. */
export type VisibleSoundDraft = { narration?: string; sound?: string };

/** Supplied only for rows belonging to the editable manuscript shown in the video editor. */
export const VideoShotSoundContext = createContext<
  ((shotNo: number | "all", draft?: VisibleSoundDraft) => void) | null
>(null);

export type SoundOrderRow = {
  chapterId?: number;
  moduleId: string;
  shotNo: number;
  kind: ShotSoundKind;
  edits: ShotSoundSettings;
};
export type SoundSelection = {
  chapterId?: number;
  moduleId: string;
  shotNo: number;
  hasDialogue: boolean;
  hasSfx?: boolean;
  silentMusic?: boolean;
};
export const confirmsShotSound = (text: string) =>
  /^(?:确定|确认)(?:提交|开始|生成|渲染)?(?:声音|音频|音效)?(?:渲染|生成)?[。！!]?$/u.test(
    text.trim()
  );
const cancel =
  /^(?:取消|先不(?:渲染|生成)|取消(?:声音|音频|音效)?(?:渲染|生成))[。！!]?$/u;
const music = /配乐|音乐|伴奏/u,
  sfx = /音效|声效|拟音|环境声|环境音|现场声/u,
  voice = /配音|旁白|朗读|男声|女声/u;
const request = /生成|制作|一键|渲染|重做|重配|做.{0,5}(?:配乐|配音|音效)|补.{0,8}音效|配上/u;
export const isShotSoundRequest = (text: string) =>
  (music.test(text) || sfx.test(text) || voice.test(text)) &&
  request.test(text) &&
  !/视频.{0,4}(?:渲染|生成)|生成.{0,4}视频/u.test(text);
export const isShotSoundUpdate = (text: string) =>
  !/改图|生成.{0,4}(?:图|视频)|渲染.{0,4}(?:图|视频)/u.test(text) &&
  (music.test(text) ||
    sfx.test(text) ||
    voice.test(text) ||
    /钢琴|弦乐|鼓点|管弦|节奏|语速|台词|克制|轻柔|舒缓|紧张|慢一点|快一点|秒(?:开始|结束)|换成.{1,8}乐器|重新报价/u.test(
      text
    ));
const chinese = (raw: string) => {
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  const digits = "零一二三四五六七八九",
    parts = raw.replace("两", "二").split("十");
  if (parts.length === 1) return digits.indexOf(parts[0]);
  return (
    (parts[0] ? digits.indexOf(parts[0]) : 1) * 10 +
    (parts[1] ? digits.indexOf(parts[1]) : 0)
  );
};
const num = "(\\d+(?:\\.\\d+)?|[零一二三四五六七八九十两]+)";
const seconds = (match: RegExpMatchArray | null) =>
  match ? Math.round(chinese(match[1]) * 30) : undefined;

export function changeSoundOrder(
  text: string,
  available: SoundSelection[],
  previous: SoundOrderRow[],
  buttonShot?: number | "all"
) {
  const shot = text.match(new RegExp("第?\\s*" + num + "\\s*镜(?:头)?", "u"));
  const number =
    typeof buttonShot === "number"
      ? buttonShot
      : shot
        ? chinese(shot[1])
        : undefined;
  const all =
    buttonShot === "all" || /全片|全部|整(?:张表|个视频|部影片)/u.test(text);
  const selection =
    number != null
      ? available.filter(row => row.shotNo === number)
      : all || !previous.length
        ? available
        : available.filter(row =>
            previous.some(
              p => p.moduleId === row.moduleId && p.chapterId === row.chapterId
            )
          );
  if (!selection.length) throw new Error("当前分镜表里没有找到这个镜头。");
  const hasMusic = music.test(text);
  const hasSfxWord = sfx.test(text);
  const hasVoice = voice.test(text) || /语速|台词/u.test(text);
  const explicitTracks: ShotSoundKind[] = [
    ...(hasMusic ? (["music"] as const) : []),
    ...(hasSfxWord ? (["sfx"] as const) : []),
    ...(hasVoice ? (["narration"] as const) : []),
  ];
  const tracks: ShotSoundKind[] = explicitTracks.length
    ? explicitTracks
    : /钢琴|弦乐|鼓点|管弦|克制|舒缓/u.test(text)
      ? ["music"]
      : !isShotSoundRequest(text) && previous.length
        ? [...new Set(previous.map(row => row.kind))]
        : ["music", "sfx", "narration"];
  let rows = previous.map(row => ({ ...row, edits: { ...row.edits } }));
  if (
    buttonShot !== undefined ||
    ((number != null || all) && isShotSoundRequest(text))
  )
    rows = [];
  if (/只(?:要|生成|做|保留|渲染|用)/u.test(text) && tracks.length === 1)
    rows = rows.filter(
      r =>
        !selection.some(s => s.moduleId === r.moduleId) ||
        tracks.includes(r.kind)
    );
  const speech =
    text.match(
      /(?:台词|配音文[案字]|旁白)(?:内容|文字)?(?:改成|换成|改为|改作|写成|[：:])\s*[：:]?\s*[“「"]([^”」"\n]+)[”」"]/u
    ) ??
    text.match(
      /(?:台词|配音文[案字]|旁白)(?:内容|文字)?(?:改成|改为|[：:])[：:]?(?!\s*(?:男声|女声))\s*([^，；;\n]+)/u
    );
  const direction = speech ? text.replace(speech[0], "旁白") : text;
  const clauses = direction.split(
    /[，,；;。\n]|(?:并且|然后)|(?:，?同时)(?=配乐|音乐|音效|配音|旁白)|和(?=(?:旁白|配音|音乐|配乐|音效)(?:改|换|从|在|用|第))/u
  );
  for (const target of selection) {
    let active: ShotSoundKind[] = tracks;
    for (const part of clauses.map(value => value.trim()).filter(Boolean)) {
      if (voice.test(part) && !music.test(part) && !sfx.test(part))
        active = ["narration"];
      else if (sfx.test(part) && !music.test(part) && !voice.test(part))
        active = ["sfx"];
      else if (music.test(part) && !voice.test(part) && !sfx.test(part))
        active = ["music"];
      for (const kind of active) {
        let row = rows.find(
          r =>
            r.chapterId === target.chapterId &&
            r.moduleId === target.moduleId &&
            r.kind === kind
        );
        if (kind === "music" && target.silentMusic && tracks.length > 1 && !row)
          continue;
        if (kind === "sfx" && !target.hasSfx && tracks.length > 1 && !row)
          continue;
        if (
          kind === "narration" &&
          !target.hasDialogue &&
          !speech &&
          !row &&
          tracks.length > 1
        )
          continue;
        if (!row) {
          row = {
            chapterId: target.chapterId,
            moduleId: target.moduleId,
            shotNo: target.shotNo,
            kind,
            edits: {},
          };
          rows.push(row);
        }
        const edits = row.edits;
        const range = part.match(
          new RegExp(
            "第?\\s*" +
              num +
              "\\s*秒?\\s*(?:到|至|[-–~])\\s*第?\\s*" +
              num +
              "\\s*秒",
            "u"
          )
        );
        const start =
          seconds(
            part.match(
              new RegExp(
                "(?:从|起点.{0,3}|开始时间.{0,3})\\s*第?\\s*" + num + "\\s*秒",
                "u"
              )
            )
          ) ??
          seconds(
            part.match(
              new RegExp(
                "第?\\s*" + num + "\\s*秒(?:时)?(?:开始|进入|开口|响起|起)",
                "u"
              )
            )
          );
        const end =
          seconds(
            part.match(
              new RegExp(
                "(?:到|至|结束时间.{0,3})\\s*第?\\s*" + num + "\\s*秒",
                "u"
              )
            )
          ) ??
          seconds(
            part.match(
              new RegExp(
                "第?\\s*" + num + "\\s*秒(?:时)?(?:结束|收住|停止|退尽|散尽)",
                "u"
              )
            )
          );
        if (range || start != null)
          edits.startFrame = range ? Math.round(chinese(range[1]) * 30) : start;
        if (range || end != null)
          edits.endFrame = range ? Math.round(chinese(range[2]) * 30) : end;
        if (kind === "music" || kind === "sfx") {
          const note = part
            .replace(/第?\s*[\d零一二三四五六七八九十两]+\s*镜(?:头)?/gu, "")
            .replace(
              /(?:一键|生成|制作|渲染|补齐|配乐、?音效和配音|配乐和配音|配音和配乐|重新报价)/gu,
              ""
            )
            // Timing belongs in startFrame/endFrame, never in the music/sfx brief.
            .replace(
              /(?:从\s*)?第?\s*[\d零一二三四五六七八九十两.]+\s*秒(?:开始|起|进入|响起|结束|收住|停止|退尽|散尽|前)?/gu,
              ""
            )
            .replace(/(?:到|至|[-–~])/gu, "")
            .replace(/^[的了吧，,；;。\s]+/u, "")
            .trim();
          const stopWords =
            kind === "sfx"
              ? /^(?:音效|声效|环境声|环境音|现场声|补|和|的|了|全片|按当前分镜表|开始|起|进入|响起|只做|只要|只)$/u
              : /^(?:配乐|音乐|和|的|了|全片|按当前分镜表|开始|起|进入|只做|只要|只)$/u;
          if (note && !stopWords.test(note))
            edits.intent = /换成|改成|改为|不要之前/u.test(note)
              ? note
              : [...new Set([edits.intent, note].filter(Boolean))].join("；");
        } else {
          if (speech) edits.spokenText = speech[1].trim();
          if (/男声|女声/u.test(part))
            edits.voice = part.includes("女声") ? "female" : "male";
          const rate = part.match(/(\d+(?:\.\d+)?)\s*倍/u);
          if (rate) edits.speed = Number(rate[1]);
          else if (/慢一点|慢一些|慢点/u.test(part)) edits.speed = 0.9;
          else if (/快一点|快一些|快点/u.test(part)) edits.speed = 1.1;
        }
      }
    }
  }
  return rows;
}

type ChatRequest = {
  storyId: number;
  text: string;
  quoteId?: string;
  buttonShot?: number | "all";
  draft?: VisibleSoundDraft;
};
export function sendShotSoundChat(detail: ChatRequest) {
  return !window.dispatchEvent(
    new CustomEvent("dt:shot-sound-chat", { detail, cancelable: true })
  );
}
export function listenShotSoundChat(handler: (detail: ChatRequest) => boolean) {
  const listener = (raw: Event) => {
    const event = raw as CustomEvent<ChatRequest>;
    if (!event.defaultPrevented && handler(event.detail))
      event.preventDefault();
  };
  window.addEventListener("dt:shot-sound-chat", listener);
  return () => window.removeEventListener("dt:shot-sound-chat", listener);
}
export const cancelsShotSound = (text: string) => cancel.test(text.trim());
