"""Concept renders of the base in another matter, next to what the scene shows now (founder, 26 Nov: the look is
"très générique", and the place is a lunar base, not a ship). The exported shell is rendered twice from the same
cameras: as it is ("now"), and restyled ("lunar"): walls of printed regolith (pale, layered, rough), a pale composite
floor, off-white structure, warm white light, the cyan kept for the base's own lights and screens, and the mimic's
matter, clusters of black spheres, where it has been. A stand-in mimic (black spheres) stands in the reactor in both, to
compare how it reads against the walls. A concept only: nothing here goes into the game. Run:
  Blender --background --factory-startup --python tools/ship/round/concept-lunar.py -- <shell.glb> <plan.json> <sky.jpg> <out prefix> now|lunar
"""
import bpy, json, math, random, sys
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
GLB, PLAN, SKY, OUT, STYLE = ARGS[0], json.load(open(ARGS[1])), ARGS[2], ARGS[3], ARGS[4]
R = PLAN['POLAR']
CX, CZ = R['centre']['x'], R['centre']['z']
RING_MID = 19
LUNAR = STYLE == 'lunar'
random.seed(7)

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


def principled(mat):
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    for node in list(nodes):
        nodes.remove(node)
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    mat.node_tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return bsdf


def regolith(mat, color, layer=0.045):
    """Printed regolith: a pale mineral laid in horizontal layers, grainy, never shiny."""
    bsdf = principled(mat)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 0.92
    geo = nodes.new('ShaderNodeNewGeometry')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(geo.outputs['Position'], sep.inputs['Vector'])
    wave = nodes.new('ShaderNodeMath')
    wave.operation = 'MULTIPLY'
    wave.inputs[1].default_value = 2 * math.pi / layer
    links.new(sep.outputs['Z'], wave.inputs[0])
    sine = nodes.new('ShaderNodeMath')
    sine.operation = 'SINE'
    links.new(wave.outputs[0], sine.inputs[0])
    noise = nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 3.0
    noise.inputs['Detail'].default_value = 6.0
    links.new(geo.outputs['Position'], noise.inputs['Vector'])
    grain = nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 90.0
    links.new(geo.outputs['Position'], grain.inputs['Vector'])
    height = nodes.new('ShaderNodeMath')
    height.operation = 'ADD'
    links.new(sine.outputs[0], height.inputs[0])
    links.new(grain.outputs['Fac'], height.inputs[1])
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.55
    bump.inputs['Distance'].default_value = 0.02
    links.new(height.outputs[0], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    ramp = nodes.new('ShaderNodeMixRGB')
    ramp.inputs['Color1'].default_value = (color[0] * 0.78, color[1] * 0.78, color[2] * 0.78, 1)
    ramp.inputs['Color2'].default_value = (*color, 1)
    links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])


def composite_floor(mat, color, tile=2.0):
    """A pale composite deck in large slabs, a thin dark joint between them."""
    bsdf = principled(mat)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 0.55
    geo = nodes.new('ShaderNodeNewGeometry')
    brick = nodes.new('ShaderNodeTexBrick')
    brick.offset = 0.0
    brick.inputs['Scale'].default_value = 1.0
    brick.inputs['Mortar Size'].default_value = 0.012
    brick.inputs['Brick Width'].default_value = tile
    brick.inputs['Row Height'].default_value = tile
    brick.inputs['Color1'].default_value = (*color, 1)
    brick.inputs['Color2'].default_value = (color[0] * 0.93, color[1] * 0.93, color[2] * 0.93, 1)
    brick.inputs['Mortar'].default_value = (0.12, 0.12, 0.13, 1)
    links.new(geo.outputs['Position'], brick.inputs['Vector'])
    links.new(brick.outputs['Color'], bsdf.inputs['Base Color'])


def plain(mat, color, metallic=0.0, roughness=0.5, emission=None, glow=1.0):
    bsdf = principled(mat)
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1)
        bsdf.inputs['Emission Strength'].default_value = glow


