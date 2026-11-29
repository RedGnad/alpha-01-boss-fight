"""Gives the base's baked tiles the look of worked metal, without adding anything to look at (founder, 26 Nov: "c'est
possible d'améliorer les baked textures par exemple... du métal de la station ? Mais j'aimerais un visuel avant de
valider"). The tiles of bake-tiles.py and finish-tiles.py are flat: one plain grey a panel, black seams. Here, on each
tile, all of it wrapping from one edge to the other so the tile still repeats:
- every panel's edge is pressed: a thin line of light under each seam, a soft shadow over it and beside it;
- the metal is brushed: faint streaks along the wall, a little unevenness from one panel to the next and across them;
- it has been lived in: faint grime rising from the skirting and hanging under the seams, a few light scratches and
  dull scuffs at the height of hands and gear; on the deck, plates brushed one way then the other, scuffs, and dust along the seams.
What is dark on a tile (seams, screens, grilles, the skirting) is left as it is, and each tile is brought back to the
brightness it had, so the scene's light falls on the base as before (founder, 26 Nov: "on avait fait un bon travail de
lumière, c'était parfait avant").
Validated by the founder on 26 Nov ("je valide les 2", on the before and after seen in the game). Reads the plain
tiles finish-tiles.py writes, writes the ones the shell loads. Run from the scene root:
  python3 tools/base-kit/enrich-tiles.py tools/base-kit/textures/plain tools/base-kit/textures
"""
import math
import os
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
# tile: the wear it gets.
TILES = {'wall': 'wall', 'wall_dark': 'wall', 'wall_tech': 'wall', 'wall_tech_dark': 'wall', 'plate': 'plate', 'deck': 'deck'}


def around(image, pad):
    """The image with `pad` pixels of itself round it, as when it repeats."""
    w, h = image.size
    big = Image.new(image.mode, (w + 2 * pad, h + 2 * pad))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            big.paste(image, (pad + i * w, pad + j * h))
    return big


def blurred(image, radius):
    """A blur that wraps. `radius`: one number, or (across, down)."""
    pad = int(max(radius) if isinstance(radius, tuple) else radius) * 3 + 2
    big = around(image, pad).filter(ImageFilter.GaussianBlur(radius))
    return big.crop((pad, pad, pad + image.width, pad + image.height))


def noise(size, across, down, seed):
    """Wrapping noise stretched `across` and `down` pixels, spread over the whole range, 128 its middle."""
    random.seed(seed)
    raw = Image.frombytes('L', size, bytes(random.getrandbits(8) for _ in range(size[0] * size[1])))
    soft = blurred(raw, (across, down))
    low, high = soft.getextrema()
    span = max(1, high - low)
    return soft.point(lambda v: int(255 * (v - low) / span))


