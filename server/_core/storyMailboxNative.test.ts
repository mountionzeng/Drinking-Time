import express from "express";
import { createRequire } from "node:module";
import { saveChapterContent, onlyWechatEditsSince } from "../repositories/chapters";
import { createServer, type Server } from "node:http";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  memoryState,
  resetMemoryStateForTesting,
  getDb,
} from "../repositories/runtime";
import { ENV } from "./env";
import { bridgeSignature } from "./shiguangBridgeSignature";
import {
  storyMailboxNativeRoutes,
  storyMailboxNativeMediaRoutes,
} from "./storyMailboxNative";
import { createStory, getStoryById } from "../repositories/stories";
import { previewMailboxStory } from "../repositories/storyMailboxActions";
import {
  createMailboxHandoff,
  confirmMailboxHandoff,
  shareNativeMailbox,
  readNativeMailbox,
} from "../repositories/storyMailboxHandoff";
import { nativeMailboxDocument } from "../services/storyMailboxNativeView";
import { localVideoDir } from "../services/videoMedia";
import { collaborationClipMediaRoutes } from "./collaborationClipMedia";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS, timelineMsToFrames } from "../../shared/storyMaterial";
import { joinMailboxCollaboration } from "../repositories/storyMailboxImport";
import { getStoryTimeline, updateStoryTimeline } from "../repositories/timelines";
import type { StoryChapter, User, VideoTake } from "../../drizzle/schema";
vi.mock("../services/accountIdentity", () => ({
  accountDatabaseReady: async () => true,
  allowShiguangDesktopTransferAttempt: async () => true,
  allowShiguangBridgeAttempt: async () => true,
  findWechatWalletOwner: async (subject: string,verifiedOnly=false) => memoryState.accountIdentities.find(row =>
    row.subject === subject && (!verifiedOnly||row.verifiedAt))?.userId ?? null,
}));
const nonces = vi.hoisted(() => new Set<string>());
vi.mock("../repositories/shiguangBridgeNonces", () => ({
  claimShiguangBridgeNonce: async (timestamp: string, nonce: string) => {
    const key = timestamp + nonce;
    if (nonces.has(key)) return false;
    nonces.add(key);
    return true;
  },
}));
let server: Server, base: string, timestamp: string, dir: string;
const secret = "mailbox-http-test-secret-more-than-32";
beforeEach(async () => {
  nonces.clear();
  timestamp = String(Date.now());
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  vi.stubEnv("SHIGUANG_BRIDGE_SECRET", secret);
  vi.spyOn(ENV, "cookieSecret", "get").mockReturnValue(secret);
  dir = await mkdtemp(path.join(tmpdir(), "mailbox-media-http-"));
  vi.spyOn(ENV, "localImageDir", "get").mockReturnValue(
    path.join(dir, "images")
  );
  resetMemoryStateForTesting();
  await getDb();
  const app = express();
  app.use("/api/shiguang", storyMailboxNativeRoutes());
  app.use("/api/mailbox-native-media", storyMailboxNativeMediaRoutes());
  app.use("/api/collaboration-clips", collaborationClipMediaRoutes(async req => Number(req.header("x-test-user")) || null));
  server = createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const address = server.address() as { port: number };
  base = `http://127.0.0.1:${address.port}/api/shiguang/mailbox`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>(r => server.close(() => r()));
  await rm(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
async function post(body: unknown, nonce: string, signatureBody = body, signingKey=secret) {
  return fetch(base, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shiguang-timestamp": timestamp,
      "x-shiguang-nonce": nonce,
      "x-shiguang-signature": bridgeSignature(
        signingKey,
        "/mailbox",
        timestamp,
        nonce,
        signatureBody
      ),
    },
    body: JSON.stringify(body),
  });
}
it("微信人物只保留指定成片，重复点击不再建稿，接收方时间线可独立读取",async()=>{
  const owner="shiguang:"+"a".repeat(64),subject="shiguang:"+"b".repeat(64),at=new Date();
  for(const [i,key] of [owner,subject].entries()){
    memoryState.users.push({id:i+1,name:"test"} as User);
    memoryState.accountIdentities.push({id:i+1,userId:i+1,provider:"wechat",subject:key,verifiedAt:at,createdAt:at,updatedAt:at});
  }
  const {id}=await createStory({userId:1,title:"满城",body:{chatHistory:["private"],shots:[{stableShotId:"secret-shot",shotNo:1}]}});
  const {rememberStoryFinishedFilm}=await import("../repositories/storyFinishedFilm");
  const {webStoryRef}=await import("../services/wechatStoryRef");
  const key="export-"+id+"-"+(+at)+".mp4";
  await mkdir(localVideoDir(),{recursive:true});
  execFileSync("ffmpeg",["-loglevel","error","-f","lavfi","-i","color=black:size=96x96:duration=2","-an",path.join(localVideoDir(),key)]);
  await rememberStoryFinishedFilm(1,id,{createdAt:+at,videoUrl:"/api/videos/"+key,durationSec:2,shotRanges:[{shotNo:1,shotId:"secret-shot",startMs:0,endMs:2000}]});
  const body={action:"keepGrantedFilm",owner,subject,storyId:webStoryRef(owner,1,id),exportedAt:+at};
  const peopleKey=randomUUID();
  vi.stubEnv("STORY_WEB_PEOPLE_SECRET",peopleKey);
  const people=(data:unknown)=>post(data,randomUUID(),data,peopleKey);
  vi.stubEnv("STORY_WEB_PEOPLE_ENABLED","false");
  expect((await people(body)).ok).toBe(false);
  vi.stubEnv("STORY_WEB_PEOPLE_ENABLED","true");
  vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS","1");
  expect((await people(body)).status).toBe(403);
  vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS","1,2");
  expect((await post(body,randomUUID())).status).toBe(401);
  expect((await people({action:"workspace",subject,command:{op:"shelf"}})).status).toBe(401);
  expect((await people({...body,exportedAt:+at+1})).ok).toBe(false);
  expect((await people({...body,subject:owner})).ok).toBe(false);
  const keep=async()=>{const response=await people(body);expect(response.status).toBe(200);return response.json() as Promise<{ref:string}>;};
  const [a,b]=await Promise.all([keep(),keep()]);
  expect(a).toEqual(b);
  expect(memoryState.stories).toHaveLength(2);
  expect(memoryState.videoTakes).toHaveLength(1);
  expect(JSON.stringify(memoryState.stories[1].body)).not.toMatch(/private|secret-shot/);
  expect(memoryState.stories[1].userId).toBe(2);
  expect(memoryState.storyTimelines).toHaveLength(1);
  const media=await (await post({subject,action:"workspace",command:{op:"media",ref:a.ref}},randomUUID())).json() as {cuts:{durationMs:number}[]};
  expect(media.cuts).toMatchObject([{durationMs:2000}]);
});
it.runIf(process.env.SHIGUANG_TEST_ROOT)("满城 — one verified owner, both directions through the native bridge, stale saves and foreign story refs rejected", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
  const native=createRequire(path.join(process.env.SHIGUANG_TEST_ROOT!,"package.json"));
  const {runMailbox}=native("./cloudfunctions/drinkingTimeBridge/mailbox");
  const {subjectFor}=native("./cloudfunctions/drinkingTimeBridge/core");
  const at=new Date();
  const call=(OPENID:string,command:unknown)=>runMailbox({action:"mailboxWorkspace",command},
    {APPID:"wxTest",OPENID},{moderate:async()=>true,post:async(route:string,body:unknown,validate:Function)=>{
      expect(route).toBe("/mailbox");
      const response=await post(body,randomUUID());
      const data=await response.json();
      if(!response.ok || validate("application/json",data))throw new Error("bridge rejected");
      return data;
    }});
  for(const [i,openid] of ["owner","guest"].entries()){
    const userId=i+1;
    memoryState.users.push({id:userId,name:openid} as User);
    memoryState.accountIdentities.push({id:userId,userId,provider:"wechat",subject:subjectFor("wxTest",openid),verifiedAt:at,createdAt:at,updatedAt:at});
    const {id}=await createStory({userId,title:"满城",body:{shots:[{stableShotId:"keep"}]}});
    memoryState.storyChapters.push({id:100+userId,storyId:id,userId,position:0,title:"开场",blocks:{body:"窗边",blockIds:["original"],
      containsAiText:false,settings:null,coverKey:"cover",bodyTextureKey:null,images:{},illustrations:[]},version:1,layout:null,createdAt:at,updatedAt:at});
  }
  expect((await call("absent",{op:"shelf"})).status).toBe("unlinked");
  memoryState.accountIdentities[1].verifiedAt=null;
  expect((await call("guest",{op:"shelf"})).status).toBe("unlinked");
  memoryState.accountIdentities[1].verifiedAt=at;
  const shelf=await call("guest",{op:"shelf"});
  expect(shelf.books).toHaveLength(1);
  expect(Number.isNaN(Date.parse((shelf.books[0] as { updatedAt?: string }).updatedAt ?? ""))).toBe(false);
  const {ref}=shelf.books[0];
  await expect(call("owner",{op:"read",ref})).rejects.toThrow();
  await expect(call("guest",{op:"chapter",ref,chapterId:101})).rejects.toThrow();
  const cmd={ref,chapterId:102};
  const web=memoryState.storyChapters[1];
  await saveChapterContent({id:web.id,userId:2,expectedVersion:1,reason:"edit",content:{blocks:{...web.blocks,body:"网页稿"}}});
  expect(await call("guest",{op:"chapter",...cmd})).toMatchObject({text:"网页稿",version:2});
  const write={op:"write",...cmd,version:2,text:"手机稿"};
  expect(await call("guest",write)).toMatchObject({status:"ok",version:3});
  expect(await call("guest",{...write,text:"误覆盖"})).toMatchObject({status:"conflict"});
  expect(await onlyWechatEditsSince(102,2,2,3)).toBe(true);
  expect(await onlyWechatEditsSince(102,2,1,3)).toBe(false);
  expect(memoryState.storyChapters.map(row=>row.blocks.body)).toEqual(["窗边","手机稿"]);
  expect(web.blocks.coverKey).toBe("cover");
  expect(memoryState.stories[1].body).toEqual({shots:[{stableShotId:"keep"}]});
  memoryState.accountIdentities[1].userId=1;
  await expect(call("guest",{op:"read",ref})).rejects.toThrow();
});

