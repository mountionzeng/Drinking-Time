import { and, eq } from "drizzle-orm";
import { constants } from "node:fs";
import { copyFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import * as s from "../../drizzle/schema";
import {
  DEFAULT_TIMELINE_TRANSFORM,
  DEFAULT_TIMELINE_VIDEO_EFFECTS,
  timelineMsToFrames,
} from "../../shared/storyMaterial";
import { findWechatWalletOwner } from "../services/accountIdentity";
import { localVideoDir } from "../services/videoMedia";
import { probeVideoFileMetadata } from "../services/videoConform";
import { webStoryRef, webStoryNumber } from "../services/wechatStoryRef";
import { getStoryById } from "./stories";
import { memoryState, nextMemoryId } from "./runtime";
import {
  mailboxGone,
  requireMailboxPair,
  withMailboxPair,
} from "./storyMailbox";
import { handoffMac, mailboxHandoffCanCreate } from "./storyMailboxHandoff";
import { bookFilmFile, findNativeBookFilm } from "./storyMailboxBookFilm";

// Only storyBooks can submit this signed operation after checking the current
// copy grant. A return targets the original owner's signed reference only.
export async function keepGrantedFilm(
  subject: string,
  input: {
    owner: string;
    storyId: string;
    exportedAt: number;
    destinationRef?: string;
  }
) {
  if (process.env.STORY_WEB_PEOPLE_ENABLED !== "true") throw mailboxGone();
  const userId = await findWechatWalletOwner(subject, true);
  if (!userId || !mailboxHandoffCanCreate(userId)) throw mailboxGone();
  const target =
    input.destinationRef === undefined
      ? null
      : webStoryNumber(subject, userId, input.destinationRef);
  if (
    input.destinationRef !== undefined &&
    (!target || !(await getStoryById(target, userId)))
  )
    throw mailboxGone();
  const film = await findNativeBookFilm(
    input.owner,
    input.storyId,
    input.exportedAt
  );
  if (!film || film.userId === userId || !mailboxHandoffCanCreate(film.userId))
    throw mailboxGone();
  const source = bookFilmFile(film.storyId, film.createdAt);
  const { durationSec, aspectRatio } = await probeVideoFileMetadata(source);
  if (!durationSec) throw mailboxGone();
  const idempotencyKey = handoffMac(
    JSON.stringify([
      ...(target ? ["returned-film", target] : ["kept-film"]),
      userId,
      film.userId,
      film.storyId,
      film.createdAt,
    ])
  );
  const receipt = (id: number) => ({ ref: webStoryRef(subject, userId, id) });
  let staged: string | undefined;
  let rollback = () => {};
  try {
    return await withMailboxPair(
      userId,
      film.userId,
      async sql => {
        await requireMailboxPair(sql, userId, film.userId);
        if (target && sql) {
          const [owned] = await sql
            .select({ id: s.stories.id })
            .from(s.stories)
            .where(and(eq(s.stories.id, target), eq(s.stories.userId, userId)))
            .for("update");
          if (!owned) throw mailboxGone();
        }
        const [existing] = sql
          ? await sql
              .select({ storyId: s.videoTakes.storyId })
              .from(s.videoTakes)
              .where(
                and(
                  eq(s.videoTakes.userId, userId),
                  eq(s.videoTakes.idempotencyKey, idempotencyKey)
                )
              )
              .limit(1)
          : memoryState.videoTakes.filter(
              t => t.userId === userId && t.idempotencyKey === idempotencyKey
            );
        if (existing) return receipt(existing.storyId);
        const at = new Date(),
          stableShotId = "shot-" + randomUUID();
        const title =
          "我的剪辑 · " +
          new Date(film.createdAt + 8 * 3600000)
            .toISOString()
            .slice(0, 19)
            .replace("T", " ");
        const story = {
          userId,
          projectId: null,
          title,
          logline: null,
          theme: null,
          arc: null,
          summary: null,
          body: {
            shots: [
              {
                stableShotId,
                shotNo: 1,
                title: "成片",
                scriptText: "",
                dialogue: "",
              },
            ],
          },
          createdAt: at,
          updatedAt: at,
        };
        const storyId =
          target ??
          (sql
            ? Number((await sql.insert(s.stories).values(story))[0].insertId)
            : nextMemoryId("story"));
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
            libraryOnly: Boolean(target),
          },
          (dest, takeId) => {
            staged = dest;
            if (sql) return;
            rollback = () => {
              memoryState.videoTakes = memoryState.videoTakes.filter(
                row => row.id !== takeId
              );
              if (target) return;
              memoryState.stories = memoryState.stories.filter(
                row => row.id !== storyId
              );
              memoryState.videoTimelineSelections =
                memoryState.videoTimelineSelections.filter(
                  row => row.storyId !== storyId
                );
              memoryState.storyTimelines = memoryState.storyTimelines.filter(
                row => row.storyId !== storyId
              );
            };
            if (!target) memoryState.stories.push({ ...story, id: storyId });
          }
        );
        return receipt(storyId);
      },
      () => rollback()
    );
  } catch (error) {
    if (staged) await unlink(staged).catch(() => {});
    throw error;
  }
}

