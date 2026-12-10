import { parseSoundChat, applySoundChat } from "../../shared/soundChat";
import type { VisualEditOperationRef } from "../../shared/visualEditReceipt";
import { runMediaCommand } from "./timelineAudioEditing";

export async function editTimelineSoundFromChat(input: { storyId: number; userId: number; operation: VisualEditOperationRef; instruction: string }) {
  const intent = parseSoundChat(input.instruction);
  if (!intent || intent.type !== "edit") {
    const message =
      intent?.type === "unsupported"
        ? intent.reply
        : intent?.type === "regenerate-music"
          ? "更换或重新生成背景音乐需要先确认算力报价，请在聊天框发起音乐报价方案。"
          : "没有识别到声音修改要求。";
    return { status: "error" as const, error: message, errorKind: "invalid" as const };
  }
  return runMediaCommand({ ...input, mediaVersionIntent: input.instruction, commandPayload: { type: "sound-chat", instruction: input.instruction, commands: intent.commands } }, slices => {
    const result = applySoundChat(slices.audio, intent.commands);
    return result.status === "error" ? result : { status: "ok", changed: result.changed, nextExtensions: { audioTracks: result.state } };
  });
}
