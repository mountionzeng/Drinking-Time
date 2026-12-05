import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTwoImageChat } from "./useTwoImageChat";
import { chatImageRefsStore } from "./chatImageRefsStore";
import { IMAGE_TASK_POLL_MS } from "@/lib/imageTaskPolling";

const m = vi.hoisted(() => ({
  slots: [] as unknown[], index: 0, effects: [] as Array<() => void>,
  recover: vi.fn(), generate: vi.fn(), invalidate: vi.fn(), recordTurn:vi.fn(),
}));
vi.mock("react", () => ({
  useState(value: unknown) {
    const i = m.index++;
    if (!(i in m.slots)) m.slots[i] = value;
    return [m.slots[i], (next: unknown) => { m.slots[i] = next; }];
  },
  useRef(value: unknown) {
    const i = m.index++;
    return m.slots[i] ??= {current: value};
  },
  useCallback: (fn: unknown) => fn,
  useEffect(effect: () => void, deps: unknown[]) {
    const i = m.index++;
    const before = m.slots[i] as unknown[] | undefined;
    if (!before || deps.some((dep, index) => !Object.is(before[index], dep))) m.effects.push(effect);
    m.slots[i] = deps;
  },
}));
vi.mock("./spine/storySpine", () => ({storySpineStore: {getState: () => ({activeStoryId: 701})}}));
vi.mock("@/lib/trpc", () => ({trpc: {
  storyAgent: {generateForMobile: {useMutation: () => ({mutateAsync: m.generate})}},
  useUtils: () => ({
    client: {storyAgent: {recoverStoryboardImage: {mutate: m.recover}}},
    chapters: {shotPictures: {invalidate: m.invalidate}},
    storyAgent: {storyMaterialState: {invalidate: m.invalidate}, chatImageRevisions: {invalidate:m.invalidate}},
  }),
}}));
const key = "dt:two-image-chat:19:701:book";
const storage = new Map<string,string>();
function render() {
  m.index = 0;
  const result = useTwoImageChat({storyId: 701, accountId: 19, book: true, adopt: vi.fn(),recordTurn:m.recordTurn});
  m.effects.splice(0).forEach(fn => fn());
  return result;
}
beforeEach(() => {
  chatImageRefsStore.getState().clear();
  m.slots = [];
  m.effects = [];
  storage.clear();
  vi.resetAllMocks();
  vi.stubGlobal("localStorage", {getItem: (k: string) => storage.get(k), setItem: (k: string, v: string) => storage.set(k, v)});
});
it.each([false, true])("restores a pending single-image source only into an empty tray (another choice: %s)", different => {
  const ref = {imageId:353,imageUrl:"/353.png",label:"#353"};
  const refs = [ref], instruction = "背景的红色压暗一点";
  storage.set(key, JSON.stringify({status:"confirming",draft:{refs,instruction,requestIds:["quote"],singleOutput:{refs,instruction}},candidates:[],adopted:[]}));
  if (different) chatImageRefsStore.getState().toggle(701,{...ref,imageId:10});
  render();
  expect(chatImageRefsStore.getState().refs.map(r=>r.imageId)).toEqual([different ? 10 : 353]);
  expect(m.generate).not.toHaveBeenCalled();
});
afterEach(() => vi.unstubAllGlobals());

it.each(["generating", "uncertain", "done"])("recovers the missing receipt when reopening a %s book edit", async status => {
  const first = {index: 0, imageId: 342, imageUrl: "/first.png"};
  storage.set(key, JSON.stringify({status, draft: {requestIds:["a","b"]}, candidates:[first], adopted:[], error:"待核对"}));
  m.recover.mockResolvedValue({status:"ok", imageId:341, imageUrl:"/second.png"});
  render();
  render();
  await vi.waitFor(() => expect(JSON.parse(storage.get(key)!).candidates).toHaveLength(2));
  const state = render().state;
  expect(state?.status).toBe("done");
  expect(state?.error).toBeUndefined();
  expect(m.recover.mock.calls).toEqual([[{storyId:701,requestId:"b"}]]);
  expect(m.generate).not.toHaveBeenCalled();
});

it("leaves a saved, unsubmitted quote at confirmation", () => {
  storage.set(key, JSON.stringify({status:"confirming",draft:{requestIds:["a","b"]},candidates:[],adopted:[]}));
  render();
  expect(render().state?.status).toBe("confirming");
  expect(m.recover).not.toHaveBeenCalled();
  expect(m.generate).not.toHaveBeenCalled();
});

