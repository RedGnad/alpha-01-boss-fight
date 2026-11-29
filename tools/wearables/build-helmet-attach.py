"""The suit's helmet assembling on a hero's head, or folding away from it, as a model the scene hangs on the head itself
(founder, 26 Nov, of a first version where the helmet was the prop of an emote: "ça marche mal, on voit carrément 2
casques là, et puis ça suit mal la tête. Y'a pas une solution propre pour l'animation du casque ?"). An emote's prop
hangs on the avatar's root, so it only sat on the head in the emote's own pose; AvatarAttach with the head's anchor
gives an entity the head bone's own place and turn every frame (unity-explorer, AvatarAttachUtils.cs: the anchor is
the `Avatar_Head` bone of AvatarBase.prefab; its position and rotation are copied, not its scale), whatever the
avatar does, a player's or a copy the scene made (an AvatarShape's id: the computer allies hold their weapons so).

Writes helmet_<class>.glb: the suit's own helmet, taken from the suit's file (alpha01_<class>_skin.glb: the faces
held wholly by the head bone, with their texture), so the model and the helmet it stands for are the same shape and
the same picture (founder, 26 Nov, of a first model drawn again in flat colours: "les textures du casque avec
l'animation ne sont pas les mêmes que le vrai casque... si on peut avoir les mêmes textures et formes ce serait encore
plus propre"). It is cut into the plates of helmet_fold.py by flat cuts (through the line of the ears for the bands,
across it for the ear caps and between the two halves of the jaw), each plate a node about the helmet's centre, its
cut edge turned inward as a lip of the class's light and a dark thickness. Three clips: `Assemble` (the fold played
backwards, ending closed: the class choice), `Open` (the fold, ending gone: the end cinematic) and `Closed` (the
helmet closed, to hold before `Open`). At rest, with no clip playing, the plates are gone. Prints what the scene
needs to set the model on the anchor (config.ts, HELMET_FOLD.centre): where the helmet's centre is from the head
bone, in the scene's axes (a Blender point (x, y, z) is the scene's (-x, z, -y): the scene's models are read that
way, see build-polar-shell.py).
The head bone has no turn of its own at rest in the Explorer's skeleton: in AvatarBase.prefab (read 26 Nov) the turns
of its parents cancel (Armature a quarter turn about x, Avatar_Hips and Avatar_Spine half turns, the others none),
and the heights add up to the official rig's head bone (1.7347 m). This rig's bones are turned another way (Blender's
bones point along their own y), so the bone's turn is not taken from here: only its place is.
Run from the scene root, after build-suit.py:
  Blender --background --disable-autoexec <AvatarShape_B.blend> --python tools/wearables/build-helmet-attach.py -- <out dir>
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import helmet_fold as fold  # noqa: E402

OUT = sys.argv[sys.argv.index('--') + 1]
FPS = 30
# The helmet a little bigger than the suit's own: once the whole suit is on, its helmet lies under this one for a
# moment, and two skins at the same place flicker. 1.2% since 27 Nov (it was 2%): 2.4 mm at the shell, so the
# helmet's outline barely shrinks when the model goes.
OVER = 1.012
# Drawn like the avatar it sits on (founder, 27 Nov: "diminuer au maximum voire totalement le clipping de texture, en
# ayant un rendu cohérent pour les casques"). Seen in the Explorer that day, the model beside the suit's own helmet
# a moment later (docs/concept/suits/helmet-handover-before.jpg): the model shone, streaks of reflection across the
# visor and a sheen on the shell, where the avatar's helmet is matt with one soft point of light and a thin dark
# outline. Why: only wearables go through the avatars' shader (unity-explorer, Avatar_CelShading: light in two
# hard steps, and an outline pass, render-features/AvatarOutline); a scene's model is lit as any other, and at the
# suit's own roughness (0.5, the visor 0.2) it mirrors the room. So the model's surfaces are made matt (`MATT`, the
# visor a little less, for its point of light) and the closed helmet carries an outline: all its faces again in one
# piece, `OUTLINE` times bigger, turned inside out and black, of which only the rim behind the helmet shows. It is
# there only while the helmet is closed (an outline on each plate, tried first, drew the plates' joints across
# the shell and the visor, which the suit's helmet does not have).
MATT = {'default': 1.0, 'Visor': 0.8}
OUTLINE = 1.012
OUTLINE_NAME = 'Outline'
# And as bright as the avatar: measured at the hand-over in the class capsule (the Medic's helmet close up, the same
# patch of shell a frame before and a frame after), the model read (65, 73, 102) and the suit's own helmet
# (118, 138, 147), its visor (142, 213, 239) against (212, 242, 252). The avatars' shader gives a lit surface the
# light's full strength where a scene's model fades with the angle, and the station's light is dim and blue. So the
# model also glows with its own picture: `LIFT` of the suit's texture as its emission, and the visor's own light
# `VISOR`, both set by the same measure over four builds (0.45 read (199, 200, 206), far too bright; 0.15 reads
# (132, 136, 148), the visor (223, 243, 250)): the hand-over then changes the picture no more than the avatar's own
# breathing does from one frame to the next (docs/concept/suits/helmet-handover-after.jpg).
LIFT = float(os.environ.get('HELMET_LIFT', 0.15))
VISOR = tuple(float(v) for v in os.environ.get('HELMET_VISOR', '0.04,0.42,0.83').split(','))

arm = bpy.data.objects['Armature']
head = next(o for o in bpy.data.objects if o.type == 'MESH' and o.name.endswith('_BaseMesh') and 'Head' in o.name)
bone = arm.matrix_world @ arm.data.bones['Avatar_Head'].matrix_local
AT, RADII, CHIN = fold.measure(head, (arm.matrix_world @ arm.data.bones['Avatar_Head'].head_local).z)

# The head bone's place at rest and the helmet's centre, in the scene's axes; the model's node on the anchor sits at
# their difference, with no turn (see above).
TO_SCENE = Matrix(((-1, 0, 0), (0, 0, 1), (0, -1, 0)))
place = TO_SCENE @ bone.to_translation()
centre = TO_SCENE @ AT
print('ATTACH position', [round(v, 4) for v in centre - place])
print('HEAD bone at', [round(v, 4) for v in place], 'helmet centre', [round(v, 4) for v in centre], 'radii', [round(v, 3) for v in RADII])

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
scene = bpy.context.scene
scene.render.fps = FPS


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.images, bpy.data.actions):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def around(p):
    """A point's angle about the line of the ears, from straight up, the front negative (degrees)."""
    return math.degrees(math.atan2(p.y, p.z))


