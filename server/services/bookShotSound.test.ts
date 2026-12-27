import path from "node:path";
import { execFileSync } from "node:child_process";
import { expect, it, vi } from "vitest";
import { appRouter } from "../routers";
import type { TrpcContext } from "../_core/context";
import { ENV } from "../_core/env";
import { createStory, upsertUser } from "../db";
import { insertChapter, getChapter } from "../repositories/chapters";
import { grantCredit } from "./computeLedger";
import { readBookShotChapter } from "../../shared/bookShotDocument";
import { manuscriptTimeline } from "../../client/src/features/bookVideo/editionTimeline";
import { changeSoundOrder } from "../../client/src/features/bookVideo/shotSoundChat";
import { shotSoundSelection } from "../../shared/bookShotSound";
import { fromYuan } from "../../shared/computeMoney";
import { generateStoryAudio302 } from "./storyAudio302";
import { generateStoryVoice302 } from "./storyVoice302";

vi.mock("./storyAudio302", async original => ({
  ...(await original<typeof import("./storyAudio302")>()),
  generateStoryAudio302: vi.fn(),
}));
vi.mock("./storyVoice302", async original => ({
  ...(await original<typeof import("./storyVoice302")>()),
  generateStoryVoice302: vi.fn(),
}));
vi.mock("./storyAudioImport", async original => {
  const actual = await original<typeof import("./storyAudioImport")>();
  return {
    ...actual,
    materializeRemoteAudio: (
      input: Parameters<typeof actual.materializeRemoteAudio>[0]
    ) => {
      const bytes = execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-f",
        "wav",
        "pipe:1",
      ]);
      return actual.importAudioBytes({ ...input, bytes });
    },
  };
});

