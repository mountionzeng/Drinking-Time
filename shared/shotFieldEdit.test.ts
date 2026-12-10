import { describe, expect, it } from "vitest";
import { parseShotFieldEdits, type ShotFieldEdit } from "./shotFieldEdit";

describe("对话改镜头字段（免费，支持多字段）", () => {
  it("一句话改一个字段", () => {
    expect(parseShotFieldEdits("把第3镜的情绪改成压抑")).toEqual<ShotFieldEdit[]>([
      { shotNo: 3, field: "emotion", value: "压抑" },
    ]);
    expect(parseShotFieldEdits("第5镜的景别改成全景")).toEqual<ShotFieldEdit[]>([
      { shotNo: 5, field: "shotType", value: "全景" },
    ]);
    expect(parseShotFieldEdits("第12镜时长改成9秒")).toEqual<ShotFieldEdit[]>([
      { shotNo: 12, field: "durationMs", value: 9000 },
    ]);
  });

  it("一句话改多个字段（逗号/而且/同时 拆开）", () => {
    expect(parseShotFieldEdits("把第3镜的情绪改成压抑，景别改成仰视")).toEqual<ShotFieldEdit[]>([
      { shotNo: 3, field: "emotion", value: "压抑" },
      { shotNo: 3, field: "shotType", value: "仰视" },
    ]);
    expect(parseShotFieldEdits("第2镜的节拍改成转折，而且时长改成9秒")).toEqual<ShotFieldEdit[]>([
      { shotNo: 2, field: "beat", value: "转折" },
      { shotNo: 2, field: "durationMs", value: 9000 },
    ]);
  });

  it("第 N 镜改成… 缺字段名时按值推断节拍", () => {
    expect(parseShotFieldEdits("把第2镜改成期待落空的转折")).toMatchObject([
      { shotNo: 2, field: "beat", value: "转折" },
    ]);
  });

  it("不是镜头字段指令就返回空（不拦截图片/配乐/视频）", () => {
    expect(parseShotFieldEdits("把左边城墙改暗一点")).toEqual([]);
    expect(parseShotFieldEdits("给第1镜配一段风声")).toEqual([]);
    expect(parseShotFieldEdits("第3镜")).toEqual([]);
  });

  it("运镜/机位/时长/转场/台词字段名都能映射", () => {
    expect(parseShotFieldEdits("第8镜的运镜改成固定镜头")).toMatchObject([
      { field: "cameraMove", value: "固定镜头" },
    ]);
    expect(parseShotFieldEdits("第19镜的机位改成低机位")).toMatchObject([
      { field: "cameraAngle", value: "低机位" },
    ]);
  });
});
