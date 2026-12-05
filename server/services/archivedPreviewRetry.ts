import {
  archivedPreviewQuote,
  type ArchivedPreviewRoute,
} from "../../shared/archivedPreviewRetry";
import { bookRoundRatio } from "../../shared/bookImageFrame";
import { BOOK_COMPOSITION_MODEL } from "../../shared/bookImageComposition";
import { mutateStoryWithImages } from "../repositories/bookModuleImageTasks";
import { submitBookMj } from "./bookMjRender";
import { generateImage } from "./imageGen";
import { mediaBillingEnabled } from "./mediaComputeBilling";
import {
  publishingCoverOperationId,
  reservePublishingCoverRender,
} from "./publishingCoverBilling";
import { buildRenderSnapshot } from "./render/snapshot";
import { renderViaGate } from "./renderGate";
import { retryRequestId, warehouseImageAttempts } from "./reviewedImageRetry";
import {
  runStoryboardImageTask,
  settleArchivedPreview,
  type Task,
} from "./storyboardImageTask";

export async function retryArchivedPreview(input: {
  storyId: number;
  userId: number;
  failedId: string;
  adjustment: string;
  route: ArchivedPreviewRoute;
  estimatedCny: number;
}) {
  const rows = await warehouseImageAttempts(input.storyId, input.userId);
  const source = rows.find(
    row => row.requestId === input.failedId
  )?.archivedPreviewRetry;
  if (!source) throw new Error("原任务状态已变化，请重新打开这条失败记录。");
  const adjustment = input.adjustment.trim();
  const price = archivedPreviewQuote(source, adjustment, input.route);
  if (input.estimatedCny !== price) throw new Error("报价已变化，请重新核对。");
  const instructions = [...source.adjustments, adjustment].filter(Boolean);
  const text = [source.brief, ...instructions.map(s => "修改要求：" + s)].join(
    "\n\n"
  );
  const aspectRatio = [...instructions].reverse().map(bookRoundRatio).find(Boolean) ?? bookRoundRatio(source.brief) ?? "16:9";
  const requestId = retryRequestId(source.failedId);
  const gpt = input.route === "gpt";
  const profileId = gpt
    ? "image.gpt-image-2.5.generate"
    : input.route === "302"
      ? "image.mj-302"
      : "image.legnext-v7-fast";
  const billingOperationId = mediaBillingEnabled()
    ? publishingCoverOperationId(input.userId, input.storyId, requestId)
    : null;
  const result = await runStoryboardImageTask(
    {
      ...input,
      requestId,
      shotIdentity: "archived-preview:" + source.rootId,
      archivedPreview: { route: input.route, adjustment, billingOperationId },
      requireNewIntent: true,
    },
    async render => {
      return renderViaGate(
        {
          storyId: input.storyId,
          prompt: text,
          outputPurpose: "story-frame",
          referencePolicy: "none",
          preservePrompt: true,
          longPrompt: true,
        },
        async prompt => {
          const profile = buildRenderSnapshot(profileId, {
            params: { aspectRatio },
            promptChars: prompt.length,
            quoteInput: {
              composition: {
                sources: [{ id: source.rootId, text: source.brief }],
                instructions,
                revision: false,
              },
            },
          });
          try {
            const reservation = await reservePublishingCoverRender({
              ...input,
              operationToken: requestId,
              provider: profileId,
              serverEstimateCny: price,
            });
            if (reservation.billed && reservation.replayed)
              return {
                status: "error",
                submissionUncertain: true,
                error: "已有费用回执，请核对原任务。",
              };
          } catch (e) {
            return {
              status: "error",
              error: e instanceof Error ? e.message : "未能预占本次算力。",
            };
          }
          const generated = await render(
            accepted =>
              gpt
                ? generateImage(prompt, {
                    provider: "gpt-image",
                    gptImageModel: BOOK_COMPOSITION_MODEL,
                    renderProfileId: "image.gpt-image-2.5.generate",
                    aspectRatio,
                    fidelity: "final",
                    gptSubmitOnly: true,
                    onProviderTaskAccepted: accepted,
                  })
                : submitBookMj(
                    prompt,
                    { aspectRatio, inlinePoll: false },
                    accepted,
                    input.route === "302" ? "302" : "legnext"
                  ),
            {
              detached: true,
              shotNo: null,
              prompt,
              generationType: "initial",
              renderProfile: profile,
            }
          );
          const images = generated.candidates?.length
            ? generated.candidates
            : generated.imageUrl
              ? [generated]
              : [];
          if (generated.status === "ok" && images.length) {
            return mutateStoryWithImages(input, async (body, store) => {
              const tasks = structuredClone(
                body.storyboardImageTasks
              ) as Task[];
              const task = tasks.find(
                t =>
                  t.requestId === requestId &&
                  t.shotIdentity === "archived-preview:" + source.rootId
              );
              if (!task) throw new Error("未找到本轮生成的原单。");
              if (task.result?.status === "ok") return { result: task.result };
              const candidates = await store(
                images.map(image => ({
                  imageUrl: image.imageUrl!,
                  imageKey: image.imageKey,
                  prompt,
                }))
              );
              const result = {
                status: "ok" as const,
                ...candidates[0],
                candidates,
              };
              task.status = "succeeded";
              task.result = result;
              return { result, patch: { storyboardImageTasks: tasks } };
            });
          }
          return {
            status: "error",
            error: generated.message ?? "等待生成回执",
            providerTaskId: generated.providerTaskId,
            submissionUncertain: generated.submissionUncertain,
          };
        }
      );
    }
  );
  if (billingOperationId)
    await settleArchivedPreview(input.storyId, input.userId, requestId);
  return { ...result, requestId };
}
