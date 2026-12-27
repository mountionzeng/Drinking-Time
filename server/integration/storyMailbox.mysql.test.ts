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
          clips: [{ id: "primary:paper", shotNo: 1, startFrame: 30, durationFrames: 120, change: "updated", revision: expect.any(String) }],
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
        expect(archived.tracks[0].clips[0]).toEqual({ id: "primary:paper", shotNo: 1, startFrame: 30, durationFrames: 120, change: "updated" });
      } finally {
        await db.end();
      }
    });
  }, 60_000);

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
});
