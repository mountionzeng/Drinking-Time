import { useEffect } from "react";
import { trpc } from "@/lib/trpc";

export function InterruptedTurnReply({
  storyId,
  turnId,
  text,
  restore,
  canRestore,
  onRecovered,
}: {
  storyId: number;
  turnId: string;
  text: string;
  restore(): void;
  canRestore: boolean;
  onRecovered?(): void;
}) {
  const history = trpc.storyConversation.list.useQuery(
    { storyId },
    { retry: false, staleTime: 15000 }
  );
  const rows = history.data?.messages;
  const original = rows?.find(
    row =>
      row.role === "user" &&
      row.clientMessageId === turnId &&
      row.content === text
  );
  const receipt =
    original &&
    rows?.find(
      row =>
        row.role === "assistant" && row.clientMessageId === "reply:" + turnId
    );
  useEffect(() => {
    if (receipt) onRecovered?.();
  }, [receipt, onRecovered]);
  if (receipt)
    return (
      <p data-chat-message-text className="whitespace-pre-wrap">
        {receipt.content}
      </p>
    );
  return (
    <div className="space-y-2">
      <p role="status">
        {history.isError
          ? "暂时读不到原消息的回执。原话和引用已保存。"
          : history.isLoading
            ? "正在核对原消息的回执…"
            : "未查到这条消息的完整回复。原话和引用已保存，可以继续编辑。"}
      </p>
      {history.isError && (
        <button
          type="button"
          className="text-xs underline"
          onClick={() => void history.refetch()}
        >
          重新核对回执
        </button>
      )}
      <button
        type="button"
        className="text-xs underline disabled:cursor-not-allowed disabled:opacity-40"
        disabled={!canRestore}
        onClick={restore}
      >
        继续编辑原消息
      </button>
    </div>
  );
}
