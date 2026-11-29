import { describe, expect, it } from "vitest";
import { INK_WASH_BLOCK_SELECTOR, mountInkWash } from "./ink-wash";

describe("mountInkWash", () => {
  it("keeps the prototype interaction contract", () => {
    expect(INK_WASH_BLOCK_SELECTOR).toContain("a, button, video");
    expect(INK_WASH_BLOCK_SELECTOR).toContain(".shiguang-film-stage");
    expect(INK_WASH_BLOCK_SELECTOR).toContain(".shiguang-recording");
    expect(INK_WASH_BLOCK_SELECTOR).toContain(".shiguang-nav nav");
  });

  it("returns a no-op cleanup when the Chinese ink root is missing", () => {
    const cleanup = mountInkWash(null);
    expect(typeof cleanup).toBe("function");
    expect(() => cleanup()).not.toThrow();
  });
});
