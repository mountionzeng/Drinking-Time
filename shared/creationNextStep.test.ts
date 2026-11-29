import { describe, expect, it, vi } from "vitest";
import {
  applyCreationNextStepToReceipt,
  applyCreationNextStepToReply,
  creationNextStep,
  missingPicturesForShot,
  requestsStoryFilm,
  shouldAskCreationNextStep,
} from "./creationNextStep";

describe("requestsStoryFilm", () => {
  it.each([
    "生成视频",
    "我想做个视频",
    "把这个故事做成短片",
    "我想做完一个小短片",
    "帮我把书稿拍成一部纪录片",
    "Generate a video from this story",
  ])("recognizes %s", message => {
    expect(requestsStoryFilm(message)).toBe(true);
  });

  it.each([
    "我不想做视频",
    "如果要做个视频呢？",
    "帮我生成第03镜的视频",
    "生成音乐",
    "今天天气怎么样",
  ])("rejects %s", message => {
    expect(requestsStoryFilm(message)).toBe(false);
  });
});

describe("creationNextStep questions", () => {
  it("asks to fill missing images or make music first", () => {
    const prompt = creationNextStep({
      pursuingStoryFilm: true,
      missingImages: [{ label: "第 01 镜" }, { label: "第 03 镜" }],
      missingMusic: 1,
    });
    expect(prompt?.question).toBe("先补这几张缺图（第 01 镜、第 03 镜），先做音乐，还是自己看着办？");
    expect(prompt?.options.map(option => option.label)).toEqual(["先补这几张缺图", "先做音乐", "自己看着办"]);
  });

  it("asks about music or video needs once images are ready", () => {
    const prompt = creationNextStep({
      pursuingStoryFilm: true,
      missingImages: [],
      missingMusic: 1,
      videoGaps: { missingShotAction: [{ label: "第 02 镜" }] },
    });
    expect(prompt?.question).toBe("画面齐了，要先生成音乐，先看视频还需要什么，还是自己看着办？");
    expect(prompt?.options.map(option => option.label)).toEqual(["先生成音乐", "先看视频还需要什么", "自己看着办"]);
  });

  it("asks to review video materials when images and sound are ready", () => {
    const prompt = creationNextStep({
      pursuingStoryFilm: true,
      missingImages: [],
      missingMusic: 0,
      videoGaps: { missingStartEndFrames: [{ label: "第 01 镜" }] },
    });
    expect(prompt?.question).toBe("接下来要不要核对视频需要的东西，还是自己看着办？");
    expect(prompt?.options.map(option => option.label)).toEqual(["核对视频需要的东西", "自己看着办"]);
  });

  it("does not invent a prompt when the user is not making a short film", () => {
    expect(creationNextStep({
      pursuingStoryFilm: false,
      missingImages: [{ label: "第 01 镜" }],
      missingMusic: 1,
    })).toBeNull();
  });
});

describe("shouldAskCreationNextStep", () => {
  it("does not hijack unrelated chat even if a film is in progress", () => {
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "这段里的奶奶当时说了什么？",
    })).toBe(false);
  });

  it("asks after a film request or a completed step, but not after the user already chose", () => {
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "我想做完一个小短片",
    })).toBe(true);
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "图已经补齐了",
    })).toBe(true);
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "先补这几张缺图",
    })).toBe(false);
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "自己看着办",
    })).toBe(false);
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "继续改这张",
    })).toBe(false);
    expect(shouldAskCreationNextStep({
      pursuingStoryFilm: true,
      source: "chat",
      message: "把尾帧也做出来再看",
    })).toBe(false);
  });
});

describe("chat and production receipts", () => {
  const gaps = {
    missingImages: [{ label: "第 02 镜" }],
    missingMusic: 1,
  };

  it("appends the next-step question after a film request, without quoting or placing an order", () => {
    const quoteAndOrder = vi.fn();
    const applied = applyCreationNextStepToReply({
      reply: "好，我们可以把这个故事做成短片。",
      message: "我想做完一个小短片",
      gaps,
    });
    expect(applied.reply).toContain("好，我们可以把这个故事做成短片。");
    expect(applied.reply).toContain("先补这几张缺图（第 02 镜），先做音乐，还是自己看着办？");
    expect(applied.nextStep?.options).toHaveLength(3);
    expect(applied.quoted).toBe(false);
    expect(applied.ordered).toBe(false);
    expect(quoteAndOrder).not.toHaveBeenCalled();
  });

  it("leaves an ordinary question unchanged", () => {
    const applied = applyCreationNextStepToReply({
      reply: "奶奶当时把被子摊在院子里。",
      message: "这段里的奶奶当时说了什么？",
      history: [
        { role: "user", content: "我想做完一个小短片" },
        { role: "assistant", content: "先补这几张缺图，还是先做音乐？" },
      ],
      gaps,
    });
    expect(applied.reply).toBe("奶奶当时把被子摊在院子里。");
    expect(applied.nextStep).toBeNull();
    expect(applied.quoted).toBe(false);
    expect(applied.ordered).toBe(false);
  });

  it("asks again on a successful production receipt and still does not quote or order", () => {
    const quoteAndOrder = vi.fn();
    const applied = applyCreationNextStepToReceipt({
      receipt: "02 已采用图片 #21。已显示在对应镜头。旧版本保留。",
      history: [
        { role: "user", content: "我想做完一个小短片" },
        { role: "assistant", content: "先补这几张缺图，还是先做音乐？" },
      ],
      gaps: { missingImages: [], missingMusic: 1 },
    });
    expect(applied.receipt).toContain("已采用图片 #21");
    expect(applied.receipt).toContain("画面齐了，要先生成音乐，先看视频还需要什么，还是自己看着办？");
    expect(applied.quoted).toBe(false);
    expect(applied.ordered).toBe(false);
    expect(quoteAndOrder).not.toHaveBeenCalled();
  });
});

