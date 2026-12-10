import { useState } from "react";
import { nextBookShotAdvice } from "./bookPictureRevisionRequest";

export function BookCutNextShot({ label, feedback, onSaveFeedback, onOpen }: {
  label: string;
  feedback?: string;
  onSaveFeedback: (text: string) => void;
  onOpen: () => void;
}) {
  const [draft, setDraft] = useState("");
  return <div className="space-y-1">
    <p>要开始第 {label} 镜的制作吗？</p>
    {feedback && <div className="text-xs">
      <p>你对这版的反馈「{feedback}」</p>
      <p>{nextBookShotAdvice(feedback)}</p>
    </div>}
    <button type="button" className="rounded-md border px-2.5 py-1 text-xs hover:bg-muted"
      onClick={onOpen}>开始第 {label} 镜</button>
    <details>
      <summary className="cursor-pointer text-xs underline">补充这版视频的反馈</summary>
      <label className="mt-1 block text-xs">
        想保留或调整哪里？
        <textarea value={draft} onChange={event => setDraft(event.target.value)} maxLength={1000}
          className="mt-1 block w-full rounded border border-border bg-background px-2 py-1" rows={2} />
      </label>
      <button type="button" className="mt-1 rounded border px-2 py-1 text-xs disabled:opacity-50"
        disabled={!draft.trim()} onClick={() => {
          onSaveFeedback(draft.trim());
          setDraft("");
        }}>记录反馈</button>
    </details>
  </div>;
}
