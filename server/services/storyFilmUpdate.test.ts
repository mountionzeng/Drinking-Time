import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  getDb,
  memoryState,
  resetMemoryStateForTesting,
} from "../repositories/runtime";
import { createStory, getStoryById, updateStoryBodyIfRevision } from "../repositories/stories";
import { rememberStoryFinishedFilm } from "../repositories/storyFinishedFilm";
import { assignStoryImageToShot, createGeneratedImage } from "../repositories/images";
import { DEFAULT_TIMELINE_TRANSFORM, timelineMsToFrames } from "../../shared/storyMaterial";
import {
  confirmStoryFilmUpdate,
  readStoryFilmState,
  readStoryFilmUpdateStatus,
  saveStoryFilmEdits,
  startStoryFilmExport,
  startStoryFilmUpdate,
} from "./storyFilmUpdate";
import {
  resetStoryFilmUpdateJobsForTesting,
  waitForStoryFilmUpdateJob,
  type StoryFilmUpdateExecutor,
} from "./storyFilmUpdateJobs";

const filmAt = 1_700_000_000_000;

function shot(shotNo: number, overrides: Record<string, unknown> = {}) {
  return {
    stableShotId: `stable-${shotNo}`,
    shotNo,
    title: `第${shotNo}镜`,
    scriptText: `第${shotNo}镜的说明`,
    videoPrompt: `第${shotNo}镜运镜`,
    promptDraft: `第${shotNo}镜画面`,
    dialogue: `第${shotNo}镜台词`,
    sound: `第${shotNo}镜音效`,
    ...overrides,
  };
}

const ranges = [
  { shotNo: 1, shotId: "stable-1", startMs: 0, endMs: 3000 },
  { shotNo: 2, shotId: "stable-2", startMs: 3000, endMs: 6000 },
  { shotNo: 3, shotId: "stable-3", startMs: 6000, endMs: 9000 },
];

async function seed(options: { withShotIds?: boolean } = {}) {
  const body = { _revision: 2, shots: [shot(1), shot(2), shot(3)] };
  const { id } = await createStory({ userId: 1, title: "三镜短故事", body });
  await rememberStoryFinishedFilm(1, id, {
    createdAt: filmAt,
    durationSec: 9,
    videoUrl: `/api/videos/export-${id}-${filmAt}.mp4`,
    shotRanges:
      options.withShotIds === false
        ? ranges.map(({ shotId: _shotId, ...range }) => range)
        : ranges,
  });
  return id;
}

let jobDir = "";
beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", "");
  resetMemoryStateForTesting();
  await getDb();
  jobDir = await mkdtemp(path.join(tmpdir(), "film-update-start-"));
  process.env.STORY_FILM_UPDATE_JOBS_FILE = path.join(jobDir, "jobs.json");
  resetStoryFilmUpdateJobsForTesting();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  delete process.env.STORY_FILM_UPDATE_JOBS_FILE;
  resetStoryFilmUpdateJobsForTesting();
  await rm(jobDir, { recursive: true, force: true });
});

describe("readStoryFilmState", () => {
  it("returns the selected version, its stable shots and the editable draft", async () => {
    const storyId = await seed();
    const state = await readStoryFilmState({ userId: 1, storyId });
    expect(state?.film?.createdAt).toBe(filmAt);
    expect(state?.versions).toEqual([
      { createdAt: filmAt, durationSec: 9, shotCount: 3, editable: true, source: "local" },
    ]);
    expect(state?.capabilities).toMatchObject({
      canPlay: true,
      canEdit: true,
      canGenerate: true,
    });
    expect(state?.draft?.storyRevision).toBe(3);
    expect(state?.draft?.shots.map(item => item.shotId)).toEqual([
      "stable-1",
      "stable-2",
      "stable-3",
    ]);
    expect(state?.draft?.shots[1]).toMatchObject({
      startMs: 3000,
      endMs: 6000,
      scriptText: "第2镜的说明",
    });
  });

  it("keeps a film without stable shot ids readable but not editable", async () => {
    const storyId = await seed({ withShotIds: false });
    const state = await readStoryFilmState({ userId: 1, storyId });
    expect(
      state?.film?.shotRanges?.every(range => range.shotId === undefined)
    ).toBe(true);
    expect(state?.capabilities).toMatchObject({
      canPlay: true,
      canEdit: false,
      canGenerate: false,
    });
    expect(state?.versions[0]?.editable).toBe(false);
  });

  it("does not leak another author's story", async () => {
    const storyId = await seed();
    expect(await readStoryFilmState({ userId: 2, storyId })).toBeNull();
  });
});

