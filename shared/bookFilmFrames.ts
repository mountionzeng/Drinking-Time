import { z } from "zod";
import { inlineImageToken } from "./inlineChatImages";

export const filmFrame = z.object({
  imageId: z.number().int().positive(),
  seconds: z.number().int().min(2).max(10),
  description: z.string().trim().min(1).max(1200),
  cropPercent: z.number().int().min(10).max(100),
});
export const filmFrames = z.array(filmFrame).min(1).max(5);
export type FilmFrame = z.infer<typeof filmFrame>;

// A chip can be inserted anywhere. A typed #number starts a frame at a
// sentence or line boundary, allowing other numbers in an action description.
const frameMarker =
  /\[\[ref:image%3A([1-9]\d*)\]\]|(?:^|(?<=[。！？.!?]))[^\S\r\n]*#([1-9]\d*)\b/gimu;

export function restoreFilmThumbnails(text: string) {
  return text.replace(frameMarker, (match, _chipId, typedId) =>
    typedId
      ? match.slice(0, match.indexOf("#")) + inlineImageToken(Number(typedId))
      : match
  );
}

export function writeFilmFrames(frames: readonly FilmFrame[]) {
  return frames
    .map(
      f =>
        inlineImageToken(f.imageId) +
        " " +
        f.seconds +
        "秒" +
        (f.cropPercent < 100 ? " 取景" + f.cropPercent + "%" : "") +
        "\n" +
        f.description
    )
    .join("\n\n");
}

export function readFilmFrames(
  text: string,
  originalSeconds: number
): { frames: FilmFrame[] } | { error: string } {
  const marks = [...text.matchAll(frameMarker)];
  if (!marks.length || marks.length > 5)
    return { error: "每张图是一个片段，请放入 1–5 张仓库图片。" };
  const prefix = text.slice(0, marks[0].index).trim();
  const frames = marks.map((mark, i) => {
    let body = text
      .slice(mark.index! + mark[0].length, marks[i + 1]?.index)
      .trim();
    const duration = /^([+-]?\d+(?:\.\d+)?)\s*秒/u.exec(body);
    if (duration) body = body.slice(duration[0].length).trim();
    const crop = /^取景\s*(\d+(?:\.\d+)?)\s*[%％]/u.exec(body);
    if (crop) body = body.slice(crop[0].length).trim();
    return {
      imageId: Number(mark[1] ?? mark[2]),
      seconds: duration ? Number(duration[1]) : 0,
      cropPercent: crop ? Number(crop[1]) : 100,
      description: [i === 0 && prefix, body].filter(Boolean).join("\n"),
      allocate: !duration,
    };
  });
  const invalidDuration = frames.findIndex(
    f =>
      !f.allocate &&
      (!Number.isInteger(f.seconds) || f.seconds < 2 || f.seconds > 10)
  );
  if (invalidDuration >= 0)
    return {
      error:
        "第 " +
        (invalidDuration + 1) +
        " 段需为 2–10 整秒，请修改图片后的秒数。",
    };
  // An additional picture shares the preceding beat unless the author assigns its own seconds.
  const unspecified = frames.filter(f => f.allocate);
  let left = originalSeconds - frames.reduce((sum, f) => sum + f.seconds, 0);
  if (left >= 2 * unspecified.length) {
    unspecified.forEach((f, i) => {
      f.seconds = Math.floor(left / (unspecified.length - i));
      left -= f.seconds;
    });
  } else
    for (const f of unspecified) {
      const i = frames.indexOf(f);
      const donor =
        frames[i - 1]?.seconds >= 4
          ? frames[i - 1]
          : frames.find(s => s.seconds >= 4);
      if (donor) {
        f.seconds = Math.floor(donor.seconds / 2);
        donor.seconds -= f.seconds;
      }
    }
  for (const [i, f] of frames.entries()) {
    if (!f.description || f.description.length > 1200)
      return { error: "请为第 " + (i + 1) + " 张图写 1–1200 字画面描述。" };
    if (!Number.isInteger(f.seconds) || f.seconds < 2 || f.seconds > 10)
      return {
        error: "第 " + (i + 1) + " 段需为 2–10 整秒；可直接修改图片后的秒数。",
      };
    if (
      !Number.isInteger(f.cropPercent) ||
      f.cropPercent < 10 ||
      f.cropPercent > 100
    )
      return { error: "取景范围需为 10%–100%。" };
  }
  if (frames.reduce((s, f) => s + f.seconds, 0) > 20)
    return { error: "这个视频方案最多 20 秒，请调整片段时长。" };
  return { frames: frames.map(({ allocate, ...frame }) => frame) };
}
