import { create } from "zustand";
import type { SentenceEdit } from './sentenceEditTarget';
import type { BookRewriteTarget } from '@shared/bookRewrite';
import type { LayoutModuleContext } from '@shared/layoutModuleContext';

export type BookModuleActions = {
  scope: string;
  storyId: number;
  chapterId?: number;
  modules: { id: string; text: string }[];
  convert(id: string, kind: "image" | "music"): void;
  merge(ids: string[]): void;
  linkIllustration?(blockId:string,url:string,paragraphId:string):Promise<void>;
  composeImage?(instruction?: string, ids?: string[]): Promise<void>;
  applyPicturePlan?(descriptions: string[], mode: "split" | "append", target: { moduleId?: string; shotNo?: number }): Promise<void>;
  preparePreviousTailPlan?(shotNo: number, previousShotNo: number): Promise<string | undefined>;
  selectVideoFrame?(shotNo: number, sourceKey: string, ordinal: string): Promise<string | undefined>;
  editPicture?(source: import("./BookFrameChip").BookPictureChatSource): void;
  resumeImageComposition?(task: import('@shared/bookModuleImageTask').BookModuleImageTask, openParameters?: boolean): Promise<void>;
  captureRewrite?(module: LayoutModuleContext): BookRewriteTarget | undefined;
  chapterDocument?: { body: string; blocks: import('./chapterBlockTree').WritingBlock[]; chapterId: string };
  locateSentenceEdit?(edit: SentenceEdit): BookRewriteTarget | undefined;
  replaceRewrite?(target: BookRewriteTarget, text: string): void;
};

// Commands belong to the mounted editor and use its existing undo/save flow.
export const useBookModuleActions = create<{
  session: BookModuleActions | null;
  setSession(session: BookModuleActions | null): void;
}>(set => ({ session: null, setSession: session => set({ session }) }));
