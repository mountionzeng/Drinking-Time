import { getStoryImageAssets } from "../services/imageAssets";
import { TRPCError } from "@trpc/server";
import { getStoryById } from "../repositories/stories";
import { bookVideoImageContinuity } from "../services/bookVideoImageContinuity";
import { normalizePublishingDraftState } from "../../shared/publishingDraft";
import { chapterEnabled } from "../../shared/chapterStore";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import { publishingArticleLayoutSchema } from "../../shared/publishingArticleVideo";
import { videoShotEditSchema } from "../../shared/bookVideoCreation";
import {
  listBookVideoRecords,
  proposeBookVideo,
  generateBookVideo,
  editBookVideo,
  adoptBookVideo,
  importBookStoryboard,
} from "../services/bookVideoCreation";
import { listChapters } from "../repositories/chapters";
import { manuscriptFingerprint } from "../services/manuscriptSnapshot";
import { bookVideoImportReview } from "../../shared/bookVideoImportReview";
import { bookProductionChapters } from "../../shared/bookShotFormat";

import { syncLinkedShots } from "../services/bookShotSync";
import { bookRenderPlacement, bookRenderPlacements, confirmBookRender, ensureBookShotVideoLink } from "../services/bookShotVideoLink";
import { withVisualEditServiceLock } from "../services/visualClipEditing";
import { consumeStoryVideoIntent, readStoryVideoIntent } from "../repositories/storyVideoIntent";

const owner = z.object({ storyId: z.number().int().positive() });
const record = owner.extend({ id: z.string().min(8).max(100) });
export const bookVideoRouter = router({
  renderPlacements: protectedProcedure.input(owner.extend({ chapterId: z.number().int().positive() }))
    .query(({ctx,input}) => bookRenderPlacements({ ...input, userId: ctx.user.id }, input.chapterId)),
  renderPlacement: protectedProcedure.input(owner.extend({ stableShotId: z.string().max(128) }))
    .query(({ctx,input}) => bookRenderPlacement({ ...input, userId: ctx.user.id }, input.stableShotId)),
  confirmRender: protectedProcedure.input(owner.extend({
    takeId: z.number().int().positive(), chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(100),
    expectedChapterVersion: z.number().int().positive(), expectedTimelineVersion: z.number().int().nonnegative().nullable(),
    expectedTakeId: z.number().int().positive().nullable(),
  })).mutation(({ctx,input}) => withVisualEditServiceLock(input.storyId, ctx.user.id,
    () => confirmBookRender({ ...input, userId: ctx.user.id }))),
  /** The mini app leaves its video idea here; the generation UI reads it before asking again. */
  videoIntent: protectedProcedure.input(owner).query(async ({ ctx, input }) =>
    (await readStoryVideoIntent(ctx.user.id, input.storyId)) ?? null
  ),
  consumeVideoIntent: protectedProcedure.input(owner.extend({ revision: z.number().int().positive() }))
    .mutation(({ ctx, input }) => consumeStoryVideoIntent(ctx.user.id, input.storyId, input.revision)),
  ensureShotLink: protectedProcedure.input(owner.extend({ chapterId: z.number().int().positive(), moduleId: z.string().min(1).max(100),
    expectedChapterVersion: z.number().int().positive() })).mutation(({ctx,input}) => ensureBookShotVideoLink({ ...input, userId: ctx.user.id })),
  syncLinkedShots: protectedProcedure.input(owner).mutation(async ({ctx,input}) => {
    if (chapterEnabled()) await syncLinkedShots({...input,userId:ctx.user.id});
    return {ok:true};
  }),
  importReview: protectedProcedure.input(owner.extend({ chapterId: z.number().int().positive().optional() })).query(async ({ ctx, input }) => {
    if (!await getStoryById(input.storyId, ctx.user.id)) throw new TRPCError({ code: "NOT_FOUND" });
    const chapters = await listChapters(input.storyId, ctx.user.id, "storyboard");
    const selection = bookProductionChapters(chapters, input.chapterId);
    if (input.chapterId && !selection.length) throw new TRPCError({ code: "NOT_FOUND", message: "当前分镜工作稿不存在" });
    return { ...bookVideoImportReview(input.storyId, selection), fingerprint: manuscriptFingerprint(chapters) };
  }),
  importStoryboard: protectedProcedure
    .input(record.extend({ chapterId: z.number().int().positive(), expectedFingerprint: z.string().min(1).max(128) }))
    .mutation(({ ctx, input }) => importBookStoryboard({ ...input, userId: ctx.user.id,
      actor: { userId: ctx.user.id, name: ctx.user.name || "未设置称呼" } })),
  prepareManuscript: protectedProcedure
    .input(owner.extend({ request: z.string().trim().min(1).max(4000) }))
    .mutation(() => {
      if (!chapterEnabled())
        // The legacy article-to-video conversation still works with chapters off.
        return { chapters: [], shotCount: 0, changed: false };
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "请从书页的“生成新版本”生成并确认独立分镜版，原文字版会保留。" });
    }),
  list: protectedProcedure.input(owner).query(async ({ ctx, input }) => {
    const records = await listBookVideoRecords({
      ...input,
      userId: ctx.user.id,
    });
    const assets = await getStoryImageAssets(input.storyId, ctx.user.id);
    const story = await getStoryById(input.storyId, ctx.user.id);
    const body = story?.body as { publishing?: unknown } | undefined;
    const publishing = normalizePublishingDraftState(body?.publishing);
    const confirmed = publishing.versions?.flatMap(version => {
      const candidate=version.videoStoryboard?.confirmed;
      return candidate && candidate.groupId===publishing.activeVideoStoryboardGroupId ? [candidate] : [];
    })[0];
    return {
      records,
      continuity: bookVideoImageContinuity(records, assets, confirmed),
      images: Object.fromEntries(
        assets
          .filter(a => a.availability !== "missing")
          .map(a => [a.id, a.imageUrl])
      ) as Record<number, string>,
    };
  }),
  propose: protectedProcedure
    .input(
      record.extend({
        parentId: z.string().min(8).max(100).optional(),
        versionId: z.string().min(1).max(64),
        request: z.string().trim().min(1).max(4000),
        layout: publishingArticleLayoutSchema,
      })
    )
    .mutation(({ ctx, input }) =>
      proposeBookVideo({ ...input, userId: ctx.user.id, actor: { userId: ctx.user.id, name: ctx.user.name || "未设置称呼" } })
    ),
  generate: protectedProcedure
    .input(record.extend({ confirmBrief: z.boolean().optional() }))
    .mutation(({ ctx, input }) =>
      generateBookVideo({ ...input, userId: ctx.user.id })
    ),
  edit: protectedProcedure
    .input(
      record.extend({
        revision: z.number().int().positive(),
        shots: z.array(videoShotEditSchema).min(1).max(100),
      })
    )
    .mutation(({ ctx, input }) =>
      editBookVideo({ ...input, userId: ctx.user.id })
    ),
  adopt: protectedProcedure
    .input(
      record.extend({
        reviewedRevision: z.number().int().positive().optional(),
      })
    )
    .mutation(({ ctx, input }) =>
      adoptBookVideo({ ...input, userId: ctx.user.id, actor: { userId: ctx.user.id, name: ctx.user.name || "未设置称呼" } })
    ),
});
