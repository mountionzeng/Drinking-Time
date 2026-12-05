import { expect, it, vi } from "vitest";
import { useBookModuleActions } from "./bookModuleActions";
import { storySpineStore } from "../storyAgent/spine/storySpine";
import { updateBookRenderChat } from "./bookRenderChat";
import { answerProductionQuestion, askProductionQuestion, bookActionReceipt, bookTailPlanRequest, bookVideoFrameChoices, clearProductionQuestion, sendBookTailPlan } from "./bookProductionChat";

it("restores a render in its original position and ignores a stale status or a different account", () => {
  const before = storySpineStore.getState();
  const scope = {accountId:48, storyId:3, epoch:4, requestId:"round", startedAt:100};
  try {
    storySpineStore.setState({accountId:48, activeStoryId:3, storyScopeEpoch:4, messages:[
      {id:"later", role:"user", content:"下一镜", timestamp:200},
    ]});
    updateBookRenderChat({...scope,accountId:7},"accepted","不应显示","另一账号");
    updateBookRenderChat(scope,"accepted","模型已接单","第 05 镜 · 第 1 张");
    updateBookRenderChat(scope,"succeeded","4 张候选图已生成。");
    updateBookRenderChat(scope,"accepted","迟到的旧状态");
    expect(storySpineStore.getState().messages).toMatchObject([
      {timestamp:100, content:"第 05 镜 · 第 1 张\n4 张候选图已生成。"}, {id:"later"},
    ]);
  } finally { storySpineStore.setState(before); }
});

it("offers the real tail join and direct start, while letting a custom request continue through chat", async () => {
  const before = storySpineStore.getState();
  const oldWindow = globalThis.window;
  vi.stubGlobal("window", new EventTarget());
  try {
    storySpineStore.setState({accountId:1,activeStoryId:3,storyScopeEpoch:4,messages:[]});
    const answer = vi.fn().mockResolvedValue("已打开预览。");
    const ask = () => askProductionQuestion({storyId:3,scope:"chapter",current:()=>true,answer,
      frame:{shotNo:2,sourceKey:"saved",choices:"join"}}, "第 02 镜怎么衔接？", "制作第 02 镜的视频");
    ask();
    const options = bookVideoFrameChoices(storySpineStore.getState().messages.at(-1)?.id);
    expect(options.map(item=>item.value)).toEqual(["join","1"]);
    expect(await answerProductionQuestion(3,options[0].label)).toBe(true);
    expect(answer).toHaveBeenLastCalledWith("join");
    let finish!: (reply:string)=>void;
    answer.mockImplementationOnce(() => new Promise(resolve=>{finish=resolve;}));
    ask();
    const starting = answerProductionQuestion(3,options[1].label);
    expect(storySpineStore.getState().messages.at(-1)?.content).toContain("正在核对起始图");
    expect(await answerProductionQuestion(3,options[1].label)).toBe(true);
    finish("已打开视频。");
    expect(await starting).toBe(true);
    expect(storySpineStore.getState().messages.at(-1)?.content).toBe("已打开视频。");
    expect(answer).toHaveBeenLastCalledWith("1");
    ask();
    expect(await answerProductionQuestion(3,"我想先黑场半秒")).toBe(false);
    expect(answer).toHaveBeenCalledTimes(2);
  } finally {
    clearProductionQuestion();
    vi.stubGlobal("window", oldWindow);
    storySpineStore.setState(before);
  }
});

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

it.each([
  ["第一帧是01镜的最后一个镜头", 1, 2],
  ["第 02 镜用第 01 镜的最后一帧开场", 1, 2],
  ["从第 03 镜尾帧接到第 04 镜开头", 3, 4],
])("recognizes a spoken join request %s", (text, previousShotNo, shotNo) => {
  expect(bookTailPlanRequest(text)).toEqual({previousShotNo,shotNo,supplement:false});
});

it("combines an in-flight reorder request and keeps one confirmation reply", async () => {
  const before = storySpineStore.getState();
  const session = useBookModuleActions.getState().session;
  vi.stubGlobal("window", new EventTarget());
  try {
    storySpineStore.setState({accountId:1,activeStoryId:3,storyScopeEpoch:4,messages:[]});
    let finish!: (reply:string)=>void;
    const prepare = vi.fn((_shotNo: number, _previousShotNo: number) => new Promise<string>(resolve => { finish = resolve; }));
    useBookModuleActions.getState().setSession({
      storyId:3,scope:"current-book",modules:[],convert:vi.fn(),merge:vi.fn(),preparePreviousTailPlan:prepare,
    });
    const first = "第一帧是01镜的最后一个镜头";
    const next = "你从新拍一下顺序";
    const awaiting = sendBookTailPlan(3,first,bookTailPlanRequest(first)!);
    expect(storySpineStore.getState().messages.at(-1)?.content).toContain("正在核对上一镜实际尾帧");
    await sendBookTailPlan(3,next,bookTailPlanRequest(next,first)!);
    finish("第 02 镜的衔接渲染计划 · 预览 #1693 · 上一镜 #1687 · 10 秒");
    await awaiting;
    expect(prepare.mock.calls).toEqual([[2,1]]);
    expect(storySpineStore.getState().messages.map(row=>row.content)).toEqual([
      first + "\n补充要求：" + next,
      "第 02 镜的衔接渲染计划 · 预览 #1693 · 上一镜 #1687 · 10 秒",
    ]);
    expect(bookTailPlanRequest(next)).toBeUndefined();
    expect(bookTailPlanRequest("第一帧不要用01镜的尾帧")).toBeUndefined();
    expect(bookTailPlanRequest("确认渲染，用01镜尾帧做开场")).toBeUndefined();
  } finally {
    useBookModuleActions.getState().setSession(session);
    vi.unstubAllGlobals();
    storySpineStore.setState(before);
  }
});
