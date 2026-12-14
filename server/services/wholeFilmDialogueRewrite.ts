import { TRPCError } from "@trpc/server";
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

export async function proposeWholeFilmDialogue(input: {
  storyId: number;
  userId: number;
  instruction: string;
}): Promise<{ summary: string; proposals: WholeFilmDialogueProposal[] }> {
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

  const orderedIds =
    material?.timeline?.items?.length
      ? material.timeline.items.map(it => it.stableShotId)
      : rawShots.map(s => String(s.stableShotId ?? s.shotIdentity ?? ""));
  const durById = new Map(
    (material?.timeline?.items ?? []).map(it => [
      it.stableShotId,
      it.plannedDurationMs ?? 8000,
    ])
  );

  const orderedShots = orderedIds
    .map((id, idx) => {
      const s = byId.get(id);
      if (!s) return null;
      const scriptText = String(s.scriptText ?? "");
      const title =
        scriptText.split("\n")[0]?.trim().slice(0, 24) ||
        String(s.cueCode ?? `第 ${idx + 1} 镜`);
      return {
        shotNo: idx + 1,
        stableShotId: id,
        title,
        durationMs:
          durById.get(id) ??
          Number(s.durationMs ?? s.plannedDurationMs ?? 8000),
        oldDialogue: String(s.dialogue ?? "").trim(),
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const systemPrompt = `你是影视旁白与台词润色助手。请根据用户的修改要求，梳理全片每一镜的旁白/台词。
严格规则：
1. 绝对不要编造或新增史实、事件、伤亡数字或新人物，只能基于原有台词润色、去重、调顺语序。
2. 严格遵守用户的具体要求（例如人名出现次数限制、语气更自然流畅等）。
3. 每镜台词长度要匹配该镜时长（正常语速约 3.5~4 字/秒，留出呼吸和音效空间）。
4. 仅返回 JSON，格式：
{"summary":"一句话说明本次修改要点","shots":[{"stableShotId":"...","newDialogue":"..."}]}
必须包含全部镜头，顺序与输入一致。`;

  const userPrompt = `用户要求：${input.instruction}

当前全片 ${orderedShots.length} 镜台词：
${orderedShots
  .map(
    s =>
      `第 ${String(s.shotNo).padStart(2, "0")} 镜 [${s.stableShotId}]（${(s.durationMs / 1000).toFixed(0)}秒，${s.title}）：${s.oldDialogue || "（无台词）"}`
  )
  .join("\n")}`;

  const messages: Message[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  let parsed: {
    summary?: string;
    shots?: Array<{ stableShotId?: string; newDialogue?: string }>;
  } | null = null;
  let fallbackNote = "";
  try {
    const llmResult = await invokeLLM({ messages, maxTokens: 2048 });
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
    parsed = parseJsonLoose<{
      summary?: string;
      shots?: Array<{ stableShotId?: string; newDialogue?: string }>;
    }>(llmText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "文本模型暂不可用";
    fallbackNote = `${msg} 已载入全片 ${orderedShots.length} 镜台词，可直接编辑后点「确认采纳到剪辑栏」继续联动。`;
  }

  const nextById = new Map<string, string>();
  for (const item of parsed?.shots ?? []) {
    if (item?.stableShotId && typeof item.newDialogue === "string") {
      nextById.set(item.stableShotId, item.newDialogue.trim());
    }
  }

  const proposals: WholeFilmDialogueProposal[] = orderedShots.map(s => {
    const newDialogue = nextById.get(s.stableShotId) ?? s.oldDialogue;
    return {
      shotNo: s.shotNo,
      stableShotId: s.stableShotId,
      title: s.title,
      durationMs: s.durationMs,
      oldDialogue: s.oldDialogue,
      newDialogue,
      changed: newDialogue !== s.oldDialogue,
    };
  });

  return {
    summary:
      parsed?.summary?.trim() ||
      fallbackNote ||
      "已按你的要求梳理全片台词，请确认后同步到剪辑栏。",
    proposals,
  };
}
