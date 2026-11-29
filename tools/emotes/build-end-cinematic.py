"""Builds the end-of-match cinematics' clips on the official Decentraland avatar rig (founder, 24 Nov 2026: "victoire
hero le mimic explose et le personnage controle revient, tout le monde lui touche l'epaule car il est sauve; victoire
mimic le personnage controle sort du mimic par le haut, il levite, toujours dans le mimic jusqu'au bassin, il a une
pose de mechant, bras ecartes et doigts crochus, et les yeux rouges lumineux"). Played on AvatarShape copies of the
heroes (src/client/end-cinematic.ts); an AvatarShape never loops a custom clip (npcs skill), so each clip holds its
last pose past the end of the end screen (25 s; the clips run 29 s), with slow breathing so it does not freeze.
  saved:    the saved hero, crouched with a hand on each knee, rises and stands dazed, swaying (25 Nov; was relieved);
  touch_R:  a friend's right hand on the shoulder of someone standing at his right (touch_L: the left hand, mirrored);
  villain:  the possessed hero rises 1.2 m out of the mimic, hangs in the air, arms spread, fingers hooked.

Run headless with Blender 5.x on Avatar_File.blend (avatar-animations skill; helpers as in build-possession.py):
  Blender --background Avatar_File.blend --python tools/emotes/build-end-cinematic.py -- pose <shots dir>
  Blender --background Avatar_File.blend --python tools/emotes/build-end-cinematic.py -- all <shots dir> <out dir>
`pose` renders each clip's key poses from three angles and prints the numbers (hands on their targets, feet, the
villain's eyes); `all` also exports <clip>_emote.glb. Blender world: Z up, the avatar faces -Y, its left is +X.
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
FULL = {'L': 'Left', 'R': 'Right'}

# Where a friend's hand lands, from his own feet: the shoulder top of a hero standing D_FRIEND metres to his side,
# both facing the same way (shoulder joint measured at 0.175 m from the middle, 1.43 m up; its top 4 cm higher).
D_FRIEND = 0.80
SHOULDER_TOP = (D_FRIEND - 0.175, -0.02, 1.47)
# The villain's rise and its eyes, read by the client (end-cinematic.ts) from the printed numbers.
RISE = 1.2
EYE_REST = (0.045, -0.172, 1.702)  # the left eye on the face, idle (ShapeA_Mask_Eyes, measured); the right mirrors it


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


def ik_hand(s, target, pole=None):
    arm.pose.bones['CTRL_Avatar_UpperBody']['FK > IK Arm ' + s] = 1.0
    vl.update()
    ctrl = 'CTRL_IK_Avatar_Hand.' + s
    d = Vector(target) - wpos(ctrl)
    move(ctrl, dx=d.x, dy=d.y, dz=d.z)
    if pole is not None:
        vl.update()
        pc = 'CTRL_IK_Avatar_Elbow.' + s
        d = Vector(pole) - wpos(pc)
        move(pc, dx=d.x, dy=d.y, dz=d.z)


def solve_point(s, bone, target, passes=8):
    """Moves the IK hand until `bone` (a deform bone of that hand) reaches `target`; returns the miss in metres."""
    ctrl = 'CTRL_IK_Avatar_Hand.' + s
    for _ in range(passes):
        vl.update()
        d = Vector(target) - wpos(bone)
        if d.length < 0.002:
            break
        move(ctrl, dx=d.x, dy=d.y, dz=d.z)
    vl.update()
    return (Vector(target) - wpos(bone)).length


def hand_frame(s):
    """(fwd, palm, across) of one hand now: palm is the knuckle plane's normal, out of the palm (avatar-animations
    skill, hand_frame)."""
    W = lambda b: wpos('Avatar_%sHand%s' % (FULL[s], b))
    h, i1, p1 = W(''), W('Index1'), W('Pinky1')
    fwd, across = ((i1 + p1) / 2 - h).normalized(), (p1 - i1).normalized()
    n = fwd.cross(across).normalized()
    return fwd, (n if (W('Thumb1') - i1).dot(n) > 0 else -n), across


def turn_palm(s, want):
    """Rolls the IK hand about its own pointing axis until the palm faces `want` (a world direction) the most."""
    ctrl = 'CTRL_IK_Avatar_Hand.' + s
    best, best_deg = -2.0, 0
    for deg in range(-180, 180, 10):
        saved = arm.pose.bones[ctrl].rotation_quaternion.copy() if arm.pose.bones[ctrl].rotation_mode == 'QUATERNION' else arm.pose.bones[ctrl].rotation_euler.copy()
        fwd, _, _ = hand_frame(s)
        rw(ctrl, tuple(fwd), deg)
        vl.update()
        score = hand_frame(s)[1].dot(Vector(want).normalized())
        if score > best:
            best, best_deg = score, deg
        if arm.pose.bones[ctrl].rotation_mode == 'QUATERNION':
            arm.pose.bones[ctrl].rotation_quaternion = saved
        else:
            arm.pose.bones[ctrl].rotation_euler = saved
        vl.update()
    fwd, _, _ = hand_frame(s)
    rw(ctrl, tuple(fwd), best_deg)
    vl.update()
    return best


CURL = {}


def auto_curl_signs():
    """+1 or -1 per side: the sign of a local Z rotation that curls a finger toward the palm (skill: auto_sign_pm)."""
    for s in ('L', 'R'):
        reset_all()
        _, n, _ = hand_frame(s)
        tip = 'Avatar_%sHandIndex4' % FULL[s]
        scores = []
        for d in (40, -40):
            reset_all()
            for k in (1, 2, 3):
                rl('CTRL_Avatar_HandIndex%d.%s' % (k, s), 'Z', d)
            vl.update()
            scores.append(wpos(tip).dot(n))
        CURL[s] = 1 if scores[0] > scores[1] else -1
    reset_all()
    print('CURL signs', CURL)


def fingers(s, j1, j2, j3, thumb=0, splay=0):
    """Curls the four fingers (degrees per joint, + toward the palm) and the thumb; `splay` fans them apart."""
    for i, finger in enumerate(('Index', 'Middle', 'Ring', 'Pinky')):
        for joint, deg in ((1, j1), (2, j2), (3, j3)):
            rl('CTRL_Avatar_Hand%s%d.%s' % (finger, joint, s), 'Z', deg * CURL[s])
        if splay:
            rl('CTRL_Avatar_Hand%s1.%s' % (finger, s), 'X', splay * (i - 1.5) / 1.5 * (1 if s == 'L' else -1))
    for joint in (2, 3):
        rl('CTRL_Avatar_HandThumb%d.%s' % (joint, s), 'Z', thumb * CURL[s])


def breathe(amount):
    """A slow breath: the chest rises a little (spine back by `amount` degrees, shared over the three bones)."""
    for bone in SPINE:
        rl(bone, 'X', -amount / 3)


# Poses ----------------------------------------------------------------------------------------------------------------

def saved_crouch():
    """Back from inside the mimic: crouched low, a hand on each knee, the head down (the floor is out of the arm's
    reach from this crouch: measured, the hand stopped 0.4 m above it)."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=-0.42, dy=0.10)
    for bone in SPINE:
        rl(bone, 'X', 14)
    rl('CTRL_Avatar_Head', 'X', 20)
    vl.update()
    for s, side in (('L', 1), ('R', -1)):
        knee = wpos('Avatar_%sLeg' % FULL[s])
        ik_hand(s, (knee.x + 0.02 * side, knee.y - 0.02, knee.z + 0.10), pole=(0.45 * side, 0.05, 0.75))
        turn_palm(s, (0, 0, -1))
        fingers(s, 30, 35, 25, 20)


