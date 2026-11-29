"""Draws the ship shell's two tiling textures and their normal maps (founder, 23 Nov: "un vrai environnement
vaisseau"), used by tools/ship/build-shell.py. Each covers 4 x 4 m of wall or floor, 1024 px (256 px a metre):
  - shell_wall.jpg: cool grey-blue plates in two columns and three rows, dark seams, bevelled edges, bolts, a vent band;
  - shell_floor.jpg: darker plates of 1 m with a tread of small raised studs, seams and corner bolts;
  - *_normal.png: tangent-space normals from each texture's height map.
Run with Python 3 and Pillow, from the scene root:
  python3 tools/ship/make-shell-textures.py [out dir, tools/ship/textures]
"""
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else 'tools/ship/textures'
SIZE = 1024
random.seed(7)


def grain(image, amount):
    """Fine noise over the colour, so large plates do not read as flat paint."""
    noise = Image.effect_noise((SIZE, SIZE), amount).convert('L')
    noise = noise.filter(ImageFilter.GaussianBlur(0.6))
    return ImageChops.overlay(image, Image.merge('RGB', (noise, noise, noise)))


def normal_from(height, strength):
    """A normal map from a height map: x and y slopes by 3 x 3 kernels around 128, z kept high."""
    dx = height.filter(ImageFilter.Kernel((3, 3), [-1, 0, 1, -2, 0, 2, -1, 0, 1], scale=8 / strength, offset=128))
    dy = height.filter(ImageFilter.Kernel((3, 3), [-1, -2, -1, 0, 0, 0, 1, 2, 1], scale=8 / strength, offset=128))
    blue = Image.new('L', (SIZE, SIZE), 235)
    return Image.merge('RGB', (dx, dy, blue))


def plates(color, height, columns, rows, seam, bevel, tone):
    """Plates of a grid: a seam between them, a lighter top-left and darker bottom-right edge, a little tone change."""
    draw = ImageDraw.Draw(color)
    hdraw = ImageDraw.Draw(height)
    w = SIZE / columns
    h = SIZE / rows
    for i in range(columns):
        for j in range(rows):
            x0, y0 = int(i * w), int(j * h)
            x1, y1 = int((i + 1) * w) - 1, int((j + 1) * h) - 1
            shade = random.randint(-tone, tone)
            base = tuple(max(0, min(255, c + shade)) for c in draw_color)
            draw.rectangle([x0, y0, x1, y1], fill=base)
            hdraw.rectangle([x0, y0, x1, y1], fill=170)
            for k in range(bevel):
                light = tuple(min(255, c + 22 - k * 3) for c in base)
                dark = tuple(max(0, c - 26 + k * 3) for c in base)
                draw.line([(x0 + k, y0 + k), (x1 - k, y0 + k)], fill=light)
                draw.line([(x0 + k, y0 + k), (x0 + k, y1 - k)], fill=light)
                draw.line([(x0 + k, y1 - k), (x1 - k, y1 - k)], fill=dark)
                draw.line([(x1 - k, y0 + k), (x1 - k, y1 - k)], fill=dark)
                hdraw.rectangle([x0 + k, y0 + k, x1 - k, y1 - k], outline=120 + k * 50 // bevel)
            draw.rectangle([x0, y0, x1, y0 + seam], fill=(18, 20, 24))
            draw.rectangle([x0, y0, x0 + seam, y1], fill=(18, 20, 24))
            hdraw.rectangle([x0, y0, x1, y0 + seam], fill=40)
            hdraw.rectangle([x0, y0, x0 + seam, y1], fill=40)
            for bx, by in ((x0 + 22, y0 + 22), (x1 - 22, y0 + 22), (x0 + 22, y1 - 22), (x1 - 22, y1 - 22)):
                draw.ellipse([bx - 7, by - 7, bx + 7, by + 7], fill=tuple(c + 30 for c in base))
                draw.ellipse([bx - 3, by - 3, bx + 3, by + 3], fill=tuple(max(0, c - 40) for c in base))
                hdraw.ellipse([bx - 7, by - 7, bx + 7, by + 7], fill=215)


# Walls: two columns of 2 m, three rows (the middle row lower and darker, a vent band).
draw_color = (82, 90, 104)
wall = Image.new('RGB', (SIZE, SIZE))
wall_height = Image.new('L', (SIZE, SIZE), 128)
plates(wall, wall_height, 2, 3, 5, 9, 6)
draw = ImageDraw.Draw(wall)
hdraw = ImageDraw.Draw(wall_height)
band_top, band_bottom = int(SIZE * 0.47), int(SIZE * 0.53)
draw.rectangle([0, band_top, SIZE, band_bottom], fill=(38, 42, 50))
hdraw.rectangle([0, band_top, SIZE, band_bottom], fill=70)
for x in range(16, SIZE, 24):
    draw.rectangle([x, band_top + 8, x + 10, band_bottom - 8], fill=(14, 16, 20))
    hdraw.rectangle([x, band_top + 8, x + 10, band_bottom - 8], fill=20)
wall = grain(wall, 10)
wall.save(f'{OUT}/shell_wall.jpg', quality=88)
normal_from(wall_height.filter(ImageFilter.GaussianBlur(1.2)), 3.0).save(f'{OUT}/shell_wall_normal.png')

# Floor: plates of 1 m, darker, with a tread of raised studs.
draw_color = (58, 62, 70)
floor = Image.new('RGB', (SIZE, SIZE))
floor_height = Image.new('L', (SIZE, SIZE), 128)
plates(floor, floor_height, 4, 4, 4, 6, 5)
draw = ImageDraw.Draw(floor)
hdraw = ImageDraw.Draw(floor_height)
for y in range(40, SIZE, 32):
    for x in range(40 + (y // 32 % 2) * 16, SIZE, 32):
        if (x % 256) < 34 or (x % 256) > 222 or (y % 256) < 34 or (y % 256) > 222:
            continue
        draw.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(76, 81, 90))
        hdraw.ellipse([x - 4, y - 4, x + 4, y + 4], fill=200)
floor = grain(floor, 8)
floor.save(f'{OUT}/shell_floor.jpg', quality=88)
normal_from(floor_height.filter(ImageFilter.GaussianBlur(1.0)), 3.0).save(f'{OUT}/shell_floor_normal.png')
print('textures written to', OUT)