it("requires the signed cloud subject and accepted replay check; rejects browser identity injection", async () => {
  const body = { subject: `shiguang:${"a".repeat(64)}`, action: "list" };
  expect((await post(body, "valid-nonce-000000001")).status).toBe(200);
  expect((await post(body, "valid-nonce-000000001")).status).toBe(401);
  expect(
    (
      await post(
        { ...body, subject: `shiguang:${"b".repeat(64)}` },
        "valid-nonce-000000002",
        body
      )
    ).status
  ).toBe(401);
  expect(
    (await post({ ...body, userId: 7 }, "valid-nonce-000000003")).status
  ).toBe(409);
  expect(memoryState.storyMailboxWechatBindings).toEqual([]);
});
it("fails closed while the feature is disabled", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "false");
  expect(
    (
      await post(
        { subject: `shiguang:${"a".repeat(64)}`, action: "list" },
        "valid-nonce-000000004"
      )
    ).status
  ).toBe(503);
});
it("streams only retained media with a current signature, supports ranges and revokes old friend URLs", async () => {
  const owner = `shiguang:${"a".repeat(64)}`,
    friend = `shiguang:${"b".repeat(64)}`;
  memoryState.users.push({ id: 1, name: "Owner" } as User);
  const storyId = (
    await createStory({ userId: 1, title: "Paper boat", body: {} })
  ).id;
  const preview = await previewMailboxStory(1, storyId);
  const result = await createMailboxHandoff(1, {
    storyId,
    requestId: randomUUID(),
    fingerprint: preview.fingerprint,
  });
  await confirmMailboxHandoff(owner, result.code);
  const { row } = await readNativeMailbox(owner, result.id);
  const file = `mailbox-${randomUUID()}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), file), "0123456789");
  row.snapshot.videos = [
    { id: 1, videoUrl: "/api/videos/take-1.mp4" },
  ] as typeof row.snapshot.videos;
  row.snapshot.videoFiles = { "/api/videos/take-1.mp4": file };
  const share = await shareNativeMailbox(owner, result.id);
  const view = await readNativeMailbox(friend, result.id, share.token!);
  const media = new URL(
    nativeMailboxDocument(view.row, view.mine).media[0].url
  );
  const localUrl = new URL(media.pathname + media.search, base).toString();
  const response = await fetch(localUrl, { headers: { range: "bytes=2-5" } });
  expect(response.status).toBe(206);
  expect(await response.text()).toBe("2345");
  expect(response.headers.get("content-type")).toContain("video/mp4");
  expect(
    (
      await fetch(
        localUrl.replace(/token=[a-f0-9]+/, `token=${"0".repeat(64)}`)
      )
    ).status
  ).toBe(404);
  expect((await fetch(localUrl.replace(/e=\d+/, "e=1"))).status).toBe(404);
  await shareNativeMailbox(owner, result.id, true);
  expect((await fetch(localUrl)).status).toBe(404);
  await shareNativeMailbox(owner, result.id);
  expect((await fetch(localUrl)).status).toBe(404);
});

it("only streams the finished export linked to the exact native book and verified owner", async () => {
  const owner = `shiguang:${"a".repeat(64)}`, stranger = `shiguang:${"b".repeat(64)}`;
  const at = new Date(), stamp = +at;
  memoryState.users.push({ id: 1, name: "Author" } as User, { id: 2, name: "Other" } as User);
  for (const [index, subject] of [owner, stranger].entries())
    memoryState.accountIdentities.push({ id: index + 1, userId: index + 1, provider: "wechat", subject,
      verifiedAt: at, createdAt: at, updatedAt: at });
  const { id } = await createStory({ userId: 1, title: "纸舟", body: {} });
  await createStory({ userId: 2, title: "纸舟", body: {} });
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const book = "story-paper-boat";
  memoryState.storyChapters.push({ storyId: id, userId: 1, blocks: { wechatImport: { storyId: book } } } as StoryChapter);
  const shotRanges = [{ shotNo: 1, startMs: 0, endMs: 2000 }];
  await rememberStoryFinishedFilm(1, id, { createdAt: stamp, videoUrl: `/api/videos/export-${id}-${stamp}.mp4`, durationSec: 2, shotRanges });
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), `export-${id}-${stamp}.mp4`), "0123456789");
  const request = { action: "bookFilm", storyId: book };
  expect(await (await post({ ...request, subject: stranger }, "book-film-stranger-0001")).json()).toMatchObject({ film: null });
  expect(await (await post({ ...request, subject: owner, storyId: "story-unlinked" }, "book-film-unlinked-0001")).json()).toMatchObject({ film: null });
  const response = await post({ ...request, subject: owner }, "book-film-owner-00001");
  expect(response.status).toBe(200);
  const { film } = await response.json() as { film: { url: string; shotRanges: unknown } };
  expect(film.shotRanges).toEqual(shotRanges);
  const remote = new URL(film.url), local = new URL(remote.pathname + remote.search, base);
  const bytes = await fetch(local, { headers: { range: "bytes=2-5" } });
  expect(bytes.status).toBe(206);
  expect(await bytes.text()).toBe("2345");
  local.searchParams.set("u", "2");
  expect((await fetch(local)).status).toBe(404);
});

it("returns the author's editable draft and saves one shot edit through the checked bridge", async () => {
  const owner = `shiguang:${"a".repeat(64)}`, stranger = `shiguang:${"b".repeat(64)}`;
  const at = new Date(), stamp = +at;
  memoryState.users.push({ id: 1, name: "Author" } as User, { id: 2, name: "Stranger" } as User);
  for (const [index, subject] of [owner, stranger].entries())
    memoryState.accountIdentities.push({ id: index + 1, userId: index + 1, provider: "wechat", subject,
      verifiedAt: at, createdAt: at, updatedAt: at });
  const { id: storyId } = await createStory({ userId: 1, title: "可编辑短片",
    body: { _revision: 1, shots: [{ stableShotId: "stable-1", shotNo: 1, scriptText: "原来的说明", dialogue: "原来的台词" }] } });
  const book = "story-editable-film";
  memoryState.storyChapters.push({ storyId, userId: 1, blocks: { wechatImport: { storyId: book } } } as StoryChapter);
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const shotRanges = [{ shotNo: 1, shotId: "stable-1", startMs: 0, endMs: 2000 }];
  await rememberStoryFinishedFilm(1, storyId, { createdAt: stamp, videoUrl: `/api/videos/export-${storyId}-${stamp}.mp4`, durationSec: 2, shotRanges });
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), `export-${storyId}-${stamp}.mp4`), "0123456789");

  const state = await (await post({ subject: owner, action: "bookFilm", storyId: book }, randomUUID())).json() as {
    film: { shotRanges: unknown }; versions: unknown[]; draft: { storyRevision: number; shots: Array<Record<string, unknown>> };
    capabilities: Record<string, boolean>;
  };
  expect(state.film.shotRanges).toEqual(shotRanges);
  expect(state.versions).toHaveLength(1);
  expect(state.capabilities).toMatchObject({ canPlay: true, canEdit: true });
  expect(state.draft.shots[0]).toMatchObject({ shotId: "stable-1", dialogue: "原来的台词" });

  const save = (subject: string, body: Record<string, unknown>) => post({ subject, action: "saveBookFilmEdits", storyId: book,
    filmCreatedAt: stamp, ...body }, randomUUID());
  const saved = await save(owner, { expectedStoryRevision: state.draft.storyRevision,
    edits: [{ shotId: "stable-1", field: "dialogue", value: "改好的台词" }] });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ status: "ok", plan: { actions: [{ kind: "voice", shotIds: ["stable-1"] }] } });
  const stale = await (await save(owner, { expectedStoryRevision: state.draft.storyRevision,
    edits: [{ shotId: "stable-1", field: "dialogue", value: "再次改" }] })).json() as { status: string };
  expect(stale.status).toBe("conflict");
  const strangerSave = await (await save(stranger, { expectedStoryRevision: state.draft.storyRevision,
    edits: [{ shotId: "stable-1", field: "dialogue", value: "不该写入" }] })).json() as { status: string };
  expect(strangerSave.status).toBe("conflict");
});

it("returns the first-render draft before any film exists, only to its author", async () => {
  const owner = `shiguang:${"a".repeat(64)}`, stranger = `shiguang:${"b".repeat(64)}`;
  const at = new Date();
  memoryState.users.push({ id: 1, name: "Author" } as User, { id: 2, name: "Stranger" } as User);
  for (const [index, subject] of [owner, stranger].entries())
    memoryState.accountIdentities.push({ id: index + 1, userId: index + 1, provider: "wechat", subject,
      verifiedAt: at, createdAt: at, updatedAt: at });
  const { id: storyId } = await createStory({ userId: 1, title: "还没成片",
    body: { _revision: 2, shots: [{ stableShotId: "stable-1", shotNo: 1, scriptText: "说明" }] } });
  const book = "story-first-render";
  memoryState.storyChapters.push({ storyId, userId: 1, blocks: { wechatImport: { storyId: book } } } as StoryChapter);
  memoryState.storyTimelines.push({ id: 700, storyId, userId: 1, version: 1,
    items: [{ stableShotId: "stable-1", included: true, position: 0, plannedDurationMs: 3000 }],
    createdAt: at, updatedAt: at } as never);
  const own = await (await post({ subject: owner, action: "bookFilm", storyId: book }, randomUUID())).json() as {
    film: unknown; draft: { filmCreatedAt: number; shots: unknown[] }; capabilities: Record<string, boolean>;
  };
  expect(own.film).toBeNull();
  expect(own.draft.filmCreatedAt).toBe(0);
  expect(own.draft.shots).toHaveLength(1);
  expect(own.capabilities).toMatchObject({ canGenerate: true, canEdit: false });
  const other = await (await post({ subject: stranger, action: "bookFilm", storyId: book }, randomUUID())).json() as {
    film: unknown; draft: unknown; capabilities: Record<string, boolean>;
  };
  expect(other).toMatchObject({ film: null, draft: null, capabilities: { canGenerate: false } });
});

it("saves an update through the bridge and stops a paid voice change at the quote boundary", async () => {
  const owner = `shiguang:${"a".repeat(64)}`, stranger = `shiguang:${"b".repeat(64)}`;
  const at = new Date(), stamp = +at;
  memoryState.users.push({ id: 1, name: "Author" } as User, { id: 2, name: "Stranger" } as User);
  for (const [index, subject] of [owner, stranger].entries())
    memoryState.accountIdentities.push({ id: index + 1, userId: index + 1, provider: "wechat", subject,
      verifiedAt: at, createdAt: at, updatedAt: at });
  const { id: storyId } = await createStory({ userId: 1, title: "更新短片",
    body: { _revision: 1, shots: [{ stableShotId: "stable-1", shotNo: 1, dialogue: "原来的台词", sound: "风声" }] } });
  const book = "story-update-film";
  memoryState.storyChapters.push({ storyId, userId: 1, blocks: { wechatImport: { storyId: book } } } as StoryChapter);
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const shotRanges = [{ shotNo: 1, shotId: "stable-1", startMs: 0, endMs: 2000 }];
  await rememberStoryFinishedFilm(1, storyId, { createdAt: stamp, videoUrl: `/api/videos/export-${storyId}-${stamp}.mp4`, durationSec: 2, shotRanges });
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), `export-${storyId}-${stamp}.mp4`), "0123456789");
  const state = await (await post({ subject: owner, action: "bookFilm", storyId: book }, randomUUID())).json() as {
    draft: { storyRevision: number };
  };
  const voice = await (await post({ subject: owner, action: "startBookFilmUpdate", storyId: book,
    filmCreatedAt: stamp, expectedStoryRevision: state.draft.storyRevision,
    edits: [{ shotId: "stable-1", field: "dialogue", value: "改好的台词" }] }, randomUUID())).json() as {
    status: string; job: { id: string; status: string };
  };
  expect(voice.status).toBe("quote_required");
  expect(voice.job.status).toBe("awaiting_confirmation");
  expect((voice as unknown as { job: { quote: { media: string[]; estimatedCny: number } } }).job.quote)
    .toMatchObject({ media: ["voice"] });
  expect((voice as unknown as { job: { quote: { estimatedCny: number } } }).job.quote.estimatedCny).toBeGreaterThan(0);
  const strangerState = await (await post({ subject: stranger, action: "bookFilm", storyId: book }, randomUUID())).json() as {
    capabilities: Record<string, boolean>;
  };
  expect(strangerState.capabilities.canEdit).toBe(false);
});

it("forwards the same playable film and lets a collaborator preview only the friend's saved cut", async () => {
  const owner = `shiguang:${"a".repeat(64)}`, friend = `shiguang:${"b".repeat(64)}`;
  const at = new Date();
  memoryState.users.push({ id: 1, name: "Author" } as User, { id: 2, name: "Friend" } as User, { id: 3, name: "Stranger" } as User);
  memoryState.accountIdentities.push(...[owner, friend].map((subject, i) => ({
    id: i + 1, userId: i + 1, provider: "wechat" as const, subject, verifiedAt: at, createdAt: at, updatedAt: at,
  })));
  const { id: storyId } = await createStory({ userId: 1, title: "纸飞机", body: { shots: [{ stableShotId: "paper", shotNo: 1 }] } });
  const takeId = 401, videoKey = `take-${takeId}.mp4`, exportKey = `export-${storyId}-${+at}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=30:d=3", "-c:v", "libx264", path.join(localVideoDir(), videoKey)], { stdio: "ignore" });
  await copyFile(path.join(localVideoDir(), videoKey), path.join(localVideoDir(), exportKey));
  memoryState.videoTakes.push({ id: takeId, storyId, userId: 1, stableShotId: "paper", status: "available",
    model: "test", provider: "local", videoUrl: `/api/videos/${videoKey}`, videoKey, durationSec: 3, createdAt: at, updatedAt: at } as VideoTake);
  memoryState.videoTimelineSelections.push({ id: 1, storyId, userId: 1, stableShotId: "paper", takeId, rangeId: null,
    selectionType: "full_take", createdAt: at, updatedAt: at });
  const item = { stableShotId: "paper", included: true, position: 0, plannedDurationMs: 3000,
    durationFrames: timelineMsToFrames(3000), transform: DEFAULT_TIMELINE_TRANSFORM };
  memoryState.storyTimelines.push({ id: 1, storyId, userId: 1, items: [item], version: 1, createdAt: at, updatedAt: at });
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const shotRanges = [{ shotNo: 1, startMs: 0, endMs: 3000 }];
  const accountShelf = await (await post({subject:owner,action:"workspace",command:{op:"shelf"}},randomUUID())).json() as {books:{ref:string}[]};
  const ref=accountShelf.books[0].ref;
  const workspace = await (await post({subject:owner,action:"workspace",command:{op:"media",ref}},randomUUID())).json() as {cuts:{url:string}[]};
  expect(workspace.cuts[0]).toMatchObject({shot:1,durationMs:3000});
  const privateUrl=new URL(workspace.cuts[0].url);
  const clipUrl=new URL(privateUrl.pathname,base);
  expect((await fetch(clipUrl,{headers:{range:"bytes=0-3"}})).status).toBe(206);
  expect((await fetch(clipUrl.href+"1")).status).toBe(404);
  memoryState.accountIdentities[0].verifiedAt=null;
  expect((await fetch(clipUrl)).status).toBe(404);
  memoryState.accountIdentities[0].verifiedAt=at;
  const page = { id: "1".repeat(64), shotId: "paper", title: "飞出窗外", text: "画面：纸飞机迎光。\n旁白：出发了。" };
  await rememberStoryFinishedFilm(1, storyId, { createdAt: +at, durationSec: 3, videoUrl: `/api/videos/${exportKey}`, shotRanges, storyboard: [page] });
  const preview = await previewMailboxStory(1, storyId);
  const handoff = await createMailboxHandoff(1, { storyId, requestId: randomUUID(), fingerprint: preview.fingerprint });
  await confirmMailboxHandoff(owner, handoff.code);

  const prepared = await post({ subject: owner, action: "shareMailboxFilm", id: handoff.id }, "film-prepare-00000001");
  expect(prepared.status).toBe(200);
  const { proof } = await prepared.json() as { proof: string };
  const forwarded = await post({ subject: friend, action: "readSharedFilm", proof }, "film-forward-00000001");
  const incoming = await forwarded.json() as { film: { url: string; shotRanges: unknown } };
  expect(Object.keys(incoming)).toEqual(["film"]);
  expect(incoming.film.shotRanges).toEqual(shotRanges);
  expect(incoming.film).not.toHaveProperty("storyboard");
  const bundled = await post({ subject: owner, action: "shareMailboxFilm", id: handoff.id, withStoryboard: true }, randomUUID());
  expect(bundled.status).toBe(200);
  const bundledProof = (await bundled.json() as { proof: string }).proof;
  const viewed = await (await post({ subject: friend, action: "readSharedFilm", proof: bundledProof }, randomUUID())).json();
  expect(viewed).toEqual({ film: { url: expect.any(String), shotRanges, storyboard: [{ title: page.title, text: page.text }] } });
  const sharedUrl = new URL(incoming.film.url);
  const media = new URL(sharedUrl.pathname, base);
  expect((await fetch(media, { headers: { range: "bytes=0-15" } })).status).toBe(206);
  const forwardedAgain = await post({ subject: `shiguang:${"c".repeat(64)}`, action: "readSharedFilm", proof }, "film-forward-00000002");
  expect(await forwardedAgain.json()).toEqual(incoming);
  await expect(readNativeMailbox(friend, handoff.id)).rejects.toThrow();

  const guest = `shiguang:${"c".repeat(64)}`;
  const review = async (subject: string, token?: string) =>
    post({ subject, action: "videoReview", id: handoff.id, ...(token ? { token } : {}) }, randomUUID());
  const empty = { joined: false, tracks: [] };
  const viewOnly = await shareNativeMailbox(owner, handoff.id);
  expect(await (await review(friend, viewOnly.token!)).json()).toEqual(empty);
  const share = await shareNativeMailbox(owner, handoff.id, false, true);
  const { desktopCollaborationPath } = await import("../repositories/storyMailboxCollaboration");
  const joinProof = desktopCollaborationPath((await readNativeMailbox(friend, handoff.id, share.token!)).row, friend)!.split("/").at(-1)!;
  expect(await (await review(friend, share.token!)).json()).toEqual(empty);
  expect(await (await review(guest, share.token!)).json()).toEqual(empty);
  expect((await review(friend, viewOnly.token!)).status).toBe(409);
  const copy = await joinMailboxCollaboration(2, { id: handoff.id, proof: joinProof });
  const peerTake = memoryState.videoTakes.find(take => take.storyId === copy.storyId)!;
  const timeline = await getStoryTimeline(copy.storyId, 2);
  const trimmed = { ...item, plannedDurationMs: 1000, durationFrames: timelineMsToFrames(1000),
    primaryVideoEdit: { takeId: peerTake.id, sourceStartSec: 0.75, sourceEndSec: 1.75, effects: DEFAULT_TIMELINE_VIDEO_EFFECTS } };
  const threadId = memoryState.storyMailboxThreads[0].id;
  expect(await (await review(owner)).json()).toEqual({ joined: true, tracks: [] });
  const clip = new URL(`/api/collaboration-clips/${storyId}/${threadId}?clip=primary:paper`, base);
  const nativeClip = async (subject: string, token?: string, clip = "primary:paper") => {
    const result = await post({ subject, action: "videoClip", id: handoff.id, thread: threadId, clip,
      ...(token ? { token } : {}) }, randomUUID());
    expect(result.status).toBe(200);
    const payload = await result.json() as { url: string | null };
    return payload.url ? new URL(new URL(payload.url).pathname, base) : null;
  };
  const as = (user: number) => ({ headers: { "x-test-user": String(user) } });
  expect((await fetch(clip, as(1))).status).toBe(404);
  await updateStoryTimeline({ storyId: copy.storyId, userId: 2, expectedVersion: timeline!.version, items: [trimmed] });
  expect(await (await review(owner)).json()).toMatchObject({ joined: true, tracks: [{ authorName: "Friend", clips: [{
    id: "primary:paper", shotNo: 1, startMs: 0, endMs: 1000, change: "updated",
  }] }] });
  expect(await nativeClip(guest, share.token!)).toBeNull();
  expect(await nativeClip(owner, undefined, "primary:unshared")).toBeNull();
  expect((await fetch(clip, as(3))).status).toBe(404);
  const playback = await fetch(clip, as(1));
  expect(playback.status).toBe(200);
  const editedFile = path.join(dir, "preview.mp4");
  await writeFile(editedFile, Buffer.from(await playback.arrayBuffer()));
  const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", editedFile]).toString());
  expect(duration).toBeCloseTo(1, 1);
  expect((await fetch(clip, { headers: { ...as(1).headers, range: "bytes=0-15" } })).status).toBe(206);
  const incomingNative = await nativeClip(owner);
  expect(incomingNative).not.toBeNull();
  const nativeBytes = await fetch(incomingNative!);
  expect(nativeBytes.status).toBe(200);
  expect(Buffer.from(await nativeBytes.arrayBuffer())).toEqual(await readFile(editedFile));
  await updateStoryTimeline({ storyId, userId: 1, expectedVersion: 1, items: [{
    ...item, timelineStartFrame: timelineMsToFrames(500),
  }] });
  const oppositeClip = new URL(`/api/collaboration-clips/${copy.storyId}/${threadId}?clip=primary:paper`, base);
  expect((await fetch(oppositeClip, { headers: { ...as(2).headers, range: "bytes=0-15" } })).status).toBe(206);
  expect(await (await review(friend, share.token!)).json()).toMatchObject({ joined: true, tracks: [{ authorName: "Author", clips: [{
    id: "primary:paper", startMs: 500, endMs: 3500, change: "updated",
  }] }] });
  const oppositeNative = await nativeClip(friend, share.token!);
  expect(oppositeNative).not.toBeNull();
  expect((await fetch(oppositeNative!, { headers: { range: "bytes=0-15" } })).status).toBe(206);
  expect((await fetch(oppositeNative!.href.replace(/\.[a-f0-9]{64}$/, "." + "0".repeat(64)))).status).toBe(404);
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60_000);
  expect((await fetch(oppositeNative!)).status).toBe(404);
  clock.mockRestore();

  await shareNativeMailbox(owner, handoff.id, true);
  expect((await fetch(media)).status).toBe(404);
  expect((await fetch(clip, as(1))).status).toBe(404);
  expect((await fetch(incomingNative!)).status).toBe(404);
  expect((await fetch(oppositeNative!)).status).toBe(404);
  const reopened = await shareNativeMailbox(owner, handoff.id, false, true);
  const invitedAgain = await readNativeMailbox(friend, handoff.id, reopened.token!);
  const proofAgain = desktopCollaborationPath(invitedAgain.row, friend)!.split("/").at(-1)!;
  expect((await joinMailboxCollaboration(2, { id: handoff.id, proof: proofAgain })).storyId).toBe(copy.storyId);
  expect((await fetch(oppositeNative!)).status).toBe(404);
  const newClip = await nativeClip(friend, reopened.token!);
  expect(newClip).not.toBeNull();
  expect((await fetch(newClip!, { headers: { range: "bytes=0-15" } })).status).toBe(206);
}, 25_000);