/** Called inside a mailbox transaction. Caller owns authorization and file rollback. */
export async function insertFilmClip(
  sql: import("./storyMailbox").MailboxSql | null,
  {
    storyId,
    userId,
    stableShotId,
    source,
    durationSec,
    aspectRatio,
    idempotencyKey,
    at,
    libraryOnly,
  }: {
    storyId: number;
    userId: number;
    stableShotId: string;
    source: string;
    durationSec: number;
    aspectRatio: string;
    idempotencyKey: string;
    at: Date;
    libraryOnly: boolean;
  },
  onCopy: (dest: string, takeId: number) => void
) {
  const take: Omit<s.VideoTake, "id"> = {
    storyId,
    userId,
    stableShotId,
    model: "collaboration",
    provider: "local",
    status: "available",
    prompt: "",
    sourceImageId: null,
    promptCompilationId: null,
    taskId: null,
    subtitle: null,
    durationSec,
    aspectRatio,
    errorMessage: null,
    parameterSnapshot: null,
    idempotencyKey,
    extractionCapability: "available",
    videoKey: null,
    videoUrl: null,
    createdAt: at,
    updatedAt: at,
  };
  const takeId = sql
    ? Number((await sql.insert(s.videoTakes).values(take))[0].insertId)
    : nextMemoryId("videoTake");
  const videoKey = "take-" + takeId + ".mp4",
    videoUrl = "/api/videos/" + videoKey;
  const dest = path.join(localVideoDir(), videoKey);
  await copyFile(source, dest, constants.COPYFILE_EXCL);
  onCopy(dest, takeId);
  if (sql) {
    await sql
      .update(s.videoTakes)
      .set({ videoKey, videoUrl })
      .where(eq(s.videoTakes.id, takeId));
  } else {
    memoryState.videoTakes.push({
      ...take,
      id: takeId,
      videoKey,
      videoUrl,
    });
  }
  // Unique unassigned shot key keeps the take in the library only.
  if (libraryOnly) return;
  const selection = {
    storyId,
    userId,
    stableShotId,
    takeId,
    rangeId: null,
    selectionType: "full_take" as const,
    createdAt: at,
    updatedAt: at,
  };
  const plannedDurationMs = Math.round(durationSec * 1000);
  const timeline = {
    storyId,
    userId,
    version: 1,
    createdAt: at,
    updatedAt: at,
    items: [
      {
        stableShotId,
        position: 0,
        included: true,
        plannedDurationMs,
        durationFrames: timelineMsToFrames(plannedDurationMs),
        transform: DEFAULT_TIMELINE_TRANSFORM,
        primaryVideoEdit: {
          takeId,
          sourceStartSec: 0,
          sourceEndSec: durationSec,
          effects: DEFAULT_TIMELINE_VIDEO_EFFECTS,
        },
      },
    ],
  };
  if (sql) {
    await sql.insert(s.videoTimelineSelections).values(selection);
    await sql.insert(s.storyTimelines).values(timeline);
  } else {
    memoryState.videoTimelineSelections.push({
      ...selection,
      id: nextMemoryId("videoTimelineSelection"),
    });
    memoryState.storyTimelines.push({
      ...timeline,
      id: nextMemoryId("storyTimeline"),
    });
  }
}
