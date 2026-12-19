import { bookImageRatioRequest } from "./bookImageFrame";

/** Preserve explicit staging in a still. Do not resolve a pronoun or a gaze target into a new actor. */
type Slot = "first" | "second";
export type FrameAxis = "vertical" | "horizontal" | "depth";
export type FrameProbePair = [string, string];
const locations: {
  surface: string;
  axis: FrameAxis;
  first: string;
  second: string;
}[] = [
  {
    surface: "wall",
    axis: "vertical",
    first: "城垛上方|城墙上方|城墙上|城墙顶|城垛上|墙头|城头|墙上",
    second: "城墙脚下|城墙脚|城墙下|墙脚下|墙脚|墙根|墙下",
  },
  {
    surface: "bridge",
    axis: "vertical",
    first: "桥面上|桥上",
    second: "桥下方|桥下",
  },
  {
    surface: "building",
    axis: "vertical",
    first: "楼上|楼顶",
    second: "楼下|楼底",
  },
  {
    surface: "height",
    axis: "vertical",
    first: "(?:画面)?上方|画面上半部|高处|上层",
    second: "(?:画面)?下方|画面下半部|低处|下层",
  },
  {
    surface: "side",
    axis: "horizontal",
    first: "(?:画面)?左(?:侧|边|半部)",
    second: "(?:画面)?右(?:侧|边|半部)",
  },
  {
    surface: "depth",
    axis: "depth",
    first: "(?:画面)?前景",
    second: "(?:画面)?(?:后景|背景)",
  },
];
const anchors = locations.flatMap(location =>
  (["first", "second"] as const).map(slot => ({
    ...location,
    slot,
    at: new RegExp(
      "^(?:在|位于)?(?:" +
        location[slot] +
        ")|^[^，。；]{1,18}?(?:露在|站在|坐在|卧在|停在|位于)(?:" +
        location[slot] +
        ")",
      "u"
    ),
  }))
);
const slotNames = {
  vertical: ["Upper level", "Lower level"],
  horizontal: ["Left side", "Right side"],
  depth: ["Foreground", "Background"],
} as const;
export const frameSlotLabels = {
  vertical: ["高处 · {0}", "低处 · {0}"],
  horizontal: ["左侧 · {0}", "右侧 · {0}"],
  depth: ["前景 · {0}", "后景 · {0}"],
} as const;

function actionRoles(text: string) {
  return [
    "Keep each gesture, gaze and held object with its stated actor.",
    /朝|朝着|对着|冲着|面向|面对|背对|侧身|喊话|呼喊|瞄准|仰望|抬头|挥手|招手|\b(?:aims?|shouts?|waves?|faces?|looks? (?:up |down )?at)\b/iu.test(
      text
    ) &&
      "Orient each actor's torso, face, gaze, and active hand or prop directly toward their named target; never turn an actor's back to their target just to face the camera.",
    /递给|递出|交给|传给|接过|接住|递到|\b(?:gives?|receives?|hands? .+ to)\b/iu.test(
      text
    ) && "Preserve the giver, the object being passed, and its recipient.",
    /遮住|遮挡|挡在|露出|露在|\b(?:occlud|partially|obscur)/iu.test(text) &&
      "Retain the specified overlap and partial visibility.",
  ]
    .filter(Boolean)
    .join(" ");
}
const relationalAction =
  /挥手|举手|喊话|呼喊|朝.{0,8}喊|对着.{0,8}喊|冲着|面向|面对|背对|侧身|抬头|仰头|仰望|举枪|瞄准|开火|抬着|扛着|握着|扶着|递给|递出|交给|传给|接过|接住|抱着|牵着|拿着|遮住|遮挡|露出|挡在|对视|看向|望向|望着|看着|目光|视线|递到|骑着|骑马|\b(?:hands? to|hands? .+ to|gives?|receives?|holds?|waves?|shouts?|aims?|faces?|occludes?|looks? (?:up |down )?at)\b/iu;

/** Free-form staging stays in the author's own words even when there is no unique pair of screen positions. */
export function frameActionGuidance(picture: string) {
  return relationalAction.test(picture) ? actionRoles(picture) : "";
}

/** Establish the viewpoint and collective pose only when the picture states them.
 * A place seen through the door is not necessarily the camera's location. */
