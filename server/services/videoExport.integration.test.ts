import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import {
  DEFAULT_TIMELINE_TRANSFORM as transform,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  type StoryMaterialState,
} from "../../shared/storyMaterial";
import { SUBTITLE_TRACK_ID } from "../../shared/timelineSubtitleModel";
import { normalizePublishingAlbumTypographyLayout } from "../../shared/publishingAlbum";

const fixture = vi.hoisted(() => ({
  directory: "",
  material: null as unknown,
  recordFilm: vi.fn(),
}));
vi.mock("../repositories/storyFinishedFilm", () => ({ rememberStoryFinishedFilm: fixture.recordFilm }));
vi.mock("../repositories/chapters", () => ({ listChapters: async () => ["a", "unused"].map((id, i) => ({
  id: i + 1, title: id, blocks: { body: "书中分镜 " + id, manuscriptKind: "storyboard", shotTextOrigin: { shotId: id } },
})) }));
vi.mock("./storyMaterials", () => ({
  getStoryMaterialState: async () => fixture.material,
  getOwnedStoryBody: async () => ({}),
}));
vi.mock("./videoMedia", () => ({ localVideoDir: () => fixture.directory }));
vi.mock("../persistence/storyVisualPersistence", () => ({
  loadAuthorizedStoryImage: async () => ({ imageUrl: "/api/images/red.png" }),
}));
vi.mock("./imageAssets", () => ({
  localImagePathForUrl: () => path.join(fixture.directory, "red.png"),
}));
import { exportStoryTimeline, renderCollaborationClip } from "./videoExport";

it.each([
  { flipX: true, flipY: false, whitePixel: 3 },
  { flipX: false, flipY: true, whitePixel: 12 },
])("renders the saved orientation in the friend's preview (%o)", async ({ flipX, flipY, whitePixel }) => {
  const source = path.join(fixture.directory, "corner.mp4");
  const output = path.join(fixture.directory, "flipped.mp4");
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=black:s=64x64:d=0.5,drawbox=x=0:y=0:w=32:h=32:color=white:t=fill",
    "-c:v", "libx264", source], { stdio: "ignore" });
  await renderCollaborationClip({
    file: source, startSec: 0, sourceDurationSec: 0.5, durationSec: 0.5, stableShotId: "corner", shotNo: 1,
    aspectRatio: "1:1", effects: { ...DEFAULT_TIMELINE_VIDEO_EFFECTS }, transform: { ...transform, flipX, flipY },
  }, source, output);
  const pixels = execFileSync("ffmpeg", ["-v", "error", "-i", output, "-frames:v", "1", "-vf", "scale=4:4", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"]);
  expect(pixels[0]).toBeLessThan(30);
  expect(pixels[whitePixel]).toBeGreaterThan(225);
});

beforeAll(async () => {
  fixture.directory = await mkdtemp(
    path.join(os.tmpdir(), "timeline-export-test-")
  );
  await sharp({
    create: { width: 160, height: 90, channels: 3, background: "red" },
  })
    .png()
    .toFile(path.join(fixture.directory, "red.png"));
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=blue:s=160x90:r=30:d=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-shortest",
      path.join(fixture.directory, "blue.mp4"),
    ],
    { stdio: "ignore" }
  );
});
afterAll(async () => {
  await rm(fixture.directory, { recursive: true, force: true });
});

