import type { TodayNayin } from "./nayin";

/**
 * 英文界面的「今日标识」行：日期 · 农历 · 日柱 · 纳音。
 * 中文版见 dailyPresentation.ts 的 formatTodayIdentity，这里只负责英文。
 */

const STEM_PINYIN: Record<string, string> = {
  甲: "Jia", 乙: "Yi", 丙: "Bing", 丁: "Ding", 戊: "Wu",
  己: "Ji", 庚: "Geng", 辛: "Xin", 壬: "Ren", 癸: "Gui",
};

const BRANCH_PINYIN: Record<string, string> = {
  子: "Zi", 丑: "Chou", 寅: "Yin", 卯: "Mao", 辰: "Chen", 巳: "Si",
  午: "Wu", 未: "Wei", 申: "Shen", 酉: "You", 戌: "Xu", 亥: "Hai",
};

const ZODIAC_EN: Record<string, string> = {
  鼠: "Rat", 牛: "Ox", 虎: "Tiger", 兔: "Rabbit", 龙: "Dragon", 蛇: "Snake",
  马: "Horse", 羊: "Goat", 猴: "Monkey", 鸡: "Rooster", 狗: "Dog", 猪: "Pig",
};

/** 30 个纳音名，顺序与 nayin.ts 的 NAYIN_PAIR_NAMES 无关，按名字查。 */
const NAYIN_NAME_EN: Record<string, string> = {
  海中金: "Gold in the Sea",
  炉中火: "Fire in the Furnace",
  大林木: "Wood of the Great Forest",
  路旁土: "Earth by the Roadside",
  剑锋金: "Sword-Edge Metal",
  山头火: "Fire on the Mountaintop",
  涧下水: "Stream Below the Gorge",
  城头土: "Earth of the City Wall",
  白蜡金: "White Wax Metal",
  杨柳木: "Willow Wood",
  井泉水: "Well-Spring Water",
  屋上土: "Earth on the Roof",
  霹雳火: "Thunderbolt Fire",
  松柏木: "Pine and Cypress Wood",
  长流水: "Long-Flowing Water",
  沙中金: "Gold in the Sand",
  山下火: "Fire at the Foot of the Mountain",
  平地木: "Wood of the Plains",
  壁上土: "Earth on the Wall",
  金箔金: "Gold Leaf",
  覆灯火: "Lamp-Cover Fire",
  天河水: "Water of the Milky Way",
  大驿土: "Earth of the Great Post Station",
  钗钏金: "Hairpin-and-Bracelet Gold",
  桑柘木: "Mulberry Wood",
  大溪水: "Great Stream Water",
  沙中土: "Earth in the Sand",
  天上火: "Fire in the Heavens",
  石榴木: "Pomegranate Wood",
  大海水: "Water of the Great Sea",
};

function ganzhiPinyin(ganzhi: string): string {
  const [stem, branch] = Array.from(ganzhi);
  return `${STEM_PINYIN[stem] ?? stem ?? ""}${(BRANCH_PINYIN[branch] ?? branch ?? "").toLowerCase()}`;
}

export function formatTodayIdentityEn(today: TodayNayin): string {
  const { lunar } = today;
  const zodiac = ZODIAC_EN[lunar.zodiac] ?? lunar.zodiac;
  const lunarText = `Lunar ${ganzhiPinyin(lunar.yearGanzhi)} Year (${zodiac}), ${
    lunar.isLeap ? "Leap " : ""
  }Month ${lunar.lunarMonth}, Day ${lunar.lunarDay}`;
  return [
    today.cstDateStr,
    lunarText,
    `${ganzhiPinyin(today.ganzhi)} Day`,
    NAYIN_NAME_EN[today.nayinName] ?? today.nayinName,
  ].join(" · ");
}
