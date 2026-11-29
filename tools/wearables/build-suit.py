"""The combat space suit of the team Alpha-01, one per class (founder, 26 Nov: "il est temps de construire un vrai
wearable bien fait en costume de combat spatial tactique"; "des costumes spatiaux de combat différents selon la
classe").

How it is made (docs.decentraland.org, "Creating Wearables", read 26 Nov 2026: start from the base meshes, every part
skinned to the avatar's armature, a toon shader so no normal map, what glows in a material of its own; a `skin` is
allowed 5,000 triangles and 5 textures in the Builder, which does not check a scene's own wearable):
- the under-suit is the official base body (Decentraland Tools add-on, AvatarShape_B.blend the male one,
  AvatarShape_A.blend the female one), welded and swollen 6 mm;
- the hard plates that follow the body (chest, back, belly, belt, thighs, shins, forearms, ankles) are the body's own
  faces lifted off it with an edge, so they fit either body shape; the ones that must stay stiff are weighted wholly
  to one bone;
- the helmet, the collar, the pauldrons, the pack and the gear are simple solids, each weighted wholly to one bone.
The three classes share the under-suit, the plates' colour and the team's cyan visor. They differ where the game's
camera looks, from behind and above: the helmet's stripe, the pauldrons and the pack (the reading of a class by its
silhouette: Mitchell, Francke, Eng, "Illustrative Rendering in Team Fortress 2", 2007).
- Bulwark, the heaviest: two wide pauldrons, a thick chest, a slit visor under a brow, a wide power pack with a bar
  of light.
- Shooter, the lightest and lopsided: one pauldron, a scope on the helmet, an aerial on a slim pack, a holster.
- Medic: small round pauldrons, a wide open visor with a lamp, two lit canisters on the back.

Written as scene wearables (unity-explorer PR 10479), the bones in the official order (official_joints.py):
- alpha01_<class>_skin.glb, from the male body: the whole suit with its helmet, one file for every player;
- alpha01_<class>_<m|f>_upper_body.glb, _lower_body.glb, _feet.glb: the suit without its helmet, worn over a
  player's own body and head (the end cinematic).
  Blender --background --disable-autoexec <AvatarShape_B.blend> --python tools/wearables/build-suit.py -- <class> m <out dir or -> [preview dir]
"""
import math
import os
import sys
from collections import Counter

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from official_joints import reorder  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:]
CLASS, SHAPE, OUT = ARGS[0], ARGS[1], ARGS[2]
PREVIEW = ARGS[3] if len(ARGS) > 3 else None
# The suit's colours are baked into one image with what flat colours cannot say (see "The texture"; validated by the
# founder on 26 Nov, "je valide les 2"). SUIT_TEXTURE=0: flat colours, as the first model was.
TEXTURED = os.environ.get('SUIT_TEXTURE') != '0'
arm = bpy.data.objects['Armature']

# The base meshes by a word of their names; a face's part says which piece it is cut into (the helmet is with the head).
PARTS = ['uBody', 'Hands', 'lBody', 'Feet', 'Head']
UPPER, HANDS, LOWER, FEET, HEAD_PART = range(5)
PIECES = {'upper_body': (UPPER, HANDS), 'lower_body': (LOWER,), 'feet': (FEET,)}

ACCENTS = {'bulwark': (0.08, 0.3, 0.9), 'shooter': (0.95, 0.36, 0.06), 'medic': (0.12, 0.72, 0.3)}
ACCENT_RGB = ACCENTS[CLASS]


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
    # The colour the preview's flat render shows.
    m.diffuse_color = (*(emission or color), 1)
    return m


MATS = [
    mat('Alpha01Under_MAT', (0.055, 0.065, 0.1), 0.0, 0.7),
    mat('Alpha01Plate_MAT', (0.62, 0.65, 0.72), 0.2, 0.45),
    mat('Alpha01Dark_MAT', (0.15, 0.16, 0.2), 0.3, 0.5),
    mat('Alpha01Accent_MAT', ACCENT_RGB, 0.1, 0.5),
    # What glows: in the game a strength of 2.5 or 3 burnt the cyan and the class's colour to white, and a pale cyan
    # at 1 still did (seen 26 Nov): a deeper cyan, and less of it.
    # (0.03, 0.55, 1.0) at 0.8 still left the Medic's wide visor a white rectangle: deeper and weaker again.
    mat('Alpha01Visor_MAT', (0.02, 0.2, 0.34), 0.0, 0.2, (0.0, 0.32, 0.8), 0.4),
    mat('Alpha01Glow_MAT', ACCENT_RGB, 0.0, 0.3, ACCENT_RGB, 0.9),
]
UNDER, PLATE, DARK, ACCENT, VISOR, GLOW = range(6)

# ---------------------------------------------------------------------------------------------------------------------
# The body: the five base meshes as one, without the face's masks. Each face remembers the mesh it came from.
for o in list(bpy.data.objects):
    if o.type == 'MESH' and not o.name.endswith('_BaseMesh'):
        bpy.data.objects.remove(o, do_unlink=True)
parts = [o for o in bpy.data.objects if o.type == 'MESH']
for o in parts:
    part = next(i for i, word in enumerate(PARTS) if word in o.name)
    layer = o.data.attributes.new('part', 'INT', 'FACE')
    layer.data.foreach_set('value', [part] * len(o.data.polygons))
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.hide_set(False)
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.object
WORLD = body.matrix_world.copy()
# The meshes are in the armature's own units (centimetres): a length in metres, in the mesh's units.
UNIT = 1 / WORLD.to_scale().x
bm = bmesh.new()
bm.from_mesh(body.data)
# Welded before it swells, so the pieces cut from it below meet edge to edge.
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004 * UNIT)
bm.normal_update()
for v in bm.verts:
    v.co += v.normal * 0.006 * UNIT
