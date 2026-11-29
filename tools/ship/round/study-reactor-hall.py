"""A grey-box study of the reactor hall, to look at before any model (founder, 27 Nov: "ça manque d'architecture dans
le sens où on a juste empilé les panneaux métalliques et les hublots pour construire la map, et aussi on voit des
[piliers] qui soutiennent rien... une vraie réflexion sur ce qui fait une arène de boss ou une map unique et
travaillée"; the direction he gave his go to: a frame the whole base hangs on, the reactor hall first).

Two halls in plain boxes, at the hall's real measures (round2-plan.json: 16 m to the wall, 6 m walls, the dome's top at
11 m, doors north and south 6.4 m wide and 4 m high, four pillars 10 m out, the platform 5.85 m across its radius and
0.39 m high): `now`, the hall as built (build-polar-shell.py), and `frame`, the proposal:
- the dome stands on a ring beam, the ring beam on sixteen buttresses down the wall, one under each rib; the wall
  between two buttresses is a bay of infill, with a service rail;
- the four pillars are the legs of the reactor's cradle: from each an arm rises to a ring that holds the core over
  the platform (the core still hangs, nothing of it on the floor: founder, 20 Nov), and a tie runs back to the ring
  beam;
- a narrow gallery runs on the ring beam, above the heads;
- each door is a deep portal, low before the tall hall;
- the deck is drawn: a band from door to door, a ring through the four legs, a channel from each leg to the
  platform, all flush (nothing new to walk into).
Dark is what carries, light is what fills, cyan is light. An orange post is a hero (1.8 m), the magenta ball the boss.
Each hall is rendered from four places: a hero's eye at the south door, a camera above the play, a cut through the
middle, the plan. Run from the scene root:
  Blender --background --factory-startup --python tools/ship/round/study-reactor-hall.py -- <out dir>
"""
import math
import os
import sys

import bpy
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
os.makedirs(OUT, exist_ok=True)
R, WALL, TOP, DOOR_W, DOOR_H = 16.0, 6.0, 11.0, 6.4, 4.0
PILLAR_R, PLATFORM_R, PLATFORM_H = 10.0, 5.85, 0.39
CAP = TOP - WALL
SPHERE_R = (R * R + CAP * CAP) / (2 * CAP)
SPHERE_Z = TOP - SPHERE_R

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, colour):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*colour, 1)
    return m


FRAME, FILL, DECK, INLAY, LIGHT, GLASS, HERO, BOSS = (material(n, c) for n, c in (
    ('Frame', (0.13, 0.14, 0.17)), ('Fill', (0.62, 0.64, 0.68)), ('Deck', (0.44, 0.45, 0.5)), ('Inlay', (0.2, 0.21, 0.25)),
    ('Light', (0.25, 0.85, 1.0)), ('Glass', (0.3, 0.36, 0.5)), ('Hero', (1.0, 0.5, 0.1)), ('Boss', (0.95, 0.15, 0.6))))
made = []


def keep(obj, mat, tag=''):
    obj.data.materials.append(mat)
    obj['tag'] = tag
    made.append(obj)
    return obj


def box(centre, size, mat, turn=0.0, tag=''):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centre, rotation=(0, 0, turn))
    obj = bpy.context.object
    obj.scale = size
    return keep(obj, mat, tag)


def cylinder(centre, radius, height, mat, sides=32, tag='', top=None):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=radius if top is None else top, depth=height, location=centre)
    return keep(bpy.context.object, mat, tag)


def ring(z, radius, minor, mat, tag=''):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=minor, major_segments=96, minor_segments=8, location=(0, 0, z))
    return keep(bpy.context.object, mat, tag)


def beam(a, b, width, depth, mat, tag=''):
    """A straight member from `a` to `b`."""
    a, b = Vector(a), Vector(b)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a + b) / 2)
    obj = bpy.context.object
    obj.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    obj.scale = (width, depth, (b - a).length)
    return keep(obj, mat, tag)


def polar(angle, radius, z=0.0):
    a = math.radians(angle)
    return Vector((radius * math.sin(a), radius * math.cos(a), z))


def on_dome(angle, t, inside=0.0):
    """A point of the dome, from its foot on the wall (t 0) to its top (t 1)."""
    foot = math.asin(R / SPHERE_R)
    pa = foot * (1 - t)
    return polar(angle, (SPHERE_R - inside) * math.sin(pa), SPHERE_Z + (SPHERE_R - inside) * math.cos(pa))


def in_door(angle):
    half = math.degrees(math.asin(DOOR_W / 2 / R))
    return min(abs(angle % 360), abs(angle % 360 - 360)) < half or abs(angle % 360 - 180) < half


def wall(panels, mat, thick=0.4):
    step = 360 / panels
    width = 2 * R * math.tan(math.radians(step / 2)) + 0.02
    for n in range(panels):
        angle = (n + 0.5) * step
        at = polar(angle, R + thick / 2)
        if in_door(angle):
            box((at.x, at.y, (WALL + DOOR_H) / 2), (width, thick, WALL - DOOR_H), mat, -math.radians(angle), 'wall')
        else:
            box((at.x, at.y, WALL / 2), (width, thick, WALL), mat, -math.radians(angle), 'wall')