it("keeps an explicitly received editable book and its film scoped to the accepting WeChat account", async () => {
  const owner = `shiguang:${"a".repeat(64)}`, friend = `shiguang:${"b".repeat(64)}`, guest = `shiguang:${"c".repeat(64)}`;
  const at = new Date();
  memoryState.users.push({ id: 1, name: "Author" } as User, { id: 2, name: "Friend" } as User);
  memoryState.accountIdentities.push({ id: 2, userId: 2, provider: "wechat", subject: friend, verifiedAt: at, createdAt: at, updatedAt: at });
  const { id: storyId } = await createStory({ userId: 1, title: "纸飞机", body: {} });
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const shotRanges = [{ shotNo: 1, startMs: 0, endMs: 3000 }];
  const exportKey = `export-${storyId}-${+at}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), exportKey), "received-story-range-check");
  await rememberStoryFinishedFilm(1, storyId, { createdAt: +at, durationSec: 3, videoUrl: `/api/videos/${exportKey}`, shotRanges });
  const preview = await previewMailboxStory(1, storyId);
  const handoff = await createMailboxHandoff(1, { storyId, requestId: randomUUID(), fingerprint: preview.fingerprint });
  await confirmMailboxHandoff(owner, handoff.code);
  const receive = (subject: string, token?: string) => post({ action: "receiveBook", id: handoff.id,
    subject, ...(token ? { token } : {}) }, randomUUID());
  const viewOnly = await shareNativeMailbox(owner, handoff.id);
  expect((await receive(friend)).status).toBe(409);
  expect((await receive(friend, viewOnly.token!)).status).toBe(409);
  const share = await shareNativeMailbox(owner, handoff.id, false, true);
  const received = await (await receive(friend, share.token!)).json();
  expect(received).toMatchObject({ title: "纸飞机", shotRanges, chapters: [] });
  expect(received.storyId).toMatch(/^story-received-/);
  expect(await (await receive(friend, share.token!)).json()).toEqual(received);
  expect((await (await receive(owner)).json()).storyId).not.toBe(received.storyId);
  const savedBook = (subject: string, action: string) => post({ action, storyId: received.storyId, subject }, randomUUID());
  expect((await savedBook(guest, "savedBook")).status).toBe(409);
  expect((await savedBook(owner, "bookFilm")).status).toBe(409);
  expect(await (await savedBook(friend, "bookFilm")).json()).toMatchObject({ film: { shotRanges } });
  const forwardSaved = () => post({ action: "shareBookFilm", subject: friend, storyId: received.storyId, exportedAt: +at }, randomUUID());
  expect((await forwardSaved()).status).toBe(200);
  await shareNativeMailbox(owner, handoff.id, true);
  expect((await receive(friend, share.token!)).status).toBe(409);
  const saved = await (await savedBook(friend, "savedBook")).json();
  expect(saved.document).toMatchObject({ id: handoff.id, title: received.title, chapters: received.chapters });
  const retainedUrl = new URL(saved.document.media.find((m: { finished?: boolean }) => m.finished).url);
  expect((await fetch(new URL(retainedUrl.pathname + retainedUrl.search, base), { headers: { range: "bytes=0-15" } })).status).toBe(206);
  expect((await forwardSaved()).status).toBe(409);
  await shareNativeMailbox(owner, handoff.id, false, true);
  expect((await forwardSaved()).status).toBe(409);
  const { id: personalStory } = await createStory({ userId: 2, title: "自己的剪辑", body: {} });
  // Once the copy has its own export, its book player and forwards use that cut.
  const later = +at + 1000;
  const ownExport = `export-${personalStory}-${later}.mp4`;
  memoryState.storyChapters.push({ storyId: personalStory, userId: 2, blocks: { wechatImport: { storyId: received.storyId } } } as StoryChapter);
  await copyFile(path.join(localVideoDir(), exportKey), path.join(localVideoDir(), ownExport));
  await rememberStoryFinishedFilm(2, personalStory, { createdAt: later, durationSec: 3, videoUrl: `/api/videos/${ownExport}`, shotRanges });
  const ownFilm = await (await savedBook(friend, "bookFilm")).json();
  expect(ownFilm.film.url).toContain(`/book/${personalStory}/${later}?`);
  const ownForward = await post({ action: "shareBookFilm", subject: friend, storyId: received.storyId, exportedAt: later }, randomUUID());
  expect(ownForward.status).toBe(200);
}, 30_000);

it("回传成片仅加入原作品素材库，保留原时间线，重复采用去重并拒绝错号或跨故事目标", async () => {
  const owner = "shiguang:" + "a".repeat(64), peer = "shiguang:" + "b".repeat(64), stranger = "shiguang:" + "c".repeat(64);
  const at = new Date();
  for (const [i, subject] of [owner, peer, stranger].entries()) {
    memoryState.users.push({ id: i + 1, name: `u${i + 1}` } as User);
    memoryState.accountIdentities.push({ id: i + 1, userId: i + 1, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
  }
  const { id: ownerStoryId } = await createStory({ userId: 1, title: "周末", body: { shots: [{ stableShotId: "s1", shotNo: 1 }] } });
  const { id: peerStoryId } = await createStory({ userId: 2, title: "小陈的周末", body: { shots: [{ stableShotId: "p1", shotNo: 1 }] } });
  const { id: strangerStoryId } = await createStory({ userId: 3, title: "第三人的周末", body: {} });
  memoryState.storyTimelines.push({
    id: 1, storyId: ownerStoryId, userId: 1, version: 4,
    items: [{ stableShotId: "s1", included: true, position: 0, plannedDurationMs: 2000 }],
    createdAt: at, updatedAt: at,
  } as never);
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const { webStoryRef } = await import("../services/wechatStoryRef");
  const key = `export-${peerStoryId}-${+at}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=black:size=96x96:duration=2", "-an", path.join(localVideoDir(), key)]);
  await rememberStoryFinishedFilm(2, peerStoryId, {
    createdAt: +at, videoUrl: "/api/videos/" + key, durationSec: 2,
    shotRanges: [{ shotNo: 1, shotId: "p1", startMs: 0, endMs: 2000 }],
  });
  const peopleKey = randomUUID();
  vi.stubEnv("STORY_WEB_PEOPLE_SECRET", peopleKey);
  vi.stubEnv("STORY_WEB_PEOPLE_ENABLED", "true");
  vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS", "1,2,3");
  const people = (data: unknown) => post(data, randomUUID(), data, peopleKey);
  const destinationRef = webStoryRef(owner, 1, ownerStoryId);
  const body = {
    action: "keepGrantedFilm",
    subject: owner,
    owner: peer,
    storyId: webStoryRef(peer, 2, peerStoryId),
    destinationRef,
    exportedAt: +at,
  };
  // 跨账号目标被拒绝
  expect((await people({ ...body, destinationRef: webStoryRef(stranger, 3, strangerStoryId) })).ok).toBe(false);
  // 正常并重复并发采用只入库一次，不改动原时间线或新建故事
  const keep = async () => {
    const res = await people(body);
    expect(res.status).toBe(200);
    return res.json() as Promise<{ ref: string }>;
  };
  const [first, second] = await Promise.all([keep(), keep()]);
  expect(first).toEqual({ ref: destinationRef });
  expect(second).toEqual({ ref: destinationRef });
  expect(memoryState.stories).toHaveLength(3);
  const takes = memoryState.videoTakes.filter(t => t.storyId === ownerStoryId && t.userId === 1);
  expect(takes).toHaveLength(1);
  expect(takes[0].stableShotId).not.toBe("s1");
  expect(memoryState.videoTimelineSelections).toHaveLength(0);
  expect(memoryState.storyTimelines[0].version).toBe(4);
});

