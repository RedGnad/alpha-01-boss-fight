"""The marks the mimic leaves on the reactor's top as it breaks out (founder, 28 Nov 2026, of its entrance: "ce serait
pas mal de faire apparaître des traces noires sur le réacteur là où le mimic apparaît... car là il a juste l'air de
le traverser"), black on a transparent ground, laid flat on the reactor's top by src/client/breach.ts:
- assets/images/breach-cracks.png, 1024 x 1024: cracks running out from the middle, each wide at its root and thin
  at its tip, forking, with a smear of soot along them. The game grows the image from its middle, so the cracks
  seem to run outward;
- assets/images/breach-stain.png, 512 x 512: the breach itself, a black hole with a torn edge, a few drops thrown
  round it.
Run from the scene root (system Python, with Pillow): python3 tools/vfx/make-breach-textures.py
"""
import math, random

from PIL import Image, ImageChops, ImageDraw, ImageFilter

INK = (5, 5, 8)
random.seed(23)


def cracks(size=1024, scale=2):
    s = size * scale
    mask = Image.new('L', (s, s), 0)
    draw = ImageDraw.Draw(mask)
    centre = s / 2

    def run(x, y, angle, reach, width, depth):
        """One crack from (x, y): short steps that wander round its own heading, thinning to its tip; it may fork."""
        steps = int(reach / (7 * scale))
        heading = angle
        for i in range(steps):
            t = i / max(1, steps - 1)
            angle += random.uniform(-0.3, 0.3) + (heading - angle) * 0.18
            nx, ny = x + math.cos(angle) * 7 * scale, y + math.sin(angle) * 7 * scale
            w = max(1.0, width * (1 - t) ** 1.3)
            draw.line((x, y, nx, ny), fill=255, width=int(round(w)))
            if depth < 2 and random.random() < 0.035 + 0.02 * depth and 0.15 < t < 0.8:
                run(nx, ny, angle + random.choice((-1, 1)) * random.uniform(0.5, 1.1), reach * (1 - t) * 0.6, w * 0.6, depth + 1)
            x, y = nx, ny

    count = 11
    for k in range(count):
        angle = 2 * math.pi * (k + random.uniform(-0.3, 0.3)) / count
        run(centre, centre, angle, s * random.uniform(0.36, 0.49), 13 * scale, 0)
    mask = mask.resize((size, size), Image.LANCZOS)
    soot = mask.filter(ImageFilter.GaussianBlur(9)).point(lambda v: int(min(255, v * 1.1) * 0.42))
    alpha = ImageChops.lighter(mask, soot)
    image = Image.new('RGBA', (size, size), INK + (0,))
    image.putalpha(alpha)
    return image


def stain(size=512, scale=2):
    s = size * scale
    mask = Image.new('L', (s, s), 0)
    draw = ImageDraw.Draw(mask)
    centre = s / 2
    points = []
    arms = [random.uniform(0, 2 * math.pi) for _ in range(15)]
    for k in range(720):
        a = 2 * math.pi * k / 720
        r = 0.27 + 0.03 * math.sin(a * 5 + 1) + 0.02 * math.sin(a * 13 + 2) + 0.012 * math.sin(a * 31 + 0.5)
        for arm in arms:
            d = abs((a - arm + math.pi) % (2 * math.pi) - math.pi)
            r += 0.085 * math.exp(-(d / 0.06) ** 2) * (0.5 + 0.5 * math.sin(arm * 7))
        points.append((centre + math.cos(a) * r * s, centre + math.sin(a) * r * s))
    draw.polygon(points, fill=255)
    for _ in range(12):
        a, r = random.uniform(0, 2 * math.pi), random.uniform(0.38, 0.46) * s
        d = random.uniform(2, 7) * scale
        draw.ellipse((centre + math.cos(a) * r - d, centre + math.sin(a) * r - d, centre + math.cos(a) * r + d, centre + math.sin(a) * r + d), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
    image = Image.new('RGBA', (size, size), INK + (0,))
    image.putalpha(mask.point(lambda v: int(v * 0.97)))
    return image


cracks().save('assets/images/breach-cracks.png', optimize=True)
stain().save('assets/images/breach-stain.png', optimize=True)
print('written assets/images/breach-cracks.png, breach-stain.png')
