import { z } from "zod";
import { requestsSilentTrack, shotCaptionSpans } from "./bookShotActions";
import { shotDirections, type readBookShotChapter } from "./bookShotDocument";
import { readProductionSeconds } from "./bookShotProduction";

export const shotSoundKind = z.enum(["music", "narration"]);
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

export function shotSoundSelection(shot: SoundShot, shotNo: number) {
  const music = shotDirections(shot.notes)
    .music.map(line => line.replace(/^(?:配乐|音乐)\s*[：:]\s*/u, ""))
    .join("\n");
  const dialogue = shot.dialogueText.trim();
  return {
    chapterId: shot.chapterId,
    moduleId: shot.moduleId,
    shotNo,
    silentMusic: requestsSilentTrack("music", music),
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
  const scoreRange = score.match(
    /(?:第\s*)?(\d+(?:\.\d+)?)\s*秒?\s*[–—~至到-]\s*(?:第\s*)?(\d+(?:\.\d+)?)\s*秒/u
  );
  const scoreIn =
    scoreRange?.[1] ??
    score
      .match(
        /(?:从\s*第?\s*(\d+(?:\.\d+)?)\s*秒|第\s*(\d+(?:\.\d+)?)\s*秒(?:才)?(?:进入|开始|起奏|落下|落一个))/u
      )
      ?.slice(1)
      .find(Boolean);
  const scoreOut =
    scoreRange?.[2] ??
    score.match(
      /第\s*(\d+(?:\.\d+)?)\s*秒(?:前)?(?:结束|收住|停奏|退尽)/u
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
  const last = spans.at(-1);
  const endFrame =
    edits.endFrame ??
    (kind === "narration" && last
      ? last.startFrame + last.durationFrames
      : kind === "music" && scoreOut
        ? Math.round(Number(scoreOut) * 30)
        : frames);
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
      : directions.music.join("\n") || "根据本镜的场景与情绪创作器乐配乐";
  return { startFrame, endFrame, content, title: shot.title };
}