def real_helmet(class_name, helmet):
    """The suit's own helmet in pieces: name to bmesh about the helmet's centre, and the materials its faces use
    (the suit's three, then the dark of a plate's thickness)."""
    bpy.ops.import_scene.gltf(filepath=f'{ROOT}/assets/wearables/alpha01/alpha01_{class_name}_skin.glb')
    suit = next(o for o in bpy.data.objects if o.type == 'MESH' and 'skin' in o.name)
    bm = bmesh.new()
    bm.from_mesh(suit.data)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(-AT) @ suit.matrix_world, verts=bm.verts)
    # The file's points are split wherever two faces differ in picture or in light: one point a place again, so a
    # plate's only open edges are its cuts (each face corner keeps its own place in the picture).
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    weights = bm.verts.layers.deform.active
    group = suit.vertex_groups['Avatar_Head'].index
    held = {v for v in bm.verts if v[weights].get(group, 0.0) > 0.99}
    # Not the helmet: what the head bone does not hold wholly, and the neck with the seal around it, under the chin
    # (the collar's side of the suit, which the suit without its helmet does not have either).
    neck = Vector((0, AT.y * 0.4 - AT.y, 0))
    drop = []
    for f in bm.faces:
        c = f.calc_center_median()
        if not all(v in held for v in f.verts) or (c.z < CHIN - AT.z + 0.03 and math.hypot(c.x - neck.x, c.y - neck.y) < 0.125):
            drop.append(f)
    bmesh.ops.delete(bm, geom=drop, context='FACES')
    # The helmet is several bodies: its shell, and the solids set on it. What lies inside the shell is not the helmet
    # (a rest of the head under it), and the class's own piece over the visor is a piece by itself.
    apart = bm.faces.layers.int.new('apart')
    seen, bodies = set(), []
    for start in bm.faces:
        if start in seen:
            continue
        body, todo = [], [start]
        while todo:
            f = todo.pop()
            if f in seen:
                continue
            seen.add(f)
            body.append(f)
            todo += [g for v in f.verts for g in v.link_faces if g not in seen]
        bodies.append(body)
    shell = max(bodies, key=len)
    inside = []
    for body in bodies:
        points = [v.co for f in body for v in f.verts]
        middle = sum(points, Vector()) / len(points)
        depth = sum(p.length / helmet.on_helmet(Vector((p.x / RADII[0], p.y / RADII[1], p.z / RADII[2])).normalized()).length for p in points) / len(points)
        if body is not shell and depth < 0.8:
            inside += body
        elif body is not shell and 'Brow' in helmet.pieces and (middle - helmet.brow_at).length < 0.06:
            for f in body:
                f[apart] = 1
    bmesh.ops.delete(bm, geom=inside, context='FACES')
    # The cuts. A band's edge in the fold's own angles, as the helmet's surface has it.
    def edge(angle):
        return around(helmet.on_helmet(fold.direction(90, angle)))
    ups = [edge(helmet.line + helmet.up_span * k) for k in range(fold.UPPER + 1)]
    downs = [edge(helmet.line - helmet.down_span * k) for k in range(fold.LOWER + 1)]
    cap = helmet.on_helmet(fold.direction(fold.CAP, 90)).x
    cuts = [(Vector((0, 0, 0)), Vector((0, math.cos(math.radians(a)), -math.sin(math.radians(a))))) for a in ups + downs[1:]]
    cuts += [(Vector((0, 0, 0)), Vector((1, 0, 0))), (Vector((cap, 0, 0)), Vector((1, 0, 0))), (Vector((-cap, 0, 0)), Vector((1, 0, 0)))]
    for at, normal in cuts:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=at, plane_no=normal)
    owner = bm.faces.layers.int.new('piece')
    names = list(helmet.pieces)
    for f in bm.faces:
        c = f.calc_center_median()
        angle = around(c)
        if f[apart] == 1:
            name = 'Brow'
        elif abs(c.x) > cap:
            name = 'CapR' if c.x > 0 else 'CapL'
        elif angle < downs[-1] or angle > ups[-1]:
            name = None
        elif angle >= ups[0]:
            name = 'Upper%d' % min(fold.UPPER - 1, max(k for k in range(fold.UPPER) if angle >= ups[k]))
        else:
            name = 'Jaw%s%d' % ('R' if c.x > 0 else 'L', 0 if angle >= downs[1] else 1)
        f[owner] = names.index(name) if name else -1
    pieces = {}
    rim_material = len(suit.data.materials)
    glow_material = next(i for i, m in enumerate(suit.data.materials) if 'Glow' in m.name)
    for index, name in enumerate(names):
        part = bm.copy()
        layer = part.faces.layers.int['piece']
        bmesh.ops.delete(part, geom=[f for f in part.faces if f[layer] != index], context='FACES')
        # The cut edge, turned inward: a lip of the class's light, then a dark thickness.
        if name != 'Brow':
            for scale, material in ((0.975, glow_material), (0.93, rim_material)):
                made = bmesh.ops.extrude_edge_only(part, edges=[e for e in part.edges if e.is_boundary])
                for v in (g for g in made['geom'] if isinstance(g, bmesh.types.BMVert)):
                    v.co *= scale
                for f in (g for g in made['geom'] if isinstance(g, bmesh.types.BMFace)):
                    f.material_index = material
        part.faces.layers.int.remove(layer)
        part.faces.layers.int.remove(part.faces.layers.int['apart'])
        pieces[name] = part
        print('PIECE', class_name, name, len(part.faces), 'faces')
    # The closed helmet's outline (OUTLINE): the plates' outer faces in one piece, without the lips of their cut
    # edges (taken with them, the lips stood out of the joints as black lines across the shell).
    hull = bm.copy()
    layer = hull.faces.layers.int['piece']
    bmesh.ops.delete(hull, geom=[f for f in hull.faces if f[layer] == -1], context='FACES')
    hull.faces.layers.int.remove(layer)
    hull.faces.layers.int.remove(hull.faces.layers.int['apart'])
    bm.free()
    rim = bpy.data.materials.new('HelmetRim_MAT')
    rim.use_nodes = True
    rim.use_backface_culling = False
    rim.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*fold.COLOURS[fold.DARK], 1)
    mats = list(suit.data.materials) + [rim]
    for material in mats:
        shader = material.node_tree.nodes['Principled BSDF']
        shader.inputs['Roughness'].default_value = next((v for k, v in MATT.items() if k in material.name), MATT['default'])
        shader.inputs['Metallic'].default_value = 0.0
        if shader.inputs['Base Color'].links:
            material.node_tree.links.new(shader.inputs['Base Color'].links[0].from_socket, shader.inputs['Emission Color'])
            shader.inputs['Emission Strength'].default_value = LIFT
        elif 'Visor' in material.name:
            shader.inputs['Emission Color'].default_value = (*VISOR, 1)
            shader.inputs['Emission Strength'].default_value = 1.0
    outline = bpy.data.materials.new('HelmetOutline_MAT')
    outline.use_nodes = True
    outline.use_backface_culling = True
    shader = outline.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (0.01, 0.012, 0.02, 1)
    shader.inputs['Roughness'].default_value = 1.0
    shader.inputs['Metallic'].default_value = 0.0
    mats.append(outline)
    # The outline: that piece bigger about the helmet's centre and turned inside out.
    for vert in hull.verts:
        vert.co *= OUTLINE
    for face in hull.faces:
        face.material_index = len(mats) - 1
    bmesh.ops.reverse_faces(hull, faces=list(hull.faces))
    pieces[OUTLINE_NAME] = hull
    return pieces, mats