def saved_half():
    """Halfway up: the knees still bent, the back straightening, the hands leaving the floor and the knee."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dz=-0.20, dy=0.05)
    for bone in SPINE:
        rl(bone, 'X', 8)
    rl('CTRL_Avatar_Head', 'X', 8)
    ik_hand('R', (-0.30, -0.18, 0.62), pole=(-0.45, 0.10, 0.95))
    ik_hand('L', (0.30, -0.16, 0.66), pole=(0.45, 0.10, 0.95))
    fingers('R', 15, 20, 15, 10)
    fingers('L', 15, 20, 15, 10)


def saved_stand(look=0.0, breath=0.0):
    """Standing, relieved: the chest up, the head lifted, turned `look` degrees (+ to his left)."""
    reset_all()
    breathe(4 + breath)
    rl('CTRL_Avatar_Shoulder.L', 'Z', 4)
    rl('CTRL_Avatar_Shoulder.R', 'Z', 4)
    rl('CTRL_Avatar_Head', 'X', -8)
    if look:
        rw('CTRL_Avatar_Head', 'Z', look)
    fingers('R', 10, 15, 10)
    fingers('L', 10, 15, 10)


def saved_dazed(lean=0.0, breath=0.0):
    """Standing but dazed (founder, 25 Nov: "le survivant devrait être montré comme étourdi ou dans le coltar"): knees
    a little bent, the back slumped, the head hanging and rolled to one side, the shoulders down, the whole body
    leaning `lean` (+ to his left) as he sways on his feet."""
    reset_all()
    move('CTRL_Avatar_UpperBody', dx=0.07 * lean, dz=-0.06)
    rw('CTRL_Avatar_UpperBody', 'Y', 8 * lean)
    for bone in SPINE:
        rl(bone, 'X', 3)
    breathe(2 + breath)
    rl('CTRL_Avatar_Shoulder.L', 'Z', -4)
    rl('CTRL_Avatar_Shoulder.R', 'Z', -4)
    rl('CTRL_Avatar_Head', 'X', 22)
    rw('CTRL_Avatar_Head', 'Y', 16 * lean)
    fingers('R', 15, 20, 15, 10)
    fingers('L', 15, 20, 15, 10)


def touch(s, breath=0.0):
    """A friend's hand on the shoulder of the hero at his side (+X for L, -X for R): the palm down on the shoulder
    top, the fingers draped over it, the head turned toward him, the body leaning a little his way."""
    reset_all()
    side = 1 if s == 'L' else -1
    breathe(breath)
    for bone in SPINE:
        rw(bone, 'Y', -2.0 * side)
    target = Vector((SHOULDER_TOP[0] * side, SHOULDER_TOP[1], SHOULDER_TOP[2]))
    ik_hand(s, target + Vector((-0.08 * side, 0, 0.02)), pole=(0.55 * side, 0.30, 1.05))
    turn_palm(s, (0, 0, -1))
    miss = solve_point(s, 'Avatar_%sHandMiddle1' % FULL[s], target)
    fingers(s, 20, 30, 20, 15)
    rw('CTRL_Avatar_Head', 'Z', 22 * side)
    rl('CTRL_Avatar_Head', 'X', 4)
    other = 'R' if s == 'L' else 'L'
    fingers(other, 10, 15, 10)
    return miss


def villain_low():
    """Hidden in the mimic: standing straight, the arms close, the head down; the legs hang (FK) from here on."""
    reset_all()
    hang_legs(0)
    rl('CTRL_Avatar_Head', 'X', 25)
    for bone in SPINE:
        rl(bone, 'X', 6)


def hang_legs(lift):
    """Legs in FK, hanging a little bent, the toes pointing down: levitating. `lift` raises the body."""
    ub = arm.pose.bones['CTRL_Avatar_UpperBody']
    ub['FK > IK Leg L'] = 0.0
    ub['FK > IK Leg R'] = 0.0
    if lift:
        move('CTRL_Avatar_UpperBody', dz=lift)
    for s in ('L', 'R'):
        rl('CTRL_FK_Avatar_Leg.' + s, 'X', 12 * LEG_SIGN[s])
        rl('CTRL_FK_Avatar_Foot.' + s, 'X', 30 * FOOT_SIGN[s])


def villain_rising(t):
    """Rising out of the mimic, `t` from 0 to 1: the body goes up, the arms open."""
    reset_all()
    hang_legs(RISE * t)
    rl('CTRL_Avatar_Head', 'X', 25 - 20 * t)
    w = 0.30 + 0.45 * t
    ik_hand('L', (w, -0.10 - 0.05 * t, 0.95 + RISE * t + 0.45 * t), pole=(0.55, 0.35, 1.10 + RISE * t))
    ik_hand('R', (-w, -0.10 - 0.05 * t, 0.95 + RISE * t + 0.45 * t), pole=(-0.55, 0.35, 1.10 + RISE * t))
    fingers('L', 10 * t, 40 * t, 35 * t, 15 * t, splay=10 * t)
    fingers('R', 10 * t, 40 * t, 35 * t, 15 * t, splay=10 * t)


def villain_hold(flex=0.0, breath=0.0):
    """In the air above the mimic: arms spread wide and a little forward, the palms toward the camera, the fingers
    hooked like claws and fanned, the chest out, the chin down: a villain's pose."""
    reset_all()
    hang_legs(RISE)
    breathe(6 + breath)
    rl('CTRL_Avatar_Shoulder.L', 'Z', -6)
    rl('CTRL_Avatar_Shoulder.R', 'Z', -6)
    rl('CTRL_Avatar_Head', 'X', 14)
    for s, side in (('L', 1), ('R', -1)):
        # Hands out to the sides and forward, a little above the shoulders, the elbows bent down: not a T.
        ik_hand(s, (0.60 * side, -0.34, 1.64 + RISE + 0.02 * flex), pole=(0.42 * side, 0.30, 0.95 + RISE))
        turn_palm(s, (0, -1, 0.25))
        fingers(s, 20 + 5 * flex, 70 + 8 * flex, 60 + 8 * flex, 40, splay=18)


