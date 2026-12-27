import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { mailboxPublicOrigin } from "./storyMailboxNativeView";
import {
  handoffMac,
  mailboxHandoffEnabled,
} from "../repositories/storyMailboxHandoff";
import { getStoryById } from "../repositories/stories";
import { ownedStoryMedia } from "../repositories/storyMailboxPeerAssets";
import {
  mailboxPeerAssetPreview,
  mailboxPeerVideoPreview,
} from "../repositories/storyMailboxCollaborationReview";
import { findWechatWalletOwner } from "./accountIdentity";

const signedFile = z.object({
  viewer: z.number().int().positive(),
  storyId: z.number().int().positive(),
  identity: z.string().regex(/^shiguang:[a-f0-9]{64}$/),
  thread: z.string().uuid().optional(),
  id: z.string().min(1).max(512),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  expires: z.number().int(),
});
type Access = z.infer<typeof signedFile>;
// Keep provider identifiers and internal account numbers out of URLs and access logs.
const mediaKey = () =>
  Buffer.from(handoffMac("workspace-media:v1:encryption"), "hex");

function openProof(proof: string) {
  if (!/^[A-Za-z0-9_-]{80,2400}$/.test(proof)) return;
  const value = Buffer.from(proof, "base64url");
  if (value.toString("base64url") !== proof) return;
  try {
    const cipher = createDecipheriv(
      "aes-256-gcm",
      mediaKey(),
      value.subarray(0, 12)
    );
    cipher.setAuthTag(value.subarray(-16));
    const text = Buffer.concat([
      cipher.update(value.subarray(12, -16)),
      cipher.final(),
    ]);
    return signedFile.parse(JSON.parse(text.toString("utf8")));
  } catch {
    return;
  }
}

export function mediaUrlFor(identity: string, viewer: number, storyId: number) {
  const expires = Date.now() + 10 * 60_000;
  const key = mediaKey();
  return (item: { id: string; revision: string }, thread?: string) => {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    const value = JSON.stringify({
      identity,
      viewer,
      storyId,
      thread,
      id: item.id,
      revision: item.revision,
      expires,
    } satisfies Access);
    const proof = Buffer.concat([
      nonce,
      cipher.update(value),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return (
      mailboxPublicOrigin() +
      "/api/collaboration-clips/workspace/" +
      proof.toString("base64url")
    );
  };
}

export async function resolveWorkspaceMedia(proof: string) {
  if (!mailboxHandoffEnabled()) return;
  const access = openProof(proof);
  if (!access) return;
  const { identity, viewer, storyId, thread, id, revision, expires } = access;
  if (
    expires <= Date.now() ||
    (await findWechatWalletOwner(identity, true)) !== viewer ||
    !(await getStoryById(storyId, viewer))
  )
    return;
  if (!thread) {
    const asset = (await ownedStoryMedia(storyId, viewer)).find(
      item => item.id === id && item.revision === revision
    );
    if (asset) return { asset };
  } else if (id.startsWith("asset:")) {
    const asset = await mailboxPeerAssetPreview(
      viewer,
      storyId,
      thread,
      id,
      revision
    );
    if (asset) return { asset };
  } else {
    const segment = await mailboxPeerVideoPreview(
      viewer,
      storyId,
      thread,
      id,
      revision
    );
    if (segment) return { segment };
  }
}
