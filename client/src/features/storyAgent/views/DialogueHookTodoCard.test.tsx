import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDialogueHookPipeline,
  updateHookStep,
  type DialogueHookPipelineState,
} from "../dialogueHookPipeline";
import { DialogueHookTodoCard } from "./DialogueHookTodoCard";

function makeErrorState(
  errorMsg: string,
  options?: { submissionUnknown?: boolean }
): DialogueHookPipelineState {
  let state = createDialogueHookPipeline("润色第 11 镜", "hook-test");
  state = updateHookStep(state, "draft", { status: "done" });
  state = updateHookStep(state, "apply_dialogue", { status: "done" });
  state = updateHookStep(state, "sync_subtitles", { status: "done" });
  state = updateHookStep(state, "narration", {
    status: "error",
    detail: errorMsg,
  });
  return {
    ...state,
    error: errorMsg,
    narrationSubmissionUnknown: options?.submissionUnknown,
    narrationQuote: {
      totalCny: 0.2,
      items: [
        {
          shotNo: 11,
          stableShotId: "book-shot-21-abc",
          title: "尾镜",
          chapterId: 21,
          moduleId: "abc",
          spokenText: "在人类历史上其实很难得。",
          startFrame: 30,
          endFrame: 450,
          estimatedCny: 0.2,
          quoteToken: "tok",
          subtitleCueId: "cue-1",
          mode: "book-shot",
        },
      ],
    },
  };
}

describe("DialogueHookTodoCard", () => {
  beforeEach(() => {
    vi.stubGlobal("React", React);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders retry and skip buttons in Step 4 error state without duplicating identical error text", () => {
    const errorMsg = "第 11 镜：302 语音生成失败（HTTP 400）";
    const html = renderToStaticMarkup(
      <DialogueHookTodoCard
        state={makeErrorState(errorMsg)}
        busy={false}
        onEditProposal={vi.fn()}
        onConfirmDialogue={vi.fn()}
        onConfirmNarration={vi.fn()}
        onSkipNarration={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain("重配旁白未完成（1 镜待处理）");
    expect(html).toContain("本次未扣费");
    expect(html).toContain("暂不重配");
    expect(html).toContain("重试重配旁白 (¥0.20)");
    expect(html.split(errorMsg).length - 1).toBe(1);
    expect(html).not.toContain('role="alert"');
  });

  it("hides retry while keeping skip when Step 4 submission status is unknown", () => {
    const errorMsg = "第 11 镜：请求超时，结果未确认";
    const html = renderToStaticMarkup(
      <DialogueHookTodoCard
        state={makeErrorState(errorMsg, { submissionUnknown: true })}
        busy={false}
        onEditProposal={vi.fn()}
        onConfirmDialogue={vi.fn()}
        onConfirmNarration={vi.fn()}
        onSkipNarration={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(html).toContain("不会自动重试以避免重复扣费");
    expect(html).toContain("暂不重配");
    expect(html).not.toContain("重试重配旁白");
  });
});
