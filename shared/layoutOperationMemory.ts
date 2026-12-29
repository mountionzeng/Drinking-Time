import { z } from "zod";

export const layoutOperationKindSchema = z.enum([
  "text",
  "move",
  "resize",
  "crop",
  "style",
  "move-page",
  "add-text",
  "add-image",
  "delete-module",
  "insert-page",
  "delete-page",
  "arrange",
]);
export type LayoutOperationKind = z.infer<typeof layoutOperationKindSchema>;
export const layoutChangeSchema = z.object({
  moduleId: z.string().min(1).max(200),
  metric: z.enum(["字数", "图片面积", "文字框面积"]),
  delta: z.number().finite(),
});
export const layoutMemoryContextSchema = z.object({
  storyId: z.number().int().positive(),
  scope: z.string().min(1).max(2000),
  total: z.number().int().min(0).max(100),
  recent: z
    .array(
      z.object({
        kind: layoutOperationKindSchema,
        summary: z.string().min(1).max(700),
        undone: z.boolean(),
        at: z.number().finite().nonnegative(),
        sameSource: z.boolean(),
        change: layoutChangeSchema.optional(),
      })
    )
    .max(20),
});
export type LayoutMemoryContext = z.infer<typeof layoutMemoryContextSchema>;

export function layoutMemoryDescription(memory: LayoutMemoryContext) {
  const trends = new Map<string, Map<string, number>>();
  for (const { change, sameSource, undone } of memory.recent) {
    if (!change || undone || !sameSource) continue;
    const modules = trends.get(change.metric) ?? new Map<string, number>();
    modules.set(change.moduleId, (modules.get(change.moduleId) ?? 0) + change.delta);
    trends.set(change.metric, modules);
  }
  const hints: string[] = [];
  for (const [metric, modules] of trends) {
    const values = [...modules.values()].filter(n => Math.abs(n) >= 1);
    if (values.length < 2 || !values.every(n => Math.sign(n) === Math.sign(values[0]))) continue;
    hints.push(values.length + "个不同模块的" + metric + (values[0] > 0 ? "增加" : "减少"));
  }
  return `【用户实际排版操作记录（本机，本故事最近${memory.total}次；以下按时间顺序）】\n${memory.recent
    .map(
      item =>
        `${item.undone ? "[已撤销的尝试]" : "[已操作]"}${item.sameSource ? "" : "[其他排版版本]"} ${item.summary}`
    )
    .join("\n")}\n【记录结束】` +
    (hints.length ? "\n本版近期重复调整：" + hints.join("，") + "。只作建议线索，作者本轮意见优先。" : "");
}
