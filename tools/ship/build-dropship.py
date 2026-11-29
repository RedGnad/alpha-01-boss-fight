"""Models the team's dropship, the ship Alpha team lands on the Moon in (founder, 28 Nov 2026, of the arrival's
cutscene: "j'aimerais plutôt un gros plan en contre-plongée du vaisseau de l'équipe qui arrive sur la lune"). It is
filmed from the ground, from its front quarter, so what faces down and forward carries the detail: a wrap-around
cockpit lit from inside, a chin sensor, a dark belly with its keel, pipes, hatch and flood lamps, two engine pods
with a headlamp each and two bells under each, four landing legs.
Made of the station's own surfaces (tools/base-kit/textures: plate.jpg and its normal map; the same plating darkened
for the belly, tools/ship/make-dropship-textures.py), its cyan light and the orange of its wall line.

Two files, so the legs can work (src/client/landing.ts):
- <out dir>/dropship.glb: the body, with each leg's arms and its upright sleeve;
- <out dir>/dropship_gear.glb: the four piston rods and their foot pads, which slide in the sleeves. At 0 the ship
  stands at rest on its pads; lowered, the legs hang extended as in flight.
Blender: Z up, the nose toward -Y (a model facing -Y faces +z, north, in the scene), the pads on z = 0, metres.
Run (Blender 4.2 or later):
  Blender --background --factory-startup --python tools/ship/build-dropship.py -- <out dir> [<preview dir>]
"""
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT_DIR = ARGS[0]
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KTEX = f'{ROOT}/tools/base-kit/textures'
TEX = f'{ROOT}/tools/ship/textures'

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
from meshkit import Part, box, cyl, disc, export, loft, material, quad, revolve  # noqa: E402 (after the scene is emptied)


# The station's plating and metals (tools/ship/round/build-polar-shell.py: the same metal and roughness).
PLATE = material('Hull plating', metallic=0.2, roughness=0.42, image=f'{KTEX}/plate.jpg', normal=f'{KTEX}/plate_normal.png')
BELLY = material('Belly plating', metallic=0.3, roughness=0.45, image=f'{TEX}/dropship_plate_dark.jpg', normal=f'{KTEX}/plate_normal.png')
STEEL = material('Dark steel', color=(0.16, 0.17, 0.2, 1), metallic=0.5, roughness=0.4)
GEAR = material('Gear metal', color=(0.5, 0.52, 0.56, 1), metallic=0.6, roughness=0.35)
CHROME = material('Piston chrome', color=(0.82, 0.84, 0.88, 1), metallic=0.95, roughness=0.18)
BELL = material('Engine bell', color=(0.2, 0.17, 0.16, 1), metallic=0.85, roughness=0.32)
SCORCH = material('Engine throat', color=(0.03, 0.03, 0.035, 1), metallic=0.4, roughness=0.7)
ORANGE = material('Orange paint', color=(0.82, 0.36, 0.05, 1), metallic=0.1, roughness=0.5)
HAZARD = material('Hazard paint', color=(1, 1, 1, 1), metallic=0.15, roughness=0.55, image=f'{TEX}/dropship_hazard.jpg')
DECAL = material('Markings', metallic=0.0, roughness=0.7, image=f'{TEX}/dropship_decals.png', image_alpha=True)
CYAN = material('Cyan light', color=(0.2, 0.75, 0.9, 1), metallic=0.0, roughness=0.3, emission=(0.3, 0.9, 1.0, 1), glow=5.0)
CABIN = material('Cockpit glass', color=(0.03, 0.03, 0.035, 1), metallic=0.0, roughness=0.08, emission_image=f'{TEX}/dropship_cabin.jpg', glow=2.2)
LAMP = material('Lamp', color=(0.9, 0.95, 1, 1), metallic=0.0, roughness=0.2, emission=(0.86, 0.94, 1.0, 1), glow=9.0)
RED = material('Port light', color=(0.8, 0.05, 0.04, 1), metallic=0.0, roughness=0.3, emission=(1.0, 0.08, 0.05, 1), glow=6.0)
GREEN = material('Starboard light', color=(0.05, 0.8, 0.2, 1), metallic=0.0, roughness=0.3, emission=(0.1, 1.0, 0.3, 1), glow=6.0)


