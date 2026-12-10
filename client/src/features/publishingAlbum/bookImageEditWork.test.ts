import { expect, it, vi } from "vitest";
import { continueBookImageWork, reopenBookImageWork, saveBookImageWork, transitionBookImageWork, type BookImageWork } from "./bookImageEditWork";

const closed: BookImageWork = {phase:"dismissed",request:"裁掉左边，改成正方形。换成清晨色调"};
it("opens an old dismissed square at its quote, without executing either step", () => {
  expect(reopenBookImageWork({...closed,cropped:true})).toMatchObject({phase:"quote",request:closed.request,cropped:true});
  expect(reopenBookImageWork(closed).phase).toBe("crop");
});
it("reopens closed receipt states without offering a second purchase", () => {
  expect(reopenBookImageWork({...closed,pausedFrom:"sending"}).phase).toBe("sending");
  expect(reopenBookImageWork({...closed,message:"提交结果待核实"}).phase).toBe("unknown");
  expect(reopenBookImageWork({...closed,taskId:"t"})).toMatchObject({phase:"sending",taskId:"t"});
  expect(reopenBookImageWork({...closed,pausedFrom:"failed",message:"服务拒绝请求"}).phase).toBe("failed");
});

it("opens a new quote with the complete original request after an interruption", () => {
  const interrupted: BookImageWork = {
    phase: "unknown", request: closed.request, cropped: true, chatId: "old-receipt",
    confirmedCny: 1.43, attemptId: "old-attempt", submittedAt: 12, message: "连接中断",
  };
  expect(continueBookImageWork(interrupted)).toEqual({
    request: closed.request, phase: "quote", cropped: true, cropChoice: undefined, retryMayDuplicate: true,
  });
  expect(continueBookImageWork({ ...interrupted, taskId: "original-task" })).toBeNull();
  expect(continueBookImageWork({ ...interrupted, taskId: "failed-task", phase: "failed" }))
    .toMatchObject({ phase: "quote", request: closed.request, retryMayDuplicate: false });
});

it("claims a retry once and prevents an older response from replacing its request", async () => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key), setItem: (key: string, value: string) => store.set(key, value) });
  vi.stubGlobal("navigator", {});
  try {
    const interrupted: BookImageWork = { phase: "unknown", request: "改成晚上", attemptId: "old" };
    const quote = continueBookImageWork(interrupted)!;
    const sending = { ...quote, phase: "sending" as const, attemptId: "new" };
    saveBookImageWork("fixture", interrupted);
    expect(await transitionBookImageWork("fixture", interrupted, quote)).toBe(true);
    expect(await transitionBookImageWork("fixture", quote, sending)).toBe(true);
    expect(await transitionBookImageWork("fixture", quote, sending)).toBe(false);
    expect(await transitionBookImageWork("fixture", interrupted, { ...interrupted, phase: "review" })).toBe(false);
    expect(JSON.parse(store.get("fixture")!)).toMatchObject({ phase: "sending", attemptId: "new", request: "改成晚上" });
  } finally { vi.unstubAllGlobals(); }
});
