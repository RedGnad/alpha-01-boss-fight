"""Models the airlock's warning sign (founder, 23 Nov 2026: "le texte danger zone c'est juste un texte flottant, je
préfère un vrai panneau"): a dark steel plate 3.2 x 1.0 m, framed by a yellow and black hazard band, four bolts, its
face toward -Z (the side a Decentraland TextShape reads from). The client (src/client/airlock.ts) hangs it on the wall
over the airlock and writes the sign's words on its face with a TextShape. Its pivot is the plate's centre. Run:
  Blender --background --factory-startup --python tools/ship/build-airlock-sign.py -- <out.glb>
"""
import bpy, bmesh, sys
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1:][0]
W, H, D = 3.2, 1.0, 0.08
BAND = 0.13

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def b(x, y, z):
    return Vector((-x, -z, y))


def hazard_image():
    """Diagonal hazard stripes, yellow and black, a little worn; the tile repeats every 0.5 m (UVs in half metres)."""
    import numpy as np
    size = 256
    rng = np.random.default_rng(9)
    yy, xx = np.mgrid[0:size, 0:size]
    stripe = ((xx + yy) // 64) % 2 == 0
    rgb = np.where(stripe[..., None], np.array([0.95, 0.72, 0.04]), np.array([0.03, 0.03, 0.035]))
    noise = np.kron(rng.random((size // 8 + 1, size // 8 + 1)), np.ones((8, 8)))[:size, :size]
    rgb = rgb * (0.86 + 0.14 * noise)[..., None]
    rgba = np.concatenate([rgb, np.ones((size, size, 1))], axis=-1).astype(np.float32)
    image = bpy.data.images.new('Hazard stripes', size, size)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def material(name, color, metallic, roughness, image=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if image is not None:
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


class Mesh:
    def __init__(self, name, mat):
        self.name, self.mat = name, mat
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def box(self, x0, x1, y0, y1, z0, z1, uv_scale=1.0):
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
                u, v = (x, y) if normal[2] != 0 else (z, y) if normal[0] != 0 else (x, z)
                loop[self.uv].uv = (u * uv_scale, v * uv_scale)

    def object(self):
        mesh = bpy.data.meshes.new(self.name)
        self.bm.normal_update()
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        mesh.materials.append(self.mat)
        return obj


plate = Mesh('Plate', material('Sign plate', (0.07, 0.075, 0.085, 1), 0.4, 0.5))
band = Mesh('Hazard frame', material('Hazard paint', (1, 1, 1, 1), 0.15, 0.55, hazard_image()))
bolts = Mesh('Bolts', material('Bolts', (0.55, 0.57, 0.6, 1), 0.8, 0.3))
plate.box(-W / 2, W / 2, -H / 2, H / 2, -D / 2, D / 2)
F = -D / 2 - 0.012  # the frame stands a little proud of the plate's face (-Z)
for x0, x1, y0, y1 in ((-W / 2, W / 2, H / 2 - BAND, H / 2), (-W / 2, W / 2, -H / 2, -H / 2 + BAND),
                       (-W / 2, -W / 2 + BAND, -H / 2 + BAND, H / 2 - BAND), (W / 2 - BAND, W / 2, -H / 2 + BAND, H / 2 - BAND)):
    band.box(x0, x1, y0, y1, F, -D / 2 + 0.001, 4.0)
for x in (-W / 2 + BAND + 0.08, W / 2 - BAND - 0.08):
    for y in (-H / 2 + BAND + 0.08, H / 2 - BAND - 0.08):
        bolts.box(x - 0.025, x + 0.025, y - 0.025, y + 0.025, F - 0.015, -D / 2)
for m in (plate, band, bolts):
    m.object()
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_image_format='AUTO',
                          export_materials='EXPORT', export_cameras=False, export_lights=False, export_yup=True)
print('EXPORTED', OUT)
