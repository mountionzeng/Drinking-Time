import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type SilenceSpan = {
  startSec: number;
  endSec: number;
};

export type AlignedNarrationLine = {
  text: string;
  start: number;
  end: number;
  cutStart: number;
  cutEnd: number;
  probability: number;
};

export type NarrationAlignmentResult = {
  method: "whisper" | "ffmpeg-silence" | "proportional";
  durationSec: number;
  lines: AlignedNarrationLine[];
  silences: SilenceSpan[];
};

function charWeight(text: string): number {
  let weight = 0;
  for (const ch of text) {
    if (/[\p{L}\p{N}]/u.test(ch)) weight += 1;
    else if (ch.trim()) weight += 0.35;
  }
  return Math.max(0.5, weight);
}

/**
 * Parse FFmpeg `silencedetect` stderr lines into ordered silence spans.
 */
export function parseFfmpegSilences(
  stderr: string,
  durationSec?: number
): SilenceSpan[] {
  const spans: SilenceSpan[] = [];
  let pendingStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = /silence_start:\s*([0-9.]+)/.exec(line);
    if (startMatch) {
      const value = Number(startMatch[1]);
      if (Number.isFinite(value)) pendingStart = Math.max(0, value);
      continue;
    }
    const endMatch = /silence_end:\s*([0-9.]+)/.exec(line);
    if (endMatch && pendingStart !== null) {
      const end = Number(endMatch[1]);
      if (Number.isFinite(end) && end > pendingStart) {
        spans.push({
          startSec: Number(pendingStart.toFixed(3)),
          endSec: Number(end.toFixed(3)),
        });
      }
      pendingStart = null;
    }
  }
  if (
    pendingStart !== null &&
    durationSec !== undefined &&
    Number.isFinite(durationSec) &&
    durationSec > pendingStart
  ) {
    spans.push({
      startSec: Number(pendingStart.toFixed(3)),
      endSec: Number(durationSec.toFixed(3)),
    });
  }
  return spans;
}

/**
 * Detect silences >= 120ms below -38 dB via local FFmpeg.
 */
