import {
  awaitMediaTask,
  type MediaTaskStatusView,
} from "@/lib/mediaTaskPolling";

export type NarrationCandidateResult =
  | { ok: true; assetId: number; rawResult: unknown }
  | {
      ok: false;
      submissionUnknown: boolean;
      message: string;
      rawResult: unknown;
    };

/**
 * Extract the canonical outcome from a settled `generateNarrationCandidate` response,
 * preserving upstream error details and `submission-unknown` safety flags.
 */
export function parseNarrationCandidateResult(
  result: unknown,
  label = "旁白"
): NarrationCandidateResult {
  const r =
    result && typeof result === "object"
      ? (result as {
          status?: unknown;
          message?: unknown;
          candidate?: { assetId?: unknown };
        })
      : null;
  const msg = typeof r?.message === "string" ? r.message.trim() : "";
  if (r?.status === "candidate-ready") {
    const assetId = r.candidate?.assetId;
    if (
      typeof assetId === "number" &&
      Number.isFinite(assetId) &&
      assetId > 0
    ) {
      return { ok: true, assetId, rawResult: result };
    }
    return {
      ok: false,
      submissionUnknown: false,
      message: `${label}未返回音频素材编号`,
      rawResult: result,
    };
  }
  if (r?.status === "submission-unknown" || r?.status === "pending") {
    return {
      ok: false,
      submissionUnknown: true,
      message: `${label}：${msg || "旁白请求结果未确认，请勿重复提交"}`,
      rawResult: result,
    };
  }
  if (r?.status === "error") {
    return {
      ok: false,
      submissionUnknown: false,
      message: `${label}：${msg || "旁白生成失败"}`,
      rawResult: result,
    };
  }
  return {
    ok: false,
    submissionUnknown: false,
    message: `${label}未返回音频素材编号`,
    rawResult: result,
  };
}

/**
 * Unified client entrypoint for generating a narration candidate and awaiting its
 * async media task if `MEDIA_TASK_ASYNC_SUBMIT` returns `{ status: "pending" }`.
 */
export async function executeNarrationCandidateGeneration<TInput, TResult>(input: {
  generateInput: TInput;
  generateCandidate: (args: TInput) => Promise<TResult>;
  fetchTask: (mediaTaskId: string) => Promise<MediaTaskStatusView>;
  label?: string;
  onPending?: (message: string) => void;
  pollOptions?: {
    intervalMs?: number;
    limitMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  };
}): Promise<NarrationCandidateResult> {
  const initial = await input.generateCandidate(input.generateInput);
  const settled = await awaitMediaTask(initial, input.fetchTask, {
    ...input.pollOptions,
    onPending: input.onPending,
  });
  return parseNarrationCandidateResult(settled, input.label);
}
