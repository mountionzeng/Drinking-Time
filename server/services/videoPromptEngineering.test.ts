import { describe, expect, it } from "vitest";
import { analyzeCreationEmotion } from "../../shared/creationEmotion";
import { storyVideoContext } from "./videoShotContext";

import {
  adaptStartEndApprovedPrompt,
  compileMjVideoProviderPrompt,
  compileStartEndSpatialDirective,
  compileViduSinglePrompt,
  compileVideoPromptEngineering,
  finalizeVideoPromptEngineering,
  sanitizeStartEndUserPrompt,
  VIDEO_PROMPT_ENGINEERING_VERSION,
} from "./videoPromptEngineering";

describe("videoPromptEngineering", () => {
  it("uses corrected story and shot pacing while keeping the cut outside the generated clip", () => {
    const revision = (n: number, scope: {kind: "story"} | {kind: "shot"; id: string}, raw: string) => ({
      revision: n, scope, intent: { raw }, reading: analyzeCreationEmotion(raw),
      userId: 1, createdAt: "2026-12-02T00:00:00.000Z",
    });
    const context = storyVideoContext({
      creationEmotion: { schemaVersion: 1, revision: 4, history: [
        revision(1, {kind: "story"}, "先沉住气，后面才明白"),
        revision(2, {kind: "shot", id: "inside"}, "在屋里多留一拍"),
        revision(3, {kind: "shot", id: "outside"}, "另一个镜头的私有节拍"),
        revision(4, {kind: "shot", id: "inside"}, "听完就切，把停留给门外"),
      ] },
      shots: [
        { stableShotId: "inside", cameraMove: "固定机位", videoEnd: "靠门的人欠身听完", transitionIntent: "下一条才切出屋子" },
        { stableShotId: "outside", action: "门外有人抬担架" },
      ],
    }, "inside", 1);
    const prompt = compileVideoPromptEngineering({ ...context, shotNo: 1, draftPrompt: "", fallbackPrompt: "" });
    expect(context.nextShot?.action).toBe("门外有人抬担架");
    expect(prompt.narrativeBeat).toContain("先沉住气，后面才明白");
    expect(prompt.narrativeBeat).toContain("听完就切，把停留给门外");
    expect(prompt.narrativeBeat).not.toMatch(/在屋里多留一拍|另一个镜头的私有节拍/);
    expect(prompt.narrativeBeat).toContain("两条视频之间的剪辑意图");
    expect(prompt.continuityOut).toContain("靠门的人欠身听完");
    expect(prompt.threeBeatMotion).not.toContain("下一条才切出屋子");
    expect(prompt.cameraPlan).toContain("固定机位");
    expect(compileViduSinglePrompt(prompt)).toContain("先沉住气，后面才明白");
    expect(compileViduSinglePrompt(prompt)).not.toMatch(/下一条才切出屋子|听完就切/);
  });

  it("turns the editor intent and neighboring shots into one causal prompt package", () => {
    const engineering = compileVideoPromptEngineering({
      shotNo: 9,
      cueCode: "0201",
      draftPrompt: "旧方案：人物不动，相机缓慢推进",
      fallbackPrompt: "旧方案：人物不动，相机缓慢推进",
      subtitle: "他们会用虚无的标准，把我吞掉。",
      previousShot: {
        videoEnd: "上一镜以眼睛特写停住",
        transitionOut: "眼睛扫黑",
      },
      currentShot: {
        action: "女主在黑暗中撑开一个属于自己的空间",
        performance: "双臂真实发力，髋部和重心先移动",
        environmentMotion: "她接触边界后，红黑空间才向两侧展开",
        cameraMove: "摄影机沿中轴快速后撤",
        videoEnd: "空间完全撑开后收稳",
        transitionOut: "红色硬边切入下一镜",
        videoPrompt: "用户最新要求：空间必须由女主发力撑开",
        negativePrompt: "不要添加其他画面元素",
      },
      nextShot: { videoStart: "白纸从下方铺满画面" },
    });

    expect(engineering.version).toBe(VIDEO_PROMPT_ENGINEERING_VERSION);
    expect(engineering.editorHardConstraints).toContain(
      "女主在黑暗中撑开一个属于自己的空间"
    );
    expect(engineering.editorHardConstraints).toContain(
      "用户最新要求：空间必须由女主发力撑开"
    );
    expect(engineering.continuityIn).toContain("眼睛扫黑");
    expect(engineering.continuityOut).toContain("红色硬边切入下一镜");
    expect(engineering.continuityOut).toContain("白纸从下方铺满画面");
    expect(engineering.threeBeatMotion).toContain("空间完全撑开后收稳");
    expect(engineering.threeBeatMotion).not.toContain("白纸");
    expect(engineering.finalPrompt).not.toMatch(/白纸|眼睛扫黑|红色硬边切入下一镜/);
    expect(compileMjVideoProviderPrompt(engineering)).not.toContain("白纸");
    expect(compileViduSinglePrompt(engineering)).not.toContain("白纸");
    expect(engineering.threeBeatMotion).toContain("起势 0-25%");
    expect(engineering.threeBeatMotion).toContain("重心");
    expect(engineering.threeBeatMotion).toContain("环境才回应");
    expect(engineering.cameraPlan).toContain("短滑轨或小型摄影车");
    expect(engineering.finalPrompt).toContain("Editor hard constraints");
    expect(engineering.finalPrompt).toContain("Treat the supplied source frames");
    expect(engineering.fingerprint).toHaveLength(24);
  });

  it("keeps the editor constraint when a visual director adds its own prose", () => {
    const base = compileVideoPromptEngineering({
      shotNo: 9,
      cueCode: "0201",
      draftPrompt: "女主撑开空间",
      fallbackPrompt: "女主撑开空间",
      currentShot: { action: "女主必须从黑暗中撑开自己的空间" },
    });
    const directed = finalizeVideoPromptEngineering(
      base,
      "The camera moves through the opening as the subject shifts her weight.",
      "vision-directed"
    );

    expect(directed.finalPrompt).toContain(
      "女主必须从黑暗中撑开自己的空间"
    );
    expect(directed.source).toBe("vision-directed");
  });

  it.each([
    { intent: "读清听者停顿时的眼神", shotType: "听者面部特写", cameraHeight: "与坐着的听者视线齐平" },
    { intent: "读清桌边的人与门口的距离", shotType: "保留桌边和门口的中远景", cameraHeight: "立姿胸口高度" },
  ])("retains the author's framing when the shot is meant to $intent", ({ intent, shotType, cameraHeight }) => {
    const base = compileVideoPromptEngineering({
      shotNo: 1,
      draftPrompt: "",
      fallbackPrompt: "",
      currentShot: { action: "听者坐在门边", intent, shotType, cameraHeight },
    });
    const directed = finalizeVideoPromptEngineering(base, "The camera holds as the seated listener pauses.", "vision-directed");
    expect(base.cameraPlan).toContain(shotType);
    expect(base.cameraPlan).toContain(cameraHeight);
    expect(compileViduSinglePrompt(base)).toContain(shotType);
    expect(directed.finalPrompt).toContain(`景别：${shotType}`);
    expect(directed.finalPrompt).toContain(`机位高度：${cameraHeight}`);
    expect(compileMjVideoProviderPrompt(directed)).toContain(`FRAMING: 景别：${shotType}`);
    const approved = finalizeVideoPromptEngineering(base, "Frame the seated listener in a medium shot.", "editor-approved");
    expect(compileMjVideoProviderPrompt(approved)).not.toContain("FRAMING:");
  });

  it("keeps a vision-classified material lock at the very front of the final prompt", () => {
    const base = compileVideoPromptEngineering({
      shotNo: 3,
      cueCode: "0303",
      draftPrompt: "女主从红黑画面中向前探身",
      fallbackPrompt: "女主从红黑画面中向前探身",
      currentShot: {
        action: "女主向前探身",
        cameraMove: "锁定机位",
      },
    });
    const directed = finalizeVideoPromptEngineering(
      base,
      [
        "MATERIAL LOCK: oil-painting on woven canvas; preserve layered impasto brushstrokes, pigment thickness and dry-brush edges in every frame; avoid photorealism, CGI smoothing and texture flicker.",
        "The woman shifts her weight forward, then the locked camera settles with her.",
      ].join("\n"),
      "vision-directed"
    );

    expect(directed.finalPrompt).toMatch(/^MATERIAL LOCK:/);
    expect(directed.finalPrompt).toContain("女主向前探身");
    expect(directed.finalPrompt).toContain("The woman shifts her weight");
  });

  it("recompiles when the user changes the front-end video requirement", () => {
    const baseInput = {
      shotNo: 9,
      cueCode: "0201",
      draftPrompt: "表格生成包",
      fallbackPrompt: "旧备用方案",
      currentShot: {
        action: "女主在黑暗中撑开空间",
        performance: "双臂真实发力",
        cameraMove: "相机沿中轴后撤",
      },
    };
    const before = compileVideoPromptEngineering({
      ...baseInput,
      currentShot: {
        ...baseInput.currentShot,
        videoPrompt: "旧要求：缓慢展开",
      },
    });
    const after = compileVideoPromptEngineering({
      ...baseInput,
      currentShot: {
        ...baseInput.currentShot,
        videoPrompt: "最新要求：空间瞬间撑开，相机快速后撤",
      },
    });

    expect(after.userRequirement).toBe(
      "最新要求：空间瞬间撑开，相机快速后撤"
    );
    expect(after.editorHardConstraints).toContain(
      "最新要求：空间瞬间撑开，相机快速后撤"
    );
    expect(after.editorHardConstraints).not.toContain("旧要求：缓慢展开");
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });

  it("packs material, the latest user requirement and directed motion into the MJ payload limit", () => {
    const base = compileVideoPromptEngineering({
      shotNo: 9,
      cueCode: "0201",
      draftPrompt: "表格生成包",
      fallbackPrompt: "备用方案",
      currentShot: {
        action: "女主在黑暗中撑开空间",
        cameraMove: "相机沿中轴快速后撤",
        videoPrompt: "最新要求：空间瞬间撑开，相机快速后撤",
        materialTexture: "红黑厚涂油画，粗粝画布纹理",
      },
    });
    const directed = finalizeVideoPromptEngineering(
      base,
      "The woman braces both arms against the darkness, shifts her weight, and forces the existing red-black walls apart while the camera rapidly dollies backward and settles.",
      "vision-directed"
    );

    const providerPrompt = compileMjVideoProviderPrompt(directed);

    expect(providerPrompt.length).toBeLessThanOrEqual(500);
    expect(providerPrompt).toMatch(/^MATERIAL LOCK:/);
    expect(providerPrompt).toContain(
      "最新要求：空间瞬间撑开，相机快速后撤"
    );
    expect(providerPrompt).toContain("The woman braces both arms");
  });

  it("strips raw 图1 图2 meta chatter and UI pacing brackets while adding a unified sky & 3D scene lock for start-end shots", () => {
    const raw =
      "图1 图2 就这两个图片作为前后帧，镜头快速的往后拉 【时间轴情绪与节奏】起势 · 压低蓄势（62/100 · 蓄势）；蓄势推进：动作由静入动、节奏渐紧";
    const cleaned = sanitizeStartEndUserPrompt(raw);
    expect(cleaned).toBe("镜头快速的往后拉");
    expect(cleaned).not.toContain("图1");
    expect(cleaned).not.toContain("前后帧");
    expect(cleaned).not.toContain("【时间轴情绪与节奏】");

    const pullBackLock = compileStartEndSpatialDirective({
      motionText: cleaned,
      hasEndFrame: true,
    });
    expect(pullBackLock).toContain("同一3D实景与统一天空定位");
    expect(pullBackLock).toContain("后撤拉远");
    expect(pullBackLock).toContain("严禁两片天空拼接");

    const pushInLock = compileStartEndSpatialDirective({
      motionText: "镜头缓慢向前推近人物",
      hasEndFrame: true,
    });
    expect(pushInLock).toContain("推进");
    expect(pushInLock).toContain("严禁两片天空拼接");

    expect(
      compileStartEndSpatialDirective({
        motionText: "镜头快速的往后拉",
        hasEndFrame: false,
      })
    ).toBe("");

    const adapted = adaptStartEndApprovedPrompt(raw, { hasEndFrame: true });
    expect(adapted).toContain("镜头快速的往后拉");
    expect(adapted).toContain("同一3D实景与统一天空定位");
    expect(
      adaptStartEndApprovedPrompt(adapted, { hasEndFrame: true }).split(
        "同一3D实景与统一天空定位"
      )
    ).toHaveLength(2);
  });
});
