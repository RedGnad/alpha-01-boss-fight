"""Models the consoles' aids (founder, 23 Nov 2026: "chaque [aide] devra avoir des effets visuels forts et
compréhensibles, une jolie tourelle, un champ de force animé et électrique"; 24 Nov: the field on the floor only,
"je parlais plutôt d'un truc au sol"), and writes their textures:
- assets/models/aids/turret_base.glb: an armoured octagonal plinth with a yellow and black hazard band (the airlock
  door's paint), a column with a cyan light ring and a bearing on top. Pivot at the floor's centre; one collider,
  *_collider, a 0.8 m cylinder 1.15 m high.
- assets/models/aids/turret_head.glb: the part that turns toward the target: a bevelled armoured body with hazard side
  plates, a cyan sensor eye, an ammunition box behind, two barrels with shrouds, cyan rings and muzzle brakes. Pivot at
  its turning centre, barrels along +Z (Quaternion.fromLookAt in the client), muzzles at (+-0.2, -0.05, 1.18).
- assets/images/field-floor.png: the field's lattice on the floor, a disc fading to its centre with a bright rim.
Blender: Z up, a scene position (x, y, z) is Blender (-x, -z, y). Run from the scene root:
  Blender --background --factory-startup --python tools/aids/build-aid-models.py -- <scene root> [<preview prefix>]
"""
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
ROOT = ARGS[0]
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
MODELS = os.path.join(ROOT, 'assets/models/aids')
IMAGES = os.path.join(ROOT, 'assets/images')
os.makedirs(MODELS, exist_ok=True)

CYAN = (0.3, 0.9, 1.0, 1)


def b(x, y, z):
    return Vector((-x, -z, y))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def save_png(name, rgba):
    """rgba: float array (height, width, 4), row 0 at the top."""
    h, w = rgba.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=True)
    image.pixels.foreach_set(np.flipud(rgba).astype(np.float32).ravel())
    image.filepath_raw = os.path.join(IMAGES, name)
    image.file_format = 'PNG'
    image.save()
    print('WROTE', image.filepath_raw)


def hazard_image():
    """Diagonal yellow and black stripes, worn; the airlock door's paint."""
    size = 256
    rng = np.random.default_rng(11)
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


def hex_lattice(w, h, line=0.06, glow=0.16):
    """A tileable pointy hexagon lattice (one hexagon across, two rows: w / h = 1 / sqrt(3)): line strength 0..1."""
    yy, xx = np.mgrid[0:h, 0:w]
    px = (xx + 0.5) / w
    py = (yy + 0.5) / h * math.sqrt(3)
    r = np.array([1.0, math.sqrt(3)])

    def local(ox, oy):
        ax = np.mod(px - ox, r[0]) - r[0] / 2
        ay = np.mod(py - oy, r[1]) - r[1] / 2
        return ax, ay

    ax, ay = local(0, 0)
    bx, by = local(0.5, r[1] / 2)
    use_a = ax * ax + ay * ay < bx * bx + by * by
    gx = np.where(use_a, ax, bx)
    gy = np.where(use_a, ay, by)
    n = np.array([1.0, math.sqrt(3)]) / 2
    d = np.maximum(np.abs(gx) * n[0] + np.abs(gy) * n[1], np.abs(gx))
    edge = 0.5 - d
    core = np.clip(1 - edge / line, 0, 1) ** 2
    halo = np.clip(1 - edge / glow, 0, 1) ** 3 * 0.45
    cell = np.where(use_a, 0, 1) + 2 * np.floor((px - np.where(use_a, 0, 0.5)) / r[0]).astype(int)
    return np.maximum(core, halo), cell


def floor_texture():
    """The field's floor disc: the lattice (white, the material tints it), stronger toward the rim, a bright rim."""
    size = 512
    tile_w, tile_h = 37, 64  # 1 / sqrt(3): the lattice repeated across the disc
    yy, xx = np.mgrid[0:size, 0:size]
    lines, _ = hex_lattice(tile_w, tile_h, 0.09, 0.2)
    tiled = lines[yy % tile_h, xx % tile_w]
    dx = (xx + 0.5) / size * 2 - 1
    dy = (yy + 0.5) / size * 2 - 1
    d = np.sqrt(dx * dx + dy * dy)
    inside = np.clip((1 - d) * 60, 0, 1)
    rim = np.exp(-((d - 0.965) / 0.018) ** 2) + 0.5 * np.exp(-((d - 0.9) / 0.006) ** 2)
    alpha = np.clip((tiled * (0.15 + 0.6 * d ** 2) + rim) * inside, 0, 1)
    rgba = np.concatenate([np.ones((size, size, 3)), alpha[..., None]], axis=-1)
    save_png('field-floor.png', rgba)


def material(name, color, metallic, roughness, image=None, emission=None, glow=1.0, blended=False, two_sided=False):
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
        if blended:
            links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
        if emission:
            links.new(tex.outputs['Color'], bsdf.inputs['Emission Color'])
            bsdf.inputs['Emission Strength'].default_value = glow
    elif emission:
        bsdf.inputs['Emission Color'].default_value = emission
        bsdf.inputs['Emission Strength'].default_value = glow
    if blended:
        mat.surface_render_method = 'BLENDED'
    mat.use_backface_culling = not two_sided
    return mat


