import { bindBookFrame } from "./bookFrameBlocking";
import { bookLoadSupport, handoffPictureDirection, type BookLoadSupport } from "./bookHandoff";
import { bookRoundRatio, type BookImageRatio } from "./bookImageFrame";
import {
  sameShot,
  type CreativeDecision,
  type ShotMemoryRef,
} from "./storyCreativeMemory";

type FrameInput = {
  frame: string;
  otherCastVisible?: boolean;
  paragraph?: string;
  dialogue?: string;
  motion?: string;
};
type Coverage =
  | "detail"
  | "descent"
  | "contact"
  | "reaction"
  | "group"
  | "vertical";
type Reading = {
  visible: string[];
  /** Items being carried, transferred or placed. Other visible subjects can be actors or locations. */
  props?: string[];
  relations: string[];
  evidence: string[];
  coverage: Coverage;
  blocking: string;
  vacantRegions?: { place: string; scope: "all" | "people"; evidence: string }[];
  suspended?: { instrument: string; cargo: string };
  receiving?: { instrument: string; cargo: string; receiver: string; atWallFoot: boolean; optionalPerson: boolean; support?: BookLoadSupport };
  delivery?: {instrument: string; cargo: string; origin: string; surface?: string};
  transport?: {actor: string; cargo: string; verb: string; destination: string};
};
export type BookFrameComposition = Reading & {
  suggestedRatio: BookImageRatio;
  shotSize: string;
  focalLength: string;
};

// Starting points for an illustration framed like a full-frame camera. The manuscript can specify its own lens.
const framing: Record<Coverage, [BookImageRatio, string, string]> = {
  detail: ["1:1", "特写", "75 mm"],
  descent: ["2:3", "近景", "50 mm"],
  contact: ["3:2", "近景", "50 mm"],
  reaction: ["2:3", "中近景", "65 mm"],
  group: ["3:2", "中景", "35 mm"],
  vertical: ["2:3", "全景", "35 mm"],
};
const sentences = (s = "") =>
  s
    .split(/[。！？；\n]/u)
    .map(v => v.trim())
    .filter(Boolean);
const uncertain =
  /如果|也许|可能|未定|不确定|不要|不再|并非|没有|并未|取消|想象|梦见|[？?]/u;
const quantity =
  /^(?:第[一二三四五六七八九十\d]+批(?:送下来|送来)?的?|[零一二三四五六七八九十百千万两几数多余\d]+[支枝只个箱盒件本袋捆批张枚把根条])/u;
const noun = (s: string) =>
  s
    .replace(quantity, "")
    .replace(/[了。]$/u, "")
    .trim();

function deliveries(input: FrameInput) {
  const evidence = [
    ...new Set([
      ...sentences(input.dialogue),
      ...sentences(input.paragraph),
      ...sentences(input.motion),
      ...sentences(input.frame),
    ]),
  ];
  return evidence.flatMap(line => {
    if (uncertain.test(line)) return [];
    // The instrument, origin and cargo belong to ONE sentence, not independent matches anywhere in the book.
    const found =
      /^(?:在[^，,]{1,12}[，,])?([^，,]{1,16}?)(?:用|借助)([^，,]{1,12}?)[，,]?从([^，,]{1,12}?)(?:缓缓|慢慢)?(?:送下来|放下来|降下来|送下|放下|降下)([^，,]{1,24})$/u.exec(
        line
      );
    if (!found) return [];
    const [, sender, instrument, origin, counted] = found;
    const cargo = noun(counted);
    return cargo ? [{ sender, instrument, origin, cargo, line }] : [];
  });
}

