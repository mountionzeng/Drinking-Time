"""生成登录页拾光风格 hero 里、Drinking Time 字标下方那行「拾光」的透明 SVG。
用登录页同款品牌字体（Honglei Zhuoshu）把两个汉字转成矢量路径，页面不用再下载字体。
用法：python3 scripts/make-login-hero-shiguang.py    依赖：fontTools
输出：client/public/shiguang/login-hero-shiguang.svg
改文字或字号后重新运行即可。
"""
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONT = TTFont(str(ROOT / "client/src/assets/fonts/honglei-zhuoshu.ttf"))
UPEM = FONT["head"].unitsPerEm
CMAP = FONT.getBestCmap()
HHEA = FONT["hhea"]
HMTX = FONT["hmtx"]

TEXT = "拾光"
# 视觉字号（px）。登录页字标宽约 30rem，「拾光」放它下面、明显小一号。
FONT_SIZE = 64
# 两个字之间留一点空隙，避免笔画挤在一起。
LETTER_SPACING = 10
# 跟字标一致的深绿（index.css 里的 --shiguang-sage-deep）。svg 是 <img>，颜色要写在文件里。
FILL = "#2d4e37"


def glyph_path(ch: str):
    glyph_set = FONT.getGlyphSet()
    glyph_name = CMAP[ord(ch)]
    # 屏幕坐标（y 向下）的路径
    pen = SVGPathPen(glyph_set)
    tp = TransformPen(pen, (1, 0, 0, -1, 0, 0))  # 字体 y 轴向上，翻成屏幕坐标
    glyph_set[glyph_name].draw(tp)
    # 真实笔画包围盒（屏幕坐标），手写体有超出基线的下伸，按它定画布，不会被切
    bp = BoundsPen(glyph_set)
    btp = TransformPen(bp, (1, 0, 0, -1, 0, 0))
    glyph_set[glyph_name].draw(btp)
    advance = HMTX[glyph_name][0]
    return pen.getCommands(), advance, bp.bounds


def main():
    scale = FONT_SIZE / UPEM
    glyphs = []
    x = 0.0
    min_y = float("inf")
    max_y = float("-inf")
    for i, ch in enumerate(TEXT):
        d, advance, bounds = glyph_path(ch)
        glyphs.append((d, x))
        if bounds:
            _, b_min_y, _, b_max_y = bounds
            min_y = min(min_y, b_min_y)
            max_y = max(max_y, b_max_y)
        x += advance + (LETTER_SPACING / scale if i < len(TEXT) - 1 else 0)
    width = x * scale
    # 高度用真实笔画的上下范围，多留一点边，避免描边被切
    pad = FONT_SIZE * 0.06
    top = min_y * scale - pad
    height = (max_y - min_y) * scale + pad * 2

    body = "".join(
        f'<path d="{d}" fill="{FILL}" transform="translate({ox * scale:.3f} {-top:.3f}) scale({scale:.5f})"/>'
        for d, ox in glyphs
    )
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.2f} {height:.2f}" '
        f'width="{width:.0f}" height="{height:.0f}">{body}</svg>\n'
    )
    out = ROOT / "client/public/shiguang/login-hero-shiguang.svg"
    out.write_text(svg, encoding="utf-8")
    print(f"写出 {out}  宽 {width:.0f}px 高 {height:.0f}px  字号 {FONT_SIZE}px")


if __name__ == "__main__":
    main()
