import type { CollaborationVideoClip } from "../../shared/collaborationVideoTrack";
import { DEFAULT_TIMELINE_TRANSFORM, DEFAULT_TIMELINE_VIDEO_EFFECTS, STORY_TIMELINE_FPS, type TimelineTransform, type TimelineVideoEffects, timelineOffsetMsToFrames, timelineImageClipStartFrame, timelineMsToFrames, type StoryTimelineItem } from "../../shared/storyMaterial";
import { normalizeAudioState } from "../../shared/timelineAudioModel";
import { normalizeSubtitleState } from "../../shared/timelineSubtitleModel";
import { projectLegacyTimelineMedia } from "../services/legacyTimelineMedia";
import { buildTimelineLayout, overlayVisualLayer } from "../../shared/timelineLayout";
import { mailboxDigest, mailboxRecord, type MailboxPackage } from "./storyMailboxPackage";
import { decodeStoryTimelinePayload } from "./timelineCodec";

type VideoData = Pick<MailboxPackage, "body"> & {
  timeline: ({ items: unknown; overlays?: unknown; extensions?: Record<string, unknown> }) | null;
  videos: Array<Pick<MailboxPackage["videos"][number], "id" | "videoUrl" | "videoKey" | "durationSec" | "aspectRatio">>;
  videoFiles?: MailboxPackage["videoFiles"];
  selections: Array<Pick<MailboxPackage["selections"][number], "stableShotId" | "rangeId" | "takeId">>;
  ranges: Array<Pick<MailboxPackage["ranges"][number], "id" | "startSec" | "endSec">>;
};

export function mailboxTimelineItems(pkg: Pick<VideoData, "timeline">): StoryTimelineItem[] {
  const items = decodeStoryTimelinePayload(pkg.timeline?.items).items;
  if (!Array.isArray(items)) return [];
  return items.filter((item): item is StoryTimelineItem => item && typeof item.stableShotId === "string" &&
    typeof item.plannedDurationMs === "number" && Number.isFinite(item.plannedDurationMs));
}

type VideoSource = { takeId: number; startSec?: number; endSec?: number; effects?: TimelineVideoEffects; transform?: TimelineTransform };

export function placedVideos(pkg: VideoData) {
  const rows = buildTimelineLayout(mailboxTimelineItems(pkg).filter(item => item.included !== false));
  const takes = new Set(pkg.videos.map(take => take.id));
  const selected = new Map(pkg.selections.map(selection => [selection.stableShotId, selection]));
  const ranges = new Map(pkg.ranges.map(range => [range.id, range]));
  const shots = Array.isArray(pkg.body.shots) ? pkg.body.shots.map(mailboxRecord) : [];
  const numberFor = new Map(shots.map(shot => [shot.stableShotId, Number(shot.shotNo)]));
  const placements = new Map<string, Omit<CollaborationVideoClip, "change"> & { fingerprint: string; source: VideoSource }>();
  function add(id: string, shot: string, startFrame: number, durationFrames: number, edit: unknown, source: VideoSource) {
    if (!Number.isFinite(startFrame) || !Number.isFinite(durationFrames) || durationFrames <= 0) return;
    const shotNo = numberFor.get(shot);
    placements.set(id, { id, startFrame, durationFrames, ...(shotNo && shotNo > 0 ? { shotNo } : {}),
      fingerprint: mailboxDigest([startFrame, durationFrames, edit]), source });
  }
  for (const { item, startFrame, durationFrames } of rows) {
    const selection = selected.get(item.stableShotId);
    const primary = item.primaryVideoEdit;
    const takeId = primary?.takeId ?? selection?.takeId;
    if (takeId != null && takes.has(takeId) && !item.visualClipsReplacePrimary) {
      const range = selection?.rangeId != null ? ranges.get(selection.rangeId) : undefined;
      add(`primary:${item.stableShotId}`, item.stableShotId, startFrame, durationFrames,
        [takeId, primary ?? (range && [range.startSec, range.endSec]), item.visualLayer, item.stackOrder, item.transform],
        { takeId, startSec: primary?.sourceStartSec ?? range?.startSec, endSec: primary?.sourceEndSec ?? range?.endSec, effects: primary?.effects, transform: item.transform });
    }
    for (const clip of item.visualClips ?? []) {
      if (!takes.has(clip.takeId)) continue;
      const offset = timelineOffsetMsToFrames(clip.offsetMs);
      add(`clip:${clip.id}`, item.stableShotId, startFrame + offset,
        timelineMsToFrames(clip.durationMs),
        [clip.takeId, clip.sourceStartSec, clip.sourceEndSec, clip.visualLayer ?? item.visualLayer, clip.effects, clip.transform],
        { takeId: clip.takeId, startSec: clip.sourceStartSec, endSec: clip.sourceEndSec, effects: clip.effects, transform: clip.transform });
    }
  }
  const overlays = pkg.timeline?.overlays ?? decodeStoryTimelinePayload(pkg.timeline?.items).overlays;
  if (Array.isArray(overlays)) {
    for (const overlay of overlays) {
      if (overlay?.kind !== "generated-video" || !takes.has(overlay.takeId)) continue;
      add(`overlay:${overlay.id}`, overlay.sourceStableShotId, overlay.startFrame,
        overlay.mediaEndFrame - overlay.startFrame,
        [overlay.takeId, overlayVisualLayer(overlay), overlay.stackOrder, overlay.transform, overlay.effects],
        { takeId: overlay.takeId, effects: overlay.effects, transform: overlay.transform });
    }
  }
  return placements;
}

