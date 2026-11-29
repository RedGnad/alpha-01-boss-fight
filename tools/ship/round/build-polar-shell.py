"""Builds the round ship v2's shell in Blender from its polar plan (src/shared/ship-layout.ts, ROUND2, exported by
tools/ship/export-plan.mjs), as one GLB at the scene's origin (founder, 23 Nov 2026: "une v2 un peu plus complexe...
une plus grande map"; the look of v1 kept: the Sci-fi pack's light panels, curved and vaulted corridors, round
portholes):
  - the deck, the Moon's ground outside;
  - every wall of the plan, modelled only on the sides someone can see, with a dark plinth and a light band;
  - the hull, pierced by round portholes wherever a space runs along it (the galleries, the bridge, the lobby);
  - roofs by space: the ring and the galleries under a vault with round skylights and arched ribs, the passages and
    the airlock tube under a tube vault, the reactor under its ribbed glass dome with a hanging core, the lobby under a
    glass roof on dark beams (founder, 23 Nov), flat ceilings with a ring of light elsewhere;
  - door frames with glowing jambs, lintels up to the ceiling; machinery for every block;
  - collision meshes named *_collider (the scene sets visible 0, invisible 3): the plan's walls and round obstacles,
    every roof (so nobody jumps through a ceiling, founder, 23 Nov), the deck.
Blender: Z up, a scene position (x, y, z) is Blender (-x, -z, y). Run:
  Blender --background --factory-startup --python tools/ship/round/build-polar-shell.py -- <plan.json> <scene root> <out.glb>
"""
import bpy, bmesh, json, math, os, random, sys
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
PLAN = json.load(open(ARGS[0]))
ROOT = ARGS[1]
OUT = ARGS[2]
P = PLAN['POLAR']
CX, CZ = P['centre']['x'], P['centre']['z']
SIZE = P['size']
HULL = P['hullR']
H = PLAN['WALL_HEIGHT']
T = PLAN['WALL_THICKNESS']
HT = T / 2
DOOR_H = PLAN['DOOR_HEIGHT']
TILE = 4.0
STEP = 2.0
PACK = f'{ROOT}/assets/asset-packs'
LAYERS = P['layers']
ROOFS = P['roofs']
OPEN = [tuple(pair) for pair in P['open']]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def b(x, y, z):
    return Vector((-x, -z, y))


def bd(dx, dy, dz):
    return Vector((-dx, -dz, dy))


def polar(angle, radius):
    a = math.radians(angle)
    return CX + radius * math.cos(a), CZ + radius * math.sin(a)


def radial(angle):
    a = math.radians(angle)
    return math.cos(a), math.sin(a)


def tangent(angle):
    a = math.radians(angle)
    return -math.sin(a), math.cos(a)


def angle_in(angle, a0, a1):
    if a1 - a0 >= 360:
        return True
    return (angle - a0) % 360 <= (a1 - a0) % 360 + 1e-9


def space_in(k, angle):
    if k < 0 or k >= len(LAYERS):
        return None
    for s in LAYERS[k]['spaces']:
        if angle_in(angle, s['from'], s['to']):
            return s['name']
    return None


def roof_of(name):
    return ROOFS.get(name, {'kind': 'flat'})


