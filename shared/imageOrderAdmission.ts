import type { RenderProfile } from "./renderProfiles";

export const IMAGE_ORDER_UNAVAILABLE = "暂时无法生成新图。当前通道无法凭拾光订单号找回任务。";
export const IMAGE_ORDER_RECEIPT_MISSING = "订单待核对。尚未收到供应商回执，拾光不会自动重买。请通过「反馈问题」提供镜号，以便核对原单。";

export function requiresRecoverableImageOrder(profile: Pick<RenderProfile, "id" | "media" | "provider">) {
  return profile.media === "image" && profile.provider !== "local" &&
    profile.id !== "image.legnext-v7-fast" && profile.id !== "image.mj-302";
}
