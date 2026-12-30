import { randomUUID } from "node:crypto";
import { z } from "zod";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as accountIdentity from "./services/accountIdentity";
import { executeWorkspace } from "./services/wechatWorkspace";
import { webStoryRef } from "./services/wechatStoryRef";
import { initializeSubtitlesForStory } from "./services/timelineSubtitleEditing";
import { getPublishingBodyDocument } from "./services/publishingPersistence";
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

it("keeps picture placement and never treats a legacy storyboard as an editable chapter",async()=>{
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
  vi.spyOn(accountIdentity,"findWechatWalletOwner").mockResolvedValue(1);
  const storyId=await authorStory(),subject="shiguang:"+"f".repeat(64);
  const ref=webStoryRef(subject,1,storyId);
  const row=memoryState.storyChapters[0];
  const picture='![图片](/api/images/cover.png "book:0,0,1,1,1" "video:/api/videos/take-501.mp4")';
  row.blocks.body="开头\n"+picture;
  row.blocks.blockIds=["first","picture"];
  const write={ref,op:"write" as const,chapterId:row.id,version:row.version,text:"只保留正文"};
  expect(await executeWorkspace(subject,write)).toEqual({status:"layout"});
  expect(row.blocks.body).toContain(picture);
  expect(await executeWorkspace(subject,{...write,text:"新开头\n"+picture})).toMatchObject({status:"ok"});
  expect(row.blocks.blockIds[1]).toBe("picture");
  row.blocks.writingStyle=[{id:"s1",format:"shot",parentId:null,collapsed:false}];
  await expect(executeWorkspace(subject,{...write,version:row.version})).rejects.toMatchObject({code:"NOT_FOUND"});
});

it("满城 · two shots and a platform draft without chapter rows stay editable across devices",async()=>{
  const userId=2,subject="shiguang:"+"2".repeat(64);
  vi.spyOn(accountIdentity,"findWechatWalletOwner").mockResolvedValue(userId);
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
  const shots=[{stableShotId:"paper",shotNo:1,dialogue:"开场"},{stableShotId:"window",shotNo:2}];
  const {id:storyId}=await createStory({userId,title:"满城 · 微信协作测试",body:{_revision:1,shots}});
  const ref=webStoryRef(subject,userId,storyId);
  const {getStoryTimeline,updateStoryTimeline}=await import("./repositories/timelines");
  const items=shots.map((s,position)=>({stableShotId:s.stableShotId,position,included:true,plannedDurationMs:10000}));
  await updateStoryTimeline({storyId,userId,expectedVersion:0,items});
  await initializeSubtitlesForStory({storyId,userId,operation:{editorSessionEpoch:"phone",operationId:randomUUID()},
    candidates:[{startFrame:300,durationFrames:300,text:"字幕原文",sourceTextRevision:1,provenance:{kind:"shot-dialogue",stableShotId:"window"}}]});
  const initial=z.object({scope:z.string(),version:z.number()}).parse(await executeWorkspace(subject,{op:"chapter",ref,chapterId:0}));
  expect(initial.version).toBe(0);
  expect(memoryState.storyChapters).toHaveLength(0);
  const write={op:"write" as const,ref,chapterId:0,version:0,scope:initial.scope,text:"窗前的灯"};
  expect(await executeWorkspace(subject,write)).toMatchObject({status:"ok"});
  expect((await getPublishingBodyDocument(storyId,userId)).body).toBe(write.text);
  expect(await executeWorkspace(subject,{...write,text:"旧稿"})).toEqual({status:"conflict"});
  const media=z.object({version:z.number(),shots:z.array(z.unknown()),cues:z.array(z.object({id:z.string(),textRevision:z.number()}))})
    .parse(await executeWorkspace(subject,{ref,op:"media"}));
  expect(media.shots).toHaveLength(2);
  const cue=media.cues[0];
  const edit={ref,op:"subtitle" as const,cueId:cue.id,textRevision:cue.textRevision,version:media.version,text:"第二镜字幕"};
  expect(await executeWorkspace(subject,edit)).toMatchObject({status:"ok"});
  expect(await executeWorkspace(subject,{...edit,text:"覆盖"})).toEqual({status:"conflict"});
  const after=await executeWorkspace(subject,{ref,op:"media"});
  expect(after).toMatchObject({cues:[{text:edit.text,startMs:10000,durationMs:10000}]});
  expect((await getStoryTimeline(storyId,userId))?.items).toEqual(items);
  expect((await getPublishingBodyDocument(storyId,userId)).body).toBe(write.text);
});

