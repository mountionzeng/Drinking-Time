/** Known 302 origin used when no explicit gateway host is stored on a task snapshot or env. */
export const DEFAULT_302_BASE_URL = "https://api.302.ai";

/** Trim trailing slashes and fall back to the canonical 302 origin when empty. */
export function normalize302BaseUrl(raw?: string | null): string {
  return (raw?.trim() || DEFAULT_302_BASE_URL).replace(/\/+$/, "");
}
