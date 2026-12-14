import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { ShortFilmProgressionCard } from "./ShortFilmProgressionCard";
import type { ShortFilmProgressionPlan } from "../shortFilmProgression";

afterEach(() => vi.unstubAllGlobals());

it("renders completion metrics and clickable next-step suggestions", () => {
  vi.stubGlobal("React", React);
  const plan: ShortFilmProgressionPlan = {
    stage: "polish",
    headline: "第 05 镜已完成（Take #1761 已入轨） · 继续推进短片",
    subline: "这一镜已经稳妥放进剪辑栏。选一个下一步，我们顺着把整条短片打磨成型：",
    metrics: {
      totalShots: 11,
      videoShots: 11,
      hasNarration: true,
      hasMusic: true,
      hasSubtitles: true,
      tailGapSec: 5.4,
    },
    actions: [
      {
        id: "refine-shot-6",
        kind: "focus_shot",
        label: "顺着看第 06 镜",
        description: "检查第 06 镜画面与节奏",
        primary: true,
      },
      {
        id: "preview-film",
        kind: "preview_film",
        label: "从头预演全片",
        description: "播放头回到 00:00 通看一遍",
      },
    ],
  };

  const html = renderToStaticMarkup(
    <ShortFilmProgressionCard plan={plan} onSelectAction={vi.fn()} />
  );
  expect(html).toContain("第 05 镜已完成（Take #1761 已入轨）");
  expect(html).toContain("视频 11/11");
  expect(html).toContain("片尾留白 5.4s");
  expect(html).toContain("顺着看第 06 镜");
  expect(html).toContain("从头预演全片");
  expect(html).toContain("收起推进建议");
});
