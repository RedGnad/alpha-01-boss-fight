"""Tries for the Parasite's matter (founder, 30 Nov 2026: "si on ajoute une texture elle devra être mouvante"; no
lava, no cracks): a surface that flows. Two images that tile in both directions, scrolled over the spheres by the game:
- assets/images/parasite-flow-normal.png, 256 x 256: the relief of slow ripples, as a normal map, so the lights'
  reflections crawl over the black matter;
- assets/images/parasite-flow.png, 256 x 256: the same ripples as a sheen, almost black, a little violet and blue.
Run from the scene root (system Python, with Pillow): python3 tools/vfx/make-flow-textures.py
"""
import math, random

from PIL import Image

random.seed(7)
N = 256
# Waves with whole numbers of periods across the image, so it tiles.
WAVES = [(random.choice([-3, -2, -1, 1, 2, 3]), random.choice([-3, -2, -1, 1, 2, 3]), random.random() * math.tau, 1.0) for _ in range(5)]
WAVES += [(random.choice([-7, -6, -5, 5, 6, 7]), random.choice([-6, -5, -4, 4, 5, 6]), random.random() * math.tau, 0.35) for _ in range(4)]


def height(u, v):
    return sum(a * math.sin(math.tau * (kx * u + ky * v) + p) for kx, ky, p, a in WAVES)


def slope(u, v):
    du = sum(a * math.tau * kx * math.cos(math.tau * (kx * u + ky * v) + p) for kx, ky, p, a in WAVES)
    dv = sum(a * math.tau * ky * math.cos(math.tau * (kx * u + ky * v) + p) for kx, ky, p, a in WAVES)
    return du, dv


normal = Image.new('RGB', (N, N))
sheen = Image.new('RGB', (N, N))
np_, sp = normal.load(), sheen.load()
STRENGTH = 0.02
top = sum(a for *_, a in WAVES)
for y in range(N):
    for x in range(N):
        u, v = x / N, y / N
        du, dv = slope(u, v)
        nx, ny, nz = -du * STRENGTH, -dv * STRENGTH, 1.0
        length = math.sqrt(nx * nx + ny * ny + nz * nz)
        np_[x, y] = (int(127.5 + 127.5 * nx / length), int(127.5 + 127.5 * ny / length), int(127.5 + 127.5 * nz / length))
        h = 0.5 + 0.5 * height(u, v) / top
        ridge = max(0.0, 1 - abs(h - 0.5) * 6) ** 2
        sp[x, y] = (int(5 + 9 * ridge), int(5 + 3 * ridge), int(7 + 15 * ridge))
normal.save('assets/images/parasite-flow-normal.png', optimize=True)
sheen.save('assets/images/parasite-flow.png', optimize=True)
print('written')