describe("missing pictures on a start-end shot", () => {
  const startEnd = (params: Record<string, unknown>) => JSON.stringify(params);

  it("reports a missing end frame when the shot already has a start frame", () => {
    expect(missingPicturesForShot({
      shotId: "s6",
      shotNo: 6,
      cueCode: "06",
      generationParams: startEnd({ frameMode: "start_end", firstFrameImageId: 21 }),
      completedImageId: 21,
    })).toEqual([{ shotId: "s6", shotLabel: "第 06 镜", role: "last", label: "尾帧" }]);
  });

  it("reports nothing when first and last frames are different pictures", () => {
    expect(missingPicturesForShot({
      shotId: "s6",
      shotNo: 6,
      cueCode: "06",
      generationParams: startEnd({ frameMode: "start_end", firstFrameImageId: 21, lastFrameImageId: 22 }),
    })).toEqual([]);
  });

  it("does not invent a second picture on a shot that is not in start-end mode", () => {
    expect(missingPicturesForShot({
      shotId: "s3",
      shotNo: 3,
      cueCode: "03",
      generationParams: startEnd({}),
      imageIds: [8],
    })).toEqual([]);
  });
});

describe("after finishing one picture", () => {
  it("asks whether to keep editing or make the missing end frame, and offers 自己看着办", () => {
    const quoteAndOrder = vi.fn();
    const applied = applyCreationNextStepToReceipt({
      receipt: "06 已采用图片 #21。已显示在对应镜头。旧版本保留。",
      completedPicture: { shotId: "s6", shotLabel: "第 06 镜", role: "first", imageId: 21 },
      gaps: {
        missingImages: [],
        missingMusic: 1,
        missingShotPictures: [{ shotId: "s6", shotLabel: "第 06 镜", role: "last", label: "尾帧" }],
      },
    });
    expect(applied.receipt).toContain("第 06 镜还缺尾帧");
    expect(applied.receipt).toContain("继续改这张");
    expect(applied.receipt).toContain("把尾帧也做出来再看");
    expect(applied.receipt).toContain("自己看着办");
    expect(applied.nextStep?.options.map(option => option.label)).toEqual([
      "继续改这张",
      "把尾帧也做出来再看",
      "自己看着办",
    ]);
    expect(applied.quoted).toBe(false);
    expect(applied.ordered).toBe(false);
    expect(quoteAndOrder).not.toHaveBeenCalled();
  });

  it("does not ask about another picture when this shot is complete, and uses the film next step plus 自己看着办", () => {
    const applied = applyCreationNextStepToReceipt({
      receipt: "06 已采用图片 #22。已显示在对应镜头。旧版本保留。",
      history: [
        { role: "user", content: "我想做完一个小短片" },
        { role: "assistant", content: "先补这几张缺图，先做音乐，还是自己看着办？" },
      ],
      completedPicture: { shotId: "s6", shotLabel: "第 06 镜", role: "last", imageId: 22 },
      gaps: { missingImages: [], missingMusic: 1, missingShotPictures: [] },
    });
    expect(applied.receipt).not.toContain("还缺尾帧");
    expect(applied.receipt).toContain("画面齐了，要先生成音乐，先看视频还需要什么，还是自己看着办？");
    expect(applied.nextStep?.options.map(option => option.label)).toContain("自己看着办");
    expect(applied.quoted).toBe(false);
    expect(applied.ordered).toBe(false);
  });

  it("still asks after a production receipt even without a short-film request", () => {
    const applied = applyCreationNextStepToReceipt({
      receipt: "03 已生成 1 张图片，已保存到仓库并放入画面行",
      completedPicture: { shotId: "s3", shotLabel: "第 03 镜", imageId: 8 },
      gaps: { missingImages: [], missingMusic: null },
    });
    expect(applied.receipt).toContain("要继续改这张，还是自己看着办？");
    expect(applied.nextStep?.options.map(option => option.label)).toEqual(["继续改这张", "自己看着办"]);
    expect(applied.quoted).toBe(false);
    expect(applied.ordered).toBe(false);
  });
});
