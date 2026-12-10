import { beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { IMAGE_RECEIPT_CANDIDATES_PENDING, IMAGE_RECEIPT_LOOKUP_UNAVAILABLE } from "../../shared/imageOrderAdmission";
const m = vi.hoisted(() => ({ resume: vi.fn(), gpt: vi.fn(), chapter: null as any }));
vi.mock("./imageGen", async original => ({ ...await original<typeof import("./imageGen")>(), resume302MidjourneyTask: m.resume, resume302GptImageTask: m.gpt }));
vi.mock("../repositories/chapters", async original => ({ ...await original<typeof import("../repositories/chapters")>(), getChapter: async (id: number, userId: number) => id === 11 && userId === 122 ? m.chapter : null }));
process.env.DATABASE_URL = "";
const { createStory, getStoryById } = await import("../repositories/stories");
const runtime = await import("../repositories/runtime");
const { getStoryGeneratedImages } = await import("../repositories/images");
const { bookMjLatency } = await import("./bookMjLatency");
const { runModuleImageTask, readModuleImageTask, recoverModuleImageTask, resumePersistedBookImageFollows } = await import("./bookModuleImageRecovery");
const { prepareStoryBody, mergeStaleStoryBody } = await import("./storySync");
let scope: Parameters<typeof runModuleImageTask>[0];
beforeEach(async () => {
  vi.restoreAllMocks(); m.resume.mockReset(); m.gpt.mockReset();
  runtime.resetMemoryStateForTesting();
  const story = await createStory({ userId: 122, title: "任务恢复测试", body: { shots: [], text: "原内容" } });
  scope = { storyId: story.id, userId: 122, chapterId: 11, moduleId: "text-1", expectedText: "纸船", provider: "midjourney", requestId: randomUUID() };
  m.chapter = { storyId: story.id, blocks: { body: "纸船", writingStyle: [{ id: "text-1", format: "text", lineCount: 1 }] } };
});
async function pending() {
  return runModuleImageTask(scope, async hooks => {
    await hooks.onMidjourneyTaskAccepted("mj-turbo:paid-task");
    return { status: "error", error: "仍在生成", providerTaskId: "mj-turbo:paid-task" };
  });
}
it("keeps early candidates selectable, then finishes the same receipt after a restart past ten minutes", async () => {
  vi.useFakeTimers();
  const receipt="legnext:12345678-1234-1234-1234-123456789abc";
  const candidates=[0,1,2,3].map(i=>({candidateIndex:i,imageUrl:"/api/images/book-"+i+".png"}));
  const resume=vi.spyOn(await import("./legnextImage"),"resumeLegnextImage");
  try {
    await runModuleImageTask(scope,async hooks=>{
      await hooks.onProviderTaskAccepted(receipt);
      return {status:"error",providerTaskId:receipt};
    });
    resume.mockResolvedValue({status:"error",partialCandidates:[candidates[1],candidates[3]]});
    await recoverModuleImageTask(scope);
    await recoverModuleImageTask(scope);
    const partial=await readModuleImageTask(scope);
    expect(partial).toMatchObject({status:"accepted",candidates:[{candidateIndex:1},{candidateIndex:3}]});
    expect(await getStoryGeneratedImages(scope.storyId,122)).toHaveLength(2);
    const next=vi.fn();
    await runModuleImageTask({...scope,requestId:randomUUID()},next);
    expect(next).not.toHaveBeenCalled();
    vi.clearAllTimers();
    vi.setSystemTime(Date.now()+45*60_000);
    resume.mockResolvedValue({status:"ok",candidates});
    await resumePersistedBookImageFollows();
    await vi.advanceTimersByTimeAsync(6500);
    const done=await readModuleImageTask(scope);
    expect(done?.status).toBe("succeeded");
    expect(done?.candidates.map(c=>c.candidateIndex)).toEqual([0,1,2,3]);
    expect(done?.candidates[1]).toEqual(partial?.candidates[0]);
    expect(done?.candidates[3]).toEqual(partial?.candidates[1]);
    expect(await getStoryGeneratedImages(scope.storyId,122)).toHaveLength(4);
  } finally {vi.clearAllTimers();vi.useRealTimers();}
});
it("persists the receipt before polling and refuses a new request after reopening", async () => {
  await pending();
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "accepted", providerTaskId: "mj-turbo:paid-task" });
  const generate = vi.fn();
  await runModuleImageTask({ ...scope, requestId: randomUUID() }, generate);
  expect(generate).not.toHaveBeenCalled();
  expect((await getStoryById(scope.storyId, 122))?.body).toMatchObject({ text: "原内容" });
});
it("serializes simultaneous claims so only one request can buy an image", async () => {
  const generate = vi.fn(async () => ({ status: "error", error: "未确认", submissionUncertain: true }));
  await Promise.all([runModuleImageTask(scope, generate), runModuleImageTask({ ...scope, requestId: randomUUID() }, generate)]);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "unknown" });
});
it("preserves an unknown submission after an interrupted generator instead of showing a preparing task forever", async () => {
  await runModuleImageTask(scope, async () => { throw new Error("interrupted"); });
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "unknown" });
  const replay = vi.fn();
  await runModuleImageTask({ ...scope, requestId: randomUUID() }, replay);
  expect(replay).not.toHaveBeenCalled();
});
it("reopens a thrown submit without a receipt for reconciliation only",async()=>{
  const send=vi.fn(async()=>{throw Error("connection closed");});
  await runModuleImageTask(scope,send);
  expect(await readModuleImageTask(scope)).toMatchObject({status:"unknown"});
  expect(await runModuleImageTask({...scope,requestId:randomUUID()},send)).toMatchObject({submissionUncertain:true,error:expect.stringContaining("待核对")});
  expect(send).toHaveBeenCalledTimes(1);
});
it("does not hold the persistence lock during generation or block a different module", async () => {
  m.chapter.blocks.body = "纸船\n灯塔";
  m.chapter.blocks.writingStyle.push({ id: "text-2", format: "text", lineCount: 1 });
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; });
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const first = runModuleImageTask(scope, async hooks => {
    await hooks.onMidjourneyTaskAccepted("mj-turbo:waiting-task");
    started();
    await waiting;
    return { status: "error", providerTaskId: "mj-turbo:waiting-task" };
  });
  try {
    await entered;
    const second = vi.fn(async () => ({ status: "error", error: "明确未提交" }));
    await runModuleImageTask({ ...scope, moduleId: "text-2", expectedText: "灯塔", requestId: randomUUID() }, second);
    expect(second).toHaveBeenCalledTimes(1);
    expect(await readModuleImageTask(scope)).toMatchObject({ status: "accepted", providerTaskId: "mj-turbo:waiting-task" });
  } finally { release(); await first; }
});
it("recovers only the saved provider task and stores concurrent results exactly once", async () => {
  await pending();
  m.resume.mockResolvedValue({ status: "ok", candidates: [{ imageUrl: "/api/images/recovered.png", imageKey: "recovered.png" }] });
  const results = await Promise.all([recoverModuleImageTask(scope), recoverModuleImageTask(scope)]);
  expect(results.every(r => r.status === "ok")).toBe(true);
  expect(m.resume).toHaveBeenCalledWith("mj-turbo:paid-task", expect.any(Object));
  expect(m.gpt).not.toHaveBeenCalled();
  expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(1);
  await recoverModuleImageTask(scope);
  expect(m.resume).toHaveBeenCalledTimes(1);
  expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(1);
});
it("finishes a fast MJ receipt with the book closed and keeps the new candidates available", async () => {
  const legnext = await import("./legnextImage");
  vi.useFakeTimers();
  const resume = vi.spyOn(legnext, "resumeLegnextImage")
    .mockResolvedValueOnce({ status: "error", errorCode: "timeout_pending", message: "waiting" })
    .mockResolvedValueOnce({ status: "ok", imageUrl: "/api/images/ready.png", candidates: [{ imageUrl: "/api/images/ready.png" }] });
  try {
    const generate = vi.fn(async (hooks: import("./bookModuleImageRecovery").ModuleImageHooks) => {
      await hooks.onProviderTaskAccepted("legnext:existing");
      return { status: "error", providerTaskId: "legnext:existing" };
    });
    await runModuleImageTask(scope, generate);
    await vi.advanceTimersByTimeAsync(16_001);
    expect(resume).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await readModuleImageTask(scope)).toMatchObject({ status: "succeeded", inserted: false, candidates: [{ imageUrl: "/api/images/ready.png" }] });
  } finally { vi.useRealTimers(); }
});

