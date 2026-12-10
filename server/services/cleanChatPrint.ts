import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { printCleanupIntent } from "../../shared/printCleanup";
import { mutateStoryWithImages } from "../repositories/bookModuleImageTasks";
import { getStoryById } from "../repositories/stories";
import { jsonRecord } from "../repositories/storyValues";
import { ownedPictureBytes, withLocalPictureReader } from "./chatPictureRegion";
import { storeImageBytes } from "./imageGen";
import { cleanPrintPixels } from "./printCleanup";
import type { Task } from "./storyboardImageTask";

type CleanupReceipt = {
  border: boolean;
  inscriptions: number;
  computeUnits: 0;
};
type PrintTask = Task & { localCleanup?: CleanupReceipt };

function tasksOf(body: Record<string, unknown>): PrintTask[] {
  return Array.isArray(body.storyboardImageTasks)
    ? body.storyboardImageTasks
    : [];
}
function existing(tasks: PrintTask[], requestId: string) {
  const task = tasks.find(
    task => task?.requestId === requestId && task.status === "succeeded"
  );
  if (task?.result?.status === "ok" && task.localCleanup) {
    return {
      imageId: task.result.imageId,
      imageUrl: task.result.imageUrl,
      ...task.localCleanup,
    };
  }
}

export async function cleanChatPrint(input: {
  storyId: number;
  userId: number;
  imageId: number;
  instruction: string;
}) {
  const { storyId, userId, imageId, instruction } = input;
  const edit = printCleanupIntent(instruction);
  if (!edit)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "请单独说明要清理的文字或纸边。",
    });
  const story = await getStoryById(storyId, userId);
  if (!story)
    throw new TRPCError({ code: "NOT_FOUND", message: "找不到当前作品。" });
  const requestId = `local-print-v1:${imageId}:${Number(edit.border)}:${Number(edit.text)}`;
  const prior = existing(tasksOf(jsonRecord(story.body)), requestId);
  if (prior) return prior;
  return withLocalPictureReader(userId, async () => {
    const bytes = await ownedPictureBytes(storyId, userId, imageId);
    const { png, border, inscriptions } = await cleanPrintPixels(bytes, edit);
    const receipt: CleanupReceipt = { border, inscriptions, computeUnits: 0 };
    return mutateStoryWithImages({ storyId, userId }, async (body, store) => {
      const tasks = tasksOf(body);
      const replay = existing(tasks, requestId);
      if (replay) return { result: replay };
      const digest = createHash("sha256").update(png).digest("hex");
      const saved = await storeImageBytes(png, "image/png", {
        storageKey: `generated/print-${digest}.png`,
        requireLocal: true,
      });
      if (saved.status !== "ok" || !saved.imageUrl)
        throw Error("清理后的图片保存失败。");
      const prompt = "本地清理 · " + instruction;
      const [candidate] = await store([
        {
          imageUrl: saved.imageUrl,
          imageKey: saved.imageKey,
          prompt,
          parentImageId: imageId,
          generationType: "inpaint",
          shotNo: null,
        },
      ]);
      const task: PrintTask = {
        id: randomUUID(),
        createdAt: Date.now(),
        requestId,
        shotIdentity: "book-chat:" + requestId,
        status: "succeeded",
        meta: {
          detached: true,
          parentImageId: imageId,
          instruction,
          prompt,
          shotNo: null,
          generationType: "inpaint",
        },
        result: { status: "ok", ...candidate, candidates: [candidate] },
        localCleanup: receipt,
      };
      return {
        result: { ...candidate, ...receipt },
        patch: { storyboardImageTasks: [...tasks, task] },
      };
    });
  });
}
