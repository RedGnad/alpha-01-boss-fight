"""Renders an exported round shell (the GLB the scene loads, not the .blend) from inside, to review it before a test,
v1 or v2 (the plan says which): the ring, the reactor hall, rooms and corridors, the lobby, an aerial view without the
ceilings.
Lit like the scene: the plan's eight point lights, the Moon's sky around. Run:
  Blender --background --factory-startup --python tools/ship/round/preview-shell.py -- <shell.glb> <plan.json> <sky.jpg> <out prefix>
"""
import bpy, json, math, sys
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
GLB, PLAN, SKY, OUT = ARGS[0], json.load(open(ARGS[1])), ARGS[2], ARGS[3]
V2 = 'POLAR' in PLAN
R = PLAN['POLAR'] if V2 else PLAN['ROUND']
CX, CZ = R['centre']['x'], R['centre']['z']
RING_MID = 19 if V2 else R['ringMid']

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=GLB)
for obj in list(scene.objects):
    if obj.name.endswith('_collider'):
        obj.hide_render = True


def b(x, y, z):
    return Vector((-x, -z, y))


def polar(angle, radius, y):
    a = math.radians(angle)
    return b(CX + radius * math.cos(a), y, CZ + radius * math.sin(a))


for light in PLAN['LIGHTS']:
    bpy.ops.object.light_add(type='POINT', location=b(light['x'], 5.2, light['z']))
    bpy.context.object.data.energy = 900
    bpy.context.object.data.color = (0.75, 0.85, 1)
world = bpy.data.worlds.new('Sky')
scene.world = world
world.use_nodes = True
env = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(SKY)
world.node_tree.links.new(env.outputs['Color'], world.node_tree.nodes['Background'].inputs['Color'])
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.5

for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue
scene.render.resolution_x, scene.render.resolution_y = 960, 540
scene.view_settings.view_transform = 'AgX'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam


def shot(name, location, target, lens):
    cam.location = location
    cam.rotation_euler = (target - location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.render.filepath = f'{OUT}_{name}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name)


# The third-person camera's height, about 2.4 m, looking along the ring's curve.
shot('ring', polar(236, RING_MID - 0.4, 2.3), polar(262, RING_MID + 0.6, 2.6), 15)
shot('reactor', polar(270, 13.6 if not V2 else 14.6, 2.2), b(CX, 4.5, CZ), 13)
if V2:
    shot('gallery', polar(150, 37.0, 2.3), polar(172, 37.6, 2.4), 15)
    shot('hall', polar(208, 32.4, 2.3), polar(184, 32.2, 1.4), 16)
    shot('passage', polar(232, 23.2, 2.2), polar(232, 37, 2.6), 16)
    shot('bridge', polar(118, 37.2, 2.3), polar(90, 31.5, 1.6), 15)
    shot('engine', polar(228, 24.0, 2.3), polar(203, 27, 1.6), 15)
    if 'oval' in R:
        # The oval lobby (24 Nov): from the spawn toward the capsules, from the far end toward the airlock, from above.
        O = R['oval']
        shot('lobby', b(O['x'], 1.8, 8.0), b(O['x'], 2.6, -10), 14)
        shot('lobby_back', b(O['x'] + 6, 1.8, O['z'] - 9), b(O['x'] - 2, 4.5, 9), 14)
    else:
        shot('lobby', polar(270, 30.6, 2.3), polar(270, 38, 1.6), 15)
else:
    shot('engine', polar(212, 22.6, 2.2), polar(195, 30, 2.0), 15)
    shot('bridge', polar(112, 25, 2.2), polar(82, 29.5, 2.2), 15)
    shot('lobby', polar(270, 22.4, 2.3), polar(270, 30, 1.6), 15)
for obj in scene.objects:
    if obj.type == 'MESH' and any(key in obj.name for key in ('Ceiling', 'Glass')):
        obj.hide_render = True
k = 1.25 if V2 else 1
shot('aerial', b(CX + 30 * k, 52 * k, CZ - 44 * k), b(CX, 0, CZ - 2), 24)
if V2 and 'oval' in R:
    shot('lobby_aerial', b(R['oval']['x'] + 24, 30, R['oval']['z'] - 26), b(R['oval']['x'], 0, R['oval']['z'] + 4), 22)
