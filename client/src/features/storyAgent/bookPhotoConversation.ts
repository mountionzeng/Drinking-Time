import type { ChatImageRef } from "@shared/chatImageRefs";
import {
  chatPictureParts,
  regionFromNote,
  withoutPictureRegionNotes,
} from "@shared/chatPictureRegion";
import type { PhotoRetouch } from "@shared/bookPhotoRetouch";
import type { RouterOutputs } from "@/lib/trpc";
import { matchesBookOrdinal } from "../publishingAlbum/bookPictureChatCue";
import { displayedBookFrame } from "../publishingAlbum/bookVideoFrames";
import { bookMentionText } from "./bookInlinePictures";

type Shot = RouterOutputs["chapters"]["shotPictures"][number];
type Basis = {
  continuityPictures: readonly { imageId: number; imageUrl: string }[];
  adoptedStyleImageId?: number;
  adoptedExamples?: readonly { shotNo?: number; imageId: number }[];
  editStyle: {
    brief?: string;
    reference?: { imageId: number; imageUrl: string | null };
  };
  approvedArt?: string;
  shotPicture?: string | null;
};
type Asset = { id: number; imageUrl: string; parentImageId?: number | null };
const shotOrdinal =
  /(?:第\s*)?([\d零一二两三四五六七八九十百]+)\s*(?:个)?镜(?:头)?/u;
const pictureOrdinal = /第\s*([\d一二两三四五六七八九十]+)\s*[张幅]/u;
const colorNames: Record<string, string> = {
  灰蓝: "#879cad",
  蓝灰: "#879cad",
  浅蓝: "#a9c8dc",
  天蓝: "#91bada",
  暖灰: "#b5aaa0",
  米黄: "#d8c89f",
  淡绿: "#a9bda1",
  青灰: "#91a9aa",
};

