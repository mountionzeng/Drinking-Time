import { expect, it } from "vitest";
import { createStory } from "../repositories/stories";
import { createVideoTake } from "../repositories/videos";
import { getStoryVideoAssets } from "./videoAssets";

it("keeps the original warehouse Take ID when projecting a reused book video", async () => {
  const userId = 481703;
  const story = await createStory({ userId, title: "视频采用", body: {} });
  const take = await createVideoTake({
    storyId: story.id,
    userId,
    stableShotId: "timeline-copy",
    status: "available",
    model: "local",
    prompt: "用既有候选",
    videoUrl: "/api/videos/already-saved.mp4",
    parameterSnapshot: {
      kind: "warehouse-image-sequence",
      reusedFromTakeId: 1703,
      reusedFromStoryId: 42,
      segmentSeconds: 4,
      bookCut: { chapterId: 21, moduleId: "shot-03", onlySegment:2, revision: { request: "延续脚步声", privateReceipt: "internal" } },
    },
  });
  const assets = await getStoryVideoAssets(story.id, userId);
  const projected = assets.find(row => row.id === take.id)?.parameterSnapshot;
  expect(projected).toMatchObject({
    reusedFromTakeId: 1703,
    bookCut: { chapterId: 21, moduleId: "shot-03", feedback: "延续脚步声",offsetSec:4 },
  });
  expect(projected).not.toHaveProperty("reusedFromStoryId");
  expect(projected?.bookCut).not.toHaveProperty("revision");
});

it("strips base64 and oversized payloads inside submittedParameters while keeping scalar metadata", async () => {
  const userId = 481704;
  const story = await createStory({ userId, title: "净化快照", body: {} });
  const wrappedBase64 = `${"A".repeat(120)}\n${"B".repeat(120)}`;
  const take = await createVideoTake({
    storyId: story.id,
    userId,
    stableShotId: "shot-b64",
    status: "available",
    model: "kling-4.5-preview",
    prompt: "keep prompt",
    videoUrl: "/api/videos/take-b64.mp4",
    parameterSnapshot: {
      provider: "kling",
      model: "kling-4.5-preview",
      durationSec: 5,
      aspectRatio: "1:1",
      submittedParameters: {
        model: "kling-4.5-preview",
        prompt: "keep me",
        contents: [
          { type: "image", data: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==" },
          { type: "blob", raw: wrappedBase64 },
          { type: "huge", note: "x".repeat(5000) },
        ],
      },
    },
  });
  const assets = await getStoryVideoAssets(story.id, userId);
  const projected = assets.find(row => row.id === take.id)?.parameterSnapshot as {
    submittedParameters?: {
      model?: string;
      prompt?: string;
      contents?: Array<Record<string, unknown>>;
    };
  } | null;
  expect(projected?.submittedParameters?.model).toBe("kling-4.5-preview");
  expect(projected?.submittedParameters?.prompt).toBe("keep me");
  expect(projected?.submittedParameters?.contents).toEqual([
    { type: "image", data: "[source-image]" },
    { type: "blob", raw: "[omitted-large-payload]" },
    { type: "huge", note: "[omitted-large-payload]" },
  ]);
});