it("workspace.sendContext 返回核实后的范围与动作开关，隔离未关联/副本/错号且不泄露敏感字段", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const owner = "shiguang:" + "a".repeat(64), stranger = "shiguang:" + "b".repeat(64);
  const at = new Date();
  for (const [i, subject] of [owner, stranger].entries()) {
    memoryState.users.push({ id: i + 1, name: i === 0 ? "小林" : "外人" } as User);
    memoryState.accountIdentities.push({ id: i + 1, userId: i + 1, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
  }
  const { id: storyId } = await createStory({ userId: 1, title: "周末", body: { shots: [{ stableShotId: "s1", shotNo: 1 }] } });
  memoryState.storyChapters.push({
    id: 10, storyId, userId: 1, position: 0, title: "周五傍晚", version: 2, layout: null,
    blocks: { body: "出发去海边。", blockIds: ["b1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
    createdAt: at, updatedAt: at,
  });
  const filmAt = +at - 5000;
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  const { webStoryRef } = await import("../services/wechatStoryRef");
  const exportKey = `export-${storyId}-${filmAt}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), exportKey), "film-bytes");
  await rememberStoryFinishedFilm(1, storyId, {
    createdAt: filmAt, videoUrl: "/api/videos/" + exportKey, durationSec: 5,
    shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 5000 }],
  });
  // 时间线比成片更新 -> hasUnrenderedEdits = true
  memoryState.storyTimelines.push({
    id: 1, storyId, userId: 1, version: 3,
    items: [{ stableShotId: "s1", included: true, position: 0, plannedDurationMs: 5000 }],
    createdAt: at, updatedAt: new Date(+at + 2000),
  } as never);
  const ref = webStoryRef(owner, 1, storyId);
  vi.stubEnv("WECHAT_MAILBOX_ALLOWED_USER_IDS", "999");
  const ctxRes = await post({ subject: owner, action: "workspace", command: { op: "sendContext", ref, view: "film", exportedAt: filmAt } }, randomUUID());
  expect(ctxRes.status).toBe(200);
  const ctx = await ctxRes.json() as Record<string, any>;
  expect(ctx).toMatchObject({
    status: "ok",
    linked: true,
    sourceKind: "web",
    ref,
    title: "周末",
    defaultScope: "film",
    selectedFilmCreatedAt: filmAt,
    hasUnrenderedEdits: true,
    actions: {
      inviteCollaborate: { available: true },
      webInviteLink: { available: false },
      shareFilm: { available: true },
      showcaseCard: { available: true },
    },
  });
  expect(ctx.scopes.chapters[0]).toMatchObject({ id: 10, key: "chapter-web-10", title: "周五傍晚", version: 2 });
  expect(ctx.scopes.films[0]).toMatchObject({ createdAt: filmAt, key: `chapter-film-${filmAt}` });
  // 开启白名单后 webInviteLink 可用
  vi.stubEnv("WECHAT_MAILBOX_ALLOWED_USER_IDS", "1");
  const enabledCtx = await (await post({ subject: owner, action: "workspace", command: { op: "sendContext", ref, view: "chapter", chapterId: 10 } }, randomUUID())).json() as Record<string, any>;
  expect(enabledCtx.defaultScope).toBe("chapter");
  expect(enabledCtx.selectedChapterId).toBe(10);
  expect(enabledCtx.actions.webInviteLink.available).toBe(true);
  // 错号拒绝
  expect((await post({ subject: stranger, action: "workspace", command: { op: "sendContext", ref } }, randomUUID())).status).toBe(409);
  // 原生未关联故事返回 linked: false, status: "ok"
  const unlinked = await (await post({ subject: owner, action: "workspace", command: { op: "sendContext", ref: "story-local-unlinked", view: "contents" } }, randomUUID())).json() as Record<string, any>;
  expect(unlinked).toMatchObject({
    status: "ok", linked: false, sourceKind: "native_unlinked", defaultScope: "book",
    actions: { webInviteLink: { available: false }, inviteCollaborate: { available: false } },
  });
  // 原生已关联网页故事按 wechatImport 回执识别
  memoryState.storyChapters[0].blocks.wechatImport = {
    storyId: "story-native-linked",
    revisionId: "rev-1",
    version: 1,
    importedAt: at.toISOString(),
    modules: [],
    warnings: [],
  };
  const linked = await (await post({ subject: owner, action: "workspace", command: { op: "sendContext", ref: "story-native-linked" } }, randomUUID())).json() as Record<string, any>;
  expect(linked).toMatchObject({ status: "ok", linked: true, sourceKind: "native_linked", ref });
});

it("people 协作互认、双向同步、待登录自动建稿、权限拒绝矩阵、第三人转发拒绝与单人精准撤权", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const owner = "shiguang:" + "1".repeat(64);
  const friend = "shiguang:" + "2".repeat(64);
  const other = "shiguang:" + "3".repeat(64);
  const lateJoiner = "shiguang:" + "4".repeat(64);
  const at = new Date();
  for (const [id, name, subject] of [
    [1, "小林", owner],
    [2, "小陈", friend],
    [3, "小周", other],
  ] as const) {
    memoryState.users.push({ id, name } as User);
    memoryState.accountIdentities.push({ id, userId: id, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
  }
  const { id: storyId } = await createStory({
    userId: 1, title: "周末",
    body: { shots: [{ stableShotId: "s1", shotNo: 1 }, { stableShotId: "s2", shotNo: 2 }] },
  });
  memoryState.storyChapters.push(
    {
      id: 21, storyId, userId: 1, position: 0, title: "第一章", version: 1, layout: null,
      blocks: { body: "周六早晨出发。", blockIds: ["p1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    },
    {
      id: 22, storyId, userId: 1, position: 1, title: "第二章", version: 1, layout: null,
      blocks: { body: "私密尾声。", blockIds: ["p2"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    }
  );
  const takeId = 801, videoKey = `take-${takeId}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=30:d=4", "-an", "-c:v", "libx264", path.join(localVideoDir(), videoKey)]);
  memoryState.videoTakes.push({
    id: takeId, storyId, userId: 1, stableShotId: "s2", status: "available", model: "test", provider: "local",
    videoUrl: `/api/videos/${videoKey}`, videoKey, durationSec: 4, createdAt: at, updatedAt: at,
  } as VideoTake);
  memoryState.videoTimelineSelections.push({
    id: 1, storyId, userId: 1, stableShotId: "s2", takeId, rangeId: null, selectionType: "full_take", createdAt: at, updatedAt: at,
  });
  const s2Item = { stableShotId: "s2", included: true, position: 0, timelineStartFrame: 0, durationFrames: timelineMsToFrames(4000), plannedDurationMs: 4000, transform: DEFAULT_TIMELINE_TRANSFORM };
  memoryState.storyTimelines.push({ id: 1, storyId, userId: 1, version: 1, items: [s2Item], createdAt: at, updatedAt: at });

  const { webStoryRef } = await import("../services/wechatStoryRef");
  const ref = webStoryRef(owner, 1, storyId);
  const peopleKey = randomUUID();
  vi.stubEnv("STORY_WEB_PEOPLE_SECRET", peopleKey);
  vi.stubEnv("STORY_WEB_PEOPLE_ENABLED", "true");
  vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS", "1,2,3");
  const people = (data: unknown) => post(data, randomUUID(), data, peopleKey);
  const invFriend = "a".repeat(64), invOther = "b".repeat(64), invLate = "c".repeat(64);

  // 普通桥接密钥不能调用 people 协作写操作
  expect((await post({ subject: owner, action: "syncCollaboration", storyId: ref, peerSubject: friend, invitationId: invFriend, invitationStatus: "approved", role: "author", scopeKind: "full" }, randomUUID())).status).toBe(401);

  // 拒绝矩阵：自邀 / 待审批 / 只读
  const syncBase = { action: "syncCollaboration", subject: owner, storyId: ref, invitationId: invFriend };
  expect((await people({ ...syncBase, peerSubject: owner, invitationStatus: "approved", role: "author", scopeKind: "full" })).status).toBe(403);
  expect((await people({ ...syncBase, peerSubject: friend, invitationStatus: "pending", role: "author", scopeKind: "full" })).status).toBe(403);
  expect((await people({ ...syncBase, peerSubject: friend, invitationStatus: "approved", role: "reader", scopeKind: "full" })).status).toBe(403);

  // 同步完整共创给小陈（已绑定网页）
  const syncedRes = await people({ ...syncBase, peerSubject: friend, invitationStatus: "approved", role: "author", scopeKind: "full" });
  expect(syncedRes.status).toBe(200);
  const synced = await syncedRes.json() as Record<string, any>;
  expect(synced).toMatchObject({ status: "ok", state: "active", role: "author", scopeKind: "full", hasVideoAccess: true });

  // 重复 inspect 与 sync 复用同一协作关系，不新建副本
  const inspected = await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: friend })).json() as Record<string, any>;
  expect(inspected).toMatchObject({ status: "ok", active: true, alreadyCollaborating: true, threadId: synced.threadId, copyRef: synced.copyRef });
  const repeatedSync = await (await people({ ...syncBase, peerSubject: friend, invitationStatus: "approved", role: "author", scopeKind: "full" })).json() as Record<string, any>;
  expect(repeatedSync).toMatchObject({ repeated: true, alreadyCollaborating: true, threadId: synced.threadId, copyRef: synced.copyRef });

  // 第三人小周转发小陈的 desktopEditPath 不能加入
  const parts = String(synced.desktopEditPath).split("/");
  await expect(joinMailboxCollaboration(3, { id: parts[2], proof: parts[3] })).rejects.toThrow();

  // 小陈在自己副本缩短第 2 镜（4s -> 2.5s），小林在 workspace.updates 看到「缩短了第 2 镜」且原稿未变
  const copyId = Number(String(synced.copyRef).split("-")[2]);
  const copyTimeline = await getStoryTimeline(copyId, 2);
  await updateStoryTimeline({
    storyId: copyId, userId: 2, expectedVersion: copyTimeline!.version,
    items: [{ ...s2Item, durationFrames: timelineMsToFrames(2500), plannedDurationMs: 2500 }],
  });
  const updates = await (await post({ subject: owner, action: "workspace", command: { op: "updates", ref } }, randomUUID())).json() as Record<string, any>;
  expect(updates.tracks[0].clips[0]).toMatchObject({
    shotNo: 2, summary: "缩短了第 2 镜", canPreview: true, canAdopt: true,
  });
  expect(updates.letters[0]).toMatchObject({ summary: "缩短了第 2 镜" });
  expect(updates.letters[0].contentTypes).toContain("video");
  // 未采用前小林原时间线仍是 4s
  expect((await getStoryTimeline(storyId, 1))?.version).toBe(1);
  // workspace.review 返回完整 timeline
  const reviewed = await (await post({ subject: owner, action: "workspace", command: { op: "review", ref, entryId: updates.letters[0].entryId } }, randomUUID())).json() as Record<string, any>;
  expect(reviewed.timeline.friend[0]).toMatchObject({ number: 1, duration: 2.5 });
  // workspace.place 返回新版本与 takeId，旧版本重复提交返回 conflict
  const clip = updates.tracks[0].clips[0];
  const placed = await (await post({
    subject: owner, action: "workspace",
    command: { op: "place", ref, threadId: synced.threadId, clipId: clip.id, revision: clip.revision, version: 1 },
  }, randomUUID())).json() as Record<string, any>;
  expect(placed).toMatchObject({ status: "ok", version: 2 });
  expect(typeof placed.takeId).toBe("number");
  expect(await (await post({
    subject: owner, action: "workspace",
    command: { op: "place", ref, threadId: synced.threadId, clipId: clip.id, revision: clip.revision, version: 1 },
  }, randomUUID())).json()).toEqual({ status: "conflict" });

  // 同步纯文字（仅第一章）给小周 -> 不含第二章、无视频权限、place 被拒
  const otherSync = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: other,
    invitationId: invOther, invitationStatus: "approved", role: "author", scopeKind: "chapters", chapterIds: [21],
  })).json() as Record<string, any>;
  expect(otherSync).toMatchObject({ status: "ok", state: "active", scopeKind: "chapters", hasVideoAccess: false });
  const otherCopyId = Number(String(otherSync.copyRef).split("-")[2]);
  const otherChapters = memoryState.storyChapters.filter(c => c.storyId === otherCopyId);
  expect(otherChapters.map(c => c.title)).toEqual(["第一章"]);

  // 同步给尚未登录网页的 lateJoiner -> pending_web_login；撤权后登录不会建稿
  const lateSync = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: lateJoiner,
    invitationId: invLate, invitationStatus: "approved", role: "author", scopeKind: "full",
  })).json() as Record<string, any>;
  expect(lateSync).toMatchObject({ status: "ok", state: "pending_web_login", role: "author", scopeKind: "full" });
  expect(memoryState.pendingMailboxCopies.length).toBe(1);
  const revokeLate = await (await people({ action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: lateJoiner })).json() as Record<string, any>;
  expect(revokeLate).toMatchObject({ status: "ok", revokedHandoffs: 1, clearedPending: 1 });
  expect(memoryState.pendingMailboxCopies.length).toBe(0);

  // 单人撤销小陈：不影响小周，不删小陈独立副本，旧媒体 URL 立即失效
  const oldClipUrl = new URL(updates.tracks[0].clips[0].url);
  const revoked = await (await people({ action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: friend })).json() as Record<string, any>;
  expect(revoked).toMatchObject({ status: "ok", revokedThreads: 1, revokedHandoffs: 1, copyPreserved: true });
  expect((await fetch(new URL(oldClipUrl.pathname, base))).status).toBe(404);
  expect(memoryState.stories.some(st => st.id === copyId && st.userId === 2)).toBe(true);
  // 小周协作仍然活跃
  const otherInspect = await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: other })).json() as Record<string, any>;
  expect(otherInspect).toMatchObject({ active: true, alreadyCollaborating: true, scopeKind: "chapters", hasVideoAccess: false });
}, 30_000);

