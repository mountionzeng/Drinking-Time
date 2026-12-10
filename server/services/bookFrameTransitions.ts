import {
  answeredSeconds,
  explicitBookVideoCut,
  secondBookPictureTime,
} from "../../shared/bookShotProduction";
import { bookObjectMotion, describeBookObjectMotion } from "../../shared/bookObjectMotion";

/** Consecutive shots share an actual endpoint. An authored cut instead opens on the next image. */
export function bookFrameTransitions(
  imageIds: readonly number[],
  captions: readonly string[],
  motion: string,
  duration: number,
  placements: readonly (number | null | undefined)[],
  dialogue = ""
) {
  const count = imageIds.length;
  const cut = secondBookPictureTime(motion, duration);
  const explicit = explicitBookVideoCut(motion);
  if (explicit && (!cut || cut !== answeredSeconds(explicit[1], duration)))
    throw Error("多图运镜含有多个或不明确的切点，请先核对各图的时间位置。");
  const times = new Map<number, number>([
    [0, 0],
    [count - 1, duration],
  ]);
  for (const [index, frame] of placements.entries()) {
    if (frame == null) continue;
    const seconds = frame / 30;
    if (
      !Number.isInteger(seconds) ||
      seconds < 0 ||
      seconds > duration ||
      (index === 0 && seconds !== 0) ||
      (index === count - 1 && seconds !== duration)
    )
      throw Error(
        "当前首尾帧方案需要整秒图位，末图落在整镜结尾。请先核对书稿里已写明的图位。"
      );
    times.set(index, seconds);
  }
  if (cut) {
    if (times.has(1) && times.get(1) !== cut)
      throw Error("第二张图的时间与书稿切点不一致。");
    times.set(1, cut);
  }
  const anchors = [...times.keys()].sort((a, b) => a - b);
  for (let span = 1; span < anchors.length; span++) {
    const left = anchors[span - 1],
      right = anchors[span];
    const start = times.get(left)!,
      end = times.get(right)!;
    for (let i = left + 1; i < right; i++)
      times.set(
        i,
        start + Math.round(((end - start) * (i - left)) / (right - left))
      );
  }
  const opening =
    explicit &&
    motion
      .slice(0, explicit.index + explicit[0].length)
      .replace(/(?:硬切|切到|切向|切入|切换)$/u, "")
      .replace(/[，,。\s]+$/u, "");
  const continuation =
    explicit &&
    motion
      .slice(explicit.index + explicit[0].length)
      .replace(/^[^，,。；\n]*[，,。；\n]?/u, "")
      .trim();
  const cameraNotes = motion
    .split(/[。，；\n]/u)
    .map(s => s.trim())
    .filter(s =>
      /跟着|跟随|跟拍|机位|镜头|下移|上移|摇|推近|拉远|横移/u.test(s)
    );
  return imageIds.slice(0, -1).map((from, index) => {
    const start = times.get(index)!,
      end = times.get(index + 1)!;
    const openingCut = Boolean(cut && index === 0);
    if (end - start < 1 || end - start > (openingCut ? 10 : 8))
      throw Error("分镜时长与图位无法分配给当前模型，请核对书稿总时长与切点。");
    const first = captions[index],
      last = captions[index + 1];
    if (!first?.trim() || !last?.trim())
      throw Error("请补全每张图在书稿中对应的动作描述。");
    const camera = openingCut
      ? "保持开场图取景，让主体完成动作后剪切"
      : cut && index === 1 && cameraNotes.length
        ? cameraNotes[0]
        : /抬头|仰望|仰头/u.test(last)
          ? "动作停稳后随人物抬眼带出视线落点，在尾图收住"
          : (cameraNotes.find(note =>
              [...note.matchAll(/[\p{Script=Han}]{2}/gu)].some(([word]) =>
                last.includes(word)
              )
            ) ??
            "沿首图的视线和动作方向衔接到尾图构图，保留同一地点的空间关系");
    const actionNote = openingCut
      ? opening
      : cut && index === 1
        ? continuation
        : undefined;
    const objectMotion = bookObjectMotion(first,openingCut ? first : last,actionNote ?? "",dialogue);
    const performance = [openingCut ? first : first + " → " + last, actionNote]
      .filter(Boolean)
      .join(" ");
    const ending = openingCut
      ? "在第 " + end + " 秒切到第 " + (index + 2) + " 张图"
      : index === count - 2
        ? "落在最后一张图的动作结果并收住"
        : "落在下一张图，下一段从这同一画面起步";
    return {
      from,
      to: openingCut ? from : imageIds[index + 1],
      start,
      end,
      openingCut,
      camera,
      objectMotion,
      performance: objectMotion ? describeBookObjectMotion(objectMotion) : performance,
      ending: objectMotion && !openingCut ? objectMotion.arrival : ending,
      direction: objectMotion ? [describeBookObjectMotion(objectMotion),actionNote].filter(Boolean).join(" ") : openingCut
        ? performance
        : "从「" +
          first +
          "」过渡到「" +
          last +
          "」。" +
          (actionNote ?? "") +
          " 保持同一人物与物件连续，按人物动作、接触和物体运动交代状态变化。",
    };
  });
}
