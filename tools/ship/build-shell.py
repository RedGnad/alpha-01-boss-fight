"""Builds the ship's shell in Blender from the plan (founder, 23 Nov: "un vrai environnement vaisseau... quelques gros
hublots sur les parois qui donnent sur l'extérieur"), as one GLB placed at the scene's origin:
  - the floor: 4 m tiles of steel plates, none in the closed machinery;
  - the walls of the plan (the blocks' outlines included): steel panels, a dark plinth and cornice, a rib every 4 m,
    a cyan light strip along both faces;
  - the hull on the four sides, with a large porthole every 8 m where a room or corridor runs along it, framed, glazed,
    looking out on the Moon's sky (src/client/sky.ts);
  - collision boxes, one per wall and hull side, named *_collider (the scene sets visible 0, invisible 3).
The sizes follow the plan, so a new SHIP_SCALE rebuilds a matching shell. Blender: Z up, a scene position (x, y, z)
is Blender (-x, -z, y) (add-3d-models skill, "Blender <-> Decentraland axes"). Run:
  Blender --background --factory-startup --python tools/ship/build-shell.py -- <plan.json> <textures dir> <out.glb>
"""
import bpy, bmesh, json, math, sys

ARGS = sys.argv[sys.argv.index('--') + 1:]
PLAN = json.load(open(ARGS[0]))
TEX = ARGS[1]
OUT = ARGS[2]

SIZE = PLAN['SHIP_SIZE']
H = PLAN['WALL_HEIGHT']
T = PLAN['WALL_THICKNESS']
INSET = PLAN['HULL_INSET']
TILE = 4.0  # metres of wall or floor one texture covers

bpy.ops.wm.read_factory_settings(use_empty=True)


def b(x, y, z):
    """A scene position in Blender coordinates."""
    return (-x, -z, y)


# Materials -----------------------------------------------------------------------------------------------------------
def material(name, color=(0.5, 0.5, 0.5, 1), metallic=0.6, roughness=0.45, image=None, normal=None, emission=None, alpha=None, glow=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if image:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(f'{TEX}/{image}')
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if normal:
        ntex = nodes.new('ShaderNodeTexImage')
        ntex.image = bpy.data.images.load(f'{TEX}/{normal}')
        ntex.image.colorspace_settings.name = 'Non-Color'
        nmap = nodes.new('ShaderNodeNormalMap')
        links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    if emission:
        bsdf.inputs['Emission Color'].default_value = emission
        # Above 1 the exporter writes KHR_materials_emissive_strength.
        bsdf.inputs['Emission Strength'].default_value = glow
    if alpha is not None:
        bsdf.inputs['Alpha'].default_value = alpha
        try:
            mat.surface_render_method = 'BLENDED'
        except AttributeError:
            mat.blend_method = 'BLEND'
    return mat


# Little metal on the walls and the deck (founder, 23 Nov: "la map est plongée dans le noir"): a metallic surface
# shows only what it reflects, and the night around the ship is black, so at 0.55 to 0.8 they read black in game.
WALL = material('Hull plates', metallic=0.12, roughness=0.6, image='shell_wall.jpg', normal='shell_wall_normal.png')
FLOOR = material('Deck plates', metallic=0.15, roughness=0.65, image='shell_floor.jpg', normal='shell_floor_normal.png')
TRIM = material('Dark steel', color=(0.12, 0.13, 0.16, 1), metallic=0.4, roughness=0.45)
STRIP = material('Cyan strip', color=(0.2, 0.75, 0.9, 1), metallic=0.0, roughness=0.3, emission=(0.3, 0.9, 1.0, 1), glow=5.0)
GLASS = material('Porthole glass', color=(0.55, 0.8, 1.0, 1), metallic=0.0, roughness=0.05, alpha=0.14)
FRAME_GLOW = material('Porthole rim', color=(0.15, 0.6, 0.75, 1), metallic=0.0, roughness=0.3, emission=(0.2, 0.7, 0.85, 1), glow=4.0)


# Geometry ------------------------------------------------------------------------------------------------------------
class Mesh:
    """Boxes gathered into one object per material group, with UVs from scene metres (TILE per texture)."""

    def __init__(self, name, mat):
        self.name = name
        self.mat = mat
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def box(self, x0, x1, y0, y1, z0, z1, faces=('xn', 'xp', 'yn', 'yp', 'zn', 'zp')):
        """An axis-aligned box in scene coordinates; `faces` keeps only the listed sides."""
        corners = {}
        for i, x in enumerate((x0, x1)):
            for j, y in enumerate((y0, y1)):
                for k, z in enumerate((z0, z1)):
                    corners[(i, j, k)] = self.bm.verts.new(b(x, y, z))
        quads = {
            'xn': [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)],
            'xp': [(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)],
            'yn': [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)],
            'yp': [(0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)],
            'zn': [(0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)],
            'zp': [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)],
        }
        # The outward direction of each side in Blender axes (scene x -> -x, y -> z, z -> -y).
        outward = {'xn': (1, 0, 0), 'xp': (-1, 0, 0), 'yn': (0, 0, -1), 'yp': (0, 0, 1), 'zn': (0, 1, 0), 'zp': (0, -1, 0)}
        for side in faces:
            face = self.bm.faces.new([corners[c] for c in quads[side]])
            face.normal_update()
            if face.normal.dot(outward[side]) < 0:
                face.normal_flip()
            for loop in face.loops:
                bx, by, bz = loop.vert.co
                sx, sy, sz = -bx, bz, -by
                if side in ('xn', 'xp'):
                    u, v = sz, sy
                elif side in ('zn', 'zp'):
                    u, v = sx, sy
                else:
                    u, v = sx, sz
                loop[self.uv].uv = (u / TILE, v / TILE)

    def object(self):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if self.mat:
            mesh.materials.append(self.mat)
        return obj


