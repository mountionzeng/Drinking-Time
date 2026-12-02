import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { storyMemoryMarkdown } from "../../shared/storyMemoryDocument";
import { normalizeStoryVisualAssets } from "../../shared/visualAssets";

const provider = vi.hoisted(() => ({
  submit: vi.fn(),
  resume: vi.fn(),
  thumbnail: vi.fn(),
  reserve: vi.fn(),
  billing: vi.fn(),
  settleQuote: vi.fn(),
  edit: vi.fn(),
  recoverGpt: vi.fn(),
  vision: vi.fn(),
}));
vi.mock("../_core/env", async original => {
  const actual = await original<typeof import("../_core/env")>();
  return { ...actual, ENV: { ...actual.ENV, api302Key: "unit-test" } };
});
vi.mock("./imageGen", async original => ({
  ...(await original<typeof import("./imageGen")>()),
  editImage: provider.edit,
  resume302GptImageTask: provider.recoverGpt,
}));
vi.mock("./visionChannel", async original => ({
  ...(await original<typeof import("./visionChannel")>()),
  invokeVisionJson: provider.vision,
}));
vi.mock("./bookMjRender", () => ({ submitBookMj: provider.submit }));
vi.mock("./legnextImage", () => ({ resumeLegnextImage: provider.resume }));
vi.mock("./previewCoverCopy", () => ({
  preparePreviewCoverCopy: provider.thumbnail,
  openPreviewCoverCopy: async () => ({ url: "https://example.invalid/swatch" }),
}));
vi.mock("./mediaComputeBilling", async original => ({
  ...(await original<typeof import("./mediaComputeBilling")>()),
  mediaBillingEnabled: provider.billing,
  settleMediaQuote: provider.settleQuote,
}));
vi.mock("./computeLedger", async original => ({
  ...(await original<typeof import("./computeLedger")>()),
  reserveForOperation: provider.reserve,
}));
import {
  createStory,
  getStoryById,
  updateStory,
} from "../repositories/stories";
import { resetMemoryStateForTesting } from "../repositories/runtime";
import {
  createGeneratedImage,
  getStoryGeneratedImages,
} from "../repositories/images";
import {
  generateCharacterPortrait,
  describeBookOutfit,
  quoteCharacterPortrait,
  readCharacterPortrait,
  refreshCharacterPortrait,
  selectCharacterPortrait,
} from "./bookCharacterPortrait";
import { visualAssetsFromStory } from "./visualAssetPersistence";
type Scope = Parameters<typeof readCharacterPortrait>[0];
let scope: Scope;
async function fixture(
  name: string,
  style: string,
  ratio: string,
  styleId: number
) {
  const story = await createStory({
    userId: 538,
    title: "试稿",
    body: {
      characters: [
        { name, role: "守灯人", oneLiner: "白眉，铜扣短衫", confirmedAt: 1 },
        { name: "副手", role: "红围巾", confirmedAt: 1 },
      ],
      bookImageFrames: { default: ratio },
      artDirection: {
        recipe: {
          version: 1,
          style: [style],
          palette: [],
          light: [],
          material: [],
          composition: [],
          system: { name: style, confirmedAt: 1, filmStyleImageId: styleId },
        },
      },
    },
  });
  return { storyId: story.id, userId: 538, name };
}
async function order(s = scope) {
  return {
    ...s,
    quoteId: (await quoteCharacterPortrait(s)).quoteId,
    shareStyleThumbnail: true,
  };
}
beforeEach(async () => {
  resetMemoryStateForTesting();
  vi.resetAllMocks();
  vi.stubEnv("LEGNEXT_API_KEY", "unit-test");
  provider.submit.mockImplementation(async (_p, _opts, accept) => {
    await accept("legnext:unit");
    return {
      status: "error",
      errorCode: "timeout_pending",
      providerTaskId: "legnext:unit",
    };
  });
  scope = await fixture("林舟", "蓝色彩铅", "3:2", 31);
});
afterEach(() => vi.unstubAllEnvs());

