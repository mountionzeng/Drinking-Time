import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { StoryMailboxHandoff } from "../../drizzle/schema";
import { findWechatWalletOwner } from "../services/accountIdentity";
import { mailboxPublicOrigin } from "../services/storyMailboxNativeView";
import { nativeMailboxVideoChanges, nativeMailboxVideoPreview } from "../repositories/storyMailboxCollaborationReview";
import { getMailboxHandoff, handoffMac, mailboxHandoffEnabled } from "../repositories/storyMailboxHandoff";
import { mailboxDigest } from "../repositories/storyMailboxPackage";
import { timelineFramesToMs } from "../../shared/storyMaterial";

const lifetimeMs = 5 * 60_000;
const proofSchema = z.object({
  receipt: z.string().uuid(),
  viewer: z.number().int().positive(),
  thread: z.string().uuid(),
  clip: z.string().min(1).max(200),
  generation: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  until: z.number().int(),
}).strict();
type ClipInput = Pick<z.infer<typeof proofSchema>, "thread" | "clip">;
const sign = (value: string) => handoffMac(`native-collaboration-clip:v1:${value}`);

export async function nativeMailboxVideo(subject: string, row: StoryMailboxHandoff, mine: boolean, clip?: ClipInput) {
  const linked = mine ? row.userId : await findWechatWalletOwner(subject);
  const viewer = !mine && linked === row.userId ? null : linked;
  if (!clip) {
    if (!viewer) return { joined: false, tracks: [] };
    const result = await nativeMailboxVideoChanges(row, viewer);
    return { joined: result.joined, tracks: result.tracks.map(track => ({
      ...track,
      clips: track.clips.map(({ startFrame, durationFrames, ...item }) => ({
        ...item,
        startMs: timelineFramesToMs(startFrame),
        endMs: timelineFramesToMs(startFrame + durationFrames),
      })),
    })) };
  }

  const segment = viewer && await nativeMailboxVideoPreview(row, viewer, clip.thread, clip.clip);
  if (!segment) return { url: null };
  const value = Buffer.from(JSON.stringify({
    receipt: row.id, viewer, ...clip, generation: mailboxDigest(row.shareHash),
    revision: mailboxDigest(segment), until: Date.now() + lifetimeMs,
  })).toString("base64url");
  return { url: `${mailboxPublicOrigin()}/api/collaboration-clips/native/${value}.${sign(value)}` };
}

export async function resolveNativeCollaborationClip(proof: string) {
  if (!mailboxHandoffEnabled() || !/^[A-Za-z0-9_-]{20,1800}\.[a-f0-9]{64}$/.test(proof)) return;
  const [value, signature] = proof.split(".");
  if (!timingSafeEqual(Buffer.from(sign(value), "hex"), Buffer.from(signature, "hex"))) return;
  let data: z.infer<typeof proofSchema>;
  try { data = proofSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString())); }
  catch { return; }
  const now = Date.now();
  if (data.until <= now || data.until > now + lifetimeMs) return;
  const row = await getMailboxHandoff(data.receipt);
  if (!row?.shareHash || mailboxDigest(row.shareHash) !== data.generation) return;
  const segment = await nativeMailboxVideoPreview(row, data.viewer, data.thread, data.clip);
  if (segment && mailboxDigest(segment) === data.revision) return segment;
}
