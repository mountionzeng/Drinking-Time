import { expect, it, vi } from "vitest";
import sharp from "sharp";
import { prepareBookGrades, applyBookGrades } from "./bookInheritedGrades";
import { gradeToBookPalettes, readBookPalette } from "./bookPaletteContinuity";

const { get, read, save } = vi.hoisted(() => ({
  get: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
}));
vi.mock("../repositories/images", () => ({ getGeneratedImageById: get, getStoryGeneratedImages: vi.fn() }));
vi.mock("./ownedImageBytes", () => ({ readOwnedImageBytes: read }));
vi.mock("./imageGen", () => ({ storeImageBytes: save }));
const owner = { userId: 1, storyId: 2 };
const step = { algorithm: "book-palette-continuity-v1" as const, refs: [9, 7] };
const png = (r: number, g: number, b: number) =>
  sharp({
    create: { width: 7, height: 3, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();

it("freezes the approved swatches, processes each original once and replays to the same storage key", async () => {
  const [a, b, raw] = await Promise.all([
    png(90, 70, 43),
    png(25, 20, 35),
    png(160, 88, 20),
  ]);
  const files = new Map([
    ["/9", a],
    ["/7", b],
    ["/raw", raw],
  ]);
  get.mockImplementation(async id => ({ ...owner, imageUrl: "/" + id }));
  read.mockImplementation(async url => ({ bytes: files.get(url) }));
  save.mockImplementation(async (_bytes, _type, { storageKey }) => ({
    imageUrl: "/" + storageKey,
    imageKey: storageKey,
  }));
  const recipe = await prepareBookGrades(owner, [step]);
  get.mockClear();
  const images = [{ imageUrl: "/raw" }];
  const result = await applyBookGrades(owner, "task", recipe, images);
  expect(await applyBookGrades(owner, "task", recipe, images)).toEqual(result);
  expect(get).not.toHaveBeenCalled();
  const expected = await gradeToBookPalettes(
    await Promise.all([a, b].map(readBookPalette)),
    raw
  );
  expect(await sharp(save.mock.calls[0][0]).raw().toBuffer()).toEqual(
    await sharp(expected).raw().toBuffer()
  );
  expect(images).toEqual([{ imageUrl: "/raw" }]);
});
it("rejects a palette reference from another owner before preparing an order", async () => {
  get.mockResolvedValue({ ...owner, userId: 3, imageUrl: "/other" });
  await expect(prepareBookGrades(owner, [step])).rejects.toThrow(
    "原单调色参考"
  );
});
