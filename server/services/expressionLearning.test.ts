import { beforeEach, expect, it, vi } from "vitest";
import type { TrpcContext } from "../_core/context";
import { storyAgentRouter } from "../routers/storyAgent";
import { createStory, getStoryById, resetMemoryStateForTesting } from "../db";
import { storyMemoryMarkdown } from "../../shared/storyMemoryDocument";
import { compileCreationEmotion } from "../../shared/creationEmotion";
import { storyEmotion } from "./creationEmotion";
import { expressionLearningContext } from "./expressionLearning";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("../_core/agentChannel", () => ({ hasStoryAgentCompute: () => true, invokeAgent: invoke }));
const caller = storyAgentRouter.createCaller({ user: { id: 71, role: "user" } } as TrpcContext);
beforeEach(() => {
  resetMemoryStateForTesting();
  invoke.mockReset();
});
async function seed() {
  const { id } = await createStory({ userId: 71, title: "夏天", body: {} });
  await caller.chat({ storyId: id, message: "作品情绪设为温暖怀念" });
  await caller.chat({ storyId: id, message: "作品画面表达方式改为保留暖色" });
  return id;
}
function answer(quote: string, relation: string, suggestion: string) {
  return { text: JSON.stringify({ expressionFeedback: { scope: "story", quote, art: { relation, suggestion } } }), modelLabel: "mock" };
}
const reply = { text: "我明白你的意思。", modelLabel: "mock" };
const body = async (id: number) => (await getStoryById(id, 71))!.body;
it("learns from open language in the existing extraction call and keeps the work isolated", async () => {
  const storyId = await seed();
  const other = await seed();
  async function chat(message: string, relation: string, suggestion: string) {
    invoke.mockResolvedValueOnce(reply).mockResolvedValueOnce(answer(message, relation, suggestion));
    const result = await caller.chat({ storyId, message });
    expect(result.reply).toContain("我明白");
  }
  const first = "我喜欢那种像隔着旧纱窗看夏天的感觉";
  const second = "对，边缘也别那么利落，像一张洗过的照片";
  await chat(first, "new", "透过纱窗柔化光线");
  await chat(second, "refine", "保留纱窗滤光，柔化边缘");
  expect(invoke).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(invoke.mock.calls[3][0])).toContain(first);
  const current = await body(storyId);
  expect(storyEmotion(current)?.layers[0].learning?.art?.evidence).toEqual([first, second]);
  expect(storyMemoryMarkdown(current)).toContain("【作品偏好】");
  expect(compileCreationEmotion(storyEmotion(current), "art")).toContain("保留纱窗滤光");
  expect(compileCreationEmotion(storyEmotion(current), "music")).not.toContain("纱窗");
  expect(storyMemoryMarkdown(await body(other))).not.toContain(first);
  await chat("我改主意了，画面要像刚擦干净的玻璃", "reverse", "保持轮廓锐利");
  const memory = storyMemoryMarkdown(await body(storyId));
  expect(memory).toContain("轮廓锐利");
  expect(memory).not.toContain("纱窗滤光");
  await chat("忘掉之前学到的画面偏好", "forget", "");
  expect(storyEmotion(await body(storyId))?.layers[0].intent?.mediumDirections).toEqual({ art: "保留暖色" });
});
it("ignores invented evidence, questions, local requests and stale streamed results", async () => {
  const storyId = await seed();
  const current = await body(storyId);
  const message = "画面要像刚擦干净的玻璃";
  expect(expressionLearningContext(current, "如果画面像玻璃呢？")).toBeUndefined();
  expect(expressionLearningContext(current, "这张图像玻璃")).toBeUndefined();
  expect(expressionLearningContext(current, message)?.understand({
    scope: "story", quote: "我要朦胧", art: { relation: "new", suggestion: "虚焦" },
  })).toBeUndefined();
  const pending = Promise.withResolvers<typeof reply>();
  invoke.mockResolvedValueOnce(reply).mockReturnValueOnce(pending.promise);
  const result = await caller.chat({ storyId, message, streamExtraction: true });
  if (!("whenExtracted" in result) || !result.whenExtracted) throw new Error("missing extraction");
  await caller.chat({ storyId, message: "作品画面表达方式改为暗调" });
  pending.resolve(answer(message, "new", "轮廓锐利"));
  await result.whenExtracted;
  expect(storyEmotion(await body(storyId))?.layers[0].intent?.mediumDirections.art).toBe("暗调");
});
