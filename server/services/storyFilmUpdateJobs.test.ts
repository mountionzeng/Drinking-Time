import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FilmUpdatePlan } from "../../shared/storyFilmUpdate";
import {
  confirmStoryFilmUpdateJob,
  readStoryFilmUpdateJob,
  reloadStoryFilmUpdateJobsForTesting,
  resetStoryFilmUpdateJobsForTesting,
  retryStoryFilmUpdateJob,
  startStoryFilmUpdateJob,
  waitForStoryFilmUpdateJob,
  type StoryFilmUpdateExecutor,
} from "./storyFilmUpdateJobs";

const plan = (overrides: Partial<FilmUpdatePlan> = {}): FilmUpdatePlan => ({
  status: "ready",
  actions: [{ kind: "subtitle", shotIds: ["stable-1"] }],
  changes: [],
  changedShotIds: ["stable-1"],
  reusedShotIds: ["stable-2"],
  generatedMedia: [],
  renderRequired: true,
  requiresQuote: false,
  ...overrides,
});

const edits = [{ shotId: "stable-1", field: "subtitle" as const, value: "新字幕" }];
let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "film-update-jobs-"));
  process.env.STORY_FILM_UPDATE_JOBS_FILE = path.join(dir, "jobs.json");
  resetStoryFilmUpdateJobsForTesting();
});
afterEach(async () => {
  resetStoryFilmUpdateJobsForTesting();
  delete process.env.STORY_FILM_UPDATE_JOBS_FILE;
  await rm(dir, { recursive: true, force: true });
});

describe("story film update jobs", () => {
  it("records stages and publishes the finished version", async () => {
    const executor: StoryFilmUpdateExecutor = async (_job, onStage) => {
      onStage("preparing");
      onStage("picture");
      onStage("file");
      return { ok: true, filmCreatedAt: 900 };
    };
    const started = await startStoryFilmUpdateJob({
      userId: 1, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3,
      plan: plan(), edits,
    }, executor);
    expect(started.status).toBe("queued");
    await waitForStoryFilmUpdateJob(started.id);
    const done = await readStoryFilmUpdateJob({ storyId: 2, jobId: started.id });
    expect(done).toMatchObject({ status: "succeeded", filmCreatedAt: 900 });
    expect(done?.stage).toBeUndefined();
  });

  it("returns the same receipt for a repeated click with the same edits", async () => {
    let runs = 0;
    const executor: StoryFilmUpdateExecutor = async () => {
      runs += 1;
      return { ok: true, filmCreatedAt: 901 };
    };
    const input = {
      userId: 1, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3,
      plan: plan(), edits,
    };
    const first = await startStoryFilmUpdateJob(input, executor);
    await waitForStoryFilmUpdateJob(first.id);
    const second = await startStoryFilmUpdateJob(input, executor);
    expect(second.id).toBe(first.id);
    expect(runs).toBe(1);
  });

  it("waits for the existing quote flow before spending budget", async () => {
    let runs = 0;
    const executor: StoryFilmUpdateExecutor = async () => {
      runs += 1;
      return { ok: true, filmCreatedAt: 902 };
    };
    const job = await startStoryFilmUpdateJob({
      userId: 1, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3,
      plan: plan({ requiresQuote: true, generatedMedia: ["voice"] }), edits,
    }, executor);
    expect(job.status).toBe("awaiting_confirmation");
    expect(runs).toBe(0);
    await waitForStoryFilmUpdateJob(job.id);
    expect((await readStoryFilmUpdateJob({ storyId: 2, jobId: job.id }))?.status).toBe("awaiting_confirmation");
  });

  it("only starts a quoted job after the author accepts a sufficient ceiling", async () => {
    let runs = 0;
    const executor: StoryFilmUpdateExecutor = async () => {
      runs += 1;
      return { ok: true, filmCreatedAt: 905 };
    };
    const started = await startStoryFilmUpdateJob({
      userId: 1, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3,
      plan: plan({ requiresQuote: true, generatedMedia: ["video"] }), edits,
      quote: { currency: "CNY", estimatedCny: 0.54, shotIds: ["stable-1"], media: ["video"] },
    }, executor);
    expect(started.status).toBe("awaiting_confirmation");
    expect(await confirmStoryFilmUpdateJob({ storyId: 2, jobId: started.id, accepted: true, maxCny: 0.1 }, executor))
      .toBeNull();
    expect(runs).toBe(0);
    const confirmed = await confirmStoryFilmUpdateJob({ storyId: 2, jobId: started.id, accepted: true, maxCny: 1 }, executor);
    expect(confirmed?.status).toMatch(/queued|running/);
    await waitForStoryFilmUpdateJob(started.id);
    expect(await readStoryFilmUpdateJob({ storyId: 2, jobId: started.id })).toMatchObject({
      status: "succeeded", filmCreatedAt: 905,
    });
    expect(runs).toBe(1);
  });

  it("keeps the failure and retries the same plan", async () => {
    let attempts = 0;
    const executor: StoryFilmUpdateExecutor = async () => {
      attempts += 1;
      return attempts === 1 ? { ok: false, error: "文件导出失败" } : { ok: true, filmCreatedAt: 903 };
    };
    const started = await startStoryFilmUpdateJob({
      userId: 1, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3, plan: plan(), edits,
    }, executor);
    await waitForStoryFilmUpdateJob(started.id);
    expect(await readStoryFilmUpdateJob({ storyId: 2, jobId: started.id })).toMatchObject({
      status: "failed", error: "文件导出失败", attempt: 1,
    });
    const retried = await retryStoryFilmUpdateJob({ storyId: 2, jobId: started.id }, executor);
    expect(retried).toMatchObject({ id: started.id, status: "queued", attempt: 2 });
    await waitForStoryFilmUpdateJob(started.id);
    expect(await readStoryFilmUpdateJob({ storyId: 2, jobId: started.id })).toMatchObject({
      status: "succeeded", filmCreatedAt: 903,
    });
  });

  it("never reports a restarted process's job as still running", async () => {
    const record = {
      id: "job-restart", userId: 1, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3,
      fingerprint: "a".repeat(64), plan: plan(), status: "running", stage: "media",
      attempt: 1, createdAt: 1, updatedAt: 2,
    };
    await writeFile(process.env.STORY_FILM_UPDATE_JOBS_FILE!, JSON.stringify([record]), "utf8");
    resetStoryFilmUpdateJobsForTesting();
    await reloadStoryFilmUpdateJobsForTesting();
    const job = await readStoryFilmUpdateJob({ storyId: 2, jobId: "job-restart" });
    expect(job?.status).toBe("interrupted");
    expect(job?.error).toContain("可重试");
  });

  it("keeps completed receipts across a reload and scopes them to their story and owner", async () => {
    const executor: StoryFilmUpdateExecutor = async () => ({ ok: true, filmCreatedAt: 904 });
    const started = await startStoryFilmUpdateJob({
      userId: 7, storyId: 2, baseFilmCreatedAt: 800, storyRevision: 3, plan: plan(), edits,
    }, executor);
    await waitForStoryFilmUpdateJob(started.id);
    resetStoryFilmUpdateJobsForTesting();
    await reloadStoryFilmUpdateJobsForTesting();
    expect(await readStoryFilmUpdateJob({ storyId: 2, jobId: started.id, userId: 7 })).toMatchObject({
      status: "succeeded", filmCreatedAt: 904,
    });
    expect(await readStoryFilmUpdateJob({ storyId: 2, jobId: started.id, userId: 8 })).toBeNull();
    expect(await readStoryFilmUpdateJob({ storyId: 3, jobId: started.id })).toBeNull();
  });
});
