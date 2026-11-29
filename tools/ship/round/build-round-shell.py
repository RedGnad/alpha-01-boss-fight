"""Builds the round ship's shell in Blender from the plan (src/shared/ship-layout.ts, exported by
tools/ship/export-plan.mjs), as one GLB at the scene's origin (founder, 23 Nov 2026: "des couloirs cylindriques, en
courbes, avec des hublots ronds, une map plus circulaire... une vraie architecture"; "j'aimais bien le métal clair
d'avant": the Sci-fi pack's light panels, reused here as textures on curved walls):
  - the deck, the Sci-fi pack's light floor plates, glowing runway lines along the ring; the Moon's ground outside;
  - the hull, pierced by round portholes along every room, each framed, glazed and rimmed with light;
  - the ring: a curved corridor under a vault (half a torus) with round skylights, arched ribs every 8 degrees down
    to the floor, light bands where the vault springs;
  - the reactor hall: its wall (dark panels inside), four pillars, a ribbed glass dome and a hanging core of light;
  - the pods: radial walls with the lane's doors, a ceiling with a ring of light, machinery to run around;
  - door frames with glowing jambs on every door;
  - collision meshes named *_collider (the scene sets visible 0, invisible 3): the plan's walls and round obstacles,
    the vault, the pods' ceiling and the dome (so nobody jumps through a ceiling, founder, 23 Nov), the deck.
Blender: Z up, a scene position (x, y, z) is Blender (-x, -z, y) (add-3d-models skill, "Blender <-> Decentraland
axes"). Run:
  Blender --background --factory-startup --python tools/ship/round/build-round-shell.py -- <plan.json> <scene root> <out.glb>
"""
import bpy, bmesh, json, math, sys
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
PLAN = json.load(open(ARGS[0]))
ROOT = ARGS[1]
OUT = ARGS[2]
R = PLAN['ROUND']
CX, CZ = R['centre']['x'], R['centre']['z']
H = PLAN['WALL_HEIGHT']
T = PLAN['WALL_THICKNESS']
HT = T / 2
DOOR_H = PLAN['DOOR_HEIGHT']
TILE = 4.0  # metres of wall or floor one texture covers (the pack's panel and tile are 4 m)
STEP = 2.0  # degrees per facet along the curved walls
VAULT_R = (R['ringOut'] - R['reactorR']) / 2 - HT  # the vault's half-section, from face to face
SPRING = R['vaultSpring']
PACK = f'{ROOT}/assets/asset-packs'

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def b(x, y, z):
    """A scene position in Blender coordinates."""
    return Vector((-x, -z, y))


def bd(dx, dy, dz):
    """A scene direction in Blender coordinates."""
    return Vector((-dx, -dz, dy))


def polar(angle, radius):
    a = math.radians(angle)
    return CX + radius * math.cos(a), CZ + radius * math.sin(a)


def radial(angle):
    a = math.radians(angle)
    return math.cos(a), math.sin(a)


