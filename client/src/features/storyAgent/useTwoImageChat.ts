import { useCallback, useEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { IMAGE_TASK_POLL_MS, shouldKeepPolling } from "@/lib/imageTaskPolling";
import { isConnectionError } from "@/lib/isConnectionError";
import { estimateStoryboardMaskedEditCost } from "@shared/imageRenderCost";
import { buildChatImageRemixRequest, type ChatImageRef } from "./chatImageRefs";
import {
  generateImageCandidates,
  twoImageRenderInput,
  type BookCandidateOptions,
  twoImageReply,
} from "./twoImageChat";
import { storySpineStore } from "./spine/storySpine";
import { chatImageRefsStore } from "./chatImageRefsStore";
import { MAX_CHAT_IMAGE_REFS } from "@shared/chatImageRefs";

type Candidate = { imageId: number; imageUrl: string; index: number; warning?: string };
type Draft = {
  refs: ChatImageRef[];
  instruction: string;
  shotId?: string;
  shotLabel: string;
  unitCost: number;
  requestIds?: string[];
  bookEdits?: BookCandidateOptions["bookEdits"];
  singleOutput?: BookCandidateOptions["singleOutput"];
};
type State = {
  scope: string;
  status: "confirming" | "generating" | "done" | "uncertain";
  draft: Draft;
  candidates: Candidate[];
  adopted: number[];
  error?: string;
  nextReceiptCheckAt?: number;
};
const storageKey = (accountId: number, storyId: number, book: boolean) =>
  `dt:two-image-chat:${accountId}:${storyId}${book ? ":book" : ""}`;

export function useTwoImageChat(input: {
  storyId: number | null;
  accountId: number | null;
  book?: boolean;
  recordTurn?: (storyId:number, action:string, reply:string)=>void;
  adopt: (imageId: number, shotId: string) => Promise<void>;
}) {
  const { storyId, accountId } = input;
  const book = Boolean(input.book);
  const scope = `${accountId}:${storyId}${book ? ":book" : ""}`;
  const [state, setState] = useState<State | null>(null);
  const live = useRef(input);
  live.current = input;
  const lock = useRef(false);
  const restoredReceipt = useRef<{key:string; startedAt:number} | null>(null);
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
    restoredReceipt.current = null;
    try {
      const raw =
        storyId && accountId
          ? localStorage.getItem(storageKey(accountId, storyId, book))
          : null;
      const parsed = raw ? (JSON.parse(raw) as State) : null;
      const saved = parsed && parsed.draft && Array.isArray(parsed.candidates) && Array.isArray(parsed.adopted) &&
        ["confirming", "generating", "done", "uncertain"].includes(parsed.status)
        ? { ...parsed, scope } : null;
      const single = saved?.draft.singleOutput;
      if (book && storyId && saved?.status === "confirming" && single &&
          (single.refs.length === 1 || single.editSelectedFrame) &&
          saved.draft.refs?.length === single.refs.length && storySpineStore.getState().activeStoryId === storyId) {
        const tray = chatImageRefsStore.getState();
        if ((tray.storyId !== storyId || !tray.refs.length) && saved.draft.refs.every((ref,i)=>
          Number.isSafeInteger(ref.imageId) && ref.imageUrl && ref.imageId === single.refs[i].imageId))
          for (const ref of saved.draft.refs) tray.toggle(storyId,ref);
      }
      setState(
        saved?.status === "generating"
          ? {
              ...saved,
              status: "uncertain",
              error: book && saved.draft.requestIds?.length ? "正在核对之前的图片任务。" :
                "刷新时图片任务仍在进行，请先在仓库查看，避免重复生成。",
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
      shotLabel = "",
      bookOptions?: BookCandidateOptions,
      placementReceipt?: string
    ) => {
      if (
        !storyId ||
        !accountId ||
        (!book && !shotId) ||
        !instruction.trim() ||
        !refs.length ||
        (bookOptions && (!book || (bookOptions.singleOutput?.editSelectedFrame
          ? refs.length > MAX_CHAT_IMAGE_REFS || refs.length !== bookOptions.singleOutput.refs.length ||
            refs.some((ref,i)=>ref.imageId!==bookOptions.singleOutput!.refs[i].imageId)
          : refs.length !== 2 && !(bookOptions.singleOutput?.refs.length === 1 && refs.length === 1)))) ||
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
          ...bookOptions,
          unitCost: estimateStoryboardMaskedEditCost().estimatedCny,
          ...(book ? {requestIds: Array.from({length: bookOptions?.singleOutput ? 1 : 2}, () => crypto.randomUUID())} : {}),
        },
        candidates: [],
        adopted: [],
      });
      if (bookOptions?.singleOutput) {
        const targets = bookOptions.singleOutput.editSelectedFrame ? refs.slice(0,1) : refs;
        live.current.recordTurn?.(storyId, instruction, [placementReceipt, `修改图片 ${targets.map(ref=>"#"+ref.imageId).join("、")}。请核对报价后确认生成。`].filter(Boolean).join("\n"));
      }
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
          const { candidates, failures } = await generateImageCandidates(
            async index => {
              // In the book tray the author can explicitly promote any selected image to be the base.
              const render = twoImageRenderInput(draft,index,book);
              const request = buildChatImageRemixRequest(render);
              if ("error" in request) throw Error(request.error);
              const requestId = draft.requestIds?.[index];
              if (book && !requestId) throw Error("报价已过期，请重新报价。");
              const result = await generate.mutateAsync({
                storyId,
                ...(book ? {bookChatImageIds:render.refs.map(ref => ref.imageId), shotImageRequestId:requestId} : {}),
                ...(draft.singleOutput ? {bookChatPicture:draft.singleOutput.bookPicture, ...(draft.singleOutput.portraitParentId
                  ? {bookPortraitParentId:draft.singleOutput.portraitParentId} : render.refs.length===2 && !draft.singleOutput.editSelectedFrame ? {bookBackgroundReplacement:true} : {})} : {}),
                ...(draft.bookEdits ? {bookChatPicture:{
                  chapterId:draft.bookEdits.chapterId,moduleId:draft.bookEdits.moduleIds[index],
                }} : {}),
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
              }).catch(async error => {
                if (book && requestId && isConnectionError(error)) {
                  // Read the original receipt before describing a lost HTTP response as a failed render.
                  try {
                    return await utils.client.storyAgent.recoverStoryboardImage.mutate({storyId,requestId});
                  } catch {
                    const message="连接中断，暂时无法核对原单，请用“查询原单”查看结果。";
                    errors.push(message);
                    throw Error(message);
                  }
                }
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
                const pending = "recoveryPending" in result && result.recoveryPending && result.providerTaskId;
                if ("error" in result && result.error && !errors.some(e=>e.startsWith(`第${index+1}张：`)))
                  errors.push(pending ? `第${index+1}张已受理，正在等待原单回图。` : `第${index+1}张：${result.error}`);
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
            }, draft.singleOutput ? 1 : 2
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
          if (current()) {
            if (book && draft.singleOutput) {
              const targets = draft.singleOutput.editSelectedFrame ? draft.refs.slice(0,1) : draft.refs;
              const target = targets.map(ref=>"#"+ref.imageId).join("、");
              const result = candidates.length ? "已生成候选图 " + candidates.map(c=>"#"+c.imageId).join("、")
                : errors.join(" ") || "尚未取得结果，请查询原单。";
              live.current.recordTurn?.(storyId, text, `修改图片 ${target}：${result}`);
            }
            void Promise.allSettled([utils.storyAgent.storyMaterialState.invalidate({ storyId }), utils.storyAgent.chatImageRevisions.invalidate({ storyId })]);
            if (book && candidates.length) void Promise.allSettled([utils.chapters.shotPictures.invalidate({storyId, accountId}),
              utils.bookMedia.feedbackHistory.invalidate({storyId}),
              utils.storyAgent.bookModuleVisualBasis.invalidate({storyId})]);
          }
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
  const recover = useCallback(async () => {
    if (!book || !storyId || !accountId || state?.scope !== scope || !state.draft.requestIds?.length ||
        state.status === "confirming" || state.status === "generating" || lock.current) return;
    lock.current = true;
    try {
      const candidates = [...state.candidates];
      const errors: string[] = [];
      let nextReceiptCheckAt: number | undefined;
      await Promise.all(state.draft.requestIds.map(async (requestId, index) => {
        if (candidates.some(c => c.index === index)) return;
        try {
          const r = await utils.client.storyAgent.recoverStoryboardImage.mutate({storyId,requestId});
          if (r.status === "ok") candidates.push({index,imageId:r.imageId,imageUrl:r.imageUrl});
          else {
            errors.push(`第${index+1}张：${r.error}`);
            if (state.draft.requestIds?.length === 1 && r.recoveryPending && r.providerTaskId) {
              nextReceiptCheckAt = Date.now() + IMAGE_TASK_POLL_MS;
            }
          }
        } catch { errors.push(state.error || `第${index+1}张的原单暂时无法查询。`); }
      }));
      save({...state, candidates:candidates.sort((a,b)=>a.index-b.index), status:candidates.length ? "done" : "uncertain", error:[...new Set(errors)].join(" ") || undefined, nextReceiptCheckAt});
      if (!nextReceiptCheckAt) void utils.storyAgent.storyMaterialState.invalidate({storyId});
      if (candidates.length) void Promise.allSettled([utils.chapters.shotPictures.invalidate({storyId,accountId}),
        utils.bookMedia.feedbackHistory.invalidate({storyId}),
        utils.storyAgent.bookModuleVisualBasis.invalidate({storyId})]);
    } finally { lock.current = false; }
  }, [book, storyId, accountId, scope, state, utils, save]);
  useEffect(() => {
    if (!book || state?.scope !== scope || lock.current || !state.draft.requestIds?.length ||
        !(state.status === "uncertain" || state.status === "done" && state.error) ||
        state.candidates.length >= state.draft.requestIds.length) return;
    const key = JSON.stringify([scope, ...state.draft.requestIds]);
    if (restoredReceipt.current?.key !== key) {
      restoredReceipt.current = {key, startedAt:Date.now()};
      void recover();
    } else if (state.nextReceiptCheckAt && shouldKeepPolling("accepted", restoredReceipt.current.startedAt)) {
      const timer = setTimeout(() => void recover(), Math.max(0, state.nextReceiptCheckAt - Date.now()));
      return () => clearTimeout(timer);
    }
  }, [book, scope, state, recover]);
  return { state: state?.scope === scope ? state : null, arm, answer, revise, dismiss, recover };
}