function readDelivery(input: FrameInput): Reading | undefined {
  const { frame } = input;
  const receive = /([^，,。；]{1,20}?)(?:伸出双手|伸出两只手|伸手|用双手|双手|双掌|用单手|单手|用左手|用右手|托住|接住|接过)/u.exec(
    frame
  );
  const contact = /(?:托住|接住|接过)([^，,。；]{1,35})/u.exec(frame);
  // An explicit person-to-person exchange in this frame supersedes an older delivery.
  if (/递给|递到.{0,8}手|交给|交到.{0,8}手|传给/u.test(frame)) return;
  const gaze =
    /([^，。；]{1,20}?)(?:抬头|仰头)(?:望向|看向|望着|看着)?([^，。；]*)/u.exec(
      frame
    );
  const candidates = deliveries(input).filter(
    e => frame.includes(e.instrument) || contact?.[1].includes(e.cargo)
  );
  if (
    candidates.length !== 1 ||
    /(?:^|[，,。；])\s*(?:(?:本张|画面|镜头|本镜)(?:中|里)?)?(?:只(?:拍|画|见|露出)|仅(?:拍|画))|空镜|画外的|镜头外/u.test(frame)
  )
    return;
  const { sender, instrument, origin, cargo, line } = candidates[0];
  // A movement clause may describe only the prop. Use the immediately adjoining handoff
  // to identify the visible action, while preserving an explicit cut or pre-contact insert.
  if (!contact && input.paragraph && !/尚未|还没|接触之前|空镜|特写|只拍|只见/u.test(frame)) {
    const paragraph = sentences(input.paragraph);
    const first = frame.trim().replace(/[。！？；]+$/u, "");
    const following = paragraph[0] === first ? paragraph[1] : undefined;
    if (following && !/^(?:随后|然后|接着|下一|最后|切|镜头转)/u.test(following) &&
        !uncertain.test(following) && following.includes(cargo) && /(?:托住|接住|接过)/u.test(following)) {
      const handoff = readDelivery({...input,frame:first+"。"+following,paragraph:undefined,
        dialogue:[input.dialogue,line].filter(Boolean).join("。")});
      if (handoff?.receiving) return {...handoff,evidence:[frame,following,...handoff.evidence.slice(1)]};
    }
  }
  const wall = /(?:墙|垛口)/u.test(origin + frame);
  const surface =
    frame.match(
      /(?:贴着|贴|沿着|沿)([^，。；]{1,9}?)(?:慢慢|缓缓|往下|向下|下滑|垂)/u
    )?.[1] ?? (wall ? "墙面" : undefined);
  const backdrop = wall
    ? "城墙"
    : /楼上|楼顶/u.test(origin)
      ? "楼体"
      : undefined;
  const delivery = { instrument, cargo, origin, surface:surface ?? backdrop };
  const completed = /(?:已经|早已|业已|已经完全|早就)(?:接住|接过|托住|接稳|拿稳)|(?:接稳|拿稳|接完|接住了|接过了)/u.test(frame);
  const beforeContact = /尚未(?:接|碰|触)|还没(?:接|碰|触)|还未(?:接|碰|触)|(?:接触|碰到)之前/u.test(frame);
  if (contact && receive && contact[1].includes(cargo) && !completed && !beforeContact) {
    const touch = sentences(input.motion)
      .filter(s => !uncertain.test(s))
      .map(s =>
        s.match(
          /(?:^|[，,])([^，,]{1,9}?)(?:碰到|触到|碰上|贴到)(手掌|掌心|双手)(?:时|的一刻|后|$)/u
        )
      )
      .filter(m => !!m);
    const touching = touch.length === 1 ? touch[0] : undefined;
    const hands = touching?.[2] ?? "双手";
    const atWallFoot = wall && /墙下|墙脚|墙根/u.test(frame);
    const optionalPerson = /(?:接应者|接应的人|人物|人)(?:也)?可(?:以)?(?:在画外|不入画|不出镜)/u.test(frame);
    // The still's action takes precedence over the instant named in a camera/motion note.
    const action = frame.slice(receive.index, contact.index + contact[0].length);
    if (contact[0].startsWith("托住") && !/[。；]/u.test(action)) {
      const otherActor = Boolean(input.otherCastVisible) || frame.includes(sender) || /另一(?:名|位|个|人)|旁人|两侧的人|围观|人群|有人在|身旁.{0,4}(?:人|员)|另外一人/u.test(frame);
      const support = bookLoadSupport(receive[1], action, contact[1], surface ?? backdrop, optionalPerson, otherActor);
      const palms = support.handCount === 2 ? "双手" : support.handCount === 1 ? "单手" : "手";
      const actor = support.singleReceiver ? "一名接应者" : receive[1];
      const item = support.quantity ? cargo + "（" + support.quantity + "）" : cargo;
      // An unquantified carrier is a single depicted element, not a count of all props in the story.
      const carrier = /^(?:\d|[一二两三四五六七八九十数几多]|若干)/u.test(instrument) ? instrument
        : /绳|带|索/u.test(instrument) ? "一条" + instrument : instrument;
      const visible = [receive[1], palms, cargo, instrument, ...(backdrop ? [backdrop] : [])];
      const placement = optionalPerson ? "以手和物件下缘为中心，手腕从画边入画。"
        : "侧面取景，上方保留连续可见的承载物，下方同时看清物件和托住它的手。";
      return {
        coverage: "contact",
        delivery,
        receiving: { instrument, cargo, receiver:receive[1], atWallFoot, optionalPerson, support },
        visible,
        relations: [
          `画内角色与物件：${actor}（${palms}）、${carrier}、${item}${support.backdrop ? "、背景的" + support.backdrop : ""}。`,
          `${actor}的${palms}从下方托住${cargo}。${touching ? touching[1] + "与" + touching[2] + "相接。" : ""}`,
          `${instrument}从上缘${support.backdrop ? "沿" + support.backdrop : ""}垂下，承着接应者手中的${cargo}。${support.singleReceiver ? "送出者在本幅画外。" : ""}`,
        ],
        evidence: [frame, line, ...(touching ? [touching[0].replace(/^[，,]|时$/gu, "")] : [])],
        blocking: placement + (atWallFoot ? "接应者在墙脚，墙头在画幅上缘以外。" : ""),
      };
    }
    return {
      coverage: "contact",
      delivery,
      receiving: { instrument, cargo, receiver:receive[1], atWallFoot, optionalPerson },
      visible: [
        receive[1],
        hands,
        cargo,
        instrument,
        ...(backdrop ? [backdrop] : []),
      ],
      relations: [
        `${receive[1]}从下方托住${cargo}，${touching ? touching[1] + "与" + hands : "双手与" + cargo}在本张刚好接触。`,
        handoffPictureDirection(instrument, cargo, touching?.[1], hands),
        ...(atWallFoot ? ["人物入画时站在墙脚地面，墙头留在画外。"] : []),
        ...(optionalPerson ? ["接应者可在画外，本张取手与物件的局部，袖口从画边入画。"] : []),
      ],
      evidence: [
        frame,
        line,
        ...(touching ? [touching[0].replace(/^[，,]|时$/gu, "")] : []),
      ],
      blocking: `从接应者侧面、与手掌等高取景。接触点放在画面中央，给${cargo}的横向轮廓留宽，${instrument}从上缘入画。保留双手与物件交叠的边缘，背景退后；送出者可在画外。`,
    };
  }
  if (
    gaze &&
    frame.includes(instrument) &&
    /松了|松弛|松下来/u.test(frame) &&
    /下一批|接完|接住了/u.test(frame)
  ) {
    const receiver = gaze[1],
      target = gaze[2] || origin;
    const looksAtPlace = /^(?:墙上|墙头|垛口|城垛|楼上|楼顶|屋顶|阳台|平台|露台)$/u.test(target);
    return {
      coverage: "reaction",
      delivery,
      visible: [receiver, instrument, ...(backdrop ? [backdrop] : [])],
      relations: [
        `${instrument}现在空载，松垂成弧，末端自由。上一批已在画外，下一批尚未入画。`,
        `${receiver}留在原处，视线朝向${target}，等待下一批。`,
        ...(looksAtPlace ? [`${target}是视线落点，画内人物依本张原文安排。`] : []),
      ],
      evidence: [frame, line],
      blocking: `侧面取上半身和眼睛，把${instrument}的松弧与脸并列放在同一焦平面，朝${target}的视线前方留白；下一批物件留在画外。`,
    };
  }
  const subject = frame.trim().replace(/^(?:一根|一条|一段)/u, "");
  if (subject.startsWith(instrument) && /往下|向下|下移|下滑|垂下/u.test(subject)) {
    const background = surface ?? backdrop;
    return {
      coverage: "descent",
      delivery,
      suspended: { instrument, cargo },
      visible: [instrument, cargo, ...(background ? [background] : [])],
      relations: [
        `${cargo}悬在半空，${instrument}从画幅上缘连续延伸到${cargo}，两者在同一画面中相连。`,
        `${instrument}${surface ? "沿" + surface : "从" + origin}向下，本张停在接触之前。`,
      ],
      evidence: [frame, line],
      blocking: `侧向近景，画面上半部是垂下的${instrument}，下半部清楚呈现正在下降的${cargo}及其与${instrument}相接的轮廓。${background ?? "原场景"}作背景，取景止于悬空物件下沿。`,
    };
  }
}