def octa(y, w, zb, zt, cl, cu, cx=0.0):
    """A hull's section at y: half-width w, from zb to zt, its lower corners cut by cl and its upper ones by cu.
    Points: 0 1 the belly, 2 3 the right side, 4 5 the roof, 6 7 the left side."""
    return [Vector((cx + x, y, z)) for x, z in ((-w + cl, zb), (w - cl, zb), (w, zb + cl), (w, zt - cu), (w - cu, zt), (-w + cu, zt), (-w, zt - cu), (-w, zb + cl))]


def panel_on(part, sa, sb, i, j, u0, u1, v0, v1, push, centre):
    """A panel laid on the face between two sections (their points i and j), inset to u0..u1 along the hull and
    v0..v1 across the face, standing `push` out of it."""
    a, b, c, d = sa[i], sb[i], sb[j], sa[j]
    at = lambda u, v: (a.lerp(b, u)).lerp(d.lerp(c, u), v)
    points = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]
    normal = (points[1] - points[0]).cross(points[3] - points[0]).normalized()
    middle = (points[0] + points[2]) / 2
    if normal.dot(middle - Vector(centre)) < 0:
        normal = -normal
    quad(part, [p + normal * push for p in points], [(0, 0), (1, 0), (1, 1), (0, 1)], outward=normal)


hull, belly, steel, gear_metal, chrome = Part('Hull', PLATE, 2.4), Part('Belly', BELLY, 2.4), Part('Dark steel', STEEL), Part('Gear metal', GEAR), Part('Chrome', CHROME)
bell, scorch, orange, hazard, decal = Part('Bells', BELL), Part('Throats', SCORCH), Part('Orange', ORANGE), Part('Hazard', HAZARD, 0.5), Part('Markings', DECAL)
cyan, cabin, lamp, red, green = Part('Cyan lights', CYAN), Part('Cockpit', CABIN), Part('Lamps', LAMP), Part('Port light', RED), Part('Starboard light', GREEN)
# The legs' moving half, exported apart.
gear_rod, gear_pad, gear_cap = Part('Gear rods', CHROME), Part('Gear pads', STEEL), Part('Gear ankles', GEAR)

down = lambda f: f.normal.z < -0.8
SPLIT = [(hull, lambda f: not down(f)), (belly, down)]

# The fuselage: a beak, the cockpit widening behind it, the cabin, a tail that narrows to the ramp.
STATIONS = [(-7.0, 0.38, 2.3, 2.7, 0.12, 0.14), (-6.2, 0.95, 2.05, 3.05, 0.3, 0.36), (-5.0, 1.55, 1.9, 3.55, 0.48, 0.58), (-3.6, 2.0, 1.82, 3.98, 0.6, 0.75),
            (-2.4, 2.15, 1.8, 4.1, 0.62, 0.8), (3.0, 2.15, 1.8, 4.1, 0.62, 0.8), (4.6, 1.9, 2.0, 3.9, 0.55, 0.7), (5.6, 1.6, 2.3, 3.6, 0.45, 0.55)]
SECTIONS = [octa(*s) for s in STATIONS]
loft(hull, SECTIONS, split=SPLIT)
AXIS = lambda k: (0, (STATIONS[k][0] + STATIONS[k + 1][0]) / 2, 3.0)


def panes(k, a, b, spans, v0, v1, part=None):
    """Panes of the cockpit's glass on the face (a, b) of the hull's stretch k, each over a span along the hull."""
    for u0, u1 in spans:
        panel_on(part or cabin, SECTIONS[k], SECTIONS[k + 1], a, b, u0, u1, v0, v1, 0.012, AXIS(k))