bm.to_mesh(body.data)
bm.free()
body.data.materials.clear()
for m in MATS:
    body.data.materials.append(m)
while len(body.data.color_attributes) > 0:
    body.data.color_attributes.remove(body.data.color_attributes[0])
GROUPS = [g.name for g in body.vertex_groups]
ROT = WORLD.to_3x3()


class Face:
    __slots__ = ('index', 'verts', 'c', 'n', 'dom', 'part')


class Body:
    """The body in the world's metres: its vertices, their normals and weights, its faces."""

    def __init__(self):
        mesh = body.data
        self.co = [WORLD @ v.co for v in mesh.vertices]
        self.normal = [(ROT @ v.normal).normalized() for v in mesh.vertices]
        self.weights = [{g.group: g.weight for g in v.groups} for v in mesh.vertices]
        part = mesh.attributes['part'].data
        self.faces = []
        for p in mesh.polygons:
            f = Face()
            f.index = p.index
            f.verts = list(p.vertices)
            f.c = sum((self.co[i] for i in f.verts), Vector()) / len(f.verts)
            f.n = (ROT @ p.normal).normalized()
            total = Counter()
            for i in f.verts:
                for g, w in self.weights[i].items():
                    total[g] += w
            f.dom = GROUPS[total.most_common(1)[0][0]].replace('Avatar_', '') if total else ''
            f.part = part[p.index].value
            self.faces.append(f)

    def reach(self, axis, sign, z0, z1, x0=-9.0, x1=9.0):
        """How far the body goes along an axis (0 x, 1 y), on one side, between two heights and two x."""
        values = [p[axis] * sign for p in self.co if z0 <= p.z <= z1 and x0 <= p.x <= x1]
        return max(values) * sign if values else 0.0


B = Body()
BONE = {name.replace('Avatar_', ''): (arm.matrix_world @ arm.data.bones[name].head_local) for name in GROUPS if name in arm.data.bones}
# The skull: the head's mesh above the chin (it goes down the neck to the shoulders). The head bone starts mid-face,
# the chin is 0.12 m below it.
CHIN = BONE['Head'].z - 0.12
skull = [B.co[i] for f in B.faces if f.part == HEAD_PART for i in f.verts if B.co[i].z > CHIN]
HEAD = Vector((0.0, (min(p.y for p in skull) + max(p.y for p in skull)) / 2, (min(p.z for p in skull) + max(p.z for p in skull)) / 2))
HEAD_SIZE = Vector((max(p.x for p in skull) - min(p.x for p in skull), max(p.y for p in skull) - min(p.y for p in skull), max(p.z for p in skull) - min(p.z for p in skull)))


class Kit:
    """What is added to the body, in the world's metres."""

    def __init__(self):
        self.bm = bmesh.new()
        self.dl = self.bm.verts.layers.deform.verify()
        self.pl = self.bm.faces.layers.int.new('part')
        # Told from the body's own faces once joined (the body's have 0).
        self.kl = self.bm.faces.layers.int.new('kit')

    def vert(self, co, weights):
        v = self.bm.verts.new(co)
        for group, weight in weights.items():
            v[self.dl][group] = weight
        return v

    def face(self, verts, material, part, smooth):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return
        f.material_index = material
        f[self.pl] = part
        f[self.kl] = 1
        f.smooth = smooth

    def emit(self, tmp, matrix, material, part, bone, smooth=False):
        """A solid made aside, placed, and held wholly by one bone. `material` is one, or a choice by face."""
        weights = {GROUPS.index('Avatar_' + bone): 1.0}
        made = {v: self.vert(matrix @ v.co, weights) for v in tmp.verts}
        for f in tmp.faces:
            self.face([made[v] for v in f.verts], material(f) if callable(material) else material, part, smooth(f) if callable(smooth) else smooth)
        tmp.free()

    def shell(self, pick, lift, thick, material, part, bone=None, rim=None):
        """The body's faces chosen by `pick`, lifted `lift` metres off it, with an edge `thick` deep."""
        faces = [f for f in B.faces if pick(f)]
        if not faces:
            print('EMPTY SHELL', material, part, bone)
            return
        fixed = {GROUPS.index('Avatar_' + bone): 1.0} if bone else None
        top, bottom = {}, {}

        def at(store, i, height):
            if i not in store:
                store[i] = self.vert(B.co[i] + B.normal[i] * height, fixed or B.weights[i])
            return store[i]

        sides = Counter()
        for f in faces:
            for a, b in zip(f.verts, f.verts[1:] + f.verts[:1]):
                sides[frozenset((a, b))] += 1
        for f in faces:
            self.face([at(top, i, lift) for i in f.verts], material, part, True)
            for a, b in zip(f.verts, f.verts[1:] + f.verts[:1]):
                if sides[frozenset((a, b))] == 1:
                    self.face([at(top, a, lift), at(bottom, a, lift - thick), at(bottom, b, lift - thick), at(top, b, lift)], material if rim is None else rim, part, False)


K = Kit()


def box(centre, size, material, part, bone, rot=(0, 0, 0), bevel=0.0):
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    for v in tmp.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=bevel, segments=1, affect='EDGES', profile=0.5)
    K.emit(tmp, Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4(), material, part, bone)


def ellipsoid(centre, radii, material, part, bone, rot=(0, 0, 0), segments=12, rings=8, shape=None):
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=segments, v_segments=rings, radius=1.0)
    for v in tmp.verts:
        p = shape(v.co.copy()) if shape else v.co
        v.co = Vector((p.x * radii[0], p.y * radii[1], p.z * radii[2]))
    if callable(material):
        kinds = {f: material(f.calc_center_median()) for f in tmp.faces}
        material = lambda f: kinds[f]  # noqa: E731
    K.emit(tmp, Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4(), material, part, bone, smooth=True)


