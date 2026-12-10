import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { BookMediaChat } from "./BookMediaChat";
import type { BookImageWork } from "./bookImageEditWork";

const setup = vi.hoisted(() => ({
  work: null as BookImageWork | null,
  generate: vi.fn(),
  imageUrl: "/api/images/night-source.png",
}));

vi.mock("./bookImageEditWork", async original => ({
  ...await original<typeof import("./bookImageEditWork")>(),
  useBookImageWork: () => setup.work,
}));

vi.mock("@/lib/trpc", () => {
  const query = { useQuery: () => ({}) };
  const mutation = { useMutation: () => ({}) };
  return { trpc: {
    useUtils: () => ({}),
    bookMedia: {
      resolve: { useQuery: () => ({ data: { image: { id: 8, url: setup.imageUrl } } }) },
      imageEditHistory: query, latestVideo: query, video: mutation,
    },
    storyAgent: {
      imageTaskStatus: query,
      generateForMobile: { useMutation: () => ({ mutateAsync: setup.generate }) },
    },
    creationAgent: {
      segmentRegion: mutation, quoteInpaint: mutation, inpaint: mutation,
      importStoryMaterial: mutation, refreshShotVideoStatus: mutation, latestInpaintCandidate: query,
    },
  } };
});

function render(work: BookImageWork) {
  setup.work = work;
  vi.stubGlobal("React", React);
  try {
    return renderToStaticMarkup(<BookMediaChat
      session={{ key: "book", storyId: 1, chapterId: 2, moduleId: "image", accountId: 3, epoch: 1,
        imageUrl: setup.imageUrl, prepare: async () => {}, replace: async () => true }}
      handle={{ current: null }}
    />);
  } finally {
    vi.unstubAllGlobals();
  }
}

it("shows the original request and a continue action when a submission has no receipt", () => {
  const html = render({ phase: "unknown", request: "这个改成晚上，保留门口的人。", message: "连接中断" });
  expect(html).toContain("这个改成晚上，保留门口的人。");
  expect(html).toContain("继续提交修改");
  expect(html).not.toContain("确认生成 ·");
  expect(setup.generate).not.toHaveBeenCalled();
});

it("offers receipt recovery for a known task and separate confirmation for a new quote", () => {
  const request = "这个改成晚上，保留门口的人。";
  const pending = render({ phase: "unknown", request, taskId: "original-task" });
  expect(pending).toContain("查询原任务");
  expect(pending).not.toContain("继续提交修改");
  const retried = render({ phase: "quote", request, retryMayDuplicate: true });
  expect(retried).toContain(request);
  expect(retried).toContain("再次确认会发起新任务");
  expect(retried).toContain("确认生成");
  expect(setup.generate).not.toHaveBeenCalled();
});
