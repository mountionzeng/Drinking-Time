import { beforeEach, expect, it, vi } from "vitest";
import { bookImageText } from "../../shared/bookImageBlock";
import { bookModuleRenderStyle, bookModuleVisualBasis } from "./bookModuleVisualBasis";
import { bookMjOptions } from "./bookMjRender";
import { withdrawBookProp } from "./bookShotPropFeedback";
import type { Task } from "./storyboardImageTask";

const io = vi.hoisted(() => ({
  story: vi.fn(), chapter: vi.fn(), chapters: vi.fn(), material: vi.fn(), prepare: vi.fn(), open: vi.fn(),
}));
vi.mock("../repositories/textSourceLineage", async original => ({
  ...await original<typeof import("../repositories/textSourceLineage")>(), ownedCreationStory: io.story,
}));
vi.mock("../repositories/chapters", () => ({ getChapter: io.chapter, listChapters: io.chapters }));
vi.mock("../repositories/storyMemoryDocument", () => ({ readStoryImageMemory: async () => ({ decisions: [], corrections: [] }) }));
vi.mock("../repositories/imageGenerationTasks", () => ({ getImageTaskStore: async () => ({ listBookChapter: async () => [], listBookResults: async () => [] }) }));
vi.mock("./storyMaterials", () => ({ getStoryMaterialState: io.material }));
vi.mock("./bookPictureVersions", async original => ({
  ...await original<typeof import("./bookPictureVersions")>(), bookPictureLookup: async () => ({ byId: new Map(), urls: new Map() }),
}));
vi.mock("./previewArtBasis", () => ({ previewArtBasis: () => ({ styleName: "墨线", direction: "墨线", coverImageId: null }) }));
vi.mock("./artPreview", () => ({ readPreviewResults: () => [] }));
vi.mock("./ownedImageBytes", () => ({ readOwnedImageBytes: async () => null }));
vi.mock("./editingTransitionWorkflow", () => ({ imageBytesForAsset: async () => ({ bytes: null }) }));
vi.mock("./previewCoverCopy", () => ({ preparePreviewCoverCopy: io.prepare, openPreviewCoverCopy: io.open,
  prepareBookSupportSketchUrl: async () => undefined }));

const scope = { storyId: 1, chapterId: 10, userId: 2 };
const url = (id: number) => "https://example.com/fixture/" + id + ".png";
const crop = "https://example.com/fixture/object-crop.png";
const at = (moduleId: string) => ({ ...scope, moduleId });

function edit(instruction: string, parentImageId = 41, imageId = 42): Task {
  const requestId = "correction-" + imageId;
  return { id: requestId, requestId, status: "succeeded", shotIdentity: "book-chat:" + requestId,
    meta: { detached: true, parentImageId, instruction, generationType: "inpaint", shotNo: null, prompt: instruction },
    result: { status: "ok", imageId, imageUrl: url(imageId), candidates: [{ imageId, imageUrl: url(imageId) }] } };
}

function page(prop: string, second: string, instruction: string) {
  const lines = ["归还", "画面｜第1张：树影落在窗台。", bookImageText(url(40)),
    "画面｜第2张：" + second, "画面｜第3张：馆员手里拿着" + prop + "。",
    "画面｜第4张：只见空墙。", "台词：馆员用吊带，从楼上送下来两捆画轴。"];
  const ids = ["shot", "one", "adopted", "two", "three", "four", "dialogue"];
  const chapter = { id: scope.chapterId, storyId: scope.storyId, position: 1, blocks: {
    body: lines.join("\n"), manuscriptKind: "storyboard", shotTextOrigin: {shotNo:7},
    writingStyle: ids.map((id, i) => ({ id, format: i ? "text" : "shot", parentId: i ? "shot" : null, collapsed: false })),
  } };
  const body = { storyboardImageTasks: [edit(instruction)], bookModuleImageTasks: [{
    chapterId: scope.chapterId, moduleId: "three", status: "succeeded", candidates: [{ imageId: 41, imageUrl: url(41) }],
  }] };
  io.chapter.mockResolvedValue(chapter);
  io.chapters.mockResolvedValue([chapter]);
  io.story.mockImplementation(async () => ({ story: { title: "美术馆" }, body: structuredClone(body) }));
  io.material.mockResolvedValue({ warehouseImages: [40, 41, 42, 43].map(id => ({
    ...scope, id, imageUrl: url(id), parentImageId: id > 41 ? id - 1 : null,
    status: id === 40 ? "selected" : "pending", availability: "available",
  })) });
  return { chapter, body };
}

beforeEach(() => {
  vi.resetAllMocks();
  io.prepare.mockResolvedValue("crop-receipt");
  io.open.mockResolvedValue({ url: crop });
});

