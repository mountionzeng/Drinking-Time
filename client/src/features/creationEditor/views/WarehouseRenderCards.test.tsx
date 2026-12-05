import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { UiLanguageContext } from "@/features/uiLanguage/UiLanguage";
import { WarehouseRenderCards } from "./WarehouseRenderCards";
import type { WarehouseRenderJob } from "../warehouseRenderActivity";
import type { CreationEditorShot } from "../types";
vi.stubGlobal("React", React);
const job: WarehouseRenderJob = { id: "r", storyId: 7, shotId: "a", kind: "image", startedAt: 1000, state: "rendering" };
const shots = [{ shotNo: 2, stableShotId: "a" }] as CreationEditorShot[];
function view(jobs: WarehouseRenderJob[], language: "zh" | "en" = "zh") {
  return renderToStaticMarkup(<UiLanguageContext.Provider value={{ language, setLanguage: vi.fn() }}><WarehouseRenderCards jobs={jobs} shots={shots} /></UiLanguageContext.Provider>);
}
it("names the archived version and keeps feedback before the retry action for a removed shot", () => {
  const html=view([{...job,shotId:"retired",state:"failed",archivedPreviewRetry:{rootId:"r",failedId:"r",version:5,shotNo:2,brief:"原画面",adjustments:[]}}]);
  expect(html).toContain("V5 · 第 02 镜");
  expect(html).toMatch(/反馈问题<\/button>.*重新渲染<\/button>/);
});
it("shows compact, non-blocking media placeholders without adding action buttons", () => {
  const html = view([job, { ...job, id: "a", kind: "audio" }, { ...job, id: "v", kind: "video" }]);
  expect(html).toContain("第 02 镜");
  expect(html).toContain("生成中 / Generating");
  expect(html).toContain("overflow-x-auto");
  expect(html).toContain("motion-reduce:animate-none");
  expect(html).not.toMatch(/<button|disabled|dialog|[0-9]%/);
});
it("labels a confirmed book reference upload failure as an unsubmitted attempt", () => {
  const html = view([{...job, state:"failed", requestId:"receipt", bookPicture:{chapterId:21, moduleId:"frame"},
    error:"参考图暂时无法上传。本次没有提交图片任务。"}]);
  expect(html).toContain("未提交");
  expect(html).toMatch(/反馈问题<\/button>.*重新渲染<\/button>/);
  expect(html).not.toContain("原参数无法重试");
});
it("stops spinners for unknown/failed results and shows the completed image", () => {
  const html = view([{ ...job, state: "unknown" }, { ...job, id: "f", state: "failed" }, { ...job, id: "r2", state: "ready", url: "/ready.png" }]);
  expect(html).not.toContain("animate-spin");
  expect(html).toContain("/ready.png");
  expect(html).toContain("状态待确认");
  expect(html).toContain("生成失败");
});
it.each([
  ["The Prompt image has not passed the review", "参考图未通过图片服务审核", "生成失败 / Failed"],
  ["LLM invoke failed: 302/glm-4-air-250414 429 (rate_limit)", "文字服务限流", "未提交 / Not submitted"],
  ["参考图暂时无法上传到模型可读取的位置，请稍后重试。本次没有提交图片任务。", "参考图上传失败", "未提交 / Not submitted"],
])("shows the failure stage on historical illustration cards: %s", (error, reason, state) => {
  const html = view([{...job, state:"failed", compositionId:"original", error}]);
  expect(html).toContain(reason);
  expect(html).toContain(state);
});
it("uses English labels throughout English mode", () => {
  const html = view([job], "en");
  expect(html).toContain("Shot 02");
  expect(html).toContain("Generating");
  expect(html).not.toMatch(/[\u4e00-\u9fff]/);
});
it("opens composition retry after feedback even when the local card has no shot or request ID",()=>{
  const html=view([{...job,state:"failed",shotId:undefined,compositionId:"stored-order",compositionVersion:13}]);
  expect(html).toContain("图像 V13");
  expect(html).toMatch(/反馈问题<\/button>.*重新渲染<\/button>/);
});

it("offers a fresh single-shot estimate and feedback after repeated failures", () => {
  const html = view([{ ...job, state: "failed", error: "参考图已更新", failureCount: 2, previewRetry: { failedId: "r", version: 1 } }]);
  expect(html).toContain("参考图已更新");
  expect(html).toContain("重新渲染");
  expect(html).toContain("已失败 2 次 · 反馈问题");
  const old = view([{ ...job, state: "failed" }]);
  expect(old).toContain("反馈问题");
  expect(old).not.toContain("重新渲染");
});

it("only attaches a reference action when a ready image has an asset id", () => {
  const ready = { ...job, state: "ready" as const, url: "/ready.png" };
  const html = renderToStaticMarkup(<WarehouseRenderCards shots={shots} onReference={vi.fn()}
    jobs={[{ ...ready, assetId: 123 }, { ...ready, id: "without-id" }, { ...job, id: "pending", assetId: 234 }]} />);
  expect(html.match(/<button/g)).toHaveLength(1);
  expect(html).toContain("123");
});
