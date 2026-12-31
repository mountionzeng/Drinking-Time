import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { ENV } from "../_core/env";
import type { GeneratedImage, ImageSignal } from "../../drizzle/schema";
import {
  canonicalizeShotNo,
  PUBLISHING_COVER_SHOT_NO,
} from "../../shared/imageAsset";
import { materializeImageInput, projectImageAssets } from "./imageAssets";

function image(
  id: number,
  shotNo: string | null,
  overrides: Partial<GeneratedImage> = {}
): GeneratedImage {
  return {
    id,
    projectId: 1,
    storyId: 1,
    userId: 1,
    shotNo,
    shotIdentity: null,
    imageKey: `generated/${id}.png`,
    imageUrl: `/api/images/${id}.png`,
    prompt: `prompt ${id}`,
    generationType: "generate",
    parentImageId: null,
    isCurrent: id === 3,
    maskKey: null,
    createdAt: new Date(`2026-06-13T00:00:0${id}.000Z`),
    ...overrides,
  };
}

function signal(
  id: number,
  imageId: number,
  action: ImageSignal["action"],
  second: number
): ImageSignal {
  return {
    id,
    userId: 1,
    storyId: 1,
    imageId,
    action,
    metadata: null,
    createdAt: new Date(
      `2026-06-13T00:01:${String(second).padStart(2, "0")}.000Z`
    ),
  };
}

describe("canonicalizeShotNo", () => {
  it.each([
    ["2", "SH02"],
    ["02", "SH02"],
    ["SH2", "SH02"],
    ["sh002", "SH02"],
  ])("把 %s 规范成 %s", (input, expected) => {
    expect(canonicalizeShotNo(input)).toBe(expected);
  });

  it("拒绝美术候选和无法识别的展示编号", () => {
    expect(canonicalizeShotNo("ART-R1-1")).toBeNull();
    expect(canonicalizeShotNo("scene-two")).toBeNull();
  });
});

