import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { CompletedBookVideo } from "./BookSelectedVideoPlan";
import { BookCutModelConfirmation } from "./BookCutModelConfirmation";
import { BookVideoRetryButton } from "./BookVideoRetryButton";

const take = { id: 61, storyId: 9, stableShotId: "book:21:" + "c".repeat(32),
  durationSec: 12, videoUrl: "/api/videos/take-61.mp4", parameterSnapshot: null, status: "available" };
const target = { chapterId: 21, moduleId: "station", shotNo: 7, expectedChapterVersion: 3,
  expectedTimelineVersion: null, expectedTakeId: null as number | null };
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({}),
    bookVideo: { renderPlacements: { useQuery: () => ({ data: target }) }, confirmRender: { useMutation: () => ({}) } },
    warehouseVideoSequence: { quote: { useMutation: () => ({}) }, submit: { useMutation: () => ({}) },
      status: { useQuery: () => ({ data: { take } }) } },
    creationAgent: { refreshShotVideoStatus: { useMutation: () => ({}) } },
    computeAccount: { balance: { useQuery: () => ({}) } },
  },
}));

beforeEach(() => { vi.stubGlobal("React", React); target.expectedTakeId = null; });
it("offers feedback and Wan on a terminal Vidu receipt and leaves an uncertain receipt alone", () => {
  const failed = { ...take, status: "failed", durationSec: 5, provider: "302", model: "viduq2-pro-fast", aspectRatio: "1:1",
    sourceImageId: 8, errorMessage: "模型执行出错", parameterSnapshot: {generationState: "task_failed"} };
  const card = renderToStaticMarkup(<BookVideoRetryButton take={failed} storyId={failed.storyId}/>);
  expect(card.indexOf("反馈问题")).toBeGreaterThan(-1);
  expect(card.indexOf("改用万相")).toBeGreaterThan(card.indexOf("反馈问题"));
  for (const receipt of [{...failed, status:"processing"}, {...failed, status:"unfollowable"},
    {...failed, parameterSnapshot:{generationState:"download_failed"}}, {...failed, parameterSnapshot:{generationState:"query_error"}}]) {
    expect(renderToStaticMarkup(<BookVideoRetryButton take={receipt} storyId={failed.storyId}/>)).toBe("");
  }
});
it.each(["just finished", "reopened"])("shows the same adoption action beside the %s book video and restores the saved receipt", phase => {
  const render = () => renderToStaticMarkup(phase === "reopened" ? <CompletedBookVideo take={take}/> :
    <BookCutModelConfirmation placements={[]} input={{ storyId: take.storyId, stableShotId: take.stableShotId,
      prompt: "列车进站", imageIds: [2, 3], segmentSeconds: 6, bookCut: { chapterId: 21, moduleId: "station", durationSec: 12 } }}/>);
  const before = render();
  expect(before).toContain(take.videoUrl);
  expect(before.match(/data-book-confirm-render="61"/g)).toHaveLength(1);
  expect(before).toContain("确认采用");
  expect(before).toContain("第 07 镜 · 同步到文章和剪辑栏");
  target.expectedTakeId = 61;
  const after = render();
  expect(after).toContain("已采用到第 07 镜 · 文章和剪辑栏已同步");
  expect(after).not.toContain("data-book-confirm-render");
});
