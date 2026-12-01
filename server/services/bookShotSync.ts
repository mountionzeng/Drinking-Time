import { linkedScenePrompt } from "../../shared/bookShotLinks";
import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { readBookShotChapter, shotDirections, shotMediaDirections, type BookShotChapter } from "../../shared/bookShotDocument";
import { recordStoryboardFieldVersions, STORYBOARD_VERSIONED_FIELDS } from "../../shared/storyboardFieldVersions";
import { getStoryById } from "../repositories/stories";
import { listChapters } from "../repositories/chapters";
import { getStoryImageAssets } from "./imageAssets";
import { inheritBookFrameParameters } from "./bookVideoShotContinuity";
import { getStoryRevision } from "./storySync";
import { persistPreparedStoryBody, StoryBodyRevisionConflictError } from "./storyBodyPersistence";
import { loadOwnedStoryTimelineEnvelope } from "../persistence/storyVisualPersistence";
import { updateStoryAndTimelineAtomic } from "../repositories/timelines";
import { withBookFrameClips, type BookFrameCue } from "./bookFrameClips";
import { buildTimelineLayout } from "../../shared/timelineLayout";

type Data = Record<string, unknown>;
function record(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
}
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function linkedShotChanges(body: Data, chapters: BookShotChapter[], images: Map<string, number>, userId: number, storyId: number, previousChapter?: BookShotChapter) {
  const priorShots = previousChapter ? readBookShotChapter(previousChapter).shots : [];
  const previousPrimary = new Map(priorShots.map(shot => [shot.id, shot.images.find(image => !image.videoUrl)?.url]));
  let preceding = 0;
  const pages = new Map(chapters.flatMap(chapter => {
    const origin = chapter.blocks.shotTextOrigin;
    const offset = origin ? (origin.shotNo ?? 1) - 1 : preceding;
    const { shots } = readBookShotChapter(chapter, undefined, offset);
    if (!origin) preceding += shots.length;
    return shots.map(s => [s.id, s] as const);
  }));
  const previous = Array.isArray(body.shots) ? body.shots.map(record) : [];
  const baselines = {...record(body.bookShotSourceHashes)};
  let changed = false;
  const pictures = new Map<string, {before: number[]; after: number[]}>();
  const timedPictures = new Map<string, { cues: BookFrameCue[]; previous: Map<string, number> }>();
  const shots = previous.map(shot => {
    const link = record(shot.publishingVideo);
    const source = pages.get(String(link.draftShotId));
    if (!source || !Array.isArray(link.sourceModuleIds)) return shot;
    const key = String(shot.stableShotId);
    const last = record(baselines[key]);
    const next = {...shot};
    const hashes: Data = {...last};
    const dirs = shotDirections(source.notes);
    const media = shotMediaDirections(dirs, source.title);
    const timing = dirs.timing.filter(line => /旁白|对白|开口|收住|风声|音效|音乐|声音|静音|静默|说完/.test(line));
    const values = {
      promptDraft: linkedScenePrompt(media.picture,source.link),
      videoPrompt: media.video,
      cameraMove: dirs.motion.join("\n"),
      dialogue: source.dialogueText,
      sound: [...dirs.audio, ...timing, ...source.audio.filter(a=>a.storyId===storyId).map(a=>a.label+"："+a.title+" "+a.url)].join("\n"),
      scriptText: source.text,
    };
    for (const [field, value] of Object.entries(values)) {
      const hash = fingerprint(value);
      if (last[field] === hash) continue;
      hashes[field] = hash;
      // A projection upgrade must not replace an independent edit to a previously synced field.
      const legacy = field === "promptDraft" ? [...dirs.other, ...dirs.picture].join("\n") || source.title :
        field === "videoPrompt" ? dirs.motion.join("\n") || dirs.picture.filter(line => /静止|固定镜头|推近|拉远|摇镜|移镜|跟拍|跟随|平移|切到|切回|切入|叠化|淡出|淡入/.test(line)).join("\n") : undefined;
      const editedSound = field === "sound" && last.sound && last.sound !== fingerprint(shot.sound ?? "");
      const editedLinkedPicture=field==="promptDraft" && source.link?.reason==="同一场景" && last[field] && last[field]!==fingerprint(shot[field] ?? "");
      if (!editedLinkedPicture && !editedSound && (legacy === undefined || last[field] !== fingerprint(legacy) || shot[field] === legacy)) next[field] = value;
      changed = true;
    }
    const ids = [...new Set(source.images.map(i=>images.get(i.url)).filter((id): id is number=>id !== undefined))];
    const previousIds = Array.isArray(link.referenceImageIds) ? link.referenceImageIds.filter((n): n is number=>typeof n === "number") : [];
    const refs = fingerprint(ids);
    const meta = {...link, sourceModuleIds: source.sourceModuleIds};
    const timed = source.images.filter(image => !image.videoUrl && image.atFrame !== undefined);
    const cues = timed.flatMap(image => {
      const imageId = images.get(image.url);
      return imageId ? [{ moduleId: image.moduleId, imageId, url: image.url, atFrame: image.atFrame! }] : [];
    });
    const cueHash = fingerprint(cues);
    if ((timed.length || last.timedPictures) && timed.length === cues.length && last.timedPictures !== cueHash) {
      hashes.timedPictures = cueHash;
      const previous = new Map(Object.entries(record(last.pictureOffsets)).filter((entry): entry is [string, number] => typeof entry[1] === "number"));
      hashes.pictureOffsets = Object.fromEntries(cues.map(cue => [cue.moduleId, cue.atFrame]));
      timedPictures.set(key, { cues, previous });
      changed = true;
    }
    const oldUrl = previousPrimary.get(source.id);
    const changedPrimary = oldUrl && oldUrl !== source.images.find(image => !image.videoUrl)?.url ? images.get(oldUrl) : undefined;
    if (source.images.every(i=>images.has(i.url)) && (last.images !== refs || changedPrimary !== undefined)) {
      hashes.images = refs;
      Object.assign(meta,{referenceImageIds: ids, referenceImageId: ids[0]});
      next.generationParams = inheritBookFrameParameters(shot.generationParams,{referenceFrameImageIds:previousIds},{referenceFrameImageIds:ids});
      pictures.set(key,{before:changedPrimary === undefined ? previousIds : [changedPrimary],after:ids});
      changed = true;
    }
    if (JSON.stringify(source.sourceModuleIds) !== JSON.stringify(link.sourceModuleIds)) changed = true;
    next.publishingVideo = meta;
    baselines[key] = hashes;
    return next;
  });
  if (!changed) return;
  return { pictures, timedPictures, body:{...body, shots, bookShotSourceHashes:baselines, storyboardFieldVersions:recordStoryboardFieldVersions({
    state:body.storyboardFieldVersions, beforeShots:previous, afterShots:shots, fields:STORYBOARD_VERSIONED_FIELDS,
    now:Date.now(),source:"edited",editorUserId:userId
  })}};
}