it("sends the specified person's own photo as identity and the story art separately, once", async () => {
  const photo = await createGeneratedImage({...scope,imageUrl:"https://example.com/person.png"});
  const input = {...scope,identityImageId:photo.id};
  const q = await quoteCharacterPortrait(input);
  expect(q).toMatchObject({identityImageId:photo.id,model:"gpt-image-2",styleImageId:31,aspectRatio:"3:2"});
  expect(q.prompt).toContain("图1");
  expect(q.prompt).not.toContain("自己独立的五官");
  const another = await fixture("别人","油画","3:2",28);
  await expect(quoteCharacterPortrait({...another,identityImageId:photo.id})).rejects.toThrow("面部参考图");
  await expect(generateCharacterPortrait({...scope,quoteId:q.quoteId,shareStyleThumbnail:true})).rejects.toThrow("报价");
  provider.edit.mockResolvedValue({status:"ok",imageUrl:"/api/images/portrait.png",imageKey:"portrait.png"});
  const order = {...input,quoteId:q.quoteId,shareStyleThumbnail:true};
  await generateCharacterPortrait(order);
  await generateCharacterPortrait(order);
  expect(provider.edit).toHaveBeenCalledOnce();
  expect(provider.edit).toHaveBeenCalledWith(photo.imageUrl,q.prompt,expect.objectContaining({
    requireInputImage:true,aspectRatio:"3:2",referenceContextImageUrls:["https://example.invalid/swatch"],
  }));
  expect(provider.submit).not.toHaveBeenCalled();
});

it("reopens a saved face with separate character and style references for a wide canvas", async () => {
  const owner = await fixture("水手","版画","16:9",38);
  const image = await createGeneratedImage({...owner,imageUrl:"https://example.com/sailor.png"});
  const story = (await getStoryById(owner.storyId,owner.userId))!;
  await updateStory(owner.storyId,owner.userId,{body:{...(story.body as object),characters:[
    {name:owner.name,role:"船员",oneLiner:"眉浓",confirmedAt:1,identityImageId:image.id},
  ]}});
  const direction = "从头到脚完整的全身定妆";
  const quote = await quoteCharacterPortrait({...owner,direction});
  expect(quote).toMatchObject({identityImageId:image.id,styleImageId:38,model:"legnext-v7-fast",aspectRatio:"16:9"});
  expect(quote.prompt).not.toContain("裁至胸口");
  await generateCharacterPortrait({...owner,direction,quoteId:quote.quoteId,shareStyleThumbnail:true});
  expect(provider.submit).toHaveBeenCalledWith(quote.prompt,expect.objectContaining({characterRef:image.imageUrl,styleRef:"https://example.invalid/swatch",aspectRatio:"16:9"}),expect.any(Function),"legnext");
  expect(provider.edit).not.toHaveBeenCalled();
});
it.each(["receipt", "immediate"])(
  "reads the outfit pixels and stores the new GPT portrait once (%s)",
  async mode => {
    const original = await createGeneratedImage({
      ...scope,
      imageUrl: "https://example.com/wardrobe.png",
    });
    const ref = { imageId: original.id, offset: 0 };
    const story = (await getStoryById(scope.storyId, scope.userId))!;
    await updateStory(scope.storyId, scope.userId, {
      body: {
        ...(story.body as object),
        characters: [
          {
            name: scope.name,
            role: "守灯人",
            oneLiner: "一位新人，蓝衣白领",
            confirmedAt: 1,
            outfitReference: ref,
          },
        ],
      },
    });
    const another = await fixture("水手", "水彩", "3:2", 40);
    await expect(
      describeBookOutfit({ ...another, imageId: original.id })
    ).rejects.toThrow("装束参考");
    expect(provider.vision).not.toHaveBeenCalled();
    provider.vision.mockResolvedValue({ text: '{"outfit":"蓝衣白领"}' });
    expect(
      await describeBookOutfit({ ...scope, imageId: original.id })
    ).toEqual({ imageId: original.id, outfit: "蓝衣白领" });
    expect(provider.vision.mock.calls[0][0].imageUrls).toEqual([
      original.imageUrl,
    ]);
    const q = await quoteCharacterPortrait(scope);
    expect(q).toMatchObject({
      outfitImageId: original.id,
      model: "gpt-image-2",
      candidateCount: 1,
      estimatedCny: 1.43,
      aspectRatio: "3:2",
    });
    const done = {
      status: "ok",
      imageUrl: "/api/images/new-actor.png",
      imageKey: "new-actor.png",
    };
    provider.edit.mockImplementation(async (_src, _prompt, opts) => {
      if (mode === "immediate") return done;
      await opts.onProviderTaskAccepted("gpt-receipt");
      return {
        status: "error",
        providerTaskId: "gpt-receipt",
        errorCode: "timeout_pending",
      };
    });
    provider.recoverGpt.mockResolvedValue(done);
    const req = { ...scope, quoteId: q.quoteId, shareStyleThumbnail: true };
    await generateCharacterPortrait(req);
    const final = await refreshCharacterPortrait(scope);
    expect(final.candidates.map(c => c.imageUrl)).toEqual([done.imageUrl]);
    expect(final.selected).toBeUndefined();
    expect(provider.edit).toHaveBeenCalledWith(
      original.imageUrl,
      expect.stringContaining("图1提供帽子和衣服"),
      expect.objectContaining({
        provider: "gpt-image",
        gptImageModel: "gpt-image-2",
        gptSubmitOnly: true,
        requireInputImage: true,
        referenceContextImageUrls: ["https://example.invalid/swatch"],
      })
    );
    expect(q.prompt).toContain("蓝衣白领");
    expect(q.prompt).toContain("图2提供画风");
    expect(provider.recoverGpt).toHaveBeenCalledTimes(
      mode === "receipt" ? 1 : 0
    );
    await generateCharacterPortrait(req);
    expect(provider.edit).toHaveBeenCalledTimes(1);
    expect(provider.submit).not.toHaveBeenCalled();
    expect(provider.resume).not.toHaveBeenCalled();
  }
);

