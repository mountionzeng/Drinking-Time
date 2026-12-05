import { competingWorkFormats, needsFilmSubject, requestsStoryFilm } from "./creativeConversation";

export type WorkFormat = "illustrated" | "video";
type Intent = { format: WorkFormat; selectionOnly: boolean };

const formatName = "(图文(?:版|稿)?|文字版|分镜版|视频版|短视频|视频|短片|纪录片|影片)";
const navigation = new RegExp(
  "^(?:这次|现在|那就)?(?:我(?:想要|想|要|选|决定))?(?:请)?(?:帮我)?(?:切换到|切换成|切回|切到|打开|选择|选|改用|改成|换成|还是用|用)?(?:书的|视频的)?" +
    formatName +
    "(?:吧|好了)?$",
  "u"
);
const prefix =
  /^(?:这次|现在|那就|接下来)?(?:(?:我(?:们)?|咱们)?(?:更|只)?(?:想要|想|要|希望|准备|打算|决定)|改为|还是|请你?|帮我)?(?:先|只|就)?(?:帮我)?/u;
const statedForm = new RegExp("^(?:用|以)?" + formatName + "(?:的形式|的方式)(.*)$", "u");
const illustrated =
  /^(?:(?:把|将|用|根据)[^，,。！？\n]{1,80}?)?(?:制作|生成|创作|整理|改写|改编|改|做|写|发)(?:成|为|出)?(?:一?[个篇条份组])?(?:(?:小红书|公众号|朋友圈)(?:的)?)?(?:图文(?:稿|版|故事|文章)?|文字版)/u;
const video =
  /^(?:做成?|制作|生成|剪成?|拍|发)(?:一?[条个段支])?(?:发(?:到)?朋友圈的)?(?:短视频|短片|视频)(?:(?:发到?|到)朋友圈)?$/u;
const image =
  /^(?:(?:发|做|生成|画)(?:一?张(?:图|照片|插画)|单图)(?:(?:的|到|发到?)?朋友圈)?|(?:在)?朋友圈发(?:一?张(?:图|照片|插画)|单图))$/u;
const artRequest = (message: string) =>
  message
    .trim()
    .replace(/[吧。！!\s]+$/u, "")
    .replace(prefix, "");

/** A single illustration can guide art direction without selecting a manuscript. */
export const requestsSingleArtwork = (message: string) => image.test(artRequest(message));

export function workFormatIntent(message: string): Intent | undefined {
  const text = message.trim().replace(/[。.!！\s]+$/u, "");
  const words = text.replace(/[“「『"][^”」』"]*[”」』"]/gu, "…");
  if (
    !words ||
    /^(?:如果|假如|假设|要是|听说|据说)|(?:还没决定|还没想好|没想好|不确定)|(?:[?？]|怎么样|好不好)$|第\s*[0-9零一二三四五六七八九十]+\s*(?:镜|张)|这(?:张图|一?帧|个镜头)|首尾帧|图生视频|[#＃]\s*\d+/u.test(
      words
    )
  )
    return;
  // An explicit correction can name the rejected medium before the actual choice.
  const correction = /[，,。]\s*(?:不对|算了|改主意了|我改主意了)[，,。\s]*(.+)$/u.exec(words);
  const choice = (correction?.[1] ?? words).replace(
    /^(?:我(?:们)?)?(?:先)?(?:不想(?:做)?|不要(?:做)?|不做|不用)(?:图文(?:版)?|文字版|(?:短)?视频|短片)了?[，,]\s*/u,
    ""
  );
  const direct = navigation.exec(choice);
  if (direct)
    return { format: /图文|文字/u.test(direct[1]) ? "illustrated" : "video", selectionOnly: true };
  if (competingWorkFormats(choice)) return;
  const first = choice.split(/[，,。！!；;\n]/u, 1)[0];
  const normalized = artRequest(first);
  const form = statedForm.exec(normalized);
  if (form && (!form[2] || /^(?:来)?(?:讲|记录|呈现|分享|发布|整理|展示)/u.test(form[2]))) {
    return {
      format: /图文|文字/u.test(form[1]) ? "illustrated" : "video",
      selectionOnly: !form[2] && first === choice,
    };
  }
  const post = illustrated.exec(normalized);
  const rest = post ? normalized.slice(post[0].length) : "";
  if (post && (!rest || /^(?:发|给|用|关于)/u.test(rest))) {
    return { format: "illustrated", selectionOnly: !rest && first === choice };
  }
  if (video.test(normalized) || requestsStoryFilm(choice) || requestsStoryFilm(normalized)) {
    return {
      format: "video",
      selectionOnly: first === choice && (video.test(normalized) || needsFilmSubject(choice)),
    };
  }
}
