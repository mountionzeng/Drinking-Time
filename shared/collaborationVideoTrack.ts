export type CollaborationVideoClip = {
  id: string;
  shotNo?: number;
  mediaKind?: "image" | "audio" | "subtitle";
  /** Reference to an authorized new sound in this track's assets. */
  audioAssetId?: string;
  /** This viewer already owns the recording from the initial handoff. */
  ownAudioId?: number;
  audioEdit?: Pick<import("./timelineAudioModel").AudioClip, "sourceInFrame" | "sourceOutFrame" | "gain" | "muted" | "fadeInFrames" | "fadeOutFrames"> & {
    kind: import("./timelineAudioModel").AudioTrackKind;
  };
  label?: string;
  startFrame: number;
  durationFrames: number;
  previousStartFrame?: number;
  previousDurationFrames?: number;
  change: "added" | "updated" | "removed";
  /** Present only on a live, adoptable placement. */
  revision?: string;
};

export function describeCollaborationClipChange(
  clip: Pick<
    CollaborationVideoClip,
    | "change"
    | "mediaKind"
    | "shotNo"
    | "startFrame"
    | "durationFrames"
    | "previousStartFrame"
    | "previousDurationFrames"
  >
): string {
  const shot = clip.shotNo ? `第 ${clip.shotNo} 镜` : "一段视频";
  if (!clip.mediaKind) {
    if (clip.change === "added") return `新增了${shot}`;
    if (clip.change === "removed") return `移除了${shot}`;
    if (
      clip.previousDurationFrames !== undefined &&
      clip.durationFrames < clip.previousDurationFrames
    )
      return `缩短了${shot}`;
    if (
      clip.previousDurationFrames !== undefined &&
      clip.durationFrames > clip.previousDurationFrames
    )
      return `加长了${shot}`;
    if (
      clip.previousStartFrame !== undefined &&
      clip.startFrame !== clip.previousStartFrame
    )
      return `移动了${shot}`;
    return `调整了${shot}`;
  }
  if (clip.mediaKind === "subtitle") {
    if (clip.change === "added") return "新增了字幕";
    if (clip.change === "removed") return "移除了字幕";
    return "修改了字幕";
  }
  if (clip.mediaKind === "audio") {
    if (clip.change === "added") return "新增了音频";
    if (clip.change === "removed") return "移除了音频";
    return "调整了音频";
  }
  if (clip.change === "added") return "新增了图片";
  if (clip.change === "removed") return "移除了图片";
  return "调整了图片";
}

export type CollaborationVideoTrack = {
  id: string;
  authorName: string;
  isStoryAuthor?: true;
  avatarUrl?: string;
  clips: CollaborationVideoClip[];
  assets?: CollaborationAsset[];
};

export type CollaborationAsset = { id: string; kind: "image" | "video" | "audio"; label: string; revision: string };
export type AdoptPeerClip = { storyId: number; threadId: string; clipId: string; revision: string; expectedVersion: number; layer: number;
  targetTrackId?: string; startFrame?: number; audioKind?: import("./timelineAudioModel").AudioTrackKind };
