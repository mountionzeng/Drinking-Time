import { ENV } from "../_core/env";
import type { ImageGenResult } from "./imageGen";
import { prepareMjDiffusionPrompt, type LegnextOptions } from "./legnextImage";
import { LEGNEXT_MAX_PROMPT_CHARS } from "./render/adapters/legnextDiffusion";
import { submitRender } from "./render/submitRender";
import { bookMjLatency, type BookMjGateway } from "./bookMjLatency";
import {
  useSeparateFilmStyle,
  type BookRenderReference,
} from "../../shared/bookRenderReference";

export function bookMjOptions(
  style: {
    styleImageId?: number | null;
    styleRef?: string;
    related: { kind: string; url: string }[];
  } | null,
  reference: BookRenderReference | undefined,
  referenceUrl: string | undefined,
  aspectRatio: string,
  inlinePoll: boolean
): LegnextOptions {
  const styleRef = useSeparateFilmStyle(reference, style?.styleImageId)
    ? style?.styleRef
    : referenceUrl;
  const related = style?.related ?? [];
  const styles = related
    .filter(ref => ref.kind === "style")
    .map(ref => ref.url);
  const [image, ...context] = [
    ...new Set([
      ...(referenceUrl && reference?.use !== "style" ? [referenceUrl] : []),
      ...related.filter(ref => ref.kind === "content").map(ref => ref.url),
    ]),
  ];
  return {
    aspectRatio,
    inlinePoll,
    ...(styles.length ? { additionalStyleRefs: styles } : {}),
    ...(image ? { referenceImageUrl: image } : {}),
    ...(context.length ? { referenceContextImageUrls: context } : {}),
    ...(styleRef ? { styleRef } : {}),
    ...(reference?.use === "continuity" ? { imageWeight: 2 } : {}),
  };
}

export async function submitBookMj(
  prompt: string,
  options: LegnextOptions,
  onAccepted: (id: string) => Promise<void>,
  allowBoth: boolean,
  onlyGateway?: BookMjGateway
): Promise<ImageGenResult> {
  const has302 = allowBoth && Boolean(ENV.api302Key?.trim());
  const hasLegnext = Boolean(process.env.LEGNEXT_API_KEY?.trim());
  const first =
    onlyGateway ??
    (!has302 ? "legnext" : hasLegnext ? bookMjLatency.preferred() : "302");
  if (first === "302" && !has302)
    return { status: "error" as const, message: "302.AI 通道暂不可用。" };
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
    } catch {
      return {
        status: "error",
        message: "参考图暂时无法读取，请稍后重试。本次未提交。",
      };
    }
    if (prepared.length > LEGNEXT_MAX_PROMPT_CHARS)
      return { status: "error", message: "图片描述过长，请缩短后再试。" };
    return submitRender("image.mj-302", {
      prompt: prepared,
      route: { adapter: "mj", channel: "mj", mode: "generate" },
      options: {
        provider: "midjourney",
        bookMjDelivery: options.inlinePoll === false ? "receipt" : "inline",
        onMidjourneyTaskAccepted: accept,
        mjOverloadRetryDelaysMs: [],
      },
    });
  };
  const attempt = async (gateway: BookMjGateway) => {
    const result = await submit(gateway);
    if (receipt) bookMjLatency.observed(receipt, result);
    if (
      !receipt &&
      !result.providerTaskId &&
      !result.providerResultUrl &&
      !result.submissionUncertain &&
      result.status === "error" &&
      (result.errorCode === "overloaded" || result.errorCode === "cooling_down" || result.submissionNotStarted === true)
    ) {
      bookMjLatency.congested(gateway);
      return { result, refusedForCapacity: true };
    }
    return { result, refusedForCapacity: false };
  };
  const initial = await attempt(first);
  if (!initial.refusedForCapacity || onlyGateway || !has302 || !hasLegnext)
    return initial.result;
  return (await attempt(first === "legnext" ? "302" : "legnext")).result;
}