describe("saveStoryFilmEdits", () => {
  it("saves a dialogue change through the canonical shot patch and returns the plan", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const result = await saveStoryFilmEdits({
      userId: 1,
      storyId,
      expectedStoryRevision: before!.draft!.storyRevision,
      filmCreatedAt: filmAt,
      edits: [
        { shotId: "stable-2", field: "dialogue", value: "新的第二句台词" },
      ],
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.actions).toEqual([
      { kind: "voice", shotIds: ["stable-2"], includesSubtitle: true },
    ]);
    expect(result.storyRevision).toBe(before!.draft!.storyRevision + 1);
    const story = await getStoryById(storyId, 1);
    const stored = (story!.body as { shots: Array<Record<string, unknown>> })
      .shots[1]!;
    expect(stored.dialogue).toBe("新的第二句台词");
    const versions = (
      story!.body as {
        storyboardFieldVersions?: {
          tracks: {
            dialogue: {
              currentRevision: number;
              history: Array<{ values: Record<string, string> }>;
            };
          };
        };
      }
    ).storyboardFieldVersions;
    expect(versions?.tracks.dialogue.currentRevision).toBeGreaterThan(0);
    expect(
      versions?.tracks.dialogue.history.at(-1)?.values["stable-2"]
    ).toMatchObject({ dialogue: "新的第二句台词" });
  });

  it("applies several edited shots in one checked batch", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const result = await saveStoryFilmEdits({
      userId: 1,
      storyId,
      expectedStoryRevision: before!.draft!.storyRevision,
      filmCreatedAt: filmAt,
      edits: [
        { shotId: "stable-1", field: "scriptText", value: "只改说明" },
        { shotId: "stable-3", field: "videoPrompt", value: "镜头拉远" },
      ],
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.actions.map(action => action.kind)).toEqual([
      "manuscript",
      "picture",
    ]);
    expect(result.plan.reusedShotIds).toEqual(["stable-2"]);
    expect(result.plan.requiresQuote).toBe(true);
    expect(result.storyRevision).toBe(before!.draft!.storyRevision + 2);
    const story = await getStoryById(storyId, 1);
    const stored = (story!.body as { shots: Array<Record<string, unknown>> })
      .shots;
    expect(stored[0]!.scriptText).toBe("只改说明");
    expect(stored[2]!.videoPrompt).toBe("镜头拉远");
  });

  it("does not write when another device already saved the story", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const result = await saveStoryFilmEdits({
      userId: 1,
      storyId,
      expectedStoryRevision: before!.draft!.storyRevision - 1,
      filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "dialogue", value: "不该落库" }],
    });
    expect(result.status).toBe("conflict");
    const story = await getStoryById(storyId, 1);
    expect(
      (story!.body as { shots: Array<Record<string, unknown>> }).shots[1]!
        .dialogue
    ).toBe("第2镜台词");
  });

  it("refuses to update from a film version that is not the stored one", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const result = await saveStoryFilmEdits({
      userId: 1,
      storyId,
      expectedStoryRevision: before!.draft!.storyRevision,
      filmCreatedAt: filmAt - 1,
      edits: [{ shotId: "stable-2", field: "dialogue", value: "旧版" }],
    });
    expect(result.status).toBe("conflict");
  });

  it("asks for clarification instead of writing an ambiguous target", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const result = await saveStoryFilmEdits({
      userId: 1,
      storyId,
      expectedStoryRevision: before!.draft!.storyRevision,
      filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-9", field: "dialogue", value: "无此镜" }],
    });
    expect(result.status).toBe("clarify");
    const story = await getStoryById(storyId, 1);
    expect((story!.body as { _revision?: number })._revision).toBe(
      before!.draft!.storyRevision
    );
  });

  it("does not silently claim subtitle or order edits are stored", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const result = await saveStoryFilmEdits({
      userId: 1,
      storyId,
      expectedStoryRevision: before!.draft!.storyRevision,
      filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "order", value: 1 }],
    });
    expect(result.status).toBe("clarify");
    if (result.status !== "clarify") return;
    expect(result.plan.clarification).toContain("网页编辑器");
    expect(memoryState.stories[0]!.body).toMatchObject({
      _revision: before!.draft!.storyRevision,
    });
  });
});