LEG_SIGN = {'L': 1, 'R': 1}
FOOT_SIGN = {'L': 1, 'R': 1}


def auto_leg_signs():
    """+1 or -1: the sign of a local X rotation that bends the FK knee backward (the foot goes back, +Y) and points
    the foot down (the toe goes down)."""
    for s in ('L', 'R'):
        full = FULL[s]
        reset_all()
        arm.pose.bones['CTRL_Avatar_UpperBody']['FK > IK Leg ' + s] = 0.0
        vl.update()
        before = wpos('Avatar_%sFoot' % full).y
        rl('CTRL_FK_Avatar_Leg.' + s, 'X', 20)
        vl.update()
        LEG_SIGN[s] = 1 if wpos('Avatar_%sFoot' % full).y > before else -1
        reset_all()
        arm.pose.bones['CTRL_Avatar_UpperBody']['FK > IK Leg ' + s] = 0.0
        vl.update()
        before = wpos('Avatar_%sToeBase' % full).z
        rl('CTRL_FK_Avatar_Foot.' + s, 'X', 20)
        vl.update()
        FOOT_SIGN[s] = 1 if wpos('Avatar_%sToeBase' % full).z < before else -1
    reset_all()
    print('LEG signs', LEG_SIGN, 'FOOT signs', FOOT_SIGN)


