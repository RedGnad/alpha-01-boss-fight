"""Renders the round ship's concept (concept.py) in Blender, for the founder to judge the architecture before the game
is rebuilt on it: a curved, vaulted ring corridor with round skylights, a hull pierced by round portholes, the reactor
hall under a ribbed glass dome, light metal throughout (founder, 23 Nov: "j'aimais bien le métal clair d'avant").
Concept only: procedural materials, no export. Run:
  Blender --background --factory-startup --python tools/ship/round/concept-renders.py -- <sky.jpg> <out prefix>
Blender axes here: the ship's centre at the origin, +y north, z up.
"""
import bpy, math, os, sys

sys.path.insert(0, os.path.dirname(__file__))
from concept import *  # noqa: E402,F403

ARGS = sys.argv[sys.argv.index('--') + 1:]
SKY, OUT = ARGS[0], ARGS[1]
H = VAULT_SPRING + (RING_OUT - RING_IN) / 2   # wall height up to the vault's apex: 6.2 m

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def pos(angle, radius, z=0.0):
    a = math.radians(angle)
    return (radius * math.cos(a), radius * math.sin(a), z)


# Materials (procedural, for the renders) ------------------------------------------------------------------------------
def mat_panels(name, light, dark, scale, metallic=0.35, roughness=0.35):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    bsdf = n['Principled BSDF']
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    uv = n.new('ShaderNodeTexCoord')
    brick = n.new('ShaderNodeTexBrick')
    brick.offset = 0.0
    brick.inputs['Color1'].default_value = light
    brick.inputs['Color2'].default_value = tuple(c * 0.94 for c in light[:3]) + (1,)
    brick.inputs['Mortar'].default_value = dark
    brick.inputs['Scale'].default_value = scale
    brick.inputs['Mortar Size'].default_value = 0.012
    brick.inputs['Brick Width'].default_value = 1.0
    brick.inputs['Row Height'].default_value = 0.5
    l.new(uv.outputs['UV'], brick.inputs['Vector'])
    l.new(brick.outputs['Color'], bsdf.inputs['Base Color'])
    bump = n.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.25
    l.new(brick.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def mat_flat(name, color, metallic=0.3, roughness=0.4, emission=None, strength=1.0, alpha=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if emission:
        bsdf.inputs['Emission Color'].default_value = emission
        bsdf.inputs['Emission Strength'].default_value = strength
    if alpha is not None:
        bsdf.inputs['Alpha'].default_value = alpha
        try:
            m.surface_render_method = 'BLENDED'
        except AttributeError:
            m.blend_method = 'BLEND'
    return m


LIGHT_METAL = mat_panels('Light metal', (0.78, 0.8, 0.83, 1), (0.25, 0.27, 0.3, 1), 14)
DECK = mat_panels('Deck', (0.5, 0.52, 0.56, 1), (0.18, 0.19, 0.22, 1), 40, metallic=0.3, roughness=0.5)
TRIM = mat_flat('Dark trim', (0.16, 0.17, 0.2, 1), metallic=0.6, roughness=0.35)
CYAN = mat_flat('Cyan light', (0.2, 0.8, 1, 1), metallic=0, roughness=0.3, emission=(0.3, 0.9, 1, 1), strength=6)
GLASS = mat_flat('Glass', (0.7, 0.85, 1, 1), metallic=0, roughness=0.02, alpha=0.12)
CORE = mat_flat('Core', (0.1, 0.6, 0.8, 1), metallic=0, roughness=0.2, emission=(0.2, 0.85, 1, 1), strength=10)
SCREEN = mat_flat('Screen', (0.1, 0.4, 0.5, 1), metallic=0, roughness=0.3, emission=(0.25, 0.9, 1, 1), strength=4)
CRATE = mat_flat('Crate', (0.85, 0.6, 0.12, 1), metallic=0.2, roughness=0.5)


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return obj


def boolean_cut(obj, cutters):
    for c in cutters:
        mod = obj.modifiers.new('Cut', 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.object = c
        mod.solver = 'EXACT'
        c.hide_render = True
        c.hide_viewport = True


def tube(radius, height, thickness, z0=0.0, segments=192):
    """A cylindrical wall without caps, `thickness` thick, from z0 to z0 + height."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=height, end_fill_type='NOTHING',
                                        location=(0, 0, z0 + height / 2))
    obj = bpy.context.object
    solid = obj.modifiers.new('Thick', 'SOLIDIFY')
    solid.thickness = thickness
    solid.offset = 0
    return obj


def door_cutter(angle, radius, width, height, depth=2.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos(angle, radius, height / 2))
    c = bpy.context.object
    c.scale = (depth, width, height)
    c.rotation_euler = (0, 0, math.radians(angle))
    return c


def ring_band(radius, z, minor=0.05, mat=CYAN):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=minor, major_segments=192, minor_segments=8, location=(0, 0, z))
    return assign(bpy.context.object, mat)


# The deck --------------------------------------------------------------------------------------------------------------
bpy.ops.mesh.primitive_cylinder_add(vertices=192, radius=HULL_R, depth=0.1, location=(0, 0, -0.05))
assign(bpy.context.object, DECK)

# The reactor hall: its wall, two doors, the glass dome with its ribs, four columns, the core on its platform -------------
reactor = assign(tube(REACTOR_R, H, 0.5), LIGHT_METAL)
boolean_cut(reactor, [door_cutter(a, REACTOR_R, w, 3.0) for a, w in REACTOR_DOORS])
cap_h = DOME_H - H
sphere_r = (REACTOR_R ** 2 + cap_h ** 2) / (2 * cap_h)
for name, segs, rings, mat in (('Dome glass', 96, 48, GLASS), ('Dome ribs', 16, 8, TRIM)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=sphere_r, location=(0, 0, DOME_H - sphere_r))
    dome = bpy.context.object
    dome.name = name
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for v in dome.data.vertices:
        v.select = (dome.matrix_world @ v.co).z < H - 0.05
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.delete(type='VERT')
    bpy.ops.object.mode_set(mode='OBJECT')
    assign(dome, mat)
    if mat is TRIM:
        wire = dome.modifiers.new('Ribs', 'WIREFRAME')
        wire.thickness = 0.22
ring_band(REACTOR_R - 0.3, H + 0.05, 0.25, TRIM)
for k in range(4):
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.6, depth=H, location=pos(45 + 90 * k, PILLAR_R, H / 2))
    assign(bpy.context.object, TRIM)
    ring_band(0.62, 2.6, 0.06).location = pos(45 + 90 * k, PILLAR_R, 2.6)
bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=CORE_R, depth=0.4, location=(0, 0, 0.2))
assign(bpy.context.object, TRIM)
ring_band(CORE_R, 0.42, 0.08)
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1.4, depth=7.5, location=(0, 0, 4.15))
assign(bpy.context.object, CORE)

# The ring corridor: its outer wall with five doors, a vault over it with round skylights, light bands along the vault ---
ring_wall = assign(tube(RING_OUT, H, 0.5), LIGHT_METAL)
boolean_cut(ring_wall, [door_cutter(a, RING_OUT, w, 3.0) for a, w, _ in RING_DOORS])
bpy.ops.mesh.primitive_torus_add(major_radius=RING_MID, minor_radius=(RING_OUT - RING_IN) / 2, major_segments=192, minor_segments=40,
                                 location=(0, 0, VAULT_SPRING))
vault = bpy.context.object
vault.name = 'Vault'
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
for v in vault.data.vertices:
    v.select = v.co.z < -0.01
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.delete(type='VERT')
bpy.ops.object.mode_set(mode='OBJECT')
assign(vault, LIGHT_METAL)
vault.modifiers.new('Thick', 'SOLIDIFY').thickness = 0.15
skylights = []
for k in range(15):
    a = k * 24 + 12
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.95, depth=3, location=pos(a, RING_MID, H))
    skylights.append(bpy.context.object)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.97, depth=0.03, location=pos(a, RING_MID, H - 0.05))
    assign(bpy.context.object, GLASS)
    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=0.1, major_segments=48, minor_segments=8, location=pos(a, RING_MID, H - 0.12))
    assign(bpy.context.object, CYAN)
boolean_cut(vault, skylights)
ring_band(RING_IN + 0.3, VAULT_SPRING - 0.05)
ring_band(RING_OUT - 0.3, VAULT_SPRING - 0.05)
ring_band(RING_IN + 0.27, 0.15, 0.12, TRIM)
ring_band(RING_OUT - 0.27, 0.15, 0.12, TRIM)

# The hull, pierced by round portholes along the rooms, each framed and glazed ------------------------------------------
hull = assign(tube(HULL_R, H, 0.5), LIGHT_METAL)
holes = []
for name, a0, a1, kind in PODS:
    span = (a1 - a0) * math.pi / 180 * HULL_R
    count = max(1, int(span // PORTHOLE_EVERY))
    for k in range(count):
        a = a0 + (a1 - a0) * (k + 0.5) / count
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=PORTHOLE_D / 2, depth=3, location=pos(a, HULL_R, PORTHOLE_Y))
        c = bpy.context.object
        c.rotation_euler = (0, math.radians(90), math.radians(a))
        holes.append(c)
        bpy.ops.mesh.primitive_torus_add(major_radius=PORTHOLE_D / 2 + 0.08, minor_radius=0.14, major_segments=48, minor_segments=10,
                                         location=pos(a, HULL_R - 0.28, PORTHOLE_Y), rotation=(0, math.radians(90), math.radians(a)))
        assign(bpy.context.object, TRIM)
        bpy.ops.mesh.primitive_torus_add(major_radius=PORTHOLE_D / 2 - 0.02, minor_radius=0.035, major_segments=48, minor_segments=6,
                                         location=pos(a, HULL_R - 0.36, PORTHOLE_Y), rotation=(0, math.radians(90), math.radians(a)))
        assign(bpy.context.object, CYAN)
boolean_cut(hull, holes)

# The pods: radial walls (doors between the lane's rooms), a ceiling over the belt with a ring of light, blocks ----------
lane_cutters = []
for name, a0, a1, kind in PODS:
    for a in (a0, a1):
        mid = (RING_OUT + HULL_R) / 2
        bpy.ops.mesh.primitive_cube_add(size=1, location=pos(a, mid, H / 2))
        w = bpy.context.object
        w.scale = (HULL_R - RING_OUT, 0.5, H)
        w.rotation_euler = (0, 0, math.radians(a))
        assign(w, LIGHT_METAL)
        for door_a, door_r in LANE_DOORS:
            if abs((a - door_a) % 360) < 0.01:
                bpy.ops.mesh.primitive_cube_add(size=1, location=pos(a, door_r, 1.5))
                c = bpy.context.object
                c.scale = (4.4, 2.0, 3.0)
                c.rotation_euler = (0, 0, math.radians(a))
                boolean_cut(w, [c])
bpy.ops.mesh.primitive_cylinder_add(vertices=192, radius=HULL_R, depth=0.2, location=(0, 0, H + 0.1))
ceiling = bpy.context.object
ceiling.name = 'Belt ceiling'
bpy.ops.mesh.primitive_cylinder_add(vertices=192, radius=RING_OUT, depth=1.0, location=(0, 0, H + 0.1))
boolean_cut(ceiling, [bpy.context.object])
assign(ceiling, LIGHT_METAL)
ring_band((RING_OUT + HULL_R) / 2, H - 0.05, 0.12)
for name, a, r, half, shape in BLOCKS:
    if shape == 'round':
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=half, depth=3.4, location=pos(a, r, 1.7))
        assign(bpy.context.object, TRIM)
        ring_band(half + 0.02, 1.2, 0.05).location = pos(a, r, 1.2)
        ring_band(half + 0.02, 2.6, 0.05).location = pos(a, r, 2.6)
    else:
        bpy.ops.mesh.primitive_cube_add(size=1, location=pos(a, r, 0.9))
        b = bpy.context.object
        b.scale = (half * 1.6, half * 2, 1.8)
        b.rotation_euler = (0, 0, math.radians(a))
        assign(b, CRATE if name in ('Crates', 'Containers') else TRIM)
for name, a, r in CONSOLES:
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos(a, r, 0.6))
    con = bpy.context.object
    con.scale = (0.8, 1.8, 1.2)
    con.rotation_euler = (0, 0, math.radians(a))
    assign(con, TRIM)
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos(a, r - 0.42, 1.25))
    scr = bpy.context.object
    scr.scale = (0.05, 1.5, 0.6)
    scr.rotation_euler = (0, math.radians(-20), math.radians(a))
    assign(scr, SCREEN)

# Lights: along the ring, in each pod, over the core. ------------------------------------------------------------------
for k in range(12):
    bpy.ops.object.light_add(type='POINT', location=pos(k * 30, RING_MID, 4.6))
    bpy.context.object.data.energy = 600
    bpy.context.object.data.color = (0.85, 0.92, 1)
for name, a0, a1, kind in PODS:
    bpy.ops.object.light_add(type='POINT', location=pos((a0 + a1) / 2, 26.5, 5.2))
    bpy.context.object.data.energy = 1800
    bpy.context.object.data.color = (0.9, 0.95, 1)
bpy.ops.object.light_add(type='POINT', location=(0, 0, 9))
bpy.context.object.data.energy = 6000
bpy.context.object.data.color = (0.5, 0.9, 1)

# The Moon's sky around.
world = bpy.data.worlds.new('Sky')
scene.world = world
world.use_nodes = True
env = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(SKY)
world.node_tree.links.new(env.outputs['Color'], world.node_tree.nodes['Background'].inputs['Color'])
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9

for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.view_settings.view_transform = 'AgX'
try:
    scene.eevee.taa_render_samples = 48
except AttributeError:
    pass
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam


def shot(name, location, target, lens):
    from mathutils import Vector
    cam.location = Vector(location)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = lens
    scene.render.filepath = f'{OUT}_{name}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name)


# 1. The ring corridor, at eye height, looking along its curve.
here = pos(238, RING_MID, 1.7)
ahead = pos(262, RING_MID + 0.4, 2.4)
shot('ring', here, ahead, 16)
# 2. The bridge, from beside its command table: the console under the round portholes along the curved hull.
shot('bridge', pos(72, 27.2, 1.8), pos(102, 31.0, 2.3), 18)
# 3b. The engine pod: the turbine to run around, the console at the far end, portholes on the hull.
shot('pod', pos(238, 23.5, 1.8), pos(196, 29.5, 1.8), 16)
# 3. The reactor hall from its south door: the core, the columns, the glass dome.
shot('reactor', pos(270, 13.2, 1.8), (0, 0, 5.0), 14)
# 4. Above, the belt's ceiling hidden: the whole ship's layout.
ceiling.hide_render = True
for obj in bpy.data.objects:
    if obj.name.startswith('Dome glass'):
        obj.hide_render = True
shot('aerial', (26, -48, 46), (0, -2, 0), 26)
