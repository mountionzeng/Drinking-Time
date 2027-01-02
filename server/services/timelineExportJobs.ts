import { exportStoryTimeline, type ExportResult, type TimelineExportStage } from "./videoExport";

type ExportOptions = Omit<Parameters<typeof exportStoryTimeline>[0], "onStage">;

export type TimelineExportJob =
  | { status: "running"; stage: TimelineExportStage; queuePosition?: number }
  | { status: "error"; stage: TimelineExportStage; error: string }
  | Extract<ExportResult, { status: "ok" }>;

type QueuedExport = {
  key: string;
  options: ExportOptions;
  entry: Extract<TimelineExportJob, { status: "running" }>;
};

const jobs = new Map<string, TimelineExportJob>();
const queue: QueuedExport[] = [];
let activeExports = 0;

function maxConcurrentExports(): number {
  const raw = Number.parseInt(process.env.TIMELINE_EXPORT_MAX_CONCURRENCY ?? "", 10);
  if (Number.isFinite(raw) && raw >= 1) return raw;
  return 1;
}

function refreshQueuePositions(): void {
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    const next: Extract<TimelineExportJob, { status: "running" }> = {
      status: "running",
      stage: "queued",
      queuePosition: i + 1,
    };
    item.entry = next;
    jobs.set(item.key, next);
  }
}

function scheduleRetention(key: string, completed: TimelineExportJob): void {
  setTimeout(() => {
    if (jobs.get(key) === completed) jobs.delete(key);
  }, 60 * 60_000).unref();
}

function runExportTask(item: QueuedExport): void {
  activeExports += 1;
  let stage: TimelineExportStage = "preparing";
  const running: Extract<TimelineExportJob, { status: "running" }> = {
    status: "running",
    stage,
  };
  item.entry = running;
  jobs.set(item.key, running);

  const finish = (result: ExportResult) => {
    const completed: TimelineExportJob =
      result.status === "error" ? { ...result, stage } : result;
    jobs.set(item.key, completed);
    scheduleRetention(item.key, completed);
    activeExports = Math.max(0, activeExports - 1);
    pumpQueue();
  };

  let promise: Promise<ExportResult>;
  try {
    promise = Promise.resolve(
      exportStoryTimeline({
        ...item.options,
        onStage: next => {
          stage = next;
          jobs.set(item.key, { status: "running", stage });
        },
      })
    );
  } catch (cause) {
    finish({ status: "error", error: cause instanceof Error ? cause.message : "导出失败" });
    return;
  }

  void promise.then(finish, (cause: unknown) => {
    finish({ status: "error", error: cause instanceof Error ? cause.message : "导出失败" });
  });
}

function pumpQueue(): void {
  const limit = maxConcurrentExports();
  while (activeExports < limit && queue.length > 0) {
    const next = queue.shift()!;
    refreshQueuePositions();
    runExportTask(next);
  }
}

export function getTimelineExportJob(userId: number, storyId: number): TimelineExportJob | null {
  return jobs.get(`${userId}:${storyId}`) ?? null;
}

export function startTimelineExportJob(options: ExportOptions): TimelineExportJob {
  const key = `${options.userId}:${options.storyId}`;
  const current = jobs.get(key);
  if (current?.status === "running") return current;

  const item: QueuedExport = {
    key,
    options,
    entry: { status: "running", stage: "queued" },
  };

  if (activeExports < maxConcurrentExports() && queue.length === 0) {
    runExportTask(item);
    return jobs.get(key)!;
  }

  queue.push(item);
  refreshQueuePositions();
  return jobs.get(key)!;
}

/** Test-only helper to inspect current queue depth without exposing mutable state. */
export function getTimelineExportQueueStats(): { active: number; queued: number } {
  return { active: activeExports, queued: queue.length };
}
