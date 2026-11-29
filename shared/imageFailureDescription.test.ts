import { expect, it } from "vitest";
import {
  imageFailureDescription,
  isAnalysisFailure,
  isUnsubmittedImageFailure,
  isVisionAuthFailure,
  isRecoverableSceneAnalysisFailure,
  SCENE_ANALYSIS_FALLBACK_NOTICE,
} from "./imageFailureDescription";
import { IMAGE_ORDER_RECEIPT_MISSING } from "./imageOrderAdmission";

it("translates provider English and analysis failures into Chinese with a next step", () => {
  expect(imageFailureDescription("The Prompt image has not passed the review")).toBe(
    "本轮参考图未通过图片服务审核。请去掉或更换可能有问题的参考图后再确认。",
  );
  expect(imageFailureDescription("The Prompt image has not passed the review", { referenceImageIds: [41, 42] }))
    .toBe("本轮参考图未通过图片服务审核，可能与 #41、#42 有关。请去掉或更换后再确认。");
  expect(imageFailureDescription("302 Midjourney submit HTTP 404")).toContain("没有找到这笔出图订单");
  expect(imageFailureDescription("302 Midjourney submit HTTP 429")).toContain("暂时限流");
  expect(imageFailureDescription("HTTP 429")).toContain("不要立即重新购买");
  expect(imageFailureDescription("本次分析未完成，请核对原图或手动填写调度。图片尚未提交生成。"))
    .toBe("构图分析未完成。图还没提交。可沿用本镜画面描述继续报价。");
  expect(imageFailureDescription("本次分析未完成，可以沿用本镜画面描述或稍后重新分析。")).toContain("图还没提交");
  expect(imageFailureDescription("模型没有返回可用构图。图片尚未提交生成。")).toContain("图还没提交");
  expect(imageFailureDescription("识图服务账号鉴权失败，请联系管理员更新供应商配置。未提交图片生成。"))
    .toBe("识图服务鉴权或额度失败，需要管理员处理。改提示词无法解决。");
  expect(isAnalysisFailure("本次分析未完成，请核对原图或手动填写调度。图片尚未提交生成。")).toBe(true);
  expect(isUnsubmittedImageFailure("本次分析未完成，请核对原图或手动填写调度。图片尚未提交生成。")).toBe(true);
  expect(isVisionAuthFailure("识图服务账号鉴权失败，请联系管理员更新供应商配置。未提交图片生成。")).toBe(true);
  expect(isUnsubmittedImageFailure("The Prompt image has not passed the review")).toBe(false);
});

it("directs a missing receipt to reconciliation without prompting another purchase", () => {
  expect(IMAGE_ORDER_RECEIPT_MISSING).toContain("不会自动重买");
  expect(IMAGE_ORDER_RECEIPT_MISSING).toContain("反馈问题");
});

it("treats unusable or unfinished composition as a recoverable analysis failure, not an auth or review failure", () => {
  expect(isRecoverableSceneAnalysisFailure("本次分析未完成，模型没有返回可用的构图。可以沿用本镜画面描述。")).toBe(true);
  expect(isRecoverableSceneAnalysisFailure("本次分析未完成，可以沿用本镜画面描述或稍后重新分析。")).toBe(true);
  expect(isRecoverableSceneAnalysisFailure("识图服务鉴权失败，请联系站点管理员检查供应商令牌及模型权限。尚未提交生图。")).toBe(false);
  expect(isRecoverableSceneAnalysisFailure("识图服务商可用额度不足。请联系站点管理员查看供应商账户余额和令牌额度，恢复后可重新生成。尚未提交生图。")).toBe(false);
  expect(isRecoverableSceneAnalysisFailure("The Prompt image has not passed the review")).toBe(false);
  expect(SCENE_ANALYSIS_FALLBACK_NOTICE).toBe("分析未完成，已沿用分镜原文继续出图。");
});
