import {
  createMailboxHandoff,
  confirmMailboxHandoff,
  listNativeMailbox,
  readNativeMailbox,
  shareNativeMailbox,
} from "../repositories/storyMailboxHandoff";
import { executeNativeMailbox } from "../_core/storyMailboxNative";
import { storyMailboxRouter } from "../routers/storyMailbox";
import { mailboxContactId } from "../repositories/storyMailbox";
import type { TrpcContext } from "../_core/context";
const input = JSON.parse(Buffer.from(process.argv[2], "base64url").toString());
const caller = storyMailboxRouter.createCaller({
  user: { id: input.userId, name: "Test" },
  req: {},
  res: {},
} as TrpcContext);
try {
  if (input.startAt)
    await new Promise(r =>
      setTimeout(r, Math.max(0, input.startAt - Date.now()))
    );
  let result: unknown;
  const contactId = mailboxContactId(input.userId, input.peerId);
  if (input.action === "handoff")
    result = await createMailboxHandoff(input.userId, {
      storyId: input.storyId,
      selection: input.selection,
      fingerprint: input.fingerprint,
      requestId: input.requestId,
    });
  else if (input.action === "friendInvite")
    result = await caller.prepareFriendInvite({ storyId: input.storyId, mode: "edit", requestId: input.requestId, fingerprint: input.fingerprint });
  else if (input.action === "friendInvites")
    result = await caller.friendInvites({ storyId: input.storyId });
  else if (input.action === "revokeFriendInvite") {
    await caller.revokeFriendInvite({ storyId: input.storyId, id: input.id });
    result = { revoked: true };
  }
  else if (input.action === "nativeConfirm")
    result = await confirmMailboxHandoff(input.subject, input.code);
  else if (input.action === "nativeList")
    result = await listNativeMailbox(input.subject);
  else if (input.action === "nativeRead")
    result = await readNativeMailbox(input.subject, input.id, input.token);
  else if (input.action === "nativeShare")
    result = await shareNativeMailbox(input.subject, input.id, input.revoke, input.collaboration);
  else if (input.action === "nativeDocument")
    result = await executeNativeMailbox(input.subject, { action: "read", id: input.id, token: input.token });
  else if (input.action === "workspace")
    result = await executeNativeMailbox(input.subject, {action:"workspace",command:input.command});
  else if (input.action === "peopleInspect")
    result = await executeNativeMailbox(input.subject, {
      action: "inspectCollaboration",
      storyId: input.storyRef,
      ...(input.peerSubject ? { peerSubject: input.peerSubject } : {}),
    });
  else if (input.action === "peopleSync")
    result = await executeNativeMailbox(input.subject, {
      action: "syncCollaboration",
      storyId: input.storyRef,
      peerSubject: input.peerSubject,
      invitationId: input.invitationId,
      invitationStatus: input.invitationStatus,
      role: input.role,
      scopeKind: input.scopeKind,
      ...(input.chapterIds ? { chapterIds: input.chapterIds } : {}),
      ...(input.filmExportedAts ? { filmExportedAts: input.filmExportedAts } : {}),
      ...(input.allowScopeUpdate !== undefined ? { allowScopeUpdate: input.allowScopeUpdate } : {}),
      ...(input.grantVersion !== undefined ? { grantVersion: input.grantVersion } : {}),
    });
  else if (input.action === "peopleRevoke")
    result = await executeNativeMailbox(input.subject, {
      action: "revokeCollaboration",
      storyId: input.storyRef,
      peerSubject: input.peerSubject,
      ...(input.invitationId ? { invitationId: input.invitationId } : {}),
      ...(input.grantVersion !== undefined ? { grantVersion: input.grantVersion } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
    });
  else if (input.action === "keepGrantedFilm")
    result = await executeNativeMailbox(input.subject, {
      action: "keepGrantedFilm",
      owner: input.owner,
      storyId: input.storyRef,
      ...(input.destinationRef ? { destinationRef: input.destinationRef } : {}),
      exportedAt: input.exportedAt,
    });
  else if (input.action === "resumeShelfCopies") {
    const { resumeShelfCopies } = await import("../services/storyMailboxLinkedCopy");
    await resumeShelfCopies(input.subject);
    result = { resumed: true };
  }
  else if (input.action === "collaborationPreferences")
    result = await caller.collaborationPreferences({storyId:input.storyId});
  else if (input.action === "changeCollaborationPreference")
    result = await caller.changeCollaborationPreference({storyId:input.storyId,threadId:input.threadId,field:input.field,enabled:input.enabled});
  else if (input.action === "startReceivedFilm")
    result = await caller.startReceivedFilm({ storyId: input.storyId, exportedAt: input.exportedAt });
  else if (input.action === "joinCollaboration")
    result = await caller.joinCollaboration({ id: input.id, proof: input.proof });
  else if (input.action === "refreshCollaborations")
    result = await caller.refreshCollaborations({ storyId: input.storyId });
  else if (input.action === "peerVideoTracks")
    result = await caller.peerVideoTracks({ storyId: input.storyId });
  else if (input.action === "adoptPeerClip")
    result = await caller.adoptPeerClip({ storyId: input.storyId, threadId: input.threadId, clipId: input.clipId, revision: input.revision, expectedVersion: input.expectedVersion, layer: input.layer });
  else if (input.action === "adoptPeerAsset")
    result = await caller.adoptPeerAsset({ storyId: input.storyId, threadId: input.threadId, clipId: input.clipId, revision: input.revision,
      expectedVersion: input.expectedVersion, layer: input.layer, startFrame: input.startFrame });
  else if (input.action === "refreshPeerVideoTracks")
    result = await caller.refreshPeerVideoTracks({ storyId: input.storyId });
  else if (input.action === "reviewCollaboration")
    result = await caller.reviewCollaboration({ storyId: input.storyId, entryId: input.entryId });
  else if (input.action === "preview")
    result = await caller.preview({
      storyId: input.storyId,
      selection: input.selection,
    });
  else if (input.action === "send")
    result = await caller.send({
      storyId: input.storyId,
      contactId,
      requestId: input.requestId,
      fingerprint: input.fingerprint,
      note: input.note ?? "",
      selection: input.selection,
    });
  else if (input.action === "receive")
    result = await caller.receive({ entryId: input.entryId, targetStoryId: input.targetStoryId });
  else if (input.action === "memoryPublish")
    result = await caller.publishMemory({
      contactId, storyId: input.storyId, markdown: input.markdown,
      ...(input.threadId
        ? { threadId: input.threadId, expectedVersion: input.expectedVersion }
        : { requestId: input.requestId }),
    });
  else if (input.action === "memoryRead")
    result = await caller.memoryVersion({ entryId: input.entryId });
  else if (input.action === "refresh")
    result = await caller.refresh({ threadId: input.threadId });
  else if (input.action === "remove")
    result = await caller.removeContact({ contactId });
  else result = await caller.history({ contactId });
  console.log("MYSQL_WORKER_RESULT:" + JSON.stringify(result));
} catch (e) {
  console.log(
    "MYSQL_WORKER_RESULT:" +
      JSON.stringify({
        error: (e as { code?: string }).code ?? String(e),
        message: (e as Error).message,
      })
  );
}
process.exit(0);
