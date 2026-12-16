/** Full chain for a dialogue change: quote -> confirm -> paid TTS -> adopt -> versioned export. */
import { mkdtemp, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
const root = await mkdtemp(path.join(os.tmpdir(), "paid-voice-"));
process.env.NODE_ENV = "development";
process.env.DATABASE_URL = "";
process.env.DT_ISOLATED_PREVIEW = "1";
process.env.LOCAL_PERSIST_PATH = path.join(root, "local-persist.json");
process.env.LOCAL_COMPUTE_UNLIMITED = "true";
const { getDb, memoryState } = await import("../server/repositories/runtime");
const { createStory } = await import("../server/repositories/stories");
const { createGeneratedImage, assignStoryImageToShot } = await import("../server/repositories/images");
const { localImageDir } = await import("../server/services/imageGen");
const { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } = await import("../shared/storyMaterial");
const { exportStoryTimeline } = await import("../server/services/videoExport");
const { readStoryFilmState, startStoryFilmUpdate, confirmStoryFilmUpdate, readStoryFilmUpdateStatus } = await import("../server/services/storyFilmUpdate");
const { waitForStoryFilmUpdateJob } = await import("../server/services/storyFilmUpdateJobs");
await getDb();
const storyId = (await createStory({ userId: 1, title: "台词出片验收", body: {
  _revision: 1,
  shots: [{ stableShotId: "stable-1", shotNo: 1, scriptText: "窗边的早晨", dialogue: "早安" }],
} })).id;
await mkdir(localImageDir(), { recursive: true });
await sharp({ create: { width: 640, height: 640, channels: 3, background: { r: 200, g: 170, b: 120 } } }).png()
  .toFile(path.join(localImageDir(), "voice-bg.png"));
const image = await createGeneratedImage({ storyId, userId: 1, shotNo: "1", shotIdentity: "stable-1",
  imageKey: "voice-bg.png", imageUrl: "/api/images/voice-bg.png", prompt: "窗台", isCurrent: true });
await assignStoryImageToShot({ imageId: image.id, storyId, userId: 1, shotNo: "1", shotIdentity: "stable-1" });
memoryState.storyTimelines.push({ id: 8201, storyId, userId: 1, version: 1,
  items: [{ stableShotId: "stable-1", included: true, position: 0, plannedDurationMs: 5000,
    durationFrames: timelineMsToFrames(5000), transform: DEFAULT_TIMELINE_TRANSFORM }],
  extensions: { subtitleTracks: { tracks: [{ id: "main", name: "字幕", cues: [{
    id: "cue-voice-1", startFrame: 0, durationFrames: 150, text: "早安",
    provenance: { kind: "shot-dialogue", stableShotId: "stable-1" },
    sourceTextRevision: 1, textEdited: true, timingEdited: true, textRevision: 1,
  }] }] } },
  createdAt: new Date(), updatedAt: new Date() } as never);
const base = await exportStoryTimeline({ storyId, userId: 1 });
if (base.status !== "ok") throw new Error("base export failed: " + base.error);
console.log("base film", base.videoUrl);
const before = await readStoryFilmState({ userId: 1, storyId });
const started = await startStoryFilmUpdate({ userId: 1, storyId,
  expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: before!.film!.createdAt,
  edits: [{ shotId: "stable-1", field: "dialogue", value: "早安，今天也要好好吃饭" }] });
console.log("start", started.status, started.status === "quote_required" ? JSON.stringify(started.job.quote) : "");
if (started.status !== "quote_required") throw new Error(JSON.stringify(started));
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
