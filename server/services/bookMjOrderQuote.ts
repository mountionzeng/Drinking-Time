import type {
  BookModuleImageTask,
  SecondMjQuote,
} from "../../shared/bookModuleImageTask";
import { estimateStoryboardImageCost } from "../../shared/imageRenderCost";
import { ENV } from "../_core/env";
import { imageOrderUnavailable } from "./render/imageOrderAdmission";

const secondPrefix = "book-mj-second:";
export const secondMjRequestId = (id: string) => secondPrefix + id;
export const isSecondMjOrder = (task: { requestId: string }) =>
  task.requestId.startsWith(secondPrefix);
export const otherMjGateway = (receipt: string) =>
  receipt.startsWith("legnext:") ? ("302" as const) : ("legnext" as const);

export function quoteSecondMj(
  task: BookModuleImageTask,
  now = Date.now()
): SecondMjQuote | undefined {
  const recipe = task.mjRecipe;
  if (
    isSecondMjOrder(task) ||
    task.provider !== "midjourney" ||
    task.status !== "accepted" ||
    !task.providerTaskId ||
    !task.acceptedAt ||
    now - task.acceptedAt < 120_000 ||
    !recipe
  )
    return;
  const gateway = otherMjGateway(task.providerTaskId);
  if (imageOrderUnavailable(gateway === "302" ? "image.mj-302" : "image.legnext-v7-fast")) return;
  if (
    !(gateway === "302" ? ENV.api302Key : process.env.LEGNEXT_API_KEY)?.trim()
  )
    return;
  const estimatedCny = estimateStoryboardImageCost().estimatedCny;
  const totalCny = Number((recipe.estimatedCny + estimatedCny).toFixed(6));
  if (
    !Number.isFinite(recipe.estimatedCny) ||
    recipe.estimatedCny <= 0 ||
    totalCny > 1.36
  )
    return; // Two confirmed orders together are capped at 2.72 compute units.
  const imageIds = [
    ...new Set(
      [
        recipe.styleImageId,
        recipe.reference?.imageId,
        ...(recipe.relatedImageIds ?? []),
      ].filter((id): id is number => id !== undefined)
    ),
  ];
  return { gateway, estimatedCny, totalCny, imageIds };
}
