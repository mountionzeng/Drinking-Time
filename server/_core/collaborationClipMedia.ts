import { resolveWorkspaceMedia } from "../services/wechatWorkspaceMedia";
import { Router, type Response } from "express";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mailboxPeerAssetPreview, mailboxPeerVideoPreview } from "../repositories/storyMailboxCollaborationReview";
import { mailboxDigest } from "../repositories/storyMailboxPackage";
import { localVideoDir } from "../services/videoMedia";
import { renderCollaborationClip } from "../services/videoExport";
import { resolveMediaRouteUserId } from "./mediaRouteAuth";
import { resolveNativeCollaborationClip } from "./storyMailboxNativeVideo";

const previews = new Map<string, Promise<string>>();
let processing = 0;
type Segment = NonNullable<Awaited<ReturnType<typeof mailboxPeerVideoPreview>>>;

function previewFile(segment: Segment) {
  const source = path.join(localVideoDir(), segment.file);
  const key = mailboxDigest([source, segment]);
  const cached = previews.get(key);
  if (cached) return cached;
  if (processing >= 2 || previews.size >= 32) return;
  processing++;
  const pending = (async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "collaboration-clip-"));
    const output = path.join(directory, "clip.mp4");
    try {
      await renderCollaborationClip(segment, source, output);
      setTimeout(() => {
        previews.delete(key);
        void rm(directory, { recursive: true, force: true }).catch(() => {});
      }, 2 * 60_000).unref();
      return output;
    } catch (error) {
      await rm(directory, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  })().catch(error => { previews.delete(key); throw error; }).finally(() => { processing--; });
  previews.set(key, pending);
  return pending;
}

async function sendPreview(res: Response, load: () => Promise<Segment | undefined>) {
  const segment = await load();
  if (!segment) return res.sendStatus(404);
  const file = previewFile(segment);
  if (!file) return res.sendStatus(503);
  const output = await file;
  // Playback must still be authorized after queuing and transcoding.
  const current = await load();
  if (!current || mailboxDigest(current) !== mailboxDigest(segment)) return res.sendStatus(404);
  res.sendFile(output, error => {
    if (error && !res.headersSent) res.sendStatus(404);
  });
}

export function collaborationClipMediaRoutes(auth = resolveMediaRouteUserId) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
  router.get("/workspace/:proof", async (req, res) => {
    try {
      const load = () => resolveWorkspaceMedia(req.params.proof);
      const match = await load();
      if (!match) return res.sendStatus(404);
      if (match.asset) {
        if (match.asset.mime) res.type(match.asset.mime);
        return res.sendFile(match.asset.file, error => { if (error && !res.headersSent) res.sendStatus(404); });
      }
      await sendPreview(res, async () => (await load())?.segment);
    } catch {
      if (!res.headersSent) res.sendStatus(404);
    }
  });
  router.get("/native/:proof", async (req, res) => {
    try {
      await sendPreview(res, () => resolveNativeCollaborationClip(req.params.proof));
    } catch {
      if (!res.headersSent) res.sendStatus(503);
    }
  });
  router.get("/:storyId/:threadId", async (req, res) => {
    const storyId = Number(req.params.storyId), threadId = req.params.threadId, clipId = req.query.clip;
    if (!Number.isSafeInteger(storyId) || storyId < 1 || !/^[a-f0-9-]{36}$/.test(threadId) ||
        typeof clipId !== "string" || clipId.length > 200) return res.sendStatus(404);
    try {
      const userId = await auth(req);
      if (!userId) return res.sendStatus(401);
      if (clipId.startsWith("asset:")) {
        const revision = req.query.revision;
        if (typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision)) return res.sendStatus(404);
        const asset = await mailboxPeerAssetPreview(userId, storyId, threadId, clipId, revision);
        if (!asset) return res.sendStatus(404);
        if (asset.mime) res.type(asset.mime);
        return res.sendFile(asset.file, error => { if (error && !res.headersSent) res.sendStatus(404); });
      }
      await sendPreview(res, () => mailboxPeerVideoPreview(userId, storyId, threadId, clipId));
    } catch {
      if (!res.headersSent) res.sendStatus(503);
    }
  });
  return router;
}
