import { z } from "zod";
import { inlineChatParts } from "./inlineChatImages";

export const shotFilmRequest = z.object({
  storyId: z.number().int().positive(),
  chapterId: z.number().int().positive().optional(),
  shotNo: z.number().int().positive(),
  mode: z.enum(["color", "coverage"]),
  instruction: z.string().trim().min(1).max(1200),
  imageIds: z.array(z.number().int().positive()).max(2),
});
export type ShotFilmRequest = z.infer<typeof shotFilmRequest>;

export function requestedShotFilms(raw: string) {
  let text: string;
  try {
    text = inlineChatParts(raw)
      .map(p => (p.imageId ? " #" + p.imageId + " " : p.text))
      .join("");
  } catch {
    return [];
  }
  if (
    !/视频|渲染成片/u.test(text) ||
    /(?:不要|不必|先不|别)(?:再)?(?:生成|渲染|做)|(?:如何|为什么)|[?？]/u.test(
      text
    )
  )
    return [];
  const markers = [
    ...text.matchAll(/(?:第\s*)?(?<!\d)(\d{1,3})\s*(?:的\s*)?镜(?:头)?/gu),
  ];
  const requests: Omit<ShotFilmRequest, "storyId" | "chapterId">[] = [];
  markers.forEach((match, index) => {
    const line =
      markers.length === 1
        ? text
        : text.slice(match.index, markers[index + 1]?.index);
    const mode = /黑白.{0,65}(?:彩色|上色|显色)/u.test(line)
      ? "color"
      : /特写|近景切换/u.test(line)
        ? "coverage"
        : undefined;
    if (!mode || !Number(match[1])) return;
    const ids = [
      ...new Set([...line.matchAll(/#\s*(\d+)/gu)].map(m => Number(m[1]))),
    ];
    requests.push({
      mode,
      shotNo: Number(match[1]),
      instruction: line.trim(),
      imageIds: ids,
    });
  });
  return requests;
}

// Each generated segment has its own action and framing. The cut between them is made in editing.
export function coverageDirections(instruction: string, picture: string) {
  const requested = instruction
    .replace(/^.*?(?:渲染视频|制作视频|做视频)[。；，,]?/u, "")
    .trim();
  const cut = /(?:再切(?:到|至|向)?|随后切(?:到|至|向)?|第二段[：:])/u.exec(
    requested
  );
  const parts = cut
    ? [
        requested.slice(0, cut.index),
        requested.slice(cut.index + cut[0].length),
      ]
    : [];
  const story = picture
    .split(/[。；\n]/u)
    .map(s => s.trim())
    .filter(Boolean);
  const pivot = Math.max(1, Math.floor(story.length / 2));
  const actions =
    parts.length === 2 && parts.every(s => s.trim())
      ? parts
      : [
          story.slice(0, pivot).join("。") || picture,
          story.slice(pivot).join("。") || picture,
        ];
  return actions.map((action, i) => ({
    camera:
      i === 0
        ? "从场景中的主体切入面部或动作近景，跟随其视线和动作。"
        : "在同一轴线切换到动作细节特写，再依据人物反应和结尾调整景别。",
    performance: action.trim(),
    ending: i === 0 ? "在动作交接处切镜。" : "停在本段动作完成的位置。",
    direction: [action.trim(), !parts.length && requested]
      .filter(Boolean)
      .join("。"),
  }));
}