export function frameSetting(picture: string) {
  const clauses = picture.trim().split(/[，,。；;！!\n]+/u).map(s => s.trim()).filter(Boolean);
  for (const clause of clauses) {
    if (/如果|也许|不在|不再|并非|不是|想起|想象|[？?]/u.test(clause)) continue;
    const place = clause.replace(/^(?:而是|改为|改成|切到|换到|转到)?(?:(?:本镜|镜头|画面|场景|机位|摄影机)(?:(?:设|位)?在|中)?[：:\s]*|仍?从|在)?/u, "");
    if (/^(?:门槛外|门外|窗外)(?:的)?[^，。]{0,8}(?:声|传来)/u.test(place)) continue;
    if (/^(?:车厢|船舱|机舱)(?:内|里)/u.test(place)) return "cabin";
    if (/^(?:内景|室内|屋里|屋内|房内|厅内|(?:房间|屋子|木屋|房屋|教室|病房|厨房|客厅|卧室|会议室|办公室|车间|大厅|仓库)(?:里|内))|^(?:INT\.|indoors?\b|interior\b)/iu.test(place)) return "interior";
    if (/^(?:门槛外|门外)/u.test(place)) return "doorway";
    if (/^(?:外景|屋外|室外|城外|窗外往里|窗外向内|院子里|院内|院中|街上|街道上|露天|山顶|河岸上|海边)|^(?:EXT\.|outdoors?\b|exterior\b)/iu.test(place)) return "exterior";
    if (/^(?:场景|地点|换到|切到|转到|改到)[：:\s]*[^，。]+/u.test(clause)) return "specified";
    // An explicitly placed subject also establishes the space ("两人坐在室内").
    if (/^[^看望听想从向朝走进出]{1,14}(?:坐在|站在|身处|位于)(?:室内|屋内|屋里|房间里)/u.test(place)) return "interior";
  }
}
export function frameSpaceGuidance(picture: string, setting = frameSetting(picture)) {
  const clauses = picture.split(/[，,。；;！!\n]+/u);
  const tightCrop = /(?:只拍|只见|只露出|极特写|大特写|\bextreme close.up\b)/iu.test(picture);
  const groupSeated = !tightCrop && clauses.some(clause =>
    /(?:众人|大家|(?:屋里|室内|门外|在场)的人|[几数多两三四五六七八九十\d]+(?:个|名|位)?人)[^，。；]{0,10}?(?:坐得(?:很|非常)?近|紧挨着坐|挨着坐|并肩坐|挤坐)/u.test(clause)
    && !/没|不|并非|并未|如果|是否|希望/u.test(clause));
  const standing = /(?:^|[。；\n])\s*([\p{Script=Han}]{2,6})站在桌(?:边|旁)[，,]\s*([\p{Script=Han}]{2,6})在[他她]身侧/u.exec(picture);
  return [setting === "interior" ? (groupSeated ? "Interior view, the enclosing walls visible behind the subjects." : "Interior view.") :
    setting === "cabin" ? "View inside the cabin." : setting === "doorway" ? "View from outside the doorway." :
    setting === "exterior" ? "Exterior view." : "",
    groupSeated && "Group shot, people seated close together in the same frame.",
    groupSeated && standing && `${standing[1]} stands at the table, ${standing[2]} at their side.`].filter(Boolean).join(" ");
}
export function stagedStillDescription(picture: string, adjustment?: string) {
  return (
    bindBookFrame(picture, adjustment)?.prompt ??
    [picture, frameActionGuidance(picture)].filter(Boolean).join("\n")
  );
}

function appearanceOnly(adjustment: string) {
  return adjustment
    .trim()
    .split(/[，,。；;\n]+/u)
    .filter(Boolean)
    .every(
      part =>
        bookImageRatioRequest(part.trim()) ||
        /^(?:(?:请|只|仅|就|把|将)\s*)*(?:光线|色调|光照|配色|笔触|色温|颜色|饱和度|亮度)(?:调|改|换|提|降|偏|稍|更|保持|沿用|统一)(?:为|成|到|得)?(?:暖|冷|亮|暗|高|低|淡|柔和|清晨|黄昏|原样|原有|一致|统一|不变)(?:色调|色|光|一点|一些)?$/u.test(part.trim()) ||
        /^(?:(?:请|只|继续|请继续)\s*)?(?:沿用|保持|延续)(?:全片|本片|原有|原来|之前|已确认)?的?(?:画风|色调|配色|笔触)$/u.test(
          part.trim()
        )
    );
}

