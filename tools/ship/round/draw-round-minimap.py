"""Draws the HUD mini-map's background for the round ship from its plan (tools/ship/export-plan.mjs), north up,
512 x 512 px (8 px a metre), transparent outside the hull. Drawn 4 times larger, then reduced, for smooth curves. The
players' dots and the consoles' squares are drawn over it by src/client/minimap-ui.tsx, which tints it. Run:
  python3 tools/ship/round/draw-round-minimap.py <plan.json> assets/images/minimap-round.png
"""
import json
import math
import sys

from PIL import Image, ImageDraw

PLAN = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
R = PLAN['ROUND']
SIZE = 512
K = 4
PX = SIZE * K / PLAN['SHIP_SIZE']
CX, CZ = R['centre']['x'], R['centre']['z']

img = Image.new('RGBA', (SIZE * K, SIZE * K), (0, 0, 0, 0))
d = ImageDraw.Draw(img)


def p(x, z):
    return (x * PX, (PLAN['SHIP_SIZE'] - z) * PX)


def disc(radius, fill):
    cx, cy = p(CX, CZ)
    d.ellipse([cx - radius * PX, cy - radius * PX, cx + radius * PX, cy + radius * PX], fill=fill)


def sector(radius, a0, a1, fill):
    """A pie slice from a0 to a1, counter-clockwise in the scene; PIL turns clockwise with y down."""
    cx, cy = p(CX, CZ)
    d.pieslice([cx - radius * PX, cy - radius * PX, cx + radius * PX, cy + radius * PX], -a1, -a0, fill=fill)


FLOOR = (30, 39, 53, 255)
RING = (40, 52, 72, 255)
LOBBY = (21, 27, 38, 255)
CLOSED = (11, 14, 20, 255)
BLOCK = (74, 85, 104, 255)
WALL = (200, 211, 227, 255)
AIRLOCK = (224, 72, 95, 255)

disc(R['hullR'], CLOSED)
for pod in R['pods']:
    sector(R['hullR'], pod['from'], pod['to'], LOBBY if pod['kind'] == 'lobby' else FLOOR)
disc(R['ringOut'], RING)
disc(R['reactorR'], FLOOR)
for c in PLAN['CIRCLES']:
    x, y = p(c['x'], c['z'])
    d.ellipse([x - c['r'] * PX, y - c['r'] * PX, x + c['r'] * PX, y + c['r'] * PX], fill=BLOCK)
for block in R['blocks']:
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
