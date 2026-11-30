"""The Bulwark's slash (src/client/melee-fx.ts; founder, 30 Nov 2026: "les attaques de mêlée manquent de vfx"): a crescent of
electric light, its leading edge bright and sharp, its tail torn into streaks, white on a transparent ground (the game
tints it). Its arc opens round the top of the picture, the head at the right end.
Run from the scene root (system Python, with Pillow): python3 tools/vfx/make-slash-texture.py
"""
import math, random
from PIL import Image, ImageFilter

S = 512
rng = random.Random(11)
# Streaks: how far each ring of the arc runs toward the tail, and a little noise along it.
rings = [rng.uniform(0.45, 1.0) for _ in range(40)]
image = Image.new('L', (S, S), 0)
px = image.load()
for y in range(S):
    for x in range(S):
        dx, dy = (x + 0.5) / S * 2 - 1, 1 - (y + 0.5) / S * 2
        r = math.hypot(dx, dy)
        if r < 0.5 or r > 0.99: continue
        a = math.degrees(math.atan2(dx, dy))  # 0 at the top, positive to the right
        if a < -82 or a > 72: continue
        t = (a + 82) / 154  # 0 at the tail, 1 at the head
        # The blade: narrow at the tail, wide at the head, its outer edge on one radius.
        swell = t / 0.74 if t < 0.74 else (1 - t) / 0.26
        inner = 0.965 - 0.36 * math.sin(math.pi / 2 * max(0.0, swell)) ** 1.3
        if r < inner: continue
        u = (r - inner) / max(0.001, 0.97 - inner)  # 0 inside, 1 at the edge
        ring = rings[min(39, int((r - 0.5) / 0.5 * 40))]
        reach = max(0.0, min(1.0, (t - (1 - ring)) / 0.35))
        tip = max(0.0, min(1.0, (1 - t) / 0.06))
        edge = max(0.0, min(1.0, (0.99 - r) / 0.02))
        v = (0.18 + 0.82 * u ** 2.2) * (0.25 + 0.75 * t) * reach * tip * edge
        px[x, y] = int(255 * min(1, v * 1.25))
image = image.filter(ImageFilter.GaussianBlur(1.2))
glow = image.filter(ImageFilter.GaussianBlur(9)).point(lambda v: int(v * 0.45))
alpha = Image.merge('L', [Image.eval(Image.composite(image, glow, image.point(lambda v: 255 if v > 40 else 0)), lambda v: v)])
out = Image.merge('RGBA', (Image.new('L', (S, S), 255),) * 3 + (alpha,))
out.save('assets/images/slash.png', optimize=True)
print('slash.png', out.size)