it("keeps the prior platform draft and the peer's version when adopting from another device",async()=>{
  vi.stubEnv("WECHAT_MAILBOX_ENABLED","true");
  const alice=api(1),bob=api(2);
  const storyId=await authorStory();
  memoryState.storyChapters=[];
  const {workspacePublishing,saveWorkspacePublishing}=await import("./services/workspacePublishing");
  const {getPublishingDraftState}=await import("./services/publishingPersistence");
  const write=async(user:number,story:number,text:string)=>{
    const current=await workspacePublishing(user,story);
    return saveWorkspacePublishing(user,story,{...current,text});
  };
  await write(1,storyId,"我的旧稿");
  const {fingerprint}=await alice.preview({storyId});
  const invite=await alice.prepareFriendInvite({storyId,mode:"edit",requestId:randomUUID(),fingerprint});
  const copy=await bob.joinCollaboration({id:invite.id,proof:invite.path.split("/").at(-1)!});
  await write(2,copy.storyId,"协作者的改动");
  const [{entryId}]=await alice.refreshCollaborations({storyId});
  const {chapters:[target]}=await alice.reviewCollaboration({storyId,entryId});
  expect(target).toMatchObject({id:0,mine:"我的旧稿",after:"协作者的改动"});
  const adopt={storyId,entryId,friendChapterId:0,expectedVersion:target.version,scope:target.scope};
  await expect(alice.adoptCollaborationText({...adopt,scope:"0".repeat(64)})).rejects.toMatchObject({code:"CONFLICT"});
  await alice.adoptCollaborationText(adopt);
  await expect(alice.adoptCollaborationText(adopt)).rejects.toMatchObject({code:"CONFLICT"});
  expect((await workspacePublishing(1,storyId)).text).toBe("协作者的改动");
  const {publishing}=await getPublishingDraftState(storyId,1);
  expect(publishing.versions?.some(v=>v.drafts[v.activePlatform]?.content.body==="我的旧稿")).toBe(true);
  expect((await workspacePublishing(2,copy.storyId)).text).toBe("协作者的改动");
});

it("applies each direction's preferences across devices, including live video access",async()=>{
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
  vi.stubEnv("WECHAT_MAILBOX_ENABLED","true");
  const alice=api(1),bob=api(2),storyId=await authorStory();
  const {fingerprint}=await alice.preview({storyId});
  const invite=await alice.prepareFriendInvite({storyId,mode:"edit",requestId:randomUUID(),fingerprint});
  const copy=await bob.joinCollaboration({id:invite.id,proof:invite.path.split("/").at(-1)!});
  const [{threadId}]=await alice.collaborationPreferences({storyId});
  const a="shiguang:"+"1".repeat(64);
  vi.spyOn(accountIdentity,"findWechatWalletOwner").mockResolvedValue(1);
  const ref=webStoryRef(a,1,storyId);
  await executeWorkspace(a,{op:"prefs",ref,threadId,field:"receive",enabled:false});
  expect(await alice.collaborationPreferences({storyId})).toMatchObject([{push:true,receive:false}]);
  expect(await bob.collaborationPreferences({storyId:copy.storyId})).toMatchObject([{push:true,receive:true}]);
  await expect(bob.changeCollaborationPreference({storyId,threadId,field:"receive",enabled:true})).rejects.toThrow();
  const {getStoryTimeline,updateStoryTimeline}=await import("./repositories/timelines");
  const timeline=await getStoryTimeline(copy.storyId,2);
  await updateStoryTimeline({storyId:copy.storyId,userId:2,expectedVersion:timeline!.version,
    items:[{stableShotId:"paper",included:true,position:0,timelineStartFrame:30,durationFrames:120,plannedDurationMs:4000,transform:DEFAULT_TIMELINE_TRANSFORM}]});
  const count=memoryState.storyMailboxEntries.filter(e=>e.senderId===2).length;
  expect(await alice.refreshCollaborations({storyId})).toEqual([]);
  expect(memoryState.storyMailboxEntries.filter(e=>e.senderId===2)).toHaveLength(count);
  expect((await alice.peerVideoTracks({storyId})).tracks).toEqual([]);
  const toggle=(enabled:boolean)=>bob.changeCollaborationPreference({storyId:copy.storyId,threadId,field:"push",enabled});
  await toggle(false);
  await alice.changeCollaborationPreference({storyId,threadId,field:"receive",enabled:true});
  expect(await executeWorkspace(a,{op:"updates",ref})).toMatchObject({letters:[],tracks:[],preferences:[{receive:true}]});
  await toggle(true);
  const track=(await alice.peerVideoTracks({storyId})).tracks[0];
  expect(track.clips[0].revision).toBeTruthy();
  await toggle(false);
  await expect(alice.adoptPeerClip({storyId,threadId,clipId:track.clips[0].id,revision:track.clips[0].revision!,
    expectedVersion:1,layer:0})).rejects.toThrow();
});

