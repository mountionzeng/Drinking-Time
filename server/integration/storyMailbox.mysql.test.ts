import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import mysql from "mysql2/promise";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { STORY_TIMELINE_FPS } from "../../shared/storyMaterial";
import {
  withMysqlTestDatabase,
  spawnMysqlTestWorker,
} from "./mysqlTestHarness";
const describeMysql = process.env.TEST_MYSQL_DATABASE_URL
  ? describe
  : describe.skip;
describeMysql("story mailbox MySQL transactions", () => {
  beforeEach(()=>{
    vi.stubEnv("WECHAT_MAILBOX_ENABLED","true");
    vi.stubEnv("JWT_SECRET",randomUUID());
  });
  afterEach(()=>{vi.unstubAllEnvs();});

  it("publishes immutable Markdown updates and links them to the receiving author's existing story", async () => {
    await withMysqlTestDatabase(async ({ databaseUrl }) => {
      const db = await mysql.createConnection(databaseUrl);
      try {
        const [users] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO users (openId,name) VALUES ('memo-a','甲'),('memo-b','乙')"
        );
        const a = users.insertId, b = a + 1;
        const [works] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO stories (userId,title,body) VALUES (?, '甲故事', ?),(?, '乙故事', ?)",
          [a, JSON.stringify({ private: "甲私人笔记" }), b, JSON.stringify({ private: "乙私人笔记" })]
        );
        const storyId = works.insertId, targetStoryId = storyId + 1;
        await db.execute("INSERT INTO story_mailbox_contacts (id,ownerId,peerId) VALUES (?,?,?),(?,?,?)",
          [randomUUID(), a, b, randomUUID(), b, a]);
        const run = async (action: string, userId: number, args: Record<string, unknown> = {}) => {
          const payload = { action, userId, peerId: userId === a ? b : a, storyId, ...args };
          const { stdout } = await spawnMysqlTestWorker({ databaseUrl,
            script: path.resolve("server/integration/storyMailboxMysqlWorker.ts"),
            args: [Buffer.from(JSON.stringify(payload)).toString("base64url")],
          }).completion;
          const line = stdout.split("\n").find(line => line.startsWith("MYSQL_WORKER_RESULT:"));
          if (!line) throw new Error(stdout);
          return JSON.parse(line.slice("MYSQL_WORKER_RESULT:".length));
        };
        const requestId = randomUUID();
        const first = await run("memoryPublish", a, { requestId, markdown: "原始笔记" });
        expect(first).toEqual({ threadId: requestId, version: 1 });
        const [v1] = (await run("history", b)).entries;
        expect(await run("receive", b, { entryId: v1.id, targetStoryId })).toMatchObject({ storyId: targetStoryId });
        expect(await run("memoryPublish", a, { threadId: requestId, expectedVersion: 1, markdown: "后来发布的纠正" }))
          .toEqual({ threadId: requestId, version: 2 });
        const [v2, earlier] = (await run("history", b)).entries;
        expect(earlier.id).toBe(v1.id);
        expect(await run("memoryRead", b, { entryId: v1.id })).toMatchObject({ markdown: "原始笔记", version: 1 });
        expect(await run("memoryRead", b, { entryId: v2.id })).toMatchObject({ added: ["后来发布的纠正"], removed: ["原始笔记"] });
        expect(await run("receive", b, { entryId: v2.id })).toMatchObject({ storyId: targetStoryId });
        expect(await run("refresh", a, { threadId: requestId })).toEqual({ added: 0 });
        expect((await run("history", a)).entries).toHaveLength(2);
        const [rows] = await db.execute<mysql.RowDataPacket[]>("SELECT body FROM stories WHERE id = ?", [targetStoryId]);
        expect(JSON.stringify(rows[0].body)).toContain("乙私人笔记");
        expect(JSON.stringify(rows[0].body)).not.toContain("甲私人笔记");
      } finally {
        await db.end();
      }
    });
  }, 60_000);

  it.each(["native", "qr"])("assigns one collaboration copy across concurrent %s joins and keeps the author's saved version", async channel => {
    await withMysqlTestDatabase(async ({ databaseUrl }) => {
      const db = await mysql.createConnection(databaseUrl);
      vi.stubEnv("LOCAL_IMAGE_DIR", path.join(path.dirname(process.env.LOCAL_IMAGE_DIR!), channel, "images"));
      try {
        const [users] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO users (openId,name) VALUES ('wx-collab-a','作者'),('wx-collab-b','好友')"
        );
        const a = users.insertId, b = a + 1;
        const ownerSubject = "shiguang:" + "a".repeat(64), friendSubject = "shiguang:" + "b".repeat(64);
        await db.execute("INSERT INTO account_identities (userId,provider,subject,verifiedAt) VALUES (?, 'wechat', ?, NOW())", [b, friendSubject]);
        const [story] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO stories (userId,title,body) VALUES (?, '合成纸飞机', ?)",
          [a, JSON.stringify({ shots: [{ stableShotId: "paper", shotNo: 1, subject: "纸飞机",
            action: channel === "qr" ? "飞".repeat(350000) : "飞" }] })]
        );
        const storyId = story.insertId;
        const plan = (durationFrames: number) => JSON.stringify([
          { stableShotId: "paper", included: true, position: 0, timelineStartFrame: 30, durationFrames,
            plannedDurationMs: durationFrames / STORY_TIMELINE_FPS * 1000 },
        ]);
        await db.execute("INSERT INTO story_timelines (storyId,userId,items) VALUES (?,?,?)", [storyId, a, plan(90)]);
        const videoKey = "take-1.mp4";
        const videoDir = path.join(path.dirname(process.env.LOCAL_IMAGE_DIR!), "videos");
        await mkdir(videoDir, { recursive: true });
        execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=30:d=5", "-c:v", "libx264", path.join(videoDir, videoKey)]);
        const [take] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO video_takes (storyId,userId,stableShotId,status,model,prompt,durationSec,videoKey,videoUrl) VALUES (?,?,'paper','available','test','',5,?,?)",
          [storyId, a, videoKey, "/api/videos/" + videoKey]
        );
        await db.execute("INSERT INTO video_timeline_selections (storyId,userId,stableShotId,takeId) VALUES (?,?,'paper',?)",
          [storyId, a, take.insertId]);
        const content = { body: "从窗边起飞", blockIds: ["start"], containsAiText: false, settings: null,
          coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] };
        await db.execute("INSERT INTO story_chapters (storyId,userId,title,position,blocks) VALUES (?,?, '第一镜', 0, ?)",
          [storyId, a, JSON.stringify(content)]);
        const run = async (action: string, userId: number, args: Record<string, unknown> = {}) => {
          const payload = { action, userId, peerId: userId === a ? b : a, storyId, ...args };
          const { stdout } = await spawnMysqlTestWorker({ databaseUrl,
            script: path.resolve("server/integration/storyMailboxMysqlWorker.ts"),
            args: [Buffer.from(JSON.stringify(payload)).toString("base64url")],
          }).completion;
          const line = stdout.split("\n").find(line => line.startsWith("MYSQL_WORKER_RESULT:"));
          if (!line) throw new Error(stdout);
          return JSON.parse(line.slice("MYSQL_WORKER_RESULT:".length));
        };
        const preview = await run("preview", a);
        const receipt = await run(channel === "qr" ? "friendInvite" : "handoff", a, { requestId: randomUUID(), fingerprint: preview.fingerprint });
        const id = receipt.id;
        let proof: string;
        if (channel === "qr") {
          expect(await run("friendInvites", a)).toEqual([receipt]);
          proof = receipt.path.split("/").at(-1);
          expect(await run("nativeList", b, { subject: friendSubject })).toEqual([]);
        } else {
          await run("nativeConfirm", a, { subject: ownerSubject, code: receipt.code });
          const { token } = await run("nativeShare", a, { subject: ownerSubject, id, collaboration: true });
          const { document } = await run("nativeDocument", b, { subject: friendSubject, id, token });
          proof = document.desktopEditUrl.split("/").at(-1);
        }
        const joins = await Promise.all([run("joinCollaboration", b, { id, proof }), run("joinCollaboration", b, { id, proof })]);
        expect(joins).toEqual([expect.objectContaining({ storyId: expect.any(Number) }), expect.objectContaining({ storyId: expect.any(Number) })]);
        expect(joins[0].storyId).toBeGreaterThan(0);
        expect(joins[1].storyId).toBe(joins[0].storyId);
        expect(joins.filter(result => result.repeated)).toHaveLength(1);
        if (channel === "qr") {
          expect(await run("nativeList", b, { subject: friendSubject })).toMatchObject([{ id }]);
          expect(await run("nativeDocument", b, { subject: friendSubject, id })).toMatchObject({ document: { title: "合成纸飞机", mine: false } });
        }
        if(channel==="qr"){
          vi.stubEnv("CHAPTER_PACKAGE_ENABLED","true");
          const phone=(command:Record<string,unknown>)=>run("workspace",b,{subject:friendSubject,command});
          const {books}=await phone({op:"shelf"});
          expect(books).toHaveLength(1);
          const {ref}=books[0];
          // Compare absolute instants even with a non-UTC database and a UTC worker.
          const epoch = 1798362751;
          await db.execute("UPDATE story_timelines SET updatedAt=FROM_UNIXTIME(?) WHERE storyId=? AND userId=?", [epoch - 30, joins[0].storyId, b]);
          await db.execute("UPDATE stories SET updatedAt=FROM_UNIXTIME(?) WHERE id=? AND userId=?", [epoch - 60, joins[0].storyId, b]);
          await db.execute("UPDATE story_chapters SET updatedAt=FROM_UNIXTIME(?) WHERE storyId=? AND userId=?", [epoch, joins[0].storyId, b]);
          expect((await phone({op:"shelf"})).books[0]).toMatchObject({
            ref, updatedAt: new Date(epoch * 1000).toISOString(),
          });
          const {chapters:[chapter]}=await phone({op:"read",ref});
          const {preferences:[{threadId}]}=await phone({op:"updates",ref});
          expect(await phone({op:"prefs",ref,threadId,field:"push",enabled:false})).toMatchObject({status:"ok"});
          expect(await run("collaborationPreferences",b,{storyId:joins[0].storyId})).toMatchObject([{push:false,receive:true}]);
          const write={op:"write",ref,chapterId:chapter.id,version:chapter.version,text:"从门口飞回来"};
          expect(await phone(write)).toMatchObject({status:"ok",version:chapter.version+1});
          expect(await phone({...write,text:"过期稿"})).toMatchObject({status:"conflict"});
          expect(await run("refreshCollaborations",a)).toEqual([]);
          expect(await run("changeCollaborationPreference",b,{storyId:joins[0].storyId,threadId,field:"push",enabled:true})).toMatchObject({push:true});
        } else {
          await db.execute("UPDATE story_chapters SET blocks = ?, version = version + 1 WHERE storyId = ? AND userId = ?",
            [JSON.stringify({ ...content, body: "从门口飞回来" }), joins[0].storyId, b]);
        }
        const [update] = await run("refreshCollaborations", a);
        expect(update).toMatchObject({ authorName: "好友", joined: false });
        expect(await run("reviewCollaboration", a, { entryId: update.entryId })).toMatchObject({
          chapters: [{ before: "从窗边起飞", after: "从门口飞回来", mine: "从窗边起飞" }],
        });
        expect(await run("refreshPeerVideoTracks", a)).toEqual({ hasPeers: true, tracks: [] });
        await db.execute("UPDATE story_timelines SET items = ?, version = version + 1 WHERE storyId = ? AND userId = ?",
          [plan(120), joins[0].storyId, b]);
        const peerTrack = await run("peerVideoTracks", a);
        expect(await run("refreshPeerVideoTracks", a)).toEqual(peerTrack);
        expect(peerTrack).toEqual({ hasPeers: true, tracks: [{
          id: expect.any(String), authorName: "好友",
          clips: [{ id: "primary:paper", shotNo: 1, startFrame: 30, durationFrames: 120, previousStartFrame: 30, previousDurationFrames: 90, change: "updated", revision: expect.any(String) }],
        }] });
        const [owner] = await db.execute<mysql.RowDataPacket[]>("SELECT blocks FROM story_chapters WHERE storyId = ?", [storyId]);
        expect(owner[0].blocks.body).toBe("从窗边起飞");
        const [before] = await db.execute<mysql.RowDataPacket[]>("SELECT version FROM story_timelines WHERE storyId=? AND userId=?", [storyId, a]);
        const adopted = await run("adoptPeerClip", a, { threadId: peerTrack.tracks[0].id, clipId: "primary:paper",
          revision: peerTrack.tracks[0].clips[0].revision, expectedVersion: before[0].version, layer: 0 });
        expect(adopted.version).toBe(before[0].version + 1);
        const [readback] = await db.execute<mysql.RowDataPacket[]>("SELECT items FROM story_timelines WHERE storyId=? AND userId=?", [storyId, a]);
        expect(readback[0].items.items[0]).toMatchObject({ durationFrames: 120, primaryVideoEdit: { takeId: adopted.takeId } });
        // Author creates a new take after receipt. Friend explicitly places an independent copy.
        const [newTake] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO video_takes (storyId,userId,stableShotId,status,model,prompt,durationSec) VALUES (?,?,'paper','available','generated','',5)", [storyId, a]);
        const newKey = "take-" + newTake.insertId + ".mp4";
        await import("node:fs/promises").then(fs => fs.copyFile(path.join(videoDir, videoKey), path.join(videoDir, newKey)));
        await db.execute("UPDATE video_takes SET videoKey=?, videoUrl=? WHERE id=?", [newKey, "/api/videos/" + newKey, newTake.insertId]);
        const copyId = joins[0].storyId;
        const reverse = (await run("peerVideoTracks", b, { storyId: copyId })).tracks[0];
        expect(reverse.isStoryAuthor).toBe(true);
        const asset = reverse.assets.find((v: { id: string }) => v.id === "asset:video:" + newTake.insertId);
        const [copyRows] = await db.execute<mysql.RowDataPacket[]>("SELECT version FROM story_timelines WHERE storyId=? AND userId=?", [copyId, b]);
        const drag = { storyId: copyId, threadId: reverse.id, expectedVersion: copyRows[0].version, clipId: asset.id,
          revision: asset.revision, layer: 1, startFrame: 45 };
        const copy = await run("adoptPeerAsset", b, drag);
        expect(copy.version).toBe(copyRows[0].version + 1);
        expect(await run("adoptPeerAsset", b, drag)).toMatchObject({ error: "CONFLICT" });
        const [copied] = await db.execute<mysql.RowDataPacket[]>("SELECT storyId,userId FROM video_takes WHERE id=?", [copy.assetId]);
        expect(copied[0]).toMatchObject({ storyId: copyId, userId: b });
        if (channel === "qr") await run("revokeFriendInvite", a, { id });
        else await run("nativeShare", a, { subject: ownerSubject, id, revoke: true });
        expect(await run("joinCollaboration", b, { id, proof })).toMatchObject({ error: "NOT_FOUND" });
        await db.execute("UPDATE story_timelines SET items = ?, version = version + 1 WHERE storyId = ? AND userId = ?",
          [plan(60), joins[0].storyId, b]);
        const archived = await run("refreshPeerVideoTracks", a);
        expect(archived.tracks[0].clips[0]).toEqual({ id: "primary:paper", shotNo: 1, startFrame: 30, durationFrames: 120, previousStartFrame: 30, previousDurationFrames: 90, change: "updated" });
      } finally {
        await db.end();
      }
    });
  }, 120_000);

  it("migrates, binds retries, serializes receipts, and revokes ongoing sharing across processes", async () => {
    await withMysqlTestDatabase(async ({ databaseUrl }) => {
      const db = await mysql.createConnection(databaseUrl);
      try {
        const [user] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO users (openId,name) VALUES ('mail-a','林'),('mail-b','岱'),('mail-c','第三人')"
        );
        const a = user.insertId,
          b = a + 1,
          c = a + 2;
        const [story] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO stories (userId,title,body) VALUES (?, '纸船', '{}')",
          [a]
        );
        const body = {
          body: "保存好的原稿",
          blockIds: [],
          containsAiText: false,
          settings: null,
          coverKey: null,
          bodyTextureKey: null,
          images: {},
          illustrations: [],
        };
        await db.execute(
          "INSERT INTO story_chapters (storyId,userId,position,title,blocks,version) VALUES (?,?,0,'第一章',?,1)",
          [story.insertId, a, JSON.stringify(body)]
        );
        await db.execute(
          "INSERT INTO story_mailbox_contacts (id,ownerId,peerId) VALUES (?,?,?),(?,?,?)",
          [randomUUID(), a, b, randomUUID(), b, a]
        );
        const run = async (input: Record<string, unknown>) => {
          const { stdout } = await spawnMysqlTestWorker({
            databaseUrl,
            script: path.resolve(
              "server/integration/storyMailboxMysqlWorker.ts"
            ),
            args: [
              Buffer.from(
                JSON.stringify({
                  userId: a,
                  peerId: b,
                  storyId: story.insertId,
                  ...input,
                })
              ).toString("base64url"),
            ],
          }).completion;
          const line = stdout
            .split("\n")
            .find(l => l.startsWith("MYSQL_WORKER_RESULT:"));
          if (!line) throw new Error(stdout);
          return JSON.parse(line.slice("MYSQL_WORKER_RESULT:".length));
        };
        const preview = await run({ action: "preview" });
        expect(preview).toHaveProperty("fingerprint");
        const requestId = randomUUID(),
          startAt = Date.now() + 1200;
        const sent = await Promise.all([
          run({
            action: "send",
            fingerprint: preview.fingerprint,
            requestId,
            startAt,
          }),
          run({
            action: "send",
            fingerprint: preview.fingerprint,
            requestId,
            startAt,
          }),
        ]);
        expect(sent.filter(r => !r.repeated)).toHaveLength(1);
        expect(sent.every(r => r.threadId === requestId)).toBe(true);
        expect(
          await run({
            action: "send",
            fingerprint: preview.fingerprint,
            requestId,
            note: "changed",
          })
        ).toMatchObject({ error: "CONFLICT" });
        const incoming = await run({ action: "history", userId: b, peerId: a });
        const entryId = incoming.entries[0].id;
        expect(
          await run({ action: "receive", userId: c, peerId: a, entryId })
        ).toMatchObject({ error: "NOT_FOUND" });
        const receipts = await Promise.all([
          run({
            action: "receive",
            userId: b,
            peerId: a,
            entryId,
            startAt: Date.now() + 1200,
          }),
          run({
            action: "receive",
            userId: b,
            peerId: a,
            entryId,
            startAt: Date.now() + 1200,
          }),
        ]);
        expect(receipts[0]).toHaveProperty("storyId");
        expect(receipts[0].storyId).toBe(receipts[1].storyId);
        expect(await run({ action: "refresh", threadId: requestId })).toEqual({
          added: 0,
        });
        await db.execute(
          "UPDATE story_chapters SET blocks=? WHERE storyId=? AND userId=?",
          [
            JSON.stringify({ ...body, body: "好友新增的结尾" }),
            receipts[0].storyId,
            b,
          ]
        );
        expect(await run({ action: "refresh", threadId: requestId })).toEqual({
          added: 1,
        });
        const history = await run({ action: "history" });
        expect(history.entries[0]).toMatchObject({
          authorName: "岱",
          kind: "updated",
          changes: [{ kind: "text", updated: 1 }],
        });
        await run({ action: "remove" });
        expect(
          await run({
            action: "refresh",
            userId: b,
            peerId: a,
            threadId: requestId,
          })
        ).toMatchObject({ error: "FORBIDDEN" });
        expect(
          await run({ action: "receive", userId: b, peerId: a, entryId })
        ).toMatchObject({ storyId: receipts[0].storyId, repeated: true });
        const [rows] = await db.query<mysql.RowDataPacket[]>(
          "SELECT id FROM stories"
        );
        expect(rows).toHaveLength(2);
      } finally {
        await db.end();
      }
    });
  }, 120_000);
  it("persists private handoff, serializes binding across processes and revokes native friend access", async () => {
    await withMysqlTestDatabase(async ({ databaseUrl }) => {
      const db = await mysql.createConnection(databaseUrl);
      try {
        const [user] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO users (openId,name) VALUES ('native-mail-owner','Owner')"
        );
        const [story] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO stories (userId,title,body) VALUES (?, 'Paper boat', '{}')",
          [user.insertId]
        );
        const blocks = {
          body: "Chosen prose\n\nPRIVATE NOTE",
          blockIds: ["chosen", "private"],
          containsAiText: false,
          settings: null,
          coverKey: null,
          bodyTextureKey: null,
          images: {},
          illustrations: [],
        };
        const [chapter] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO story_chapters (storyId,userId,position,title,blocks,version) VALUES (?,?,0,'Chapter',?,1)",
          [story.insertId, user.insertId, JSON.stringify(blocks)]
        );
        const selection = {
            version: 1,
            keys: [`paragraph:${chapter.insertId}:chosen`],
          },
          subject = `shiguang:${"a".repeat(64)}`,
          friend = `shiguang:${"b".repeat(64)}`;
        const run = async (input: Record<string, unknown>) => {
          const { stdout } = await spawnMysqlTestWorker({
            databaseUrl,
            script: path.resolve(
              "server/integration/storyMailboxMysqlWorker.ts"
            ),
            args: [
              Buffer.from(
                JSON.stringify({
                  userId: user.insertId,
                  peerId: user.insertId + 1,
                  storyId: story.insertId,
                  selection,
                  ...input,
                })
              ).toString("base64url"),
            ],
          }).completion;
          return JSON.parse(
            stdout
              .split("\n")
              .find(l => l.startsWith("MYSQL_WORKER_RESULT:"))!
              .slice("MYSQL_WORKER_RESULT:".length)
          );
        };
        const preview = await run({ action: "preview" }),
          requestId = randomUUID();
        const first = await run({
          action: "handoff",
          fingerprint: preview.fingerprint,
          requestId,
        });
        expect(first.id).toBe(requestId);
        expect(
          (
            await run({
              action: "handoff",
              fingerprint: preview.fingerprint,
              requestId,
            })
          ).id
        ).toBe(requestId);
        expect(await run({ action: "nativeList", subject })).toEqual([]);
        const confirmations = await Promise.all([
          run({
            action: "nativeConfirm",
            subject,
            code: first.code,
            startAt: Date.now() + 800,
          }),
          run({
            action: "nativeConfirm",
            subject,
            code: first.code,
            startAt: Date.now() + 800,
          }),
        ]);
        expect(confirmations.filter(r => r.repeated === false)).toHaveLength(1);
        const inbox = await run({ action: "nativeList", subject });
        expect(inbox).toHaveLength(1);
        expect(inbox[0]).toMatchObject({ id: first.id });
        expect(typeof inbox[0].title).toBe("string");
        expect(inbox[0]).not.toHaveProperty("snapshot");
        const read = await run({ action: "nativeRead", subject, id: first.id });
        expect(read.mine).toBe(true);
        expect(JSON.stringify(read)).not.toContain("PRIVATE NOTE");
        expect(
          (await run({ action: "nativeRead", subject: friend, id: first.id }))
            .error
        ).toBe("NOT_FOUND");
        const link = await run({
          action: "nativeShare",
          subject,
          id: first.id,
        });
        expect(
          (await run({ action: "nativeShare", subject, id: first.id })).token
        ).toBe(link.token);
        expect(
          (
            await run({
              action: "nativeRead",
              subject: friend,
              id: first.id,
              token: link.token,
            })
          ).mine
        ).toBe(false);
        await run({
          action: "nativeShare",
          subject,
          id: first.id,
          revoke: true,
        });
        expect(
          (
            await run({
              action: "nativeRead",
              subject: friend,
              id: first.id,
              token: link.token,
            })
          ).error
        ).toBe("NOT_FOUND");
      } finally {
        await db.end();
      }
    });
  });

  it("handles people scope downgrade, separate film scopes, pending_web_login replacement, and concurrent keepGrantedFilm destinationRef in MySQL", async () => {
    vi.stubEnv("STORY_WEB_PEOPLE_ENABLED", "true");
    vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
    await withMysqlTestDatabase(async ({ databaseUrl }) => {
      const db = await mysql.createConnection(databaseUrl);
      try {
        const baseDir = path.join(path.dirname(process.env.LOCAL_IMAGE_DIR!), "people-mysql");
        vi.stubEnv("LOCAL_IMAGE_DIR", path.join(baseDir, "images"));
        const videoDir = path.join(baseDir, "videos");
        await mkdir(videoDir, { recursive: true });

        const [users] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO users (openId,name) VALUES ('p-owner','小林'),('p-peer','小陈'),('p-qr','小周'),('p-late','小迟')"
        );
        const ownerId = users.insertId, peerId = ownerId + 1, qrPeerId = ownerId + 2, lateId = ownerId + 3;
        vi.stubEnv("STORY_WEB_PEOPLE_USER_IDS", `${ownerId},${peerId},${qrPeerId},${lateId}`);
        const ownerSubject = "shiguang:" + "1".repeat(64);
        const peerSubject = "shiguang:" + "2".repeat(64);
        const qrPeerSubject = "shiguang:" + "3".repeat(64);
        const lateSubject = "shiguang:" + "4".repeat(64);
        await db.execute(
          "INSERT INTO account_identities (userId,provider,subject,verifiedAt) VALUES (?, 'wechat', ?, NOW()), (?, 'wechat', ?, NOW()), (?, 'wechat', ?, NOW())",
          [ownerId, ownerSubject, peerId, peerSubject, qrPeerId, qrPeerSubject]
        );

        const film1At = Date.now() - 20_000, film2At = Date.now() - 5_000;
        const [stories] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO stories (userId,title,body) VALUES (?, '周末MySQL', ?), (?, '回传源', ?)",
          [ownerId, JSON.stringify({ shots: [{ stableShotId: "s1", shotNo: 1 }] }), peerId, JSON.stringify({ shots: [{ stableShotId: "p1", shotNo: 1 }] })]
        );
        const storyId = stories.insertId, returnStoryId = storyId + 1;
        const [take] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO video_takes (storyId,userId,stableShotId,status,model,prompt,durationSec) VALUES (?,?,'s1','available','test','',2)",
          [storyId, ownerId]
        );
        const takeKey = `take-${take.insertId}.mp4`;
        const film1Key = `export-${storyId}-${film1At}.mp4`;
        const film2Key = `export-${storyId}-${film2At}.mp4`;
        const returnKey = `export-${returnStoryId}-${film2At}.mp4`;
        execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=96x64:r=30:d=2", "-an", "-c:v", "libx264", path.join(videoDir, takeKey)]);
        const { copyFile } = await import("node:fs/promises");
        await copyFile(path.join(videoDir, takeKey), path.join(videoDir, film1Key));
        await copyFile(path.join(videoDir, takeKey), path.join(videoDir, film2Key));
        await copyFile(path.join(videoDir, takeKey), path.join(videoDir, returnKey));
        await db.execute(
          "UPDATE video_takes SET videoKey = ?, videoUrl = ? WHERE id = ?",
          [takeKey, `/api/videos/${takeKey}`, take.insertId]
        );

        await db.execute(
          "UPDATE stories SET body = ? WHERE id = ?",
          [JSON.stringify({
            shots: [{ stableShotId: "s1", shotNo: 1 }],
            latestTimelineExport: { videoUrl: `/api/videos/${film2Key}`, durationSec: 2, createdAt: film2At, shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }] },
            videoWorkflow: {
              schemaVersion: 1,
              versions: [{
                id: "ver-1", number: 1, createdAt: film1At, name: "第一版",
                intent: { purpose: "试剪", audience: "亲友", platform: "wx" }, summary: "", shots: [],
                exports: [{ id: "exp-1", createdAt: film1At, status: "ready", aspectRatio: "16:9", videoUrl: `/api/videos/${film1Key}`, durationSec: 2, shotRanges: [{ shotNo: 1, shotId: "s1", startMs: 0, endMs: 2000 }] }],
              }],
            },
          }), storyId]
        );
        await db.execute(
          "UPDATE stories SET body = ? WHERE id = ?",
          [JSON.stringify({
            shots: [{ stableShotId: "p1", shotNo: 1 }],
            latestTimelineExport: { videoUrl: `/api/videos/${returnKey}`, durationSec: 2, createdAt: film2At, shotRanges: [{ shotNo: 1, shotId: "p1", startMs: 0, endMs: 2000 }] },
          }), returnStoryId]
        );

        const [ch1] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO story_chapters (storyId,userId,position,title,blocks,version) VALUES (?,?,0,'第一章',?,1)",
          [storyId, ownerId, JSON.stringify({ body: "第一章内容", blockIds: ["b1"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] })]
        );
        const [ch2] = await db.execute<mysql.ResultSetHeader>(
          "INSERT INTO story_chapters (storyId,userId,position,title,blocks,version) VALUES (?,?,1,'第二章',?,1)",
          [storyId, ownerId, JSON.stringify({ body: "第二章私密", blockIds: ["b2"], containsAiText: false, settings: null, coverKey: null, bodyTextureKey: null, images: {}, illustrations: [] })]
        );
        const ch1Id = ch1.insertId, ch2Id = ch2.insertId;
        await db.execute(
          "INSERT INTO video_timeline_selections (storyId,userId,stableShotId,takeId) VALUES (?,?,'s1',?)",
          [storyId, ownerId, take.insertId]
        );
        await db.execute(
          "INSERT INTO story_timelines (storyId,userId,version,items) VALUES (?,?,3,?)",
          [storyId, ownerId, JSON.stringify([{ stableShotId: "s1", included: true, position: 0, timelineStartFrame: 0, durationFrames: 60, plannedDurationMs: 2000 }])]
        );

        const { webStoryRef } = await import("../services/wechatStoryRef");
        const storyRef = webStoryRef(ownerSubject, ownerId, storyId);
        const returnRef = webStoryRef(peerSubject, peerId, returnStoryId);

        const run = async (payload: Record<string, unknown>) => {
          const { stdout } = await spawnMysqlTestWorker({
            databaseUrl,
            script: path.resolve("server/integration/storyMailboxMysqlWorker.ts"),
            args: [Buffer.from(JSON.stringify({ userId: ownerId, peerId, storyId, ...payload })).toString("base64url")],
          }).completion;
          const line = stdout.split("\n").find(l => l.startsWith("MYSQL_WORKER_RESULT:"));
          if (!line) throw new Error(stdout);
          return JSON.parse(line.slice("MYSQL_WORKER_RESULT:".length));
        };

        // 1. 两位网页协作者通过 QR 加入 -> 整书 peopleInspect 直接识别，重复 peopleSync 不建新稿
        const preview = await run({ action: "preview" });
        expect(preview.fingerprint).toMatch(/^[a-f0-9]{64}$/);
        const qr = await run({ action: "friendInvite", requestId: randomUUID(), fingerprint: preview.fingerprint });
        expect(qr.id).toBeTruthy();
        const qrProof = String(qr.path).split("/").at(-1)!;
        const j1 = await run({ action: "joinCollaboration", userId: peerId, id: qr.id, proof: qrProof });
        const j2 = await run({ action: "joinCollaboration", userId: qrPeerId, id: qr.id, proof: qrProof });
        expect(j1.storyId).toBeGreaterThan(0);
        expect(j2.storyId).toBeGreaterThan(0);

        const listRes = await run({ action: "peopleInspect", subject: ownerSubject, storyRef });
        expect(listRes.collaborators).toHaveLength(2);
        expect(listRes.collaborators.every((c: any) => c.alreadyCollaborating && c.scopeKind === "full" && c.hasVideoAccess)).toBe(true);

        const invId = "1".repeat(64);
        const dup = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author", scopeKind: "full",
        });
        expect(dup).toMatchObject({ repeated: true, scopeUpdated: false, scopeKind: "full" });

        // 2. full -> chapters 缩权：撤销小陈旧线程、不误伤小周、新副本不含第二章与原始视频
        const narrow = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "chapters", chapterIds: [ch1Id], allowScopeUpdate: true,
        });
        expect(narrow).toMatchObject({
          status: "ok", scopeUpdated: true, previousRevokedThreads: 1,
          scopeKind: "chapters", grantedChapterIds: [ch1Id], hasVideoAccess: false, hasRawMaterialAccess: false,
        });
        const narrowCopyId = Number(String(narrow.copyRef).split("-")[2]);
        const [narrowChapters] = await db.execute<mysql.RowDataPacket[]>("SELECT title FROM story_chapters WHERE storyId = ?", [narrowCopyId]);
        expect(narrowChapters.map(r => r.title)).toEqual(["第一章"]);
        const [narrowTakes] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM video_takes WHERE storyId = ?", [narrowCopyId]);
        expect(narrowTakes).toHaveLength(0);
        const qrAfter = await run({ action: "peopleInspect", subject: ownerSubject, storyRef, peerSubject: qrPeerSubject });
        expect(qrAfter).toMatchObject({ active: true, scopeKind: "full", hasVideoAccess: true });
        expect(ch2Id).toBeGreaterThan(ch1Id);

        // 3. 仅授权指定成片 film1：零章节、零原始 take、零时间线
        const filmsOnly = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "films", filmExportedAts: [film1At], allowScopeUpdate: true,
        });
        expect(filmsOnly).toMatchObject({ scopeKind: "films", grantedFilmExportedAts: [film1At], hasVideoAccess: false, hasRawMaterialAccess: false });
        const filmCopyId = Number(String(filmsOnly.copyRef).split("-")[2]);
        const [fCh] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM story_chapters WHERE storyId = ?", [filmCopyId]);
        const [fTk] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM video_takes WHERE storyId = ?", [filmCopyId]);
        const [fTl] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM story_timelines WHERE storyId = ?", [filmCopyId]);
        expect(fCh).toHaveLength(0);
        expect(fTk).toHaveLength(0);
        expect(fTl).toHaveLength(0);

        // 4. pending_web_login 缩权替换 & resumeShelfCopies 落地验证
        const lateInv = "2".repeat(64);
        await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject: lateSubject,
          invitationId: lateInv, invitationStatus: "approved", role: "author", scopeKind: "full",
        });
        const lateNarrow = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject: lateSubject,
          invitationId: lateInv, invitationStatus: "approved", role: "author",
          scopeKind: "chapters_and_films", chapterIds: [ch1Id], filmExportedAts: [film2At], allowScopeUpdate: true,
        });
        expect(lateNarrow).toMatchObject({ state: "pending_web_login", scopeUpdated: true, previousRevokedHandoffs: 1, scopeKind: "chapters_and_films" });
        const [pendingRows] = await db.execute<mysql.RowDataPacket[]>("SELECT storyId FROM pending_mailbox_copies");
        expect(pendingRows).toHaveLength(1);
        await db.execute(
          "INSERT INTO account_identities (userId,provider,subject,verifiedAt) VALUES (?, 'wechat', ?, NOW())",
          [lateId, lateSubject]
        );
        await run({ action: "resumeShelfCopies", subject: lateSubject });
        const [lateStories] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM stories WHERE userId = ?", [lateId]);
        expect(lateStories).toHaveLength(1);
        const [lateCh] = await db.execute<mysql.RowDataPacket[]>("SELECT title FROM story_chapters WHERE storyId = ?", [lateStories[0].id]);
        expect(lateCh.map(r => r.title)).toEqual(["第一章"]);
        const [lateTakes] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM video_takes WHERE storyId = ?", [lateStories[0].id]);
        expect(lateTakes).toHaveLength(0);

        // 5. 并发 keepGrantedFilm（destinationRef）只落 1 条 video_takes，原时间线版本 3 不变
        const [k1, k2] = await Promise.all([
          run({ action: "keepGrantedFilm", subject: ownerSubject, owner: peerSubject, storyRef: returnRef, destinationRef: storyRef, exportedAt: film2At, startAt: Date.now() + 500 }),
          run({ action: "keepGrantedFilm", subject: ownerSubject, owner: peerSubject, storyRef: returnRef, destinationRef: storyRef, exportedAt: film2At, startAt: Date.now() + 500 }),
        ]);
        expect(k1).toEqual({ ref: storyRef });
        expect(k2).toEqual({ ref: storyRef });
        const [returnedTakes] = await db.execute<mysql.RowDataPacket[]>("SELECT id FROM video_takes WHERE storyId = ? AND model = 'collaboration'", [storyId]);
        expect(returnedTakes).toHaveLength(1);
        const [ownerTl] = await db.execute<mysql.RowDataPacket[]>("SELECT version FROM story_timelines WHERE storyId = ?", [storyId]);
        expect(ownerTl[0].version).toBe(3);

        // 6. grantVersion 单调水位 + demoted_to_reader 幂等重试 + 旧请求拒绝 + 重新授权
        const g1 = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "films", filmExportedAts: [film1At], grantVersion: 1,
        });
        expect(g1).toMatchObject({ status: "ok", repeated: true, grantVersion: 1 });
        const gRev2 = await run({
          action: "peopleRevoke", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, grantVersion: 2, reason: "demoted_to_reader",
        });
        expect(gRev2).toMatchObject({ status: "ok", alreadyRevoked: false, reason: "demoted_to_reader", grantVersion: 2 });
        const gRev2Retry = await run({
          action: "peopleRevoke", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, grantVersion: 2, reason: "demoted_to_reader",
        });
        expect(gRev2Retry).toMatchObject({ status: "ok", alreadyRevoked: true, revokedThreads: 0, grantVersion: 2 });
        const gStale1 = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "full", allowScopeUpdate: true, grantVersion: 1,
        });
        expect(gStale1).toMatchObject({ error: "stale_grant_version" });
        const gRegrant3 = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "chapters", chapterIds: [ch1Id], allowScopeUpdate: true, grantVersion: 3,
        });
        expect(gRegrant3).toMatchObject({ status: "ok", state: "active", grantVersion: 3, scopeKind: "chapters" });

        // 7. 无版本号拒绝、同版本冲突、双进程 GET_LOCK 并发授权/撤权
        const gNoVer = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "full", allowScopeUpdate: true,
        });
        expect(gNoVer).toMatchObject({ error: "stale_grant_version" });
        const gConflict = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "films", filmExportedAts: [film1At], allowScopeUpdate: true, grantVersion: 3,
        });
        expect(gConflict).toMatchObject({ error: "grant_version_conflict" });
        const gSameRetry = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "chapters", chapterIds: [ch1Id], allowScopeUpdate: true, grantVersion: 3,
        });
        expect(gSameRetry).toMatchObject({ status: "ok", repeated: true, grantVersion: 3 });
        const raceStart = Date.now() + 600;
        await Promise.all([
          run({
            action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
            invitationId: invId, invitationStatus: "approved", role: "author",
            scopeKind: "full", allowScopeUpdate: true, grantVersion: 4, startAt: raceStart,
          }),
          run({
            action: "peopleRevoke", subject: ownerSubject, storyRef, peerSubject,
            invitationId: invId, grantVersion: 5, reason: "demoted_to_reader", startAt: raceStart,
          }),
        ]);
        const afterRace = await run({ action: "peopleInspect", subject: ownerSubject, storyRef, peerSubject });
        expect(afterRace).toMatchObject({ active: false, grantVersion: 5, grantState: "revoked" });
        const gNoVerAfterRace = await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "full", allowScopeUpdate: true,
        });
        expect(gNoVerAfterRace).toMatchObject({ error: "stale_grant_version" });

        // 8. workspace.createWebInvite (films vs full), fail-closed validation, & revokeWebInvite MySQL 实测
        const [beforeHandoffs] = await db.execute<mysql.RowDataPacket[]>("SELECT COUNT(*) AS n FROM story_mailbox_handoffs");
        for (const badCmd of [
          { op: "createWebInvite", ref: storyRef, mode: "edit", requestId: randomUUID() },
          { op: "createWebInvite", ref: storyRef, scopeKind: "full", requestId: randomUUID() },
          { op: "createWebInvite", ref: storyRef, mode: "edit", scopeKind: "full", requireApproval: true, requestId: randomUUID() },
        ]) {
          const rejected = await run({ action: "workspace", subject: ownerSubject, command: badCmd });
          expect(rejected.status).toBe("invalid");
        }
        const [afterBadHandoffs] = await db.execute<mysql.RowDataPacket[]>("SELECT COUNT(*) AS n FROM story_mailbox_handoffs");
        expect(Number(afterBadHandoffs[0].n)).toBe(Number(beforeHandoffs[0].n));
        const wsFilmInvite = await run({
          action: "workspace", subject: ownerSubject,
          command: { op: "createWebInvite", ref: storyRef, mode: "edit", scopeKind: "films", filmExportedAts: [film1At], requestId: randomUUID() },
        });
        expect(wsFilmInvite).toMatchObject({ status: "ok", mode: "edit", scopeKind: "films", hasVideoAccess: false, hasRawMaterialAccess: false });
        expect(String(wsFilmInvite.url)).toMatch(/^https:\/\/[^/]+\/collaborate\//);
        const wsFullInvite = await run({
          action: "workspace", subject: ownerSubject,
          command: { op: "createWebInvite", ref: storyRef, mode: "view", scopeKind: "full", requestId: randomUUID() },
        });
        expect(wsFullInvite).toMatchObject({ status: "ok", mode: "view", scopeKind: "full" });
        const joined = await run({
          action: "joinCollaboration", userId: lateId, id: wsFilmInvite.id,
          proof: String(wsFilmInvite.path).split("/").at(-1)!,
        });
        expect(joined.storyId).toBeGreaterThan(0);
        const clip = { action: "startReceivedFilm", userId: lateId, storyId: joined.storyId, exportedAt: film1At };
        const startAt = Date.now() + 500;
        const starts = await Promise.all([run({...clip, startAt}), run({...clip, startAt})]);
        expect(starts).toEqual([{storyId:joined.storyId}, {storyId:joined.storyId}]);
        for (const table of ["video_takes", "story_timelines", "video_timeline_selections"]) {
          const [rows] = await db.execute<mysql.RowDataPacket[]>(`SELECT id FROM ${table} WHERE storyId = ? AND userId = ?`, [joined.storyId, lateId]);
          expect(rows).toHaveLength(1);
        }
        // Send an explicit export from the copy. Race two owners' sessions, then
        // retry against the refreshed version and finally against a revoked grant.
        const { mailboxDigest } = await import("../repositories/storyMailboxPackage");
        const sentAt = Date.now();
        const key = `export-${joined.storyId}-${sentAt}.mp4`;
        const videoUrl = "/api/videos/" + key;
        await copyFile(path.join(videoDir, takeKey), path.join(videoDir, key));
        await db.execute(
          "UPDATE stories SET body=JSON_SET(body,'$.latestTimelineExport',CAST(? AS JSON)) WHERE id=? AND userId=?",
          [JSON.stringify({ videoUrl, durationSec: 2, createdAt: sentAt,
            shotRanges: [{shotNo:1,shotId:"cut",startMs:0,endMs:2000}] }), joined.storyId, lateId]
        );
        const sending = { userId: lateId, peerId: ownerId, storyId: joined.storyId,
          selection: {version:1, keys:["export:" + mailboxDigest(["timeline",videoUrl])]} };
        const draft = await run({...sending, action:"preview"});
        expect(draft.fingerprint).toBeTruthy();
        const sent = await run({...sending, action:"send", requestId:randomUUID(), fingerprint:draft.fingerprint});
        expect(sent).not.toHaveProperty("error");
        const workspace = (op:string, fields:Record<string,unknown> = {}, startAt?:number) =>
          run({ action:"workspace", subject:ownerSubject, command:{op,ref:storyRef,...fields}, startAt });
        const updates = await workspace("updates");
        const track = updates.tracks.find((t: {clips:{id:string}[]}) =>
          t.clips.some(c => c.id.startsWith("returned-film:")));
        expect(track).toBeDefined();
        const cut = track.clips.find((c: {id: string}) => c.id.startsWith("returned-film:"));
        const place = { threadId:track.id, clipId:cut.id, revision:cut.revision, version:updates.version };
        const raceAt = Date.now()+1500;
        const race = await Promise.all([workspace("place",place,raceAt),workspace("place",place,raceAt)]);
        const accepted = race.find(r=>r.status==="ok");
        expect(accepted).toMatchObject({version:updates.version+1});
        expect(race.map(r => r.status).sort()).toEqual(["conflict", "ok"]);
        const retry = {...place, version:(await workspace("updates")).version};
        expect(await workspace("place",retry)).toEqual(accepted);
        const [owned] = await db.execute<mysql.RowDataPacket[]>(
          "SELECT id FROM video_takes WHERE storyId=? AND userId=? AND model='collaboration' ORDER BY id",
          [storyId,ownerId]);
        expect(owned.map(t=>t.id)).toEqual([returnedTakes[0].id,accepted.takeId]);
        const [timeline] = await db.execute<mysql.RowDataPacket[]>(
          "SELECT version,items FROM story_timelines WHERE storyId=? AND userId=?", [storyId,ownerId]);
        expect(timeline[0].version).toBe(accepted.version);
        expect(timeline[0].items.items[0].visualClips).toMatchObject([{takeId:accepted.takeId}]);
        const wsRevoke = await run({
          action: "workspace", subject: ownerSubject,
          command: { op: "revokeWebInvite", ref: storyRef, inviteId: wsFilmInvite.id },
        });
        expect(wsRevoke).toMatchObject({ status: "ok", id: wsFilmInvite.id, alreadyRevoked: false });
        expect(await workspace("place", retry)).toMatchObject({ error: "NOT_FOUND" });
        const [afterRevoke] = await db.execute<mysql.RowDataPacket[]>(
          "SELECT version,items FROM story_timelines WHERE storyId=? AND userId=?", [storyId, ownerId]);
        expect(afterRevoke).toEqual(timeline);
        expect(await run(clip)).toMatchObject({ error: "NOT_FOUND" });
        const wsRevokeAgain = await run({
          action: "workspace", subject: ownerSubject,
          command: { op: "revokeWebInvite", ref: storyRef, inviteId: wsFilmInvite.id },
        });
        expect(wsRevokeAgain).toMatchObject({ status: "ok", id: wsFilmInvite.id, alreadyRevoked: true });
        const wsRevokeMissing = await run({
          action: "workspace", subject: ownerSubject,
          command: { op: "revokeWebInvite", ref: storyRef, inviteId: randomUUID() },
        });
        expect(wsRevokeMissing).toMatchObject({ status: "invalid", error: "invite_not_found" });
        const wsJoinAfterRevoke = await run({
          action: "joinCollaboration", userId: qrPeerId,
          id: wsFilmInvite.id, proof: String(wsFilmInvite.path).split("/").at(-1)!,
        });
        expect(wsJoinAfterRevoke).toHaveProperty("error");

        // 9. relationId !== peopleInvitationId 精准撤销（不误伤共用 QR 另一协作者）与待登录 peerSubject 一致性
        const qrPeerRelId = "c".repeat(64);
        const qrPeerRevoke = await run({
          action: "peopleRevoke", subject: ownerSubject, storyRef, peerSubject: qrPeerSubject,
          invitationId: qrPeerRelId, grantVersion: 1, reason: "revoked",
        });
        expect(qrPeerRevoke).toMatchObject({ status: "ok", alreadyRevoked: false, revokedThreads: 1, grantVersion: 1 });
        const qrPeerAfter = await run({ action: "peopleInspect", subject: ownerSubject, storyRef, peerSubject: qrPeerSubject });
        expect(qrPeerAfter).toMatchObject({ active: false, grantVersion: 1, grantState: "revoked" });

        // 重授并验证不匹配 invitationId 的撤权同样真正生效
        await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject,
          invitationId: invId, invitationStatus: "approved", role: "author",
          scopeKind: "chapters", chapterIds: [ch1Id], allowScopeUpdate: true, grantVersion: 6,
        });
        const peerMismatchRev = await run({
          action: "peopleRevoke", subject: ownerSubject, storyRef, peerSubject,
          invitationId: "f".repeat(64), grantVersion: 7, reason: "revoked",
        });
        expect(peerMismatchRev).toMatchObject({ status: "ok", alreadyRevoked: false, revokedThreads: 1, grantVersion: 7 });

        // 待登录协作者在 MySQL 下整书 peopleInspect 返回真实 peerSubject
        const pendingSub = `shiguang:${"7".repeat(64)}`;
        await run({
          action: "peopleSync", subject: ownerSubject, storyRef, peerSubject: pendingSub,
          invitationId: "8".repeat(64), invitationStatus: "approved", role: "author",
          scopeKind: "chapters", chapterIds: [ch1Id], grantVersion: 1,
        });
        const listWithPending = await run({ action: "peopleInspect", subject: ownerSubject, storyRef });
        expect(listWithPending.collaborators.find((c: any) => c.state === "pending_web_login")?.peerSubject).toBe(pendingSub);
      } finally {
        await db.end();
      }
    });
  }, 120_000);
});