it("stops polling after the provider explicitly fails an accepted receipt", async () => {
  await pending();
  m.resume.mockResolvedValue({ status: "error", providerConfirmedFailure: true, message: "confirmed failure" });
  await recoverModuleImageTask(scope);
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "failed", error: "confirmed failure" });
  await recoverModuleImageTask(scope);
  expect(m.resume).toHaveBeenCalledTimes(1);
});

it("collects the four 302 candidates in the legacy store after closing the book", async () => {
  vi.useFakeTimers();
  try {
    const candidates = [1, 2, 3, 4].map(i => ({imageUrl: "/api/images/302-" + i + ".png"}));
    m.resume.mockResolvedValueOnce({status:"error", errorCode:"timeout_pending"})
      .mockResolvedValueOnce({status:"ok", candidates});
    await pending();
    await vi.advanceTimersByTimeAsync(16_001);
    expect(m.resume.mock.calls.map(([id]) => id)).toEqual(["mj-turbo:paid-task", "mj-turbo:paid-task"]);
    expect(await readModuleImageTask(scope)).toMatchObject({status:"succeeded", candidates});
    const generate = vi.fn();
    await runModuleImageTask(scope, generate);
    expect(generate).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it("retains accepted receipts after a failed recovery, even if the provider omits the receipt", async () => {
  await pending(); m.resume.mockResolvedValue({ status: "error", message: "HTTP 503" });
  expect(await recoverModuleImageTask(scope)).toMatchObject({ status: "error", pending: true, providerTaskId: "mj-turbo:paid-task" });
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "accepted", providerTaskId: "mj-turbo:paid-task" });
});
it("persists lookup and download states across reopening, then saves the same order only once", async () => {
  await pending();
  const receipt = "mj-turbo:paid-task";
  m.resume.mockResolvedValueOnce({ status: "error", message: IMAGE_RECEIPT_LOOKUP_UNAVAILABLE })
    .mockResolvedValueOnce({ status: "error", message: IMAGE_RECEIPT_CANDIDATES_PENDING })
    .mockResolvedValueOnce({ status: "ok", imageUrl: "/api/images/late-302.png" });
  for (const message of [IMAGE_RECEIPT_LOOKUP_UNAVAILABLE, IMAGE_RECEIPT_CANDIDATES_PENDING]) {
    expect(await recoverModuleImageTask(scope)).toMatchObject({ pending: true, error: message });
    expect(await readModuleImageTask(scope)).toMatchObject({ status: "accepted", providerTaskId: receipt, error: message });
    const generate = vi.fn();
    await runModuleImageTask({ ...scope, requestId: randomUUID() }, generate);
    expect(generate).not.toHaveBeenCalled();
  }
  expect(await recoverModuleImageTask(scope)).toMatchObject({ status: "ok" });
  expect(await recoverModuleImageTask(scope)).toMatchObject({ status: "ok" });
  expect(m.resume.mock.calls.map(([id]) => id)).toEqual([receipt, receipt, receipt]);
  expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(1);
});
it("rejects foreign owners and other modules without querying the provider", async () => {
  await pending();
  await expect(recoverModuleImageTask({ ...scope, userId: 999 })).rejects.toThrow();
  await expect(recoverModuleImageTask({ ...scope, moduleId: "another" })).rejects.toThrow();
  await expect(runModuleImageTask({ ...scope, chapterId: 99 }, vi.fn())).rejects.toThrow();
  expect(m.resume).not.toHaveBeenCalled();
});
it("rejects stale source text before any model work", async () => {
  const generate = vi.fn();
  await expect(runModuleImageTask({ ...scope, expectedText: "旧稿" }, generate)).rejects.toThrow("已变化");
  expect(generate).not.toHaveBeenCalled();
});
it("keeps late results in the warehouse after the source changed", async () => {
  await pending(); m.chapter.blocks.body = "修改后的正文";
  m.resume.mockResolvedValue({ status: "ok", imageUrl: "/api/images/late.png" });
  await recoverModuleImageTask(scope);
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "succeeded", sourceChanged: true, inserted: false });
  expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(1);
});
it("replays the same request after insertion; only a new confirmed request may buy again", async () => {
  await pending(); m.resume.mockResolvedValue({ status: "ok", imageUrl: "/api/images/done.png" });
  await recoverModuleImageTask(scope); m.chapter.blocks.body += "\n![图片](/api/images/done.png)";
  const generate = vi.fn(async () => ({ status: "error", error: "明确未提交" }));
  await runModuleImageTask(scope, generate); expect(generate).not.toHaveBeenCalled();
  await runModuleImageTask({ ...scope, requestId: randomUUID() }, generate); expect(generate).toHaveBeenCalledTimes(1);
});
it("never starts provider work when the initial durable claim cannot be written", async () => {
  vi.spyOn(runtime, "persistMemoryState").mockRejectedValueOnce(new Error("disk full"));
  const generate = vi.fn();
  await expect(runModuleImageTask(scope, generate)).rejects.toThrow("disk full");
  expect(generate).not.toHaveBeenCalled(); expect(await readModuleImageTask(scope)).toBeNull();
});
it("rolls back candidate insertion on a failed flush and retains the recoverable receipt", async () => {
  await pending(); m.resume.mockResolvedValue({ status: "ok", imageUrl: "/api/images/retry-store.png" });
  vi.spyOn(runtime, "persistMemoryState").mockRejectedValueOnce(new Error("disk full"));
  await expect(recoverModuleImageTask(scope)).rejects.toThrow("disk full");
  expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(0);
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "accepted", providerTaskId: "mj-turbo:paid-task" });
  await recoverModuleImageTask(scope); expect(await getStoryGeneratedImages(scope.storyId, 122)).toHaveLength(1);
});
it("generic story saves cannot fabricate, erase, or replace task receipts", async () => {
  await pending(); const body = (await getStoryById(scope.storyId, 122))!.body as Record<string, unknown>;
  const saved = prepareStoryBody({ ...body, bookModuleImageTasks: [] }, 10, body);
  expect(saved.bookModuleImageTasks).toEqual(body.bookModuleImageTasks);
  expect(prepareStoryBody({ bookModuleImageTasks: [{ id: "forged" }] }, 1).bookModuleImageTasks).toBeUndefined();
  expect(mergeStaleStoryBody(body, { bookModuleImageTasks: [] }, 11).bookModuleImageTasks).toEqual(body.bookModuleImageTasks);
});