export async function detectAudioSilencesFfmpeg(
  audioPath: string,
  ffmpegPath?: string,
  durationSec?: number
): Promise<SilenceSpan[]> {
  const ffmpeg = ffmpegPath || process.env.FFMPEG_PATH || "ffmpeg";
  try {
    const res = await execFileAsync(
      ffmpeg,
      [
        "-nostdin",
        "-hide_banner",
        "-i",
        audioPath,
        "-af",
        "silencedetect=noise=-38dB:d=0.12",
        "-f",
        "null",
        "-",
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return parseFfmpegSilences(res.stderr ?? "", durationSec);
  } catch {
    return [];
  }
}

/**
 * Pure character-weight proportional alignment with optional silence snapping
 * (+/-0.8s around each estimated inter-line boundary).
 */
export function buildProportionalAlignment(
  lines: string[],
  durationSec: number,
  silences: SilenceSpan[] = []
): AlignedNarrationLine[] {
  const safeDuration = Math.max(0.1, durationSec);
  if (lines.length === 0) return [];
  if (lines.length === 1) {
    return [
      {
        text: lines[0],
        start: 0,
        end: Number(safeDuration.toFixed(3)),
        cutStart: 0,
        cutEnd: Number(safeDuration.toFixed(3)),
        probability: 0.5,
      },
    ];
  }
  const weights = lines.map(charWeight);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const cuts: number[] = [0];
  let cum = 0;

  for (let i = 0; i < lines.length - 1; i += 1) {
    cum += weights[i];
    const estimate = safeDuration * (cum / totalWeight);
    const prev = cuts[cuts.length - 1];
    const minCut = prev + 0.08;
    const maxCut = safeDuration - 0.08 * (lines.length - 1 - i);
    const clampedEst = Math.max(minCut, Math.min(maxCut, estimate));

    const candidates = silences
      .map(s => ({ mid: (s.startSec + s.endSec) / 2, span: s }))
      .filter(
        item =>
          item.mid > minCut &&
          item.mid < maxCut &&
          Math.abs(item.mid - clampedEst) <= 0.8
      );
    const snapped =
      candidates.length > 0
        ? candidates.reduce((best, cur) =>
            Math.abs(cur.mid - clampedEst) < Math.abs(best.mid - clampedEst)
              ? cur
              : best
          ).mid
        : clampedEst;
    cuts.push(Number(snapped.toFixed(3)));
  }
  cuts.push(Number(safeDuration.toFixed(3)));

  return lines.map((text, i) => {
    const segStart = cuts[i];
    const segEnd = cuts[i + 1];
    // Trim leading/trailing silence spans that touch the segment boundary
    let speechStart = segStart;
    let speechEnd = segEnd;
    for (const s of silences) {
      if (s.startSec <= speechStart + 0.02 && s.endSec > speechStart && s.endSec < speechEnd - 0.05) {
        speechStart = Math.max(speechStart, s.endSec);
      }
      if (s.endSec >= speechEnd - 0.02 && s.startSec < speechEnd && s.startSec > speechStart + 0.05) {
        speechEnd = Math.min(speechEnd, s.startSec);
      }
    }
    const start = Number(Math.max(segStart, Math.min(speechStart, segEnd - 0.05)).toFixed(3));
    const end = Number(Math.max(start + 0.05, Math.min(speechEnd, segEnd)).toFixed(3));
    return {
      text,
      start,
      end,
      cutStart: Number(Math.max(segStart, start - 0.06).toFixed(3)),
      cutEnd: Number(Math.min(segEnd, end + 0.08).toFixed(3)),
      probability: silences.length > 0 ? 0.55 : 0.4,
    };
  });
}

function defaultWhisperModelPath(): string {
  return (
    process.env.BOOK_VIDEO_WHISPER_MODEL ||
    (process.env.NODE_ENV === "production"
      ? path.join(process.cwd(), ".runtime", "book-video-audio", "base.pt")
      : path.join(os.homedir(), ".cache", "whisper", "base.pt"))
  );
}

function defaultPythonPath(): string {
  return (
    process.env.BOOK_VIDEO_PYTHON ||
    (process.env.NODE_ENV === "production"
      ? path.join(process.cwd(), ".runtime", "book-video-audio", "bin", "python")
      : "python3")
  );
}

/**
 * Align exact manuscript lines against an audio file:
 * 1. Prefer local Whisper teacher-forced alignment (`scripts/align-book-narration.py`)
 *    when `skipWhisper` is false and the cached `base.pt` model exists.
 * 2. Fall back cleanly to FFmpeg silence-snapped proportional alignment when
 *    Whisper/Python/model is unavailable or fails.
 */
export async function alignNarrationLines(input: {
  audioPath: string;
  lines: string[];
  durationSec: number;
  pythonPath?: string;
  modelPath?: string;
  ffmpegPath?: string;
  skipWhisper?: boolean;
}): Promise<NarrationAlignmentResult> {
  const modelPath = input.modelPath ?? defaultWhisperModelPath();
  const pythonPath = input.pythonPath ?? defaultPythonPath();

  if (!input.skipWhisper && existsSync(modelPath) && input.lines.length > 0) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "narration-align-"));
    const requestPath = path.join(dir, "request.json");
    const outputPath = path.join(dir, "aligned.json");
    try {
      await writeFile(
        requestPath,
        JSON.stringify({
          audioPath: input.audioPath,
          lines: input.lines,
          modelPath,
          includeSilences: true,
        })
      );
      await execFileAsync(
        pythonPath,
        [path.join(process.cwd(), "scripts", "align-book-narration.py"), requestPath, outputPath],
        { timeout: 300_000, maxBuffer: 2 * 1024 * 1024 }
      );
      const parsed = JSON.parse(await readFile(outputPath, "utf8")) as {
        duration?: number;
        lines?: AlignedNarrationLine[];
        silences?: SilenceSpan[];
      };
      if (
        Array.isArray(parsed.lines) &&
        parsed.lines.length === input.lines.length
      ) {
        return {
          method: "whisper",
          durationSec:
            typeof parsed.duration === "number" && parsed.duration > 0
              ? parsed.duration
              : input.durationSec,
          lines: parsed.lines,
          silences: Array.isArray(parsed.silences) ? parsed.silences : [],
        };
      }
    } catch (error) {
      console.warn(
        "[narrationAlignment] Whisper fallback to ffmpeg-silence:",
        error instanceof Error ? error.message.slice(0, 160) : String(error)
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  const silences = await detectAudioSilencesFfmpeg(
    input.audioPath,
    input.ffmpegPath,
    input.durationSec
  );
  return {
    method: silences.length > 0 ? "ffmpeg-silence" : "proportional",
    durationSec: input.durationSec,
    lines: buildProportionalAlignment(input.lines, input.durationSec, silences),
    silences,
  };
}
