import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import {
  bookMjReceiptLookup,
  editImage,
  generateDraftImage,
  generateImage,
  getImageProviderStatus,
  isCircuitOpen,
  resetCircuitBreaker,
  resume302GptImageTask,
  resume302MidjourneyTask,
  storeImageBytes,
} from "./imageGen";
import { ENV } from "../_core/env";
import { storagePut } from "../storage";
import { IMAGE_RECEIPT_CANDIDATES_PENDING, IMAGE_RECEIPT_DOWNLOAD_PENDING, IMAGE_RECEIPT_LOOKUP_UNAVAILABLE } from "@shared/imageOrderAdmission";

// ── Mocks ──

vi.mock("../storage", () => ({
  storagePut: vi.fn().mockResolvedValue({
    key: "generated/test.png",
    url: "https://storage.example.com/generated/test.png",
  }),
}));

// ── Helpers ──

const TEST_MJ_TIMEOUT_MS = 2_000;

function makeFetcher(
  responses: Array<{
    ok: boolean;
    status: number;
    statusText?: string;
    json?: unknown;
    arrayBuffer?: ArrayBuffer;
    text?: string;
  }>
) {
  let callIndex = 0;
  return vi.fn().mockImplementation(() => {
    const resp = responses[callIndex++] ?? responses[responses.length - 1];
    return Promise.resolve({
      ok: resp.ok,
      status: resp.status,
      statusText: resp.statusText,
      json: () => Promise.resolve(resp.json ?? {}),
      arrayBuffer: () =>
        Promise.resolve(resp.arrayBuffer ?? new ArrayBuffer(8)),
      text: () => Promise.resolve(resp.text ?? ""),
    });
  });
}

async function makeSolidPng(
  red: number,
  green: number,
  blue: number,
  alpha = 255
): Promise<Buffer> {
  return sharp(Buffer.from([red, green, blue, alpha]), {
    raw: { width: 1, height: 1, channels: 4 },
  })
    .png()
    .toBuffer();
}

