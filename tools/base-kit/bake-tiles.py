"""Bakes the base's own surfaces from modelled detail (founder, 26 Nov: "faire comme on a maintenant mais avec nos vrais
assets"): three 4 x 4 m tiles replace the Creator Hub Sci-fi pack's textures in the shell
(tools/ship/round/build-polar-shell.py, SHELL_STYLE=kit):
  - wall: two plain bolted panels a bay, thin seams, a slim service band with its three lines;
  - wall_tech: the same wall as an equipment bay (wall_tech below), with what glows on it in three states;
  - plate: plain plating for vaults and ceilings, four 2 m panels;
  - deck: sixteen plain 1 m floor plates.
Calm on purpose: the first tiles (a terminal, a grille, a hatch, ribs and marks on every bay, a studded two-tone
deck) were "trop chargé... beaucoup de bruit visuel" (founder, the same day); that detailed bay is kept as a concept in
tools/base-kit/concept-wall-bays.py. Each tile is modelled in Blender with a few flat materials, then photographed
straight on by an orthographic camera in passes: colour (each material's own), ambient occlusion (the depth the relief
casts) and the normals as a tangent-space map.
Writes the passes as <out>/_<tile>_<pass>.png; tools/base-kit/finish-tiles.py then makes the textures the shell loads.
Run from the scene root:
  Blender --background --factory-startup --python tools/base-kit/bake-tiles.py -- tools/base-kit/textures
  python3 tools/base-kit/finish-tiles.py tools/base-kit/textures
Axes while modelling: X along the wall, Z up, the surface at Y = 0 facing -Y (the camera).
"""
import bpy, math, os, random, sys

OUT = sys.argv[sys.argv.index('--') + 1]
SIZE = 1024
TILE = 4.0
random.seed(3)
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# name: (base colour, glow by state or None)
PALETTE = {
    # As light as the Sci-fi pack's panels and floor tiles were (their mean colour: 201 of 255), measured after the
    # founder's first look (26 Nov: "on a plus de lumière, tout est dans le noir... c'était parfait avant": the first
    # bake's walls averaged 133).
    'panel': ((0.76, 0.76, 0.78), None),
    'panel_b': ((0.36, 0.38, 0.44), None),
    'steel': ((0.055, 0.06, 0.075), None),
    'inner': ((0.03, 0.03, 0.036), None),
    'rubber': ((0.022, 0.022, 0.025), None),
    'cable_o': ((0.8, 0.28, 0.04), None),
    'cable_g': ((0.42, 0.44, 0.46), None),
    'hazard': ((0.9, 0.55, 0.05), None),
    'label': ((0.85, 0.85, 0.82), None),
    'deck': ((0.56, 0.55, 0.55), None),
    'deck_b': ((0.68, 0.67, 0.67), None),
    'led_a': ((0.05, 0.3, 0.12), {'intact': (0.2, 1.0, 0.4), 'alert': (1.0, 0.1, 0.05), 'taken': (1.0, 0.1, 0.62)}),
    'led_b': ((0.05, 0.25, 0.3), {'intact': (0.3, 0.9, 1.0), 'alert': None, 'taken': (1.0, 0.1, 0.62)}),
    'screen': ((0.02, 0.07, 0.09), {'intact': (0.1, 0.45, 0.55), 'alert': (0.6, 0.06, 0.03), 'taken': (0.6, 0.05, 0.38)}),
}
MATS = {}
for name in PALETTE:
    MATS[name] = bpy.data.materials.new(name)
    MATS[name].use_nodes = True