/** Honor the strongest authored staging and never derive the check from a superseded shot. */
export function bookFrameSource(
  picture: string,
  direction?: string,
  adjustment?: string,
  staging?: string
) {
  const edit = [direction, adjustment]
    .map(s => s?.trim().replace(/^画面要求[：:]\s*/u, ""))
    .find(s => s && !appearanceOnly(s));
  return edit || staging?.trim() || picture;
}

function localSubject(text: string) {
  // A noun after a directed gaze or gesture belongs to its target.
  return text.split(
    /把|递给|递出|交给|传给|接过|接住|抱着|拿着|牵着|目光|视线|望向|看向|看着|看见|注视|望着|仰望|俯视|朝着|对着/u
  )[0];
}
function visibleSubject(text: string) {
  const local = localSubject(text);
  if (/(?:[两三四五六七八九十数多几\d]+[匹只名位个]|一群|一队)/u.test(local))
    return;
  const kinds = [
    /一人一马|骑马|匹马|骑手|马背/u,
    /自行车|单车/u,
    /狗|犬/u,
    /猫/u,
  ];
  if (kinds.filter(pattern => pattern.test(local)).length > 1) return;
  if (/骑马|骑着.{0,4}马|骑在马|马背上的/u.test(local))
    return { label: "horse and rider together", probe: "horse" };
  if (/一人一马|一匹马|马匹/u.test(local))
    return { label: "horse", probe: "horse" };
  if (/自行车|单车/u.test(local)) return { label: "bicycle", probe: "bicycle" };
  if (/小狗|犬|狗/u.test(local)) return { label: "dog", probe: "dog" };
  if (/猫/u.test(local)) return { label: "cat", probe: "cat" };
  if (/衣袖|袖口|袖子/u.test(local) && /只手|挥手|手臂/u.test(local))
    return { label: "visible hand and sleeve", probe: "standing person" };
  if (
    /一人|有人|女孩|男孩|男人|女人|父亲|母亲|守卫|守军|士兵|伪军|的人/u.test(
      local
    )
  ) {
    const colors: Record<string, string> = {
      红: "red",
      蓝: "blue",
      黄: "yellow",
      绿: "green",
      黑: "black",
      白: "white",
    };
    const garments: Record<string, string> = {
      外套: "coat",
      大衣: "coat",
      夹克: "jacket",
      衬衫: "shirt",
      毛衣: "sweater",
    };
    const worn =
      /(?:穿着?|身着)([红蓝黄绿黑白])色?(外套|大衣|夹克|衬衫|毛衣)/u.exec(
        local
      );
    if (worn)
      return {
        label: "",
        probe: `person wearing a ${colors[worn[1]]} ${garments[worn[2]]}`,
      };
    return { label: "", probe: "standing person" };
  }
}

