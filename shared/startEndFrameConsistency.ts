const SLOT = "(?:图\\s*([12一二])|第\\s*([12一二])\\s*张)";
const ORDER = new RegExp(`(?:从|由)?\\s*${SLOT}\\s*(?:到|至|向|→|->)\\s*${SLOT}|\\b(?:(?:start\\s+)?from\\s+)?image\\s*([12])\\s*(?:to|→|->)\\s*image\\s*([12])\\b`, "giu");

export function resolveStartEndFrameOrder(input: { prompt: string; firstImageId: number; lastImageId: number }) {
  let order: boolean | undefined;
  let conflicting = false;
  const prompt = input.prompt.replace(ORDER, (_full: string, a?: string, b?: string, c?: string, d?: string, e?: string, f?: string) => {
    const first = a ?? b ?? e;
    const last = c ?? d ?? f;
    const isTwo = (slot: string | undefined) => slot === "2" || slot === "二";
    if (isTwo(first) === isTwo(last)) return _full;
    const reverse = isTwo(first);
    conflicting ||= order !== undefined && order !== reverse;
    order = reverse;
    return " ";
  }).trim().replace(/^[，,。；;：:\s]+/u, "").replace(/[ \t]{2,}/g, " ");
  const swapped = order === true && !conflicting && input.firstImageId !== input.lastImageId;
  return {
    prompt: conflicting ? input.prompt : prompt,
    firstImageId: swapped ? input.lastImageId : input.firstImageId,
    lastImageId: swapped ? input.firstImageId : input.lastImageId,
    swapped,
  };
}

export type StartEndFrameMetadata = { id: number; prompt?: string | null; parentImageId?: number | null };
export type StartEndFrameWarning = { risk: "high-risk-static-mutation"; suggestedImageId: number };

const STATIC_EDIT = /(?:增加|添加|加入|加上|加|去掉|移除|删除|挖掉|拆除)(?:[^，。；\n]{0,18})(?:防御|工事|拒马|城墙|建筑|车辆|围栏|地面道具)|\b(?:add|remove|delete)\b[^,.\n]{0,36}\b(?:barricades?|walls?|buildings?|vehicles?|props?)\b/iu;
export const requestsStaticSceneChange = (prompt: string) => STATIC_EDIT.test(prompt);

const ANGLE_CHANGE = /换(?:个|一个|新)?机位|换(?:个|一个|新)?视角|另(?:一个|一侧)机位|another viewpoint/iu;
const DEFENSIVE_GROUND = /(?:地面[^，。；\n]{0,30}防御|防御[^，。；\n]{0,30}地面)/u;

export function inspectStartEndFrameMetadata(first: StartEndFrameMetadata, last: StartEndFrameMetadata, assets: readonly StartEndFrameMetadata[]): StartEndFrameWarning | null {
  if (first.id === last.id) return null;
  const byId = new Map([...assets, first, last].map(asset => [asset.id, asset]));
  const descendsFrom = (child: StartEndFrameMetadata, target: number) => {
    const seen = new Set([child.id]);
    let id = child.parentImageId;
    while (id != null && !seen.has(id)) {
      if (id === target) return true;
      seen.add(id);
      id = byId.get(id)?.parentImageId;
    }
    return false;
  };
  const isEdit = (asset: StartEndFrameMetadata) => STATIC_EDIT.test(asset.prompt ?? "");
  const changed = descendsFrom(first, last.id) ? first : descendsFrom(last, first.id) ? last :
    isEdit(first) !== isEdit(last) ? (isEdit(first) ? first : last) : null;
  const describesNewDefenses = changed && DEFENSIVE_GROUND.test(changed.prompt ?? "") && !DEFENSIVE_GROUND.test((changed.id === first.id ? last : first).prompt ?? "");
  if (!changed || (!isEdit(changed) && !describesNewDefenses && ANGLE_CHANGE.test(changed.prompt ?? ""))) return null;
  return { risk: "high-risk-static-mutation", suggestedImageId: changed.id };
}

/** Both options only appear on the existing quote card when the free preflight warned. */
export function startEndFrameRiskChoices(warning: StartEndFrameWarning | null) {
  if (!warning) return null;
  return {
    singleImageLabel: `仅用 #${warning.suggestedImageId} 单图运镜`,
    sameSceneAngleLabel: `基于 #${warning.suggestedImageId} 补同场景机位`,
    sameSceneAngleInstruction: `以图 #${warning.suggestedImageId} 为唯一场景基准，补一张同场景另一机位：只改变拍摄距离与机位角度，保留已定稿的建筑方位、地平线/天空特征与全部地面道具/工事在对应三维透视位置上，严禁物件消失或凭空增删。`,
  };
}
