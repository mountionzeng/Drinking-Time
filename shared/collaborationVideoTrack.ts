export type CollaborationVideoClip = {
  id: string;
  shotNo?: number;
  mediaKind?: "image" | "audio" | "subtitle";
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
  startFrame?: number; audioKind?: import("./timelineAudioModel").AudioTrackKind };
