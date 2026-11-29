"""SUPERSEDED on 27 Nov 2026: build-weapon-holds.py now builds the pistol shot, with both hands on the game's real model.
Running this script again would overwrite them with the first pose. Kept as the record of that pose.

Builds the Medic's pistol shot on the official Decentraland avatar rig (founder, 24 Nov 2026: "le tir du pistolet du
medic n'est pas agréable"; the shot played the built-in punch). One hand: the right arm comes up straight ahead at
shoulder height, the palm turned in so the pistol stands upright, a short kick up and back at the shot, then the arm
goes down again. 0.67 s, played upper body only on the player (src/client/hero-attack.ts).

Run headless with Blender 5.x on Avatar_File.blend (helpers as in build-end-cinematic.py):
  Blender --background Avatar_File.blend --python tools/emotes/build-pistol-shot.py -- pose <shots dir>
  Blender --background Avatar_File.blend --python tools/emotes/build-pistol-shot.py -- all <shots dir> <out dir>
Blender world: Z up, the avatar faces -Y, its left is +X.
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
PROPS = {'CTRL_Avatar_UpperBody': ['FK > IK Arm L', 'FK > IK Arm R', 'FK > IK Leg L', 'FK > IK Leg R', 'IsoRot Arm  FK L', 'IsoRot Arm  FK R']}


def capture_base():
    scene.frame_set(0)
    for pb in arm.pose.bones:
        BASE[pb.name] = (pb.location.copy(), pb.rotation_quaternion.copy(), pb.rotation_euler.copy(), pb.scale.copy(),
                         {k: pb[k] for k in PROPS.get(pb.name, [])})


def reset_all():
    for pb in arm.pose.bones:
        loc, rq, re, sc, props = BASE[pb.name]
        pb.location, pb.rotation_quaternion, pb.rotation_euler, pb.scale = loc, rq, re, sc
        for k, v in props.items():
            pb[k] = v
    vl.update()


def wpos(n):
    return arm.matrix_world @ arm.pose.bones[n].head


def rl(n, axis, deg):
    pb = arm.pose.bones[n]
    q = Quaternion(axis, math.radians(deg))
    if pb.rotation_mode == 'QUATERNION':
        pb.rotation_quaternion = pb.rotation_quaternion @ q
    else:
        pb.rotation_euler = (pb.rotation_euler.to_quaternion() @ q).to_euler(pb.rotation_mode)


def rw(n, axis, deg):
    vl.update()
    pb = arm.pose.bones[n]
    M = (arm.matrix_world @ pb.matrix).to_3x3().normalized()
    rl(n, M.inverted() @ Vector(axis), deg)


def move(n, dx=0, dy=0, dz=0):
    vl.update()
    pb = arm.pose.bones[n]
    M = (arm.matrix_world @ pb.matrix @ pb.matrix_basis.inverted()).to_3x3().normalized()
    pb.location += (M.inverted() @ Vector((dx, dy, dz))) * 100.0


def ik_hand(s, target, pole):
    arm.pose.bones['CTRL_Avatar_UpperBody']['FK > IK Arm ' + s] = 1.0
    vl.update()
    ctrl = 'CTRL_IK_Avatar_Hand.' + s
    d = Vector(target) - wpos(ctrl)
    move(ctrl, dx=d.x, dy=d.y, dz=d.z)
    vl.update()
    pc = 'CTRL_IK_Avatar_Elbow.' + s
    d = Vector(pole) - wpos(pc)
    move(pc, dx=d.x, dy=d.y, dz=d.z)


def hand_frame():
    """(fingers, across): the hand's pointing direction, and the line from the index knuckle to the pinky's."""
    W = lambda b: wpos('Avatar_RightHand%s' % b)
    h, i1, p1 = W(''), W('Index1'), W('Pinky1')
    return ((i1 + p1) / 2 - h).normalized(), (p1 - i1).normalized()


def point_and_turn(forward, across):
    """Rolls and aims the right IK hand: its fingers along `forward`, the index-to-pinky line along `across` (a pistol
    grip: index on top, pinky below, so across points down), best of a search over the control's own axes (measured:
    its local Y rolls the hand; a world-axis roll did not reach the upright grip)."""
    ctrl = 'CTRL_IK_Avatar_Hand.R'
    pb = arm.pose.bones[ctrl]
    start = pb.rotation_quaternion.copy()
    best, best_q = -9, start
    for roll in range(-180, 180, 15):
        for pitch in range(-60, 61, 15):
            for yaw in range(-60, 61, 15):
                pb.rotation_quaternion = start @ Quaternion((0, 1, 0), math.radians(roll)) @ Quaternion((1, 0, 0), math.radians(pitch)) @ Quaternion((0, 0, 1), math.radians(yaw))
                vl.update()
                fwd, n = hand_frame()
                score = fwd.dot(Vector(forward).normalized()) * 2 + n.dot(Vector(across).normalized())
                if score > best:
                    best, best_q = score, pb.rotation_quaternion.copy()
    pb.rotation_quaternion = best_q
    vl.update()


def aim(kick=0.0):
    """The right arm straight ahead at shoulder height, the hand upright (thumb on top) as on a pistol grip, a grip curl;
    `kick` lifts the hand and pulls it back (the recoil)."""
    reset_all()
    rl('CTRL_Avatar_Head', (1, 0, 0), -2)
    ik_hand('R', (-0.16, -0.58 + 0.05 * kick, 1.40 + 0.06 * kick), pole=(-0.45, 0.10, 1.25))
    point_and_turn((0, -1, 0.15 + 0.5 * kick), (0, 0, -1))
    for finger in ('Index', 'Middle', 'Ring', 'Pinky'):
        for joint, deg in ((1, 55), (2, 70), (3, 40)):
            rl('CTRL_Avatar_Hand%s%d.R' % (finger, joint), (0, 0, 1), deg)
    rl('CTRL_Avatar_HandIndex1.R', (0, 0, 1), -35)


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


capture_base()
act = bpy.data.actions.new('PistolShot')
slot = act.slots.new('OBJECT', 'Avatar_Animation')
if arm.animation_data is None:
    arm.animation_data_create()
arm.animation_data.action = act
arm.animation_data.action_slot = slot
LAST = 20
reset_all()
key_all(1, deform=True)
aim()
key_all(5)
aim(kick=1.0)
key_all(7)
aim()
key_all(11)
reset_all()
key_all(LAST, deform=True)
scene.frame_set(5)
vl.update()
fwd, n = hand_frame()
print('AIM hand', [round(v, 3) for v in wpos('Avatar_RightHand')], 'fingers', [round(v, 2) for v in fwd], 'index to pinky', [round(v, 2) for v in n])

if STAGE in ('pose', 'all'):
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = scene.render.resolution_y = 360
    scene.render.image_settings.file_format = 'PNG'
    for o in bpy.data.objects:
        if o.name.startswith('ShapeB') or o.name in ('Animation_Area_Reference', 'Root_Animation_Area'):
            o.hide_render = True
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    for view, loc in {'front': (0, -3.6, 1.5), 'side': (-3.6, 0, 1.5), 'three': (-2.6, -2.6, 1.9)}.items():
        cam.location = loc
        cam.rotation_euler = (Vector((0, 0, 1.1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.frame_set(5)
        scene.render.filepath = os.path.join(SHOTS, 'pistol_%s.png' % view)
        bpy.ops.render.render(write_still=True)

if STAGE == 'all':
    if bpy.data.actions.get('Starting_Pose'):
        bpy.data.actions.remove(bpy.data.actions['Starting_Pose'])
    for o in list(bpy.data.objects):
        if o.name != 'Armature':
            bpy.data.objects.remove(o, do_unlink=True)
    for o in scene.objects:
        o.select_set(o == arm)
    vl.objects.active = arm
    scene.frame_start, scene.frame_end = 1, LAST
    scene.frame_set(1)
    path = os.path.join(OUT, 'pistol_shot_emote.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_def_bones=True,
                              export_force_sampling=True, export_frame_step=1, export_frame_range=True,
                              export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
                              export_anim_slide_to_zero=True, export_apply=False, export_materials='NONE',
                              export_cameras=False, export_lights=False, export_yup=True)
    print('EXPORTED', path, os.path.getsize(path))