it("支持整书识别已有网页协作者、full→chapters 缩权不留旧权限、以及章节与成片独立授权边界", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  const owner = "shiguang:" + "1".repeat(64);
  const webPeer = "shiguang:" + "2".repeat(64);
  const qrPeer = "shiguang:" + "3".repeat(64);
  const latePeer = "shiguang:" + "4".repeat(64);
  const at = new Date();
  for (const [id, name, subject] of [
    [1, "小林", owner],
    [2, "小陈", webPeer],
    [3, "小周", qrPeer],
  ] as const) {
    memoryState.users.push({ id, name } as User);
    memoryState.accountIdentities.push({ id, userId: id, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
  }
  const { id: storyId } = await createStory({
    userId: 1,
    title: "周末·多模态",
    body: { shots: [{ stableShotId: "s1", shotNo: 1 }] },
  });
  memoryState.storyChapters.push(
    {
      id: 31, storyId, userId: 1, position: 0, title: "第一章", version: 1, layout: null,
      blocks: { body: "周六上午。", blockIds: ["b1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    },
    {
      id: 32, storyId, userId: 1, position: 1, title: "第二章", version: 1, layout: null,
      blocks: { body: "周日私密。", blockIds: ["b2"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    }
  );
  // 准备原始 take 与两版导出成片（film1 在 videoWorkflow.versions，film2 为 latestTimelineExport）
  const takeId = 901, takeKey = `take-${takeId}.mp4`;
  const film1At = +at - 20_000, film2At = +at - 5_000;
  const film1Key = `export-${storyId}-${film1At}.mp4`;
  const film2Key = `export-${storyId}-${film2At}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=30:d=3", "-an", "-c:v", "libx264", path.join(localVideoDir(), takeKey)]);
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film1Key));
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film2Key));
  memoryState.videoTakes.push({
    id: takeId, storyId, userId: 1, stableShotId: "s1", status: "available", model: "test", provider: "local",
    videoUrl: `/api/videos/${takeKey}`, videoKey: takeKey, durationSec: 3, createdAt: at, updatedAt: at,
  } as VideoTake);
  memoryState.videoTimelineSelections.push({
    id: 1, storyId, userId: 1, stableShotId: "s1", takeId, rangeId: null, selectionType: "full_take", createdAt: at, updatedAt: at,
  });
  const s1Item = { stableShotId: "s1", included: true, position: 0, timelineStartFrame: 0, durationFrames: timelineMsToFrames(3000), plannedDurationMs: 3000, transform: DEFAULT_TIMELINE_TRANSFORM };
  memoryState.storyTimelines.push({ id: 1, storyId, userId: 1, version: 1, items: [s1Item], createdAt: at, updatedAt: at });
  const storyRow = memoryState.stories.find(st => st.id === storyId)!;
  storyRow.body = {
    ...(storyRow.body as Record<string, unknown>),
    latestTimelineExport: {
      videoUrl: `/api/videos/${film2Key}`, durationSec: 3, createdAt: film2At,
      shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 3000 }],
    },
    videoWorkflow: {
      schemaVersion: 1,
      versions: [
        {
          id: "ver-1", number: 1, createdAt: film1At, name: "第一版成片",
          intent: { purpose: "试剪", audience: "亲友", platform: "wx" }, summary: "", shots: [],
          exports: [{
            id: "exp-1", createdAt: film1At, status: "ready", aspectRatio: "16:9",
            videoUrl: `/api/videos/${film1Key}`, durationSec: 3,
            shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 3000 }],
          }],
        },
      ],
    },
  };

  // 先让小陈与小周通过网页 QR 链接加入完整协作（模拟已有网页协作者）
  const { prepareWechatFriendInvite } = await import("../repositories/storyMailboxHandoff");
  const preview = await previewMailboxStory(1, storyId);
  const qrInvite = await prepareWechatFriendInvite(1, {
    storyId, mode: "edit", requestId: randomUUID(), fingerprint: preview.fingerprint,
  });
  const qrProof = qrInvite.path.split("/").at(-1)!;
  const webPeerJoin = await joinMailboxCollaboration(2, { id: qrInvite.id, proof: qrProof });
  const qrPeerJoin = await joinMailboxCollaboration(3, { id: qrInvite.id, proof: qrProof });
  const oldPeerCopyId = webPeerJoin.storyId;

  const { webStoryRef } = await import("../services/wechatStoryRef");
  const ref = webStoryRef(owner, 1, storyId);
  const peopleKey = randomUUID();
  vi.stubEnv("STORY_WEB_PEOPLE_SECRET", peopleKey);
  vi.stubEnv("STORY_WEB_PEOPLE_ENABLED", "true");
  vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS", "1,2,3");
  const people = (data: unknown) => post(data, randomUUID(), data, peopleKey);

  // 1. 整书 inspectCollaboration（不传 peerSubject）直接识别两位网页已有协作者
  const allRes = await people({ action: "inspectCollaboration", subject: owner, storyId: ref });
  expect(allRes.status).toBe(200);
  const allBody = await allRes.json() as { collaborators: Array<Record<string, any>> };
  expect(allBody.collaborators).toHaveLength(2);
  expect(allBody.collaborators.map(c => c.peerSubject).sort()).toEqual([webPeer, qrPeer].sort());
  expect(allBody.collaborators.every(c => c.alreadyCollaborating && c.scopeKind === "full" && c.hasVideoAccess)).toBe(true);

  // 已有完整权限重复 sync 不建新稿
  const invId = "d".repeat(64);
  const dupSync = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "full",
  })).json() as Record<string, any>;
  expect(dupSync).toMatchObject({ repeated: true, alreadyCollaborating: true, scopeUpdated: false, scopeKind: "full", hasVideoAccess: true });
  expect(memoryState.stories.filter(st => st.userId === 2)).toHaveLength(1);

  // 小陈改时长 -> 小林看到旧视频轨
  const webPeerTl = await getStoryTimeline(oldPeerCopyId, 2);
  await updateStoryTimeline({
    storyId: oldPeerCopyId, userId: 2, expectedVersion: webPeerTl!.version,
    items: [{ ...s1Item, durationFrames: timelineMsToFrames(2000), plannedDurationMs: 2000 }],
  });
  const beforeDowngrade = await (await post({ subject: owner, action: "workspace", command: { op: "updates", ref } }, randomUUID())).json() as Record<string, any>;
  expect(beforeDowngrade.tracks.some((t: any) => t.id === dupSync.threadId)).toBe(true);
  const oldClipUrl = new URL(beforeDowngrade.tracks.find((t: any) => t.id === dupSync.threadId).clips[0].url);
  const oldEntryId = beforeDowngrade.letters.find((l: any) => l.threadId === dupSync.threadId).entryId;

  // 2. full -> chapters（未传 allowScopeUpdate）：409 scope_mismatch，原权限不变
  const mismatch = await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "chapters", chapterIds: [31],
  });
  expect(mismatch.status).toBe(409);
  expect((await mismatch.json() as any).error).toBe("scope_mismatch");

  // 3. full -> chapters（allowScopeUpdate: true）：精准缩权，撤销小陈旧线程而不误伤共用 QR 的小周
  const downgradeRes = await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "chapters", chapterIds: [31],
    allowScopeUpdate: true,
  });
  expect(downgradeRes.status).toBe(200);
  const downgraded = await downgradeRes.json() as Record<string, any>;
  expect(downgraded).toMatchObject({
    status: "ok", state: "active", repeated: false, scopeUpdated: true,
    previousRevokedThreads: 1, scopeKind: "chapters", grantedChapterIds: [31],
    grantedFilmExportedAts: [], hasVideoAccess: false, hasRawMaterialAccess: false,
  });
  // 旧视频预览立即 404，旧线程从 updates.tracks 消失，旧 entryId 不能再 review
  expect((await fetch(new URL(oldClipUrl.pathname, base))).status).toBe(404);
  const afterDowngrade = await (await post({ subject: owner, action: "workspace", command: { op: "updates", ref } }, randomUUID())).json() as Record<string, any>;
  expect(afterDowngrade.tracks.some((t: any) => t.id === dupSync.threadId)).toBe(false);
  expect(afterDowngrade.tracks.some((t: any) => t.id === downgraded.threadId)).toBe(false);
  expect((await post({ subject: owner, action: "workspace", command: { op: "review", ref, entryId: oldEntryId } }, randomUUID())).status).toBe(409);
  // 新副本只含第一章，不含第二章与原始视频 takes
  const downgradedCopyId = Number(String(downgraded.copyRef).split("-")[2]);
  expect(memoryState.storyChapters.filter(c => c.storyId === downgradedCopyId).map(c => c.title)).toEqual(["第一章"]);
  expect(memoryState.videoTakes.filter(t => t.storyId === downgradedCopyId)).toHaveLength(0);
  // 历史独立副本保留；小周仍处于共用 QR 的完整协作中
  expect(memoryState.stories.some(st => st.id === oldPeerCopyId && st.userId === 2)).toBe(true);
  const qrInspect = await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: qrPeer })).json() as Record<string, any>;
  expect(qrInspect).toMatchObject({ active: true, scopeKind: "full", hasVideoAccess: true, copyRef: webStoryRef(qrPeer, 3, qrPeerJoin.storyId) });
  // 再次以相同 chapters([31]) sync 返回 repeated: true
  const dupChapters = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "chapters", chapterIds: [31],
  })).json() as Record<string, any>;
  expect(dupChapters).toMatchObject({ repeated: true, alreadyCollaborating: true, scopeUpdated: false, threadId: downgraded.threadId });

  // 4. 仅授权指定成片 film1（scopeKind: "films"）：零文章、零原始素材、零时间线、不含 film2
  const filmsRes = await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "films", filmExportedAts: [film1At], allowScopeUpdate: true,
  });
  expect(filmsRes.status).toBe(200);
  const filmsOnly = await filmsRes.json() as Record<string, any>;
  expect(filmsOnly).toMatchObject({
    scopeUpdated: true, scopeKind: "films", grantedChapterIds: [],
    grantedFilmExportedAts: [film1At], hasVideoAccess: false, hasRawMaterialAccess: false,
  });
  const filmCopyId = Number(String(filmsOnly.copyRef).split("-")[2]);
  expect(memoryState.storyChapters.filter(c => c.storyId === filmCopyId)).toHaveLength(0);
  expect(memoryState.videoTakes.filter(t => t.storyId === filmCopyId)).toHaveLength(0);
  expect(memoryState.storyTimelines.filter(t => t.storyId === filmCopyId)).toHaveLength(0);
  const filmCopyBody = JSON.stringify(memoryState.stories.find(st => st.id === filmCopyId)!.body);
  expect(filmCopyBody).toContain(String(film1At));
  expect(filmCopyBody).not.toContain(String(film2At));

  // 5. 同时授权第一章 + 指定成片 film2（chapters_and_films）：不含第二章、不含 film1、无原始素材
  const comboRes = await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "chapters_and_films", chapterIds: [31], filmExportedAts: [film2At], allowScopeUpdate: true,
  });
  expect(comboRes.status).toBe(200);
  const combo = await comboRes.json() as Record<string, any>;
  expect(combo).toMatchObject({
    scopeUpdated: true, scopeKind: "chapters_and_films",
    grantedChapterIds: [31], grantedFilmExportedAts: [film2At],
    hasVideoAccess: false, hasRawMaterialAccess: false,
  });
  const comboCopyId = Number(String(combo.copyRef).split("-")[2]);
  expect(memoryState.storyChapters.filter(c => c.storyId === comboCopyId).map(c => c.title)).toEqual(["第一章"]);
  expect(memoryState.videoTakes.filter(t => t.storyId === comboCopyId)).toHaveLength(0);
  const comboBody = JSON.stringify(memoryState.stories.find(st => st.id === comboCopyId)!.body);
  expect(comboBody).toContain(String(film2At));
  expect(comboBody).not.toContain(String(film1At));

  // 6. 扩回 full（同 invitationId、allowScopeUpdate: true）不撞旧已撤销 handoff ID
  const backToFull = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "full", allowScopeUpdate: true,
  })).json() as Record<string, any>;
  expect(backToFull).toMatchObject({ status: "ok", scopeUpdated: true, scopeKind: "full", hasVideoAccess: true });

  // 7. 非法范围组合全部 400 拒绝
  expect((await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "full", chapterIds: [31],
  })).status).toBe(400);
  expect((await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "films", chapterIds: [31], filmExportedAts: [film1At],
  })).status).toBe(400);
  expect((await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: webPeer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "films", filmExportedAts: [999999999999],
    allowScopeUpdate: true,
  })).status).toBe(400);
  // 验证上述非法缩权没有破坏小陈原有的 full 协作
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: webPeer })).json())
    .toMatchObject({ active: true, scopeKind: "full", hasVideoAccess: true });

  // 8. pending_web_login 缩权替换：旧待领取记录清除，后续扫码登录只拿到缩小后的第一章
  const lateInv = "e".repeat(64);
  const lateFull = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: latePeer,
    invitationId: lateInv, invitationStatus: "approved", role: "author", scopeKind: "full",
  })).json() as Record<string, any>;
  expect(lateFull).toMatchObject({ state: "pending_web_login", scopeKind: "full" });
  const lateNarrow = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: latePeer,
    invitationId: lateInv, invitationStatus: "approved", role: "author",
    scopeKind: "chapters", chapterIds: [31], allowScopeUpdate: true,
  })).json() as Record<string, any>;
  expect(lateNarrow).toMatchObject({ state: "pending_web_login", scopeUpdated: true, previousRevokedHandoffs: 1, scopeKind: "chapters" });
  expect(memoryState.pendingMailboxCopies).toHaveLength(1);
  // 模拟 latePeer 扫码绑定并调用 resumeShelfCopies
  memoryState.users.push({ id: 4, name: "小迟" } as User);
  memoryState.accountIdentities.push({ id: 4, userId: 4, provider: "wechat", subject: latePeer, verifiedAt: at, createdAt: at, updatedAt: at });
  const { resumeShelfCopies } = await import("../services/storyMailboxLinkedCopy");
  await resumeShelfCopies(latePeer);
  const lateCopies = memoryState.stories.filter(st => st.userId === 4);
  expect(lateCopies).toHaveLength(1);
  expect(memoryState.storyChapters.filter(c => c.storyId === lateCopies[0].id).map(c => c.title)).toEqual(["第一章"]);
  expect(memoryState.videoTakes.filter(t => t.storyId === lateCopies[0].id)).toHaveLength(0);
}, 30_000);

it("supports workspace.createWebInvite/revokeWebInvite across scopes with idempotency, strict boundaries, and film-only isolation", async () => {
  vi.stubEnv("CHAPTER_STORE_ENABLED", "true");
  const owner = "shiguang:" + "5".repeat(64);
  const peer = "shiguang:" + "6".repeat(64);
  const outsider = "shiguang:" + "7".repeat(64);
  const at = new Date();
  for (const [id, name, subject] of [
    [1, "小林", owner],
    [2, "小陈", peer],
    [9, "局外人", outsider],
  ] as const) {
    memoryState.users.push({ id, name } as User);
    memoryState.accountIdentities.push({ id, userId: id, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
  }
  const { id: storyId } = await createStory({
    userId: 1,
    title: "网页邀请链接故事",
    body: { shots: [{ stableShotId: "s1", shotNo: 1 }] },
  });
  memoryState.storyChapters.push(
    {
      id: 41, storyId, userId: 1, position: 0, title: "第一章", version: 1, layout: null,
      blocks: { body: "正文第一章。", blockIds: ["b1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    },
    {
      id: 42, storyId, userId: 1, position: 1, title: "第二章", version: 1, layout: null,
      blocks: { body: "第二章私密。", blockIds: ["b2"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    }
  );
  const takeId = 902, takeKey = `take-${takeId}.mp4`;
  const film1At = +at - 20_000, film2At = +at - 5_000;
  const film1Key = `export-${storyId}-${film1At}.mp4`;
  const film2Key = `export-${storyId}-${film2At}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=30:d=2", "-an", "-c:v", "libx264", path.join(localVideoDir(), takeKey)]);
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film1Key));
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film2Key));
  memoryState.videoTakes.push({
    id: takeId, storyId, userId: 1, stableShotId: "s1", status: "available", model: "test", provider: "local",
    videoUrl: `/api/videos/${takeKey}`, videoKey: takeKey, durationSec: 2, createdAt: at, updatedAt: at,
  } as VideoTake);
  memoryState.videoTimelineSelections.push({
    id: 1, storyId, userId: 1, stableShotId: "s1", takeId, rangeId: null, selectionType: "full_take", createdAt: at, updatedAt: at,
  });
  memoryState.storyTimelines.push({
    id: 1, storyId, userId: 1, version: 1,
    items: [{ stableShotId: "s1", included: true, position: 0, timelineStartFrame: 0, durationFrames: timelineMsToFrames(2000), plannedDurationMs: 2000, transform: DEFAULT_TIMELINE_TRANSFORM }],
    createdAt: at, updatedAt: at,
  });
  memoryState.stories.find(st => st.id === storyId)!.body = {
    shots: [{ stableShotId: "s1", shotNo: 1 }],
    latestTimelineExport: {
      videoUrl: `/api/videos/${film2Key}`, durationSec: 2, createdAt: film2At,
      shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }],
    },
    videoWorkflow: {
      schemaVersion: 1,
      versions: [{
        id: "ver-1", number: 1, createdAt: film1At, name: "第一版",
        intent: { purpose: "试剪", audience: "亲友", platform: "wx" }, summary: "", shots: [],
        exports: [{
          id: "exp-1", createdAt: film1At, status: "ready", aspectRatio: "16:9",
          videoUrl: `/api/videos/${film1Key}`, durationSec: 2,
          shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }],
        }],
      }],
    },
  };
  const { webStoryRef } = await import("../services/wechatStoryRef");
  const ref = webStoryRef(owner, 1, storyId);
  const ws = (subject: string, command: Record<string, unknown>) =>
    post({ subject, action: "workspace", command }, randomUUID());

  // 1. sendContext exposes supportsPublicApproval: false
  const ctxBody = await (await ws(owner, { op: "sendContext", ref })).json() as Record<string, any>;
  expect(ctxBody.actions.webInviteLink).toEqual({ available: true, supportsPublicApproval: false });

  // 2. requireApproval: true, missing mode/scopeKind, empty scope arrays, received copy, and unlinked native story are all rejected without creating handoffs
  const handoffCountBefore = memoryState.storyMailboxHandoffs.length;
  const approvalRes = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", scopeKind: "full", requireApproval: true, requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(approvalRes).toMatchObject({ status: "invalid", error: "approval_required_unsupported" });
  const missingScopeRes = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(missingScopeRes).toMatchObject({ status: "invalid", error: "scope_required" });
  const missingModeRes = await (await ws(owner, {
    op: "createWebInvite", ref, scopeKind: "full", requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(missingModeRes).toMatchObject({ status: "invalid", error: "mode_required" });
  for (const badScope of [
    { scopeKind: "chapters" },
    { scopeKind: "chapters", chapterIds: [] },
  ]) {
    const res = await (await ws(owner, {
      op: "createWebInvite", ref, mode: "edit", ...badScope, requestId: randomUUID(),
    })).json() as Record<string, any>;
    expect(res).toMatchObject({ status: "invalid", error: "invalid_chapter_scope" });
  }
  for (const badScope of [
    { scopeKind: "films" },
    { scopeKind: "films", filmExportedAts: [] },
  ]) {
    const res = await (await ws(owner, {
      op: "createWebInvite", ref, mode: "edit", ...badScope, requestId: randomUUID(),
    })).json() as Record<string, any>;
    expect(res).toMatchObject({ status: "invalid", error: "invalid_film_scope" });
  }
  for (const badScope of [
    { scopeKind: "chapters_and_films", chapterIds: [41] },
    { scopeKind: "chapters_and_films", filmExportedAts: [film1At] },
  ]) {
    const res = await (await ws(owner, {
      op: "createWebInvite", ref, mode: "edit", ...badScope, requestId: randomUUID(),
    })).json() as Record<string, any>;
    expect(res).toMatchObject({ status: "invalid", error: "invalid_scope_combination" });
  }
  const receivedRes = await (await ws(owner, {
    op: "createWebInvite", ref: `story-received-${randomUUID()}-${"a".repeat(44)}`,
    mode: "edit", scopeKind: "full", requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(receivedRes).toMatchObject({ status: "invalid", error: "received_copy_forbidden" });
  const unlinkedRes = await (await ws(owner, {
    op: "createWebInvite", ref: "story-local-unlinked-1",
    mode: "edit", scopeKind: "full", requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(unlinkedRes).toMatchObject({ status: "invalid", error: "story_not_linked" });
  expect(memoryState.storyMailboxHandoffs.length).toBe(handoffCountBefore);

  // 3. Out-of-pilot account gets status: "disabled"
  vi.stubEnv("WECHAT_MAILBOX_ALLOWED_USER_IDS", "1,2");
  const { id: outsiderStoryId } = await createStory({ userId: 9, title: "未入试点", body: {} });
  const outsiderRef = webStoryRef(outsider, 9, outsiderStoryId);
  const disabledRes = await (await ws(outsider, {
    op: "createWebInvite", ref: outsiderRef, mode: "edit", scopeKind: "full", requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(disabledRes).toMatchObject({ status: "disabled", error: "web_invite_disabled" });

  // 4. chapters, films, chapters_and_films, and full (edit/view) all return real HTTPS URLs
  const filmReqId = randomUUID();
  const filmInvite = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", scopeKind: "films", filmExportedAts: [film1At], requestId: filmReqId,
  })).json() as Record<string, any>;
  expect(filmInvite).toMatchObject({
    status: "ok", id: filmReqId, mode: "edit", scopeKind: "films",
    grantedChapterIds: [], grantedFilmExportedAts: [film1At],
    hasVideoAccess: false, hasRawMaterialAccess: false,
  });
  expect(filmInvite.url).toMatch(new RegExp(`^https://[^/]+/collaborate/${filmReqId}/[a-f0-9]{64}$`));
  // Idempotent retry with same requestId returns exact same URL
  const filmInviteRetry = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", scopeKind: "films", filmExportedAts: [film1At], requestId: filmReqId,
  })).json() as Record<string, any>;
  expect(filmInviteRetry.url).toBe(filmInvite.url);

  // Joining via the film-only invite isolates chapters, raw takes, timeline, and film2
  const joinedFilm = await joinMailboxCollaboration(2, { id: filmInvite.id, proof: filmInvite.path.split("/").at(-1)! });
  expect(memoryState.storyChapters.filter(c => c.storyId === joinedFilm.storyId)).toHaveLength(0);
  expect(memoryState.videoTakes.filter(t => t.storyId === joinedFilm.storyId)).toHaveLength(0);
  expect(memoryState.storyTimelines.filter(t => t.storyId === joinedFilm.storyId)).toHaveLength(0);
  const joinedFilmBody = JSON.stringify(memoryState.stories.find(st => st.id === joinedFilm.storyId)!.body);
  expect(joinedFilmBody).toContain(String(film1At));
  expect(joinedFilmBody).not.toContain(String(film2At));

  const { startReceivedFilm } = await import("../repositories/startReceivedFilm");
  const { collaborationPreferences } = await import("../repositories/storyMailboxCollaborationReview");
  expect(await collaborationPreferences(2, joinedFilm.storyId)).toContainEqual(expect.objectContaining({ receivedFilms: [film1At] }));
  const original = structuredClone(memoryState.stories.find(st => st.id === storyId)!.body);
  await expect(startReceivedFilm(1, joinedFilm.storyId, film1At)).rejects.toThrow();
  await expect(startReceivedFilm(2, joinedFilm.storyId, film2At)).rejects.toThrow();
  await Promise.all([1,2].map(() => startReceivedFilm(2, joinedFilm.storyId, film1At)));
  const copies = memoryState.videoTakes.filter(t => t.storyId === joinedFilm.storyId);
  expect(copies).toHaveLength(1);
  expect(copies[0].videoKey).not.toBe(takeKey);
  expect(memoryState.storyTimelines.filter(t => t.storyId === joinedFilm.storyId)).toMatchObject([
    {items:[{stableShotId:copies[0].stableShotId,primaryVideoEdit:{takeId:copies[0].id,sourceEndSec:2}}]}
  ]);
  expect(memoryState.stories.find(st => st.id === storyId)!.body).toEqual(original);

  const latest = await (await ws(owner, {
    op:"createWebInvite", ref, mode:"edit", scopeKind:"films", filmExportedAts:[film2At], requestId: randomUUID(),
  })).json() as Record<string, any>;
  const copy = await joinMailboxCollaboration(2, {id:latest.id, proof:latest.path.split("/").at(-1)!});
  const draft = memoryState.stories.find(st => st.id === copy.storyId)!;
  const saved = draft.body;
  draft.body = {...saved as object, shots:[{stableShotId:"mine"}]};
  await expect(startReceivedFilm(2, copy.storyId, film2At)).rejects.toMatchObject({code:"CONFLICT"});
  draft.body = {...saved as object, _revision:2, summary:"保留我的修改"};
  await startReceivedFilm(2, copy.storyId, film2At);
  expect(draft.body).toMatchObject({_revision:3, summary:"保留我的修改", shots:[{shotNo:1}]});

  // Only the immutable, explicitly sent export flows back into the author's workspace.
  const { previewMailboxStory, sendMailboxStory } = await import("../repositories/storyMailboxActions");
  const { mailboxContactId } = await import("../repositories/storyMailbox");
  const { mailboxDigest } = await import("../repositories/storyMailboxPackage");
  const returnAt = Date.now();
  const returnKey = `export-${joinedFilm.storyId}-${returnAt}.mp4`;
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), returnKey));
  const videoUrl = "/api/videos/" + returnKey;
  const receiving = memoryState.stories.find(st => st.id === joinedFilm.storyId)!;
  receiving.body = {...receiving.body as object, latestTimelineExport:{
    videoUrl, createdAt:returnAt, durationSec:2, shotRanges:[{shotNo:1,shotId:"cut",startMs:0,endMs:2000}]
  }};
  const updatesForAuthor = async () => (await ws(owner,{op:"updates",ref})).json() as Promise<Record<string, any>>;
  expect((await updatesForAuthor()).tracks).toHaveLength(0);
  const { mailboxCollaborationUpdates, reviewMailboxCollaboration } = await import("../repositories/storyMailboxCollaborationReview");
  const filmLetter = (await mailboxCollaborationUpdates(1, storyId, filmReqId))[0];
  expect(filmLetter?.filmOnly).toBe(true);
  const reviewFilm = () => reviewMailboxCollaboration(1, storyId, filmLetter.entryId);
  expect((await reviewFilm()).returnedFilmSeconds).toBeUndefined();
  const selection = {version:1 as const, keys:["export:" + mailboxDigest(["timeline",videoUrl])]};
  const preview = await previewMailboxStory(2,joinedFilm.storyId,selection);
  await sendMailboxStory(2,{storyId:joinedFilm.storyId, contactId:mailboxContactId(2,1), selection,
    requestId:randomUUID(), fingerprint:preview.fingerprint, note:""});
  const result = await updatesForAuthor();
  expect((await reviewFilm()).returnedFilmSeconds).toBe(2);
  expect(result.tracks).toHaveLength(1);
  const [returned] = result.tracks;
  expect(returned.assets).toEqual([]);
  expect(returned.clips).toHaveLength(1);
  const [clip] = returned.clips;
  expect(clip).toMatchObject({kind:"video",canPreview:true,canAdopt:true,durationMs:2000});
  const playback = new URL(new URL(clip.url).pathname,base);
  expect((await fetch(playback,{headers:{range:"bytes=0-3"}})).status).toBe(206);
  expect(memoryState.storyTimelines.find(t=>t.storyId===storyId)?.version).toBe(1);
  const place = {op:"place",ref,threadId:returned.id,clipId:clip.id,revision:clip.revision,version:1};
  expect(await (await ws(owner,place)).json()).toMatchObject({status:"ok",version:2});
  expect(await (await ws(owner,place)).json()).toMatchObject({status:"conflict"});
  const firstTimeline = await getStoryTimeline(storyId, 1);
  const ownTakes = () => memoryState.videoTakes.filter(t => t.storyId === storyId && t.model === "collaboration");
  expect(ownTakes()).toHaveLength(1);
  const refreshed = await updatesForAuthor();
  const repeat = {...place,version:refreshed.version};
  expect(await (await ws(owner,repeat)).json()).toMatchObject({status:"ok",version:2,takeId:ownTakes()[0].id});
  expect(ownTakes()).toHaveLength(1);
  expect(await getStoryTimeline(storyId, 1)).toEqual(firstTimeline);

  // Exporting a newer film3At does NOT leak into the existing film1At-only collaboration thread
  const film3At = +at + 10_000;
  const film3Key = `export-${storyId}-${film3At}.mp4`;
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film3Key));
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  await rememberStoryFinishedFilm(1, storyId, {
    videoUrl: `/api/videos/${film3Key}`, durationSec: 2, createdAt: film3At,
    shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }],
  });
  const peerEntriesAfterFilm3 = memoryState.storyMailboxEntries
    .filter(e => e.recipientId === 2)
    .map(e => JSON.stringify(e.snapshot));
  expect(peerEntriesAfterFilm3.join("\n")).not.toContain(String(film3At));

  // chapters, chapters_and_films, and full view mode
  const chInvite = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", scopeKind: "chapters", chapterIds: [41], requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(chInvite).toMatchObject({ status: "ok", mode: "edit", scopeKind: "chapters", grantedChapterIds: [41], hasVideoAccess: false, hasRawMaterialAccess: false });
  const comboInvite = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", scopeKind: "chapters_and_films", chapterIds: [41], filmExportedAts: [film1At], requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(comboInvite).toMatchObject({ status: "ok", mode: "edit", scopeKind: "chapters_and_films", grantedChapterIds: [41], grantedFilmExportedAts: [film1At], hasVideoAccess: false, hasRawMaterialAccess: false });
  const viewInvite = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "view", scopeKind: "full", requestId: randomUUID(),
  })).json() as Record<string, any>;
  expect(viewInvite).toMatchObject({ status: "ok", mode: "view", scopeKind: "full", hasVideoAccess: false });
  expect("grantedChapterIds" in viewInvite).toBe(false);
  expect("grantedFilmExportedAts" in viewInvite).toBe(false);
  expect(viewInvite.url).toMatch(/^https:\/\/[^/]+\/collaborate\//);

  // 5. revokeWebInvite reports alreadyRevoked: false -> true, and unknown id returns invite_not_found
  const revokeRes = await (await ws(owner, { op: "revokeWebInvite", ref, inviteId: filmInvite.id })).json() as Record<string, any>;
  expect(revokeRes).toMatchObject({ status: "ok", id: filmInvite.id, alreadyRevoked: false });
  await expect(startReceivedFilm(2, joinedFilm.storyId, film1At)).rejects.toThrow();
  expect((await fetch(playback)).status).toBe(404);
  expect((await (await ws(owner,repeat)).json() as {status:string}).status).not.toBe("ok");
  expect((await updatesForAuthor()).tracks).toHaveLength(0);
  const revokeAgain = await (await ws(owner, { op: "revokeWebInvite", ref, inviteId: filmInvite.id })).json() as Record<string, any>;
  expect(revokeAgain).toMatchObject({ status: "ok", id: filmInvite.id, alreadyRevoked: true });
  const revokeMissing = await (await ws(owner, { op: "revokeWebInvite", ref, inviteId: randomUUID() })).json() as Record<string, any>;
  expect(revokeMissing).toMatchObject({ status: "invalid", error: "invite_not_found" });
  await expect(joinMailboxCollaboration(2, { id: filmInvite.id, proof: filmInvite.path.split("/").at(-1)! })).rejects.toThrow();
}, 30_000);

