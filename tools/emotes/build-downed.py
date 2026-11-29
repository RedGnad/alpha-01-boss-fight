"""Builds the downed pose on the official Decentraland avatar rig (founder, 22 Nov: the seated pose of a downed hero
"looks like they are resting"; no built-in or pack clip holds a hurt pose on the ground: the catalog's ground poses
are the two sittings, and knockOut stands back up). Two clips, used by the computer allies and the player:
  downed_fall_emote.glb: 0.7 s from standing: hit in the belly, knees buckle, down on the floor;
  downed_hold_emote.glb: 8 s on the floor, leaning back on the right elbow, the left hand pressed on the belly, the
  head bowed toward it, breathing hard (5 breaths); first and last frames identical, so it loops on the player and an
  NPC replays it before it ends (custom clips do not loop on an AvatarShape: npcs skill).

Run headless with Blender 5.x on Avatar_File.blend, like build-jump.py (whose rig helpers this copies):
  Blender --background Avatar_File.blend --python tools/emotes/build-downed.py -- pose <shots dir>
  Blender --background Avatar_File.blend --python tools/emotes/build-downed.py -- all <shots dir> <out dir>
`pose` renders each beat from four angles; `all` also exports both clips. Blender world: Z up, the avatar faces -Y,
its left is +X. Positions in metres.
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




VIEWS = {
    'frontal': ((0, -3.0, 1.1), (0, -0.1, 0.30)),
    'three': ((-2.1, -2.3, 1.4), (0, -0.1, 0.30)),
    'side': ((-3.0, -0.1, 0.6), (0, -0.1, 0.30)),
    'top': ((0.01, -0.1, 3.4), (0, -0.1, 0.0)),
}
WOUND_HAND = 'L'
PROP_HAND = 'R'


def torso_frame():
    """The torso's up and front directions in world space, from the hips to the top of the spine."""
    vl.update()
    up = (wpos('Avatar_Spine2') - wpos('Avatar_Hips')).normalized()
    front = Vector((1, 0, 0)).cross(up).normalized()
    return up, front


def belly_point(depth):
    """A point on the belly: two thirds up the lower spine, `depth` in front of it."""
    up, front = torso_frame()
    core = wpos('Avatar_Hips').lerp(wpos('Avatar_Spine1'), 0.95)
    return core + front * depth + Vector((0.03, 0, 0))


def set_legs(right_reach, left_reach, knee_up):
    """Feet stay on the floor (IK): the right leg out in front, the left drawn in with the knee up."""
    rf = wpos('CTRL_IK_Foot.R')
    lf = wpos('CTRL_IK_Foot.L')
    move('CTRL_IK_Foot.R', dx=-0.16 - rf.x, dy=-right_reach - rf.y, dz=-rf.z)
    move('CTRL_IK_Foot.L', dx=0.20 - lf.x, dy=-left_reach - lf.y, dz=-lf.z)
    if knee_up:
        vl.update()
        k = wpos('CTRL_Avatar_Knee.L')
        move('CTRL_Avatar_Knee.L', dx=0.35 - k.x, dy=-0.9 - k.y, dz=0.9 - k.z)


def pose_down(breath):
    """On the floor, leaning back on the right elbow, the left hand on the belly; `breath` 0 out, 1 in."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=-0.84, dy=0.10)
    rw('CTRL_Avatar_UpperBody', 'X', -38)
    rw('CTRL_Avatar_UpperBody', 'Y', -14)
    for bone in SPINE:
        rl(bone, 'X', -6 - 2.5 * breath)
    set_legs(0.78, 0.38, True)
    # The chin down toward the chest, the face turned to the wound.
    rl('CTRL_Avatar_Head', 'X', 52 - 6 * breath)
    rl('CTRL_Avatar_Head', 'Z', 14)
    vl.update()
    shoulder = wpos('Avatar_RightArm')
    elbow = Vector((shoulder.x - 0.08, shoulder.y + 0.06, 0.07))
    hand = elbow + Vector((-0.04, -0.24, 0.0))
    ik_hand(PROP_HAND, hand, pole=elbow + Vector((0, 0.25, -0.05)))
    ik_hand(WOUND_HAND, belly_point(0.11), pole=belly_point(0.11) + Vector((0.35, 0.05, 0.05)))
    spread_fingers(WOUND_HAND, 12)
    spread_fingers(PROP_HAND, 18)


def pose_buckle():
    """Hit: the knees give, the body folds over the belly, the left hand goes to it, the right reaches out."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=-0.34, dy=0.06)
    for bone in SPINE:
        rl(bone, 'X', 12)
    rl('CTRL_Avatar_Head', 'X', 18)
    ik_hand(WOUND_HAND, belly_point(0.12), pole=belly_point(0.12) + Vector((0.35, 0.0, 0.05)))
    ik_hand(PROP_HAND, (-0.42, -0.05, 0.55), pole=(-0.45, 0.25, 0.85))
    spread_fingers(WOUND_HAND, 12)
    spread_fingers(PROP_HAND, -10)


