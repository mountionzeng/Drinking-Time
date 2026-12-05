import { describe, expect, it } from "vitest";
import { questionAtEnd, skipVisualIntent, visualIntentQuestions as nodes } from "../../shared/visualIntentQuestions";
import { replyFromStoryAgent } from "../archive/storyReply";
import { visualIntentChoiceReply, visualIntentChatDirection, visualWorkIntentDirection } from "./visualWorkIntent";

const user = (content: string) => ({ role: "user" as const, content });
const assistant = (content: string) => ({ role: "assistant" as const, content });

describe("visual work intent", () => {
  it("offers a reversible social default through the chat endpoint and branches on the reader", async () => {
    const message = "我想生成一个图文";
    const { reply } = await replyFromStoryAgent({ message });
    expect(reply).toContain("先按社交媒体图文");
    expect(questionAtEnd(reply)).toBe(nodes.scope);
    const history = [user(message), assistant(reply)];
    for (const [choice, expected] of [["发社交媒体", nodes.platform], ["给身边的人看", nodes.audience]] as const) {
      const turn = await replyFromStoryAgent({ message: choice, history });
      expect(questionAtEnd(turn.reply)).toBe(expected);
      for (const leaf of expected.choices) {
        const decision = await replyFromStoryAgent({ message: leaf.label, history: [...history, user(choice), assistant(turn.reply)] });
        expect(decision.reply.length).toBeGreaterThan(15);
        expect(questionAtEnd(decision.reply)).toBeUndefined();
      }
    }
    expect(visualIntentChoiceReply("留给自己看", history)).toContain("自己一眼就认得");
    expect(visualIntentChoiceReply(skipVisualIntent, history)).toContain("先留空");
    expect(visualIntentChoiceReply("给孙女和她妈妈一起看", history)).toBeUndefined();
    expect(visualIntentChoiceReply("我想先说说那天发生的事", history)).toBeUndefined();
  });

  it("leaves quotes, negation, revisions, competing uses and channel alone to contextual interpretation", () => {
    for (const message of ["她说：“我想做短视频”", "我不要短视频，只想发张图", "如果做短视频呢？",
      "发朋友圈", "我想生成一个图文和一条短视频", "我还没决定", "我想做个短视频的封面"]) {
      expect(visualWorkIntentDirection(message)).not.toContain("本轮明确的成品用途为");
    }
  });

  it("keeps only applicable unanswered nodes after a choice", () => {
    const history = [user("做个图文"), assistant(nodes.scope.text)];
    expect(visualIntentChoiceReply("给身边的人看", history)).toBe(nodes.audience.text);
    for (const node of Object.values(nodes)) {
      expect(visualIntentChatDirection(skipVisualIntent, history)).not.toContain(node.text);
      expect(visualIntentChatDirection("留给自己看", history)).not.toContain(node.text);
      expect(visualIntentChatDirection("继续吧", [...history, user(skipVisualIntent), assistant("好。")])).not.toContain(node.text);
    }
    const later = [...history, user("给身边的人看"), assistant(nodes.audience.text), user("我记起一件事。")];
    expect(visualIntentChatDirection("后来我们一起回了家。", later)).not.toContain(nodes.audience.text);
  });
});
