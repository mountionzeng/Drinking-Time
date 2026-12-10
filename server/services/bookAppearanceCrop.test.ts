import { expect, it, vi } from "vitest";
import sharp from "sharp";
import { bookAppearanceCrop, handoffAppearanceRole } from "./bookAppearanceCrop";
import { locateLocalObjects } from "./localFrameRegions";

vi.mock("./localFrameRegions", () => ({ locateLocalObjects: vi.fn() }));

it("crops material pixels inside the wall region and outside the person", async () => {
  const bytes = await sharp({create:{width:200,height:140,channels:3,background:"blue"}})
    .composite([{input:await sharp({create:{width:100,height:140,channels:3,background:"red"}}).png().toBuffer(),left:100,top:0}]).png().toBuffer();
  vi.mocked(locateLocalObjects).mockResolvedValue([[[0,0,0.6,1]],[[0.5,0,1,1]]]);
  const result = await bookAppearanceCrop(bytes,"masonry","owned-story");
  expect(result).toBeDefined();
  const {channels} = await sharp(result!).stats();
  expect(channels[0].max).toBe(0);
  expect(channels[2].min).toBe(255);
  // With nearly all of the backdrop occupied, a narrower strip can still show
  // the material without inheriting actors from the reference composition.
  vi.mocked(locateLocalObjects).mockResolvedValue([[[0,0,1,1]],[[0.18,0,1,1]]]);
  const strip = await bookAppearanceCrop(bytes,"masonry","owned-story");
  expect(strip).toBeDefined();
  expect((await sharp(strip!).stats()).channels[0].max).toBe(0);
  vi.mocked(locateLocalObjects).mockResolvedValue([[[0,0,1,1]],[[0,0,1,1]]]);
  expect(await bookAppearanceCrop(bytes,"masonry","owned-story")).toBeUndefined();
});

it("preserves a manually selected reference and a scene with no material-only instruction", () => {
  expect(handoffAppearanceRole({use:"参考画面中的场景与构图"})).toBeUndefined();
  expect(handoffAppearanceRole({autoUse:"scene",use:"同一场景的空间"})).toBeUndefined();
  expect(handoffAppearanceRole({autoUse:"outfit",use:"制服"})).toBe("clothing");
});

it("uses one unambiguous prop box with padding and declines missing, tiny or multiple detections", async () => {
  const image = await sharp({ create: { width: 200, height: 100, channels: 3, background: "tan" } }).png().toBuffer();
  const role = { prop: "wooden crate" };
  vi.mocked(locateLocalObjects).mockResolvedValue([[[0.25, 0.2, 0.5, 0.8]]]);
  const crop = await bookAppearanceCrop(image, role, "owned-story");
  expect(await sharp(crop).metadata()).toMatchObject({ width: 66, height: 76 });
  for (const boxes of [[], [[0.1, 0, 0.12, 0.03]], [[0, 0, 0.5, 1], [0.5, 0, 1, 1]]] as [number, number, number, number][][]) {
    vi.mocked(locateLocalObjects).mockResolvedValue([boxes]);
    expect(await bookAppearanceCrop(image, role, "owned-story")).toBeUndefined();
  }
});
