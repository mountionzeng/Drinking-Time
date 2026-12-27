import { describe, expect, it } from "vitest";
import {
  buildCharacterContinuityBlock,
  collectStoryCharacterPortraitIds,
  extractPortraitVisualSummary,
  formatStoryWorldContinuityBlock,
  midjourneyEraNegativeTerms,
  resolveStoryWorldContinuity,
  withCharacterContinuityPrompt,
} from "./characterContinuity";

describe("characterContinuity", () => {
  it("builds a stable character bible from story characters", () => {
    const prompt = withCharacterContinuityPrompt("主角走进雨夜", {
      characters: [
        { name: "小林", role: "主角", oneLiner: "短发，深色外套，总是背着旧包" },
      ],
    });

    expect(prompt).toContain("Character continuity across all generated shots");
    expect(prompt).toContain("小林, 主角: 短发，深色外套，总是背着旧包");
    expect(prompt).toContain("Preserve face shape");
    expect(prompt).toContain("hairstyle");
    expect(prompt).toContain("outfit silhouette");
  });

  it("uses the character reference image as identity source when present", () => {
    const block = buildCharacterContinuityBlock({
      body: { characters: [] },
      hasCharacterReference: true,
    });

    expect(block).toContain("story character reference image");
    expect(block).toContain("source of truth");
  });

  it("does not add a block when the story has no character signal", () => {
    expect(withCharacterContinuityPrompt("雨后的空巷", { characters: [] })).toBe("雨后的空巷");
  });

  it("keeps empty-scene prompts from inventing the recurring person", () => {
    const prompt = withCharacterContinuityPrompt(
      "雨后的空巷",
      { characters: [{ name: "小林", role: "主角", oneLiner: "短发" }] },
      {
        sceneAnalysis: {
          subjectDescription: "雨后的空巷",
          isPerson: false,
          recurringCharacter: null,
          action: "积水反射路灯",
          emotion: "清冷",
          keyElements: ["空巷", "积水"],
          needsCharacterAnchor: false,
          confidence: 80,
        },
      }
    );

    expect(prompt).toContain("do not introduce the recurring person");
  });

  it("inherits confirmed cast beyond index 3 and historical setting even when prompt omits names", () => {
    const manchengBody = {
      characters: [
        { name: "通讯员", role: "1945年冀中满城，负责向城内送通牒的通讯员", oneLiner: "" },
        { name: "伪军", role: "1945年冀中满城，驻守县城、拒绝通牒的伪警备团士兵", oneLiner: "" },
        { name: "担架员", role: "", oneLiner: "" },
        {
          name: "战士",
          role: "红军战士",
          oneLiner: "共用装束：软布短檐帽，灰色粗布有领军上衣，门襟纽扣、胸袋、腰带，宽裤，绑腿。",
          confirmedAt: 1796384074460,
          outfitReference: { imageId: 2515, offset: 38 },
        },
        { name: "黄甫俊", role: "新二团团长", oneLiner: "脸型略方长，眉线平" },
        { name: "彭正谟", role: "负责副攻", oneLiner: "颧线清楚", identityImageId: 2456, confirmedAt: 1 },
      ],
      shots: [
        { shotNo: 9, subject: "西城墙下战士仰望喊话" },
        { shotNo: 10, subject: "西北城角终于举起了白旗。守军用绳子，从墙头送下来四十多支步枪。" },
      ],
    };

    const continuity = resolveStoryWorldContinuity({
      body: manchengBody,
      shotNo: 10,
      shot: manchengBody.shots[1],
      explicitInstruction: "图1图2 我希望是第二张图的视角，但是细节的刻画以及颜色参考第一张图",
    });

    expect(continuity.charactersOverridden).toBe(false);
    expect(continuity.sceneOverridden).toBe(false);
    expect(continuity.historicalEra).toBe(true);
    expect(continuity.characters.some(c => c.name === "战士")).toBe(true);
    expect(continuity.characters.some(c => c.name === "伪军")).toBe(true);
    expect(continuity.eraAndSetting.some(t => t.includes("1945年冀中满城"))).toBe(true);

    const instructionBlock = formatStoryWorldContinuityBlock(continuity, "instruction");
    expect(instructionBlock).toContain("【全片人物与场景默认继承");
    expect(instructionBlock).toContain("软布短檐帽");
    expect(instructionBlock).toContain("1945年冀中满城");

    const mjBlock = formatStoryWorldContinuityBlock(continuity, "midjourney");
    expect(mjBlock).toContain("1945年冀中满城");
    expect(mjBlock).toContain("软布短檐帽");
    expect(mjBlock).not.toContain("【");
    expect(midjourneyEraNegativeTerms(continuity)).toEqual([
      "modern clothing",
      "contemporary buildings",
      "sci-fi",
      "cyborg",
      "futuristic armor",
    ]);
  });

  it("drops inherited cast and era when user explicitly switches to a different scene or character", () => {
    const manchengBody = {
      characters: [
        { name: "伪军", role: "1945年冀中满城，伪警备团士兵", oneLiner: "灰色旧军服" },
        { name: "战士", role: "红军战士", oneLiner: "软布短檐帽", confirmedAt: 1 },
      ],
      shots: [{ shotNo: 10, subject: "西北城角白旗" }],
    };

    const switched = resolveStoryWorldContinuity({
      body: manchengBody,
      shotNo: 10,
      shot: manchengBody.shots[0],
      explicitInstruction: "换场景，现代办公室里的陌生白领正在看窗外",
    });

    expect(switched.sceneOverridden).toBe(true);
    expect(switched.charactersOverridden).toBe(true);
    expect(switched.historicalEra).toBe(false);
    expect(formatStoryWorldContinuityBlock(switched, "instruction")).toBe("");
    expect(midjourneyEraNegativeTerms(switched)).toEqual([]);
  });

  it("extracts visualAsset portraitVersionId and portrait prompt fallbacks and separates opposing roles", () => {
    const body = {
      characters: [
        { name: "伪军", role: "1945年冀中满城，伪警备团士兵", oneLiner: "" },
        {
          name: "战士",
          role: "红军战士",
          oneLiner: "共用装束：软布短檐帽，灰色粗布有领军上衣。",
          confirmedAt: 1,
          outfitReference: { imageId: 2515, offset: 38 },
        },
      ],
      visualAssets: {
        assets: [
          {
            kind: "character",
            name: "伪军",
            portraitVersionId: "v2",
            versions: [
              { id: "v1", status: "draft", references: [{ imageId: 2430, role: "character-identity" }], fixedFacts: { face: "", hair: "", outfit: "", accessories: [] } },
              { id: "v2", status: "draft", references: [{ imageId: 2431, role: "character-identity" }], fixedFacts: { face: "", hair: "", outfit: "", accessories: [] } },
            ],
          },
          {
            kind: "character",
            name: "守军",
            portraitVersionId: "v1",
            versions: [
              { id: "v1", status: "draft", references: [{ imageId: 2444, role: "character-identity" }], fixedFacts: { face: "", hair: "", outfit: "", accessories: [] } },
            ],
          },
        ],
      },
      shots: [
        { shotNo: 10, subject: "西北城角终于举起了白旗。守军用绳子从墙头送下步枪，墙下战士接应。" },
      ],
    };

    expect(collectStoryCharacterPortraitIds(body)).toEqual([2515, 2431, 2444]);
    expect(
      extractPortraitVisualSummary(
        "成年中国男子，旧卡其色立领警备团制服，软檐军帽，眉头微蹙。\n伪军，1945年冀中满城\n单人定妆半身像"
      )
    ).toBe("成年中国男子，旧卡其色立领警备团制服，软檐军帽，眉头微蹙。");

    const continuity = resolveStoryWorldContinuity({
      body,
      shotNo: 10,
      shot: body.shots[0],
      portraitDescriptions: {
        2431: "成年中国男子，旧卡其色立领警备团制服，软檐军帽，眉头微蹙。\n伪军，1945年冀中满城\n单人定妆半身像",
        2444: "创作另一位人物「守军」的单人造型。图1提供帽子和衣服的款式、配色与质地。\n守军\n单人定妆胸像",
      },
    });

    const puppet = continuity.characters.find(c => c.name === "伪军");
    const garrison = continuity.characters.find(c => c.name === "守军");
    const soldier = continuity.characters.find(c => c.name === "战士");
    expect(puppet).toMatchObject({ portraitImageId: 2431, matchedInShot: true });
    expect(puppet?.fixedFactsSummary).toContain("旧卡其色立领警备团制服");
    expect(garrison).toMatchObject({ portraitImageId: 2444, matchedInShot: true });
    expect(soldier).toMatchObject({ portraitImageId: 2515, matchedInShot: true });

    const block = formatStoryWorldContinuityBlock(continuity, "instruction");
    expect(block).toContain("旧卡其色立领警备团制服");
    expect(block).toContain("软布短檐帽");
    expect(block).toContain("角色身份与空间分区定位");
  });

  it("restricts character matching to explicit user mentions in strictUserMentionsOnly mode", () => {
    const body = {
      characters: [
        { name: "通讯员", role: "1945年冀中满城，负责向城内送通牒的通讯员", oneLiner: "灰蓝粗布短军装", portraitImageId: 2430, confirmedAt: 1 },
        { name: "伪军", role: "1945年冀中满城，伪警备团士兵", oneLiner: "旧卡其色立领警备团制服", identityImageId: 2431, confirmedAt: 1 },
        { name: "担架员", role: "担架员", oneLiner: "灰军装" },
      ],
      shots: [{ shotNo: 1, dialogue: "一封通牒送上去，被城头挥手挡了回来。" }],
    };

    const unmentioned = resolveStoryWorldContinuity({
      body,
      shotNo: 1,
      shot: body.shots[0],
      explicitInstruction: "图1 这张图特写人物手上的信件。",
      strictUserMentionsOnly: true,
    });
    expect(unmentioned.characters).toEqual([]);
    expect(unmentioned.eraAndSetting).toEqual([]);
    expect(formatStoryWorldContinuityBlock(unmentioned, "instruction")).toBe("");

    const mentioned = resolveStoryWorldContinuity({
      body,
      shotNo: 1,
      shot: body.shots[0],
      explicitInstruction: "把城头伪军帽型改回盔式帽",
      strictUserMentionsOnly: true,
    });
    expect(mentioned.characters.map(c => c.name)).toEqual(["伪军"]);
    expect(mentioned.eraAndSetting).toEqual([]);
  });
});