it.each([
  ["画轴", "馆员双手托住送下来的画轴。"],
  ["茶杯", "桌上放着茶杯。"],
])("carries only the requested %s to its earlier slot and keeps the adopted style", async (prop, second) => {
  const rule = "本镜出现" + prop + "的其他图也沿用";
  const { body, chapter } = page(prop, second, rule);
  const original = structuredClone(chapter);
  const basis = await bookModuleVisualBasis(at("two"));
  expect(basis?.shotPropImageId).toBe(42);
  expect(basis?.adoptedStyleImageId).toBe(40);
  const empty = await bookModuleVisualBasis(at("four"));
  expect(empty?.shotPropImageId).toBeUndefined();
  expect((await bookModuleVisualBasis(at("one")))?.shotPropImageId).toBeUndefined();
  await expect(bookModuleVisualBasis({ ...at("two"), storyId: 3 })).rejects.toThrow("书稿模块");
  expect(io.prepare).not.toHaveBeenCalled();
  const options = { requestId: "quote", naturalFrame: true, basisHash: basis!.fingerprint,
    relatedImageIds: [42], continuityImageIds: [40] };
  const style = await bookModuleRenderStyle(at("two"), options);
  expect(style?.shotPicture).toBe(second);
  expect(style?.matchUses?.join("")).toContain(rule);
  expect(bookMjOptions(style, "1:1", false)).toMatchObject({ referenceImageUrl: crop, additionalStyleRefs: [url(40)] });
  const gpt = await bookModuleRenderStyle(at("two"), { ...options, gpt: true });
  expect(gpt?.related.map(ref => ref.url)).toEqual([crop, url(40)]);
  expect(chapter).toEqual(original);

  withdrawBookProp(body.storyboardImageTasks, 42, "本镜其他图里的" + prop + "不用再沿用。", scope.userId);
  const reopened = await bookModuleVisualBasis(at("two"));
  expect(reopened?.shotPropImageId).toBeUndefined();
  expect(reopened?.adoptedStyleImageId).toBe(40);
  expect((await bookModuleVisualBasis(at("four")))?.fingerprint).toBe(empty!.fingerprint);
  await expect(bookModuleRenderStyle(at("two"), options)).rejects.toThrow("重新打开");
  expect(body.storyboardImageTasks).toHaveLength(1);
  expect(chapter).toEqual(original);
});

it("uses the editing slot to distinguish two manuscripts with the same shot and source image", async () => {
  const { chapter, body } = page("茶杯", "桌上放着茶杯。", "本镜出现茶杯的其他图也沿用。");
  const other = { ...chapter, id: 11, blocks: { ...chapter.blocks, standaloneStoryboard: true } };
  io.chapter.mockImplementation(async (id: number) => id === other.id ? other : chapter);
  io.chapters.mockResolvedValue([chapter, other]);
  body.bookModuleImageTasks.push({ ...body.bookModuleImageTasks[0], chapterId: other.id });
  const secondDraft = { ...at("two"), chapterId: other.id };
  expect((await bookModuleVisualBasis(secondDraft))?.shotPropImageId).toBeUndefined();
  expect((await bookModuleVisualBasis(at("two")))?.shotPropImageId).toBeUndefined();
  body.storyboardImageTasks[0].meta!.bookChatPicture = { chapterId: chapter.id, moduleId: "three" };
  expect((await bookModuleVisualBasis(at("two")))?.shotPropImageId).toBe(42);
  io.chapter.mockResolvedValueOnce({...chapter, blocks:{...chapter.blocks, manuscriptArchived:true}});
  expect((await bookModuleVisualBasis(at("two")))?.shotPropImageId).toBeUndefined();
  expect((await bookModuleVisualBasis(secondDraft))?.shotPropImageId).toBeUndefined();
  body.storyboardImageTasks[0].meta!.bookChatPicture.moduleId = "removed";
  expect((await bookModuleVisualBasis(at("two")))?.shotPropImageId).toBeUndefined();
});

it("keeps another story's identically numbered shot independent", async () => {
  const { chapter, body } = page("茶杯", "桌上放着茶杯。", "本镜出现茶杯的其他图也沿用。");
  const other = { ...chapter, storyId: 3, id: 30 };
  io.chapter.mockImplementation(async (id: number) => id === other.id ? other : chapter);
  io.chapters.mockImplementation(async (id: number) => [id === other.storyId ? other : chapter]);
  io.story.mockImplementation(async ({storyId}) => ({ story: {title:"馆藏"}, body: storyId === other.storyId ? {} : body }));
  expect((await bookModuleVisualBasis(at("two")))?.shotPropImageId).toBe(42);
  const foreign = await bookModuleVisualBasis({ ...at("two"), storyId: other.storyId, chapterId: other.id });
  expect(foreign?.shotNo).toBe(7);
  expect(foreign?.shotPropImageId).toBeUndefined();
});

it("keeps the actor and table out of the prop reference even when both are visible", async () => {
  for (const [frame, rule] of [["馆员捧着茶杯。","本镜出现馆员的其他图也沿用。"],["桌上放着茶杯。","本镜其他图片都沿用桌上的配色。"]]) {
    page("茶杯", frame, rule);
    expect((await bookModuleVisualBasis(at("two")))?.shotPropImageId).toBeUndefined();
  }
});

it("never submits the whole edited picture as a substitute for a missing prop crop", async () => {
  page("画轴", "馆员双手托住送下来的画轴。", "本镜后续画面里的画轴沿用同一捆画轴。");
  const basis = await bookModuleVisualBasis(at("two"));
  expect(basis?.shotPropImageId).toBe(42);
  io.prepare.mockResolvedValue(undefined);
  const style = await bookModuleRenderStyle(at("two"), { requestId: "no-crop", naturalFrame: true,
    basisHash: basis!.fingerprint, relatedImageIds: [42] });
  expect(bookMjOptions(style, "1:1", false).referenceImageUrl).toBeUndefined();
  expect(style?.matchUses?.join("")).toContain("同一捆画轴");
  const gpt = await bookModuleRenderStyle(at("two"), {requestId:"no-crop-gpt", gpt:true,
    basisHash:basis!.fingerprint, relatedImageIds:[42], continuityImageIds:[40]});
  expect(gpt?.related.map(ref=>ref.url)).toEqual([url(40)]);
});
