import { expect, it, vi } from "vitest";
import { storySpineStore } from "../storyAgent/spine/storySpine";
import { answerProductionQuestion, bookActionReceipt } from "./bookProductionChat";

it("keeps a single assistant receipt on replay without taking over the author's reply", async () => {
  const before = storySpineStore.getState();
  try {
    storySpineStore.setState({accountId:1, activeStoryId:3, storyScopeEpoch:4, messages:[]});
    const report = bookActionReceipt(3);
    const review = vi.fn().mockResolvedValue({reply:"要先挑已有候选，还是自己看着办？"});
    await report("本镜采用了图片 #8。", review, "picture:5:13");
    await report("本镜采用了图片 #8。", review, "picture:5:13");
    expect(storySpineStore.getState().messages).toMatchObject([{role:"assistant",content:expect.stringContaining("先挑已有候选")}]);
    expect(review).toHaveBeenCalledOnce();
    expect(await answerProductionQuestion(3,"我还想改灯光")).toBe(false);
  } finally { storySpineStore.setState(before); }
});

it.each([{accountId:2},{activeStoryId:9},{storyScopeEpoch:6}])("discards a late suggestion after a workspace change %o", async change => {
  const before = storySpineStore.getState();
  try {
    storySpineStore.setState({accountId:1, activeStoryId:3, storyScopeEpoch:4, messages:[]});
    const report = bookActionReceipt(3);
    let finish!: (result:{reply:string}) => void;
    const waiting = report("已确认人物。", () => new Promise(resolve => { finish = resolve; }));
    expect(storySpineStore.getState().messages).toHaveLength(1);
    storySpineStore.setState({...change, messages:[]});
    finish({reply:"旧故事的建议"}); await waiting;
    const review = vi.fn();
    await report("旧故事的回执", review);
    expect(review).not.toHaveBeenCalled();
    expect(storySpineStore.getState().messages).toEqual([]);
  } finally { storySpineStore.setState(before); }
});