for a, b in ((2, 3), (7, 6)):
    # The cockpit's glass along its sides, in panes, a strip of cyan under it.
    panes(1, a, b, ((0.14, 0.52), (0.58, 0.96)), 0.34, 0.88)
    panes(2, a, b, ((0.04, 0.4), (0.46, 0.82)), 0.46, 0.9)
    panes(1, a, b, ((0.14, 0.96),), 0.2, 0.25, cyan)
    panes(2, a, b, ((0.04, 0.82),), 0.33, 0.37, cyan)
    # The orange line of the station's walls, along the cabin.
    for k in (3, 4, 5, 6):
        panes(k, a, b, ((0.0, 1.0),), 0.36, 0.44, orange)
for a, b in ((3, 4), (6, 5)):
    # The windshield, on the cockpit's upper slopes.
    panes(1, a, b, ((0.14, 0.52), (0.58, 0.96)), 0.12, 0.88)
    panes(2, a, b, ((0.04, 0.4), (0.46, 0.8)), 0.1, 0.86)
for a, b in ((1, 2), (0, 7)):
    # Chin windows, seen from below.
    panes(2, a, b, ((0.08, 0.4), (0.46, 0.78)), 0.24, 0.8)
    panes(1, a, b, ((0.3, 0.9),), 0.26, 0.78)
panel_on(cabin, SECTIONS[1], SECTIONS[2], 4, 5, 0.14, 0.95, 0.1, 0.9, 0.012, (0, -5.6, 2.6))
panel_on(cabin, SECTIONS[2], SECTIONS[3], 4, 5, 0.05, 0.62, 0.08, 0.92, 0.012, (0, -4.3, 2.6))
# The nose's tip: a dark sensor plate and its light.
box(steel, (-0.28, -7.06, 2.38), (0.28, -7.0, 2.62), 0.02)
box(cyan, (-0.15, -7.08, 2.47), (0.15, -7.06, 2.53))
# The chin sensor: a turret under the nose, its eye forward and down.
cyl(steel, (0, -5.7, 2.2), (0, -5.7, 1.94), 0.24, 0.22, 16)
revolve(steel, [(0.2, 1.94), (0.19, 1.84), (0.14, 1.76), (0.06, 1.72), (0.02, 1.72), (0.02, 1.94)], 0, -5.7, 16)
EYE = Vector((0, -0.75, -0.66)).normalized()
disc(cyan, Vector((0, -5.7, 1.86)) + EYE * 0.168, 0.075, EYE, 12)
# Flood lamps under the chin, turned a little forward.
for s in (1, -1):
    cyl(steel, (0.7 * s, -4.42, 2.0), (0.7 * s, -4.5, 1.8), 0.17, 0.19, 14)
    disc(lamp, (0.7 * s, -4.503, 1.794), 0.15, (0, -0.4, -0.92), 14)

# The belly: a keel plate, two pipes in their clamps, the hatch's hazard frame, a red beacon.
box(belly, (-1.0, -3.3, 1.66), (1.0, 4.3, 1.82), 0.05)
for s in (1, -1):
    cyl(gear_metal, (1.28 * s, -2.9, 1.74), (1.28 * s, 4.2, 1.74), 0.06, None, 10)
    for y in (-2.4, -1.0, 0.4, 1.8, 3.2):
        box(steel, (1.18 * s, y - 0.07, 1.66), (1.38 * s, y + 0.07, 1.82), 0.015)
for lo, hi in (((-0.72, 0.5, 1.635), (0.72, 0.62, 1.66)), ((-0.72, 2.18, 1.635), (0.72, 2.3, 1.66)), ((-0.72, 0.62, 1.635), (-0.6, 2.18, 1.66)), ((0.6, 0.62, 1.635), (0.72, 2.18, 1.66))):
    box(hazard, lo, hi)
for y in (-2.6, -0.6, 3.0, 3.9):
    box(steel, (-1.06, y - 0.06, 1.62), (1.06, y + 0.06, 1.7), 0.015)
cyl(steel, (0, -1.5, 1.66), (0, -1.5, 1.62), 0.13, None, 12)
cyl(red, (0, -1.5, 1.62), (0, -1.5, 1.53), 0.09, 0.05, 12)

