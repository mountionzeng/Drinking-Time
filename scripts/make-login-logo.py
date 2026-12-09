"""合成登录页字标：手写 Drinking Time（字体转成图）+ 枝条 + 水彩晕染，输出透明底 PNG/WebP。
用法：python3 scripts/make-login-logo.py   依赖：Pillow
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops
import random

ROOT = "client"
FONT = f"{ROOT}/src/assets/fonts/honglei-zhuoshu-brand.ttf"
BRANCH = f"{ROOT}/public/shiguang/memory-branch.png"
OUT = f"{ROOT}/public/shiguang/login-logo"

W, H = 1800, 760
INK = (39, 73, 47, 255)  # 深鼠尾草绿，和原字标同色


def wash(canvas, box, color, blur=46, alpha=120, seed=1):
    """一团水彩：用蒙版模糊后再整块上色，避免透明黑像素把边缘染黑。"""
    rnd = random.Random(seed)
    mask = Image.new("L", canvas.size, 0)
    d = ImageDraw.Draw(mask)
    x0, y0, x1, y1 = box
    for _ in range(5):
        j = lambda v: v + rnd.randint(-28, 28)
        d.ellipse((j(x0), j(y0), j(x1), j(y1)), fill=int(alpha / 3))
    mask = mask.filter(ImageFilter.GaussianBlur(blur))
    solid = Image.new("RGBA", canvas.size, color + (255,))
    solid.putalpha(mask)
    canvas.alpha_composite(solid)


def draw_text(canvas, text, size, x, baseline, spacing=10):
    font = ImageFont.truetype(FONT, size)
    d = ImageDraw.Draw(canvas)
    cx = x
    for ch in text:
        if ch == " ":
            cx += size * 0.34
            continue
        d.text((cx, baseline), ch, font=font, fill=INK, anchor="ls")
        cx += font.getlength(ch) + spacing
    return cx


def main():
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    SIZE = 250
    font = ImageFont.truetype(FONT, SIZE)
    gap = 8
    def width(t):
        return sum(font.getlength(c) + gap for c in t)
    x0 = 90
    left_end = x0 + width("Drinking") + 64
    right_end = left_end + width("Time")

    # 底色：三团淡水彩，颜色丰富但不抢字
    wash(img, (x0 - 30, 170, x0 + 760, 480), (188, 213, 189), alpha=190, seed=2)    # 鼠尾草绿
    wash(img, (x0 + 620, 130, right_end - 80, 470), (169, 196, 216), alpha=150, seed=3)  # 淡蓝
    wash(img, (right_end - 420, 340, right_end + 60, 500), (242, 185, 154), alpha=140, seed=4)  # 桃橙

    # 按用户要求：字下方不再放枝条，下面的内容随图片变矮自然上提

    # 字：两个单词，基线对齐
    draw_text(img, "Drinking", SIZE, x0, 400, spacing=gap)
    draw_text(img, "Time", SIZE, left_end, 396, spacing=gap)

    # 裁掉多余的透明边，留一点呼吸
    # 按可见内容裁：极淡的水彩晕染边缘（alpha<=50）不算，否则图上下会留一圈透明空白
    bbox = img.split()[-1].point(lambda v: 255 if v > 50 else 0).getbbox()
    pad = 12
    box = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(W, bbox[2] + pad), min(H, bbox[3] + pad))
    img = img.crop(box)
    img.save(OUT + ".png", optimize=True)
    img.save(OUT + ".webp", quality=92, method=6)
    print(img.size)


main()
