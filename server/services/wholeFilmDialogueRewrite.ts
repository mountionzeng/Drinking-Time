import { TRPCError } from "@trpc/server";
import { buildStoryArcTimeline } from "../../shared/storyArcTimeline";
import { STORY_TIMELINE_FPS, type StoryTimelineItem } from "../../shared/storyMaterial";
import { buildTimelineLayout } from "../../shared/timelineLayout";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { invokeLLM, type Message } from "../_core/llm";
import { parseJsonLoose } from "../_core/llmJson";
import { getStoryById } from "../repositories/stories";
import { getStoryMaterialState } from "./storyMaterials";

export type WholeFilmDialogueProposal = {
  shotNo: number;
  stableShotId: string;
  title: string;
  durationMs: number;
  oldDialogue: string;
  newDialogue: string;
  changed: boolean;
};

export type DialogueRewriteScope = "segment" | "whole-film";

export type DialogueRewriteFocus = {
  stableShotId?: string;
  shotNo?: number;
  timeSec?: number;
  rangeStartSec?: number;
  rangeEndSec?: number;
  selectedText?: string;
};

export type DialogueRewriteConversationMessage = {
  role: "user" | "assistant";
  content: string;
};

export type DialogueRewriteOption = {
  id: string;
  label: string;
  rationale: string;
  proposals: WholeFilmDialogueProposal[];
};

export type DialogueRewriteShotSnapshot = {
  shotNo: number;
  stableShotId: string;
  title: string;
  durationMs: number;
  startSec: number;
  endSec: number;
  oldDialogue: string;
  subtitleText: string;
  visualNote: string;
  beatLabel: string;
  emotionLabel: string;
};

export type DialogueRewriteResult = {
  summary: string;
  diagnosis: string;
  scope: DialogueRewriteScope;
  focusShotIds: string[];
  options: DialogueRewriteOption[];
  proposals: WholeFilmDialogueProposal[];
};

function expandWindow(
  orderedShots: readonly DialogueRewriteShotSnapshot[],
  seedIndices: number[],
  expandNeighbors: boolean
): string[] {
  const indexSet = new Set<number>();
  for (const idx of seedIndices) {
    if (idx < 0 || idx >= orderedShots.length) continue;
    indexSet.add(idx);
    if (expandNeighbors) {
      if (idx - 1 >= 0) indexSet.add(idx - 1);
      if (idx + 1 < orderedShots.length) indexSet.add(idx + 1);
    }
  }
  return [...indexSet]
    .sort((a, b) => a - b)
    .map(idx => orderedShots[idx].stableShotId);
}

/**
 * Resolves whether a user's dialogue feedback targets a local segment (and its
 * immediate neighbor for smooth bridging) or the entire film.
 */
