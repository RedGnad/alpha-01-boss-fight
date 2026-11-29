"""Grey-box studies of the lobby and of the ring corridor, the same way as the reactor hall's (study-reactor-hall.py;
founder, 27 Nov: "toute la base doit suivre la méthode pro, et même le lobby"). Plain boxes at the real measures
(round2-plan.json: the lobby an oval 32 m by 26 m under a dome 13 m high on 6 m walls, the three class capsules, the
airlock at its north end, the spawn 2 m in front of it; the ring a corridor 6 m wide between 16 m and 22 m from the
centre, its vault springing at 3.2 m), each as built (`now`) and as proposed (`frame`).

The lobby, proposed, the dock:
- the dome's ribs land on buttresses down the wall, under a ring beam, as in the reactor hall;
- the airlock is a gate: a tall deep frame round the low opening, the end of the base's south spoke;
- each capsule hangs under an arm that stands behind it, the three arms tied by a beam: the capsules are plugged
  into the building instead of standing on its floor;
- the deck is drawn, flush: a line from the gate to the middle capsule, a crescent through the three capsules.
The ring, proposed, the spine:
- a heavy frame every 22.5 degrees, where a spoke of the base crosses it, with lighter ribs between;
- a service trunk along the reactor's side, a line down the middle of the deck.
Dark is what carries, light is what fills, cyan is light; an orange post is a hero (1.8 m).
  Blender --background --factory-startup --python tools/ship/round/study-lobby-ring.py -- <out dir>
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


FRAME, FILL, DECK, INLAY, LIGHT, HERO = (material(n, c) for n, c in (
    ('Frame', (0.13, 0.14, 0.17)), ('Fill', (0.62, 0.64, 0.68)), ('Deck', (0.44, 0.45, 0.5)), ('Inlay', (0.2, 0.21, 0.25)),
    ('Light', (0.25, 0.85, 1.0)), ('Hero', (1.0, 0.5, 0.1))))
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


def hero(x, y):
    box((x, y, 0.9), (0.5, 0.35, 1.8), HERO)


# The lobby -----------------------------------------------------------------------------------------------------------
A, B, WALL, DOME = 16.0, 13.0, 6.0, 13.0
CAPSULES = ((-8.5, 1.0), (0.0, -2.0), (8.5, 1.0))
GATE_W, GATE_H = 4.4, 4.0


def oval(angle, shrink=0.0, z=0.0):
    """A point of the lobby's wall, `angle` degrees from north, clockwise seen from above."""
    a = math.radians(angle)
    return Vector(((A - shrink) * math.sin(a), (B - shrink) * math.cos(a), z))


def on_dome(angle, t):
    """From the wall's top (t 0) to the crown (t 1)."""
    return Vector((A * math.sin(math.radians(angle)) * math.cos(t * math.pi / 2), B * math.cos(math.radians(angle)) * math.cos(t * math.pi / 2),
                   WALL + (DOME - WALL) * math.sin(t * math.pi / 2)))


def lobby_shell(rib_width, rib_depth):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1, depth=0.2, location=(0, 0, -0.1))
    floor = keep(bpy.context.object, DECK)
    floor.scale = (A + 0.4, B + 0.4, 1)
    for n in range(72):
        a0, a1 = n * 5, (n + 1) * 5
        p0, p1 = oval(a0, -0.2), oval(a1, -0.2)
        mid = (p0 + p1) / 2
        turn = math.atan2(p1.y - p0.y, p1.x - p0.x)
        gate = abs(mid.x) < GATE_W / 2 + 0.3 and mid.y > 0
        box((mid.x, mid.y, (WALL + GATE_H) / 2 if gate else WALL / 2), ((p1 - p0).length + 0.02, 0.4, WALL - GATE_H if gate else WALL), FILL, turn)
    for n in range(16):
        angle = n * 22.5
        points = [on_dome(angle, 0.9 * j / 10) for j in range(11)]
        for a, b in zip(points, points[1:]):
            beam(a, b, rib_width, rib_depth, FRAME)
    crown = [on_dome(a, 0.9) for a in range(0, 361, 15)]
    for a, b in zip(crown, crown[1:]):
        beam(a, b, 0.2, 0.2, FRAME)
    for t in (0.35, 0.65):
        loop = [on_dome(a, t) for a in range(0, 361, 10)]
        for a, b in zip(loop, loop[1:]):
            beam(a, b, 0.07, 0.07, LIGHT)


