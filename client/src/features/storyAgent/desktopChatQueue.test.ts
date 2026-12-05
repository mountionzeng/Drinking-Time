import { describe, expect, it, vi } from "vitest";
import { DesktopChatQueue } from "./desktopChatQueue";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}
function deferred() {
  let resolve!: (value: boolean) => void;
  const promise = new Promise<boolean>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("desktop sequential chat", () => {
  it("sends a queued book frame request and its explicit order supplement as one turn", async () => {
    const queue = new DesktopChatQueue("a", storage());
    queue.enqueue("第一帧是01镜的最后一帧", undefined, "book");
    queue.enqueue("你从新拍一下顺序", undefined, "book");
    const run = vi.fn(async () => true);
    expect(queue.snapshot().items).toHaveLength(1);
    await queue.drain(run, () => true);
    expect(run).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({text:"第一帧是01镜的最后一帧\n补充要求：你从新拍一下顺序"}));
  });
  it("preserves an in-flight request and combines its interrupted follow-up only on explicit action", async () => {
    const queue = new DesktopChatQueue("a", storage());
    const first = deferred();
    const run = vi.fn(() => first.promise);
    queue.enqueue("第一帧是01镜的最后一帧", undefined, "book");
    const pending = queue.drain(run, () => true);
    queue.enqueue("重新排一下顺序", undefined, "book");
    expect(queue.snapshot().items[0].text).toBe("第一帧是01镜的最后一帧");
    first.resolve(false);
    await pending;
    const second = queue.snapshot().items[1];
    expect(queue.canMerge(second.id)).toBe(true);
    expect(queue.mergeWithPrevious(second.id)).toBe(true);
    expect(queue.snapshot()).toMatchObject({paused:true,items:[
      {status:"queued",text:"第一帧是01镜的最后一帧\n补充要求：重新排一下顺序"},
    ]});
    expect(run).toHaveBeenCalledOnce();
  });
  it("freezes the module, crop and visual preview per send and restores that snapshot after reload", () => {
    const saved = storage();
    const queue = new DesktopChatQueue("a", saved);
    const module = {
      storyId: 7,
      scope: "layout:v1",
      moduleId: "image1",
      kind: "image" as const,
      page: 1,
      pageCount: 2,
      rect: { x: 30, y: 40, width: 200, height: 100 },
      crop: { x: 0, y: 0, width: 1, height: 1 },
      pageText: "页面文字",
      pagePreview: "data:image/jpeg;base64,AAAA",
    };
    const layoutMemory = {
      storyId: 7,
      scope: module.scope,
      total: 1,
      recent: [
        {
          kind: "style" as const,
          summary: "改成加粗浅色字",
          undone: false,
          at: 1,
          sameSource: true,
        },
      ],
    };
    queue.enqueue("这块怎么改", {
      draft: module.pageText,
      cursor: 0,
      scope: module.scope,
      module,
      layoutMemory,
    });
    module.page = 2;
    module.crop.x = 0.25;
    module.pagePreview = "data:image/jpeg;base64,BBBB";
    layoutMemory.recent[0].undone = true;
    const frozen = queue.snapshot().items[0].writingContext!.module!;
    expect(frozen).toMatchObject({
      page: 1,
      crop: { x: 0 },
      pagePreview: "data:image/jpeg;base64,AAAA",
    });
    expect(
      new DesktopChatQueue("a", saved).snapshot().items[0].writingContext!
        .module
    ).toEqual(frozen);
    expect(
      new DesktopChatQueue("a", saved).snapshot().items[0].writingContext!
        .layoutMemory!.recent[0].undone
    ).toBe(false);
  });
  it("accepts another message immediately while only one request runs, then sees the preceding reply", async () => {
    const queue = new DesktopChatQueue("user:story", storage());
    const first = deferred();
    const history: string[] = [];
    const seen: string[][] = [];
    const run = vi.fn(async item => {
      seen.push([...history]);
      if (item.text === "one") await first.promise;
      history.push(item.text, `reply:${item.text}`);
      return true;
    });
    queue.enqueue("one");
    const pending = queue.drain(run, () => true);
    queue.enqueue("two");
    await queue.drain(run, () => true);
    expect(queue.snapshot().items.map(item => item.status)).toEqual([
      "sending",
      "queued",
    ]);
    expect(run).toHaveBeenCalledTimes(1);
    first.resolve(true);
    await pending;
    expect(seen).toEqual([[], ["one", "reply:one"]]);
    expect(queue.snapshot().items).toEqual([]);
  });
  it("captures separate writing scopes for messages submitted before and after an editor change", async () => {
    const queue = new DesktopChatQueue("a", storage());
    const snapshot = {
      draft: "before",
      scope: "v1",
      cursor: 2,
      selection: { start: 0, end: 2 },
    };
    queue.enqueue("same", snapshot);
    queue.enqueue("same", { ...snapshot, draft: "after", scope: "v2" });
    const items = queue.snapshot().items;
    expect(items[0].id).not.toBe(items[1].id);
    const seen: string[] = [];
    await queue.drain(
      async item => {
        seen.push(item.writingContext!.draft);
        return true;
      },
      () => true
    );
    expect(seen).toEqual(["before", "after"]);
  });
  it("pauses an uncertain failure without retrying or sending following messages", async () => {
    const saved = storage();
    const queue = new DesktopChatQueue("a", saved);
    queue.enqueue("one");
    queue.enqueue("two");
    const run = vi.fn(async () => {
      throw new Error("response lost");
    });
    await queue.drain(run, () => true);
    queue.resume();
    await queue.drain(run, () => true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(queue.snapshot().items.map(item => item.status)).toEqual([
      "failed",
      "queued",
    ]);
    expect(queue.takeBack(queue.snapshot().items[0].id)?.text).toBe("one");
    queue.resume();
    await queue.drain(
      async () => true,
      () => true
    );
    expect(saved.getItem("a")).toBeNull();
  });
  it("does not auto-send after reload and preserves original writing context", async () => {
    const saved = storage();
    const queue = new DesktopChatQueue("a", saved);
    queue.enqueue("one", { draft: "source", scope: "old", cursor: 1 });
    const first = deferred();
    const pending = queue.drain(
      () => first.promise,
      () => true
    );
    const restored = new DesktopChatQueue("a", saved);
    const run = vi.fn(async () => true);
    await restored.drain(run, () => true);
    expect(run).not.toHaveBeenCalled();
    expect(restored.snapshot().items[0]).toMatchObject({
      status: "failed",
      writingContext: { draft: "source", scope: "old" },
    });
    first.resolve(true);
    await pending;
  });
  it("stops before the next request after switching stories and cannot overwrite the restored queue", async () => {
    const saved = storage();
    const queue = new DesktopChatQueue("a", saved);
    queue.enqueue("one");
    queue.enqueue("two");
    const first = deferred();
    let current = true;
    const run = vi.fn(() => first.promise);
    const pending = queue.drain(run, () => current);
    current = false;
    queue.setSuspended(true);
    const restored = new DesktopChatQueue("a", saved);
    restored.enqueue("three");
    first.resolve(true);
    await pending;
    expect(run).toHaveBeenCalledTimes(1);
    expect(
      new DesktopChatQueue("a", saved).snapshot().items.map(item => item.text)
    ).toEqual(["one", "two", "three"]);
  });
  it("moves pending messages to the persisted id when a new story is first saved", async () => {
    const saved = storage();
    const queue = new DesktopChatQueue("new", saved);
    queue.enqueue("one");
    queue.moveTo("saved");
    expect(saved.getItem("new")).toBeNull();
    expect(new DesktopChatQueue("saved", saved).snapshot().items[0].text).toBe(
      "one"
    );
    await queue.drain(
      async () => true,
      () => true
    );
    expect(saved.getItem("saved")).toBeNull();
  });
  it("fails before accepting a message when recovery storage is full", () => {
    const queue = new DesktopChatQueue("a", {
      ...storage(),
      setItem() {
        throw new Error("quota");
      },
    });
    expect(() => queue.enqueue("keep in composer")).toThrow("quota");
    expect(queue.snapshot().items).toEqual([]);
  });
  it("leaves an actionable paused record if storage fails after the request", async () => {
    const saved = storage();
    const queue = new DesktopChatQueue("a", saved);
    queue.enqueue("one");
    await expect(
      queue.drain(
        async () => {
          saved.removeItem = () => {
            throw new Error("storage denied");
          };
          return true;
        },
        () => true
      )
    ).rejects.toThrow("storage denied");
    expect(queue.snapshot()).toMatchObject({
      paused: true,
      items: [{ status: "failed" }],
    });
  });
});


it("freezes a line snapshot per send while the editor moves to another chapter", () => {
  const saved = storage();
  const queue = new DesktopChatQueue("line-context", saved);
  const module = { storyId: 7, scope: "chapter-a", moduleId: "b", kind: "text" as const, page: 1, pageCount: 1,
    rect: { x: 0, y: 0, width: 100, height: 100 }, pageText: "甲\n乙", text: "乙",
    line: { source: "chapter" as const, position: { chapterId: "chapter-a", blockId: "b", index: 1, total: 2, prevText: "甲", text: "乙", nextText: "" }, excerpt: "这一行：乙" } };
  queue.enqueue("给我两条思路", { scope: "chapter-a", draft: module.pageText, cursor: 0, module });
  module.line.position.chapterId = "chapter-b";
  module.line.position.text = "另一章";
  const restored = new DesktopChatQueue("line-context", saved);
  expect(restored.snapshot().paused).toBe(true);
  expect(restored.snapshot().items[0].writingContext?.module?.line?.position).toMatchObject({ chapterId: "chapter-a", text: "乙" });
});


describe("queued workspace context", () => {
  it("keeps the submitted shot after selecting a different shot and reloading", () => {
    const saved = storage(); const queue = new DesktopChatQueue("shots", saved);
    const selection = { sourceType: "shot" as const, sourceId: "a", selectedText: "a", fullText: "a", storyId: 1, stableShotId: "a", shotNo: 1 };
    queue.enqueue("generate video", undefined, "video", undefined, undefined, selection);
    selection.stableShotId = "b"; selection.shotNo = 2;
    queue.enqueue("generate image", undefined, "video", undefined, undefined, selection);
    queue.enqueue("general discussion", undefined, "video");
    const items = new DesktopChatQueue("shots", saved).snapshot().items;
    expect(items.map(i => i.productionSelection?.stableShotId ?? null)).toEqual(["a", "b", null]);
  });
  it("freezes the video target when the user switches to the book before sending", async () => {
    const queue = new DesktopChatQueue("scope-test", null);
    queue.enqueue("音乐小一点", undefined, "video");
    const sent: string[] = [];
    await queue.drain(async item => { sent.push(item.workspaceContext!); return true; }, () => true);
    expect(sent).toEqual(["video"]);
  });
});

it("retains the exact selected image and provider while another task is thinking", () => {
  const saved = storage(); const queue = new DesktopChatQueue("revision", saved);
  const selection = { sourceType: "storyboard-image" as const, sourceId: "20", storyId: 1, stableShotId: "s1", shotNo: 1, imageId: 20, selectedText: "图", fullText: "图" };
  queue.enqueue("修改这张图片", undefined, "video", selection, "gpt-image"); selection.imageId = 99;
  const restored = new DesktopChatQueue("revision", saved).snapshot();
  expect(restored.items[0]).toMatchObject({ selection: { imageId: 20, stableShotId: "s1" }, imageProvider: "gpt-image" });
  expect(restored.paused).toBe(true);
});

it("removes only an older unsent supplement covered by a confirmed same-scope turn", () => {
  const saved = storage();
  const name = "recovered";
  const text = "你从新拍一下顺序";
  const base = {text,createdAt:10,status:"queued",workspaceContext:"book",writingContext:{draft:"稿",scope:"chapter",cursor:0}};
  saved.setItem(name,JSON.stringify([
    {...base,id:"covered"},
    {...base,id:"other-chapter",writingContext:{...base.writingContext,scope:"other"}},
    {...base,id:"later",createdAt:30},
    {...base,id:"unconfirmed",status:"failed"},
    {...base,id:"ordinary",text:"换个标题"},
  ]));
  const queue = new DesktopChatQueue(name,saved);
  queue.clearCompletedVideoSupplements([{text,timestamp:20}],"chapter");
  const restored = new DesktopChatQueue(name,saved).snapshot();
  expect(restored.paused).toBe(true);
  expect(restored.items.map(item => item.id)).toEqual(["other-chapter","later","unconfirmed","ordinary"]);
});

it("continues an active queue when an unsent item is removed", async () => {
  const queue = new DesktopChatQueue("active",storage());
  queue.enqueue("one");
  queue.enqueue("two");
  queue.takeBack(queue.snapshot().items[0].id);
  const run = vi.fn(async () => true);
  await queue.drain(run,() => true);
  expect(run.mock.calls).toHaveLength(1);
  expect(queue.snapshot()).toEqual({items:[],paused:false});
});
