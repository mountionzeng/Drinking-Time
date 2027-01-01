import { startReceivedFilm } from "../repositories/startReceivedFilm";
import { prepareWechatMailboxHandoff } from "../services/storyMailboxHandoff";
import { TRPCError } from "@trpc/server";
import { wechatLoginQrConfigured } from "../services/wechatLoginQr";
import {
  getMailboxHandoff,
  mailboxHandoffCanCreate,
  mailboxWechatBinding,
  prepareWechatFriendInvite,
  storyFriendInvites,
  revokeFriendInvite,
} from "../repositories/storyMailboxHandoff";
import { mailboxSelectionSchema } from "../../shared/storyMailboxSelection";
import { captureMailboxPackage } from "../repositories/storyMailboxPackage";
import { mailboxParts } from "../repositories/storyMailboxSelection";
import { z } from "zod";
import { router, protectedProcedure, publicProcedure } from "../_core/trpc";
import {
  mailboxContacts,
  mailboxEntries,
  mailboxEntry,
  mailboxThreads,
  markMailboxRead,
  removeMailboxContact,
  resolveMailboxContact,
} from "../repositories/storyMailbox";
import { nativeMailboxDocument } from "../services/storyMailboxNativeView";
import {
  previewMailboxStory,
  sendMailboxStory,
  refreshMailboxThread,
  mailboxStoryChoices,
} from "../repositories/storyMailboxActions";
import { mailboxCollaborationInvite } from "../../shared/mailboxCollaboration";
import {
  adoptMailboxCollaborationChapter, mailboxCollaborationUpdates, reviewMailboxCollaboration,
  refreshStoryCollaborations, mailboxPeerVideoTracks, collaborationPreferences, changeCollaborationPreference,
} from "../repositories/storyMailboxCollaborationReview";
import { authorizeMailboxCollaboration, webFriendInvitation } from "../repositories/storyMailboxCollaboration";
import { receiveMailboxStory, joinMailboxCollaboration, existingCollaboratorCopy, assertCollaboratorNotRevoked } from "../repositories/storyMailboxImport";
import { AUDIO_TRACK_KINDS } from "../../shared/timelineAudioModel";
import { adoptPeerAsset } from "../repositories/storyMailboxAdoptAsset";
import { STORY_BRIEF_RATIOS } from "../../shared/storyBrief";
import { adoptMailboxClip } from "../repositories/storyMailboxAdoptClip";
import { publishMailboxMemory, readMailboxMemory } from "../repositories/storyMailboxMemory";
const contact = z.object({ contactId: z.string().length(43) });
export const storyMailboxRouter = router({
  publishMemory: protectedProcedure.input(contact.extend({
    storyId: z.number().int().positive(),
    markdown: z.string().trim().min(1).max(12_000),
    brief: z.object({ artStyle: z.string().trim().min(1).max(80).optional(),
      aspectRatio: z.enum(STORY_BRIEF_RATIOS).optional() }).strict().optional(),
  }).and(z.union([
    z.object({ requestId: z.string().uuid(), threadId: z.never().optional() }),
    z.object({ threadId: z.string().uuid(), expectedVersion: z.number().int().positive(), requestId: z.never().optional() }),
  ]))).mutation(({ ctx, input }) =>
    publishMailboxMemory(ctx.user.id, ctx.user.name?.trim().slice(0, 100) || "朋友", input)
  ),
  memoryVersion: protectedProcedure.input(z.object({ entryId: z.string().uuid() }))
    .query(({ ctx, input }) => {
      ctx.res.setHeader?.("Cache-Control", "private, no-store");
      return readMailboxMemory(ctx.user.id, input.entryId);
    }),
  friendInviteInfo: publicProcedure.input(mailboxCollaborationInvite)
    .query(async ({ ctx, input }) => {
      ctx.res.setHeader?.("Cache-Control", "private, no-store");
      const row = await webFriendInvitation(input);
      return row ? { title: row.snapshot.title, canEdit: Boolean(row.snapshot.shareCollaboration) } : null;
    }),
  collaborationInvite: protectedProcedure.input(mailboxCollaborationInvite)
    .query(async ({ ctx, input }) => {
      ctx.res.setHeader?.("Cache-Control", "private, no-store");
      const web = await webFriendInvitation(input);
      if (web) {
        const own = web.userId === ctx.user.id;
        if (!own) await assertCollaboratorNotRevoked(web, ctx.user.id);
        const copyStoryId = own ? null : await existingCollaboratorCopy(web, ctx.user.id, Boolean(web.snapshot.shareCollaboration));
        return { title: web.snapshot.title, partial: Boolean(web.snapshot.selection), own, ...(own ? { sourceStoryId: web.sourceStoryId } : {}), canEdit: Boolean(web.snapshot.shareCollaboration),
          copyStoryId,
          document: nativeMailboxDocument(web, false, own ? undefined : ctx.user.id) };
      }
      const { row } = await authorizeMailboxCollaboration(ctx.user.id, input);
      await assertCollaboratorNotRevoked(row, ctx.user.id);
      const copyStoryId = await existingCollaboratorCopy(row, ctx.user.id);
      return { title: row.snapshot.title, partial: Boolean(row.snapshot.selection), ...(copyStoryId ? { copyStoryId } : {}) };
    }),
  joinCollaboration: protectedProcedure.input(mailboxCollaborationInvite)
    .mutation(({ ctx, input }) => joinMailboxCollaboration(ctx.user.id, input)),
  collaborations: protectedProcedure.input(z.object({ storyId: z.number().int().positive() }))
    .query(({ ctx, input }) => mailboxCollaborationUpdates(ctx.user.id, input.storyId)),
  startReceivedFilm: protectedProcedure.input(z.object({
    storyId: z.number().int().positive(), exportedAt: z.number().int().positive(),
  })).mutation(({ ctx, input }) => startReceivedFilm(ctx.user.id, input.storyId, input.exportedAt)),
  collaborationPreferences: protectedProcedure.input(z.object({storyId:z.number().int().positive()}))
    .query(({ctx,input})=>collaborationPreferences(ctx.user.id,input.storyId)),
  changeCollaborationPreference: protectedProcedure.input(z.object({storyId:z.number().int().positive(),
    threadId:z.string().uuid(),field:z.enum(["push","receive"]),enabled:z.boolean()}).strict())
    .mutation(({ctx,input})=>changeCollaborationPreference(ctx.user.id,input.storyId,input)),
  refreshCollaborations: protectedProcedure.input(z.object({ storyId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await refreshStoryCollaborations(ctx.user.id, input.storyId);
      return mailboxCollaborationUpdates(ctx.user.id, input.storyId);
    }),
  peerVideoTracks: protectedProcedure.input(z.object({ storyId: z.number().int().positive() }))
    .query(({ ctx, input }) => {
      ctx.res.setHeader?.("Cache-Control", "private, no-store");
      return mailboxPeerVideoTracks(ctx.user.id, input.storyId);
    }),
  adoptPeerClip: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), threadId: z.string().uuid(),
    clipId: z.string().min(1).max(200), revision: z.string().regex(/^[a-f0-9]{64}$/), expectedVersion: z.number().int().nonnegative(),
    layer: z.number().int().min(0).max(63) })).mutation(({ ctx, input }) => adoptMailboxClip(ctx.user.id, input)),
  adoptPeerMedia: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), threadId: z.string().uuid(),
    clipId: z.string().max(512).regex(/^(audio|subtitle):.+$/), revision: z.string().regex(/^[a-f0-9]{64}$/),
    expectedVersion: z.number().int().nonnegative(), targetTrackId: z.string().min(1).max(200).optional(),
    audioKind: z.enum(AUDIO_TRACK_KINDS).optional(), layer: z.literal(0) }))
    .mutation(({ ctx, input }) => adoptPeerAsset(ctx.user.id, input)),
  adoptPeerAsset: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), threadId: z.string().uuid(),
    clipId: z.string().regex(/^asset:(image|video|audio):[1-9]\d*$/), revision: z.string().regex(/^[a-f0-9]{64}$/),
    expectedVersion: z.number().int().nonnegative(), startFrame: z.number().int().min(0).max(2_147_483_647),
    layer: z.number().int().min(0).max(63), audioKind: z.enum(AUDIO_TRACK_KINDS).optional() }))
    .mutation(({ ctx, input }) => adoptPeerAsset(ctx.user.id, input)),
  refreshPeerVideoTracks: protectedProcedure.input(z.object({ storyId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await refreshStoryCollaborations(ctx.user.id, input.storyId);
      return mailboxPeerVideoTracks(ctx.user.id, input.storyId);
    }),
  reviewCollaboration: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), entryId: z.string().uuid() }))
    .query(({ ctx, input }) => {
      ctx.res.setHeader?.("Cache-Control", "private, no-store");
      return reviewMailboxCollaboration(ctx.user.id, input.storyId, input.entryId);
    }),
  adoptCollaborationText: protectedProcedure.input(z.object({ storyId: z.number().int().positive(),
    entryId: z.string().uuid(), friendChapterId: z.number().int().nonnegative(),
    expectedVersion:z.number().int().nonnegative().optional(),scope:z.string().length(64).optional() }))
    .mutation(({ ctx, input }) => adoptMailboxCollaborationChapter(ctx.user.id, input.storyId, input.entryId, input.friendChapterId,input.expectedVersion,input.scope)),
  nativeStatus: protectedProcedure.query(async ({ ctx }) => ({
    friendInviteEnabled: mailboxHandoffCanCreate(ctx.user.id),
    enabled: mailboxHandoffCanCreate(ctx.user.id) && wechatLoginQrConfigured(),
    bound:
      mailboxHandoffCanCreate(ctx.user.id) &&
      Boolean(await mailboxWechatBinding(ctx.user.id)),
  })),
  prepareFriendInvite: protectedProcedure
    .input(z.object({
      mode: z.enum(["edit", "view"]),
      storyId: z.number().int().positive(),
      selection: mailboxSelectionSchema.optional(),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      requestId: z.string().uuid(),
    }).strict())
    .mutation(({ ctx, input }) => prepareWechatFriendInvite(ctx.user.id, input)),
  friendInvites: protectedProcedure.input(z.object({ storyId: z.number().int().positive() }))
    .query(({ ctx, input }) => {
      ctx.res.setHeader?.("Cache-Control", "private, no-store");
      return storyFriendInvites(ctx.user.id, input.storyId);
    }),
  revokeFriendInvite: protectedProcedure.input(z.object({ storyId: z.number().int().positive(), id: z.string().uuid() }))
    .mutation(({ ctx, input }) => revokeFriendInvite(ctx.user.id, input.storyId, input.id)),
  nativeCreate: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        selection: mailboxSelectionSchema.optional(),
        fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
        requestId: z.string().uuid(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      return prepareWechatMailboxHandoff(ctx.user.id, input);
    }),
  nativePoll: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const row = await getMailboxHandoff(input.id);
      if (!row || row.userId !== ctx.user.id)
        throw new TRPCError({ code: "NOT_FOUND" });
      return {
        confirmed: Boolean(row.confirmedAt),
        expired: !row.confirmedAt && row.expiresAt.getTime() <= Date.now(),
      };
    }),

  parts: protectedProcedure
    .input(z.object({ storyId: z.number().int().positive() }))
    .query(async ({ ctx, input }) =>
      mailboxParts(await captureMailboxPackage(input.storyId, ctx.user.id))
    ),
  contacts: protectedProcedure.query(async ({ ctx }) =>
    (await mailboxContacts(ctx.user.id)).map(c => c.public)
  ),
  stories: protectedProcedure.query(({ ctx }) =>
    mailboxStoryChoices(ctx.user.id)
  ),
  history: protectedProcedure
    .input(
      contact.extend({
        cursor: z
          .object({ at: z.string().datetime(), id: z.string().uuid() })
          .optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const person = await resolveMailboxContact(ctx.user.id, input.contactId);
      return mailboxEntries(ctx.user.id, person.peerId, input.cursor);
    }),
  threads: protectedProcedure.input(contact).query(async ({ ctx, input }) => {
    const person = await resolveMailboxContact(ctx.user.id, input.contactId);
    return (await mailboxThreads(ctx.user.id))
      .filter(
        t => t.senderId === person.peerId || t.recipientId === person.peerId
      )
      .map(t => ({
        id: t.id,
        ownStoryId:
          t.senderId === ctx.user.id ? t.sourceStoryId : t.copyStoryId,
      }));
  }),
  preview: protectedProcedure
    .input(
      z.object({
        storyId: z.number().int().positive(),
        selection: mailboxSelectionSchema.optional(),
      })
    )
    .query(({ ctx, input }) =>
      previewMailboxStory(ctx.user.id, input.storyId, input.selection)
    ),
  send: protectedProcedure
    .input(
      contact.extend({
        storyId: z.number().int().positive(),
        requestId: z.string().uuid(),
        fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
        selection: mailboxSelectionSchema.optional(),
        note: z.string().trim().max(2000).default(""),
      })
    )
    .mutation(({ ctx, input }) => sendMailboxStory(ctx.user.id, input)),
  refresh: protectedProcedure
    .input(z.object({ threadId: z.string().uuid() }))
    .mutation(({ ctx, input }) =>
      refreshMailboxThread(ctx.user.id, input.threadId)
    ),
  receive: protectedProcedure
    .input(z.object({ entryId: z.string().uuid(), targetStoryId: z.number().int().positive().optional() }))
    .mutation(({ ctx, input }) =>
      receiveMailboxStory(ctx.user.id, input.entryId, input.targetStoryId)
    ),
  seenCollaboration: protectedProcedure.input(z.object({ entryId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const row = await mailboxEntry(ctx.user.id, input.entryId);
      if (row.recipientId !== ctx.user.id) throw new TRPCError({code:"FORBIDDEN"});
      await markMailboxRead(ctx.user.id, row.senderId, [row.id]);
      return {ok:true};
    }),
  markRead: protectedProcedure
    .input(contact.extend({ entryIds: z.array(z.string().uuid()).max(30) }))
    .mutation(async ({ ctx, input }) => {
      const person = await resolveMailboxContact(ctx.user.id, input.contactId);
      await markMailboxRead(ctx.user.id, person.peerId, input.entryIds);
      return { ok: true };
    }),
  removeContact: protectedProcedure
    .input(contact)
    .mutation(async ({ ctx, input }) => {
      const person = await resolveMailboxContact(ctx.user.id, input.contactId);
      await removeMailboxContact(ctx.user.id, person.peerId);
      return { ok: true };
    }),
});