describe("generateImage", () => {
  const originalEnv = {
    imageProviderDefault: ENV.imageProviderDefault,
    api302Key: ENV.api302Key,
    api302BaseUrl: ENV.api302BaseUrl,
    image302GptModel: ENV.image302GptModel,
    image302GptSize: ENV.image302GptSize,
    image302GptQuality: ENV.image302GptQuality,
    image302DraftTimeoutMs: ENV.image302DraftTimeoutMs,
    image302MjAuthHeader: ENV.image302MjAuthHeader,
    image302MjPollMs: ENV.image302MjPollMs,
    image302MjSubmitTimeoutMs: ENV.image302MjSubmitTimeoutMs,
    image302MjTimeoutMs: ENV.image302MjTimeoutMs,
    imagePrompt302Model: ENV.imagePrompt302Model,
    imagePrompt302TimeoutMs: ENV.imagePrompt302TimeoutMs,
    vision302ApiKey: ENV.vision302ApiKey,
    vision302BaseUrl: ENV.vision302BaseUrl,
    vision302Model: ENV.vision302Model,
    openaiNextApiKey: ENV.openaiNextApiKey,
    openaiNextBaseUrl: ENV.openaiNextBaseUrl,
    openaiNextVisionModel: ENV.openaiNextVisionModel,
    falApiKey: ENV.falApiKey,
  };

  const overloadBody={ok:false,status:429,json:{error:{message:"The model is overloaded. Please try again later. tid:private-trace"}}};
  it("retries an explicit, unaccepted overload at most 3 times, then cools only Midjourney down without leaking upstream payload", async () => {
    ENV.api302Key = "test-key";
    const fetcher = makeFetcher([overloadBody]);
    const accepted=vi.fn();const sleep=vi.fn().mockResolvedValue(undefined);
    const result=await generateImage("test boat",{provider:"midjourney",fetcher,onMidjourneyTaskAccepted:accepted,mjOverloadRetryDelaysMs:[1,1,1],sleep});
    expect(result).toMatchObject({status:"error",errorCode:"overloaded"});
    expect(result.message).toContain("未扣出图算力");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(sleep).toHaveBeenCalledTimes(3);
    expect(accepted).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("private-trace");
    expect(isCircuitOpen("midjourney")).toBe(true);
    expect(isCircuitOpen("gpt-image")).toBe(false);
    expect(getImageProviderStatus().lastFailure?.provider).toBe("midjourney");
    const blocked = await generateImage("same boat", {provider:"midjourney",fetcher});
    expect(blocked).toMatchObject({status:"error",errorCode:"cooling_down"});
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("succeeds when an explicit overload clears on retry", async () => {
    ENV.api302Key = "test-key";
    const fetcher = makeFetcher([overloadBody,{ok:true,status:200,json:{code:1,result:"task-after-retry"}},{ok:true,status:200,json:{status:"SUCCESS",imageUrl:"https://cdn.example.com/a.png"}}]);
    const sleep=vi.fn().mockResolvedValue(undefined);
    await generateImage("test boat",{provider:"midjourney",fetcher,mjOverloadRetryDelaysMs:[1,1,1],sleep,mjPollIntervalMs:1});
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes("submit")).length).toBe(2);
  });

  it("never retries a 429 that already carries a task id", async () => {
    ENV.api302Key = "test-key";
    const fetcher = makeFetcher([{ok:false,status:429,json:{result:"task-accepted",error:{message:"The model is overloaded."}}}]);
    const sleep=vi.fn().mockResolvedValue(undefined);
    const result=await generateImage("test boat",{provider:"midjourney",fetcher,mjOverloadRetryDelaysMs:[1,1,1],sleep});
    expect(result.status).toBe("error");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("never retries a submit that was sent but got no response", async () => {
    ENV.api302Key = "test-key";
    const fetcher = vi.fn().mockRejectedValue(Object.assign(new Error("socket hang up"),{code:"ECONNRESET"}));
    const sleep=vi.fn().mockResolvedValue(undefined);
    const result=await generateImage("test boat",{provider:"midjourney",fetcher,mjOverloadRetryDelaysMs:[1,1,1],sleep});
    expect(result.status).toBe("error");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    vi.stubEnv("IMAGE_302_MJ_ROUTE_MODE", "");
    resetCircuitBreaker();
    ENV.imageProviderDefault = "fal";
    ENV.falApiKey = "test-fal-key";
    ENV.api302Key = "";
    ENV.api302BaseUrl = "https://api.302.ai";
    ENV.image302GptModel = "gpt-image-1.5";
    ENV.image302GptSize = "1024x1024";
    ENV.image302GptQuality = "high";
    ENV.image302DraftTimeoutMs = "100";
    ENV.image302MjAuthHeader = "bearer";
    ENV.image302MjPollMs = "1";
    ENV.image302MjSubmitTimeoutMs = "100";
    ENV.image302MjTimeoutMs = String(TEST_MJ_TIMEOUT_MS);
    ENV.imagePrompt302Model = "";
    ENV.imagePrompt302TimeoutMs = "100";
    ENV.vision302ApiKey = "";
    ENV.vision302BaseUrl = "https://api.302.ai";
    ENV.vision302Model = "";
    ENV.openaiNextApiKey = "";
    ENV.openaiNextBaseUrl = "https://api.openai-next.com";
    ENV.openaiNextVisionModel = "qwen3-vl-plus";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    ENV.imageProviderDefault = originalEnv.imageProviderDefault;
    ENV.api302Key = originalEnv.api302Key;
    ENV.api302BaseUrl = originalEnv.api302BaseUrl;
    ENV.image302GptModel = originalEnv.image302GptModel;
    ENV.image302GptSize = originalEnv.image302GptSize;
    ENV.image302GptQuality = originalEnv.image302GptQuality;
    ENV.image302DraftTimeoutMs = originalEnv.image302DraftTimeoutMs;
    ENV.image302MjAuthHeader = originalEnv.image302MjAuthHeader;
    ENV.image302MjPollMs = originalEnv.image302MjPollMs;
    ENV.image302MjSubmitTimeoutMs = originalEnv.image302MjSubmitTimeoutMs;
    ENV.image302MjTimeoutMs = originalEnv.image302MjTimeoutMs;
    ENV.imagePrompt302Model = originalEnv.imagePrompt302Model;
    ENV.imagePrompt302TimeoutMs = originalEnv.imagePrompt302TimeoutMs;
    ENV.vision302ApiKey = originalEnv.vision302ApiKey;
    ENV.vision302BaseUrl = originalEnv.vision302BaseUrl;
    ENV.vision302Model = originalEnv.vision302Model;
    ENV.openaiNextApiKey = originalEnv.openaiNextApiKey;
    ENV.openaiNextBaseUrl = originalEnv.openaiNextBaseUrl;
    ENV.openaiNextVisionModel = originalEnv.openaiNextVisionModel;
    ENV.falApiKey = originalEnv.falApiKey;
  });

  // fal 档位（image.fal-flux-pro-ultra）已停用：不再出图，也不再改道（渲染架构第 2 步）。
  it("fal 档位已停用：显式报错、不请求任何供应商", async () => {
    const fetcher = vi.fn();
    const result = await generateImage("a cat", { fetcher, aspectRatio: "16:9", seed: 42 });
    expect(result.status).toBe("error");
    expect(result.message).toContain("已停用");
    expect(result.message).toContain("没有自动改用其他供应商");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("opens circuit breaker after 3 consecutive GPT-image failures", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([{ ok: false, status: 500 }]);

    await generateImage("a", { fetcher, provider: "gpt-image" });
    await generateImage("b", { fetcher, provider: "gpt-image" });
    await generateImage("c", { fetcher, provider: "gpt-image" });

    const freshFetcher = vi.fn();
    const result = await generateImage("d", { fetcher: freshFetcher, provider: "gpt-image" });

    expect(result.status).toBe("error");
    expect(result.message).toContain("暂时停止提交");
    expect(freshFetcher).not.toHaveBeenCalled();
  });

  it("GPT-image 没有 302 key 时显式报错，不再改走 fal", async () => {
    const fetcher = vi.fn();
    const result = await generateImage("a cat", { fetcher, provider: "gpt-image" });
    expect(result.status).toBe("error");
    expect(result.message).toContain("302 API Key");
    expect(result.message).toContain("没有自动改用其他供应商");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("没有 fal key 但有 302 key 时，fal 请求显式报错，不再悄悄改走 GPT-image", async () => {
    ENV.falApiKey = "";
    ENV.api302Key = "test-302-key";
    const fetcher = vi.fn();
    const result = await generateImage("a cat", { fetcher });
    expect(result.status).toBe("error");
    expect(result.message).toContain("可选档位");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("uses 302 GPT-image and stores base64 image bytes", async () => {
    ENV.api302Key = "test-302-key";
    const b64 = Buffer.from("test-image").toString("base64");
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "gpt-image",
      aspectRatio: "16:9",
    });

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toContain("/v1/images/generations");
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-302-key"
    );
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.model).toBe("gpt-image-1.5");
    expect(body.prompt).toBe("a cat");
    expect(body.size).toBe("1536x1024");
  });

  it("uses the explicitly quoted GPT 2 model without changing the configured default", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([{ ok: true, status: 200, json: { data: [{ b64_json: Buffer.from("image").toString("base64") }] } }]);
    const result = await generateImage("blue paper boat", { fetcher, provider: "gpt-image", gptImageModel: "gpt-image-2" });
    expect(result.status).toBe("ok");
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ model: "gpt-image-2", n: 1, quality: "high" });
    expect(fetcher.mock.calls[0][0]).not.toContain("response_format");
    expect(ENV.image302GptModel).toBe("gpt-image-1.5");
  });

  it("uses 302 GPT-image url response and downloads before storage", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: { data: [{ url: "https://file.302.ai/result.png" }] },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(12) },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "gpt-image",
    });

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][0]).toBe("https://file.302.ai/result.png");
  });

  it("submits GPT-image asynchronously and polls until the image is ready", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { task_id: "gpt-task-1" } },
      {
        ok: true,
        status: 200,
        json: { status_code: 200, data: "", err: "result pending" },
      },
      {
        ok: true,
        status: 200,
        json: {
          status_code: 200,
          data: "https://file.302.ai/async-result.png",
          err: "",
        },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(12) },
    ]);

    const result = await generateImage("a patient cat", {
      fetcher,
      provider: "gpt-image",
      gptPollIntervalMs: 1,
      gptTimeoutMs: 100,
    });

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0][0]).toContain("async=true");
    expect(fetcher.mock.calls[1][0]).toContain(
      "/async_result?task_id=gpt-task-1"
    );
    expect(fetcher.mock.calls[3][0]).toBe(
      "https://file.302.ai/async-result.png"
    );
  });

  it("resumes an accepted GPT-image task without submitting a second paid job", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: {
          status_code: 200,
          data: "https://file.302.ai/resumed-result.png",
          err: "",
        },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(12) },
    ]);

    const result = await resume302GptImageTask("accepted-task-1", {
      fetcher,
      gptPollIntervalMs: 1,
      gptTimeoutMs: 100,
    });

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][0]).toContain(
      "/async_result?task_id=accepted-task-1"
    );
    expect(fetcher.mock.calls[0][1].method).toBe("GET");
  });

  it("returns error on 302 GPT-image HTTP failure", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([{ ok: false, status: 502 }]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "gpt-image",
    });

    expect(result.status).toBe("error");
    expect(result.message).toContain("502");
  });

  it("keeps an accepted GPT task pending after a poll timeout without a second POST", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([{ ok: true, status: 200, json: { status_code: 202 } }]);
    const result = await resume302GptImageTask("slow-cloud-task", { fetcher, gptPollIntervalMs: 1, gptTimeoutMs: 15 });
    expect(result).toMatchObject({ status: "error", providerTaskId: "slow-cloud-task", errorCode: "timeout_pending" });
    expect(result.providerConfirmedFailure).not.toBe(true);
    expect(fetcher.mock.calls.length).toBeGreaterThan(0);
    expect(fetcher.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
  });

  it("keeps a dropped response body recoverable and never marks the provider failed", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200,
      json: async () => { throw new TypeError("terminated", { cause: new Error("other side closed") }); } });
    const result = await resume302GptImageTask("accepted-body-drop", { fetcher, gptPollIntervalMs: 1, gptTimeoutMs: 30 });
    expect(result).toMatchObject({ status: "error", providerTaskId: "accepted-body-drop", errorCode: "timeout_pending" });
    expect(result.providerConfirmedFailure).not.toBe(true);
    expect(fetcher.mock.calls.every(([, options]) => options.method === "GET")).toBe(true);
    expect(isCircuitOpen("gpt-image")).toBe(false);
  });

  it("bounds response-body reads, not only response headers", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => new Promise(() => {}) });
    const result = await resume302GptImageTask("body-stall", { fetcher, gptPollIntervalMs: 1, gptTimeoutMs: 15 });
    expect(result).toMatchObject({ errorCode: "timeout_pending", providerTaskId: "body-stall" });
  }, 500);

  it("only a definite provider failure ends an accepted task", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([{ ok: true, status: 200, json: { status_code: 500, data: { error: { err_code: -10008 } } } }]);
    expect(await resume302GptImageTask("provider-failed", { fetcher, gptPollIntervalMs: 1, gptTimeoutMs: 50 }))
      .toMatchObject({ providerConfirmedFailure: true });
  });

  it("returns error when 302 GPT-image returns no images", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { data: [] } },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "gpt-image",
    });

    expect(result.status).toBe("error");
    expect(result.message).toContain("没有返回图片");
  });

  it("returns error on 302 GPT-image timeout", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = vi.fn().mockRejectedValue(new Error("timeout"));

    const result = await generateImage("a cat", {
      fetcher,
      provider: "gpt-image",
    });

    expect(result.status).toBe("error");
    expect(result.message).toContain("302 GPT-image 生成失败");
    expect(result.message).toContain("timeout");
  });

  it("allows GPT-image generation to use a budget longer than the generic 30s path", async () => {
    vi.useFakeTimers();
    try {
      ENV.api302Key = "test-302-key";
      const png = await makeSolidPng(20, 30, 40);
      const fetcher = vi.fn().mockImplementationOnce(
        () =>
          new Promise(resolve => {
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  status: 200,
                  json: async () => ({
                    data: [{ b64_json: png.toString("base64") }],
                  }),
                }),
              40
            );
          })
      );

      const resultPromise = generateImage("patient cover", {
        fetcher,
        provider: "gpt-image",
        gptTimeoutMs: 100,
      });
      await vi.advanceTimersByTimeAsync(50);

      await expect(resultPromise).resolves.toMatchObject({ status: "ok" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses 302 Midjourney submit, polls, downloads, and stores image", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "IN_PROGRESS", progress: "50%" },
      },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
      aspectRatio: "16:9",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(fetcher.mock.calls[0][0]).toContain("/mj/submit/imagine");
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-302-key"
    );
    expect(JSON.parse(fetcher.mock.calls[0][1].body).prompt).toContain(
      "--ar 16:9"
    );
    expect(JSON.parse(fetcher.mock.calls[0][1].body).prompt).toContain(
      "--turbo"
    );
    expect(fetcher.mock.calls[1][0]).toContain("/mj/task/task-1/fetch");
    expect(fetcher.mock.calls[3][0]).toBe("https://file.302.ai/mj.png");
  });

  it.each([
    { prompt: "a boat", options: {}, channel: "mj-turbo", receipt: "mj-turbo:task-channel" },
    { prompt: "a boat --fast", options: {}, channel: "mj", receipt: "task-channel" },
    { prompt: "a boat --relax", options: {}, channel: "mj-relax", receipt: "mj-relax:task-channel" },
    { prompt: "a boat", options: { mjDraft: true }, channel: "mj", receipt: "task-channel" },
  ])("submits and polls $channel, persisting a recoverable channel receipt", async ({ prompt, options, channel, receipt }) => {
    vi.stubEnv("IMAGE_302_MJ_ROUTE_MODE", "dedicated");
    ENV.api302Key = "test-key";
    const accepted = vi.fn();
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 22, result: "task-channel" } },
      { ok: true, status: 200, json: { status: "IN_PROGRESS" } },
    ]);
    const result = await generateImage(prompt, {
      provider: "midjourney", fetcher, ...options,
      onMidjourneyTaskAccepted: accepted, mjPollIntervalMs: 1, mjTimeoutMs: 10,
    });
    expect(new URL(fetcher.mock.calls[0][0]).pathname).toBe(`/${channel}/submit/imagine`);
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(accepted).toHaveBeenCalledWith(receipt);
    expect(result).toMatchObject({ status: "error", errorCode: "timeout_pending", providerTaskId: receipt });
    const polls = fetcher.mock.calls.filter(([, init]) => init.method === "GET");
    expect(polls.length).toBeGreaterThan(0);
    expect(polls.every(([url]) => new URL(url).pathname === `/${channel}/task/task-channel/fetch`)).toBe(true);
    expect(fetcher.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  });

  it.each([
    ["legacy-task", "mj", "legacy-task"],
    ["mj-turbo:turbo-task", "mj-turbo", "turbo-task"],
    ["mj-relax:relax-task", "mj-relax", "relax-task"],
  ])("recovers receipt %s on its original channel without submitting", async (receipt, channel, rawTaskId) => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: "https://file.302.ai/recovered.png" } },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);
    const result = await resume302MidjourneyTask(receipt, { fetcher, mjDraft: false, mjPollIntervalMs: 1 });
    expect(result.status).toBe("ok");
    expect(new URL(fetcher.mock.calls[0][0]).pathname).toBe(`/${channel}/task/${rawTaskId}/fetch`);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it.each([
    ["https://api.302ai.cn", "mj", "legacy-gateway-task"],
    ["https://gateway.example", "mj", "legacy-gateway-task"],
    ["https://api.302ai.com", "mj", "legacy-gateway-task"],
    ["https://api.302.ai", "mj", "legacy-gateway-task"],
  ])("preserves the supported submit and recovery route for gateway %s", async (baseUrl, channel, receipt) => {
    ENV.api302Key = "test-key";
    ENV.api302BaseUrl = baseUrl;
    const accepted = vi.fn();
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "legacy-gateway-task" } },
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: "https://file.302.ai/result.png" } },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);
    const result = await generateImage("a boat", { provider: "midjourney", fetcher, mjPollIntervalMs: 1, onMidjourneyTaskAccepted: accepted });
    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][0]).toBe(`${baseUrl}/${channel}/submit/imagine`);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).prompt).toContain("--turbo");
    expect(accepted).toHaveBeenCalledWith(receipt);
    expect(fetcher.mock.calls[1][0]).toBe(`${baseUrl}/${channel}/task/legacy-gateway-task/fetch`);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("keeps the Turbo channel receipt if persisting the accepted task fails", async () => {
    vi.stubEnv("IMAGE_302_MJ_ROUTE_MODE", "dedicated");
    ENV.api302Key = "test-key";
    const fetcher = makeFetcher([{ ok: true, status: 200, json: { code: 1, result: "paid-task" } }]);
    const result = await generateImage("a boat", {
      provider: "midjourney", fetcher,
      onMidjourneyTaskAccepted: async () => { throw new Error("persistence unavailable"); },
    });
    expect(result).toMatchObject({ status: "error", providerTaskId: "mj-turbo:paid-task", submissionUncertain: false });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not retry a missing dedicated endpoint on another paid route", async () => {
    vi.stubEnv("IMAGE_302_MJ_ROUTE_MODE", "dedicated");
    ENV.api302Key = "test-key";
    const fetcher = makeFetcher([{ ok: false, status: 404, json: {} }]);
    const result = await generateImage("a boat", { provider: "midjourney", fetcher });
    expect(result).toMatchObject({ status: "error", message: "302 Midjourney submit HTTP 404" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toContain("/mj-turbo/submit/imagine");
  });

  it("pins the selected V7 model without inheriting another prompt version or enabling draft mode", async () => {
    ENV.api302Key = "test-key";
    const fetcher = makeFetcher([{ ok: false, status: 429, json: {} }]);
    await generateImage("a paper boat --v 8.1", { provider: "midjourney", mjVersion: "7", fetcher });
    const prompt = JSON.parse(fetcher.mock.calls[0][1].body).prompt;
    expect(prompt).toContain("--v 7");
    expect(prompt).not.toContain("--v 8.1");
    expect(prompt).not.toContain("--draft");
    expect(prompt).toContain("--turbo");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("starts the Midjourney polling budget only after the paid task is accepted", async () => {
    vi.useFakeTimers();
    try {
      ENV.api302Key = "test-302-key";
      const fetcher = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise(resolve => {
              setTimeout(
                () =>
                  resolve({
                    ok: true,
                    status: 200,
                    json: async () => ({ code: 1, result: "slow-submit-task" }),
                  }),
                80
              );
            })
        )
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ status: "IN_PROGRESS" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            status: "SUCCESS",
            imageUrl: "https://file.302.ai/slow-submit.png",
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          arrayBuffer: async () => new ArrayBuffer(18),
        });

      const resultPromise = generateImage("a patient cat", {
        fetcher,
        provider: "midjourney",
        mjSubmitTimeoutMs: 100,
        mjPollIntervalMs: 10,
        mjTimeoutMs: 30,
      });
      await vi.advanceTimersByTimeAsync(100);

      await expect(resultPromise).resolves.toMatchObject({ status: "ok" });
      expect(fetcher).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("resumes an accepted Midjourney task without submitting it again", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: {
          status: "SUCCESS",
          imageUrl: "https://file.302.ai/resumed.png",
        },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await resume302MidjourneyTask("task-already-paid", {
      fetcher,
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][0]).toContain(
      "/mj/task/task-already-paid/fetch"
    );
    expect(
      fetcher.mock.calls.some(call =>
        String(call[0]).includes("/submit/imagine")
      )
    ).toBe(false);
  });

  it("aborts a stalled 302 status body within the polling budget and preserves the receipt", async () => {
    vi.useFakeTimers();
    try {
      const json = vi.fn(() => new Promise(() => {}));
      const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, json });
      const result = resume302MidjourneyTask("paid-receipt", { fetcher, mjPollIntervalMs: 5, mjTimeoutMs: 40 });
      await vi.advanceTimersByTimeAsync(40);
      await expect(result).resolves.toMatchObject({
        status: "error", message: IMAGE_RECEIPT_LOOKUP_UNAVAILABLE,
        providerTaskId: "paid-receipt", errorCode: "timeout_pending",
      });
      expect(json).toHaveBeenCalledOnce();
      expect(fetcher).toHaveBeenCalledOnce();
      expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "GET", signal: { aborted: true } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets a slow book receipt return its completed state in one status lookup", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
        setTimeout(() => resolve({ ok: true, status: 200, json: async () => ({
          status: "SUCCESS", imageUrl: "https://file.302.ai/book.png",
        }) }), 12_000);
      })).mockResolvedValueOnce({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(18) });
      const result = resume302MidjourneyTask("book-paid-receipt", { ...bookMjReceiptLookup, fetcher });
      await vi.advanceTimersByTimeAsync(12_500);
      await expect(result).resolves.toMatchObject({ status: "ok", candidates: [expect.any(Object)] });
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[0][0]).toMatch(/\/mj\/task\/book-paid-receipt\/fetch$/);
      expect(fetcher.mock.calls.every(([, request]) => request.method === "GET")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { ok: false, status: 404 },
    { ok: false, status: 503 },
    { ok: true, status: 200, json: { status: 200 } },
  ])("preserves the receipt when 302 cannot confirm the state ($status $json)", async response => {
    vi.useFakeTimers();
    try {
      const fetcher = makeFetcher([response]);
      const result = resume302MidjourneyTask("paid-receipt", { fetcher, mjPollIntervalMs: 5, mjTimeoutMs: 20 });
      await vi.advanceTimersByTimeAsync(20);
      await expect(result).resolves.toMatchObject({
        status: "error", message: IMAGE_RECEIPT_LOOKUP_UNAVAILABLE,
        providerTaskId: "paid-receipt", errorCode: "timeout_pending",
      });
      expect(fetcher.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a completed 302 task recoverable until its first candidate URL arrives", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { status: "SUCCESS" } },
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: "https://file.302.ai/late.png" } },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);
    const options = { fetcher, mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS };
    await expect(resume302MidjourneyTask("paid-receipt", options)).resolves.toMatchObject({
      status: "error", providerTaskId: "paid-receipt",
      errorCode: "timeout_pending", message: IMAGE_RECEIPT_CANDIDATES_PENDING,
    });
    await expect(resume302MidjourneyTask("paid-receipt", options)).resolves.toMatchObject({ status: "ok", candidates: [expect.any(Object)] });
    expect(fetcher.mock.calls.every(([, init]) => init.method === "GET")).toBe(true);
  });

  it("aborts a stalled 302 candidate body and keeps the completed task recoverable", async () => {
    vi.useFakeTimers();
    try {
      const arrayBuffer = vi.fn(() => new Promise(() => {}));
      const fetcher = vi.fn().mockResolvedValueOnce({
        ok: true, status: 200, json: async () => ({ status: "SUCCESS", imageUrl: "https://file.302.ai/stalled.png" }),
      }).mockResolvedValueOnce({ ok: true, status: 200, arrayBuffer });
      const result = resume302MidjourneyTask("paid-receipt", { fetcher, mjPollIntervalMs: 5, mjTimeoutMs: 20 });
      await vi.advanceTimersByTimeAsync(31_000);
      await expect(result).resolves.toMatchObject({
        status: "error", providerTaskId: "paid-receipt",
        errorCode: "timeout_pending", message: IMAGE_RECEIPT_DOWNLOAD_PENDING,
      });
      expect(arrayBuffer).toHaveBeenCalledOnce();
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "GET", signal: { aborted: true } });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["https://api.302ai.cn", "https://file.302.ai/result.webp?token=abc", "https://file.302ai.cn/result.webp?token=abc"],
    ["https://api.302.ai", "https://file.302.ai/result.webp", "https://file.302.ai/result.webp"],
    ["https://api.302ai.cn", "https://other.example/result.webp", "https://other.example/result.webp"],
  ])("recovers paid images using the file host for gateway %s", async (base, original, expected) => {
    ENV.api302Key = "test-302-key";
    ENV.api302BaseUrl = base;
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: original } },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);
    const result = await resume302MidjourneyTask("existing-paid-task", {
      fetcher, mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });
    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[1][0]).toBe(expected);
    expect(fetcher.mock.calls.every(call => call[1]?.method === "GET")).toBe(true);
  });

  it("retries a transient DNS failure while downloading an already paid image", async () => {
    ENV.api302Key = "test-302-key";
    ENV.api302BaseUrl = "https://api.302ai.cn";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: "https://file.302.ai/paid.png" } },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);
    const original = fetcher.getMockImplementation()!;
    let failed = false;
    fetcher.mockImplementation((url, init) => {
      if (String(url).includes("file.302ai.cn") && !failed) {
        failed = true;
        return Promise.reject(new TypeError("fetch failed", { cause: Object.assign(new Error("DNS"), { code: "ENOTFOUND" }) }));
      }
      return original(url, init);
    });
    const result = await resume302MidjourneyTask("existing-paid-task", { fetcher, mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS });
    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls.filter(call => String(call[0]).includes("file.302ai.cn"))).toHaveLength(2);
    expect(fetcher.mock.calls.every(call => call[1]?.method === "GET")).toBe(true);
  });

  it("stores every 302 Midjourney object-array candidate in provider order", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-object-urls" } },
      {
        ok: true,
        status: 200,
        json: {
          status: "SUCCESS",
          imageUrl: "",
          imageUrls: [
            { url: "https://file.302.ai/mj-first.png" },
            { url: "https://file.302.ai/mj-second.png" },
            { url: "https://file.302.ai/mj-third.png" },
            { url: "https://file.302.ai/mj-fourth.png" },
          ],
        },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await generateImage("a portrait cover", {
      fetcher,
      provider: "midjourney",
      aspectRatio: "3:4",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[2][0]).toBe("https://file.302.ai/mj-first.png");
    expect(fetcher.mock.calls.slice(2).map(call => call[0])).toEqual([
      "https://file.302.ai/mj-first.png",
      "https://file.302.ai/mj-second.png",
      "https://file.302.ai/mj-third.png",
      "https://file.302.ai/mj-fourth.png",
    ]);
    expect(result.candidates).toHaveLength(4);
    expect(result.imageUrl).toBe(result.candidates?.[0]?.imageUrl);
  });

  it("prefers individual Midjourney candidates over a combined imageUrl", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-grid" } },
      {
        ok: true,
        status: 200,
        json: {
          status: "SUCCESS",
          imageUrl: "https://file.302.ai/mj-grid.png",
          imageUrls: [
            { url: "https://file.302.ai/mj-1.png" },
            { url: "https://file.302.ai/mj-2.png" },
            { url: "https://file.302.ai/mj-3.png" },
            { url: "https://file.302.ai/mj-4.png" },
          ],
        },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await generateImage("a portrait cover", {
      fetcher,
      provider: "midjourney",
      aspectRatio: "3:4",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls.slice(2).map(call => call[0])).toEqual([
      "https://file.302.ai/mj-1.png",
      "https://file.302.ai/mj-2.png",
      "https://file.302.ai/mj-3.png",
      "https://file.302.ai/mj-4.png",
    ]);
    expect(result.candidates).toHaveLength(4);
  });

  it("keeps polling after one transient Midjourney poll timeout", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ code: 1, result: "task-retry" }),
      })
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: "SUCCESS",
          imageUrl: "https://file.302.ai/mj-retry.png",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(18),
      });

    const result = await generateImage("a resilient cat", {
      fetcher,
      provider: "midjourney",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(isCircuitOpen()).toBe(false);
  });

  it("默认给 Midjourney 加 --turbo，但不覆盖调用方已写的模式", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await generateImage("a cat --relax", {
      fetcher,
      provider: "midjourney",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    const submittedPrompt = JSON.parse(fetcher.mock.calls[0][1].body).prompt;
    expect(submittedPrompt).toContain("--relax");
    expect(submittedPrompt).not.toContain("--turbo");
  });

  it("存储代理失败（302 没有 storage 接口返回 503）时落本地、由 /local-images 同源提供，打通展示链路", async () => {
    ENV.api302Key = "test-302-key";
    // 模拟「把 302 网关当存储用」会触发的 503：storagePut 抛错
    vi.mocked(storagePut).mockRejectedValueOnce(
      new Error(
        "Storage upload failed (503 Service Unavailable): 当前无可用模型"
      )
    );
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    // 本地优先架构：存储 503 完全不影响出图 —— imageUrl 永远是同源稳定路由，
    // 手机从本机一定能加载到（外部图床 / 手机外网不可达时尤其关键）。
    expect(result.status).toBe("ok");
    expect(result.imageUrl).toMatch(/^\/api\/images\//);
    expect(result.imageKey).toMatch(/^generated\//);
  });

  it("supports 302 Midjourney mj-api-secret header mode", async () => {
    ENV.api302Key = "test-302-key";
    ENV.image302MjAuthHeader = "mj-api-secret";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][1].headers["mj-api-secret"]).toBe(
      "test-302-key"
    );
  });

  it("returns error when 302 Midjourney task fails", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "FAILURE", failReason: "blocked" },
      },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
      mjPollIntervalMs: 1,
      mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
    });

    expect(result.status).toBe("error");
    expect(result.message).toBe("blocked");
    expect(result.providerConfirmedFailure).toBe(true);
  });

  it("marks a transport failure before the Midjourney receipt as submission-uncertain", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = vi.fn().mockRejectedValue(
      Object.assign(new Error("fetch failed"), {
        cause: new Error("other side closed"),
      })
    );

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
    });

    expect(result).toMatchObject({
      status: "error",
      submissionUncertain: true,
    });
    // "fetch failed" alone names no cause; the reason lives in `cause` and has
    // to survive, otherwise nothing downstream can classify the failure.
    expect(result.message).toContain("fetch failed");
    expect(result.message).toContain("other side closed");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["UND_ERR_CONNECT_TIMEOUT", "ENOTFOUND", "EAI_AGAIN"])(
    "reconnects once after %s without changing the paid MJ request",
    async code => {
      ENV.api302Key = "test-302-key";
      const onAccepted = vi.fn();
      const fetcher = makeFetcher([
        { ok: true, status: 200, json: { code: 1, result: "task-reconnected" } },
        { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" } },
        { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
      ]);
      fetcher.mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("connection not established"), { code }),
      }));

      const result = await generateImage("a cat", {
        fetcher, provider: "midjourney", onMidjourneyTaskAccepted: onAccepted,
      });

      expect(result.status).toBe("ok");
      const submissions = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
      expect(submissions).toHaveLength(2);
      expect(submissions[0]).toEqual(submissions[1]);
      // Following a redirect could hide an already received POST behind a later
      // connect failure. Never replay a paid request through that ambiguity.
      expect(submissions[0][1].redirect).toBe("error");
      expect(onAccepted).toHaveBeenCalledTimes(1);
      expect(onAccepted).toHaveBeenCalledWith("task-reconnected");
    }
  );

  it("stops after two connection failures and reports that no MJ submission was sent", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = vi.fn().mockRejectedValue(Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }),
    }));
    const result = await generateImage("a cat", { fetcher, provider: "midjourney" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: "error", submissionUncertain: false });
    expect(result.message).toContain("尚未提交");
    expect(result.providerTaskId).toBeUndefined();
  });

  it("aborts an expired submit and never reconnects if the transport fails later", async () => {
    ENV.api302Key = "test-302-key";
    let rejectTransport!: (error: Error) => void;
    const fetcher = vi.fn().mockImplementation(() => new Promise((_, reject) => {
      rejectTransport = reject;
    }));
    const result = await generateImage("a cat", {
      fetcher, provider: "midjourney", mjSubmitTimeoutMs: 1,
    });
    expect(result).toMatchObject({ status: "error", submissionUncertain: true });
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
    rejectTransport(Object.assign(new Error("late connect timeout"), { code: "UND_ERR_CONNECT_TIMEOUT" }));
    await Promise.resolve();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT", "ETIMEDOUT", undefined])(
    "does not reconnect when the second attempt may have been submitted (%s)",
    async code => {
      ENV.api302Key = "test-302-key";
      const fetcher = vi.fn()
        .mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), {
          cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }),
        }))
        .mockRejectedValue(Object.assign(new TypeError("fetch failed"), {
          cause: Object.assign(new Error("connection ended"), { code }),
        }));
      const result = await generateImage("a cat", { fetcher, provider: "midjourney" });
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(result).toMatchObject({ status: "error", submissionUncertain: true });
    }
  );

  it("returns the accepted Midjourney receipt when its persistence callback fails", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-kept" } },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
      onMidjourneyTaskAccepted: () => {
        throw new Error("local receipt write failed");
      },
    });

    expect(result).toMatchObject({
      status: "error",
      message: "local receipt write failed",
      submissionUncertain: false,
      providerTaskId: "task-kept",
    });
  });

  it("returns error when 302 Midjourney task times out", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      { ok: true, status: 200, json: { status: "IN_PROGRESS" } },
    ]);

    const result = await generateImage("a cat", {
      fetcher,
      provider: "midjourney",
      mjPollIntervalMs: 10,
      mjTimeoutMs: 100,
    });

    // A poll timeout means the task was accepted and may still finish: report it in
    // Chinese, keep the task id, and do NOT cool the provider down.
    expect(result).toMatchObject({
      status: "error",
      errorCode: "timeout_pending",
      providerTaskId: "task-1",
    });
    expect(result.message).toContain("图片仍在生成");
    expect(isCircuitOpen("midjourney")).toBe(false);
    expect(isCircuitOpen()).toBe(false);
  });
});

