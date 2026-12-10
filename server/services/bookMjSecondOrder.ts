import { readModuleImageTask } from "./bookModuleImageRecovery";

/** Keep the old client endpoint for orders that were submitted before recovery
 * became the only action offered for an accepted MJ receipt. */
export async function confirmBookMjSecondOrder(input: {
  storyId: number;
  userId: number;
  chapterId: number;
  moduleId: string;
  originalTaskId: string;
}) {
  const original = await readModuleImageTask(input);
  if (original?.id !== input.originalTaskId) throw new Error("原单已变化，请重新查看。");
  if (original.secondOrder) return { status: original.secondOrder.status };
  throw new Error("请按原回执恢复图片，不会另下新单。");
}
