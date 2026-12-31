import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { startEndFrameRiskAlternatives } from "./startEndFrameRiskAlternatives";

const root = process.cwd();

it("only surfaces risk alternatives when the free preflight warned", () => {
  const estimate = {
    consistencyWarning: "首尾帧可能是同一机位改图前后，直接渲染容易变形。",
    suggestedImageId: 2832,
    firstFrame: { imageId: 2832, imageUrl: "/image/2832" },
    lastFrame: { imageId: 2831, imageUrl: "/image/2831" },
  };
  const singleImage = vi.fn();
  const sameSceneAngle = vi.fn();
  const build = (value = estimate) => startEndFrameRiskAlternatives({
    estimate: value,
    singleImage,
    sameSceneAngle,
  });
  expect(startEndFrameRiskAlternatives({ estimate: { ...estimate, consistencyWarning: undefined }, singleImage, sameSceneAngle })).toEqual([]);
  const alternatives = build();
  expect(alternatives.map(option => option.label)).toEqual(["仅用 #2832 单图运镜", "基于 #2832 补同场景机位"]);
  alternatives[0]!.action();
  expect(singleImage).toHaveBeenCalledWith({ imageId: 2832, imageUrl: "/image/2832" });
  alternatives[1]!.action();
  expect(sameSceneAngle).toHaveBeenCalledWith(2832, expect.stringContaining("严禁物件消失或凭空增删"));
  expect(sameSceneAngle).toHaveBeenCalledTimes(1);
});

it("reuses the existing quote dialog instead of adding a permanent control", () => {
  const dialog = readFileSync(resolve(root, "client/src/features/storyAgent/views/useShotImageRender.tsx"), "utf8");
  const board = readFileSync(resolve(root, "client/src/features/storyAgent/views/StoryboardReviewBoard.tsx"), "utf8");
  expect(dialog).toContain("imageCostAlternatives");
  expect(board).toContain("riskAlternatives");
  expect(board).toContain("singleImageOnly");
});