/** Compare against what this person received. A later text save preserves previous video changes. */
export function mailboxVideoChanges(baseline: VideoData, latest: VideoData, adoptable = false): CollaborationVideoClip[] {
  const before = placedVideos(baseline);
  const after = placedVideos(latest);
  const changes: CollaborationVideoClip[] = [];
  for (const [id, { fingerprint, source: _, ...clip }] of after) {
    const previous = before.get(id);
    if (previous?.fingerprint !== fingerprint)
      changes.push({
        ...clip,
        ...(previous
          ? {
              previousStartFrame: previous.startFrame,
              previousDurationFrames: previous.durationFrames,
            }
          : {}),
        change: previous ? "updated" : "added",
        ...(adoptable ? { revision: fingerprint } : {}),
      });
  }
  for (const [id, { fingerprint: _, source: _source, ...clip }] of before) {
    if (!after.has(id)) changes.push({ ...clip, change: "removed" });
  }
  return changes.sort((a, b) => a.startFrame - b.startFrame);
}

/** Compare the other editorial media by their stable placement identity, in each person's own story. */
export function mailboxMediaChanges(before: VideoData, after: VideoData, assets: readonly { id: string; kind: string; revision?: string }[] = [],
  live = false, common?: ReadonlyMap<number, number>): CollaborationVideoClip[] {
  const sounds = new Map(assets.filter(a => a.kind === "audio").map(a => [a.id, a]));
  function placements(data: VideoData) {
    const output = new Map<string, { clip: Omit<CollaborationVideoClip, "change">; digest: string }>();
    const put = (id: string, mediaKind: NonNullable<CollaborationVideoClip["mediaKind"]>, startFrame: number,
      durationFrames: number, label: string, value: unknown) => {
      if (durationFrames <= 0) return;
      const clip = { id, mediaKind, startFrame, durationFrames, label };
      output.set(id, { clip, digest: mailboxDigest([clip, value]) });
    };
    for (const row of buildTimelineLayout(mailboxTimelineItems(data).filter(item => item.included !== false))) {
      const { item } = row;
      for (const image of item.imageClips ?? [])
        put("image:" + image.id, "image", timelineImageClipStartFrame(image, row.startFrame), image.durationFrames, image.label, image);
      if (item.referencedImageId || Object.keys(item.imageTransforms ?? {}).length || Object.keys(item.imageTextOverlays ?? {}).length)
        put("shot-image:" + item.stableShotId, "image", row.startFrame, row.durationFrames, "", [item.referencedImageId, item.imageTransforms, item.imageTextOverlays, item.transform, item.visualLayer]);
    }
    const extensions = data.timeline?.extensions ?? decodeStoryTimelinePayload(data.timeline?.items).extensions;
    const legacy = projectLegacyTimelineMedia(data.body);
    const audio = extensions?.audioTracks == null ? legacy.audioState : normalizeAudioState(extensions.audioTracks);
    for (const track of audio.tracks) for (const clip of track.clips) {
      const id = "audio:" + clip.id;
      put(id, "audio", clip.timelineStartFrame, clip.durationFrames, "", [track.kind, track.muted, track.defaultGain, clip]);
      const asset = "asset:audio:" + clip.assetId;
      const entry = output.get(id);
      const sound = sounds.get(asset);
      const own = common?.get(clip.assetId);
      if (data === after && entry && (sound || own)) {
        const { sourceInFrame, sourceOutFrame, gain, muted, fadeInFrames, fadeOutFrames } = clip;
        if (own) entry.clip.ownAudioId = own;
        else entry.clip.audioAssetId = asset;
        entry.clip.audioEdit = { kind: track.kind, sourceInFrame, sourceOutFrame, gain, muted, fadeInFrames, fadeOutFrames };
        entry.clip.revision = mailboxDigest([entry.digest, own, sound?.id, sound?.revision]);
      }
    }
    const subtitles = extensions?.subtitleTracks == null ? legacy.subtitleState : normalizeSubtitleState(extensions.subtitleTracks);
    for (const track of subtitles.tracks) for (const cue of track.cues)
      put("subtitle:" + track.id + ":" + cue.id, "subtitle", cue.startFrame, cue.durationFrames, cue.text, track.placement);
    return output;
  }
  const a = placements(before), b = placements(after);
  const changes: CollaborationVideoClip[] = [];
  for (const [id, entry] of b) if (a.get(id)?.digest !== entry.digest) {
    if (entry.clip.mediaKind === "subtitle" && live) entry.clip.revision = entry.digest;
    changes.push({ ...entry.clip, change: a.has(id) ? "updated" : "added" });
  }
  for (const [id, entry] of a) if (!b.has(id)) changes.push({ ...entry.clip, change: "removed" });
  return changes;
}