describe("storeImageBytes", () => {
  it("accepts a deterministic extraction key for replay-safe local storage", async () => {
    const first = await storeImageBytes(
      new Uint8Array([1, 2, 3]),
      "image/png",
      { storageKey: "generated/timeline-frames/abc123.png" }
    );
    const replay = await storeImageBytes(
      new Uint8Array([1, 2, 3]),
      "image/png",
      { storageKey: "generated/timeline-frames/abc123.png" }
    );

    expect(first).toMatchObject({
      status: "ok",
      imageKey: "generated/timeline-frames/abc123.png",
      imageUrl: "/api/images/abc123.png",
    });
    expect(replay).toMatchObject({
      imageKey: first.imageKey,
      imageUrl: first.imageUrl,
    });
  });

  it("rejects storage keys outside the generated asset namespace", async () => {
    await expect(
      storeImageBytes(new Uint8Array([1]), "image/png", {
        storageKey: "../outside.png",
      })
    ).rejects.toThrow("图片存储标识无效");
  });

  it("does not fall back to remote-only storage when local durability is required", async () => {
    const originalVitest = process.env.VITEST;
    const originalNodeEnv = process.env.NODE_ENV;
    delete process.env.VITEST;
    process.env.NODE_ENV = "development";
    const mkdir = vi.spyOn(fs, "mkdirSync").mockImplementation(() => {
      throw new Error("disk unavailable");
    });
    vi.mocked(storagePut).mockClear();
    try {
      await expect(
        storeImageBytes(new Uint8Array([1]), "image/png", {
          storageKey: "generated/timeline-extractions/source-local.png",
          requireLocal: true,
        })
      ).rejects.toThrow("本地图片存储不可用");
      expect(storagePut).not.toHaveBeenCalled();
    } finally {
      mkdir.mockRestore();
      if (originalVitest == null) delete process.env.VITEST;
      else process.env.VITEST = originalVitest;
      if (originalNodeEnv == null) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
  });
});

describe("editImage", () => {
  const originalEnv = {
    api302Key: ENV.api302Key,
    api302BaseUrl: ENV.api302BaseUrl,
    image302GptModel: ENV.image302GptModel,
    image302GptSize: ENV.image302GptSize,
    image302GptQuality: ENV.image302GptQuality,
    imagePrompt302Model: ENV.imagePrompt302Model,
    imagePrompt302TimeoutMs: ENV.imagePrompt302TimeoutMs,
    vision302ApiKey: ENV.vision302ApiKey,
    vision302BaseUrl: ENV.vision302BaseUrl,
    vision302Model: ENV.vision302Model,
    openaiNextApiKey: ENV.openaiNextApiKey,
    openaiNextBaseUrl: ENV.openaiNextBaseUrl,
    openaiNextVisionModel: ENV.openaiNextVisionModel,
    forgeApiUrl: ENV.forgeApiUrl,
    forgeApiKey: ENV.forgeApiKey,
    imageProviderDefault: ENV.imageProviderDefault,
  };

  beforeEach(() => {
    resetCircuitBreaker();
    ENV.api302Key = "test-302-key";
    ENV.api302BaseUrl = "https://api.302.ai";
    ENV.image302GptModel = "gpt-image-1.5";
    ENV.image302GptSize = "1024x1024";
    ENV.image302GptQuality = "high";
    ENV.imagePrompt302Model = "";
    ENV.imagePrompt302TimeoutMs = "100";
    ENV.vision302ApiKey = "";
    ENV.vision302BaseUrl = "https://api.302.ai";
    ENV.vision302Model = "";
    ENV.openaiNextApiKey = "";
    ENV.openaiNextBaseUrl = "https://api.openai-next.com";
    ENV.openaiNextVisionModel = "qwen3-vl-plus";
    ENV.forgeApiUrl = "";
    ENV.forgeApiKey = "";
    // 这些用例专测 gpt-image 图生图 → Forge 的兜底链；显式钉成 gpt-image，
    // 避开「默认 provider=midjourney 时图生图先走 MJ」的新分支。
    ENV.imageProviderDefault = "gpt-image";
  });

  afterEach(() => {
    ENV.api302Key = originalEnv.api302Key;
    ENV.api302BaseUrl = originalEnv.api302BaseUrl;
    ENV.image302GptModel = originalEnv.image302GptModel;
    ENV.image302GptSize = originalEnv.image302GptSize;
    ENV.image302GptQuality = originalEnv.image302GptQuality;
    ENV.imagePrompt302Model = originalEnv.imagePrompt302Model;
    ENV.imagePrompt302TimeoutMs = originalEnv.imagePrompt302TimeoutMs;
    ENV.vision302ApiKey = originalEnv.vision302ApiKey;
    ENV.vision302BaseUrl = originalEnv.vision302BaseUrl;
    ENV.vision302Model = originalEnv.vision302Model;
    ENV.openaiNextApiKey = originalEnv.openaiNextApiKey;
    ENV.openaiNextBaseUrl = originalEnv.openaiNextBaseUrl;
    ENV.openaiNextVisionModel = originalEnv.openaiNextVisionModel;
    ENV.forgeApiUrl = originalEnv.forgeApiUrl;
    ENV.forgeApiKey = originalEnv.forgeApiKey;
    ENV.imageProviderDefault = originalEnv.imageProviderDefault;
  });

  it("302-only 时走 images edits multipart 并存储返回图片", async () => {
    const b64 = Buffer.from("edited-image").toString("base64");
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "把这张照片改成夜晚微光",
      { fetcher }
    );

    expect(result.status).toBe("ok");
    expect(result.imageUrl).toMatch(/^\/api\/images\/.+\.png$/);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toContain("/v1/images/edits");
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-302-key"
    );
    expect(fetcher.mock.calls[0][1].headers["Content-Type"]).toBeUndefined();
    const form = fetcher.mock.calls[0][1].body as FormData;
    expect(form.get("model")).toBe("gpt-image-1.5");
    expect(form.get("prompt")).toBe("把这张照片改成夜晚微光");
    expect(form.get("image")).toBeTruthy();
  });

  it("参考编辑先保留异步任务号，查询失败不会重新提交", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { task_id: "edit-receipt-1" } },
      { ok: false, status: 502, json: {} },
    ]);
    const accepted = vi.fn();
    const result = await editImage("data:image/png;base64,aW1hZ2U=", "小猫靠着腿", {
      provider: "gpt-image", fetcher, gptPollIntervalMs: 1,
      onProviderTaskAccepted: accepted,
    });
    expect(fetcher.mock.calls[0][0]).toContain("async=true");
    expect(accepted).toHaveBeenCalledWith("edit-receipt-1");
    expect(result.status).toBe("error");
    expect(result.providerTaskId).toBe("edit-receipt-1");
    expect(fetcher.mock.calls.filter(call => call[1]?.method === "POST")).toHaveLength(1);
  });

  it("参考编辑异步结果完成后保存真实图片", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { task_id: "edit-complete" } },
      { ok: true, status: 200, json: { status_code: 200, data: { data: [{ b64_json: Buffer.from("edited-image").toString("base64") }] } } },
    ]);
    const result = await editImage("data:image/png;base64,aW1hZ2U=", "小猫靠着腿", {
      provider: "gpt-image", fetcher, gptPollIntervalMs: 1,
    });
    expect(result.status).toBe("ok");
    expect(result.imageUrl).toMatch(/^\/api\/images\//);
    expect(fetcher.mock.calls[1][0]).toContain("task_id=edit-complete");
    expect(fetcher.mock.calls[0][0]).not.toContain("response_format=url");
  });

  it("保留异步任务内的参数错误，不把上游状态误报为登录失败", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { task_id: "edit-rejected" } },
      { ok: true, status: 200, json: { status_code: 401, err: "", data: JSON.stringify({ error: { err_code: -10003, message: "private upstream payload" } }) } },
    ]);
    const result = await editImage("data:image/png;base64,aW1hZ2U=", "调整颜色", {
      provider: "gpt-image", fetcher, gptPollIntervalMs: 1,
    });
    expect(result.status).toBe("error");
    expect(result.message).toContain("生成服务拒绝了请求参数");
    expect(result.message).not.toContain("private upstream payload");
    expect(result.providerTaskId).toBe("edit-rejected");
    expect(fetcher.mock.calls.filter(call => call[1]?.method === "POST")).toHaveLength(1);
  });

  it("参考编辑提交时断线会标记受理不确定，不吞掉风险", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const result = await editImage("data:image/png;base64,aW1hZ2U=", "小猫靠着腿", {
      provider: "gpt-image", fetcher,
    });
    expect(result.submissionUncertain).toBe(true);
    expect(result.providerTaskId).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("带相邻镜头参考图时走 gpt-image 多图编辑，底图排第一位", async () => {
    // FLUX Kontext 只吃一张图，会把前后镜头悄悄丢掉 ——「不要不连镜」就永远做不到。
    const b64 = Buffer.from("multi-ref-image").toString("base64");
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    const result = await editImage(
      "data:image/png;base64,Y3VycmVudC1mcmFtZQ==",
      "女主在该环境下旋转，裙子改成和图片1554一样的长裙",
      {
        fetcher,
        provider: "gpt-image",
        referenceImageUrl: "data:image/png;base64,Y3VycmVudC1mcmFtZQ==",
        referenceContextImageUrls: [
          "data:image/png;base64,cHJldi1zaG90",
          "data:image/png;base64,bmV4dC1zaG90",
        ],
        primaryReferenceLock: true,
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][0]).toContain("/v1/images/edits");
    const form = fetcher.mock.calls[0][1].body as FormData;
    const images = form.getAll("image[]") as File[];
    expect(images).toHaveLength(3);
    await expect(
      Promise.all(images.map(image => image.text()))
    ).resolves.toEqual(["current-frame", "prev-shot", "next-shot"]);
    expect(form.get("image")).toBeNull();
  });

  it("labels downloaded image references with the format of their actual bytes", async () => {
    const jpeg = await sharp(await makeSolidPng(20,30,40)).jpeg().toBuffer();
    const webp = await sharp(await makeSolidPng(40,50,60)).webp().toBuffer();
    const fetcher = vi.fn(async (url:string, _init?:RequestInit) => {
      if (url.startsWith("https://files.example.test/")) {
        const data=url.endsWith("/1") ? jpeg : webp;
        return new Response(new Uint8Array(data),{headers:{"content-type":"application/octet-stream"}});
      }
      return Response.json({task_id:"fixture-accepted"});
    });
    await editImage("https://files.example.test/1","A box in a courtyard",{provider:"gpt-image",gptImageModel:"gpt-image-2",
      referenceContextImageUrls:["https://files.example.test/2"],gptSubmitOnly:true,fetcher});
    const order=fetcher.mock.calls.find(([url])=>url.includes("/v1/images/edits"))!;
    const images=(order[1]!.body as FormData).getAll("image[]") as File[];
    expect(images.map(file=>[file.type,file.name])).toEqual([["image/jpeg","source.jpg"],["image/webp","source.webp"]]);
  });

  it("带遮罩时不追加参考图，遮罩必须和唯一底图对齐", async () => {
    const b64 = Buffer.from("masked-image").toString("base64");
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    await editImage("data:image/png;base64,Y3VycmVudA==", "只延长裙摆", {
      fetcher,
      provider: "gpt-image",
      editMaskImageUrl: "data:image/png;base64,bWFzaw==",
      referenceContextImageUrls: ["data:image/png;base64,bmVpZ2hib3Vy"],
    });

    const form = fetcher.mock.calls[0][1].body as FormData;
    expect(form.getAll("image[]")).toHaveLength(0);
    expect(form.get("image")).toBeTruthy();
    expect(form.get("mask")).toBeTruthy();
  });

  it("未显式选择 MJ 时 referenceImageUrl 优先用 FLUX Kontext", async () => {
    const b64 = Buffer.from("kontext-image").toString("base64");
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    const result = await editImage(
      "data:image/png;base64,b2xkLW1haW4taW1hZ2U=",
      "跟随视频参考的画风重绘",
      {
        fetcher,
        provider: "gpt-image",
        referenceImageUrl: "data:image/png;base64,cmVmZXJlbmNlLWZyYW1l",
        referenceIdentityImageUrl: "data:image/png;base64,aWRlbnRpdHktY3JvcA==",
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toContain("/v1/images/generations");
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body.model).toBe("flux-kontext-pro");
    expect(body.input_image).toBe("data:image/png;base64,cmVmZXJlbmNlLWZyYW1l");
    expect(body.prompt).toContain("Reference identity lock");
    expect(body.prompt).toContain("face outline and proportions");
    expect(body.prompt).toContain("Lower-face continuity is critical");
    expect(body.prompt).toContain("do not round, widen, square off");
    expect(body.prompt).toContain("decorative eye motifs");
    expect(body.prompt).toContain("跟随视频参考的画风重绘");
  });

  it("有透明遮罩时优先走 302 GPT-image edits，并把 mask 作为 multipart 上传", async () => {
    const source = await makeSolidPng(255, 0, 0);
    const generated = await makeSolidPng(0, 0, 255);
    const mask = await makeSolidPng(0, 0, 0, 0);
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: { data: [{ b64_json: generated.toString("base64") }] },
      },
    ]);

    const result = await editImage(
      `data:image/png;base64,${source.toString("base64")}`,
      "只把白色短裙延长为裙摆触地的白色及地长裙",
      {
        fetcher,
        provider: "gpt-image",
        referenceImageUrl: `data:image/png;base64,${source.toString("base64")}`,
        editMaskImageUrl: `data:image/png;base64,${mask.toString("base64")}`,
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toContain("/v1/images/edits");
    const form = fetcher.mock.calls[0][1].body as FormData;
    expect(form.get("model")).toBe("gpt-image-2");
    expect(form.get("size")).toBe("1024x1024");
    expect(form.get("quality")).toBe("high");
    expect(form.get("image")).toBeTruthy();
    expect(form.get("mask")).toBeTruthy();
    expect(form.get("prompt")).toBe("只把白色短裙延长为裙摆触地的白色及地长裙");
  });

  it.each(["sync", "async", "resume"])("%s local patch uses low-cost cropped references and saves only the composite", async mode => {
    const width=80,height=40;
    const source=await sharp({create:{width,height,channels:4,background:{r:20,g:40,b:60,alpha:1}}}).png().toBuffer();
    const rawMask=Buffer.alloc(width*height*4,255);
    for(let y=4;y<12;y++)for(let x=62;x<74;x++)rawMask[(y*width+x)*4+3]=0;
    const mask=await sharp(rawMask,{raw:{width,height,channels:4}}).png().toBuffer();
    const generated=await makeSolidPng(100,200,50);
    const payload={data:[{b64_json:generated.toString("base64")}]};
    const fetcher=makeFetcher(mode==="sync"?[{ok:true,status:200,json:payload}]:[
      ...(mode==="async"?[{ok:true,status:200,json:{task_id:"patch-receipt"}}]:[]),
      {ok:true,status:200,json:{status_code:200,data:payload}},
    ]);
    const options={fetcher,provider:"gpt-image" as const,gptPollIntervalMs:1,gptTimeoutMs:1000,
      referenceImageUrl:`data:image/png;base64,${source.toString("base64")}`,
      editMaskImageUrl:`data:image/png;base64,${mask.toString("base64")}`,localImagePatch:true};
    vi.mocked(storagePut).mockClear();
    const result=mode==="resume"?await resume302GptImageTask("patch-receipt",options):await editImage(options.referenceImageUrl,"只改杯子的颜色",options);
    expect(result.status).toBe("ok");
    if(mode!=="resume"){
      const form=fetcher.mock.calls[0][1].body as FormData;
      expect(form.get("quality")).toBe("low");expect(form.get("input_fidelity")).toBe("low");
      expect(form.getAll("image[]")).toHaveLength(2);
      expect(String(form.get("prompt"))).toContain("style reference only");
      expect(await sharp(Buffer.from(await (form.get("mask") as Blob).arrayBuffer())).metadata()).toMatchObject({width:512,height:512});
    }else expect(fetcher.mock.calls.every(c=>c[1]?.method!=="POST")).toBe(true);
    expect(storagePut).toHaveBeenCalledTimes(1);
    const pixels=await sharp(Buffer.from(vi.mocked(storagePut).mock.calls[0][1])).ensureAlpha().raw().toBuffer();
    expect([...pixels.subarray(0,4)]).toEqual([20,40,60,255]);
    expect([...pixels.subarray((5*width+63)*4,(5*width+63)*4+4)]).toEqual([100,200,50,255]);
  });

  it.each(["sync", "async", "resume"])("%s 遮罩编辑保存结果时强制保留遮罩外的原图像素", async (mode) => {
    const source = await sharp(
      Buffer.from([
        255,
        0,
        0,
        255, // editable red pixel
        0,
        255,
        0,
        255, // protected green pixel
      ]),
      { raw: { width: 2, height: 1, channels: 4 } }
    )
      .png()
      .toBuffer();
    const generated = await sharp(
      Buffer.from([
        0,
        0,
        255,
        255, // edited blue pixel
        255,
        255,
        0,
        255, // unwanted yellow change outside the mask
      ]),
      { raw: { width: 2, height: 1, channels: 4 } }
    )
      .png()
      .toBuffer();
    const mask = await sharp(
      Buffer.from([
        0,
        0,
        0,
        0, // transparent = editable
        0,
        0,
        0,
        255, // opaque = protected
      ]),
      { raw: { width: 2, height: 1, channels: 4 } }
    )
      .png()
      .toBuffer();
    const payload = { data: [{ b64_json: generated.toString("base64") }] };
    const fetcher = makeFetcher(mode === "sync" ? [{ok:true,status:200,json:payload}] : [
      ...(mode === "async" ? [{ok:true,status:200,json:{task_id:"masked-task"}}] : []),
      {ok:true,status:200,json:{status_code:200,data:payload}},
      {ok:true,status:200,arrayBuffer:generated.buffer.slice(generated.byteOffset,generated.byteOffset+generated.byteLength) as ArrayBuffer},
    ]);
    vi.mocked(storagePut).mockClear();

    const accepted = vi.fn();
    const result = mode === "resume" ? await resume302GptImageTask("masked-task", {
      fetcher, gptPollIntervalMs:1, gptTimeoutMs:1000,
      referenceImageUrl:`data:image/png;base64,${source.toString("base64")}`,
      editMaskImageUrl:`data:image/png;base64,${mask.toString("base64")}`,
    }) : await editImage(
      `data:image/png;base64,${source.toString("base64")}`,
      "只修改透明遮罩内的像素",
      {
        fetcher,
        provider: "gpt-image", gptPollIntervalMs:1, gptTimeoutMs:1000,
        onProviderTaskAccepted: accepted,
        editMaskImageUrl: `data:image/png;base64,${mask.toString("base64")}`,
      }
    );

    expect(result.status).toBe("ok");
    if(mode === "async") { expect(accepted).toHaveBeenCalledWith("masked-task"); expect(fetcher.mock.calls[0][0]).toContain("async=true"); }
    if(mode === "resume") expect(fetcher.mock.calls.every((call) => call[1]?.method !== "POST")).toBe(true);
    const storedBytes = vi.mocked(storagePut).mock.calls.at(-1)?.[1];
    expect(storedBytes).toBeTruthy();
    const pixels = await sharp(Buffer.from(storedBytes!))
      .ensureAlpha()
      .raw()
      .toBuffer();
    expect([...pixels]).toEqual([
      0,
      0,
      255,
      255, // generated pixel inside the editable mask
      0,
      255,
      0,
      255, // original pixel outside the editable mask
    ]);
  });

  it("无遮罩的多图编辑同样允许超过 30 秒", async () => {
    // 实测一次多图编辑要 45～55 秒；这条路以前借用通用 30 秒上限，必然 timeout。
    vi.useFakeTimers();
    try {
      const generated = await makeSolidPng(0, 0, 255);
      const fetcher = vi.fn().mockImplementation(
        () =>
          new Promise(resolve => {
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  status: 200,
                  json: () =>
                    Promise.resolve({
                      data: [{ b64_json: generated.toString("base64") }],
                    }),
                  arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
                }),
              50_000
            );
          })
      );

      const resultPromise = editImage(
        "data:image/png;base64,Y3VycmVudA==",
        "女主在该环境下旋转，裙子改成和图片1554一样的长裙",
        {
          fetcher,
          provider: "gpt-image",
          referenceContextImageUrls: ["data:image/png;base64,bmVpZ2hib3Vy"],
        }
      );

      await vi.advanceTimersByTimeAsync(60_000);
      const result = await resultPromise;
      expect(result.status).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
  });

  it("遮罩编辑允许 GPT-image 响应超过通用 30 秒上限", async () => {
    vi.useFakeTimers();
    try {
      const source = await makeSolidPng(255, 0, 0);
      const generated = await makeSolidPng(0, 0, 255);
      const mask = await makeSolidPng(0, 0, 0, 0);
      const fetcher = vi.fn().mockImplementation(
        () =>
          new Promise(resolve => {
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  status: 200,
                  json: () =>
                    Promise.resolve({
                      data: [{ b64_json: generated.toString("base64") }],
                    }),
                  arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
                }),
              31_000
            );
          })
      );

      const resultPromise = editImage(
        `data:image/png;base64,${source.toString("base64")}`,
        "只把白色短裙延长为裙摆触地的白色及地长裙",
        {
          fetcher,
          provider: "gpt-image",
          editMaskImageUrl: `data:image/png;base64,${mask.toString("base64")}`,
        }
      );
      await vi.advanceTimersByTimeAsync(31_000);

      await expect(resultPromise).resolves.toMatchObject({ status: "ok" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("FLUX 参考图编辑先提取五官脸型再生成", async () => {
    ENV.openaiNextApiKey = "test-next-key";
    ENV.vision302ApiKey = "test-vision-key";
    ENV.vision302Model = "gemini-3-pro-preview";
    const b64 = Buffer.from("kontext-image").toString("base64");
    const identityText =
      "Small oval face, narrow pointed chin, delicate straight nose, softly full lips, pale painted skin, short dark hair silhouette, white blindfold covering the eyes with horizontal folds.";
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: {
          choices: [{ message: { content: identityText } }],
        },
      },
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    const result = await editImage(
      "data:image/png;base64,b2xkLW1haW4taW1hZ2U=",
      "保持画廊里的蒙眼女人，冷绿色光线",
      {
        fetcher,
        provider: "gpt-image",
        referenceImageUrl: "data:image/png;base64,cmVmZXJlbmNlLWZyYW1l",
        referenceIdentityImageUrl: "data:image/png;base64,aWRlbnRpdHktY3JvcA==",
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][0]).toBe(
      "https://api.openai-next.com/v1/chat/completions"
    );
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe(
      "Bearer test-next-key"
    );
    const visionBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(visionBody.model).toBe("qwen3-vl-plus");
    expect(visionBody.messages[0].content).toContain(
      "Prioritize lower-face geometry"
    );
    expect(visionBody.messages[1].content[0].text).toContain(
      "Be precise about the chin and mouth"
    );
    expect(visionBody.messages[1].content[1].image_url.url).toBe(
      "data:image/png;base64,aWRlbnRpdHktY3JvcA=="
    );

    expect(fetcher.mock.calls[1][0]).toBe(
      "https://api.302.ai/v1/images/generations"
    );
    expect(fetcher.mock.calls[1][1].headers.Authorization).toBe(
      "Bearer test-302-key"
    );
    const body = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(body.model).toBe("flux-kontext-pro");
    expect(body.input_image).toBe("data:image/png;base64,cmVmZXJlbmNlLWZyYW1l");
    expect(body.prompt).toContain("Extracted visible identity traits");
    expect(body.prompt).toContain(identityText);
    expect(body.prompt).toContain("Do not recast the face");
  });

  /**
   * 2026-08-19 SheSelf 0307：身份锁原先无条件带着「blindfold height, fabric
   * thickness, folds, and tension」，没蒙眼的人物连出四张都被一道黑带糊住眼睛。
   * 蒙眼措辞只能在参考图真的遮眼时出现。
   */
  describe("FLUX 参考图身份锁按眼睛状态分支", () => {
    async function kontextPromptFor(identityText: string | null) {
      ENV.openaiNextApiKey = "test-next-key";
      ENV.vision302ApiKey = "test-vision-key";
      const b64 = Buffer.from("kontext-image").toString("base64");
      const fetcher = makeFetcher([
        identityText === null
          ? { ok: false, status: 503 }
          : {
              ok: true,
              status: 200,
              json: { choices: [{ message: { content: identityText } }] },
            },
        { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
      ]);

      const result = await editImage(
        "data:image/png;base64,b2xkLW1haW4taW1hZ2U=",
        "同一幅油画，黑色根系爬上她的手背",
        {
          fetcher,
          provider: "gpt-image",
          referenceImageUrl: "data:image/png;base64,cmVmZXJlbmNlLWZyYW1l",
        }
      );
      expect(result.status).toBe("ok");
      const call = fetcher.mock.calls[fetcher.mock.calls.length - 1];
      return JSON.parse(call[1].body).prompt as string;
    }

    it("视觉分析判定眼睛可见时，禁止蒙眼且不得出现蒙眼措辞", async () => {
      const prompt = await kontextPromptFor(
        "EYES_COVERED: no\nSmall oval face, narrow pointed chin, softly full lips, short dark bob."
      );

      expect(prompt).toContain("keep both eyes fully visible and open");
      expect(prompt).toContain("Do not add a blindfold");
      expect(prompt).not.toContain("fabric thickness");
      // 首行的机器标记只用于分支，不该泄进给模型的身份描述里
      expect(prompt).not.toContain("EYES_COVERED");
      expect(prompt).toContain("narrow pointed chin");
    });

    it("视觉分析判定眼睛被遮时，保留遮眼身份条款", async () => {
      const prompt = await kontextPromptFor(
        "EYES_COVERED: yes\nWhite blindfold across the eyes with horizontal folds, narrow pointed chin."
      );

      expect(prompt).toContain("preserve the covered-eye silhouette");
      expect(prompt).toContain("fabric thickness");
      expect(prompt).not.toContain("keep both eyes fully visible and open");
      expect(prompt).not.toContain("EYES_COVERED");
    });

    /**
     * 2026-08-19 SheSelf 0307：身份锁整整一百多词全是五官解剖，一句没提构图。
     * 中景群像被它一路拽成大头照——连着两轮重渲都把四人群像变成单人脸部特写，
     * 提示词里写「绝对不要推成特写」也压不住。身份锁必须自己声明它不管取景。
     */
    it("身份锁声明自己只管身份、不管取景，避免群像被收成特写", async () => {
      const prompt = await kontextPromptFor(
        "EYES_COVERED: no\nSmall oval face, narrow pointed chin."
      );

      expect(prompt).toContain("not a framing instruction");
      expect(prompt).toContain("shot size");
      expect(prompt).toContain("never drop figures");
    });

    it("视觉分析失败时既不承诺露眼也不虚构蒙眼，交给参考图自己说话", async () => {
      const prompt = await kontextPromptFor(null);

      expect(prompt).toContain("Reproduce the eye region exactly");
      expect(prompt).not.toContain("fabric thickness");
      expect(prompt).not.toContain("keep both eyes fully visible and open");
    });
  });

  it("302 图生图端点失败时返回中文错误、不抛出（Forge 兜底已下线）", async () => {
    const fetcher = makeFetcher([{ ok: false, status: 502 }]);

    const result = await editImage(
      "data:image/jpeg;base64,aW1hZ2U=",
      "换成电影海报质感",
      { fetcher }
    );

    expect(result.status).toBe("error");
    expect(result.message).toContain("302 图生图暂时不可用");
    expect(result.message).not.toContain("Forge");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("302 图生图不可用时不再改走 Forge，即使配置了 Forge", async () => {
    ENV.forgeApiUrl = "https://forge.example";
    ENV.forgeApiKey = "test-forge-key";
    const fetcher = makeFetcher([
      { ok: false, status: 503 },
      { ok: true, status: 200, json: { image: { b64Json: "eA==", mimeType: "image/png" } } },
    ]);

    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "保留人物，换成雨夜",
      { fetcher }
    );

    expect(result.status).toBe("error");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toContain("/v1/images/edits");
    expect(fetcher.mock.calls.some(call => String(call[0]).includes("ImageService/GenerateImage"))).toBe(false);
  });

  it("explicit MJ with missing credentials never falls back to a different provider", async () => {
    const previous = ENV.api302Key;
    ENV.api302Key = "";
    try {
      const fetcher = makeFetcher([]);
      expect((await generateImage("cat", {provider: "midjourney", fetcher})).status).toBe("error");
      expect((await editImage("data:image/png;base64,YQ==", "cat", {provider: "midjourney", fetcher})).status).toBe("error");
      expect(fetcher).not.toHaveBeenCalled();
    } finally { ENV.api302Key = previous; }
  });

  it("provider=midjourney 时图生图走 MJ，并把照片放进 base64Array", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "把这一刻画成电影感画面",
      {
        fetcher,
        provider: "midjourney",
        mjPollIntervalMs: 1,
        mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][0]).toContain("/mj/submit/imagine");
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.base64Array).toHaveLength(1); // 照片进了 base64Array（MJ image prompt）
    expect(submitBody.base64Array[0]).toContain("base64,");
  });

  it("MJ explicit references retain all four images without a public identity URL", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-1" } },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/mj.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "把这一刻画成电影感画面",
      {
        fetcher,
        provider: "midjourney",
        requireInputImage: true,
        primaryReferenceLock: false,
        referenceContextImageUrls: ["data:image/png;base64,Yg==", "data:image/png;base64,Yw==", "data:image/png;base64,ZA=="],
        mjPollIntervalMs: 1,
        mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][0]).toContain("/mj/submit/imagine");
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.base64Array).toHaveLength(4);
    expect(submitBody.base64Array[0]).toContain("base64,");
  });

  it("故事版 MJ 只传递已工程化的提示词，不在 provider 层写死服装与主色", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-context" } },
      {
        ok: true,
        status: 200,
        json: {
          status: "SUCCESS",
          imageUrl: "https://file.302.ai/mj-grid.png",
        },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(18) },
    ]);

    const result = await editImage(
      "data:image/png;base64,cHJpbWFyeQ==",
      "保持人物、服装和红黑色彩，生成四宫格粗选",
      {
        fetcher,
        provider: "midjourney",
        referenceImageUrl: "data:image/png;base64,cHJpbWFyeQ==",
        referenceContextImageUrls: ["data:image/png;base64,bmVpZ2hib3I="],
        // 有公网人物参考时 MJ 才有身份锁（--oref），这条才该留在 MJ 上。
        characterRef: "https://file.302.ai/sheself-anchor.png",
        primaryReferenceLock: true,
        requireInputImage: true,
        mjPollIntervalMs: 1,
        mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
      }
    );

    expect(result.status).toBe("ok");
    expect(fetcher.mock.calls[0][0]).toContain("/mj/submit/imagine");
    expect(fetcher.mock.calls[0][0]).not.toContain("/v1/images/generations");
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.base64Array).toHaveLength(1);
    expect(submitBody.prompt).toContain("保持人物、服装和红黑色彩");
    expect(submitBody.prompt).not.toContain("floor-length gown");
    expect(submitBody.prompt).not.toContain("blue, cyan, or teal cast");
  });

  /**
   * 2026-08-19 SheSelf 0307：MJ 锁长相只有 --oref 一条路，而 --oref 只认公网
   * http(s)（MJ 服务端要自己去拉图）。故事版的帧都是本机 /api/images/...，能产出公网
   * URL 的远程备份当天还挂着 503，于是 MJ 手里一个身份锁都没有——连着两次付费重渲
   * 都换了张脸和发型，写死在提示词里的「齐眉刘海」也被无视。
   *
   * 而 primaryReferenceLock 这时已经把相邻镜头垫图全丢了，MJ 实际只拿到一张图，
   * 那就该交给能稳住五官的单参考图 Kontext。
   */
  it("没有公网人物参考时故事版改走 Kontext，不再用锁不住脸的 MJ", async () => {
    ENV.openaiNextApiKey = "test-next-key";
    ENV.vision302ApiKey = "test-vision-key";
    const b64 = Buffer.from("kontext-image").toString("base64");
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: {
          choices: [{ message: { content: "EYES_COVERED: no\n小脸尖下巴。" } }],
        },
      },
      { ok: true, status: 200, json: { data: [{ b64_json: b64 }] } },
    ]);

    const result = await editImage(
      "data:image/png;base64,cHJpbWFyeQ==",
      "保持人物、服装和红黑色彩，生成候选",
      {
        fetcher,
        provider: "midjourney",
        referenceImageUrl: "data:image/png;base64,cHJpbWFyeQ==",
        referenceContextImageUrls: ["data:image/png;base64,bmVpZ2hib3I="],
        // 本机路径不是公网 URL，--oref 不会生效
        characterRef: "/api/images/sheself-anchor.webp",
        primaryReferenceLock: true,
        requireInputImage: true,
      }
    );

    expect(result.status).toBe("ok");
    const submitCall = fetcher.mock.calls[fetcher.mock.calls.length - 1];
    expect(submitCall[0]).toContain("/v1/images/generations");
    expect(submitCall[0]).not.toContain("/mj/submit/");
    const body = JSON.parse(submitCall[1].body);
    expect(body.model).toBe("flux-kontext-pro");
    expect(body.prompt).toContain("保持人物、服装和红黑色彩");
  });

  it("requireInputImage=true 时 MJ 图生图失败不会回落纯文生图", async () => {
    const fetcher = makeFetcher([
      {
        ok: true,
        status: 200,
        json: { code: 0, description: "malformed image prompt" },
      },
    ]);

    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "把照片重绘成故事画风的人物锚点",
      {
        fetcher,
        provider: "midjourney",
        requireInputImage: true,
        mjPollIntervalMs: 1,
        mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
      }
    );

    expect(result.status).toBe("error");
    expect(result.message).toContain("未能基于输入照片完成");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.base64Array).toHaveLength(1);
  });

  it("MJ 图生图失败后不再自动改交纯文生图（只提交一次付费任务）", async () => {
    const fetcher = makeFetcher([
      {
        ok: false,
        status: 400,
        json: { code: 400, description: "invalid prompt parameter (reason: Invalid_Prompt_Parameter)" },
      },
    ]);

    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "把照片重绘成故事画风",
      { fetcher, provider: "midjourney", mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS }
    );

    expect(result.status).toBe("error");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.message).toContain("未自动改用纯文生图");
    expect(result.message).toContain("Invalid_Prompt_Parameter");
    expect(result.providerError).toMatchObject({ provider: "302-midjourney", httpStatus: 400, code: "Invalid_Prompt_Parameter" });
    // A parameter rejection must not pause MJ for everyone else.
    expect(isCircuitOpen("midjourney", "mj")).toBe(false);
  });

  it("参数类 4xx 连续出现也不会让 MJ 进入熔断", async () => {
    for (let i = 0; i < 4; i++) {
      const fetcher = makeFetcher([{ ok: false, status: 400, json: { description: "bad request" } }]);
      await generateImage("a cat", { fetcher, provider: "midjourney", mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS });
    }
    expect(isCircuitOpen("midjourney")).toBe(false);
    expect(isCircuitOpen("midjourney", "mj")).toBe(false);
  });

  it("MJ 5xx 只冷却 MJ 的那条通道，不影响 GPT-image", async () => {
    for (let i = 0; i < 3; i++) {
      const fetcher = makeFetcher([{ ok: false, status: 502, json: {} }]);
      await generateImage("a cat", { fetcher, provider: "midjourney", mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS });
    }
    expect(isCircuitOpen("midjourney", "mj")).toBe(true);
    expect(isCircuitOpen("midjourney", "mj-turbo")).toBe(false);
    expect(isCircuitOpen("gpt-image", ENV.image302GptModel)).toBe(false);
    const blocked = makeFetcher([{ ok: true, status: 200, json: {} }]);
    const result = await generateImage("a cat", { fetcher: blocked, provider: "midjourney" });
    expect(result.errorCode).toBe("cooling_down");
    expect(blocked).not.toHaveBeenCalled();
  });
});