def box(cx, cy, cz, sx, sy, sz, m, bevel=0.008, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    o = bpy.context.object
    o.scale = (sx, sy, sz)
    if rot:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = min(bevel, sx / 3, sy / 3, sz / 3)
        mod.segments = 2
    o.data.materials.append(MATS[m])
    return o


def cyl(cx, cy, cz, radius, length, m, axis='X', vertices=14):
    rot = {'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0), 'Z': (0, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=length, vertices=vertices, location=(cx, cy, cz), rotation=rot)
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(MATS[m])
    return o


def bolts(cx, cz, w, h, y, r=0.012):
    for dx in (-w / 2, w / 2):
        for dz in (-h / 2, h / 2):
            cyl(cx + dx, y, cz + dz, r, 0.012, 'steel', 'Y', 8)


def panel(x0, x1, z0, z1, m='panel'):
    cx, cz, w, h = (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0
    box(cx, -0.03, cz, w, 0.05, h, m, 0.012)
    box(cx, -0.06, cz, w - 0.16, 0.012, h - 0.16, m, 0.006)
    bolts(cx, cz, w - 0.07, h - 0.07, -0.06)


def grille(cx, cz, w, h, y=-0.07):
    box(cx, y, cz, w, 0.02, h, 'steel', 0.004)
    n = int(h / 0.035)
    for i in range(n):
        box(cx, y - 0.014, cz - h / 2 + 0.03 + i * (h - 0.06) / max(1, n - 1), w - 0.05, 0.02, 0.012, 'panel_b', 0.002, (math.radians(25), 0, 0))


def wall():
    """Calm on purpose (founder, 26 Nov, of the first kit: "j'aime bien mais c'est trop chargé. Avant c'était plus
    générique mais plus lisible, là il y a trop de détails. C'est beaucoup de bruit visuel"): two plain panels a bay,
    thin seams, and one accent only, a slim service band with its three lines. The terminal, the grille, the hatch,
    the ribs, the rail and the hazard marks of the first tile are gone from the wall; a terminal is a thing placed
    here and there in the base (build-polar-shell.py), not a pattern every 4 m."""
    box(TILE / 2, 0.1, TILE / 2, TILE, 0.2, TILE, 'inner', 0)
    box(TILE / 2, -0.05, 0.18, TILE, 0.14, 0.36, 'steel', 0.015)
    for x0 in (0.02, 2.02):
        for z0, z1 in ((0.4, 1.3), (1.72, 3.9)):
            cx, cz, w, h = x0 + 0.98, (z0 + z1) / 2, 1.96, z1 - z0
            box(cx, -0.03, cz, w, 0.05, h, 'panel', 0.014)
            bolts(cx, cz, w - 0.1, h - 0.1, -0.056, 0.01)
    # The service band: three lines between two slim rails, a clamp every 2 m.
    cz = 1.51
    box(TILE / 2, -0.02, cz, TILE, 0.03, 0.4, 'panel_b', 0)
    for z, m, r in ((cz + 0.1, 'cable_g', 0.022), (cz, 'cable_o', 0.014), (cz - 0.1, 'cable_g', 0.026)):
        cyl(TILE / 2, -0.05, z, r, TILE, m)
    for cx in (1.0, 3.0):
        box(cx, -0.06, cz, 0.04, 0.08, 0.34, 'panel_b', 0.006)
    box(TILE / 2, -0.04, 3.96, TILE, 0.06, 0.06, 'panel_b', 0.01)


def grille(cx, cz, w, h, y=-0.07):
    box(cx, y, cz, w, 0.02, h, 'steel', 0.004)
    n = int(h / 0.035)
    for i in range(n):
        box(cx, y - 0.014, cz - h / 2 + 0.03 + i * (h - 0.06) / max(1, n - 1), w - 0.05, 0.02, 0.012, 'panel_b', 0.002, (math.radians(25), 0, 0))


def wall_tech():
    """An equipment bay: the calm wall (same panels, same band, so the two meet without a seam) with what a base
    really carries, framed by two ribs: a grille, hazard marks, a junction box with its leds on the band, a terminal,
    a hatch, a vent and an inspection port up high. Used in zones only (build-polar-shell.py: by the doors, by the
    consoles, now and then along a long wall), so the detail gathers where it means something (founder, 26 Nov, of
    the calm base: "plus lisible mais beaucoup moins intéressante... une balance entre vide et bruité... des zones")."""
    wall()
    for x in (0.16, TILE - 0.16):
        box(x, -0.07, TILE / 2, 0.18, 0.14, TILE, 'panel_b', 0.02)
        for z in (0.6, 1.9, 3.2):
            box(x, -0.145, z, 0.13, 0.012, 0.22, 'panel', 0.005)
            bolts(x, z, 0.08, 0.16, -0.154, 0.011)
    grille(1.15, 0.85, 1.0, 0.34)
    for i in range(6):
        box(2.7 + i * 0.13, -0.062, 0.56, 0.07, 0.006, 0.09, 'hazard' if i % 2 == 0 else 'steel', 0, (0, math.radians(30), 0))
    cz = 1.51
    box(1.3, -0.075, cz, 0.36, 0.11, 0.3, 'panel_b', 0.01)
    box(1.3, -0.135, cz, 0.32, 0.012, 0.26, 'panel', 0.006)
    for i, led in enumerate(('led_a', 'led_a', 'led_b')):
        cyl(1.2 + i * 0.05, -0.145, cz + 0.09, 0.012, 0.012, led, 'Y', 10)
    box(1.2, -0.085, 2.25, 0.66, 0.05, 0.48, 'steel', 0.01)
    box(1.2, -0.112, 2.27, 0.58, 0.006, 0.36, 'screen', 0)
    for i in range(5):
        box(1.06 + i * 0.07, -0.1, 1.95, 0.045, 0.012, 0.03, 'panel', 0.003)
    box(2.95, -0.062, 2.2, 0.72, 0.012, 0.46, 'panel_b', 0.03)
    box(2.95, -0.085, 2.06, 0.28, 0.025, 0.03, 'steel', 0.008)
    box(2.95, -0.07, 2.33, 0.22, 0.006, 0.06, 'label', 0.002)
    for i in range(5):
        box(1.2, -0.062, 3.2 + i * 0.07, 0.9, 0.012, 0.03, 'steel', 0.004)
    cyl(2.95, -0.062, 3.4, 0.2, 0.02, 'panel_b', 'Y', 24)
    cyl(2.95, -0.074, 3.4, 0.15, 0.012, 'steel', 'Y', 24)


def plate():
    box(TILE / 2, 0.1, TILE / 2, TILE, 0.2, TILE, 'inner', 0)
    for i in range(2):
        for j in range(2):
            cx, cz = 1 + i * 2, 1 + j * 2
            box(cx, -0.03, cz, 1.96, 0.05, 1.96, 'panel', 0.014)
            bolts(cx, cz, 1.86, 1.86, -0.056, 0.01)


def deck():
    """Plain plates of 1 m, one tone, thin seams (the first deck's studs, two tones and grate were noise underfoot)."""
    box(TILE / 2, 0.1, TILE / 2, TILE, 0.2, TILE, 'inner', 0)
    for i in range(4):
        for j in range(4):
            cx, cz = 0.5 + i, 0.5 + j
            box(cx, -0.02, cz, 0.985, 0.05, 0.985, 'deck_b', 0.01)
            bolts(cx, cz, 0.9, 0.9, -0.046, 0.009)


def clear():
    for o in list(scene.objects):
        if o.type == 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)


def shade(kind, state='intact'):
    """Every material shows one thing only, as light: its colour, its occlusion, its normal, or its glow."""
    for name, (color, glow) in PALETTE.items():
        tree = MATS[name].node_tree
        tree.nodes.clear()
        out = tree.nodes.new('ShaderNodeOutputMaterial')
        emit = tree.nodes.new('ShaderNodeEmission')
        tree.links.new(emit.outputs['Emission'], out.inputs['Surface'])
        if kind == 'colour':
            emit.inputs['Color'].default_value = (*color, 1)
        elif kind == 'glow':
            lit = glow.get(state) if glow else None
            emit.inputs['Color'].default_value = (*(lit or (0, 0, 0)), 1)
        elif kind == 'occlusion':
            ao = tree.nodes.new('ShaderNodeAmbientOcclusion')
            ao.inputs['Distance'].default_value = 0.22
            ao.samples = 16
            tree.links.new(ao.outputs['AO'], emit.inputs['Color'])
        elif kind == 'normal':
            geo = tree.nodes.new('ShaderNodeNewGeometry')
            to_cam = tree.nodes.new('ShaderNodeVectorTransform')
            to_cam.vector_type, to_cam.convert_from, to_cam.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
            half = tree.nodes.new('ShaderNodeVectorMath')
            half.operation = 'MULTIPLY_ADD'
            # The shader's camera space looks along +Z: a face turned to the camera has z = -1, hence the sign.
            half.inputs[1].default_value = (0.5, 0.5, -0.5)
            half.inputs[2].default_value = (0.5, 0.5, 0.5)
            tree.links.new(geo.outputs['Normal'], to_cam.inputs['Vector'])
            tree.links.new(to_cam.outputs['Vector'], half.inputs[0])
            tree.links.new(half.outputs['Vector'], emit.inputs['Color'])


cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = 'ORTHO'
cam.data.ortho_scale = TILE
cam.location = (TILE / 2, -5, TILE / 2)
cam.rotation_euler = (math.pi / 2, 0, 0)
scene.render.resolution_x = scene.render.resolution_y = SIZE
scene.render.image_settings.file_format = 'PNG'
world = bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1)


def eevee():
    for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = engine
            return
        except TypeError:
            continue


def render(path, view):
    scene.view_settings.view_transform = view
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


for tile, build in (('wall', wall), ('wall_tech', wall_tech), ('plate', plate), ('deck', deck)):
    clear()
    build()
    eevee()
    shade('colour')
    render(f'{OUT}/_{tile}_colour.png', 'Standard')
    shade('normal')
    render(f'{OUT}/_{tile}_normal.png', 'Raw')
    if tile == 'wall_tech':
        for state in ('intact', 'alert', 'taken'):
            shade('glow', state)
            render(f'{OUT}/_wall_tech_emit_{state}.png', 'Standard')
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = False
    shade('occlusion')
    render(f'{OUT}/_{tile}_ao.png', 'Raw')
    print('BAKED', tile)
