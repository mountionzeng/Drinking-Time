import { afterEach, describe, expect, it, vi } from "vitest";
import { freezeInferenceQuote } from "./inferenceBilling";

const sampleRequest = {
  useCase: "story_chat",
  candidates: {},
  messages: [{ role: "user" as const, content: "你好" }],
  maxTokens: 256,
} as never;

const sampleCandidates = [
  { id: "custom-unpriced", model: "unpriced-model-x", baseUrl: "http://example.invalid", apiKey: "test" },
];

describe("freezeInferenceQuote", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects unpriced models in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_COMPUTE_UNLIMITED", "true");
    expect(freezeInferenceQuote(sampleRequest, sampleCandidates as never)).toBeNull();
  });

  it("allows default fallback pricing on local unlimited dev server", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_COMPUTE_UNLIMITED", "true");
    const quote = freezeInferenceQuote(sampleRequest, sampleCandidates as never);
    expect(quote).not.toBeNull();
    expect(quote!.maxCostMinor).toBeGreaterThan(0);
  });
});
