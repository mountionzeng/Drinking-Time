import { describe, expect, it } from "vitest";
import {
  shotConversationMessages,
  resolveConversationShot,
  shotConversationSelection,
  shotConversationImages,
  conversationWarehouseShot,
  isShotConversationNavigation,
} from "./shotConversation";
const shots = [
  { stableShotId: "a", shotNo: 1 },
  { stableShotId: "b", shotNo: 2 },
];
describe("shot conversation", () => {
  it("handles explicit shot archive navigation locally without swallowing editing requests", () => {
    for (const text of ["打开第03镜仓库", "看看第02镜的素材", "查看第三镜的对话。", "open shot 3 warehouse"])
      expect(isShotConversationNavigation(text)).toBe(true);
    for (const text of ["打开第03镜仓库，再生成视频", "看看第02镜素材的配色怎么改", "打开仓库", "查看第一镜和第二镜的素材"])
      expect(isShotConversationNavigation(text)).toBe(false);
  });
  it("opens the named shot's full archive, or the current discussion, without guessing ambiguous or foreign selections", () => {
    const selected = { storyId: 7, stableShotId: "a" };
    expect(conversationWarehouseShot("第二镜再调整配色", 7, shots, selected)).toBe(shots[1]);
    expect(conversationWarehouseShot("还要调整配色", 7, shots, selected)).toBe(shots[0]);
    expect(conversationWarehouseShot("第一镜和第二镜", 7, shots, selected)).toBeUndefined();
    expect(conversationWarehouseShot("第99镜", 7, shots, selected)).toBeUndefined();
    expect(conversationWarehouseShot("这张再改改", 8, shots, selected)).toBeUndefined();
    expect(conversationWarehouseShot("继续", 7, [], selected)).toBeUndefined();
    expect(conversationWarehouseShot("", 7, shots, selected)).toBeUndefined();
  });
  it("resolves explicit Chinese and English shot references without a click", () => {
    for (const text of [
      "第二个镜头的音乐怎么改？",
      "第02镜画面亮一点",
      "shot 2 music quieter",
    ])
      expect(resolveConversationShot(text, shots)?.stableShotId).toBe("b");
    expect(
      resolveConversationShot("第一镜和第二镜都要改", shots)
    ).toBeUndefined();
    expect(resolveConversationShot("第99镜音乐", shots)).toBeUndefined();
  });
  it("selects a shot without automatically selecting its main image", () => {
    expect(shotConversationSelection(1, shots[0])).toMatchObject({
      sourceType: "shot",
      stableShotId: "a",
      storyId: 1,
    });
    expect(shotConversationSelection(1, shots[0]).imageId).toBeUndefined();
  });
  it("includes both sides of a bound turn and stops inheriting at the next user turn", () => {
    const messages = [
      {
        id: "1",
        role: "user",
        content: "change",
        selectionQuote: { storyId: 1, stableShotId: "a" },
      },
      { id: "2", role: "assistant", content: "done" },
      { id: "3", role: "user", content: "other" },
      { id: "4", role: "assistant", content: "other reply" },
      {
        id: "5",
        role: "user",
        content: "foreign",
        selectionQuote: { storyId: 2, stableShotId: "a" },
      },
      { id: "6", role: "assistant", content: "foreign reply" },
    ];
    expect(shotConversationMessages(messages, 1, "a").map(m => m.id)).toEqual([
      "1",
      "2",
    ]);
  });
  it("shows originals, rejected candidates, descendants and explicit related assets without cross-shot leakage", () => {
    const images = [
      { id: 1, shotIdentity: "a", imageUrl: "/1" },
      { id: 2, parentImageId: 1, imageUrl: "/2", status: "rejected" },
      { id: 3, shotIdentity: "b", imageUrl: "/3" },
      { id: 4, shotIdentity: "b", imageUrl: "/4" },
    ];
    expect(shotConversationImages(images, "a", [4]).map(i => i.id)).toEqual([
      1, 2, 4,
    ]);
  });
});

it("retrieves explicit legacy mentions without overriding saved stable identity", () => {
  const messages = [
    { id: "legacy", role: "user", content: "第02镜生成图片" },
    { id: "reply", role: "assistant", content: "done" },
    {
      id: "stable",
      role: "user",
      content: "第02镜修改",
      selectionQuote: { storyId: 1, stableShotId: "a" },
    },
    { id: "stable-reply", role: "assistant", content: "done" },
  ];
  expect(
    shotConversationMessages(messages, 1, "b", shots[1]).map(m => m.id)
  ).toEqual(["legacy", "reply"]);
});


it("associates a returned frame with its original shot even after selection changes", () => {
  const messages = [{ role: "assistant", content: "参考帧", frameReferences: [{storyId: 7, stableShotId: "shot-c"}] }];
  expect(shotConversationMessages(messages, 7, "shot-c")).toEqual(messages);
  expect(shotConversationMessages(messages, 7, "shot-b")).toEqual([]);
  expect(shotConversationMessages(messages, 8, "shot-c")).toEqual([]);
});

it("retains editingTransitionCandidate messages whose source or target matches the active shot", () => {
  const messages = [
    {
      role: "assistant",
      content: "衔接提案",
      editingTransitionCandidate: {
        storyId: 1226,
        source: { stableShotId: "shot-3" },
        target: { stableShotId: "shot-4" },
      },
    },
  ];
  expect(shotConversationMessages(messages, 1226, "shot-3")).toEqual(messages);
  expect(shotConversationMessages(messages, 1226, "shot-4")).toEqual(messages);
  expect(shotConversationMessages(messages, 1226, "shot-5")).toEqual([]);
});
