import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import * as s from "../drizzle/schema";
import { storyMailboxRouter } from "./routers/storyMailbox";
import { createStory } from "./repositories/stories";
import { getDb, memoryState, resetMemoryStateForTesting } from "./repositories/runtime";
import { ENV } from "./_core/env";
import { localVideoDir } from "./services/videoMedia";
import { DEFAULT_TIMELINE_TRANSFORM } from "../shared/storyMaterial";
import { mailboxMediaChanges } from "./repositories/storyMailboxVideoTracks";
import { emptyAudioState, insertAudioClip } from "../shared/timelineAudioModel";

const api = (id: number) => storyMailboxRouter.createCaller({
  user: { id, name: id === 1 ? "作者林" : "好友岱" }, req: {}, res: {},
} as TrpcContext);
const at = new Date("2026-12-08T08:00:00Z");
let dir: string;

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "");
  dir = await mkdtemp(path.join(tmpdir(), "collab-flow-"));
  vi.stubEnv("LOCAL_AUDIO_DIR", dir);
  resetMemoryStateForTesting();
  await getDb();
  // 同一文件里的多个用例共用测试媒体目录，先清干净，避免 take 文件名撞车。
  await rm(localVideoDir(), { recursive: true, force: true });
  vi.spyOn(ENV, "cookieSecret", "get").mockReturnValue("collab-flow-cookie-secret-32-characters");
  memoryState.users.push(
    { id: 1, name: "作者林" } as s.User,
    { id: 2, name: "好友岱" } as s.User,
  );
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

function blocks(body: string): s.StoryChapter["blocks"] {
  return { body, blockIds: ["line"], containsAiText: false, settings: null, coverKey: null,
    bodyTextureKey: null, images: {}, illustrations: [] };
}

/** 两镜故事：第 1 镜给好友改，第 2 镜用来证明采用时不会被连带覆盖。 */
async function authorStory() {
  const { id } = await createStory({ userId: 1, title: "满城 · 协作流程", body: {
    shots: [
      { stableShotId: "paper", shotNo: 1, subject: "纸飞机" },
      { stableShotId: "window", shotNo: 2, subject: "窗边" },
    ],
  } });
  memoryState.storyChapters.push({ id: 101, storyId: id, userId: 1, position: 0, title: "开场",
    blocks: blocks("飞机穿过窗边。"), layout: null, version: 1, createdAt: at, updatedAt: at });
  const take: s.VideoTake = {
    id: 501, storyId: id, userId: 1, stableShotId: "paper", sourceImageId: null, status: "available",
    promptCompilationId: null, taskId: null, provider: "302", model: "video", prompt: "", subtitle: null,
    durationSec: 5, aspectRatio: "16:9", videoKey: "take-501.mp4", videoUrl: "/api/videos/take-501.mp4",
    errorMessage: null, parameterSnapshot: null, idempotencyKey: null, extractionCapability: "available",
    createdAt: at, updatedAt: at,
  };
  const secondTake = { ...take, id: 502, stableShotId: "window", videoKey: "take-502.mp4", videoUrl: "/api/videos/take-502.mp4" };
  memoryState.videoTakes.push(take, secondTake);
  memoryState.videoTimelineSelections.push(
    { id: 701, storyId: id, userId: 1, stableShotId: "paper", takeId: 501, rangeId: null, selectionType: "full_take", createdAt: at, updatedAt: at },
    { id: 702, storyId: id, userId: 1, stableShotId: "window", takeId: 502, rangeId: null, selectionType: "full_take", createdAt: at, updatedAt: at });
  memoryState.storyTimelines.push({ id: 1, storyId: id, userId: 1, version: 5, items: [
    { stableShotId: "paper", included: true, position: 0, timelineStartFrame: 30, durationFrames: 90,
      plannedDurationMs: 3000, transform: DEFAULT_TIMELINE_TRANSFORM },
    { stableShotId: "window", included: true, position: 1, timelineStartFrame: 180, durationFrames: 30,
      plannedDurationMs: 1000, transform: DEFAULT_TIMELINE_TRANSFORM },
  ], createdAt: at, updatedAt: at });
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
    "testsrc2=s=96x64:r=30:d=5", "-an", "-c:v", "libx264", path.join(localVideoDir(), "take-501.mp4")]);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
    "testsrc2=s=64x96:r=30:d=2", "-an", "-c:v", "libx264", path.join(localVideoDir(), "take-502.mp4")]);
  return id;
}

