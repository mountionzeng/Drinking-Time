import { beforeEach, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";
import * as runtime from "../repositories/runtime";
import {
  createWechatBookImportService,
  importRequestId,
  wechatBookContent,
} from "./wechatBookImport";
import { listChapters } from "../repositories/chapters";
import { createStory } from "../repositories/stories";
import { chaptersRouter } from "../routers/chapters";
import { wechatBookImportRouter } from "../routers/wechatBookImport";
import {
  wechatImportSubject,
  ownsWechatImportImage,
} from "../repositories/wechatBookImport";
import type { TrpcContext } from "../_core/context";
import type { WechatBookSnapshot } from "../../shared/wechatBookImport";
import {
  validWritingStyle,
  writingModuleTexts,
} from "../../shared/bookWritingStyle";
import { readBookImage } from "../../shared/bookImageBlock";
import {
  blockAncestors,
  restoreWritingBlocks,
} from "../../client/src/features/publishingAlbum/chapterBlockTree";

const subject = "shiguang:" + "a".repeat(64);
const ref = { storyId: "story-demo", revisionId: "revision-one", version: 1 };
const book: WechatBookSnapshot = {
  ...ref,
  title: "虚构验收：河边的书",
  updatedAt: "2026-11-02T00:00:00.000Z",
  containsAiText: false,
  cover: null,
  editorName: "虚构作者",
  changeSummary: "作者自填说明",
  warnings: [],
  chapters: [
    {
      id: "chapter-one",
      title: "河岸",
      content: [
        { id: "a", text: "第一行\n\n第三行", sourceIds: [] },
        {
          id: "b",
          photo: { ref: "photo-demo", available: true },
          sourceIds: [],
        },
      ],
    },
    { id: "chapter-empty", title: "空章", content: [] },
    {
      id: "chapter-last",
      title: "归家",
      content: [{ id: "c", text: "最后一段", sourceIds: [] }],
    },
  ],
};
const ctx = (id: number | null) =>
  ({
    user: id ? { id, name: "网页编辑者" } : null,
    req: {},
    res: { setHeader: vi.fn() },
  }) as unknown as TrpcContext;
beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("CHAPTER_PACKAGE_ENABLED", "true");
  vi.stubEnv("WECHAT_BOOK_IMPORT_ENABLED", "true");
  vi.stubEnv(
    "CHAPTER_MEDIA_DIR",
    path.join(path.dirname(process.env.LOCAL_PERSIST_PATH!), "media")
  );
  runtime.resetMemoryStateForTesting();
});
async function service(snapshot = book) {
  const bytes = await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#e7d9bd" },
  })
    .png()
    .toBuffer();
  const request = vi.fn(
    async (owner: string, input: Record<string, unknown>) => {
      if (owner !== subject) throw new Error("story_access_revoked");
      if (input.operation === "list")
        return {
          stories: [
            { ...ref, title: snapshot.title, updatedAt: snapshot.updatedAt },
          ],
          nextCursor: null,
        };
      if (input.operation === "media")
        return { base64: bytes.toString("base64") };
      return structuredClone(snapshot);
    }
  );
  return {
    request,
    api: createWechatBookImportService({
      subject: async id => (id === 10 ? subject : null),
      request,
    }),
  };
}
it("reads the authorized phone original and photo without persisting or importing; rejects stale tokens",async()=>{
  const {api}=await service();
  expect((await api.originals(10,0)).stories).toHaveLength(1);
  expect((await api.originals(20,0)).stories).toEqual([]);
  const result=await api.original(10,ref);
  expect(result.chapters[0].content[0].text).toBe(book.chapters[0].content[0].text);
  expect(JSON.stringify(result)).not.toContain("sourceIds");
  expect(await api.photo(10,ref,"photo-demo")).toMatch(/^data:image\/png;base64,/);
  await expect(api.original(10,{...ref,version:2})).rejects.toThrow("story_version_conflict");
  await expect(api.original(20,ref)).rejects.toThrow();
  await expect(api.photo(20,ref,"photo-demo")).rejects.toThrow();
  expect(runtime.memoryState.stories).toHaveLength(0);
  expect(runtime.memoryState.storyChapters).toHaveLength(0);
});

