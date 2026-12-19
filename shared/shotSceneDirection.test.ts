import { describe, expect, it } from "vitest";
import {
  extractSpatialRelationsGuidance,
  formatSpatialRelationsBlock,
  latestShotSceneIssues,
  sceneLayoutSchema,
  sceneLayoutText,
  SPATIAL_RELATIONS_MARKER,
} from "./shotSceneDirection";
import { extractImageFrameDescription } from "./storyArcTimeline";

describe("shotSceneDirection spatial relations & facing", () => {
  it("detects directed actions toward a named target and elevation constraints", () => {
    const result = extractSpatialRelationsGuidance(
      "西城墙下，战士们一边打，一边朝城头喊话，右下两人抬着担架。"
    );
    expect(result.hasDirectedAction).toBe(true);
    expect(result.summaryLines.some(line => line.includes("朝城头喊话"))).toBe(true);
    expect(result.summaryLines.some(line => line.includes("高低空间关系"))).toBe(true);
    expect(result.summaryLines.some(line => line.includes("人-物接触"))).toBe(true);
    expect(result.promptDirectives.some(d => d.includes('NEVER turn the actor\'s back'))).toBe(true);
  });

  it("formats compact spatial block combining manual notes and auto rules", () => {
    const block = formatSpatialRelationsBlock({
      userSpatialNote: "前景战士侧背对镜头，面向后方高处城头喊话。",
      sourceText: "西城墙下，战士们朝城头喊话。",
    });
    expect(block).toContain(SPATIAL_RELATIONS_MARKER);
    expect(block).toContain("已确认调度：前景战士侧背对镜头");
    expect(block).toContain("朝城头喊话");
  });

  it("parses facing, relations and orientationIssues while excluding issues from rendered layout text", () => {
    const parsed = sceneLayoutSchema.parse({
      observed: "前景战士背对城墙朝右侧喊话",
      people: [
        {
          role: "喊话战士",
          count: "1人",
          clothing: "灰军装",
          position: "城墙下前景",
          facing: "面朝后方高处城头，侧背对镜头",
          action: "举手喊话",
          target: "城头守军",
          gaze: "抬头盯向城头",
        },
      ],
      objects: [{ name: "城墙城垛", position: "画面中后景高处" }],
      relations: [
        {
          subject: "喊话战士",
          relation: "面向并抬头喊话",
          object: "城头守军",
          note: "禁止背对城墙",
        },
      ],
      orientationIssues: ["原图喊话战士背对城墙朝右侧喊，与目标城头方向相反"],
      omit: [],
      uncertain: [],
    });

    const rendered = sceneLayoutText(parsed);
    expect(rendered).toContain("朝向：面朝后方高处城头，侧背对镜头");
    expect(rendered).toContain("关系：喊话战士 → 面向并抬头喊话 → 城头守军（禁止背对城墙）");
    expect(rendered).not.toContain("与目标城头方向相反");

    const issues = latestShotSceneIssues(
      {
        shotSceneDirections: [
          {
            stableShotId: "sh09",
            reading: { key: "k", attempt: "a", startedAt: 1, status: "ready", layout: parsed },
          },
        ],
      },
      { stableShotId: "sh09" }
    );
    expect(issues).toEqual(["原图喊话战士背对城墙朝右侧喊，与目标城头方向相反"]);
  });

  it("strips spatial relations block when extracting clean image frame description", () => {
    const raw = [
      "图1 喊话战士抬头面向城头",
      "",
      SPATIAL_RELATIONS_MARKER,
      "已确认调度：前景战士侧背对镜头",
      "",
      "参考图片按图1至图1的顺序提供，仅使用描述中要求的内容。",
    ].join("\n");
    expect(extractImageFrameDescription(raw)).toBe("图1 喊话战士抬头面向城头");
  });
});
