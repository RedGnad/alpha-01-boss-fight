"""The Bulwark's weapon, our own model (founder, 26 Nov: "l'arme du bulwark c'est toujours un bâton nul
visuellement"; it was two cylinders made in code): a shock maul of the team Alpha-01, 0.98 m long. From the pommel
up: a ribbed rubber grip, a guard collar, a power cell with a lit window, a dark shaft carrying two lit conductor
rails, and a head of two prongs round a coil, their tips lit. The Bulwark's blue is the light (CLASS_INFO).
Modelled along Blender's +Z from the pommel at the origin, so the exported GLB runs along +Y: the scene lays it along
the hand as it did the cylinders (weapons-view.ts). A few flat materials, no texture, about 2,500 triangles.
  Blender --background --factory-startup --python tools/base-kit/build-shock-maul.py -- assets/models/weapons/shock_maul.glb [preview.png]
"""
import bpy, math, sys
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = ARGS[0]
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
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


RUBBER = mat('Maul grip', (0.02, 0.02, 0.025), 0.0, 0.7)
STEEL = mat('Maul steel', (0.1, 0.11, 0.14), 0.75, 0.35)
PLATE = mat('Maul plate', (0.45, 0.5, 0.6), 0.6, 0.35)
BLUE = mat('Maul light', (0.15, 0.4, 0.9), 0.0, 0.3, (0.3, 0.62, 1.0), 5.0)
objects = []


def cyl(z0, z1, radius, m, vertices=14, x=0.0, y=0.0, top=None):
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=radius, radius2=radius if top is None else top, depth=z1 - z0, location=(x, y, (z0 + z1) / 2))
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    objects.append(o)
    return o


def box(cx, cy, cz, sx, sy, sz, m, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    o = bpy.context.object
    o.scale = (sx, sy, sz)
    if rot:
        o.rotation_euler = rot
    o.data.materials.append(m)
    objects.append(o)
    return o


def ring(z, major, minor, m):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=18, minor_segments=6, location=(0, 0, z))
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(m)
    objects.append(o)


# Pommel and grip: ribs of rubber between two steel caps.
cyl(0.0, 0.025, 0.03, STEEL, top=0.034)
cyl(0.025, 0.235, 0.024, RUBBER)
for i in range(7):
    ring(0.045 + i * 0.028, 0.026, 0.006, RUBBER)
# Guard collar, then the power cell: a block with a lit window on two sides.
cyl(0.235, 0.26, 0.046, STEEL, top=0.04)
cyl(0.26, 0.275, 0.036, PLATE)
box(0, 0, 0.335, 0.075, 0.062, 0.12, STEEL)
for side in (-1, 1):
    box(0, side * 0.032, 0.335, 0.045, 0.006, 0.085, BLUE)
    box(side * 0.039, 0, 0.335, 0.006, 0.04, 0.1, PLATE)
cyl(0.395, 0.415, 0.034, PLATE, top=0.026)
# The shaft, its two conductor rails held by three clamps.
cyl(0.415, 0.74, 0.02, STEEL)
for side in (-1, 1):
    box(side * 0.026, 0, 0.58, 0.008, 0.012, 0.3, BLUE)
for z in (0.45, 0.58, 0.71):
    cyl(z - 0.012, z + 0.012, 0.034, PLATE, 10)
# The head: a collar, a coil of four turns, two prongs leaning in, their tips lit.
cyl(0.74, 0.77, 0.04, STEEL, top=0.046)
cyl(0.77, 0.86, 0.016, PLATE)
for i in range(4):
    ring(0.782 + i * 0.022, 0.03, 0.007, BLUE)
for side in (-1, 1):
    box(side * 0.05, 0, 0.84, 0.014, 0.03, 0.17, STEEL, (0, math.radians(-side * 9), 0))
    box(side * 0.038, 0, 0.945, 0.016, 0.024, 0.07, BLUE, (0, math.radians(-side * 9), 0))
    box(side * 0.058, 0, 0.775, 0.03, 0.034, 0.03, PLATE)

bpy.ops.object.select_all(action='DESELECT')
for o in objects:
    o.select_set(True)
bpy.context.view_layer.objects.active = objects[0]
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
bpy.ops.object.join()
maul = bpy.context.object
maul.name = 'ShockMaul'
print('TRIANGLES', sum(len(p.vertices) - 2 for p in maul.data.polygons))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_cameras=False, export_lights=False)
print('EXPORTED', OUT)

if PREVIEW:
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.08, 0.09, 0.14, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    maul.rotation_euler = (0, math.radians(72), math.radians(20))
    for loc, energy in (((1.2, -1.6, 1.4), 220), ((-1.4, -1.0, 0.6), 90)):
        bpy.ops.object.light_add(type='AREA', location=loc)
        light = bpy.context.object
        light.data.energy, light.data.size = energy, 2
        light.rotation_euler = (Vector((0.45, 0, 0.1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = (0.45, -1.5, 0.35)
    cam.rotation_euler = (Vector((0.45, 0, 0.12)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 50
    scene.render.resolution_x, scene.render.resolution_y = 1200, 500
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
