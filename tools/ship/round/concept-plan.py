"""Draws the round ship's plan, north up, 16 px a metre (concept.py), for the founder to review:
  python3 tools/ship/round/concept-plan.py <out.png>
Labels are in French: the drawing is for the founder.
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(__file__))
from concept import *  # noqa: E402,F403

OUT = sys.argv[1]
PX = 16
SIZE = 64 * PX
img = Image.new('RGB', (SIZE, SIZE + 90), (14, 16, 22))
d = ImageDraw.Draw(img)
try:
    font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 17)
    small = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 13)
    big = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 22)
except OSError:
    font = small = big = ImageFont.load_default()


def p(x, z):
    return (x * PX, (64 - z) * PX)


def circle(r, **kw):
    cx, cy = p(*C)
    d.ellipse([cx - r * PX, cy - r * PX, cx + r * PX, cy + r * PX], **kw)


def sector(r_out, a0, a1, fill):
    """A pie slice from a0 to a1 (counter-clockwise, world); PIL draws clockwise from east with y down."""
    cx, cy = p(*C)
    d.pieslice([cx - r_out * PX, cy - r_out * PX, cx + r_out * PX, cy + r_out * PX], -a1, -a0, fill=fill)


def arc_line(r, a0, a1, fill, width):
    cx, cy = p(*C)
    d.arc([cx - r * PX, cy - r * PX, cx + r * PX, cy + r * PX], -a1, -a0, fill=fill, width=width)


def label(text, angle, radius, f=font, color=(225, 232, 240)):
    x, y = p(*at(angle, radius))
    box = d.textbbox((0, 0), text, font=f)
    d.text((x - (box[2] - box[0]) / 2, y - (box[3] - box[1]) / 2), text, font=f, fill=color)


WALL = (205, 214, 226)
DOOR = (60, 225, 255)
# The belt: closed machinery first, then the pods over it.
sector(HULL_R, 0, 360, (24, 27, 34))
colors = {'lobby': (46, 58, 82), 'mission': (34, 70, 74), 'lane': (64, 52, 84)}
for name, a0, a1, kind in PODS:
    sector(HULL_R, a0, a1, colors[kind])
# The ring corridor and the reactor hall.
circle(RING_OUT, fill=(70, 76, 88))
circle(REACTOR_R, fill=(52, 58, 72))
circle(CORE_R, fill=(40, 120, 140), outline=DOOR, width=2)
for k in range(4):
    x, y = p(*at(45 + 90 * k, PILLAR_R))
    d.rectangle([x - 8, y - 8, x + 8, y + 8], fill=(150, 158, 170))

# Walls: the hull, the ring's outer wall, the reactor's wall, with their doors cut out; the pods' radial walls.
def wall_circle(r, doors, width):
    cuts = sorted((a - w / 2 / r * 180 / math.pi, a + w / 2 / r * 180 / math.pi) for a, w, *_ in doors)
    start = 0.0
    for c0, c1 in cuts:
        arc_line(r, start, c0, WALL, width)
        arc_line(r, c0, c1, DOOR, 3)
        start = c1
    arc_line(r, start, 360, WALL, width)


arc_line(HULL_R, 0, 360, WALL, 6)
wall_circle(RING_OUT, RING_DOORS, 5)
wall_circle(REACTOR_R, REACTOR_DOORS, 5)
for name, a0, a1, kind in PODS:
    for a in (a0, a1):
        x0, y0 = p(*at(a, RING_OUT))
        x1, y1 = p(*at(a, HULL_R))
        d.line([x0, y0, x1, y1], fill=WALL, width=5)
for a, r in LANE_DOORS:
    w = 4.4 / 2
    x0, y0 = p(*at(a, r - w))
    x1, y1 = p(*at(a, r + w))
    d.line([x0, y0, x1, y1], fill=DOOR, width=7)

# Round portholes along the hull where a room runs along it.
for name, a0, a1, kind in PODS:
    span = (a1 - a0) * math.pi / 180 * HULL_R
    count = max(1, int(span // PORTHOLE_EVERY))
    for k in range(count):
        a = a0 + (a1 - a0) * (k + 0.5) / count
        x, y = p(*at(a, HULL_R - 0.2))
        r = PORTHOLE_D / 2 * PX
        d.ellipse([x - r, y - r, x + r, y + r], fill=(150, 220, 255), outline=(20, 30, 40), width=2)

# Consoles, turrets, the spawn and the capsules.
for name, a, r in CONSOLES:
    x, y = p(*at(a, r))
    d.rectangle([x - 11, y - 11, x + 11, y + 11], fill=(255, 205, 60), outline=(30, 30, 30), width=2)
for a, r in TURRETS:
    x, y = p(*at(a, r))
    d.polygon([(x, y - 12), (x - 11, y + 9), (x + 11, y + 9)], fill=(240, 80, 90))
x, y = p(*at(*SPAWN))
d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(255, 255, 255))
for a, r in CAPSULES:
    x, y = p(*at(a, r))
    d.ellipse([x - 13, y - 13, x + 13, y + 13], outline=(255, 255, 255), width=3)
for name, a, r, half, shape in BLOCKS:
    x, y = p(*at(a, r))
    h = half * PX
    if shape == 'round':
        d.ellipse([x - h, y - h, x + h, y + h], fill=(120, 128, 140), outline=WALL, width=2)
    else:
        d.rectangle([x - h, y - h, x + h, y + h], fill=(120, 128, 140), outline=WALL, width=2)

# Labels.
label('RÉACTEUR', 90, 7.5, big)
label('dôme de verre', 270, 8.5, small)
label('ANNEAU : couloir courbe, voûté', 112, RING_MID, small)
label('patrouille 113 m', 300, RING_MID, small)
label('LOBBY + sas', 270, 29.6, small)
label('MODULE MOTEURS', 210, 26.0)
label('(cul-de-sac)', 210, 24.4, small)
label('MODULE CARGO', 330, 26.0)
label('(cul-de-sac)', 330, 24.4, small)
label('QUARTIERS', 135, 25.5, small)
label('PASSERELLE', 90, 25.0)
label('OBSERVATION', 45, 25.5, small)
label('machinerie', 22, 27, small, (110, 116, 128))
label('machinerie', 157, 27, small, (110, 116, 128))

# Legend and scale.
y0 = SIZE + 12
d.rectangle([20, y0, 20 + 10 * PX, y0 + 6], fill=WALL)
d.text((20, y0 + 12), '10 m', font=small, fill=WALL)
items = [((255, 205, 60), 'console'), ((240, 80, 90), 'tourelle'), ((150, 220, 255), 'hublot rond'), (DOOR, 'porte'), ((255, 255, 255), 'spawn et capsules')]
x = 220
for color, text in items:
    d.rectangle([x, y0, x + 16, y0 + 16], fill=color)
    d.text((x + 22, y0), text, font=font, fill=(220, 226, 234))
    x += 22 + d.textbbox((0, 0), text, font=font)[2] + 26
d.text((20, y0 + 40), 'Vaisseau rond, 64 m (4 x 4 parcelles) : concept à valider. Nord en haut.', font=font, fill=(220, 226, 234))
img.save(OUT)
print('PLAN', OUT)