class Mesh:
    def __init__(self, name, mat):
        self.name, self.mat = name, mat
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def face(self, points, uvs):
        verts = [self.bm.verts.new(b(*p)) for p in points]
        f = self.bm.faces.new(verts)
        for loop, uv in zip(f.loops, uvs):
            loop[self.uv].uv = uv
        return f

    def box(self, x0, x1, y0, y1, z0, z1, uv_scale=1.0):
        c = {}
        for i, x in enumerate((x0, x1)):
            for j, y in enumerate((y0, y1)):
                for k, z in enumerate((z0, z1)):
                    c[(i, j, k)] = (x, y, z)
        quads = [
            [(0, 0, 0), (0, 0, 1), (0, 1, 1), (0, 1, 0)],
            [(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)],
            [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)],
            [(0, 1, 0), (0, 1, 1), (1, 1, 1), (1, 1, 0)],
            [(0, 0, 0), (0, 1, 0), (1, 1, 0), (1, 0, 0)],
            [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)],
        ]
        for corners in quads:
            pts = [c[k] for k in corners]
            uvs = []
            span = [max(p[a] for p in pts) - min(p[a] for p in pts) for a in range(3)]
            flat = span.index(min(span))
            axes = [a for a in range(3) if a != flat]
            for p in pts:
                uvs.append((p[axes[0]] * uv_scale, p[axes[1]] * uv_scale))
            self.face(pts, uvs)

    def prism(self, centre, r0, r1, y0, y1, sides, uv_scale=1.0, caps=True, phase=0.0):
        """A ring of `sides` quads from radius r0 at y0 to r1 at y1 around the vertical axis through centre (x, z)."""
        cx, cz = centre
        ring0 = [(cx + r0 * math.cos(phase + 2 * math.pi * i / sides), y0, cz + r0 * math.sin(phase + 2 * math.pi * i / sides)) for i in range(sides)]
        ring1 = [(cx + r1 * math.cos(phase + 2 * math.pi * i / sides), y1, cz + r1 * math.sin(phase + 2 * math.pi * i / sides)) for i in range(sides)]
        side_len = 2 * max(r0, r1) * math.sin(math.pi / sides)
        for i in range(sides):
            j = (i + 1) % sides
            u0, u1 = i * side_len * uv_scale, (i + 1) * side_len * uv_scale
            self.face([ring0[i], ring0[j], ring1[j], ring1[i]], [(u0, y0 * uv_scale), (u1, y0 * uv_scale), (u1, y1 * uv_scale), (u0, y1 * uv_scale)])
        if caps:
            self.face(list(reversed(ring0)), [(p[0], p[2]) for p in reversed(ring0)])
            self.face(ring1, [(p[0], p[2]) for p in ring1])

    def tube(self, x, y, z0, z1, r, sides=16, uv_scale=1.0):
        """A cylinder along +Z at (x, y), from z0 to z1, capped."""
        ring0 = [(x + r * math.cos(2 * math.pi * i / sides), y + r * math.sin(2 * math.pi * i / sides), z0) for i in range(sides)]
        ring1 = [(p[0], p[1], z1) for p in ring0]
        for i in range(sides):
            j = (i + 1) % sides
            self.face([ring0[i], ring0[j], ring1[j], ring1[i]], [(i / sides, z0 * uv_scale), ((i + 1) / sides, z0 * uv_scale), ((i + 1) / sides, z1 * uv_scale), (i / sides, z1 * uv_scale)])
        self.face(list(reversed(ring0)), [(0, 0)] * sides)
        self.face(ring1, [(0, 0)] * sides)

    def object(self, bevel=0.0):
        mesh = bpy.data.meshes.new(self.name)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(mesh)
        self.bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if self.mat:
            mesh.materials.append(self.mat)
        if bevel > 0:
            mod = obj.modifiers.new('Bevel', 'BEVEL')
            mod.width = bevel
            mod.segments = 2
            mod.limit_method = 'ANGLE'
        for poly in mesh.polygons:
            poly.use_smooth = False
        return obj


def export(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_image_format='AUTO',
                              export_materials='EXPORT', export_cameras=False, export_lights=False, export_yup=True)
    tris = sum(len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) for o in bpy.context.scene.objects if o.type == 'MESH')
    print('EXPORTED', path, 'faces', tris)