def cylinder(p0, p1, r0, r1, material, part, bone, segments=10):
    p0, p1 = Vector(p0), Vector(p1)
    tmp = bmesh.new()
    bmesh.ops.create_cone(tmp, cap_ends=True, segments=segments, radius1=r0, radius2=r1, depth=(p1 - p0).length)
    K.emit(tmp, Matrix.Translation((p0 + p1) / 2) @ (p1 - p0).to_track_quat('Z', 'Y').to_matrix().to_4x4(), material, part, bone, smooth=False)


def torus(centre, major, minor, material, part, bone, rot=(0, 0, 0), segments=16, around=6, squash=1.0):
    tmp = bmesh.new()
    ring = [[tmp.verts.new(((major + minor * math.cos(2 * math.pi * j / around)) * math.cos(2 * math.pi * i / segments),
                            (major + minor * math.cos(2 * math.pi * j / around)) * math.sin(2 * math.pi * i / segments) * squash,
                            minor * math.sin(2 * math.pi * j / around))) for j in range(around)] for i in range(segments)]
    for i in range(segments):
        for j in range(around):
            tmp.faces.new([ring[i][j], ring[(i + 1) % segments][j], ring[(i + 1) % segments][(j + 1) % around], ring[i][(j + 1) % around]])
    K.emit(tmp, Matrix.Translation(centre) @ Euler(rot).to_matrix().to_4x4(), material, part, bone, smooth=True)


def side_name(x):
    return 'Left' if x > 0 else 'Right'


HEAVY, LIGHT = CLASS == 'bulwark', CLASS == 'shooter'

# ---------------------------------------------------------------------------------------------------------------------
# The torso. The chest and the back are stiff on the upper spine; the belly bends with the body.
chest_lift = 0.04 if HEAVY else 0.026
K.shell(lambda f: f.part == UPPER and f.dom in ('Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder') and f.n.y < -0.2 and 1.2 < f.c.z < 1.5 and abs(f.c.x) < 0.17,
        chest_lift, 0.035, PLATE, UPPER, 'Spine2')
K.shell(lambda f: f.part == UPPER and f.dom in ('Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder') and f.n.y > 0.2 and 1.2 < f.c.z < 1.5 and abs(f.c.x) < 0.17,
        0.022, 0.03, DARK, UPPER, 'Spine2')
K.shell(lambda f: f.part == UPPER and f.n.y < -0.3 and 1.04 < f.c.z < 1.2 and abs(f.c.x) < 0.13, 0.016, 0.022, DARK, UPPER)
chest_y = B.reach(1, -1, 1.36, 1.44, -0.06, 0.06) - chest_lift
# The class's colour across the chest.
box((0, chest_y - 0.004, 1.40), (0.17, 0.014, 0.028), ACCENT, UPPER, 'Spine2', bevel=0.004)
# The collar: the ring a helmet locks on.
torus((0, 0.008, BONE['Neck'].z + 0.04), 0.125 if HEAVY else 0.116, 0.04 if HEAVY else 0.032, PLATE, UPPER, 'Spine2', rot=(math.radians(-8), 0, 0), squash=1.06)
# The belt, stiff on the hips, with its buckle.
K.shell(lambda f: f.part in (UPPER, LOWER) and 0.955 < f.c.z < 1.035, 0.02, 0.026, DARK, LOWER, 'Hips')
belt_y = B.reach(1, -1, 0.97, 1.02, -0.05, 0.05) - 0.02
box((0, belt_y - 0.008, 0.995), (0.07, 0.02, 0.05), ACCENT, LOWER, 'Hips', bevel=0.006)
belt_x = B.reach(0, 1, 0.97, 1.02)

# The arms: a cuff on each forearm, gloves.
for sign in (1, -1):
    name = side_name(sign)
    big = LIGHT and sign > 0
    K.shell(lambda f: f.part == UPPER and f.dom == name + 'ForeArm' and 0.5 < abs(f.c.x) < 0.68, 0.03 if (HEAVY or big) else 0.02, 0.028, PLATE, UPPER, name + 'ForeArm')
for f in B.faces:
    if f.part == HANDS:
        body.data.polygons[f.index].material_index = DARK

# The legs: knees, shins, ankles, boots.
for sign in (1, -1):
    name = side_name(sign)
    K.shell(lambda f: f.part == LOWER and f.dom == name + 'Leg' and f.n.y < 0.25 and 0.16 < f.c.z < 0.44, 0.022, 0.028, PLATE, LOWER, name + 'Leg')
    knee = BONE[name + 'Leg']
    knee_y = B.reach(1, -1, knee.z - 0.03, knee.z + 0.03, knee.x - 0.05, knee.x + 0.05)
    ellipsoid((knee.x, knee_y - 0.006, knee.z + 0.005), (0.058, 0.04, 0.072), PLATE, LOWER, name + 'Leg', segments=10, rings=6)
    K.shell(lambda f: f.part in (LOWER, FEET) and f.dom in (name + 'Leg', name + 'Foot') and 0.085 < f.c.z < 0.16 and f.c.x * sign > 0, 0.02, 0.026, DARK, FEET, name + 'Foot')
    # The boot: the base foot is bare, toes and all. A solid over it, stiff on the foot, on a sole.
    foot = BONE[name + 'Foot']
    toe_y = B.reach(1, -1, 0.0, 0.06, foot.x - 0.07, foot.x + 0.07) - 0.03
    heel_y = B.reach(1, 1, 0.0, 0.08, foot.x - 0.07, foot.x + 0.07) + 0.015
    middle = (toe_y + heel_y) / 2
    half = (heel_y - toe_y) / 2
    # Round at the toe and the heel, flat underneath, its front third a cap of plate.
    ellipsoid((foot.x, middle, 0.05), (0.072, half, 0.078), lambda c: PLATE if c.y < -half * 0.45 else DARK, FEET, name + 'Foot', segments=12, rings=8,
              shape=lambda p: Vector((p.x, p.y, p.z if p.z > 0 else p.z * 0.5)))
    box((foot.x, middle, 0.012), (0.122, half * 1.74, 0.024), PLATE, FEET, name + 'Foot', bevel=0.007)