# The roof, seen from above as the ship comes down: the team's name across it (its top toward the tail, read from
# ahead of the nose), a hatch in its hazard frame, a spine, lines of light along its edges, a mast and its strobe.
u0, u1, v0, v1 = 258 / 1024 - 0.012, 766 / 1024 + 0.012, 1 - 176 / 256, 1.0
quad(decal, [(-1.25, -1.9, 4.112), (1.25, -1.9, 4.112), (1.25, -1.07, 4.112), (-1.25, -1.07, 4.112)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
box(steel, (-0.45, -0.55, 4.1), (0.45, 0.35, 4.13), 0.01)
for lo, hi in (((-0.56, -0.66, 4.1), (0.56, -0.55, 4.125)), ((-0.56, 0.35, 4.1), (0.56, 0.46, 4.125)), ((-0.56, -0.55, 4.1), (-0.45, 0.35, 4.125)), ((0.45, -0.55, 4.1), (0.56, 0.35, 4.125))):
    box(hazard, lo, hi)
box(hull, (-0.5, 0.9, 4.08), (0.5, 3.6, 4.36), 0.08)
for s in (1, -1):
    box(cyan, (1.24 * s, -2.2, 4.1), (1.3 * s, 2.8, 4.115))
cyl(steel, (0.28, 2.9, 4.36), (0.28, 2.9, 5.5), 0.025, 0.015, 8)
cyl(lamp, (0.28, 2.9, 5.5), (0.28, 2.9, 5.56), 0.035, None, 8)
cyl(steel, (-0.2, -0.6, 4.36), (-0.2, -0.6, 4.5), 0.22, 0.3, 14)

# The tail: the ramp's door in its hazard frame.
box(steel, (-1.1, 5.6, 2.5), (1.1, 5.65, 3.4), 0.02)
for lo, hi in (((-1.22, 5.6, 2.4), (1.22, 5.67, 2.5)), ((-1.22, 5.6, 3.4), (1.22, 5.67, 3.5)), ((-1.22, 5.6, 2.5), (-1.1, 5.67, 3.4)), ((1.1, 5.6, 2.5), (1.22, 5.67, 3.4))):
    box(hazard, lo, hi)

# The engine pods, one each side: a pylon to the hull, a headlamp in its nose, two bells under it, a fin on its back.
POD = [(-2.7, 0.45, 2.15, 2.7, 0.14, 0.16), (-1.9, 0.95, 1.75, 3.05, 0.28, 0.34), (3.5, 0.95, 1.75, 3.05, 0.28, 0.34), (4.4, 0.6, 2.0, 2.85, 0.2, 0.24)]
POD_X = 4.1
ENGINES = (-0.7, 2.5)
NAME_UV = (258 / 1024 - 0.012, 766 / 1024 + 0.012, 1 - 176 / 256, 1.0)
SENDER_UV = (210 / 1024 - 0.012, 814 / 1024 + 0.012, 0.0, 1 - 180 / 256)
for s in (1, -1):
    loft(hull, [octa(*p, cx=POD_X * s) for p in POD], split=SPLIT)
    # The wing that carries it, thick, its leading edge swept; a tank slung under it.
    wing = lambda x, y0, y1, zb, zm, zt: [Vector((x, y, z)) for y, z in ((y0, zm), (y0 + 0.55, zb), (y1 - 0.4, zb), (y1, zm), (y1 - 0.4, zt), (y0 + 0.55, zt))]
    loft(hull, [wing(2.0 * s, -2.0, 3.4, 2.18, 2.5, 2.92), wing(3.25 * s, -1.25, 3.2, 2.28, 2.52, 2.82)], split=SPLIT)
    cyl(gear_metal, (2.68 * s, -0.7, 2.06), (2.68 * s, 2.5, 2.06), 0.17, None, 14)
    cyl(gear_metal, (2.68 * s, -0.7, 2.06), (2.68 * s, -0.95, 2.06), 0.17, 0.08, 14)
    cyl(gear_metal, (2.68 * s, 2.5, 2.06), (2.68 * s, 2.75, 2.06), 0.17, 0.08, 14)
    for y in (-0.3, 0.9, 2.1):
        box(steel, (2.48 * s, y - 0.05, 1.86), (2.88 * s, y + 0.05, 2.26), 0.02)
    # Headlamp: a dark bezel on the pod's nose, a bright lens.
    cyl(steel, (POD_X * s, -2.7, 2.43), (POD_X * s, -2.78, 2.43), 0.26, 0.24, 16)
    disc(lamp, (POD_X * s, -2.782, 2.43), 0.19, (0, -1, 0), 16)
    # A lamp under the pod, between its engines.
    cyl(steel, (POD_X * s, 0.9, 1.75), (POD_X * s, 0.9, 1.69), 0.2, None, 14)
    disc(lamp, (POD_X * s, 0.9, 1.688), 0.15, (0, 0, -1), 14)
    outer = (POD_X + 0.95) * s
    # The team's name on the pod's flank, readable from each side, and a strip of light behind it.
    y0, y1 = (-1.45, 0.25) if s > 0 else (0.25, -1.45)
    u0, u1, v0, v1 = NAME_UV
    quad(decal, [(outer + 0.012 * s, y0, 2.1), (outer + 0.012 * s, y1, 2.1), (outer + 0.012 * s, y1, 2.67), (outer + 0.012 * s, y0, 2.67)],
         [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    box(cyan, (outer, 0.6, 2.36), (outer + 0.014 * s, 3.3, 2.42))
    # Who sent it, on the hull's flank ahead of the pod.
    y0, y1 = (-3.5, -2.45) if s > 0 else (-2.45, -3.5)
    u0, u1, v0, v1 = SENDER_UV
    flank = lambda y: 2.0 + (2.15 - 2.0) * (y + 3.6) / 1.2 + 0.014
    quad(decal, [(flank(y0) * s, y0, 2.62), (flank(y1) * s, y1, 2.62), (flank(y1) * s, y1, 2.76), (flank(y0) * s, y0, 2.76)],
         [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    # The fin, leaning out, its tip light: red to port, green to starboard (the ship's left is +x here, nose to -y).
    fin = [[Vector((x, y, z)) for y, z in ((2.0, 0), (4.3, 0), (4.95, 1.5), (4.1, 1.5))] for x in (-0.05, 0.05)]
    lean = Matrix.Translation((POD_X * s, 0, 3.0)) @ Matrix.Rotation(math.radians(16 * s), 4, 'Y')
    loft(hull, fin, matrix=lean)
    box(orange, (-0.056, 4.0, 1.2), (0.056, 4.86, 1.3), matrix=lean)
    box(red if s > 0 else green, (-0.06, 4.3, 1.5), (0.06, 4.8, 1.56), matrix=lean)
    # On the pod's back, an intake under its slats; an orange line along the wing's leading edge.
    box(steel, ((POD_X - 0.5) * s, -1.3, 3.05), ((POD_X + 0.5) * s, 0.3, 3.085), 0.01)
    for y in (-1.1, -0.8, -0.5, -0.2, 0.1):
        box(gear_metal, ((POD_X - 0.44) * s, y - 0.05, 3.085), ((POD_X + 0.44) * s, y + 0.05, 3.11))
    box(orange, (2.15 * s, -1.42, 2.925), (3.2 * s, -1.3, 2.94), matrix=Matrix.Translation((0, 0, 0)))
    for y in ENGINES:
        cx = POD_X * s
        # The mount, a hazard collar, the bell (a shell: its inside shows from below), a band and three actuators.
        cyl(steel, (cx, y, 1.8), (cx, y, 1.6), 0.6, 0.56, 20)
        cyl(hazard, (cx, y, 1.77), (cx, y, 1.66), 0.615, None, 20, caps=False)
        revolve(bell, [(0.44, 1.62), (0.5, 1.46), (0.66, 1.16), (0.8, 0.94), (0.9, 0.78), (0.91, 0.74), (0.87, 0.74), (0.86, 0.78),
                       (0.76, 0.94), (0.62, 1.16), (0.46, 1.44), (0.38, 1.62)], cx, y, 28)
        disc(scorch, (cx, y, 1.6), 0.4, (0, 0, -1), 20)
        revolve(steel, [(0.675, 1.2), (0.71, 1.16), (0.69, 1.1), (0.65, 1.14)], cx, y, 28)
        revolve(steel, [(0.835, 0.94), (0.865, 0.9), (0.85, 0.85), (0.81, 0.89)], cx, y, 28)
        for k in range(3):
            a = math.radians(90 + 120 * k)
            cyl(chrome, (cx + 0.52 * math.cos(a), y + 0.52 * math.sin(a), 1.62), (cx + 0.7 * math.cos(a), y + 0.7 * math.sin(a), 1.16), 0.03, None, 8)
    # Thruster blocks at the nose and the tail.
    for bx, by, bz in ((1.42, -4.5, 3.3), (1.72, 4.9, 3.55)):
        box(steel, ((bx - 0.15) * s, by - 0.16, bz - 0.14), ((bx + 0.15) * s, by + 0.16, bz + 0.14), 0.03)
        cyl(bell, ((bx + 0.15) * s, by, bz), ((bx + 0.27) * s, by, bz), 0.05, 0.085, 10)
        cyl(bell, (bx * s, by, bz + 0.14), (bx * s, by, bz + 0.26), 0.05, 0.085, 10)

# The landing legs: (the pad's place, where the arm leaves the body, where the brace does).
LEGS = [((3.0, -4.3), (1.78, -3.95, 2.62), (1.4, -3.75, 1.98)), ((5.5, 3.9), (4.95, 3.2, 2.45), (4.5, 3.0, 1.8))]
for s in (1, -1):
    for (px, py), top, brace in LEGS:
        px, top, brace = px * s, (top[0] * s, top[1], top[2]), (brace[0] * s, brace[1], brace[2])
        # On the body: the upright sleeve with its collars and its orange band, two arms and a brace.
        cyl(gear_metal, (px, py, 0.98), (px, py, 2.2), 0.2, None, 16)
        cyl(steel, (px, py, 0.96), (px, py, 1.1), 0.25, None, 16)
        cyl(steel, (px, py, 2.08), (px, py, 2.26), 0.25, None, 16)
        cyl(orange, (px, py, 1.48), (px, py, 1.7), 0.208, None, 16, caps=False)
        cyl(gear_metal, top, (px, py, 2.08), 0.16, 0.14, 10)
        cyl(gear_metal, (top[0], top[1], top[2] - 0.5), (px, py, 1.56), 0.1, None, 10)
        cyl(steel, brace, (px, py, 1.14), 0.075, None, 8)
        # The arm's jack, bright, from the body to the sleeve's head.
        cyl(chrome, (top[0], top[1], top[2] + 0.16), (px, py, 2.3), 0.04, None, 8)
        box(steel, (top[0] - 0.2, top[1] - 0.22, top[2] - 0.66), (top[0] + 0.2, top[1] + 0.22, top[2] + 0.2), 0.04)
        # The moving half: the piston rod, the ankle, the foot pad.
        cyl(gear_rod, (px, py, 0.3), (px, py, 1.78), 0.12, None, 14)
        cyl(gear_cap, (px, py, 0.2), (px, py, 0.38), 0.2, 0.16, 14)
        cyl(gear_pad, (px, py, 0.0), (px, py, 0.09), 0.7, 0.74, 20)
        cyl(gear_pad, (px, py, 0.09), (px, py, 0.22), 0.68, 0.24, 20)

body = [p.object() for p in (hull, belly, steel, gear_metal, chrome, bell, scorch, orange, hazard, decal, cyan, cabin, lamp, red, green)]
gear = [p.object() for p in (gear_rod, gear_pad, gear_cap)]


os.makedirs(OUT_DIR, exist_ok=True)
export(body, os.path.join(OUT_DIR, 'dropship.glb'))
export(gear, os.path.join(OUT_DIR, 'dropship_gear.glb'))
lo = [min((o.matrix_world @ Vector(c))[i] for o in body + gear for c in o.bound_box) for i in range(3)]
hi = [max((o.matrix_world @ Vector(c))[i] for o in body + gear for c in o.bound_box) for i in range(3)]
print('SIZE', [round(h - l, 2) for l, h in zip(lo, hi)], 'from', [round(v, 2) for v in lo], 'to', [round(v, 2) for v in hi])

if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    # The game's light: the moon's, steep, from the south-west (config.ts SKY: its rays go (0.35, -1, 0.45) in the
    # scene, (-0.35, -0.45, -1) here), over a grey-blue ambient; the sky black to the camera.
    sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
    scene.collection.objects.link(sun)
    sun.data.energy = 3.0
    sun.rotation_euler = Vector((-0.35, -0.45, -1)).to_track_quat('-Z', 'Y').to_euler()
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    background = nodes['Background']
    background.inputs['Color'].default_value = (0.5, 0.53, 0.62, 1)
    background.inputs['Strength'].default_value = 0.35
    black = nodes.new('ShaderNodeBackground')
    black.inputs['Color'].default_value = (0.004, 0.004, 0.008, 1)
    mix = nodes.new('ShaderNodeMixShader')
    path = nodes.new('ShaderNodeLightPath')
    links.new(path.outputs['Is Camera Ray'], mix.inputs['Fac'])
    links.new(background.outputs['Background'], mix.inputs[1])
    links.new(black.outputs['Background'], mix.inputs[2])
    links.new(mix.outputs['Shader'], nodes['World Output'].inputs['Surface'])
    ground = bpy.data.objects.new('Ground', bpy.data.meshes.new('Ground'))
    gm = bmesh.new()
    bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=60)
    gm.to_mesh(ground.data)
    gm.free()
    scene.collection.objects.link(ground)
    ground.data.materials.append(material('Regolith', color=(0.33, 0.33, 0.34, 1), metallic=0.0, roughness=0.95))
    for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.sensor_fit = 'VERTICAL'
    glow = bpy.data.objects.new('Engine glow', bpy.data.lights.new('Engine glow', 'POINT'))
    scene.collection.objects.link(glow)
    glow.data.color = (0.6, 0.8, 1.0)
    glow.data.shadow_soft_size = 1.5

    def shot(name, eye, look, fov, lift=0.0, burn=0.0):
        """The ship `lift` metres up (its legs hanging), its engines' light at `burn`, seen from `eye`."""
        for obj in body:
            obj.location.z = lift
        for obj in gear:
            obj.location.z = lift - (0.3 if lift > 0 else 0.0)
        glow.location = (0, 0.9, lift + 0.5)
        glow.data.energy = burn
        cam.location = Vector(eye)
        cam.rotation_euler = (Vector(look) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.angle = math.radians(fov)
        scene.render.filepath = os.path.join(PREVIEW, name)
        bpy.ops.render.render(write_still=True)
        print('RENDERED', scene.render.filepath)

    # The cutscene's eye: on the ground, off the nose's left; then from the side, from under and from above.
    shot('landed.png', (-5.5, -10.6, 0.5), (0, -0.5, 2.7), 55)
    shot('descent.png', (-5.5, -10.6, 0.5), (0, -0.5, 9.5), 55, lift=7.0, burn=9000)
    shot('side.png', (-15, 0.0, 2.4), (0, -0.3, 2.4), 50)
    shot('under.png', (0.5, -1.0, 0.25), (0, 0.8, 2.2), 95, burn=2500)
    shot('above.png', (-9, -11, 9), (0, 0, 2.5), 50)
    # The dive: from ahead of the nose and above, as the ship comes down.
    shot('dive.png', (-2.5, -8, 35), (0, 0, 22), 50, lift=20.0, burn=9000)
