import { parseSoundChat, applySoundChat } from "../../shared/soundChat";
import { addMusicTrack } from "../../shared/timelineAudioModel";
import type { VisualEditOperationRef } from "../../shared/visualEditReceipt";
import {
  alignSfxToVideoForStory,
  flowSpeechForStory,
  runMediaCommand,
} from "./timelineAudioEditing";

export async function editTimelineSoundFromChat(input: { storyId: number; userId: number; operation: VisualEditOperationRef; instruction: string }) {
  const intent = parseSoundChat(input.instruction);
  if (intent?.type === "flow-speech") {
    return flowSpeechForStory({
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      flowContinuous: intent.flowContinuous,
      mediaVersionIntent: input.instruction,
    });
  }
  if (intent?.type === "align-sfx-video") {
    return alignSfxToVideoForStory({
      storyId: input.storyId,
      userId: input.userId,
      operation: input.operation,
      mediaVersionIntent: input.instruction,
    });
  }
  if (intent?.type === "add-music-track") {
    return runMediaCommand(
      {
        ...input,
        mediaVersionIntent: input.instruction,
        commandPayload: {
          type: "sound-chat-add-music-track",
          instruction: input.instruction,
          label: intent.label ?? null,
        },
      },
      slices => {
        const result = addMusicTrack(slices.audio, { label: intent.label });
        return result.status === "error"
          ? result
          : { status: "ok", changed: result.changed, nextExtensions: { audioTracks: result.state } };
      }
    );
  }
  if (!intent || intent.type !== "edit") {
    const message =
      intent?.type === "unsupported"
        ? intent.reply
        : intent?.type === "regenerate-music"
          ? "更换或重新生成背景音乐需要先确认算力报价，请在聊天框发起音乐报价方案。"
          : intent?.type === "regenerate-narration"
            ? "重新生成全片连贯旁白和字幕需要先确认算力报价，请在聊天框发起旁白报价方案。"
            : intent?.type === "generate-sfx"
              ? "生成或补齐音效需要先确认算力报价，请在聊天框发起音效报价方案。"
              : "没有识别到声音修改要求。";
    return { status: "error" as const, error: message, errorKind: "invalid" as const };
  }
  return runMediaCommand({ ...input, mediaVersionIntent: input.instruction, commandPayload: { type: "sound-chat", instruction: input.instruction, commands: intent.commands } }, slices => {
    const result = applySoundChat(slices.audio, intent.commands);
    return result.status === "error" ? result : { status: "ok", changed: result.changed, nextExtensions: { audioTracks: result.state } };
  });
}
