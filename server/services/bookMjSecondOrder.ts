import { bookRoundRatio, squareBookImage } from "../../shared/bookImageFrame";
import { imageOrderUnavailable } from "./render/imageOrderAdmission";
import type { SecondMjQuote } from "../../shared/bookModuleImageTask";
import {
  readModuleImageTask,
  runModuleImageTask,
} from "./bookModuleImageRecovery";
import { bookModuleRenderStyle } from "./bookModuleVisualBasis";
import { resolveBookModuleSource } from "./bookModuleSource";
import { resolveBookRenderReference } from "./bookRenderReference";
import { bookMjOptions, submitBookMj } from "./bookMjRender";
import { quoteSecondMj, secondMjRequestId } from "./bookMjOrderQuote";
import { mediaBillingEnabled } from "./mediaComputeBilling";
import {
  reservePublishingCoverRender,
  publishingCoverOperationId,
} from "./publishingCoverBilling";

type Confirmation = {
  storyId: number;
  userId: number;
  chapterId: number;
  moduleId: string;
  originalTaskId: string;
  accepted: true;
} & Pick<SecondMjQuote, "estimatedCny" | "totalCny" | "gateway">;

export async function confirmBookMjSecondOrder(input: Confirmation) {
  const { storyId, userId, chapterId, moduleId } = input;
  const scope = { storyId, userId, chapterId, moduleId };
  const original = await readModuleImageTask(scope);
  if (!input.accepted || original?.id !== input.originalTaskId)
    throw new Error("原单已变化，请重新查看。");
  if (original.secondOrder) return { status: original.secondOrder.status };
  const unavailable = imageOrderUnavailable(input.gateway === "302" ? "image.mj-302" : "image.legnext-v7-fast");
  if (unavailable) throw new Error(unavailable);
  const quote = original.secondQuote,
    recipe = original.mjRecipe;
  if (
    !quote ||
    !recipe ||
    input.gateway !== quote.gateway ||
    input.estimatedCny !== quote.estimatedCny ||
    input.totalCny !== quote.totalCny
  )
    throw new Error("第二单尚不可提交或报价已变化，请重新查看。");
  const requestId = secondMjRequestId(original.id);
  const source = await resolveBookModuleSource(scope);
  if (source.fingerprint !== original.sourceHash)
    throw new Error("本镜原文已变化，请重新查看。");
  const result = await runModuleImageTask(
    {
      ...scope,
      expectedText: source.source,
      requestId,
      secondOf: original.id,
      provider: "midjourney",
      billingOperationId: mediaBillingEnabled()
        ? publishingCoverOperationId(userId, storyId, requestId)
        : null,
    },
    async hooks => {
      let sent = false;
      try {
        const style = await bookModuleRenderStyle(scope, {
          ...recipe,
          requestId,
        });
        const ref =
          recipe.reference &&
          (await resolveBookRenderReference(
            scope,
            recipe.reference,
            requestId
          ));
        const options = bookMjOptions(
          style,
          recipe.reference,
          ref,
          style?.aspectRatio ??
            bookRoundRatio(recipe.adjustment) ??
            squareBookImage,
          false
        );
        const latest = await readModuleImageTask(scope);
        if (
          latest?.id !== original.id ||
          latest.sourceChanged ||
          quoteSecondMj(latest)?.gateway !== quote.gateway
        )
          throw new Error("原单已经结束或原文已变化，本次未提交第二单。");
        const hold = await reservePublishingCoverRender({
          ...scope,
          operationToken: requestId,
          provider: quote.gateway,
          serverEstimateCny: quote.estimatedCny,
        });
        if (hold.billed && hold.replayed)
          return {
            status: "error" as const,
            error: "第二单的费用已有记录，正在核对。",
            submissionUncertain: true,
          };
        await hooks.onPrepared?.({ prompt: recipe.prompt, promptBillings: [] });
        sent = true;
        const image = await submitBookMj(
          recipe.prompt,
          options,
          hooks.onMidjourneyTaskAccepted,
          true,
          quote.gateway
        );
        if (image.status === "ok" && image.imageUrl) {
          await hooks.storeCandidates(
            image.candidates ?? [
              { imageUrl: image.imageUrl, imageKey: image.imageKey },
            ],
            { prompt: recipe.prompt }
          );
          return { status: "ok" as const };
        }
        if (!image.providerTaskId && !image.submissionUncertain)
          hooks.onDefiniteFailure?.();
        return {
          status: "error" as const,
          error: image.message,
          providerTaskId: image.providerTaskId,
          submissionUncertain: image.submissionUncertain,
        };
      } catch (cause) {
        if (!sent) hooks.onDefiniteFailure?.();
        return {
          status: "error" as const,
          error: cause instanceof Error ? cause.message : "第二单暂不可用",
          submissionUncertain: sent,
        };
      }
    }
  );
  // The normal query returns both orders, with the original still independently recoverable.
  const view = await readModuleImageTask(scope);
  if (view?.id === original.id && view.secondOrder)
    return { status: view.secondOrder.status };
  if ("error" in result && result.error) throw new Error(result.error);
  throw new Error("第二单状态已变化，请重新查看。");
}
