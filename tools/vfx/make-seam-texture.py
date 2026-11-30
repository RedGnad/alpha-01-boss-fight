"""A try for the Parasite's body (founder, 30 Nov 2026: "et le visuel du boss ?... des essais à voir"): thin seams of
its core's energy running over its black spheres, as an emissive texture: white lines on black (the game tints them),
the edges of a cell pattern that wraps left to right so a sphere shows no cut.
Writes assets/images/parasite-seams.png, 512 x 512.
Run from the scene root (system Python, with Pillow): python3 tools/vfx/make-seam-texture.py
"""
import math, random

from PIL import Image, ImageFilter

random.seed(41)
N = 256
CELLS = 30
points = [(random.random(), random.random()) for _ in range(CELLS)]
image = Image.new('L', (N, N), 0)
pixels = image.load()
for y in range(N):
    v = y / N
    for x in range(N):
        u = x / N
        # The two nearest cell centres, each taken at its nearest copy across the wrap.
        near = []
        for px, py in points:
            dx = px - u
            dx -= round(dx)
            dy = py - v
            dy -= round(dy)
            near.append((dx * dx + dy * dy, dx, dy))
        near.sort()
        (d1, x1, y1), (d2, x2, y2) = near[0], near[1]
        # The true distance to the border between the two cells, so every seam has the same width.
        edge = (d2 - d1) / (2 * max(1e-6, math.hypot(x2 - x1, y2 - y1)))
        # A thin bright line where two cells meet, with a faint halo round it.
        line = max(0.0, 1 - edge / 0.007)
        halo = max(0.0, 1 - edge / 0.03) * 0.22
        pixels[x, y] = int(255 * min(1.0, line * line + halo))
image = image.resize((512, 512), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.6))
Image.merge('RGB', (image, image, image)).save('assets/images/parasite-seams.png', optimize=True)
print('assets/images/parasite-seams.png written')
