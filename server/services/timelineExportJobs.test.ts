import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportResult, TimelineExportStage } from "./videoExport";

type Deferred = {
  promise: Promise<ExportResult>;
  resolve: (value: ExportResult) => void;
  reject: (reason?: unknown) => void;
  onStage?: (stage: TimelineExportStage) => void;
};

const calls: Array<{ key: string; deferred: Deferred }> = [];
let inFlight = 0;
let peakInFlight = 0;

vi.mock("./videoExport", () => ({
  exportStoryTimeline: vi.fn(
    (options: {
      userId: number;
      storyId: number;
      onStage?: (stage: TimelineExportStage) => void;
    }) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      let resolve!: (value: ExportResult) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<ExportResult>((res, rej) => {
        resolve = res;
        reject = rej;
      }).finally(() => {
        inFlight -= 1;
      });
      const deferred: Deferred = { promise, resolve, reject, onStage: options.onStage };
      calls.push({ key: `${options.userId}:${options.storyId}`, deferred });
      return promise;
    }
  ),
}));

import {
  getTimelineExportJob,
  getTimelineExportQueueStats,
  startTimelineExportJob,
} from "./timelineExportJobs";

const baseOptions = (userId: number, storyId: number) => ({
  userId,
  storyId,
  expectedRevision: 1,
  targetAspectRatio: "1:1" as const,
  resolution: 1080 as const,
  fallbackToLatestTake: false,
});

const flush = () => new Promise(resolve => setTimeout(resolve, 10));

describe("timelineExportJobs global concurrency queue", () => {
  beforeEach(() => {
    calls.length = 0;
    inFlight = 0;
    peakInFlight = 0;
    delete process.env.TIMELINE_EXPORT_MAX_CONCURRENCY;
  });

  afterEach(async () => {
    // Drain any unfinished deferred jobs so module state stays clean.
    while (calls.some(c => c)) {
      const pending = calls.shift();
      pending?.deferred.resolve({
        status: "ok",
        videoUrl: "/api/videos/export-test.mp4",
        videoKey: "export-test.mp4",
        durationSec: 1,
        segmentCount: 1,
        skipped: [],
      });
      await flush();
    }
  });

  it("serializes concurrent exports (max 1), deduplicates per story, and drains FIFO", async () => {
    const j1 = startTimelineExportJob(baseOptions(101, 1));
    const j1Dup = startTimelineExportJob(baseOptions(101, 1));
    const j2 = startTimelineExportJob(baseOptions(102, 2));
    const j3 = startTimelineExportJob(baseOptions(103, 3));

    expect(j1).toEqual({ status: "running", stage: "preparing" });
    expect(j1Dup).toEqual(j1);
    expect(j2).toEqual({ status: "running", stage: "queued", queuePosition: 1 });
    expect(j3).toEqual({ status: "running", stage: "queued", queuePosition: 2 });
    expect(getTimelineExportQueueStats()).toEqual({ active: 1, queued: 2 });
    expect(calls.map(c => c.key)).toEqual(["101:1"]);
    expect(peakInFlight).toBe(1);

    // First job finishes with error -> queue MUST still advance to j2 (no deadlock).
    calls[0].deferred.reject(new Error("boom"));
    await flush();

    expect(getTimelineExportJob(101, 1)).toEqual({
      status: "error",
      stage: "preparing",
      error: "boom",
    });
    expect(calls.map(c => c.key)).toEqual(["101:1", "102:2"]);
    expect(getTimelineExportJob(102, 2)).toEqual({ status: "running", stage: "preparing" });
    expect(getTimelineExportJob(103, 3)).toEqual({
      status: "running",
      stage: "queued",
      queuePosition: 1,
    });
    expect(getTimelineExportQueueStats()).toEqual({ active: 1, queued: 1 });

    // Second job succeeds -> j3 starts.
    calls[1].deferred.resolve({
      status: "ok",
      videoUrl: "/api/videos/export-2.mp4",
      videoKey: "export-2.mp4",
      durationSec: 5,
      segmentCount: 1,
      skipped: [],
    });
    await flush();

    expect(getTimelineExportJob(102, 2)?.status).toBe("ok");
    expect(calls.map(c => c.key)).toEqual(["101:1", "102:2", "103:3"]);
    expect(getTimelineExportJob(103, 3)).toEqual({ status: "running", stage: "preparing" });

    // Third job succeeds -> queue idle.
    calls[2].deferred.resolve({
      status: "ok",
      videoUrl: "/api/videos/export-3.mp4",
      videoKey: "export-3.mp4",
      durationSec: 6,
      segmentCount: 1,
      skipped: [],
    });
    await flush();

    expect(getTimelineExportJob(103, 3)?.status).toBe("ok");
    expect(getTimelineExportQueueStats()).toEqual({ active: 0, queued: 0 });
    expect(peakInFlight).toBe(1);
  });
});
