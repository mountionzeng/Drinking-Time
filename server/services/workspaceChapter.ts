import { randomUUID } from "node:crypto";
import { readBookImage } from "../../shared/bookImageBlock";
import { TRPCError } from "@trpc/server";
import type { StoryChapter } from "../../drizzle/schema";
import { realignBlockIds } from "../../shared/chapterStore";
import { chapterPackageBlockId } from "../../shared/chapterPackage";
import { validWritingStyle } from "../../shared/bookWritingStyle";
import { saveChapterContent } from "../repositories/chapters";
import { validateBookPlacementDraft } from "./bookShotPictures";

export class WorkspaceLayoutError extends TRPCError {
  constructor() {
    super({
      code: "BAD_REQUEST",
      message: "这次修改会改变原稿排版，请在电脑上调整。",
    });
  }
}

/** Both phone edits and accepting a friend's text must retain local layout bindings. */
export async function replaceWorkspaceText(
  row: StoryChapter,
  text: string,
  expectedVersion: number,
  reason: "wechat-edit" | "adopt-collaboration"
) {
  if (row.version !== expectedVersion)
    throw new TRPCError({
      code: "CONFLICT",
      message: "本章已有更新，请重新对比。",
    });
  const old = row.blocks;
  if (old.body === text) return row;
  // Image lines carry crop, frame and linked video data the phone cannot edit.
  const images = (body: string) =>
    body.split(/\r?\n/).filter(line => readBookImage(line));
  if (JSON.stringify(images(old.body)) !== JSON.stringify(images(text)))
    throw new WorkspaceLayoutError();
  if (old.writingStyle && !validWritingStyle(text, old.writingStyle))
    throw new WorkspaceLayoutError();
  const blockIds = realignBlockIds(
    old.body,
    old.blockIds,
    text,
    () => chapterPackageBlockId(["workspace-line", randomUUID()]),
    old.writingStyle,
    old.writingStyle
  );
  if (row.layout && old.blockIds.some(id => !blockIds.includes(id)))
    throw new WorkspaceLayoutError();
  const blocks = { ...old, body: text, blockIds, draftMirror: undefined };
  await validateBookPlacementDraft(
    { storyId: row.storyId, userId: row.userId },
    { id: row.id, blocks },
    row
  );
  return saveChapterContent({
    id: row.id,
    userId: row.userId,
    expectedVersion,
    reason,
    content: { blocks },
  });
}
