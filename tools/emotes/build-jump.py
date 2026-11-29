"""Builds the computer allies' jump on the official Decentraland avatar rig (founder, 21 Nov: a player can jump the
mimic's spin, so the allies must be able to as well). An NPC cannot be told to jump; it plays this scene emote instead,
the hips' rise baked into the clip, which the Explorer plays back on an AvatarShape (npcs skill, "Moving the NPC
cancels the emote"). One second at 30 fps: crouch, spring, apex at 0.47 s, land, stand.

Run headless with Blender 5.x on Avatar_File.blend, like build-possession.py (whose rig helpers this copies):
  Blender --background Avatar_File.blend --python tools/emotes/build-jump.py -- pose <shots dir>
  Blender --background Avatar_File.blend --python tools/emotes/build-jump.py -- all <shots dir> <out dir>
`pose` renders each beat from three angles; `all` also exports jump_emote.glb. Blender world: Z up, the avatar faces
-Y, its left is +X. Positions in metres.
"""
import bpy, math, os, sys
from mathutils import Vector, Quaternion

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['pose', '/tmp']
STAGE = ARGS[0]
SHOTS = ARGS[1]
OUT = ARGS[2] if len(ARGS) > 2 else SHOTS

arm = bpy.data.objects['Armature']
vl = bpy.context.view_layer
scene = bpy.context.scene
scene.render.fps = 30
BASE = {}
PROPS = {
    'CTRL_Avatar_UpperBody': ['FK > IK Arm L', 'FK > IK Arm R', 'FK > IK Leg L', 'FK > IK Leg R',
                              'IsoRot Arm  FK L', 'IsoRot Arm  FK R'],
    'CTRL_Avatar_Head': ['Inherit Rotation'],
}
SPINE = ('CTRL_FK_Avatar_Spine', 'CTRL_FK_Avatar_Spine1', 'CTRL_FK_Avatar_Spine2')


def capture_base():
    scene.frame_set(0)
    for pb in arm.pose.bones:
        BASE[pb.name] = (pb.location.copy(), pb.rotation_quaternion.copy(), pb.rotation_euler.copy(), pb.scale.copy(),
                         {k: pb[k] for k in PROPS.get(pb.name, [])})


def reset_all():
    for pb in arm.pose.bones:
        loc, rq, re, sc, props = BASE[pb.name]
        pb.location = loc
        pb.rotation_quaternion = rq
        pb.rotation_euler = re
        pb.scale = sc
        for k, v in props.items():
            pb[k] = v
    vl.update()


def wpos(n):
    return arm.matrix_world @ arm.pose.bones[n].head


def rl(n, axis, deg):
    if isinstance(axis, str):
        axis = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]
    pb = arm.pose.bones[n]
    q = Quaternion(axis, math.radians(deg))
    if pb.rotation_mode == 'QUATERNION':
        pb.rotation_quaternion = pb.rotation_quaternion @ q
    else:
        pb.rotation_euler = (pb.rotation_euler.to_quaternion() @ q).to_euler(pb.rotation_mode)


def rw(n, axis, deg):
    if isinstance(axis, str):
        axis = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]
    vl.update()
    pb = arm.pose.bones[n]
    M = (arm.matrix_world @ pb.matrix).to_3x3().normalized()
    rl(n, M.inverted() @ Vector(axis), deg)


def move(n, dx=0, dy=0, dz=0):
    vl.update()
    pb = arm.pose.bones[n]
    M = (arm.matrix_world @ pb.matrix @ pb.matrix_basis.inverted()).to_3x3().normalized()
    pb.location += (M.inverted() @ Vector((dx, dy, dz))) * 100.0


def ik_hand(s, target, rot=(), pole=None):
    arm.pose.bones['CTRL_Avatar_UpperBody']['FK > IK Arm ' + s] = 1.0
    vl.update()
    ctrl = 'CTRL_IK_Avatar_Hand.' + s
    d = Vector(target) - wpos(ctrl)
    move(ctrl, dx=d.x, dy=d.y, dz=d.z)
    for axis, deg in rot:
        if deg:
            rw(ctrl, axis, deg)
    if pole is not None:
        vl.update()
        pc = 'CTRL_IK_Avatar_Elbow.' + s
        d = Vector(pole) - wpos(pc)
        move(pc, dx=d.x, dy=d.y, dz=d.z)


def spread_fingers(s, deg):
    for finger in ('Index', 'Middle', 'Ring', 'Pinky'):
        for joint in (1, 2, 3):
            rl('CTRL_Avatar_Hand%s%d.%s' % (finger, joint, s), 'Z', deg)