def pose_landing():
    """Sat down hard: on the floor, leaning back, the right hand reaching behind for the floor."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=-0.82, dy=0.08)
    rw('CTRL_Avatar_UpperBody', 'X', -18)
    rw('CTRL_Avatar_UpperBody', 'Y', -8)
    set_legs(0.62, 0.36, True)
    rl('CTRL_Avatar_Head', 'X', 22)
    vl.update()
    shoulder = wpos('Avatar_RightArm')
    ik_hand(PROP_HAND, (shoulder.x - 0.12, shoulder.y + 0.20, 0.05), pole=(shoulder.x - 0.30, shoulder.y + 0.40, 0.20))
    ik_hand(WOUND_HAND, belly_point(0.11), pole=belly_point(0.11) + Vector((0.35, 0.05, 0.05)))
    spread_fingers(WOUND_HAND, 12)
    spread_fingers(PROP_HAND, 18)


def report(tag):
    vl.update()
    r3 = lambda v: [round(x, 2) for x in v]
    head = wpos('Avatar_Head')
    hand_l = wpos('Avatar_LeftHand')
    lowest = min(wpos(n).z for n in ('Avatar_LeftToeBase', 'Avatar_RightToeBase', 'Avatar_LeftFoot', 'Avatar_RightFoot',
                                     'Avatar_RightForeArm', 'Avatar_RightHand', 'Avatar_Hips'))
    print('POSE', tag, 'hips', r3(wpos('Avatar_Hips')), 'head', r3(head), 'handL', r3(hand_l), 'handR',
          r3(wpos('Avatar_RightHand')), 'elbowR', r3(wpos('Avatar_RightForeArm')), 'toeL', r3(wpos('Avatar_LeftToeBase')),
          'toeR', r3(wpos('Avatar_RightToeBase')), 'lowest', round(lowest, 3), 'handL-head', round((hand_l - head).length, 2))


FALL = [('buckle', 8, pose_buckle), ('landing', 15, pose_landing), ('down', 22, lambda: pose_down(0))]
FALL_LAST = 22
BREATH = 48
HOLD_LAST = 1 + BREATH * 5

capture_base()
fall = new_action('Downed_Fall')
reset_all()
key_all(1, deform=True)
for tag, frame, build in FALL:
    build()
    report(tag)
    key_all(frame, deform=frame == FALL_LAST)

hold = new_action('Downed_Hold')
for i in range(0, 5 * 2 + 1):
    frame = 1 + i * BREATH // 2
    pose_down(i % 2)
    if i < 2:
        report('hold_%d' % i)
    key_all(frame, deform=frame in (1, HOLD_LAST))

if STAGE in ('pose', 'all'):
    cam = setup_render()
    shots = [(fall, 'buckle', 8), (fall, 'landing', 15), (fall, 'down', 22), (hold, 'inhale', 1 + BREATH // 2)]
    for action, tag, frame in shots:
        arm.animation_data.action = action
        arm.animation_data.action_slot = action.slots[0]
        for view, (loc, target) in VIEWS.items():
            aim(cam, loc, target)
            render(os.path.join(SHOTS, '%s_%s.png' % (tag, view)), frame)

if STAGE == 'all':
    if bpy.data.actions.get('Starting_Pose'):
        bpy.data.actions.remove(bpy.data.actions['Starting_Pose'])
    for o in list(bpy.data.objects):
        if o.name != 'Armature':
            bpy.data.objects.remove(o, do_unlink=True)
    for action, last, name in ((fall, FALL_LAST, 'downed_fall_emote.glb'), (hold, HOLD_LAST, 'downed_hold_emote.glb')):
        arm.animation_data.action = action
        arm.animation_data.action_slot = action.slots[0]
        scene.frame_start = 1
        scene.frame_end = last
        scene.frame_set(1)
        for o in scene.objects:
            o.select_set(o == arm)
        vl.objects.active = arm
        path = os.path.join(OUT, name)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_def_bones=True,
                                  export_force_sampling=True, export_frame_step=1, export_frame_range=True,
                                  export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
                                  export_anim_slide_to_zero=True, export_apply=False, export_materials='NONE',
                                  export_cameras=False, export_lights=False, export_yup=True)
        print('EXPORTED', path, os.path.getsize(path))
