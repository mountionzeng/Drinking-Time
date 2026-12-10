import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  chatPrintCleanupRequest,
  printCleanupIntent,
} from "../../shared/printCleanup";
import { cleanPrintPixels } from "./printCleanup";
import { cleanChatPrint } from "./cleanChatPrint";
import { createStory, getStoryById } from "../repositories/stories";
import {
  createGeneratedImage,
  getStoryGeneratedImages,
} from "../repositories/images";
import { resetMemoryStateForTesting } from "../repositories/runtime";

vi.mock("./imageGen", () => ({
  storeImageBytes: vi.fn(async () => ({
    status: "ok",
    imageUrl: "/api/images/clean.png",
    imageKey: "generated/test.png",
  })),
}));

// A three-line inscription in a quiet corner and a dark subject in the centre.
async function printImage(border: boolean, letters: boolean, alpha = 255) {
  const width = 400,
    height = 320,
    data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const margin =
        border && (x < 12 || x >= width - 12 || y < 10 || y >= height - 10);
      const dark =
        (x >= 165 && x < 235 && y >= 110 && y < 250) ||
        (letters &&
          x >= 357 &&
          x < 364 &&
          y >= 34 &&
          y < 63 &&
          (y - 34) % 10 < 4);
      data.set(
        [
          ...(margin ? [220, 200, 170] : dark ? [30, 20, 12] : [175, 68, 38]),
          alpha,
        ],
        4 * (y * width + x)
      );
    }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}
const request = "不要有文字，也不要有边框";
describe("chat print cleanup", () => {
  it.each([request, "把文字和边框都去掉", "去掉纸边和题字"])(
    "recognizes both local edits in %s",
    words => {
      expect(printCleanupIntent(words)).toEqual({ text: true, border: true });
    }
  );
  it.each([
    "不要去掉文字",
    "边框和文字",
    "能去掉边框吗？",
    "去掉文字，换个人物",
    "把文字放在边框上",
  ])("does not take over %s", words => {
    expect(printCleanupIntent(words)).toBeUndefined();
  });
  it("uses the inline target in preference to the tray and leaves ambiguous targets and selected regions alone", () => {
    const ref = "[[ref:image%3A123]]";
    expect(chatPrintCleanupRequest(ref + " 去掉纸边", [987])?.imageId).toBe(
      123
    );
    expect(chatPrintCleanupRequest("去掉纸边", [987])?.imageId).toBe(987);
    for (const draft of [
      ref + "[[ref:image%3A987]]去掉文字",
      ref + "〔选区 x 0%–10%, y 0%–10%〕去掉文字",
      "[[ref:video%3A123]]去掉文字",
    ])
      expect(chatPrintCleanupRequest(draft, [])).toBeUndefined();
  });
  it("removes only the frame and isolated lettering, keeps the dimensions and subject", async () => {
    const image = await printImage(true, true);
    const result = await cleanPrintPixels(image, { text: true, border: true });
    expect(result).toMatchObject({ border: true, inscriptions: 1 });
    const { data, info } = await sharp(result.png)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([400, 320]);
    const rgb = (x: number, y: number) => [
      ...data.subarray(3 * (y * 400 + x), 3 * (y * 400 + x) + 3),
    ];
    expect(rgb(0, 0)).toEqual([175, 68, 38]);
    expect(rgb(200, 150)).toEqual([30, 20, 12]);
    for (let y = 15; y < 72; y++)
      for (let x = 350; x < 399; x++)
        if (rgb(x, y)[0] < 160) throw Error("Corner ink survived");
    expect(
      (await cleanPrintPixels(image, { text: false, border: true }))
        .inscriptions
    ).toBe(0);
    await expect(
      cleanPrintPixels(await printImage(false, false), {
        text: true,
        border: false,
      })
    ).rejects.toThrow("圈出");
    await expect(
      cleanPrintPixels(await printImage(false, true), {
        text: false,
        border: true,
      })
    ).rejects.toThrow("纸边");
    await expect(
      cleanPrintPixels(await printImage(true, true, 90), {
        text: true,
        border: true,
      })
    ).rejects.toThrow("圈选");
  });
});

describe("persisting local candidates", () => {
  beforeEach(() => resetMemoryStateForTesting());
  it("creates one child and one detached receipt for simultaneous submissions; keeps the original", async () => {
    const userId = 77;
    const story = await createStory({
      userId,
      title: "test",
      body: { shots: [] },
    });
    const bytes = await printImage(true, true);
    const original = await createGeneratedImage({
      storyId: story.id,
      userId,
      imageUrl: "data:image/png;base64," + bytes.toString("base64"),
      isCurrent: true,
    });
    const input = {
      storyId: story.id,
      userId,
      imageId: original.id,
      instruction: request,
    };
    const [first, second] = await Promise.all([
      cleanChatPrint(input),
      cleanChatPrint(input),
    ]);
    expect(second).toEqual(first);
    expect(first).toMatchObject({
      border: true,
      inscriptions: 1,
      computeUnits: 0,
    });
    await expect(
      cleanChatPrint({ ...input, userId: userId + 1 })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const other = await createStory({ userId, title: "other", body: {} });
    await expect(
      cleanChatPrint({ ...input, storyId: other.id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const rows = await getStoryGeneratedImages(story.id, userId);
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r.id === first.imageId)).toMatchObject({
      isCurrent: false,
      parentImageId: original.id,
      generationType: "inpaint",
    });
    expect(rows.find(r => r.id === original.id)?.isCurrent).toBe(true);
    expect((await getStoryById(story.id, userId))?.body).toMatchObject({
      storyboardImageTasks: [
        {
          status: "succeeded",
          meta: { detached: true, parentImageId: original.id },
          result: { imageId: first.imageId },
        },
      ],
    });
  });
});
