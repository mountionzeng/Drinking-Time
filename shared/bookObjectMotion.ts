import { bookFrameComposition } from "./bookFrameComposition";

/** A motion belongs to a subject and a scene reference; the camera has its own path. */
export type BookObjectMotion = {
  objects: string[];
  initial: string;
  connections: string[];
  moving: string[];
  reference: string;
  path: string;
  arrival: string;
  descendingObject?: string;
};

function explicitObjectTravel(text: string): BookObjectMotion | undefined {
  for (const clause of text.split(/[。，,；;\n]/u)) {
    if (
      /镜头|机位|摄影机|相机|跟着|跟随|跟拍|目光|视线|不要|不再|没有|并未|是否|而非|别让/u.test(
        clause
      )
    )
      continue;
    const travel =
      /^([^，。]{1,18}?)(?:(?:沿着|沿|贴着)([^，。]{1,8}?))?(?:一起|一同|是|正在|慢慢|缓缓|持续|逐渐|开始|继续|同时|步步)*(?:往|向|朝)(上|下|左|右)(?:方)?(?:落|降|滑|升|走|移|动|滚|飘|沉)(?:去|动|的|了|下去|上去)?$/u.exec(
        clause.trim()
      );
    if (!travel || /[不未没]|已经停止/u.test(travel[1])) continue;
    const moving = travel[1].split(/和|与|及|、/u);
    const reference = travel[2] || "固定背景";
    return {
      objects: moving,
      moving,
      reference,
      initial: "沿用首图中各物体的位置和原有连接。",
      connections: [travel[0]],
      path: `以${reference}为参照，${moving.join("和")}持续向${travel[3]}移动。`,
      arrival: "在尾图所示位置收住。",
      ...(travel[3] === "下" &&
        moving.length === 1 && { descendingObject: moving[0] }),
    };
  }
}

export function bookObjectMotion(
  fromText: string,
  toText: string,
  direction: string,
  dialogue: string
): BookObjectMotion | undefined {
  const target = bookFrameComposition({
    frame: toText,
    dialogue,
    motion: direction,
  });
  const delivery = target?.delivery;
  const deliveryWords = [direction, toText].join("。");
  const revealed=target?.coverage==="detail" && target.props?.[0];
  if (revealed && /露(?:了)?出来/u.test(toText)) {
    const reference=target!.visible.find(name=>name!==revealed) ?? "原有遮挡边缘";
    return {objects:target!.visible,initial:`${revealed}起初只露出局部。`,
      connections:[`${revealed}从${reference}处显露，保持与周围人物原有的相对位置。`],
      moving:[revealed],reference,path:[toText,direction].filter(Boolean).join(" "),arrival:"停在原文规定的显露状态。"};
  }
  if (target && delivery && target.coverage === "reaction") {
    const { instrument, cargo, origin } = delivery;
    return {
      objects: target.visible,
      initial: `上一段已接住${cargo}，重物由下方承托。`,
      connections: [`${instrument}卸载，松弛下垂。`],
      moving: ["人物的视线"],
      reference: origin,
      path: `人物留在原处，目光从手边转向${origin}。已接住的物件留在下方，绳索的松弛和视线抬起分别发生。`,
      arrival: target.relations.join(""),
    };
  }
  if (
    target &&
    delivery &&
    (target.receiving || target.suspended) &&
    !/(?:不再|不要|停止|取消|不必)(?:继续)?(?:下落|下放|下降)|改为(?:提升|上升|上提)|往上(?:提|升)|向上(?:提|升)/u.test(
      deliveryWords
    )
  ) {
    const { instrument, cargo, origin, surface } = delivery;
    const source = bookFrameComposition({
      frame: fromText,
      dialogue,
      motion: direction,
    });
    if (source?.delivery && source.delivery.cargo !== cargo) return;
    const handoff = target.receiving;
    const reference = surface || origin;
    const hands = handoff?.support?.handCount === 2 ? "双手" : "手";
    const contact = handoff && `${handoff.receiver}的${hands}`;
    return {
      objects: [
        ...new Set([
          instrument,
          cargo,
          reference,
          ...(contact ? [contact] : []),
        ]),
      ],
      initial: `${instrument}上端通向${origin}，下端承着${cargo}，绳身绷紧。`,
      connections: [
        `下降期间${instrument}和同一批${cargo}保持连接，连接点与负载一起下移。`,
      ],
      moving: [instrument, cargo],
      reference,
      descendingObject: cargo,
      path: `以固定的${reference}为参照，${instrument}下端与${cargo}从高处持续往低处落，临近接触时减速。每个动作节拍都沿同一方向推进。`,
      arrival: contact
        ? `${contact}在下方等候。物件下缘碰到手掌时停住，重量从${instrument}转到手中，手随重量略沉。`
        : `${cargo}到达较低位置，仍悬挂在${instrument}下端。`,
    };
  }
  if (target?.transport) {
    const { actor, cargo, verb, destination } = target.transport;
    return {
      objects: target.visible,
      initial: fromText,
      connections: [`${actor}带动${cargo}。`],
      moving: [cargo],
      reference: destination,
      path: `${actor}把${cargo}${verb}${destination}，沿这一路径连续移动。`,
      arrival: toText,
    };
  }
  return explicitObjectTravel(direction) ?? explicitObjectTravel(toText);
}

export function describeBookObjectMotion(track: BookObjectMotion) {
  return [track.initial, ...track.connections, track.path, track.arrival].join(
    " "
  );
}