it("really encodes selected video, held image, subtitle, sound and an intentional gap", async () => {
  fixture.material = {
    storyId: 1,
    shots: [
      {
        stableShotId: "a",
        shotNo: 1,
        currentVideo: {
          id: 1,
          status: "available",
          videoKey: "blue.mp4",
          videoUrl: "/api/videos/blue.mp4",
          durationSec: 1,
          ranges: [],
          selectedSelectionType: "full_take",
        },
      },
      { stableShotId: "b", shotNo: 2, currentImage: { id: 2 } },
    ],
    timeline: {
      storyId: 1,
      version: 1,
      items: [
        {
          stableShotId: "a",
          included: true,
          position: 0,
          timelineStartFrame: 0,
          durationFrames: 30,
          plannedDurationMs: 1000,
          transform,
        },
        {
          stableShotId: "b",
          included: true,
          position: 1,
          timelineStartFrame: 45,
          durationFrames: 30,
          plannedDurationMs: 1000,
          transform,
        },
      ],
      extensions: {
        subtitleTracks: {
          tracks: [
            {
              id: SUBTITLE_TRACK_ID,
              cues: [
                {
                  id: "caption",
                  startFrame: 45,
                  durationFrames: 30,
                  text: "EXPORT TEST",
                  provenance: { kind: "manual" },
                },
              ],
            },
          ],
        },
      },
    },
    unassignedImages: [],
    unassignedVideos: [],
    reusableVideoTakes: [],
  } as unknown as StoryMaterialState;
  const onStage = vi.fn();
  const stale = await exportStoryTimeline({ storyId: 1, userId: 1, expectedRevision: 0, onStage });
  expect(stale).toMatchObject({ status: "error", error: expect.stringContaining("剪辑已更新") });
  expect(onStage).not.toHaveBeenCalled();
  fixture.recordFilm.mockRejectedValueOnce(new Error("cannot record film"));
  const result = await exportStoryTimeline({
    storyId: 1, userId: 1, expectedRevision: 1, targetAspectRatio: "16:9", resolution: 720,
    subtitleTrackIds: [SUBTITLE_TRACK_ID], onStage,
  });
  expect(result.status, JSON.stringify(result)).toBe("ok");
  if (result.status !== "ok") return;
  expect(onStage.mock.calls).toEqual([["picture"], ["media"], ["file"]]);
  const shotRanges = [{ shotNo: 1, shotId: "a", startMs: 0, endMs: 1000 }, { shotNo: 2, shotId: "b", startMs: 1500, endMs: 2500 }];
  expect(result).toMatchObject({ mailboxRecorded: false, shotRanges });
  expect(fixture.recordFilm).toHaveBeenCalledWith(1, 1, expect.objectContaining({ shotRanges,
    storyboard: [{ id: expect.any(String), shotId: "a", title: "a", text: "书中分镜 a" }] }));

  expect(result.mediaDiagnostics?.some(message => message.includes("No picture"))).toBe(true);
  const file = path.join(fixture.directory, result.videoKey);
  const probe = JSON.parse(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
      { encoding: "utf8" }
    )
  );
  expect(Number(probe.format.duration)).toBeCloseTo(2.5, 1);
  expect(probe.streams[0]).toMatchObject({ width: 1280, height: 720 });
  expect(
    probe.streams.map((stream: { codec_type: string }) => stream.codec_type)
  ).toEqual(["video", "audio"]);
  const frame = (time: string) =>
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-ss",
        time,
        "-i",
        file,
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "png",
        "-",
      ],
      { maxBuffer: 8_000_000 }
    );
  const rgb = async (time: string) =>
    Array.from(
      await sharp(frame(time))
        .extract({ left: 20, top: 20, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer()
    );
  expect((await rgb("0.5"))[2]).toBeGreaterThan(240);
  expect(Math.max(...(await rgb("1.2")))).toBeLessThan(10);
  expect((await rgb("2"))[0]).toBeGreaterThan(240);
  const { data } = await sharp(frame("2"))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let whitePixels = 0;
  for (let i = 0; i < data.length; i += 3)
    if (data[i] > 210 && data[i + 1] > 210 && data[i + 2] > 210) whitePixels++;
  expect(whitePixels).toBeGreaterThan(100);
  const pcm = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-t", "0.8", "-f", "s16le", "-ac", "1", "-"],
    { maxBuffer: 1_000_000 }
  );
  let peak = 0;
  for (let i = 0; i < pcm.length; i += 2)
    peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
  expect(peak).toBeGreaterThan(500);
}, 120_000);

