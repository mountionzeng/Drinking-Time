import { ENV } from "../_core/env";
import type { ImageGenResult } from "./imageGen";
import { prepareMjDiffusionPrompt, type LegnextOptions } from "./legnextImage";
import { LEGNEXT_MAX_PROMPT_CHARS } from "./render/adapters/legnextDiffusion";
import { submitRender } from "./render/submitRender";
import { bookMjLatency, type BookMjGateway } from "./bookMjLatency";
import { isReviewFailure } from "../../shared/imageFailureDescription";

type BookMjOptions = LegnextOptions & { reviewedSourceImage?: string };

export function bookMjOptions(
  style: {
    styleRef?: string;
    supportSketchUrl?: string;
    imageWeight?: number;
    frameParameters?: import("../../shared/bookFrameParameters").BookFrameParameters;
    characterRef?: string;
    sourceImage?: { input: string };
    related: { kind: string; url: string }[];
  } | null,
  aspectRatio: string,
  inlinePoll: boolean
): BookMjOptions {
  if (style?.sourceImage) return { aspectRatio, inlinePoll, reviewedSourceImage: style.sourceImage.input };
  const related = style?.related ?? [];
  const contents = related.filter(ref => ref.kind === "content");
  const materials = related.filter(ref => ref.kind === "material");
  const sceneInputs = contents.length ? contents : materials;
  const [sceneReference, ...context] = style?.supportSketchUrl
    ? [{ url:style.supportSketchUrl }, ...sceneInputs] : sceneInputs;
  const styles = (style?.related ?? [])
    .filter(ref => ref.kind === "style")
    .map(ref => ref.url);
  return {
    aspectRatio,
    inlinePoll,
    ...(sceneReference ? { referenceImageUrl: sceneReference.url } : {}),
    ...(!contents.length && materials.length ? { imageWeight: 0.25 } : {}),
    ...(sceneReference && style?.imageWeight!==undefined ? {imageWeight:style.imageWeight} : {}),
    ...(sceneReference && style?.frameParameters?.imageWeight !== undefined ? {imageWeight:style.frameParameters.imageWeight} : {}),
    ...(style?.characterRef && style.frameParameters?.characterWeight !== undefined ? {characterWeight:style.frameParameters.characterWeight} : {}),
    ...((styles.length || style?.styleRef) && style?.frameParameters?.styleWeight !== undefined ? {styleWeight:style.frameParameters.styleWeight} : {}),
    ...(context.length ? { referenceContextImageUrls: context.map(ref => ref.url) } : {}),
    ...(styles.length ? { additionalStyleRefs: styles } : {}),
    ...(style?.styleRef ? { styleRef: style.styleRef } : {}),
    ...(style?.characterRef ? { characterRef: style.characterRef } : {}),
  };
}

export async function submitBookMj(
  prompt: string,
  options: BookMjOptions,
  onAccepted: (id: string) => Promise<void>,
  routing: boolean | BookMjGateway,
  beforeAttempt?: (gateway: BookMjGateway) => Promise<void>
): Promise<ImageGenResult> {
  if (options.reviewedSourceImage && (options.referenceImageUrl || options.referenceContextImageUrls?.length ||
      options.characterRef || options.styleRef || options.additionalStyleRefs?.length))
    return { status: "error", message: "本镜原图审核仅针对单一画面依据，请移除其他参考图。本次未提交。" };
  const allowBoth = routing === true && !options.reviewedSourceImage;
  const has302 = Boolean(ENV.api302Key?.trim());
  const hasLegnext = Boolean(process.env.LEGNEXT_API_KEY?.trim());
  const first = options.reviewedSourceImage ? "302" : typeof routing === "string" ? routing
    : !allowBoth || !has302 ? "legnext" : hasLegnext ? bookMjLatency.preferred() : "302";
  if (first === "302" && !has302) return { status: "error", message: "302 生图通道未配置，本次未提交。" };
  let receipt: string | undefined;
  const submit = async (gateway: BookMjGateway): Promise<ImageGenResult> => {
    const accept = async (id: string) => {
      receipt = id;
      bookMjLatency.accepted(id, gateway);
      await onAccepted(id);
    };
    if (gateway === "legnext")
      return submitRender("image.legnext-v7-fast", {
        prompt,
        options,
        onAccepted: accept,
      });
    let prepared: string;
    try {
      prepared = await prepareMjDiffusionPrompt(prompt, options);
      if (options.reviewedSourceImage) prepared += " --iw 3 --raw --stylize 0 --chaos 0";
    } catch {
      return {
        status: "error",
        submissionNotStarted: true, errorCode: "reference_unavailable",
        message: "参考图暂时无法读取，请稍后重试。本次未提交。",
      };
    }
    if (prepared.length > LEGNEXT_MAX_PROMPT_CHARS)
      return { status: "error", message: "图片描述过长，请缩短后再试。" };
    return submitRender("image.mj-302", {
      prompt: prepared,
      ...(options.reviewedSourceImage ? { imageUrl: options.reviewedSourceImage } : {}),
      route: { adapter: "mj", channel: "mj", mode: "generate" },
      options: {
        provider: "midjourney",
        ...(options.reviewedSourceImage ? { requireInputImage: true } : {}),
        bookMjDelivery: options.inlinePoll === false ? "receipt" : "inline",
        onMidjourneyTaskAccepted: accept,
        mjOverloadRetryDelaysMs: [],
      },
    });
  };
  const attempt = async (gateway: BookMjGateway) => {
    await beforeAttempt?.(gateway);
    const result = await submit(gateway);
    if (receipt) bookMjLatency.observed(receipt, result);
    if (
      !receipt &&
      !result.providerTaskId &&
      !result.providerResultUrl &&
      !result.submissionUncertain &&
      result.status === "error" &&
      result.errorCode !== "reference_unavailable" &&
      !isReviewFailure([result.message, result.providerError?.message].join(" ")) &&
      (result.errorCode === "overloaded" || result.errorCode === "cooling_down" || result.submissionNotStarted === true ||
        gateway === "302" && result.providerError?.provider === "302-midjourney" && result.providerError.httpStatus === 404)
    ) {
      bookMjLatency.congested(gateway);
      return { result, canSwitch: true };
    }
    return { result, canSwitch: false };
  };
  const initial = await attempt(first);
  if (!allowBoth || !initial.canSwitch || !has302 || !hasLegnext)
    return initial.result;
  return (await attempt(first === "legnext" ? "302" : "legnext")).result;
}
