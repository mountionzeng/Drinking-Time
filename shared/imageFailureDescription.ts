// A provider diagnostic may contain private URLs or account details. Return only known descriptions.
export type ImageFailureContext = { referenceImageIds?: number[] };

const descriptions: ReadonlyArray<[RegExp, string]> = [
  [/本次分析未完成|构图分析未完成|模型没有返回可用的?构图/u, "构图分析未完成。图还没提交。可沿用本镜画面描述继续报价。"],
  [/识图服务账号鉴权失败|识图请求被供应商拒绝/u, "识图服务鉴权或额度失败，需要管理员处理。改提示词无法解决。"],
  [/参考图片未能被供应商读取|参考图(?:片|的原图)?(?:暂时)?无法读取/u, "生成时未能读取参考图。请核对或更换参考图后再确认，不要重复购买同一笔订单。"],
  [/The Prompt image has not passed the review/i, "本轮参考图未通过图片服务审核。请去掉或更换可能有问题的参考图后再确认。"],
  [/参考图(?:片)?已(?:变化|更新)/u, "参考图发生了变化，需要重新核对。"],
  [/上次渲染时，图片服务商 302 的账户余额不足/u, "图片服务商余额不足，未能出图。请联系管理员处理，改提示词无法解决。"],
  [/MJ 拒绝了精修参数/u, "图片服务商拒绝了本次精修参数。请调整参数后再开新一轮，不要对同一笔订单重复下单。"],
  [/供应商确认本次图片生成失败/u, "图片服务商已确认生成失败。请查看本轮原因后再决定是否改图重试。"],
  [/HTTP 404/i, "没有找到这笔出图订单。请核对回执或任务是否还在，不要重复下单。"],
  [/HTTP 429/i, "图片服务暂时限流。请稍后再按原单查询，不要立即重新购买。"],
];

export const SCENE_ANALYSIS_FALLBACK_NOTICE = "分析未完成，已沿用分镜原文继续出图。";

export function isAnalysisFailure(error?: string | null) {
  return !!error && /本次分析未完成|构图分析未完成|模型没有返回可用的?构图/u.test(error);
}

/** Composition analysis failed, timed out, or returned nothing usable. Auth/quota failures are not included. */
export function isRecoverableSceneAnalysisFailure(error?: string | null) {
  return isAnalysisFailure(error);
}

export function isVisionAuthFailure(error?: string | null) {
  return !!error && /识图服务账号鉴权失败|识图请求被供应商拒绝/u.test(error);
}

export function isReviewFailure(error?: string | null) {
  return !!error && /The Prompt image has not passed the review/i.test(error);
}

/** For a failed book illustration, distinguish prompt preparation from a rejected image order. */
export function bookIllustrationFailure(error: string | undefined) {
  if (!error) return;
  if (isReviewFailure(error)) return { message: "参考图未通过图片服务审核。", unsubmitted: false };
  if (/LLM invoke failed:[^\n]*\b429\s*\(rate_limit\)/i.test(error))
    return { message: "出图前的文字服务限流，图片任务尚未提交。", unsubmitted: true };
  if (error.includes("参考图暂时无法上传到模型可读取的位置") && error.includes("本次没有提交图片任务"))
    return { message: "参考图上传失败，图片任务尚未提交。", unsubmitted: true };
  if (/^(?:参考图回读失败（HTTP \d{3}）|准备参考图超时|参考地址返回的内容不是可用图片)。本次没有提交图片任务。$/.test(error))
    return { message: error, unsubmitted: true };
  if (/^302 (?:上传缩图|校验缩图地址|回读缩图)失败。本次没有提交生成。$/.test(error))
    return { message: error, unsubmitted: true };
}

export function compositionFailureMessage(error?: string) {
  return bookIllustrationFailure(error)?.message ?? imageFailureDescription(error) ?? error;
}

/** Failures that happened before any paid image order was submitted. */
export function isUnsubmittedImageFailure(error?: string | null) {
  return isAnalysisFailure(error) || isVisionAuthFailure(error) ||
    (!!error && /图片尚未提交生成|图还没提交|未提交图片生成/u.test(error) && !isReviewFailure(error));
}

export function imageFailureDescription(error?: string | null, context?: ImageFailureContext) {
  if (!error) return undefined;
  const text = descriptions.find(([pattern]) => pattern.test(error))?.[1];
  if (!text) return undefined;
  if (isReviewFailure(error) && context?.referenceImageIds?.length) {
    const marks = context.referenceImageIds.map(id => "#" + id).join("、");
    return `本轮参考图未通过图片服务审核，可能与 ${marks} 有关。请去掉或更换后再确认。`;
  }
  return text;
}
