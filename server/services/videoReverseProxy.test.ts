import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  ensureReversedVideoProxy,
  isReverseProxyFresh,
  reverseProxyCachePath,
} from "./videoReverseProxy";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("videoReverseProxy", () => {
  it("builds a deterministic cache path under reverse-cache without touching the source file", () => {
    expect(reverseProxyCachePath("/data/videos/take-1759.mp4")).toBe(
      "/data/videos/reverse-cache/take-1759-rev.mp4"
    );
  });

  it("checks cache freshness strictly against size and mtime", () => {
    expect(
      isReverseProxyFresh({ mtimeMs: 1000 }, { size: 128, mtimeMs: 1000 })
    ).toBe(true);
    expect(
      isReverseProxyFresh({ mtimeMs: 1000 }, { size: 128, mtimeMs: 1500 })
    ).toBe(true);
    expect(
      isReverseProxyFresh({ mtimeMs: 1000 }, { size: 0, mtimeMs: 1500 })
    ).toBe(false);
    expect(
      isReverseProxyFresh({ mtimeMs: 2000 }, { size: 128, mtimeMs: 1500 })
    ).toBe(false);
  });

  it("generates a dense-keyframe reversed proxy and deduplicates concurrent requests", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dt-rev-proxy-"));
    tempDirs.push(dir);
    const sourcePath = path.join(dir, "take-test.mp4");

    // First 0.5s pure red, last 0.5s pure blue, single keyframe at 0s (30fps = 30 frames).
    await execFileAsync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=64x64:r=30:d=0.5",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=64x64:r=30:d=0.5",
      "-filter_complex",
      "[0:v][1:v]concat=n=2:v=1:a=0[v]",
      "-map",
      "[v]",
      "-c:v",
      "libx264",
      "-g",
      "300",
      "-pix_fmt",
      "yuv420p",
      sourcePath,
    ]);

    const [first, second] = await Promise.all([
      ensureReversedVideoProxy(sourcePath),
      ensureReversedVideoProxy(sourcePath),
    ]);
    expect(first).toBe(second);
    expect(first).toBe(reverseProxyCachePath(sourcePath));
    expect(fs.existsSync(first)).toBe(true);

    // Confirm multiple keyframes were written (GOP 15 across 30 frames -> >= 2 keyframes).
    const keyframes = await execFileAsync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-skip_frame",
      "nokey",
      "-show_entries",
      "frame=pts_time",
      "-of",
      "csv=p=0",
      first,
    ]);
    const keyTimes = keyframes.stdout
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    expect(keyTimes.length).toBeGreaterThanOrEqual(2);

    // Confirm the first frame of the reversed proxy is blue (originally the end).
    const firstPixel = await execFileAsync("ffmpeg", [
      "-v",
      "error",
      "-i",
      first,
      "-frames:v",
      "1",
      "-vf",
      "crop=2:2:32:32",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-",
    ], { encoding: "buffer" });
    const [r, , b] = firstPixel.stdout;
    expect(b).toBeGreaterThan(200);
    expect(r).toBeLessThan(60);
  });
});
