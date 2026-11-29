import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { listRenderProfiles } from "../../../shared/renderProfiles";
import { IMAGE_ORDER_UNAVAILABLE } from "../../../shared/imageOrderAdmission";
import {
  bookImageOrderAvailability,
  imageOrderUnavailable,
} from "./imageOrderAdmission";
import { quoteSecondMj } from "../bookMjOrderQuote";
import { createStory, getStoryById } from "../../repositories/stories";
import { insertChapter } from "../../repositories/chapters";
import { runModuleImageTask } from "../bookModuleImageRecovery";
import type { TrpcContext } from "../../_core/context";
import { appRouter } from "../../routers";

afterEach(() => vi.unstubAllGlobals());

it("qualifies the two standard MJ profiles for a second-order quote and requires a receipt", () => {
  const approved = ["image.legnext-v7-fast", "image.mj-302"];
  for (const profile of listRenderProfiles().filter(p => p.enabled)) {
    expect(imageOrderUnavailable(profile.id)).toBe(
      profile.media === "image" &&
        profile.provider !== "local" &&
        !approved.includes(profile.id)
        ? IMAGE_ORDER_UNAVAILABLE
        : null
    );
  }
  expect(bookImageOrderAvailability()).toEqual({
    midjourney: null,
    "gpt-image": IMAGE_ORDER_UNAVAILABLE,
  });
  const fetch = vi.fn(() => {
    throw Error("unexpected network");
  });
  vi.stubGlobal("fetch", fetch);
  expect(
    quoteSecondMj({
      id: "old",
      requestId: "old",
      provider: "midjourney",
      chapterId: 1,
      moduleId: "cup",
      sourceHash: "hash",
      candidates: [],
      status: "unknown",
      acceptedAt: 1,
      mjRecipe: { prompt: "cup", estimatedCny: 0.68 },
    })
  ).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it("returns the existing round for repeated book requests, scoped to its owner", async () => {
  const owner = 91375;
  const caller = (userId: number) =>
    appRouter.createCaller({
      user: { id: userId, role: "user" },
      req: { headers: {} },
      res: {},
    } as TrpcContext).storyAgent;
  const requestId = randomUUID();
  const story = await createStory({
    userId: owner,
    title: "Paper boat",
    body: {},
  });
  const chapter = await insertChapter({
    storyId: story.id,
    userId: owner,
    content: {
      title: "Paper",
      layout: null,
      blocks: {
        body: "paper boat",
        blockIds: ["paper"],
        writingStyle: [
          { id: "paper", format: "text", lineCount: 1, parentId: null, collapsed: false },
        ],
        containsAiText: false,
        settings: null,
        coverKey: null,
        bodyTextureKey: null,
        images: {},
        illustrations: [],
      },
    },
  });
  const moduleTarget = {
    chapterId: chapter.id,
    moduleId: "paper",
    expectedText: "paper boat",
    requestId,
  };
  const fetch = vi.fn(() => {
    throw Error("unexpected network");
  });
  vi.stubGlobal("fetch", fetch);
  await runModuleImageTask(
    {
      ...moduleTarget,
      storyId: story.id,
      userId: owner,
      provider: "midjourney",
    },
    async hooks => {
      await hooks.storeCandidates(
        [{ imageUrl: "/api/images/test-paper-boat.png" }],
        { prompt: "paper boat" }
      );
      return { status: "ok" };
    }
  );
  const saved = (await getStoryById(story.id, owner))?.body;
  const input = {
    storyId: story.id,
    moduleTarget,
    mode: "final" as const,
    imageProvider: "midjourney" as const,
    costConfirmation: { accepted: true as const, estimatedCny: 0.68 },
  };
  const results = await Promise.all([
    caller(owner).generateForMobile(input),
    caller(owner).generateForMobile(input),
  ]);
  expect(results[0]).toMatchObject({
    status: "ok",
    imageUrl: "/api/images/test-paper-boat.png",
  });
  expect(results[1]).toEqual(results[0]);
  await expect(caller(owner + 1).generateForMobile(input)).rejects.toThrow();
  expect((await getStoryById(story.id, owner))?.body).toEqual(saved);
  expect(fetch).not.toHaveBeenCalled();
});
