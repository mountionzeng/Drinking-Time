import { beforeEach, expect, it, vi } from "vitest";
import type { ChatMessage } from "./types";
import { bookPicturePlacementRequest, useBookPictureChat } from "./useBookPictureChat";
import { prepareBookShotPictureEvent } from "../publishingAlbum/bookProductionChat";

const state = vi.hoisted(() => ({
  accountId: 4,
  activeStoryId: 7,
  version: "",
  reading: "",
  status: "adopted",
  adoptedId: "current",
  setMessages: vi.fn(),
}));
vi.mock("./spine/storySpine", () => ({
  storySpineStore: { getState: () => state },
}));
vi.mock("../publishingDraft/readingTrialSelection", () => ({
  useBookVersionSelection: () => state.version,
  useReadingSelection: () => state.reading,
}));
vi.mock("../bookVideo/useVideoStartMessage", () => ({
  useVideoStartMessage: (id: string | null) => ({ messageId: id, history: [] }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({}),
    bookWorkflow: {get: {useQuery: () => ({data: {state: {
      current: {storyboard: "current"}, conversions: [{id: "trial", status: state.status, adoptedId: state.adoptedId}]
    }}})}},
    chapters: {
      shotPictures: {
        useQuery: () => ({
          data: ["a", "b"].map(moduleId => ({
            chapterId: 1,
            moduleId,
            picture: "桌上的杯子",
            title: moduleId,
            choices: [],
          })),
        }),
      },
    },
  },
}));
const open = () => useBookPictureChat(4, 7, true, true, []);
it("separates placing a selected warehouse image from requesting an edit or a new render",()=>{
  expect(bookPicturePlacementRequest("这个放入02镜的第二张图")).toEqual({shot:"02",picture:"二"});
  expect(bookPicturePlacementRequest("请把第 2 镜的第 3 张换成这张图")).toEqual({shot:"2",picture:"3"});
  for (const text of ["重新生成第二镜的第二张图","这张图作为参考让人物骑马","别放入02镜的第二张图","这个放入02镜的第二张图吗？"])
    expect(bookPicturePlacementRequest(text)).toBeNull();
});
const reply = (id: string) => ({ id, role: "assistant" }) as ChatMessage;
const latest = () =>
  state.setMessages.mock.lastCall?.[0]([]).at(-1) as ChatMessage;
beforeEach(() => {
  state.version = "";
  state.reading = "";
  state.status = "adopted";
  state.adoptedId = "current";
  state.activeStoryId = 7;
  state.setMessages.mockClear();
});
it("handles only replies to the current invitation, and advances within the same manuscript", () => {
  const chat = open();
  expect(chat.answer("好", reply("another-question"))).toBe(false);
  expect(chat.answer("好", reply(chat.invited!))).toBe(true);
  const first = latest();
  expect(first.content).toContain("第 01 镜");
  expect(chat.answer("下一镜", first)).toBe(true);
  expect(latest().content).toContain("第 02 镜");
  state.version = "v2";
  expect(open().answer("下一镜", first)).toBe(false);
  state.activeStoryId = 8;
  expect(chat.answer("好", reply(chat.invited!))).toBe(false);
});
it("can defer free organization without choosing an image or entering generation", () => {
  const chat = open();
  expect(chat.answer("稍后", reply(chat.invited!))).toBe(true);
  expect(latest().content).toContain("先把分镜留在这里");
  expect(chat.answer("好", latest())).toBe(false);
  expect(state.setMessages).toHaveBeenCalledTimes(1);
});

it.each(["制作第二镜的画面", "先做第 02 镜的图片", "帮我渲染第2镜的图片"])("routes %s to its own manuscript even with the previous image selected", text => {
  const events = new EventTarget();
  const receive = vi.fn((event: Event) => event.preventDefault());
  events.addEventListener(prepareBookShotPictureEvent, receive);
  vi.stubGlobal("window", events);
  try {
    const chat = useBookPictureChat(4, 7, true, false, []);
    expect(chat.prepare(text)).toBe("opened");
    expect(receive).toHaveBeenCalledOnce();
    expect((receive.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
      accountId: 4, storyId: 7, shot:expect.stringMatching(/^(二|02|2)$/), action: text,
    });
    expect(chat.prepare("确认生成两张")).toBe(false);
    expect(chat.prepare("把第二张的光线调暗")).toBe(false);
    expect(state.setMessages).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it("gives the next step when the editor is closed and never targets a different account, trial or story", () => {
  const events = new EventTarget();
  const receive = vi.fn();
  events.addEventListener(prepareBookShotPictureEvent, receive);
  vi.stubGlobal("window", events);
  try {
    expect(open().prepare("制作第一镜的图片")).toBe("replied");
    expect(latest().content).toContain("可编辑的分镜正文");
    state.version = "saved";
    expect(open().prepare("制作第一镜的图片")).toBe("replied");
    expect(latest().content).toContain("切到可编辑");
    state.version = ""; state.reading = "trial"; state.status = "review";
    expect(open().prepare("制作第一镜的图片")).toBe("replied");
    state.reading = "";
    expect(useBookPictureChat(5, 7, true, true, []).prepare("制作第一镜的图片")).toBe(false);
    state.activeStoryId = 9;
    expect(open().prepare("制作第一镜的图片")).toBe(false);
    expect(receive).toHaveBeenCalledTimes(3);
  } finally { vi.unstubAllGlobals(); }
});
it("takes the saved storyboard's image menu and an explicit picture command through the same event", () => {
  state.version="saved";
  const events = new EventTarget();
  const targets:unknown[] = [];
  events.addEventListener(prepareBookShotPictureEvent, event => { targets.push((event as CustomEvent).detail); event.preventDefault(); });
  vi.stubGlobal("window",events);
  try {
    const chat=open();
    expect(chat.prepare("屋内，三人围坐。",{menu:true})).toBe("opened");
    expect(chat.prepare("生成第03镜第2张图")).toBe("opened");
    expect(chat.prepare("生成图片",{hasImageReferences:true})).toBe(false);
    expect(chat.prepare("不要生成图片")).toBe(false);
    expect(targets).toMatchObject([{action:"文字生成图片：屋内，三人围坐。",description:"屋内，三人围坐。"},
      {shot:"03",picture:"2",storyId:7,accountId:4}]);
  } finally { vi.unstubAllGlobals(); }
});
it("keeps an adopted reading link on the current working manuscript and excludes trials and older adoptions", () => {
  state.reading = "trial";
  expect(open().answer("第2镜选图")).toBe(true);
  state.status = "review";
  expect(open().answer("第2镜选图")).toBe(false);
  state.status = "adopted"; state.adoptedId = "older-version";
  expect(open().answer("第2镜选图")).toBe(false);
});
