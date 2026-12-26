import { toast } from "sonner";
import { readShotField } from "@shared/bookShotFormat";

export type VideoAudioSeparationNotice =
  | {
      status: "separated";
      trackKind: "sfx" | "source";
      assetId: number;
      clipId: string;
      durationFrames: number;
    }
  | {
      status: "silent";
      hasAudioStream: boolean;
      maxVolumeDb: number | null;
    }
  | {
      status: "skipped";
      reason: string;
    };

/** Show a concise notice only when embedded video audio was separated onto an audio lane. */
export function notifyVideoAudioSeparation(
  result: VideoAudioSeparationNotice | null | undefined
): void {
  if (!result || result.status !== "separated") return;
  const lane = result.trackKind === "sfx" ? "音效" : "原声";
  toast.success(`已自动分离视频声音到「${lane}」轨`);
}

/**
 * Extract only the sound-effect / ambience description from a shot's combined
 * `sound` field so `TimelineAudioCreationDialog` never mixes music or narration
 * lines into the SFX prompt.
 */
export function extractShotSfxIntent(soundText?: string | null): string {
  if (!soundText || typeof soundText !== "string") return "";
  const lines = soundText.split(/\r?\n/);
  const hasLabelled = lines.some(line => Boolean(readShotField(line)));
  if (!hasLabelled) {
    return lines
      .map(line => line.trim())
      .filter(line => line && !/\/api\/story-audio-asset\//i.test(line))
      .join("\n")
      .trim();
  }
  let inSound = false;
  const collected: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const field = readShotField(trimmed);
    if (field) {
      inSound = field.kind === "sound";
      if (inSound && field.inline) collected.push(field.inline.trim());
      continue;
    }
    if (inSound && !/\/api\/story-audio-asset\//i.test(trimmed)) {
      collected.push(trimmed);
    }
  }
  return collected.join("\n").trim();
}