it.runIf(process.env.SHIGUANG_TEST_ROOT)("one browser edits multiple cloud originals without importing or elevating other sessions", async()=>{
  const native=createRequire(path.join(process.env.SHIGUANG_TEST_ROOT!,"package.json"));
  const {finishWebLogin}=native("./cloudfunctions/drinkingTimeBridge/egress");
  const f=native("./tests/helpers/web-import-fixture").fixture();
  f.options.originalEditing=true;
  const session="1".repeat(64),other="2".repeat(64);
  const login=await finishWebLogin(f.repo,f.context,{decision:"confirm",code:"A".repeat(28),editOriginals:true},
    {outcome:"confirmed",storySession:session},{importing:true,editing:true});
  expect(login).toEqual({outcome:"confirmed",originalEditing:true});
  const api=createWechatBookImportService({
    subject:async (id,verified)=> id===10 && verified ? f.subject : null,
    request:async (owner,input)=>{expect(owner).toBe(f.subject);return f.request(input);},
  });
  // A newly created second story uses the same grant, with no paired-book receipt.
  const second={storyId:"story-second",revisionId:"revision-second",version:1};
  const story=structuredClone(f.data.get("stories/family_demo_story-demo"));
  const record=structuredClone(f.data.get("biography_drafts/family_demo_revision-one"));
  f.data.set("stories/family_demo_story-second",{...story,id:second.storyId,currentRevisionId:second.revisionId});
  f.data.set("biography_drafts/family_demo_revision-second",{...record,storyId:second.storyId,
    revision:{...record.revision,id:second.revisionId,storyId:second.storyId}});
  for(const current of [ref,second]){
    const opened=await api.original(10,current,session);
    expect(opened.editable).toBe(true);
    expect((await api.original(10,current)).editable).toBe(false);
    expect((await api.original(10,current,other)).editable).toBe(false);
    const input={ref:current,requestId:"test-web-"+current.storyId,edits:[
      {action:"edit" as const,blockId:opened.chapters[0].content[0].id,text:"电脑续写"},
      {action:"appendOwn" as const,chapterId:"chapter-empty",text:"空章新文字"},
    ]};
    await expect(api.saveOriginal(10,input,other)).rejects.toThrow();
    await expect(api.saveOriginal(10,input)).rejects.toThrow();
    await expect(api.saveOriginal(20,input,session)).rejects.toThrow();
    const saved=await api.saveOriginal(10,input,session);
    expect(saved.version).toBe(2);
    expect(await api.saveOriginal(10,input,session)).toEqual(saved);
    await expect(api.saveOriginal(10,{...input,requestId:"different-retry"},session)).rejects.toThrow("version_conflict");
    const fresh=await api.original(10,saved,session);
    expect(fresh.chapters[0].content[0].text).toBe("电脑续写");
    expect(fresh.chapters[0].content[1].photo).toEqual(opened.chapters[0].content[1].photo);
    expect(fresh.chapters[1].content[0].text).toBe("空章新文字");
    expect(fresh.editable).toBe(true);
    expect(f.data.get("stories/family_demo_"+current.storyId).currentRevisionId).toBe(saved.revisionId);
    expect(f.data.get("biography_drafts/family_demo_"+current.revisionId).revision.draft.chapters[0].content[0].text).not.toBe("电脑续写");
  }
  expect(runtime.memoryState.stories).toHaveLength(0);
  expect(runtime.memoryState.storyChapters).toHaveLength(0);
});

it("continues to read without edit permission on an older cloud bridge", async()=>{
  const {api,request}=await service();
  request.mockRejectedValueOnce(new Error("story_authority_unavailable"));
  expect((await api.original(10,ref,"7".repeat(64))).editable).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][1]).toEqual({operation:"read",...ref});
});