/** Resolve only a currently changed placement. Never give the browser the underlying take URL. */
export function changedPreviewSegment(baseline: VideoData, latest: VideoData, id: string) {
  const placement = placedVideos(latest).get(id);
  if (!placement || placedVideos(baseline).get(id)?.fingerprint === placement.fingerprint) return;
  const { source } = placement;
  const take = latest.videos.find(row => row.id === source.takeId);
  if (!take?.videoUrl) return;
  const file = latest.videoFiles
    ? latest.videoFiles[take.videoUrl]
    : take.videoUrl === `/api/videos/${take.videoKey}` && new RegExp(`^take-${take.id}\\.(mp4|webm|mov)$`).test(take.videoKey ?? "")
      ? take.videoKey : undefined;
  if (!file || !/^(?:take-\d+|mailbox-[a-f0-9-]+)\.(mp4|webm|mov)$/.test(file)) return;
  const durationSec = placement.durationFrames / STORY_TIMELINE_FPS;
  const requestedStart = source.startSec ?? 0;
  const preferredRate = source.effects?.playbackRate ?? 1;
  if (!Number.isFinite(requestedStart) || requestedStart < 0 || !Number.isFinite(preferredRate)) return;
  const rate = Math.min(4, Math.max(0.25, preferredRate));
  const endSec = Math.min(take.durationSec ?? Infinity, source.endSec ?? Infinity);
  const sourceDurationSec = Math.min(endSec - requestedStart, durationSec * rate);
  if (!Number.isFinite(sourceDurationSec) || sourceDurationSec <= 0) return;
  const effects = { ...DEFAULT_TIMELINE_VIDEO_EFFECTS, ...source.effects, playbackRate: rate };
  const startSec = effects.reverse && Number.isFinite(endSec) ? endSec - sourceDurationSec : requestedStart;
  const transform = { ...DEFAULT_TIMELINE_TRANSFORM, ...source.transform };
  return { file, startSec, sourceDurationSec, durationSec, effects, transform, aspectRatio: take.aspectRatio,
    shotNo: placement.shotNo ?? 0, stableShotId: id };
}

export function collaborationPlacement(baseline: VideoData, latest: VideoData, id: string) {
  const before = placedVideos(baseline).get(id);
  const after = placedVideos(latest).get(id);
  if (!after || before?.fingerprint === after.fingerprint) return;
  const ownerItem = mailboxTimelineItems(latest).find(item => id === `primary:${item.stableShotId}` ||
    item.visualClips?.some(clip => id === `clip:${clip.id}`));
  const overlays = latest.timeline?.overlays ?? decodeStoryTimelinePayload(latest.timeline?.items).overlays;
  const shot = ownerItem?.stableShotId ?? (Array.isArray(overlays) ? overlays.find(o => id === `overlay:${o.id}`)?.sourceStableShotId : undefined);
  if (typeof shot !== "string") return;
  return { revision: after.fingerprint, start: after.startFrame, frames: after.durationFrames, shot, existed: !!before };
}
