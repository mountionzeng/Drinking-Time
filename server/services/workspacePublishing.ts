import { resolvePublishingActiveVersion } from "../../shared/publishingDraft";
import { chapterEnabled } from "../../shared/chapterStore";
import { mailboxDigest } from "../repositories/storyMailboxPackage";
import {
  getPublishingDraftState,
  initializePublishingBodyDocument,
  publishingBodyDocumentFromState,
  PublishingBodyConflictError,
  savePublishingBodyDocument,
} from "./publishingPersistence";

// Both mailbox snapshots and the publishing editor use id 0 for the platform body.
// A version number alone cannot distinguish a platform or active draft switch.
export async function workspacePublishing(userId: number, storyId: number) {
  const state = await getPublishingDraftState(storyId, userId);
  const active = resolvePublishingActiveVersion(state.publishing);
  const scope = mailboxDigest([active.versionId, active.activePlatform]);
  const doc = publishingBodyDocumentFromState(state);
  return {
    id: 0,
    version: doc?.bodyRevision ?? 0,
    scope,
    text: doc?.body ?? "",
    title: "当前发布稿",
    versionId: active.versionId,
    platform: active.activePlatform,
  };
}

export async function saveWorkspacePublishing(
  userId: number,
  storyId: number,
  input: {
    version: number;
    scope?: string;
    text: string;
    preservePreviousVersion?: boolean;
  }
) {
  const current = await workspacePublishing(userId, storyId);
  if (current.scope !== input.scope || current.version !== input.version)
    throw new PublishingBodyConflictError("scope_changed", null);
  let baseBodyRevision = current.version;
  if (!baseBodyRevision) {
    const created = await initializePublishingBodyDocument({
      userId,
      storyId,
      requireNoTextChapters: chapterEnabled(),
    });
    if (
      created.versionId !== current.versionId ||
      created.platform !== current.platform ||
      created.body
    )
      throw new PublishingBodyConflictError("scope_changed", created);
    baseBodyRevision = created.bodyRevision;
  }
  const saved = await savePublishingBodyDocument({
    storyId,
    userId,
    versionId: current.versionId,
    platform: current.platform,
    baseBodyRevision,
    body: input.text,
    preservePreviousVersion: input.preservePreviousVersion,
    requireNoTextChapters: chapterEnabled(),
  });
  return { chapterId: 0, title: current.title, version: saved.bodyRevision };
}