walls = Mesh('Walls', WALL)
trims = Mesh('Trims', TRIM)
strips = Mesh('Strips', STRIP)
wall_colliders = Mesh('Walls_collider', None)
floor = Mesh('Deck', FLOOR)
hull = Mesh('Hull', WALL)
hull_trims = Mesh('Hull trims', TRIM)
rims = Mesh('Porthole rims', FRAME_GLOW)
glass = Mesh('Porthole glass', GLASS)
hull_colliders = Mesh('Hull_collider', None)


def along_box(mesh, axis_x, fixed, a0, a1, y0, y1, half):
    """A box running along X (axis_x) or Z from a0 to a1, centred on `fixed`, `half` thick each side."""
    if axis_x:
        mesh.box(a0, a1, y0, y1, fixed - half, fixed + half)
    else:
        mesh.box(fixed - half, fixed + half, y0, y1, a0, a1)


# Walls of the plan.
STRIP_Y = 2.8
RIB_EVERY = 4.0
for w in PLAN['WALLS']:
    axis_x = abs(w['z1'] - w['z2']) < 1e-6
    a0, a1 = (min(w['x1'], w['x2']), max(w['x1'], w['x2'])) if axis_x else (min(w['z1'], w['z2']), max(w['z1'], w['z2']))
    fixed = w['z1'] if axis_x else w['x1']
    if a1 - a0 < 0.05:
        continue
    e0, e1 = a0 - T / 2, a1 + T / 2
    along_box(walls, axis_x, fixed, e0, e1, 0, H, T / 2)
    along_box(wall_colliders, axis_x, fixed, e0, e1, 0, H, T / 2)
    along_box(trims, axis_x, fixed, e0, e1, 0, 0.25, T / 2 + 0.05)
    along_box(trims, axis_x, fixed, e0, e1, H - 0.2, H, T / 2 + 0.05)
    length = a1 - a0
    if length > 1.6:
        along_box(strips, axis_x, fixed, a0 + 0.4, a1 - 0.4, STRIP_Y, STRIP_Y + 0.08, T / 2 + 0.03)
    if length >= 3.5:
        count = int(length // RIB_EVERY)
        start = a0 + (length - (count - 1) * RIB_EVERY) / 2
        for k in range(count):
            c = start + k * RIB_EVERY
            along_box(trims, axis_x, fixed, c - 0.15, c + 0.15, 0, H, T / 2 + 0.12)

# Floor tiles, none inside the closed machinery.
def inside_solid(x0, z0, x1, z1):
    return any(x0 >= s['x1'] - 1e-6 and x1 <= s['x2'] + 1e-6 and z0 >= s['z1'] - 1e-6 and z1 <= s['z2'] + 1e-6 for s in PLAN['SOLIDS'])

tiles = int(round(SIZE / TILE))
for i in range(tiles):
    for j in range(tiles):
        x0, z0 = i * TILE, j * TILE
        if inside_solid(x0, z0, x0 + TILE, z0 + TILE):
            continue
        floor.box(x0, x0 + TILE, 0.0, 0.02, z0, z0 + TILE, faces=('yp',))

# The hull, with portholes. A porthole sits every 8 m where the inside along the hull is open: not closed machinery,
# not within 1.8 m of a wall meeting the hull, no wall running just inside.
WIN_W, WIN_Y0, WIN_Y1 = 2.4, 1.5, 3.4
def open_inside(axis_x, fixed, c, inward):
    """True when the strip just inside the porthole (1.6 m each side of it, 1.2 m deep) is open floor: not closed
    machinery, and no wall in it (a wall meeting the hull there, or running along it)."""
    a0, a1 = c - WIN_W / 2 - 1.6, c + WIN_W / 2 + 1.6
    d0, d1 = sorted((fixed, fixed + inward * 1.2))
    x0, x1, z0, z1 = (a0, a1, d0, d1) if axis_x else (d0, d1, a0, a1)
    mx, mz = (c, fixed + inward * 1.2) if axis_x else (fixed + inward * 1.2, c)
    if inside_solid(mx - 0.01, mz - 0.01, mx + 0.01, mz + 0.01):
        return False
    for w in PLAN['WALLS']:
        wx0, wx1 = min(w['x1'], w['x2']) - 0.2, max(w['x1'], w['x2']) + 0.2
        wz0, wz1 = min(w['z1'], w['z2']) - 0.2, max(w['z1'], w['z2']) + 0.2
        if wx1 > x0 and wx0 < x1 and wz1 > z0 and wz0 < z1:
            return False
    return True

def inner_box(mesh, axis_x, fixed, inward, a0, a1, y0, y1, depth):
    """A box on the inner side only, from the hull's centre line to `depth` inside: nothing may cross the scene's edge
    (a mesh reaching outside the parcels can be hidden whole, add-3d-models skill)."""
    along_box(mesh, axis_x, fixed + inward * depth / 2, a0, a1, y0, y1, depth / 2)


portholes = 0
EDGE = 0.05  # every hull piece ends this far inside the scene's corners
sides = [
    (True, INSET, (0, 1)),          # south: along X at z = INSET, inside +Z
    (True, SIZE - INSET, (0, -1)),  # north
    (False, INSET, (1, 0)),         # west: along Z at x = INSET, inside +X
    (False, SIZE - INSET, (-1, 0)),  # east
]
for axis_x, fixed, (nx, nz) in sides:
    inward = nz if axis_x else nx
    windows = [4 + 8 * k for k in range(int(SIZE // 8)) if open_inside(axis_x, fixed, 4 + 8 * k, inward)]
    along_box(hull_colliders, axis_x, fixed, EDGE, SIZE - EDGE, 0, H, T / 2)
    inner_box(hull_trims, axis_x, fixed, inward, EDGE, SIZE - EDGE, 0, 0.25, T / 2 + 0.05)
    inner_box(hull_trims, axis_x, fixed, inward, EDGE, SIZE - EDGE, H - 0.2, H, T / 2 + 0.05)
    cursor = EDGE
    for c in windows:
        w0, w1 = c - WIN_W / 2, c + WIN_W / 2
        along_box(hull, axis_x, fixed, cursor, w0, 0, H, T / 2)
        along_box(hull, axis_x, fixed, w0, w1, 0, WIN_Y0, T / 2)
        along_box(hull, axis_x, fixed, w0, w1, WIN_Y1, H, T / 2)
        # Frame: a sill, a lintel and two jambs standing out of the wall, a cyan rim inside them, the glass.
        inner_box(hull_trims, axis_x, fixed, inward, w0 - 0.25, w1 + 0.25, WIN_Y0 - 0.25, WIN_Y0, T / 2 + 0.15)
        inner_box(hull_trims, axis_x, fixed, inward, w0 - 0.25, w1 + 0.25, WIN_Y1, WIN_Y1 + 0.25, T / 2 + 0.15)
        inner_box(hull_trims, axis_x, fixed, inward, w0 - 0.25, w0, WIN_Y0, WIN_Y1, T / 2 + 0.15)
        inner_box(hull_trims, axis_x, fixed, inward, w1, w1 + 0.25, WIN_Y0, WIN_Y1, T / 2 + 0.15)
        inner_box(rims, axis_x, fixed, inward, w0, w1, WIN_Y0, WIN_Y0 + 0.04, T / 2 + 0.02)
        inner_box(rims, axis_x, fixed, inward, w0, w1, WIN_Y1 - 0.04, WIN_Y1, T / 2 + 0.02)
        along_box(glass, axis_x, fixed, w0, w1, WIN_Y0, WIN_Y1, 0.02)
        cursor = w1
        portholes += 1
    along_box(hull, axis_x, fixed, cursor, SIZE - EDGE, 0, H, T / 2)

# The deck's collider: one slab under the whole ship, so the floor holds whatever the ground outside the scene does.
deck_collider = Mesh('Deck_collider', None)
deck_collider.box(EDGE, SIZE - EDGE, -0.2, 0.0, EDGE, SIZE - EDGE)

objects = [m.object() for m in (walls, trims, strips, wall_colliders, floor, hull, hull_trims, rims, glass, hull_colliders, deck_collider)]
triangles = sum(len(o.data.polygons) * 2 for o in objects if not o.name.endswith('_collider'))
print(f'SHELL {len(PLAN["WALLS"])} walls, {portholes} portholes, about {triangles} visible triangles')

# Export: every object, deformation-free, images embedded as they are (JPEG colour, PNG normals).
for o in bpy.context.scene.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                          export_image_format='AUTO', export_materials='EXPORT', export_cameras=False,
                          export_lights=False, export_yup=True)
print('EXPORTED', OUT)
