"""The mimic as the scene draws it now, next to a proposal in the same matter as the growths on the base's walls
(founder, 26 Nov: "garder l'apparence générale de notre mimic mais l'améliorer un peu... des boules qui sont attachées
un peu de manière chaotique... sans faire n'importe quoi"). Same silhouette (a core, three legs, six tentacles of
spheres); the proposal's core is a tight cluster of spheres of several sizes half sunk into one another, its glow
seen between them, small spheres at the limbs' roots and uneven sizes along the limbs. A concept: nothing in the game.
  Blender --background --factory-startup --python tools/base-kit/concept-mimic.py -- <out.png>
"""
import bpy, math, random, sys
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def mat(name, color, metallic, roughness, emission=None, glow=1.0):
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


BLACK = mat('Mimic', (0.012, 0.012, 0.016), 0.3, 0.3)
GLOW = mat('Core glow', (0.4, 0.02, 0.25), 0.0, 0.3, (1.0, 0.1, 0.62), 9.0)
FLOOR = mat('Deck', (0.12, 0.13, 0.18), 0.4, 0.45)


def sphere(at, radius, m=BLACK, squash=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=at, segments=28, ring_count=16)
    o = bpy.context.object
    o.scale = (1, 1, squash)
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)


def mimic(at, chaotic, rng):
    core = at + Vector((0, 0, 1.0))
    if chaotic:
        # The glow at the heart, hidden by a shell of spheres of several sizes sunk into one another.
        sphere(core, 0.3, GLOW)
        for i in range(34):
            d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 0.85))).normalized()
            r = rng.choice((0.3, 0.26, 0.22, 0.2, 0.16, 0.15, 0.12, 0.09))
            sphere(core + d * (0.44 - r * 0.3), r)
    else:
        sphere(core, 0.5, BLACK, 0.87)
    for leg in range(3):
        a = leg * 2.094 + 0.4
        for i in range(8):
            t = (i + 1) / 8
            r = (0.19 - i * 0.0125) * (rng.uniform(0.8, 1.2) if chaotic else 1)
            p = at + Vector((math.cos(a) * (0.4 + t * 1.0), math.sin(a) * (0.4 + t * 1.0), 0.8 - t * 0.75 + math.sin(t * math.pi) * 0.35))
            sphere(p, r)
            if chaotic and i < 2:
                sphere(p + Vector((rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), rng.uniform(0, 0.14))), r * 0.55)
    for arm in range(6):
        a = arm * 1.047
        for i in range(5):
            t = (i + 1) / 5
            r = (0.16 - i * 0.025) * (rng.uniform(0.8, 1.25) if chaotic else 1)
            p = at + Vector((math.cos(a + t * 0.3) * (0.45 + t * 0.95), math.sin(a + t * 0.3) * (0.45 + t * 0.95), 1.3 + t * 1.3))
            sphere(p, r)
            if chaotic and i == 0:
                sphere(p + Vector((rng.uniform(-0.1, 0.1), rng.uniform(-0.1, 0.1), -0.1)), r * 0.6)


mimic(Vector((-2.4, 0, 0)), False, random.Random(1))
mimic(Vector((2.4, 0, 0)), True, random.Random(8))
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
bpy.context.object.data.materials.append(FLOOR)
world = bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.1, 0.11, 0.2, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
for loc, energy, color in (((0, -6, 6), 1500, (0.85, 0.9, 1)), ((-6, 3, 3), 500, (0.6, 0.7, 1)), ((6, 3, 3), 500, (0.7, 0.6, 1))):
    bpy.ops.object.light_add(type='AREA', location=loc)
    light = bpy.context.object
    light.data.energy, light.data.size, light.data.color = energy, 6, color
    light.rotation_euler = (Vector((0, 0, 1.2)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue
scene.view_settings.view_transform = 'AgX'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0, -9.5, 2.6)
cam.rotation_euler = (Vector((0, 0, 1.35)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 35
scene.render.resolution_x, scene.render.resolution_y = 1500, 750
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('RENDERED')