it("rejects missing material by default and does not silently omit image text", async () => {
  const current = fixture.material as StoryMaterialState;
  const savedImage = current.shots[1].currentImage;
  current.shots[1].currentImage = null;
  const missing = await exportStoryTimeline({ storyId: 1, userId: 1 });
  expect(missing).toMatchObject({
    status: "error",
    error: expect.stringContaining("缺少素材"),
  });
  current.shots[1].currentImage = savedImage;
  current.timeline.items[1].imageTextOverlays = {
    "2": {
      text: "Do not drop me",
      typography: normalizePublishingAlbumTypographyLayout({
        kind: "region",
        fontId: "sans-serif",
      })!,
    },
  };
  const text = await exportStoryTimeline({ storyId: 1, userId: 1 });
  expect(text).toMatchObject({
    status: "error",
    error: expect.stringContaining("自定义文字层"),
  });
});

it("blends two joined shots with a real transition and keeps the film length", async () => {
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=green:s=160x90:r=30:d=2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(fixture.directory, "green.mp4")], { stdio: "ignore" });
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=blue:s=160x90:r=30:d=2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(fixture.directory, "blue2.mp4")], { stdio: "ignore" });
  const take = (id: number, key: string) => ({
    id, status: "available", videoKey: key, videoUrl: `/api/videos/${key}`, durationSec: 2, ranges: [],
    selectedSelectionType: "full_take",
  });
  const exportWith = async (joinTransition?: { kind: string; durationFrames: number }) => {
    fixture.material = {
      storyId: 1,
      shots: [
        { stableShotId: "a", shotNo: 1, currentVideo: take(11, "green.mp4") },
        { stableShotId: "b", shotNo: 2, currentVideo: take(12, "blue2.mp4") },
      ],
      timeline: {
        storyId: 1, version: 1,
        items: [
          { stableShotId: "a", included: true, position: 0, timelineStartFrame: 0, durationFrames: 60, plannedDurationMs: 2000, transform },
          { stableShotId: "b", included: true, position: 1, timelineStartFrame: 60, durationFrames: 60, plannedDurationMs: 2000, transform,
            ...(joinTransition ? { joinTransition } : {}) },
        ],
      },
    } as unknown as StoryMaterialState;
    const { exportStoryTimeline } = await import("./videoExport");
    const result = await exportStoryTimeline({ storyId: 1, userId: 1 });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("export failed");
    return path.join(fixture.directory, result.videoKey);
  };
  const frames = (file: string) =>
    Number(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames",
      "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file], { encoding: "utf8" }).trim());
  const pixel = async (file: string, frame: number) =>
    Array.from(await sharp(execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frame})`,
      "-vsync", "0", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], { maxBuffer: 8_000_000 }))
      .extract({ left: 80, top: 45, width: 1, height: 1 }).removeAlpha().raw().toBuffer());

  const plain = await exportWith();
  const blended = await exportWith({ kind: "crossfade", durationFrames: 18 });
  expect(frames(blended)).toBe(frames(plain));
  const [gr, gg, gb] = await pixel(blended, 40);
  expect(gg).toBeGreaterThan(gr);
  expect(gg).toBeGreaterThan(gb);
  const [, , lateBlue] = await pixel(blended, 100);
  expect(lateBlue).toBeGreaterThan(200);
  // The seam centre (frame 60) is neither pure green nor pure blue.
  const [mr, mg, mb] = await pixel(blended, 60);
  expect(mg).toBeGreaterThan(40);
  expect(mb).toBeGreaterThan(40);
  expect(mr + mg + mb).toBeGreaterThan(0);
  // A hard cut keeps the centre frame a pure shot colour.
  const [, cutG, cutB] = await pixel(plain, 60);
  expect(cutB).toBeGreaterThan(200);
  expect(cutG).toBeLessThan(80);
}, 180_000);