it("quotes without generating, revises both tracks, places returned audio at the signed time and reuses the original order", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  vi.stubEnv(
    "LOCAL_AUDIO_DIR",
    path.join(path.dirname(process.env.LOCAL_PERSIST_PATH!), "audio")
  );
  vi.stubEnv("MEDIA_TASK_ASYNC_SUBMIT", "0");
  ENV.databaseUrl = "";
  ENV.api302Key = "test-only";
  ENV.audio302MusicModel = "music_v1";
  const userId = 10576;
  await upsertUser({
    id: userId,
    openId: "shot-sound-test",
    loginMethod: "email",
  });
  await grantCredit({
    userId,
    amountMinor: fromYuan(10),
    idempotencyKey: "shot-sound-credit",
  });
  const story = await createStory({
    userId,
    title: "剪辑声音",
    body: { shots: [] },
  });
  const scope = { userId, storyId: story.id };
  const api = appRouter.createCaller({
    user: { id: userId, role: "user" },
    req: {},
    res: {},
  } as TrpcContext);
  const rows = [
    ["a", "shot", "站台", null],
    ["at", "text", "视频｜4秒：列车进站", "a"],
    ["b", "shot", "车窗", null],
    ["bt", "text", "视频｜8秒：镜头移向车窗", "b"],
    ["music", "text", "音乐：钢琴", "b"],
    ["voice", "text", "旁白：到了。", "b"],
  ] as const;
  const chapter = await insertChapter({
    ...scope,
    content: {
      title: "分镜",
      layout: null,
      blocks: {
        manuscriptKind: "storyboard",
        body: rows.map(r => r[2]).join("\n"),
        writingStyle: rows.map(([id, format, , parentId]) => ({
          id,
          format,
          parentId,
          collapsed: false,
        })),
        blockIds: [],
        containsAiText: false,
        settings: null,
        coverKey: null,
        bodyTextureKey: null,
        images: {},
        illustrations: [],
      },
    },
  });
  const selections = readBookShotChapter(chapter).shots.map((shot, i) =>
    shotSoundSelection(shot, i + 1)
  );
  const initial = changeSoundOrder(
    "生成第 02 镜的配乐和配音",
    selections,
    [],
    2
  );
  const revised = changeSoundOrder(
    "配乐从第2秒开始，旁白换女声",
    selections,
    initial
  );
  expect(revised.map(r => [r.kind, r.edits.startFrame, r.edits.voice])).toEqual(
    [
      ["music", 60, undefined],
      ["narration", undefined, "female"],
    ]
  );
  const target = { storyId: story.id, chapterId: chapter.id, moduleId: "b" };
  for (const row of initial)
    await api.bookMedia.quoteShotSound({
      ...target,
      kind: row.kind,
      edits: row.edits,
    });
  const [m, n] = await Promise.all(
    revised.map(row =>
      api.bookMedia.quoteShotSound({
        ...target,
        kind: row.kind,
        edits: row.edits,
      })
    )
  );
  expect(m).toMatchObject({ startFrame: 60, endFrame: 240 });
  expect(n.content).toBe("到了。");
  expect(generateStoryAudio302).not.toHaveBeenCalled();
  expect(generateStoryVoice302).not.toHaveBeenCalled();
  vi.mocked(generateStoryAudio302).mockResolvedValue({
    provider: "302-elevenlabs",
    model: "music_v1",
    source: { kind: "url", url: "https://file.302.ai/music.mp3" },
  });
  vi.mocked(generateStoryVoice302).mockImplementation(async input => ({
    provider: input.provider!,
    voice: input.voice!,
    audioUrl: "https://file.302.ai/voice.mp3",
  }));
  const order = {
    editorSessionEpoch: "sound-order",
    operationId: "sound-order-music",
  };
  const music = await api.timelineMedia.generateSceneAudio({
    storyId: story.id,
    operation: order,
    quoteToken: m.quoteToken,
  });
  const voice = await api.timelineMedia.generateNarrationCandidate({
    storyId: story.id,
    operation: { ...order, operationId: "sound-order-voice" },
    quoteToken: n.quoteToken,
    subtitleCueId: n.subtitleCueId,
  });
  if (music.status !== "ready" || voice.status !== "candidate-ready")
    throw new Error(JSON.stringify([music, voice]));
  expect(generateStoryAudio302).toHaveBeenCalledWith(
    expect.objectContaining({
      durationSeconds: 6,
      prompt: expect.stringContaining("钢琴"),
    })
  );
  expect(generateStoryVoice302).toHaveBeenCalledWith(
    expect.objectContaining({ text: "到了。", voice: n.model })
  );
  await api.bookVideo.ensureShotLink({
    ...target,
    expectedChapterVersion: chapter.version,
  });
  for (const assetId of [music.assetId, voice.candidate.assetId, music.assetId])
    expect(
      await api.bookMedia.placeShotSound({ storyId: story.id, assetId })
    ).toMatchObject({ linkedToLiveCut: true });
  const saved = (await getChapter(chapter.id, userId))!;
  const projection = manuscriptTimeline({
    storyId: story.id,
    key: "working",
    working: true,
    documents: [readBookShotChapter(saved)],
  });
  const clips = projection.extensions.audioTracks.tracks.flatMap(t => t.clips);
  expect(clips).toHaveLength(2);
  expect(clips.find(c => c.assetId === music.assetId)?.timelineStartFrame).toBe(
    180
  );
  expect(
    clips.find(c => c.assetId === voice.candidate.assetId)?.timelineStartFrame
  ).toBe(120);
  const live = await api.storyAgent.storyMaterialState({ storyId: story.id });
  expect(JSON.stringify(live?.timeline.extensions?.audioTracks)).toContain(
    '"timelineStartFrame":60'
  );
  await api.timelineMedia.generateSceneAudio({
    storyId: story.id,
    operation: order,
    quoteToken: m.quoteToken,
  });
  expect(generateStoryAudio302).toHaveBeenCalledTimes(1);
});