def build_base():
    reset()
    steel = material('Turret steel', (0.34, 0.36, 0.4, 1), 0.7, 0.35)
    dark = material('Turret trim', (0.09, 0.1, 0.12, 1), 0.6, 0.4)
    hazard = material('Hazard paint', (1, 1, 1, 1), 0.15, 0.55, image=hazard_image())
    light = material('Turret light', CYAN, 0.0, 0.3, emission=CYAN, glow=5.0)
    plinth, band, trim, glow = Mesh('Plinth', steel), Mesh('Hazard band', hazard), Mesh('Trim', dark), Mesh('Light ring', light)
    ph = math.pi / 8
    plinth.prism((0, 0), 0.8, 0.8, 0.0, 0.36, 8, phase=ph)
    band.prism((0, 0), 0.815, 0.815, 0.1, 0.28, 8, uv_scale=2.0, caps=False, phase=ph)
    plinth.prism((0, 0), 0.8, 0.52, 0.36, 0.52, 8, phase=ph)
    plinth.prism((0, 0), 0.3, 0.3, 0.52, 1.06, 16)
    glow.prism((0, 0), 0.315, 0.315, 0.74, 0.8, 16, caps=False)
    trim.prism((0, 0), 0.46, 0.46, 1.04, 1.16, 24)
    for k in range(8):
        a = ph + k * math.pi / 4 + math.pi / 8
        x, z = 0.66 * math.cos(a), 0.66 * math.sin(a)
        trim.box(x - 0.04, x + 0.04, 0.36, 0.42, z - 0.04, z + 0.04)
    for k in range(4):
        a = k * math.pi / 2
        x, z = 0.42 * math.cos(a), 0.42 * math.sin(a)
        trim.box(x - 0.05, x + 0.05, 0.5, 0.95, z - 0.05, z + 0.05)
    for m in (plinth, band, glow):
        m.object()
    trim.object()
    collider = Mesh('Turret_collider', None)
    collider.prism((0, 0), 0.8, 0.8, 0.0, 1.16, 12)
    collider.object()
    export(os.path.join(MODELS, 'turret_base.glb'))


def build_head():
    reset()
    steel = material('Turret steel', (0.34, 0.36, 0.4, 1), 0.7, 0.35)
    dark = material('Turret trim', (0.09, 0.1, 0.12, 1), 0.6, 0.4)
    hazard = material('Hazard paint', (1, 1, 1, 1), 0.15, 0.55, image=hazard_image())
    light = material('Turret light', CYAN, 0.0, 0.3, emission=CYAN, glow=6.0)
    body, plates, trim, glow = Mesh('Head body', steel), Mesh('Hazard plates', hazard), Mesh('Head trim', dark), Mesh('Head lights', light)
    body.box(-0.4, 0.4, -0.27, 0.27, -0.45, 0.36)
    for side in (-1, 1):
        x0, x1 = (0.4, 0.47) if side > 0 else (-0.47, -0.4)
        plates.box(x0, x1, -0.21, 0.21, -0.36, 0.24, 2.0)
        glow.box(x0 - 0.002 if side < 0 else x1 - 0.005, x1 + 0.002 if side > 0 else x0 + 0.005, 0.225, 0.245, -0.36, 0.24)
    trim.box(-0.26, 0.26, -0.36, -0.12, -0.62, -0.3)
    trim.box(-0.3, 0.3, 0.27, 0.31, -0.3, 0.2)
    trim.box(-0.09, 0.09, 0.31, 0.39, -0.12, 0.06)
    glow.box(-0.05, 0.05, 0.39, 0.42, -0.08, 0.02)
    glow.box(-0.13, 0.13, 0.06, 0.14, 0.36, 0.385)
    for x in (-0.2, 0.2):
        trim.tube(x, -0.05, 0.3, 0.62, 0.115, 16)
        body.tube(x, -0.05, 0.62, 1.06, 0.072, 12)
        glow.tube(x, -0.05, 0.78, 0.82, 0.082, 12)
        trim.tube(x, -0.05, 1.04, 1.18, 0.1, 8)
    for m in (body, plates, glow):
        m.object(bevel=0.0)
    trim.object()
    export(os.path.join(MODELS, 'turret_head.glb'))


def preview():
    reset()
    scene = bpy.context.scene
    for name, at in (('turret_base.glb', (0, 0, 0)), ('turret_head.glb', (0, 1.45, 0))):
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, name))
        for obj in bpy.context.selected_objects:
            if obj.parent is None:
                obj.location = b(*at)
                if name == 'turret_head.glb':
                    obj.rotation_euler = (0, 0, math.radians(-30))
    for obj in list(scene.objects):
        if obj.name.endswith('_collider'):
            obj.hide_render = True
    bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, 0))
    floor = bpy.context.object
    floor.data.materials.append(material('Floor', (0.12, 0.13, 0.15, 1), 0.5, 0.5))
    for loc, energy in (((3, -3, 4), 600), ((-3, 2, 3), 250)):
        bpy.ops.object.light_add(type='POINT', location=loc)
        bpy.context.object.data.energy = energy
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.02, 0.025, 0.035, 1)
    for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 900, 900
    scene.view_settings.view_transform = 'AgX'
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    for label, pos in (('front', b(1.6, 2.1, 3.4)), ('side', b(-3.2, 1.6, -0.4))):
        cam.location = pos
        cam.rotation_euler = (b(0, 1.0, 0.2) - pos).to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = 35
        scene.render.filepath = f'{PREVIEW}_turret_{label}.png'
        bpy.ops.render.render(write_still=True)


reset()
floor_texture()
build_base()
build_head()
if PREVIEW:
    preview()
print('DONE')
