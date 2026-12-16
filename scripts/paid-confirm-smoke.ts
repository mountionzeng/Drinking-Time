/** Full chain: quote -> explicit confirm -> paid video -> adopt -> versioned export. */
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, copyFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
const root = await mkdtemp(path.join(os.tmpdir(), "paid-confirm-"));
process.env.NODE_ENV = "development";
process.env.DATABASE_URL = "";
process.env.DT_ISOLATED_PREVIEW = "1";
process.env.LOCAL_PERSIST_PATH = path.join(root, "local-persist.json");
process.env.LOCAL_COMPUTE_UNLIMITED = "true";
const { getDb, memoryState } = await import("../server/repositories/runtime");
const { createStory } = await import("../server/repositories/stories");
const { createGeneratedImage, assignStoryImageToShot } = await import("../server/repositories/images");
const { localImageDir } = await import("../server/services/imageGen");
const { localVideoDir } = await import("../server/services/videoMedia");
const { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } = await import("../shared/storyMaterial");
const { rememberStoryFinishedFilm } = await import("../server/repositories/storyFinishedFilm");
const { readStoryFilmState, startStoryFilmUpdate, confirmStoryFilmUpdate, readStoryFilmUpdateStatus } = await import("../server/services/storyFilmUpdate");
const { waitForStoryFilmUpdateJob } = await import("../server/services/storyFilmUpdateJobs");
await getDb();
const storyId = (await createStory({ userId: 1, title: "确认后付费出片", body: {
  _revision: 1,
  shots: [{ stableShotId: "stable-1", shotNo: 1, scriptText: "窗边的早晨", promptDraft: "晨光窗台", videoPrompt: "镜头缓慢推近窗台" }],
} })).id;
await mkdir(localImageDir(), { recursive: true });
await mkdir(localVideoDir(), { recursive: true });
await sharp({ create: { width: 640, height: 640, channels: 3, background: { r: 210, g: 170, b: 120 } } }).png()
  .toFile(path.join(localImageDir(), "paid-confirm.png"));
const image = await createGeneratedImage({ storyId, userId: 1, shotNo: "1", shotIdentity: "stable-1",
  imageKey: "paid-confirm.png", imageUrl: "/api/images/paid-confirm.png", prompt: "晨光窗台", isCurrent: true });
await assignStoryImageToShot({ imageId: image.id, storyId, userId: 1, shotNo: "1", shotIdentity: "stable-1" });
memoryState.storyTimelines.push({ id: 8101, storyId, userId: 1, version: 1,
  items: [{ stableShotId: "stable-1", included: true, position: 0, plannedDurationMs: 5000,
    durationFrames: timelineMsToFrames(5000), transform: DEFAULT_TIMELINE_TRANSFORM }],
  createdAt: new Date(), updatedAt: new Date() } as never);
const stamp = Date.now() - 60_000;
const baseVideo = path.join(localVideoDir(), `base-${storyId}.mp4`);
execFileSync("ffmpeg", ["-y", "-loop", "1", "-i", path.join(localImageDir(), "paid-confirm.png"),
  "-t", "5", "-vf", "scale=640:640", "-r", "30", "-c:v", "libx264", "-pix_fmt", "yuv420p", baseVideo], { stdio: "ignore" });
await copyFile(baseVideo, path.join(localVideoDir(), `export-${storyId}-${stamp}.mp4`));
await rememberStoryFinishedFilm(1, storyId, { createdAt: stamp, durationSec: 5,
  videoUrl: `/api/videos/export-${storyId}-${stamp}.mp4`,
  shotRanges: [{ shotNo: 1, shotId: "stable-1", startMs: 0, endMs: 5000 }] });
const before = await readStoryFilmState({ userId: 1, storyId });
const started = await startStoryFilmUpdate({ userId: 1, storyId,
  expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: stamp,
  edits: [{ shotId: "stable-1", field: "videoPrompt", value: "镜头快速推近，晨光变亮" }] });
console.log("start", started.status, started.status === "quote_required" ? JSON.stringify(started.job.quote) : "");
if (started.status !== "quote_required") throw new Error(JSON.stringify(started));
console.log("confirm with ceiling", started.job.quote!.estimatedCny);
const confirmed = await confirmStoryFilmUpdate({ userId: 1, storyId, jobId: started.job.id,
  accepted: true, maxCny: started.job.quote!.estimatedCny });
console.log("confirm", confirmed?.status, confirmed?.stage);
await waitForStoryFilmUpdateJob(started.job.id);
const job = await readStoryFilmUpdateStatus({ userId: 1, storyId, jobId: started.job.id });
console.log("job", job?.status, job?.error ?? "");
const after = await readStoryFilmState({ userId: 1, storyId });
console.log("versions", after?.versions.map(v => v.createdAt));
console.log("latest", after?.film?.durationSec, "sec", after?.film?.videoUrl);
if (job?.status !== "succeeded") process.exitCode = 1;