it("can explicitly replace an uninserted success once across two windows", async () => {
  const ready = (name: string) => async (hooks: any) => {
    await hooks.onPrepared?.({ prompt: name, promptBillings: [] });
    await hooks.storeCandidates([{ imageUrl: "/api/images/" + name + ".png" }], { prompt: name });
    return { status: "ok" };
  };
  await runModuleImageTask(scope, ready("first"));
  const previous = await readModuleImageTask(scope);
  expect(previous).toMatchObject({status:"succeeded",inserted:false});
  const generate = vi.fn(ready("second"));
  await Promise.all([1,2].map(() => runModuleImageTask({ ...scope, previousTaskId: previous!.id, requestId: randomUUID() }, generate)));
  expect(generate).toHaveBeenCalledTimes(1);
  expect((await readModuleImageTask(scope))?.candidates[0].imageUrl).toBe("/api/images/second.png");
  // The browser starts with its own UUID. The repeat-purchase guard uses the previous round's ID.
  const original = await readModuleImageTask(scope, { requestId: scope.requestId });
  expect(original?.candidates[0].imageUrl).toBe("/api/images/first.png");
  const replacement = { requestId: randomUUID(), previousTaskId: previous!.id };
  expect((await readModuleImageTask(scope, replacement))?.candidates[0].imageUrl).toBe("/api/images/second.png");
  expect(await readModuleImageTask(scope, { requestId: replacement.requestId })).toBeNull();
  expect(await readModuleImageTask({...scope,moduleId:"other"}, replacement)).toBeNull();
  await expect(readModuleImageTask({...scope,userId:999},replacement)).rejects.toThrow();
  expect(generate).toHaveBeenCalledTimes(1);
});

