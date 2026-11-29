"""Models the airlock's door (founder, 23 Nov 2026: "une porte en métal avec du jaune et noir warning danger"; 24 Nov:
the door keeps sliding up, and its design, made for two leaves, is fitted to one sliding door: "la porte garde le
glissement vers le haut mais on lui adapte son design... à une porte coulissante"): one steel leaf 4.4 m wide, 3 m high
and 0.22 m thick, the same on both faces: a wide yellow and black hazard band along its foot, the edge that leads when
it rises, its stripes in a chevron pointing up from the middle; a narrow band along its head; side rails, ribs across
like a shutter's, bolts, a cyan light strip, a black seal under its foot. The client (src/client/airlock.ts) slides it
up into the wall above the opening.
Its pivot is the middle of its foot; it runs along X, its faces toward +-Z. One collider box, *_collider.
Blender: Z up, a scene position (x, y, z) is Blender (-x, -z, y). Run:
  Blender --background --factory-startup --python tools/ship/build-airlock-door.py -- <out.glb> [<preview.png>]
"""
import bpy, bmesh, math, sys
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = ARGS[0]
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
W, HGT, D = 4.4, 3.0, 0.22
HW = W / 2

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def b(x, y, z):
    return Vector((-x, -z, y))


def hazard_image():
    """Diagonal hazard stripes, yellow and black, a little worn; the tile repeats every 0.5 m (UVs in half metres)."""
    import numpy as np
    size = 256
    rng = np.random.default_rng(5)
    yy, xx = np.mgrid[0:size, 0:size]
    stripe = ((xx + yy) // 64) % 2 == 0
    yellow = np.array([0.95, 0.72, 0.04])
    black = np.array([0.03, 0.03, 0.035])
    rgb = np.where(stripe[..., None], yellow, black)
    noise = rng.random((size // 8 + 1, size // 8 + 1))
    noise = np.kron(noise, np.ones((8, 8)))[:size, :size]
    rgb = rgb * (0.86 + 0.14 * noise)[..., None]
    scratches = rng.random((size, size)) > 0.996
    rgb[scratches] = [0.45, 0.45, 0.47]
    rgba = np.concatenate([rgb, np.ones((size, size, 1))], axis=-1).astype(np.float32)
    image = bpy.data.images.new('Hazard stripes', size, size)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def material(name, color, metallic, roughness, image=None, emission=None, glow=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if image is not None:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if emission:
        bsdf.inputs['Emission Color'].default_value = emission
        bsdf.inputs['Emission Strength'].default_value = glow
    return mat


STEEL = material('Door steel', (0.46, 0.48, 0.52, 1), 0.65, 0.38)
FRAME = material('Door frame', (0.2, 0.21, 0.24, 1), 0.6, 0.35)
SEAL = material('Door seal', (0.02, 0.02, 0.02, 1), 0.0, 0.8)
HAZARD = material('Hazard paint', (1, 1, 1, 1), 0.15, 0.55, image=hazard_image())
GLOW = material('Door light', (0.2, 0.75, 0.9, 1), 0.0, 0.3, emission=(0.3, 0.9, 1.0, 1), glow=4.0)


class Mesh:
    def __init__(self, name, mat):
        self.name = name
        self.mat = mat
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def box(self, x0, x1, y0, y1, z0, z1, uv_scale=1.0, mirror=False):
        """An axis-aligned box in door coordinates (x along the leaf, y up, z across); UVs in metres x uv_scale. With
        `mirror` the faces' u runs the other way, so stripes on the left half mirror the right half's: a chevron."""
        c = {}
        for i, x in enumerate((x0, x1)):
            for j, y in enumerate((y0, y1)):
                for k, z in enumerate((z0, z1)):
                    c[(i, j, k)] = self.bm.verts.new(b(x, y, z))
        quads = {
            (-1, 0, 0): [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)],
            (1, 0, 0): [(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)],
            (0, -1, 0): [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)],
            (0, 1, 0): [(0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)],
            (0, 0, -1): [(0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)],
            (0, 0, 1): [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)],
        }
        for normal, corners in quads.items():
            face = self.bm.faces.new([c[k] for k in corners])
            face.normal_update()
            if face.normal.dot(Vector((-normal[0], -normal[2], normal[1]))) < 0:
                face.normal_flip()
            for loop in face.loops:
                bx, by, bz = loop.vert.co
                x, y, z = -bx, bz, -by
                if mirror:
                    x = -x
                # The front and back faces take the door's x and height: seen from either side, the stripes of the
                # two halves meet in a chevron at the middle.
                u, v = (x, y) if normal[2] != 0 else (z, y) if normal[0] != 0 else (x, z)
                loop[self.uv].uv = (u * uv_scale, v * uv_scale)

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


steel, frame, seal, hazard, glow = Mesh('Leaf', STEEL), Mesh('Frame strips', FRAME), Mesh('Seal', SEAL), Mesh('Hazard bands', HAZARD), Mesh('Lights', GLOW)
SEAL_H = 0.05
steel.box(-HW, HW, SEAL_H, HGT, -D / 2, D / 2)
seal.box(-HW + 0.01, HW - 0.01, 0, SEAL_H, -D / 2 + 0.01, D / 2 - 0.01)
OUT_F = 0.025  # how far the bands and strips stand out of each face
RAIL = 0.16
for side in (-1, 1):
    zf0, zf1 = (D / 2, D / 2 + OUT_F) if side > 0 else (-D / 2 - OUT_F, -D / 2)
    zs0, zs1 = (D / 2, D / 2 + OUT_F * 1.6) if side > 0 else (-D / 2 - OUT_F * 1.6, -D / 2)
    zg0, zg1 = (D / 2 + OUT_F * 1.6, D / 2 + OUT_F * 2.0) if side > 0 else (-D / 2 - OUT_F * 2.0, -D / 2 - OUT_F * 1.6)
    # The leading edge: a wide hazard band along the foot, its two halves mirrored into a chevron (UVs at 2 per metre:
    # a stripe 12.5 cm wide); a narrow band along the head.
    for x0, x1, mirror in ((-HW + RAIL, 0, True), (0, HW - RAIL, False)):
        hazard.box(x0, x1, SEAL_H + 0.06, 0.8, zf0, zf1, 2.0, mirror)
        hazard.box(x0, x1, 2.62, 2.86, zf0, zf1, 2.0, mirror)
    # Side rails the full height, a strip over and under the hazard band, ribs across like a shutter's.
    frame.box(-HW, -HW + RAIL, SEAL_H, HGT, zs0, zs1)
    frame.box(HW - RAIL, HW, SEAL_H, HGT, zs0, zs1)
    for y0, y1 in ((0.8, 0.9), (2.52, 2.62), (2.86, 2.96)):
        frame.box(-HW + RAIL, HW - RAIL, y0, y1, zs0, zs1)
    for y in (1.3, 1.72, 2.14):
        frame.box(-HW + RAIL, HW - RAIL, y - 0.05, y + 0.05, zs0, zs1)
    # A strip of light along the middle rib.
    glow.box(-HW + 0.6, HW - 0.6, 1.72 - 0.025, 1.72 + 0.025, zg0, zg1)
    # Bolts along the rails.
    for x in (-HW + RAIL / 2, HW - RAIL / 2):
        for y in (0.45, 1.05, 1.65, 2.25, 2.75):
            frame.box(x - 0.03, x + 0.03, y - 0.03, y + 0.03, zs1 if side > 0 else zs0 - 0.02, zs1 + 0.02 if side > 0 else zs0)
collider = Mesh('Door_collider', None)
collider.box(-HW, HW, 0, HGT, -D / 2, D / 2)

for m in (steel, frame, seal, hazard, glow, collider):
    m.object()
tris = sum(len(o.data.polygons) * 2 for o in scene.objects if o.type == 'MESH' and not o.name.endswith('_collider'))
print(f'DOOR {W} x {HGT} x {D} m, about {tris} triangles')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_image_format='AUTO',
                          export_materials='EXPORT', export_cameras=False, export_lights=False, export_yup=True)
print('EXPORTED', OUT)

if PREVIEW:
    for o in list(scene.objects):
        if o.name.endswith('_collider'):
            o.hide_render = True
    for loc, energy in (((-2, -5, 3), 900), ((3, -4, 1.5), 400)):
        bpy.ops.object.light_add(type='POINT', location=loc)
        bpy.context.object.data.energy = energy
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.05, 0.06, 0.08, 1)
    for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 900, 640
    scene.view_settings.view_transform = 'AgX'
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = b(1.2, 1.6, 6.5)
    cam.rotation_euler = (b(0, 1.5, 0) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 35
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print('RENDERED', PREVIEW)
