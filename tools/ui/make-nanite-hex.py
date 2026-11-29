"""Writes the nanite dome's pattern (founder, 24 Nov 2026: "pour la grenade, ce serait intéressant de mettre un dôme avec
ses effets"; "Nanite grenade"): bright hexagon outlines on a faint fill, 256 x 256 px, tiling, with alpha. The dome
(src/client/medic-fx.ts) wraps it around a sphere. Run from the scene root: python3 tools/ui/make-nanite-hex.py
"""
import math
from PIL import Image, ImageDraw

SIZE = 256
R = 32  # a hexagon's radius, so 4 across the tile horizontally (pointy-top layout tiles at width sqrt(3)*R)
image = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)
w = math.sqrt(3) * R
rows = int(SIZE / (1.5 * R)) + 3
cols = int(SIZE / w) + 3
for row in range(-1, rows):
    for col in range(-1, cols):
        cx = col * w + (w / 2 if row % 2 else 0)
        cy = row * 1.5 * R
        points = [(cx + R * math.cos(math.radians(60 * k - 30)), cy + R * math.sin(math.radians(60 * k - 30))) for k in range(6)]
        draw.polygon(points, fill=(255, 255, 255, 28))
        draw.line(points + [points[0]], fill=(255, 255, 255, 230), width=3)
image.save('assets/images/nanite-hex.png')
print('written assets/images/nanite-hex.png')
