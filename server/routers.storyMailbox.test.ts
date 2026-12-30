import * as mailboxVideo from "./services/storyMailboxVideo";
import { localVideoDir } from "./services/videoMedia";
import sharp from "sharp";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import * as s from "../drizzle/schema";
import { storyMailboxRouter } from "./routers/storyMailbox";
import { createStory } from "./repositories/stories";
import { getStoryById, updateStoryBodyIfRevision } from "./repositories/stories";
import { readStoryMemory } from "./repositories/storyMemoryDocument";
import {
  getDb,
  memoryState,
  resetMemoryStateForTesting,
} from "./repositories/runtime";
import { mailboxContactId } from "./repositories/storyMailbox";
import {
  captureMailboxPackage,
  mailboxDigest,
} from "./repositories/storyMailboxPackage";
import { resolveManagedAudioPath } from "./services/audioMedia";
import {
  emptyPublishingDraftState,
  upsertPublishingPlatformDraft,
} from "../shared/publishingDraft";
import { ENV } from "./_core/env";
import { DEFAULT_TIMELINE_TRANSFORM } from "../shared/storyMaterial";
const api = (id: number) =>
  storyMailboxRouter.createCaller({
    user: { id, name: id === 1 ? "林" : "岱" },
    req: {},
    res: {},
  } as TrpcContext);
const at = new Date("2026-11-13T10:00:00Z");
let dir: string;
beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "");
  dir = await mkdtemp(path.join(tmpdir(), "mailbox-test-"));
  vi.stubEnv("LOCAL_AUDIO_DIR", dir);
  resetMemoryStateForTesting();
  await getDb();
  vi.spyOn(ENV, "cookieSecret", "get").mockReturnValue(
    "mailbox-test-cookie-secret-32-characters"
  );
  vi.spyOn(ENV, "localImageDir", "get").mockReturnValue(
    path.join(dir, "images")
  );
  memoryState.users.push(
    ...[1, 2, 3].map(
      id =>
        ({ id, name: id === 1 ? "林" : id === 2 ? "岱" : "第三人" }) as s.User
    )
  );
  // A prior explicit connection, as created by the accepted share-link flow.
  memoryState.storyMailboxContacts.push(
    { id: randomUUID(), ownerId: 1, peerId: 2, removedAt: null },
    { id: randomUUID(), ownerId: 2, peerId: 1, removedAt: null }
  );
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});
function blocks(body: string): s.StoryChapter["blocks"] {
  return {
    body,
    blockIds: ["line"],
    containsAiText: false,
    settings: null,
    coverKey: null,
    bodyTextureKey: null,
    images: {},
    illustrations: [],
  };
}