# Materials -----------------------------------------------------------------------------------------------------------
def material(name, color=(0.5, 0.5, 0.5, 1), metallic=0.2, roughness=0.45, image=None, normal=None, emission=None, glow=1.0,
             alpha=None, two_sided=False, emission_image=None, image_alpha=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if image is not None:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image if isinstance(image, bpy.types.Image) else bpy.data.images.load(image, check_existing=True)
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if image_alpha:
            links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
            try:
                mat.surface_render_method = 'BLENDED'
            except AttributeError:
                mat.blend_method = 'BLEND'
    if normal:
        ntex = nodes.new('ShaderNodeTexImage')
        ntex.image = bpy.data.images.load(normal, check_existing=True)
        ntex.image.colorspace_settings.name = 'Non-Color'
        nmap = nodes.new('ShaderNodeNormalMap')
        links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    if emission:
        bsdf.inputs['Emission Color'].default_value = emission
        bsdf.inputs['Emission Strength'].default_value = glow
    if emission_image:
        etex = nodes.new('ShaderNodeTexImage')
        etex.image = bpy.data.images.load(emission_image, check_existing=True)
        links.new(etex.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = glow
    if alpha is not None:
        bsdf.inputs['Alpha'].default_value = alpha
        try:
            mat.surface_render_method = 'BLENDED'
        except AttributeError:
            mat.blend_method = 'BLEND'
    mat.use_backface_culling = not two_sided
    return mat


# SHELL_STYLE=lunar: the base's own matter instead of the Sci-fi pack's panels (founder, 26 Nov; a sample, the
# textures by tools/ship/make-lunar-textures.py): printed regolith walls, a pale composite deck, off-white structure.
LUNAR = os.environ.get('SHELL_STYLE') == 'lunar'
TEX = f'{ROOT}/tools/ship/textures'
# SHELL_STYLE=kit: the base's own surfaces, baked from our modelled wall, plating and deck (tools/base-kit/bake-tiles.py;
# founder, 26 Nov: "faire comme on a maintenant mais avec nos vrais assets... un intérieur high tech, corrompu avec des
# traces de bataille"), and a state for each space (STATE below): its walls' leds and screens, its light bands, and
# what the crew's fight and the mimic left there.
KIT = os.environ.get('SHELL_STYLE') == 'kit'
# KIT_TEXTURES: another folder of the kit's textures (a trial of a new finish, before it replaces these).
KTEX = os.environ.get('KIT_TEXTURES') or f'{ROOT}/tools/base-kit/textures'
WALLS = {}
if KIT:
    # The pack's surfaces set the light the founder calls right (26 Nov: "on avait fait un bon travail de lumière,
    # c'était parfait avant"): the same metal and roughness as theirs, textures as bright as theirs (finish-tiles.py),
    # darker walls in the reactor as before.
    # One calm wall for every space (founder, 26 Nov, of the first kit's busy tile: "trop chargé... beaucoup de bruit
    # visuel"); a space's state is in what is placed there (terminals, burns, growths: "What happened here" below).
    WALL = material('Walls', metallic=0.2, roughness=0.42, image=f'{KTEX}/wall.jpg', normal=f'{KTEX}/wall_normal.png')
    for state in ('intact', 'alert', 'taken'):
        WALLS[state] = WALL
    WALLS['reactor'] = material('Walls reactor', metallic=0.25, roughness=0.4, image=f'{KTEX}/wall_dark.jpg', normal=f'{KTEX}/wall_normal.png')
    # The equipment bay, the same wall with what a base carries (bake-tiles.py, wall_tech), its leds and screen in
    # its space's state; used in zones only (bay_is_tech below).
    BAYS = {state: material(f'Bays {state}', metallic=0.2, roughness=0.42, image=f'{KTEX}/wall_tech.jpg', normal=f'{KTEX}/wall_tech_normal.png',
                            emission_image=f'{KTEX}/wall_tech_emit_{state}.jpg', glow=3.0) for state in ('intact', 'alert', 'taken')}
    BAYS['reactor'] = material('Bays reactor', metallic=0.25, roughness=0.4, image=f'{KTEX}/wall_tech_dark.jpg', normal=f'{KTEX}/wall_tech_normal.png',
                               emission_image=f'{KTEX}/wall_tech_emit_taken.jpg', glow=3.0)
    STENCIL = material('Stencils', metallic=0.0, roughness=0.8, image=f'{KTEX}/stencils.png', image_alpha=True)
    STENCIL_WORDS = json.load(open(f'{KTEX}/stencils.json'))
    PANEL = WALLS['alert']
    PANEL_DARK = WALLS['reactor']
    DECK = material('Deck plates', metallic=0.15, roughness=0.5, image=f'{KTEX}/deck.jpg', normal=f'{KTEX}/deck_normal.png')
    TRIM = material('Dark steel', color=(0.16, 0.17, 0.2, 1), metallic=0.5, roughness=0.4)
elif LUNAR:
    PANEL = material('Light panels', metallic=0.0, roughness=0.9, image=f'{TEX}/lunar_wall.jpg', normal=f'{TEX}/lunar_wall_normal.png')
    PANEL_DARK = material('Dark panels', metallic=0.0, roughness=0.85, image=f'{TEX}/lunar_wall_dark.jpg', normal=f'{TEX}/lunar_wall_dark_normal.png')
    DECK = material('Deck plates', metallic=0.0, roughness=0.6, image=f'{TEX}/lunar_floor.jpg', normal=f'{TEX}/lunar_floor_normal.png')
    TRIM = material('Dark steel', color=(0.8, 0.8, 0.78, 1), metallic=0.1, roughness=0.45)
else:
    PANEL = material('Light panels', metallic=0.2, roughness=0.42, image=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Portable_basecolor.png',
                     normal=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Portable_normal.png')
    PANEL_DARK = material('Dark panels', metallic=0.25, roughness=0.4, image=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Unportable_basecolor.png',
                          normal=f'{PACK}/lab_wall_panel/lab_wall_panel/Wall_Unportable_normal.png')
    DECK = material('Deck plates', metallic=0.15, roughness=0.5, image=f'{PACK}/lab_floor_tile/lab_floor_tile/Floor_Portable_basecolor.png',
                    normal=f'{PACK}/lab_floor_tile/lab_floor_tile/Floor_Portable_normal.png')
    TRIM = material('Dark steel', color=(0.16, 0.17, 0.2, 1), metallic=0.5, roughness=0.4)
# Plain plating for what is no wall (vaults, ceilings, round props): the kit's own, else the walls' panels.
PLATE = material('Plating', metallic=0.2, roughness=0.42, image=f'{KTEX}/plate.jpg', normal=f'{KTEX}/plate_normal.png') if KIT else PANEL
GLOW_TAKEN = material('Infection light', color=(0.4, 0.02, 0.25, 1), metallic=0.0, roughness=0.3, emission=(1.0, 0.1, 0.62, 1), glow=5.0)
MIMIC = material('Mimic matter', color=(0.012, 0.012, 0.016, 1), metallic=0.3, roughness=0.3)
EMBER = material('Mimic ember', color=(0.3, 0.02, 0.2, 1), metallic=0.0, roughness=0.3, emission=(1.0, 0.1, 0.62, 1), glow=6.0)
SOOT = material('Soot', metallic=0.0, roughness=0.95, image=f'{KTEX}/soot.png', image_alpha=True) if KIT else None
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
        verts = [[self.bm.verts.new(b(*pos(i, j))) for j in range(rows + 1)] for i in range(cols + 1)]
        flip = None
        for i in range(cols):
            for j in range(rows):
                corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                try:
                    face = self.bm.faces.new([verts[a][c] for a, c in corners])
                except ValueError:
                    continue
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
    mesh.grid(cols, rows, pos, lambda i, j: (radius * math.radians(angle(i)) / TILE, height(j) / TILE),
              lambda i, j: (facing * radial(angle(i))[0], 0, facing * radial(angle(i))[1]))


def annulus(mesh, r0, r1, a0, a1, y, up, rings=1, step=STEP):
    cols = max(1, math.ceil((a1 - a0) / step))
    angle = lambda i: a0 + (a1 - a0) * i / cols
    def pos(i, j):
        x, z = polar(angle(i), r0 + (r1 - r0) * j / rings)
        return (x, y, z)
    mesh.grid(cols, rings, pos, lambda i, j: (pos(i, j)[0] / TILE, pos(i, j)[2] / TILE), lambda i, j: (0, up, 0), smooth=False)


def radial_face(mesh, angle, r0, r1, y0, y1, side):
    x0, z0 = polar(angle, r0)
    x1, z1 = polar(angle, r1)
    tx, tz = tangent(angle)
    mesh.quad([(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)],
              [(r0 / TILE, y0 / TILE), (r1 / TILE, y0 / TILE), (r1 / TILE, y1 / TILE), (r0 / TILE, y1 / TILE)], (tx * side, 0, tz * side))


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
        mesh.quad([corner(*c) for c in corners], [(0, 0), (du / TILE, 0), (du / TILE, dv / TILE), (0, dv / TILE)], out)


loose = []


def keep(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    loose.append(obj)
    return obj


def facing_rotation(direction):
    return Vector((0, 0, 1)).rotation_difference(bd(*direction).normalized()).to_euler()


def torus(at, normal, major, minor, mat, segments=(32, 6)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=segments[0], minor_segments=segments[1],
                                     location=b(*at), rotation=facing_rotation(normal))
    return keep(bpy.context.object, mat)


# Capsule portholes (founder, 24 Nov: "en forme de gélule, pas ronds mais allongés horizontalement, avec les bords
# ronds"): a stadium, two half circles joined by straight top and bottom edges. Each piece is built in the wall's own
# frame at the porthole (n: the wall's outward normal, horizontal; u along the wall, v up, w along n), bent to follow a
# wall of radius R (a point u along the wall sits u^2 / 2R inside the tangent plane), so a wide frame hugs a curved wall.
def stadium_outline(width, height, segments=14):
    r = height / 2
    c = max(0.0, width / 2 - r)
    points = [(c + r * math.cos(-math.pi / 2 + math.pi * i / segments), r * math.sin(-math.pi / 2 + math.pi * i / segments)) for i in range(segments + 1)]
    points += [(-c + r * math.cos(math.pi / 2 + math.pi * i / segments), r * math.sin(math.pi / 2 + math.pi * i / segments)) for i in range(segments + 1)]
    return points


def wall_point(centre, n, u, v, w, R):
    tx, tz = -n[2], n[0]
    w = w - (u * u) / (2 * R) if R else w
    return b(centre[0] + tx * u + n[0] * w, centre[1] + v, centre[2] + tz * u + n[2] * w)


def stadium_solid(name, centre, n, width, height, w0, w1, mat, R=None):
    """A stadium prism from w0 to w1 along the normal: the glass, or a cutter through the wall."""
    import bmesh
    outline = stadium_outline(width, height)
    bm = bmesh.new()
    front = [bm.verts.new(wall_point(centre, n, u, v, w0, R)) for u, v in outline]
    back = [bm.verts.new(wall_point(centre, n, u, v, w1, R)) for u, v in outline]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    k = len(outline)
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    if mat is None:
        return obj
    return keep(obj, mat)


def stadium_ring(name, centre, n, width, height, band, w0, depth, mat, R=None):
    """A stadium frame: the band between the opening's outline and one `band` wider, from w0 to w0 + depth."""
    import bmesh
    inner = stadium_outline(width, height)
    outer = stadium_outline(width + 2 * band, height + 2 * band)
    bm = bmesh.new()
    rings = []
    for outline in (inner, outer):
        rings.append([[bm.verts.new(wall_point(centre, n, u, v, w, R)) for u, v in outline] for w in (w0, w0 + depth)])
    k = len(inner)
    (i0, i1), (o0, o1) = rings
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((i0[i], i0[j], o0[j], o0[i]))
        bm.faces.new((o1[i], o1[j], i1[j], i1[i]))
        bm.faces.new((i1[i], i1[j], i0[j], i0[i]))
        bm.faces.new((o0[i], o0[j], o1[j], o1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return keep(obj, mat)


def cylinder(at, axis, radius, depth, mat, vertices=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=b(*at), rotation=facing_rotation(axis))
    return keep(bpy.context.object, mat)


def mark_sharp(obj, degrees=40):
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


def box_cutter(name, cx, cy, cz, sx, sy, sz, rot):
    m = Mesh(name, None)
    obox(m, cx, cy, cz, sx, sy, sz, rot)
    obj = m.object()
    mark_sharp(obj)
    return obj


def beam(mesh, p0, p1, width, depth, hint=(0, 1, 0)):
    """A straight member from p0 to p1 (scene metres), `width` across and `depth` in the plane it makes with `hint`."""
    a, c = Vector(p0), Vector(p1)
    axis = (c - a).normalized()
    side = axis.cross(Vector(hint))
    if side.length < 1e-4:
        side = axis.cross(Vector((1, 0, 0)))
    side.normalize()
    other = side.cross(axis).normalized()
    length = (c - a).length
    def corner(end, u, v):
        return tuple(end + side * (u * width / 2) + other * (v * depth / 2))
    for (u0, v0), (u1, v1), out, span in (((-1, -1), (1, -1), -other, width), ((1, -1), (1, 1), side, depth), ((1, 1), (-1, 1), other, width), ((-1, 1), (-1, -1), -side, depth)):
        mesh.quad([corner(a, u0, v0), corner(a, u1, v1), corner(c, u1, v1), corner(c, u0, v0)],
                  [(0, 0), (span / TILE, 0), (span / TILE, length / TILE), (0, length / TILE)], tuple(out))
    for end, out in ((a, -axis), (c, axis)):
        mesh.quad([corner(end, -1, -1), corner(end, 1, -1), corner(end, 1, 1), corner(end, -1, 1)],
                  [(0, 0), (width / TILE, 0), (width / TILE, depth / TILE), (0, depth / TILE)], tuple(out))


def pier(mesh, place, profile, width):
    """A pier standing against a wall: its section `profile`, points (out of the wall, height) from the wall's foot
    round to the wall's face again, carried `width` along the wall. place(out, height, along) gives the scene's
    point. The side against the wall and the foot are not drawn."""
    origin, out1, along1 = Vector(place(0, 0, 0)), Vector(place(1, 0, 0)), Vector(place(0, 0, 1))
    outward, along = (out1 - origin).normalized(), (along1 - origin).normalized()
    for sign in (-1, 1):
        mesh.quad([place(o, y, sign * width / 2) for o, y in profile], [(o / TILE, y / TILE) for o, y in profile], tuple(along * sign))
    for (o0, y0), (o1, y1) in zip(profile[1:], profile[2:]):
        normal = outward * (y1 - y0) + Vector((0, 1, 0)) * (o0 - o1)
        if normal.length < 1e-6:
            continue
        run = math.hypot(o1 - o0, y1 - y0)
        mesh.quad([place(o0, y0, -width / 2), place(o0, y0, width / 2), place(o1, y1, width / 2), place(o1, y1, -width / 2)],
                  [(0, 0), (width / TILE, 0), (width / TILE, run / TILE), (0, run / TILE)], tuple(normal.normalized()))


def corbel(foot, head, top, low=2.5):
    """A pier's section that stays `foot` metres out of the wall up to `low`, clear of who walks by, then swells to
    `head` under what it carries at `top`."""
    return [(0, 0), (foot, 0), (foot, low), (foot + 0.1, low + 0.35), (head, top - 0.55), (head, top), (0, top)]


def on_round_wall(theta, wall_r, facing=-1):
    """A place on a round wall's face at angle theta: `facing` -1 a face that looks to the centre, +1 away from it."""
    tg = tangent(theta)
    def place(out, y, t):
        x, z = polar(theta, wall_r + facing * out)
        return (x + tg[0] * t, y, z + tg[1] * t)
    return place


# The frame (founder, 27 Nov: "ça manque d'architecture dans le sens où on a juste empilé les panneaux métalliques et
# les hublots pour construire la map, et aussi on voit des [piliers] qui soutiennent rien"; the direction and the
# grey-box studies he validated the same day, docs/concept/reactor-hall and docs/concept/base-frame): one frame the
# whole base hangs on. Sixteen spokes run from the reactor's wall to the hull, one every SPOKE degrees, under each
# rib of the reactor's dome; where a spoke meets a room it shows as a pier, a heavy rib or a gate. What carries is
# dark steel, what fills is the kit's panels. Nothing of it stands in a hero's way: a pier stays thin up to head
# height and swells above it, and what crosses a room does so above the boss's camera (4.6 m).
SPOKE = 22.5
FRAME = KIT


panels = Mesh('Light walls', PANEL)
dark_panels = Mesh('Reactor walls', PANEL_DARK)
deck = Mesh('Deck', DECK)
trims = Mesh('Trims', TRIM)
glows = Mesh('Light bands', GLOW)
glass = Mesh('Glass', GLASS)
ceiling = Mesh('Ceilings', PLATE)
plating = Mesh('Plating', PLATE) if KIT else panels
glows_taken = Mesh('Infection bands', GLOW_TAKEN)
wall_meshes = {state: Mesh(f'Walls {state}', mat) for state, mat in WALLS.items()}
bay_meshes = {state: Mesh(f'Bays {state}', mat) for state, mat in BAYS.items()} if KIT else {}
# The base is more taken the nearer the reactor, and each space is one beat of the story (founder, 26 Nov: "je valide
# pour tester ça"): 'intact' as the crew left it (the arrival, their quarters), 'alert' where they fought (red leds,
# dead lights, burns), 'taken' where the mimic's matter grows (magenta, black spheres).
STATE = {
    'Lobby': 'intact', 'Crew quarters': 'intact', 'Crew passage': 'intact',
    'Airlock tube': 'alert', 'Ring': 'alert', 'West gallery': 'alert', 'East gallery': 'alert', 'Cargo bay': 'alert',
    'Cargo hold': 'alert', 'Cargo passage': 'alert', 'Observation passage': 'alert',
    'Observation deck': 'taken', 'Bridge': 'taken', 'Engine room': 'taken', 'Engine passage': 'taken',
    'Generator hall': 'taken', 'Reactor': 'taken',
}


def state_of(space):
    return STATE.get(space, 'alert') if KIT else 'pack'


def wall_mesh(space):
    if KIT:
        return wall_meshes['reactor' if space == 'Reactor' else state_of(space)]
    return dark_panels if space == 'Reactor' else panels


# Where the detail gathers (founder, 26 Nov: the first kit was "trop chargé", the calm one "plus lisible mais beaucoup
# moins intéressante... une balance entre vide et bruité... des zones et une réflexion sur l'espace"). A wall is calm
# by default; a 4 m bay of it becomes an equipment bay where that means something: on both sides of a door (the
# thresholds read from afar and give the long ring its rhythm), by a console (the reason one comes to that room), and
# one bay in five along a long wall. The lobby, the hull and the walls across a room stay calm; the floor is calm
# everywhere (the fight reads on it) and names each space in front of its doors (stencils below).
def bay_is_tech(space, r, face, angle, index):
    for d in doors_on(r):
        gap = abs((angle - d['angle'] + 180) % 360 - 180)
        if math.radians(gap) * r < d['width'] / 2 + 5.0:
            return True
    x, z = polar(angle, face)
    for spot in PLAN['CONSOLE_SPOTS']:
        if math.hypot(x - spot['x'], z - spot['z']) < 7:
            return True
    return index % 5 == 2


def wall_face(space, r, face, a0, a1, side):
    """A wall's face from a0 to a1, calm, with its equipment bays: cut where the 4 m tile repeats, so the two meet
    without a seam (the tile runs with the arc: u = face * angle / TILE)."""
    if not KIT:
        curved_face(wall_mesh(space), face, a0, a1, 0, H, side)
        return
    bay = math.degrees(TILE / face)
    first = math.floor(a0 / bay + 1e-9) + 1
    cuts = [a0] + [k * bay for k in range(first, math.floor(a1 / bay) + 1) if a0 + 1e-6 < k * bay < a1 - 1e-6] + [a1]
    runs = []
    for s0, s1 in zip(cuts, cuts[1:]):
        index = math.floor(s0 / bay + 1e-6)
        tech = s1 - s0 > bay - 1e-6 and bay_is_tech(space, r, face, (s0 + s1) / 2, index)
        if runs and runs[-1][2] == tech:
            runs[-1][1] = s1
        else:
            runs.append([s0, s1, tech])
    key = 'reactor' if space == 'Reactor' else state_of(space)
    for s0, s1, tech in runs:
        curved_face(bay_meshes[key] if tech else wall_meshes[key], face, s0, s1, 0, H, side)


def band_mesh(space, key=0.0):
    """The light band's mesh in a space: the base's cyan everywhere, all lit, as before the kit (founder, 26 Nov: "on a
    perdu nos lights... c'était parfait avant"; the first kit build turned the taken spaces' bands magenta and put
    out one in three where the crew fought). A space's state shows on its walls' screens and leds and in what lies
    there, not in its light."""
    return glows
class_channels = []
machines = {'trim': Mesh('Machinery', TRIM), 'yellow': Mesh('Crates', YELLOW), 'blue': Mesh('Containers', BLUE), 'screen': Mesh('Screens', SCREEN)}
roof_colliders = Mesh('Roofs_collider', None)

DOORS = PLAN['DOORS']
POLAR_DOORS = P['doors']


def doors_on(radius):
    return [d for d in POLAR_DOORS if d['kind'] == 'arc' and abs(d['radius'] - radius) < 0.01]


def band_height(space):
    """Where a wall's light band runs: just under a vault's spring, high on a flat room's wall."""
    roof = roof_of(space)
    if roof['kind'] == 'vault':
        return roof['spring'] - 0.25
    if roof['kind'] == 'tube':
        return roof['spring'] - 0.3
    if roof['kind'] == 'dome':
        return 5.5
    return 4.6


# 1. The deck and the Moon's ground ------------------------------------------------------------------------------------
E = 0.05
# No ground of our own (founder, 24 Nov: "enlève-le et les rochers, c'est très bien comme ça, on peut flotter"): the
# Moon's ground around the station is the sky's panorama. A ground at -0.01 m was never drawn anyway: the Explorer
# does not draw what lies under -0.01 (unity-explorer ConfigureSceneMaterial.cs, verticalClipping).
for layer in LAYERS:
    rings = max(1, round((layer['r1'] - layer['r0']) / 4))
    annulus(deck, max(layer['r0'], 0.001), min(layer['r1'], HULL), 0, 360, 0.02, 1, rings)

# The oval lobby (founder, 24 Nov: outward and "plus rond, ovale"): its deck where it leaves the hull, a fan from its
# centre (each ray ends at the oval or at the hull, whichever comes first).
OVAL = P.get('oval')


def oval_ray(dx, dz, shrink=0.0):
    """How far from the oval's centre a ray goes before leaving the oval (its half-axes less `shrink`)."""
    a, b_ = OVAL['a'] - shrink, OVAL['b'] - shrink
    return 1 / math.sqrt((dx / a) ** 2 + (dz / b_) ** 2)


def hull_entry(dx, dz):
    """How far from the oval's centre a ray goes before entering the hull's circle (inf if it never does)."""
    ox, oz = OVAL['x'] - CX, OVAL['z'] - CZ
    bb = dx * ox + dz * oz
    cc = ox * ox + oz * oz - HULL * HULL
    disc = bb * bb - cc
    if disc < 0:
        return float('inf')
    t = -bb - math.sqrt(disc)
    return t if t > 0 else float('inf')


if OVAL:
    steps = 180
    for i in range(steps):
        pts = [(OVAL['x'], 0.02, OVAL['z'])]
        for k in (i, i + 1):
            phi = 2 * math.pi * k / steps
            dx, dz = math.cos(phi), math.sin(phi)
            t = min(oval_ray(dx, dz), hull_entry(dx, dz))
            pts.append((OVAL['x'] + dx * t, 0.02, OVAL['z'] + dz * t))
        if math.hypot(pts[1][0] - pts[2][0], pts[1][2] - pts[2][2]) < 1e-4 and math.hypot(pts[1][0] - pts[0][0], pts[1][2] - pts[0][2]) < 1e-4:
            continue
        deck.quad(pts, [(x / TILE, z / TILE) for x, _, z in pts], (0, 1, 0))
# Runway lines along the ring's floor.
for layer in LAYERS:
    if any(s['name'] == 'Ring' for s in layer['spaces']):
        for r in (layer['r0'] + HT + 0.55, layer['r1'] - HT - 0.55):
            annulus(glows, r - 0.04, r + 0.04, 0, 360, 0.03, 1)

# 2. Walls, on the sides someone sees -------------------------------------------------------------------------------------
hull_runs = []
for piece in PLAN['WALL_PIECES']:
    if piece['kind'] == 'segment':
        # A straight run of the oval lobby's wall: its skirting and its light band on the lobby's side (the wall itself
        # is one curved piece, with its portholes: oval_wall below).
        x1, z1, x2, z2 = piece['x1'], piece['z1'], piece['x2'], piece['z2']
        dx, dz = x2 - x1, z2 - z1
        length = math.hypot(dx, dz)
        rot = math.degrees(math.atan2(dx, dz))
        mx, mz = (x1 + x2) / 2, (z1 + z2) / 2
        nx, nz = -dz / length, dx / length
        if nx * (OVAL['x'] - mx) + nz * (OVAL['z'] - mz) < 0:
            nx, nz = -nx, -nz
        obox(trims, mx + nx * (HT + 0.025), 0.125, mz + nz * (HT + 0.025), 0.05, 0.25, length + 0.06, rot)
        obox(glows, mx + nx * (HT + 0.01), 4.6 + 0.04, mz + nz * (HT + 0.01), 0.02, 0.08, length + 0.02, rot)
        continue
    if piece['kind'] == 'arc':
        r, a0, a1 = piece['radius'], piece['from'], piece['to']
        if abs(r - HULL) < 0.01:
            if piece['inside']:
                hull_runs.append((a0, a1, piece['inside']))
            continue
        for side, space in ((-1, piece['inside']), (+1, piece['outside'])):
            if not space:
                continue
            face = r + side * HT
            wall_face(space, r, face, a0, a1, side)
            curved_face(trims, face + side * 0.05, a0, a1, 0, 0.25, side)
            annulus(trims, min(face, face + side * 0.05), max(face, face + side * 0.05), a0, a1, 0.25, 1)
            if a1 - a0 > 1.2:
                y = band_height(space)
                curved_face(band_mesh(space, face + a0), face + side * 0.02, a0 + 0.3, a1 - 0.3, y, y + 0.08, side)
        # The wall's ends, where a door or an open side shows them.
        radial_face(panels, a0, r - HT, r + HT, 0, H, -1)
        radial_face(panels, a1, r - HT, r + HT, 0, H, +1)
    else:
        angle, r0, r1 = piece['angle'], piece['from'], piece['to']
        mid = (r0 + r1) / 2
        x, z = polar(angle, mid)
        obox(wall_mesh(piece['ccw'] or piece['cw']) if KIT else panels, x, H / 2, z, T, H, r1 - r0, 90 - angle)
        t = tangent(angle)
        for side, space in ((+1, piece['ccw']), (-1, piece['cw'])):
            if not space:
                continue
            obox(trims, x + t[0] * side * (HT + 0.025), 0.125, z + t[1] * side * (HT + 0.025), 0.05, 0.25, r1 - r0, 90 - angle)
            if r1 - r0 > 1.2:
                obox(band_mesh(space, angle + mid), x + t[0] * side * (HT + 0.01), band_height(space) + 0.04, z + t[1] * side * (HT + 0.01), 0.02, 0.08, r1 - r0 - 0.6, 90 - angle)

# Lintels over the doors, up to the ceiling, and the doors' frames (a door may be lower than DOOR_H: the airlock).
for d in POLAR_DOORS:
    dh = d.get('height', DOOR_H)
    if d['kind'] == 'arc':
        r, a = d['radius'], d['angle']
        half = math.degrees(d['width'] / 2 / r)
        curved_face(panels, r - HT, a - half, a + half, dh, H, -1)
        curved_face(panels, r + HT, a - half, a + half, dh, H, +1)
        annulus(trims, r - HT, r + HT, a - half, a + half, dh, -1)
        for side in (-1, 1):
            ja = a + side * (half + math.degrees(0.16 / r))
            jx, jz = polar(ja, r)
            obox(trims, jx, dh / 2, jz, 0.32, dh, T + 0.24, 90 - ja)
            ga = a + side * (half + math.degrees(0.01 / r))
            gx, gz = polar(ga, r)
            obox(glows, gx, dh / 2, gz, 0.02, dh - 0.6, T + 0.1, 90 - ga)
        f0, f1 = a - half - math.degrees(0.32 / r), a + half + math.degrees(0.32 / r)
        curved_face(trims, r - HT - 0.12, f0, f1, dh, dh + 0.3, -1)
        curved_face(trims, r + HT + 0.12, f0, f1, dh, dh + 0.3, +1)
        annulus(trims, r - HT - 0.12, r + HT + 0.12, f0, f1, dh, -1)
    else:
        x, z = polar(d['angle'], d['radius'])
        rot = -d['angle']
        obox(panels, x, (dh + H) / 2, z, d['width'], H - dh, T, rot)
        rr = math.radians(rot)
        ax = (math.cos(rr), -math.sin(rr))
        for side in (-1, 1):
            jx, jz = x + ax[0] * side * (d['width'] / 2 + 0.16), z + ax[1] * side * (d['width'] / 2 + 0.16)
            obox(trims, jx, dh / 2, jz, 0.32, dh, T + 0.24, rot)
        obox(trims, x, dh + 0.15, z, d['width'] + 0.64, 0.3, T + 0.24, rot)

# 3. The hull, in bays along the open spaces, with round portholes -----------------------------------------------------
PORT = P['portholes']
# The hull's capsule portholes (stadium_outline): wider than tall, at the plan's height, spaced by its `every`.
CAPSULE_PORT = {'width': 3.6, 'height': 1.7}
runs = []
for a0, a1, space in sorted(hull_runs):
    if runs and abs(runs[-1][1] - a0) < 1e-6:
        runs[-1] = (runs[-1][0], a1, runs[-1][2] + [space])
    else:
        runs.append((a0, a1, [space]))
if len(runs) > 1 and abs(runs[-1][1] - 360) < 1e-6 and abs(runs[0][0]) < 1e-6:
    last = runs.pop()
    runs[0] = (last[0] - 360, runs[0][1], last[2] + runs[0][2])
portholes = 0
hull_objects = []
for k, (a0, a1, spaces) in enumerate(runs):
    length = math.radians(a1 - a0) * HULL
    usable = length - 3.2
    count = max(0, int(usable // PORT['every']) + 1) if usable > 0 else 0
    margin = math.degrees(1.6 / HULL)
    centres = [a0 + margin + (a1 - a0 - 2 * margin) * (i + 0.5) / count for i in range(count)] if count else []
    bay = Mesh(f'Hull {k}', WALLS[state_of(spaces[0])] if KIT else PANEL)  # no hull along the reactor
    curved_face(bay, HULL - HT, a0, a1, 0, H, -1, rows=3)
    curved_face(bay, HULL + HT, a0, a1, 0, H, +1)
    annulus(bay, HULL - HT, HULL + HT, a0, a1, H, 1)
    annulus(bay, HULL - HT, HULL + HT, a0, a1, 0, -1)
    radial_face(bay, a0, HULL - HT, HULL + HT, 0, H, -1)
    radial_face(bay, a1, HULL - HT, HULL + HT, 0, H, +1)
    obj = bay.object()
    mark_sharp(obj)
    cutters = []
    for a in centres:
        x, z = polar(a, HULL)
        n = (radial(a)[0], 0, radial(a)[1])
        centre = (x, PORT['height'], z)
        cw, ch = CAPSULE_PORT['width'], CAPSULE_PORT['height']
        cutters.append(stadium_solid('Porthole cutter', centre, n, cw, ch, -1.0, 1.0, None))
        stadium_ring('Porthole frame', centre, n, cw, ch, 0.16, -HT - 0.14, 0.12, TRIM, HULL)
        stadium_ring('Porthole light', centre, n, cw - 0.1, ch - 0.1, 0.04, -HT - 0.18, 0.04, GLOW, HULL)
        stadium_solid('Porthole glass', centre, n, cw + 0.04, ch + 0.04, -0.015, 0.015, GLASS, HULL)
        portholes += 1
    cut(obj, cutters)
    hull_objects.append(obj)
    curved_face(trims, HULL - HT - 0.05, a0, a1, 0, 0.25, -1)
    annulus(trims, HULL - HT - 0.05, HULL - HT, a0, a1, 0.25, 1)
    if all(roof_of(s)['kind'] != 'vault' for s in spaces):
        curved_face(band_mesh(spaces[0], a0), HULL - HT - 0.02, a0 + 0.3, a1 - 0.3, 4.6, 4.68, -1)


# The oval lobby's wall, one curved piece from where it meets the airlock's wall round the south to the other side, with
# big round portholes on the Moon (founder, 24 Nov: "il n'y a plus de hublots dans le lobby... des plus gros qu'avant,
# ils étaient trop petits": 3.2 m across, the hull's are 1.9), between the columns (oval_lobby). The two by the ship (at
# 147.5 and 32.5 degrees) look into its closed machinery rather than at the Moon; the founder keeps them (24 Nov).
LOBBY_PORTS = {'diameter': 3.2, 'height': 2.8, 'degrees': (147.5, 182.5, 217.5, 252.5, 287.5, 322.5, 357.5, 32.5)}
# Capsules since 24 Nov (stadium_outline), as wide as the round ones were tall and more: 4.6 x 2.6 m.
LOBBY_CAPSULE = {'width': 4.6, 'height': 2.6}
# The frame's piers in the lobby: one between two windows (where the round columns stood, and one more at each end),
# and the airlock gate's two. The first frame set a buttress every 22.5 degrees, several of them in front of a window
# (founder, 27 Nov: "tu n'as pas du tout pris en compte les hublots dans tes calculs donc là on a des trucs qui passent
# devant et les fenêtres vers l'extérieur sont pas réfléchies dans l'architecture").
LOBBY_PIERS = (130, 165, 200, 235, 270, 305, 340, 15, 50)
LOBBY_GATE_PIERS = (79.3, 100.7)
# The classes' own colours (src/shared/classes.ts), for what plugs each capsule into the lobby.
# A soft glow: at 4 the three colours burnt to white in the game (the founder's capture of 27 Nov).
CLASS_LIGHTS = {name: material(f'{name} light', color=(*c, 1), metallic=0.0, roughness=0.3, emission=(*c, 1), glow=1.3)
                for name, c in (('Bulwark', (0.25, 0.55, 1.0)), ('Shooter', (1.0, 0.55, 0.15)), ('Medic', (0.3, 1.0, 0.5)))}


def oval_point(t, da=0.0):
    return OVAL['x'] + (OVAL['a'] + da) * math.cos(t), OVAL['z'] + (OVAL['b'] + da) * math.sin(t)


def oval_normal(t):
    nx, nz = math.cos(t) / OVAL['a'], math.sin(t) / OVAL['b']
    n = math.hypot(nx, nz)
    return nx / n, nz / n


def oval_span():
    """The wall's ends: where the oval meets the airlock's wall (the circle OVAL['cut']), as in ship-layout.ts."""
    def crossing(side):
        lo, hi = 0.0, math.pi / 2
        for _ in range(50):
            mid = (lo + hi) / 2
            x, z = oval_point(math.pi / 2 + side * mid)
            if math.hypot(x - CX, z - CZ) < OVAL['cut']:
                lo = mid
            else:
                hi = mid
        return (lo + hi) / 2
    return math.pi / 2 + crossing(1), math.pi / 2 - crossing(-1) + 2 * math.pi


def oval_wall():
    t0, t1 = oval_span()
    cols = 192
    t_at = lambda i: t0 + (t1 - t0) * i / cols
    mean = (OVAL['a'] + OVAL['b']) / 2
    wall = Mesh('Lobby wall', WALLS['intact'] if KIT else PANEL)
    for da, facing in ((-HT, -1), (HT, 1)):
        wall.grid(cols, 3, lambda i, j, da=da: (oval_point(t_at(i), da)[0], H * j / 3, oval_point(t_at(i), da)[1]),
                  lambda i, j: ((t_at(i) - t0) * mean / TILE, H * j / 3 / TILE),
                  lambda i, j, f=facing: (f * oval_normal(t_at(i))[0], 0, f * oval_normal(t_at(i))[1]))
    for y, up in ((H, 1), (0, -1)):
        wall.grid(cols, 1, lambda i, j, y=y: (oval_point(t_at(i), -HT + 2 * HT * j)[0], y, oval_point(t_at(i), -HT + 2 * HT * j)[1]),
                  lambda i, j: ((t_at(i) - t0) * mean / TILE, j * T / TILE), lambda i, j, up=up: (0, up, 0), smooth=False)
    for t, side in ((t0, -1), (t1, 1)):
        (xi, zi), (xo, zo) = oval_point(t, -HT), oval_point(t, HT)
        tx, tz = -OVAL['a'] * math.sin(t), OVAL['b'] * math.cos(t)
        wall.quad([(xi, 0, zi), (xo, 0, zo), (xo, H, zo), (xi, H, zi)], [(0, 0), (T / TILE, 0), (T / TILE, H / TILE), (0, H / TILE)], (side * tx, 0, side * tz))
    obj = wall.object()
    mark_sharp(obj)
    d = LOBBY_PORTS['diameter']
    y = LOBBY_PORTS['height']
    cutters = []
    for deg in LOBBY_PORTS['degrees']:
        t = math.radians(deg)
        if not t0 + 0.3 < t < t1 - 0.3 and not t0 + 0.3 < t + 2 * math.pi < t1 - 0.3:
            continue
        nx, nz = oval_normal(t)
        x, z = oval_point(t)
        n = (nx, 0, nz)
        centre = (x, y, z)
        cw, ch = LOBBY_CAPSULE['width'], LOBBY_CAPSULE['height']
        # The oval's radius of curvature here, so the frames hug the wall.
        a, bb = OVAL['a'], OVAL['b']
        R = (a * a * math.sin(t) ** 2 + bb * bb * math.cos(t) ** 2) ** 1.5 / (a * bb)
        cutters.append(stadium_solid('Lobby porthole cutter', centre, n, cw, ch, -1.2, 1.2, None))
        stadium_ring('Lobby porthole frame', centre, n, cw, ch, 0.2, -HT - 0.16, 0.14, TRIM, R)
        stadium_ring('Lobby porthole light', centre, n, cw - 0.12, ch - 0.12, 0.05, -HT - 0.2, 0.04, GLOW, R)
        stadium_ring('Lobby porthole frame out', centre, n, cw, ch, 0.2, HT + 0.02, 0.14, TRIM, R)
        stadium_solid('Lobby porthole glass', centre, n, cw + 0.04, ch + 0.04, -0.015, 0.015, GLASS, R)
    cut(obj, cutters)
    print(f'LOBBY wall: {len(cutters)} portholes {d} m across')


if OVAL:
    oval_wall()


# 4. Roofs ---------------------------------------------------------------------------------------------------------------
def cells_of(name):
    """The (layer, from, to) cells of a space."""
    out = []
    for k, layer in enumerate(LAYERS):
        for s in layer['spaces']:
            if s['name'] == name:
                out.append((k, s['from'], s['to']))
    return out


def door_cutters(r_in, r_out, a0, a1):
    """Boxes that open the foot of a vault where a door of its walls stands, up to the door's top."""
    cutters = []
    for radius, inward in ((r_in, +1), (r_out, -1)):
        for d in doors_on(radius):
            if not angle_in(d['angle'], a0, a1):
                continue
            x, z = polar(d['angle'], radius + inward * 0.4)
            h = d.get('height', DOOR_H)
            cutters.append(box_cutter(f'Cutter {d["name"]}', x, h / 2 - 0.1, z, d['width'], h + 0.2, 1.4, 90 - d['angle']))
    return cutters


def vault(name, k, a0, a1, roof):
    """A half-torus over a layer from a0 to a1 (the whole ring when it spans 360), springing from both walls."""
    layer = LAYERS[k]
    mid = (layer['r0'] + layer['r1']) / 2
    minor = (layer['r1'] - layer['r0']) / 2 - HT
    spring = roof['spring']
    full = a1 - a0 >= 360
    cols = max(8, math.ceil((a1 - a0) / 2.5))
    rows = 18
    def point(theta, phi, inset=0.0):
        r = mid + (minor - inset) * math.cos(phi)
        x, z = polar(theta, r)
        return (x, spring + (minor - inset) * math.sin(phi), z)
    def inward(theta, phi):
        return (-math.cos(phi) * radial(theta)[0], -math.sin(phi), -math.cos(phi) * radial(theta)[1])
    mesh = Mesh(f'Vault {name} {k}', PLATE)
    mesh.grid(cols, rows, lambda i, j: point(a0 + (a1 - a0) * i / cols, math.pi * j / rows),
              lambda i, j: (math.radians(a0 + (a1 - a0) * i / cols) * mid / TILE, math.pi * j / rows * minor / TILE),
              lambda i, j: inward(a0 + (a1 - a0) * i / cols, math.pi * j / rows))
    obj = mesh.object()
    mark_sharp(obj)
    solid = obj.modifiers.new('Thick', 'SOLIDIFY')
    solid.thickness = 0.1
    apply_modifiers(obj)
    mark_sharp(obj)
    cutters = door_cutters(layer['r0'], layer['r1'], a0, a1)
    count = roof.get('skylights', 0)
    lights = [a0 + (a1 - a0) * (i + 0.5) / count for i in range(count)] if count else []
    hole = min(0.95, minor * 0.45)
    for a in lights:
        x, z = polar(a, mid)
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=hole, depth=2.0, location=b(x, spring + minor, z))
        cutters.append(bpy.context.object)
        cylinder((x, spring + minor + 0.06, z), (0, 1, 0), hole + 0.02, 0.03, GLASS, 32)
        torus((x, spring + minor - 0.1, z), (0, 1, 0), hole + 0.05, 0.07, GLOW, (32, 4))
    cut(obj, cutters)
    hull_objects.append(obj)
    # Arched ribs every 8 degrees of the ring (every 6 of a gallery), none at a skylight or a door; pilasters below.
    # With the frame, the ring's ribs fall every third of a spoke: a heavy one where a spoke crosses, 0.6 m wide and
    # 0.3 m deep on thick piers, two light ones between, the skylight between those two.
    spine = FRAME and full and mid < 25
    every = SPOKE / 3 if spine else 8 if mid < 25 else 6
    theta = a0 if spine else a0 + every / 2
    while theta < a1 - 0.01:
        near_light = any(abs((theta - s + 180) % 360 - 180) < every / 2 for s in lights)
        heavy = spine and abs((theta + SPOKE / 2) % SPOKE - SPOKE / 2) < 0.01
        if not near_light:
            half = math.degrees((0.3 if heavy else 0.14) / mid)
            deep = 0.3 if heavy else 0.07
            # A heavy rib stops above a door that stands under it.
            clear = math.asin(min(0.95, (DOOR_H + 0.25 - spring) / minor))
            def blocked(radius, theta=theta):
                return any(abs((theta - d['angle'] + 180) % 360 - 180) < math.degrees(d['width'] / 2 / radius) + 1.5 for d in doors_on(radius))
            p0 = clear if heavy and blocked(layer['r1']) else 0.0
            p1 = math.pi - clear if heavy and blocked(layer['r0']) else math.pi
            arc = lambda j: p0 + (p1 - p0) * j / 16
            trims.grid(1, 16, lambda i, j, t=theta: point(t - half + 2 * half * i, arc(j), deep),
                       lambda i, j: (i * 0.07, j * 0.5), lambda i, j, t=theta: inward(t, arc(j)))
            for side in (-1, 1):
                edge = theta + side * half
                tg = tangent(edge)
                trims.grid(1, 16, lambda i, j, e=edge: point(e, arc(j), deep * i), lambda i, j: (i * 0.07, j * 0.5),
                           lambda i, j, tg=tg, s=side: (tg[0] * s, 0, tg[1] * s), smooth=False)
            for wall_r, side in ((layer['r1'] - HT, -1), (layer['r0'] + HT, +1)):
                radius = layer['r1'] if side < 0 else layer['r0']
                # None on the hull, where the portholes are.
                if abs(radius - HULL) < 0.01:
                    continue
                if blocked(radius):
                    continue
                if heavy:
                    pier(trims, on_round_wall(theta, wall_r, side), corbel(0.14, 0.34, spring + 0.12, 2.3), 0.6)
                    x, z = polar(theta, wall_r + side * 0.16)
                    obox(glows, x, 1.4, z, 0.08, 1.6, 0.03, 90 - theta)
                else:
                    x, z = polar(theta, wall_r + side * 0.04)
                    obox(trims, x, spring / 2, z, 0.28, spring, 0.08, 90 - theta)
            if heavy:
                # The spoke's line across the deck.
                x0, z0 = polar(theta, layer['r0'] + HT + 0.3)
                x1, z1 = polar(theta, layer['r1'] - HT - 0.3)
                beam(trims, (x0, 0.022, z0), (x1, 0.022, z1), 0.5, 0.012)
        theta += every
    if spine:
        # The service trunk along the reactor's side, above the heads, broken at the doors; a line down the deck.
        trunk_r = layer['r0'] + HT
        gaps = [(d['angle'], math.degrees(d['width'] / 2 / layer['r0']) + 3.0) for d in doors_on(layer['r0'])]
        start = a0
        for angle, gap in sorted(gaps) + [(a0 + 360, 0)]:
            end = angle - gap
            if end - start > 1:
                curved_face(trims, trunk_r + 0.42, start, end, 2.55, 2.95, +1)
                annulus(trims, trunk_r, trunk_r + 0.42, start, end, 2.55, -1)
                annulus(trims, trunk_r, trunk_r + 0.42, start, end, 2.95, 1)
                curved_face(glows, trunk_r + 0.425, start, end, 2.72, 2.78, +1)
            start = angle + gap
        annulus(plating, mid - 0.15, mid + 0.15, a0, a1, 0.026, 1)
    # Light bands along the vault, high on both sides.
    for phi in (math.radians(55), math.radians(125)):
        glows.grid(max(8, math.ceil((a1 - a0) / 2.5)), 1,
                   lambda i, j, p=phi: point(a0 + (a1 - a0) * i / max(8, math.ceil((a1 - a0) / 2.5)), p + (j - 0.5) * 0.03, 0.03),
                   lambda i, j: (i * 0.1, j), lambda i, j, p=phi: inward(a0, p))
    # Where the vault meets an open space without one (the bridge): close the gap up to the ceiling.
    if not full:
        for end, side in ((a0, -1), (a1, +1)):
            neighbour = space_in(k, end + side * 0.01)
            if neighbour and neighbour != name and roof_of(neighbour)['kind'] == 'flat':
                tg = tangent(end)
                def tympanum(i, j, e=end):
                    x, y, z = point(e, math.pi * i / 16)
                    return (x, y + (H - y) * j, z)
                panels.grid(16, 1, tympanum, lambda i, j: (i * 0.35, j), lambda i, j, tg=tg, s=side: (tg[0] * s, 0, tg[1] * s), smooth=False)
    # The vault's collider: a coarse copy, seen from both sides.
    ccols = max(4, math.ceil((a1 - a0) / 6))
    for i in range(ccols):
        for j in range(6):
            t0, t1 = a0 + (a1 - a0) * i / ccols, a0 + (a1 - a0) * (i + 1) / ccols
            p0, p1 = math.pi * j / 6, math.pi * (j + 1) / 6
            roof_colliders.both([point(t0, p0), point(t1, p0), point(t1, p1), point(t0, p1)], inward((t0 + t1) / 2, (p0 + p1) / 2))


def tube(name, k, a0, a1, roof):
    """A vault along the radius over a narrow space (a passage, the airlock tube): a half-ellipse across its width at
    every radius, rising 2.4 m above its spring."""
    layer = LAYERS[k]
    spring = roof['spring']
    rise = 2.4
    mid_angle = (a0 + a1) / 2
    r0, r1 = layer['r0'] + HT, layer['r1'] - HT
    rows, cols = 16, 6
    def point(i, j, inset=0.0):
        r = r0 + (r1 - r0) * i / cols
        phi = math.pi * j / rows
        half = r * math.sin(math.radians((a1 - a0) / 2)) - HT - inset
        tx, tz = tangent(mid_angle)
        x, z = polar(mid_angle, r)
        return (x + tx * half * math.cos(phi), spring + (rise - inset) * math.sin(phi), z + tz * half * math.cos(phi))
    def inward(i, j):
        phi = math.pi * j / rows
        tx, tz = tangent(mid_angle)
        return (-tx * math.cos(phi), -math.sin(phi), -tz * math.cos(phi))
    plating.grid(cols, rows, point, lambda i, j: (i * (r1 - r0) / cols / TILE, j * 0.35), inward)
    # Three arched ribs along the tube, standing 7 cm out of it.
    for i in (1, 3, 5):
        trims.grid(1, rows, lambda a, j, i=i: point(i + 0.12 * a - 0.06, j, 0.07), lambda a, j: (a, j * 0.4), lambda a, j, i=i: inward(i, j))
    # The walls above the spring, up to the ceiling, close the space beside the tube; its collider: the coarse arch.
    for i in range(3):
        for j in range(6):
            pts = [point(i * 2, j * rows // 6), point(i * 2 + 2, j * rows // 6), point(i * 2 + 2, (j + 1) * rows // 6), point(i * 2, (j + 1) * rows // 6)]
            roof_colliders.both(pts, inward(i * 2 + 1, (j + 0.5) * rows / 6))


def flat(name, cells):
    """A flat ceiling at the walls' top over each cell of the space, a ring of light along it and dark ribs across."""
    for k, a0, a1 in cells:
        layer = LAYERS[k]
        r0, r1 = layer['r0'], min(layer['r1'], HULL)
        annulus(ceiling, r0, r1, a0, a1, H, -1, 2)
        roof_colliders_slab(r0, r1, a0, a1)
        if r1 - r0 > 3:
            mid = (r0 + r1) / 2
            annulus(band_mesh(name, mid + a0), mid - 0.08, mid + 0.08, a0 + 0.5, a1 - 0.5, H - 0.02, -1)
        every = 10
        theta = a0 + every / 2
        while theta < a1 - 1:
            x, z = polar(theta, (r0 + r1) / 2)
            obox(trims, x, H - 0.09, z, 0.22, 0.18, r1 - r0 - T, 90 - theta)
            theta += every


def glass_roof(name, cells):
    """A glass roof at the walls' top over each cell, on dark beams: radial every 5 degrees, an arc along each edge."""
    for k, a0, a1 in cells:
        layer = LAYERS[k]
        r0, r1 = layer['r0'], min(layer['r1'], HULL)
        annulus(glass, r0, r1, a0, a1, H + 0.02, -1, 1)
        roof_colliders_slab(r0, r1, a0, a1)
        theta = a0
        while theta <= a1 + 1e-6:
            x, z = polar(theta, (r0 + r1) / 2)
            obox(trims, x, H - 0.12, z, 0.2, 0.24, r1 - r0, 90 - theta)
            theta += 5
        for r in (r0 + 0.1, r1 - 0.1):
            curved_face(trims, r, a0, a1, H - 0.24, H, -1)
            curved_face(trims, r, a0, a1, H - 0.24, H, +1)


def glass_vault(name, cells, roof):
    """A glass barrel vault set on the walls' top over a space spanning one or more layers (the lobby: founder, 23 Nov,
    "le plafond du lobby est en verre mais pas de design... on dirait qu'il manque le plafond"): arched dark ribs every
    3 degrees, purlins along it, a cornice on both springing lines, glass gables with mullions at both ends."""
    a0, a1 = cells[0][1], cells[0][2]
    r_in = min(LAYERS[k]['r0'] for k, _, _ in cells) + HT
    r_out = min(max(LAYERS[k]['r1'] for k, _, _ in cells), HULL) - HT
    mid = (r_in + r_out) / 2
    minor = (r_out - r_in) / 2
    spring = roof['spring']
    def point(theta, phi, inset=0.0):
        r = mid + (minor - inset) * math.cos(phi)
        x, z = polar(theta, r)
        return (x, spring + (minor - inset) * math.sin(phi), z)
    def inward(theta, phi):
        return (-math.cos(phi) * radial(theta)[0], -math.sin(phi), -math.cos(phi) * radial(theta)[1])
    cols = max(8, math.ceil((a1 - a0) / 1.5))
    glass.grid(cols, 24, lambda i, j: point(a0 + (a1 - a0) * i / cols, math.pi * j / 24), lambda i, j: (i * 0.2, j * 0.2),
               lambda i, j: inward(a0 + (a1 - a0) * i / cols, math.pi * j / 24))
    # Arched ribs, both ends included.
    n = max(2, round((a1 - a0) / 3))
    for i in range(n + 1):
        theta = a0 + (a1 - a0) * i / n
        half = math.degrees(0.09 / mid)
        t0, t1 = max(a0, theta - half), min(a1, theta + half)
        trims.grid(1, 24, lambda u, j, t0=t0, t1=t1: point(t0 + (t1 - t0) * u, math.pi * j / 24, 0.14), lambda u, j: (u * 0.05, j * 0.3),
                   lambda u, j, t=theta: inward(t, math.pi * j / 24))
        for edge, side in ((t0, -1), (t1, 1)):
            tg = tangent(edge)
            trims.grid(1, 24, lambda u, j, e=edge: point(e, math.pi * j / 24, 0.14 * u), lambda u, j: (u * 0.05, j * 0.3),
                       lambda u, j, tg=tg, s=side: (tg[0] * s, 0, tg[1] * s), smooth=False)
    # Purlins along the vault.
    for phi in (math.pi / 6, math.pi / 3, math.pi / 2, 2 * math.pi / 3, 5 * math.pi / 6):
        trims.grid(cols, 1, lambda i, j, p=phi: point(a0 + (a1 - a0) * i / cols, p + (j - 0.5) * 0.02, 0.1), lambda i, j: (i * 0.2, j),
                   lambda i, j, p=phi: inward(a0, p))
    # A cornice on both springing lines, with a light band under it.
    for r, side in ((r_in, +1), (r_out, -1)):
        curved_face(trims, r + side * 0.12, a0, a1, spring - 0.3, spring, side)
        annulus(trims, min(r, r + side * 0.12), max(r, r + side * 0.12), a0, a1, spring, 1)
        annulus(trims, min(r, r + side * 0.12), max(r, r + side * 0.12), a0, a1, spring - 0.3, -1)
        curved_face(band_mesh(name, r + a0), r + side * 0.13, a0 + 0.5, a1 - 0.5, spring - 0.22, spring - 0.14, side)
    # Glass gables over the end walls, mullions every 1.2 m.
    for end, side in ((a0, +1), (a1, -1)):
        tg = tangent(end)
        def gable(i, j, e=end):
            x, y, z = point(e, math.pi * i / 24)
            return (x, spring + (y - spring) * j, z)
        glass.grid(24, 1, gable, lambda i, j: (i * 0.2, j), lambda i, j, tg=tg, s=side: (tg[0] * s, 0, tg[1] * s), smooth=False)
        offset = -minor + 1.2
        while offset < minor - 0.3:
            r = mid + offset
            top = spring + math.sqrt(max(0.0, minor ** 2 - offset ** 2))
            x, z = polar(end, r)
            obox(trims, x, (spring + top) / 2, z, 0.1, top - spring, 0.12, 90 - end)
            offset += 1.2
    # Its collider: a coarse copy, seen from both sides.
    ccols = max(4, math.ceil((a1 - a0) / 6))
    for i in range(ccols):
        for j in range(6):
            u0, u1 = a0 + (a1 - a0) * i / ccols, a0 + (a1 - a0) * (i + 1) / ccols
            p0, p1 = math.pi * j / 6, math.pi * (j + 1) / 6
            roof_colliders.both([point(u0, p0), point(u1, p0), point(u1, p1), point(u0, p1)], inward((u0 + u1) / 2, (p0 + p1) / 2))
    for end in (a0, a1):
        for j in range(6):
            p0, p1 = math.pi * j / 6, math.pi * (j + 1) / 6
            q0, q1 = point(end, p0), point(end, p1)
            roof_colliders.both([q0, q1, (q1[0], spring, q1[2]), (q0[0], spring, q0[2])], (tangent(end)[0], 0, tangent(end)[1]))


def ring_at(mesh, cx, cz, radius, width, y, keep_in):
    """A ring of light on the floor around (cx, cz), only where keep_in(x, z) says."""
    steps = 96
    for i in range(steps):
        a, b_ = 2 * math.pi * i / steps, 2 * math.pi * (i + 1) / steps
        mx, mz = cx + radius * math.cos((a + b_) / 2), cz + radius * math.sin((a + b_) / 2)
        if not keep_in(mx, mz):
            continue
        pts = [(cx + (radius - width / 2) * math.cos(a), y, cz + (radius - width / 2) * math.sin(a)),
               (cx + (radius - width / 2) * math.cos(b_), y, cz + (radius - width / 2) * math.sin(b_)),
               (cx + (radius + width / 2) * math.cos(b_), y, cz + (radius + width / 2) * math.sin(b_)),
               (cx + (radius + width / 2) * math.cos(a), y, cz + (radius + width / 2) * math.sin(a))]
        mesh.quad(pts, [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 1, 0))


def space_at(x, z):
    r = math.hypot(x - CX, z - CZ)
    a = math.degrees(math.atan2(z - CZ, x - CX)) % 360
    for k, layer in enumerate(LAYERS):
        if layer['r0'] <= r < layer['r1']:
            return space_in(k, a)
    return None


def lobby_decor():
    """The lobby, rounder (founder, 23 Nov: "le lobby lui-même pourrait être mieux designé et moins carré"): round
    columns in its four corners, and rings of light on the floor around the spawn, the middle one through the class
    capsules."""
    lobby = P['lobby']
    cells = cells_of(lobby)
    if not cells:
        return
    a0, a1 = cells[0][1], cells[0][2]
    r_in = min(LAYERS[k]['r0'] for k, _, _ in cells) + HT
    r_out = min(max(LAYERS[k]['r1'] for k, _, _ in cells), HULL) - HT
    for r in (r_in + 0.5, r_out - 0.5):
        for end, side in ((a0, +1), (a1, -1)):
            a = end + side * math.degrees(0.5 / r)
            x, z = polar(a, r)
            cylinder((x, H / 2, z), (0, 1, 0), 0.42, H, TRIM, 24)
            cylinder((x, 0.15, z), (0, 1, 0), 0.55, 0.3, TRIM, 24)
            for y in (1.6, 4.4):
                torus((x, y, z), (0, 1, 0), 0.44, 0.04, GLOW, (24, 4))
    sx, sz = PLAN['SPAWN']['x'], PLAN['SPAWN']['z']
    inside = lambda x, z: space_at(x, z) == lobby and math.hypot(x - CX, z - CZ) < r_out - 0.3 and math.hypot(x - CX, z - CZ) > r_in + 0.3
    for radius, width in ((1.1, 0.06), (P['capsuleDistance'], 0.1), (P['capsuleDistance'] + 2.6, 0.06)):
        ring_at(glows, sx, sz, radius, width, 0.03, inside)


def roof_colliders_slab(r0, r1, a0, a1):
    cols = max(1, math.ceil((a1 - a0) / 6))
    for i in range(cols):
        t0, t1 = a0 + (a1 - a0) * i / cols, a0 + (a1 - a0) * (i + 1) / cols
        pts = [(*polar(t0, r0)[:1], H, polar(t0, r0)[1]), (*polar(t1, r0)[:1], H, polar(t1, r0)[1]),
               (*polar(t1, r1)[:1], H, polar(t1, r1)[1]), (*polar(t0, r1)[:1], H, polar(t0, r1)[1])]
        roof_colliders.both(pts, (0, -1, 0))


def reactor_frame(dome_point):
    """The reactor hall on the frame (docs/concept/reactor-hall): the dome on a ring beam, the ring beam on a buttress
    under each rib; the four pillars the legs of the reactor's cradle, an arm from each up to the ring that holds the
    core over the platform, a tie back to the ring beam (the core still hangs, nothing of it on the floor: founder,
    20 Nov); a service ledge on the ring beam; a canopy over each door; the deck drawn, flush."""
    R0 = LAYERS[0]['r1']
    wall = R0 - HT
    doors = doors_on(R0)
    def at_door(theta, margin=3.0):
        return any(abs((theta - d['angle'] + 180) % 360 - 180) < math.degrees(d['width'] / 2 / R0) + margin for d in doors)
    # The buttresses and the ring beam, the ledge and its low rail.
    beam_low, beam_top, beam_deep = H - 0.85, H - 0.05, 0.95
    for n in range(16):
        theta = n * SPOKE
        if at_door(theta):
            continue
        pier(trims, on_round_wall(theta, wall), corbel(0.3, beam_deep, beam_low), 0.62)
        x, z = polar(theta, wall - 0.32)
        obox(glows, x, 1.45, z, 0.1, 1.7, 0.03, 90 - theta)
    curved_face(trims, wall - beam_deep, 0, 360, beam_low, beam_top, -1)
    annulus(trims, wall - beam_deep, wall, 0, 360, beam_low, -1)
    annulus(trims, wall - beam_deep - 0.35, wall, 0, 360, beam_top, 1)
    curved_face(trims, wall - beam_deep - 0.35, 0, 360, beam_top - 0.12, beam_top, -1)
    annulus(trims, wall - beam_deep - 0.35, wall - beam_deep, 0, 360, beam_top - 0.12, -1)
    curved_face(glows, wall - beam_deep - 0.005, 0, 360, beam_low + 0.1, beam_low + 0.16, -1)
    rail = wall - beam_deep - 0.25
    torus((CX, beam_top + 0.42, CZ), (0, 1, 0), rail, 0.03, TRIM, (96, 4))
    for n in range(48):
        x, z = polar(n * 7.5 + 3.75, rail)
        obox(trims, x, beam_top + 0.21, z, 0.05, 0.42, 0.05, 90 - n * 7.5)
    # The cradle.
    ring_r, ring_y = 2.6, 8.4
    legs_r, leg = P['pillars']['radius'], P['pillars']['size']
    for angle in P['pillars']['angles']:
        x, z = polar(angle, legs_r)
        turn = Matrix.Rotation(math.radians(angle + 22.5), 4, 'Z')
        for y, radius, height in ((H / 2, leg + 0.06, H), (0.2, leg + 0.24, 0.4), (H - 0.3, leg + 0.26, 0.6)):
            part = cylinder((x, y, z), (0, 1, 0), radius, height, TRIM, 8)
            part.rotation_euler = (turn @ part.rotation_euler.to_matrix().to_4x4()).to_euler()
        for side in (-1, 1):
            gx, gz = polar(angle, legs_r + side * (leg + 0.02))
            obox(glows, gx, 2.3, gz, 0.14, 2.6, 0.04, 90 - angle)
        # The arm: from the leg's head up and in to the ring, slimmer as it rises.
        steps = 10
        knee = []
        for k in range(steps + 1):
            t = k / steps
            px, pz = polar(angle, legs_r + (ring_r - legs_r) * t)
            knee.append((px, H + (ring_y - H) * math.sin(t * math.pi / 2) ** 0.8, pz))
        for k in range(steps):
            beam(trims, knee[k], knee[k + 1], 0.78 - 0.26 * k / steps, 1.0 - 0.4 * k / steps)
        for k in (3, 6):
            beam(glows, knee[k], knee[k + 1], 0.8 - 0.26 * k / steps, 0.06)
        # The tie back to the ring beam.
        tx, tz = polar(angle, wall - beam_deep + 0.1)
        beam(trims, (x, beam_low + 0.35, z), (tx, beam_low + 0.35, tz), 0.42, 0.55)
    torus((CX, ring_y, CZ), (0, 1, 0), ring_r, 0.4, TRIM, (48, 8))
    drum = cylinder((CX, ring_y + 0.1, CZ), (0, 1, 0), 1.8, 1.7, TRIM, 24)
    torus((CX, ring_y + 0.1, CZ), (0, 1, 0), 1.84, 0.13, CORE, (48, 6))
    for y in (ring_y - 0.55, ring_y + 0.75):
        torus((CX, y, CZ), (0, 1, 0), 1.82, 0.05, GLOW, (48, 4))
    bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.2, radius2=1.05, depth=1.05, location=b(CX, ring_y - 1.27, CZ))
    keep(bpy.context.object, CORE)
    top = dome_point(0, 1.0)[1]
    cylinder((CX, (ring_y + 0.95 + top) / 2, CZ), (0, 1, 0), 0.42, top - ring_y - 0.95, CORE, 24)
    for y, r in ((ring_y + 1.35, 1.2), (ring_y + 1.95, 0.9)):
        torus((CX, y, CZ), (0, 1, 0), r, 0.06, CORE, (48, 4))
    # A canopy over each door, above the boss's camera, on two flat jambs.
    for d in doors:
        theta = d['angle']
        cx, cz = polar(theta, wall - 0.75)
        obox(trims, cx, DOOR_H + 1.3, cz, d['width'] + 2.4, 0.8, 1.5, 90 - theta)
        ux, uz = polar(theta, wall - 0.75)
        obox(glows, ux, DOOR_H + 0.88, uz, d['width'] - 1.2, 0.05, 0.22, 90 - theta)
        tg = tangent(theta)
        for side in (-1, 1):
            jx, jz = polar(theta, wall - 0.2)
            off = side * (d['width'] / 2 + 0.75)
            obox(trims, jx + tg[0] * off, (DOOR_H + 0.9) / 2, jz + tg[1] * off, 0.9, DOOR_H + 0.9, 0.4, 90 - theta)
    # The deck's drawing, flush: a ring through the four legs, a channel from each leg to the platform and on to the
    # wall, a band from door to door that stops short of the words on the deck, a line of light round the platform.
    platform = 5.85
    annulus(trims, legs_r - 0.5, legs_r + 0.5, 0, 360, 0.024, 1)
    for angle in P['pillars']['angles']:
        x0, z0 = polar(angle, platform + 0.4)
        x1, z1 = polar(angle, wall - 0.5)
        beam(trims, (x0, 0.022, z0), (x1, 0.022, z1), 0.7, 0.012)
        beam(glows, (x0, 0.03, z0), (x1, 0.03, z1), 0.1, 0.012)
    for d in doors:
        x0, z0 = polar(d['angle'], platform + 0.4)
        x1, z1 = polar(d['angle'], wall - 3.6)
        beam(plating, (x0, 0.023, z0), (x1, 0.023, z1), 2.4, 0.012)
    annulus(glows, platform + 0.95, platform + 1.07, 0, 360, 0.03, 1)


def dome(name, k, roof):
    layer = LAYERS[k]
    R0 = layer['r1']
    top = roof['top']
    cap = top - H
    sphere_r = (R0 ** 2 + cap ** 2) / (2 * cap)
    sphere_y = top - sphere_r
    foot = math.asin(R0 / sphere_r)
    def point(theta, t, grow=0.0):
        pa = foot * (1 - t)
        rr = (sphere_r + grow) * math.sin(pa)
        x, z = polar(theta, rr)
        return (x, sphere_y + (sphere_r + grow) * math.cos(pa), z)
    glass.grid(64, 10, lambda i, j: point(360 * i / 64, j / 10), lambda i, j: (i / 8, j / 4), lambda i, j: (0, -1, 0))
    for n in range(16):
        theta = n * 22.5
        def rib(i, j, theta=theta):
            x, y, z = point(theta, 0.82 * j / 12, -0.08)
            rr = math.hypot(x - CX, z - CZ)
            a = theta + (2 * i - 1) * math.degrees(0.11 / rr)
            px, pz = polar(a, rr)
            return (px, y, pz)
        trims.grid(1, 12, rib, lambda i, j: (i * 0.05, j * 0.4), lambda i, j: (0, -1, 0))
    for t, minor in ((0.0, 0.3), (0.45, 0.08), (0.8, 0.07)):
        x, y, z = point(0, t, -0.1)
        torus((CX, y, CZ), (0, 1, 0), math.hypot(x - CX, z - CZ), minor, TRIM if t == 0 else GLOW, (96, 6))
    for i in range(24):
        for j in range(4):
            roof_colliders.both([point(15 * i, j / 4), point(15 * (i + 1), j / 4), point(15 * (i + 1), (j + 1) / 4), point(15 * i, (j + 1) / 4)], (0, -1, 0))
    if FRAME:
        reactor_frame(point)
        return
    # Pillars and the core of light hanging from the dome's top (founder, 20 Nov: no core on the floor).
    for angle in P['pillars']['angles']:
        x, z = polar(angle, P['pillars']['radius'])
        s = P['pillars']['size']
        cylinder((x, H / 2, z), (0, 1, 0), s, H, TRIM, 24)
        cylinder((x, 0.2, z), (0, 1, 0), s + 0.18, 0.4, TRIM, 24)
        cylinder((x, H - 0.25, z), (0, 1, 0), s + 0.2, 0.5, TRIM, 24)
        for y in (1.3, 3.9):
            torus((x, y, z), (0, 1, 0), s + 0.02, 0.05, GLOW, (24, 4))
    cylinder((CX, (7.4 + top) / 2, CZ), (0, 1, 0), 0.5, top - 7.4, CORE, 24)
    cylinder((CX, 7.3, CZ), (0, 1, 0), 0.75, 0.25, TRIM, 24)
    for y, r in ((8.0, 1.9), (9.0, 1.5), (10.0, 1.1)):
        torus((CX, y, CZ), (0, 1, 0), r, 0.07, CORE, (48, 4))


names = []
for layer in LAYERS:
    for s in layer['spaces']:
        if s['name'] not in names:
            names.append(s['name'])
skylights = 0
for name in names:
    roof = roof_of(name)
    cells = cells_of(name)
    if roof['kind'] == 'vault':
        for k, a0, a1 in cells:
            vault(name, k, a0, a1, roof)
            skylights += roof.get('skylights', 0)
    elif roof['kind'] == 'tube':
        for k, a0, a1 in cells:
            tube(name, k, a0, a1, roof)
    elif roof['kind'] == 'dome':
        for k, a0, a1 in cells:
            dome(name, k, roof)
    elif roof['kind'] == 'glass':
        glass_roof(name, cells)
    elif roof['kind'] == 'glassVault':
        glass_vault(name, cells, roof)
    else:
        flat(name, cells)
lobby_decor()


def oval_lobby():
    """The oval lobby's roof and decor (founder, 24 Nov: "plus rond, ovale"; docs/concept/oval-lobby/plan.png): a glass
    dome on its walls' top rising to OVAL['dome'], on sixteen dark ribs, with two rings of purlins, a cornice and a
    light band round its foot and a ring of light at its crown; round columns along the wall; rings of light on the
    floor round the spawn, the middle one through the class capsules."""
    if not OVAL:
        return
    a, b_ = OVAL['a'] - HT, OVAL['b'] - HT
    rise = OVAL['dome'] - H
    def point(t, phi, inset=0.0):
        return (OVAL['x'] + (a - inset) * math.cos(phi) * math.cos(t), H + (rise - inset) * math.sin(phi), OVAL['z'] + (b_ - inset) * math.cos(phi) * math.sin(t))
    def inward(t, phi):
        return (-math.cos(phi) * math.cos(t), -math.sin(phi), -math.cos(phi) * math.sin(t))
    cols, rows = 96, 16
    glass.grid(cols, rows, lambda i, j: point(2 * math.pi * i / cols, (math.pi / 2) * j / rows), lambda i, j: (i * 0.25, j * 0.25),
               lambda i, j: inward(2 * math.pi * i / cols, (math.pi / 2) * j / rows))
    # With the frame the dome's ribs stand on the wall's piers, between its windows, and on the gate's two; without
    # it, sixteen ribs at equal angles.
    rib_angles = [math.radians(d) for d in (*LOBBY_PIERS, *LOBBY_GATE_PIERS)] if FRAME else [2 * math.pi * n / 16 for n in range(16)]
    for t in rib_angles:
        half = (0.2 if FRAME else 0.09) / ((a + b_) / 2)
        trims.grid(1, 14, lambda u, j, t=t: point(t - half + 2 * half * u, (math.pi / 2) * 0.9 * j / 14, 0.12), lambda u, j: (u * 0.05, j * 0.3),
                   lambda u, j, t=t: inward(t, (math.pi / 2) * 0.9 * j / 14))
    for phi in (math.pi / 6, math.pi / 3):
        trims.grid(cols, 1, lambda i, j, p=phi: point(2 * math.pi * i / cols, p + (j - 0.5) * 0.02, 0.1), lambda i, j: (i * 0.2, j),
                   lambda i, j, p=phi: inward(2 * math.pi * i / cols, p))
    # The cornice round the dome's foot, and a light band under it, on the walls' inner face.
    def foot(t, inset, y):
        return (OVAL['x'] + (a - inset) * math.cos(t), y, OVAL['z'] + (b_ - inset) * math.sin(t))
    for y0, y1, inset, mesh in ((H - 0.3, H, 0.12, trims), (H - 0.22, H - 0.14, 0.13, glows)):
        mesh.grid(cols, 1, lambda i, j, y0=y0, y1=y1, s=inset: foot(2 * math.pi * i / cols, s, y0 + (y1 - y0) * j), lambda i, j: (i * 0.2, j),
                  lambda i, j: inward(2 * math.pi * i / cols, 0), smooth=False)
    trims.grid(cols, 1, lambda i, j: foot(2 * math.pi * i / cols, 0.12 * j, H), lambda i, j: (i * 0.2, j), lambda i, j: (0, -1, 0), smooth=False)
    # The ring of light at the crown, as two named objects of their own (not joined with the other pieces), so the
    # client can turn their shadow off (founder, 24 Nov: the ring stays, "je veux pas son ombre portée"; config.ts
    # LOBBY_CROWN_NODES, class-pads.ts, GltfNodeModifiers castShadows false).
    for name, major, minor, y, mat in (('LobbyCrownRing', 1.3, 0.09, OVAL['dome'] - 0.35, CORE), ('LobbyCrownTrim', 1.45, 0.06, OVAL['dome'] - 0.3, TRIM)):
        bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=48, minor_segments=4,
                                         location=b(OVAL['x'], y, OVAL['z']), rotation=facing_rotation((0, 1, 0)))
        crown = bpy.context.object
        crown.name = name
        crown.data.name = name
        crown.data.materials.clear()
        crown.data.materials.append(mat)
    if FRAME:
        # The lobby on the frame, the dock (docs/concept/base-frame, lobby-v2-*.jpg, validated on 27 Nov): the wall
        # is cut into bays by its windows. A pier between two windows, the dome's ribs on the piers, a ring beam; each
        # window a bay of its own, a beam over it from pier to pier and a ledge under it.
        beam_low, beam_top, beam_deep = H - 0.85, H - 0.05, 0.95
        def along(t):
            tx, tz = -a * math.sin(t), b_ * math.cos(t)
            length = math.hypot(tx, tz)
            return tx / length, tz / length
        for deg in LOBBY_PIERS:
            t = math.radians(deg)
            tx, tz = along(t)
            def place(out, y, side, t=t, tx=tx, tz=tz):
                px, _, pz = foot(t, out, y)
                return (px + tx * side, y, pz + tz * side)
            pier(trims, place, corbel(0.3, beam_deep, beam_low), 0.9)
            gx, _, gz = foot(t, 0.32, 0)
            obox(glows, gx, 1.45, gz, 0.12, 1.7, 0.03, math.degrees(math.atan2(tx, tz)) + 90)
        trims.grid(cols, 1, lambda i, j: foot(2 * math.pi * i / cols, beam_deep, beam_low + (beam_top - beam_low) * j), lambda i, j: (i * 0.2, j * 0.2),
                   lambda i, j: inward(2 * math.pi * i / cols, 0), smooth=False)
        trims.grid(cols, 1, lambda i, j: foot(2 * math.pi * i / cols, 0.12 + (beam_deep - 0.12) * j, beam_low), lambda i, j: (i * 0.2, j * 0.2),
                   lambda i, j: (0, -1, 0), smooth=False)
        glows.grid(cols, 1, lambda i, j: foot(2 * math.pi * i / cols, beam_deep + 0.005, beam_low + 0.1 + 0.06 * j), lambda i, j: (i * 0.2, j),
                   lambda i, j: inward(2 * math.pi * i / cols, 0), smooth=False)
        for deg in LOBBY_PORTS['degrees']:
            t0, t1 = math.radians(deg - 15.9), math.radians(deg + 15.9)
            span = lambda i, n=12: t0 + (t1 - t0) * i / n
            # The beam over the window (its frame's top is at 4.3 m), a line of light under it.
            for y0, y1, in0, in1, out in ((4.55, 4.95, 0.56, 0.56, None), (4.55, 4.55, 0.12, 0.56, (0, -1, 0)), (4.95, 4.95, 0.12, 0.56, (0, 1, 0))):
                trims.grid(12, 1, lambda i, j, y0=y0, y1=y1, in0=in0, in1=in1: foot(span(i), in0 + (in1 - in0) * j, y0 + (y1 - y0) * j), lambda i, j: (i * 0.2, j * 0.2),
                           (lambda i, j: inward(span(i), 0)) if out is None else (lambda i, j, out=out: out), smooth=False)
            glows.grid(12, 1, lambda i, j: foot(span(i), 0.565, 4.6 + 0.05 * j), lambda i, j: (i * 0.2, j), lambda i, j: inward(span(i), 0), smooth=False)
            # The ledge under it (the window's foot is at 1.5 m), with a line of light along its edge and a wall for
            # who walks into it.
            for y0, y1, in0, in1, out in ((0.0, 1.05, 0.7, 0.7, None), (1.05, 1.05, 0.12, 0.7, (0, 1, 0))):
                plating.grid(12, 1, lambda i, j, y0=y0, y1=y1, in0=in0, in1=in1: foot(span(i), in0 + (in1 - in0) * j, y0 + (y1 - y0) * j), lambda i, j: (i * 0.25, j * 0.25),
                             (lambda i, j: inward(span(i), 0)) if out is None else (lambda i, j, out=out: out), smooth=False)
            glows.grid(12, 1, lambda i, j: foot(span(i), 0.705, 0.93 + 0.05 * j), lambda i, j: (i * 0.2, j), lambda i, j: inward(span(i), 0), smooth=False)
            for i in range(12):
                p0, p1 = foot(span(i), 0.7, 0), foot(span(i + 1), 0.7, 0)
                roof_colliders.both([p0, p1, (p1[0], 1.05, p1[2]), (p0[0], 1.05, p0[2])], inward(span(i + 0.5), 0))
        # The airlock as a gate: a pier on each side and a header over the warning sign, which stays in the open
        # between the door and the header with its two lamps (airlock.ts: the sign 3.2 m by 1 m, its middle 0.95 m
        # above the opening; founder, 27 Nov: "attention à ne pas faire disparaître le panneau danger zone").
        gate = next(d for d in DOORS if d.get('airlock'))
        gx, gz, gw, gh = gate['x'], gate['z'], gate['width'], gate.get('height', DOOR_H)
        back = gz + 0.22
        sign_top = gh + 0.95 + 0.5
        for side in (-1, 1):
            def place(out, y, along, side=side):
                return (gx + side * (gw / 2 + 0.75) + along, y, back - out)
            pier(trims, place, corbel(0.85, 1.85, sign_top + 1.15, gh - 0.3), 1.1)
            obox(glows, gx + side * (gw / 2 + 0.75), 1.5, back - 0.865, 0.12, 2.0, 0.03, 0)
        obox(trims, gx, sign_top + 0.72, back - 0.925, gw + 3.4, 0.85, 1.85, 0)
        obox(trims, gx, sign_top + 1.33, back - 0.6, gw + 1.6, 0.36, 1.2, 0)
        obox(glows, gx, sign_top + 0.27, back - 1.2, gw - 0.6, 0.05, 0.16, 0)
        # The capsules hang from the building and nothing crosses a window: a crown of steel hung from the dome over
        # the three of them, a coupling from it down onto each capsule's own top fitting (the model's, 5.2 m up and
        # a third of a metre off its middle: measured in Blender), a collar there in the class's colour; on the deck
        # a channel from each capsule to the pier behind it, a line of the class's colour in it. A first version stood
        # an arm on a mast behind each capsule and ran a light down into the capsule, taken for 3.2 m tall (founder,
        # 27 Nov: "tu as bien mis une colonne glow mais qui dépasse à l'intérieur de la capsule").
        capsules = PLAN['CLASS_CAPSULES']
        cx0 = capsules[1]['x']
        dz, dx = capsules[0]['z'] - capsules[1]['z'], abs(capsules[0]['x'] - capsules[1]['x'])
        crown_r = (dx * dx + dz * dz) / (2 * dz)
        crown_z, crown_y = capsules[1]['z'] + crown_r, 6.35
        def crown(phi, y=crown_y):
            return (cx0 + crown_r * math.sin(phi), y, crown_z - crown_r * math.cos(phi))
        # The crown is carried by what stands under it and nothing else: its two ends run on to the wall and rest on
        # the ring beam, each on a saddle, and between them it sits on the three capsules through their couplings,
        # a support every 7 m or so. Nothing rises from it into the dome. A first crown stopped in the air and hung
        # from thin rods ending in the glass (founder, 27 Nov: "l'arceau qui lie les capsules est relié à rien au
        # plafond alors que ça pourrait être relié à l'arc de cercle ou autre de manière cohérente"); a second hung
        # from a strut under each of the dome's ribs, which he refused the same day ("il y a toujours les barres dans
        # la verrière"): the glass dome and its view stay clear.
        reach = math.asin(dx / crown_r)
        while reach < math.pi / 2:
            x, _, z = crown(reach)
            if math.hypot((x - OVAL['x']) / (a - beam_deep + 0.3), (z - OVAL['z']) / (b_ - beam_deep + 0.3)) >= 1:
                break
            reach += math.radians(0.5)
        steps = 40
        for k in range(steps):
            p0, p1 = crown(-reach + 2 * reach * k / steps), crown(-reach + 2 * reach * (k + 1) / steps)
            beam(trims, p0, p1, 0.5, 0.36)
            beam(glows, (p0[0], crown_y - 0.2, p0[2]), (p1[0], crown_y - 0.2, p1[2]), 0.1, 0.05)
        for end in (-reach, reach):
            x, _, z = crown(end)
            obox(trims, x, (beam_top + crown_y) / 2, z, 0.8, crown_y - beam_top + 0.3, 0.8, math.degrees(end))
        for capsule in capsules:
            turn = math.radians(capsule.get('rotationY', 0))
            # The top fitting's place in the capsule's own frame, turned as the capsule is.
            lx, lz = -0.3, -0.34
            tx, tz = capsule['x'] + lx * math.cos(turn) + lz * math.sin(turn), capsule['z'] - lx * math.sin(turn) + lz * math.cos(turn)
            phi = math.atan2(tx - cx0, crown_z - tz)
            # The collar comes down over the fitting's rod, onto its topmost disc (seen in a render with the capsules).
            beam(trims, crown(phi), (tx, 5.35, tz), 0.34, 0.3, (1, 0, 0))
            cylinder((tx, 5.05, tz), (0, 1, 0), 0.44, 0.6, TRIM, 8)
            torus((tx, 4.82, tz), (0, 1, 0), 0.46, 0.05, CLASS_LIGHTS[capsule['name']], (24, 4))
            torus((tx, 5.28, tz), (0, 1, 0), 0.46, 0.035, CLASS_LIGHTS[capsule['name']], (24, 4))
            back = min(LOBBY_PIERS, key=lambda d: math.hypot(foot(math.radians(d), 1.0, 0)[0] - capsule['x'], foot(math.radians(d), 1.0, 0)[2] - capsule['z']))
            wx, _, wz = foot(math.radians(back), 1.05, 0)
            beam(trims, (capsule['x'], 0.022, capsule['z']), (wx, 0.022, wz), 0.8, 0.012)
            band = Mesh(f'Class channel {capsule["name"]}', CLASS_LIGHTS[capsule['name']])
            beam(band, (capsule['x'], 0.03, capsule['z']), (wx, 0.03, wz), 0.14, 0.012)
            class_channels.append(band)
        # No band on the deck from the gate to the capsules (it was there until 27 Nov; founder: "un peu bizarre
        # il y a une bande au sol"): the rings of light round the spawn are the deck's drawing here.
    else:
        # Round columns along the wall, clear of the airlock's end and the capsules.
        for deg in (165, 200, 235, 270, 305, 340, 15):
            t = math.radians(deg)
            x, _, z = foot(t, 0.9, 0)
            if math.hypot(x - CX, z - CZ) < OVAL['cut'] + 1.5:
                continue
            cylinder((x, H / 2, z), (0, 1, 0), 0.42, H, TRIM, 24)
            cylinder((x, 0.15, z), (0, 1, 0), 0.55, 0.3, TRIM, 24)
            for y in (1.6, 4.4):
                torus((x, y, z), (0, 1, 0), 0.44, 0.04, GLOW, (24, 4))
    sx, sz = PLAN['SPAWN']['x'], PLAN['SPAWN']['z']
    def inside_oval(x, z):
        d = math.hypot(x - OVAL['x'], z - OVAL['z'])
        if d < 1e-6:
            return True
        return d < oval_ray((x - OVAL['x']) / d, (z - OVAL['z']) / d, 0.8) and math.hypot(x - CX, z - CZ) > OVAL['cut'] + 0.5
    for radius, width in ((1.1, 0.06), (P['capsuleDistance'], 0.1), (P['capsuleDistance'] + 3.0, 0.06)):
        ring_at(glows, sx, sz, radius, width, 0.03, inside_oval)


oval_lobby()


# The rocks are off (founder, 24 Nov: "enlève les rochers que tu as ajoutés, ils servent à rien").

# 5. Machinery for every block of the plan ---------------------------------------------------------------------------------
for block in P['blocks']:
    x, z = polar(block['angle'], block['radius'])
    out = radial(block['angle'])
    rot = 90 - block['angle']
    name = block['name']
    if block['shape'] == 'round':
        s = block['size']
        if name == 'Telescope':
            cylinder((x, 0.45, z), (0, 1, 0), s - 0.1, 0.9, TRIM, 32)
            torus((x, 0.92, z), (0, 1, 0), s - 0.12, 0.04, GLOW, (32, 4))
            cylinder((x, 1.5, z), (0, 1, 0), 0.35, 1.2, TRIM, 16)
            tilt = math.radians(40)
            axis = (out[0] * math.sin(tilt), math.cos(tilt), out[1] * math.sin(tilt))
            cylinder((x, 2.6, z), axis, 0.34, 2.6, PLATE, 24)
            torus((x + axis[0] * 1.3, 2.6 + axis[1] * 1.3, z + axis[2] * 1.3), axis, 0.36, 0.05, GLOW, (24, 4))
        else:
            cylinder((x, 1.7, z), (0, 1, 0), s - 0.1, 3.4, TRIM, 32)
            cylinder((x, 0.15, z), (0, 1, 0), s, 0.3, TRIM, 32)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=8, radius=s - 0.1, location=b(x, 3.4, z))
            cap = keep(bpy.context.object, PLATE)
            cap.scale = (1, 1, 0.35)
            for y in (0.9, 1.9, 2.9):
                torus((x, y, z), (0, 1, 0), s - 0.08, 0.05, GLOW, (32, 4))
            for n in range(6):
                px, pz = x + math.cos(n * math.pi / 3) * (s - 0.02), z + math.sin(n * math.pi / 3) * (s - 0.02)
                cylinder((px, 1.7, pz), (0, 1, 0), 0.09, 3.4, PLATE, 8)
        continue
    hr, ha = block['halfRadial'], block['halfAlong']
    along = (-out[1], out[0])
    if name == 'Crates':
        for i in (-1, 1):
            for j in (-1, 1):
                obox(machines['yellow'], x + out[0] * i * hr / 2 + along[0] * j * ha / 2, 0.58, z + out[1] * i * hr / 2 + along[1] * j * ha / 2,
                     ha - 0.06, 1.16, hr - 0.06, rot + 4 * i * j)
        obox(machines['yellow'], x, 1.74, z, ha - 0.1, 1.16, hr - 0.1, rot + 12)
    elif name == 'Containers':
        obox(machines['blue'], x, 1.3, z, 2 * ha, 2.6, 2 * hr, rot)
        for n in range(9):
            t = -ha + 0.25 + n * (2 * ha - 0.5) / 8
            for side in (-1, 1):
                obox(trims, x + along[0] * t + out[0] * side * (hr + 0.02), 1.3, z + along[1] * t + out[1] * side * (hr + 0.02), 0.12, 2.5, 0.05, rot)
    elif name == 'Pumps':
        obox(machines['trim'], x, 0.6, z, 2 * ha, 1.2, 2 * hr, rot)
        for n in (-1, 0, 1):
            px, pz = x + along[0] * n * ha * 0.62, z + along[1] * n * ha * 0.62
            cylinder((px, 1.5, pz), (0, 1, 0), 0.34, 0.6, PLATE, 20)
            torus((px, 1.82, pz), (0, 1, 0), 0.3, 0.04, GLOW, (20, 4))
    elif name == 'Bunks':
        for y in (0.45, 1.45, 2.45):
            obox(machines['trim'], x, y, z, 2 * ha, 0.18, 2 * hr, rot)
            obox(machines['blue'], x, y + 0.14, z, 2 * ha - 0.2, 0.1, 2 * hr - 0.2, rot)
        for i in (-1, 1):
            for j in (-1, 1):
                obox(trims, x + out[0] * i * (hr - 0.08) + along[0] * j * (ha - 0.08), 1.4, z + out[1] * i * (hr - 0.08) + along[1] * j * (ha - 0.08),
                     0.12, 2.8, 0.12, rot)
    else:
        # Chart tables and anything else: a dark desk with a glowing top.
        obox(machines['trim'], x, 0.5, z, 2 * ha, 1.0, 2 * hr, rot)
        obox(machines['screen'], x, 1.01, z, 2 * ha - 0.3, 0.02, 2 * hr - 0.3, rot)

# 6. Colliders: the plan's walls and round obstacles, the deck --------------------------------------------------------------
walls_collider = Mesh('Walls_collider', None)
for w in PLAN['WALLS']:
    dx, dz = w['x2'] - w['x1'], w['z2'] - w['z1']
    length = math.hypot(dx, dz)
    if length < 0.01:
        continue
    obox(walls_collider, (w['x1'] + w['x2']) / 2, H / 2, (w['z1'] + w['z2']) / 2, T, H, length + 0.02, math.degrees(math.atan2(dx, dz)))
for c in PLAN['CIRCLES']:
    n = 12
    pts = [(c['x'] + c['r'] / math.cos(math.pi / n) * math.cos(2 * math.pi * i / n), c['z'] + c['r'] / math.cos(math.pi / n) * math.sin(2 * math.pi * i / n)) for i in range(n)]
    for i in range(n):
        (x0, z0), (x1, z1) = pts[i], pts[(i + 1) % n]
        walls_collider.quad([(x0, 0, z0), (x1, 0, z1), (x1, H, z1), (x0, H, z0)], [(0, 0)] * 4, ((x0 + x1) / 2 - c['x'], 0, (z0 + z1) / 2 - c['z']))
deck_collider = Mesh('Deck_collider', None)
obox(deck_collider, SIZE / 2, -0.1, SIZE / 2, SIZE - 2 * E, 0.2, SIZE - 2 * E, 0)
if OVAL:
    # Under the oval lobby where it leaves the square.
    z0, z1 = OVAL['z'] - OVAL['b'] - 0.5, E
    obox(deck_collider, OVAL['x'], -0.1, (z0 + z1) / 2, 2 * OVAL['a'] + 1, 0.2, z1 - z0, 0)

# What happened here (the kit only): the crew's fight where a space is 'alert', the mimic's matter where it is 'taken'.
# Nothing here has a collider or stands in anyone's way: burns and growths hug the walls and the pillars, debris lies
# flat. The growths are plain geometry in the shell (no entity): icospheres of 20 or 80 triangles.
extras = []
if KIT:
    growths, embers, burns = Mesh('Mimic growths', MIMIC), Mesh('Mimic embers', EMBER), Mesh('Burns', SOOT)
    rng = random.Random(26)
    # Where the growths stand, as ovals on the deck (a centre, the wall's outward direction, how far along the wall
    # and how far out of it; a round heap: no direction, one radius), for the server: touching one hurts a hero a
    # little (founder, 26 Nov: "que les boules noires présentes dans l'arène fassent un peu de dégâts aux héros de
    # Alpha-01 au contact"; src/server/growths.ts reads src/shared/growths.ts, written below).
    growth_zones = []

    def ball(x, y, z, r):
        mesh = embers if rng.random() < 0.04 else growths
        bmesh.ops.create_icosphere(mesh.bm, subdivisions=1 if r < 0.07 else 2, radius=r, matrix=Matrix.Translation(Vector(b(x, y, z))))

    # Every sphere touches something (founder, 26 Nov: "il faut éviter les petites boules suspendues trop loin des
    # parois"): a wall's spheres follow the wall's curve and stop at its ends (they ran along a straight line, off a
    # curved wall and across the door openings), a pillar's spheres lie on the deck or sit on the pillar (they hung
    # in the air round it, each at its own height). The draws are the same as before, so each growth keeps its place.
    def growth(face, side, a, lo, hi, count, big, along, up):
        """Spheres out of the wall of radius `face` at the angle `a`, on its `side`, between the wall's ends `lo` and
        `hi`: the biggest at the heart, climbing."""
        x, z = polar(a, face)
        n = radial(a)
        growth_zones.append((x, z, side * n[0], side * n[1], along * 1.5, 0.9))
        for _ in range(count):
            dt, dy = rng.gauss(0, along), abs(rng.gauss(0, up))
            far = min(1, math.hypot(dt / along, dy / up) / 2.2)
            r = big * (1 - 0.75 * far) * rng.uniform(0.55, 1)
            out = r * rng.uniform(0.2, 0.9)
            margin = math.degrees((r + 0.04) / face)
            at = a + math.degrees(dt / face)
            if at < lo + margin:
                at = min(hi - margin, 2 * (lo + margin) - at)
            if at > hi - margin:
                at = max(lo + margin, 2 * (hi - margin) - at)
            bx, bz = polar(at, face + side * out)
            ball(bx, max(r * 0.8, dy), bz, r)

    def mound(x, z, count, big, spread, up, pillar):
        """Spheres heaped round a pillar of radius `pillar` (its foot is a ring 0.18 m wider, 0.4 m high): the far
        ones lie on the deck, the high ones sit on the pillar."""
        growth_zones.append((x, z, 0.0, 0.0, spread * 2.0, spread * 2.0))
        for _ in range(count):
            a, d, dy = rng.uniform(0, 2 * math.pi), abs(rng.gauss(0, spread)), abs(rng.gauss(0, up))
            far = min(1, math.hypot(d / spread, dy / up) / 2.2)
            r = big * (1 - 0.75 * far) * rng.uniform(0.55, 1)
            if dy / up > d / spread:
                # Higher than it is far: on the pillar, sunk into it by a part of its own size.
                y = max(r * 0.8, dy)
                d = pillar + (0.18 if y < 0.4 else 0) + r * 0.5
            else:
                # On the deck, from the foot's ring outward.
                y = r * 0.8
                d = pillar + 0.18 + r * 0.5 + d * 0.8
            ball(x + math.cos(a) * d, y, z + math.sin(a) * d, r)

    def beads(face, side, a0, a1):
        """Small spheres strung along the wall's lines (the baked service channel runs 1.52 m up)."""
        n = int(math.radians(a1 - a0) * face / 0.11)
        for i in range(n):
            t = i / max(1, n - 1)
            size = 0.03 + 0.03 * abs(math.sin(i * 1.7))
            x, z = polar(a0 + (a1 - a0) * t, face + side * size * 0.6)
            ball(x, 1.54 + 0.11 * math.sin(t * 9 + face), z, size)

    def burn(face, side, angle, width, y0, y1):
        """A burn on a wall: a patch of soot curved with it, 15 mm off its face."""
        half = math.degrees(width / 2 / face)
        def pos(i, j):
            x, z = polar(angle - half + 2 * half * i / 4, face + side * 0.015)
            return (x, y0 + (y1 - y0) * j, z)
        burns.grid(4, 1, pos, lambda i, j: (i / 4, j), lambda i, j: (side * radial(angle)[0], 0, side * radial(angle)[1]), smooth=True)

    def floor_burn(x, z, size):
        burns.quad([(x - size, 0.045, z - size), (x + size, 0.045, z - size), (x + size, 0.045, z + size), (x - size, 0.045, z + size)],
                   [(0, 0), (1, 0), (1, 1), (0, 1)], (0, 1, 0))

    for piece in PLAN['WALL_PIECES']:
        if piece['kind'] != 'arc' or abs(piece['radius'] - HULL) < 0.01:
            continue
        r, a0, a1 = piece['radius'], piece['from'], piece['to']
        for side, space in ((-1, piece['inside']), (+1, piece['outside'])):
            if not space:
                continue
            face = r + side * HT
            length = math.radians(a1 - a0) * face
            state = state_of(space)
            reactor = space == 'Reactor'
            if state == 'taken' and length > 4:
                count = max(1, round(length / 9))
                for k in range(count):
                    a = a0 + (a1 - a0) * (k + 0.5 + rng.uniform(-0.25, 0.25)) / count
                    growth(face, side, a, a0, a1, 22 if reactor else 18, 0.46 if reactor else 0.32, 0.8, 0.9 if reactor else 0.7)
                    span = math.degrees(rng.uniform(2.0, 3.5) / face)
                    if a + span < a1 - 1 and rng.random() < 0.7:
                        beads(face, side, a, a + span)
            if state == 'alert' and length > 5:
                count = max(1, round(length / 11))
                for k in range(count):
                    if rng.random() < 0.25:
                        continue
                    a = a0 + (a1 - a0) * (k + 0.5 + rng.uniform(-0.3, 0.3)) / count
                    w = rng.uniform(1.3, 2.4)
                    y0 = rng.uniform(0.3, 1.1)
                    burn(face, side, a, w, y0, y0 + w * rng.uniform(0.8, 1.1))
                    x, z = polar(a, face + side * rng.uniform(0.5, 0.9))
                    floor_burn(x, z, rng.uniform(0.5, 0.9))
                    for _ in range(rng.randint(3, 6)):
                        dx, dz = polar(a + rng.uniform(-3, 3), face + side * rng.uniform(0.25, 1.1))
                        obox(trims, dx, 0.05, dz, rng.uniform(0.08, 0.3), 0.02, rng.uniform(0.06, 0.22), rng.uniform(0, 180))
        # The reactor's doors: the mimic's matter spills from the reactor into the ring round each jamb.
        if abs(r - P['layers'][0]['r1']) < 0.01:
            for a, inward in ((a0, 1.5), (a1, -1.5)):
                if 1 < a < 359:
                    for side in (-1, +1):
                        growth(r + side * HT, side, a + inward, a0, a1, 20, 0.4, 0.6, 1.3)
    for angle in P['pillars']['angles']:
        x, z = polar(angle, P['pillars']['radius'])
        mound(x, z, 30, 0.42, 0.7, 1.2, P['pillars']['size'])
    for mesh in (growths, embers, burns):
        for face in mesh.bm.faces:
            face.smooth = True
    # Each space named on the deck in front of its doors, read by who walks to the door: the word of what lies beyond.
    stencils = Mesh('Stencils', STENCIL)
    LABELS = {'Observation deck': 'OBSERVATORY', 'Airlock tube': 'AIRLOCK', 'Lobby': 'AIRLOCK', 'Observation passage': 'PASSAGE',
              'Crew passage': 'PASSAGE', 'Engine passage': 'PASSAGE', 'Cargo passage': 'PASSAGE'}

    def stencil(word, x, z, ux, uz, width):
        """`word` on the deck at (x, z), its top toward (ux, uz), `width` metres wide (a cell is four times wider than tall)."""
        if word not in STENCIL_WORDS:
            return
        cell = STENCIL_WORDS.index(word)
        u0, v1 = (cell % 2) / 2, 1 - (cell // 2) / 8
        rx, rz = uz, -ux
        w, h = width / 2, width / 8
        stencils.quad([(x - rx * w - ux * h, 0.046, z - rz * w - uz * h), (x + rx * w - ux * h, 0.046, z + rz * w - uz * h),
                       (x + rx * w + ux * h, 0.046, z + rz * w + uz * h), (x - rx * w + ux * h, 0.046, z - rz * w + uz * h)],
                      [(u0, v1 - 1 / 8), (u0 + 0.5, v1 - 1 / 8), (u0 + 0.5, v1), (u0, v1)], (0, 1, 0))

    for d in POLAR_DOORS:
        if d['kind'] != 'arc':
            continue
        inner = next((k for k, layer in enumerate(LAYERS) if abs(layer['r1'] - d['radius']) < 0.01), None)
        if inner is None:
            continue
        n = radial(d['angle'])
        width = min(d['width'] - 0.8, 3.6)
        for k_here, k_beyond, sign in ((inner, inner + 1, -1), (inner + 1, inner, +1)):
            here, beyond = space_in(k_here, d['angle']), space_in(k_beyond, d['angle'])
            if not here or not beyond:
                continue
            x, z = polar(d['angle'], d['radius'] + sign * (HT + 1.5))
            stencil(LABELS.get(beyond, beyond.upper()), x, z, -sign * n[0], -sign * n[1], width)
    extras_screens = [stencils] if len(stencils.bm.faces) > 0 else []
    print(f'DRESSING {len(growths.bm.faces) + len(embers.bm.faces)} triangles of growths, {len(burns.bm.faces)} burn faces')
    with open(f'{ROOT}/src/shared/growths.ts', 'w') as out:
        out.write('// Written by tools/ship/round/build-polar-shell.py (SHELL_STYLE=kit), do not edit, rebuild the shell: where the\n'
                  '// mimic\'s growths stand in the base, as\n'
                  '// ovals on the deck, in the base\'s own metres: a centre, the way out of the wall it grows on (0, 0 for a round\n'
                  '// heap), its half-length along the wall and its reach out of it.\n'
                  'export const GROWTHS: { x: number; z: number; nx: number; nz: number; along: number; out: number }[] = [\n')
        for gx, gz, gnx, gnz, ga, go in growth_zones:
            out.write(f'  {{ x: {gx:.2f}, z: {gz:.2f}, nx: {gnx:.3f}, nz: {gnz:.3f}, along: {ga:.2f}, out: {go:.2f} }},\n')
        out.write(']\n')
    print(f'GROWTHS {len(growth_zones)} zones written')
    extras = [m for m in (growths, embers, burns, glows_taken, plating, *wall_meshes.values(), *bay_meshes.values(), *extras_screens) if len(m.bm.faces) > 0]

objects = [m.object() for m in (panels, dark_panels, deck, trims, glows, glass, ceiling, walls_collider, deck_collider, roof_colliders, *machines.values(), *class_channels, *extras)]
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

triangles = 0
for o in bpy.context.scene.objects:
    if o.type == 'MESH' and not o.name.endswith('_collider'):
        triangles += sum(len(p.vertices) - 2 for p in o.data.polygons)
print(f'SHELL polar: {portholes} portholes, {skylights} skylights, about {triangles} visible triangles, '
      f'{len([o for o in bpy.context.scene.objects if o.type == "MESH"])} meshes')

# Nothing may reach past the scene's edge (a mesh outside the parcels can be hidden whole, add-3d-models skill).
lo, hi = Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))
for o in bpy.context.scene.objects:
    if o.type != 'MESH':
        continue
    for v in o.data.vertices:
        w = o.matrix_world @ v.co
        lo = Vector(map(min, lo, w))
        hi = Vector(map(max, hi, w))
print(f'BOUNDS scene x {-hi.x:.2f}..{-lo.x:.2f}, z {-hi.y:.2f}..{-lo.y:.2f}, y {lo.z:.2f}..{hi.z:.2f}')

if '--blend' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=OUT.replace('.glb', '.blend'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                          export_image_format='AUTO', export_materials='EXPORT', export_cameras=False,
                          export_lights=False, export_yup=True)
print('EXPORTED', OUT)