export async function syncLinkedShots(owner: {storyId:number; userId:number}, previousChapter?: BookShotChapter) {
  for (let attempt=0; attempt<4; attempt++) {
    const story = await getStoryById(owner.storyId,owner.userId);
    if (!story) throw new TRPCError({code:"NOT_FOUND"});
    const body = record(story.body);
    if (!Array.isArray(body.shots) || !body.shots.some(s=>String(record(record(s).publishingVideo).draftShotId ?? "").startsWith("book-shot-"))) return;
    const chapters = await listChapters(owner.storyId,owner.userId,"storyboard");
    const assets = await getStoryImageAssets(owner.storyId,owner.userId);
    const changes = linkedShotChanges(body,chapters,new Map(assets.filter(a=>a.availability!=="missing" && a.status!=="rejected").map(a=>[a.imageUrl,a.id])),owner.userId,owner.storyId,previousChapter);
    if (!changes) return;
    const revision = getStoryRevision(body);
    const nextStoryBody = {...changes.body,_revision:revision+1};
    if (changes.pictures.size || changes.timedPictures.size) {
      const timeline = await loadOwnedStoryTimelineEnvelope(owner);
      if (timeline && Array.isArray(timeline.items)) {
        let updated = false;
        const starts = new Map(buildTimelineLayout(timeline.items).map(row => [row.item.stableShotId, row.startFrame]));
        const items = timeline.items.map(original => {
          const cues = changes.timedPictures.get(original.stableShotId);
          const item = cues ? withBookFrameClips(original, cues.cues, cues.previous, starts.get(original.stableShotId) ?? 0) : original;
          if (cues) updated = true;
          const ref = changes.pictures.get(item.stableShotId);
          if (!ref || (item.referencedImageId != null && !ref.before.includes(item.referencedImageId)) || (item.referencedImageId ?? null)===(ref.after[0] ?? null)) return item;
          updated = true;
          return {...item,referencedImageId:ref.after[0] ?? null};
        });
        if (updated) {
          try {
            await updateStoryAndTimelineAtomic({...owner,expectedStoryRevision:revision,expectedTimelineVersion:timeline.version,
              nextStoryBody,nextTimeline:{items,overlays:timeline.overlays,visualLayerState:timeline.visualLayerState},recordVideoRevision:true});
            return;
          } catch (error) {
            if (error instanceof Error && /^(故事|时间轴)已经更新/.test(error.message)) continue;
            throw error;
          }
        }
      }
    }
    try {
      await persistPreparedStoryBody({...owner,expectedRevision:revision, body:nextStoryBody});
      return;
    } catch (error) { if (!(error instanceof StoryBodyRevisionConflictError)) throw error; }
  }
  throw new TRPCError({code:"CONFLICT",message:"书稿或剪辑正在更新，请稍后重试。"});
}