it("shares selected Markdown in immutable versions, applies updates only after acceptance, and keeps both private memories independent", async () => {
  const alice = api(1);
  const bob = api(2);
  const aid = mailboxContactId(1, 2);
  const bid = mailboxContactId(2, 1);
  const { id } = await createStory({ userId: 1, title: "满城 · 测试", body: {
    _revision: 1, messages: [{ role: "user", content: "A 的私人对话" }],
  } });
  const initial = { storyId: id, contactId: aid, requestId: randomUUID(), markdown: "## 书页\n合影从左往右看。" };
  const first = await alice.publishMemory(initial);
  expect(first.version).toBe(1);
  expect(await alice.publishMemory(initial)).toEqual(first);
  const firstLetter = (await bob.history({ contactId: bid })).entries[0];
  expect(firstLetter.changes[0].kind).toBe("storyMemory");
  expect((await bob.memoryVersion({ entryId: firstLetter.id })).markdown).toBe(initial.markdown);
  await expect(api(3).memoryVersion({ entryId: firstLetter.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  const { id: existingBobStory } = await createStory({ userId: 2, title: "B 的既有故事", body: { _revision: 1 } });
  await expect(bob.receive({ entryId: firstLetter.id, targetStoryId: id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  const { storyId: copyId } = await bob.receive({ entryId: firstLetter.id, targetStoryId: existingBobStory });
  expect(copyId).toBe(existingBobStory);
  const copy = (await getStoryById(copyId, 2))!;
  const bMarkdown = async () => readStoryMemory((await getStoryById(copyId, 2))!);
  expect(await bMarkdown()).toContain(initial.markdown.replace("\n", "\n  "));
  expect(await bMarkdown()).not.toContain("A 的私人对话");
  await updateStoryBodyIfRevision({ id: copyId, userId: 2, expectedRevision: 1,
    body: { ...(copy.body as object), _revision: 2, messages: [{ role: "user", content: "B 的私有决定" }] } });
  await updateStoryBodyIfRevision({ id, userId: 1, expectedRevision: 1,
    body: { _revision: 2, messages: [{ role: "user", content: "A 改了私人意图" }] } });
  expect(await bob.refresh({ threadId: first.threadId })).toEqual({ added: 0 });
  expect((await alice.history({ contactId: aid })).entries).toHaveLength(1);
  const update = { contactId: aid, storyId: id, threadId: first.threadId, expectedVersion: 1,
    markdown: "## 书页\n合影先从右边的彭正谟看起。", };
  expect((await alice.publishMemory(update)).version).toBe(2);
  expect((await alice.publishMemory(update)).version).toBe(2);
  await expect(alice.publishMemory({ ...update, markdown: "并行误覆盖" })).rejects.toMatchObject({ code: "CONFLICT" });
  const inbox = await bob.history({ contactId: bid });
  expect(inbox.entries).toHaveLength(2);
  expect(inbox.entries[0]).toMatchObject({ kind: "updated", unread: true });
  const updateId = inbox.entries[0].id;
  expect(await bob.memoryVersion({ entryId: updateId })).toMatchObject({
    version: 2, added: ["合影先从右边的彭正谟看起。"], removed: ["合影从左往右看。"],
  });
  expect(await bMarkdown()).not.toContain("右边的彭正谟");
  expect((await bob.receive({ entryId: updateId })).storyId).toBe(copyId);
  expect(await bMarkdown()).toContain("右边的彭正谟");
  expect(await bMarkdown()).toContain("B 的私有决定");
  expect(await bMarkdown()).not.toMatch(/从左往右看|A 改了私人意图/);
  expect((await bob.memoryVersion({ entryId: firstLetter.id })).markdown).toBe(initial.markdown);
  expect(await alice.refresh({ threadId: first.threadId })).toEqual({ added: 0 });
  expect(JSON.stringify(await alice.history({ contactId: aid }))).not.toContain("B 的私有决定");
  await bob.removeContact({ contactId: bid });
  await expect(alice.publishMemory({ ...update, expectedVersion: 2, markdown: "更新三" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect((await bob.memoryVersion({ entryId: firstLetter.id })).version).toBe(1);
});
async function story(owner = 1) {
  const publishing = upsertPublishingPlatformDraft(
    emptyPublishingDraftState(),
    {
      platform: "xiaohongshu",
      content: { title: "纸船", body: "旧正文", tags: [] },
      now: 1,
    }
  );
  const { id } = await createStory({
    userId: owner,
    title: "纸船",
    body: {
      publishing,
      memory: { secret: "private-memory" },
      chatHistory: [{ content: "private-chat" }],
    },
  });
  memoryState.storyChapters.push({
    id: 101,
    storyId: id,
    userId: owner,
    position: 0,
    title: "第一章",
    blocks: blocks("最新保存的文字"),
    layout: null,
    version: 2,
    createdAt: at,
    updatedAt: at,
  });
  memoryState.storyChapterVersions.push({
    id: 301,
    chapterId: 101,
    userId: owner,
    version: 1,
    title: "旧章",
    blocks: blocks("旧章正文"),
    layout: null,
    reason: "save",
    createdAt: at,
  });
  return id;
}
async function send(storyId: number, note = "") {
  const preview = await api(1).preview({ storyId });
  const input = {
    storyId,
    note,
    fingerprint: preview.fingerprint,
    contactId: mailboxContactId(1, 2),
    requestId: randomUUID(),
  };
  const sent = await api(1).send(input);
  const history = await api(2).history({ contactId: mailboxContactId(2, 1) });
  return { input, sent, entry: history.entries[0] };
}
async function completeStory() {
  const id = await story();
  const image: s.GeneratedImage = {
    id: 401,
    storyId: id,
    userId: 1,
    projectId: null,
    shotNo: "SH01",
    shotIdentity: "shot-one",
    imageKey: "images/boat.webp",
    imageUrl: "/api/images/boat.webp",
    prompt: "private-prompt",
    promptCompilationId: 88,
    generationType: "generate",
    parentImageId: null,
    isCurrent: true,
    maskKey: null,
    createdAt: at,
  };
  const video: s.VideoTake = {
    id: 501,
    storyId: id,
    userId: 1,
    stableShotId: "shot-one",
    sourceImageId: 401,
    status: "available",
    promptCompilationId: 88,
    taskId: "private-task",
    provider: "302",
    model: "video",
    prompt: "private-prompt",
    subtitle: null,
    durationSec: 4,
    aspectRatio: "16:9",
    videoKey: "take-501.mp4",
    videoUrl: "/api/videos/take-501.mp4",
    errorMessage: null,
    parameterSnapshot: { credential: "private-key" },
    idempotencyKey: "private-idempotency",
    extractionCapability: "available",
    createdAt: at,
    updatedAt: at,
  };
  const range: s.VideoTakeRange = {
    id: 601,
    takeId: 501,
    storyId: id,
    userId: 1,
    stableShotId: "shot-one",
    startSec: 1,
    endSec: 3,
    label: "片段",
    source: "manual",
    createdAt: at,
    updatedAt: at,
  };
  memoryState.generatedImages.push(image);
  memoryState.videoTakes.push(video);
  memoryState.videoTakeRanges.push(range);
  memoryState.videoTimelineSelections.push({
    id: 701,
    storyId: id,
    userId: 1,
    stableShotId: "shot-one",
    takeId: 501,
    rangeId: 601,
    selectionType: "range",
    createdAt: at,
    updatedAt: at,
  });
  const key = "a".repeat(32);
  await writeFile(resolveManagedAudioPath(key), "test audio bytes");
  memoryState.storyAudioAssets.push({
    id: 801,
    storyId: id,
    userId: 1,
    storageKey: key,
    displayName: "旁白",
    mediaKind: "narration",
    sourceKind: "local-upload",
    sourceKey: "private-source",
    checksum: "b".repeat(64),
    status: "ready",
    failureReason: null,
    durationFrames: 120,
    durationSeconds: 4,
    sampleRate: 48000,
    channels: 2,
    codecName: "mp3",
    formatName: "mp3",
    provenance: { secret: "private-receipt" },
    createdAt: at,
    updatedAt: at,
  });
  const timeline = {
    items: [
      {
        stableShotId: "shot-one",
        included: true,
        position: 0,
        plannedDurationMs: 4000,
        durationFrames: 120,
        timelineStartFrame: 15,
        visualLayer: 2,
        imageTransforms: { 401: { zoom: 1.4 } },
        primaryVideoEdit: {
          takeId: 501,
          sourceStartSec: 1,
          sourceEndSec: 3,
          effects: {
            playbackRate: 1.5,
            reverse: true,
            volume: 0.4,
            muted: false,
          },
        },
        visualClips: [
          {
            id: "clip",
            takeId: 501,
            rangeId: 601,
            offsetMs: 500,
            durationMs: 2000,
          },
        ],
        imageClips: [
          {
            id: "still",
            imageId: 401,
            durationFrames: 1,
            composition: { opacity: 0.4, fadeInFrames: 3, fadeOutFrames: 4 },
          },
        ],
        anchors: [{ id: "anchor", sourceId: "image-401", timelineFrame: 20 }],
      },
    ],
    visualLayerState: { count: 3, hidden: [1] },
    subtitleTracks: {
      tracks: [
        {
          id: "sub",
          cues: [
            { id: "cue", text: "船来了", startFrame: 30, durationFrames: 60 },
          ],
        },
      ],
    },
    audioTracks: {
      tracks: [
        {
          kind: "narration",
          clips: [
            {
              id: "voice",
              assetId: 801,
              sourceInFrame: 5,
              sourceOutFrame: 90,
              timelineStartFrame: 12,
              gain: 0.4,
              fadeInFrames: 3,
              fadeOutFrames: 4,
            },
          ],
        },
      ],
    },
  };
  memoryState.storyTimelines.push({
    id: 901,
    storyId: id,
    userId: 1,
    version: 5,
    items: timeline,
    createdAt: at,
    updatedAt: at,
  });
  const row = memoryState.stories.find(r => r.id === id)!;
  row.body = {
    ...(row.body as object),
    shots: [
      {
        stableShotId: "shot-one",
        shotNo: 1,
        subject: "纸船",
        sourceCardContent: "private-card",
      },
    ],
    videoWorkflow: {
      schemaVersion: 1,
      versions: [1, 2].map(n => ({
        id: `video-${n}`,
        number: n,
        name: `影片 V${n}`,
        createdAt: n,
        author: { userId: 1, name: "林" },
        confirmedBy: { userId: 1, name: "林" },
        material: {
          storyId: id,
          timeline: {
            storyId: id,
            version: 5,
            items: timeline.items,
            extensions: {
              audioTracks: timeline.audioTracks,
              subtitleTracks: timeline.subtitleTracks,
            },
          },
          shots: [
            {
              currentImage: image,
              currentVideo: video,
              videoTakes: [{ ...video, ranges: [range] }],
            },
          ],
        },
        shots: [],
        exports: [
          {
            id: `export-${n}`,
            createdAt: n,
            actor: { userId: 1, name: "林" },
            status: "ready",
            videoUrl: `/api/videos/export-${id}-${n}.mp4`,
            aspectRatio: "16:9",
          },
        ],
      })),
    },
  };
  await mkdir(localVideoDir(), { recursive: true });
  for (const file of [
    "take-501.mp4",
    `export-${id}-1.mp4`,
    `export-${id}-2.mp4`,
  ])
    await writeFile(path.join(localVideoDir(), file), `test video ${file}`);
  return id;
}
describe("private full-story mailbox", () => {
  it("sends saved text only, preserves chapter versions, and never transfers private context", async () => {
    const id = await story(),
      source = structuredClone(memoryState.stories[0]);
    const { entry, sent } = await send(id, "加了第二段");
    expect(entry.inventory).toMatchObject({
      chapters: 1,
      images: 0,
      videos: 0,
      timelineItems: 0,
      chapterVersions: 1,
    });
    expect(entry.authorName).toBe("林");
    expect(JSON.stringify(entry)).not.toMatch(
      /userId|senderId|private|snapshot/
    );
    const received = await api(2).receive({ entryId: entry.id });
    const copy = memoryState.stories.find(s => s.id === received.storyId)!;
    expect(JSON.stringify(copy.body)).not.toMatch(
      /private-memory|private-chat/
    );
    expect(JSON.stringify(copy.body)).toContain("最新保存的文字");
    expect(
      memoryState.storyChapterVersions.find(v => v.userId === 2)?.blocks.body
    ).toBe("旧章正文");
    expect(memoryState.stories[0]).toEqual(source);
    expect(await api(1).refresh({ threadId: sent.threadId })).toEqual({
      added: 0,
    });
  });
  it("retains complete media, all versions and exact edit geometry with new owned IDs", async () => {
    const id = await completeStory();
    const original = structuredClone(memoryState.storyTimelines[0]);
    const { entry } = await send(id);
    expect(entry.inventory).toMatchObject({
      images: 1,
      videos: 1,
      audio: 1,
      timelineItems: 1,
      videoVersions: 2,
      exports: 2,
    });
    // Sender deletion cannot remove the retained attachment.
    await rm(resolveManagedAudioPath("a".repeat(32)));
    const received = await api(2).receive({ entryId: entry.id });
    const timeline = memoryState.storyTimelines.find(
      t => t.storyId === received.storyId
    )!;
    const image = memoryState.generatedImages.find(
      i => i.storyId === received.storyId
    )!;
    const video = memoryState.videoTakes.find(
      v => v.storyId === received.storyId
    )!;
    const audio = memoryState.storyAudioAssets.find(
      a => a.storyId === received.storyId
    )!;
    const items = timeline.items as typeof original.items & any;
    expect(items.items[0]).toMatchObject({
      durationFrames: 120,
      timelineStartFrame: 15,
      visualLayer: 2,
      primaryVideoEdit: {
        takeId: video.id,
        sourceStartSec: 1,
        sourceEndSec: 3,
        effects: { playbackRate: 1.5, reverse: true },
      },
      imageTransforms: { [image.id]: { zoom: 1.4 } },
    });
    expect(items.items[0].anchors[0].sourceId).toBe(`image-${image.id}`);
    expect(items.audioTracks.tracks[0].clips[0]).toMatchObject({
      assetId: audio.id,
      sourceInFrame: 5,
      fadeOutFrames: 4,
    });
    expect(items.subtitleTracks).toEqual(
      (original.items as any).subtitleTracks
    );
    expect(
      await readFile(resolveManagedAudioPath(audio.storageKey), "utf8")
    ).toBe("test audio bytes");
    const body = memoryState.stories.find(s => s.id === received.storyId)!
      .body as any;
    expect(body.videoWorkflow.versions).toHaveLength(2);
    expect(video.videoKey).toBe(`take-${video.id}.mp4`);
    expect(
      await readFile(path.join(localVideoDir(), video.videoKey!), "utf8")
    ).toBe("test video take-501.mp4");
    expect(body.videoWorkflow.versions[0].exports[0].videoUrl).toBe(
      `/api/videos/export-${received.storyId}-1.mp4`
    );
    expect(
      await readFile(
        path.join(localVideoDir(), `export-${received.storyId}-1.mp4`),
        "utf8"
      )
    ).toContain("test video");
    expect(body.videoWorkflow.versions[0].author).toEqual({
      userId: 0,
      name: "林",
    });
    expect(JSON.stringify(body)).not.toMatch(
      /private-(prompt|task|key|receipt|card|idempotency)/
    );
    expect(memoryState.storyTimelines[0]).toEqual(original);
  });
  it("keeps the other participant's history and later changes when the recipient trashes their copy", async () => {
    const { trashMemoryStory } = await import("./repositories/memorySpace");
    const id = await story();
    const { entry, sent } = await send(id);
    const bob = api(2);
    const copy = await bob.receive({ entryId: entry.id });
    const contactId = mailboxContactId(2, 1);
    const previous = (await bob.history({ contactId })).entries.map(letter => letter.id);
    await trashMemoryStory(2, copy.storyId);
    expect(await getStoryById(copy.storyId, 2)).toBeNull();
    expect(await getStoryById(id, 1)).not.toBeNull();
    const chapter = memoryState.storyChapters.find(item => item.storyId === id)!;
    chapter.blocks.body = "作者在朋友收起副本后修改了正文";
    await bob.refresh({ threadId: sent.threadId });
    const history = await bob.history({ contactId });
    expect(history.entries.map(letter => letter.id)).toEqual(expect.arrayContaining(previous));
    expect(history.entries[0]).toMatchObject({ mine: false, kind: "updated", authorName: "林",
      changes: expect.arrayContaining([expect.objectContaining({ kind: "text", updated: 1 })]) });
    expect(await getStoryById(copy.storyId, 2)).toBeNull();
  });
  it("attributes saved edits, avoids count-only diffs, and stops future updates after removal", async () => {
    const { entry, sent } = await send(await story());
    const received = await api(2).receive({ entryId: entry.id });
    const chapter = memoryState.storyChapters.find(
      c => c.storyId === received.storyId
    )!;
    chapter.blocks.body = "岱补写了结尾";
    await api(1).refresh({ threadId: sent.threadId });
    const history = await api(1).history({ contactId: mailboxContactId(1, 2) });
    expect(history.entries[0]).toMatchObject({ authorName: "岱", mine: false });
    expect(await api(1).refresh({ threadId: sent.threadId })).toEqual({
      added: 0,
    });
    const count = memoryState.storyMailboxEntries.length;
    await api(1).removeContact({ contactId: mailboxContactId(1, 2) });
    chapter.blocks.body = "删除联系之后的新结尾";
    await expect(
      api(2).refresh({ threadId: sent.threadId })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(memoryState.storyMailboxEntries).toHaveLength(count);
    expect(await api(2).receive({ entryId: entry.id })).toEqual({
      storyId: received.storyId,
      repeated: true,
    });
    expect(
      memoryState.stories.find(s => s.id === received.storyId)
    ).toBeTruthy();
  });
  it("rejects strangers and foreign stories, envelopes and refreshes", async () => {
    const id = await story();
    const { entry, sent } = await send(id);
    await expect(api(3).receive({ entryId: entry.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      api(3).refresh({ threadId: sent.threadId })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      api(3).history({ contactId: mailboxContactId(1, 2) })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(api(2).preview({ storyId: id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      api(1).send({
        storyId: id,
        contactId: mailboxContactId(1, 3),
        requestId: randomUUID(),
        fingerprint: "a".repeat(64),
        note: "",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("deduplicates concurrent sends/receipts, binds retries, and rejects stale previews", async () => {
    const id = await story();
    const preview = await api(1).preview({ storyId: id });
    const input = {
      storyId: id,
      contactId: mailboxContactId(1, 2),
      requestId: randomUUID(),
      fingerprint: preview.fingerprint,
      note: "hello",
    };
    await Promise.all([api(1).send(input), api(1).send(input)]);
    expect(memoryState.storyMailboxEntries).toHaveLength(1);
    await expect(
      api(1).send({ ...input, note: "different" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const entryId = memoryState.storyMailboxEntries[0].id;
    const copies = await Promise.all([
      api(2).receive({ entryId }),
      api(2).receive({ entryId }),
    ]);
    expect(copies[0].storyId).toBe(copies[1].storyId);
    expect(memoryState.stories).toHaveLength(2);
    memoryState.storyChapters[0].blocks.body = "another edit";
    await expect(
      api(1).send({ ...input, requestId: randomUUID() })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rejects missing assets without partial copies or false success", async () => {
    const id = await completeStory();
    memoryState.videoTakes = [];
    await expect(api(1).preview({ storyId: id })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(memoryState.storyMailboxEntries).toHaveLength(0);
    expect(memoryState.stories).toHaveLength(1);
  });
  it("enforces capacity for recipients and receipts without losing prior work", async () => {
    const id = await story();
    const { entry } = await send(id);
    const original = memoryState.storyMailboxEntries[0];
    for (let n = 1; n < 500; n++)
      memoryState.storyMailboxEntries.push({
        ...structuredClone(original),
        id: randomUUID(),
      });
    await expect(api(2).receive({ entryId: entry.id })).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
    });
    expect(memoryState.stories).toHaveLength(1);
    expect(memoryState.storyMailboxEntries).toHaveLength(500);
    expect(memoryState.storyMailboxEntries[0].receivedStoryId).toBeNull();
    const thread = memoryState.storyMailboxThreads[0];
    for (let n = 1; n < 200; n++)
      memoryState.storyMailboxThreads.push({
        ...thread,
        id: randomUUID(),
        senderId: 3,
      });
    await expect(send(id)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(memoryState.storyMailboxThreads).toHaveLength(200);
  });
  it("uses canonical fingerprints after JSON persistence", async () => {
    const pkg = await captureMailboxPackage(await story(), 1);
    expect(mailboxDigest(pkg)).toBe(
      mailboxDigest(JSON.parse(JSON.stringify(pkg)))
    );
    expect(mailboxDigest({ a: 1, b: 2 })).toBe(mailboxDigest({ b: 2, a: 1 }));
  });
  it("marks only observed letters read and paginates without dropping history", async () => {
    const id = await story();
    for (let n = 0; n < 32; n++) await send(id, `Message ${n}`);
    const first = await api(2).history({ contactId: mailboxContactId(2, 1) });
    expect(first.entries).toHaveLength(30);
    expect(first.nextCursor).not.toBeNull();
    await api(2).markRead({
      contactId: mailboxContactId(2, 1),
      entryIds: first.entries.map(e => e.id),
    });
    expect((await api(2).contacts())[0].unread).toBe(2);
    const rest = await api(2).history({
      contactId: mailboxContactId(2, 1),
      cursor: first.nextCursor!,
    });
    expect(rest.entries).toHaveLength(2);
    expect(rest.nextCursor).toBeNull();
    expect(
      new Set([...first.entries, ...rest.entries].map(e => e.id)).size
    ).toBe(32);
  });
  it("rolls back an incomplete receipt and allows a retry with the same envelope", async () => {
    const id = await completeStory(),
      { entry } = await send(id);
    const saved = memoryState.storyMailboxEntries.find(e => e.id === entry.id)!;
    const audio = saved.snapshot.audio[0];
    const filename = resolveManagedAudioPath(audio.storageKey);
    const bytes = await readFile(filename);
    await rm(filename);
    await expect(api(2).receive({ entryId: entry.id })).rejects.toBeTruthy();
    expect(memoryState.stories).toHaveLength(1);
    expect(
      memoryState.storyMailboxEntries.find(e => e.id === entry.id)
        ?.receivedStoryId
    ).toBeNull();
    await writeFile(filename, bytes);
    expect(await api(2).receive({ entryId: entry.id })).toHaveProperty(
      "storyId"
    );
  });
  it("keeps image and audio assetId namespaces distinct inside film plans", async () => {
    const id = await completeStory(),
      row = memoryState.stories.find(s => s.id === id)!;
    (row.body as Record<string, unknown>).bookVideoRecords = [
      {
        id: "plan",
        versionId: "v",
        status: "adopted",
        layout: { body: "船", illustrations: [{ assetId: 401, after: null }] },
        preparedAudio: {
          version: 1,
          narration: { assetId: 801, sourceAssetId: 801 },
          music: [],
        },
      },
    ];
    memoryState.imageSignals.push({
      id: 1,
      userId: 1,
      storyId: id,
      imageId: 401,
      action: "swipe_right",
      metadata: { secret: "private-learning" },
      createdAt: at,
    });
    const { entry } = await send(id),
      copy = await api(2).receive({ entryId: entry.id });
    const target = memoryState.stories.find(s => s.id === copy.storyId)!
      .body as any;
    const image = memoryState.generatedImages.find(
        i => i.storyId === copy.storyId
      )!,
      audio = memoryState.storyAudioAssets.find(
        a => a.storyId === copy.storyId
      )!;
    expect(target.bookVideoRecords[0].layout.illustrations[0].assetId).toBe(
      image.id
    );
    expect(
      target.bookVideoRecords[0].preparedAudio.narration.sourceAssetId
    ).toBe(audio.id);
    expect(memoryState.imageSignals.find(i => i.userId === 2)).toMatchObject({
      imageId: image.id,
      action: "swipe_right",
      metadata: { source: "received-story" },
    });
  });
  it("never rolls back another writer's story when attachment staging fails", async () => {
    const id = await completeStory(),
      { entry } = await send(id);
    let unrelated = 0;
    vi.spyOn(mailboxVideo, "copyMailboxVideos").mockImplementationOnce(
      async () => {
        unrelated = (
          await createStory({
            userId: 3,
            title: "Concurrent independent story",
            body: {},
          })
        ).id;
        expect(memoryState.stories.filter(s => s.userId === 2)).toHaveLength(0);
        throw new Error("simulated attachment failure");
      }
    );
    await expect(api(2).receive({ entryId: entry.id })).rejects.toBeTruthy();
    expect(memoryState.stories.find(s => s.id === unrelated)?.title).toBe(
      "Concurrent independent story"
    );
    expect(memoryState.stories.filter(s => s.userId === 2)).toHaveLength(0);
  });
});

describe("fixed partial story sharing", () => {
  it("uses content identities for legacy prose and never shifts onto later private paragraphs", async () => {
    const id = await story();
    const chapter = memoryState.storyChapters[0];
    chapter.blocks.body = "Legacy shared\n\nPRIVATE LEGACY";
    chapter.blocks.blockIds = [];
    const parts = await api(1).parts({ storyId: id });
    const selection = {
      version: 1 as const,
      keys: [parts.find(p => p.label === "Legacy shared")!.key],
    };
    const preview = await api(1).preview({ storyId: id, selection });
    const result = await api(1).send({
      storyId: id,
      selection,
      fingerprint: preview.fingerprint,
      contactId: mailboxContactId(1, 2),
      requestId: randomUUID(),
    });
    chapter.blocks.body = "NEW PRIVATE\n\nLegacy shared\n\nPRIVATE LEGACY";
    await api(2).history({ contactId: mailboxContactId(2, 1) });
    expect(
      memoryState.storyMailboxEntries.filter(
        e => e.threadId === result.threadId
      )
    ).toHaveLength(1);
    chapter.blocks.body = "NEW PRIVATE\n\nCHANGED LEGACY\n\nPRIVATE LEGACY";
    await api(2).history({ contactId: mailboxContactId(2, 1) });
    const snapshots = memoryState.storyMailboxEntries.filter(
      e => e.threadId === result.threadId
    );
    expect(JSON.stringify(snapshots)).not.toContain("PRIVATE");
    expect(JSON.stringify(snapshots)).not.toContain("CHANGED LEGACY");
  });
  async function partial() {
    const id = await story();
    const chapter = memoryState.storyChapters[0];
    chapter.blocks.body = "Shared paragraph\n\nPRIVATE OTHER PARAGRAPH";
    chapter.blocks.blockIds = ["shared", "private"];
    const selection = { version: 1 as const, keys: [`paragraph:101:shared`] };
    const preview = await api(1).preview({ storyId: id, selection });
    const sent = await api(1).send({
      storyId: id,
      selection,
      fingerprint: preview.fingerprint,
      contactId: mailboxContactId(1, 2),
      requestId: randomUUID(),
    });
    return { id, chapter, selection, sent };
  }
  it("projects only selected prose, excluding private paragraphs, mirrors and old history", async () => {
    const { sent } = await partial();
    const snapshot = memoryState.storyMailboxEntries.find(
      e => e.threadId === sent.threadId
    )!.snapshot;
    expect(snapshot.chapters[0].blocks.body).toBe("Shared paragraph");
    expect(snapshot.chapterVersions).toEqual([]);
    expect(JSON.stringify(snapshot)).not.toContain("PRIVATE");
    expect(JSON.stringify(snapshot)).not.toContain("旧章正文");
    expect(JSON.stringify(snapshot)).not.toContain("旧正文");
    expect(snapshot.timeline).toBeNull();
  });
  it("ignores private edits and new paragraphs, but records changes to the same selected paragraph", async () => {
    const { chapter, sent } = await partial();
    chapter.blocks.body = "Shared paragraph\n\nPRIVATE CHANGED\n\nPRIVATE NEW";
    chapter.blocks.blockIds.push("new");
    chapter.version++;
    expect(await api(2).refresh({ threadId: sent.threadId })).toEqual({
      added: 0,
    });
    chapter.blocks.body = "Shared edit\n\nPRIVATE CHANGED\n\nPRIVATE NEW";
    expect(await api(2).refresh({ threadId: sent.threadId })).toEqual({
      added: 1,
    });
    const latest = memoryState.storyMailboxEntries.at(-1)!.snapshot;
    expect(latest.chapters[0].blocks.body).toBe("Shared edit");
    expect(JSON.stringify(latest)).not.toContain("PRIVATE");
  });
  it("keeps receiver additions private and remaps the selected scope when accepting a return", async () => {
    const { sent } = await partial();
    const first = memoryState.storyMailboxEntries[0];
    const received = await api(2).receive({ entryId: first.id });
    const copy = memoryState.storyChapters.find(
      c => c.storyId === received.storyId
    )!;
    copy.blocks.body = "Friend edit\n\nPRIVATE FRIEND NOTE";
    copy.blocks.blockIds.push("friend-private");
    expect(await api(1).refresh({ threadId: sent.threadId })).toEqual({
      added: 1,
    });
    const update = memoryState.storyMailboxEntries.at(-1)!;
    expect(update.snapshot.chapters[0].blocks.body).toBe("Friend edit");
    const back = await api(1).receive({ entryId: update.id });
    const returned = memoryState.storyChapters.find(
      c => c.storyId === back.storyId
    )!;
    returned.blocks.body = "Returned edit\n\nPRIVATE AGAIN";
    returned.blocks.blockIds.push("return-private");
    expect(await api(2).refresh({ threadId: sent.threadId })).toEqual({
      added: 1,
    });
    expect(
      JSON.stringify(memoryState.storyMailboxEntries.at(-1)!.snapshot)
    ).not.toContain("PRIVATE");
  });
  it("does not shift selection onto a neighbour after a paragraph is removed", async () => {
    const { chapter, sent } = await partial();
    chapter.blocks.body = "PRIVATE OTHER PARAGRAPH";
    chapter.blocks.blockIds = ["private"];
    await api(2).refresh({ threadId: sent.threadId });
    const latest = memoryState.storyMailboxEntries.at(-1)!.snapshot;
    expect(latest.chapters).toEqual([]);
    expect(JSON.stringify(latest)).not.toContain("PRIVATE");
  });
  it("rejects foreign or stale selections, empty selections and stale selected text", async () => {
    const { id, chapter, selection } = await partial();
    await expect(api(2).parts({ storyId: id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      api(1).preview({
        storyId: id,
        selection: { version: 1, keys: ["paragraph:999:shared"] },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      api(1).preview({ storyId: id, selection: { version: 1, keys: [] } })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const preview = await api(1).preview({ storyId: id, selection });
    chapter.blocks.body = "Changed after preview\n\nPRIVATE";
    await expect(
      api(1).send({
        storyId: id,
        selection,
        fingerprint: preview.fingerprint,
        contactId: mailboxContactId(1, 2),
        requestId: randomUUID(),
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("selects one video without including its private source image, timeline or versions", async () => {
    const id = await completeStory();
    const selection = { version: 1 as const, keys: ["video:501"] };
    const preview = await api(1).preview({ storyId: id, selection });
    expect(preview.inventory).toMatchObject({
      images: 0,
      videos: 1,
      chapters: 0,
      timelineItems: 0,
      bookVersions: 0,
    });
    await api(1).send({
      storyId: id,
      selection,
      fingerprint: preview.fingerprint,
      contactId: mailboxContactId(1, 2),
      requestId: randomUUID(),
    });
    const entry = memoryState.storyMailboxEntries.at(-1)!;
    expect(entry.snapshot.videos[0].sourceImageId).toBeNull();
    const result = await api(2).receive({ entryId: entry.id });
    const copy = await captureMailboxPackage(result.storyId, 2);
    expect(copy.videos).toHaveLength(1);
    expect(copy.images).toHaveLength(0);
    expect(copy.chapters).toHaveLength(0);
  });
  it("delivers a take with its editable book shot, pins its selection and checks the book again at send", async () => {
    const storyId = await completeStory();
    const source = memoryState.stories.find(s => s.id === storyId)!.body as { shots: Array<Record<string, unknown>> };
    source.shots[0].publishingVideo = { draftShotId: "book-shot-130-a", sourceModuleIds: ["130:a", "130:dirs"] };
    const directions = "画面：纸船贴着水面\n视频：缓慢推近\n音乐：一声钟响\n旁白：天亮了。";
    const text = "桥下\n" + directions + "\n![图片](/api/images/private.png)\n下一个镜头\n私人台词";
    const chapter = { id: 130, userId: 1, storyId, title: "河岸", position: 1, version: 1,
      blocks: { ...blocks(text), manuscriptKind: "storyboard" as const, writingStyle: [
        { id: "a", format: "shot" as const, parentId: null, collapsed: false },
        { id: "dirs", format: "text" as const, parentId: "a", collapsed: false, lineCount: 4 },
        { id: "image", format: "text" as const, parentId: "a", collapsed: false },
        { id: "b", format: "shot" as const, parentId: null, collapsed: false },
        { id: "private", format: "text" as const, parentId: "b", collapsed: false },
      ] }, layout: null, createdAt: at, updatedAt: at };
    memoryState.storyChapters.push(chapter);
    const alice = api(1), bob = api(2);
    const take = (await alice.parts({ storyId })).find(p => p.key === "video:501")!;
    expect(take.storyboardKey).toBeTruthy();
    const selection = { version: 1 as const, keys: [take.storyboardKey!] };
    expect((await alice.preview({ storyId, selection: { version: 1, keys: [take.key] } })).inventory.chapters).toBe(0);
    const preview = await alice.preview({ storyId, selection });
    expect(preview.inventory).toMatchObject({ chapters: 1, videos: 1, images: 0, timelineItems: 0 });
    const input = { storyId, selection, fingerprint: preview.fingerprint, contactId: mailboxContactId(1, 2), requestId: randomUUID() };
    chapter.blocks.body = text.replace("天亮了。", "天亮了吗？");
    await expect(alice.send(input)).rejects.toMatchObject({ code: "CONFLICT" });
    chapter.blocks.body = text;
    const sent = await alice.send(input);
    const entry = memoryState.storyMailboxEntries.at(-1)!;
    expect(JSON.stringify(entry.snapshot)).not.toMatch(/私人台词|private\.png|最新保存的文字/);
    const copy = await bob.receive({ entryId: entry.id });
    const { listChapters, saveChapterContent } = await import("./repositories/chapters");
    const [received] = await listChapters(copy.storyId, 2, "storyboard");
    expect(received.blocks.body).toBe("桥下\n" + directions);
    const { getBookWorkflow } = await import("./services/bookWorkflow");
    expect((await getBookWorkflow({ userId: 2, storyId: copy.storyId })).preferredKind).toBe("storyboard");
    expect(await listChapters(copy.storyId, 1, "storyboard")).toEqual([]);
    const edited = received.blocks.body.replace("一声钟响", "只留风声");
    await saveChapterContent({ id: received.id, userId: 2, expectedVersion: received.version, reason: "save",
      content: { blocks: { ...blocks(edited), manuscriptKind: "storyboard" } } });
    await alice.refresh({ threadId: sent.threadId });
    expect(memoryState.storyMailboxEntries.at(-1)?.snapshot.chapters[0]?.blocks.body).toBe(edited);
    expect(chapter.blocks.body).toBe(text);
    // A different chapter newly occupying the original module/shot number isn't part of this grant.
    chapter.id = 131;
    source.shots[0].publishingVideo = { draftShotId: "book-shot-131-a" };
    await alice.refresh({ threadId: sent.threadId });
    const authorEntries = memoryState.storyMailboxEntries.filter(e => e.senderId === 1);
    expect(authorEntries.at(-1)?.snapshot.videos).toHaveLength(1);
    expect(authorEntries.at(-1)?.snapshot.chapters).toHaveLength(0);
  });
  it("shares the rendered shot from the saved video edition even after the book has been revised", async () => {
    const storyId = await completeStory();
    const body = memoryState.stories.find(s => s.id === storyId)!.body as Record<string, any>;
    const origin = { trialId: "original", shotId: "paper", source: "作者" };
    const page = (writing: string, id: string) => ({ title: id, layout: null,
      blocks: { ...blocks(writing), manuscriptKind: "storyboard", shotTextOrigin: { ...origin, shotId: id } } });
    const manuscript = { id: "frozen", number: 1, kind: "storyboard", chapters: [page("随船入画", "paper"), page("PRIVATE：没有剪入", "dock")] };
    body.bookWorkflow = { schemaVersion: 1, revision: 2, current: { storyboard: "later" }, conversions: [], versions: [
      manuscript, { ...manuscript, id: "later", number: 2, chapters: [page("PRIVATE：新版倒着走", "paper")] }] };
    const film = body.videoWorkflow.versions[0];
    film.manuscriptSource = { id: "frozen", number: 1, kind: "storyboard" };
    film.shots = [{ stableShotId: "paper", shotNo: 1 }, { stableShotId: "dock", shotNo: 2 }];
    film.exports[0].durationSec = 1;
    film.exports[0].shotRanges = [{ shotNo: 1, startMs: 0, endMs: 1000 }];
    const part = (await api(1).parts({ storyId })).find(p => p.label === "export-1")!;
    const selection = { version: 1 as const, keys: [part.storyboardKey!] };
    const preview = await api(1).preview({ storyId, selection });
    await api(1).send({ storyId, selection, fingerprint: preview.fingerprint, contactId: mailboxContactId(1, 2), requestId: randomUUID() });
    const entry = memoryState.storyMailboxEntries.at(-1)!;
    expect(JSON.stringify(entry.snapshot)).not.toContain("PRIVATE");
    const copy = await api(2).receive({ entryId: entry.id });
    const pkg = await captureMailboxPackage(copy.storyId, 2);
    expect(pkg.chapters.map(c => c.blocks.body)).toEqual(["随船入画"]);
    expect((await api(2).parts({ storyId: copy.storyId })).find(p => p.label === "export-1")?.storyboardKey).toBeTruthy();
  });
});

it("joins from the same WeChat identity, retains finished video, and compares independently saved edits", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  const { createMailboxHandoff, confirmMailboxHandoff, shareNativeMailbox } = await import("./repositories/storyMailboxHandoff");
  const { executeNativeMailbox } = await import("./_core/storyMailboxNative");
  const { rememberStoryFinishedFilm } = await import("./repositories/storyFinishedFilm");
  const { saveChapterContent } = await import("./repositories/chapters");
  const alice = api(1), bob = api(2), other = api(3);
  const ownerSubject = `shiguang:${"a".repeat(64)}`, friendSubject = `shiguang:${"b".repeat(64)}`;
  memoryState.accountIdentities.push(
    { id: 1, userId: 2, provider: "wechat", subject: friendSubject, verifiedAt: at, createdAt: at, updatedAt: at },
    { id: 2, userId: 3, provider: "wechat", subject: `shiguang:${"c".repeat(64)}`, verifiedAt: at, createdAt: at, updatedAt: at },
  );
  const id = (await createStory({ userId: 1, title: "纸飞机", body: {
    shots: [
      { stableShotId: "paper", shotNo: 1, subject: "A paper airplane" },
      { stableShotId: "window", shotNo: 2, subject: "The window" },
    ],
    messages: [{ role: "user", content: "private thought" }],
  } })).id;
  memoryState.storyChapters.push({ id: 101, storyId: id, userId: 1, position: 0, title: "开场",
    blocks: blocks("飞机穿过窗边。"), layout: null, version: 1, createdAt: at, updatedAt: at });
  const untouchedShot = { stableShotId: "window", included: true, position: 1, timelineStartFrame: 180,
    durationFrames: 30, plannedDurationMs: 1000, transform: DEFAULT_TIMELINE_TRANSFORM };
  memoryState.storyTimelines.push({ id: 1, storyId: id, userId: 1, version: 5,
    items: [{ stableShotId: "paper", included: true, position: 0, timelineStartFrame: 30,
      durationFrames: 90, plannedDurationMs: 3000, transform: DEFAULT_TIMELINE_TRANSFORM }, untouchedShot],
    createdAt: at, updatedAt: at });
  const { updateStoryTimeline } = await import("./repositories/timelines");
  const take: s.VideoTake = {
    id: 501, storyId: id, userId: 1, stableShotId: "paper", sourceImageId: null, status: "available",
    promptCompilationId: null, taskId: null, provider: "302", model: "video", prompt: "", subtitle: null,
    durationSec: 5, aspectRatio: "16:9", videoKey: "take-501.mp4", videoUrl: "/api/videos/take-501.mp4",
    errorMessage: null, parameterSnapshot: null, idempotencyKey: null, extractionCapability: "available",
    createdAt: at, updatedAt: at,
  };
  const otherTake = { ...take, id: 502, stableShotId: "window", videoKey: "take-502.mp4", videoUrl: "/api/videos/take-502.mp4" };
  memoryState.videoTakes.push(take, otherTake);
  memoryState.videoTimelineSelections.push(...[take, otherTake].map((clip, index) => ({
    id: 701 + index, storyId: id, userId: 1, stableShotId: clip.stableShotId, takeId: clip.id, rangeId: null,
    selectionType: "full_take" as const, createdAt: at, updatedAt: at,
  })));
  const videoUrl = `/api/videos/export-${id}-${+at}.mp4`;
  await mkdir(localVideoDir(), { recursive: true });
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
    "testsrc2=s=96x64:r=30:d=5", "-an", "-c:v", "libx264", path.join(localVideoDir(), take.videoKey!)]);
  await writeFile(path.join(localVideoDir(), otherTake.videoKey), "window-shot");
  await writeFile(path.join(localVideoDir(), path.basename(videoUrl)), "paper-airplane");
  const shotRanges = [{ shotNo: 1, startMs: 1000, endMs: 3000, description: "纸飞机飞过窗边" }];
  await rememberStoryFinishedFilm(1, id, { videoUrl, durationSec: 3, createdAt: +at, shotRanges });
  const sharedSound: s.StoryAudioAsset = { id: 802, storyId: id, userId: 1, storageKey: "8".repeat(32), displayName: "旁白", mediaKind: "narration",
    sourceKind: "tts", sourceKey: null, checksum: null, status: "ready", failureReason: null, durationFrames: 60, durationSeconds: 2,
    sampleRate: 48000, channels: 1, codecName: "wav", formatName: "wav", provenance: null, createdAt: at, updatedAt: at };
  await writeFile(resolveManagedAudioPath(sharedSound.storageKey), "shared sound");
  memoryState.storyAudioAssets.push(sharedSound);

  const preview = await alice.preview({ storyId: id });
  expect(preview.inventory.exports).toBe(1);
  const handoff = await createMailboxHandoff(1, { storyId: id, requestId: randomUUID(), fingerprint: preview.fingerprint });
  await confirmMailboxHandoff(ownerSubject, handoff.code);
  const viewOnly = await shareNativeMailbox(ownerSubject, handoff.id);
  expect(await executeNativeMailbox(friendSubject, { action: "read", id: handoff.id, token: viewOnly.token! }))
    .toMatchObject({ document: { title: "纸飞机" } });
  const readOnlyDocument = await executeNativeMailbox(friendSubject, { action: "read", id: handoff.id, token: viewOnly.token! });
  const photo = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#3366aa" } }).png().toBuffer();
  const avatar = photo.toString("base64");
  await expect(executeNativeMailbox(friendSubject, { action: "avatar", id: handoff.id, token: viewOnly.token!, base64: avatar }))
    .rejects.toThrow();
  expect(JSON.stringify(readOnlyDocument)).not.toContain("desktopEditUrl");
  const share = await shareNativeMailbox(ownerSubject, handoff.id, false, true);
  expect(share.token).not.toBe(viewOnly.token);
  await expect(executeNativeMailbox(friendSubject, { action: "read", id: handoff.id, token: viewOnly.token! })).rejects.toThrow();
  const opened = await executeNativeMailbox(friendSubject, { action: "read", id: handoff.id, token: share.token! });
  if (!("document" in opened)) throw new Error("expected native story");
  const doc = opened.document!;
  expect(doc.title).toBe("纸飞机");
  expect(doc.media).toContainEqual(expect.objectContaining({ kind: "video", finished: true, shotRanges }));
  expect(await executeNativeMailbox(friendSubject, { action: "avatar", id: handoff.id, token: share.token!, base64: avatar }))
    .toEqual({ saved: true });
  expect(JSON.stringify(doc)).not.toContain("private thought");
  expect(await alice.collaborations({ storyId: id })).toEqual([]);
  if (!("desktopEditUrl" in doc) || !doc.desktopEditUrl) throw new Error("missing edit invitation");
  const invite = { id: handoff.id, proof: doc.desktopEditUrl.split("/").at(-1)! };
  expect(await bob.collaborationInvite(invite)).toEqual({ title: "纸飞机", partial: false });
  await expect(other.joinCollaboration(invite)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const joined = await bob.joinCollaboration(invite);
  expect((await bob.joinCollaboration(invite)).storyId).toBe(joined.storyId);
  expect((await bob.collaborationInvite(invite))).toMatchObject({ copyStoryId: joined.storyId });
  expect(await getStoryById(joined.storyId, 1)).toBeNull();
  expect(await alice.peerVideoTracks({ storyId: id })).toEqual({ hasPeers: true, tracks: [] });
  expect(await bob.peerVideoTracks({ storyId: joined.storyId })).toEqual({ hasPeers: true, tracks: [] });
  expect(await other.refreshPeerVideoTracks({ storyId: id })).toEqual({ hasPeers: false, tracks: [] });
  expect(await bob.refreshPeerVideoTracks({ storyId: id })).toEqual({ hasPeers: false, tracks: [] });
  const authorBefore = structuredClone(await getStoryById(id, 1));
  const chapter = memoryState.storyChapters.find(row => row.storyId === joined.storyId)!;
  const saved = await saveChapterContent({ id: chapter.id, userId: 2, expectedVersion: chapter.version, reason: "保存修改",
    content: { blocks: blocks("飞机擦过窗边，在门口落下。") } });
  expect(await alice.refreshPeerVideoTracks({ storyId: id })).toEqual({ hasPeers: true, tracks: [] });
  const [textUpdate] = await alice.collaborations({ storyId: id });
  expect(await alice.reviewCollaboration({ storyId: id, entryId: textUpdate.entryId })).toMatchObject({
    chapters: [{ title: "开场", before: "飞机穿过窗边。", after: "飞机擦过窗边，在门口落下。", mine: "飞机穿过窗边。" }],
  });
  const timeline = memoryState.storyTimelines.find(row => row.storyId === joined.storyId)!;
  const updateDuration = async (storyId: number, userId: number, version: number, durationFrames: number) =>
    updateStoryTimeline({ storyId, userId, expectedVersion: version, items: [{
      stableShotId: "paper", included: true, position: 0, timelineStartFrame: 30, durationFrames,
      plannedDurationMs: durationFrames / 30 * 1000, transform: DEFAULT_TIMELINE_TRANSFORM,
    }, untouchedShot] });
  await updateDuration(joined.storyId, 2, timeline.version, 120);
  const entryCount = memoryState.storyMailboxEntries.length;
  const friendEdit = await alice.peerVideoTracks({ storyId: id });
  expect(memoryState.storyMailboxEntries).toHaveLength(entryCount);
  expect(friendEdit).toEqual({ hasPeers: true, tracks: [{
    id: expect.any(String), authorName: "岱", avatarUrl: expect.stringMatching(/^data:image\/jpeg;base64,/),
    clips: [{ id: "primary:paper", shotNo: 1, startFrame: 30, durationFrames: 120, previousStartFrame: 30, previousDurationFrames: 90, change: "updated", revision: expect.stringMatching(/^[a-f0-9]{64}$/) }],
  }] });
  const bytes = Buffer.from(friendEdit.tracks[0].avatarUrl!.split(",")[1], "base64");
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 96, height: 96, format: "jpeg" });
  const updates = await alice.refreshCollaborations({ storyId: id });
  expect(updates).toMatchObject([{ authorName: "岱", joined: false, changes: expect.arrayContaining([{ kind: "timelineItems", updated: 1 }]) }]);
  expect((await alice.refreshCollaborations({ storyId: id }))[0].entryId).toBe(updates[0].entryId);
  const compare = { storyId: id, entryId: updates[0].entryId };
  expect(await alice.reviewCollaboration(compare)).toMatchObject({
    chapters: [],
    timeline: { mine: [{ duration: 3 }, { duration: 1 }], friend: [{ duration: 4, change: true }, { duration: 1, change: false }] },
  });
  await expect(bob.reviewCollaboration(compare)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(await executeNativeMailbox(ownerSubject, { action: "updates", id: handoff.id }))
    .toMatchObject({ updates: [{ authorName: "岱", joined: false }] });
  await expect(executeNativeMailbox(friendSubject, { action: "updates", id: handoff.id })).rejects.toThrow();
  expect(await getStoryById(id, 1)).toEqual(authorBefore);
  expect(memoryState.storyTimelines.find(row => row.storyId === id)?.version).toBe(5);
  await updateDuration(id, 1, 5, 150);
  expect(await bob.peerVideoTracks({ storyId: joined.storyId })).toMatchObject({ tracks: [{
    authorName: "林", clips: [{ startFrame: 30, durationFrames: 150, change: "updated" }],
  }] });
  await saveChapterContent({ id: chapter.id, userId: 2, expectedVersion: saved.version, reason: "继续编辑",
    content: { blocks: blocks("飞机在门口停稳。") } });
  expect(await alice.refreshPeerVideoTracks({ storyId: id })).toEqual(friendEdit);
  const clip = friendEdit.tracks[0].clips[0];
  const request = { storyId: id, expectedVersion: 6, clipId: clip.id, threadId: friendEdit.tracks[0].id, revision: clip.revision!, layer: 0 };
  await expect(other.adoptPeerClip(request)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(bob.adoptPeerClip(request)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(alice.adoptPeerClip({ ...request, revision: "0".repeat(64) })).rejects.toMatchObject({ code: "CONFLICT" });
  const adopted = await alice.adoptPeerClip(request);
  expect(adopted.version).toBe(7);
  const { getStoryTimeline } = await import("./repositories/timelines");
  const reopened = await getStoryTimeline(id, 1);
  expect(reopened?.items).toEqual([expect.objectContaining({ durationFrames: 120, timelineStartFrame: 30,
    primaryVideoEdit: expect.objectContaining({ takeId: adopted.takeId, sourceEndSec: 4 }) }), untouchedShot]);
  expect(await getStoryById(id, 1)).toEqual(authorBefore);
  await expect(alice.adoptPeerClip(request)).rejects.toMatchObject({ code: "CONFLICT" });
  const destination = memoryState.videoTakes.find(t => t.id === adopted.takeId)!;
  expect(destination).toMatchObject({ storyId: id, userId: 1, stableShotId: "paper" });
  expect((await readFile(path.join(localVideoDir(), destination.videoKey!))).length).toBeGreaterThan(500);
  const sourceChapter = memoryState.storyChapters.find(row => row.storyId === id)!;
  await saveChapterContent({ id: sourceChapter.id, userId: 1, expectedVersion: sourceChapter.version,
    reason: "保存修改", content: { blocks: blocks("作者的新版本") } });
  const [reverseUpdate] = await bob.refreshCollaborations({ storyId: joined.storyId });
  const reverseReview = { storyId: joined.storyId, entryId: reverseUpdate.entryId };
  const reverseComparison = await bob.reviewCollaboration(reverseReview);
  expect(reverseComparison).toMatchObject({ chapters: [
    { id: sourceChapter.id, after: "作者的新版本", mine: "飞机在门口停稳。" },
  ] });
  const reverseAdoption = { ...reverseReview, friendChapterId: sourceChapter.id, expectedVersion: reverseComparison.chapters[0].version };
  await expect(other.adoptCollaborationText(reverseAdoption)).rejects.toThrow();
  await bob.adoptCollaborationText(reverseAdoption);
  expect(memoryState.storyChapters.find(row => row.id === chapter.id)?.blocks.body).toBe("作者的新版本");
  await executeNativeMailbox(ownerSubject, { action: "avatar", id: handoff.id, base64: avatar });
  const reverseTrack = (await bob.peerVideoTracks({ storyId: joined.storyId })).tracks[0];
  expect(reverseTrack).toMatchObject({ isStoryAuthor: true, avatarUrl: expect.stringContaining("data:image/jpeg;base64,") });
  const fromAuthor = reverseTrack.clips.find(c => c.id === "primary:paper")!;
  const reverse = await bob.adoptPeerClip({ ...request, storyId: joined.storyId, expectedVersion: timeline.version,
    clipId: fromAuthor.id, revision: fromAuthor.revision!, layer: 1 });
  expect(memoryState.videoTakes.find(t => t.id === reverse.takeId)).toMatchObject({ userId: 2, storyId: joined.storyId });
  expect((await getStoryTimeline(id, 1))?.version).toBe(7);

  // The fresh image, video and sound are separate from already placed edits. Only the drop writes.
  await mkdir(ENV.localImageDir, { recursive: true });
  await writeFile(path.join(ENV.localImageDir, "plane.png"), photo);
  const image: s.GeneratedImage = { id: 904, projectId: null, storyId: id, userId: 1, shotNo: "01", shotIdentity: "paper",
    imageKey: "plane.png", imageUrl: "/api/images/plane.png", prompt: null, promptCompilationId: null,
    generationType: "generate", parentImageId: null, isCurrent: true, maskKey: null, createdAt: at };
  memoryState.generatedImages.push(image);
  memoryState.videoTakes.push({ ...take, id: 905, model: "generated", provider: "local", videoUrl: "/api/videos/take-905.mp4", videoKey: "take-905.mp4" });
  await writeFile(path.join(localVideoDir(), "take-905.mp4"), await readFile(path.join(localVideoDir(), take.videoKey!)));
  const audioKey = "9".repeat(32);
  await writeFile(resolveManagedAudioPath(audioKey), "synthetic sound");
  memoryState.storyAudioAssets.push({ ...sharedSound, id: 906, storageKey: audioKey, displayName: "窗外", mediaKind: "ambience" });
  const assets = (await bob.peerVideoTracks({ storyId: joined.storyId })).tracks[0].assets!;
  expect(assets.map(asset => asset.id).sort()).toEqual(["asset:audio:906","asset:image:904","asset:video:905"]);
  const { mailboxPeerAssetPreview } = await import("./repositories/storyMailboxCollaborationReview");
  expect(await mailboxPeerAssetPreview(3, joined.storyId, reverseTrack.id, assets[0].id, assets[0].revision)).toBeUndefined();
  const previewImage = await mailboxPeerAssetPreview(2, joined.storyId, reverseTrack.id, assets[0].id, assets[0].revision);
  expect(await readFile(previewImage!.file)).toEqual(photo);
  const originalItems = structuredClone((await getStoryTimeline(id, 1))?.items);
  for (const asset of assets) {
    const input = { storyId: joined.storyId, threadId: reverseTrack.id, clipId: asset.id, revision: asset.revision,
      expectedVersion: timeline.version, startFrame: 47, layer: 1 };
    await expect(other.adoptPeerAsset(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const copied = await bob.adoptPeerAsset(input);
    await expect(bob.adoptPeerAsset(input)).rejects.toMatchObject({ code: "CONFLICT" });
    const placed = await getStoryTimeline(joined.storyId, 2);
    if (asset.kind === "image") {
      const own = memoryState.generatedImages.find(i => i.id === copied.assetId)!;
      expect(own).toMatchObject({ storyId: joined.storyId, userId: 2, parentImageId: null });
      expect(await readFile(path.join(ENV.localImageDir, path.basename(own.imageUrl)))).toEqual(photo);
      expect(placed?.items).toEqual(expect.arrayContaining([expect.objectContaining({
        imageClips: [expect.objectContaining({ imageId: own.id, timelineStartFrame: 47, visualLayer: 1 })] })]));
    } else if (asset.kind === "audio") {
      expect(placed?.extensions?.audioTracks).toMatchObject({ tracks: expect.arrayContaining([expect.objectContaining({
        kind: "ambience", clips: [expect.objectContaining({ assetId: copied.assetId, timelineStartFrame: 47 })] })]) });
    } else {
      expect(placed?.items).toEqual(expect.arrayContaining([expect.objectContaining({
        visualClips: [expect.objectContaining({ takeId: copied.assetId, visualLayer: 1 })] })]));
    }
  }
  const visibleToAuthor = (await alice.peerVideoTracks({ storyId: id })).tracks[0];
  expect(visibleToAuthor.assets).toBeUndefined();
  expect(visibleToAuthor.clips).toEqual(expect.arrayContaining([
    expect.objectContaining({ mediaKind: "image", startFrame: 47, change: "added" }),
    expect.objectContaining({ mediaKind: "audio", startFrame: 47, change: "added" }),
  ]));
  expect((await getStoryTimeline(id, 1))?.items).toEqual(originalItems);
  const { decodeStoryTimelinePayload, encodeStoryTimelinePayload } = await import("./repositories/timelineCodec");
  const sender = memoryState.storyTimelines.find(row => row.storyId === id)!;
  const senderPayload = decodeStoryTimelinePayload(sender.items);
  const voice = { id: "new-voice", assetId: 906, sourceInFrame: 6, sourceOutFrame: 51, timelineStartFrame: 153,
    gain: 0.45, fadeInFrames: 3, fadeOutFrames: 5, muted: false };
  const line = { id: "new-line", text: "城门开了。", startFrame: 153, durationFrames: 45 };
  sender.items = encodeStoryTimelinePayload({ ...senderPayload, extensions: { ...senderPayload.extensions,
    audioTracks: { tracks: [{ kind: "music", clips: [voice] },
      { kind: "narration", clips: [{ ...voice, id: "shared-voice", assetId: sharedSound.id, muted: true }] }] },
    subtitleTracks: { tracks: [{ id: "subtitle", cues: [line, { ...line, id: "alternate", text: "另一句" }] }] } } });
  sender.version++;
  const frozen = structuredClone(sender);
  const edits = (await bob.peerVideoTracks({ storyId: joined.storyId })).tracks[0].clips;
  const timedRequest = (clipId: string, targetTrackId: string) => ({
    storyId: joined.storyId, threadId: reverseTrack.id, clipId, targetTrackId, layer: 0 as const,
    expectedVersion: timeline.version, revision: edits.find(c => c.id === clipId)!.revision!,
  });
  const music = timedRequest("audio:new-voice", "music");
  const ownSound = memoryState.storyAudioAssets.find(a => a.storyId === joined.storyId && a.displayName === "旁白")!;
  expect(edits.find(c => c.id === "audio:shared-voice")?.ownAudioId).toBe(ownSound.id);
  await expect(other.adoptPeerMedia(music)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const changed = decodeStoryTimelinePayload(structuredClone(sender.items));
  const changedTracks = changed.extensions!.audioTracks as { tracks: { clips: typeof voice[] }[] };
  changedTracks.tracks[0].clips[0].timelineStartFrame++;
  sender.items = encodeStoryTimelinePayload(changed);
  await expect(bob.adoptPeerMedia(music)).rejects.toMatchObject({ code: "CONFLICT" });
  sender.items = structuredClone(frozen.items);
  expect(timeline.version).toBe(music.expectedVersion);
  const musicResult = await bob.adoptPeerMedia(music);
  await expect(bob.adoptPeerMedia(music)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(bob.adoptPeerMedia({ ...music, expectedVersion: timeline.version })).rejects.toThrow("原时间位置");
  const countBefore = memoryState.storyAudioAssets.length;
  await bob.adoptPeerMedia(timedRequest("audio:shared-voice", "narration"));
  expect(memoryState.storyAudioAssets).toHaveLength(countBefore);
  const subtitle = timedRequest("subtitle:subtitle:new-line", "subtitle");
  await bob.adoptPeerMedia(subtitle);
  await expect(bob.adoptPeerMedia({ ...subtitle, expectedVersion: timeline.version })).rejects.toThrow("原时间位置");
  await bob.adoptPeerMedia(timedRequest("subtitle:subtitle:alternate", "subtitle"));
  const received = (await getStoryTimeline(joined.storyId, 2))!.extensions!;
  const copiedMusic = memoryState.storyAudioAssets.find(a => a.storyId === joined.storyId && a.userId === 2 && a.id === musicResult.assetId)!;
  expect(copiedMusic.storageKey).not.toBe(audioKey);
  expect(received.audioTracks).toMatchObject({ tracks: expect.arrayContaining([expect.objectContaining({
    kind: "music", clips: [expect.objectContaining({ ...voice, id: expect.not.stringMatching(/^new-voice$/), assetId: copiedMusic.id, durationFrames: 45 })],
  })]) });
  expect(received.audioTracks).toMatchObject({ tracks: expect.arrayContaining([expect.objectContaining({
    kind: "narration", clips: [expect.objectContaining({ assetId: ownSound.id, muted: true, timelineStartFrame: 153 })],
  })]) });
  expect(received.subtitleTracks).toMatchObject({ tracks: [{ cues: [{ ...line, id: expect.not.stringMatching(/^new-line$/) }] },
    { cues: [{ text: "另一句", startFrame: 153, durationFrames: 45 }] }] });
  expect(sender).toEqual(frozen);
  const beforeRevocation = await alice.collaborations({ storyId: id });
  await shareNativeMailbox(ownerSubject, handoff.id, true);
  await expect(bob.adoptPeerMedia({ ...subtitle, expectedVersion: timeline.version })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(bob.joinCollaboration(invite)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await saveChapterContent({ id: chapter.id, userId: 2, expectedVersion: memoryState.storyChapters.find(row => row.id === chapter.id)!.version, reason: "继续编辑",
    content: { blocks: blocks("停止分享后只保存在好友自己的版本。") } });
  const currentTimeline = memoryState.storyTimelines.find(row => row.storyId === joined.storyId)!;
  const savedMedia = structuredClone({ audioTracks: received.audioTracks, subtitleTracks: received.subtitleTracks });
  await updateDuration(joined.storyId, 2, currentTimeline.version, 60);
  const afterVideoSave = await getStoryTimeline(joined.storyId, 2);
  expect(afterVideoSave?.extensions?.audioTracks).toEqual(savedMedia.audioTracks);
  expect(afterVideoSave?.extensions?.subtitleTracks).toEqual(savedMedia.subtitleTracks);
  expect(sender).toEqual(frozen);
  await expect(bob.adoptPeerAsset({ storyId: joined.storyId, threadId: reverseTrack.id, clipId: assets[0].id, revision: assets[0].revision,
    expectedVersion: currentTimeline.version, startFrame: 47, layer: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  const archive = await alice.peerVideoTracks({ storyId: id });
  expect(archive.tracks[0].clips[0]).toEqual({ id: clip.id, shotNo: 1, change: "updated", startFrame: 30, durationFrames: 120, previousStartFrame: 30, previousDurationFrames: 90 });
  await expect(alice.adoptPeerClip({ ...request, expectedVersion: 7 })).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(await alice.refreshCollaborations({ storyId: id })).toEqual(beforeRevocation);
});

it("adopts chapter audio through matching envelope keys and rejects unshared references", async () => {
  const { rebindChapterAudio } = await import("./repositories/storyMailboxCollaborationReview");
  const a = [{ id: 47, storageKey: "a" }], b = [{ id: 101, storageKey: "a" }];
  const original = "/api/story-audio-asset/1226/47#frames=0,240";
  const copy = "/api/story-audio-asset/1227/101#frames=0,240";
  expect(rebindChapterAudio(copy, 1226, 1, b, a)).toBe(original);
  expect(rebindChapterAudio(original, 1227, 2, a, b)).toBe(copy);
  expect(() => rebindChapterAudio(copy, 1226, 1, b, [])).toThrow();
});

it("omits failed attempts from frozen shots without relaxing real clip validation", async () => {
  const attempt = { id: 1676, status: "failed", videoUrl: null, videoKey: null };
  const shot = { videoTakes: [attempt] };
  const body = { videoWorkflow: { versions: [{ material: { shots: [shot] } }] } };
  const { id } = await createStory({ userId: 1, title: "旧版失败记录", body });
  const { captureMailboxPackage } = await import("./repositories/storyMailboxPackage");
  const pkg = await captureMailboxPackage(id, 1);
  expect(pkg.body.videoWorkflow).toMatchObject({ versions: [{ material: { shots: [{ videoTakes: [] }] } }] });
  expect(shot.videoTakes).toEqual([attempt]);
  await api(1).preview({ storyId: id });
  const missing = { ...attempt, status: "available", videoUrl: "/api/videos/take-1676.mp4" };
  const other = await createStory({ userId: 1, title: "缺失文件", body: {
    videoWorkflow: { versions: [{ material: { shots: [{ videoTakes: [missing] }] } }] },
  } });
  await expect(api(1).preview({ storyId: other.id })).rejects.toThrow(/缺失/);
});

it("opens a recipient QR after registration and exposes only a joined editor's copy in their own WeChat", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  vi.stubEnv("WECHAT_MAILBOX_ALLOWED_USER_IDS", "1");
  memoryState.storyMailboxContacts.length = 0; // New recipients have never met the author.
  const alice = api(1), bob = api(2), third = api(3);
  const subject = (id: number) => `shiguang:${String(id).repeat(64)}`;
  for (const userId of [1, 2, 3]) memoryState.accountIdentities.push({
    id: userId, userId, provider: "wechat", subject: subject(userId), verifiedAt: at, createdAt: at, updatedAt: at,
  });
  const id = (await createStory({ userId: 1, title: "纸飞机", body: {} })).id;
  memoryState.storyChapters.push({ id: 101, storyId: id, userId: 1, position: 0, title: "开场",
    blocks: blocks("飞机落地"), layout: null, version: 1, createdAt: at, updatedAt: at });
  const preview = await alice.preview({ storyId: id });
  const issue = (mode: "view" | "edit") => alice.prepareFriendInvite({ storyId: id, mode, requestId: randomUUID(), fingerprint: preview.fingerprint });
  const invite = (issued: { id: string; path: string }) => ({ id: issued.id, proof: issued.path.split("/").at(-1)! });
  const view = invite(await issue("view"));
  expect(await bob.friendInviteInfo(view)).toEqual({ title: "纸飞机", canEdit: false });
  expect(await bob.collaborationInvite(view)).toMatchObject({ canEdit: false, document: { chapters: [{ title: "开场", text: "飞机落地" }] } });
  await expect(bob.joinCollaboration(view)).rejects.toThrow();
  const edit = invite(await issue("edit"));
  expect(memoryState.storyMailboxWechatBindings).toHaveLength(0);
  expect(memoryState.storyMailboxThreads).toHaveLength(0);
  expect(await bob.friendInviteInfo({ ...edit, proof: "0".repeat(64) })).toBeNull();
  await expect(alice.joinCollaboration(edit)).rejects.toThrow();
  const { listNativeMailbox, readNativeMailbox } = await import("./repositories/storyMailboxHandoff");
  expect(await listNativeMailbox(subject(2))).toEqual([]);
  await expect(readNativeMailbox(subject(2), edit.id)).rejects.toThrow();
  const result = await bob.joinCollaboration(edit);
  expect(await bob.joinCollaboration(edit)).toMatchObject({ storyId: result.storyId, repeated: true });
  expect(await listNativeMailbox(subject(2))).toMatchObject([{ id: edit.id }]);
  expect((await readNativeMailbox(subject(2), edit.id)).mine).toBe(false);
  await expect(readNativeMailbox(subject(3), edit.id)).rejects.toThrow();
  expect(await alice.friendInvites({ storyId: id })).toHaveLength(2);
  await expect(third.revokeFriendInvite({ storyId: id, id: edit.id })).rejects.toThrow();
  await alice.revokeFriendInvite({ storyId: id, id: edit.id });
  await expect(bob.joinCollaboration(edit)).rejects.toThrow();
  expect(await listNativeMailbox(subject(2))).toEqual([]);
  expect(await getStoryById(result.storyId, 2)).not.toBeNull();
});

it("initializes a WeChat collaboration from exactly the selected material", async () => {
  vi.stubEnv("WECHAT_MAILBOX_ENABLED", "true");
  const { createMailboxHandoff, confirmMailboxHandoff, shareNativeMailbox } = await import("./repositories/storyMailboxHandoff");
  const { executeNativeMailbox } = await import("./_core/storyMailboxNative");
  const author = api(1), friend = api(2);
  const ownerSubject = "shiguang:" + "a".repeat(64), friendSubject = "shiguang:" + "b".repeat(64);
  memoryState.accountIdentities.push({ id: 1, userId: 2, provider: "wechat", subject: friendSubject,
    verifiedAt: at, createdAt: at, updatedAt: at });
  const id = (await createStory({ userId: 1, title: "选段试稿", body: {} })).id;
  for (const [index, text] of ["可以共享的开场", "作者的私有结尾"].entries()) {
    memoryState.storyChapters.push({ id: 100 + index, storyId: id, userId: 1, position: index, title: "段落 " + index,
      blocks: blocks(text), layout: null, version: 1, createdAt: at, updatedAt: at });
  }
  const parts = await author.parts({ storyId: id });
  const selection = { version: 1 as const, keys: [parts.find(part => part.label === "可以共享的开场")!.key] };
  const preview = await author.preview({ storyId: id, selection });
  const handoff = await createMailboxHandoff(1, { storyId: id, requestId: randomUUID(), selection, fingerprint: preview.fingerprint });
  await confirmMailboxHandoff(ownerSubject, handoff.code);
  const share = await shareNativeMailbox(ownerSubject, handoff.id, false, true);
  const opened = await executeNativeMailbox(friendSubject, { action: "read", id: handoff.id, token: share.token! });
  if (!("document" in opened)) throw new Error("expected native story");
  expect(JSON.stringify(opened.document)).not.toContain("作者的私有结尾");
  if (!opened.document || !("desktopEditUrl" in opened.document) || !opened.document.desktopEditUrl) throw new Error("missing edit invitation");
  const invite = { id: handoff.id, proof: opened.document.desktopEditUrl.split("/").at(-1)! };
  expect(await friend.collaborationInvite(invite)).toMatchObject({ partial: true });
  const copy = await friend.joinCollaboration(invite);
  const saved = await captureMailboxPackage(copy.storyId, 2);
  expect(saved.chapters.map(c => c.blocks.body)).toEqual(["可以共享的开场"]);
  expect(JSON.stringify(saved)).not.toContain("作者的私有结尾");
});

it("carries the sender's art style and aspect ratio in every published memory", async () => {
  const alice = api(1);
  const bob = api(2);
  const aid = mailboxContactId(1, 2);
  const bid = mailboxContactId(2, 1);
  const { id } = await createStory({ userId: 1, title: "满城 · 画风", body: { _revision: 1 } });
  const published = await alice.publishMemory({
    storyId: id, contactId: aid, requestId: randomUUID(),
    markdown: "## 书页\n合影从左往右看。",
    brief: { artStyle: "暖色墨线插画", aspectRatio: "1:1" },
  });
  const entry = (await bob.history({ contactId: bid })).entries[0];
  const memory = await bob.memoryVersion({ entryId: entry.id });
  expect(published.version).toBe(1);
  expect(memory.markdown).toContain("- 画风 · 暖色墨线插画");
  expect(memory.markdown).toContain("- 画幅 · 1:1");
  // The same brief must not add duplicate lines or bump the version again.
  const repeated = await alice.publishMemory({
    storyId: id, contactId: aid, requestId: randomUUID(),
    markdown: memory.markdown,
    brief: { artStyle: "暖色墨线插画", aspectRatio: "1:1" },
  });
  expect(repeated.version).toBe(1);
});

it("falls back to the story body's locked art recipe when no brief is sent", async () => {
  const alice = api(1);
  const bob = api(2);
  const aid = mailboxContactId(1, 2);
  const bid = mailboxContactId(2, 1);
  const { id } = await createStory({ userId: 1, title: "满城 · 兜底", body: {
    _revision: 1,
    artDirection: { phase: "locked", recipe: { system: {
      name: "水墨", aspectRatio: "9:16", confirmedAt: Date.now(),
    } } },
  } });
  await alice.publishMemory({ storyId: id, contactId: aid, requestId: randomUUID(), markdown: "## 书页\n城门。" });
  const entry = (await bob.history({ contactId: bid })).entries[0];
  const memory = await bob.memoryVersion({ entryId: entry.id });
  expect(memory.markdown).toContain("- 画风 · 水墨");
  expect(memory.markdown).toContain("- 画幅 · 9:16");
});

it("keeps a newly exported film out of a shared Markdown notebook", async () => {
  const alice = api(1);
  const bob = api(2);
  const aid = mailboxContactId(1, 2);
  const bid = mailboxContactId(2, 1);
  const { id } = await createStory({ userId: 1, title: "满城 · 新成片", body: { _revision: 1 } });
  await alice.publishMemory({ storyId: id, contactId: aid, requestId: randomUUID(), markdown: "## 书页\n城门。" });
  const before = (await bob.history({ contactId: bid })).entries.length;
  const { rememberStoryFinishedFilm } = await import("./repositories/storyFinishedFilm");
  const createdAt = Date.now();
  await rememberStoryFinishedFilm(1, id, {
    videoUrl: `/api/videos/export-${id}-${createdAt}.mp4`, durationSec: 5, createdAt,
  });
  // A memory-only thread receives explicitly published Markdown, never a film push.
  // The finished film still reaches handoff/collaboration threads through the same refresh path.
  const entries = (await bob.history({ contactId: bid })).entries;
  expect(entries.length).toBe(before);
  expect(JSON.stringify(entries)).not.toContain(`export-${id}-${createdAt}.mp4`);
});