def capsule(x, y):
    cylinder((x, y, 0.15), 1.5, 0.3, INLAY)
    cylinder((x, y, 1.9), 1.2, 3.2, FILL)
    cylinder((x, y, 3.65), 1.25, 0.3, FRAME)
    cylinder((x, y, 1.9), 1.22, 0.12, LIGHT)


def lobby_now():
    lobby_shell(0.22, 0.12)
    for x, y in CAPSULES:
        capsule(x, y)
    hero(1.6, 6.0)
    hero(-5.5, 3.5)


def lobby_frame():
    lobby_shell(0.4, 0.3)
    # Buttresses under the ribs, a ring beam at the wall's top.
    for n in range(16):
        angle = n * 22.5
        if angle == 0:
            continue
        beam(oval(angle, 0.75, 0), oval(angle, 0.3, WALL - 0.8), 0.55, 1.1, FRAME)
    for z in (WALL - 0.7, WALL - 0.05):
        loop = [oval(a, 0.5, z) for a in range(0, 361, 6)]
        for a, b in zip(loop, loop[1:]):
            beam(a, b, 0.55, 0.55, FRAME)
    rail = [oval(a, 0.12, 3.1) for a in range(8, 353, 6)]
    for a, b in zip(rail, rail[1:]):
        beam(a, b, 0.16, 0.16, FRAME)
    # The gate: a tall deep frame round the airlock's low opening.
    y = B - 1.3
    for side in (1, -1):
        box((side * (GATE_W / 2 + 0.9), y, 3.9), (1.8, 3.0, 7.8), FRAME)
        box((side * (GATE_W / 2 + 0.02), y - 0.2, GATE_H / 2), (0.06, 2.4, GATE_H - 0.5), LIGHT)
        box((side * (GATE_W / 2 + 1.0), y - 1.52, 5.6), (0.5, 0.06, 2.6), LIGHT)
    box((0, y, 6.2), (GATE_W + 3.6, 3.0, 3.2), FRAME)
    box((0, y - 1.52, 4.45), (GATE_W, 0.06, 0.3), LIGHT)
    # Each capsule under an arm that stands behind it, the three arms tied by a beam.
    tops = []
    for x, cy in CAPSULES:
        out = Vector((x, cy, 0)) - Vector((0, 4.0, 0))
        out.normalize()
        foot = Vector((x, cy, 0)) + out * 2.6
        box((foot.x, foot.y, 0.3), (1.4, 1.4, 0.6), FRAME, math.atan2(out.y, out.x))
        beam((foot.x, foot.y, 0.6), (foot.x, foot.y, 5.4), 0.7, 0.7, FRAME)
        beam((foot.x, foot.y, 5.2), (x - out.x * 0.2, cy - out.y * 0.2, 5.6), 0.55, 0.7, FRAME)
        beam((x, cy, 5.5), (x, cy, 3.8), 0.16, 0.16, LIGHT)
        beam((foot.x, foot.y, 5.2), tuple(oval(math.degrees(math.atan2(foot.x / A, foot.y / B)), 0.6, WALL - 0.4)), 0.4, 0.5, FRAME)
        tops.append(Vector((foot.x, foot.y, 5.2)))
        capsule(x, cy)
    for a, b in zip(tops, tops[1:]):
        beam(a, b, 0.4, 0.5, FRAME)
    # The deck's drawing, flush.
    box((0, (B - 2.8 + CAPSULES[1][1] + 1.6) / 2, 0.006), (1.6, B - 2.8 - CAPSULES[1][1] - 1.6, 0.012), FILL)
    crescent = [Vector((x * 1.0, cy, 0.008)) for x, cy in CAPSULES]
    for a, b in zip(crescent, crescent[1:]):
        beam(a, b, 0.012, 0.9, INLAY)
    hero(1.6, 6.0)
    hero(-5.5, 3.5)


# The ring ------------------------------------------------------------------------------------------------------------
R0, R1, SPRING, CROWN = 16.0, 22.0, 3.2, 5.0


def ring_point(angle, radius, z=0.0):
    a = math.radians(angle)
    return Vector((radius * math.sin(a), radius * math.cos(a), z))


def arch(angle, inside=0.0):
    return [ring_point(angle, R0 + (R1 - R0) * k / 10, SPRING + (CROWN - SPRING - inside) * math.sin(math.pi * k / 10)) for k in range(11)]