def key_all(frame, deform=False):
    vl.update()
    for pb in arm.pose.bones:
        if not pb.name.startswith('CTRL_') and not (deform and pb.bone.use_deform):
            continue
        pb.keyframe_insert('location', frame=frame)
        pb.keyframe_insert('rotation_quaternion' if pb.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=frame)
        pb.keyframe_insert('scale', frame=frame)
        for k in PROPS.get(pb.name, []):
            pb.keyframe_insert('["%s"]' % k, frame=frame)


def new_action(name):
    act = bpy.data.actions.new(name)
    slot = act.slots.new('OBJECT', 'Avatar_Animation')
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = act
    arm.animation_data.action_slot = slot
    act.use_fake_user = True
    return act


def report(tag):
    vl.update()
    r3 = lambda v: [round(x, 2) for x in v]
    print('POSE', tag, 'head', r3(wpos('Avatar_Head')), 'handL', r3(wpos('Avatar_LeftHand')), 'handR', r3(wpos('Avatar_RightHand')),
          'toeL', r3(wpos('Avatar_LeftToeBase')))


def setup_render():
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = scene.render.resolution_y = 400
    scene.render.image_settings.file_format = 'PNG'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'SINGLE'
    scene.display.shading.single_color = (0.8, 0.7, 0.6)
    for o in bpy.data.objects:
        if o.name.startswith('ShapeB') or o.name in ('Animation_Area_Reference', 'Root_Animation_Area'):
            o.hide_render = True
    cam = bpy.data.objects.new('AuthorCam', bpy.data.cameras.new('AuthorCam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def aim(cam, loc, target):
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def render(path, frame):
    scene.frame_set(frame)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


VIEWS = {
    'frontal': ((0, -3.2, 1.30), (0, 0, 1.00)),
    'three': ((-2.2, -2.4, 1.70), (0, 0, 1.00)),
    'side': ((-3.2, 0, 1.30), (0, 0, 1.00)),
}



def lift_feet(dz, back=0.0):
    move('CTRL_IK_Foot.L', dy=back, dz=dz)
    move('CTRL_IK_Foot.R', dy=back, dz=dz)


def pose_crouch(depth):
    """Knees bent, the back leaning in, the arms swung back: ready to spring, or landing."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=-depth, dy=0.03)
    for bone in SPINE:
        rl(bone, 'X', 10)
    rl('CTRL_Avatar_Head', 'X', -8)
    ik_hand('L', (0.26, 0.28, 0.80), pole=(0.40, 0.10, 1.10))
    ik_hand('R', (-0.26, 0.28, 0.80), pole=(-0.40, 0.10, 1.10))


def pose_air(height, tuck):
    """In the air: the body up, the feet off the floor and tucked, the arms swung up and forward."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=height)
    lift_feet(height + tuck, back=0.06)
    for bone in SPINE:
        rl(bone, 'X', -4)
    ik_hand('L', (0.30, -0.22, 1.62 + height), pole=(0.45, 0.10, 1.40 + height))
    ik_hand('R', (-0.30, -0.22, 1.62 + height), pole=(-0.45, 0.10, 1.40 + height))


BEATS = [
    ('crouch', 6, lambda: pose_crouch(0.22)),
    ('spring', 10, lambda: pose_air(0.30, 0.05)),
    ('apex', 14, lambda: pose_air(0.62, 0.22)),
    ('fall', 19, lambda: pose_air(0.28, 0.08)),
    ('land', 23, lambda: pose_crouch(0.18)),
]
LAST = 30

capture_base()
act = new_action('Jump')
reset_all()
key_all(1, deform=True)
for tag, frame, build in BEATS:
    build()
    report(tag)
    key_all(frame)
reset_all()
key_all(LAST)

if STAGE in ('pose', 'all'):
    cam = setup_render()
    for tag, frame, _ in BEATS:
        for view, (loc, target) in VIEWS.items():
            aim(cam, loc, target)
            render(os.path.join(SHOTS, '%s_%s.png' % (tag, view)), frame)

if STAGE == 'all':
    if bpy.data.actions.get('Starting_Pose'):
        bpy.data.actions.remove(bpy.data.actions['Starting_Pose'])
    for o in list(bpy.data.objects):
        if o.name != 'Armature':
            bpy.data.objects.remove(o, do_unlink=True)
    arm.animation_data.action = act
    arm.animation_data.action_slot = act.slots[0]
    scene.frame_start = 1
    scene.frame_end = LAST
    scene.frame_set(1)
    for o in scene.objects:
        o.select_set(o == arm)
    vl.objects.active = arm
    path = os.path.join(OUT, 'jump_emote.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_def_bones=True,
                              export_force_sampling=True, export_frame_step=1, export_frame_range=True,
                              export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
                              export_anim_slide_to_zero=True, export_apply=False, export_materials='NONE',
                              export_cameras=False, export_lights=False, export_yup=True)
    print('EXPORTED', path, os.path.getsize(path))