it("marks a submit cut off before acceptance as unknown without a receipt", async () => {
  const send = vi.fn(async () => { throw Error("connection closed"); });
  await runModuleImageTask(scope, send);
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "unknown" });
  expect((await readModuleImageTask(scope))?.providerTaskId).toBeUndefined();
  expect((await readModuleImageTask(scope))?.error).toContain("待核对");
  expect((await readModuleImageTask(scope))?.error).not.toContain("尚未取回候选");
  expect(send).toHaveBeenCalledTimes(1);
});
it("starts query-only recovery when the first receipt arrives after the response", async () => {
  vi.useFakeTimers();
  try {
    let accept!: (receipt: string) => Promise<void>;
    const submit = vi.fn(async (hooks: import("./bookModuleImageRecovery").ModuleImageHooks) => {
      accept = hooks.onMidjourneyTaskAccepted;
      return { status: "error", submissionUncertain: true };
    });
    await runModuleImageTask(scope, submit);
    expect(await readModuleImageTask(scope)).toMatchObject({status:"unknown"});
    m.resume.mockResolvedValue({status:"ok",imageUrl:"/api/images/late-receipt.png"});
    await accept("mj-turbo:late");
    await vi.advanceTimersByTimeAsync(6500);
    expect(await readModuleImageTask(scope)).toMatchObject({status:"succeeded"});
    expect(submit).toHaveBeenCalledTimes(1);
    expect(m.resume).toHaveBeenCalledTimes(1);
  } finally { vi.clearAllTimers(); vi.useRealTimers(); }
});

