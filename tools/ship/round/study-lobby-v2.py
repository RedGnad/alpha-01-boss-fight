"""The lobby's second study, with what the first one left out (founder, 27 Nov, of the frame as built: "c'est encore
un peu faible pour ce qui est du lobby, où tu n'as pas du tout pris en compte les hublots dans tes calculs donc là
on a des trucs qui passent devant et les fenêtres vers l'extérieur sont pas réfléchies dans l'architecture... tu as
pas top intégré les capsules dans la DA, tu as bien mis une colonne glow mais qui dépasse à l'intérieur de la
capsule"). Everything that stands in the lobby is in the boxes this time, at its real place and size:
- the eight windows of the wall (build-polar-shell.py, LOBBY_PORTS: 4.6 m by 2.6 m, their middle 2.8 m up, every 35
  degrees from 147.5 to 32.5 round the south);
- the three class capsules at their model's size (lab_capsule_door_ship.glb: 3.6 m across, 5.2 m to its top);
- the airlock's opening (4.4 m by 3 m) and the warning sign over it (3.2 m by 1 m, its middle 3.95 m up).
`built`: the frame as deployed on 27 Nov, a buttress every 22.5 degrees whatever stands there, the capsules under
arms on masts. `bays`: the proposal. The wall is cut into bays by its windows (a bay: "the space between
architectural elements"): a pier between two windows, the dome's ribs moved onto the piers, and each window a bay of
its own, a beam over it from pier to pier and a ledge under it. The capsules hang from the building without anything
crossing a window: a crown of steel hung from the dome's ribs above them, a short coupling from it to each capsule's
top, and on the deck a channel from each capsule to the pier behind it.
  Blender --background --factory-startup --python tools/ship/round/study-lobby-v2.py -- <out dir>
"""
import math
import os
import sys

import bpy
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, colour):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*colour, 1)
    return m


FRAME, FILL, DECK, INLAY, LIGHT, HERO, SPACE, SIGN = (material(n, c) for n, c in (
    ('Frame', (0.13, 0.14, 0.17)), ('Fill', (0.62, 0.64, 0.68)), ('Deck', (0.44, 0.45, 0.5)), ('Inlay', (0.2, 0.21, 0.25)),
    ('Light', (0.25, 0.85, 1.0)), ('Hero', (1.0, 0.5, 0.1)), ('Space', (0.03, 0.05, 0.12)), ('Sign', (0.95, 0.75, 0.1))))
CLASS = [material(n, c) for n, c in (('Bulwark', (0.15, 0.4, 1.0)), ('Shooter', (1.0, 0.45, 0.1)), ('Medic', (0.2, 0.85, 0.4)))]
made = []


def keep(obj, mat):
    obj.data.materials.append(mat)
    made.append(obj)
    return obj


def box(centre, size, mat, turn=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centre, rotation=(0, 0, turn))
    obj = bpy.context.object
    obj.scale = size
    return keep(obj, mat)


def cylinder(centre, radius, height, mat, sides=24, top=None):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=radius if top is None else top, depth=height, location=centre)
    return keep(bpy.context.object, mat)


def beam(a, b, width, depth, mat):
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2)
    obj = bpy.context.object
    obj.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    obj.scale = (width, depth, (b - a).length)
    return keep(obj, mat)


# The lobby's own frame of reference here: its middle at the origin, x east, y north (toward the base), z up. An
# angle t is the shell generator's: a point of the wall at (A cos t, B sin t), 90 degrees the airlock's end.
A, B, WALL, DOME = 16.0, 13.0, 6.0, 13.0
WINDOWS = (147.5, 182.5, 217.5, 252.5, 287.5, 322.5, 357.5, 32.5)
PIERS = (130, 165, 200, 235, 270, 305, 340, 15, 50)
CAPSULES = ((-8.5, 1.0, 42), (0.0, -2.0, 0), (8.5, 1.0, -42))
GATE_W, GATE_H = 4.4, 3.0


def wall(t, inset=0.0, z=0.0):
    a = math.radians(t)
    return Vector(((A - inset) * math.cos(a), (B - inset) * math.sin(a), z))


def tangent(t):
    a = math.radians(t)
    return Vector((-A * math.sin(a), B * math.cos(a), 0)).normalized()


def on_dome(t, k):
    a = math.radians(t)
    return Vector((A * math.cos(a) * math.cos(k * math.pi / 2), B * math.sin(a) * math.cos(k * math.pi / 2), WALL + (DOME - WALL) * math.sin(k * math.pi / 2)))