describe("startStoryFilmUpdate", () => {
  const executor = (filmCreatedAt = filmAt + 1000) => {
    const calls: unknown[] = [];
    const run: StoryFilmUpdateExecutor = async job => {
      calls.push(job);
      return { ok: true, filmCreatedAt };
    };
    return { calls, run };
  };

  it("saves a manuscript-only change without starting a render", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const fake = executor();
    const result = await startStoryFilmUpdate({
      userId: 1, storyId, expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-1", field: "scriptText", value: "只改说明" }],
    }, fake.run);
    expect(result.status).toBe("saved");
    expect(fake.calls).toEqual([]);
  });

  it("queues an audio-only export and reports it through the receipt", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const fake = executor();
    const result = await startStoryFilmUpdate({
      userId: 1, storyId, expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "sound", value: "雨声渐强" }],
    }, fake.run);
    expect(result.status).toBe("queued");
    if (result.status !== "queued") return;
    await waitForStoryFilmUpdateJob(result.job.id);
    expect(await readStoryFilmUpdateStatus({ userId: 1, storyId, jobId: result.job.id })).toMatchObject({
      status: "succeeded", filmCreatedAt: filmAt + 1000,
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("stops a dialogue change at the quote boundary", async () => {
    const storyId = await seed();
    const before = await readStoryFilmState({ userId: 1, storyId });
    const fake = executor();
    const result = await startStoryFilmUpdate({
      userId: 1, storyId, expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "dialogue", value: "新的台词" }],
    }, fake.run);
    expect(result.status).toBe("quote_required");
    if (result.status !== "quote_required") return;
    expect(result.plan.generatedMedia).toEqual(["voice"]);
    expect(result.job.quote?.media).toEqual(["voice"]);
    expect(result.job.quote?.estimatedCny).toBeGreaterThan(0);
    expect(fake.calls).toEqual([]);
  });

  it("quotes one picture change and only generates after explicit confirmation", async () => {
    const storyId = await seed();
    const image = await createGeneratedImage({ storyId, userId: 1, shotNo: "2", shotIdentity: "stable-2",
      imageUrl: "/api/images/picture.png", imageKey: "picture.png", prompt: "窗边", isCurrent: true });
    await assignStoryImageToShot({ imageId: image.id, storyId, userId: 1, shotNo: "2", shotIdentity: "stable-2" });
    memoryState.storyTimelines.push({ id: 500, storyId, userId: 1, version: 1,
      items: [{ stableShotId: "stable-2", included: true, position: 0, plannedDurationMs: 5000,
        durationFrames: timelineMsToFrames(5000), transform: DEFAULT_TIMELINE_TRANSFORM }],
      createdAt: new Date(), updatedAt: new Date() } as never);
    const before = await readStoryFilmState({ userId: 1, storyId });
    const fake = executor();
    const started = await startStoryFilmUpdate({
      userId: 1, storyId, expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "videoPrompt", value: "镜头缓慢推近" }],
    }, fake.run);
    expect(started.status).toBe("quote_required");
    if (started.status !== "quote_required") return;
    expect(started.job.quote?.estimatedCny).toBeCloseTo(0.54, 2);
    expect(fake.calls).toEqual([]);
    const rejected = await confirmStoryFilmUpdate({ userId: 1, storyId, jobId: started.job.id,
      accepted: true, maxCny: 0.1 }, fake.run);
    expect(rejected).toBeNull();
    const confirmed = await confirmStoryFilmUpdate({ userId: 1, storyId, jobId: started.job.id,
      accepted: true, maxCny: 10 }, fake.run);
    expect(confirmed?.status).toMatch(/queued|running/);
    await waitForStoryFilmUpdateJob(started.job.id);
    expect(await readStoryFilmUpdateStatus({ userId: 1, storyId, jobId: started.job.id })).toMatchObject({
      status: "succeeded", filmCreatedAt: filmAt + 1000,
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("quotes a prompt-only redraw as image plus video", async () => {
    const storyId = await seed();
    const image = await createGeneratedImage({ storyId, userId: 1, shotNo: "2", shotIdentity: "stable-2",
      imageUrl: "/api/images/picture.png", imageKey: "picture.png", prompt: "窗边", isCurrent: true });
    await assignStoryImageToShot({ imageId: image.id, storyId, userId: 1, shotNo: "2", shotIdentity: "stable-2" });
    memoryState.storyTimelines.push({ id: 505, storyId, userId: 1, version: 1,
      items: [{ stableShotId: "stable-2", included: true, position: 0, plannedDurationMs: 5000,
        durationFrames: timelineMsToFrames(5000), transform: DEFAULT_TIMELINE_TRANSFORM }],
      createdAt: new Date(), updatedAt: new Date() } as never);
    const before = await readStoryFilmState({ userId: 1, storyId });
    const fake = executor();
    const started = await startStoryFilmUpdate({
      userId: 1, storyId, expectedStoryRevision: before!.draft!.storyRevision, filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "promptDraft", value: "木桌上多一只白瓷杯" }],
    }, fake.run);
    expect(started.status).toBe("quote_required");
    if (started.status !== "quote_required") return;
    expect(started.job.quote?.media).toEqual(["image", "video"]);
    expect(started.job.quote?.estimatedCny).toBeGreaterThan(0.54);
    expect(fake.calls).toEqual([]);
  });

  it("does not queue anything when another device already saved", async () => {
    const storyId = await seed();
    const fake = executor();
    const result = await startStoryFilmUpdate({
      userId: 1, storyId, expectedStoryRevision: 1, filmCreatedAt: filmAt,
      edits: [{ shotId: "stable-2", field: "sound", value: "雨声" }],
    }, fake.run);
    expect(result.status).toBe("conflict");
    expect(fake.calls).toEqual([]);
  });
});