for f in B.faces:
    if f.part == FEET:
        body.data.polygons[f.index].material_index = DARK

# ---------------------------------------------------------------------------------------------------------------------
# The helmet: a shell close to the skull, stiff on the head, the visor in the team's cyan.
VISORS = {
    # Front is -y. A slit under a brow; a band; a wide open face.
    'bulwark': lambda d: d.y < -0.5 and -0.04 < d.z < 0.2,
    'shooter': lambda d: d.y < -0.3 and -0.14 < d.z < 0.3,
    'medic': lambda d: d.y < -0.18 and -0.36 < d.z < 0.46,
}
STRIPES = {
    # The class's colour on the helmet, seen from behind and above: down the middle; to one side; from ear to ear.
    'bulwark': lambda d: abs(d.x) < 0.2 and (d.z > 0.3 or d.y > 0.5),
    'shooter': lambda d: 0.18 < d.x < 0.5 and (d.z > 0.2 or d.y > 0.4),
    'medic': lambda d: abs(d.y - 0.12) < 0.17 and d.z > 0.05,
}
helmet_radii = (HEAD_SIZE.x / 2 + 0.03, HEAD_SIZE.y / 2 + 0.034, HEAD_SIZE.z / 2 + 0.036)
helmet_at = HEAD + Vector((0, 0, 0.012))


def helmet_shape(d):
    # Narrower at the temples, longer at the back, flatter on top, a jaw in front, closing gently toward the neck.
    grow = 1.0
    if d.z < -0.45:
        grow *= 1 - 0.1 * (-0.45 - d.z) / 0.55
    if d.y < 0 and d.z < 0:
        grow *= 1 + 0.12 * min(1, -d.y) * min(1, -d.z * 2.5)
    top = 1 - 0.07 * (d.z - 0.7) / 0.3 if d.z > 0.7 else 1.0
    return Vector((d.x * 0.96 * grow, d.y * grow * (1.07 if d.y > 0 else 1.0), d.z * grow * top * (1.16 if d.z < 0 else 1.0)))


def helmet():
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=24, v_segments=14, radius=1.0)
    kinds = {}
    for f in tmp.faces:
        d = f.calc_center_median().normalized()
        kinds[f] = VISOR if VISORS[CLASS](d) else ACCENT if STRIPES[CLASS](d) else PLATE
    for v in tmp.verts:
        # The visor sits a little inside its frame.
        sunk = all(kinds[f] == VISOR for f in v.link_faces)
        p = helmet_shape(v.co.normalized()) * (0.93 if sunk else 1.0)
        v.co = Vector((p.x * helmet_radii[0], p.y * helmet_radii[1], p.z * helmet_radii[2]))
    K.emit(tmp, Matrix.Translation(helmet_at), lambda f: kinds[f], HEAD_PART, 'Head', smooth=lambda f: kinds[f] != VISOR or all(all(kinds[g] == VISOR for g in v.link_faces) for v in f.verts))


helmet()
front = helmet_at.y - helmet_radii[1]
# The seal between the helmet and the collar, and the block at the back of every helmet.
cylinder((0, helmet_at.y * 0.4, CHIN - 0.065), (0, helmet_at.y * 0.4, CHIN + 0.02), 0.1, 0.118, DARK, HEAD_PART, 'Head', segments=12)
box((0, helmet_at.y + helmet_radii[1] * 1.0, helmet_at.z - 0.035), (0.1, 0.05, 0.12), DARK, HEAD_PART, 'Head', rot=(math.radians(8), 0, 0), bevel=0.012)
if HEAVY:
    # A brow over the slit, a jaw under it, a block over each ear.
    box((0, front + 0.02, helmet_at.z + 0.062), (0.27, 0.07, 0.03), PLATE, HEAD_PART, 'Head', rot=(math.radians(-12), 0, 0), bevel=0.008)
    box((0, front + 0.012, helmet_at.z - 0.085), (0.15, 0.06, 0.07), DARK, HEAD_PART, 'Head', rot=(math.radians(14), 0, 0), bevel=0.012)
    for sign in (1, -1):
        cylinder((sign * (helmet_radii[0] - 0.012), helmet_at.y + 0.01, helmet_at.z - 0.01), (sign * (helmet_radii[0] + 0.022), helmet_at.y + 0.01, helmet_at.z - 0.01), 0.05, 0.042, DARK, HEAD_PART, 'Head')
elif LIGHT:
    # A scope by the right eye, an aerial over the left ear, a muzzle.
    eye = (-(helmet_radii[0] * 0.62), front + 0.03, helmet_at.z + 0.03)
    cylinder((eye[0], eye[1] + 0.05, eye[2]), (eye[0], eye[1] - 0.07, eye[2]), 0.032, 0.036, DARK, HEAD_PART, 'Head')
    cylinder((eye[0], eye[1] - 0.07, eye[2]), (eye[0], eye[1] - 0.076, eye[2]), 0.027, 0.027, GLOW, HEAD_PART, 'Head')
    cylinder((helmet_radii[0] - 0.01, helmet_at.y + 0.03, helmet_at.z), (helmet_radii[0] + 0.015, helmet_at.y + 0.03, helmet_at.z), 0.04, 0.035, DARK, HEAD_PART, 'Head')
    cylinder((helmet_radii[0] + 0.004, helmet_at.y + 0.03, helmet_at.z), (helmet_radii[0] + 0.004, helmet_at.y + 0.06, helmet_at.z + 0.27), 0.007, 0.004, DARK, HEAD_PART, 'Head', segments=6)
    box((0, front + 0.012, helmet_at.z - 0.1), (0.1, 0.05, 0.05), DARK, HEAD_PART, 'Head', rot=(math.radians(14), 0, 0), bevel=0.01)
