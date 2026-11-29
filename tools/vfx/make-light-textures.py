"""Two soft textures for light effects, white on nothing, tinted by the scene (founder, 27 Nov 2026: the consoles'
zones "on devrait avoir un vfx en colonne pas trop bruitant, bien fait en vfx"; the purge "on voit juste un flash
bleu quand on est loin du centre, c'est dommage de ne pas avoir l'onde de choc visible"):
- assets/images/beam.png: a shaft of light, densest along its middle and at its foot, gone before its top and its
  sides, for a column that always faces the viewer;
- assets/images/shock-wall.png: a low wall of light, bright at the deck and thinning upward in uneven streaks, for
  the front of a blast that crosses a room;
- assets/images/engine-flame.png and dust.png: the dropship's landing (src/client/landing.ts; founder, 28 Nov: the
  arrival's cutscene is "un gros plan en contre-plongée du vaisseau de l'équipe qui arrive sur la lune"): a rocket's
  flame, its nozzle at the top, and a puff of regolith.
Run from the scene root (system Python, with Pillow): python3 tools/vfx/make-light-textures.py
"""
import math, random

from PIL import Image, ImageFilter

random.seed(7)


def beam(width=128, height=512):
    image = Image.new('RGBA', (width, height), (255, 255, 255, 0))
    pixels = image.load()
    for y in range(height):
        up = 1 - y / (height - 1)                      # 0 at the foot, 1 at the top
        rise = (1 - up) ** 1.7                          # thins out upward
        foot = math.exp(-((up) / 0.06) ** 2) * 0.35     # a little more light where it meets the deck
        for x in range(width):
            across = (x - (width - 1) / 2) / (width / 2)
            side = math.exp(-(across / 0.42) ** 2) * (1 - abs(across) ** 4)
            alpha = max(0.0, min(1.0, side * (rise * 0.85 + foot)))
            pixels[x, y] = (255, 255, 255, int(255 * alpha))
    return image


def wall(width=256, height=256):
    image = Image.new('RGBA', (width, height), (255, 255, 255, 0))
    pixels = image.load()
    streaks = [0.55 + 0.45 * random.random() for _ in range(width)]
    # Neighbouring streaks hold together.
    streaks = [sum(streaks[(i + k) % width] for k in range(-3, 4)) / 7 for i in range(width)]
    for y in range(height):
        up = 1 - y / (height - 1)
        for x in range(width):
            reach = streaks[x]
            alpha = max(0.0, 1 - up / reach) ** 2.2
            alpha = alpha * 0.9 + math.exp(-(up / 0.035) ** 2) * 0.4
            pixels[x, y] = (255, 255, 255, int(255 * max(0.0, min(1.0, alpha))))
    return image.filter(ImageFilter.GaussianBlur(1.2))


def flame(width=128, height=512):
    """A rocket's flame, its nozzle at the image's top: white-hot along its middle, blue at its edges, narrowing and
    fading toward its tip, brighter in a row of knots (the diamonds of a flame leaving a bell)."""
    image = Image.new('RGBA', (width, height), (120, 170, 255, 0))
    pixels = image.load()
    for y in range(height):
        down = y / (height - 1)
        half = 0.46 * (1 - down) ** 0.6 + 0.04
        level = (1 - down) ** 0.85
        knots = 0.82 + 0.18 * math.cos(down * 2 * math.pi * 5.5) * (1 - down)
        for x in range(width):
            across = abs(x - (width - 1) / 2) / (width / 2)
            edge = max(0.0, 1 - across / (2 * half))
            alpha = max(0.0, min(1.0, level * edge ** 0.9 * knots * 1.5))
            core = edge ** 2.2
            pixels[x, y] = (int(110 + 145 * core), int(170 + 85 * core), 255, int(255 * alpha))
    return image


def dust(size=256):
    """A puff of regolith: a soft round cloud, uneven, pale grey."""
    image = Image.new('RGBA', (size, size), (226, 222, 214, 0))
    noise = Image.new('L', (size, size), 0)
    for cells, weight in ((4, 0.5), (8, 0.3), (16, 0.2)):
        small = Image.new('L', (cells, cells))
        small.putdata([random.randrange(256) for _ in range(cells * cells)])
        layer = small.resize((size, size), Image.BICUBIC)
        noise = Image.blend(noise, layer, weight) if cells != 4 else layer.point(lambda v: int(v * 1.0))
    grain = noise.load()
    pixels = image.load()
    for y in range(size):
        for x in range(size):
            dx, dy = (x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1
            soft = max(0.0, 1 - math.hypot(dx, dy)) ** 1.5
            alpha = soft * (0.45 + 0.55 * grain[x, y] / 255)
            pixels[x, y] = (226, 222, 214, int(255 * max(0.0, min(1.0, alpha * 1.25))))
    return image.filter(ImageFilter.GaussianBlur(1.5))


beam().save('assets/images/beam.png')
wall().save('assets/images/shock-wall.png')
flame().save('assets/images/engine-flame.png')
dust().save('assets/images/dust.png')
print('written assets/images/beam.png, shock-wall.png, engine-flame.png, dust.png')