function readFrame(input: FrameInput): Reading | undefined {
  const { frame } = input;
  if (!frame.trim() || uncertain.test(frame)) return;
  const delivery = readDelivery(input);
  if (delivery) return delivery;
  // A shared object can be part of a gesture and carry a second visible detail in the same still.
  const clauses = frame
    .split(/[，,。；]/u)
    .map(part => part.trim())
    .filter(Boolean);
  if (
    clauses.length > 1 &&
    !clauses.some(part => /^(?:然后|随后|接着|最后|再|切到|镜头转)/u.test(part))
  ) {
    const parts = clauses.map(part => readFrame({ frame: part }));
    if (parts.every((part): part is Reading => Boolean(part))) {
      const elements = new Set<string>();
      const mentions = new Set(parts.flatMap(part => part.visible));
      const entity = (value: string) => {
        const base = value.replace(
          /(?:上面|里面|旁边|前面|后面|[上下里旁])$/u,
          ""
        );
        return mentions.has(base) ? base : value;
      };
      const connected = parts.every((part, index) => {
        const names = part.visible.map(entity);
        const joins = index === 0 || names.some(name => elements.has(name));
        names.forEach(name => elements.add(name));
        return joins;
      });
      if (connected) {
        const main =
          parts.find(
            part => part.coverage === "vertical" || part.coverage === "group"
          ) ??
          parts.find(part => part.visible.length >= 3) ??
          parts[0];
        return {
          ...main,
          visible: [...elements],
          props: [...new Set(parts.flatMap(part => part.props ?? []))],
          relations: parts.flatMap(part => part.relations),
          evidence: [frame],
          blocking:
            main.blocking +
            "同时保留同一物件与其他画内要素的相对位置，让原文里的每一处关系可辨。",
        };
      }
    }
  }
  const transfer =
    /^(?:([^，。]{1,14})[，,])?([^，。]{0,12}?)把([^，。]{1,12}?)(递给|交给|传给)([^，。]{1,12})[。.]?$/u.exec(
      frame
    );
  if (transfer) {
    const [, lead, subject, object, verb, to] = transfer;
    const from = subject || lead?.replace(/(?:回头|转身|往回走).*$/u, "");
    if (from)
      return {
        coverage: "contact",
        visible: [from, object, to],
          transport: {actor:from,cargo:object,verb,destination:to},
        props: [object],
        relations: [from + "把" + object + verb + to + "。"],
        evidence: [frame],
        blocking:
          "侧面同框，给交接双方各留一侧。让递出的物件和接收者同时可见，在两者之间留出动作发生的位置。",
      };
  }
  const passage =
    /^([^，。]{1,14}?)把([^，。]{1,12}?)(抬进|搬进|推入|抱进|抬出|搬出|推出)([^，。]{1,12})[。.]?$/u.exec(
      frame
    );
  if (passage) {
    const [, who, what, action, where] = passage;
    return {
      coverage: "group",
      visible: [who, what, where],
      transport: {actor:who,cargo:what,verb:action,destination:where},
      props: [what],
      relations: [who + "把" + what + action + where + "。"],
      evidence: [frame],
      blocking:
        "在通道侧面取景，画内同时交代起点一侧、空间分界和前进方向。给人物和所搬物件留足横向空间，边缘不要截断前端。",
    };
  }
  const spatial = bindBookFrame(frame);
  if (spatial)
    return {
      coverage: spatial.axis === "vertical" ? "vertical" : "group",
      visible: [spatial.first, spatial.second].map(s =>
        s.replace(/[。；，,]+$/u, "")
      ),
      relations: [frame],
      evidence: [frame],
      blocking:
        spatial.axis === "vertical"
          ? "保留上下两处主体和居中的空间参照，让观众看清高度差。"
          : spatial.axis === "horizontal"
            ? "将两个主体分置画幅两侧，同时保留原文规定的左右顺序。"
            : "保留前景与后景的遮挡边缘，让两层空间都可辨。",
    };
  const reveal =
    /(?:^|[，,])(?:一角|一截|一小片)([^，。]{1,8}?)(?:先)?露(?:了)?出来/u.exec(
      frame
    );
  if (reveal) {
    const object = reveal[1],
      place = frame.slice(0, reveal.index).replace(/[。；].*$/u, "");
    return {
      coverage: "detail",
      visible: [object, ...(place ? [place] : [])],
      props: [object],
      relations: [frame],
      evidence: [frame],
      blocking:
        "保留遮挡边缘和刚露出的局部，焦点落在它们交界处，后方的人物可以在画外。",
    };
  }
  const adjacency =
    /^([^。；，,]{1,16}?)(压在|夹在|插在|贴在|放在|靠在|架在|搭在|悬在|遮住|挡住|压着|装着|放着|托着|捧着|抱着|靠着|倚着|注视着?|(?:抬头|仰头|抬眼)(?:望向|看向|望着|看着|望|看)|望向|看向|望着|看着)([^。；，,]{1,18})[。.]?$/u.exec(
      frame
    );
  if (adjacency) {
    const [, first, verb, second] = adjacency;
    const gaze = /注视|望|看/u.test(verb),
      overlap = /挡住|遮住/u.test(verb);
    return {
      coverage: gaze || overlap ? "group" : "contact",
      visible: [first, second],
      props: /^(?:放着|托着|捧着|装着)$/u.test(verb) ? [second] :
        /^(?:放在|夹在|插在|架在|悬在)$/u.test(verb) ? [first] : undefined,
      relations: [frame],
      evidence: [frame],
      blocking: gaze
        ? "从视线侧面取景，把观看者和视线落点安排在画幅两侧，中间留出视线通道。"
        : overlap
          ? "把遮挡者放在前景，在它的边缘保留后方主体能被辨认的部分。"
          : "把两个主体的相对位置放入同一画面，保留两者之间的空隙或实际接触的边缘。",
    };
  }
}

