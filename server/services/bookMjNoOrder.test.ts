import { afterAll, afterEach, expect, it, vi } from "vitest";

const submit = vi.hoisted(() => vi.fn());
vi.mock("./render/submitRender", () => ({ submitRender: submit }));
vi.mock("./legnextImage", async orig => ({
  ...await orig<typeof import("./legnextImage")>(),
  prepareMjDiffusionPrompt: async (prompt: string) => prompt,
}));

const { ENV } = await import("../_core/env");
const previous302Key = ENV.api302Key;
const previousLegnext = process.env.LEGNEXT_API_KEY;
const { submitBookMj } = await import("./bookMjRender");
const { bookMjLatency } = await import("./bookMjLatency");

function bothGateways() {
  process.env.LEGNEXT_API_KEY = "legnext-test-key";
  ENV.api302Key = "302-test-key";
}
function restoreGateways() {
  ENV.api302Key = previous302Key;
  if (previousLegnext === undefined) delete process.env.LEGNEXT_API_KEY;
  else process.env.LEGNEXT_API_KEY = previousLegnext;
}
afterEach(() => {
  restoreGateways();
  vi.clearAllMocks();
  bookMjLatency.restore({ avoidUntil: { legnext: 0, "302": 0 }, pending: [], follows: [] });
});
afterAll(restoreGateways);

const options = { aspectRatio: "16:9", inlinePoll: false };

it("switches to the other gateway when the first attempt definitely failed before an order existed", async () => {
  bothGateways();
  submit
    .mockResolvedValueOnce({ status: "error", submissionNotStarted: true, message: "MJ 新供应商尚未配置，请联系管理员。" })
    .mockResolvedValueOnce({ status: "error", providerTaskId: "mj-turbo:second", message: "已受理" });
  const accepted = vi.fn();
  const result = await submitBookMj("an empty stretcher", options, accepted, true);
  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit.mock.calls[0][0]).toBe("image.legnext-v7-fast");
  expect(submit.mock.calls[1][0]).toBe("image.mj-302");
  expect(result).toMatchObject({ status: "error", providerTaskId: "mj-turbo:second" });
});

it("does not POST to the other gateway when submission is uncertain", async () => {
  bothGateways();
  submit.mockResolvedValueOnce({ status: "error", submissionUncertain: true, message: "连接中断" });
  const result = await submitBookMj("an empty stretcher", options, vi.fn(), true);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(result).toMatchObject({ status: "error", submissionUncertain: true });
});

it("keeps a Legnext-only book order on the selected gateway even after definite overload", async () => {
  bothGateways();
  submit.mockResolvedValueOnce({ status: "error", errorCode: "overloaded", submissionNotStarted: true });
  await submitBookMj("a courier on horseback", options, vi.fn(), "legnext");
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit.mock.calls[0][0]).toBe("image.legnext-v7-fast");
});

it("does not buy a second order once a receipt exists", async () => {
  bothGateways();
  submit.mockImplementationOnce(async (_profile, input) => {
    await input.onAccepted?.("legnext:existing");
    return { status: "error", providerTaskId: "legnext:existing", message: "仍在生成" };
  });
  const accepted = vi.fn();
  const result = await submitBookMj("an empty stretcher", options, accepted, true);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(accepted).toHaveBeenCalledWith("legnext:existing");
  expect(result).toMatchObject({ providerTaskId: "legnext:existing" });
});
