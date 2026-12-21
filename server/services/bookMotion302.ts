import { ENV } from "../_core/env";
import { normalize302BaseUrl } from "./api302Base";
import { bookMotionCost, bookMotionModels, type BookMotionProfile } from "../../shared/bookMotionModels";
import { guardComputeFetch, ComputeAccessError } from "./computeRequestAccess";
import { providerErrorFromBody } from "./providerError";
import { refreshViduTransition, viduSubmissionStateForHttpStatus, type ViduTransitionRefreshResult } from "./videoTransition302";
import type { ShotVideoInput, ShotVideoSubmitResult } from "./videoGen";

export function bookMotionPayload(profile: BookMotionProfile, input: ShotVideoInput) {
  const duration = input.durationSec ?? 5;
  bookMotionCost(profile, duration);
  if (!input.sourceImage || !input.prompt.trim()) throw Error("请核对首图和视频要求。");
  if (profile === "video.seedance-pro-fast") return {
    model:bookMotionModels[profile].model, duration:Math.max(duration,2), resolution:"480p", ratio:"1:1",
    content:[{type:"text",text:input.prompt},{type:"image_url",image_url:{url:input.sourceImage}}],
  };
  const fps = duration <= 6 ? 20 : 12;
  return {image:input.sourceImage,prompt:input.prompt,resolution:"480p",
    frames_per_second:fps,num_frames:Math.max(81,duration*fps+1),interpolate_output:false};
}

function reason(json: unknown, fallback: string) {
  const error = providerErrorFromBody("302",json);
  return [error.code,error.message].filter(Boolean).join(" · ") || fallback;
}

function taskBody(json: Record<string, any>) {
  return json.data && typeof json.data === "object" && !Array.isArray(json.data) ? json.data : json;
}

function taskNumber(json: Record<string, any>) {
  const task = taskBody(json);
  const id = task.task_id ?? task.id ?? task.taskId ?? task.prediction?.id;
  return (typeof id === "string" || Number.isSafeInteger(id)) && /^[\w.-]{1,150}$/u.test(String(id)) ? String(id) : undefined;
}

export async function submitBookMotion302(profile: BookMotionProfile, input: ShotVideoInput, fetcher = fetch): Promise<ShotVideoSubmitResult> {
  if (!ENV.api302Key) return {status:"error",submissionState:"not_submitted",message:"302 视频服务尚未配置"};
  const config = bookMotionModels[profile];
  const url = new URL(config.endpoint, normalize302BaseUrl(ENV.api302BaseUrl)).href;
  const body = bookMotionPayload(profile,input);
  try {
    const response = await guardComputeFetch(fetcher)(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(240000),
      headers:{Authorization:"Bearer "+ENV.api302Key,"Content-Type":"application/json","Accept-Encoding":"identity"},body:JSON.stringify(body)});
    const json = await response.json();
    if (!response.ok) return {status:"error",submissionState:viduSubmissionStateForHttpStatus(response.status),message:reason(json,`HTTP ${response.status}`)};
    const taskId = taskNumber(json);
    if (!taskId) {
      const trace = response.headers.get("x-request-id") || response.headers.get("request-id");
      return {status:"error",submissionState:"unknown",message:`302 回执缺少任务号（${Object.keys(taskBody(json)).slice(0,16).join(", ")}）${trace ? "，请求号 "+trace : ""}。请核对原单。`};
    }
    const submittedParameters = profile === "video.wan-fast" ? {...body,image:"[inline-image]"}
      : {...body,content:[{type:"text",text:input.prompt},{type:"image_url",image_url:{url:"[inline-image]"}}]};
    return {status:"ok",taskId,prompt:input.prompt,submitUrl:url,submittedParameters};
  } catch (error) {
    return {status:"error",submissionState:error instanceof ComputeAccessError ? "not_submitted" : "unknown",
      message:error instanceof Error ? error.message : "302 提交结果待核对。"};
  }
}

export async function refreshBookSegment(taskId: string, target: {baseUrl:string;pollPath:string}, fetcher = fetch): Promise<ViduTransitionRefreshResult> {
  const wan = target.pollPath === bookMotionModels["video.wan-fast"].pollPath;
  if (!wan && target.pollPath !== bookMotionModels["video.seedance-pro-fast"].pollPath)
    return refreshViduTransition(taskId,target);
  const url = new URL(target.pollPath.replace("{taskId}",encodeURIComponent(taskId)),target.baseUrl);
  try {
    const response = await fetcher(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(90000),
      headers:{Authorization:"Bearer "+ENV.api302Key,"Accept-Encoding":"identity"}});
    const json = taskBody(await response.json());
    if (!response.ok) return {status:"retryable",taskId,message:reason(json,`查询回执 HTTP ${response.status}`)};
    const state = String(json.status ?? "").toLowerCase();
    if (["failed","failure","canceled","cancelled","expired"].includes(state))
      return {status:"task_failed",taskId,message:reason(json,"302 回执状态为 "+state),...(/cancel/.test(state) ? {cancelled:true} : {})};
    if (["success","succeeded","completed"].includes(state)) {
      const link = wan ? json.output : json.content?.video_url;
      const videoUrl = Array.isArray(link) ? link[0] : link;
      if (typeof videoUrl === "string" && /^https:\/\//i.test(videoUrl)) return {status:"available",taskId,videoUrl};
      return {status:"query_error",taskId,message:"302 已报完成，回执缺少视频链接。"};
    }
    if (["starting","pending","queued","running","processing","in_progress","created"].includes(state)) return {status:"processing",taskId};
    return {status:"retryable",taskId,message:reason(json,"暂未识别 302 的任务状态。")};
  } catch (error) {
    return {status:"retryable",taskId,message:error instanceof Error ? error.message : "暂时读不到原任务回执。"};
  }
}