/** Resolve the current beat first. Story-wide participants and total quantities are not a cast list for each still. */
export function bookFrameComposition(
  input: FrameInput
): BookFrameComposition | undefined {
  const technical =
    /^(?:(?:镜头|机位|焦距|摄影机|画幅)[为是用：:\s]*|(?:采用|使用|用))?(?:(?:全画幅等效\s*)?\d{1,3}\s*(?:毫米|mm)|大特写|特写|中近景|近景|中全景|中景|全景|远景|俯拍|仰拍|平视|正面拍|背面拍|侧拍)(?:镜头|拍摄|取景)?$/iu;
  const clauses = input.frame
    .split(/[。；，,]/u)
    .map(s => s.trim())
    .filter(Boolean);
  const directions = clauses.filter(s => technical.test(s));
  // Absence belongs to the named part of this still. A vacant balcony above
  // a crowd does not make the entire scene empty or remove objects elsewhere.
  const vacantRegions: NonNullable<Reading["vacantRegions"]> = [];
  const actionClauses = clauses.filter(clause => {
    if (technical.test(clause)) return false;
    const vacancy = /^(?:此刻|此时|此时的)?((?:城墙|墙头|墙顶|墙上|垛口|城垛|露台|阳台|楼上|楼顶|屋顶|窗台|门口|台阶|平台|栏杆)(?:顶端|上方|顶上|上面|上|处|旁|边)?)(?:仍然|依然|仍|一直|现在|此刻)?(空无一物|没有任何东西|什么也没有|什么都没有|空无一人|没有人(?:露面|出现|站着)?|不见人影|无人)$/u.exec(clause);
    if (!vacancy || /如果|假如|可能|也许|[？?]/u.test(input.frame)) return true;
    vacantRegions.push({place:vacancy[1], scope:/人/u.test(vacancy[2]) ? "people" : "all", evidence:clause});
    return false;
  });
  const source = directions.length || vacantRegions.length ? actionClauses.join("，") : input.frame;
  const reading = readFrame({ ...input, frame: source });
  if (!reading) return;
  const [suggestedRatio, size, lens] = framing[reading.coverage];
  const angle = directions.find(s =>
    /俯拍|仰拍|平视|正面拍|背面拍|侧拍/u.test(s)
  );
  return {
    ...reading,
    ...(vacantRegions.length > 0 && {
      vacantRegions,
      evidence: [...new Set([...reading.evidence, ...vacantRegions.map(region => region.evidence)])],
      relations: [...vacantRegions.map(region => region.scope === "all"
        ? `${region.place}只露出建筑本身，边缘轮廓完整清晰。该处的人物和道具留在画外。`
        : `${region.place}无人露面，其他位置的人物和本张写明的物件按原文入画。`), ...reading.relations],
    }),
    suggestedRatio: bookRoundRatio(input.frame) ?? suggestedRatio,
    blocking: angle
      ? "按原稿" + angle + "，保留上述画内关系及动作边界。"
      : reading.blocking,
    shotSize:
      input.frame.match(
        /大特写|特写|中近景|近景|中全景|中景|全景|远景/u
      )?.[0] ?? size,
    focalLength:
      input.frame
        .match(/\b(\d{1,3}(?:[–-]\d{1,3})?)\s*(?:mm|毫米)/iu)?.[1]
        ?.concat(" mm") ?? lens,
  };
}