it("enforces monotonic grantVersion anti-replay and idempotent demoted_to_reader revocation", async () => {
  vi.stubEnv("CHAPTER_STORE_ENABLED", "true");
  const owner = "shiguang:" + "8".repeat(64);
  const peer = "shiguang:" + "9".repeat(64);
  const at = new Date();
  for (const [id, name, subject] of [
    [1, "小林", owner],
    [2, "小陈", peer],
  ] as const) {
    memoryState.users.push({ id, name } as User);
    memoryState.accountIdentities.push({ id, userId: id, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
  }
  const { id: storyId } = await createStory({ userId: 1, title: "版本水位故事", body: {} });
  memoryState.storyChapters.push(
    {
      id: 51, storyId, userId: 1, position: 0, title: "第一章", version: 1, layout: null,
      blocks: { body: "开放章节。", blockIds: ["b1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    },
    {
      id: 52, storyId, userId: 1, position: 1, title: "第二章", version: 1, layout: null,
      blocks: { body: "保留章节。", blockIds: ["b2"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
      createdAt: at, updatedAt: at,
    }
  );
  const { webStoryRef } = await import("../services/wechatStoryRef");
  const ref = webStoryRef(owner, 1, storyId);
  const peopleKey = randomUUID();
  vi.stubEnv("STORY_WEB_PEOPLE_SECRET", peopleKey);
  vi.stubEnv("STORY_WEB_PEOPLE_ENABLED", "true");
  vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS", "1,2");
  const people = (data: unknown) => post(data, randomUUID(), data, peopleKey);
  const invId = "f".repeat(64);

  // v1: full grant
  const v1 = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "full", grantVersion: 1,
  })).json() as Record<string, any>;
  expect(v1).toMatchObject({ status: "ok", state: "active", scopeKind: "full", grantVersion: 1 });

  // v2: downgrade to chapter 51
  const v2 = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 2,
  })).json() as Record<string, any>;
  expect(v2).toMatchObject({ status: "ok", scopeUpdated: true, scopeKind: "chapters", grantVersion: 2 });

  // stale v1 full sync rejected with 409 stale_grant_version
  const staleV1 = await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "full", allowScopeUpdate: true, grantVersion: 1,
  });
  expect(staleV1.status).toBe(409);
  expect((await staleV1.json() as any).error).toBe("stale_grant_version");

  // versionless sync after grantVersion watermark is active is rejected 409 stale_grant_version
  const versionlessAfterV2 = await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "full", allowScopeUpdate: true,
  });
  expect(versionlessAfterV2.status).toBe(409);
  expect((await versionlessAfterV2.json() as any).error).toBe("stale_grant_version");
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer })).json())
    .toMatchObject({ active: true, scopeKind: "chapters", grantedChapterIds: [51], hasVideoAccess: false, grantVersion: 2 });

  // same grantVersion v2 with different scope/chapters/invitationId is rejected 409 grant_version_conflict
  const altInvId = "a".repeat(64);
  for (const conflictPayload of [
    { invitationId: invId, scopeKind: "full" },
    { invitationId: invId, scopeKind: "chapters", chapterIds: [52] },
    { invitationId: altInvId, scopeKind: "chapters", chapterIds: [51] },
  ]) {
    const res = await people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationStatus: "approved", role: "author", allowScopeUpdate: true, grantVersion: 2,
      ...conflictPayload,
    });
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe("grant_version_conflict");
  }
  // identical retry of v2 returns 200 repeated: true without creating a new copy
  const peerCopiesAfterV2 = memoryState.stories.filter(st => st.userId === 2).length;
  const retryV2 = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 2,
  })).json() as Record<string, any>;
  expect(retryV2).toMatchObject({ status: "ok", repeated: true, scopeUpdated: false, grantVersion: 2 });
  expect(memoryState.stories.filter(st => st.userId === 2).length).toBe(peerCopiesAfterV2);

  // v3: demoted_to_reader revocation
  const rev3 = await (await people({
    action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, grantVersion: 3, reason: "demoted_to_reader",
  })).json() as Record<string, any>;
  expect(rev3).toMatchObject({
    status: "ok", alreadyRevoked: false, revokedThreads: 1,
    reason: "demoted_to_reader", grantVersion: 3, copyPreserved: true,
  });

  // versionless sync after revoke (both same and new invitationId) cannot restore access
  for (const candInv of [invId, altInvId]) {
    const res = await people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: candInv, invitationStatus: "approved", role: "author",
      scopeKind: "full", allowScopeUpdate: true,
    });
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe("stale_grant_version");
  }

  // retry v3 revoke is idempotent (alreadyRevoked: true)
  const retryRev3 = await (await people({
    action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, grantVersion: 3, reason: "demoted_to_reader",
  })).json() as Record<string, any>;
  expect(retryRev3).toMatchObject({
    status: "ok", alreadyRevoked: true, revokedThreads: 0, revokedHandoffs: 0,
    clearedPending: 0, reason: "demoted_to_reader", grantVersion: 3,
  });

  // stale v2 and same-version v3 sync after revoke are both rejected 409
  for (const staleVersion of [2, 3]) {
    const res = await people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, invitationStatus: "approved", role: "author",
      scopeKind: "full", allowScopeUpdate: true, grantVersion: staleVersion,
    });
    expect(res.status).toBe(409);
    expect((await res.json() as any).error).toBe("stale_grant_version");
  }

  // inspectCollaboration exposes grantVersion and grantState
  const inspectedRevoked = await (await people({
    action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer,
  })).json() as Record<string, any>;
  expect(inspectedRevoked).toMatchObject({ active: false, grantVersion: 3, grantState: "revoked" });

  // v4: re-grant succeeds and advances watermark
  const v4 = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 4,
  })).json() as Record<string, any>;
  expect(v4).toMatchObject({ status: "ok", state: "active", grantVersion: 4, scopeKind: "chapters" });

  // versionless revoke after v4 is rejected 409 stale_grant_version
  const versionlessRev = await people({
    action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, reason: "demoted_to_reader",
  });
  expect(versionlessRev.status).toBe(409);
  expect((await versionlessRev.json() as any).error).toBe("stale_grant_version");

  // stale v3 revoke is rejected 409
  const staleRev3 = await people({
    action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, grantVersion: 3, reason: "demoted_to_reader",
  });
  expect(staleRev3.status).toBe(409);
  expect((await staleRev3.json() as any).error).toBe("stale_grant_version");

  // inspectCollaboration (single and whole-story) exposes grantVersion: 4, grantState: "active"
  const inspectedActive = await (await people({
    action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer,
  })).json() as Record<string, any>;
  expect(inspectedActive).toMatchObject({ active: true, grantVersion: 4, grantState: "active" });
  const inspectedAll = await (await people({
    action: "inspectCollaboration", subject: owner, storyId: ref,
  })).json() as Record<string, any>;
  expect(inspectedAll.collaborators[0]).toMatchObject({ grantVersion: 4, grantState: "active" });

  // Concurrent sync(v5, full) vs revoke(v6, demoted_to_reader) always converges to v6 revoked
  await Promise.all([
    people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, invitationStatus: "approved", role: "author",
      scopeKind: "full", allowScopeUpdate: true, grantVersion: 5,
    }),
    people({
      action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, grantVersion: 6, reason: "demoted_to_reader",
    }),
  ]);
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer })).json())
    .toMatchObject({ active: false, grantVersion: 6, grantState: "revoked" });

  // Concurrent same-version conflicting syncs: exactly 1 succeeds and 1 fails 409 grant_version_conflict
  const [c7a, c7b] = await Promise.all([
    people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, invitationStatus: "approved", role: "author",
      scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 7,
    }),
    people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, invitationStatus: "approved", role: "author",
      scopeKind: "full", allowScopeUpdate: true, grantVersion: 7,
    }),
  ]);
  expect([c7a.status, c7b.status].sort()).toEqual([200, 409]);
  const c7Err = await (c7a.status === 409 ? c7a : c7b).json() as any;
  const c7Win = await (c7a.status === 200 ? c7a : c7b).json() as any;
  expect(c7Err.error).toBe("grant_version_conflict");
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer })).json())
    .toMatchObject({ active: true, grantVersion: 7, scopeKind: c7Win.scopeKind });

  // Concurrent timeout retry of identical sync(v8, chapters [51]): both 200, single new copy
  const peerCopiesBeforeV8 = memoryState.stories.filter(st => st.userId === 2).length;
  const [r8a, r8b] = await Promise.all([
    people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, invitationStatus: "approved", role: "author",
      scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 8,
    }),
    people({
      action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, invitationStatus: "approved", role: "author",
      scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 8,
    }),
  ]);
  expect([r8a.status, r8b.status]).toEqual([200, 200]);
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer })).json())
    .toMatchObject({ active: true, grantVersion: 8, scopeKind: "chapters" });
  expect(memoryState.stories.filter(st => st.userId === 2).length).toBeLessThanOrEqual(peerCopiesBeforeV8 + 1);

  // Concurrent timeout retry of identical revoke(v9, demoted_to_reader): both 200, one alreadyRevoked: false & one true
  const [rv9a, rv9b] = await Promise.all([
    people({
      action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, grantVersion: 9, reason: "demoted_to_reader",
    }),
    people({
      action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
      invitationId: invId, grantVersion: 9, reason: "demoted_to_reader",
    }),
  ]);
  expect([rv9a.status, rv9b.status]).toEqual([200, 200]);
  const [rv9aBody, rv9bBody] = await Promise.all([rv9a.json() as Promise<any>, rv9b.json() as Promise<any>]);
  expect([rv9aBody.alreadyRevoked, rv9bBody.alreadyRevoked].sort()).toEqual([false, true]);
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer })).json())
    .toMatchObject({ active: false, grantVersion: 9, grantState: "revoked" });

  // Revoking with a mismatched invitationId (e.g., relationId) still truly revokes the peer's thread
  const mismatchRev = await (await people({
    action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: "b".repeat(64), grantVersion: 10, reason: "revoked",
  })).json() as Record<string, any>;
  expect(mismatchRev).toMatchObject({ status: "ok", alreadyRevoked: true, revokedThreads: 0, grantVersion: 10 });
  const regrant11 = await (await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: invId, invitationStatus: "approved", role: "author",
    scopeKind: "chapters", chapterIds: [51], allowScopeUpdate: true, grantVersion: 11,
  })).json() as Record<string, any>;
  expect(regrant11).toMatchObject({ status: "ok", state: "active", grantVersion: 11 });
  const mismatchRev12 = await (await people({
    action: "revokeCollaboration", subject: owner, storyId: ref, peerSubject: peer,
    invitationId: "c".repeat(64), grantVersion: 12, reason: "revoked",
  })).json() as Record<string, any>;
  expect(mismatchRev12).toMatchObject({ status: "ok", alreadyRevoked: false, revokedThreads: 1, grantVersion: 12 });
  expect(await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref, peerSubject: peer })).json())
    .toMatchObject({ active: false, grantVersion: 12, grantState: "revoked" });

  // Pending web login whole-story inspect exposes the real peerSubject
  const latePendingPeer = "shiguang:" + "d".repeat(64);
  await people({
    action: "syncCollaboration", subject: owner, storyId: ref, peerSubject: latePendingPeer,
    invitationId: "e".repeat(64), invitationStatus: "approved", role: "author",
    scopeKind: "chapters", chapterIds: [51], grantVersion: 1,
  });
  const pendingList = await (await people({ action: "inspectCollaboration", subject: owner, storyId: ref })).json() as Record<string, any>;
  expect(pendingList.collaborators.find((c: any) => c.state === "pending_web_login")?.peerSubject).toBe(latePendingPeer);
}, 30_000);

