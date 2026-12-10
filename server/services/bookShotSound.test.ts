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