export function bookCompositionDirection(plan: BookFrameComposition) {
  const emptyWallTop = plan.vacantRegions?.some(region => region.scope === "all" && /墙头|墙顶|墙上|垛口|城垛/u.test(region.place));
  return [
    emptyWallTop && plan.coverage === "reaction" && plan.visible.some(person => /墙下|墙脚|墙根/u.test(person))
      ? "Ground-level side portrait. The waiting figure looks up from the foot of the wall. Bare brick along the empty parapet makes a clear silhouette against the sky. A slack, unloaded line hangs in a curve beside the figure." : "",
    plan.relations.map(line => line.replace(/[。；]+$/u, "")).join("。") + "。",
    (plan.receiving?.optionalPerson ? "接应动作涉及" : "画内保留") + plan.visible.join("、") + "。",
    `${plan.shotSize}，全画幅等效 ${plan.focalLength}。${plan.blocking}`,
    "人物身份、装束和动作归属以本张原文为准，保持物件及其相对位置。沿用已确认的画风、主色和明暗，只微调笔触疏密、表面细纹和局部留白。",
  ].filter(Boolean).join("\n");
}

/** A crop of another still or an instruction specifically for video does not lock the canvas of a new still. */
export function compositionRatioDecisions(
  decisions: readonly CreativeDecision[],
  shot: ShotMemoryRef
) {
  return decisions.filter(d => {
    if (d.kind !== "aspectRatio") return true;
    const ratioClauses = d.sourceText
      .split(/[。！；，,\n]/u)
      .filter(s =>
        /画幅|方形|方图|横屏|横版|竖屏|竖版|\d\s*[:：]\s*\d/u.test(s)
      );
    if (
      ratioClauses.length &&
      ratioClauses.every(
        s => /视频|剪辑/u.test(s) && !/图片|书稿|图文/u.test(s)
      )
    )
      return false;
    if (sameShot(d, shot) || (d.shotId == null && d.shotNo == null))
      return true;
    if (/全片|全书|整本|所有|接下来|以后|后续|默认/u.test(d.sourceText))
      return true;
    return !ratioClauses.some(s =>
      /这张|本张|这一?镜|本镜|第\s*\d+\s*镜|这幅/u.test(s)
    );
  });
}