# Materials -----------------------------------------------------------------------------------------------------------
def material(name, color=(0.5, 0.5, 0.5, 1), metallic=0.2, roughness=0.45, image=None, normal=None, emission=None, glow=1.0,
             alpha=None, two_sided=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if image is not None:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image if isinstance(image, bpy.types.Image) else bpy.data.images.load(image)
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if normal:
        ntex = nodes.new('ShaderNodeTexImage')
        ntex.image = bpy.data.images.load(normal)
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
    mat.use_backface_culling = not two_sided
    return mat


def regolith_image():
    """The Moon's grey dust outside the hull: a few octaves of value noise and some small craters, 512 px."""
    import numpy as np
    rng = np.random.default_rng(11)
    size = 512
    field = np.zeros((size, size))
    for cells, weight in ((8, 0.5), (32, 0.3), (128, 0.15), (512, 0.08)):
        grid = rng.random((cells + 1, cells + 1))
        t = np.linspace(0, cells, size, endpoint=False)
        i = t.astype(int)
        f = t - i
        f = f * f * (3 - 2 * f)
        a = grid[np.ix_(i, i)] * (1 - f)[None, :] + grid[np.ix_(i, i + 1)] * f[None, :]
        c = grid[np.ix_(i + 1, i)] * (1 - f)[None, :] + grid[np.ix_(i + 1, i + 1)] * f[None, :]
        field += weight * (a * (1 - f)[:, None] + c * f[:, None])
    yy, xx = np.mgrid[0:size, 0:size]
    for _ in range(26):
        cx, cy, r = rng.integers(0, size), rng.integers(0, size), rng.integers(6, 30)
        d = np.sqrt(((xx - cx + size / 2) % size - size / 2) ** 2 + ((yy - cy + size / 2) % size - size / 2) ** 2) / r
        field -= 0.12 * np.exp(-((d - 0.0) ** 2) * 3) - 0.08 * np.exp(-((d - 1.0) ** 2) * 18)
    field = (field - field.min()) / (field.max() - field.min())
    grey = 0.28 + 0.34 * field
    rgba = np.stack([grey, grey * 0.99, grey * 0.97, np.ones_like(grey)], axis=-1).astype(np.float32)
    image = bpy.data.images.new('Regolith', size, size)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


PANEL = material('Light panels', metallic=0.2, roughness=0.42, image=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Portable_basecolor.png',
                 normal=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Portable_normal.png')
PANEL_DARK = material('Dark panels', metallic=0.25, roughness=0.4, image=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Unportable_basecolor.png',
                      normal=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Unportable_normal.png')
DECK = material('Deck plates', metallic=0.15, roughness=0.5, image=f'{PACK}/lab_floor_tile/lab_floor_tile/Floor_Portable_basecolor.png',
                normal=f'{PACK}/lab_floor_tile/lab_floor_tile/Floor_Portable_normal.png')
GROUND = material('Moon ground', metallic=0.0, roughness=0.95, image=regolith_image())
TRIM = material('Dark steel', color=(0.16, 0.17, 0.2, 1), metallic=0.5, roughness=0.4)
GLOW = material('Cyan light', color=(0.2, 0.75, 0.9, 1), metallic=0.0, roughness=0.3, emission=(0.3, 0.9, 1.0, 1), glow=5.0)
CORE = material('Core light', color=(0.3, 0.85, 1, 1), metallic=0.0, roughness=0.2, emission=(0.35, 0.92, 1.0, 1), glow=9.0)
GLASS = material('Glass', color=(0.6, 0.82, 1.0, 1), metallic=0.0, roughness=0.05, alpha=0.12, two_sided=True)
YELLOW = material('Crate yellow', color=(0.85, 0.58, 0.1, 1), metallic=0.2, roughness=0.5)
BLUE = material('Container blue', color=(0.22, 0.36, 0.5, 1), metallic=0.3, roughness=0.45)
SCREEN = material('Screen', color=(0.1, 0.35, 0.45, 1), metallic=0.0, roughness=0.3, emission=(0.2, 0.85, 1.0, 1), glow=3.0)


# Geometry ------------------------------------------------------------------------------------------------------------
class Mesh:
    """Faces gathered into one object per material, UVs in texture tiles."""

    def __init__(self, name, mat):
        self.name = name
        self.mat = mat
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def grid(self, cols, rows, pos, uv, outward, smooth=True):
        """A (cols x rows) grid of quads: pos(i, j) a scene point, uv(i, j) its tile coordinates, outward(i, j) the scene
        direction the faces must face."""
        verts = [[self.bm.verts.new(b(*pos(i, j))) for j in range(rows + 1)] for i in range(cols + 1)]
        flip = None
        for i in range(cols):
            for j in range(rows):
                corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                face = self.bm.faces.new([verts[a][c] for a, c in corners])
                face.normal_update()
                if flip is None:
                    flip = face.normal.dot(bd(*outward(i + 0.5, j + 0.5))) < 0
                if flip:
                    face.normal_flip()
                face.smooth = smooth
                for loop in face.loops:
                    for (a, c) in corners:
                        if loop.vert is verts[a][c]:
                            loop[self.uv].uv = uv(a, c)
                            break

    def quad(self, points, uvs, outward):
        verts = [self.bm.verts.new(b(*p)) for p in points]
        face = self.bm.faces.new(verts)
        face.normal_update()
        if face.normal.dot(bd(*outward)) < 0:
            face.normal_flip()
        for loop in face.loops:
            loop[self.uv].uv = uvs[verts.index(loop.vert)]

    def both(self, points, outward):
        """A face seen from both sides (colliders)."""
        self.quad(points, [(0, 0)] * len(points), outward)
        self.quad(points, [(0, 0)] * len(points), tuple(-c for c in outward))

    def object(self):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        if self.mat:
            mesh.materials.append(self.mat)
        return obj


def curved_face(mesh, radius, a0, a1, y0, y1, facing, rows=1):
    """A vertical face of a cylinder of `radius` from angle a0 to a1, facing out (+1) or in (-1)."""
    cols = max(1, math.ceil((a1 - a0) / STEP))
    angle = lambda i: a0 + (a1 - a0) * i / cols
    height = lambda j: y0 + (y1 - y0) * j / rows
    def pos(i, j):
        x, z = polar(angle(i), radius)
        return (x, height(j), z)
    mesh.grid(cols, rows, pos,
              lambda i, j: (radius * math.radians(angle(i)) / TILE, height(j) / TILE),
              lambda i, j: (facing * radial(angle(i))[0], 0, facing * radial(angle(i))[1]))


def annulus(mesh, r0, r1, a0, a1, y, up, rings=1):
    """A flat ring from r0 to r1 at height y, facing up (+1) or down (-1); planar UVs."""
    cols = max(1, math.ceil((a1 - a0) / STEP))
    angle = lambda i: a0 + (a1 - a0) * i / cols
    rad_at = lambda j: r0 + (r1 - r0) * j / rings
    def pos(i, j):
        x, z = polar(angle(i), rad_at(j))
        return (x, y, z)
    mesh.grid(cols, rings, pos, lambda i, j: (pos(i, j)[0] / TILE, pos(i, j)[2] / TILE), lambda i, j: (0, up, 0), smooth=False)


def radial_face(mesh, angle, r0, r1, y0, y1, side):
    """A vertical face along the radius at `angle`, facing counter-clockwise (+1) or clockwise (-1)."""
    x0, z0 = polar(angle, r0)
    x1, z1 = polar(angle, r1)
    tx, tz = -math.sin(math.radians(angle)) * side, math.cos(math.radians(angle)) * side
    mesh.quad([(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)],
              [(r0 / TILE, y0 / TILE), (r1 / TILE, y0 / TILE), (r1 / TILE, y1 / TILE), (r0 / TILE, y1 / TILE)], (tx, 0, tz))


def curved_wall(radius, a0, a1, y0, y1, inner_mat_mesh, outer_mat_mesh, ends=True):
    """A wall slab T thick centred on `radius`: both faces, its ends (door jambs); the top is under the ceiling."""
    if inner_mat_mesh:
        curved_face(inner_mat_mesh, radius - HT, a0, a1, y0, y1, -1)
    if outer_mat_mesh:
        curved_face(outer_mat_mesh, radius + HT, a0, a1, y0, y1, +1)
    if ends:
        jamb = outer_mat_mesh or inner_mat_mesh
        radial_face(jamb, a0, radius - HT, radius + HT, y0, y1, -1)
        radial_face(jamb, a1, radius - HT, radius + HT, y0, y1, +1)


def obox(mesh, cx, cy, cz, sx, sy, sz, rot):
    """A box centred at (cx, cy, cz), sx along its local X, sz along its local Z, turned `rot` degrees about Y the way
    Decentraland turns entities (local Z goes to (sin rot, cos rot))."""
    r = math.radians(rot)
    ax = (math.cos(r), -math.sin(r))
    az = (math.sin(r), math.cos(r))
    def corner(u, v, w):
        return (cx + ax[0] * u * sx / 2 + az[0] * w * sz / 2, cy + v * sy / 2, cz + ax[1] * u * sx / 2 + az[1] * w * sz / 2)
    faces = [
        ((1, 0, 0), [(1, -1, -1), (1, -1, 1), (1, 1, 1), (1, 1, -1)], (sz, sy)),
        ((-1, 0, 0), [(-1, -1, 1), (-1, -1, -1), (-1, 1, -1), (-1, 1, 1)], (sz, sy)),
        ((0, 0, 1), [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)], (sx, sy)),
        ((0, 0, -1), [(1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1)], (sx, sy)),
        ((0, 1, 0), [(-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)], (sx, sz)),
        ((0, -1, 0), [(-1, -1, 1), (1, -1, 1), (1, -1, -1), (-1, -1, -1)], (sx, sz)),
    ]
    for (nu, nv, nw), corners, (du, dv) in faces:
        out = (ax[0] * nu + az[0] * nw, nv, ax[1] * nu + az[1] * nw)
        uvs = [(0, 0), (du / TILE, 0), (du / TILE, dv / TILE), (0, dv / TILE)]
        mesh.quad([corner(*c) for c in corners], uvs, out)


# Every object made with Blender's primitives, kept to be joined per material at the end.
loose = []


def keep(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    loose.append(obj)
    return obj


def facing_rotation(direction):
    """The Euler rotation turning an object's local Z to a scene direction."""
    return Vector((0, 0, 1)).rotation_difference(bd(*direction).normalized()).to_euler()


def torus(at, normal, major, minor, mat, segments=(32, 6)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=segments[0], minor_segments=segments[1],
                                     location=b(*at), rotation=facing_rotation(normal))
    return keep(bpy.context.object, mat)


def cylinder(at, axis, radius, depth, mat, vertices=24, caps=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=b(*at), rotation=facing_rotation(axis),
                                        end_fill_type='NGON' if caps else 'NOTHING')
    return keep(bpy.context.object, mat)


def mark_sharp(obj, degrees=40):
    """Merges coincident vertices (a closed solid for the booleans) and keeps hard edges hard."""
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.001)
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.mesh.edges_select_sharp(sharpness=math.radians(degrees))
    bpy.ops.mesh.mark_sharp()
    bpy.ops.object.mode_set(mode='OBJECT')


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def cut(obj, cutters):
    """Removes the cutters' volumes from obj (exact boolean), then deletes the cutters."""
    if not cutters:
        return
    group = bpy.data.collections.new(f'{obj.name} cutters')
    scene.collection.children.link(group)
    for c in cutters:
        for coll in c.users_collection:
            coll.objects.unlink(c)
        group.objects.link(c)
    mod = obj.modifiers.new('Cut', 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.solver = 'EXACT'
    mod.operand_type = 'COLLECTION'
    mod.collection = group
    apply_modifiers(obj)
    for c in list(group.objects):
        bpy.data.objects.remove(c, do_unlink=True)
    bpy.data.collections.remove(group)


panels = Mesh('Light walls', PANEL)
dark_panels = Mesh('Reactor walls', PANEL_DARK)
deck = Mesh('Deck', DECK)
ground = Mesh('Moon ground', GROUND)
trims = Mesh('Trims', TRIM)
glows = Mesh('Light bands', GLOW)
glass = Mesh('Glass', GLASS)
ceiling = Mesh('Ceilings', PANEL)
machines = {'trim': Mesh('Machinery', TRIM), 'yellow': Mesh('Crates', YELLOW), 'blue': Mesh('Containers', BLUE), 'screen': Mesh('Screens', SCREEN)}

RING_IN, RING_OUT, HULL = R['reactorR'], R['ringOut'], R['hullR']
RING_MID = R['ringMid']


def gaps(radius, doors):
    """Door gaps on a circular wall as (centre, half angle) in degrees, as in ship-layout.ts."""
    return sorted((d['angle'], math.degrees(d['width'] / 2 / radius)) for d in doors)


def wall_spans(radius, doors):
    """The angle spans of a circular wall between its doors."""
    g = gaps(radius, doors)
    if not g:
        return [(0.0, 360.0)]
    spans = []
    for k, (a, half) in enumerate(g):
        na, nhalf = g[(k + 1) % len(g)]
        spans.append((a + half, na - nhalf + (360 if k + 1 == len(g) else 0)))
    return spans


# 1. The deck and the Moon's ground -----------------------------------------------------------------------------------
E = 0.05
ground.quad([(E, -0.01, E), (64 - E, -0.01, E), (64 - E, -0.01, 64 - E), (E, -0.01, 64 - E)],
            [(0, 0), (64 / 16, 0), (64 / 16, 64 / 16), (0, 64 / 16)], (0, 1, 0))
for r0, r1, rings in ((0.0, RING_IN, 6), (RING_IN, RING_OUT, 2), (RING_OUT, HULL, 4)):
    annulus(deck, max(r0, 0.001), r1, 0, 360, 0.02, 1, rings)
# Runway lines along the ring's floor, a dark border at the foot of every wall.
for r in (RING_IN + HT + 0.55, RING_OUT - HT - 0.55):
    annulus(glows, r - 0.04, r + 0.04, 0, 360, 0.03, 1)


# 2. Circular walls: the hull, the ring's outer wall, the reactor's wall --------------------------------------------------
def plinth_and_bands(radius, spans, side, bands):
    """A dark plinth at the foot of a wall face, light bands across it at the given heights; side -1 for the face
    toward the centre, +1 for the face away from it."""
    face = radius + side * HT
    for a0, a1 in spans:
        curved_face(trims, face + side * 0.05, a0, a1, 0.0, 0.25, side)
        annulus(trims, min(face, face + side * 0.05), max(face, face + side * 0.05), a0, a1, 0.25, 1)
        for y in bands:
            curved_face(glows, face + side * 0.02, a0 + 0.3, a1 - 0.3, y, y + 0.08, side)


ring_spans = wall_spans(RING_OUT, R['ringDoors'])
reactor_spans = wall_spans(RING_IN, R['reactorDoors'])
for a0, a1 in ring_spans:
    curved_wall(RING_OUT, a0, a1, 0, H, panels, panels)
for a0, a1 in reactor_spans:
    curved_wall(RING_IN, a0, a1, 0, H, dark_panels, panels)
# Lintels over the doors, from the door's top to the ceiling.
for radius, doors, inner in ((RING_OUT, R['ringDoors'], panels), (RING_IN, R['reactorDoors'], dark_panels)):
    for a, half in gaps(radius, doors):
        curved_face(inner, radius - HT, a - half, a + half, DOOR_H, H, -1)
        curved_face(panels, radius + HT, a - half, a + half, DOOR_H, H, +1)
        annulus(trims, radius - HT, radius + HT, a - half, a + half, DOOR_H, -1)
# Ring side: bands under the vault's spring; pod side: a band at 4.6 m; reactor side: a band at 5.5 m.
plinth_and_bands(RING_OUT, ring_spans, -1, [SPRING - 0.25])
plinth_and_bands(RING_OUT, ring_spans, +1, [4.6])
plinth_and_bands(RING_IN, reactor_spans, +1, [SPRING - 0.25])
plinth_and_bands(RING_IN, reactor_spans, -1, [5.5])

# The hull in bays: one per room along it, with its round portholes cut out; the closed machinery between them plain.
PORT = R['portholes']
pods = sorted(R['pods'], key=lambda p: p['from'])
bays = []
for pod in pods:
    bays.append((pod['from'], pod['to'], pod))
cursor = None
plain = []
edges = sorted([(p['from'], p['to']) for p in pods])
for k, (a0, a1) in enumerate(edges):
    na0 = edges[(k + 1) % len(edges)][0] + (360 if k + 1 == len(edges) else 0)
    if na0 > a1 + 1e-6:
        plain.append((a1, na0))
for a0, a1 in plain:
    curved_face(panels, HULL - HT, a0, a1, 0, H, -1)
portholes = 0
hull_objects = []
for a0, a1, pod in bays:
    span = math.radians(a1 - a0) * HULL
    count = max(1, int(span // PORT['every']))
    centres = [a0 + (a1 - a0) * (k + 0.5) / count for k in range(count)]
    bay = Mesh(f'Hull {pod["name"]}', PANEL)
    # A closed slab (both faces, top, bottom, ends) so the boolean has a solid to cut.
    curved_face(bay, HULL - HT, a0, a1, 0, H, -1, rows=3)
    curved_face(bay, HULL + HT, a0, a1, 0, H, +1, rows=1)
    annulus(bay, HULL - HT, HULL + HT, a0, a1, H, 1)
    annulus(bay, HULL - HT, HULL + HT, a0, a1, 0, -1)
    radial_face(bay, a0, HULL - HT, HULL + HT, 0, H, -1)
    radial_face(bay, a1, HULL - HT, HULL + HT, 0, H, +1)
    obj = bay.object()
    mark_sharp(obj)
    cutters = []
    for a in centres:
        x, z = polar(a, HULL)
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=PORT['diameter'] / 2, depth=2.0, location=b(x, PORT['height'], z),
                                            rotation=facing_rotation((*radial(a)[:1], 0, radial(a)[1])))
        cutters.append(bpy.context.object)
        n = (radial(a)[0], 0, radial(a)[1])
        fx, fz = polar(a, HULL - HT - 0.06)
        torus((fx, PORT['height'], fz), n, PORT['diameter'] / 2 + 0.1, 0.14, TRIM, (32, 6))
        gx, gz = polar(a, HULL - HT - 0.2)
        torus((gx, PORT['height'], gz), n, PORT['diameter'] / 2 - 0.04, 0.035, GLOW, (32, 4))
        cx_, cz_ = polar(a, HULL)
        cylinder((cx_, PORT['height'], cz_), n, PORT['diameter'] / 2 + 0.02, 0.03, GLASS, 32)
        portholes += 1
    cut(obj, cutters)
    hull_objects.append(obj)
# The hull's plinth and a band at 4.6 m, inside, in every bay.
plinth_and_bands(HULL, [(p['from'], p['to']) for p in pods], -1, [4.6])

# 3. Radial walls between the pods, with the lane's doors ----------------------------------------------------------------
radial_angles = sorted({p['from'] % 360 for p in pods} | {p['to'] % 360 for p in pods})
lane_doors = {d['angle']: d for d in R['laneDoors']}
for angle in radial_angles:
    door = lane_doors.get(angle)
    spans = [(RING_OUT + HT, door['radius'] - door['width'] / 2), (door['radius'] + door['width'] / 2, HULL - HT)] if door else [(RING_OUT + HT, HULL - HT)]
    t = (-math.sin(math.radians(angle)), math.cos(math.radians(angle)))
    for r0, r1 in spans:
        mid = (r0 + r1) / 2
        x, z = polar(angle, mid)
        obox(panels, x, H / 2, z, T, H, r1 - r0, 90 - angle)
        for side in (-1, 1):
            obox(trims, x + t[0] * side * (HT + 0.025), 0.125, z + t[1] * side * (HT + 0.025), 0.05, 0.25, r1 - r0, 90 - angle)
            obox(glows, x + t[0] * side * (HT + 0.01), 4.64, z + t[1] * side * (HT + 0.01), 0.02, 0.08, r1 - r0 - 0.6, 90 - angle)
    if door:
        x, z = polar(angle, door['radius'])
        obox(panels, x, (DOOR_H + H) / 2, z, T, H - DOOR_H, door['width'], 90 - angle)

# 4. The ring's vault, ribbed, with round skylights ------------------------------------------------------------------------
VAULT_COLS, VAULT_ROWS = 144, 18
vault = Mesh('Vault', PANEL)
def vault_point(theta, phi, inset=0.0):
    r = RING_MID + (VAULT_R - inset) * math.cos(phi)
    x, z = polar(theta, r)
    return (x, SPRING + (VAULT_R - inset) * math.sin(phi), z)
vault.grid(VAULT_COLS, VAULT_ROWS,
           lambda i, j: vault_point(360 * i / VAULT_COLS, math.pi * j / VAULT_ROWS),
           lambda i, j: (math.radians(360 * i / VAULT_COLS) * RING_MID / TILE, math.pi * j / VAULT_ROWS * VAULT_R / TILE),
           lambda i, j: tuple(-c for c in (math.cos(math.pi * j / VAULT_ROWS) * radial(360 * i / VAULT_COLS)[0], math.sin(math.pi * j / VAULT_ROWS),
                                           math.cos(math.pi * j / VAULT_ROWS) * radial(360 * i / VAULT_COLS)[1])))
vault_obj = vault.object()
mark_sharp(vault_obj)
solid = vault_obj.modifiers.new('Thick', 'SOLIDIFY')
solid.thickness = 0.1
apply_modifiers(vault_obj)
mark_sharp(vault_obj)
cutters = []
skylights = [k * R['skylightEvery'] + R['skylightEvery'] / 2 for k in range(int(360 // R['skylightEvery']))]
for a in skylights:
    x, z = polar(a, RING_MID)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.95, depth=2.0, location=b(x, H, z))
    cutters.append(bpy.context.object)
    cylinder((x, H + 0.06, z), (0, 1, 0), 0.97, 0.03, GLASS, 32)
    torus((x, H - 0.1, z), (0, 1, 0), 1.0, 0.07, GLOW, (32, 4))
# The doors cut through the vault's foot as well, up to their top.
for radius, doors, inward in ((RING_OUT, R['ringDoors'], -1), (RING_IN, R['reactorDoors'], +1)):
    for d in doors:
        x, z = polar(d['angle'], radius + inward * 0.4)
        box = Mesh(f'Cutter {d["name"]}', None)
        obox(box, x, DOOR_H / 2 - 0.1, z, d['width'], DOOR_H + 0.2, 1.4, 90 - d['angle'])
        c = box.object()
        mark_sharp(c)
        cutters.append(c)
cut(vault_obj, cutters)
# Arched ribs across the vault every 8 degrees (none at a skylight), their pilasters down both walls (none at a door).
door_angles = [(d['angle'], math.degrees(d['width'] / 2 / RING_OUT) + 1.5) for d in R['ringDoors']] + \
              [(d['angle'], math.degrees(d['width'] / 2 / RING_IN) + 2.0) for d in R['reactorDoors']]
for k in range(45):
    theta = k * 8
    if any(abs((theta - s + 180) % 360 - 180) < 4 for s in skylights):
        continue
    half = math.degrees(0.14 / RING_MID)
    inward = lambda j: tuple(-c for c in (math.cos(math.pi * j / 16) * radial(theta)[0], math.sin(math.pi * j / 16), math.cos(math.pi * j / 16) * radial(theta)[1]))
    trims.grid(1, 16, lambda i, j: vault_point(theta - half + 2 * half * i, math.pi * j / 16, 0.07),
               lambda i, j: (i * 0.07, j * 0.5), lambda i, j: inward(j))
    for side in (-1, 1):
        edge = theta + side * half
        tangent = (-math.sin(math.radians(edge)) * side, 0, math.cos(math.radians(edge)) * side)
        trims.grid(1, 16, lambda i, j: vault_point(edge, math.pi * j / 16, 0.07 * i), lambda i, j: (i * 0.07, j * 0.5), lambda i, j: tangent,
                   smooth=False)
    for radius, side, doors in ((RING_OUT - HT, -1, R['ringDoors']), (RING_IN + HT, +1, R['reactorDoors'])):
        wall_r = RING_OUT if side < 0 else RING_IN
        if any(abs((theta - d['angle'] + 180) % 360 - 180) < math.degrees(d['width'] / 2 / wall_r) + 1.5 for d in doors):
            continue
        x, z = polar(theta, radius + side * 0.04)
        obox(trims, x, SPRING / 2, z, 0.28, SPRING, 0.08, 90 - theta)
# Light bands along the vault, high on both sides.
for phi in (math.radians(55), math.radians(125)):
    r = RING_MID + (VAULT_R - 0.03) * math.cos(phi)
    torus((CX, SPRING + (VAULT_R - 0.03) * math.sin(phi), CZ), (0, 1, 0), r, 0.04, GLOW, (180, 4))

# 5. The reactor hall: glass dome, ribs, pillars, the hanging core -------------------------------------------------------
DOME_TOP = R['domeTop']
cap_h = DOME_TOP - H
sphere_r = (RING_IN ** 2 + cap_h ** 2) / (2 * cap_h)
sphere_y = DOME_TOP - sphere_r
def dome_point(theta, t, grow=0.0):
    """A point of the dome: theta around, t from its foot (0) to its top (1)."""
    foot = math.asin(RING_IN / sphere_r)
    polar_angle = foot * (1 - t)
    rr = (sphere_r + grow) * math.sin(polar_angle)
    x, z = polar(theta, rr)
    return (x, sphere_y + (sphere_r + grow) * math.cos(polar_angle), z)
glass.grid(64, 10, lambda i, j: dome_point(360 * i / 64, j / 10), lambda i, j: (i / 8, j / 4), lambda i, j: (0, -1, 0))
# Sixteen ribs from the dome's foot to the top ring, as wide at the top as at the foot.
for k in range(16):
    theta = k * 22.5
    def rib_point(i, j, theta=theta):
        x, y, z = dome_point(theta, 0.82 * j / 12, -0.08)
        rr = math.hypot(x - CX, z - CZ)
        return (*polar(theta + (2 * i - 1) * math.degrees(0.11 / rr), rr)[:1], y, polar(theta + (2 * i - 1) * math.degrees(0.11 / rr), rr)[1])
    trims.grid(1, 12, rib_point, lambda i, j: (i * 0.05, j * 0.4), lambda i, j: (0, -1, 0))
for t, minor in ((0.0, 0.3), (0.45, 0.08), (0.8, 0.07)):
    x, y, z = dome_point(0, t, -0.1)
    torus((CX, y, CZ), (0, 1, 0), math.hypot(x - CX, z - CZ), minor, TRIM if t == 0 else GLOW, (96, 6))
for k in range(4):
    x, z = polar(45 + 90 * k, R['pillarRadius'])
    cylinder((x, H / 2, z), (0, 1, 0), R['pillarSize'], H, TRIM, 24)
    cylinder((x, 0.2, z), (0, 1, 0), R['pillarSize'] + 0.18, 0.4, TRIM, 24)
    cylinder((x, H - 0.25, z), (0, 1, 0), R['pillarSize'] + 0.2, 0.5, TRIM, 24)
    for y in (1.3, 3.9):
        torus((x, y, z), (0, 1, 0), R['pillarSize'] + 0.02, 0.05, GLOW, (24, 4))
# The core hangs from the dome's top: a shaft of light and three rings, all above the mimic's head (founder, 20 Nov: no
# core cylinder on the floor, it hid the mimic's entrance).
cylinder((CX, (7.4 + DOME_TOP) / 2, CZ), (0, 1, 0), 0.5, DOME_TOP - 7.4, CORE, 24)
cylinder((CX, 7.3, CZ), (0, 1, 0), 0.75, 0.25, TRIM, 24)
for y, r in ((8.0, 1.9), (9.0, 1.5), (10.0, 1.1)):
    torus((CX, y, CZ), (0, 1, 0), r, 0.07, CORE, (48, 4))

# 6. The pods' ceiling ---------------------------------------------------------------------------------------------------
annulus(ceiling, RING_OUT + HT, HULL - HT, 0, 360, H, -1, 2)
annulus(glows, (RING_OUT + HULL) / 2 - 0.08, (RING_OUT + HULL) / 2 + 0.08, 0, 360, H - 0.02, -1)
for k in range(36):
    theta = k * 10
    x, z = polar(theta, (RING_OUT + HULL) / 2)
    obox(trims, x, H - 0.09, z, 0.22, 0.18, HULL - RING_OUT - T, 90 - theta)

# 7. Door frames: dark jambs standing out of the wall with a light strip, a dark lintel --------------------------------------
for d in PLAN['DOORS']:
    angle = math.degrees(math.atan2(d['z'] - CZ, d['x'] - CX))
    radius = math.hypot(d['x'] - CX, d['z'] - CZ)
    curved = abs((d['rotationY'] - (90 - angle) + 180) % 360 - 180) < 1
    if curved:
        # On a circular wall: jambs on the circle at the gap's edges, a curved lintel band over the gap.
        half = math.degrees(d['width'] / 2 / radius)
        for side in (-1, 1):
            ja = angle + side * (half + math.degrees(0.16 / radius))
            jx, jz = polar(ja, radius)
            obox(trims, jx, DOOR_H / 2, jz, 0.32, DOOR_H, T + 0.24, 90 - ja)
            ga = angle + side * (half + math.degrees(0.01 / radius))
            gx, gz = polar(ga, radius)
            obox(glows, gx, DOOR_H / 2, gz, 0.02, DOOR_H - 0.6, T + 0.1, 90 - ga)
        a0, a1 = angle - half - math.degrees(0.32 / radius), angle + half + math.degrees(0.32 / radius)
        curved_face(trims, radius - HT - 0.12, a0, a1, DOOR_H, DOOR_H + 0.3, -1)
        curved_face(trims, radius + HT + 0.12, a0, a1, DOOR_H, DOOR_H + 0.3, +1)
        annulus(trims, radius - HT - 0.12, radius + HT + 0.12, a0, a1, DOOR_H, -1)
    else:
        rot = d['rotationY']
        r = math.radians(rot)
        ax = (math.cos(r), -math.sin(r))
        for side in (-1, 1):
            jx = d['x'] + ax[0] * side * (d['width'] / 2 + 0.16)
            jz = d['z'] + ax[1] * side * (d['width'] / 2 + 0.16)
            obox(trims, jx, DOOR_H / 2, jz, 0.32, DOOR_H, T + 0.24, rot)
            obox(glows, jx - ax[0] * side * 0.17, DOOR_H / 2, jz - ax[1] * side * 0.17, 0.02, DOOR_H - 0.6, T + 0.1, rot)
        obox(trims, d['x'], DOOR_H + 0.15, d['z'], d['width'] + 0.64, 0.3, T + 0.24, rot)

# 8. Machinery to run around, each block as the plan has it ----------------------------------------------------------------
for block in R['blocks']:
    x, z = polar(block['angle'], block['radius'])
    out = radial(block['angle'])
    rot = 90 - block['angle']
    name = block['name']
    if name == 'Turbine':
        s = block['size']
        cylinder((x, 1.7, z), (0, 1, 0), s - 0.1, 3.4, TRIM, 32)
        cylinder((x, 0.15, z), (0, 1, 0), s, 0.3, TRIM, 32)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=8, radius=s - 0.1, location=b(x, 3.4, z))
        dome = keep(bpy.context.object, PANEL)
        dome.scale = (1, 1, 0.35)
        for y in (0.9, 1.9, 2.9):
            torus((x, y, z), (0, 1, 0), s - 0.08, 0.05, GLOW, (32, 4))
        for k in range(6):
            px, pz = x + math.cos(k * math.pi / 3) * (s - 0.02), z + math.sin(k * math.pi / 3) * (s - 0.02)
            cylinder((px, 1.7, pz), (0, 1, 0), 0.09, 3.4, PANEL, 8)
    elif name == 'Telescope':
        s = block['size']
        cylinder((x, 0.45, z), (0, 1, 0), s - 0.1, 0.9, TRIM, 32)
        torus((x, 0.92, z), (0, 1, 0), s - 0.12, 0.04, GLOW, (32, 4))
        cylinder((x, 1.5, z), (0, 1, 0), 0.35, 1.2, TRIM, 16)
        tilt = math.radians(40)
        axis = (out[0] * math.sin(tilt), math.cos(tilt), out[1] * math.sin(tilt))
        cylinder((x, 2.6, z), axis, 0.34, 2.6, PANEL, 24)
        torus((x + axis[0] * 1.3, 2.6 + axis[1] * 1.3, z + axis[2] * 1.3), axis, 0.36, 0.05, GLOW, (24, 4))
    else:
        hr, ha = block['halfRadial'], block['halfAlong']
        if name == 'Crates':
            for i in (-1, 1):
                for j in (-1, 1):
                    obox(machines['yellow'], x + out[0] * i * hr / 2 - out[1] * j * ha / 2, 0.58, z + out[1] * i * hr / 2 + out[0] * j * ha / 2,
                         ha - 0.06, 1.16, hr - 0.06, rot + 4 * i * j)
            obox(machines['yellow'], x, 1.74, z, ha - 0.1, 1.16, hr - 0.1, rot + 12)
        elif name == 'Containers':
            obox(machines['blue'], x, 1.3, z, 2 * ha, 2.6, 2 * hr, rot)
            for k in range(9):
                t = -ha + 0.25 + k * (2 * ha - 0.5) / 8
                for side in (-1, 1):
                    obox(trims, x - out[1] * t + out[0] * side * (hr + 0.02), 1.3, z + out[0] * t + out[1] * side * (hr + 0.02), 0.12, 2.5, 0.05, rot)
        elif name == 'Pumps':
            obox(machines['trim'], x, 0.6, z, 2 * ha, 1.2, 2 * hr, rot)
            for k in (-1, 0, 1):
                px, pz = x - out[1] * k * ha * 0.62, z + out[0] * k * ha * 0.62
                cylinder((px, 1.5, pz), (0, 1, 0), 0.34, 0.6, PANEL, 20)
                torus((px, 1.82, pz), (0, 1, 0), 0.3, 0.04, GLOW, (20, 4))
        elif name == 'Command table':
            obox(machines['trim'], x, 0.5, z, 2 * ha, 1.0, 2 * hr, rot)
            obox(machines['screen'], x, 1.01, z, 2 * ha - 0.3, 0.02, 2 * hr - 0.3, rot)

# 9. Colliders: the plan's walls and round obstacles, and the deck -------------------------------------------------------------
walls_collider = Mesh('Walls_collider', None)
for w in PLAN['WALLS']:
    dx, dz = w['x2'] - w['x1'], w['z2'] - w['z1']
    length = math.hypot(dx, dz)
    if length < 0.01:
        continue
    rot = math.degrees(math.atan2(dx, dz))
    obox(walls_collider, (w['x1'] + w['x2']) / 2, H / 2, (w['z1'] + w['z2']) / 2, T, H, length + 0.02, rot)
for c in PLAN['CIRCLES']:
    n = 12
    pts = [(c['x'] + c['r'] / math.cos(math.pi / n) * math.cos(2 * math.pi * k / n), c['z'] + c['r'] / math.cos(math.pi / n) * math.sin(2 * math.pi * k / n)) for k in range(n)]
    for k in range(n):
        (x0, z0), (x1, z1) = pts[k], pts[(k + 1) % n]
        mx, mz = (x0 + x1) / 2 - c['x'], (z0 + z1) / 2 - c['z']
        walls_collider.quad([(x0, 0, z0), (x1, 0, z1), (x1, H, z1), (x0, H, z0)], [(0, 0)] * 4, (mx, 0, mz))
deck_collider = Mesh('Deck_collider', None)
obox(deck_collider, 32, -0.1, 32, 64 - 2 * E, 0.2, 64 - 2 * E, 0)
# The roofs: coarse copies of the vault, the pods' ceiling and the dome, seen from both sides (a run and a double jump
# reach 3.5 m, the vault's foot is at 3.2 m).
roofs_collider = Mesh('Roofs_collider', None)
for i in range(60):
    t0, t1 = 6 * i, 6 * (i + 1)
    for j in range(6):
        p0, p1 = math.pi * j / 6, math.pi * (j + 1) / 6
        mid_t, mid_p = (t0 + t1) / 2, (p0 + p1) / 2
        roofs_collider.both([vault_point(t0, p0), vault_point(t1, p0), vault_point(t1, p1), vault_point(t0, p1)],
                            (-math.cos(mid_p) * radial(mid_t)[0], -math.sin(mid_p), -math.cos(mid_p) * radial(mid_t)[1]))
    def ceiling_point(t, r):
        x, z = polar(t, r)
        return (x, H, z)
    roofs_collider.both([ceiling_point(t0, RING_OUT), ceiling_point(t1, RING_OUT), ceiling_point(t1, HULL), ceiling_point(t0, HULL)], (0, -1, 0))
for i in range(24):
    for j in range(4):
        roofs_collider.both([dome_point(15 * i, j / 4), dome_point(15 * (i + 1), j / 4), dome_point(15 * (i + 1), (j + 1) / 4), dome_point(15 * i, (j + 1) / 4)], (0, -1, 0))

objects = [m.object() for m in (panels, dark_panels, deck, ground, trims, glows, glass, ceiling, walls_collider, deck_collider, roofs_collider, *machines.values())]
objects += hull_objects + [vault_obj]

# Join the primitives into the objects of their material.
by_material = {}
for obj in loose:
    by_material.setdefault(obj.data.materials[0].name, []).append(obj)
for name, group in by_material.items():
    bpy.ops.object.select_all(action='DESELECT')
    for obj in group:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = group[0]
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.ops.object.join()
    group[0].name = f'{name} pieces'
    objects.append(group[0])

triangles = 0
for o in bpy.context.scene.objects:
    if o.type == 'MESH' and not o.name.endswith('_collider'):
        triangles += sum(len(p.vertices) - 2 for p in o.data.polygons)
print(f'SHELL round: {portholes} portholes, {len(skylights)} skylights, about {triangles} visible triangles, '
      f'{len([o for o in bpy.context.scene.objects if o.type == "MESH"])} meshes')

if '--blend' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=OUT.replace('.glb', '.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                          export_image_format='AUTO', export_materials='EXPORT', export_cameras=False,
                          export_lights=False, export_yup=True)
print('EXPORTED', OUT)
