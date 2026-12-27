import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import {
  masterNarrationAudioBytes,
  parseLoudnormJson,
} from "./narrationMastering";

const execFileAsync = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
const available =
  spawnSync(ffmpeg, ["-version"], { stdio: "ignore" }).status === 0;

let tmpDir = "";
afterAll(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("narrationMastering", () => {
  it("parses valid FFmpeg loudnorm JSON and rejects malformed text", () => {
    const stderr = `
      [Parsed_loudnorm_1 @ 0x1]
      {
        "input_i" : "-23.45",
        "input_tp" : "-5.12",
        "input_lra" : "3.20",
        "input_thresh" : "-33.80",
        "output_i" : "-16.02",
        "output_tp" : "-1.50",
        "output_lra" : "2.80",
        "output_thresh" : "-26.10",
        "normalization_type" : "linear",
        "target_offset" : "0.02"
      }
    `;
    expect(parseLoudnormJson(stderr)).toEqual({
      inputI: -23.45,
      inputTp: -5.12,
      inputLra: 3.2,
      inputThresh: -33.8,
      targetOffset: 0.02,
    });
    expect(parseLoudnormJson("no json here")).toBeNull();
    expect(parseLoudnormJson('{"input_i":"-inf","input_tp":"-5"}')).toBeNull();
  });

  it.skipIf(!available)(
    "normalizes quiet audio to broadcast -16 LUFS using two-pass FFmpeg",
    async () => {
      const { stdout } = await execFileAsync(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:sample_rate=24000:duration=1.5",
          "-af",
          "volume=-25dB",
          "-f",
          "wav",
          "pipe:1",
        ],
        { encoding: "buffer", maxBuffer: 4 * 1024 * 1024 }
      );
      const result = await masterNarrationAudioBytes(Buffer.from(stdout), {
        ffmpegPath: ffmpeg,
      });
      expect(result.mastered).toBe(true);
      expect(result.bytes.length).toBeGreaterThan(1000);
      expect(result.measured).toBeDefined();

      tmpDir = await mkdtemp(path.join(os.tmpdir(), "narration-master-test-"));
      const verifyPath = path.join(tmpDir, "out.mp3");
      await writeFile(verifyPath, result.bytes);
      const measure = await execFileAsync(
        ffmpeg,
        [
          "-nostdin",
          "-hide_banner",
          "-i",
          verifyPath,
          "-af",
          "loudnorm=I=-16:TP=-1.5:LRA=7:print_format=json",
          "-f",
          "null",
          "-",
        ],
        { maxBuffer: 4 * 1024 * 1024 }
      );
      const post = parseLoudnormJson(measure.stderr ?? "");
      expect(post).not.toBeNull();
      expect(post!.inputI).toBeGreaterThanOrEqual(-18);
      expect(post!.inputI).toBeLessThanOrEqual(-14);
    },
    20_000
  );

  it("gracefully returns original bytes on invalid audio input", async () => {
    const raw = Buffer.from("not-valid-audio-bytes");
    const result = await masterNarrationAudioBytes(raw, { ffmpegPath: ffmpeg });
    expect(result.mastered).toBe(false);
    expect(result.bytes).toBe(raw);
    expect(result.reason).toBeTruthy();
  });
});
