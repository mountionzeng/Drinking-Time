"""生成拾光风格弹出面板用的水彩纸纹理：client/public/shiguang/paper-grain.webp
用法：python3 scripts/make-paper-texture.py    依赖：numpy、scipy、Pillow

做法：真实的水彩纸（冷压纸）有三层东西叠在一起——
  1. 纸浆的细颗粒：很细、很匀的随机点，决定「细腻」
  2. 压纸时留下的凹凸：中等尺度的起伏，只是很浅的明暗，像压纹
  3. 纸纤维：极少量又细又短的斜线，像纸里夹着的纤维
整张图是米白底，颗粒只在明暗上做 ±2~3% 的变化，所以不会显脏，只显「质感」。
图可以无缝平铺（用环绕滤波生成），面板大小不同也不会出接缝。
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

SIZE = 512
OUT = Path(__file__).resolve().parent.parent / "client/public/shiguang/paper-grain.webp"
rng = np.random.default_rng(20261218)


def tile_blur(a, sigma):
    return gaussian_filter(a, sigma, mode="wrap")


def norm(a):
    a = a - a.mean()
    return a / (a.std() + 1e-9)


# 1. 纸浆细颗粒：1 像素级的白噪声，轻微模糊一点点，避免像电视雪花
pulp = norm(tile_blur(rng.standard_normal((SIZE, SIZE)), 0.45))

# 2. 压纹：大小在 3~7 像素的凹凸，再用一个方向的光照出明暗（像斜着看纸）
bump = norm(tile_blur(rng.standard_normal((SIZE, SIZE)), 0.9))
gy, gx = np.gradient(bump)
emboss = norm(gx * 0.8 + gy * 0.6)

# 3. 纤维：随机撒一些很短的细线
fiber = np.zeros((SIZE, SIZE))
for _ in range(70):
    x, y = rng.uniform(0, SIZE, 2)
    ang = rng.uniform(0, np.pi)
    length = rng.uniform(5, 16)
    for t in np.linspace(0, length, int(length * 2)):
        px = int(x + np.cos(ang) * t) % SIZE
        py = int(y + np.sin(ang) * t) % SIZE
        fiber[py, px] += rng.uniform(0.4, 1.0)
fiber = tile_blur(fiber, 0.5)
fiber = fiber / (fiber.max() + 1e-9)

# 合成明暗：颗粒 + 压纹为主，纤维只点缀。数值是亮度偏移（0~1 范围内的小量）
shade = pulp * 0.0075 + emboss * 0.0032 - fiber * 0.009

# 米白纸底（和页面纸张同一个色相）
base = np.array([0.975, 0.968, 0.940])
img = np.clip(base[None, None, :] + shade[:, :, None], 0, 1)
Image.fromarray((img * 255).round().astype(np.uint8)).save(OUT, quality=98, method=6)
print("写出", OUT, f"{OUT.stat().st_size // 1024} KB")
