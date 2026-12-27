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
  change: "added" | "updated" | "removed";
  /** Present only on a live, adoptable placement. */
  revision?: string;
};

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