it("blocks a revoked peer from reopening a shared web invitation without affecting another collaborator", async () => {
  const { storyMailboxRouter } = await import("../routers/storyMailbox");
  const { revokePeopleCollaboration } = await import("../services/wechatPeopleCollaboration");
  const { webStoryRef } = await import("../services/wechatStoryRef");
  const { getStoryById } = await import("../repositories/stories");
  const { mailboxContactId } = await import("../repositories/storyMailbox");
  const api = (id: number) =>
    storyMailboxRouter.createCaller({
      user: { id, name: id === 1 ? "林" : id === 2 ? "陈" : "周" },
      req: {},
      res: {},
    } as any);
  const at = new Date();
  const subject = (id: number) => `shiguang:${String(id).repeat(64)}`;
  for (const id of [1, 2, 3]) {
    memoryState.users.push({ id, name: id === 1 ? "林" : id === 2 ? "陈" : "周" } as User);
    memoryState.accountIdentities.push({
      id, userId: id, provider: "wechat", subject: subject(id), verifiedAt: at, createdAt: at, updatedAt: at,
    });
  }
  for (const peer of [2, 3]) {
    memoryState.storyMailboxContacts.push(
      { id: mailboxContactId(1, peer), ownerId: 1, peerId: peer, removedAt: null },
      { id: mailboxContactId(peer, 1), ownerId: peer, peerId: 1, removedAt: null },
    );
  }
  const alice = api(1), bob = api(2), carol = api(3);
  const { id: storyId } = await createStory({ userId: 1, title: "同码撤权核验", body: {} });
  memoryState.storyChapters.push({
    id: 102, storyId, userId: 1, position: 0, title: "第一章",
    blocks: {
      body: "只有获准好友可见", blockIds: ["b1"], containsAiText: false,
      settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
    },
    layout: null, version: 1, createdAt: at, updatedAt: at,
  });
  const exportedAt = +at;
  const exportKey = `export-${storyId}-${exportedAt}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  await writeFile(path.join(localVideoDir(), exportKey), Buffer.from("0123456789abcdef"));
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  await rememberStoryFinishedFilm(1, storyId, {
    videoUrl: `/api/videos/${exportKey}`, durationSec: 2, createdAt: exportedAt,
    shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }],
  });
  const preview = await alice.preview({ storyId });
  const issued = await alice.prepareFriendInvite({
    storyId, mode: "edit", requestId: randomUUID(), fingerprint: preview.fingerprint,
  });
  const invite = { id: issued.id, proof: issued.path.split("/").at(-1)! };
  const bobJoin = await bob.joinCollaboration(invite);
  const bobInviteView = await bob.collaborationInvite(invite);
  expect(bobInviteView).toMatchObject({ copyStoryId: bobJoin.storyId });
  const bobMediaUrl = ("document" in bobInviteView ? bobInviteView.document?.media.find(m => m.finished)?.url : undefined);
  expect(bobMediaUrl).toContain("&u=2&");
  const bobMediaLive = new URL(new URL(bobMediaUrl!).pathname + new URL(bobMediaUrl!).search, base);
  expect((await fetch(bobMediaLive, { headers: { range: "bytes=0-3" } })).status).toBe(206);

  const revoked = await revokePeopleCollaboration(subject(1), {
    storyId: webStoryRef(subject(1), 1, storyId),
    peerSubject: subject(2),
    reason: "revoked",
  });
  expect(revoked).toMatchObject({ status: "ok", alreadyRevoked: false, revokedThreads: 1 });

  // Still inside the 20-minute signature window, Bob's viewer-bound media URL is immediately rejected.
  expect((await fetch(bobMediaLive, { headers: { range: "bytes=0-3" } })).status).toBe(404);
  await expect(bob.collaborationInvite(invite)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(bob.joinCollaboration(invite)).rejects.toMatchObject({ code: "NOT_FOUND" });

  // Returning edits from the revoked copy back to the author is refused with zero new writes.
  const entriesBeforeSend = memoryState.storyMailboxEntries.length;
  const threadsBeforeSend = memoryState.storyMailboxThreads.length;
  const bobSendPreview = await bob.preview({ storyId: bobJoin.storyId });
  await expect(bob.send({
    contactId: mailboxContactId(2, 1),
    storyId: bobJoin.storyId,
    requestId: randomUUID(),
    fingerprint: bobSendPreview.fingerprint,
    note: "",
  })).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(memoryState.storyMailboxEntries).toHaveLength(entriesBeforeSend);
  expect(memoryState.storyMailboxThreads).toHaveLength(threadsBeforeSend);

  const carolView = await carol.collaborationInvite(invite);
  expect(carolView).toMatchObject({
    canEdit: true,
    copyStoryId: null,
    document: { chapters: [{ title: "第一章", text: "只有获准好友可见" }] },
  });
  const carolMediaUrl = ("document" in carolView ? carolView.document?.media.find(m => m.finished)?.url : undefined);
  expect(carolMediaUrl).toContain("&u=3&");
  const carolMediaLive = new URL(new URL(carolMediaUrl!).pathname + new URL(carolMediaUrl!).search, base);
  expect((await fetch(carolMediaLive, { headers: { range: "bytes=0-3" } })).status).toBe(206);
  const carolJoin = await carol.joinCollaboration(invite);
  expect(carolJoin.storyId).toBeGreaterThan(0);
  // Carol (not revoked) can still explicitly send back from her copy.
  const carolSendPreview = await carol.preview({ storyId: carolJoin.storyId });
  await expect(carol.send({
    contactId: mailboxContactId(3, 1),
    storyId: carolJoin.storyId,
    requestId: randomUUID(),
    fingerprint: carolSendPreview.fingerprint,
    note: "",
  })).resolves.toMatchObject({ repeated: false });
  expect(await getStoryById(storyId, 1)).not.toBeNull();
});

it("surfaces full-story (selection:null) returned films across bookFilm, updates, and shelf while rejecting excluded or revoked returns", async () => {
  vi.stubEnv("CHAPTER_STORE_ENABLED", "true");
  vi.stubEnv("WECHAT_MAILBOX_ALLOWED_USER_IDS", "1,2");
  const owner = "shiguang:" + "c".repeat(64);
  const peer = "shiguang:" + "d".repeat(64);
  const at = new Date();
  for (const [id, name, subject] of [
    [1, "岱", owner],
    [2, "Jane", peer],
  ] as const) {
    memoryState.users.push({ id, name } as User);
    memoryState.accountIdentities.push({
      id, userId: id, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at,
    });
  }
  const { id: storyId } = await createStory({ userId: 1, title: "满城", body: {} });
  const nativeId = "story-native-mancheng-1";
  memoryState.storyChapters.push({
    id: 201, storyId, userId: 1, position: 0, title: "第一章",
    blocks: {
      body: "原文内容", blockIds: ["b1"], containsAiText: false,
      settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
      wechatImport: {
        storyId: nativeId,
        revisionId: "rev-1",
        version: 1,
        importedAt: at.toISOString(),
        modules: [],
        warnings: [],
      },
    },
    layout: null, version: 1, createdAt: at, updatedAt: at,
  });
  const filmAt = +at;
  const takeKey = `export-${storyId}-${filmAt}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=black:size=96x96:duration=2", "-an", path.join(localVideoDir(), takeKey)]);
  const { rememberStoryFinishedFilm } = await import("../repositories/storyFinishedFilm");
  await rememberStoryFinishedFilm(1, storyId, {
    videoUrl: `/api/videos/${takeKey}`, durationSec: 2, createdAt: filmAt,
    shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }],
  });
  const { webStoryRef } = await import("../services/wechatStoryRef");
  const ref = webStoryRef(owner, 1, storyId);
  const ws = (subject: string, command: Record<string, unknown>) =>
    post({ action: "workspace", subject, command }, randomUUID());
  const filmReqId = randomUUID();
  const inviteRes = await (await ws(owner, {
    op: "createWebInvite", ref, mode: "edit", scopeKind: "films", filmExportedAts: [filmAt], requestId: filmReqId,
  })).json() as Record<string, any>;
  expect(inviteRes.status).toBe("ok");
  const joined = await joinMailboxCollaboration(2, { id: inviteRes.id, proof: inviteRes.path.split("/").at(-1)! });

  // Prepare an edited export on Jane's copy
  const returnAt = Date.now();
  const returnKey = `export-${joined.storyId}-${returnAt}.mp4`;
  await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), returnKey));
  const returnVideoUrl = "/api/videos/" + returnKey;
  const copyStory = memoryState.stories.find(st => st.id === joined.storyId)!;
  copyStory.body = {
    ...(copyStory.body as object),
    latestTimelineExport: {
      videoUrl: returnVideoUrl, createdAt: returnAt, durationSec: 2.04,
      shotRanges: [{ shotNo: 1, shotId: "cut", startMs: 0, endMs: 2040 }],
    },
  };

  // Explicit send with selection excluding the export must be rejected
  const { previewMailboxStory, sendMailboxStory } = await import("../repositories/storyMailboxActions");
  const { mailboxContactId } = await import("../repositories/storyMailbox");
  memoryState.storyChapters.push({
    id: 202, storyId: joined.storyId, userId: 2, position: 0, title: "随记",
    blocks: {
      body: "不含成片的文字", blockIds: ["b2"], containsAiText: false,
      settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [],
    },
    layout: null, version: 1, createdAt: at, updatedAt: at,
  });
  const excludedSel = { version: 1 as const, keys: ["paragraph:202:b2"] };
  const previewExcluded = await previewMailboxStory(2, joined.storyId, excludedSel);
  await sendMailboxStory(2, {
    storyId: joined.storyId, contactId: mailboxContactId(2, 1), selection: excludedSel,
    requestId: randomUUID(), fingerprint: previewExcluded.fingerprint, note: "不包含成片",
  });
  const bookExcluded = await (await post({ action: "bookFilm", subject: owner, storyId: nativeId }, randomUUID())).json() as Record<string, any>;
  expect(bookExcluded.peerFilms).toBeUndefined();

  // Default full-story send (selection: undefined/null) MUST be accepted
  const previewFull = await previewMailboxStory(2, joined.storyId);
  await sendMailboxStory(2, {
    storyId: joined.storyId, contactId: mailboxContactId(2, 1),
    requestId: randomUUID(), fingerprint: previewFull.fingerprint, note: "满城短版验收回传",
  });

  // bookFilm surfaces peerFilms for BOTH native-linked and story-web-* refs
  for (const sid of [nativeId, ref]) {
    const res = await (await post({ action: "bookFilm", subject: owner, storyId: sid }, randomUUID())).json() as Record<string, any>;
    expect(res.peerFilms).toHaveLength(1);
    expect(res.peerFilms[0]).toMatchObject({
      authorName: "Jane",
      durationSec: 2,
      note: "满城短版验收回传",
    });
    const mediaPath = new URL(res.peerFilms[0].url).pathname;
    expect((await fetch(new URL(mediaPath, base), { headers: { range: "bytes=0-3" } })).status).toBe(206);
  }

  // updates summarizes filmOnly letter without falsely claiming chapter text changed
  const upd = await (await ws(owner, { op: "updates", ref })).json() as Record<string, any>;
  expect(upd.tracks).toHaveLength(1);
  expect(upd.letters[0]).toMatchObject({ summary: "回传了成片 · 2.0 秒" });
  expect(upd.letters[0].contentTypes).not.toContain("text");

  // shelf attaches nativeStoryId and peerUpdates
  const shelf = await (await ws(owner, { op: "shelf" })).json() as Record<string, any>;
  const bookRow = shelf.books.find((b: any) => b.ref === ref);
  expect(bookRow).toMatchObject({
    nativeStoryId: nativeId,
    peerUpdates: [expect.objectContaining({ authorName: "Jane", summary: "回传了成片 · 2.0 秒", filmSec: 2 })],
  });

  // Revoke removes peerFilms and shelf.peerUpdates immediately
  const revokeRes = await (await ws(owner, { op: "revokeWebInvite", ref, inviteId: inviteRes.id })).json() as Record<string, any>;
  expect(revokeRes).toMatchObject({ status: "ok", alreadyRevoked: false });
  const afterRevoke = await (await post({ action: "bookFilm", subject: owner, storyId: nativeId }, randomUUID())).json() as Record<string, any>;
  expect(afterRevoke.peerFilms).toBeUndefined();
  const shelfAfterRevoke = await (await ws(owner, { op: "shelf" })).json() as Record<string, any>;
  const bookAfterRevoke = shelfAfterRevoke.books.find((b: any) => b.ref === ref);
  expect(bookAfterRevoke.peerUpdates).toBeUndefined();
}, 30_000);