it("lists only metadata and creates nothing before explicit selection", async () => {
  const { api, request } = await service();
  expect((await api.catalog(10)).stories[0].importedStoryId).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1].operation).toBe("list");
  expect(runtime.memoryState.stories).toHaveLength(0);
  await expect(api.importBook(20, ref)).rejects.toThrow("请先使用微信登录");
});
it("concurrent retries atomically create one book; saves and later source versions never overwrite it", async () => {
  const { api } = await service();
  await createStory({
    userId: 10,
    title: "原有网页故事",
    body: { original: true },
  });
  const results = await Promise.all(
    Array.from({ length: 5 }, () => api.importBook(10, ref))
  );
  expect(new Set(results.map(r => r.storyId)).size).toBe(1);
  expect(results.filter(r => !r.repeated)).toHaveLength(1);
  expect(importRequestId(subject, ref)).toHaveLength(64);
  const id = results[0].storyId,
    [chapter] = await listChapters(id, 10);
  expect(await listChapters(id, 20)).toHaveLength(0);
  expect(chapter.blocks.wechatImport?.changeSummary).toBe("作者自填说明");
  expect(chapter.blocks.attribution?.changeNote).toBeUndefined();
  expect(chapter.blocks.writingStyle?.map(s => s.format)).toEqual([
    "heading1",
    "text",
    "text",
    "heading1",
    "heading1",
    "text",
  ]);
  const imageKey = Object.keys(chapter.blocks.images)[0];
  expect(await ownsWechatImportImage(10, imageKey)).toBe(true);
  expect(await ownsWechatImportImage(20, imageKey)).toBe(false);
  const text = writingModuleTexts(
    chapter.blocks.body,
    chapter.blocks.writingStyle
  );
  expect(text[1]).toBe("第一行\n\n第三行");
  expect(readBookImage(text[2])?.url).toMatch(
    /^\/api\/wechat-import\/media\/[a-f0-9]{64}\.png$/
  );
  const restored = restoreWritingBlocks(chapter.blocks.body, {
    body: chapter.blocks.body,
    blocks: chapter.blocks.writingStyle?.map((s, i) => ({
      ...s,
      text: text[i],
    })),
  });
  expect(blockAncestors(restored, restored[2].id)).toEqual([restored[0].id]);
  expect(blockAncestors(restored, restored[5].id)).toEqual([restored[4].id]);
  const caller = chaptersRouter.createCaller(ctx(10));
  await caller.save({
    chapterId: chapter.id,
    expectedVersion: chapter.version,
    body: chapter.blocks.body + "\n网页新写的草稿",
  });
  expect((await api.importBook(10, ref)).repeated).toBe(true);
  expect((await listChapters(id, 10))[0].blocks.body).toContain(
    "网页新写的草稿"
  );
  expect((await listChapters(id, 10))[0].blocks.wechatImport?.revisionId).toBe(
    ref.revisionId
  );
  const changed = { ...book, revisionId: "revision-two", version: 2 };
  const next = await service(changed);
  expect((await next.api.importBook(10, changed)).storyId).not.toBe(id);
  expect(runtime.memoryState.stories[0].body).toEqual({ original: true });
  const persisted = JSON.parse(
    await readFile(process.env.LOCAL_PERSIST_PATH!, "utf8")
  );
  expect(JSON.stringify(persisted)).toContain("网页新写的草稿");
});
it("media failure or revision change creates no partial story; retry can finish", async () => {
  const { api, request } = await service();
  request.mockImplementation(async (_owner, input) => {
    if (input.operation === "media") throw new Error("network");
    return book;
  });
  await expect(api.importBook(10, ref)).rejects.toThrow("network");
  expect(runtime.memoryState.stories).toHaveLength(0);
  const next = await service();
  let reads = 0;
  const original = next.request.getMockImplementation()!;
  next.request.mockImplementation(async (owner, input) =>
    input.operation === "read" && ++reads === 2
      ? { ...book, version: 2 }
      : original(owner, input)
  );
  await expect(next.api.importBook(10, ref)).rejects.toThrow(
    "story_version_conflict"
  );
  expect(runtime.memoryState.stories).toHaveLength(0);
  expect((await (await service()).api.importBook(10, ref)).repeated).toBe(
    false
  );
});
it("handles missing photos, empty/untitled chapters and no chapters without losing ordering", () => {
  const missing = {
    ...book,
    chapters: [
      { id: "empty", title: "", content: [] },
      {
        id: "photo",
        title: "图片",
        content: [
          {
            id: "p",
            sourceIds: [],
            photo: { ref: "photo-local", available: false },
          },
        ],
      },
    ],
  };
  const content = wechatBookContent(missing, new Map());
  expect(content.blocks.body).toBe(
    "未命名章 1\n图片\n〔这张图片未能导入，请在微信原稿查看〕"
  );
  expect(
    validWritingStyle(content.blocks.body, content.blocks.writingStyle!)
  ).toBe(true);
  expect(
    wechatBookContent({ ...book, chapters: [] }, new Map()).blocks.body
  ).toBe("");
});
it("resolves only verified identity records, never user names or request identities", async () => {
  expect(await wechatImportSubject(10)).toBeNull();
  runtime.memoryState.accountIdentities.push({
    id: 1,
    userId: 10,
    provider: "wechat",
    subject,
    verifiedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  expect(await wechatImportSubject(10)).toBe(subject);
  expect(await wechatImportSubject(20)).toBeNull();
  runtime.memoryState.accountIdentities[0].verifiedAt=null;
  expect(await wechatImportSubject(10,true)).toBeNull();
  runtime.memoryState.accountIdentities[0].verifiedAt=new Date();
  await expect(
    wechatBookImportRouter.createCaller(ctx(null)).list({ cursor: 0 })
  ).rejects.toThrow();
  await expect(
    wechatBookImportRouter
      .createCaller(ctx(10))
      .import({ ...ref, userId: 20 } as never)
  ).rejects.toThrow();
  vi.stubEnv("WECHAT_BOOK_IMPORT_ENABLED", "false");
  await expect(
    wechatBookImportRouter.createCaller(ctx(10)).list({ cursor: 0 })
  ).rejects.toThrow("尚未开放");
});

it("loads import markers once for a full catalog page without per-story reads", async () => {
  const stories = Array.from({ length: 50 }, (_, index) => ({
    ...ref, storyId: `story-${index}`, title: `故事${index}`, updatedAt: book.updatedAt,
  }));
  const requestIds = stories.map(story => importRequestId(subject, story));
  const receipts = vi.fn(async () => new Map([[requestIds[0], 123]]));
  const receipt = vi.fn(async () => null);
  const api = createWechatBookImportService({
    subject: async () => subject,
    request: async () => ({ stories, nextCursor: 50 }),
    receipts,
    receipt,
  });
  const result = await api.catalog(10);
  expect(receipts).toHaveBeenCalledTimes(1);
  expect(receipts).toHaveBeenCalledWith(10, requestIds);
  expect(receipt).not.toHaveBeenCalled();
  expect(result.nextCursor).toBe(50);
  expect(result.stories).toEqual(stories.map((story, index) => ({
    ...story, importedStoryId: index === 0 ? 123 : null,
  })));
});