describe("projectImageAssets", () => {
  it("保留手选图和淘汰决定，重渲染结果仍可手动采用", () => {
    const automatic = (imageId: number, second: number) => ({
      ...signal(second, imageId, "swipe_right", second),
      metadata: { source: "generate_for_mobile_auto_select" },
    });
    const images = [image(1, "7"), image(2, "7", { isCurrent: true })];
    const project = (signals: ImageSignal[]) =>
      projectImageAssets({ images, signals, validShotNos: ["7"] });
    const history = [signal(1, 1, "swipe_right", 1), automatic(2, 2),
      signal(3, 1, "edit_start", 3), automatic(1, 4)];
    expect(project(history).find(a => a.isPrimary)?.id).toBe(1);
    expect(project(history).find(a => a.id === 2)).toMatchObject({status:"pending",selectionSource:"none"});
    expect(project([automatic(2, 2)]).find(a => a.isPrimary)).toMatchObject({id:2,status:"pending",selectionSource:"none"});
    expect(project([...history, signal(5, 2, "swipe_right", 5)]).find(a => a.isPrimary)?.id).toBe(2);
    expect(project([signal(1, 2, "swipe_left", 1), automatic(2, 2)]).find(a => a.id === 2)?.status).toBe("rejected");
  });

  it("最近一次明确收下的图片是唯一主图，更新但未确认的版本保持 pending", () => {
    const assets = projectImageAssets({
      images: [
        image(1, "2", { isCurrent: false }),
        image(2, "SH02", { isCurrent: false }),
        image(3, "SH2", { isCurrent: true }),
      ],
      signals: [signal(1, 1, "swipe_right", 1), signal(2, 2, "swipe_right", 2)],
      validShotNos: ["SH02"],
    });

    expect(assets.find(asset => asset.id === 2)).toMatchObject({
      canonicalShotNo: "SH02",
      status: "selected",
      isPrimary: true,
      selectionSource: "explicit",
    });
    expect(assets.find(asset => asset.id === 1)).toMatchObject({
      status: "selected",
      isPrimary: false,
    });
    expect(assets.find(asset => asset.id === 3)).toMatchObject({
      status: "pending",
      isPrimary: false,
    });
  });

  it("淘汰信号阻止旧 isCurrent 被当成主图", () => {
    const assets = projectImageAssets({
      images: [image(3, "SH02", { isCurrent: true })],
      signals: [signal(1, 3, "swipe_left", 1)],
      validShotNos: ["SH02"],
    });

    expect(assets[0]).toMatchObject({
      status: "rejected",
      isPrimary: false,
      selectionSource: "none",
    });
  });

  it("同一秒内重新采用旧图，按采用事件顺序恢复该图", () => {
    const assets = projectImageAssets({
      images:[image(1, "2"), image(2, "2")],
      signals:[signal(7, 1, "swipe_right", 1), signal(6, 2, "swipe_right", 1)],
      validShotNos:["2"],
    });
    expect(assets.find(a=>a.isPrimary)?.id).toBe(1);
  });

  it("完全没有选择信号时才用 isCurrent 兼容旧主图", () => {
    const assets = projectImageAssets({
      images: [
        image(1, "SH01", { isCurrent: false }),
        image(2, "1", { isCurrent: true }),
      ],
      signals: [],
      validShotNos: ["SH01"],
    });

    expect(assets.find(asset => asset.id === 2)).toMatchObject({
      isPrimary: true,
      selectionSource: "legacy",
    });
  });

  it("删除当前版本后回退到最新的剩余图片", () => {
    const assets = projectImageAssets({
      images: [
        image(1, "SH01", { isCurrent: false }),
        image(2, "SH01", { isCurrent: false }),
      ],
      signals: [],
      validShotNos: ["SH01"],
    });

    expect(assets.find(asset => asset.id === 2)).toMatchObject({
      isPrimary: true,
      selectionSource: "legacy",
    });
  });

  it("把美术依据、待归属和文件缺失状态保留在投影里", () => {
    const assets = projectImageAssets({
      images: [image(1, "ART-R1-1"), image(2, null), image(3, "7")],
      signals: [],
      validShotNos: ["SH01"],
      availabilityByImageId: new Map([[2, "missing"]]),
    });

    expect(assets.find(asset => asset.id === 1)).toMatchObject({
      kind: "style_reference",
      assignment: "style_reference",
    });
    expect(assets.find(asset => asset.id === 2)).toMatchObject({
      assignment: "unassigned",
      availability: "missing",
    });
    expect(assets.find(asset => asset.id === 3)).toMatchObject({
      canonicalShotNo: "SH07",
      assignment: "unassigned",
    });
  });

  it("在数字镜号解析前识别发布封面，并隔离出分镜素材", () => {
    const assets = projectImageAssets({
      images: [image(1, PUBLISHING_COVER_SHOT_NO)],
      signals: [],
      validShotNos: ["SH01"],
    });

    expect(assets[0]).toMatchObject({
      rawShotNo: PUBLISHING_COVER_SHOT_NO,
      canonicalShotNo: null,
      kind: "publishing_cover",
      assignment: "publishing_cover",
      isPrimary: false,
    });
  });

  it("以激活 Storyboard 版本的正式封面 assetId 为权威，即使旧行仍是 SH01", () => {
    const assets = projectImageAssets({
      images: [
        image(4, "SH01", {
          shotIdentity: "publishing-cover-opening",
        }),
      ],
      signals: [],
      validShotNos: ["SH01"],
      validShotIdentities: ["publishing-shot-1"],
      publishingCoverAssetId: 4,
    });

    expect(assets[0]).toMatchObject({
      kind: "publishing_cover",
      assignment: "publishing_cover",
      shotIdentity: "publishing-cover-opening",
      isPrimary: false,
    });
  });

  // U2/AE5：单图循环——出第1张划走→第2张划走→第3张收下。被划走的进历史不消失，
  // 收下那张成为唯一主图。这是「划走再来、直到满意」依赖的数据层契约。
  it("Covers AE5：连续划走两张、收下第三张 → 前两张 rejected 留历史，第三张唯一主图", () => {
    const assets = projectImageAssets({
      images: [
        image(1, "SH02", { isCurrent: false }),
        image(2, "SH02", { isCurrent: false }),
        image(3, "SH02", { isCurrent: true }),
      ],
      signals: [
        signal(1, 1, "swipe_left", 1), // 第1张划走
        signal(2, 2, "swipe_left", 2), // 第2张划走
        signal(3, 3, "swipe_right", 3), // 第3张收下
      ],
      validShotNos: ["SH02"],
    });

    // 被划走的两张：rejected，仍在投影里（进历史、不直接消失）
    expect(assets.find(asset => asset.id === 1)).toMatchObject({
      status: "rejected",
      isPrimary: false,
    });
    expect(assets.find(asset => asset.id === 2)).toMatchObject({
      status: "rejected",
      isPrimary: false,
    });
    // 收下那张：唯一主图
    expect(assets.find(asset => asset.id === 3)).toMatchObject({
      status: "selected",
      isPrimary: true,
      selectionSource: "explicit",
    });
    expect(assets.filter(asset => asset.isPrimary)).toHaveLength(1);
    // 历史完整：三张都还在
    expect(
      assets.filter(asset => asset.canonicalShotNo === "SH02")
    ).toHaveLength(3);
  });

  it("优先按稳定镜头身份分组，避免同展示编号的旧图抢占新镜头主图", () => {
    const assets = projectImageAssets({
      images: [
        image(1, "SH06", { shotIdentity: "legacy-sh06-old", isCurrent: true }),
        image(2, "SH06", { shotIdentity: "legacy-sh06-new", isCurrent: true }),
      ],
      signals: [signal(1, 2, "swipe_right", 1)],
      validShotNos: ["SH06"],
      validShotIdentities: ["legacy-sh06-new"],
    });

    expect(assets.find(asset => asset.id === 1)).toMatchObject({
      assignment: "unassigned",
      isPrimary: false,
      shotIdentity: "legacy-sh06-old",
    });
    expect(assets.find(asset => asset.id === 2)).toMatchObject({
      assignment: "shot",
      isPrimary: true,
      shotIdentity: "legacy-sh06-new",
    });
    expect(assets.filter(asset => asset.isPrimary)).toHaveLength(1);
  });
});

describe("materializeImageInput compression", () => {
  it("keeps original PNG bytes by default and compresses large PNGs when maxUploadEdge is set", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "dt-img-opt-"));
    const prevDir = ENV.localImageDir;
    ENV.localImageDir = tmpDir;
    try {
      const width = 1024;
      const height = 1024;
      const noise = randomBytes(width * height * 3);
      const pngPath = path.join(tmpDir, "big.png");
      await sharp(noise, { raw: { width, height, channels: 3 } })
        .png()
        .toFile(pngPath);

      const raw = await materializeImageInput("/api/images/big.png");
      expect(raw.startsWith("data:image/png;base64,")).toBe(true);

      const compressed = await materializeImageInput("/api/images/big.png", undefined, {
        maxUploadEdge: 512,
        jpegQuality: 80,
        compressThresholdBytes: 1000,
      });
      expect(compressed.startsWith("data:image/jpeg;base64,")).toBe(true);
      expect(compressed.length).toBeLessThan(raw.length);
    } finally {
      ENV.localImageDir = prevDir;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