def eyes_world():
    """The two eyes' points in the current pose: the idle face points moved with the head bone."""
    vl.update()
    pb = arm.pose.bones['Avatar_Head']
    M = arm.matrix_world @ pb.matrix
    rest = arm.matrix_world @ pb.bone.matrix_local
    out = []
    for x in (EYE_REST[0], -EYE_REST[0]):
        out.append(M @ (rest.inverted() @ Vector((x, EYE_REST[1], EYE_REST[2]))))
    return out


# Keys and clips -------------------------------------------------------------------------------------------------------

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


def r3(v):
    return [round(x, 3) for x in v]


def report(tag):
    vl.update()
    print('POSE', tag, 'hips', r3(wpos('Avatar_Hips')), 'head', r3(wpos('Avatar_Head')), 'handL', r3(wpos('Avatar_LeftHand')),
          'handR', r3(wpos('Avatar_RightHand')), 'toeL z', round(wpos('Avatar_LeftToeBase').z, 3), 'toeR z',
          round(wpos('Avatar_RightToeBase').z, 3))


# Each clip: (name, last frame, [(frame, tag, pose builder)]) at 30 fps. The first frame also keys every deform bone
# (no channel left open); the hold to the end breathes every 90 frames.
def saved_keys():
    # Up in two seconds (was 2.6), then dazed to the end, swaying unevenly (founder, 25 Nov).
    keys = [(1, 'crouch', saved_crouch), (20, 'crouch_hold', saved_crouch), (42, 'half', saved_half), (62, 'dazed', lambda: saved_dazed())]
    sways = (0.8, -1.0, 0.5, -0.8, 1.0, -0.6, 0.9, -1.0, 0.4)
    f, i = 100, 0
    while f < 870:
        keys.append((f, 'sway', (lambda ll, bb: lambda: saved_dazed(lean=ll, breath=bb))(sways[i % len(sways)], 1.0 if i % 2 else -1.0)))
        f, i = f + 38 + (i % 3) * 6, i + 1
    keys.append((870, 'end', lambda: saved_dazed()))
    return keys


