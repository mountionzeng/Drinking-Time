/**
 * Local end-to-end smoke for the film update path.
 * Uses an isolated memory DB + real ffmpeg export; no paid provider is called.
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const root = await mkdtemp(path.join(os.tmpdir(), "film-update-smoke-"));
process.env.NODE_ENV = "development";
process.env.DATABASE_URL = "";
process.env.DT_ISOLATED_PREVIEW = "1";
process.env.LOCAL_PERSIST_PATH = path.join(root, "local-persist.json");
process.env.LOCAL_COMPUTE_UNLIMITED = "true";

const { getDb, memoryState } = await import("../server/repositories/runtime");
const { createStory } = await import("../server/repositories/stories");
const { rememberStoryFinishedFilm } = await import("../server/repositories/storyFinishedFilm");
const { localVideoDir } = await import("../server/services/videoMedia");
const { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } = await import("../shared/storyMaterial");
const { readStoryFilmState, startStoryFilmUpdate, readStoryFilmUpdateStatus } = await import("../server/services/storyFilmUpdate");
const { waitForStoryFilmUpdateJob } = await import("../server/services/storyFilmUpdateJobs");

await getDb();
const storyId = (await createStory({ userId: 1, title: "本机更新验收", body: {
  _revision: 1,
  shots: [{ stableShotId: "stable-1", shotNo: 1, scriptText: "窗边的早晨", dialogue: "早安", sound: "旧风声" }],
} })).id;
await mkdir(localVideoDir(), { recursive: true });
const takeKey = `take-${storyId}.mp4`;
execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=2",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:v", "libx264", "-c:a", "aac", "-shortest",
  path.join(localVideoDir(), takeKey)], { stdio: "ignore" });
const now = Date.now();
const createStamp = now - 60_000;
const exportKey = `export-${storyId}-${createStamp}.mp4`;
await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), exportKey));
memoryState.videoTakes.push({ id: 9001, storyId, userId: 1, stableShotId: "stable-1", status: "available",
  model: "test", provider: "local", videoUrl: `/api/videos/${takeKey}`, videoKey: takeKey, durationSec: 2,
  createdAt: new Date(), updatedAt: new Date() } as never);
memoryState.videoTimelineSelections.push({ id: 9001, storyId, userId: 1, stableShotId: "stable-1",
  takeId: 9001, rangeId: null, selectionType: "full_take", createdAt: new Date(), updatedAt: new Date() } as never);
memoryState.storyTimelines.push({ id: 9001, storyId, userId: 1, version: 1,
  items: [{ stableShotId: "stable-1", included: true, position: 0, plannedDurationMs: 2000,
    durationFrames: timelineMsToFrames(2000), transform: DEFAULT_TIMELINE_TRANSFORM }],
  createdAt: new Date(), updatedAt: new Date() } as never);
await rememberStoryFinishedFilm(1, storyId, { createdAt: createStamp, durationSec: 2,
  videoUrl: `/api/videos/${exportKey}`,
  shotRanges: [{ shotNo: 1, shotId: "stable-1", startMs: 0, endMs: 2000 }] });

const before = await readStoryFilmState({ userId: 1, storyId });
console.log("before versions:", before?.versions.map(v => v.createdAt));
const result = await startStoryFilmUpdate({ userId: 1, storyId,
  expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: createStamp,
  edits: [{ shotId: "stable-1", field: "sound", value: "雨声渐强" }] });
console.log("start:", result.status);
if (result.status !== "queued") throw new Error(JSON.stringify(result));
await waitForStoryFilmUpdateJob(result.job.id);
const job = await readStoryFilmUpdateStatus({ userId: 1, storyId, jobId: result.job.id });
console.log("job:", job?.status, job?.filmCreatedAt, job?.error ?? "");
const after = await readStoryFilmState({ userId: 1, storyId });
console.log("after versions:", after?.versions.map(v => v.createdAt));
console.log("playing latest:", after?.film?.durationSec, "sec", after?.film?.shotRanges);