it("sends the background operation and its warehouse slot only after confirming one candidate", async () => {
  const refs = [{imageId:317,imageUrl:"/one.png",label:"人物"}, {imageId:319,imageUrl:"/two.png",label:"背景"}];
  const instruction = "只更换背景";
  const bookPicture = {chapterId:21,moduleId:"picture-1"};
  render().arm(refs,instruction,undefined,"",{singleOutput:{refs,instruction,bookPicture}});
  expect(m.generate).not.toHaveBeenCalled();
  m.generate.mockResolvedValue({status:"ok",imageId:42,imageUrl:"/candidate.png"});
  await render().answer("确认");
  expect(m.generate).toHaveBeenCalledTimes(1);
  expect(m.generate).toHaveBeenCalledWith(expect.objectContaining({
    bookBackgroundReplacement:true, bookChatImageIds:[317,319], bookChatPicture:bookPicture,
  }));
  expect(render().state?.candidates).toEqual([expect.objectContaining({imageId:42})]);
});

it("makes a single revision of the clicked result after confirmation", async () => {
  const refs = [{imageId:346,imageUrl:"/result.png",label:"候选图 #346"}];
  const bookPicture = {chapterId:21,moduleId:"picture-1"};
  const instruction = "去掉包";
  expect(render().arm(refs,instruction,undefined,"",{singleOutput:{refs,instruction,bookPicture}})).toBe(true);
  expect(m.generate).not.toHaveBeenCalled();
  m.generate.mockResolvedValue({status:"ok",imageId:42,imageUrl:"/next.png"});
  await render().answer("确认");
  expect(m.generate).toHaveBeenCalledTimes(1);
  const input = m.generate.mock.calls[0][0];
  expect(input).toMatchObject({bookChatImageIds:[346],referenceImageUrl:"/result.png",bookChatPicture:bookPicture,shotImageRequestId:expect.any(String)});
  expect(input.bookBackgroundReplacement).toBeUndefined();
});

it("keeps a pending receipt available for manual checking without a request loop", async () => {
  storage.set(key, JSON.stringify({status:"uncertain",draft:{requestIds:["a"]},candidates:[],adopted:[]}));
  m.recover.mockResolvedValue({status:"error",recoveryPending:true,error:"仍在生成"});
  render();
  render();
  await vi.waitFor(() => expect(JSON.parse(storage.get(key)!).error).toContain("仍在生成"));
  expect(render().state?.status).toBe("uncertain");
  expect(m.recover).toHaveBeenCalledTimes(1);
  expect(m.generate).not.toHaveBeenCalled();
});
it("follows an accepted single-image order after reload until its candidate arrives", async () => {
  vi.useFakeTimers();
  try {
    storage.set(key, JSON.stringify({status:"generating",draft:{requestIds:["accepted"]},candidates:[],adopted:[]}));
    m.recover.mockResolvedValueOnce({status:"error",recoveryPending:true,providerTaskId:"existing-order",error:"仍在取回"})
      .mockResolvedValueOnce({status:"ok",imageId:359,imageUrl:"/359.png"});
    render();
    render();
    await vi.advanceTimersByTimeAsync(0);
    expect(render().state?.error).toContain("仍在取回");
    await vi.advanceTimersByTimeAsync(IMAGE_TASK_POLL_MS);
    expect(render().state?.candidates).toEqual([{index:0,imageId:359,imageUrl:"/359.png"}]);
    await vi.advanceTimersByTimeAsync(IMAGE_TASK_POLL_MS);
    expect(m.recover.mock.calls).toEqual(Array(2).fill([{storyId:701,requestId:"accepted"}]));
    expect(m.generate).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});
it("keeps the original request and the returned error for an edit without a shot", async () => {
  const refs = [{imageId:91,imageUrl:"/saved.png",label:"书稿插图"}];
  expect(render().arm(refs,"只改杯子",undefined,"",{singleOutput:{refs,instruction:"只改杯子"}})).toBe(true);
  expect(m.recordTurn).toHaveBeenCalledWith(701,"只改杯子",expect.stringContaining("#91"));
  expect(m.generate).not.toHaveBeenCalled();
  m.generate.mockResolvedValue({status:"error",error:"供应商暂时不可用"});
  await render().answer("确认");
  expect(m.generate).toHaveBeenCalledWith(expect.objectContaining({bookChatImageIds:[91],shotImageRequestId:expect.any(String)}));
  expect(m.recordTurn).toHaveBeenLastCalledWith(701,"确认",expect.stringContaining("供应商暂时不可用"));
});