describe("Midjourney 角色参考 / 风格参考（U4 跨镜头一致）", () => {
  const saved = {
    imageProviderDefault: ENV.imageProviderDefault,
    api302Key: ENV.api302Key,
    image302MjPollMs: ENV.image302MjPollMs,
    image302MjSubmitTimeoutMs: ENV.image302MjSubmitTimeoutMs,
    image302MjTimeoutMs: ENV.image302MjTimeoutMs,
  };

  beforeEach(() => {
    resetCircuitBreaker();
    ENV.imageProviderDefault = "midjourney";
    ENV.api302Key = "test-302-key";
    ENV.image302MjPollMs = "1";
    ENV.image302MjSubmitTimeoutMs = "200";
    ENV.image302MjTimeoutMs = String(TEST_MJ_TIMEOUT_MS);
  });

  afterEach(() => {
    ENV.imageProviderDefault = saved.imageProviderDefault;
    ENV.api302Key = saved.api302Key;
    ENV.image302MjPollMs = saved.image302MjPollMs;
    ENV.image302MjSubmitTimeoutMs = saved.image302MjSubmitTimeoutMs;
    ENV.image302MjTimeoutMs = saved.image302MjTimeoutMs;
  });

  // MJ 文生图三步：submit → poll(SUCCESS) → 下载
  function mjFetcher(imageUrl = "https://file.302.ai/out.png") {
    return makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task123" } },
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl } },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(16) },
    ]);
  }

  it("characterRef（公网 URL）→ 提交给 MJ 的 prompt 追加 v7 --oref <url>", async () => {
    const fetcher = mjFetcher();
    const result = await generateImage("a person walking in the rain", {
      fetcher,
      characterRef: "https://file.302.ai/hero.png",
    });
    expect(result.status).toBe("ok");
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).toContain("--oref https://file.302.ai/hero.png");
    expect(submitBody.prompt).toContain("--v 7");
    expect(submitBody.prompt).not.toContain("--cref");
  });

  it("styleRef（公网 URL）→ 提交给 MJ 的 prompt 追加 --sref <url>", async () => {
    const fetcher = mjFetcher();
    await generateImage("a quiet room", {
      fetcher,
      styleRef: "https://file.302.ai/style.png",
    });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).toContain("--sref https://file.302.ai/style.png");
  });

  it("mjDraft → 提交给 MJ 的 prompt 使用 v7 --draft，且不再追加 turbo", async () => {
    const fetcher = mjFetcher();
    await generateImage("a quiet office doorway", {
      fetcher,
      mjDraft: true,
    });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).toContain("--draft");
    expect(submitBody.prompt).toContain("--v 7");
    expect(submitBody.prompt).not.toContain("--turbo");
    expect(submitBody.prompt).not.toContain("--quality 0.25");
  });

  it("无 characterRef/styleRef → prompt 不含 --oref/--sref，也不强制 v7", async () => {
    const fetcher = mjFetcher();
    await generateImage("a plain scene", { fetcher });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).not.toContain("--oref");
    expect(submitBody.prompt).not.toContain("--sref");
    expect(submitBody.prompt).not.toContain("--v 7");
  });

  it("data URI 的 characterRef → 不追加 --oref（oref 需公网 URL，降级垫图）", async () => {
    const fetcher = mjFetcher();
    await generateImage("a scene", {
      fetcher,
      characterRef: "data:image/png;base64,AAAA",
    });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).not.toContain("--oref");
    expect(submitBody.prompt).not.toContain("--v 7");
  });

  it("MJ 出图默认追加单镜头规则和负面词（压制拼贴/分屏/多小图）", async () => {
    const fetcher = mjFetcher();
    await generateImage("a person holding stones", { fetcher });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).toContain("Single-frame rule:");
    expect(submitBody.prompt).toContain("--no");
    expect(submitBody.prompt).toMatch(/deformed hands|extra fingers/);
    const noSection = submitBody.prompt.split("--no")[1] ?? "";
    expect(noSection).toMatch(/collage|thumbnails|panels/);
    expect(noSection).toMatch(/text/);
    expect(noSection).toMatch(/letters/);
    expect(noSection).toMatch(/numbers/);
    expect(noSection).toMatch(/signage/);
    expect(noSection).not.toMatch(
      /multi-panel|side-by-side|contact sheet|poster board|水印/
    );
  });

  it("下载断连仍保留原回执和已完成状态", async () => {
    const terminated = Object.assign(new Error("terminated"), {
      cause: "SocketError: other side closed",
    });
    const fetcher = vi
      .fn()
      // Submit accepts the paid job, Midjourney reports SUCCESS, and the socket
      // then drops while the finished images are being downloaded.
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ code: 1, result: "task-terminated" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: "SUCCESS",
          imageUrl: "https://file.302.ai/out.png",
        }),
      })
      .mockRejectedValue(terminated);
    const onMidjourneyTaskAccepted = vi.fn();

    const result = await generateImage("a woman before an audience", {
      fetcher,
      onMidjourneyTaskAccepted,
    });

    expect(onMidjourneyTaskAccepted).toHaveBeenCalledWith("task-terminated");
    expect(result.status).toBe("error");
    expect(result.message).toBe(IMAGE_RECEIPT_DOWNLOAD_PENDING);
    expect(result).toMatchObject({ providerTaskId: "task-terminated", errorCode: "timeout_pending" });
  });

  it("保留已完成任务的编号，图片下载失败可继续恢复而不会重新提交", async () => {
    ENV.api302Key = "test-302-key";
    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { status: "SUCCESS", imageUrl: "https://file.302.ai/out.png" } },
      { ok: false, status: 503, json: {} },
    ]);
    const result = await resume302MidjourneyTask("already-paid-task", { fetcher, mjPollIntervalMs: 1, mjTimeoutMs: TEST_MJ_TIMEOUT_MS });
    expect(result).toMatchObject({ status: "error", providerTaskId: "already-paid-task", errorCode: "timeout_pending" });
    expect(result.message).toBe(IMAGE_RECEIPT_DOWNLOAD_PENDING);
    expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });

  it("图生图断连时保留「提交结果未知」，不把可能已扣费的任务说成安全失败", async () => {
    const fetcher = vi.fn().mockRejectedValue(
      Object.assign(new Error("fetch failed"), {
        cause: "SocketError: other side closed",
      })
    );

    const result = await editImage(
      "data:image/png;base64,cGljaw==",
      "a scene",
      { fetcher, provider: "midjourney", requireInputImage: true }
    );

    expect(result.status).toBe("error");
    expect(result.message).toContain("图生图未能基于输入照片完成");
    // Dropping this flag is what lets the UI offer a retry on a job 302 may
    // already have accepted and billed.
    expect(result.submissionUncertain).toBe(true);
  });

  it("图生图失败但已拿到任务编号时，付费凭据必须继续向上传递", async () => {
    const fetcher = vi
      .fn()
      // Submit is accepted (paid), then the connection dies while polling.
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ code: 1, result: "task-edit-paid" }),
      })
      .mockRejectedValue(new Error("terminated"));

    const result = await editImage(
      "data:image/png;base64,cGljaw==",
      "a scene",
      {
        fetcher,
        provider: "midjourney",
        requireInputImage: true,
        mjPollIntervalMs: 1,
        mjTimeoutMs: TEST_MJ_TIMEOUT_MS,
      }
    );

    expect(result.status).toBe("error");
    expect(result.providerTaskId).toBe("task-edit-paid");
  });

  it("MJ 图生图把参考图压成小体积再提交，避免数 MB 请求体被网络切断", async () => {
    // A cover candidate is a multi-megabyte PNG; raw base64 pushes one submit
    // past 8 MB with three references, which is what keeps getting cut.
    // Noise, not flat colour: real cover art barely compresses as PNG, which is
    // why the candidates on disk are 1.6–2.0 MB apiece.
    const width = 700;
    const height = 900;
    const noise = randomBytes(width * height * 3);
    const bigPng = await sharp(noise, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer();
    const rawBase64Bytes = Math.ceil((bigPng.byteLength * 4) / 3);
    expect(rawBase64Bytes).toBeGreaterThan(1_000_000);

    const fetcher = makeFetcher([
      { ok: true, status: 200, json: { code: 1, result: "task-compressed" } },
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/out.png" },
      },
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(16) },
    ]);

    await editImage(
      `data:image/png;base64,${bigPng.toString("base64")}`,
      "a woman before an audience",
      { fetcher, provider: "midjourney", requireInputImage: true }
    );

    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    const sent: string[] = submitBody.base64Array;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(sent[0]!.length).toBeLessThan(rawBase64Bytes);
    // Pure noise is JPEG's worst case — real cover art compresses far harder.
    // Even so, three references must stay well below the multi-megabyte POST
    // size this network keeps cutting.
    expect(sent[0]!.length).toBeLessThan(rawBase64Bytes / 4);
    expect(sent[0]!.length).toBeLessThan(800_000);
  }, 20_000);

  it("图生图失败改写文案时不丢「提交结果未知」，避免把可能已扣费的提交说成安全重试", async () => {
    // The socket dies before 302 returns a task id: nothing proves the paid job
    // was rejected, so the uncertainty must survive the message rewrite.
    const fetcher = vi.fn().mockRejectedValue(
      Object.assign(new Error("fetch failed"), {
        cause: "SocketError: other side closed",
      })
    );

    // A data URI reference needs no download, so the only fetch — the one that
    // drops — is the paid /mj/submit/imagine call itself.
    const result = await editImage(
      "data:image/png;base64,aW1hZ2U=",
      "a woman before an audience",
      { fetcher, provider: "midjourney", requireInputImage: true }
    );

    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining("/mj/submit/imagine"),
      expect.anything()
    );

    expect(result.status).toBe("error");
    expect(result.message).toContain("MJ 图生图未能基于输入照片完成");
    expect(result.submissionUncertain).toBe(true);
  });

  it("MJ 负面词压制会自带文字的版式与印刷装饰（杂志封面/刊头/边框/签名）", async () => {
    const fetcher = mjFetcher();
    await generateImage("a person standing among roots", { fetcher });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    const noSection = submitBody.prompt.split("--no")[1] ?? "";
    for (const term of [
      "magazine cover",
      "masthead",
      "poster",
      "newspaper",
      "barcode",
      "watermark",
      "border",
      "artist signature",
    ]) {
      expect(noSection).toContain(term);
    }
  });

  it("已显式带 --no 时合并不可覆盖的无字负面词且不重复参数", async () => {
    const fetcher = mjFetcher();
    await generateImage("a cat --no dogs", { fetcher });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect((submitBody.prompt.match(/--no/g) || []).length).toBe(1);
    expect(submitBody.prompt.indexOf("Single-frame rule:")).toBeLessThan(
      submitBody.prompt.indexOf("--no dogs")
    );
    const noSection = submitBody.prompt.split("--no")[1] ?? "";
    expect(noSection).toMatch(/dogs/);
    expect(noSection).toMatch(/text/);
    expect(noSection).toMatch(/letters/);
    expect(noSection).toMatch(/numbers/);
    expect(noSection).toMatch(/logos/);
  });

  it("用户明确要求拼贴/多镜头时不追加单镜头禁令", async () => {
    const fetcher = mjFetcher();
    await generateImage("make this a four panel collage of memories", {
      fetcher,
    });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    const noSection = submitBody.prompt.split("--no")[1] ?? "";
    expect(submitBody.prompt).not.toContain("Single-frame rule:");
    expect(noSection).toMatch(/deformed hands|extra fingers/);
    expect(noSection).not.toMatch(/collage|panels|storyboard|grid/);
  });

  it("characterWeight 跟随 oref → prompt 追加 --ow（人物锁定强度）", async () => {
    const fetcher = mjFetcher();
    await generateImage("a person", {
      fetcher,
      characterRef: "https://file.302.ai/hero.png",
      characterWeight: 100,
    });
    const submitBody = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(submitBody.prompt).toContain("--oref https://file.302.ai/hero.png");
    expect(submitBody.prompt).toContain("--ow 100");
    expect(submitBody.prompt).toContain("--v 7");
  });

  it("MJ submit 使用独立超时，不受任务轮询总超时限制", async () => {
    const fetcher = vi.fn().mockImplementation(() => new Promise(() => {}));

    const result = await generateImage("a slow submit", {
      fetcher,
      mjSubmitTimeoutMs: 1,
      mjTimeoutMs: 10_000,
    });

    expect(result.status).toBe("error");
    expect(result.message).toBe("timeout");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("草稿图使用独立短超时，避免快轨卡成慢轨", async () => {
    ENV.api302Key = "test-302-key";
    ENV.image302DraftTimeoutMs = "1";
    const fetcher = vi.fn().mockImplementation(() => new Promise(() => {}));

    const result = await generateDraftImage("a fast storyboard sketch", {
      fetcher,
    });

    expect(result.status).toBe("error");
    expect(result.message).toBe("timeout");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("imageWeight（图生图）→ prompt 追加 --iw（场景/垫图强度）", async () => {
    const fetcher = makeFetcher([
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(8) }, // readImageInput 下载垫图
      { ok: true, status: 200, json: { code: 1, result: "task" } }, // submit
      {
        ok: true,
        status: 200,
        json: { status: "SUCCESS", imageUrl: "https://file.302.ai/out.png" },
      }, // poll
      { ok: true, status: 200, arrayBuffer: new ArrayBuffer(8) }, // download
    ]);
    await editImage("https://file.302.ai/base.png", "a scene", {
      fetcher,
      imageWeight: 0.5,
    });
    const submitBody = JSON.parse(fetcher.mock.calls[1][1].body); // submit 是第 2 个 call
    expect(submitBody.prompt).toContain("--iw 0.5");
  });
});