it("workspace.delete removes only the owner's web story and rejects forged or native refs", async () => {
  const owner = "shiguang:" + "c".repeat(64);
  const stranger = "shiguang:" + "d".repeat(64);
  const ws = (subject: string, command: Record<string, unknown>) =>
    post({ action: "workspace", subject, command }, randomUUID());

  memoryState.users.push(
    { id: 81, name: "Owner81" } as User,
    { id: 82, name: "Stranger82" } as User
  );
  memoryState.accountIdentities.push(
    { id: 81, userId: 81, provider: "wechat", subject: owner, verifiedAt: new Date(), createdAt: new Date(), updatedAt: new Date() },
    { id: 82, userId: 82, provider: "wechat", subject: stranger, verifiedAt: new Date(), createdAt: new Date(), updatedAt: new Date() }
  );
  const created = await createStory({ userId: 81, title: "可删除网页作品", body: { _revision: 1 } });
  const ref = (await (await ws(owner, { op: "shelf" })).json() as { books: Array<{ ref: string; title: string }> }).books
    .find(book => book.title === "可删除网页作品")!.ref;

  // Reject native/invalid ref
  const badRef = await ws(owner, { op: "delete", ref: "story-native-123" });
  expect(badRef.status).toBe(409);

  // Reject stranger deleting owner's ref
  const cross = await ws(stranger, { op: "delete", ref });
  expect([404, 409]).toContain(cross.status);
  expect(await getStoryById(created.id, 81)).toBeTruthy();

  // Owner deletes successfully; subsequent shelf omits it
  const okRes = await ws(owner, { op: "delete", ref });
  expect(okRes.status).toBe(200);
  expect(await okRes.json()).toMatchObject({ status: "ok" });
  expect(await getStoryById(created.id, 81)).toBeNull();
  const afterShelf = await (await ws(owner, { op: "shelf" })).json() as { books: Array<{ ref: string }> };
  expect(afterShelf.books.some(book => book.ref === ref)).toBe(false);

  // Deleting again fails closed
  const repeat = await ws(owner, { op: "delete", ref });
  expect([404, 409]).toContain(repeat.status);
});
