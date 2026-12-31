import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { TRPCError } from "@trpc/server";
import * as s from "../../drizzle/schema";
import { probeVideoFileMetadata } from "../services/videoConform";
import { memoryState } from "./runtime";
import { insertFilmClip } from "./keepGrantedFilm";
import {
  mailboxGone,
  requireMailboxPair,
  withMailboxPair,
} from "./storyMailbox";
import { bookFilmFile, finishedExports } from "./storyMailboxBookFilm";
import {
  describeCollaborationScope,
  storyCollaborations,
} from "./storyMailboxCollaborationReview";
import {
  getMailboxHandoff,
  handoffMac,
  mailboxHandoffEnabled,
} from "./storyMailboxHandoff";
import { jsonRecord, persistedStoryBodyRevision } from "./storyValues";

export async function startReceivedFilm(
  userId: number,
  storyId: number,
  exportedAt: number
) {
  const pair = (await storyCollaborations(userId, storyId)).find(
    p => p.thread.recipientId === userId && p.thread.copyStoryId === storyId
  );
  if (!pair || !mailboxHandoffEnabled()) throw mailboxGone();
  const { senderId, id } = pair.thread;
  let staged: string | undefined;
  let rollback = () => {};
  try {
    return await withMailboxPair(
      userId,
      senderId,
      async sql => {
        await requireMailboxPair(sql, userId, senderId);
        const [origin] = sql
          ? await sql
              .select()
              .from(s.storyMailboxEntries)
              .where(eq(s.storyMailboxEntries.id, id))
              .for("update")
          : memoryState.storyMailboxEntries.filter(e => e.id === id);
        const grant = origin?.snapshot.collaboration;
        if (
          !grant ||
          grant.revokedAt ||
          origin.receivedStoryId !== storyId ||
          origin.senderId !== senderId ||
          origin.recipientId !== userId
        )
          throw mailboxGone();
        const live = await getMailboxHandoff(grant.handoffId, sql);
        if (
          !live?.confirmedAt ||
          !live.snapshot.shareCollaboration ||
          live.userId !== senderId ||
          live.sourceStoryId !== pair.thread.sourceStoryId ||
          !live.shareHash ||
          live.shareHash !== grant.generation ||
          ![origin.snapshot, live.snapshot].every(snapshot =>
            describeCollaborationScope(
              snapshot
            ).grantedFilmExportedAts?.includes(exportedAt)
          ) ||
          !origin.snapshot.videoFiles[
            `/api/videos/export-${live.sourceStoryId}-${exportedAt}.mp4`
          ]
        )
          throw mailboxGone();

        const [story] = sql
          ? await sql
              .select()
              .from(s.stories)
              .where(
                and(eq(s.stories.id, storyId), eq(s.stories.userId, userId))
              )
              .for("update")
          : memoryState.stories.filter(
              row => row.id === storyId && row.userId === userId
            );
        if (!story) throw mailboxGone();
        const idempotencyKey = handoffMac(
          JSON.stringify(["received-film", userId, storyId, exportedAt])
        );
        const takes = sql
          ? await sql
              .select({ idempotencyKey: s.videoTakes.idempotencyKey })
              .from(s.videoTakes)
              .where(eq(s.videoTakes.storyId, storyId))
              .for("update")
          : memoryState.videoTakes.filter(row => row.storyId === storyId);
        if (takes.some(t => t.idempotencyKey === idempotencyKey))
          return { storyId };
        const expectedBody = story.body;
        const body = jsonRecord(expectedBody);
        if (
          !finishedExports(body, storyId).some(f => f.createdAt === exportedAt)
        )
          throw mailboxGone();
        const occupied = sql
          ? (
              await sql
                .select({ id: s.storyTimelines.id })
                .from(s.storyTimelines)
                .where(eq(s.storyTimelines.storyId, storyId))
                .limit(1)
                .for("update")
            ).length ||
            (
              await sql
                .select({ id: s.videoTimelineSelections.id })
                .from(s.videoTimelineSelections)
                .where(eq(s.videoTimelineSelections.storyId, storyId))
                .limit(1)
                .for("update")
            ).length
          : [
              ...memoryState.storyTimelines,
              ...memoryState.videoTimelineSelections,
            ].some(row => row.storyId === storyId);
        if (
          occupied ||
          takes.length ||
          (body.shots != null &&
            (!Array.isArray(body.shots) || body.shots.length))
        )
          throw new TRPCError({
            code: "CONFLICT",
            message: "已有剪辑或素材，请刷新后查看。",
          });
        const source = bookFilmFile(storyId, exportedAt);
        const { durationSec, aspectRatio } =
          await probeVideoFileMetadata(source);
        if (!durationSec) throw mailboxGone();
        const stableShotId = "shot-" + randomUUID();
        const at = new Date();
        const next = {
          ...body,
          _revision: persistedStoryBodyRevision(body) + 1,
          shots: [
            {
              stableShotId,
              shotNo: 1,
              title: "成片",
              scriptText: "",
              dialogue: "",
            },
          ],
        };
        await insertFilmClip(
          sql,
          {
            storyId,
            userId,
            stableShotId,
            source,
            durationSec,
            aspectRatio,
            idempotencyKey,
            at,
            libraryOnly: false,
          },
          (file, takeId) => {
            staged = file;
            if (sql) return;
            if (
              story.body !== expectedBody ||
              !memoryState.stories.includes(story)
            )
              throw new TRPCError({
                code: "CONFLICT",
                message: "副本已更新，请刷新后再试。",
              });
            const before = { body: story.body, updatedAt: story.updatedAt };
            rollback = () => {
              Object.assign(story, before);
              memoryState.videoTakes = memoryState.videoTakes.filter(
                t => t.id !== takeId
              );
              memoryState.videoTimelineSelections =
                memoryState.videoTimelineSelections.filter(
                  t => t.takeId !== takeId
                );
              memoryState.storyTimelines = memoryState.storyTimelines.filter(
                t => t.storyId !== storyId
              );
            };
          }
        );
        if (sql)
          await sql
            .update(s.stories)
            .set({ body: next, updatedAt: at })
            .where(eq(s.stories.id, storyId));
        else Object.assign(story, { body: next, updatedAt: at });
        return { storyId };
      },
      () => rollback()
    );
  } catch (error) {
    if (staged) await unlink(staged).catch(() => {});
    throw error;
  }
}
