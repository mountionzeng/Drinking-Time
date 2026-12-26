import { z } from "zod";
import { requestsSilentTrack, shotCaptionSpans } from "./bookShotActions";
import { shotDirections, type readBookShotChapter } from "./bookShotDocument";
import { readProductionSeconds } from "./bookShotProduction";

export const shotSoundKind = z.enum(["music", "narration", "sfx"]);
export type ShotSoundKind = z.infer<typeof shotSoundKind>;
export const shotSoundSettings = z.object({
  startFrame: z.number().int().nonnegative().optional(),
  endFrame: z.number().int().positive().optional(),
  intent: z.string().trim().max(800).optional(),
  spokenText: z.string().trim().min(1).max(3000).optional(),
  voice: z.enum(["female", "male"]).optional(),
  speed: z.number().min(0.5).max(2).optional(),
});
export type ShotSoundSettings = z.infer<typeof shotSoundSettings>;
export type SoundShot = ReturnType<typeof readBookShotChapter>["shots"][number];

function cleanSfxLines(lines: readonly string[]): string {
  return lines
    .map(line =>
      line
        .replace(/^(?:现场)?(?:音效|环境声|环境音|声效|声音)(?:提示词|要求|说明|建议|设计)?\s*[：:]\s*/u, "")
        .trim()
    )
    .filter(Boolean)
    .join("\n");
}

export function shotSoundSelection(shot: SoundShot, shotNo: number) {
  const directions = shotDirections(shot.notes);
  const music = directions.music
    .map(line => line.replace(/^(?:配乐|音乐)\s*[：:]\s*/u, ""))
    .join("\n");
  const sfx = cleanSfxLines(directions.sound);
  const dialogue = shot.dialogueText.trim();
  return {
    chapterId: shot.chapterId,
    moduleId: shot.moduleId,
    shotNo,
    silentMusic: requestsSilentTrack("music", music),
    hasSfx: Boolean(sfx) && !requestsSilentTrack("sfx", sfx),
    hasDialogue:
      Boolean(dialogue) && !requestsSilentTrack("narration", dialogue),
  };
}

export function resolveShotSound(
  shot: SoundShot,
  kind: ShotSoundKind,
  edits: ShotSoundSettings
) {
  const seconds = readProductionSeconds([shot.notes]);
  if (!seconds) throw new Error("请先在分镜表填写本镜时长。");
  const frames = Math.round(seconds * 30);
  const directions = shotDirections(shot.notes);
  const score = directions.music.join("\n");
  const sfxText = cleanSfxLines(directions.sound);
  const timingSource = kind === "sfx" ? sfxText : score;
  const scoreRange = timingSource.match(
    /(?:第\s*)?(\d+(?:\.\d+)?)\s*秒?\s*[–—~至到-]\s*(?:第\s*)?(\d+(?:\.\d+)?)\s*秒/u
  );
  const leadingSec =
    kind === "sfx"
      ? timingSource.match(/前\s*(\d+(?:\.\d+)?)\s*秒/u)?.[1]
      : undefined;
  const scoreIn =
    scoreRange?.[1] ??
    timingSource
      .match(
        /(?:从\s*第?\s*(\d+(?:\.\d+)?)\s*秒|第\s*(\d+(?:\.\d+)?)\s*秒(?:才)?(?:进入|开始|起奏|响起|落下|落一个))/u
      )
      ?.slice(1)
      .find(Boolean);
  const scoreOut =
    scoreRange?.[2] ??
    leadingSec ??
    timingSource.match(
      /第\s*(\d+(?:\.\d+)?)\s*秒(?:前)?(?:结束|收住|停奏|退尽|散尽)/u
    )?.[1];
  const spokenText = edits.spokenText ?? shot.dialogueText.trim();
  const spans = shotCaptionSpans(
    spokenText,
    directions.timing.join("\n"),
    frames
  );
  const startFrame =
    edits.startFrame ??
    (kind === "narration"
      ? (spans[0]?.startFrame ?? 0)
      : Math.round(Number(scoreIn ?? 0) * 30));
  const rawEndFrame =
    edits.endFrame ??
    (kind === "narration" && spans.at(-1)
      ? spans.at(-1)!.startFrame + spans.at(-1)!.durationFrames
      : (kind === "music" || kind === "sfx") && scoreOut
        ? Math.round(Number(scoreOut) * 30)
        : frames);
  const endFrame =
    kind === "sfx" ? Math.min(rawEndFrame, startFrame + 30 * 30) : rawEndFrame;
  if (startFrame < 0 || endFrame <= startFrame || endFrame > frames)
    throw new Error(`声音时间须在本镜 0–${seconds} 秒内，结束要晚于开始。`);
  if (
    kind === "narration" &&
    (!spokenText || requestsSilentTrack("narration", spokenText))
  )
    throw new Error("本镜没有可朗读的台词，可在对话里说「旁白改为……」。");
  const content =
    kind === "narration"
      ? spokenText
      : kind === "sfx"
        ? sfxText || "根据本镜画面动作与环境生成现场音效"
        : directions.music.join("\n") || "根据本镜的场景与情绪创作器乐配乐";
  return { startFrame, endFrame, content, title: shot.title };
}
