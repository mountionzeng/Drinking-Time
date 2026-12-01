import { useCallback, useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { estimateStoryboardMaskedEditCost } from "@shared/imageRenderCost";
import { buildChatImageRemixRequest, type ChatImageRef } from "./chatImageRefs";
import {
  generateTwoImageCandidates,
  orderTwoImageReferences,
  twoImageInstruction,
  twoImageReply,
} from "./twoImageChat";
import { storySpineStore } from "./spine/storySpine";

type Candidate = { imageId: number; imageUrl: string; index: number; warning?: string };
type Draft = {
  refs: ChatImageRef[];
  instruction: string;
  shotId?: string;
  shotLabel: string;
  unitCost: number;
  requestIds?: string[];
};
type State = {
  scope: string;
  status: "confirming" | "generating" | "done" | "uncertain";
  draft: Draft;
  candidates: Candidate[];
  adopted: number[];
  error?: string;
};
const storageKey = (accountId: number, storyId: number, book: boolean) =>
  `dt:two-image-chat:${accountId}:${storyId}${book ? ":book" : ""}`;

export function useTwoImageChat(input: {
  storyId: number | null;
  accountId: number | null;
  book?: boolean;
  adopt: (imageId: number, shotId: string) => Promise<void>;
}) {
  const { storyId, accountId } = input;
  const book = Boolean(input.book);
  const scope = `${accountId}:${storyId}${book ? ":book" : ""}`;
  const [state, setState] = useState<State | null>(null);
  const live = useRef(input);
  live.current = input;
  const lock = useRef(false);
  const generate = trpc.storyAgent.generateForMobile.useMutation();
  const utils = trpc.useUtils();
  const save = useCallback(
    (next: State | null, sid = storyId, uid = accountId) => {
      if (sid && uid) {
        try {
          if (next)
            localStorage.setItem(storageKey(uid, sid, book), JSON.stringify(next));
          else localStorage.removeItem(storageKey(uid, sid, book));
        } catch {
          /* Keep the in-memory result. */
        }
      }
      if (live.current.storyId === sid && live.current.accountId === uid && Boolean(live.current.book) === book)
        setState(next);
    },
    [storyId, accountId, book]
  );
  useEffect(() => {
    try {
      const raw =
        storyId && accountId
          ? localStorage.getItem(storageKey(accountId, storyId, book))
          : null;
      const parsed = raw ? (JSON.parse(raw) as State) : null;
      const saved = parsed && parsed.draft && Array.isArray(parsed.candidates) && Array.isArray(parsed.adopted) &&
        ["confirming", "generating", "done", "uncertain"].includes(parsed.status)
        ? { ...parsed, scope } : null;
      setState(
        saved?.status === "generating"
          ? {
              ...saved,
              status: "uncertain",
              error: "刷新时图片任务仍在进行，请先在仓库查看，避免重复生成。",
            }
          : saved
      );
    } catch {
      setState(null);
    }
  }, [storyId, accountId, book, scope]);
  const arm = useCallback(
    (
      refs: ChatImageRef[],
      instruction: string,
      shotId?: string,
      shotLabel = ""
    ) => {
      if (
        !storyId ||
        !accountId ||
        (!book && !shotId) ||
        !instruction.trim() ||
        !refs.length ||
        lock.current || (book && state?.scope === scope && (state.status === "uncertain" || state.status === "generating"))
      )
        return false;
      const request = buildChatImageRemixRequest({ refs, instruction });
      if ("error" in request) return false;
      save({
        scope,
        status: "confirming",
        draft: {
          refs,
          instruction,
          shotId,
          shotLabel,
          unitCost: estimateStoryboardMaskedEditCost().estimatedCny,
          ...(book ? {requestIds:[crypto.randomUUID(), crypto.randomUUID()]} : {}),
        },
        candidates: [],
        adopted: [],
      });
      return true;
    },
    [accountId, storyId, save, scope, book, state]
  );
  const answer = useCallback(
    async (text: string): Promise<boolean> => {
      if (!state || !storyId || !accountId || state.scope !== scope) return false;
      const command =
        state.status === "confirming" || state.status === "done"
          ? twoImageReply(text, state.status)
          : null;
      if (!command) return false;
      if (command.kind === "cancel") {
        save(null);
        return true;
      }
      if (command.kind === "confirm") {
        const current = () =>
          live.current.storyId === storyId &&
          live.current.accountId === accountId &&
          Boolean(live.current.book) === book &&
          storySpineStore.getState().activeStoryId === storyId;
        if (lock.current || book && !current()) return true;
        lock.current = true;
        const { draft } = state;
        const next: State = { ...state, status: "generating" };
        save(next);
        try {
          const errors: string[] = [];
          const { candidates, failures } = await generateTwoImageCandidates(
            async index => {
              // In the book tray the author can explicitly promote any selected image to be the base.
              const ordered = book ? { refs: draft.refs, lockedBase: false } : orderTwoImageReferences(draft.refs, draft.instruction);
              const instruction = twoImageInstruction(draft.instruction, index, ordered.lockedBase);
              const request = buildChatImageRemixRequest({
                refs: ordered.refs,
                instruction,
              });
              if ("error" in request) throw Error(request.error);
              const requestId = draft.requestIds?.[index];
              if (book && !requestId) throw Error("报价已过期，请重新报价。");
              const result = await generate.mutateAsync({
                storyId,
                ...(book ? {bookChatImageIds:ordered.refs.map(ref => ref.imageId), shotImageRequestId:requestId} : {}),
                conversationShotId: draft.shotId,
                prompt: request.prompt,
                explicitInstruction: request.explicitInstruction,
                remixEdit: true,
                referenceImageUrl: request.referenceImageUrl,
                referenceContextImageUrls: request.referenceContextImageUrls,
                imageProvider: "gpt-image",
                costConfirmation: {
                  accepted: true,
                  estimatedCny: draft.unitCost,
                },
              }).catch(error => {
                errors.push(`第${index + 1}张：${error instanceof Error ? error.message : "请核对原任务。"}`);
                throw error;
              });
              if (book && requestId && result.status !== "ok" && ("recoveryPending" in result && result.recoveryPending || "providerTaskId" in result && result.providerTaskId)) {
                for (let attempt = 0; attempt < 15 && current(); attempt++) {
                  await new Promise(resolve => setTimeout(resolve, 8000));
                  if (!current()) break;
                  const saved = await utils.client.storyAgent.recoverStoryboardImage.mutate({storyId,requestId});
                  if (saved.status === "ok") return {index,imageId:saved.imageId,imageUrl:saved.imageUrl};
                  if (!saved.recoveryPending) { errors.push(`第${index+1}张：${saved.error}`); break; }
                }
              }
              if (result.status !== "ok" || !result.imageId || !result.imageUrl) {
                if ("error" in result && result.error && !errors.some(e=>e.startsWith(`第${index+1}张：`))) errors.push(`第${index+1}张：${result.error}`);
                throw Error(
                  ("error" in result && result.error) || "图片尚未返回"
                );
              }
              return {
                imageId: result.imageId,
                imageUrl: result.imageUrl,
                warning: "timelinePlacementWarning" in result ? result.timelinePlacementWarning : undefined,
                index,
              };
            }
          );
          save(
            {
              ...next,
              status: candidates.length ? "done" : "uncertain",
              candidates,
              error: failures
                ? errors.join(" ") || "图片尚未全部取回，请先核对原单。"
                : candidates.find(candidate => candidate.warning)?.warning,
            },
            storyId,
            accountId
          );
          if (current())
            void Promise.allSettled([utils.storyAgent.storyMaterialState.invalidate({ storyId }), utils.storyAgent.chatImageRevisions.invalidate({ storyId })]);
        } finally {
          lock.current = false;
        }
        return true;
      }
      if (lock.current || !state.draft.shotId) return true;
      const chosen = command.indices.map(i =>
        state.candidates.find(candidate => candidate.index === i)
      );
      if (chosen.some(candidate => !candidate)) return true;
      lock.current = true;
      let next = state;
      try {
        for (const candidate of chosen) {
          if (!candidate || next.adopted.includes(candidate.index)) continue;
          if (
            live.current.storyId !== storyId ||
            live.current.accountId !== accountId ||
            storySpineStore.getState().activeStoryId !== storyId
          )
            break;
          await live.current.adopt(candidate.imageId, state.draft.shotId);
          next = { ...next, adopted: [...next.adopted, candidate.index] };
          save(next, storyId, accountId);
        }
      } catch (error) {
        save(
          {
            ...next,
            error:
              error instanceof Error
                ? error.message
                : "加入镜头失败，图片仍在仓库。",
          },
          storyId,
          accountId
        );
      } finally {
        lock.current = false;
      }
      return true;
    },
    [state, storyId, accountId, generate, save, utils, scope, book]
  );
  const revise = (text: string) => {
    if (state?.scope !== scope || state?.status !== "done" || !/(改|调整|修改|change|edit)/i.test(text))
      return false;
    const match = text.match(/(?:第\s*)?([12一二])\s*(?:张|幅|image)/i);
    if (!match) return false;
    const index = /[1一]/.test(match[1]) ? 0 : 1;
    const candidate = state.candidates.find(item => item.index === index);
    if (!candidate) return false;
    return arm(
      [
        {
          imageId: candidate.imageId,
          imageUrl: candidate.imageUrl,
          label: `第 ${index + 1} 张`,
        },
      ],
      text,
      state.draft.shotId,
      state.draft.shotLabel
    );
  };
  const dismiss = () => {
    if (state?.status !== "generating" && !lock.current) save(null);
  };
  const recover = async () => {
    if (!book || !storyId || state?.scope !== scope || !state.draft.requestIds || lock.current) return;
    lock.current = true;
    try {
      const candidates = [...state.candidates];
      const errors: string[] = [];
      await Promise.all(state.draft.requestIds.map(async (requestId, index) => {
        if (candidates.some(c => c.index === index)) return;
        try {
          const r = await utils.client.storyAgent.recoverStoryboardImage.mutate({storyId,requestId});
          if (r.status === "ok") candidates.push({index,imageId:r.imageId,imageUrl:r.imageUrl});
          else errors.push(`第${index+1}张：${r.error}`);
        } catch { errors.push(`第${index+1}张的原单暂时无法查询。`); }
      }));
      save({...state, candidates:candidates.sort((a,b)=>a.index-b.index), status:candidates.length ? "done" : "uncertain", error:errors.join(" ") || undefined});
      void utils.storyAgent.storyMaterialState.invalidate({storyId});
    } finally { lock.current = false; }
  };
  return { state: state?.scope === scope ? state : null, arm, answer, revise, dismiss, recover };
}
