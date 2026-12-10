import type { ArchivedPreviewOffer } from "./archivedPreviewRetry";
import type { BookModuleImageTask } from "./bookModuleImageTask";

/** A retry opens the original inputs for a quote. A check may only read the existing receipt. */
export type ImageReceiptAction =
  | { kind: "retry-composition"; id: string }
  | { kind: "check-composition"; id: string }
  | { kind: "retry-archived"; offer: ArchivedPreviewOffer }
  | { kind: "check-archived"; requestId: string };

type Receipt = Pick<BookModuleImageTask, "id" | "status">;
export function compositionReceiptAction(clicked: Receipt, latest = clicked): ImageReceiptAction | undefined {
  if (clicked.status === "succeeded") return;
  if (latest.status !== "failed" && latest.status !== "succeeded") return { kind: "check-composition", id: latest.id };
  if (clicked.status === "failed") return { kind: "retry-composition", id: clicked.id };
  return { kind: "check-composition", id: clicked.id };
}

export function archivedReceiptAction(status: Receipt["status"], requestId: string, offer?: ArchivedPreviewOffer): ImageReceiptAction | undefined {
  if (status === "failed") return offer && { kind: "retry-archived", offer };
  if (status !== "succeeded") return { kind: "check-archived", requestId };
}