else:
    # A lamp over the visor, a light on each temple.
    box((0, front + 0.035, helmet_at.z + helmet_radii[2] * 0.66), (0.075, 0.05, 0.036), DARK, HEAD_PART, 'Head', rot=(math.radians(-32), 0, 0), bevel=0.008)
    box((0, front + 0.012, helmet_at.z + helmet_radii[2] * 0.64), (0.05, 0.012, 0.02), GLOW, HEAD_PART, 'Head', rot=(math.radians(-32), 0, 0))
    for sign in (1, -1):
        cylinder((sign * (helmet_radii[0] - 0.012), helmet_at.y - 0.02, helmet_at.z - 0.02), (sign * (helmet_radii[0] + 0.014), helmet_at.y - 0.02, helmet_at.z - 0.02), 0.036, 0.03, PLATE, HEAD_PART, 'Head')
        cylinder((sign * (helmet_radii[0] + 0.014), helmet_at.y - 0.02, helmet_at.z - 0.02), (sign * (helmet_radii[0] + 0.018), helmet_at.y - 0.02, helmet_at.z - 0.02), 0.018, 0.018, GLOW, HEAD_PART, 'Head')

# ---------------------------------------------------------------------------------------------------------------------
# The shoulders: stiff on the shoulder bones, so they stay over the joint when the arm comes down.
def pauldron(sign, radii, stripe):
    name = side_name(sign)
    joint = BONE[name + 'Arm']
    centre = Vector((joint.x + sign * 0.03, 0.0, joint.z + 0.045))
    tilt = (0, math.radians(sign * 14), 0)
    ellipsoid(centre, radii, PLATE, UPPER, name + 'Shoulder', rot=tilt, segments=12, rings=8, shape=lambda p: Vector((p.x, p.y, p.z if p.z > 0 else p.z * 0.4)))
    if stripe:
        box(centre + Vector((0, 0, radii[2] * 0.82)), (radii[0] * 1.1, 0.03, 0.022), ACCENT, UPPER, name + 'Shoulder', rot=tilt, bevel=0.005)


if HEAVY:
    for sign in (1, -1):
        pauldron(sign, (0.15, 0.13, 0.09), True)
        # A second plate down the arm, stiff on it.
        name = side_name(sign)
        K.shell(lambda f: f.part == UPPER and f.dom == name + 'Arm' and f.n.z > 0.1 and 0.26 < abs(f.c.x) < 0.42, 0.026, 0.03, PLATE, UPPER, name + 'Arm')
elif LIGHT:
    pauldron(1, (0.11, 0.1, 0.066), True)
    box((BONE['RightArm'].x - 0.01, 0, BONE['RightArm'].z + 0.055), (0.07, 0.11, 0.02), DARK, UPPER, 'RightShoulder', bevel=0.005)
else:
    for sign in (1, -1):
        pauldron(sign, (0.1, 0.095, 0.062), False)
        joint = BONE[side_name(sign) + 'Arm']
        cylinder((joint.x + sign * 0.03, 0, joint.z + 0.1), (joint.x + sign * 0.03, 0, joint.z + 0.112), 0.03, 0.03, GLOW, UPPER, side_name(sign) + 'Shoulder', segments=6)

# ---------------------------------------------------------------------------------------------------------------------
# The back: what the game's camera sees first.
back_y = B.reach(1, 1, 1.28, 1.44, -0.08, 0.08) + 0.022
if HEAVY:
    # A wide power pack, a bar of light across it, an emitter on each side.
    box((0, back_y + 0.055, 1.37), (0.32, 0.11, 0.3), DARK, UPPER, 'Spine2', bevel=0.02)
    box((0, back_y + 0.112, 1.42), (0.22, 0.012, 0.035), GLOW, UPPER, 'Spine2')
    box((0, back_y + 0.112, 1.31), (0.22, 0.012, 0.07), ACCENT, UPPER, 'Spine2', bevel=0.004)
    for sign in (1, -1):
        cylinder((sign * 0.185, back_y + 0.05, 1.24), (sign * 0.185, back_y + 0.05, 1.52), 0.035, 0.035, PLATE, UPPER, 'Spine2', segments=8)
elif LIGHT:
    # A slim pack to one side, a long aerial, a light.
    box((-0.03, back_y + 0.04, 1.38), (0.2, 0.08, 0.25), DARK, UPPER, 'Spine2', bevel=0.016)
    box((-0.03, back_y + 0.082, 1.42), (0.12, 0.01, 0.1), ACCENT, UPPER, 'Spine2', bevel=0.004)
    cylinder((0.08, back_y + 0.04, 1.46), (0.1, back_y + 0.08, 1.86), 0.008, 0.004, DARK, UPPER, 'Spine2', segments=6)
    cylinder((0.1, back_y + 0.08, 1.86), (0.1005, back_y + 0.082, 1.885), 0.011, 0.011, GLOW, UPPER, 'Spine2', segments=6)
    box((0.06, back_y + 0.035, 1.3), (0.07, 0.06, 0.09), PLATE, UPPER, 'Spine2', bevel=0.008)
else:
    # A pack between two lit canisters.
    box((0, back_y + 0.045, 1.37), (0.15, 0.09, 0.25), DARK, UPPER, 'Spine2', bevel=0.016)
    box((0, back_y + 0.092, 1.4), (0.09, 0.01, 0.09), ACCENT, UPPER, 'Spine2', bevel=0.004)
    for sign in (1, -1):
        cylinder((sign * 0.125, back_y + 0.045, 1.26), (sign * 0.125, back_y + 0.045, 1.47), 0.043, 0.043, GLOW, UPPER, 'Spine2', segments=10)
        cylinder((sign * 0.125, back_y + 0.045, 1.47), (sign * 0.125, back_y + 0.045, 1.51), 0.047, 0.036, DARK, UPPER, 'Spine2', segments=10)
        cylinder((sign * 0.125, back_y + 0.045, 1.225), (sign * 0.125, back_y + 0.045, 1.26), 0.036, 0.047, DARK, UPPER, 'Spine2', segments=10)