export function bookPhotoIntent(raw: string) {
  const words = withoutPictureRegionNotes(bookMentionText(raw));
  if (
    /视频|不(?:用|需要|想)|先不(?:改|做)|(?:别|不要)(?:再)?(?:改|做|处理)|只(?:分析|讨论)|如何|怎么操作|是否|要不要/u.test(
      words
    )
  )
    return;
  const ordinals = [...words.matchAll(new RegExp(shotOrdinal.source, "gu"))];
  const paletteSource = ordinals.find(m =>
    /^\s*的?\s*(?:图片的?|画面的?)?(?:色调|配色|颜色)/u.test(
      words.slice(m.index! + m[0].length)
    )
  );
  const shot = ordinals.find(m => m !== paletteSource)?.[1],
    picture = pictureOrdinal.exec(words)?.[1];
  const tone = /色调|颜色|配色|色彩/u.test(words);
  const painting =
    /重做|重画|重绘|再做|重新.{0,5}(?:做|画|生成|渲染)|创(?:新|作).{0,6}做|做一遍|生成|渲染/u.test(
      words
    );
  const colorize =
    /(?:上色|着色|彩色化|黑白.{0,12}(?:彩色|插画)|(?:变成|改成|画成|转成|做成).{0,22}(?:插画|美术风格|画风))/u.test(
      words
    );
  if (
    ((shot && tone && painting) || colorize) &&
    !/[？?]|吗[。！!\s]*$/u.test(words)
  )
    return {
      kind: "quote" as const,
      shot,
      picture,
      words,
      colorize,
      toneShot:
        paletteSource?.[1] ??
        (/上(?:一|个)镜(?:头)?的?(?:色调|配色|颜色)/u.test(words)
          ? "previous"
          : undefined),
    };
  const faces =
    /(?:五官|人脸|面部|脸部|脸不像|人物不像)/u.test(words) &&
    /还原|恢复|校正|对照|照着|不像|没.{0,6}保留|不.{0,4}像|保留.{0,6}特征/u.test(
      words
    );
  const background =
    /背景|天空|墙面/u.test(words) &&
    /原照|黑白照|原始照片|原图|黑白照片|参考.{0,8}照片/u.test(words) &&
    /调|修|还原|恢复|不好看|改|配色|对照/u.test(words);
  const specks =
    /小亮点|亮斑|白色杂点|孤立白点|白色亮点/u.test(words) &&
    /避免|去掉|清理|去除|消除|修掉|抹掉|处理|擦掉/u.test(words);
  const asksModel = /哪个模型|什么模型|哪种模型|用的.{0,4}模型/u.test(words);
  if (faces || background || specks) {
    const color =
      words.match(/#[a-f\d]{6}(?![a-f\d])/i)?.[0] ??
      Object.entries(colorNames).find(([name]) => words.includes(name))?.[1];
    return {
      kind: "local" as const,
      words,
      faces,
      background,
      specks,
      color,
      asksModel,
    };
  }
  if (asksModel) return { kind: "origin" as const, words, asksModel };
}
type Intent = NonNullable<ReturnType<typeof bookPhotoIntent>>;
export function keepQuotedPhotoStyle(words: string) {
  return (
    words.length < 120 &&
    /画风|笔触|风格/u.test(words) &&
    /之前|原来|原先|上一镜|原有/u.test(words) &&
    /一模一样|一样|一致|沿用|保持|保留/u.test(words) &&
    !/不要|不同|不一样|不一致|换|不想|[?？]/u.test(words)
  );
}

export function paletteFrame(
  shots: readonly Shot[],
  number: string,
  target: number
): ChatImageRef {
  const shot = shots.find((s, i) =>
    number === "previous"
      ? (s.sourceShotNo ?? i + 1) === target - 1
      : matchesBookOrdinal(number, s.sourceShotNo ?? i + 1)
  );
  const frames = shot?.plan?.flatMap(p => {
    if (!p.url && !p.adopted) return [];
    const c = displayedBookFrame(
      shot,
      [p.moduleId, ...(p.partIds ?? [])],
      p.url
    ).displayed;
    return c && (c.status === "current" || c.status === "page")
      ? [{ imageId: c.id, imageUrl: c.url, label: "#" + c.id }]
      : [];
  });
  if (frames?.length !== 1)
    throw Error(
      "参考镜头里没有唯一的已采用画面，请在对话里点选要沿用色调的那张图。"
    );
  return frames[0];
}

export function photoReferences(
  words: string,
  selected: readonly ChatImageRef[],
  assets: readonly Asset[]
) {
  const refs: ChatImageRef[] = [];
  const text = words.replace(
    /(?:颜色|色值|色号|配色|改为|调成|改成)\s*#[a-f\d]{6}\b/giu,
    ""
  );
  for (const match of text.matchAll(/#\s*(\d+)\b/gu)) {
    const id = Number(match[1]);
    if (refs.some(r => r.imageId === id)) continue;
    const asset = assets.find(a => a.id === id);
    if (!asset)
      throw Error("图片 #" + id + " 不在当前故事的图库中，请重新点选。");
    refs.push({ imageId: id, imageUrl: asset.imageUrl, label: "#" + id });
  }
  if (!refs.length) return [...selected];
  if (
    refs.length === 1 &&
    selected.length === 1 &&
    selected[0].imageId !== refs[0].imageId &&
    /(?:按|参考|对照)\s*#\s*\d+.{0,12}(?:原照|恢复|还原|校正)/u.test(words)
  )
    return [selected[0], ...refs];
  return refs;
}

export function localPhotoRequest(
  intent: Extract<Intent, { kind: "local" }>,
  raw: string,
  refs: ChatImageRef[],
  assets: readonly Asset[]
) {
  if (!refs.length || refs.length > 2)
    throw Error("请点选待改图。需要对照时，可再点一张原照。");
  const ancestor = (id: number) => {
    const chain: number[] = [];
    const seen = new Set([id]);
    for (
      let row = assets.find(a => a.id === id);
      row?.parentImageId && !seen.has(row.parentImageId);

    ) {
      seen.add(row.parentImageId);
      row = assets.find(a => a.id === row!.parentImageId);
      if (row) chain.push(row.id);
    }
    return chain;
  };
  const named = intent.words.match(
    /(?:按|对照|参考|按照|原照(?:片)?(?:是|为)?|原图是)\s*(?:图片)?\s*#\s*(\d+)|#\s*(\d+)\s*(?:作(?:为)?|是|为)\s*(?:原照|原始照片)/u
  );
  const explicit = named && Number(named[1] || named[2]);
  let target = refs[0],
    reference: number | undefined;
  if (refs.length === 2) {
    reference =
      explicit ||
      refs.find(r =>
        refs.some(other => ancestor(other.imageId).includes(r.imageId))
      )?.imageId;
    if (!reference)
      throw Error("请注明哪张是原照，例如“按 #12 恢复 #23 的五官”。");
    target = refs.find(r => r.imageId !== reference)!;
  } else {
    if (explicit === target.imageId && (intent.faces || intent.background))
      throw Error("已选的是原照，请再点选待改的候选图。");
    reference =
      intent.faces || intent.background
        ? ancestor(target.imageId).at(-1)
        : target.imageId;
  }
  if (!reference)
    throw Error("这张图没有可追溯的原照。请在对话里点选原照和待改图。");
  const region = (id: number) => {
    const note = chatPictureParts(raw).find(
      p => p.imageId === id && p.note
    )?.note;
    return note ? regionFromNote(note) : undefined;
  };
  const photoRetouch: PhotoRetouch = {
    faces: intent.faces,
    background: intent.background,
    specks: intent.specks,
    color: intent.color,
    sourceRegion: reference !== target.imageId ? region(reference) : undefined,
    targetRegion: region(target.imageId),
  };
  return {
    source: { imageId: reference },
    targets: [{ imageId: target.imageId }],
    photoRetouch,
  };
}

export function destinationPicture(
  intent: Extract<Intent, { kind: "quote" }>,
  shots: readonly Shot[],
  focus?: { chapterId: number; moduleId: string } | null
) {
  const matches = shots.filter((s, i) =>
    intent.shot
      ? matchesBookOrdinal(intent.shot, s.sourceShotNo ?? i + 1)
      : s.chapterId === focus?.chapterId &&
        s.plan?.some(p => p.moduleId === focus.moduleId)
  );
  if (matches.length !== 1)
    throw Error("请写明目标镜号，例如“用这个色调重做第 3 镜”。");
  const shot = matches[0],
    slots = shot.plan ?? [];
  const slot = intent.picture
    ? slots.find(p => matchesBookOrdinal(intent.picture!, p.number))
    : slots.length === 1
      ? slots[0]
      : slots.find(
          p =>
            shot.chapterId === focus?.chapterId && p.moduleId === focus.moduleId
        );
  if (!slot) throw Error("这个镜头需要指定图位，请写“第几镜第几张”。");
  return { shot, slot, shotNo: shot.sourceShotNo ?? shots.indexOf(shot) + 1 };
}

export function crossShotPhotoQuote(
  intent: Extract<Intent, { kind: "quote" }>,
  dest: ReturnType<typeof destinationPicture>,
  refs: ChatImageRef[],
  basis: Basis
) {
  const { shot, slot, shotNo } = dest;
  const previous = basis.adoptedExamples?.find(
    p =>
      p.shotNo !== undefined &&
      p.shotNo < shotNo &&
      basis.continuityPictures.some(ref => ref.imageId === p.imageId)
  );
  function namedRole(names: string) {
    const tag = "#\\s*(\\d+)";
    const after = new RegExp(
      tag +
        "\\s*(?:的|仅供|只供|提供|负责|用作|作为|作|为|是)?\\s*(?:" +
        names +
        ")",
      "gu"
    );
    const before = new RegExp(
      "(?:" + names + ")\\s*(?:用|沿用|参考|取自|来自|是|为)\\s*" + tag,
      "gu"
    );
    const ids = new Set(
      [...intent.words.matchAll(after), ...intent.words.matchAll(before)].map(
        m => Number(m[1])
      )
    );
    if (ids.size > 1)
      throw Error(
        "同一用途指定了多张图，请标明哪一张负责" + names.split("|")[0] + "。"
      );
    return refs.find(r => ids.has(r.imageId));
  }
  const namedStyle = namedRole("画风|笔触|纸纹|画法");
  const namedTone = namedRole("色调|色彩|配色|颜色");
  const namedBase = namedRole("底图|人物|构图|衣装|原照");
  const style =
    namedStyle ??
    basis.continuityPictures.find(
      p => p.imageId === basis.adoptedStyleImageId
    ) ??
    basis.continuityPictures.find(p => p.imageId === previous?.imageId) ??
    basis.editStyle.reference;
  const partIds = [slot.moduleId, ...(slot.partIds ?? [])];
  const displayed = displayedBookFrame(shot, partIds, slot.url).displayed;
  const inSlot = (id: number) =>
    shot.choices.some(
      c =>
        c.id === id &&
        (c.url === slot.url ||
          c.sourceModuleIds?.some(m => partIds.includes(m)))
    );
  const toRef = (i: { id: number; url: string }) => ({
    imageId: i.id,
    imageUrl: i.url,
    label: "#" + i.id,
  });
  const pickedBase = refs.filter(r => inSlot(r.imageId));
  const external = refs.filter(
    r => !inSlot(r.imageId) && r !== namedStyle && r !== namedBase
  );
  const base =
    namedBase ??
    (intent.colorize
      ? refs.find(r => r !== namedTone && r !== namedStyle)
      : refs.length > 1 && pickedBase.length === 1
        ? pickedBase[0]
        : displayed && toRef(displayed));
  const tone =
    namedTone ??
    (intent.colorize
      ? refs.find(r => r !== base && r !== namedStyle)
      : external.length === 1
        ? external[0]
        : refs.length === 1
          ? refs[0]
          : undefined);
  if (!base)
    throw Error(
      intent.colorize
        ? "请点选要上色的原照。"
        : "请点选目标图位的构图参考，或先为这个图位选一张底图。"
    );
  if (
    refs.some(
      r => ![base.imageId, style?.imageId, tone?.imageId].includes(r.imageId)
    ) ||
    (!intent.colorize && (!tone || base.imageId === tone.imageId))
  )
    throw Error(
      "请点选一张只提供色调的图。也可以同时选中目标图位的人物和构图参考。"
    );
  const inputs = [base];
  const roles = [
    `第 ${String(shotNo).padStart(2, "0")} 镜 · 第 ${slot.number} 张 · ${shot.title}`,
    `附件 1（#${base.imageId}）提供${intent.colorize ? "原照的人脸特征、人物数量、左右顺序和背景轮廓" : "本镜的人物、服饰、道具、场景与空间关系"}。保留底图画幅。`,
  ];
  function role(r: ChatImageRef, words: string) {
    if (!inputs.some(o => o.imageId === r.imageId)) inputs.push(r);
    roles.push(
      `附件 ${inputs.findIndex(o => o.imageId === r.imageId) + 1}（#${r.imageId}）${words}。`
    );
  }
  if (style?.imageUrl)
    role(
      { imageId: style.imageId, imageUrl: style.imageUrl, label: "画风参考" },
      "仅提供已确认的线条、画法与纸张质感"
    );
  if (tone)
    role(tone, "仅提供色调、明暗和色彩鲜活程度；人物、物体和场景按本镜原文");
  const art = (basis.editStyle.brief || basis.approvedArt || "")
    .split("\n")
    .filter(l => !/^\s*(?:色彩|光线|配色)[：:]/u.test(l))
    .join("\n")
    .slice(0, 360);
  const instruction = [
    ...roles,
    "本镜原文：" +
      (basis.shotPicture || shot.picture || shot.title).slice(0, 650),
    art,
    "人物和背景交界处沿用自然光影，避免多余的白边和孤立亮点。",
    "作者要求：" + intent.words,
  ]
    .filter(Boolean)
    .join("\n");
  if (instruction.length > 2000) throw Error("请精简本次修改要求后重新报价。");
  return {
    refs: inputs,
    bookPicture: {
      chapterId: shot.chapterId,
      moduleId: slot.moduleId,
      expectedVersion: shot.revision,
    },
    instruction,
    editSelectedFrame: true,
  };
}