def dome(rib_width, rib_depth):
    for n in range(16):
        angle = n * 22.5
        points = [on_dome(angle, 0.86 * j / 10, 0.1) for j in range(11)]
        for a, b in zip(points, points[1:]):
            beam(a, b, rib_width, rib_depth, FRAME, 'dome')
    for t in (0.45, 0.8):
        p = on_dome(0, t, 0.1)
        ring(p.z, math.hypot(p.x, p.y), 0.07, LIGHT, 'dome')
    top = on_dome(0, 0.86, 0.1)
    ring(top.z, math.hypot(top.x, top.y), 0.16, FRAME, 'dome')


def people():
    box((-3.2, -9.0, 0.9), (0.5, 0.35, 1.8), HERO)
    box((3.6, -7.2, 0.9), (0.5, 0.35, 1.8), HERO)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=2.0, location=(0, 0, PLATFORM_H + 2.0))
    keep(bpy.context.object, BOSS)


def hall_now():
    cylinder((0, 0, -0.1), R + 0.4, 0.2, DECK, 96)
    wall(64, FILL)
    ring(4.4, R - 0.03, 0.05, LIGHT)
    ring(WALL, R - 0.05, 0.3, FRAME)
    dome(0.22, 0.12)
    for angle in (45, 135, 225, 315):
        at = polar(angle, PILLAR_R)
        cylinder((at.x, at.y, WALL / 2), 0.6, WALL, FRAME, 24)
        cylinder((at.x, at.y, 0.2), 0.78, 0.4, FRAME, 24)
        cylinder((at.x, at.y, WALL - 0.25), 0.8, 0.5, FRAME, 24)
    cylinder((0, 0, PLATFORM_H / 2), PLATFORM_R, PLATFORM_H, INLAY, 8)
    cylinder((0, 0, (7.4 + TOP) / 2), 0.5, TOP - 7.4, LIGHT, 24, 'dome')
    for z, r in ((8.0, 1.9), (9.0, 1.5), (10.0, 1.1)):
        ring(z, r, 0.07, LIGHT, 'dome')
    people()


