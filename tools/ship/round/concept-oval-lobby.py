"""Draws the concept of the oval lobby (founder, 24 Nov 2026: "je préfère vers l'extérieur et j'aimerais que le lobby
soit plus rond, ovale, là il est rectangulaire"): the ship as it is, the old lobby's sector greyed (it would close), and
the proposed oval lobby that leaves the hull southward into three more parcels, with the airlock, the spawn and the
class capsules. Top view, north up, 8 px a metre, from z = -16 (the new parcels) to 80. Run:
  python3 tools/ship/round/concept-oval-lobby.py <plan.json> <out.png>
"""
import json
import math
import sys

from PIL import Image, ImageDraw

PLAN = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
P = PLAN['POLAR']
CX, CZ = P['centre']['x'], P['centre']['z']
PX = 8
Z_MIN, Z_MAX, X_MAX = -16, 80, 80
W, H = X_MAX * PX, (Z_MAX - Z_MIN) * PX

# The proposal: an oval, centre (40, -2), 32 m across (x) and 26 m deep (z), cut by the airlock's wall (r = 29.5).
OVAL = {'x': 40, 'z': -2, 'a': 16, 'b': 13}
AIRLOCK_R = 29.5
SPAWN = (40, 8.5)
CAPSULES = [(31.5, -1), (40, -4), (48.5, -1)]

img = Image.new('RGB', (W, H), (8, 10, 14))
d = ImageDraw.Draw(img)


def p(x, z):
    return (x * PX, (Z_MAX - z) * PX)


def polar(angle, radius):
    a = math.radians(angle)
    return CX + radius * math.cos(a), CZ + radius * math.sin(a)


def band(r0, r1, a0, a1, fill):
    steps = max(2, int(abs(a1 - a0) / 1.5))
    pts = [p(*polar(a0 + (a1 - a0) * k / steps, r1)) for k in range(steps + 1)]
    pts += [p(*polar(a0 + (a1 - a0) * k / steps, max(r0, 0.001))) for k in range(steps, -1, -1)]
    d.polygon(pts, fill=fill)


def in_oval(x, z):
    return ((x - OVAL['x']) / OVAL['a']) ** 2 + ((z - OVAL['z']) / OVAL['b']) ** 2 < 1 and math.hypot(x - CX, z - CZ) >= AIRLOCK_R


# Parcels: the 25 of today, the 3 new ones dashed in yellow.
for i in range(6):
    d.line([p(16 * i, 0), p(16 * i, 80)], fill=(30, 34, 44), width=1)
    d.line([p(0, 16 * i), p(80, 16 * i)], fill=(30, 34, 44), width=1)
for px0 in (16, 32, 48):
    x0, y0 = p(px0, 0)
    x1, y1 = p(px0 + 16, -16)
    for k in range(0, 16 * PX, 12):
        d.line([(x0 + k, y0), (min(x0 + k + 6, x1), y0)], fill=(240, 190, 40), width=2)
        d.line([(x0 + k, y1), (min(x0 + k + 6, x1), y1)], fill=(240, 190, 40), width=2)
        d.line([(x0, y0 + k), (x0, min(y0 + k + 6, y1))], fill=(240, 190, 40), width=2)
        d.line([(x1, y0 + k), (x1, min(y0 + k + 6, y1))], fill=(240, 190, 40), width=2)

ROOM, LANE, CLOSED, OLD = (30, 39, 53), (40, 52, 72), (14, 17, 24), (52, 30, 30)
band(0, P['hullR'], 0, 360, CLOSED)
for layer in P['layers']:
    for s in layer['spaces']:
        roof = P['roofs'].get(s['name'], {'kind': 'flat'})['kind']
        fill = OLD if s['name'] == P['lobby'] else LANE if roof in ('vault', 'tube') else ROOM
        band(layer['r0'], layer['r1'], s['from'], s['to'], fill)
for c in PLAN['CIRCLES']:
    x, y = p(c['x'], c['z'])
    d.ellipse([x - c['r'] * PX, y - c['r'] * PX, x + c['r'] * PX, y + c['r'] * PX], fill=(74, 85, 104))
for w in PLAN['WALLS']:
    d.line([p(w['x1'], w['z1']), p(w['x2'], w['z2'])], fill=(150, 160, 175), width=3)

# The oval, filled cell by cell (half a metre), then its wall.
LOBBY = (36, 70, 96)
step = 0.5
z = OVAL['z'] - OVAL['b']
while z < OVAL['z'] + OVAL['b']:
    x = OVAL['x'] - OVAL['a']
    while x < OVAL['x'] + OVAL['a']:
        if in_oval(x + step / 2, z + step / 2):
            d.rectangle([p(x, z + step), p(x + step, z)], fill=LOBBY)
        x += step
    z += step
outline = []
for i in range(721):
    t = 2 * math.pi * i / 720
    x, z = OVAL['x'] + OVAL['a'] * math.cos(t), OVAL['z'] + OVAL['b'] * math.sin(t)
    if math.hypot(x - CX, z - CZ) >= AIRLOCK_R - 0.05:
        outline.append(p(x, z))
    elif outline:
        d.line(outline, fill=(220, 232, 245), width=4)
        outline = []
if outline:
    d.line(outline, fill=(220, 232, 245), width=4)
d.line([p(*polar(263.4 + (276.6 - 263.4) * k / 20, AIRLOCK_R)) for k in range(21)], fill=(220, 232, 245), width=4)
d.line([p(*polar(265.7 + (274.3 - 265.7) * k / 10, AIRLOCK_R)) for k in range(11)], fill=(224, 72, 95), width=6)

# The glass dome's ribs (thin), the spawn and the capsules.
for k in range(8):
    t = math.pi * k / 8
    a = (OVAL['x'] + OVAL['a'] * math.cos(t), OVAL['z'] + OVAL['b'] * math.sin(t))
    b = (OVAL['x'] - OVAL['a'] * math.cos(t), OVAL['z'] - OVAL['b'] * math.sin(t))
    pts = []
    for j in range(41):
        x = a[0] + (b[0] - a[0]) * j / 40
        z = a[1] + (b[1] - a[1]) * j / 40
        if in_oval(x, z):
            pts.append(p(x, z))
    if len(pts) > 1:
        d.line(pts, fill=(80, 130, 160), width=1)
sx, sy = p(*SPAWN)
d.ellipse([sx - 7, sy - 7, sx + 7, sy + 7], fill=(255, 255, 255))
for (x, z), colour in zip(CAPSULES, ((90, 170, 255), (255, 200, 60), (90, 230, 140))):
    cx, cy = p(x, z)
    d.ellipse([cx - 12, cy - 12, cx + 12, cy + 12], outline=colour, width=4)
    d.line([p(*SPAWN), p(x, z)], fill=(120, 120, 130), width=1)

d.text(p(41.5, 9.6), 'airlock', fill=(224, 72, 95))
d.text(p(42, 7.4), 'spawn', fill=(255, 255, 255))
d.text(p(57.5, -6), 'oval lobby: 32 m wide,', fill=(220, 232, 245))
d.text(p(57.5, -8), '25.5 m deep (now 10 m)', fill=(220, 232, 245))
d.text(p(57.5, -11), 'capsules 12.5 m from', fill=(220, 232, 245))
d.text(p(57.5, -13), 'the spawn (now 5 m)', fill=(220, 232, 245))
d.text(p(1, -1.5), '3 new parcels (dashed)', fill=(240, 190, 40))
d.text(p(56, 20.5), 'old lobby sector, closed', fill=(200, 120, 120))
img.save(OUT)
print('concept written to', OUT)