it("shares chapter edits, syncs seen status and stops serving updates after revocation",async()=>{
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
  vi.stubEnv("WECHAT_MAILBOX_ENABLED","true");
  const alice=api(1),bob=api(2), storyId=await authorStory();
  const preview=await alice.preview({storyId});
  const issued=await alice.prepareFriendInvite({storyId,mode:"edit",requestId:randomUUID(),fingerprint:preview.fingerprint});
  const copy=await bob.joinCollaboration({id:issued.id,proof:issued.path.split("/").at(-1)!});
  const a="shiguang:"+"1".repeat(64),b="shiguang:"+"2".repeat(64);
  vi.spyOn(accountIdentity,"findWechatWalletOwner").mockImplementation(async subject=>subject===a?1:2);
  const ref=webStoryRef(a,1,storyId);
  const {listChapters}=await import("./repositories/chapters");
  const [chapter]=await listChapters(copy.storyId,2,"text");
  expect(await executeWorkspace(b,{op:"write",ref:webStoryRef(b,2,copy.storyId),chapterId:chapter.id,version:chapter.version,text:"新稿"})).toMatchObject({status:"ok"});
  const feed=z.object({letters:z.array(z.object({entryId:z.string()}))}).parse(await executeWorkspace(a,{ref,op:"updates"}));
  const {entryId}=feed.letters[0];
  expect(await executeWorkspace(a,{ref,op:"unread"})).toMatchObject({unread:true});
  expect((await listChapters(storyId,1))[0].blocks.body).not.toBe("新稿");
  expect(await executeWorkspace(a,{ref,op:"review",entryId})).toMatchObject({chapters:[{after:"新稿",version:1}]});
  const threadId = (await alice.collaborationPreferences({storyId}))[0].threadId;
  const receive = (enabled: boolean) => alice.changeCollaborationPreference({storyId, threadId, field: "receive", enabled});
  await receive(false);
  await expect(executeWorkspace(a,{ref,op:"adopt",entryId,chapterId:chapter.id,version:1})).rejects.toThrow();
  expect((await listChapters(storyId,1))[0].blocks.body).not.toBe("新稿");
  await receive(true);
  expect(await executeWorkspace(a,{ref,op:"adopt",entryId,chapterId:chapter.id,version:99})).toEqual({status:"conflict"});
  expect(await executeWorkspace(a,{ref,op:"adopt",entryId,chapterId:chapter.id,version:1})).toMatchObject({status:"ok"});
  expect((await listChapters(storyId,1))[0].blocks.body).toBe("新稿");
  await executeWorkspace(a,{ref,op:"dismiss",entryId});
  expect(await executeWorkspace(a,{ref,op:"unread"})).toMatchObject({unread:false});
  expect((await alice.collaborations({storyId}))[0].seen).toBe(true);
  const {revokeFriendInvite}=await import("./repositories/storyMailboxHandoff");
  await revokeFriendInvite(1,storyId,issued.id);
  await expect(executeWorkspace(a,{ref,op:"review",entryId})).rejects.toThrow();
  expect((await listChapters(copy.storyId,2))[0].blocks.body).toBe("新稿");
});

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
  const target = { storyId, entryId: updates[0].entryId, friendChapterId: review.chapters[0].id };
  await expect(alice.adoptCollaborationText(target)).rejects.toMatchObject({ code: "CONFLICT" });
  const adopted = await alice.adoptCollaborationText({ ...target, expectedVersion: review.chapters[0].version });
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

