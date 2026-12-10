import {
  useBookVersionSelection,
  useReadingSelection,
  selectedBookVersion,
  selectedReading,
} from "../publishingDraft/readingTrialSelection";
import { useVideoStartMessage } from "../bookVideo/useVideoStartMessage";
import { pictureChosenEvent, type PictureShot } from "../publishingAlbum/ShotPictureVersions";
import { trpc } from "@/lib/trpc";
import type { ChatMessage } from "./types";
import { storySpineStore } from "./spine/storySpine";
import type { bookPropStop } from "@shared/bookPropStop";
import { chatImageRefsStore } from "./chatImageRefsStore";
import { useBookPictureFocus } from "../publishingAlbum/bookPictureNavigation";
import { prepareBookShotPictureEvent, recordBookProductionTurn } from "../publishingAlbum/bookProductionChat";
import { matchesBookOrdinal, pictureChatRequest, pictureChatAnswer, type BookPicturePlacement, type BookShotPictureTarget } from "../publishingAlbum/bookPictureChatCue";
import { prepareMountedBook } from "../bookVideo/bookPreparation";

export function receiptPictureShot(row: ChatMessage, shots: PictureShot[]) {
  if (!row.id.startsWith("book-image-progress:")) return;
  const quote = row.selectionQuote;
  if (quote?.stableShotId)
    return shots.find(
      s => "book-shot-" + s.chapterId + "-" + s.moduleId === quote.stableShotId
    );
  if (!row.photoUrl) return;
  const matches = shots.filter(s =>
    s.choices.some(i => i.url === row.photoUrl)
  );
  return matches.length === 1 ? matches[0] : undefined;
}
const label = (n: number) => "第 " + String(n).padStart(2, "0") + " 镜";
const ordinal = "([0-9一二两三四五六七八九十百零]+)";
const frameTarget = "第?\\s*"+ordinal+"\\s*镜(?:头)?\\s*(?:的)?\\s*第\\s*"+ordinal+"\\s*[张幅](?:图片|画面|图像|图)?";
const assignImage = new RegExp("^(?:请|帮我|请帮我)?\\s*(?:把|将)?\\s*(?:这个|这张(?:图片|图)?|这幅图|选中的(?:图片|图)|引用的(?:图片|图))?\\s*(?:放入|放进|放到|插入|用作|用在|放在|作为)\\s*"+frameTarget+"[吧。！!]*$","u");
const replaceImage = new RegExp("^(?:请|帮我|请帮我)?\\s*(?:把|将)?\\s*"+frameTarget+"\\s*(?:换成|改用|替换为|用)\\s*(?:这个|这张(?:图片|图)?|选中的(?:图片|图))[吧。！!]*$","u");
export function bookPicturePlacementRequest(text:string) {
  const match=assignImage.exec(text.trim()) ?? replaceImage.exec(text.trim());
  return match && {shot:match[1], picture:match[2]};
}
export function useBookPictureChat(
  accountId: number | null,
  storyId: number | null,
  enabled: boolean,
  manual: boolean,
  messages: ChatMessage[],
  workingChapterId?: number
) {
  const versionId = useBookVersionSelection(accountId, storyId ?? 0);
  const reading = useReadingSelection(accountId, storyId);
  const utils = trpc.useUtils();
  const scope = {
    accountId: accountId ?? 0,
    storyId: storyId ?? 0,
  };
  const workflow = trpc.bookWorkflow.get.useQuery({storyId: scope.storyId}, {
    enabled: Boolean(enabled && accountId && storyId && reading && !versionId),
  });
  const selected = workflow.data?.state.conversions.find(d => d.id === reading);
  const working = enabled && !versionId && (!reading || (selected?.status === "adopted" &&
    Boolean(selected.adoptedId) && selected.adoptedId === workflow.data?.state.current.storyboard));
  const query = trpc.chapters.shotPictures.useQuery(scope, {
    enabled: Boolean(
      accountId && storyId && storyId > 0 && working
    ),
    retry: false,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
  });
  const shots = working ? (query.data ?? []) : [];
  const editionPictures = trpc.chapters.shotPictures.useQuery({...scope,workingChapterId}, {
    enabled: Boolean(working && workingChapterId && accountId && storyId), retry:false,
  });
  async function withdrawProp(text: string, stop: NonNullable<ReturnType<typeof bookPropStop>>, focused?: number | null) {
    if (!storyId || !accountId || !working) throw new Error("请先回到当前分镜工作稿，再撤销道具沿用。");
    const epoch = storySpineStore.getState().storyScopeEpoch;
    const current = () => {
      const now = storySpineStore.getState();
      return now.storyScopeEpoch === epoch && now.activeStoryId === storyId && now.accountId === accountId &&
        selectedBookVersion(accountId, storyId) === versionId && selectedReading(accountId, storyId) === reading;
    };
    if (!current()) return false;
    const tray = chatImageRefsStore.getState();
    const refs = tray.storyId === storyId ? tray.refs : [];
    const imageId = stop.imageId ?? (refs.length ? (refs.length === 1 ? refs[0].imageId : undefined) : focused);
    if (!imageId) throw new Error("请选中一张改图候选，或在原话里写出它的图片编号，例如 #42。");
    const result = await utils.client.storyAgent.stopBookPropReference.mutate({ storyId, imageId, instruction: text });
    if (current()) recordBookProductionTurn(storyId, text,
      `已撤销图片 #${imageId} 的${result.subject ?? "道具"}沿用。下次准备同镜图片时生效，已采用的图片和画风保留。`);
    await utils.storyAgent.bookModuleVisualBasis.invalidate({ storyId });
    return current();
  }
  function preparePlacement(target: {shot:string; picture:string; inferredSlot?:{chapterId:number; moduleId:string}}, imageId:number) {
    if (!enabled || !accountId || !storyId) throw new Error("请先打开这篇分镜稿。");
    if (reading && !working) throw new Error("请先打开已采用的分镜，再为它选图。");
    const epoch = storySpineStore.getState().storyScopeEpoch;
    function locate(): BookPicturePlacement {
      const now = storySpineStore.getState();
      if (now.accountId !== accountId || now.activeStoryId !== storyId || now.storyScopeEpoch !== epoch ||
        selectedBookVersion(accountId,scope.storyId) !== versionId || selectedReading(accountId,storyId) !== reading)
        throw new Error("稿件已切换，请重新选择。");
      let result: BookPicturePlacement | string | undefined;
      const detail: BookShotPictureTarget = {...scope, shot:target.shot, picture:target.picture, action:"放入图片", edition:{version:versionId,reading},
        placement: value => { result = value; }};
      if (!window.dispatchEvent(new CustomEvent(prepareBookShotPictureEvent,{detail,cancelable:true}))) {
        if (!result || typeof result === "string") throw new Error(result ?? "请重新打开要放入图片的图位。");
        return result;
      }
      // Outside the storyboard editor, retain the displayed catalog's revision for the original full-film command.
      if (workingChapterId) throw new Error("请重新打开要放入图片的图位。");
      const index = shots.findIndex((_,i)=>matchesBookOrdinal(target.shot,i+1));
      const shot = shots[index];
      const slots = shot?.plan?.filter(p=>matchesBookOrdinal(target.picture,p.number));
      if (!shot || slots?.length !== 1) throw new Error("请打开对应分镜并重新选择图位。");
      return {chapterId:shot.chapterId, shotId:shot.moduleId, title:shot.title, shotNo:index+1, pictureModuleId:slots[0].moduleId,
        number:slots[0].number, revision:shot.revision};
    }
    const start = locate();
    if (target.inferredSlot && (target.inferredSlot.chapterId !== start.chapterId || target.inferredSlot.moduleId !== start.pictureModuleId))
      throw new Error("图片的原图位与当前稿件不同，请明确指定要放入的镜头和图位。");
    return async () => {
      const before = locate();
      const sameTarget = (row: BookPicturePlacement) =>
        row.chapterId === start.chapterId &&
        row.shotId === start.shotId &&
        row.pictureModuleId === start.pictureModuleId &&
        row.workingChapterId === start.workingChapterId &&
        row.sourceKey === start.sourceKey;
      if (!sameTarget(before) || before.revision !== start.revision) throw new Error("稿件或图位已变化，请重新选择。");
      await prepareMountedBook(storyId,accountId);
      const current = locate();
      const flushed = before.pendingDraft && !current.pendingDraft && current.revision === before.revision + 1;
      if (!sameTarget(current) || (!flushed && current.revision !== start.revision)) throw new Error("稿件或图位已变化，请重新选择。");
      const { chapterId, shotId, revision, shotNo, number, pictureModuleId, workingChapterId } = current;
      const { version } = await utils.client.chapters.editShotPlacement.mutate({
        ...scope, chapterId, moduleId: shotId, expectedVersion: revision,
        action: { kind: "assign", shotNo, number, pictureModuleId, workingChapterId, imageId, versionId: versionId || undefined },
      });
      window.dispatchEvent(new CustomEvent(pictureChosenEvent,{detail:{...scope,chapterId,version}}));
      await utils.chapters.shotPictures.invalidate(scope);
      return "图片 #"+imageId+" 已放入"+label(shotNo)+"「"+start.title+"」的第 "+number+" 张。";
    };
  }
  const key =
    "book-picture:" +
    accountId +
    ":" +
    storyId +
    ":" +
    (versionId || "working") +
    ":";
  const invitation = useVideoStartMessage(
    manual && !messages.some(row => row.id.startsWith("book-result:")) && shots.length > 0 && shots.every(s => s.picture.trim())
      ? key + "invite"
      : null,
    messages,
    "分镜文字已经齐了。要从第 01 镜开始整理已有图片吗？"
  );
  function atMessage(row: ChatMessage) {
    if (!row.id.startsWith(key + "show:")) return;
    return shots.find(s =>
      row.id.startsWith(key + "show:" + s.chapterId + ":" + s.moduleId + ":")
    );
  }
  function prepare(text: string, options:{menu?:boolean; hasImageReferences?:boolean} = {}): false | "opened" | "replied" {
    if (!enabled || !accountId || !storyId) return false;
    const spine = storySpineStore.getState();
    if (spine.accountId !== accountId || spine.activeStoryId !== storyId) return false;
    if (!options.menu && spine.messages?.at(-1)?.id.startsWith("book-draw|") && /^(?:取消|稍后|先不做|算了)[。！!]*$/u.test(text.trim())) {
      recordBookProductionTurn(storyId,text,"已收起这次文字出图。");
      return "replied";
    }
    const direct = pictureChatRequest(text);
    // A bare "生成图片" with selected photos belongs to the existing reference-image conversation.
    if (options.hasImageReferences && direct && direct.extraPictures === undefined && !direct.shot && !options.menu && !/文(?:字|生)/u.test(text)) return false;
    const action = options.menu && !direct ? "文字生成图片"+(text.trim() ? "："+text.trim() : "") : text;
    const request = direct ?? (options.menu ? pictureChatRequest(action) : pictureChatAnswer(text,spine.messages ?? []));
    if (!request) return false;
    const focus = useBookPictureFocus.getState().at;
    const focusedCue = focus?.storyId === storyId && focus.epoch === spine.storyScopeEpoch &&
      (focus.versionId ?? "") === versionId && (focus.reading ?? "") === reading ? focus : undefined;
    const detail: BookShotPictureTarget = { ...scope, ...request, action, focusedCue,
      edition:{version:selectedBookVersion(accountId,storyId),reading:selectedReading(accountId,storyId)} };
    const event = new CustomEvent(prepareBookShotPictureEvent, { detail, cancelable: true });
    if (!window.dispatchEvent(event)) return "opened";
    if (options.menu || !request.shot && request.extraPictures === undefined && !("basis" in request)) return false;
    const reply = !working ? "请先切到可编辑的分镜工作稿，再制作画面。"
      : "请先回到可编辑的分镜正文，再制作这镜的画面。";
    recordBookProductionTurn(storyId, text, reply);
    return "replied";
  }
  function answer(text: string, latest?: ChatMessage, explicit = false) {
    if ((!manual && !explicit) || !shots.length) return false;
    const focused = latest && atMessage(latest);
    const invited = Boolean(latest && latest.id === invitation.messageId);
    const specify = text.match(
      /^(?:请|帮我|先|从|查看|整理|看看|打开|选)?\s*第?\s*(\d{1,3})\s*镜(?:开始)?(?:的)?(?:整理)?(?:已有)?(?:图片|图像|选图|用图|图片版本)(?:版本)?[吧。！!？?]?$/u
    );
    const accept =
      /^(?:好[的啊]?|可以|行|开始(?:整理)?|是的|从第一镜开始|确认整理)[。！!]?$/u.test(
        text
      );
    const later =
      /^(?:稍后|稍后再说|先不了|先不整理|暂缓|不用了)[。！!]?$/u.test(text);
    const next = Boolean(
      focused && /^(?:下一镜|继续整理|继续下一镜)[。！!]?$/u.test(text)
    );
    if (!specify && !(invited && (accept || later)) && !next) return false;
    const state = storySpineStore.getState();
    if (state.accountId !== accountId || state.activeStoryId !== storyId)
      return false;
    const index = specify
      ? Number(specify[1]) - 1
      : next
        ? shots.indexOf(focused!) + 1
        : 0;
    const shot = shots[index],
      id = crypto.randomUUID(),
      timestamp = Date.now();
    const view = !(invited && later) && shot;
    const content =
      invited && later
        ? "好，先把分镜留在这里。"
        : !shot
          ? next
            ? "已经整理到最后一镜了。"
            : "这份分镜里没有这个镜号。"
          : label(index + 1) +
            " · " +
            shot.title +
            "\n" +
            shot.picture +
            "\n" +
            (shot.choices.length
              ? "可以从本镜已有图片中选择。"
              : "本镜还没有可用图片。可以说“制作" + label(index + 1) + "的画面”。") +
            (index + 1 < shots.length ? " 也可以说“下一镜”。" : "");
    state.setMessages(rows => [
      ...rows,
      { id, role: "user", content: text, timestamp },
      {
        id: view
          ? key + "show:" + view.chapterId + ":" + view.moduleId + ":" + id
          : key + "reply:" + id,
        role: "assistant",
        content,
        timestamp: timestamp + 1,
      },
    ]);
    return true;
  }
  return {
    scope,
    working,
    shots,
    inlineShots: workingChapterId ? (working ? editionPictures.data ?? [] : []) : shots,
    history: invitation.history,
    invited: invitation.messageId,
    atMessage,
    prepare,
    preparePlacement,
    withdrawProp,
    answer,
  };
}
