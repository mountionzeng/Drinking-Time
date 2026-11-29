import { IMAGE_ORDER_UNAVAILABLE, requiresRecoverableImageOrder } from "../../../shared/imageOrderAdmission";
import { getRenderProfile, type RenderProfileId } from "../../../shared/renderProfiles";

/** The two approved MJ profiles may resume by provider receipt.
 * Other external image profiles still require recovery by our persisted order ID.
 */
export function imageOrderUnavailable(...profiles: RenderProfileId[]): string | null {
  return profiles.some(id => {
    const profile = getRenderProfile(id);
    return profile?.enabled && !requiresRecoverableImageOrder(profile);
  }) ? null : IMAGE_ORDER_UNAVAILABLE;
}

export function requireImageOrderChannel(...profiles: RenderProfileId[]) {
  const reason = imageOrderUnavailable(...profiles);
  if (reason) throw new Error(reason);
}

export function bookImageOrderAvailability() {
  return {
    midjourney: imageOrderUnavailable("image.legnext-v7-fast", "image.mj-302"),
    "gpt-image": imageOrderUnavailable("image.gpt-image.generate"),
  };
}
