"""A first sample of the base's own wall kit (founder, 26 Nov: "faire comme on a maintenant mais avec nos vrais assets,
modélisé de manière sympa et unique avec des détails et des détails de lore... un intérieur high tech, corrompu avec
des traces de bataille et de vraie tech"). Three 4 m bays of a corridor wall, modelled, no texture (a handful of flat
PBR materials): as built, after the crew's fight, and taken by the mimic's matter. A concept to judge the level of
detail and the three states, not a game asset yet. Run:
  Blender --background --factory-startup --python tools/base-kit/concept-wall-bays.py -- <out prefix>
Blender axes here: X along the wall, Z up, the wall's face at Y = 0 looking toward -Y (the corridor).
"""
import bpy, math, random, sys
from mathutils import Vector, Euler

OUT = sys.argv[sys.argv.index('--') + 1]
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
BAY = 4.0
TOP = 3.2


def mat(name, color, metallic=0.0, roughness=0.5, emission=None, glow=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1)
        bsdf.inputs['Emission Strength'].default_value = glow
    return m


PANEL = mat('Panel', (0.2, 0.24, 0.32), 0.45, 0.4)
PANEL_B = mat('Panel dark', (0.07, 0.085, 0.12), 0.5, 0.42)
STEEL = mat('Dark steel', (0.03, 0.033, 0.042), 0.7, 0.35)
INNER = mat('Inner wall', (0.035, 0.035, 0.04), 0.2, 0.7)
RUBBER = mat('Rubber', (0.02, 0.02, 0.022), 0.0, 0.6)
CABLE_O = mat('Cable orange', (0.8, 0.28, 0.04), 0.0, 0.5)
CABLE_G = mat('Cable grey', (0.42, 0.44, 0.46), 0.2, 0.5)
PIPE = mat('Pipe', (0.3, 0.32, 0.35), 0.85, 0.3)
AMBER = mat('Hazard', (0.9, 0.55, 0.05), 0.1, 0.5)
WHITE = mat('Label', (0.88, 0.88, 0.85), 0.0, 0.6)
CYAN = mat('Cyan light', (0.2, 0.75, 0.9), 0.0, 0.3, (0.3, 0.9, 1.0), 6.0)
CYAN_DIM = mat('Screen', (0.03, 0.12, 0.16), 0.0, 0.3, (0.15, 0.7, 0.9), 2.0)
LED_G = mat('Led green', (0.1, 0.8, 0.3), 0.0, 0.3, (0.2, 1.0, 0.4), 8.0)
LED_A = mat('Led amber', (0.9, 0.5, 0.05), 0.0, 0.3, (1.0, 0.55, 0.1), 8.0)
RED = mat('Alert', (0.5, 0.03, 0.02), 0.0, 0.3, (1.0, 0.12, 0.06), 5.0)
DEAD = mat('Dead light', (0.05, 0.07, 0.08), 0.1, 0.4)
SOOT = mat('Soot', (0.008, 0.008, 0.008), 0.0, 0.95)
SPARK = mat('Spark', (1, 0.8, 0.4), 0.0, 0.3, (1.0, 0.75, 0.3), 30.0)
MIMIC = mat('Mimic matter', (0.01, 0.01, 0.014), 0.35, 0.28)
MAGENTA = mat('Infection', (0.4, 0.02, 0.25), 0.0, 0.3, (1.0, 0.1, 0.62), 7.0)
DECK = mat('Deck', (0.05, 0.055, 0.07), 0.6, 0.4)
DECK_B = mat('Deck plate', (0.08, 0.09, 0.115), 0.6, 0.38)