def touch_keys(s):
    keys = [(1, 'idle', reset_all), (8, 'idle_hold', reset_all), (32, 'reach', lambda: touch(s))]
    f, b = 120, 1.5
    while f < 870:
        keys.append((f, 'breath', (lambda bb: lambda: touch(s, breath=bb))(b)))
        f, b = f + 90, -b
    keys.append((870, 'end', lambda: touch(s)))
    return keys


def villain_keys():
    keys = [(1, 'low', villain_low), (10, 'low_hold', villain_low), (25, 'rise_a', lambda: villain_rising(0.35)),
            (40, 'rise_b', lambda: villain_rising(0.8)), (52, 'rise_c', lambda: villain_rising(1.0)), (64, 'hold', lambda: villain_hold())]
    f, k = 150, 1.0
    while f < 720:
        keys.append((f, 'flex', (lambda kk: lambda: villain_hold(flex=kk, breath=kk))(k)))
        f, k = f + 90, -k
    # Held past the end screen's 25 s (26 Nov: at 720 frames the clip ended a quarter of a second before the screen,
    # the copy fell back to its idle pose inside the mimic and its eyes stayed in the air).
    keys.append((870, 'end', lambda: villain_hold()))
    return keys


capture_base()
auto_curl_signs()
auto_leg_signs()

# Every clip runs 870 frames, 29 s: past the end screen's 25 s whenever it starts in it (26 Nov: the saved hero's ended
# 0.7 s before the screen, the friends' 3 s before, the villain's a quarter of a second: each copy fell back to idle).
CLIPS = [('saved', 870, saved_keys()), ('touch_R', 870, touch_keys('R')), ('touch_L', 870, touch_keys('L')), ('villain', 870, villain_keys())]
ACTIONS = {}
for name, last, keys in CLIPS:
    act = new_action(name)
    ACTIONS[name] = (act, last)
    for frame, tag, build in keys:
        build()
        if tag in ('reach', 'end') and name.startswith('touch'):
            vl.update()
            target = Vector((SHOULDER_TOP[0] * (1 if name == 'touch_L' else -1), SHOULDER_TOP[1], SHOULDER_TOP[2]))
            miss = (target - wpos('Avatar_%sHandMiddle1' % ('Left' if name == 'touch_L' else 'Right'))).length
            print('TOUCH', name, tag, 'knuckle miss %.3f m' % miss)
        if tag in ('hold', 'end') and name == 'villain':
            eyes = eyes_world()
            print('EYES', tag, r3(eyes[0]), r3(eyes[1]))
        report('%s/%s@%d' % (name, tag, frame))
        key_all(frame, deform=(frame == 1 or frame == last))

if STAGE in ('pose', 'all'):
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = scene.render.resolution_y = 360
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
    views = {'front': (0, -4.2, 1.6), 'three': (-2.9, -3.0, 2.1), 'side': (-4.2, 0, 1.6)}
    shots = {'saved': (42, 62, 100, 144), 'touch_R': (32,), 'touch_L': (32,), 'villain': (64,)}
    for name, (act, last) in ACTIONS.items():
        arm.animation_data.action = act
        arm.animation_data.action_slot = act.slots[0]
        for frame in shots[name]:
            for view, loc in views.items():
                target = Vector((0, 0, 1.0 + (RISE if name == 'villain' and frame >= 40 else 0)))
                cam.location = Vector(loc) + Vector((0, 0, target.z - 1.0))
                cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
                scene.frame_set(frame)
                scene.render.filepath = os.path.join(SHOTS, '%s_%03d_%s.png' % (name, frame, view))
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
    for name, (act, last) in ACTIONS.items():
        arm.animation_data.action = act
        arm.animation_data.action_slot = act.slots[0]
        scene.frame_start = 1
        scene.frame_end = last
        scene.frame_set(1)
        path = os.path.join(OUT, '%s_emote.glb' % name)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_def_bones=True,
                                  export_force_sampling=True, export_frame_step=1, export_frame_range=True,
                                  export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
                                  export_anim_slide_to_zero=True, export_apply=False, export_materials='NONE',
                                  export_cameras=False, export_lights=False, export_yup=True)
        print('EXPORTED', path, os.path.getsize(path))
