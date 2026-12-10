export function isConnectionError(
  error: { message?: string } | null | undefined
) {
  return /Failed to fetch|Load failed|NetworkError|network.*(?:failed|error)|ECONNREFUSED/i.test(
    error?.message ?? ""
  );
}