it("describes shot edits factually and supports subtitle adoption without targetTrackId plus chapter-only prefs", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  const { describeCollaborationClipChange } = await import("../shared/collaborationVideoTrack");
  expect(describeCollaborationClipChange({ change: "updated", shotNo: 2, startFrame: 30, durationFrames: 60, previousStartFrame: 30, previousDurationFrames: 90 })).toBe("缩短了第 2 镜");
  expect(describeCollaborationClipChange({ change: "updated", shotNo: 2, startFrame: 30, durationFrames: 120, previousStartFrame: 30, previousDurationFrames: 90 })).toBe("加长了第 2 镜");
  expect(describeCollaborationClipChange({ change: "updated", shotNo: 2, startFrame: 60, durationFrames: 90, previousStartFrame: 30, previousDurationFrames: 90 })).toBe("移动了第 2 镜");
  expect(describeCollaborationClipChange({ change: "added", shotNo: 3, startFrame: 0, durationFrames: 60 })).toBe("新增了第 3 镜");
  expect(describeCollaborationClipChange({ change: "removed", shotNo: 2, startFrame: 0, durationFrames: 60 })).toBe("移除了第 2 镜");
  expect(describeCollaborationClipChange({ change: "updated", mediaKind: "subtitle", startFrame: 0, durationFrames: 60 })).toBe("修改了字幕");

  const alice = api(1), bob = api(2);
  const storyId = await authorStory();
  const a = "shiguang:" + "1".repeat(64);
  vi.spyOn(accountIdentity, "findWechatWalletOwner").mockImplementation(async subject => subject === a ? 1 : 2);
  await initializeSubtitlesForStory({
    storyId, userId: 1, operation: { editorSessionEpoch: "alice", operationId: randomUUID() },
    candidates: [{ startFrame: 30, durationFrames: 60, text: "原字幕", sourceTextRevision: 1, provenance: { kind: "shot-dialogue", stableShotId: "paper" } }],
  });
  const preview = await alice.preview({ storyId });
  const issued = await alice.prepareFriendInvite({ storyId, mode: "edit", requestId: randomUUID(), fingerprint: preview.fingerprint });
  const copy = await bob.joinCollaboration({ id: issued.id, proof: issued.path.split("/").at(-1)! });
  const { editSubtitleTextForStory } = await import("./services/timelineSubtitleEditing");
  const { getStoryTimeline } = await import("./repositories/timelines");
  const copyTimeline = await getStoryTimeline(copy.storyId, 2);
  const copyCue = (copyTimeline?.extensions?.subtitleTracks as { tracks: Array<{ cues: Array<{ id: string; textRevision: number }> }> }).tracks[0].cues[0];
  const editedSub = await editSubtitleTextForStory({
    storyId: copy.storyId, userId: 2, operation: { editorSessionEpoch: "bob", operationId: randomUUID() },
    cueId: copyCue.id, text: "好友新字幕", expectedTextRevision: copyCue.textRevision,
  });
  expect(editedSub.status).toBe("ok");
  const ref = webStoryRef(a, 1, storyId);
  const updates = z.object({
    version: z.number(),
    tracks: z.array(z.object({ id: z.string(), clips: z.array(z.object({ id: z.string(), kind: z.string(), revision: z.string().optional(), canAdopt: z.boolean() })) })),
  }).parse(await executeWorkspace(a, { op: "updates", ref }));
  const subClip = updates.tracks[0].clips.find(c => c.kind === "subtitle");
  expect(subClip?.canAdopt).toBe(true);
  const placed = z.object({ status: z.literal("ok"), version: z.number() }).parse(await executeWorkspace(a, {
    op: "place", ref, threadId: updates.tracks[0].id, clipId: subClip!.id, revision: subClip!.revision!, version: updates.version,
  }));
  // 重复采用相同位置与文本的字幕会被冲突去重拦截
  expect(await executeWorkspace(a, {
    op: "place", ref, threadId: updates.tracks[0].id, clipId: subClip!.id, revision: subClip!.revision!, version: placed.version,
  })).toEqual({ status: "conflict" });

  // 纯文字局部协作支持 preferences / updates，但不开放视频轨与 place
  const partialStoryId = (await createStory({ userId: 1, title: "仅文字", body: {} })).id;
  memoryState.storyChapters.push({ id: 202, storyId: partialStoryId, userId: 1, position: 0, title: "文字章", blocks: blocks("仅开放文字。"), layout: null, version: 1, createdAt: at, updatedAt: at });
  const partialParts = await alice.parts({ storyId: partialStoryId });
  const partialTextKeys = partialParts.filter(part => part.kind === "text").map(part => part.key);
  expect(partialTextKeys.length).toBeGreaterThan(0);
  const partialPreview = await alice.preview({ storyId: partialStoryId, selection: { version: 1, keys: partialTextKeys } });
  const partialInvite = await alice.prepareFriendInvite({
    storyId: partialStoryId, mode: "edit", requestId: randomUUID(), fingerprint: partialPreview.fingerprint,
    selection: { version: 1, keys: partialTextKeys },
  });
  await bob.joinCollaboration({ id: partialInvite.id, proof: partialInvite.path.split("/").at(-1)! });
  const partialRef = webStoryRef(a, 1, partialStoryId);
  const partialUpdates = z.object({
    preferences: z.array(z.object({ threadId: z.string(), scopeKind: z.string(), hasVideoAccess: z.boolean() })),
    tracks: z.array(z.unknown()),
  }).parse(await executeWorkspace(a, { op: "updates", ref: partialRef }));
  expect(partialUpdates.tracks).toEqual([]);
  expect(partialUpdates.preferences[0]).toMatchObject({ scopeKind: "chapters", hasVideoAccess: false });
  await expect(executeWorkspace(a, {
    op: "place", ref: partialRef, threadId: partialUpdates.preferences[0].threadId, clipId: "primary:paper", revision: "0".repeat(64), version: 0,
  })).rejects.toThrow();
});
