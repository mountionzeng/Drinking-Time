import { describe, expect, it, vi } from "vitest";
import {
  executeNarrationCandidateGeneration,
  parseNarrationCandidateResult,
} from "./narrationCandidateClient";

describe("narrationCandidateClient", () => {
  it("extracts assetId for immediate candidate-ready responses", async () => {
    const fetchTask = vi.fn();
    const outcome = await executeNarrationCandidateGeneration({
      generateInput: { storyId: 1 },
      generateCandidate: async () => ({
        status: "candidate-ready",
        candidate: { assetId: 76 },
      }),
      fetchTask,
      label: "第 11 镜",
    });
    expect(outcome).toMatchObject({ ok: true, assetId: 76 });
    expect(fetchTask).not.toHaveBeenCalled();
  });

  it("polls pending media tasks and preserves backend error messages", async () => {
    const onPending = vi.fn();
    const fetchTask = vi
      .fn()
      .mockResolvedValueOnce({
        state: "pending",
        mediaTaskId: "task-1",
        message: "生成中",
      })
      .mockResolvedValueOnce({
        state: "done",
        mediaTaskId: "task-1",
        result: { status: "error", message: "HTTP 404 upstream down" },
      });

    const outcome = await executeNarrationCandidateGeneration({
      generateInput: { storyId: 1 },
      generateCandidate: async () => ({
        status: "pending",
        mediaTaskId: "task-1",
      }),
      fetchTask,
      label: "第 11 镜",
      onPending,
      pollOptions: { intervalMs: 1, sleep: async () => {} },
    });

    expect(onPending).toHaveBeenCalledWith("生成中");
    expect(outcome).toMatchObject({
      ok: false,
      submissionUnknown: false,
      message: "第 11 镜：HTTP 404 upstream down",
    });
  });

  it("flags submission-unknown without retrying", () => {
    expect(
      parseNarrationCandidateResult(
        { status: "submission-unknown", message: "结果未确认" },
        "第 3 镜"
      )
    ).toMatchObject({
      ok: false,
      submissionUnknown: true,
      message: "第 3 镜：结果未确认",
    });
  });
});
