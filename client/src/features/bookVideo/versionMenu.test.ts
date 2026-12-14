import { expect, it } from "vitest";
import { buildVersionMenu } from "./versionMenu";
import { translateUi } from "../uiLanguage/UiLanguage";

const ui = (text: string, values?: readonly (string | number)[]) =>
  translateUi("zh", text, values);

it("removes redundant 剪辑版/分镜版/视频版 prefixes and folds historical snapshots by default", () => {
  const menu = buildVersionMenu({
    ui,
    currentValue: "current",
    saved: [
      { id: "v1", number: 1 },
      { id: "v2", number: 2 },
    ],
    chapters: [
      { id: 21, value: "chapter/21", label: "全片工作稿 · 10 镜" },
      { id: 23, value: "chapter/23", label: "第 01 镜 · Codex工作稿 · 1 镜" },
    ],
    bookSnapshots: [
      { id: "b16", number: 16 },
      { id: "b15", number: 15 },
    ],
    customNames: {
      current: "满城 · 10镜基线",
      v2: "城里城外旧版",
    },
    hiddenTargets: ["chapter/23"],
    showHistory: false,
  });

  expect(menu.current.label).toBe("满城 · 10镜基线");
  expect(menu.visibleSaved.map(item => item.label)).toEqual(["城里城外旧版", "版本 1"]);
  expect(menu.visibleSaved.every(item => !/剪辑版|分镜版|视频版/.test(item.label))).toBe(true);
  expect(menu.visibleChapters.map(item => item.value)).toEqual(["chapter/21"]);
  expect(menu.visibleHistory).toEqual([]);
  expect(menu.historyCount).toBe(2);
  expect(menu.hiddenCount).toBe(1);
});

it("keeps a hidden or historical item visible when it is actively selected", () => {
  const menu = buildVersionMenu({
    ui,
    currentValue: "book/b15",
    saved: [],
    chapters: [{ id: 23, value: "chapter/23", label: "测试稿 · 1 镜" }],
    bookSnapshots: [
      { id: "b16", number: 16 },
      { id: "b15", number: 15 },
    ],
    hiddenTargets: ["chapter/23"],
    showHistory: false,
  });

  expect(menu.visibleHistory.map(item => item.value)).toEqual(["book/b15"]);
  expect(menu.visibleHistory[0].label).toBe("历史快照 V15");
  expect(menu.labelFor("current")).toBe("当前版本");
});
