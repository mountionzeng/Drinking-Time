/** One real paid 5s economy video on a synthetic shot, then a versioned export. */
import { mkdtemp, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
const root = await mkdtemp(path.join(os.tmpdir(), "paid-picture-"));
process.env.NODE_ENV = "development";
process.env.DATABASE_URL = "";
process.env.DT_ISOLATED_PREVIEW = "1";
process.env.LOCAL_PERSIST_PATH = path.join(root, "local-persist.json");
process.env.LOCAL_COMPUTE_UNLIMITED = "true";
const { getDb } = await import("../server/repositories/runtime");
const { createStory } = await import("../server/repositories/stories");
const { createGeneratedImage, assignStoryImageToShot } = await import("../server/repositories/images");
const { localImageDir } = await import("../server/services/imageGen");
const { localVideoDir } = await import("../server/services/videoMedia");
const { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } = await import("../shared/storyMaterial");
const { memoryState } = await import("../server/repositories/runtime");
const { startShotVideoJob, refreshVideoTakeStatus } = await import("../server/services/videoJobs");
const { setVideoTimelineSelection } = await import("../server/repositories/videos");
const { saveVideoWorkVersion, exportVideoWorkVersion } = await import("../server/services/videoWorkflow");
const { randomUUID } = await import("node:crypto");
await getDb();
const storyId = (await createStory({ userId: 1, title: "付费出片本机验收", body: {
  _revision: 1,
  shots: [{ stableShotId: "stable-1", shotNo: 1, scriptText: "窗边的早晨", promptDraft: "晨光里的窗台", videoPrompt: "镜头缓慢推近窗台" }],
} })).id;
await mkdir(localImageDir(), { recursive: true });
await mkdir(localVideoDir(), { recursive: true });
await sharp({ create: { width: 640, height: 640, channels: 3, background: { r: 220, g: 180, b: 130 } } }).png()
  .toFile(path.join(localImageDir(), "paid-smoke.png"));
const image = await createGeneratedImage({ storyId, userId: 1, shotNo: "1", shotIdentity: "stable-1",
  imageKey: "paid-smoke.png", imageUrl: "/api/images/paid-smoke.png", prompt: "晨光窗台", isCurrent: true });
await assignStoryImageToShot({ imageId: image.id, storyId, userId: 1, shotNo: "1", shotIdentity: "stable-1" });
memoryState.storyTimelines.push({ id: 8001, storyId, userId: 1, version: 1,
  items: [{ stableShotId: "stable-1", included: true, position: 0, plannedDurationMs: 5000,
    durationFrames: timelineMsToFrames(5000), transform: DEFAULT_TIMELINE_TRANSFORM }],
  createdAt: new Date(), updatedAt: new Date() } as never);

console.log("submitting paid economy video; quoted ~0.54 CNY, duration 5s");
const started = await startShotVideoJob({ storyId, shotNo: 1, stableShotId: "stable-1", imageId: image.id,
  prompt: "镜头缓慢推近窗台，晨光渐亮", durationSec: 5, renderMode: "economy", directorPromptApproved: true }, 1);
if (started.status !== "ok") throw new Error(started.error);
console.log("take", started.take.id, started.take.status, "task", started.take.taskId);
let take = started.take;
for (let i = 0; i < 60; i++) {
  await new Promise(resolve => setTimeout(resolve, 5000));
  const refreshed = await refreshVideoTakeStatus(take.id, 1);
  if (refreshed.status !== "ok") { console.log("refresh error", refreshed.error); continue; }
  take = refreshed.take;
  console.log("poll", i + 1, take.status);
  if (take.status === "available") break;
  if (["failed", "error", "unfollowable"].includes(take.status)) throw new Error(take.errorMessage ?? take.status);
}
if (take.status !== "available" || !take.videoUrl) throw new Error("take not available: " + take.status);
await setVideoTimelineSelection({ storyId, userId: 1, stableShotId: "stable-1", takeId: take.id,
  rangeId: null, selectionType: "full_take" });
const actor = { userId: 1, name: "本机作者" };
const versionId = randomUUID();
await saveVideoWorkVersion({ storyId, userId: 1, id: versionId, actor,
  intent: { purpose: "付费出片本机验收", audience: "本机", platform: "本机" }, summary: "真实付费视频" });
const record = await exportVideoWorkVersion({ storyId, userId: 1, id: versionId, exportId: randomUUID(),
  aspectRatio: "1:1", actor, onStage: stage => console.log("stage", stage) });
console.log("export", record.status, record.videoUrl, record.error ?? "");
if (record.status !== "ready") throw new Error(record.error ?? "export failed");
console.log("DONE film", record.videoUrl, record.durationSec);
