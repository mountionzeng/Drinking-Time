import { describe, expect, it } from "vitest";
import {
  analyzeFrameSpatialIntent,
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

  it("detects ensemble wide framing rebuild and parapet downward distance/scale rules", () => {
    const frame1 = extractSpatialRelationsGuidance(
      "我觉得这张图本身是不错的，但是可以把场景拉的更广一点，不要显示一个人的动作要显示大家都在战斗的动作"
    );
    expect(frame1.intent.recomposeRequired).toBe(true);
    expect(frame1.intent.widerFraming).toBe(true);
    expect(frame1.intent.forbidSingleForegroundHero).toBe(true);
    expect(frame1.intent.ensembleAction).toBe(true);
    expect(frame1.intent.overrideShotType).toBe("全景/远景");
    expect(frame1.intent.highAngleDownward).toBe(false);
    expect(frame1.intent.exclusions).toContain("显示一个人的动作");
    expect(frame1.summaryLines.some(l => l.includes("主体与构图覆写"))).toBe(true);
    expect(frame1.promptDirectives.some(d => d.includes("COMPOSITION REBUILD"))).toBe(true);

    const frame2 = extractSpatialRelationsGuidance(
      "这张图改成以城头向下望的视角，主要特写士兵喊话的场景"
    );
    expect(frame2.intent.recomposeRequired).toBe(true);
    expect(frame2.intent.perspectiveChange).toBe(true);
    expect(frame2.intent.highAngleDownward).toBe(true);
    expect(frame2.intent.closeUpRequested).toBe(true);
    expect(frame2.intent.hasDistanceScaleRule).toBe(true);
    expect(frame2.intent.overrideShotType).toBe("高处长焦俯拍（保留纵深与真实距离）");
    expect(frame2.summaryLines.some(l => l.includes("8–12 米"))).toBe(true);
    expect(frame2.promptDirectives.some(d => d.includes("15–35m"))).toBe(true);

    const normalEdit = analyzeFrameSpatialIntent("把背景的天空颜色调暖一点");
    expect(normalEdit.recomposeRequired).toBe(false);
    expect(normalEdit.hasDistanceScaleRule).toBe(false);
    expect(normalEdit.overrideShotType).toBeUndefined();
  });

  it("applies story-agnostic spatial rules to modern rooftop and everyday distance scenes", () => {
    const modern = extractSpatialRelationsGuidance(
      "女孩站在五楼天台向下望，特写楼下街面拿着雨伞朝楼上挥手的男孩"
    );
    expect(modern.intent.recomposeRequired).toBe(true);
    expect(modern.intent.highAngleDownward).toBe(true);
    expect(modern.intent.closeUpRequested).toBe(true);
    expect(modern.hasDirectedAction).toBe(true);
    expect(modern.summaryLines.some(l => l.includes("多层建筑/地形高度落差"))).toBe(true);
    expect(modern.summaryLines.some(l => l.includes("人-物接触"))).toBe(true);
    expect(modern.summaryLines.some(l => l.includes("城墙"))).toBe(false);
    expect(modern.promptDirectives.some(d => d.includes("8–12m wall"))).toBe(false);

    const streetDistance = extractSpatialRelationsGuidance(
      "两人隔着宽阔马路保持距离对望，左边的人端着咖啡朝对面招手"
    );
    expect(streetDistance.intent.hasDistanceScaleRule).toBe(true);
    expect(streetDistance.hasDirectedAction).toBe(true);
    expect(streetDistance.summaryLines.some(l => l.includes("物理距离与纵深"))).toBe(true);
    expect(streetDistance.summaryLines.some(l => l.includes("人-物接触"))).toBe(true);
    expect(streetDistance.promptDirectives.some(d => d.includes("Physical distance constraint"))).toBe(true);
  });
});
