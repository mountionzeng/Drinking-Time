import { ENV } from "../_core/env";
import { estimateShotVideoCost } from "../../shared/shotDirector";
import { guardComputeFetch, ComputeAccessError } from "./computeRequestAccess";
import { refreshViduTransition, viduSubmissionStateForHttpStatus, type ViduTransitionRefreshResult } from "./videoTransition302";
import type { ShotVideoSubmitResult, ShotVideoTaskRefreshResult } from "./videoGen";

import { buildViduSingleRequest } from "./render/adapters/viduSingle";
export { VIDU_SINGLE_MODEL, VIDU_SINGLE_PATH, VIDU_SINGLE_POLL_PATH, DEFAULT_302_BASE_URL } from "./render/adapters/viduSingle";

export async function submitViduSingleVideo(input: { prompt: string; sourceImage: string; durationSec: number },
  options: { fetcher?: typeof fetch } = {}): Promise<ShotVideoSubmitResult> {
  try {
    estimateShotVideoCost({ durationSec: input.durationSec, motion: "low", priceProfile: "vidu-economy" });
    if (!ENV.api302Key) throw new Error("视频服务尚未配置");
    if (!input.sourceImage.trim()) throw new Error("请先选择当前镜头图片");
    if (!input.prompt.trim() || input.prompt.length > 2000) throw new Error("经济视频要求须为1至2000个字符，请精简后提交");
  } catch (error) {
    return { status: "error", submissionState: "not_submitted", message: error instanceof Error ? error.message : "视频参数无效" };
  }
  const { url, body } = buildViduSingleRequest({ baseUrl: ENV.api302BaseUrl, prompt: input.prompt, sourceImage: input.sourceImage, durationSec: input.durationSec });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await guardComputeFetch(options.fetcher ?? globalThis.fetch)(url, {
      method: "POST", headers: { Authorization: `Bearer ${ENV.api302Key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: controller.signal,
    });
    const rawText = await response.text();
    let json: { task_id?: string; err_code?: string; message?: string } = {};
    try {
      json = rawText ? JSON.parse(rawText) as { task_id?: string; err_code?: string; message?: string } : {};
    } catch {
      json = {};
    }
    if (!response.ok) {
      if (response.status === 404) {
        return {
          status: "error",
          submissionState: "not_submitted",
          message: "302.ai 的 /vidu/ent/v2/img2video 通道返回 404（服务端通道已下线，本次未提交、未扣费）。",
        };
      }
      return {
        status: "error",
        message: json.message || rawText.trim().slice(0, 120) || `经济视频提交失败 HTTP ${response.status}`,
        submissionState: viduSubmissionStateForHttpStatus(response.status),
      };
    }
    if (typeof json.task_id !== "string" || !json.task_id.trim()) return { status: "error", submissionState: "unknown",
      message: "经济视频未返回任务编号，已停止自动重试，请核对任务" };
    return { status: "ok", taskId: json.task_id, prompt: input.prompt, submitUrl: url, submittedParameters: body };
  } catch (error) {
    return { status: "error", submissionState: error instanceof ComputeAccessError ? "not_submitted" : "unknown",
      message: error instanceof Error ? error.message : "经济视频提交结果未知" };
  } finally { clearTimeout(timer); }
}

/** Read the existing receipt only. A temporary query failure must not trigger a new purchase. */
export async function refreshViduSingleVideo(
  taskId: string,
  options: { fetcher?: typeof fetch; baseUrl?: string; pollPath?: string } = {}
): Promise<ShotVideoTaskRefreshResult> {
  const result = await refreshViduTransition(taskId, {
    fetcher: options.fetcher,
    baseUrl: options.baseUrl,
    pollPath: options.pollPath,
  });
  return singleVideoRefreshResult(result);
}

export function singleVideoRefreshResult(result: ViduTransitionRefreshResult): ShotVideoTaskRefreshResult {
  const { taskId } = result;
  if (result.status === "available" || result.status === "processing") return result;
  if (result.status === "task_failed") {
    return { status: "failed", providerConfirmed: true, ...(result.cancelled ? { cancelled: true } : {}), taskId, message: result.message };
  }
  return {
    status: "timeout",
    queryFailed: true,
    taskId,
    message: result.message,
  };
}
