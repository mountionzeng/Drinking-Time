import { useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { newId } from "./storyAgentUtils";
import { storySpineStore } from "./spine/storySpine";
import {
  storyScopeMatches,
  storySessionTokenMatches,
  type StorySessionToken,
} from "./editingTransitionSession";
import type { ChatMessage } from "./types";

type ArchiveSnapshot = Pick<
  ReturnType<typeof storySpineStore.getState>,
  "cards" | "scripts" | "storyShots" | "characters"
> & {
  messages: ChatMessage[];
  remoteStoryId?: number;
  title?: string;
  logline?: string;
  theme?: string;
  arc?: string;
};

/**
 * 「用时间线两张抽帧生成普通镜头视频」的提案卡：先把用户这句话写进对话，
 * 再调用服务端出提案，按所选镜头（或当前选中镜头）绑定 selectionQuote。
 * 从 StoryAgentContext 抽出，职责不变。
 */
export function useProposeExtractedFrameTransitionCard(
  saveArchiveStory: (snapshot: ArchiveSnapshot) => Promise<unknown>,
  setMessages: (messages: ChatMessage[]) => void
) {
  const proposeExtractedFrameTransitionMut =
    trpc.creationAgent.proposeExtractedFrameTransition.useMutation();
  return useCallback(
    async (input: {
      storyId: number;
      leftImageId: number;
      rightImageId: number;
      leftClipId: string;
      rightClipId: string;
      instruction?: string;
      movementAmplitude?: "auto" | "small" | "medium" | "large";
      stableShotId?: string;
    }): Promise<{ applied: boolean; reason?: string; replyMessageId?: string }> => {
      if (
        !storyScopeMatches(
          input.storyId,
          storySpineStore.getState().activeStoryId
        )
      ) {
        return {
          applied: false,
          reason: "故事已切换，请重新打开这条时间轴再试",
        };
      }
      const { stableShotId: inputShotId, ...serverInput } = input;
      const current = storySpineStore.getState();
      const requestSession: StorySessionToken = {
        storyId: current.activeStoryId,
        scopeEpoch: current.storyScopeEpoch,
      };
      const boundShotId =
        inputShotId ??
        (current.activeSelection?.storyId === input.storyId
          ? current.activeSelection.stableShotId ?? undefined
          : undefined);
      const baseSelectionQuote: ChatMessage["selectionQuote"] = boundShotId
        ? {
            sourceType: "shot",
            sourceId: boundShotId,
            storyId: input.storyId,
            stableShotId: boundShotId,
            selectedText: "首尾帧衔接视频",
          }
        : undefined;
      const userMsg: ChatMessage = {
        id: newId("msg"),
        role: "user",
        content:
          input.instruction?.trim() || "用这两张时间线抽帧生成普通镜头视频",
        timestamp: Date.now(),
        ...(baseSelectionQuote ? { selectionQuote: baseSelectionQuote } : {}),
      };
      const nextMessages = [...current.messages, userMsg];
      setMessages(nextMessages);
      try {
        const result =
          await proposeExtractedFrameTransitionMut.mutateAsync(serverInput);
        const responseSession = storySpineStore.getState();
        if (
          !storySessionTokenMatches(requestSession, {
            storyId: responseSession.activeStoryId,
            scopeEpoch: responseSession.storyScopeEpoch,
          })
        ) {
          return {
            applied: false,
            reason: "故事会话已切换，已忽略旧会话返回的提案",
          };
        }
        const replyShotId =
          boundShotId ??
          (result.status === "ok" ? result.proposal.source.stableShotId : undefined);
        const replySelectionQuote: ChatMessage["selectionQuote"] = replyShotId
          ? {
              sourceType: "shot",
              sourceId: replyShotId,
              storyId: input.storyId,
              stableShotId: replyShotId,
              selectedText: "首尾帧衔接视频",
            }
          : undefined;
        const replyMsg: ChatMessage = {
          id: newId("msg"),
          role: "assistant",
          content: result.reply,
          timestamp: Date.now(),
          ...(replySelectionQuote ? { selectionQuote: replySelectionQuote } : {}),
          editingTransitionCandidate:
            result.status === "ok"
              ? { ...result.proposal, status: "pending" }
              : undefined,
        };
        const finalMessages = [...nextMessages, replyMsg];
        setMessages(finalMessages);
        await saveArchiveStory({
          messages: finalMessages,
          cards: current.cards,
          scripts: current.scripts,
          storyShots: current.storyShots,
          characters: current.characters,
          remoteStoryId: current.remoteStoryId,
          title: current.storyTitle,
          logline: current.storyLogline,
          theme: current.storyTheme,
          arc: current.storyArc,
        });
        return result.status === "ok"
          ? { applied: true, replyMessageId: replyMsg.id }
          : { applied: false, reason: result.reply, replyMessageId: replyMsg.id };
      } catch (error) {
        return {
          applied: false,
          reason:
            error instanceof Error ? error.message : "创建普通镜头视频提案失败",
        };
      }
    },
    [proposeExtractedFrameTransitionMut, saveArchiveStory, setMessages]
  );
}
