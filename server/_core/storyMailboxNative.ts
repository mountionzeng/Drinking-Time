import {
  workspaceRequest,
  executeWorkspace,
  listReturnedPeerFilms,
} from "../services/wechatWorkspace";
import {
  PeopleCollaborationError,
  inspectPeopleCollaboration,
  revokePeopleCollaboration,
  syncPeopleCollaboration,
} from "../services/wechatPeopleCollaboration";
import { keepGrantedFilm } from "../repositories/keepGrantedFilm";
import { nativeFilmProofPattern, prepareNativeFilmShare, readNativeFilmShare, resolveNativeFilmShare } from "../repositories/storyMailboxFilmShare";
import { saveNativeStoryBrief, saveNativeStoryVideoIntent } from "../repositories/storyMailboxBookFilm";
import { Router, json } from "express";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { hasValidBridgeSignature } from "./shiguangBridgeSignature";
import { claimShiguangBridgeNonce } from "../repositories/shiguangBridgeNonces";
import {
  allowShiguangDesktopTransferAttempt,
  allowShiguangBridgeAttempt,
  findWechatWalletOwner,
  accountDatabaseReady,
} from "../services/accountIdentity";
import {
  confirmMailboxHandoff,
  getMailboxHandoff,
  handoffMac,
  listNativeMailbox,
  mailboxHandoffEnabled,
  previewMailboxHandoff,
  readNativeMailbox,
  shareNativeMailbox,
} from "../repositories/storyMailboxHandoff";
import {
  nativeMailboxDocument,
  nativeMailboxMedia,
  mailboxPublicOrigin,
} from "../services/storyMailboxNativeView";
import { authoredCollaborations, mailboxCollaborationUpdates } from "../repositories/storyMailboxCollaborationReview";
import { assertCollaboratorNotRevoked } from "../repositories/storyMailboxImport";
import { refreshMailboxThread } from "../repositories/storyMailboxActions";
import { MAX_MAILBOX_AVATAR_BASE64, saveCollaborationAvatar } from "../repositories/storyMailboxAvatar";
import { desktopCollaborationPath } from "../repositories/storyMailboxCollaboration";
import { linkShelfCopy, savedShelfDocument } from "../services/storyMailboxLinkedCopy";
import { bookFilmFile, findNativeBookFilm, findNativeBookFilms, findNativeStory, finishedExports } from "../repositories/storyMailboxBookFilm";
import { getStoryById } from "../repositories/stories";
import { readVideoIntentFromBody } from "../repositories/storyVideoIntent";
import { localVideoDir } from "../services/videoMedia";
import { resolveManagedAudioPath } from "../services/audioMedia";
import { nativeMailboxVideo } from "./storyMailboxNativeVideo";
import { shelfCopyId, readShelfCopy } from "../repositories/storyMailboxShelfCopy";
import {
  confirmStoryFilmUpdate,
  readStoryFilmState,
  readStoryFilmUpdateStatus,
  retryStoryFilmUpdate,
  saveStoryFilmEdits,
  startStoryFilmExport,
  startStoryFilmUpdate,
} from "../services/storyFilmUpdate";
import { READ_ONLY_FILM_CAPABILITIES, filmCapabilities } from "../../shared/storyFinishedFilm";
import { FILM_EDITABLE_FIELDS } from "../../shared/storyFilmUpdate";
import type { FinishedFilmShot, FilmStoryboardPage } from "../../shared/storyFinishedFilm";
const receiptToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional();
const filmEditBatchSchema = z.array(z.object({
  shotId: z.string().regex(/^[A-Za-z0-9:_-]{1,96}$/),
  field: z.enum(FILM_EDITABLE_FIELDS),
  value: z.union([z.string().max(8000), z.number().int().nonnegative()]),
}).strict()).min(1).max(200);
const nativeStoryIdSchema = z.string().regex(/^story-[a-z0-9-]{1,100}$/);
const nativeBriefSchema = z.object({
  artStyle: z.string().trim().min(1).max(80).optional(),
  aspectRatio: z.enum(["1:1", "4:3", "3:4", "16:9", "9:16", "2:3", "3:2"]).optional(),
}).strict();
const shiguangSubjectSchema = z.string().regex(/^shiguang:[0-9a-f]{64}$/);
const webFilmRef = z.string().regex(/^story-web-[1-9]\d{0,14}-[a-f0-9]{32}$/);
const peopleInvitationIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
const requestSchema = z.discriminatedUnion("action", [
  workspaceRequest,
  z
    .object({
      action: z.literal("keepGrantedFilm"),
      owner: shiguangSubjectSchema,
      storyId: webFilmRef,
      destinationRef: webFilmRef.optional(),
      exportedAt: z.number().int().positive().safe(),
    })
    .strict(),
  z
    .object({
      action: z.literal("inspectCollaboration"),
      storyId: webFilmRef,
      peerSubject: shiguangSubjectSchema.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("syncCollaboration"),
      storyId: webFilmRef,
      peerSubject: shiguangSubjectSchema,
      invitationId: peopleInvitationIdSchema,
      invitationStatus: z.enum(["approved", "pending", "revoked"]),
      role: z.enum(["author", "reader"]),
      scopeKind: z.enum(["full", "chapters", "films", "chapters_and_films"]),
      chapterIds: z.array(z.number().int().nonnegative()).min(1).max(30).optional(),
      filmExportedAts: z.array(z.number().int().positive().safe()).min(1).max(30).optional(),
      allowScopeUpdate: z.boolean().optional(),
      grantVersion: z.number().int().positive().safe().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("revokeCollaboration"),
      storyId: webFilmRef,
      peerSubject: shiguangSubjectSchema,
      invitationId: peopleInvitationIdSchema.optional(),
      grantVersion: z.number().int().positive().safe().optional(),
      reason: z.enum(["revoked", "left", "demoted_to_reader"]).optional(),
    })
    .strict(),
  z.object({ action: z.literal("receiveBook"), id: z.string().uuid(), token: receiptToken }).strict(),
  z.object({ action: z.literal("savedBook"), storyId: z.string().regex(/^story-received-[0-9a-f-]{36}-[0-9a-f]{44}$/), view: z.literal("source").optional() }).strict(),
  z
    .object({
      action: z.literal("preview"),
      code: z.string().regex(/^[A-F0-9]{28}$/),
    })
    .strict(),
  z
    .object({
      action: z.literal("confirm"),
      code: z.string().regex(/^[A-F0-9]{28}$/),
    })
    .strict(),
  z.object({ action: z.literal("shareBookFilm"), storyId: z.string().regex(/^story-[a-z0-9-]{1,100}$/), exportedAt: z.number().int().positive(), withStoryboard: z.literal(true).optional(), brief: nativeBriefSchema.optional() }).strict(),
  z.object({ action: z.literal("shareMailboxFilm"), id: z.string().uuid(),
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(), withStoryboard: z.literal(true).optional(), brief: nativeBriefSchema.optional() }).strict(),
  z.object({ action: z.literal("readSharedFilm"), proof: z.string().regex(nativeFilmProofPattern) }).strict(),
  z.object({ action: z.literal("saveStoryBrief"), storyId: nativeStoryIdSchema, brief: nativeBriefSchema }).strict(),
  z.object({ action: z.literal("saveStoryVideoIntent"), storyId: nativeStoryIdSchema,
    intent: z.object({ text: z.string().trim().min(1).max(2000),
      artStyle: nativeBriefSchema.shape.artStyle, aspectRatio: nativeBriefSchema.shape.aspectRatio }).strict() }).strict(),
  z.object({ action: z.literal("list") }).strict(),
  z.object({ action: z.literal("bookFilm"), storyId: z.string().regex(/^story-[a-z0-9-]{1,100}$/),
    exportedAt: z.number().int().positive().optional() }).strict(),
  z.object({
    action: z.literal("saveBookFilmEdits"),
    storyId: nativeStoryIdSchema,
    filmCreatedAt: z.number().int().positive(),
    expectedStoryRevision: z.number().int().nonnegative(),
    edits: filmEditBatchSchema,
  }).strict(),
  z.object({
    action: z.literal("startBookFilmUpdate"),
    storyId: nativeStoryIdSchema,
    filmCreatedAt: z.number().int().positive(),
    expectedStoryRevision: z.number().int().nonnegative(),
    edits: filmEditBatchSchema,
  }).strict(),
  z.object({ action: z.literal("startBookFilmExport"), storyId: nativeStoryIdSchema,
    expectedStoryRevision: z.number().int().nonnegative() }).strict(),
  z.object({ action: z.literal("bookFilmUpdateStatus"), storyId: nativeStoryIdSchema,
    jobId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("retryBookFilmUpdate"), storyId: nativeStoryIdSchema,
    jobId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("confirmBookFilmUpdate"), storyId: nativeStoryIdSchema,
    jobId: z.string().uuid(), accepted: z.literal(true), maxCny: z.number().nonnegative() }).strict(),
  z
    .object({
      action: z.literal("read"),
      id: z.string().uuid(),
      token: z
        .string()
        .regex(/^[A-Za-z0-9_-]{43}$/)
        .optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("share"),
      id: z.string().uuid(),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      collaboration: z.boolean().optional(),
    })
    .strict(),
  z.object({ action: z.literal("revoke"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("updates"), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal("videoReview"), id: z.string().uuid(), token: receiptToken }).strict(),
  z.object({ action: z.literal("videoClip"), id: z.string().uuid(), token: receiptToken,
    thread: z.string().uuid(), clip: z.string().min(1).max(200) }).strict(),
  z.object({
    action: z.literal("avatar"), id: z.string().uuid(),
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
    base64: z.string().min(16).max(MAX_MAILBOX_AVATAR_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).strict(),
]);
export async function executeNativeMailbox(
  subject: string,
  input: z.infer<typeof requestSchema>
) {
  if (input.action === "workspace") return executeWorkspace(subject,input.command);
  if (input.action === "keepGrantedFilm") return keepGrantedFilm(subject,input);
  if (input.action === "inspectCollaboration")
    return inspectPeopleCollaboration(subject, input);
  if (input.action === "syncCollaboration")
    return syncPeopleCollaboration(subject, input);
  if (input.action === "revokeCollaboration")
    return revokePeopleCollaboration(subject, input);
  if (input.action === "shareBookFilm" || input.action === "shareMailboxFilm")
    return prepareNativeFilmShare(subject, input);
  if (input.action === "readSharedFilm") return readNativeFilmShare(input.proof, subject);
  if (input.action === "saveStoryBrief") return saveNativeStoryBrief(subject, input.storyId, input.brief);
  if (input.action === "saveStoryVideoIntent") return saveNativeStoryVideoIntent(subject, input.storyId, input.intent);
  if (input.action === "savedBook") {
    const row = await readShelfCopy(subject, input.storyId);
    if (!row) throw new Error("mailbox_unavailable");
    return { document: await savedShelfDocument(subject, row, input.storyId, input.view) };
  }
  if (input.action === "bookFilm") {
    const films = await findNativeBookFilms(subject, input.storyId);
    const film = input.exportedAt === undefined
      ? films[0]
      : films.find(candidate => candidate.createdAt === input.exportedAt);
    if (!film && input.storyId.startsWith("story-received-")) {
      const row = await readShelfCopy(subject, input.storyId);
      if (!row) throw new Error("mailbox_unavailable");
      const media = nativeMailboxDocument(row, false).media.find(item => item.finished) as
        (Record<string, unknown> & { url?: string }) | undefined;
      const shotRanges = Array.isArray(media?.shotRanges) ? media.shotRanges as FinishedFilmShot[] : undefined;
      const storyboard = Array.isArray(media?.storyboard) ? media.storyboard as FilmStoryboardPage[] : undefined;
      const createdAt = typeof media?.completedAt === "number" ? media.completedAt : undefined;
      const fallback = media?.url
        ? { url: media.url, ...(createdAt ? { exportedAt: createdAt } : {}),
            ...(shotRanges ? { shotRanges } : {}), ...(storyboard ? { storyboard } : {}) }
        : null;
      return {
        film: fallback,
        versions: createdAt
          ? [{ createdAt, durationSec: (shotRanges?.at(-1)?.endMs ?? 0) / 1000,
              shotCount: shotRanges?.length ?? 0, editable: false }]
          : [],
        draft: null,
        capabilities: READ_ONLY_FILM_CAPABILITIES,
      };
    }
    if (!film) {
      const native = await findNativeStory(subject, input.storyId);
      const [state, story, peerFilms] = await Promise.all([
        native ? readStoryFilmState({ userId: native.userId, storyId: native.storyId }) : null,
        native ? getStoryById(native.storyId, native.userId) : undefined,
        native ? listReturnedPeerFilms(subject, native.userId, native.storyId) : [],
      ]);
      const videoIntent = readVideoIntentFromBody(story?.body);
      if (state) {
        return { film: null, versions: state.versions, draft: state.draft, capabilities: state.capabilities,
          ...(videoIntent ? { videoIntent } : {}),
          ...(peerFilms.length ? { peerFilms } : {}) };
      }
      return { film: null, versions: [], draft: null, capabilities: READ_ONLY_FILM_CAPABILITIES,
        ...(videoIntent ? { videoIntent } : {}),
        ...(peerFilms.length ? { peerFilms } : {}) };
    }
    const [state, peerFilms] = await Promise.all([
      readStoryFilmState({ userId: film.userId, storyId: film.storyId, filmCreatedAt: film.createdAt }),
      listReturnedPeerFilms(subject, film.userId, film.storyId),
    ]);
    const expires = Date.now() + 20 * 60 * 1000;
    const signature = handoffMac(`book-film:${film.userId}:${film.storyId}:${film.createdAt}:${expires}`);
    return {
      film: {
        url: `${mailboxPublicOrigin()}/api/mailbox-native-media/book/${film.storyId}/${film.createdAt}?u=${film.userId}&e=${expires}&token=${signature}`,
        exportedAt: film.createdAt,
        shotRanges: film.shotRanges,
        ...(film.storyboard ? { storyboard: film.storyboard } : {}),
      },
      versions: state?.versions ?? [],
      draft: state?.draft ?? null,
      capabilities: state?.capabilities ?? filmCapabilities({ canPlay: true, canEdit: false, canShare: true }),
      ...(peerFilms.length ? { peerFilms } : {}),
    };
  }
  if (input.action === "saveBookFilmEdits") {
    const film = await findNativeBookFilm(subject, input.storyId, input.filmCreatedAt);
    if (!film) return { status: "conflict", error: "成片版本已经变化，请刷新后重试。" };
    return saveStoryFilmEdits({
      userId: film.userId,
      storyId: film.storyId,
      expectedStoryRevision: input.expectedStoryRevision,
      filmCreatedAt: input.filmCreatedAt,
      edits: input.edits,
    });
  }
  if (input.action === "startBookFilmUpdate") {
    const film = await findNativeBookFilm(subject, input.storyId, input.filmCreatedAt);
    if (!film) return { status: "conflict", error: "成片版本已经变化，请刷新后重试。" };
    return startStoryFilmUpdate({
      userId: film.userId,
      storyId: film.storyId,
      expectedStoryRevision: input.expectedStoryRevision,
      filmCreatedAt: input.filmCreatedAt,
      edits: input.edits,
    });
  }
  if (input.action === "startBookFilmExport") {
    const native = await findNativeStory(subject, input.storyId);
    if (!native) return { status: "conflict", error: "这本书暂时无法读取。" };
    return startStoryFilmExport({
      userId: native.userId,
      storyId: native.storyId,
      expectedStoryRevision: input.expectedStoryRevision,
    });
  }
  if (input.action === "confirmBookFilmUpdate") {
    const film = await findNativeBookFilm(subject, input.storyId);
    if (!film) return { job: null };
    return { job: await confirmStoryFilmUpdate({
      userId: film.userId,
      storyId: film.storyId,
      jobId: input.jobId,
      accepted: true,
      maxCny: input.maxCny,
    }) };
  }
  if (input.action === "bookFilmUpdateStatus") {
    const film = await findNativeBookFilm(subject, input.storyId);
    if (!film) return { job: null };
    return { job: await readStoryFilmUpdateStatus({
      userId: film.userId, storyId: film.storyId, jobId: input.jobId,
    }) };
  }
  if (input.action === "retryBookFilmUpdate") {
    const film = await findNativeBookFilm(subject, input.storyId);
    if (!film) return { job: null };
    return { job: await retryStoryFilmUpdate({
      userId: film.userId, storyId: film.storyId, jobId: input.jobId,
    }) };
  }
  if (input.action === "avatar") {
    await saveCollaborationAvatar(subject, input.id, input.token, input.base64);
    return { saved: true };
  }
  if (input.action === "list")
    return { stories: await listNativeMailbox(subject) };
  if (input.action === "preview") {
    const row = await previewMailboxHandoff(subject, input.code);
    return {
      id: row.id,
      title: row.snapshot.title,
      inventory: row.snapshot.inventory,
    };
  }
  if (input.action === "confirm")
    return confirmMailboxHandoff(subject, input.code);
  const { row, mine } = await readNativeMailbox(
    subject,
    input.id,
    "token" in input ? input.token : undefined
  );
  if (input.action === "read") {
    const path = mine ? undefined : desktopCollaborationPath(row, subject);
    return {
      document: { ...nativeMailboxDocument(row, mine), ...(mine || path ? { canSave: true } : {}),
        ...(mine && row.shareHash && row.snapshot.shareCollaboration ? { collaborationShared: true } : {}),
        ...(path ? { desktopEditUrl: mailboxPublicOrigin() + path } : {}) },
      ...(mine ? { fingerprint: row.snapshot.fingerprint } : {}),
    };
  }
  if (input.action === "receiveBook") {
    if (!mine) await linkShelfCopy(subject, row);
    const document = nativeMailboxDocument(row, mine);
    return { storyId: shelfCopyId(subject, row), title: document.title, chapters: document.chapters,
      shotRanges: document.media.find(item => item.finished)?.shotRanges ?? [] };
  }
  if (input.action === "videoReview" || input.action === "videoClip") {
    return nativeMailboxVideo(subject, row, mine, input.action === "videoClip"
      ? { thread: input.thread, clip: input.clip } : undefined);
  }
  if (input.action === "updates") {
    if (!mine) throw new Error("mailbox_scope_changed");
    const pairs = await authoredCollaborations(row.userId, row.sourceStoryId);
    for (const { thread, collaboration } of pairs) {
      if (collaboration.handoffId === row.id && collaboration.generation === row.shareHash)
        await refreshMailboxThread(row.userId, thread.id).catch(() => {});
    }
    const updates = await mailboxCollaborationUpdates(row.userId, row.sourceStoryId, row.id);
    return { updates: updates.map(({ authorName, savedAt, changes, joined }) => ({ authorName, savedAt, changes, joined })) };
  }
  if (
    !mine ||
    (input.action === "share" && input.fingerprint !== row.snapshot.fingerprint)
  )
    throw new Error("mailbox_scope_changed");
  return shareNativeMailbox(subject, input.id, input.action === "revoke", input.action === "share" && input.collaboration === true);
}
export function storyMailboxNativeRoutes() {
  const router = Router();
  router.use(json({ limit: "48kb" }));
  router.post("/mailbox", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const secret = process.env.SHIGUANG_BRIDGE_SECRET || "",
        now = Date.now();
      if (
        !mailboxHandoffEnabled() ||
        secret.length < 32 ||
        !(await accountDatabaseReady())
      )
        return res.status(503).json({ error: "mailbox_unavailable" });
      // The people service signs only its read subset, explicit copy, and
      // collaboration sync/revoke. A normal mini-program bridge request cannot
      // assert a copy grant or people collaboration mutation.
      const peopleKey=process.env.STORY_WEB_PEOPLE_SECRET || "";
      const {action,command}=req.body??{};
      const peopleOnlyAction =
        action === "keepGrantedFilm" ||
        action === "inspectCollaboration" ||
        action === "syncCollaboration" ||
        action === "revokeCollaboration";
      const fromPeople=process.env.STORY_WEB_PEOPLE_ENABLED==="true" &&
        peopleKey.length>=32 && peopleKey!==secret &&
        (peopleOnlyAction || action==="bookFilm" ||
          (action==="workspace" && ["read","chapter","sendContext"].includes(command?.op))) &&
        hasValidBridgeSignature(req,peopleKey,now);
      if (
        (!fromPeople && (peopleOnlyAction || !hasValidBridgeSignature(req, secret, now))) ||
        !(await claimShiguangBridgeNonce(
          req.header("x-shiguang-timestamp")!,
          req.header("x-shiguang-nonce")!,
          now
        ))
      )
        return res.status(401).json({ error: "invalid_signature" });
      const { subject, ...raw } = req.body ?? {};
      if (!/^shiguang:[0-9a-f]{64}$/.test(subject || ""))
        return res.status(400).json({ error: "invalid_input" });
      if(fromPeople){
        const pilot=new Set((process.env.STORY_WEB_PEOPLE_USER_IDS || "").split(",").map(id=>id.trim()).filter(Boolean));
        if (action === "inspectCollaboration" || action === "syncCollaboration" || action === "revokeCollaboration") {
          const ownerUser = await findWechatWalletOwner(subject, true);
          if (!ownerUser || !pilot.has(String(ownerUser)))
            return res.status(403).json({ error: "not_in_pilot" });
          if (action === "inspectCollaboration" && raw.peerSubject === undefined) {
            // Whole-story collaborator listing only requires the verified owner in pilot.
          } else {
            if (typeof raw.peerSubject !== "string" || !/^shiguang:[0-9a-f]{64}$/.test(raw.peerSubject))
              return res.status(400).json({ error: "invalid_input" });
            const peerUser = await findWechatWalletOwner(raw.peerSubject, true);
            if (peerUser && !pilot.has(String(peerUser)))
              return res.status(403).json({ error: "not_in_pilot" });
          }
        } else {
          const subjects=action==="keepGrantedFilm"?[subject,raw.owner]:[subject];
          for(const identity of subjects){
            if(typeof identity!=="string" || !/^shiguang:[0-9a-f]{64}$/.test(identity))
              return res.status(400).json({error:"invalid_input"});
            const user=await findWechatWalletOwner(identity,true);
            if(!user || !pilot.has(String(user)))return res.status(403).json({error:"not_in_pilot"});
          }
        }
      }
      const allowed = raw.action === "workspace"
        ? await allowShiguangBridgeAttempt(subject)
        : await allowShiguangDesktopTransferAttempt(subject);
      if (!allowed)
        return res.status(429).json({ error: "rate_limited" });
      const result = await executeNativeMailbox(
        subject,
        requestSchema.parse(raw)
      );
      return res.json(result);
    } catch (error) {
      if (error instanceof PeopleCollaborationError)
        return res.status(error.status).json({ error: error.code, message: error.message });
      return res.status(409).json({ error: "mailbox_unavailable" });
    }
  });
  return router;
}
export function storyMailboxNativeMediaRoutes() {
  const router = Router();
  router.get("/film-share/:proof", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const film = mailboxHandoffEnabled() && await resolveNativeFilmShare(req.params.proof);
      if (!film) return res.sendStatus(404);
      res.sendFile(film.file, error => {
        if (error && !res.headersSent) res.sendStatus(404);
      });
    } catch {
      if (!res.headersSent) res.sendStatus(503);
    }
  });
  router.get("/book/:storyId/:stamp", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const storyId = Number(req.params.storyId), stamp = Number(req.params.stamp);
      const userId = Number(req.query.u), expires = Number(req.query.e), token = String(req.query.token || "");
      if (!mailboxHandoffEnabled() || ![storyId, stamp, userId, expires].every(value => Number.isSafeInteger(value) && value > 0) ||
          expires <= Date.now() || expires > Date.now() + 20 * 60 * 1000 || !/^[a-f0-9]{64}$/.test(token))
        return res.sendStatus(404);
      const expected = handoffMac(`book-film:${userId}:${storyId}:${stamp}:${expires}`);
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(token))) return res.sendStatus(404);
      const story = await getStoryById(storyId, userId);
      if (!finishedExports(story?.body, storyId).some(film => film.createdAt === stamp)) return res.sendStatus(404);
      res.sendFile(bookFilmFile(storyId, stamp), error => {
        if (error && !res.headersSent) res.sendStatus(404);
      });
    } catch {
      if (!res.headersSent) res.sendStatus(503);
    }
  });
  router.get("/:id/:index", async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const e = Number(req.query.e),
        index = Number(req.params.index),
        token = String(req.query.token || ""),
        hasViewer = req.query.u !== undefined,
        viewer = hasViewer ? Number(req.query.u) : undefined;
      if (
        !mailboxHandoffEnabled() ||
        !Number.isSafeInteger(e) ||
        e <= Date.now() ||
        e > Date.now() + 20 * 60 * 1000 ||
        !Number.isSafeInteger(index) ||
        index < 0 ||
        (hasViewer && (!Number.isSafeInteger(viewer) || (viewer as number) <= 0)) ||
        !/^[a-f0-9]{64}$/.test(token)
      )
        return res.sendStatus(404);
      const row = await getMailboxHandoff(req.params.id);
      if (!row?.confirmedAt) return res.sendStatus(404);
      const expected = handoffMac(
        `media:${row.id}:${index}:${e}:${row.shareHash ?? "private"}${hasViewer ? `:u=${viewer}` : ""}`
      );
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(token)))
        return res.sendStatus(404);
      if (hasViewer) {
        try {
          await assertCollaboratorNotRevoked(row, viewer as number);
        } catch {
          return res.sendStatus(404);
        }
      }
      const m = nativeMailboxMedia(row)[index];
      if (!m?.file) return res.sendStatus(404);
      if (
        m.kind === "video" &&
        !/^mailbox-[a-f0-9-]+\.(mp4|webm|mov)$/.test(m.file)
      )
        return res.sendStatus(404);
      const file =
        m.kind === "video"
          ? path.join(localVideoDir(), m.file)
          : resolveManagedAudioPath(m.file);
      if (m.kind === "audio")
        res.type(
          /wav/.test(m.format || "")
            ? "audio/wav"
            : /ogg/.test(m.format || "")
              ? "audio/ogg"
              : /mp4|m4a|mov/.test(m.format || "")
                ? "audio/mp4"
                : "audio/mpeg"
        );
      res.sendFile(file, error => {
        if (error && !res.headersSent) res.sendStatus(404);
      });
    } catch {
      if (!res.headersSent) res.sendStatus(503);
    }
  });
  return router;
}