export function bindBookFrame(picture: string, adjustment?: string) {
  if (adjustment?.trim() && !appearanceOnly(adjustment)) return;
  if (
    !picture ||
    picture.length > 1600 ||
    /[？?]|没有|并非|不是|不在|不再|不见|不要|别把|改为|如果|或是|还是|也许|可能|未定/u.test(
      picture
    )
  )
    return;
  const parts = { first: "", second: "" };
  let axis: FrameAxis | undefined;
  let level: Slot | undefined,
    surface: string | undefined,
    changes = 0;
  for (const [, raw, end] of picture.matchAll(
    /([^，,。；;！!\n]+)([，,。；;！!\n]*)/gu
  )) {
    const clause = raw.trim();
    const anchor = anchors.find(a => a.at.test(clause));
    if (anchor) {
      const placed = anchor.at.exec(clause)![0];
      if (
        /看见|看到|看着|望向|看向|指向|指着|递给|递向|交给|伸向|望着|注视|想象|回忆|提到|听说|希望|要求/u.test(placed)
      )
        return;
      if (surface && surface !== anchor.surface) return;
      if (level && level !== anchor.slot) changes++;
      surface = anchor.surface;
      axis = anchor.axis;
      level = anchor.slot;
    } else {
      if (
        !level ||
        /^(?:另一个|另外|有人|另一人|对方|他|她|他们|有个)/u.test(clause)
      )
        return;
      // A comma alone does not put an independently named actor on the previous side.
      if (
        /[，,]$/u.test(parts[level]) &&
        !/^(?:一只手|半截衣袖|目光|视线|伸手|举手|挥手|抬头|侧身|低头|看向|望向|把|手中|手里)/u.test(
          clause
        )
      )
        return;
      // A full stop ends implicit co-reference. Continue only for a clearly re-named mount and rider.
      if (
        /[。；;！!\n]$/u.test(parts[level]) &&
        !(
          visibleSubject(parts[level])?.probe === "horse" &&
          /^(?:骑马的|骑手|骑在马背上的)/u.test(clause)
        )
      )
        return;
    }
    parts[level] += raw + end;
  }
  if (!axis || changes !== 1 || !parts.first || !parts.second) return;
  const up = visibleSubject(parts.first),
    down = visibleSubject(parts.second);
  const line = (side: string, visual: typeof up, words: string) =>
    side + (visual?.label ? " (" + visual.label + ")" : "") + ": " + words;
  const detail = (side: string, visual: typeof up, words: string) => {
    if (
      visual?.label === "horse and rider together" &&
      /(?:骑马的人|骑手|骑在马背上的人)(?:抬头|仰起脸|仰望)/u.test(words)
    ) {
      if (
        side === "lower" &&
        /(?:目光|视线)(?:落在|投向|看向|望向)挥手的人/u.test(words) &&
        /挥手|举手|只手[^，。]{0,8}举起/u.test(localSubject(parts.first))
      )
        return "The mounted rider on the lower level looks up at the person raising a hand on the upper level.";
      return "The mounted rider on the " + side + " level looks up.";
    }
    if (
      visual?.label === "visible hand and sleeve" &&
      /(?:一只手|手臂)[^，。]{0,8}(?:举起|挥动)|(?:挥手|招手)/u.test(
        localSubject(words)
      )
    )
      return (
        "The raised hand belongs to the person on the " +
        side +
        " level. Retain the described framing of the sleeve and hand."
      );
    return "";
  };
  const placeNames = surface === "wall" ? ["at the top of the wall", "at the foot of the wall"] :
    surface === "bridge" ? ["on the bridge", "under the bridge"] : slotNames[axis];
  const explicitCount = (words: string, place: string) => /(?:只有|仅有|仅)一人一马(?:[。；，！\n]|$)/u.test(localSubject(words))
    ? `Subject count (${place}): exactly one person and one horse. Keep this area free of bystanders.` : "";
  return {
    ...parts,
    axis,
    prompt: [
      line(slotNames[axis][0], up, parts.first),
      line(slotNames[axis][1], down, parts.second),
      explicitCount(parts.first, placeNames[0]),
      explicitCount(parts.second, placeNames[1]),
      axis === "vertical" && detail("upper", up, parts.first),
      axis === "vertical" && detail("lower", down, parts.second),
      "One continuous scene. " + actionRoles(picture),
    ]
      .filter(Boolean)
      .join("\n"),
    pair:
      axis !== "depth" && up && down && up.probe !== down.probe
        ? ([up.probe, down.probe] as FrameProbePair)
        : undefined,
  };
}

/** The same rider is sometimes detected both as part of a horse and as a person.
 * Ignore overlapping detections. Ambiguous counts and slight offsets are inconclusive. */
export function compareFrameLevels(
  upper: number[][],
  lower: number[][],
  axis: "vertical" | "horizontal" = "vertical"
) {
  const separate = (a: number[], b: number[]) => {
    const overlap =
      Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
      Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    const smaller = Math.min(
      (a[2] - a[0]) * (a[3] - a[1]),
      (b[2] - b[0]) * (b[3] - b[1])
    );
    return smaller > 0 && overlap / smaller < 0.35;
  };
  const k = axis === "horizontal" ? 0 : 1;
  const pairs = upper.flatMap(a =>
    lower
      .filter(b => separate(a, b))
      .map(b => (a[k] + a[k + 2] - b[k] - b[k + 2]) / 2)
  );
  if (pairs.length !== 1 || Math.abs(pairs[0]) < 0.22)
    return "uncertain" as const;
  return pairs[0] > 0 ? ("reversed" as const) : ("ordered" as const);
}