def hall_frame():
    cylinder((0, 0, -0.1), R + 0.4, 0.2, DECK, 96)
    # The deck's drawing, flush: door to door, a ring through the legs, a channel from each leg to the platform.
    box((0, 0, 0.005), (2.6, 2 * R, 0.01), FILL)
    for inner, outer, mat in ((PILLAR_R - 0.5, PILLAR_R + 0.5, INLAY), (PLATFORM_R + 0.9, PLATFORM_R + 1.05, LIGHT)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=outer, depth=0.012, location=(0, 0, 0.008))
        keep(bpy.context.object, mat)
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=inner, depth=0.014, location=(0, 0, 0.009))
        keep(bpy.context.object, DECK)
    box((0, 0, 0.012), (2.6, 2 * (PLATFORM_R + 0.9), 0.01), FILL)
    for angle in (45, 135, 225, 315):
        beam(polar(angle, PLATFORM_R, 0.016), polar(angle, R - 0.6, 0.016), 0.01, 0.7, INLAY)
        beam(polar(angle, PLATFORM_R, 0.02), polar(angle, R - 0.6, 0.02), 0.01, 0.12, LIGHT)
    # The wall: sixteen buttresses under the dome's ribs, the bays between them set back, a service rail across each.
    wall(64, FILL)
    for n in range(16):
        angle = n * 22.5
        if in_door(angle):
            continue
        beam(polar(angle, R - 0.75, 0), polar(angle, R - 0.3, WALL - 0.9), 0.55, 1.1, FRAME)
        beam(polar(angle, R - 0.3, WALL - 0.9), polar(angle, R - 1.0, WALL - 0.05), 0.55, 0.7, FRAME)
    ring(3.1, R - 0.12, 0.11, FRAME)
    ring(2.75, R - 0.1, 0.04, LIGHT)
    # The ring beam the dome stands on, and the gallery it carries.
    for z in (WALL - 0.75, WALL - 0.05):
        ring(z, R - 0.55, 0.3, FRAME)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=R, depth=0.12, location=(0, 0, WALL - 0.05))
    keep(bpy.context.object, FRAME, 'gallery')
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=R - 1.5, depth=0.2, location=(0, 0, WALL - 0.05))
    hole = keep(bpy.context.object, DECK, 'gallery')
    cut = made[-2].modifiers.new('Cut', 'BOOLEAN')
    cut.object = hole
    cut.operation = 'DIFFERENCE'
    hole.hide_render = True
    ring(WALL + 1.0, R - 1.5, 0.035, FRAME)
    for n in range(48):
        at = polar(n * 7.5, R - 1.5)
        beam((at.x, at.y, WALL), (at.x, at.y, WALL + 1.0), 0.04, 0.04, FRAME)
    dome(0.4, 0.3)
    # The cradle: four legs, an arm from each up to the ring that holds the core, a tie back to the ring beam.
    for angle in (45, 135, 225, 315):
        at = polar(angle, PILLAR_R)
        box((at.x, at.y, 0.3), (2.0, 2.0, 0.6), FRAME, -math.radians(angle))
        box((at.x, at.y, WALL / 2 + 0.3), (1.25, 1.25, WALL - 0.6), FRAME, -math.radians(angle))
        box((at.x, at.y, 2.2), (1.3, 0.12, 2.4), LIGHT, -math.radians(angle))
        knee = [polar(angle, PILLAR_R + (2.5 - PILLAR_R) * s, WALL + (8.4 - WALL) * math.sin(s * math.pi / 2) ** 0.8) for s in (k / 8 for k in range(9))]
        for a, b in zip(knee, knee[1:]):
            beam(a, b, 0.7, 0.9, FRAME)
        beam(polar(angle, PILLAR_R, WALL - 0.45), polar(angle, R - 0.9, WALL - 0.45), 0.45, 0.6, FRAME)
    ring(8.4, 2.5, 0.38, FRAME)
    cylinder((0, 0, 8.5), 1.75, 1.7, FRAME, 24)
    ring(8.5, 1.8, 0.14, LIGHT)
    cylinder((0, 0, 7.15), 1.1, 1.0, LIGHT, 24, top=0.25)
    cylinder((0, 0, (9.3 + TOP) / 2), 0.45, TOP - 9.3, LIGHT, 24, 'dome')
    # The platform under the core: the same size and height, two steps, its edge lit.
    cylinder((0, 0, PLATFORM_H / 2), PLATFORM_R, PLATFORM_H, INLAY, 48)
    cylinder((0, 0, PLATFORM_H / 4), PLATFORM_R + 0.45, PLATFORM_H / 2, FRAME, 48)
    ring(PLATFORM_H, PLATFORM_R - 0.25, 0.05, LIGHT)
    ring(PLATFORM_H, 1.4, 0.05, LIGHT)
    # The doors: a deep portal, low before the tall hall.
    for sign in (1, -1):
        for side in (1, -1):
            box((side * (DOOR_W / 2 + 0.55), sign * (R - 1.1), DOOR_H / 2 + 0.3), (1.1, 3.0, DOOR_H + 0.6), FRAME)
            box((side * (DOOR_W / 2 + 0.02), sign * (R - 1.1), DOOR_H / 2), (0.06, 2.4, DOOR_H - 0.6), LIGHT)
        box((0, sign * (R - 1.1), DOOR_H + 0.55), (DOOR_W + 2.2, 3.0, 1.1), FRAME)
        box((0, sign * (R - 2.4), DOOR_H + 0.1), (DOOR_W * 0.5, 0.5, 0.25), LIGHT)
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
shading.shadow_intensity = 0.35
scene.display.light_direction = (0.35, 0.45, 0.82)
scene.render.resolution_x, scene.render.resolution_y = 960, 640
scene.world = bpy.data.worlds.new('Back')
scene.world.color = (0.02, 0.025, 0.04)
scene.view_settings.view_transform = 'Standard'


def aim(place, target, lens=None, ortho=None, clip=0.1):
    camera.location = place
    camera.rotation_euler = (Vector(target) - Vector(place)).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO' if ortho else 'PERSP'
    if ortho:
        camera.data.ortho_scale = ortho
    else:
        camera.data.lens = lens
    camera.data.clip_start = clip
    camera.data.clip_end = 200


def shots(name):
    def show(hidden_tags):
        for obj in made:
            if not obj.hide_render or obj['tag'] != 'gallery':
                obj.hide_render = obj['tag'] in hidden_tags and obj['tag'] != ''
        for obj in made:
            if obj['tag'] == 'gallery' and obj.data.materials[0] is DECK:
                obj.hide_render = True
    views = (
        ('eye', lambda: aim((-0.8, -13.6, 1.7), (0.6, 0, 4.4), lens=16), ()),
        ('play', lambda: aim((2.6, -13.2, 4.9), (-0.3, 1.0, 3.2), lens=16), ()),
        ('cut', lambda: aim((-40, 0, 5.6), (0, 0, 5.6), ortho=36, clip=40), ()),
        ('plan', lambda: aim((0, 0, 60), (0, 0.001, 0), ortho=52), ('dome', 'gallery')),
    )
    for view, place, hidden in views:
        place()
        show(hidden)
        scene.render.filepath = os.path.join(os.path.abspath(OUT), f'{name}-{view}.png')
        bpy.ops.render.render(write_still=True)


for name, build in (('now', hall_now), ('frame', hall_frame)):
    build()
    shots(name)
    for obj in made:
        bpy.data.objects.remove(obj, do_unlink=True)
    made.clear()
print('study rendered in', OUT)
