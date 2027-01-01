import express from "express";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  memoryState,
  resetMemoryStateForTesting,
} from "../repositories/runtime";
import { ENV } from "../_core/env";
import { bridgeSignature } from "../_core/shiguangBridgeSignature";
import { storyMailboxNativeRoutes } from "../_core/storyMailboxNative";
import { createStory } from "../repositories/stories";
import { previewMailboxStory } from "../repositories/storyMailboxActions";
import { prepareWechatFriendInvite } from "../repositories/storyMailboxHandoff";
import { joinMailboxCollaboration } from "../repositories/storyMailboxImport";
import { getStoryTimeline, updateStoryTimeline } from "../repositories/timelines";
import { resumeShelfCopies } from "../services/storyMailboxLinkedCopy";
import { localVideoDir } from "../services/videoMedia";
import { webStoryRef } from "../services/wechatStoryRef";
import { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } from "../../shared/storyMaterial";
import type { User, VideoTake } from "../../drizzle/schema";

vi.mock("../services/accountIdentity", () => ({
  accountDatabaseReady: async () => true,
  allowShiguangDesktopTransferAttempt: async () => true,
  allowShiguangBridgeAttempt: async () => true,
  findWechatWalletOwner: async (subject: string, verifiedOnly = false) =>
    memoryState.accountIdentities.find(
      row => row.subject === subject && (!verifiedOnly || row.verifiedAt)
    )?.userId ?? null,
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

const ROOT = process.env.SHIGUANG_TEST_ROOT;
const describeCross = ROOT ? describe : describe.skip;

const APP_ID = "wx86ae3e9d507ce52d";
const BRIDGE_SECRET = "cross-repo-bridge-secret-at-least-32-chars";
const PEOPLE_SECRET = "cross-repo-people-secret-at-least-32-chars";

describeCross("cross-repo real-module contract (A-mini ↔ B-web)", () => {
  let server: Server;
  let base: string;
  let dir: string;
  let req: NodeRequire;
  let mailboxMod: {
    runMailbox: (
      event: Record<string, unknown>,
      context: { APPID: string; OPENID: string },
      deps: {
        post: (route: string, body: unknown, check: (ct: string, data: unknown) => string | null) => Promise<any>;
        moderate: () => Promise<boolean>;
        origin: string;
      }
    ) => Promise<any>;
  };
  let serviceMod: { createStoryService: (repo: any, opts: Record<string, unknown>) => (ctx: any, event: any) => Promise<any> };
  let webBookClientMod: { webBookClient: (env: Record<string, string>, transport: any, retryDelayMs?: number) => Record<string, any> };
  let peopleMod: { relationIdFor: (storyId: string, peerSubject: string) => string; subjectFor: (appId: string, openid: string) => string };
  let fixtureMod: { fixture: () => { repo: any; tables: Map<string, any>; account: (openid: string, familyId?: string) => { accountId: string; familyId: string } } };

  beforeEach(async () => {
    resetMemoryStateForTesting();
    nonces.clear();
    dir = await mkdtemp(path.join(tmpdir(), "dt-cross-repo-"));
    vi.stubEnv("LOCAL_IMAGE_DIR", path.join(dir, "images"));
    vi.stubEnv("LOCAL_AUDIO_DIR", path.join(dir, "audio"));
    vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
    vi.stubEnv("WECHAT_MAILBOX_PUBLIC_ORIGIN", "https://www.drinkingtime.top");
    vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
    vi.stubEnv("SHIGUANG_BRIDGE_SECRET", BRIDGE_SECRET);
    vi.stubEnv("STORY_WEB_PEOPLE_SECRET", PEOPLE_SECRET);
    vi.stubEnv("STORY_WEB_PEOPLE_ENABLED", "true");
    vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS", "1,2,3,4");
    vi.stubEnv("JWT_SECRET", randomUUID() + randomUUID());
    (ENV as { cookieSecret: string }).cookieSecret = randomUUID() + randomUUID();
    const app = express();
    app.use("/api/shiguang", storyMailboxNativeRoutes());
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    base = `http://127.0.0.1:${addr.port}/api/shiguang`;

    req = createRequire(path.join(ROOT!, "package.json"));
    mailboxMod = req("./cloudfunctions/drinkingTimeBridge/mailbox.js");
    serviceMod = req("./cloudfunctions/storyBooks/service.js");
    webBookClientMod = req("./cloudfunctions/storyBooks/webBookClient.js");
    peopleMod = req("./cloudfunctions/storyBooks/peopleCollaboration.js");
    fixtureMod = req("./tests/helpers/story-access-fixture.js");
  });

  afterEach(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(localVideoDir(), { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  async function signedPost(route: string, body: unknown, secret: string) {
    const raw = JSON.stringify(body);
    const ts = String(Date.now());
    const nonce = randomUUID();
    const sig = bridgeSignature(secret, route, ts, nonce, body);
    const res = await fetch(base + route, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shiguang-timestamp": ts,
        "x-shiguang-nonce": nonce,
        "x-shiguang-signature": sig,
      },
      body: raw,
    });
    const ct = res.headers.get("content-type") || "";
    const json = await res.json() as Record<string, any>;
    return { status: res.status, ct, json };
  }

  function makeBridgePost(secret = BRIDGE_SECRET) {
    return async (route: string, body: unknown, validator: (ct: string, data: unknown) => string | null) => {
      const { ct, json } = await signedPost(route, body, secret);
      const err = validator(ct, json);
      if (err) throw new Error(err);
      return json;
    };
  }

  function makePeopleClient() {
    const transport = async (_base: string, route: string, body: unknown, secret: string, checkCt: (ct: string) => string) => {
      const { status, ct, json } = await signedPost(route, body, secret);
      const ctErr = checkCt(ct);
      if (ctErr) throw new Error(ctErr);
      if (status >= 400) throw new Error(String(json?.error || "unavailable"));
      return json;
    };
    return webBookClientMod.webBookClient(
      {
        STORY_WEB_PEOPLE_ENABLED: "true",
        DRINKING_TIME_BRIDGE_BASE_URL: "https://www.drinkingtime.top",
        STORY_WEB_PEOPLE_SECRET: PEOPLE_SECRET,
      },
      transport,
      0
    );
  }

  async function seedStoryWithChaptersAndFilms(ownerSubject: string, includeChapters = true) {
    const at = new Date();
    const { id: storyId } = await createStory({
      userId: 1,
      title: includeChapters ? "渡口·双模态" : "满城·发布稿",
      body: includeChapters
        ? { shots: [{ stableShotId: "s1", shotNo: 1 }] }
        : {
            shots: [{ stableShotId: "s1", shotNo: 1 }],
            publishing: {
              activePlatform: "wechat_moments",
              drafts: { wechat_moments: { content: { title: "满城", body: "无独立章节行的发布稿正文。" } } },
            },
          },
    });
    if (includeChapters) {
      memoryState.storyChapters.push(
        {
          id: 101, storyId, userId: 1, position: 0, title: "第一章", version: 1, layout: null,
          blocks: { body: "第一章可见正文。", blockIds: ["b1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
          createdAt: at, updatedAt: at,
        },
        {
          id: 102, storyId, userId: 1, position: 1, title: "第二章", version: 1, layout: null,
          blocks: { body: "第二章私密正文。", blockIds: ["b2"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] },
          createdAt: at, updatedAt: at,
        }
      );
    }
    const takeId = 800 + storyId, takeKey = `take-${takeId}.mp4`;
    const film1At = +at - 20_000, film2At = +at - 5_000;
    const film1Key = `export-${storyId}-${film1At}.mp4`;
    const film2Key = `export-${storyId}-${film2At}.mp4`;
    await mkdir(localVideoDir(), { recursive: true });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=30:d=2", "-an", "-c:v", "libx264", path.join(localVideoDir(), takeKey)]);
    await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film1Key));
    await copyFile(path.join(localVideoDir(), takeKey), path.join(localVideoDir(), film2Key));
    memoryState.videoTakes.push({
      id: takeId, storyId, userId: 1, stableShotId: "s1", status: "available", model: "test", provider: "local",
      videoUrl: `/api/videos/${takeKey}`, videoKey: takeKey, durationSec: 2, createdAt: at, updatedAt: at,
    } as VideoTake);
    memoryState.videoTimelineSelections.push({
      id: storyId, storyId, userId: 1, stableShotId: "s1", takeId, rangeId: null, selectionType: "full_take", createdAt: at, updatedAt: at,
    });
    const s1Item = { stableShotId: "s1", included: true, position: 0, timelineStartFrame: 0, durationFrames: timelineMsToFrames(2000), plannedDurationMs: 2000, transform: DEFAULT_TIMELINE_TRANSFORM };
    memoryState.storyTimelines.push({ id: storyId, storyId, userId: 1, version: 1, items: [s1Item], createdAt: at, updatedAt: at });
    const storyRow = memoryState.stories.find(st => st.id === storyId)!;
    storyRow.body = {
      ...(storyRow.body as Record<string, unknown>),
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
    return { storyId, ref: webStoryRef(ownerSubject, 1, storyId), film1At, film2At, s1Item };
  }

  it("connects real A-mini storyBooks service to B-web for WeChat author invites and pending_web_login lifecycle", async () => {
    const ownerOpenid = "owner_openid_1", bobOpenid = "bob_openid_2", charlieOpenid = "charlie_openid_3";
    const ownerSub = peopleMod.subjectFor(APP_ID, ownerOpenid);
    const bobSub = peopleMod.subjectFor(APP_ID, bobOpenid);
    const charlieSub = peopleMod.subjectFor(APP_ID, charlieOpenid);
    const at = new Date();
    memoryState.users.push({ id: 1, name: "主人" } as User, { id: 2, name: "小陈" } as User);
    memoryState.accountIdentities.push(
      { id: 1, userId: 1, provider: "wechat", subject: ownerSub, verifiedAt: at, createdAt: at, updatedAt: at },
      { id: 2, userId: 2, provider: "wechat", subject: bobSub, verifiedAt: at, createdAt: at, updatedAt: at }
    );
    const { ref } = await seedStoryWithChaptersAndFilms(ownerSub, true);

    const { repo, account } = fixtureMod.fixture();
    account(ownerOpenid);
    account(bobOpenid);
    account(charlieOpenid);
    const client = makePeopleClient();
    const owner = { APPID: APP_ID, OPENID: ownerOpenid };
    const bob = { APPID: APP_ID, OPENID: bobOpenid };
    const charlie = { APPID: APP_ID, OPENID: charlieOpenid };
    const service = serviceMod.createStoryService(repo, {
      accessEnabled: true, rulesReady: true, invitationsEnabled: true, copyReceiveEnabled: true,
      bootstrapAppId: APP_ID,
      sharedReadFamilyIds: [`family_${ownerOpenid}`, `family_${bobOpenid}`, `family_${charlieOpenid}`],
      ...client,
    });
    // Ensure owner, bob, charlie principals exist in A-mini fixture.
    await service(owner, { action: "capabilities" });
    await service(bob, { action: "capabilities" });
    await service(charlie, { action: "capabilities" });

    // 1. WeChat invite with copy:true -> Bob accepts/owner approves -> B-web creates author copy of chapter 101 only.
    const bobInv = await service(owner, {
      action: "inviteCreate", familyId: `family_${ownerOpenid}`, storyId: ref,
      chapterIds: ["chapter-web-101"],
      permissions: { read: true, forward: false, edit: false, copy: true },
      inviteeName: "小陈", relation: "朋友",
    });
    const bobApply = await service(bob, { action: "inviteAccept", token: bobInv.token });
    await service(owner, {
      action: "inviteDecide", familyId: `family_${ownerOpenid}`, storyId: ref,
      invitationId: bobInv.invitationId, applicantId: bobApply.applicantId,
      verificationCode: bobApply.verificationCode, decision: "approve",
    });
    const managedAfterBob = await service(owner, {
      action: "inviteManage", familyId: `family_${ownerOpenid}`, storyId: ref, includePeople: true,
    });
    expect(managedAfterBob.invitations.find((i: any) => i.invitationId === bobInv.invitationId)?.webState).toBe("active");
    expect(managedAfterBob.webCollaborators ?? []).toHaveLength(0);
    const bobCopies = memoryState.stories.filter(s => s.userId === 2);
    expect(bobCopies).toHaveLength(1);
    expect(memoryState.storyChapters.filter(c => c.storyId === bobCopies[0].id).map(c => c.title)).toEqual(["第一章"]);
    expect(memoryState.videoTakes.filter(t => t.storyId === bobCopies[0].id)).toHaveLength(0);

    // 2. Pending web login identity match: Charlie is not yet logged in on web.
    const charlieInv = await service(owner, {
      action: "inviteCreate", familyId: `family_${ownerOpenid}`, storyId: ref,
      chapterIds: ["chapter-web-101", "chapter-web-102"],
      permissions: { read: true, forward: false, edit: false, copy: true },
      inviteeName: "未登录朋友", relation: "朋友",
    });
    const charlieApply = await service(charlie, { action: "inviteAccept", token: charlieInv.token });
    await service(owner, {
      action: "inviteDecide", familyId: `family_${ownerOpenid}`, storyId: ref,
      invitationId: charlieInv.invitationId, applicantId: charlieApply.applicantId,
      verificationCode: charlieApply.verificationCode, decision: "approve",
    });
    // Pending collaborator is matched via non-null peerSubject and NOT duplicated into webCollaborators.
    const inspectPending = await client.inspectCollaboration(owner, ref);
    const pendingRow = inspectPending.collaborators.find((c: any) => c.state === "pending_web_login");
    expect(pendingRow.peerSubject).toBe(charlieSub);
    const managedPending = await service(owner, {
      action: "inviteManage", familyId: `family_${ownerOpenid}`, storyId: ref, includePeople: true,
    });
    expect(managedPending.invitations.find((i: any) => i.invitationId === charlieInv.invitationId)?.webState).toBe("pending_web_login");
    expect(managedPending.webCollaborators ?? []).toHaveLength(0);

    // Narrow Charlie's pending grant before login via inviteSetAccess (carries grantVersion).
    await service(owner, {
      action: "inviteSetAccess", familyId: `family_${ownerOpenid}`, storyId: ref,
      invitationId: charlieInv.invitationId,
      chapterIds: ["chapter-web-101"],
      permissions: { read: true, edit: false, copy: true },
    });
    // Now Charlie logs in on web and resumes pending copies: gets only narrowed chapter 101 and keeps identical peerSubject/relationId.
    const relBefore = peopleMod.relationIdFor(ref, pendingRow.peerSubject);
    memoryState.users.push({ id: 3, name: "未登录朋友" } as User);
    memoryState.accountIdentities.push({ id: 3, userId: 3, provider: "wechat", subject: charlieSub, verifiedAt: at, createdAt: at, updatedAt: at });
    await resumeShelfCopies(charlieSub);
    const inspectAfterLogin = await client.inspectCollaboration(owner, ref);
    const charlieActive = inspectAfterLogin.collaborators.find((c: any) => c.peerSubject === charlieSub);
    expect(charlieActive).toMatchObject({ state: "active", scopeKind: "chapters", grantedChapterIds: [101] });
    expect(peopleMod.relationIdFor(ref, charlieActive.peerSubject)).toBe(relBefore);
    const charlieCopies = memoryState.stories.filter(s => s.userId === 3);
    expect(charlieCopies).toHaveLength(1);
    expect(memoryState.storyChapters.filter(c => c.storyId === charlieCopies[0].id).map(c => c.title)).toEqual(["第一章"]);

    // Demote Charlie to reader via inviteSetAccess -> revokes on web, versionless old sync rejected.
    await service(owner, {
      action: "inviteSetAccess", familyId: `family_${ownerOpenid}`, storyId: ref,
      invitationId: charlieInv.invitationId,
      chapterIds: ["chapter-web-101"],
      permissions: { read: true, edit: false, copy: false },
    });
    const afterDemote = await client.inspectCollaboration(owner, ref, charlieSub);
    expect(afterDemote).toMatchObject({ active: false, grantState: "revoked" });
    await expect(client.syncCollaboration(owner, {
      storyId: ref, peerSubject: charlieSub, invitationId: charlieInv.invitationId,
      invitationStatus: "approved", role: "author", scopeKind: "full", allowScopeUpdate: true,
    })).rejects.toMatchObject({ code: "stale_grant_version" });
  }, 30_000);

  it("validates web invites (chapters [0] & numbered, films, full edit, view-only, fail-closed, revoke) through real A-mini mailbox.js", async () => {
    const ownerOpenid = "owner_ws_1";
    const ownerSub = peopleMod.subjectFor(APP_ID, ownerOpenid);
    const peerSub = peopleMod.subjectFor(APP_ID, "peer_ws_2");
    const at = new Date();
    memoryState.users.push({ id: 1, name: "主人" } as User, { id: 2, name: "好友" } as User);
    memoryState.accountIdentities.push(
      { id: 1, userId: 1, provider: "wechat", subject: ownerSub, verifiedAt: at, createdAt: at, updatedAt: at },
      { id: 2, userId: 2, provider: "wechat", subject: peerSub, verifiedAt: at, createdAt: at, updatedAt: at }
    );
    const { storyId, ref, film1At, s1Item } = await seedStoryWithChaptersAndFilms(ownerSub, true);
    const { ref: draftRef } = await seedStoryWithChaptersAndFilms(ownerSub, false);
    const deps = { post: makeBridgePost(BRIDGE_SECRET), moderate: async () => true, origin: "https://www.drinkingtime.top" };
    const ctx = { APPID: APP_ID, OPENID: ownerOpenid };

    // 1. Draft story chapterIds: [0] passes real mailbox.js validation & returns real link.
    const draftInvite = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "createWebInvite", ref: draftRef, mode: "edit", scopeKind: "chapters", chapterIds: [0], requestId: randomUUID() } },
      ctx, deps
    );
    expect(draftInvite).toMatchObject({ status: "ok", mode: "edit", scopeKind: "chapters", grantedChapterIds: [0], hasVideoAccess: false });

    // 2. Film-only edit invite passes mailbox.js & isolates chapters/takes/timeline.
    const filmInvite = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "createWebInvite", ref, mode: "edit", scopeKind: "films", filmExportedAts: [film1At], requestId: randomUUID() } },
      ctx, deps
    );
    expect(filmInvite).toMatchObject({ status: "ok", mode: "edit", scopeKind: "films", grantedFilmExportedAts: [film1At], hasVideoAccess: false, hasRawMaterialAccess: false });

    // 3. Full edit invite passes mailbox.js & review.timeline passes real mailbox.js reviewTimeline.
    const fullInvite = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "createWebInvite", ref, mode: "edit", scopeKind: "full", requestId: randomUUID() } },
      ctx, deps
    );
    expect(fullInvite).toMatchObject({ status: "ok", mode: "edit", scopeKind: "full", hasVideoAccess: true, hasRawMaterialAccess: true });
    expect("grantedChapterIds" in fullInvite).toBe(false);
    const joined = await joinMailboxCollaboration(2, { id: fullInvite.id, proof: fullInvite.path.split("/").at(-1)! });
    const tl = await getStoryTimeline(joined.storyId, 2);
    await updateStoryTimeline({
      storyId: joined.storyId, userId: 2, expectedVersion: tl!.version,
      items: [{ ...s1Item, durationFrames: timelineMsToFrames(1200), plannedDurationMs: 1200 }],
    });
    const updates = await mailboxMod.runMailbox({ action: "mailboxWorkspace", command: { op: "updates", ref } }, ctx, deps);
    expect(updates.tracks.length).toBeGreaterThanOrEqual(1);
    const letter = updates.letters.find((l: any) => l.threadId === updates.tracks[0].id);
    const reviewed = await mailboxMod.runMailbox({ action: "mailboxWorkspace", command: { op: "review", ref, entryId: letter.entryId } }, ctx, deps);
    expect(reviewed.timeline.friend.length).toBeGreaterThanOrEqual(1);

    // 4. View-only invites cannot join collaboration and report hasVideoAccess: false.
    const viewFull = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "createWebInvite", ref, mode: "view", scopeKind: "full", requestId: randomUUID() } },
      ctx, deps
    );
    expect(viewFull).toMatchObject({ status: "ok", mode: "view", scopeKind: "full", hasVideoAccess: false });
    await expect(joinMailboxCollaboration(2, { id: viewFull.id, proof: viewFull.path.split("/").at(-1)! })).rejects.toThrow();

    // 5. Revoke returns alreadyRevoked: false -> true, and unknown id returns invite_not_found.
    const rev1 = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "revokeWebInvite", ref, inviteId: filmInvite.id } },
      ctx, deps
    );
    expect(rev1).toMatchObject({ status: "ok", id: filmInvite.id, alreadyRevoked: false });
    const rev2 = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "revokeWebInvite", ref, inviteId: filmInvite.id } },
      ctx, deps
    );
    expect(rev2).toMatchObject({ status: "ok", id: filmInvite.id, alreadyRevoked: true });
    const revUnknown = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "revokeWebInvite", ref, inviteId: randomUUID() } },
      ctx, deps
    );
    expect(revUnknown).toMatchObject({ status: "invalid", error: "invite_not_found" });
    await expect(joinMailboxCollaboration(2, { id: filmInvite.id, proof: filmInvite.path.split("/").at(-1)! })).rejects.toThrow();

    // 6. requireApproval: true is strictly rejected without creating a handoff.
    const beforeCount = memoryState.storyMailboxHandoffs.length;
    const rejectedApproval = await mailboxMod.runMailbox(
      { action: "mailboxWorkspace", command: { op: "createWebInvite", ref, mode: "edit", scopeKind: "full", requireApproval: true, requestId: randomUUID() } },
      ctx, deps
    );
    expect(rejectedApproval).toMatchObject({ status: "invalid", error: "approval_required_unsupported" });
    expect(memoryState.storyMailboxHandoffs.length).toBe(beforeCount);
    expect(storyId).toBeGreaterThan(0);
  }, 30_000);

  it("manages and truly revokes existing web collaborators via A-mini relationId even when relationId !== original invitationId", async () => {
    const ownerOpenid = "owner_rel_1", bobOpenid = "bob_rel_2", carolOpenid = "carol_rel_3", daveOpenid = "dave_rel_4";
    const ownerSub = peopleMod.subjectFor(APP_ID, ownerOpenid);
    const bobSub = peopleMod.subjectFor(APP_ID, bobOpenid);
    const carolSub = peopleMod.subjectFor(APP_ID, carolOpenid);
    const daveSub = peopleMod.subjectFor(APP_ID, daveOpenid);
    const at = new Date();
    for (const [id, name, subject] of [
      [1, "主人", ownerSub],
      [2, "小陈", bobSub],
      [3, "小周", carolSub],
      [4, "小赵", daveSub],
    ] as const) {
      memoryState.users.push({ id, name } as User);
      memoryState.accountIdentities.push({ id, userId: id, provider: "wechat", subject, verifiedAt: at, createdAt: at, updatedAt: at });
    }
    const { storyId, ref } = await seedStoryWithChaptersAndFilms(ownerSub, true);

    // Bob and Carol join via a shared web QR invite (no peopleInvitationId).
    const preview = await previewMailboxStory(1, storyId);
    const qrInvite = await prepareWechatFriendInvite(1, {
      storyId, mode: "edit", requestId: randomUUID(), fingerprint: preview.fingerprint,
    });
    const qrProof = qrInvite.path.split("/").at(-1)!;
    await joinMailboxCollaboration(2, { id: qrInvite.id, proof: qrProof });
    await joinMailboxCollaboration(3, { id: qrInvite.id, proof: qrProof });

    // Dave joins via peopleSync with original invitationId = invDave (distinct from relationId).
    const client = makePeopleClient();
    const owner = { APPID: APP_ID, OPENID: ownerOpenid };
    const invDave = "d".repeat(64);
    await client.syncCollaboration(owner, {
      storyId: ref, peerSubject: daveSub, invitationId: invDave,
      invitationStatus: "approved", role: "author", scopeKind: "full", grantVersion: 1,
    });

    const { repo, account } = fixtureMod.fixture();
    account(ownerOpenid);
    const service = serviceMod.createStoryService(repo, {
      accessEnabled: true, rulesReady: true, invitationsEnabled: true, copyReceiveEnabled: true,
      bootstrapAppId: APP_ID,
      sharedReadFamilyIds: [`family_${ownerOpenid}`],
      ...client,
    });
    await service(owner, { action: "capabilities" });

    // Bob (shared QR) narrowed and truly revoked via relationId.
    const bobRelId = peopleMod.relationIdFor(ref, bobSub);
    const bobDetail = await service(owner, { action: "webCollaborator", op: "detail", storyId: ref, relationId: bobRelId });
    expect(bobDetail.ok).toBe(true);
    const bobNarrow = await service(owner, {
      action: "webCollaborator", op: "setAccess", storyId: ref, relationId: bobRelId,
      scopeKind: "chapters", chapterIds: [101], expectedVersion: bobDetail.relation.grantVersion,
    });
    expect(bobNarrow).toMatchObject({ ok: true, relation: { scopeKind: "chapters", grantedChapterIds: [101] } });
    const bobRevoke = await service(owner, {
      action: "webCollaborator", op: "revoke", storyId: ref, relationId: bobRelId,
      expectedVersion: bobNarrow.grantVersion,
    });
    expect(bobRevoke).toMatchObject({ ok: true, alreadyRevoked: false });
    expect(await client.inspectCollaboration(owner, ref, bobSub)).toMatchObject({ active: false, grantState: "revoked" });

    // Dave (original invDave !== relationId) truly revoked via relationId.
    const daveRelId = peopleMod.relationIdFor(ref, daveSub);
    expect(daveRelId).not.toBe(invDave);
    const daveDetail = await service(owner, { action: "webCollaborator", op: "detail", storyId: ref, relationId: daveRelId });
    const daveRevoke = await service(owner, {
      action: "webCollaborator", op: "revoke", storyId: ref, relationId: daveRelId,
      expectedVersion: daveDetail.relation.grantVersion,
    });
    expect(daveRevoke).toMatchObject({ ok: true, alreadyRevoked: false });
    expect(await client.inspectCollaboration(owner, ref, daveSub)).toMatchObject({ active: false, grantState: "revoked" });

    // Carol (sharing the same web QR with Bob) remains active with full access.
    expect(await client.inspectCollaboration(owner, ref, carolSub)).toMatchObject({ active: true, scopeKind: "full", hasVideoAccess: true });
  }, 30_000);
});
