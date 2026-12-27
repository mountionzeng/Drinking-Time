import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import {
  alignNarrationLines,
  buildProportionalAlignment,
  parseFfmpegSilences,
} from "./narrationAlignment";

const execFileAsync = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const available =
  spawnSync(ffmpeg, ["-version"], { stdio: "ignore" }).status === 0;

let tmpDir = "";
afterAll(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("narrationAlignment", () => {
  it("builds monotonic silence-snapped proportional alignments", () => {
    const lines = ["第一句比较短。", "第二句也差不多长。"];
    const silences = [{ startSec: 1.9, endSec: 2.3 }];
    const aligned = buildProportionalAlignment(lines, 4.5, silences);
    expect(aligned).toHaveLength(2);
    expect(aligned[0].end).toBeLessThanOrEqual(aligned[1].start + 0.01);
    // Midpoint of silence is 2.1s, within +/-0.8s of proportional estimate (~1.93s)
    expect(aligned[0].end).toBeLessThanOrEqual(2.11);
    expect(aligned[1].start).toBeGreaterThanOrEqual(2.09);

    const single = buildProportionalAlignment(["只有一句。"], 2.4, []);
    expect(single).toHaveLength(1);
    expect(single[0]).toMatchObject({ start: 0, end: 2.4 });
  });

  it("parses ffmpeg silencedetect output including trailing silence", () => {
    const stderr = `
      [silencedetect @ 0x1] silence_start: 1.012
      [silencedetect @ 0x1] silence_end: 1.498 | silence_duration: 0.486
      [silencedetect @ 0x1] silence_start: 2.600
    `;
    expect(parseFfmpegSilences(stderr, 3.0)).toEqual([
      { startSec: 1.012, endSec: 1.498 },
      { startSec: 2.6, endSec: 3.0 },
    ]);
  });

  it.skipIf(!available)(
    "falls back to ffmpeg-silence and snaps line cut into the measured silent gap",
    async () => {
      tmpDir = await mkdtemp(path.join(os.tmpdir(), "narration-align-test-"));
      const wavPath = path.join(tmpDir, "two-tones.wav");
      // 1.0s tone + 0.5s silence + 1.0s tone = 2.5s
      await execFileAsync(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=1.0",
          "-f",
          "lavfi",
          "-i",
          "anullsrc=r=44100:cl=mono:d=0.5",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=1.0",
          "-filter_complex",
          "[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]",
          "-map",
          "[out]",
          "-y",
          wavPath,
        ],
        { timeout: 10_000 }
      );

      const res = await alignNarrationLines({
        audioPath: wavPath,
        lines: ["前一句话。", "后一句话。"],
        durationSec: 2.5,
        ffmpegPath: ffmpeg,
        skipWhisper: true,
      });
      expect(res.method).toBe("ffmpeg-silence");
      expect(res.silences.length).toBeGreaterThanOrEqual(1);
      expect(res.lines).toHaveLength(2);
      const cut = (res.lines[0].end + res.lines[1].start) / 2;
      expect(cut).toBeGreaterThanOrEqual(1.0);
      expect(cut).toBeLessThanOrEqual(1.5);
    },
    20_000
  );
});