describe("first film generation", () => {
  const seedStoryboard = async (withTimeline = true) => {
    const { id } = await createStory({ userId: 1, title: "待生成短片",
      body: { _revision: 2, shots: [shot(1), shot(2)] } });
    if (withTimeline) {
      memoryState.storyTimelines.push({
        id: 900 + id, storyId: id, userId: 1, version: 1,
        items: [{ stableShotId: "stable-1", included: true, position: 0, plannedDurationMs: 3000 }],
        createdAt: new Date(), updatedAt: new Date(),
      } as never);
    }
    return id;
  };

  it("offers generation from a confirmed storyboard and queues the first render", async () => {
    const storyId = await seedStoryboard();
    const state = await readStoryFilmState({ userId: 1, storyId });
    expect(state?.film).toBeNull();
    expect(state?.capabilities).toMatchObject({ canPlay: false, canEdit: false, canGenerate: true });
    expect(state?.draft).toMatchObject({ filmCreatedAt: 0 });
    expect(state?.draft?.shots.map(item => item.shotId)).toEqual(["stable-1", "stable-2"]);
    const calls: unknown[] = [];
    const result = await startStoryFilmExport({ userId: 1, storyId,
      expectedStoryRevision: state!.draft!.storyRevision }, async job => {
      calls.push(job);
      return { ok: true, filmCreatedAt: 1_800_000_000_000 };
    });
    expect(result.status).toBe("queued");
    if (result.status !== "queued") return;
    expect(result.job.baseFilmCreatedAt).toBe(0);
    await waitForStoryFilmUpdateJob(result.job.id);
    expect(await readStoryFilmUpdateStatus({ userId: 1, storyId, jobId: result.job.id })).toMatchObject({
      status: "succeeded", filmCreatedAt: 1_800_000_000_000,
    });
    expect(calls).toHaveLength(1);
  });

  it("refuses to re-render a story that already has a film", async () => {
    const storyId = await seed();
    const result = await startStoryFilmExport({ userId: 1, storyId, expectedStoryRevision: 3 },
      async () => ({ ok: true, filmCreatedAt: 1 }));
    expect(result.status).toBe("conflict");
  });

  it("does not offer generation without a confirmed timeline", async () => {
    const storyId = await seedStoryboard(false);
    const state = await readStoryFilmState({ userId: 1, storyId });
    expect(state?.capabilities.canGenerate).toBe(false);
    const result = await startStoryFilmExport({ userId: 1, storyId,
      expectedStoryRevision: state!.draft!.storyRevision });
    expect(result.status).toBe("empty");
  });
});

describe("film version metadata", () => {
  it("labels a version with its author and parent export", async () => {
    const { id } = await createStory({ userId: 1, title: "协作版本", body: { _revision: 1, shots: [shot(1)] } });
    const first = filmAt - 1000, second = filmAt;
    const ranges = [{ shotNo: 1, shotId: "stable-1", startMs: 0, endMs: 3000 }];
    await updateStoryBodyIfRevision({ id, userId: 1, expectedRevision: 1, body: {
      _revision: 2,
      shots: [shot(1)],
      videoWorkflow: { schemaVersion: 1, versions: [
        { id: "v1", number: 1, author: { userId: 1, name: "作者A" }, exports: [
          { status: "ready", videoUrl: `/api/videos/export-${id}-${first}.mp4`, durationSec: 3, shotRanges: ranges },
        ] },
        { id: "v2", number: 2, parentId: "v1", author: { userId: 2, name: "朋友B" }, exports: [
          { status: "ready", videoUrl: `/api/videos/export-${id}-${second}.mp4`, durationSec: 3, shotRanges: ranges },
        ] },
      ] },
    } });
    const state = await readStoryFilmState({ userId: 1, storyId: id });
    expect(state?.versions).toEqual(expect.arrayContaining([
      expect.objectContaining({ createdAt: first, authorName: "作者A", source: "local" }),
      expect.objectContaining({ createdAt: second, authorName: "朋友B", parentCreatedAt: first }),
    ]));
  });
});
