"""The textures of the team's dropship (tools/ship/build-dropship.py), written to tools/ship/textures:
- dropship_decals.png, 1024 x 256, the markings painted on the hull, in the HUD's own font, on a transparent ground:
  the top 176 px, the team's name, ALPHA, dark on the white hull, over an orange bar (the orange of the station's wall
  line); the bottom 80 px, who sent it, EARTH HQ  //  ALPHA TEAM, small. The builder cuts the two cells by the
  numbers printed here;
- dropship_plate_dark.jpg: the station's own plating (tools/base-kit/textures/plate.jpg) darkened to a heat shield's
  grey, for the belly, so the ship is made of the same panels as the base;
- dropship_hazard.jpg, 256 x 256: yellow and black hazard stripes, a little worn, tiling;
- dropship_cabin.jpg, 64 x 128: the cockpit's light behind each pane of its glass.
Run from the scene root (system Python, with Pillow): python3 tools/ship/make-dropship-textures.py
"""
import random

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

FONT = 'assets/fonts/ChakraPetch-Bold.ttf'
OUT = 'tools/ship/textures/'
W, H = 1024, 256
INK = (26, 32, 46, 255)
ORANGE = (232, 122, 28, 255)

image = Image.new('RGBA', (W, H), (26, 32, 46, 0))
draw = ImageDraw.Draw(image)
# The name: letters spaced wide, the bar under them.
font = ImageFont.truetype(FONT, 132)
word, gap = 'ALPHA', 22
widths = [draw.textbbox((0, 0), c, font=font)[2] for c in word]
total = sum(widths) + gap * (len(word) - 1)
x = (W - total) / 2
for c, w in zip(word, widths):
    draw.text((x, -6), c, font=font, fill=INK)
    x += w + gap
draw.rectangle(((W - total) / 2, 148, (W + total) / 2, 166), fill=ORANGE)
# The sender, small.
small = ImageFont.truetype(FONT, 46)
line = 'EARTH HQ  //  ALPHA TEAM'
left, top, right, bottom = draw.textbbox((0, 0), line, font=small)
draw.text(((W - (right - left)) / 2 - left, 186 - top + 6), line, font=small, fill=INK)
image.save(OUT + 'dropship_decals.png')
print('decals: name v 0..176 of 256, x', round((W - total) / 2), round((W + total) / 2), '; sender v 176..256, x',
      round((W - (right - left)) / 2), round((W + (right - left)) / 2))

plate = Image.open('tools/base-kit/textures/plate.jpg').convert('RGB')
dark = ImageEnhance.Brightness(plate).enhance(0.3)
r, g, b = dark.split()
dark = Image.merge('RGB', (r.point(lambda v: int(v * 0.94)), g.point(lambda v: int(v * 0.97)), b.point(lambda v: min(255, int(v * 1.1)))))
dark.save(OUT + 'dropship_plate_dark.jpg', quality=88)

random.seed(5)
size = 256
hazard = Image.new('RGB', (size, size))
pixels = hazard.load()
for y in range(size):
    for x in range(size):
        stripe = ((x + y) // 64) % 2 == 0
        base = (242, 184, 10) if stripe else (9, 9, 10)
        wear = 0.86 + 0.14 * random.random()
        pixels[x, y] = tuple(int(c * wear) for c in base)
for _ in range(220):
    pixels[random.randrange(size), random.randrange(size)] = (118, 118, 122)
hazard.save(OUT + 'dropship_hazard.jpg', quality=88)
# The cockpit's light as seen through its glass: warm and bright low, where the instruments are, dark toward the top.
cabin = Image.new('RGB', (64, 128))
pixels = cabin.load()
for y in range(128):
    up = 1 - y / 127
    level = max(0.0, 1 - up * 1.25) ** 1.6
    band = 0.88 + 0.12 * (1 if (y // 9) % 2 == 0 else 0)
    for x in range(64):
        edge = 1 - 0.35 * abs(x - 31.5) / 31.5
        v = level * band * edge
        pixels[x, y] = (int(20 + 235 * v), int(10 + 150 * v), int(6 + 52 * v))
cabin.save(OUT + 'dropship_cabin.jpg', quality=90)
print('written', OUT + 'dropship_decals.png, dropship_plate_dark.jpg, dropship_hazard.jpg, dropship_cabin.jpg')
