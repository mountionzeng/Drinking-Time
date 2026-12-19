import { describe, expect, it, vi } from "vitest";
import { withVideoElementRule } from "../../shared/videoMotionPolicy";
import { adaptPromptForVideoModel } from "./videoPromptCondense";

describe("videoPromptCondense", () => {
  it("skips AI condensation when cleaned prompt already fits the model limit", async () => {
    const condenseFn = vi.fn();
    const res = await adaptPromptForVideoModel({
      prompt: "Slow push in toward the soldier shouting at the parapet.",
      renderMode: "economy",
      condenseFn,
    });
    expect(condenseFn).not.toHaveBeenCalled();
    expect(res.condensedByAi).toBe(false);
    expect(res.trimmedAtBoundary).toBe(false);
    expect(withVideoElementRule(res.prompt).length).toBeLessThanOrEqual(2000);
  });

  it("semantically condenses over-limit prompts via AI and guarantees <= 2000 chars with rule prefix", async () => {
    const condenseFn = vi.fn(async () =>
      "Object motion: soldiers charge and shout upward facing the parapet. Camera motion: slow low-angle push-in."
    );
    const overLimit = "Detailed motion sentence about soldiers charging across the fiery wall. ".repeat(40);
    const res = await adaptPromptForVideoModel({
      prompt: overLimit,
      renderMode: "economy",
      condenseFn,
    });
    expect(condenseFn).toHaveBeenCalledTimes(1);
    expect(res.condensedByAi).toBe(true);
    expect(res.trimmedAtBoundary).toBe(false);
    expect(withVideoElementRule(res.prompt).length).toBeLessThanOrEqual(2000);
    expect(res.prompt).toContain("Object motion:");
    expect(res.prompt).toContain("Camera motion:");
  });

  it("falls back to clean sentence-boundary trimming if AI fails or still overflows", async () => {
    const condenseFn = vi.fn(async () => {
      throw new Error("llm timeout");
    });
    const longText = "Soldiers advance toward the blazing gate while smoke rises upward. ".repeat(45);
    const res = await adaptPromptForVideoModel({
      prompt: longText,
      renderMode: "economy",
      condenseFn,
    });
    expect(res.condensedByAi).toBe(false);
    expect(res.trimmedAtBoundary).toBe(true);
    expect(withVideoElementRule(res.prompt).length).toBeLessThanOrEqual(2000);
    expect(res.prompt.endsWith(".")).toBe(true);
  });
});