it("allows narration to flow past the next video cut without truncation and aligns linked subtitles, while keeping sfx anchored with linkedShotId", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  vi.stubEnv(
    "LOCAL_AUDIO_DIR",
    path.join(path.dirname(process.env.LOCAL_PERSIST_PATH!), "audio")
  );
  vi.stubEnv("MEDIA_TASK_ASYNC_SUBMIT", "0");
  ENV.databaseUrl = "";
  ENV.api302Key = "test-only";
  const userId = 10577;
  await upsertUser({
    id: userId,
    openId: "shot-sound-tail-test",
    loginMethod: "email",
  });
  await grantCredit({
    userId,
    amountMinor: fromYuan(10),
    idempotencyKey: "shot-sound-tail-credit",
  });
  const story = await createStory({
    userId,
    title: "尾镜空间测试",
    body: { shots: [] },
  });
  const api = appRouter.createCaller({
    user: { id: userId, role: "user" },
    req: {},
    res: {},
  } as TrpcContext);
  const rows = [
    ["s1", "shot", "前镜", null],
    ["s1t", "text", "视频｜4秒：短镜头", "s1"],
    ["s1v", "text", "旁白：短。", "s1"],
    ["s2", "shot", "尾镜", null],
    ["s2t", "text", "视频｜4秒：结尾镜头", "s2"],
    ["s2v", "text", "旁白：长一点。", "s2"],
  ] as const;
  const chapter = await insertChapter({
    userId,
    storyId: story.id,
    content: {
      title: "分镜",
      layout: null,
      blocks: {
        manuscriptKind: "storyboard",
        body: rows.map(r => r[2]).join("\n"),
        writingStyle: rows.map(([id, format, , parentId]) => ({
          id,
          format,
          parentId,
          collapsed: false,
        })),
        blockIds: [],
        containsAiText: false,
        settings: null,
        coverKey: null,
        bodyTextureKey: null,
        images: {},
        illustrations: [],
      },
    },
  });

  vi.mocked(generateStoryVoice302).mockImplementation(async input => ({
    provider: input.provider!,
    voice: input.voice!,
    audioUrl: "https://file.302.ai/voice-tail.mp3",
  }));

  // Link both shots (each 4s = 120 frames in manuscript), then trim both V1 items down to 1s (30 frames)
  // to mirror Shot 11 in 《满城》 where V1 is trimmed shorter than the narration window.
  await api.bookVideo.ensureShotLink({
    storyId: story.id,
    chapterId: chapter.id,
    moduleId: "s1",
    expectedChapterVersion: chapter.version,
  });
  const afterFirstLink = (await getChapter(chapter.id, userId))!;
  await api.bookVideo.ensureShotLink({
    storyId: story.id,
    chapterId: chapter.id,
    moduleId: "s2",
    expectedChapterVersion: afterFirstLink.version,
  });
  const s1Id = `book-shot-${chapter.id}-s1`;
  const s2Id = `book-shot-${chapter.id}-s2`;
  const s1Trim = await api.creationAgent.trimShot({
    storyId: story.id,
    stableShotId: s1Id,
    edge: "end",
    requestedBoundaryFrame: 30,
  });
  if (s1Trim.status !== "ok") throw new Error(JSON.stringify(s1Trim));
  const afterS1Trim = await api.storyAgent.storyMaterialState({ storyId: story.id });
  const s2Item = (afterS1Trim?.timeline.items as Array<{ stableShotId: string; timelineStartFrame?: number }> | undefined)
    ?.find(it => it.stableShotId === s2Id);
  const s2Start = s2Item?.timelineStartFrame ?? 120;
  if (s2Start > 30) {
    const s2Move = await api.creationAgent.moveShotSingle({
      storyId: story.id,
      stableShotId: s2Id,
      deltaFrames: 30 - s2Start,
    });
    if (s2Move.status !== "ok") throw new Error(JSON.stringify(s2Move));
  }
  const s2Trim = await api.creationAgent.trimShot({
    storyId: story.id,
    stableShotId: s2Id,
    edge: "end",
    requestedBoundaryFrame: 60,
  });
  if (s2Trim.status !== "ok") throw new Error(JSON.stringify(s2Trim));

  // 1) Last shot (s2): startFrame=30 + durationFrames=30 = 60 > V1 shot duration (30),
  //    but it's the last shot with open tail space -> must succeed.
  const tailQuote = await api.bookMedia.quoteShotSound({
    storyId: story.id,
    chapterId: chapter.id,
    moduleId: "s2",
    kind: "narration",
    edits: { startFrame: 30, endFrame: 120, spokenText: "长一点。", voice: "male", speed: 1 },
  });
  const tailVoice = await api.timelineMedia.generateNarrationCandidate({
    storyId: story.id,
    operation: { editorSessionEpoch: "tail-test", operationId: "tail-voice-s2" },
    quoteToken: tailQuote.quoteToken,
    subtitleCueId: tailQuote.subtitleCueId,
  });
  if (tailVoice.status !== "candidate-ready") throw new Error(JSON.stringify(tailVoice));
  expect(
    await api.bookMedia.placeShotSound({ storyId: story.id, assetId: tailVoice.candidate.assetId })
  ).toMatchObject({ linkedToLiveCut: true });

  // 2) First shot (s1): narration belongs to the independent speech group,
  //    so extending past the s1->s2 video cut (L-cut) must now succeed without truncation.
  const headQuote = await api.bookMedia.quoteShotSound({
    storyId: story.id,
    chapterId: chapter.id,
    moduleId: "s1",
    kind: "narration",
    edits: { startFrame: 30, endFrame: 120, spokenText: "短。", voice: "male", speed: 1 },
  });
  const headVoice = await api.timelineMedia.generateNarrationCandidate({
    storyId: story.id,
    operation: { editorSessionEpoch: "tail-test", operationId: "tail-voice-s1" },
    quoteToken: headQuote.quoteToken,
    subtitleCueId: headQuote.subtitleCueId,
  });
  if (headVoice.status !== "candidate-ready") throw new Error(JSON.stringify(headVoice));
  expect(
    await api.bookMedia.placeShotSound({ storyId: story.id, assetId: headVoice.candidate.assetId })
  ).toMatchObject({ linkedToLiveCut: true });
});