export function resolveDialogueRewriteScope(input: {
  orderedShots: readonly DialogueRewriteShotSnapshot[];
  instruction: string;
  focus?: DialogueRewriteFocus;
}): { scope: DialogueRewriteScope; focusShotIds: string[] } {
  const { orderedShots, instruction, focus } = input;
  const text = instruction.trim();
  const allIds = orderedShots.map(s => s.stableShotId);
  if (orderedShots.length === 0) {
    return { scope: "whole-film", focusShotIds: [] };
  }

  // Explicit whole-film scope always wins
  if (/全片|整片|所有镜头|整体台词|通篇|从头到尾/.test(text)) {
    return { scope: "whole-film", focusShotIds: allIds };
  }

  const wantsBridge = /承前启后|过渡|衔接|前后|承接/.test(text);

  // Explicit shot numbers (e.g. "第10镜", "第10、11镜", "第10到11镜")
  const shotNoMatches = [...text.matchAll(/第\s*(\d+(?:\s*[、,，\-~到至和与]\s*\d+)*)\s*镜/g)];
  if (shotNoMatches.length > 0) {
    const indices: number[] = [];
    for (const match of shotNoMatches) {
      const expr = match[1];
      const range = /(\d+)\s*[\-~到至]\s*(\d+)/.exec(expr);
      if (range) {
        const start = Math.max(1, Number(range[1]));
        const end = Math.max(start, Number(range[2]));
        for (let no = start; no <= end; no += 1) {
          const idx = orderedShots.findIndex(s => s.shotNo === no);
          if (idx >= 0) indices.push(idx);
        }
      } else {
        for (const numMatch of expr.matchAll(/\d+/g)) {
          const idx = orderedShots.findIndex(s => s.shotNo === Number(numMatch[0]));
          if (idx >= 0) indices.push(idx);
        }
      }
    }
    if (indices.length > 0) {
      return {
        scope: "segment",
        focusShotIds: expandWindow(orderedShots, indices, wantsBridge),
      };
    }
  }

  // Quoted snippet matched against subtitle / dialogue text
  const quoted = [...text.matchAll(/[“「"]([^”」"]{2,80})[”」"]/g)].map(m => m[1].trim());
  const selectedSnippet = focus?.selectedText?.trim();
  const snippets = selectedSnippet ? [...quoted, selectedSnippet] : quoted;
  if (snippets.length > 0) {
    const hitIndices = orderedShots
      .map((s, idx) =>
        snippets.some(
          snippet =>
            (s.subtitleText && s.subtitleText.includes(snippet)) ||
            (s.oldDialogue && s.oldDialogue.includes(snippet))
        )
          ? idx
          : -1
      )
      .filter(idx => idx >= 0);
    if (hitIndices.length > 0) {
      return {
        scope: "segment",
        focusShotIds: expandWindow(orderedShots, hitIndices, true),
      };
    }
  }

  // Explicit ending / opening cues
  if (/结尾|最后|收尾|尾声|结局/.test(text)) {
    const count = Math.min(orderedShots.length, 3);
    const startIdx = Math.max(0, orderedShots.length - count);
    return {
      scope: "segment",
      focusShotIds: orderedShots.slice(startIdx).map(s => s.stableShotId),
    };
  }
  if (/开头|开场|最前面|片头/.test(text)) {
    const count = Math.min(orderedShots.length, 3);
    return {
      scope: "segment",
      focusShotIds: orderedShots.slice(0, count).map(s => s.stableShotId),
    };
  }

  // Local phrasing or active editor focus (selected range / shot / playhead)
  const localPhrasing =
    /这段|这里|这儿|这几句|这一句|此处|承前启后|衔接|过渡/.test(text);
  if (localPhrasing || focus) {
    if (focus?.rangeStartSec != null && focus?.rangeEndSec != null) {
      const start = Math.min(focus.rangeStartSec, focus.rangeEndSec);
      const end = Math.max(focus.rangeStartSec, focus.rangeEndSec);
      const hits = orderedShots
        .map((s, idx) => (s.endSec >= start && s.startSec <= end ? idx : -1))
        .filter(idx => idx >= 0);
      if (hits.length > 0) {
        return {
          scope: "segment",
          focusShotIds: expandWindow(orderedShots, hits, wantsBridge || hits.length === 1),
        };
      }
    }
    if (focus?.stableShotId) {
      const idx = orderedShots.findIndex(s => s.stableShotId === focus.stableShotId);
      if (idx >= 0) {
        const ids = expandWindow(orderedShots, [idx], true).slice(0, 3);
        return { scope: "segment", focusShotIds: ids };
      }
    }
    if (focus?.shotNo != null) {
      const idx = orderedShots.findIndex(s => s.shotNo === focus.shotNo);
      if (idx >= 0) {
        const ids = expandWindow(orderedShots, [idx], true).slice(0, 3);
        return { scope: "segment", focusShotIds: ids };
      }
    }
    if (focus?.timeSec != null && Number.isFinite(focus.timeSec)) {
      const timeSec = focus.timeSec;
      let idx = orderedShots.findIndex(s => timeSec >= s.startSec && timeSec <= s.endSec);
      if (idx < 0) {
        // Fallback to nearest shot
        let bestDist = Number.POSITIVE_INFINITY;
        orderedShots.forEach((s, i) => {
          const dist = Math.min(Math.abs(timeSec - s.startSec), Math.abs(timeSec - s.endSec));
          if (dist < bestDist) {
            bestDist = dist;
            idx = i;
          }
        });
      }
      if (idx >= 0) {
        const ids = expandWindow(orderedShots, [idx], true).slice(0, 3);
        return { scope: "segment", focusShotIds: ids };
      }
    }
    // User said "这段台词" without editor focus: anchor on ending shots with dialogue if tail is long, else whole-film
    if (localPhrasing && orderedShots.length > 3) {
      const startIdx = Math.max(0, orderedShots.length - 2);
      return {
        scope: "segment",
        focusShotIds: orderedShots.slice(startIdx).map(s => s.stableShotId),
      };
    }
  }

  return { scope: "whole-film", focusShotIds: allIds };
}

type RawOptionPayload = {
  id?: string;
  label?: string;
  rationale?: string;
  shots?: Array<{ stableShotId?: string; newDialogue?: string }>;
};

type RawLLMResponse = {
  summary?: string;
  diagnosis?: string;
  options?: RawOptionPayload[];
  shots?: Array<{ stableShotId?: string; newDialogue?: string }>;
};

function buildProposalsFromEdits(
  orderedShots: readonly DialogueRewriteShotSnapshot[],
  edits: ReadonlyArray<{ stableShotId?: string; newDialogue?: string }> | undefined,
  allowedIds: ReadonlySet<string>
): WholeFilmDialogueProposal[] {
  const nextById = new Map<string, string>();
  for (const item of edits ?? []) {
    if (
      item?.stableShotId &&
      typeof item.newDialogue === "string" &&
      allowedIds.has(item.stableShotId)
    ) {
      nextById.set(item.stableShotId, item.newDialogue.trim());
    }
  }
  return orderedShots.map(s => {
    const baseline = s.oldDialogue;
    const newDialogue = nextById.get(s.stableShotId) ?? baseline;
    return {
      shotNo: s.shotNo,
      stableShotId: s.stableShotId,
      title: s.title,
      durationMs: s.durationMs,
      oldDialogue: baseline,
      newDialogue,
      changed: newDialogue !== baseline,
    };
  });
}

export async function proposeWholeFilmDialogue(input: {
  storyId: number;
  userId: number;
  instruction: string;
  focus?: DialogueRewriteFocus;
  conversationContext?: DialogueRewriteConversationMessage[];
}): Promise<DialogueRewriteResult> {
  const story = await getStoryById(input.storyId, input.userId);
  if (!story) {
    throw new TRPCError({ code: "NOT_FOUND", message: "故事不存在" });
  }
  const body = (story.body ?? {}) as Record<string, unknown>;
  const rawShots = Array.isArray(body.shots)
    ? (body.shots as Array<Record<string, unknown>>)
    : [];
  if (!rawShots.length) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "当前故事还没有镜头台词",
    });
  }

  const material = await getStoryMaterialState(input.storyId, input.userId).catch(
    () => null
  );
  const byId = new Map<string, Record<string, unknown>>();
  for (const s of rawShots) {
    const id = String(s.stableShotId ?? s.shotIdentity ?? "");
    if (id) byId.set(id, s);
  }

  const timelineItems = (material?.timeline?.items ?? []) as StoryTimelineItem[];
  const layoutRows = timelineItems.length > 0 ? buildTimelineLayout(timelineItems) : [];
  const layoutById = new Map(layoutRows.map(row => [row.item.stableShotId, row]));

  const subtitleState = normalizeSubtitleState(
    material?.timeline?.extensions?.subtitleTracks
  );
  const allCues = subtitleState.tracks.flatMap(track => track.cues);
  const cuesByShotId = new Map<string, string[]>();
  for (const cue of allCues) {
    if (cue.provenance?.kind === "shot-dialogue" && cue.provenance.stableShotId) {
      const list = cuesByShotId.get(cue.provenance.stableShotId) ?? [];
      if (cue.text.trim()) list.push(cue.text.trim());
      cuesByShotId.set(cue.provenance.stableShotId, list);
    }
  }

  const arcTimeline = buildStoryArcTimeline({
    body,
    timeline: material?.timeline,
    subtitleCues: allCues,
  });
  const arcByShotId = new Map(
    arcTimeline.points.map(point => [point.stableShotId, point])
  );

  const orderedIds =
    layoutRows.length > 0
      ? layoutRows.map(row => row.item.stableShotId)
      : timelineItems.length > 0
        ? timelineItems.map(it => it.stableShotId)
        : rawShots.map(s => String(s.stableShotId ?? s.shotIdentity ?? ""));

  let runningSec = 0;
  const orderedShots: DialogueRewriteShotSnapshot[] = orderedIds
    .map((id, idx) => {
      const s = byId.get(id);
      if (!s) return null;
      const layout = layoutById.get(id);
      const durationMs =
        layout?.item.plannedDurationMs ??
        Number(s.durationMs ?? s.plannedDurationMs ?? 8000);
      const startSec = layout
        ? +(layout.startFrame / STORY_TIMELINE_FPS).toFixed(1)
        : +runningSec.toFixed(1);
      const endSec = layout
        ? +((layout.startFrame + layout.durationFrames) / STORY_TIMELINE_FPS).toFixed(1)
        : +(runningSec + durationMs / 1000).toFixed(1);
      runningSec = Math.max(runningSec, endSec);

      const scriptText = String(s.scriptText ?? "").trim();
      const actionText = String(s.action ?? "").trim();
      const title =
        scriptText.split("\n")[0]?.trim().slice(0, 24) ||
        String(s.cueCode ?? `第 ${idx + 1} 镜`);
      const subtitleText = (cuesByShotId.get(id) ?? []).join(" ").trim();
      const rawDialogue = String(s.dialogue ?? "").trim();
      const arcPoint = arcByShotId.get(id);

      return {
        shotNo: idx + 1,
        stableShotId: id,
        title,
        durationMs,
        startSec,
        endSec,
        oldDialogue: rawDialogue || subtitleText,
        subtitleText,
        visualNote: (actionText || scriptText).replace(/\s+/g, " ").slice(0, 80),
        beatLabel: arcPoint?.beat ?? "",
        emotionLabel: arcPoint?.emotion ?? "",
      };
    })
    .filter((x): x is DialogueRewriteShotSnapshot => Boolean(x));

  const { scope, focusShotIds } = resolveDialogueRewriteScope({
    orderedShots,
    instruction: input.instruction,
    focus: input.focus,
  });
  const allowedIds = new Set(focusShotIds);

  const systemPrompt = `你是资深纪录片与影视旁白编剧。用户常常只会说出「感受」（例如“这段太僵硬”“接不上”）或一个抽象的「承前启后方向」（例如“和平很稀有”“前辈在残酷世界里守住了人性”），你的任务是把这些意图消化成真正能打动人的自然旁白/台词。

严格原则：
1. 先用 1-2 句大白话写出诊断（diagnosis）：说明原台词为什么让人觉得僵硬/突兀/说教，以及新的承前启后情绪落点。
2. 鼓励自然补充承前启后的过渡句，把用户的抽象想法化作有画面感、有呼吸感、像真人娓娓道来的口语旁白。绝对不要生搬硬套用户的提纲原话，也不要写官腔口号或机械排比。
3. 事实红线：绝对不要编造或新增不存在的史实、日期、地名、伤亡数字或新人物。
4. 节奏匹配：每镜台词长度必须匹配该镜时长（正常旁白语速约 3.5~4 字/秒，留出呼吸、停顿和音效空间），并呼应情绪弧线节点。
5. ${
    scope === "segment"
      ? `当前为【局部修订模式】，重点围绕标记为 [★焦点] 的镜头组织过渡与台词，只修改需要润色的焦点镜头；非焦点镜头不要改动。`
      : `当前为【全片梳理模式】，请通盘考虑前后呼应与人物出场节奏，避免重复点名。`
  }
6. 给出 **2 套气质分明** 的方案（例如方案 1「克制纪实」、方案 2「温情口语」），方便用户一键切换。
7. 仅返回合法 JSON，格式：
{
  "summary": "一句话总结本次修改",
  "diagnosis": "1-2句大白话诊断原台词问题与承前启后思路",
  "options": [
    {
      "id": "opt-1",
      "label": "克制纪实",
      "rationale": "一句话说明这套方案的语气与衔接思路",
      "shots": [{"stableShotId": "...", "newDialogue": "..."}]
    },
    {
      "id": "opt-2",
      "label": "温情口语",
      "rationale": "一句话说明这套方案的语气与衔接思路",
      "shots": [{"stableShotId": "...", "newDialogue": "..."}]
    }
  ]
}`;

  const historyLines = (input.conversationContext ?? [])
    .slice(-6)
    .map(m => `${m.role === "user" ? "用户" : "助手"}：${m.content.trim().slice(0, 260)}`)
    .filter(Boolean);

  const shotLines = orderedShots.map(s => {
    const isFocus = scope === "segment" && allowedIds.has(s.stableShotId);
    const metaParts = [
      `${s.startSec}s-${s.endSec}s`,
      `${(s.durationMs / 1000).toFixed(0)}秒`,
      s.beatLabel && `节奏:${s.beatLabel}`,
      s.emotionLabel && `情绪:${s.emotionLabel}`,
    ].filter(Boolean);
    const subNote =
      s.subtitleText && s.subtitleText !== s.oldDialogue
        ? ` | C1字幕：${s.subtitleText}`
        : "";
    const visualNote = s.visualNote ? ` | 画面：${s.visualNote}` : "";
    return `${isFocus ? "[★焦点] " : ""}第 ${String(s.shotNo).padStart(2, "0")} 镜 [${s.stableShotId}]（${metaParts.join("，")}，${s.title}）：${s.oldDialogue || "（无台词）"}${subNote}${visualNote}`;
  });

  const userPrompt = `用户要求与感受：${input.instruction}${
    historyLines.length > 0 ? `\n\n最近对话参考：\n${historyLines.join("\n")}` : ""
  }

全片共 ${orderedShots.length} 镜${
    scope === "segment"
      ? `（本次焦点镜头：${orderedShots
          .filter(s => allowedIds.has(s.stableShotId))
          .map(s => `第 ${String(s.shotNo).padStart(2, "0")} 镜`)
          .join("、")}）`
      : ""
  }：
${shotLines.join("\n")}`;

  const messages: Message[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  let parsed: RawLLMResponse | null = null;
  let fallbackNote = "";
  try {
    const llmResult = await invokeLLM({ messages, maxTokens: 2560 });
    const rawContent = llmResult.choices?.[0]?.message?.content;
    const llmText =
      typeof rawContent === "string"
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .map(part =>
                typeof part === "string" ? part : "text" in part ? part.text : ""
              )
              .join("")
          : "";
    parsed = parseJsonLoose<RawLLMResponse>(llmText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "文本模型暂不可用";
    fallbackNote = `${msg} 已载入目标镜头台词，可直接编辑或补充想法后重试。`;
  }

  const options: DialogueRewriteOption[] = [];
  if (Array.isArray(parsed?.options) && parsed.options.length > 0) {
    parsed.options.slice(0, 3).forEach((opt, idx) => {
      options.push({
        id: opt.id?.trim() || `opt-${idx + 1}`,
        label: opt.label?.trim() || `方案 ${idx + 1}`,
        rationale: opt.rationale?.trim() || "",
        proposals: buildProposalsFromEdits(orderedShots, opt.shots, allowedIds),
      });
    });
  } else {
    options.push({
      id: "opt-1",
      label: "推荐方案",
      rationale: parsed?.summary?.trim() || "",
      proposals: buildProposalsFromEdits(orderedShots, parsed?.shots, allowedIds),
    });
  }

  const defaultProposals = options[0].proposals;

  return {
    summary:
      parsed?.summary?.trim() ||
      fallbackNote ||
      (scope === "segment"
        ? "已针对当前片段梳理自然台词方案，切换对比后即可一键采纳。"
        : "已按你的要求梳理全片台词方案，请确认后同步到剪辑栏。"),
    diagnosis: parsed?.diagnosis?.trim() || "",
    scope,
    focusShotIds,
    options,
    proposals: defaultProposals,
  };
}