def ring_shell():
    for n in range(-30, 30):
        a0, a1 = n * 3, (n + 1) * 3
        for radius in (R0, R1):
            p0, p1 = ring_point(a0, radius), ring_point(a1, radius)
            mid = (p0 + p1) / 2
            box((mid.x, mid.y, SPRING / 2), ((p1 - p0).length + 0.02, 0.3, SPRING), FILL, math.atan2(p1.y - p0.y, p1.x - p0.x))
        deck0, deck1 = ring_point((a0 + a1) / 2, (R0 + R1) / 2), None
        box((deck0.x, deck0.y, -0.1), (1.2, R1 - R0 + 0.4, 0.2), DECK, -math.radians((a0 + a1) / 2))
        left, right = arch(a0), arch(a1)
        for k in range(10):
            quad = (left[k] + left[k + 1] + right[k] + right[k + 1]) / 4
            if n % 8 == 4 and 3 <= k <= 6:
                continue
            beam((left[k] + right[k]) / 2 + Vector((0, 0, 0.12)), (left[k + 1] + right[k + 1]) / 2 + Vector((0, 0, 0.12)), (left[k] - right[k]).length + 0.02, 0.08, FILL)


def ring_now():
    ring_shell()
    for n in range(-7, 8):
        points = arch(n * 12, 0.05)
        for a, b in zip(points, points[1:]):
            beam(a, b, 0.2, 0.14, FRAME)
    for radius in (R0 + 0.16, R1 - 0.16):
        line = [ring_point(a, radius, 2.2) for a in range(-88, 89, 3)]
        for a, b in zip(line, line[1:]):
            beam(a, b, 0.05, 0.05, LIGHT)
    hero(-1.4, 19.2)
    p = ring_point(24, 18.4)
    hero(p.x, p.y)


def ring_frame():
    ring_shell()
    for n in range(-11, 12):
        angle = n * 7.5
        heavy = n % 3 == 0
        points = arch(angle, 0.12 if heavy else 0.05)
        for a, b in zip(points, points[1:]):
            beam(a, b, 0.6 if heavy else 0.16, 0.5 if heavy else 0.12, FRAME)
        if heavy:
            # The frame's feet down both walls, and its line across the deck.
            for radius, lean in ((R0 + 0.3, 0.35), (R1 - 0.3, -0.35)):
                beam(ring_point(angle, radius + lean, 0), ring_point(angle, radius, SPRING + 0.1), 0.6, 0.75, FRAME)
            beam(ring_point(angle, R0 + 0.4, 0.008), ring_point(angle, R1 - 0.4, 0.008), 0.5, 0.012, INLAY)
    trunk = [ring_point(a, R0 + 0.45, 2.75) for a in range(-88, 89, 3)]
    for a, b in zip(trunk, trunk[1:]):
        beam(a, b, 0.5, 0.42, FRAME)
    for radius, z in ((R0 + 0.72, 2.75), (R1 - 0.16, 2.2)):
        line = [ring_point(a, radius, z) for a in range(-88, 89, 3)]
        for a, b in zip(line, line[1:]):
            beam(a, b, 0.05, 0.05, LIGHT)
    middle = [ring_point(a, (R0 + R1) / 2, 0.01) for a in range(-88, 89, 3)]
    for a, b in zip(middle, middle[1:]):
        beam(a, b, 0.3, 0.012, FILL)
    hero(-1.4, 19.2)
    p = ring_point(24, 18.4)
    hero(p.x, p.y)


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
scene.render.resolution_x, scene.render.resolution_y = 960, 640
scene.world = bpy.data.worlds.new('Back')
scene.world.color = (0.02, 0.025, 0.04)
scene.view_settings.view_transform = 'Standard'


def aim(place, target, lens):
    camera.location = place
    camera.rotation_euler = (Vector(target) - Vector(place)).to_track_quat('-Z', 'Y').to_euler()
    camera.data.lens = lens
    camera.data.clip_start = 0.1
    camera.data.clip_end = 200


SHOTS = {
    # From the spawn, what a player sees first; then from the capsules back to the airlock.
    'lobby': (('arrive', (0.6, 9.6, 1.7), (-0.4, -2.0, 3.2), 15), ('gate', (-3.8, -0.6, 1.7), (0.4, 12.0, 4.0), 15)),
    'ring': (('along', (-4.6, 18.4, 1.7), (9.0, 16.4, 2.6), 15),),
}
for name, builds in (('lobby', (('now', lobby_now), ('frame', lobby_frame))), ('ring', (('now', ring_now), ('frame', ring_frame)))):
    for state, build in builds:
        build()
        for view, place, target, lens in SHOTS[name]:
            aim(place, target, lens)
            scene.render.filepath = os.path.join(os.path.abspath(OUT), f'{name}-{state}-{view}.png')
            bpy.ops.render.render(write_still=True)
        for obj in made:
            bpy.data.objects.remove(obj, do_unlink=True)
        made.clear()
print('study rendered in', OUT)
