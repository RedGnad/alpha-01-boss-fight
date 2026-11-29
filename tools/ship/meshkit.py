"""The small modelling kit of the base's own props (tools/ship/build-dropship.py, build-outer-airlock.py): a material
from the base's textures, and solids added to a Part, one mesh of one material, whose faces are smoothed where they
turn gently and whose texture is laid in metres by each face's own direction.
Blender 4.2 or later; import it after the scene has been emptied (bpy.ops.wm.read_factory_settings).
"""
import bpy, bmesh, math, os
from mathutils import Matrix, Vector


def material(name, color=(0.5, 0.5, 0.5, 1), metallic=0.2, roughness=0.45, image=None, normal=None, emission=None, glow=1.0,
             image_alpha=False, two_sided=False, emission_image=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    if image is not None:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(image, check_existing=True)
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
    mat.use_backface_culling = not two_sided
    return mat


class Part:
    """One mesh of one material. `tile`: metres per repeat of its texture, laid by the faces' own direction."""

    def __init__(self, name, mat, tile=0.0):
        self.name, self.mat, self.tile = name, mat, tile
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        # Set to place what is added next somewhere else (a second copy of a thing, turned round).
        self.matrix = None

    def take(self, bm, closed=True, matrix=None):
        if matrix is not None:
            bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts[:])
        if self.matrix is not None:
            bmesh.ops.transform(bm, matrix=self.matrix, verts=bm.verts[:])
            if not closed and self.matrix.determinant() < 0:
                bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        if closed:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        mesh = bpy.data.meshes.new('piece')
        bm.to_mesh(mesh)
        bm.free()
        self.bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)

    def object(self):
        bm = self.bm
        bm.normal_update()
        if self.tile:
            for face in bm.faces:
                n = face.normal
                axis = max(range(3), key=lambda i: abs(n[i]))
                for loop in face.loops:
                    x, y, z = loop.vert.co
                    u, v = (y, z) if axis == 0 else (x, z) if axis == 1 else (x, y)
                    loop[self.uv].uv = (u / self.tile, v / self.tile)
        # Round where the faces turn gently, sharp elsewhere.
        for face in bm.faces:
            face.smooth = True
        for edge in bm.edges:
            edge.smooth = len(edge.link_faces) == 2 and edge.calc_face_angle(3.14) < math.radians(38)
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        if self.mat is not None:
            mesh.materials.append(self.mat)
        return obj


def box(part, lo, hi, bevel=0.0, matrix=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    lo, hi = Vector(lo), Vector(hi)
    size = Vector((abs(hi.x - lo.x), abs(hi.y - lo.y), abs(hi.z - lo.z)))
    bmesh.ops.transform(bm, matrix=Matrix.Translation((lo + hi) / 2) @ Matrix.Diagonal((size.x, size.y, size.z, 1)), verts=bm.verts[:])
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES', profile=0.5)
    part.take(bm, matrix=matrix)


def loft(part, sections, caps=True, matrix=None, split=None):
    """Rings of as many points each, skinned one to the next. `split`: [(part, keeps(face))], to give its faces to
    several parts (the belly's plating under the hull's)."""
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in s] for s in sections]
    n = len(sections[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if caps:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    if matrix is not None:
        bmesh.ops.transform(bm, matrix=matrix, verts=bm.verts[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if split is None:
        part.take(bm, closed=False)
        return
    for target, keeps in split:
        copy = bm.copy()
        copy.normal_update()
        bmesh.ops.delete(copy, geom=[f for f in copy.faces if not keeps(f)], context='FACES')
        target.take(copy, closed=False)
    bm.free()


def cyl(part, p0, p1, r0, r1=None, n=14, caps=True):
    """A round bar or a cone from p0 to p1."""
    r1 = r0 if r1 is None else r1
    p0, p1 = Vector(p0), Vector(p1)
    axis = (p1 - p0).normalized()
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    u = axis.cross(ref).normalized()
    v = axis.cross(u)
    ring = lambda p, r: [p + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    loft(part, [ring(p0, r0), ring(p1, r1)], caps=caps)


def revolve(part, profile, cx, cy, n=20):
    """A closed profile of (radius, z) points turned about the upright axis at (cx, cy): a solid ring."""
    bm = bmesh.new()
    rings = [[bm.verts.new((cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n), z)) for r, z in profile] for k in range(n)]
    m = len(profile)
    for k in range(n):
        a, b = rings[k], rings[(k + 1) % n]
        for i in range(m):
            bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
    part.take(bm)


def disc(part, centre, radius, normal, n=16):
    """A flat round face that looks along `normal`."""
    centre, normal = Vector(centre), Vector(normal).normalized()
    ref = Vector((0, 0, 1)) if abs(normal.z) < 0.9 else Vector((1, 0, 0))
    u = normal.cross(ref).normalized()
    v = normal.cross(u)
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(centre + (u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n)) * radius) for k in range(n)])
    part.take(bm, closed=False)


def quad(part, points, uvs=None, outward=None):
    """One face, seen from the side its points turn counter-clockwise, or from `outward` when given."""
    points = [Vector(p) for p in points]
    if outward is not None:
        normal = (points[1] - points[0]).cross(points[3] - points[0])
        if normal.dot(Vector(outward)) < 0:
            points = [points[1], points[0], points[3], points[2]]
            if uvs:
                uvs = [uvs[1], uvs[0], uvs[3], uvs[2]]
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new('UVMap')
    face = bm.faces.new([bm.verts.new(p) for p in points])
    if uvs:
        for loop, uv in zip(face.loops, uvs):
            loop[layer].uv = uv
    part.take(bm, closed=False)


def export(objects, path):
    """Those objects as one GLB; prints its triangles and its size."""
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_image_format='AUTO',
                              export_materials='EXPORT', export_cameras=False, export_lights=False, export_yup=True)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objects)
    print(f'EXPORTED {path}: {tris} triangles, {os.path.getsize(path) // 1024} KB')