it("sees a friend's text and video edits, adopts the chapter and drags the clip in, with two distinct accounts", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  const alice = api(1), bob = api(2);
  const storyId = await authorStory();

  const preview = await alice.preview({ storyId });
  const issued = await alice.prepareFriendInvite({ storyId, mode: "edit", requestId: randomUUID(),
    fingerprint: preview.fingerprint });
  const invite = { id: issued.id, proof: issued.path.split("/").at(-1)! };
  const copy = await bob.joinCollaboration(invite);

  // 好友刚加入时作者就能看到「加入了协作」，不必等好友先保存。
  expect((await alice.collaborations({ storyId })).map(update => update.joined)).toEqual([true]);
  // 好友还没改视频，作者这边是空的但知道有协作方。
  expect(await alice.peerVideoTracks({ storyId })).toEqual({ hasPeers: true, tracks: [] });

  // 好友改第 1 镜的正文和时长，第 2 镜保持不动。
  const { listChapters, saveChapterContent } = await import("./repositories/chapters");
  const friendChapters = await listChapters(copy.storyId, 2, "all");
  const chapter = friendChapters[0];
  const edited = "飞机穿过窗边。天亮了。";
  await saveChapterContent({ id: chapter.id, userId: 2, expectedVersion: chapter.version, reason: "save",
    content: { blocks: { ...chapter.blocks, body: edited } } });
  const { updateStoryTimeline, getStoryTimeline } = await import("./repositories/timelines");
  const friendTimeline = await getStoryTimeline(copy.storyId, 2);
  expect(friendTimeline).toBeTruthy();
  await updateStoryTimeline({ storyId: copy.storyId, userId: 2, expectedVersion: friendTimeline!.version, items: [
    { stableShotId: "paper", included: true, position: 0, timelineStartFrame: 30, durationFrames: 120,
      plannedDurationMs: 4000, transform: DEFAULT_TIMELINE_TRANSFORM },
    { stableShotId: "window", included: true, position: 1, timelineStartFrame: 180, durationFrames: 30,
      plannedDurationMs: 1000, transform: DEFAULT_TIMELINE_TRANSFORM },
  ] });

  // 好友的视频改动实时可见；正文改动要等一次刷新形成不可变记录。
  const liveTracks = await alice.peerVideoTracks({ storyId });
  expect(liveTracks.tracks[0]?.clips[0]).toMatchObject({ id: "primary:paper", change: "updated", startFrame: 30, durationFrames: 120 });
  const updates = await alice.refreshCollaborations({ storyId });
  expect(updates[0]?.entryId).toBeTruthy();
  const tracks = await alice.peerVideoTracks({ storyId });

  // 对照按章返回「修改前 / 修改后 / 我的正文」。
  const review = await alice.reviewCollaboration({ storyId, entryId: updates[0].entryId });
  expect(review.chapters[0]).toMatchObject({ title: "开场", before: "飞机穿过窗边。", after: edited, mine: "飞机穿过窗边。" });

  // 采用好友正文：作者原文变成新版本，旧正文保留为一个版本。
  const adopted = await alice.adoptCollaborationText({ storyId, entryId: updates[0].entryId, friendChapterId: review.chapters[0].id });
  const ownerChapter = (await listChapters(storyId, 1, "all"))[0];
  expect(adopted.version).toBe(ownerChapter.version);
  expect(ownerChapter.blocks.body).toBe(edited);
  expect(memoryState.storyChapterVersions.some(version => version.reason === "adopt-collaboration")).toBe(true);

  // 拖入好友片段：新素材落在作者库里，原 take 和第 2 镜都不受牵连。
  const ledgerBefore = memoryState.creditLedgerEntries.length;
  const holdsBefore = memoryState.creditHolds.length;
  const peerTrack = tracks.tracks[0];
  const peerClip = peerTrack.clips[0];
  const beforeTimeline = await getStoryTimeline(storyId, 1);
  const adoptInput = { storyId, threadId: peerTrack.id, clipId: peerClip.id, revision: peerClip.revision!,
    expectedVersion: beforeTimeline!.version, layer: 0 };
  await alice.adoptPeerClip(adoptInput);
  const afterTimeline = await getStoryTimeline(storyId, 1);
  const ownerTakeIds = memoryState.videoTakes.filter(t => t.storyId === storyId && t.userId === 1).map(t => t.id);
  expect(ownerTakeIds).toContain(501);
  expect(ownerTakeIds.length).toBeGreaterThan(2);
  const ownerItems = afterTimeline!.items as Array<{ stableShotId: string; timelineStartFrame?: number; durationFrames?: number }>;
  expect(ownerItems.find(item => item.stableShotId === "window"))
    .toMatchObject({ timelineStartFrame: 180, durationFrames: 30 });
  // 采用好友片段不产生新扣费或预占。
  expect(memoryState.creditLedgerEntries.length).toBe(ledgerBefore);
  expect(memoryState.creditHolds.length).toBe(holdsBefore);

  // 剪辑线版本过期时禁止采用，并要求刷新。
  await expect(alice.adoptPeerClip({ ...adoptInput, expectedVersion: beforeTimeline!.version - 1 }))
    .rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("刷新") });
});

