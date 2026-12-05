import { questionAtEnd, skipVisualIntent, visualIntentQuestions } from "../../shared/visualIntentQuestions";
import { requestsSingleArtwork, workFormatIntent } from "../../shared/workFormatIntent";

const singleImage = "单图：按一次观看能读懂的关系选画法。把叙事重点落在一个瞬间，用主体大小、轮廓、色块或留白引导视线；同一只手只画该瞬间的一个姿态。";
const shortVideo = "短视频：按观众先看到什么、何时看懂变化来选画法。轮廓、用色和材质要能跨镜辨认；结合动作、原文停顿与已有音乐决定留镜或切镜的理由。沿用已有人物和物件，允许画面静止。";
const illustratedPost = "图文：未指定范围时先按社交分享准备，仍允许用户改作私用。让图交代可见的关系，让文字补足图上读不出的行动原因或影响。";

// Specialize only unambiguous, complete requests. The conversation model resolves
// revisions, multiple deliverables and less literal wording from the actual turns.
function explicitVisualMedium(instruction: string) {
  const format = workFormatIntent(instruction)?.format;
  if (format === "illustrated") return illustratedPost;
  if (format === "video") return shortVideo;
  if (requestsSingleArtwork(instruction)) return singleImage;
}

export function visualWorkIntentDirection(instruction: string): string {
  const explicit = explicitVisualMedium(instruction);
  return [
    "仅在需要美术建议时，结合本轮要求和同一作品对话，识别用户想给谁看、在哪里看、最终做成什么，以及观众应感受到什么。朋友圈是渠道，可发图也可发片。原图或视频可能只是素材。",
    "以用户本人最近明确的选择为准。区分引语、别人的要求、否定、假设和备选；用户改口就重判，两种都要就分别考虑。只说渠道或尚未决定时保留未知，已经问过就不再追问。一次用途只属于这次作品。",
    "只明确要做图文时，默认按社交媒体的图文阅读准备。已有观看场景足以推荐平台时说明理由，将推荐作为暂定建议。用户说自己看或小范围分享时覆盖默认。社交图文根据平台的缩略预览、停留方式和图文顺序调整主次：朋友圈可借共同记忆留白，小红书需考虑信息流首图，公众号需配合正文段落。平台不能决定受众身份或固定画风。",
    "私人观看保留本人熟悉的细节；小范围分享看具体关系和阅读需要。给孩子看，可让动作和因果更易辨认；给长辈看，可让人物辨识和图字对比更清楚。多代共读可分层安排细节。年龄不是审美偏好，不据此指定卡通、怀旧或固定色板。",
    "从有出处的事实、当事人的行动或选择、由此产生的影响中取一个细节，结合观看方式推荐能表现它的风格。艺术家参照要能解释具体技法如何服务此处；依据不足时留空。发给生成模型的规则只描述可见技法。保留用户已选画风与精确修改范围。",
    explicit ? `本轮明确的成品用途为${explicit}` : `按实际识别的成品采用相应建议；其他形式按其实际观看方式处理。\n${singleImage}\n${shortVideo}`,
  ].join("\n");
}

type Turn = { role: string; content: string };
const illustratedOpening = "我可以先按社交媒体图文来安排图片和文字。\n" + visualIntentQuestions.scope.text;

export function initialVisualIntentReply(instruction: string) {
  const intent = workFormatIntent(instruction);
  if (intent?.format === "illustrated" && intent.selectionOnly) return illustratedOpening;
}

// A click is an explicit answer. Recording it in the ordinary chat history
// doesn't require a model call and doesn't create a permanent preference.
const choiceArtAdvice: Partial<Record<string, string>> = {
  "留给自己看": "可以把你自己一眼就认得的细节留在画面里，文字留给当时没说出口的部分。",
  "微信朋友圈": "我会先考虑手机上缩小后还能看清的主体，把你愿意分享的那一刻留在画面里。",
  "小红书": "我会让首图在信息流里就能交代主题，正文和后续画面再展开细节。",
  "微信公众号": "我会按正文的阅读顺序放图，让画面接住前一段文字里值得停一下的地方。",
  "抖音": "我会先考虑手机竖屏里一眼能认出的动作；做图文时，再按翻页节奏安排后续图片。",
  "给孩子看": "我会让人物的动作和动作带来的变化容易看懂，把最要紧的一步画清楚。",
  "给长辈看": "我会让人物容易辨认；画面有配字时，拉开文字与底色的明暗，让细节在手机上也读得清。",
  "给同辈朋友看": "可以把你们认得的共同细节放在画面中心，把需要补充的背景留给文字。",
  "几代人一起看": "我会让主要动作一眼读得懂，同时留一些能让熟悉这段往事的人慢慢看的细节。",
};

export function visualIntentChoiceReply(instruction: string, history: readonly Turn[]) {
  const last = history.at(-1);
  const node = last?.role === "assistant" ? questionAtEnd(last.content) : undefined;
  if (!node) return;
  const answer = instruction.trim();
  if (answer === skipVisualIntent) return "好，这一项先留空，我按已有的要求继续。";
  const choice = node.choices.find(item => item.label === answer);
  if (!choice) return;
  if (!choice.next) return choiceArtAdvice[answer];
  const child = visualIntentQuestions[choice.next];
  const askedBefore = history.some(turn => turn.role === "assistant" && questionAtEnd(turn.content) === child);
  if (!askedBefore) return child.text;
  return `好，这次按「${answer}」考虑画面，具体安排沿用你已说过的要求。`;
}

// Preserve the user's answers as historical evidence. Later free-form corrections
// in the same transcript or instruction take priority over these earlier choices.
export function visualChoiceEvidence(history: readonly Turn[]) {
  return history.flatMap((turn, index) => {
    const prior = history[index - 1];
    if (turn.role !== "user" || prior?.role !== "assistant") return [];
    const question = questionAtEnd(prior.content);
    const choice = question?.choices.find(item => item.label === turn.content.trim());
    return question && choice ? [{ question: question.text, answer: choice.label, artConsideration: choiceArtAdvice[choice.label] }] : [];
  });
}

export function visualIntentChatDirection(instruction: string, history: readonly Turn[]) {
  const asked = new Set<ReturnType<typeof questionAtEnd>>();
  let closed = false;
  for (const [index, turn] of history.entries()) {
    if (turn.role !== "assistant") continue;
    const question = questionAtEnd(turn.content);
    if (!question) continue;
    asked.add(question);
    const following = history[index + 1];
    const answer = following?.role === "user" ? following.content.trim() : !following ? instruction.trim() : "";
    const choice = question.choices.find(item => item.label === answer);
    closed = answer === skipVisualIntent || Boolean(choice && !choice.next);
  }
  const options = closed ? [] : Object.values(visualIntentQuestions).filter(node => !asked.has(node));
  return [
    visualWorkIntentDirection(instruction),
    "用户需要美术建议且一个未知答案足以改变方案时，才从下列问题挑一个，在回复末尾单独一行逐字使用，按钮由聊天展示。范围不清时可核对给谁看；已经决定公开分享才考虑平台；小范围分享才考虑具体观众；自己看直接给建议。按已知信息跳过节点。接受默认、跳过、不回答或换话题就继续当前要求，不追问或用近义句重问。也接受自由输入的平台或多种观众。不要在正文列按钮。",
    ...options.map(node => node.text),
  ].join("\n");
}