# ---------------------------------------------------------------------------------------------------------------------
# The gear of each class.
belly_y = B.reach(1, -1, 1.08, 1.16, -0.1, 0.1) - 0.016
if HEAVY:
    # Plates on the thighs, a guard on each fist.
    for sign in (1, -1):
        name = side_name(sign)
        K.shell(lambda f: f.part == LOWER and f.dom == name + 'UpLeg' and (f.n.x * sign > 0.3 or f.n.y < -0.5) and 0.58 < f.c.z < 0.86 and f.c.x * sign > 0.05, 0.022, 0.028, PLATE, LOWER, name + 'UpLeg')
        hand = BONE[name + 'Hand']
        box((hand.x + sign * 0.035, hand.y, hand.z + 0.03), (0.09, 0.09, 0.022), PLATE, HANDS, name + 'Hand', bevel=0.006)
elif LIGHT:
    # Magazines across the belly, a holster on the right thigh, a computer on the left forearm.
    for k in (-1, 0, 1):
        box((k * 0.062, belly_y - 0.018, 1.12), (0.05, 0.036, 0.075), DARK, UPPER, 'Spine', bevel=0.006)
    thigh_x = B.reach(0, -1, 0.68, 0.76)
    box((thigh_x - 0.02, 0.0, 0.72), (0.045, 0.1, 0.17), DARK, LOWER, 'RightUpLeg', bevel=0.008)
    box((thigh_x - 0.03, -0.005, 0.79), (0.03, 0.045, 0.07), PLATE, LOWER, 'RightUpLeg', bevel=0.005)
    wrist = BONE['LeftForeArm']
    box((wrist.x + 0.15, wrist.y, wrist.z + 0.062), (0.1, 0.06, 0.014), GLOW, UPPER, 'LeftForeArm')
else:
    # A pouch on each hip, a kit on the left thigh, an injector along the right forearm.
    for sign in (1, -1):
        box((sign * (belt_x + 0.012), 0.0, 0.985), (0.05, 0.1, 0.085), PLATE, LOWER, 'Hips', bevel=0.008)
        box((sign * (belt_x + 0.04), 0.0, 0.99), (0.008, 0.035, 0.035), GLOW, LOWER, 'Hips')
    thigh_x = B.reach(0, 1, 0.68, 0.76)
    box((thigh_x + 0.02, 0.0, 0.72), (0.045, 0.1, 0.13), PLATE, LOWER, 'LeftUpLeg', bevel=0.008)
    box((thigh_x + 0.045, 0.0, 0.725), (0.008, 0.045, 0.045), ACCENT, LOWER, 'LeftUpLeg')
    wrist = BONE['RightForeArm']
    cylinder((wrist.x - 0.06, wrist.y, wrist.z + 0.07), (wrist.x - 0.24, wrist.y, wrist.z + 0.066), 0.02, 0.02, GLOW, UPPER, 'RightForeArm', segments=8)
    cylinder((wrist.x - 0.24, wrist.y, wrist.z + 0.066), (wrist.x - 0.27, wrist.y, wrist.z + 0.066), 0.024, 0.014, DARK, UPPER, 'RightForeArm', segments=8)

# ---------------------------------------------------------------------------------------------------------------------
# The kit joined into the body: one skinned mesh.
kit_mesh = bpy.data.meshes.new('Kit')
for m in MATS:
    kit_mesh.materials.append(m)
kit_materials = [f.material_index for f in K.bm.faces]
K.bm.normal_update()
K.bm.to_mesh(kit_mesh)
K.bm.free()
kit = bpy.data.objects.new('Kit', kit_mesh)
bpy.context.scene.collection.objects.link(kit)
for name in GROUPS:
    kit.vertex_groups.new(name=name)
body_materials = [p.material_index for p in body.data.polygons]
body.data.attributes.new('kit', 'INT', 'FACE')
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
kit.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
# A join can drop material indices (wearables skill): every face is given its own again, the body's then the kit's.
for i, index in enumerate(body_materials + kit_materials):
    body.data.polygons[i].material_index = index
body.name = f'Alpha01_{CLASS}'


