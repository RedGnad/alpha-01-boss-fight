"""Renders the helmet's fold (helmet_fold.py) to look at it outside the game: on the official body wearing the suit
without its helmet (the pieces the end cinematic uses), on a bare head, from the front and from behind. The picture
the founder validated on 26 Nov is docs/concept/suits/helmet-fold-proof.jpg. Run from the scene root:
  Blender --background --disable-autoexec <AvatarShape_B.blend> --python tools/wearables/build-helmet-fold.py -- <class> <dir for the frames>
then tile the frames (the caller's job: Blender's Python has no imaging library).
"""
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import helmet_fold as fold  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:]
CLASS, OUT = ARGS[0], ARGS[1]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.makedirs(OUT, exist_ok=True)


def mat(name, color, emission=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    if emission:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1)
        bsdf.inputs['Emission Strength'].default_value = 1.0
    m.diffuse_color = (*(emission or color), 1)
    m.use_backface_culling = False
    return m


accent = fold.ACCENTS[CLASS]
MATS = [mat('Plate', fold.COLOURS[fold.PLATE]), mat('Dark', fold.COLOURS[fold.DARK]), mat('Accent', accent), mat('Visor', fold.COLOURS[fold.VISOR], (0.0, 0.45, 0.9)), mat('Glow', accent, accent)]

arm = bpy.data.objects['Armature']
head = next(o for o in bpy.data.objects if o.type == 'MESH' and o.name.endswith('_BaseMesh') and 'Head' in o.name)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not head:
        bpy.data.objects.remove(o, do_unlink=True)
AT, RADII, CHIN = fold.measure(head, (arm.matrix_world @ arm.data.bones['Avatar_Head'].head_local).z)
head.data.materials.clear()
head.data.materials.append(mat('Skin', (0.72, 0.52, 0.42)))

helmet = fold.Helmet(CLASS, RADII, CHIN - AT.z)
objects = {}
for name, bm in helmet.pieces.items():
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in MATS:
        mesh.materials.append(m)
    objects[name] = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(objects[name])

# The body under it: the suit's pieces without the helmet, as the game ships them.
for piece in ('upper_body', 'lower_body', 'feet'):
    bpy.ops.import_scene.gltf(filepath=f'{ROOT}/assets/wearables/alpha01/alpha01_{CLASS}_m_{piece}.glb')
for o in bpy.data.objects:
    if o.type != 'MESH':
        o.hide_render = True

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'STUDIO'
scene.display.shading.color_type = 'TEXTURE'
scene.display.shading.show_cavity = True
scene.display.shading.show_shadows = False
scene.render.resolution_x, scene.render.resolution_y = 520, 560
scene.render.film_transparent = False
scene.world = bpy.data.worlds.new('Back')
scene.world.color = (0.035, 0.04, 0.06)
scene.view_settings.view_transform = 'Standard'
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
cam.data.lens = 70
scene.collection.objects.link(cam)
scene.camera = cam
VIEWS = {'front': Vector((-0.55, -1.25, 0.12)), 'back': Vector((0.75, 1.15, 0.22))}
TIMES = [0.0, 0.12, 0.26, 0.4, 0.54, 0.68, 0.86, fold.DURATION]
target = AT + Vector((0, 0, -0.06))
for view, offset in VIEWS.items():
    cam.location = target + offset
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for n, t in enumerate(TIMES):
        for name, place in helmet.pose(t).items():
            objects[name].matrix_world = Matrix.Translation(AT) @ place
            objects[name].hide_render = t >= fold.DURATION
        bpy.context.view_layer.update()
        scene.render.filepath = os.path.join(os.path.abspath(OUT), f'{CLASS}-{view}-{n}.png')
        bpy.ops.render.render(write_still=True)
print('fold', CLASS, 'duration', round(fold.DURATION, 2), 's, helmet at', tuple(round(c, 3) for c in AT), 'radii', tuple(round(r, 3) for r in RADII), 'chin', round(CHIN, 3))
