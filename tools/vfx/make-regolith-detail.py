"""The fine grain of the Moon's ground near the dropship's pad: assets/images/regolith-detail.png, 1024 x 1024, tiling,
see-through except where something lies: grains, pebbles and small craters, each with its lit side and its shadow.
The sky box's ground is one image for 400 m (src/client/sky-box.ts: a texel is 20 cm), soft once the arrival's
cutscene films it from close (founder, 28 Nov 2026: a dive on the landing ship, then the view from the ground); this
layer lies over it round the pad (src/client/landing.ts), a texel of it 2.5 cm, drawn by its own light: lit by the
scene it took the base's blue and stood out as dots (seen in the Explorer the same day).
The moon's light comes from the south-west (config.ts, SKY): lit sides toward the image's lower left (the ground's
image has north up), shadows toward its upper right.
Run from the scene root (system Python, with Pillow): python3 tools/vfx/make-regolith-detail.py
"""
import random

from PIL import Image, ImageDraw, ImageFilter

SIZE = 1024
random.seed(11)
dark = Image.new('L', (SIZE, SIZE), 0)
light = Image.new('L', (SIZE, SIZE), 0)
dd, dl = ImageDraw.Draw(dark), ImageDraw.Draw(light)


def wrapped(draw, x, y, r, fill, squash=1.0):
    """An ellipse, drawn again across the image's edges so the tile repeats."""
    for ox in (-SIZE, 0, SIZE):
        for oy in (-SIZE, 0, SIZE):
            draw.ellipse((x + ox - r, y + oy - r * squash, x + ox + r, y + oy + r * squash), fill=fill)


# Small craters: a shadow inside the rim toward the light, a bright inner slope away from it.
for _ in range(16):
    x, y, r = random.randrange(SIZE), random.randrange(SIZE), random.uniform(7, 26)
    wrapped(dd, x - r * 0.22, y + r * 0.22, r * 0.9, int(random.uniform(45, 85)))
    wrapped(dl, x + r * 0.3, y - r * 0.3, r * 0.75, int(random.uniform(40, 75)))
dark = dark.filter(ImageFilter.GaussianBlur(5))
light = light.filter(ImageFilter.GaussianBlur(6))
dd, dl = ImageDraw.Draw(dark), ImageDraw.Draw(light)
# Pebbles: a lit face, a shadow thrown behind.
for _ in range(150):
    x, y, r = random.randrange(SIZE), random.randrange(SIZE), random.uniform(1.2, 4)
    wrapped(dd, x + r * 0.9, y - r * 0.9, r * 1.1, int(random.uniform(90, 150)), 0.8)
    wrapped(dl, x, y, r, int(random.uniform(90, 150)), 0.8)
dark = dark.filter(ImageFilter.GaussianBlur(0.8))
light = light.filter(ImageFilter.GaussianBlur(0.7))
# Grains.
pd, pl = dark.load(), light.load()
for _ in range(16000):
    x, y = random.randrange(SIZE), random.randrange(SIZE)
    if random.random() < 0.62:
        pd[x, y] = max(pd[x, y], random.randrange(40, 120))
    else:
        pl[x, y] = max(pl[x, y], random.randrange(30, 95))

out = Image.new('RGBA', (SIZE, SIZE))
po = out.load()
for y in range(SIZE):
    for x in range(SIZE):
        d, l = pd[x, y], pl[x, y]
        if l > d:
            po[x, y] = (188, 187, 184, int(l * 0.8))
        else:
            po[x, y] = (46, 46, 48, int(d * 0.75))
out.save('assets/images/regolith-detail.png', optimize=True)
print('written assets/images/regolith-detail.png')
