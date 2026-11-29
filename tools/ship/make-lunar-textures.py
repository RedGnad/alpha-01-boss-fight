"""Draws the lunar base's own tiling textures and their normal maps (founder, 26 Nov: the look built from the Creator
Hub's Sci-fi pack is "très générique"; the place is a lunar base), for tools/ship/round/build-polar-shell.py with
SHELL_STYLE=lunar. Each covers 4 x 4 m, 1024 px:
  - lunar_wall.jpg: printed regolith, a pale mineral laid in horizontal layers of about 6 cm, grainy, with basalt specks;
  - lunar_wall_dark.jpg: the same in sintered basalt, darker, thicker layers (the reactor's inside);
  - lunar_floor.jpg: a pale composite deck in 2 m slabs, thin dark joints, a little wear;
  - *_normal.png: tangent-space normals from each one's height map.
A first sample to judge the direction in the Explorer, not the final art. Run from the scene root:
  python3 tools/ship/make-lunar-textures.py [out dir, tools/ship/textures]
"""
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else 'tools/ship/textures'
SIZE = 1024
random.seed(11)


def wrapped_noise(sigma, blur):
    """Noise blurred across the tile's edges, so it tiles."""
    noise = Image.effect_noise((SIZE, SIZE), sigma).convert('L')
    big = Image.new('L', (SIZE * 3, SIZE * 3))
    for i in range(3):
        for j in range(3):
            big.paste(noise, (i * SIZE, j * SIZE))
    return big.filter(ImageFilter.GaussianBlur(blur)).crop((SIZE, SIZE, SIZE * 2, SIZE * 2))


def normal_from(height, strength):
    dx = height.filter(ImageFilter.Kernel((3, 3), [-1, 0, 1, -2, 0, 2, -1, 0, 1], scale=8 / strength, offset=128))
    dy = height.filter(ImageFilter.Kernel((3, 3), [-1, -2, -1, 0, 0, 0, 1, 2, 1], scale=8 / strength, offset=128))
    return Image.merge('RGB', (dx, ImageChops.invert(dy), Image.new('L', (SIZE, SIZE), 235)))


def tint(grey, color):
    """A grey image (128 neutral) as shades of `color`."""
    channels = [grey.point(lambda v, c=c: max(0, min(255, int(c * v / 128)))) for c in color]
    return Image.merge('RGB', channels)


def printed(name, color, layer, specks):
    height = Image.new('L', (SIZE, SIZE), 128)
    draw = ImageDraw.Draw(height)
    shade = Image.new('L', (SIZE, SIZE), 128)
    sdraw = ImageDraw.Draw(shade)
    y = 0
    while y < SIZE:
        tone = 128 + random.randint(-7, 7)
        sdraw.rectangle([0, y, SIZE, y + layer - 1], fill=tone)
        # A layer bulges at its middle and meets the next in a groove.
        for k in range(layer):
            bulge = 1 - abs((k + 0.5) / layer * 2 - 1) ** 2.5
            draw.line([0, y + k, SIZE, y + k], fill=int(70 + 150 * bulge))
        sdraw.line([0, y + layer - 1, SIZE, y + layer - 1], fill=tone - 34)
        y += layer
    shade = ImageChops.add(shade, wrapped_noise(60, 40), scale=1, offset=-128)
    shade = ImageChops.add(shade, wrapped_noise(26, 0.7), scale=1, offset=-128)
    sdraw = ImageDraw.Draw(shade)
    for _ in range(specks):
        x, y0, r = random.randrange(SIZE), random.randrange(SIZE), random.choice([1, 1, 1, 2])
        sdraw.ellipse([x - r, y0 - r, x + r, y0 + r], fill=random.randint(60, 95))
    tint(shade, color).save(f'{OUT}/{name}.jpg', quality=88)
    rough = ImageChops.add(height, wrapped_noise(30, 0.8), scale=1, offset=-128)
    normal_from(rough, 2.2).save(f'{OUT}/{name}_normal.png')


def deck(name, color, slab):
    shade = Image.new('L', (SIZE, SIZE), 128)
    height = Image.new('L', (SIZE, SIZE), 200)
    sdraw, hdraw = ImageDraw.Draw(shade), ImageDraw.Draw(height)
    for i in range(0, SIZE, slab):
        for j in range(0, SIZE, slab):
            sdraw.rectangle([i, j, i + slab, j + slab], fill=128 + random.randint(-6, 6))
    for k in range(0, SIZE + 1, slab):
        for d, (s, h) in ((sdraw, (48, None)), (hdraw, (None, 40))):
            fill = s if s is not None else h
            d.rectangle([k - 3, 0, k + 2, SIZE], fill=fill)
            d.rectangle([0, k - 3, SIZE, k + 2], fill=fill)
    shade = ImageChops.add(shade, wrapped_noise(40, 30), scale=1, offset=-128)
    shade = ImageChops.add(shade, wrapped_noise(14, 0.6), scale=1, offset=-128)
    tint(shade, color).save(f'{OUT}/{name}.jpg', quality=88)
    normal_from(height.filter(ImageFilter.GaussianBlur(1.2)), 2.0).save(f'{OUT}/{name}_normal.png')


printed('lunar_wall', (196, 188, 174), 16, 1400)
printed('lunar_wall_dark', (118, 113, 108), 24, 900)
deck('lunar_floor', (158, 160, 163), 512)
print('written', OUT)
