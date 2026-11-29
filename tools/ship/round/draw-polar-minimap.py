"""Draws the HUD mini-map's background for a polar ship plan (the round ship v2) from its export
(tools/ship/export-plan.mjs), north up, 512 x 512 px, transparent outside the hull. Drawn 4 times larger, then reduced,
for smooth curves. The players' dots and the consoles' squares are drawn over it by src/client/minimap-ui.tsx, which
tints it. Run:
  python3 tools/ship/round/draw-polar-minimap.py <plan.json> assets/images/minimap-round2.png
"""
import json
import math
import sys

from PIL import Image, ImageDraw

PLAN = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
P = PLAN['POLAR']
SIZE = 512
K = 4
PX = SIZE * K / PLAN['SHIP_SIZE']
CX, CZ = P['centre']['x'], P['centre']['z']
ROOFS = P['roofs']

img = Image.new('RGBA', (SIZE * K, SIZE * K), (0, 0, 0, 0))
d = ImageDraw.Draw(img)


def p(x, z):
    return (x * PX, (PLAN['SHIP_SIZE'] - z) * PX)


def polar(angle, radius):
    a = math.radians(angle)
    return CX + radius * math.cos(a), CZ + radius * math.sin(a)


def band(r0, r1, a0, a1, fill):
    steps = max(2, int(abs(a1 - a0) / 1.5))
    pts = [p(*polar(a0 + (a1 - a0) * k / steps, r1)) for k in range(steps + 1)]
    pts += [p(*polar(a0 + (a1 - a0) * k / steps, max(r0, 0.001))) for k in range(steps, -1, -1)]
    d.polygon(pts, fill=fill)


ROOM = (30, 39, 53, 255)
LANE = (40, 52, 72, 255)
LOBBY = (21, 27, 38, 255)
CLOSED = (11, 14, 20, 255)
BLOCK = (74, 85, 104, 255)
WALL = (200, 211, 227, 255)
AIRLOCK = (224, 72, 95, 255)

band(0, P['hullR'], 0, 360, CLOSED)
for layer in P['layers']:
    for s in layer['spaces']:
        roof = ROOFS.get(s['name'], {'kind': 'flat'})['kind']
        fill = LOBBY if s['name'] == P['lobby'] else LANE if roof in ('vault', 'tube') else ROOM
        band(layer['r0'], layer['r1'], s['from'], s['to'], fill)
for c in PLAN['CIRCLES']:
    x, y = p(c['x'], c['z'])
    d.ellipse([x - c['r'] * PX, y - c['r'] * PX, x + c['r'] * PX, y + c['r'] * PX], fill=BLOCK)
for block in P['blocks']:
    if block['shape'] != 'box':
        continue
    a = math.radians(block['angle'])
    out = (math.cos(a), math.sin(a))
    along = (-out[1], out[0])
    bx, bz = CX + block['radius'] * out[0], CZ + block['radius'] * out[1]
    corners = [(bx + out[0] * sr * block['halfRadial'] + along[0] * sa * block['halfAlong'],
                bz + out[1] * sr * block['halfRadial'] + along[1] * sa * block['halfAlong']) for sr, sa in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    d.polygon([p(x, z) for x, z in corners], fill=BLOCK)
width = int(4 * K)
for w in PLAN['WALLS']:
    d.line([p(w['x1'], w['z1']), p(w['x2'], w['z2'])], fill=WALL, width=width)
    for x, z in ((w['x1'], w['z1']), (w['x2'], w['z2'])):
        cx, cy = p(x, z)
        d.ellipse([cx - width / 2, cy - width / 2, cx + width / 2, cy + width / 2], fill=WALL)
airlock = next(door for door in PLAN['DOORS'] if door.get('airlock'))
r = math.radians(airlock['rotationY'])
ax = (math.cos(r), -math.sin(r))
half = airlock['width'] / 2
d.line([p(airlock['x'] - ax[0] * half, airlock['z'] - ax[1] * half), p(airlock['x'] + ax[0] * half, airlock['z'] + ax[1] * half)], fill=AIRLOCK, width=width)
img.resize((SIZE, SIZE), Image.LANCZOS).save(OUT)
print('minimap written to', OUT)