it("refuses a second window of the author's own account and does not fake a peer track", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  const alice = api(1);
  const storyId = await authorStory();
  const preview = await alice.preview({ storyId });
  const issued = await alice.prepareFriendInvite({ storyId, mode: "edit", requestId: randomUUID(),
    fingerprint: preview.fingerprint });
  const invite = { id: issued.id, proof: issued.path.split("/").at(-1)! };
  // 同账号再开一个窗口就是作者本人：加入被拒，协作列表为空，这正是真实测试里看不到对方的直接原因。
  await expect(alice.joinCollaboration(invite)).rejects.toBeTruthy();
  expect(await alice.collaborations({ storyId })).toEqual([]);
  expect(await alice.peerVideoTracks({ storyId })).toEqual({ hasPeers: false, tracks: [] });
});

it("adopts a peer clip into a story whose own timeline was never saved", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  const alice = api(1), bob = api(2);
  const storyId = await authorStory();
  const preview = await alice.preview({ storyId });
  const issued = await alice.prepareFriendInvite({ storyId, mode: "edit", requestId: randomUUID(),
    fingerprint: preview.fingerprint });
  const invite = { id: issued.id, proof: issued.path.split("/").at(-1)! };
  const copy = await bob.joinCollaboration(invite);
  const { updateStoryTimeline, getStoryTimeline } = await import("./repositories/timelines");
  const friendTimeline = await getStoryTimeline(copy.storyId, 2);
  await updateStoryTimeline({ storyId: copy.storyId, userId: 2, expectedVersion: friendTimeline!.version, items: [
    { stableShotId: "paper", included: true, position: 0, timelineStartFrame: 30, durationFrames: 120,
      plannedDurationMs: 4000, transform: DEFAULT_TIMELINE_TRANSFORM },
    { stableShotId: "window", included: true, position: 1, timelineStartFrame: 180, durationFrames: 30,
      plannedDurationMs: 1000, transform: DEFAULT_TIMELINE_TRANSFORM },
  ] });
  await alice.refreshCollaborations({ storyId });
  const tracks = await alice.peerVideoTracks({ storyId });
  const peerClip = tracks.tracks[0].clips[0];
  // 作者的故事从没保存过剪辑线：这正是正式站上真实存在的状态。
  memoryState.storyTimelines = memoryState.storyTimelines.filter(row => !(row.storyId === storyId && row.userId === 1));
  await alice.adoptPeerClip({ storyId, threadId: tracks.tracks[0].id, clipId: peerClip.id,
    revision: peerClip.revision!, expectedVersion: 0, layer: 0 });
  const materialized = await getStoryTimeline(storyId, 1);
  expect(materialized).toBeTruthy();
  // 采用产生的片段真的进了作者素材库，原来的 take 仍在。
  const ownerTakes = memoryState.videoTakes.filter(t => t.storyId === storyId && t.userId === 1);
  expect(ownerTakes.map(t => t.id)).toContain(501);
  expect(ownerTakes.some(t => t.model === "collaboration" && t.provider === "local")).toBe(true);
});

it("links changed sound placements only to available shared audio, never to removed clips", () => {
  const base = { body: {}, videos: [], selections: [], ranges: [], timeline: null };
  const result = insertAudioClip(emptyAudioState(), { id: "voice", kind: "narration", assetId: 9, timelineStartFrame: 30, sourceOutFrame: 60 });
  if (result.status === "error") throw new Error(result.message);
  const placed = { ...base, timeline: { items: [], extensions: { audioTracks: result.state } } };
  const assets = [{ id: "asset:audio:9", kind: "audio" }];
  expect(mailboxMediaChanges(base, placed, assets)[0]).toMatchObject({ audioAssetId: assets[0].id, startFrame: 30, durationFrames: 60 });
  expect(mailboxMediaChanges(base, placed)[0]).not.toHaveProperty("audioAssetId");
  expect(mailboxMediaChanges(placed, base, assets)[0]).not.toHaveProperty("audioAssetId");
  expect(mailboxMediaChanges(placed, placed, assets)).toEqual([]);
});
