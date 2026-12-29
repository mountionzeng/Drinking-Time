/** Work-scoped commands, shared by UI routing and server persistence.
 * Keep this tiny: chat routing must not import the emotion taxonomy or analyze a person. */
export type CreationEmotionCommand =
  | { action: "adjust"; shotNo?: number; medium?: "text" | "art" | "music"; style: "restrained" | "direct" | "space"; explicitScope: boolean }
  | { action: "direct"; shotNo?: number; medium: "text" | "art" | "music"; direction: string }
  | { action: "set"; shotNo?: number; raw: string }
  | { action: "show"; shotNo?: number };
export function parseCreationEmotionChat(
  message: string
): CreationEmotionCommand | null {
  const text = message.trim();
  const target = String.raw`(?:(?:这个|这部)?(?:作品|故事|影片)|第(\d+)镜)`;
  const set = text.match(
    new RegExp(
      String.raw`^(?:请)?(?:把|将|我希望)?${target}(?:的)?(?:情绪|氛围)(?:设为|改为|改成|设置为|是|[：:])\s*[：:]?\s*([\s\S]+)$`,
      "u"
    )
  );
  if (set)
    return {
      action: "set",
      ...(set[1] ? { shotNo: Number(set[1]) } : {}),
      raw: set[2].trim(),
    };
  const feedback = text.match(
    new RegExp(
      String.raw`^(?:请)?(?:把|将|我希望)?${target}(?:的)?(文字|画面|音乐)(?:的)?(?:情绪表达|表达方式|表现手法|表达手法)(?:设为|改为|改成|设置为|[：:])\s*[：:]?\s*(\S[\s\S]*)$`,
      "u"
    )
  );
  if (feedback)
    return {
      action: "direct",
      ...(feedback[1] ? { shotNo: Number(feedback[1]) } : {}),
      medium: feedback[2] === "文字" ? "text" : feedback[2] === "画面" ? "art" : "music",
      direction: feedback[3].replace(/^恢复默认[。.]?$/u, ""),
    };
  const adjustment = text.match(
    /^(?:(?:这部|这个)?(作品|故事|影片)|第(\d+)镜)?(?:的)?(文字|文案|画面|图片|音乐|配乐)?(?:太(?:煽情|直白|满|克制|含蓄|平淡)了[，,。 ]*)?(?:我希望|我想要|我想|请)?(?:再|更|再更)?(含蓄|克制|收敛|直接|直白|强烈|多留白|多留点白|留白)(?:一些|一点|点|些)?[。！!]?$/u
  );
  if (adjustment && (adjustment[1] || adjustment[2] || adjustment[3] || /^太.+了/u.test(text))) {
    const [, work, shot, subject, tone] = adjustment;
    return {
      action: "adjust",
      explicitScope: Boolean(work || shot),
      ...(shot ? { shotNo: Number(shot) } : {}),
      medium: !subject ? undefined : /文字|文案/u.test(subject) ? "text" : /音乐|配乐/u.test(subject) ? "music" : "art",
      style: /直接|直白|强烈/u.test(tone) ? "direct" : tone.includes("白") ? "space" : "restrained",
    };
  }
  const show = text.match(
    new RegExp(
      String.raw`^(?:查看|显示|看看)${target}(?:的)?情绪(?:设定|历史)?[。？?]?$`,
      "u"
    )
  );
  return show
    ? { action: "show", ...(show[1] ? { shotNo: Number(show[1]) } : {}) }
    : null;
}
