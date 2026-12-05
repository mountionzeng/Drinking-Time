type QuestionId = "scope" | "platform" | "audience";
type Question = { text: string; choices: { label: string; next?: QuestionId }[] };

export const visualIntentQuestions: Record<QuestionId, Question> = {
  scope: {
    text: "这份作品，你打算给谁看？",
    choices: [
      { label: "发社交媒体", next: "platform" },
      { label: "留给自己看" },
      { label: "给身边的人看", next: "audience" },
    ],
  },
  platform: {
    text: "你打算把它发在哪里？",
    choices: [{ label: "微信朋友圈" }, { label: "小红书" }, { label: "微信公众号" }, { label: "抖音" }],
  },
  audience: {
    text: "你想分享给哪些人看？",
    choices: [{ label: "给孩子看" }, { label: "给长辈看" }, { label: "给同辈朋友看" }, { label: "几代人一起看" }],
  },
};
export const skipVisualIntent = "先按你的建议";

// The question itself survives existing text-only chat storage and replay.
export function questionAtEnd(reply: string) {
  const lastLine = reply.trimEnd().split("\n").at(-1)?.trim();
  return Object.values(visualIntentQuestions).find(node => node.text === lastLine);
}