it("quotes and places storyboard sfx through eleven_text_to_sound_v2 onto the live sfx track", async () => {
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  vi.stubEnv(
    "LOCAL_AUDIO_DIR",
    path.join(path.dirname(process.env.LOCAL_PERSIST_PATH!), "audio")
  );
  vi.stubEnv("MEDIA_TASK_ASYNC_SUBMIT", "0");
  ENV.databaseUrl = "";
  ENV.api302Key = "test-only";
  ENV.audio302SoundModel = "eleven_text_to_sound_v2";
  vi.mocked(generateStoryAudio302).mockClear();
  const userId = 10578;
  await upsertUser({
    id: userId,
    openId: "shot-sound-sfx-test",
    loginMethod: "email",
  });
  await grantCredit({
    userId,
    amountMinor: fromYuan(10),
    idempotencyKey: "shot-sound-sfx-credit",
  });
  const story = await createStory({
    userId,
    title: "分镜音效测试",
    body: { shots: [] },
  });
  const api = appRouter.createCaller({
    user: { id: userId, role: "user" },
    req: {},
    res: {},
  } as TrpcContext);
  const rows = [
    ["s1", "shot", "托付", null],
    ["s1v", "text", "视频｜8秒：镜头定在合影全貌", "s1"],
    ["s1s", "text", "音效：先听到一阵轻风，人声进来时风声低下去。", "s1"],
  ] as const;
  const chapter = await insertChapter({
    userId,
    storyId: story.id,
    content: {
      title: "分镜",
      layout: null,
      blocks: {
        manuscriptKind: "storyboard",
        body: rows.map(r => r[2]).join("\n"),
        writingStyle: rows.map(([id, format, , parentId]) => ({
          id,
          format,
          parentId,
          collapsed: false,
        })),
        blockIds: [],
        containsAiText: false,
        settings: null,
        coverKey: null,
        bodyTextureKey: null,
        images: {},
        illustrations: [],
      },
    },
  });
  const selections = readBookShotChapter(chapter).shots.map((shot, i) =>
    shotSoundSelection(shot, i + 1)
  );
  expect(selections[0].hasSfx).toBe(true);
  const order = changeSoundOrder("生成第 01 镜的音效", selections, [], 1);
  expect(order.map(r => r.kind)).toEqual(["sfx"]);
  const quote = await api.bookMedia.quoteShotSound({
    storyId: story.id,
    chapterId: chapter.id,
    moduleId: "s1",
    kind: "sfx",
    edits: order[0].edits,
  });
  expect(quote.model).toBe("eleven_text_to_sound_v2");
  expect(quote.content).toContain("先听到一阵轻风");
  expect(generateStoryAudio302).not.toHaveBeenCalled();
  vi.mocked(generateStoryAudio302).mockResolvedValue({
    provider: "302-elevenlabs",
    model: "eleven_text_to_sound_v2",
    source: { kind: "url", url: "https://file.302.ai/sfx.mp3" },
  });
  const generated = await api.timelineMedia.generateSceneAudio({
    storyId: story.id,
    operation: { editorSessionEpoch: "sfx-order", operationId: "sfx-order-1" },
    quoteToken: quote.quoteToken,
  });
  if (generated.status !== "ready") throw new Error(JSON.stringify(generated));
  expect(generateStoryAudio302).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "sfx",
      durationSeconds: 8,
      prompt: expect.stringContaining("先听到一阵轻风"),
    })
  );
  await api.bookVideo.ensureShotLink({
    storyId: story.id,
    chapterId: chapter.id,
    moduleId: "s1",
    expectedChapterVersion: chapter.version,
  });
  expect(
    await api.bookMedia.placeShotSound({ storyId: story.id, assetId: generated.assetId })
  ).toMatchObject({ linkedToLiveCut: true });
  const live = await api.storyAgent.storyMaterialState({ storyId: story.id });
  const tracks = (live?.timeline.extensions?.audioTracks as {
    tracks?: Array<{ kind: string; clips: Array<{ assetId: number; linkedShotId?: string }> }>;
  })?.tracks ?? [];
  const sfxClip = tracks.find(t => t.kind === "sfx")?.clips.find(c => c.assetId === generated.assetId);
  expect(sfxClip).toBeTruthy();
  expect(sfxClip?.linkedShotId).toBe(`book-shot-${chapter.id}-s1`);
});
