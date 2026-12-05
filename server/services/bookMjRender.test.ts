import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ENV } from "../_core/env";
import { quoteRenderProfile } from "@shared/renderProfiles";
import { resetCircuitBreaker } from "./imageGen";
import { BookMjLatency, bookMjLatency } from "./bookMjLatency";
import { bookMjOptions, submitBookMj } from "./bookMjRender";
import { sourceImageFixture } from "../testFixtures/sourceImage";

const options = {
  inlinePoll: false,
  aspectRatio: "1:1",
  referenceImageUrl: "https://assets.test/scene",
  referenceContextImageUrls: ["https://assets.test/second-scene"],
  styleRef: "https://assets.test/cover",
  additionalStyleRefs: ["https://assets.test/palette"],
  imageWeight: 2,
};
const job = "11111111-1234-4321-aaaa-000000000000";
const accepted = { code: 22, result: "302-job" };
const overloaded = { error: { message: "model is overloaded" } };
const oldConfig = {
  api302Key: ENV.api302Key,
  api302BaseUrl: ENV.api302BaseUrl,
};
const onAccepted = vi.fn(async (_id: string) => {});

function gatewayResponses(...responses: [number, unknown][]) {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("unexpected network call");
    return Response.json(next[1], { status: next[0] });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

beforeEach(() => {
  vi.stubEnv("LEGNEXT_API_KEY", "test-legnext");
  ENV.api302Key = "test-302";
  ENV.api302BaseUrl = "https://gateway.test";
  resetCircuitBreaker();
  onAccepted.mockClear();
  vi.spyOn(bookMjLatency, "preferred").mockReturnValue("legnext");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  Object.assign(ENV, oldConfig);
});

it("prefers the other gateway after two minutes, during the slow job and briefly after completion", () => {
  const health = new BookMjLatency();
  health.accepted("a", "legnext", 0);
  expect(health.preferred(119_999)).toBe("legnext");
  expect(health.preferred(120_000)).toBe("302");
  health.observed("a", { status: "ok" }, 155_000);
  expect(health.preferred(155_001)).toBe("302");
  expect(health.preferred(755_001)).toBe("legnext");
  health.accepted("quick", "legnext", 800_000);
  health.observed("quick", { status: "ok" }, 801_000);
  expect(health.preferred(990_000)).toBe("legnext");
});
it("expires abandoned and historic receipts and compares the two when both are slow", () => {
  const health = new BookMjLatency();
  health.congested("legnext", 100_000);
  health.accepted("b", "302", 120_000);
  expect(health.preferred(240_000)).toBe("legnext");
  health.accepted("a", "legnext", 900_000);
  health.observed("a", { status: "ok" }, 3_600_000);
  expect(health.preferred(3_600_000)).toBe("legnext");
});
it.each([
  "桥下的女孩挥手。桥上有一人一马。",
  "右边穿蓝外套的男孩伸手接过。左边穿红外套的父亲把车票递给男孩。",
  "露台上的花匠举起一盆兰花，楼下的学徒抬头望向花匠。",
])("uses identical staging, references, ratio and price after an explicit Legnext refusal: %s", async scene => {
  const http = gatewayResponses([429, overloaded], [200, accepted]);
  expect(
    await submitBookMj(scene, options, onAccepted, true)
  ).toMatchObject({ providerTaskId: "302-job", errorCode: "timeout_pending" });
  expect(onAccepted.mock.calls).toEqual([["302-job"]]);
  expect(http.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/api/v1/diffusion",
    "/mj/submit/imagine",
  ]);
  const [first, second] = http.mock.calls.map(([, init]) =>
    JSON.parse(String(init.body))
  );
  expect(first.text).toBe(
    "https://assets.test/scene https://assets.test/second-scene " + scene + " --v 7 --fast --ar 1:1 --iw 2 --sref https://assets.test/cover https://assets.test/palette"
  );
  expect(second.prompt).toBe(first.text);
  expect(quoteRenderProfile("image.mj-302")?.computeUnits).toBe(1.36);
  expect(quoteRenderProfile("image.legnext-v7-fast")?.computeUnits).toBe(1.36);
});
it("recovers a valid receipt even on HTTP 429 from either gateway, without switching", async () => {
  for (const gateway of ["302", "legnext"] as const) {
    vi.mocked(bookMjLatency.preferred).mockReturnValue(gateway);
    const http = gatewayResponses([
      429,
      gateway === "302"
        ? { ...accepted, ...overloaded }
        : { job_id: job, ...overloaded },
    ]);
    const result = await submitBookMj("boat", options, onAccepted, true);
    expect(result.providerTaskId).toBe(
      gateway === "302" ? "302-job" : "legnext:" + job
    );
    expect(http).toHaveBeenCalledTimes(1);
  }
});
it("can switch from 302 to Legnext after an explicit unaccepted overload", async () => {
  vi.mocked(bookMjLatency.preferred).mockReturnValue("302");
  const http = gatewayResponses([429, overloaded], [200, { job_id: job }]);
  expect(await submitBookMj("boat", options, onAccepted, true)).toMatchObject({
    providerTaskId: "legnext:" + job,
  });
  expect(http.mock.calls.map(([url]) => new URL(url).hostname)).toEqual([
    "gateway.test",
    "api.legnext.ai",
  ]);
  expect(onAccepted).toHaveBeenCalledTimes(1);
});
it("switches after an unaccepted 302 submit 404, preserving the exact canvas and references", async () => {
  vi.mocked(bookMjLatency.preferred).mockReturnValue("302");
  const http = gatewayResponses([404, { message: "not found" }], [200, { job_id: job }]);
  expect(await submitBookMj("boat", options, onAccepted, true)).toMatchObject({ providerTaskId: "legnext:" + job });
  expect(http).toHaveBeenCalledTimes(2);
  const [first, second] = http.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(second.text).toBe(first.prompt);
});
it("keeps a rejected reference on the original gateway even when 302 returns HTTP 404", async () => {
  vi.mocked(bookMjLatency.preferred).mockReturnValue("302");
  const http = gatewayResponses([404, { message: "The Prompt image has not passed the review" }]);
  expect(await submitBookMj("boat", options, onAccepted, true)).toMatchObject({
    status: "error", providerError: { message: "The Prompt image has not passed the review" },
  });
  expect(http).toHaveBeenCalledTimes(1);
  expect(onAccepted).not.toHaveBeenCalled();
});

