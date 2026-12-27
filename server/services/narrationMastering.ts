import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const NARRATION_LOUDNORM_SPEC = {
  targetI: -16,
  targetTp: -1.5,
  targetLra: 7,
  highpassHz: 75,
} as const;

export type LoudnormMeasurement = {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  targetOffset: number;
};

export type NarrationMasteringResult = {
  bytes: Buffer;
  mastered: boolean;
  measured?: LoudnormMeasurement;
  reason?: string;
};

/**
 * Parse the last JSON summary block emitted by FFmpeg `loudnorm=print_format=json`.
 */
export function parseLoudnormJson(stderr: string): LoudnormMeasurement | null {
  const matches = stderr.match(/\{[\s\S]*?\}/g);
  if (!matches || matches.length === 0) return null;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(matches[i]) as Record<string, unknown>;
      const inputI = Number(parsed.input_i);
      const inputTp = Number(parsed.input_tp);
      const inputLra = Number(parsed.input_lra);
      const inputThresh = Number(parsed.input_thresh);
      const targetOffset = Number(parsed.target_offset);
      if (
        Number.isFinite(inputI) &&
        Number.isFinite(inputTp) &&
        Number.isFinite(inputLra) &&
        Number.isFinite(inputThresh) &&
        Number.isFinite(targetOffset)
      ) {
        return { inputI, inputTp, inputLra, inputThresh, targetOffset };
      }
    } catch {
      // Try earlier block if the last brace match wasn't valid JSON.
    }
  }
  return null;
}

/**
 * Broadcast-standard local FFmpeg mastering for narration audio:
 * - gentle high-pass rumble cleanup (75 Hz)
 * - two-pass linear EBU R128 loudness normalization (-16 LUFS, -1.5 dBTP, LRA 7)
 * - natural 1.0x speed (never applies artificial atempo)
 *
 * Gracefully falls back to raw bytes on any error so a paid TTS result is never lost.
 */
export async function masterNarrationAudioBytes(
  bytes: Buffer,
  options?: { ffmpegPath?: string; timeoutMs?: number }
): Promise<NarrationMasteringResult> {
  if (!bytes || bytes.length === 0) {
    return { bytes, mastered: false, reason: "empty-audio" };
  }
  const ffmpeg = options?.ffmpegPath || process.env.FFMPEG_PATH || "ffmpeg";
  const timeoutMs = options?.timeoutMs ?? 60_000;
  const { targetI, targetTp, targetLra, highpassHz } = NARRATION_LOUDNORM_SPEC;
  const baseFilter = `highpass=f=${highpassHz},loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}`;
  const dir = await mkdtemp(path.join(os.tmpdir(), "narration-master-"));
  const inputPath = path.join(dir, "input.bin");
  const outputPath = path.join(dir, "output.mp3");

  try {
    await writeFile(inputPath, bytes);

    // Pass 1: measure source loudness.
    const pass1 = await execFileAsync(
      ffmpeg,
      [
        "-nostdin",
        "-hide_banner",
        "-i",
        inputPath,
        "-af",
        `${baseFilter}:print_format=json`,
        "-f",
        "null",
        "-",
      ],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }
    );
    const measured = parseLoudnormJson(pass1.stderr ?? "");

    // Pass 2: linear loudnorm if measured stats are valid; single-pass fallback otherwise.
    const filter = measured
      ? `${baseFilter}:measured_I=${measured.inputI}:measured_TP=${measured.inputTp}:measured_LRA=${measured.inputLra}:measured_thresh=${measured.inputThresh}:offset=${measured.targetOffset}:linear=true`
      : baseFilter;

    await execFileAsync(
      ffmpeg,
      [
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        inputPath,
        "-af",
        filter,
        "-ar",
        "48000",
        "-c:a",
        "libmp3lame",
        "-q:a",
        "2",
        outputPath,
      ],
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }
    );

    const out = await readFile(outputPath);
    if (!out.length) {
      return { bytes, mastered: false, reason: "empty-output" };
    }
    return {
      bytes: out,
      mastered: true,
      ...(measured ? { measured } : {}),
    };
  } catch (error) {
    const reason =
      error instanceof Error ? error.message.slice(0, 180) : "ffmpeg-error";
    return { bytes, mastered: false, reason };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
