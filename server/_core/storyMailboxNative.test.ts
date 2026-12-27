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
import { createStory } from "../repositories/stories";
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