def box(cx, cy, cz, sx, sy, sz, m, bevel=0.008, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    o = bpy.context.object
    o.scale = (sx, sy, sz)
    if rot:
        o.rotation_euler = Euler(rot)
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = min(bevel, sx / 3, sy / 3, sz / 3)
        mod.segments = 2
    o.data.materials.append(m)
    return o


def cyl(cx, cy, cz, radius, length, m, axis='X', vertices=16):
    rot = {'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0), 'Z': (0, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=length, vertices=vertices, location=(cx, cy, cz), rotation=rot)
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    return o


def sphere(at, radius, m=MIMIC):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=at, segments=18, ring_count=10)
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    return o


def tube(points, radius, m):
    """A hanging cable through `points`."""
    curve = bpy.data.curves.new('cable', 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 3
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for bp, p in zip(spline.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('cable', curve)
    scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def bolts(cx, cz, w, h, y, r=0.012):
    for dx in (-w / 2, w / 2):
        for dz in (-h / 2, h / 2):
            cyl(cx + dx, y, cz + dz, r, 0.012, STEEL, 'Y', 8)


def panel(x0, x1, z0, z1, m=PANEL, lift=0.0, tilt=None, missing=False):
    """A wall panel: a bevelled plate, a raised inner field, a bolt in each corner."""
    cx, cz, w, h = (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0
    if missing:
        return
    rot = tilt
    box(cx, -0.03 - lift, cz, w, 0.05, h, m, 0.012, rot)
    if not tilt:
        box(cx, -0.06 - lift, cz, w - 0.16, 0.012, h - 0.16, m, 0.006)
        bolts(cx, cz, w - 0.07, h - 0.07, -0.06 - lift)


def grille(cx, cz, w, h, y=-0.07):
    box(cx, y, cz, w, 0.02, h, STEEL, 0.004)
    n = int(h / 0.035)
    for i in range(n):
        box(cx, y - 0.014, cz - h / 2 + 0.03 + i * (h - 0.06) / max(1, n - 1), w - 0.05, 0.02, 0.012, PANEL_B, 0.002, (math.radians(25), 0, 0))


def terminal(cx, cz, screen):
    box(cx, -0.085, cz, 0.62, 0.05, 0.44, STEEL, 0.01)
    box(cx, -0.112, cz + 0.02, 0.54, 0.006, 0.32, screen, 0)
    box(cx, -0.1, cz - 0.3, 0.4, 0.05, 0.1, STEEL, 0.008, (math.radians(-25), 0, 0))
    for i in range(5):
        box(cx - 0.14 + i * 0.07, -0.128, cz - 0.31, 0.045, 0.012, 0.03, PANEL, 0.003, (math.radians(-25), 0, 0))


def junction(cx, cz, leds, open_lid=False):
    box(cx, -0.075, cz, 0.36, 0.11, 0.3, PANEL_B, 0.01)
    if open_lid:
        box(cx + 0.26, -0.2, cz, 0.34, 0.012, 0.28, PANEL_B, 0.004, (0, 0, math.radians(-70)))
        box(cx, -0.125, cz, 0.3, 0.01, 0.24, INNER, 0)
    else:
        box(cx, -0.135, cz, 0.32, 0.012, 0.26, PANEL, 0.006)
        box(cx + 0.11, -0.146, cz - 0.08, 0.07, 0.006, 0.035, WHITE, 0.002)
    for i, led in enumerate(leds):
        cyl(cx - 0.1 + i * 0.05, -0.145, cz + 0.09, 0.011, 0.012, led, 'Y', 10)
    cyl(cx, -0.06, cz - 0.42, 0.022, 0.55, STEEL, 'Z', 10)


def bay(x, state):
    """One bay of the wall; `state`: 'intact', 'battle', 'taken'."""
    battle, taken = state == 'battle', state == 'taken'
    # The wall behind everything, the plinth, the cornice, the rib at the bay's start.
    box(x + BAY / 2, 0.1, TOP / 2, BAY, 0.2, TOP, INNER, 0)
    box(x + BAY / 2, -0.05, 0.17, BAY, 0.14, 0.34, STEEL, 0.015)
    box(x + BAY / 2, -0.125, 0.3, BAY - 0.4, 0.012, 0.025, CYAN if not battle else DEAD, 0)
    box(x + BAY / 2, -0.06, TOP - 0.09, BAY, 0.16, 0.18, STEEL, 0.015)
    box(x, -0.1, TOP / 2, 0.3, 0.24, TOP, STEEL, 0.02)
    for z in (0.6, 1.6, 2.6):
        box(x, -0.225, z, 0.22, 0.014, 0.3, PANEL_B, 0.006)
        bolts(x, z, 0.15, 0.22, -0.236, 0.014)
    # Lower panels: a grille on the left one, a hazard plate on the right one.
    lz0, lz1 = 0.4, 1.24
    panel(x + 0.22, x + 2.05, lz0, lz1, lift=0.012 if taken else 0)
    grille(x + 1.13, 0.82, 1.1, 0.36)
    if battle:
        # The right panel is off: the studs and the lines behind it, the plate on the floor against the wall.
        for sx in (2.5, 3.1, 3.7):
            box(x + sx, -0.02, 0.82, 0.05, 0.05, 0.84, STEEL, 0.004)
        for i, (z, m, r) in enumerate(((1.1, CABLE_O, 0.016), (0.95, RUBBER, 0.022), (0.6, CABLE_G, 0.014))):
            cyl(x + 3.0, -0.03, z, r, 1.7, m)
        tube([Vector((x + 2.6, -0.04, 1.1)), Vector((x + 2.8, -0.22, 0.75)), Vector((x + 3.05, -0.3, 0.32)), Vector((x + 3.3, -0.36, 0.05))], 0.016, CABLE_O)
        tube([Vector((x + 3.5, -0.04, 0.95)), Vector((x + 3.42, -0.2, 0.6)), Vector((x + 3.55, -0.18, 0.4))], 0.022, RUBBER)
        sphere(Vector((x + 3.55, -0.18, 0.38)), 0.02, SPARK)
        panel(x + 2.15, x + 3.82, 0.0, 0.84, tilt=(math.radians(-68), 0, math.radians(8)))
    else:
        panel(x + 2.15, x + 3.82, lz0, lz1, lift=0.03 if taken else 0, tilt=(math.radians(4), 0, math.radians(-2)) if taken else None)
        if not taken:
            for i in range(6):
                box(x + 2.6 + i * 0.13, -0.075, 0.55, 0.07, 0.006, 0.09, AMBER if i % 2 == 0 else STEEL, 0, (0, math.radians(30), 0))
    # The service channel: three lines in clamps, a junction box.
    cz = 1.52
    for z, m, r in ((cz + 0.13, RUBBER, 0.026), (cz + 0.02, CABLE_O, 0.018), (cz - 0.1, CABLE_G, 0.03)):
        cyl(x + BAY / 2, -0.05, z, r, BAY - 0.3, m)
    for cxk in (0.7, 1.7, 2.7, 3.7):
        box(x + cxk, -0.06, cz, 0.05, 0.1, 0.42, STEEL, 0.006)
    junction(x + 1.2, cz + 0.02, (LED_G, LED_G, CYAN) if not battle and not taken else (RED, DEAD, DEAD) if battle else (MAGENTA, MAGENTA, RED), open_lid=battle)
    box(x + BAY / 2, -0.045, cz + 0.27, BAY - 0.3, 0.09, 0.05, STEEL, 0.01)
    box(x + BAY / 2, -0.045, cz - 0.27, BAY - 0.3, 0.09, 0.05, STEEL, 0.01)
    # Upper panels: a terminal on the wide one, a hatch on the other.
    uz0, uz1 = 1.86, 2.5
    panel(x + 0.22, x + 2.5, uz0, uz1)
    terminal(x + 1.75, 2.2, CYAN_DIM if state == 'intact' else RED if battle else MAGENTA)
    panel(x + 2.6, x + 3.82, uz0, uz1, m=PANEL_B)
    box(x + 3.2, -0.075, 2.18, 0.7, 0.012, 0.42, PANEL, 0.03)
    box(x + 3.2, -0.1, 2.05, 0.28, 0.025, 0.03, STEEL, 0.008)
    box(x + 3.2, -0.083, 2.3, 0.22, 0.006, 0.06, WHITE, 0.002)
    # The light band in its frame.
    box(x + BAY / 2, -0.04, 2.66, BAY - 0.3, 0.07, 0.2, STEEL, 0.012)
    if battle:
        box(x + 1.0, -0.078, 2.66, 1.6, 0.012, 0.11, CYAN, 0)
        box(x + 2.5, -0.078, 2.66, 1.3, 0.012, 0.11, DEAD, 0)
        box(x + 3.55, -0.14, 2.56, 0.6, 0.012, 0.11, DEAD, 0, (math.radians(10), math.radians(22), 0))
    else:
        box(x + BAY / 2, -0.078, 2.66, BAY - 0.5, 0.012, 0.11, MAGENTA if taken else CYAN, 0)
    # Two pipes under the cornice, flanges and brackets.
    for (z, r, y) in ((2.93, 0.055, -0.2), (2.9, 0.035, -0.32)):
        cyl(x + BAY / 2, y, z, r, BAY, PIPE)
        for fx in (0.5, 2.5):
            cyl(x + fx, y, z, r + 0.02, 0.05, STEEL)
    for bx in (1.5, 3.5):
        box(x + bx, -0.2, 3.02, 0.05, 0.3, 0.08, STEEL, 0.006)
    # The deck in front: plates, a grate along the wall.
    for i in range(4):
        for j in range(3):
            box(x + 0.5 + i, -0.7 - j * 1.0 - 0.3, -0.02, 0.97, 0.97, 0.04, DECK_B if (i + j) % 2 else DECK, 0.012)
    box(x + BAY / 2, -0.33, -0.02, BAY, 0.34, 0.04, STEEL, 0.006)
    for i in range(int(BAY / 0.08)):
        box(x + 0.04 + i * 0.08, -0.33, 0.003, 0.03, 0.28, 0.012, PANEL_B, 0)

    if battle:
        # The fight: scorch on the wall, a line of rounds across the upper panel, a crate pulled across as cover.
        # A burn with no clean edge: many small patches thinning out from its heart, and soot drawn upward.
        for i in range(90):
            a, d = random.uniform(0, 6.283), abs(random.gauss(0, 0.26))
            r = max(0.015, 0.16 * (1 - min(1, d / 0.75)) * random.uniform(0.5, 1))
            cyl(x + 1.05 + math.cos(a) * d, -0.092 - random.uniform(0, 0.002), 0.95 + math.sin(a) * d * 0.9 + d * 0.5, r, 0.003, SOOT, 'Y', 12)
        for i in range(10):
            sx = x + 0.75 + random.uniform(0, 0.6)
            box(sx, -0.092, 1.45 + random.uniform(0, 0.25), random.uniform(0.02, 0.05), 0.003, random.uniform(0.25, 0.6), SOOT, 0)
        for i in range(9):
            px, pz = x + 0.5 + i * 0.2 + random.uniform(-0.04, 0.04), 2.05 + i * 0.045 + random.uniform(-0.05, 0.05)
            cyl(px, -0.074, pz, 0.03, 0.004, SOOT, 'Y', 10)
            cyl(px, -0.077, pz, 0.011, 0.006, INNER, 'Y', 8)
        box(x + 1.3, -1.25, 0.32, 1.0, 0.7, 0.62, AMBER, 0.02, (0, 0, math.radians(18)))
        box(x + 1.3, -1.25, 0.32, 1.04, 0.2, 0.66, STEEL, 0.015, (0, 0, math.radians(18)))
        for i in range(7):
            box(x + 2.4 + random.uniform(0, 1.2), -0.5 - random.uniform(0, 0.5), 0.02, random.uniform(0.04, 0.12), random.uniform(0.04, 0.1), 0.025, PANEL_B, 0.003, (0, 0, random.uniform(0, 3)))
    if taken:
        # The mimic's matter: out of the grille and the channel, strung along the lines like beads, up to the light.
        for (cxk, czk, n, big, sp, up) in ((1.13, 0.75, 34, 0.26, 0.42, 0.34), (2.9, 1.5, 26, 0.2, 0.5, 0.3), (0.6, 0.06, 16, 0.3, 0.35, 0.12)):
            for i in range(n):
                dx, dz = random.gauss(0, sp), random.gauss(0, up)
                far = min(1, math.hypot(dx / sp, dz / up) / 2.2)
                r = big * (1 - 0.75 * far) * random.uniform(0.55, 1)
                sphere(Vector((x + cxk + dx, -0.06 - r * random.uniform(0.3, 0.9), max(r * 0.8, czk + dz))), r, MAGENTA if random.random() < 0.04 else MIMIC)
        for i in range(34):
            t = i / 33
            sphere(Vector((x + 0.3 + t * 3.5, -0.085, 1.54 + 0.13 * math.sin(t * 9) * (1 - t * 0.3))), 0.035 + 0.03 * abs(math.sin(i * 1.7)))
        for i in range(12):
            t = i / 11
            sphere(Vector((x + 2.95 + 0.25 * math.sin(t * 5), -0.1, 1.7 + t * 0.95)), 0.07 - 0.035 * t)


for k, state in enumerate(('intact', 'battle', 'taken')):
    bay(k * BAY, state)
box(3 * BAY, -0.1, TOP / 2, 0.3, 0.24, TOP, STEEL, 0.02)
# The deck beyond, and a 1.8 m figure for scale.
box(6, -5.2, -0.03, 12, 3, 0.04, DECK, 0)
cyl(12.7, -0.9, 0.9, 0.2, 1.8, CABLE_G, 'Z', 16)

world = bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.05, 0.06, 0.09, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.35
for (loc, energy, size, color) in (((6, -4.5, 4.4), 900, 10, (0.8, 0.88, 1)), ((2, -2.6, 2.4), 160, 2.5, (0.6, 0.9, 1)), ((6, -2.6, 2.2), 110, 2.5, (1, 0.5, 0.4)), ((10, -2.6, 2.4), 170, 2.5, (1, 0.35, 0.8))):
    bpy.ops.object.light_add(type='AREA', location=loc)
    light = bpy.context.object
    light.data.energy, light.data.size, light.data.color = energy, size, color
    light.rotation_euler = (Vector((6, 0, 1.4)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue
try:
    scene.eevee.use_raytracing = True
except AttributeError:
    pass
scene.view_settings.view_transform = 'AgX'
try:
    scene.view_settings.look = 'AgX - Medium High Contrast'
except TypeError:
    pass
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam


def shot(name, location, target, lens, size=(1600, 700)):
    cam.location = location
    cam.rotation_euler = (Vector(target) - Vector(location)).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = f'{OUT}_{name}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name)


shot('three', (6.2, -7.6, 1.75), (6.2, 0, 1.45), 20)
shot('intact', (2.4, -3.3, 1.6), (2.0, 0, 1.5), 24, (1000, 800))
shot('battle', (6.4, -3.3, 1.6), (6.0, 0, 1.45), 24, (1000, 800))
shot('taken', (10.4, -3.3, 1.6), (10.0, 0, 1.45), 24, (1000, 800))
tris = sum(len(p.vertices) - 2 for o in scene.objects if o.type == 'MESH' for p in o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons)
print('TRIANGLES with bevels', tris, 'objects', len(scene.objects))