it("follows a persisted receipt after a latency restart without buying a new order", async () => {
  vi.useFakeTimers();
  try {
  await pending();
  vi.clearAllTimers(); // the previous process's timers no longer exist
  const snapshot = bookMjLatency.snapshot();
  expect(snapshot.follows.some(follow => follow.receipt === "mj-turbo:paid-task")).toBe(true);
  bookMjLatency.restore({ avoidUntil: { legnext: 0, "302": 0 }, pending: [], follows: [] });
  bookMjLatency.restore(snapshot);
  expect(bookMjLatency.activeFollows().some(follow => follow.receipt === "mj-turbo:paid-task")).toBe(true);
  m.resume.mockResolvedValue({ status: "ok", imageUrl: "/api/images/done.png", imageKey: "done.png" });
  const generate = vi.fn();
  await runModuleImageTask({ ...scope, requestId: randomUUID() }, generate);
  expect(generate).not.toHaveBeenCalled();
  await resumePersistedBookImageFollows();
  await vi.advanceTimersByTimeAsync(6500);
  expect(await readModuleImageTask(scope)).toMatchObject({ status: "succeeded" });
  expect(m.resume).toHaveBeenCalledWith("mj-turbo:paid-task", expect.any(Object));
  expect(m.resume).toHaveBeenCalledTimes(1);
  } finally { vi.clearAllTimers(); vi.useRealTimers(); }
});
