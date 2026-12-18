"""把杯子页顶部沿弧线排的品牌标题（Drinking Time / 拾光）转成矢量轮廓，页面不再下载 11 MB 的字体。
用法：python3 scripts/make-brand-arc-title.py    依赖：fontTools
输出：client/src/features/nayin/views/brandArcTitle.generated.ts（内联进杯子 SVG，颜色继续用页面的 CSS 变量）

两个版本和 DailyDrinkHero 里原来的 <textPath> 排版一一对应：
  zh：「拾光」69px 在 25% 处居中，「Drinking Time」24px 在 78% 处居中
  en：「Drinking Time」48px 在 38% 处居中，「拾光」24px 在 90% 处居中
  welcome：欢迎页的默认标题「聊会儿」69px 在 25%，「Drinking Time」24px 在 78%
弧线：M 30,96 a 340,340 0 0 1 324,0（和 DailyDrinkHero 的 #brand-arc 相同）
改标题文字或字号后，重新运行本脚本即可。
"""
import math
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

FONT = "client/src/assets/fonts/honglei-zhuoshu.ttf"
OUT = Path("client/src/features/nayin/views/brandArcTitle.generated.ts")

R, HALF, START_Y, CX = 340.0, 162.0, 96.0, 192.0
CY = START_Y + math.sqrt(R * R - HALF * HALF)
A0 = math.atan2(START_Y - CY, 30 - CX)
ARC_LEN = R * 2 * math.asin(HALF / R)

font = TTFont(FONT)
cmap, glyphs, hmtx = font.getBestCmap(), font.getGlyphSet(), font["hmtx"]
UPEM = font["head"].unitsPerEm


def fmt(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


def run(text, size, offset):
    """沿弧线排一行字，返回合并后的 path 数据（字符已按弧线旋转定位）。"""
    scale = size / UPEM
    advances = [hmtx[cmap[ord(c)]][0] * scale for c in text]
    pos = offset * ARC_LEN - sum(advances) / 2  # textAnchor=middle
    parts = []
    for ch, adv in zip(text, advances):
        mid = pos + adv / 2  # SVG textPath 以字符中点落在弧线上
        ang = A0 + mid / R
        px, py = CX + R * math.cos(ang), CY + R * math.sin(ang)
        tx, ty = -math.sin(ang), math.cos(ang)
        ox, oy = px - adv / 2 * tx, py - adv / 2 * ty  # 字符基线起点
        rot = ang + math.pi / 2
        c, s = math.cos(rot), math.sin(rot)
        # 字体坐标 y 向上、SVG y 向下：先缩放并翻转，再旋转，再平移
        matrix = (c * scale, s * scale, s * scale, -c * scale, ox, oy)
        pen = SVGPathPen(glyphs, ntos=fmt)
        glyphs[cmap[ord(ch)]].draw(TransformPen(pen, matrix))
        if pen.getCommands():
            parts.append(pen.getCommands())
        pos += adv
    return "".join(parts)


def literal(s):
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


if __name__ == "__main__":
    variants = {
        "zh": (("拾光", 69, 0.25), ("Drinking Time", 24, 0.78)),
        "en": (("Drinking Time", 48, 0.38), ("拾光", 24, 0.90)),
        "welcome": (("聊会儿", 69, 0.25), ("Drinking Time", 24, 0.78)),
    }
    lines = [
        "// 由 scripts/make-brand-arc-title.py 生成，请勿手改；改标题后重新运行脚本。",
        "// 品牌标题沿弧线排好的矢量轮廓（viewBox 0 0 384 384），页面不再需要下载字体。",
        "export const BRAND_ARC_TITLE = {",
    ]
    for key, (primary, secondary) in variants.items():
        lines.append(f"  {key}: {{")
        lines.append(f"    primary: {literal(run(*primary))},")
        lines.append(f"    secondary: {literal(run(*secondary))},")
        lines.append("  },")
    lines.append("} as const;")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(OUT, OUT.stat().st_size, "bytes")
