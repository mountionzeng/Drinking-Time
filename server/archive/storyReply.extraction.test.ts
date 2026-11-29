import { describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("../_core/agentChannel", () => ({
  hasStoryAgentCompute: () => true,
  invokeAgent: invoke,
}));

import { replyFromStoryAgent } from "./storyReply";

describe("story reply extraction is non-blocking", () => {
  it("returns the conversational reply before a slow extraction finishes", async () => {
    let finishExtraction!: (value: { text: string; modelLabel: string }) => void;
    const extraction = new Promise<{ text: string; modelLabel: string }>(resolve => {
      finishExtraction = resolve;
    });
    invoke
      .mockResolvedValueOnce({ text: "先聊聊那天的光线。", modelLabel: "mock" })
      .mockImplementationOnce(() => extraction);


    const first = await replyFromStoryAgent({
      message: "今天有点烦",
      allowStoryTitleSuggestion: false,
      streamExtraction: true,
    });
    expect(first.whenExtracted).toBeDefined();
    expect(first.reply).toBe("先聊聊那天的光线。");
    expect(first.card).toBeNull();
    expect(first.toolCalls).toEqual([]);

    finishExtraction({
      text: JSON.stringify({
        card: { content: "海边的傍晚", rawText: "今天有点烦" },
        read: null,
      }),
      modelLabel: "mock",
    });
    const settled = await first.whenExtracted!;
    expect(settled.reply).toBe("先聊聊那天的光线。");
    expect(settled.card?.content).toBe("海边的傍晚");
  });
});