it("sends a reviewed shot source as 302's sole inline image and does not retry a review refusal", async () => {
  const source = await sourceImageFixture("authored shot");
  const opts = bookMjOptions({
    sourceImage: { input: source }, styleRef: "https://assets.test/cover",
    characterRef: "https://assets.test/character", related: [{ kind: "style", url: "https://assets.test/palette" }],
  }, "1:1", false);
  const http = gatewayResponses([403, { message: "The Prompt image has not passed the review" }]);
  await expect(submitBookMj("Black-and-white group portrait --no color", opts, onAccepted, true))
    .resolves.toMatchObject({ status: "error" });
  expect(http).toHaveBeenCalledTimes(1);
  const [url, request] = http.mock.calls[0];
  expect(new URL(url).pathname).toBe("/mj/submit/imagine");
  const payload = JSON.parse(String(request.body));
  expect(payload.base64Array).toHaveLength(1);
  expect(payload.base64Array[0]).toMatch(/^data:image\//);
  expect(payload.prompt).toContain("--ar 1:1 --iw 3 --raw");
  expect(payload.prompt).not.toMatch(/--sref|--oref|https:\/\//);
  expect(onAccepted).not.toHaveBeenCalled();
});
it.each(["302", "legnext"] as const)(
  "preserves unknown submits and content refusals on %s",
  async gateway => {
    vi.mocked(bookMjLatency.preferred).mockReturnValue(gateway);
    for (const status of [503, 403]) {
      const http = gatewayResponses([
        status,
        { error: { message: "request failed" } },
      ]);
      const result = await submitBookMj("boat", options, onAccepted, true);
      expect(Boolean(result.submissionUncertain)).toBe(status === 503);
      expect(http).toHaveBeenCalledTimes(1);
    }
  }
);
it("honours old single-provider consent and missing alternate credentials", async () => {
  for (const allowBoth of [false, true]) {
    if (allowBoth) ENV.api302Key = "";
    const http = gatewayResponses([429, overloaded]);
    expect(
      (await submitBookMj("boat", options, onAccepted, allowBoth)).errorCode
    ).toBe("overloaded");
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][0]).toContain("legnext.ai");
  }
});
it.each(["302", "legnext"] as const)(
  "does not treat a malformed receipt in a busy response from %s as a refusal",
  async gateway => {
    vi.mocked(bookMjLatency.preferred).mockReturnValue(gateway);
    const http = gatewayResponses([
      429,
      { ...overloaded, data: { job_id: "unrecognized" } },
    ]);
    expect(await submitBookMj("boat", options, onAccepted, true)).toMatchObject(
      { submissionUncertain: true }
    );
    expect(http).toHaveBeenCalledTimes(1);
    expect(onAccepted).not.toHaveBeenCalled();
  }
);
