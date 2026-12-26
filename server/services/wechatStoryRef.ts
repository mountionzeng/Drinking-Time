import { handoffMac } from "../repositories/storyMailboxHandoff";

// A stale card or offline draft cannot follow a WeChat account rebind.
export function webStoryRef(subject: string, userId: number, storyId: number) {
  return (
    "story-web-" +
    storyId +
    "-" +
    handoffMac("web-story:v1:" + subject + ":" + userId + ":" + storyId).slice(
      0,
      32
    )
  );
}

export function webStoryNumber(subject: string, userId: number, ref: string) {
  const id = Number(ref.split("-")[2]);
  return Number.isSafeInteger(id) &&
    id > 0 &&
    webStoryRef(subject, userId, id) === ref
    ? id
    : null;
}
