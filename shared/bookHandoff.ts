/** The count belongs to the load in this still. The chapter can mention a much larger shipment. */
export type BookLoadSupport = {
  handCount?: 1 | 2;
  singleReceiver: boolean;
  quantity?: string;
  backdrop?: string;
  focus: "hands" | "load";
};

/** Keep the object layout for unambiguous color/exposure-only edits. A mixed or
 * unfamiliar instruction may change the action and must not freeze its old review. */
export function keepsBookLoadPlacement(instruction?: string | null) {
  return (instruction ?? "").split(/[，,。；;！!\n]/u).every(part => {
    const clause = part.trim();
    return clause.replace(/(?:请|只|仅|把|将|让|画面|整张图|整体|颜色|色调|色温|亮度|明暗|曝光|对比度|饱和度|再|稍微|稍|略微|略|更|偏|调成|改为|改成|调|提|压|降低|提高|增加|减少|一点点|一点|一些|暖色|冷色|暖|冷|亮|暗|高|低|些|\d+(?:%|％)?|\s)/gu,"") === "";
  });
}

export function bookLoadSupport(actor: string, gesture: string, object: string, backdrop: string | undefined,
  handsOnly: boolean, anotherActor: boolean): BookLoadSupport {
  const handCount = /双手|两只手|双掌/u.test(gesture) ? 2 : /单手|一只手|左手|右手/u.test(gesture) ? 1 : undefined;
  const group = /们|众|大家|一行|一队|一群|一组|多名|数名|几名|[两二三四五六七八九十\d]+(?:个|位|名|人)|(?:和|与|以及)|各自|分别/u;
  const quantity = object.match(/(?:第[一二三四五六七八九十\d]+批|[一二两三四五六七八九十百千万\d]+(?:多|余)?[支枝只个箱盒件本袋捆批张枚把根条])/u)?.[0];
  return {handCount, singleReceiver: Boolean(handCount) && !anotherActor && !group.test(actor + gesture), quantity, backdrop,
    focus: handsOnly ? "hands" : "load"};
}

/** Describe first touch only when the still itself calls for that moment. */
export function handoffPictureDirection(instrument: string, cargo: string, surface?: string, hand = "手掌") {
  const contact = surface ? "的" + surface : "的下缘";
  return `${instrument}仍承着${cargo}，${hand}刚碰到同一件${cargo}${contact}，手指仍张开。画面里能从上方连续看到${instrument}接到${cargo}，再看到物件下缘与手相接的地方。`;
}

/** Normalized detector boxes provide spatial evidence only. Even a compatible
 * projection cannot establish physical contact, who bears the weight, or when. */
export function assessHandoffRegions(supports: number[][], items: number[][], hands: number[][], requiredHands?: number) {
  if (!items.length) return "item-unseen";
  if (!supports.length) return "support-unseen";
  // Segmentation can stop just short of a visible edge at the detector resolution.
  const tolerance = 0.035;
  const near = (a: number[], b: number[]) =>
    Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]) <= tolerance;
  const supported = items.filter(item => supports.some(s =>
    s[1] < item[1] && near(s, item)));
  if (!supported.length) return "support-apart";
  if (!hands.length) return "hands-unseen";
  const nearHand = (item: number[]) => hands.some(h =>
    near(h, item) && h[3] >= (item[1] + item[3]) / 2);
  if (supported.some(nearHand)) {
    if (requiredHands === 2) {
      // Separate detections only. A merged pair of hands, or two hands belonging to different
      // people, cannot establish the written two-handed action.
      const hasPair = supported.some(item => {
        const lowerEdge = item[1] + (item[3] - item[1]) * 0.65;
        const below = hands.filter(h => near(h, item) && (h[1] + h[3]) / 2 >= lowerEdge);
        return below.some((a, i) => below.slice(i + 1).some(b =>
          a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]));
      });
      return hasPair ? "check-owner" : "hands-unresolved";
    }
    return "check-moment";
  }
  return items.some(nearHand) ? "different-items" : "hands-apart";
}
