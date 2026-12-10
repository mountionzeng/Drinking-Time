import { create } from "zustand";
import { chatImageRefsStore, notifyBookDraftImage } from "@/features/storyAgent/chatImageRefsStore";
import type { ChatImageRef } from "@/features/storyAgent/chatImageRefs";

export function focusBookPictureChat(storyId: number) {
  window.dispatchEvent(new CustomEvent("dt:open-creation-chat", {
    detail: { storyId, focusComposer: true, preserveSelection: true },
  }));
}

export function referenceBookPictureForEdit(storyId: number, image: ChatImageRef) {
  const basket = chatImageRefsStore.getState();
  if (basket.storyId !== storyId || !basket.refs.some(ref => ref.imageId === image.imageId)) {
    const rejected = basket.toggle(storyId, image);
    if (rejected) throw new Error(rejected);
  }
  basket.promote(image.imageId);
  useBookMediaSession.getState().setSession(null);
  focusBookPictureChat(storyId);
  notifyBookDraftImage(storyId,image,true);
}
export type BookMediaSession = {
  key: string;
  accountId: number | null;
  epoch: number;
  storyId: number;
  chapterId: number;
  moduleId: string;
  shotNo?: number;
  imageUrl: string;
  motionPrompt?: string;
  candidateImageId?: number;
  renderConfirmedCut?: boolean;
  durationSec?: number;
  startShotVideo?(): void;
  addPicturePlan?(descriptions: string[], mode: "split" | "append"): Promise<void>;
  prepare?(): Promise<void>;
  replace?(
    sourceUrl: string,
    result: { imageUrl?: string; videoUrl?: string; cropped?: boolean },
    options?: { onlyThisPlacement: true }
  ): Promise<boolean>;
};
export const confirmedBookCutToken = (fingerprint: string) => "book-cut:" + fingerprint;
export const useBookMediaSession = create<{
  session: BookMediaSession | null;
  setSession(session: BookMediaSession | null): void;
}>(set => ({ session: null, setSession: session => set({ session }) }));