LAST = 1 + round(fold.DURATION * FPS)
# Each clip: its last frame, and the fold's moment at a frame. `Closed` swells by a twentieth of a millimetre and back:
# a clip where nothing moves was left out of the file by the exporter.
CLIPS = {
    'Closed': (FPS + 1, lambda frame: 0.0),
    'Open': (LAST, lambda frame: (frame - 1) / FPS),
    # The last one made is the pose the file is written in, its first frame: the plates gone.
    'Assemble': (LAST, lambda frame: fold.DURATION - (frame - 1) / FPS),
}
for class_name in ('bulwark', 'shooter', 'medic'):
    clear()
    helmet = fold.Helmet(class_name, RADII, CHIN - AT.z)
    pieces, mats = real_helmet(class_name, helmet)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for drawn in helmet.pieces.values():
        drawn.free()
    objects = {}
    for name, bm in pieces.items():
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        # Hard edges where the faces turn sharply (the boxes, the lips), smooth elsewhere, as the suit's own.
        mesh.set_sharp_from_angle(angle=math.radians(38))
        for m in mats:
            mesh.materials.append(m)
        obj = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(obj)
        obj.rotation_mode = 'QUATERNION'
        obj.animation_data_create()
        objects[name] = obj
    made = []
    for clip, (last, moment) in CLIPS.items():
        # A clip is one NLA track of that name on every plate: the exporter merges the tracks of one name.
        for name, obj in objects.items():
            action = bpy.data.actions.new(f'{clip}_{name}')
            made.append(action)
            obj.animation_data.action = action
            obj.animation_data.action_slot = action.slots.new('OBJECT', name)
            before = None
            for frame in range(1, last + 1):
                size = OVER * (1 + 0.0003 * math.sin(math.pi * (frame - 1) / FPS)) if clip == 'Closed' else OVER
                if name == OUTLINE_NAME:
                    # There while the helmet is closed, gone as soon as a plate has moved.
                    closed = moment(frame) <= 1e-6
                    shown = size if closed else 0.001
                    loc, rot, scale = Matrix.Diagonal((shown, shown, shown, 1)).decompose()
                else:
                    loc, rot, scale = (Matrix.Diagonal((size, size, size, 1)) @ helmet.pose(moment(frame))[name]).decompose()
                if before is not None and before.dot(rot) < 0:
                    rot.negate()
                before = rot.copy()
                obj.location, obj.rotation_quaternion, obj.scale = loc, rot, scale
                obj.keyframe_insert('location', frame=frame)
                obj.keyframe_insert('rotation_quaternion', frame=frame)
                obj.keyframe_insert('scale', frame=frame)
            obj.animation_data.action = None
            track = obj.animation_data.nla_tracks.new()
            track.name = clip
            strip = track.strips.new(clip, 1, action)
            strip.action_slot = action.slots[0]
    scene.frame_start, scene.frame_end = 1, LAST
    scene.frame_set(1)
    for o in scene.objects:
        o.select_set(True)
    path = os.path.join(OUT, f'helmet_{class_name}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS',
                              export_force_sampling=True, export_frame_step=1, export_anim_slide_to_zero=True,
                              # Every channel of every plate in every clip: a channel left out takes the file's rest
                              # value, the plates gone.
                              export_optimize_animation_size=False, export_optimize_animation_keep_anim_object=True,
                              export_materials='EXPORT', export_image_format='AUTO', export_cameras=False, export_lights=False, export_yup=True, export_apply=False)
    print('EXPORTED', path, os.path.getsize(path))