print('MATERIALS', sorted(m.name for m in bpy.data.materials))
if LUNAR:
    for mat in bpy.data.materials:
        name = mat.name.split('.')[0]
        if name == 'Light panels':
            regolith(mat, (0.74, 0.71, 0.66))
        elif name == 'Dark panels':
            regolith(mat, (0.5, 0.48, 0.46), layer=0.07)
        elif name == 'Deck plates':
            composite_floor(mat, (0.6, 0.61, 0.62))
        elif name == 'Dark steel':
            plain(mat, (0.86, 0.86, 0.84), metallic=0.1, roughness=0.45)

# The mimic's matter: black spheres, a few lit from within in its magenta.
BLACK = bpy.data.materials.new('Mimic matter')
plain(BLACK, (0.012, 0.012, 0.016), metallic=0.3, roughness=0.3)
EMBER = bpy.data.materials.new('Mimic ember')
plain(EMBER, (0.3, 0.02, 0.2), roughness=0.3, emission=(1.0, 0.1, 0.65), glow=6.0)


def sphere(at, radius, mat=BLACK):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=at, segments=20, ring_count=12)
    obj = bpy.context.object
    bpy.ops.object.shade_smooth()
    obj.data.materials.append(mat)
    return obj


def cluster(at, spread, up, count, big=0.5):
    """A growth of spheres around `at`: wide by `spread`, climbing by `up`, the biggest at its heart."""
    for i in range(count):
        t = random.random()
        offset = Vector((random.gauss(0, spread[0]), random.gauss(0, spread[1]), abs(random.gauss(0, up)) * (1 - t * 0.5)))
        radius = big * (0.25 + 0.75 * (1 - min(1, offset.length / (2.5 * max(spread[0], spread[1], up))))) * random.uniform(0.5, 1)
        sphere(at + offset + Vector((0, 0, radius * 0.6)), radius, EMBER if random.random() < 0.05 else BLACK)


def stand_in_mimic(at, scale=1.0):
    """The mimic as the scene draws it: a black core, three legs and six tentacles of spheres."""
    sphere(at + Vector((0, 0, scale)), 0.55 * scale)
    for leg in range(3):
        a = leg * 2.094 + 0.4
        for i in range(8):
            t = (i + 1) / 8
            sphere(at + Vector((math.cos(a) * (0.4 + t * 1.0) * scale, math.sin(a) * (0.4 + t * 1.0) * scale, (0.8 - t * 0.75 + math.sin(t * math.pi) * 0.35) * scale)), (0.19 - i * 0.0125) * scale)
    for arm in range(6):
        a = arm * 1.047
        for i in range(5):
            t = (i + 1) / 5
            sphere(at + Vector((math.cos(a + t * 0.3) * (0.45 + t * 0.95) * scale, math.sin(a + t * 0.3) * (0.45 + t * 0.95) * scale, (1.3 + t * 1.3) * scale)), (0.16 - i * 0.025) * scale)


stand_in_mimic(polar(292, 6.5, 0))
if LUNAR:
    # Where it has been: out of the reactor's core, and along the ring.
    cluster(b(CX, 0, CZ) + Vector((0, 0, 0.3)), (1.6, 1.6), 0.5, 70, 0.6)
    cluster(polar(255, RING_MID + 2.6, 0), (0.9, 0.5), 1.1, 45, 0.45)
    cluster(polar(264, RING_MID - 2.7, 0), (0.6, 0.4), 0.6, 22, 0.35)

for light in PLAN['LIGHTS']:
    bpy.ops.object.light_add(type='POINT', location=b(light['x'], 5.2, light['z']))
    bpy.context.object.data.energy = 1300 if LUNAR else 900
    bpy.context.object.data.color = (1.0, 0.95, 0.88) if LUNAR else (0.75, 0.85, 1)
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
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.view_settings.view_transform = 'AgX'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam


def shot(name, location, target, lens):
    cam.location = location
    cam.rotation_euler = (target - location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.render.filepath = f'{OUT}_{STYLE}_{name}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name)


shot('ring', polar(236, RING_MID - 0.4, 2.3), polar(262, RING_MID + 0.6, 2.2), 15)
shot('reactor', polar(270, 14.6, 2.2), b(CX, 3.2, CZ), 13)
shot('bridge', polar(118, 37.2, 2.3), polar(90, 31.5, 1.6), 15)
