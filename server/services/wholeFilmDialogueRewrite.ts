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

export type DialogueRewriteAnchorMode =
  | "explicit-segment"
  | "semantic-locate"
  | "whole-film";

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
  visualDurationMs?: number;
  subtitleSpanMs?: number;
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
  locationReason: string;
  anchorMode: DialogueRewriteAnchorMode;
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
 * Resolves whether a user's dialogue feedback targets an explicit segment,
 * requires semantic locating across the whole film, or rewrites the whole film.
 */
export function resolveDialogueRewriteScope(input: {
  orderedShots: readonly DialogueRewriteShotSnapshot[];
  instruction: string;
  focus?: DialogueRewriteFocus;
}): {
  scope: DialogueRewriteScope;
  anchorMode: DialogueRewriteAnchorMode;
  focusShotIds: string[];
  hardLocked: boolean;
} {
  const { orderedShots, instruction, focus } = input;
  const text = instruction.trim();
  const allIds = orderedShots.map(s => s.stableShotId);
  if (orderedShots.length === 0) {
    return { scope: "whole-film", anchorMode: "whole-film", focusShotIds: [], hardLocked: false };
  }

  // Explicit whole-film scope always wins
  if (/全片|整片|所有镜头|整体台词|通篇|从头到尾/.test(text)) {
    return { scope: "whole-film", anchorMode: "whole-film", focusShotIds: allIds, hardLocked: false };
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
        anchorMode: "explicit-segment",
        focusShotIds: expandWindow(orderedShots, indices, wantsBridge),
        hardLocked: true,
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
        anchorMode: "explicit-segment",
        focusShotIds: expandWindow(orderedShots, hitIndices, true),
        hardLocked: true,
      };
    }
  }

  // Explicit ending / opening cues
  if (/结尾|最后|收尾|尾声|结局/.test(text)) {
    const count = Math.min(orderedShots.length, 3);
    const startIdx = Math.max(0, orderedShots.length - count);
    return {
      scope: "segment",
      anchorMode: "explicit-segment",
      focusShotIds: orderedShots.slice(startIdx).map(s => s.stableShotId),
      hardLocked: true,
    };
  }
  if (/开头|开场|最前面|片头/.test(text)) {
    const count = Math.min(orderedShots.length, 3);
    return {
      scope: "segment",
      anchorMode: "explicit-segment",
      focusShotIds: orderedShots.slice(0, count).map(s => s.stableShotId),
      hardLocked: true,
    };
  }

  // Real explicit editor focus (selected cue/range/shot or playhead moved off 0)
  if (focus) {
    if (focus.rangeStartSec != null && focus.rangeEndSec != null) {
      const start = Math.min(focus.rangeStartSec, focus.rangeEndSec);
      const end = Math.max(focus.rangeStartSec, focus.rangeEndSec);
      const hits = orderedShots
        .map((s, idx) => (s.endSec >= start && s.startSec <= end ? idx : -1))
        .filter(idx => idx >= 0);
      if (hits.length > 0) {
        return {
          scope: "segment",
          anchorMode: "explicit-segment",
          focusShotIds: expandWindow(orderedShots, hits, wantsBridge || hits.length === 1),
          hardLocked: true,
        };
      }
    }
    if (focus.stableShotId) {
      const idx = orderedShots.findIndex(s => s.stableShotId === focus.stableShotId);
      if (idx >= 0) {
        const ids = expandWindow(orderedShots, [idx], true).slice(0, 3);
        return { scope: "segment", anchorMode: "explicit-segment", focusShotIds: ids, hardLocked: true };
      }
    }
    if (focus.shotNo != null) {
      const idx = orderedShots.findIndex(s => s.shotNo === focus.shotNo);
      if (idx >= 0) {
        const ids = expandWindow(orderedShots, [idx], true).slice(0, 3);
        return { scope: "segment", anchorMode: "explicit-segment", focusShotIds: ids, hardLocked: true };
      }
    }
    if (focus.timeSec != null && Number.isFinite(focus.timeSec) && focus.timeSec > 0) {
      const timeSec = focus.timeSec;
      let idx = orderedShots.findIndex(s => timeSec >= s.startSec && timeSec <= s.endSec);
      if (idx < 0) {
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
        // Playhead alone is a soft anchor: model may re-target if semantic topic clearly belongs elsewhere
        return { scope: "segment", anchorMode: "explicit-segment", focusShotIds: ids, hardLocked: false };
      }
    }
  }

  // No explicit shot/cue/range: semantically locate the most fitting 1-3 shots across the full script
  return { scope: "segment", anchorMode: "semantic-locate", focusShotIds: allIds, hardLocked: false };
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
  locationReason?: string;
  targetShotIds?: string[];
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
  const cueSpanByShotId = new Map<string, { minStart: number; maxEnd: number }>();
  for (const cue of allCues) {
    if (cue.provenance?.kind === "shot-dialogue" && cue.provenance.stableShotId) {
      const sid = cue.provenance.stableShotId;
      const list = cuesByShotId.get(sid) ?? [];
      if (cue.text.trim()) list.push(cue.text.trim());
      cuesByShotId.set(sid, list);
      const start = Math.max(0, cue.startFrame);
      const end = Math.max(start, start + Math.max(0, cue.durationFrames));
      const existing = cueSpanByShotId.get(sid);
      cueSpanByShotId.set(sid, {
        minStart: existing ? Math.min(existing.minStart, start) : start,
        maxEnd: existing ? Math.max(existing.maxEnd, end) : end,
      });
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
    .map<DialogueRewriteShotSnapshot | null>((id, idx) => {
      const s = byId.get(id);
      if (!s) return null;
      const layout = layoutById.get(id);
      const visualDurationMs =
        layout?.item.plannedDurationMs ??
        Number(s.durationMs ?? s.plannedDurationMs ?? 8000);
      const cueSpan = cueSpanByShotId.get(id);
      const subtitleSpanMs = cueSpan
        ? Math.round(((cueSpan.maxEnd - cueSpan.minStart) / STORY_TIMELINE_FPS) * 1000)
        : 0;
      const durationMs = Math.max(visualDurationMs, subtitleSpanMs);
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
        visualDurationMs,
        subtitleSpanMs,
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

  const { scope, anchorMode, focusShotIds, hardLocked } = resolveDialogueRewriteScope({
    orderedShots,
    instruction: input.instruction,
    focus: input.focus,
  });
  const allShotIdSet = new Set(orderedShots.map(s => s.stableShotId));
  const initialFocusSet = new Set(focusShotIds);

  const scopeDirective =
    anchorMode === "semantic-locate"
      ? `当前为【语义自动定位模式】：用户没有指定镜号，请你通读全片台词、C1 字幕和情绪弧线，**先判断用户说的“这段僵硬/承前启后/主题感受”最准确对应哪 1–3 个镜头**（填入 targetShotIds，并用 1 句大白话写明 locationReason），然后**只修改 targetShotIds 中的目标镜头**，其余镜头保持原样不要动。`
      : anchorMode === "explicit-segment" && hardLocked
        ? `当前为【局部修订模式】，重点围绕标记为 [★焦点] 的镜头组织过渡与台词，只修改需要润色的焦点镜头；非焦点镜头不要改动。`
        : anchorMode === "explicit-segment"
          ? `当前为【局部参考模式】：[★焦点] 是播放头附近的参考镜头；若用户说的感受或承前启后主题明显属于其他 1–3 镜，请直接改定位到真正匹配的目标镜头并在 targetShotIds 与 locationReason 中说明，只修改目标镜头，其余镜头保持原样。`
          : `当前为【全片梳理模式】，请通盘考虑前后呼应与人物出场节奏，避免重复点名。`;

  const systemPrompt = `你是资深纪录片与影视旁白编剧。用户常常只会说出「感受」（例如“这段太僵硬”“接不上”）或一个抽象的「承前启后方向」（例如“在人类历史中长期的和平是非常稀有的”“我们的前辈在那个残酷的世界里守住了人性”），你的任务是主动分析诉求、精准定位到真正该改的那几镜，并把意图消化成真正打动人的自然旁白/台词。

严格原则：
1. 必须输出 locationReason（1 句大白话说明定位到了哪几镜、为什么这里最贴合用户的感受或主题）以及 targetShotIds（要修改的 1–3 个 stableShotId；全片模式可包含全部被修改镜头）。
2. 先用 1–2 句大白话写出 diagnosis：说明原台词为什么让人觉得僵硬/突兀/说教/断层，以及如何承接前一镜的画面与情绪、自然落到后一镜。
3. 鼓励自然补充承前启后的过渡句，把用户的抽象想法化作有画面感、有呼吸感、像真人娓娓道来的口语旁白。严禁照抄提纲口号、严禁机械排比、严禁官腔套话。
4. 事实红线：绝对不要编造或新增不存在的史实、日期、地名、伤亡数字或新人物。
5. 节奏匹配：人声与字幕属于独立连续叙事流，允许跨视频镜头切点自然衔接（J-cut / L-cut），不要为迎合视频切点把台词切得一镜一顿、断断续续。每镜台词长度参考该段整体可说时长（正常旁白语速约 3.5~4 字/秒，留出自然呼吸空间），并呼应情绪弧线节点。
6. ${scopeDirective}
7. 给出 **2 套气质分明** 的方案（例如方案 1「克制纪实」、方案 2「温情口语」），方便用户一键切换。
8. 仅返回合法 JSON，格式：
{
  "summary": "一句话总结本次修改",
  "targetShotIds": ["..."],
  "locationReason": "1句大白话说明定位到哪几镜及原因",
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
    const isFocus = anchorMode === "explicit-segment" && initialFocusSet.has(s.stableShotId);
    const durationText =
      s.subtitleSpanMs && s.visualDurationMs && s.subtitleSpanMs > s.visualDurationMs + 1000
        ? `画面 ${(s.visualDurationMs / 1000).toFixed(0)}秒 / 字幕可说区间 ${(s.subtitleSpanMs / 1000).toFixed(0)}秒`
        : `${(s.durationMs / 1000).toFixed(0)}秒`;
    const metaParts = [
      `${s.startSec}s-${s.endSec}s`,
      durationText,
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
    anchorMode === "explicit-segment"
      ? `（参考焦点镜头：${orderedShots
          .filter(s => initialFocusSet.has(s.stableShotId))
          .map(s => `第 ${String(s.shotNo).padStart(2, "0")} 镜`)
          .join("、")}）`
      : anchorMode === "semantic-locate"
        ? "（未指定镜号，请先语义定位最匹配的目标镜头）"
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

  // Determine final allowed editable shot IDs
  const modelTargetIds = (parsed?.targetShotIds ?? []).filter(
    (id): id is string => typeof id === "string" && allShotIdSet.has(id)
  );
  let effectiveFocusIds = focusShotIds;
  if (!hardLocked && scope !== "whole-film") {
    if (modelTargetIds.length > 0) {
      effectiveFocusIds = [...new Set(modelTargetIds)];
    } else if (anchorMode === "semantic-locate") {
      const candidateEdits = new Set<string>();
      for (const opt of parsed?.options ?? []) {
        for (const edit of opt.shots ?? []) {
          if (edit?.stableShotId && allShotIdSet.has(edit.stableShotId)) {
            candidateEdits.add(edit.stableShotId);
          }
        }
      }
      if (candidateEdits.size > 0) {
        effectiveFocusIds = [...candidateEdits];
      } else {
        // Fallback if LLM returned nothing usable: keep tail 2 shots visible without mutating others
        effectiveFocusIds = orderedShots.slice(-Math.min(2, orderedShots.length)).map(s => s.stableShotId);
      }
    }
  }
  const allowedIds = new Set(effectiveFocusIds);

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
        ? "已针对目标片段梳理自然台词方案，切换对比后即可一键采纳。"
        : "已按你的要求梳理全片台词方案，请确认后同步到剪辑栏。"),
    diagnosis: parsed?.diagnosis?.trim() || "",
    locationReason: parsed?.locationReason?.trim() || "",
    anchorMode,
    scope,
    focusShotIds: effectiveFocusIds,
    options,
    proposals: defaultProposals,
  };
}
