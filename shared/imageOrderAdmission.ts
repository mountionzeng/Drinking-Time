import type { RenderProfile } from "./renderProfiles";

export const IMAGE_ORDER_UNAVAILABLE = "暂时无法生成新图。当前通道无法凭拾光订单号找回任务。";
export const IMAGE_ORDER_RECEIPT_MISSING = "订单待核对。尚未收到供应商回执，拾光不会自动重买。请通过「反馈问题」提供镜号，以便核对原单。";
export const IMAGE_RECEIPT_LOOKUP_UNAVAILABLE = "暂时查不到供应商的任务状态。原回执已保留，可以恢复上次生成。";
export const IMAGE_RECEIPT_NOT_FOUND = "供应商查不到这笔原单，本地也没有可恢复的候选图。请通过「反馈问题」核对原单。";
export const IMAGE_RECEIPT_CANDIDATES_PENDING = "供应商已确认生成完成，候选图地址尚未返回。可以恢复上次生成。";
export const IMAGE_RECEIPT_DOWNLOAD_PENDING = "供应商已确认生成完成，候选图暂时无法下载。可以恢复上次生成。";

export function isImageReceiptRecoveryNotice(message?: string | null) {
  return message === IMAGE_RECEIPT_LOOKUP_UNAVAILABLE || message === IMAGE_RECEIPT_NOT_FOUND ||
    message === IMAGE_RECEIPT_CANDIDATES_PENDING ||
    message === IMAGE_RECEIPT_DOWNLOAD_PENDING;
}

export function requiresRecoverableImageOrder(profile: Pick<RenderProfile, "id" | "media" | "provider">) {
  return profile.media === "image" && profile.provider !== "local" &&
    profile.id !== "image.legnext-v7-fast" && profile.id !== "image.mj-302";
}