def scaled(image, amounts, mask):
    """`image` multiplied by 1 + amount * (map - 128) / 128 for each (map, amount), where `mask` is white."""
    out = image
    for layer, amount in amounts:
        gain = layer.point(lambda v, a=amount: int(max(0, min(255, 128 * (1 + a * (v - 128) / 128)))))
        doubled = ImageChops.multiply(out, Image.merge('RGB', (gain, gain, gain))).point(lambda v: min(255, v * 255 // 128))
        out = Image.composite(doubled, out, mask)
    return out


def panels(light, seed):
    """One shade per panel: the light areas between the seams, each given its own lot (128 its middle)."""
    random.seed(seed)
    small = light.resize((256, 256), Image.NEAREST).point(lambda v: 255 if v > 127 else 0)
    shades = Image.new('L', small.size, 128)
    seen = small.load()
    for y in range(0, 256, 2):
        for x in range(0, 256, 2):
            if seen[x, y] != 255:
                continue
            ImageDraw.floodfill(small, (x, y), 100)
            region = small.point(lambda v: 255 if v == 100 else 0)
            shades.paste(random.randint(40, 216), mask=region)
            small.paste(1, mask=region)
            seen = small.load()
    return shades.resize(light.size, Image.NEAREST).filter(ImageFilter.GaussianBlur(2))


for tile, kind in TILES.items():
    source = Image.open(f'{SRC}/{tile}.jpg').convert('RGB')
    w, h = source.size
    grey = source.convert('L')
    top = sorted(grey.resize((64, 64)).tobytes())[int(64 * 64 * 0.95)]
    # The panels: what is light on the tile. The seams: thin dark lines among them.
    light = grey.point(lambda v: 255 if v > top * 0.62 else 0)
    thin = ImageChops.multiply(ImageChops.invert(light), grey.filter(ImageFilter.MaxFilter(9)).point(lambda v: 255 if v > top * 0.62 else 0))
    light_soft = light.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1))
    seed = 11 if kind == 'wall' else 23 if kind == 'plate' else 37

    out = source
    # Brushed metal, and one panel not quite the next.
    streaks = noise((w, h), 34, 0.7, seed)
    if kind == 'deck':
        # The deck's sixteen plates are brushed one way, then the other, plate after plate.
        other_way = noise((w, h), 0.7, 34, seed + 6)
        checker = Image.new('L', (w, h), 0)
        cell = w // 4
        for i in range(4):
            for j in range(4):
                if (i + j) % 2:
                    checker.paste(255, (i * cell, j * cell, (i + 1) * cell, (j + 1) * cell))
        streaks = Image.composite(other_way, streaks, checker)
    broad = noise((w // 8, h // 8), 9, 9, seed + 1).resize((w, h), Image.BICUBIC)
    # Strengths: the first ones (about half of these) were seen in the game and "un peu manquables... presque
    # inutile en jeu" (founder, 26 Nov: "il faudrait les accentuer... sans abuser"). What reads from a few metres is
    # what is a hand wide or more: the shade of each panel, its edges, the grime; the streaks only show close up.
    out = scaled(out, [(streaks, 0.09), (broad, 0.022 if kind == 'deck' else 0.05), (panels(light, seed + 2), 0.06)], light_soft)

    # Pressed edges: light under a seam, shadow over it and round it.
    under = ImageChops.multiply(ImageChops.lighter(ImageChops.offset(thin, 0, 3), ImageChops.offset(thin, 0, 5)), light).filter(ImageFilter.GaussianBlur(1.0))
    over = ImageChops.multiply(ImageChops.lighter(ImageChops.offset(thin, 0, -4), ImageChops.offset(thin, 0, -7)), light).filter(ImageFilter.GaussianBlur(2.2))
    near = ImageChops.multiply(blurred(thin, 5), light)
    # Each panel a little hollow toward its edges: a wide soft shade from the seams in.
    wide = ImageChops.multiply(blurred(thin, 20), light)
    out = Image.composite(out.point(lambda v: int(v * 0.9)), out, wide.point(lambda v: min(255, v * 5 // 2)))
    out = Image.composite(out.point(lambda v: min(255, int(v * 1.13) + 5)), out, under.point(lambda v: min(255, v)))
    out = Image.composite(out.point(lambda v: int(v * 0.78)), out, over.point(lambda v: min(255, v)))
    out = Image.composite(out.point(lambda v: int(v * 0.84)), out, near.point(lambda v: min(255, v * 2)))

    random.seed(seed + 5)
    marks = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(marks)
    if kind == 'wall':
        # Grime: rising from the skirting, hanging under the seams, in runs.
        runs = noise((w, h), 2.5, 46, seed + 3)
        rise = Image.new('L', (1, h))
        rise.putdata([int(255 * max(0.0, min(1.0, (y / h - 0.66) / 0.24))) for y in range(h)])
        hang = ImageChops.multiply(blurred(ImageChops.offset(thin, 0, 26), (2, 22)), light)
        grime = ImageChops.multiply(ImageChops.lighter(rise.resize((w, h)), hang.point(lambda v: min(255, v * 3))), runs)
        out = Image.composite(out.point(lambda v: int(v * 0.8)), out, ImageChops.multiply(grime, light_soft))
        # Scratches and scuffs where hands and gear pass: between 0.9 and 2 m up.
        for _ in range(26):
            x, y = random.randrange(w), int(h * random.uniform(0.42, 0.74))
            length, angle = random.uniform(18, 110), math.radians(random.uniform(-14, 14))
            for dx in (-w, 0, w):
                draw.line([(x + dx, y), (x + dx + length * math.cos(angle), y + length * math.sin(angle))], fill=random.randint(150, 255), width=random.choice((1, 1, 2)))
        out = Image.composite(out.point(lambda v: min(255, int(v * 1.12) + 6)), out, ImageChops.multiply(marks.filter(ImageFilter.GaussianBlur(0.5)), light_soft))
        scuffs = Image.new('L', (w, h), 0)
        draw = ImageDraw.Draw(scuffs)
        for _ in range(11):
            x, y, rx, ry = random.randrange(w), int(h * random.uniform(0.5, 0.86)), random.uniform(16, 60), random.uniform(6, 18)
            for dx in (-w, 0, w):
                draw.ellipse([x + dx - rx, y - ry, x + dx + rx, y + ry], fill=random.randint(90, 170))
        out = Image.composite(out.point(lambda v: int(v * 0.83)), out, ImageChops.multiply(blurred(scuffs, 5), light_soft))
    elif kind == 'deck':
        # Boots: short scuffs every way, dust settled along the seams.
        dark = Image.new('L', (w, h), 0)
        other = ImageDraw.Draw(dark)
        for k in range(230):
            x, y = random.randrange(w), random.randrange(h)
            length, angle = random.uniform(8, 46), random.uniform(0, math.pi)
            for dx in (-w, 0, w):
                for dy in (-h, 0, h):
                    (draw if k % 3 else other).line([(x + dx, y + dy), (x + dx + length * math.cos(angle), y + dy + length * math.sin(angle))], fill=random.randint(70, 170), width=random.choice((1, 1, 2)))
        out = Image.composite(out.point(lambda v: min(255, int(v * 1.11) + 4)), out, ImageChops.multiply(marks.filter(ImageFilter.GaussianBlur(0.6)), light_soft))
        out = Image.composite(out.point(lambda v: int(v * 0.83)), out, ImageChops.multiply(dark.filter(ImageFilter.GaussianBlur(0.9)), light_soft))
        dust = ImageChops.multiply(ImageChops.multiply(blurred(thin, 11), noise((w, h), 14, 14, seed + 4)), light)
        out = Image.composite(out.point(lambda v: int(v * 0.74)), out, dust.point(lambda v: min(255, v * 3)))

    # The same brightness as before.
    was = sum(ImageStat.Stat(source).mean) / 3
    for _ in range(4):
        now = sum(ImageStat.Stat(out).mean) / 3
        out = out.point(lambda v, g=was / now: min(255, int(v * g + 0.5)))
    out.save(f'{OUT}/{tile}.jpg', quality=92)
    print(tile, 'mean', round(was), '->', round(sum(ImageStat.Stat(out).mean) / 3))
