import { isMailboxCollaborationPath, type MailboxCollaborationPath } from "./mailboxCollaboration";
/** Only local workspace/share destinations survive a single URL decode. */
export function allowedLoginReturnPath(
  candidate: string | null | undefined
): "/wechat-import" | "/m" | `/editing?storyId=${number}` | `/m?captureShare=${string}` | `/m?captureId=${string}` | "/chapter/claim" | `/s/${string}` | `/p/${string}` | MailboxCollaborationPath | null {
  if (candidate?.startsWith("/editing?storyId=")) {
    const id = Number(candidate.slice("/editing?storyId=".length));
    if (Number.isSafeInteger(id) && id > 0 && candidate === `/editing?storyId=${id}`) return `/editing?storyId=${id}`;
  }
  if (candidate && isMailboxCollaborationPath(candidate)) return candidate;
  if (candidate === "/wechat-import") return candidate;
  if (candidate === "/m") return candidate;
  if (candidate && /^\/m\?capture(?:Share|Id)=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate))
    return candidate as `/m?captureShare=${string}` | `/m?captureId=${string}`;
  if (candidate === "/chapter/claim") return candidate;
  if (
    candidate?.length === 39 &&
    /^\/p\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      candidate
    )
  )
    return candidate as `/p/${string}`;
  return candidate?.length === 46 && /^\/s\/[A-Za-z0-9_-]{43}$/.test(candidate)
    ? (candidate as `/s/${string}`)
    : null;
}