# ---------------------------------------------------------------------------------------------------------------------
# The texture (founder, 26 Nov: "c'est possible d'améliorer les baked textures par exemple des wearables... ? Mais
# j'aimerais un visuel avant de valider"). The avatar's shader takes no normal nor roughness map (docs.decentraland.org,
# "Creating Wearables"), so what gives a surface its depth is painted into its colour: each flat colour is baked into
# one 1024 px image with the shadow the parts cast on one another, edges worn lighter, an uneven tone, the
# under-suit's ribbing, the paint chipped off the class's colour, and a dark line round every piece. One material then carries the whole suit, and
# what glows keeps its own.
def bake_texture():
    global MATS
    mesh = body.data
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    mesh.uv_layers.new(name='UVMap')
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    image = bpy.data.images.new(f'alpha01_{CLASS}', 1024, 1024, alpha=True)
    # Nothing in it yet, not even opaque black: what the bake covers is then known by its alpha.
    image.pixels.foreach_set(np.zeros(1024 * 1024 * 4, dtype=np.float32))
    plate_rgb = MATS[PLATE].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value[:3]
    for index, m in enumerate(MATS):
        tree = m.node_tree
        nodes, links = tree.nodes, tree.links
        bsdf = nodes['Principled BSDF']
        target = nodes.new('ShaderNodeTexImage')
        target.image = image
        nodes.active = target
        if index in (VISOR, GLOW):
            continue
        base = bsdf.inputs['Base Color'].default_value[:3]
        if index == UNDER:
            base = tuple(c * 1.45 for c in base)

        def math_node(operation, a, b=None, clamp=False):
            node = nodes.new('ShaderNodeMath')
            node.operation = operation
            node.use_clamp = clamp
            for socket, value in ((0, a), (1, b)):
                if value is None:
                    continue
                if isinstance(value, (int, float)):
                    node.inputs[socket].default_value = value
                else:
                    links.new(value, node.inputs[socket])
            return node.outputs[0]

        geometry = nodes.new('ShaderNodeNewGeometry')
        # The shadow the parts cast on one another.
        occlusion = nodes.new('ShaderNodeAmbientOcclusion')
        occlusion.samples = 12
        occlusion.inputs['Distance'].default_value = 0.11
        # Strengths: the first bake (a shadow down to 0.38, a tone of a quarter, ribs of a third) was "un peu
        # manquable... presque inutile en jeu" (founder, 26 Nov: "il faudrait les accentuer... sans abuser").
        shade = math_node('ADD', math_node('MULTIPLY', occlusion.outputs['AO'], 0.82), 0.18)
        # Edges: where the surface turns sharply, worn lighter.
        bevel = nodes.new('ShaderNodeBevel')
        bevel.samples = 6
        bevel.inputs['Radius'].default_value = 0.012
        dot = nodes.new('ShaderNodeVectorMath')
        dot.operation = 'DOT_PRODUCT'
        links.new(bevel.outputs['Normal'], dot.inputs[0])
        links.new(geometry.outputs['Normal'], dot.inputs[1])
        edge = math_node('MULTIPLY', math_node('SUBTRACT', 1.0, dot.outputs['Value']), 9.0, clamp=True)
        # An uneven tone.
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 26.0
        noise.inputs['Detail'].default_value = 4.0
        links.new(geometry.outputs['Position'], noise.inputs['Vector'])
        patches = nodes.new('ShaderNodeTexNoise')
        patches.inputs['Scale'].default_value = 6.0
        patches.inputs['Detail'].default_value = 2.0
        links.new(geometry.outputs['Position'], patches.inputs['Vector'])
        tone = math_node('ADD', math_node('ADD', math_node('MULTIPLY', noise.outputs['Fac'], 0.36), math_node('MULTIPLY', patches.outputs['Fac'], 0.26)), 0.69)
        level = math_node('MULTIPLY', shade, tone)
        colour = nodes.new('ShaderNodeRGB')
        colour.outputs[0].default_value = (*base, 1)
        result = colour.outputs[0]
        wear = {UNDER: 0.0, PLATE: 0.3, DARK: 0.4, ACCENT: 0.45}[index]
        if index == UNDER:
            # Ribbing round the limbs and the body: along the arms (they lie along x at rest), up the rest.
            split = nodes.new('ShaderNodeSeparateXYZ')
            links.new(geometry.outputs['Position'], split.inputs[0])
            arm_side = math_node('GREATER_THAN', math_node('ABSOLUTE', split.outputs['X']), 0.2)
            along = math_node('ADD', math_node('MULTIPLY', split.outputs['X'], arm_side), math_node('MULTIPLY', split.outputs['Z'], math_node('SUBTRACT', 1.0, arm_side)))
            rib = math_node('GREATER_THAN', math_node('SINE', math_node('MULTIPLY', along, 2 * math.pi / 0.017)), 0.2)
            level = math_node('MULTIPLY', level, math_node('ADD', math_node('MULTIPLY', rib, 0.55), 0.78))
        if index == ACCENT:
            # Paint chipped off the class's colour: the plate shows through in patches.
            chips = nodes.new('ShaderNodeTexNoise')
            chips.inputs['Scale'].default_value = 70.0
            chips.inputs['Detail'].default_value = 6.0
            links.new(geometry.outputs['Position'], chips.inputs['Vector'])
            mix = nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            links.new(math_node('MULTIPLY', math_node('GREATER_THAN', chips.outputs['Fac'], 0.58), 0.8), mix.inputs['Factor'])
            links.new(result, mix.inputs['A'])
            mix.inputs['B'].default_value = (*plate_rgb, 1)
            result = mix.outputs['Result']
        scale = nodes.new('ShaderNodeVectorMath')
        scale.operation = 'SCALE'
        links.new(result, scale.inputs[0])
        links.new(math_node('ADD', level, math_node('MULTIPLY', edge, wear)), scale.inputs['Scale'])
        links.new(scale.outputs['Vector'], bsdf.inputs['Base Color'])
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = False
    bpy.ops.object.bake(type='DIFFUSE')
    # Every piece of the suit drawn round: a dark line 2 pixels wide inside the edge of each patch of the image (a
    # patch ends where the surface turns sharply or a part ends, so the lines fall on the plates' edges and on the
    # seams). Then the colours are spread 8 pixels past the patches, so no dark fringe shows from afar.
    data = np.empty(1024 * 1024 * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    data = data.reshape(1024, 1024, 4)
    covered = data[:, :, 3] > 0.5

    def neighbours(mask):
        return [np.roll(mask, shift, axis) for axis in (0, 1) for shift in (1, -1)]

    inner = covered.copy()
    for _ in range(2):
        for near in neighbours(inner):
            inner &= near
    data[:, :, :3][covered & ~inner] *= 0.58
    rgb, filled = data[:, :, :3], covered.copy()
    for _ in range(8):
        total, count = np.zeros_like(rgb), np.zeros(filled.shape, dtype=np.float32)
        for axis in (0, 1):
            for shift in (1, -1):
                near = np.roll(filled, shift, axis)
                total += np.roll(rgb, shift, axis) * near[:, :, None]
                count += near
        fresh = ~filled & (count > 0)
        rgb[fresh] = total[fresh] / count[fresh][:, None]
        filled |= fresh
    data[:, :, 3] = 1.0
    image.pixels.foreach_set(data.reshape(-1))
    # Kept out of the game's folder: each file carries its own copy of the image.
    path = os.path.join(PREVIEW or bpy.app.tempdir, f'alpha01_{CLASS}_{SHAPE}_texture.png')
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    print('BAKED', path)
    # One material for all that does not glow.
    suit = bpy.data.materials.new('Alpha01Suit_MAT')
    suit.use_nodes = True
    shader = suit.node_tree.nodes['Principled BSDF']
    shader.inputs['Metallic'].default_value = 0.1
    shader.inputs['Roughness'].default_value = 0.5
    picture = suit.node_tree.nodes.new('ShaderNodeTexImage')
    picture.image = image
    suit.node_tree.links.new(picture.outputs['Color'], shader.inputs['Base Color'])
    suit.node_tree.nodes.active = picture
    own = [p.material_index for p in mesh.polygons]
    glowing = [MATS[VISOR], MATS[GLOW]]
    for m in glowing:
        m.node_tree.nodes.remove(m.node_tree.nodes.active)
    MATS = [suit] + glowing
    mesh.materials.clear()
    for m in MATS:
        mesh.materials.append(m)
    for p, index in zip(mesh.polygons, own):
        p.material_index = {VISOR: 1, GLOW: 2}.get(index, 0)


if TEXTURED:
    bake_texture()


def cut(name, keep, skin=False):
    """A copy of the suit holding only the faces of the parts `keep`. In the whole suit, the face under the helmet goes."""
    piece = body.copy()
    piece.data = body.data.copy()
    piece.name = name
    bpy.context.scene.collection.objects.link(piece)
    bm = bmesh.new()
    bm.from_mesh(piece.data)
    layer = bm.faces.layers.int['part']
    added = bm.faces.layers.int['kit']
    hidden = (WORLD.inverted() @ Vector((0, 0, CHIN + 0.03))).z if skin else None
    gone = [f for f in bm.faces if f[layer] not in keep or (skin and f[layer] == HEAD_PART and not f[added] and min(v.co.z for v in f.verts) > hidden)]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.faces.layers.int.remove(layer)
    bm.faces.layers.int.remove(added)
    bm.to_mesh(piece.data)
    bm.free()
    # Only the materials the piece uses. Clearing the slots sets every face back to the first: the faces' own are
    # read before, and given again after.
    own = [p.material_index for p in piece.data.polygons]
    used = sorted(set(own))
    piece.data.materials.clear()
    for index in used:
        piece.data.materials.append(MATS[index])
    for p, index in zip(piece.data.polygons, own):
        p.material_index = used.index(index)
    return piece


def export(piece, file):
    path = os.path.join(OUT, file)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    piece.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_skins=True, export_animations=False,
                              export_morph=False, export_materials='EXPORT', export_cameras=False, export_lights=False,
                              export_image_format='JPEG', export_jpeg_quality=88, export_yup=True, export_apply=False)
    reorder(path)
    print('EXPORTED', file, sum(len(p.vertices) - 2 for p in piece.data.polygons), 'triangles,', os.path.getsize(path) // 1024, 'KB')


whole = cut(f'Alpha01_{CLASS}_skin', set(range(5)), skin=True)
print('MATERIALS', Counter(whole.data.materials[p.material_index].name for p in whole.data.polygons).most_common(), [tuple(round(c, 2) for c in m.diffuse_color) for m in whole.data.materials])
print('SUIT', CLASS, SHAPE, sum(len(p.vertices) - 2 for p in whole.data.polygons), 'triangles,', len(whole.data.materials), 'materials')
if OUT != '-':
    os.makedirs(OUT, exist_ok=True)
    for category, keep in PIECES.items():
        piece = cut(f'Alpha01_{CLASS}_{category}', set(keep))
        export(piece, f'alpha01_{CLASS}_{SHAPE}_{category}.glb')
        bpy.data.objects.remove(piece, do_unlink=True)
    if SHAPE == 'm':
        export(whole, f'alpha01_{CLASS}_skin.glb')

if PREVIEW:
    # The suit as a flat drawing, arms down, from the front and from behind (where the game's camera is).
    body.hide_render = True
    scene = bpy.context.scene
    axis = (arm.matrix_world.to_3x3().inverted() @ Vector((0, 1, 0))).normalized()
    for name, angle in (('Avatar_LeftArm', 58), ('Avatar_RightArm', -58)):
        bone = arm.pose.bones[name]
        pivot = Matrix.Translation(bone.head)
        bone.matrix = pivot @ Matrix.Rotation(math.radians(angle), 4, axis) @ pivot.inverted() @ bone.matrix
        bpy.context.view_layer.update()
    scene.render.engine = 'BLENDER_WORKBENCH'
    shading = scene.display.shading
    shading.light = 'STUDIO'
    shading.color_type = 'TEXTURE' if TEXTURED else 'MATERIAL'
    shading.show_cavity = True
    shading.show_object_outline = True
    shading.show_shadows = False
    scene.display.render_aa = '8'
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.color = (0.2, 0.19, 0.3)
    scene.render.film_transparent = False
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 85
    scene.render.resolution_x, scene.render.resolution_y = 640, 1040
    os.makedirs(PREVIEW, exist_ok=True)
    for view, at in (('front', (1.9, -5.2, 1.5)), ('back', (-2.2, 5.0, 2.1))):
        cam.location = at
        cam.rotation_euler = (Vector((0, 0, 0.98)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEW, f'{CLASS}-{view}{"-textured" if TEXTURED else ""}.png')
        bpy.ops.render.render(write_still=True)
    print('PREVIEW', PREVIEW)