def shell(ribs, rib_width, rib_depth):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1, depth=0.2, location=(0, 0, -0.1))
    floor = keep(bpy.context.object, DECK)
    floor.scale = (A + 0.4, B + 0.4, 1)
    for n in range(120):
        t0, t1 = n * 3, (n + 1) * 3
        p0, p1 = wall(t0, -0.2), wall(t1, -0.2)
        mid = (p0 + p1) / 2
        gate = abs(mid.x) < GATE_W / 2 + 0.2 and mid.y > 0
        box((mid.x, mid.y, (WALL + GATE_H) / 2 if gate else WALL / 2), ((p1 - p0).length + 0.02, 0.4, WALL - GATE_H if gate else WALL), FILL, math.atan2(p1.y - p0.y, p1.x - p0.x))
    for t in ribs:
        points = [on_dome(t, 0.9 * j / 10) for j in range(11)]
        for a, b in zip(points, points[1:]):
            beam(a, b, rib_width, rib_depth, FRAME)
    crown = [on_dome(a, 0.9) for a in range(0, 361, 15)]
    for a, b in zip(crown, crown[1:]):
        beam(a, b, 0.2, 0.2, FRAME)
    # The windows, as dark panes in a lit frame on the wall's face.
    for t in WINDOWS:
        at, tg = wall(t, 0.18, 2.8), tangent(t)
        turn = math.atan2(tg.y, tg.x)
        box(tuple(at), (4.6, 0.1, 2.6), SPACE, turn)
        for dz in (-1.36, 1.36):
            box((at.x, at.y, at.z + dz), (4.7, 0.14, 0.1), LIGHT, turn)
        for side in (-1, 1):
            edge = at + tg * side * 2.33
            box(tuple(edge), (0.1, 0.14, 2.7), LIGHT, turn)
    # The airlock's sign.
    box((0, B - 0.5, 3.95), (3.2, 0.1, 1.0), SIGN)


def capsule(x, y, mat):
    cylinder((x, y, 0.12), 1.78, 0.24, INLAY)
    cylinder((x, y, 2.2), 1.45, 4.0, FILL)
    cylinder((x, y, 4.5), 1.45, 0.6, FRAME, top=0.9)
    cylinder((x, y, 5.0), 0.5, 0.44, FRAME)
    cylinder((x, y, 2.2), 1.47, 0.14, mat)


def people():
    box((1.6, 6.0, 0.9), (0.5, 0.35, 1.8), HERO)
    box((-5.5, 3.5, 0.9), (0.5, 0.35, 1.8), HERO)


def ring_beam():
    for z in (WALL - 0.7, WALL - 0.05):
        loop = [wall(a, 0.5, z) for a in range(0, 361, 6)]
        for a, b in zip(loop, loop[1:]):
            beam(a, b, 0.55, 0.55, FRAME)


def gate():
    y = B - 1.3
    for side in (1, -1):
        box((side * (GATE_W / 2 + 0.75), y + 0.3, 2.9), (1.1, 1.5, 5.8), FRAME)
    box((0, y, 5.2), (GATE_W + 3.4, 1.9, 0.85), FRAME)


def lobby_built():
    """As deployed on 27 Nov."""
    shell([n * 22.5 for n in range(16)], 0.4, 0.3)
    for n in range(16):
        t = n * 22.5
        if abs(t - 90) < 20:
            continue
        beam(wall(t, 0.6, 0), wall(t, 0.5, WALL - 0.8), 0.6, 0.9, FRAME)
    ring_beam()
    gate()
    heads = []
    for (x, y, rot), mat in zip(CAPSULES, CLASS):
        front = Vector((math.sin(math.radians(rot)), math.cos(math.radians(rot)), 0))
        foot = Vector((x, y, 0)) - front * 2.5
        beam((foot.x, foot.y, 0), (foot.x, foot.y, 5.5), 0.68, 0.68, FRAME)
        beam((foot.x, foot.y, 5.35), (x, y, 5.5), 0.5, 0.6, FRAME)
        beam((x, y, 5.2), (x, y, 3.5), 0.12, 0.12, LIGHT)
        heads.append(Vector((foot.x, foot.y, 5.35)))
        capsule(x, y, mat)
    for a, b in zip(heads, heads[1:]):
        beam(a, b, 0.3, 0.4, FRAME)
    people()


