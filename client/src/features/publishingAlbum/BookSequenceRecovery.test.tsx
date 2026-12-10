import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { BookSequenceRecovery } from "./BookSequenceRecovery";

const query = vi.hoisted(() => vi.fn());
vi.mock("@/lib/trpc", () => ({
  trpc: {
    warehouseVideoSequence: {
      recovery: { useQuery: query },
      submit: { useMutation: () => ({}) },
    },
    creationAgent: { refreshShotVideoStatus: { useMutation: () => ({}) } },
  },
}));
beforeEach(() => vi.stubGlobal("React", React));
const original = {
  storyId: 1,
  stableShotId: "shot",
  imageIds: [4],
  segmentSeconds: 8,
  prompt: "同景特写",
  motionProfile: "video.seedance-pro-fast" as const,
  bookCut: {
    chapterId: 2,
    moduleId: "scene",
    durationSec: 16,
    sameSceneShot: 1,
    fromSelection: true as const,
  },
};
function render(
  states: string[],
  options: {
    replacementId?: number;
    superseded?: boolean;
    failed?: boolean;
  } = {}
) {
  query.mockReturnValue({
    data: {
      requestId: "original",
      fingerprint: "fingerprint",
      totalCny: 0.64,
      coverageInput: original,
      status: options.failed ? "failed" : "unfollowable",
      errorMessage: options.failed ? "分段已保留，合成失败" : "timeout",
      canOfferWan: states.every(state => state === "unknown"),
      replacementId: options.replacementId,
      segments: states.map((state, index) => ({
        id: index + 10,
        index,
        state,
        seconds: 8,
        cost: 0.32,
      })),
    },
  });
  return renderToStaticMarkup(
    <BookSequenceRecovery
      storyId={1}
      takeId={9}
      uncertain={!options.failed}
      superseded={options.superseded}
      onUpdate={() => {}}
      renderAlternative={() => <span>已确认的备用订单</span>}
    />
  );
}
it("shows the free actions on a reopened order and only offers paid actions for eligible segments", () => {
  const unknown = render(["unknown", "unknown"]);
  expect(unknown).toContain("查询原单");
  expect(unknown).toContain("反馈问题");
  expect(unknown).toContain("查看万相报价");
  expect(unknown).not.toContain("确认仅提交");
  const mixed = render(["unknown", "unsent"]);
  expect(mixed).toContain("确认仅提交第 2 段 · ¥0.32");
  expect(mixed).not.toContain("确认仅提交第 1 段");
  expect(mixed).not.toContain("查看万相报价");
  const replaced = render(["unknown", "unsent"], { replacementId: 12 });
  expect(replaced).toContain("已确认的备用订单");
  expect(replaced).not.toContain("确认仅提交");
  const retired = render(["unknown", "unsent"], { superseded: true });
  expect(retired).not.toContain("确认仅提交");
  expect(retired).toContain("查询原单");
});
it("preserves the reason and the follow-up action when both parts exist but assembly failed", () => {
  const failed = render(["ready", "ready"], { failed: true });
  expect(failed).toContain("分段视频已保留，合成整镜时出错");
  expect(failed).toContain("查看错误详情");
  expect(failed).toContain("反馈问题");
  expect(failed).not.toContain("查看万相报价");
});