it("quotes only the chosen story, style and person before sending any reference", async () => {
  const other = await fixture("晓岚", "绿釉雕塑", "2:3", 36);
  const first = await quoteCharacterPortrait(scope);
  const next = await quoteCharacterPortrait(other);
  expect(first).toMatchObject({
    styleImageId: 31,
    aspectRatio: "3:2",
    estimatedCny: 0.68,
    candidateCount: 4,
  });
  expect(next).toMatchObject({ styleImageId: 36, aspectRatio: "2:3" });
  expect(first.prompt).toContain("白眉");
  expect(first.prompt).toContain("蓝色彩铅");
  expect(first.prompt).not.toMatch(/红围巾|晓岚|绿釉雕塑|MEMORY/);
  expect(next.prompt).toContain("晓岚");
  expect(next.prompt).not.toContain("林舟");
  await expect(
    quoteCharacterPortrait({ ...scope, name: "陌生人" })
  ).rejects.toThrow("确认人物");
  await expect(
    generateCharacterPortrait({
      ...scope,
      quoteId: next.quoteId,
      shareStyleThumbnail: true,
    })
  ).rejects.toThrow("报价");
  await expect(
    generateCharacterPortrait({
      ...scope,
      quoteId: first.quoteId,
      shareStyleThumbnail: false,
    })
  ).rejects.toThrow("缩图");
  expect(provider.thumbnail).not.toHaveBeenCalled();
  expect(provider.submit).not.toHaveBeenCalled();
});
it("keeps four draft identities in one character asset, resumes once and lets the author choose one", async () => {
  provider.billing.mockReturnValue(true);
  provider.reserve.mockResolvedValue({ outcome: "reserved" });
  const req = await order();
  const [a, b] = await Promise.all([
    generateCharacterPortrait(req),
    generateCharacterPortrait(req),
  ]);
  expect([a.status, b.status]).toEqual(["submitted", "submitted"]);
  expect(provider.submit).toHaveBeenCalledTimes(1);
  expect(provider.reserve).toHaveBeenCalledTimes(1);
  expect(provider.submit.mock.calls[0][1]).toEqual({
    aspectRatio: "3:2",
    styleRef: "https://example.invalid/swatch",
    inlinePoll: false,
  });
  provider.resume.mockResolvedValue({
    status: "ok",
    candidates: [1, 2, 3, 4].map(n => ({
      imageUrl: "/image-" + n,
      imageKey: "file-" + n,
    })),
  });
  const [ready] = await Promise.all([
    refreshCharacterPortrait(scope),
    refreshCharacterPortrait(scope),
  ]);
  expect(provider.resume).toHaveBeenCalledTimes(1);
  expect(ready.candidates).toHaveLength(4);
  expect(provider.settleQuote).toHaveBeenCalledTimes(1);
  expect(ready.selected).toBeUndefined();
  expect(
    (await getStoryGeneratedImages(scope.storyId, scope.userId)).map(
      i => i.shotNo
    )
  ).toEqual(Array(4).fill("VISUAL-ASSET"));
  const pick = ready.candidates[2];
  await expect(
    selectCharacterPortrait({
      ...scope,
      name: "副手",
      versionId: pick.versionId,
    })
  ).rejects.toThrow("不属于");
  await expect(
    selectCharacterPortrait({ ...scope, versionId: pick.versionId })
  ).resolves.toMatchObject({
    selected: pick.versionId,
  });
  const story = (await getStoryById(scope.storyId, scope.userId))!;
  expect(storyMemoryMarkdown(story.body)).toContain(
    "已采用人物造型 · 林舟 · 参考图 #" + pick.imageId
  );
  expect(
    visualAssetsFromStory(story).assets[0].versions.map(v => [
      v.status,
      v.references.length,
    ])
  ).toEqual(Array(4).fill(["draft", 1]));
  await generateCharacterPortrait(req);
  expect(provider.submit).toHaveBeenCalledTimes(1);
  await expect(
    readCharacterPortrait({ ...scope, userId: 9999 })
  ).rejects.toThrow("故事不存在");
});
it.each(["unknown", "refused"] as const)(
  "retains %s submissions after reopening without a second purchase",
  async kind => {
    const req = await order();
    if (kind === "unknown")
      provider.submit.mockResolvedValue({
        status: "error",
        submissionUncertain: true,
      });
    await generateCharacterPortrait(req);
    provider.resume.mockResolvedValue({
      status: "error",
      providerConfirmedFailure: true,
      message: "参考图未通过审核",
    });
    await refreshCharacterPortrait(scope);
    expect((await generateCharacterPortrait(req)).status).toBe(
      kind === "unknown" ? "unknown" : "failed"
    );
    const story = (await getStoryById(scope.storyId, scope.userId))!;
    const aggregate = visualAssetsFromStory(story);
    aggregate.operations.push(
      ...Array.from({ length: 105 }, (_, i) => ({
        token: "other-" + i,
        kind: "analyze" as const,
        status: "succeeded" as const,
        createdAt: Date.now() + i,
        updatedAt: Date.now() + i,
      }))
    );
    expect(
      normalizeStoryVisualAssets(aggregate).operations.some(
        o => o.kind === "generate_portrait"
      )
    ).toBe(true);
    expect(provider.submit).toHaveBeenCalledTimes(1);
    expect(provider.resume).toHaveBeenCalledTimes(kind === "unknown" ? 0 : 1);
  }
);
it("a thumbnail preparation or balance failure leaves the person eligible without creating a supplier order", async () => {
  const req = await order();
  provider.thumbnail.mockRejectedValueOnce(Error("缩图不可读"));
  await expect(generateCharacterPortrait(req)).rejects.toThrow("缩图");
  provider.billing.mockReturnValue(true);
  provider.reserve.mockResolvedValue({ outcome: "insufficient_balance" });
  await expect(generateCharacterPortrait(req)).rejects.toThrow("余额不足");
  expect(await readCharacterPortrait(scope)).toMatchObject({ status: "idle" });
  expect(provider.submit).not.toHaveBeenCalled();
});