def lobby_bays():
    """The proposal: the wall in bays, a window a bay; the capsules hung from the dome."""
    gate_piers = (79.5, 100.5)
    shell(list(PIERS) + list(gate_piers), 0.45, 0.34)
    for t in PIERS:
        beam(wall(t, 0.55, 0), wall(t, 0.45, WALL - 0.8), 0.9, 0.8, FRAME)
        beam(wall(t, 0.98, 1.0), wall(t, 0.98, 3.0), 0.12, 0.05, LIGHT)
    ring_beam()
    # Each window a bay: a beam over it from pier to pier, a ledge under it.
    for t in WINDOWS:
        left, right = wall(t - 13.5, 0.55, 4.75), wall(t + 13.5, 0.55, 4.75)
        beam(left, right, 0.5, 0.42, FRAME)
        low0, low1 = wall(t - 13.5, 0.6, 0.95), wall(t + 13.5, 0.6, 0.95)
        beam(low0, low1, 0.9, 0.24, FRAME)
        beam(wall(t - 13.5, 0.6, 0.45), wall(t + 13.5, 0.6, 0.45), 0.7, 0.9, INLAY)
        beam(wall(t - 12.5, 1.03, 1.02), wall(t + 12.5, 1.03, 1.02), 0.06, 0.05, LIGHT)
    gate()
    # The crown hung from the dome over the three capsules, a short coupling down to each one's top.
    crown_z = 6.35
    centre = Vector((0, 9.0, 0))
    arc = []
    for k in range(-12, 13):
        a = math.radians(k * 4.6)
        arc.append(Vector((centre.x + 12.6 * math.sin(a), centre.y - 12.6 * math.cos(a), crown_z)))
    for a, b in zip(arc, arc[1:]):
        beam(a, b, 0.5, 0.36, FRAME)
        beam(a - Vector((0, 0, 0.2)), b - Vector((0, 0, 0.2)), 0.1, 0.05, LIGHT)
    for k in (0, 6, 12, 18, 24):
        p = arc[k]
        up = max((on_dome(t, 0.42) for t in range(180, 361, 5)), key=lambda q: -(Vector((q.x, q.y, 0)) - Vector((p.x, p.y, 0))).length)
        beam(p, up, 0.1, 0.1, FRAME)
    for (x, y, rot), mat in zip(CAPSULES, CLASS):
        near = min(arc, key=lambda q: (Vector((q.x, q.y, 0)) - Vector((x, y, 0))).length)
        beam(near, (x, y, 5.9), 0.34, 0.3, FRAME)
        cylinder((x, y, 5.55), 0.62, 0.66, FRAME, 12)
        cylinder((x, y, 5.5), 0.66, 0.1, mat, 12)
        capsule(x, y, mat)
        # The channel on the deck from the capsule to the pier behind it, in the class's colour.
        back = min(PIERS, key=lambda t: (wall(t, 1.0) - Vector((x, y, 0))).length)
        target = wall(back, 1.1, 0.008)
        beam((x, y, 0.008), tuple(target), 0.012, 0.8, INLAY)
        beam((x, y, 0.012), tuple(target), 0.012, 0.14, mat)
    box((0, (B - 2.8 + CAPSULES[1][1] + 2.2) / 2, 0.006), (1.6, B - 2.8 - CAPSULES[1][1] - 2.2, 0.012), FILL)
    people()


camera = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
scene.collection.objects.link(camera)
scene.camera = camera
scene.render.engine = 'BLENDER_WORKBENCH'
shading = scene.display.shading
shading.light = 'STUDIO'
shading.color_type = 'MATERIAL'
shading.show_cavity = True
shading.cavity_type = 'BOTH'
shading.show_shadows = True
shading.shadow_intensity = 0.3
scene.display.light_direction = (0.35, 0.45, 0.82)
scene.render.resolution_x, scene.render.resolution_y = 1000, 640
scene.world = bpy.data.worlds.new('Back')
scene.world.color = (0.02, 0.025, 0.04)
scene.view_settings.view_transform = 'Standard'


def aim(place, target, lens):
    camera.location = place
    camera.rotation_euler = (Vector(target) - Vector(place)).to_track_quat('-Z', 'Y').to_euler()
    camera.data.lens = lens
    camera.data.clip_start = 0.1
    camera.data.clip_end = 200


SHOTS = (('arrive', (0.6, 10.2, 1.7), (-0.4, -2.0, 3.4), 14), ('side', (9.5, 7.5, 1.7), (-9.0, -5.5, 3.2), 14), ('gate', (-3.8, -0.6, 1.7), (0.4, 12.0, 4.0), 15))
for state, build in (('built', lobby_built), ('bays', lobby_bays)):
    build()
    for view, place, target, lens in SHOTS:
        aim(place, target, lens)
        scene.render.filepath = os.path.join(os.path.abspath(OUT), f'lobby-{state}-{view}.png')
        bpy.ops.render.render(write_still=True)
    for obj in made:
        bpy.data.objects.remove(obj, do_unlink=True)
    made.clear()
print('study rendered in', OUT)
