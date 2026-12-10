import { ENV } from "../_core/env";

/** Probe only the two official file origins. Keep signed URLs on their designated mirror. */
export async function verify302File(
  address: URL,
  verify: (url: URL) => Promise<void>
) {
  if (
    address.protocol !== "https:" ||
    address.port ||
    address.username ||
    address.password ||
    !["file.302.ai", "file.302ai.cn"].includes(address.hostname)
  )
    throw new Error("invalid-copy");
  const preferred = new URL(address);
  if (new URL(ENV.api302BaseUrl).hostname === "api.302ai.cn")
    preferred.hostname = "file.302ai.cn";
  try {
    await verify(preferred);
    return preferred;
  } catch (error) {
    const transient =
      error instanceof TypeError ||
      (error instanceof Error &&
        (/^(?:http-(?:404|408|429|5\d\d)|verify-timeout)$/.test(
          error.message
        ) ||
          ["AbortError", "TimeoutError"].includes(error.name)));
    if (
      !transient ||
      preferred.hostname !== "file.302ai.cn" ||
      address.search ||
      address.hash
    )
      throw error;
    const original = new URL(address);
    original.hostname = "file.302.ai";
    await verify(original);
    return original;
  }
}
