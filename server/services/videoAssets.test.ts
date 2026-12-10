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
