"""Builds how each class holds its weapon: the upper-body clips and the weapon's place in the hand, from one scene
that holds the official avatar rig and the game's own weapon models (founder, 27 Nov 2026: "améliorer le placement du
bâton dans la main du bulwark, il le tient pas bien, le bâton est au mauvais endroit et pas bien rotaté, d'ailleurs
quand on se déplace le bâton traverse la tête... le pistolet dans la main du medic est mal mis, et les mains du
shooter sur l'arme sont pas encore parfaites... fais les choses bien de manière méticuleuse").

What was wrong, seen in the Explorer on 27 Nov (docs/state.md): the weapons hung on the hand anchor with offsets set
by eye, and the Bulwark and the Medic had no hold pose, so the avatar's own idle and run played under them: an open
hand, the maul sticking out of the wrist, rising through the helmet at each stride, the pistol hanging past the
fingertips. The Shooter had a pose, built around a grey box, and the gun was then turned in the game by eye.

The method here is the one animation tools use for a held object: the weapon first, the hands after.
1. A grip is a line through the weapon's handle. The fist's own line (through the hollow of the curled fingers,
   along the knuckles, toward the thumb) is measured on the rig and its hand mesh; laying one on the other gives the
   weapon's place in the hand, once, whatever the pose (weapon_twin.py turns it into the scene's Transform).
2. A pose says where the weapon is in the world (its grip point, where it points). The hand that holds it follows
   by inverse kinematics, and a second hand goes to its own line on the weapon the same way.
3. The fingers close on the handle one joint at a time until each phalanx touches it.
The renders show the rig with the weapon exactly where the game will draw it.

The Bulwark's and the Medic's holds are not one frozen pose (founder, the same day, of a first build that was:
"t'as juste figé les armes du medic et du bulwark quand ils courent, c'est juste feignant"). An upper-body clip
replaces the avatar's whole upper body, so each hold is the avatar's own idle, walk, jog or run (native_gait.py:
the Explorer's own clips, bone for bone) with the weapon arm alone redone: the chest, the head and the free arm move
as they always do, and the armed fist rides the chest, swings a share of what that arm would have swung, and lets
the weapon lag behind it. Each loop is as long as the avatar's own stride and starts where the left foot passes the
right one going forward, so the game can start it on that same step of the legs (src/client/gait.ts).

Run headless with Blender 5.x on Avatar_File.blend (the Decentraland Tools add-on's assets), from the scene root:
  Blender --background Avatar_File.blend --python tools/emotes/build-weapon-holds.py -- look <shots dir>
  Blender --background Avatar_File.blend --python tools/emotes/build-weapon-holds.py -- all <shots dir> assets/animations
`look` renders every pose and prints the scene values (WEAPON_HOLD in src/shared/config.ts); `all` also exports
the clips. Blender world: Z up, the avatar faces -Y, its left is +X. Metres.
"""
import bpy, math, os, re, sys

from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from native_gait import NativeGaits  # noqa: E402
from weapon_twin import bone_frame, in_scene, trs, euler_y  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['look', '/tmp']
STAGE, SHOTS = ARGS[0], ARGS[1]
OUT = ARGS[2] if len(ARGS) > 2 else SHOTS
ONLY = ARGS[3].split(',') if len(ARGS) > 3 else None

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
SIDE = {'R': 'Right', 'L': 'Left'}
FINGERS = ('Index', 'Middle', 'Ring', 'Pinky')
UP = Vector((0, 0, 1))
FORWARD = Vector((0, -1, 0))


# ---------------------------------------------------------------- the rig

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


def head_of(name):
    return arm.matrix_world @ arm.pose.bones[name].head


def rl(name, axis, deg):
    """Turns a control about one of its own axes."""
    if isinstance(axis, str):
        axis = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]
    pb = arm.pose.bones[name]
    q = Quaternion(axis, math.radians(deg))
    if pb.rotation_mode == 'QUATERNION':
        pb.rotation_quaternion = pb.rotation_quaternion @ q
    else:
        pb.rotation_euler = (pb.rotation_euler.to_quaternion() @ q).to_euler(pb.rotation_mode)


def rw(name, axis, deg):
    """Turns a control about a world axis."""
    if isinstance(axis, str):
        axis = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]
    vl.update()
    pb = arm.pose.bones[name]
    frame = (arm.matrix_world @ pb.matrix).to_3x3().normalized()
    rl(name, frame.inverted() @ Vector(axis), deg)


def set_world(name, world):
    """Puts a control at a world frame (rotation and place)."""
    local = arm.matrix_world.inverted() @ world
    target = local.to_3x3().normalized().to_4x4()
    target.translation = local.translation
    arm.pose.bones[name].matrix = target
    vl.update()


def rigid(matrix):
    out = matrix.to_3x3().normalized().to_4x4()
    out.translation = matrix.translation
    return out


def frame_of(forward, axis, origin):
    """A frame from the direction the fingers reach (`forward`) and the line the fist closes on (`axis`, toward the
    thumb): columns forward, axis x forward, axis."""
    a = Vector(axis).normalized()
    f = Vector(forward)
    f = (f - a * f.dot(a)).normalized()
    n = a.cross(f)
    m = Matrix((f, n, a)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


# ---------------------------------------------------------------- the hand, measured

class Hand:
    """One hand's fist, measured on the rig in the starting pose: the line its curled fingers close on."""

    def __init__(self, side):
        self.side = side
        self.bone = 'Avatar_%sHand' % SIDE[side]
        vl.update()
        frame = bone_frame(arm, self.bone)
        inv = frame.inverted()
        knuckles = {f: inv @ head_of('Avatar_%sHand%s1' % (SIDE[side], f)) for f in FINGERS}
        self.axis = (knuckles['Index'] - knuckles['Pinky']).normalized()
        self.forward = Vector((0, 1, 0))
        self.forward = (self.forward - self.axis * self.forward.dot(self.axis)).normalized()
        self.middle = sum(knuckles.values(), Vector()) / 4
        # The palm's side: where a fingertip goes when the finger curls.
        tip = 'Avatar_%sHandMiddle4' % SIDE[side]
        before = inv @ head_of(tip)
        ctrl = 'CTRL_Avatar_HandMiddle1.%s' % side
        keep = arm.pose.bones[ctrl].rotation_quaternion.copy()
        rl(ctrl, 'Z', 40)
        vl.update()
        moved = inv @ head_of(tip) - before
        arm.pose.bones[ctrl].rotation_quaternion = keep
        vl.update()
        self.palm = Vector((1 if moved.x > 0 else -1, 0, 0))
        # The hand's skin, in the hand's frame: how far the palm stands from the bones, and how thick a finger is.
        mesh_obj = bpy.data.objects['ShapeB_Hands_BaseMesh']
        deps = bpy.context.evaluated_depsgraph_get()
        shaped = mesh_obj.evaluated_get(deps)
        mesh = shaped.to_mesh()
        to_hand = inv @ shaped.matrix_world
        self.skin = [to_hand @ v.co for v in mesh.vertices]
        group = mesh_obj.vertex_groups.get('Avatar_%sHandMiddle2' % SIDE[side])
        a = inv @ head_of('Avatar_%sHandMiddle2' % SIDE[side])
        b = inv @ head_of('Avatar_%sHandMiddle3' % SIDE[side])
        along = (b - a).normalized()
        radii = []
        for v in mesh.vertices:
            weight = next((g.weight for g in v.groups if g.group == group.index), 0) if group else 0
            if weight > 0.6:
                p = to_hand @ v.co - a
                radii.append((p - along * p.dot(along)).length)
        shaped.to_mesh_clear()
        radii.sort()
        self.finger = radii[len(radii) // 2] if radii else 0.011
        # The control that carries the hand under inverse kinematics: the hand bone copies its whole transform
        # (the rig's COPY_TRANSFORMS constraint on Avatar_RightHand, its weight driven by 'FK > IK Arm').
        self.ik = 'CTRL_IK_Avatar_Hand.%s' % side

    def palm_depth(self, along_forward):
        """How far the palm's skin stands from the hand bone's plane, across the hand's width at that distance from
        the wrist."""
        depths = []
        for p in self.skin:
            if abs(p.dot(self.forward) - along_forward) < 0.012 and abs((p - self.middle).dot(self.axis)) < 0.03:
                depths.append(p.dot(self.palm))
        depths.sort()
        return depths[int(len(depths) * 0.9)] if depths else 0.012

    def fist(self, radius, back=0.018):
        """The frame of the line a handle of that radius lies on in this hand: against the palm, `back` metres short
        of the knuckles toward the wrist."""
        along = self.middle.dot(self.forward) - back
        depth = self.palm_depth(along) + radius
        centre = self.middle + self.forward * (along - self.middle.dot(self.forward)) + self.palm * (depth - self.middle.dot(self.palm))
        return frame_of(self.forward, self.axis, centre)

    def frame(self):
        return bone_frame(arm, self.bone)

    def reach(self, target, pole):
        """Carries the hand bone to a world frame by inverse kinematics; returns how far the arm stays from it
        (metres at the wrist, degrees)."""
        arm.pose.bones['CTRL_Avatar_UpperBody']['FK > IK Arm ' + self.side] = 1.0
        vl.update()
        if pole is not None:
            pc = arm.pose.bones['CTRL_IK_Avatar_Elbow.%s' % self.side]
            world = rigid(arm.matrix_world @ pc.matrix)
            world.translation = Vector(pole)
            set_world(pc.name, world)
        wanted = target.copy()
        for _ in range(3):
            set_world(self.ik, wanted)
            miss = target.translation - self.frame().translation
            wanted.translation += miss
        got = self.frame()
        angle = math.degrees((got.to_3x3().inverted() @ target.to_3x3()).to_quaternion().angle)
        # The hand bone goes to its control whatever the arm does: an arm too short shows as a gap at the wrist,
        # between the forearm's end and the hand.
        forearm = arm.pose.bones['Avatar_%sForeArm' % SIDE[self.side]]
        upper = arm.pose.bones['Avatar_%sArm' % SIDE[self.side]]
        wrist_gap = (arm.matrix_world @ forearm.tail - got.translation).length
        # How much of the arm's length the reach uses (1: fully stretched).
        self.stretch = (got.translation - arm.matrix_world @ upper.head).length / ((upper.bone.length + forearm.bone.length) * 0.01)
        return max((target.translation - got.translation).length, wrist_gap), angle


def segment_to_line(a, b, point, direction):
    best = 1e9
    for k in range(9):
        v = a.lerp(b, k / 8) - point
        best = min(best, (v - direction * v.dot(direction)).length)
    return best


def close_fingers(hand, point, direction, radius, fingers=FINGERS, limits=(95, 105, 85), trigger=None):
    """Curls each finger of `hand` around the line (point, direction, world) until each phalanx touches a handle of
    `radius`: a joint turns until the segment it carries comes within radius + the finger's own half thickness of the
    line. Returns the controls' rotations, to lay on any pose. `trigger`: a fixed curl for the index."""
    reach = radius + hand.finger
    found = {}
    for finger in fingers:
        for joint in (1, 2, 3):
            ctrl = arm.pose.bones['CTRL_Avatar_Hand%s%d.%s' % (finger, joint, hand.side)]
            a = 'Avatar_%sHand%s%d' % (SIDE[hand.side], finger, joint)
            b = 'Avatar_%sHand%s%d' % (SIDE[hand.side], finger, joint + 1)
            start = ctrl.rotation_quaternion.copy()

            def gap(deg):
                ctrl.rotation_quaternion = start @ Quaternion((0, 0, 1), math.radians(deg))
                vl.update()
                return segment_to_line(head_of(a), head_of(b), point, direction) - reach

            if trigger is not None and finger == 'Index':
                gap(trigger[joint - 1])
            else:
                low, high = 0.0, None
                for deg in range(0, limits[joint - 1] + 1, 5):
                    if gap(deg) <= 0:
                        high = float(deg)
                        break
                    low = float(deg)
                if high is None:
                    gap(limits[joint - 1])
                elif high > 0:
                    for _ in range(12):
                        mid = (low + high) / 2
                        if gap(mid) <= 0:
                            high = mid
                        else:
                            low = mid
                    gap(low)
            found[ctrl.name] = ctrl.rotation_quaternion.copy()
    return found


def thumb_pose(hand, across, bend):
    """The thumb laid over the handle: swung across the palm on its first bone, bent on the two others."""
    first = arm.pose.bones['CTRL_Avatar_HandThumb1.%s' % hand.side]
    tip = 'Avatar_%sHandThumb4' % SIDE[hand.side]
    inv = hand.frame().inverted()
    start = first.rotation_quaternion.copy()
    best = None
    for sign in (1, -1):
        first.rotation_quaternion = start @ Quaternion((1, 0, 0), math.radians(sign * across))
        vl.update()
        toward_palm = (inv @ head_of(tip)).dot(hand.palm)
        if best is None or toward_palm > best[0]:
            best = (toward_palm, first.rotation_quaternion.copy())
    first.rotation_quaternion = best[1]
    found = {first.name: best[1].copy()}
    for joint, deg in zip((2, 3), bend):
        ctrl = arm.pose.bones['CTRL_Avatar_HandThumb%d.%s' % (joint, hand.side)]
        rl(ctrl.name, 'Z', deg)
        found[ctrl.name] = ctrl.rotation_quaternion.copy()
    vl.update()
    return found


def lay(rotations):
    for name, q in rotations.items():
        arm.pose.bones[name].rotation_quaternion = q.copy()
    vl.update()


# ---------------------------------------------------------------- the weapons

def load(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, path))
    obj = [o for o in bpy.data.objects if o not in before][0]
    obj.name = name
    return obj, obj.matrix_world.copy()


class Weapon:
    """A weapon model and the lines hands close on, in the model's own space (Blender axes, the file's units)."""

    def __init__(self, name, path, scale):
        self.name, self.path, self.scale = name, path, scale
        self.obj, self.node = load(path, name)
        self.in_hand = None

    def line(self, point, axis, forward):
        return frame_of(forward, axis, point)

    def hold(self, hand, grip, radius, back=0.018):
        """Lays the weapon's grip line on the hand's fist line: the weapon's frame in the hand bone's."""
        self.radius = radius
        self.grip = grip
        self.fist = hand.fist(radius, back)
        self.in_hand = self.fist @ Matrix.Scale(self.scale, 4) @ grip.inverted()
        return self.in_hand

    def world_for(self, grip_at, point_axis, axis_to, up_axis, up_to):
        """The model's world frame with its grip point at `grip_at`, its `point_axis` along `axis_to` and its
        `up_axis` as near `up_to` as that allows."""
        a = Vector(axis_to).normalized()
        u = Vector(up_to)
        u = (u - a * u.dot(a)).normalized()
        pa, ua = Vector(point_axis).normalized(), Vector(up_axis)
        ua = (ua - pa * ua.dot(pa)).normalized()
        world = Matrix((a, u, a.cross(u))).transposed() @ Matrix((pa, ua, pa.cross(ua))).transposed().inverted()
        out = world.to_4x4() @ Matrix.Scale(self.scale, 4)
        out.translation = Vector(grip_at) - out.to_3x3() @ self.grip.translation
        return out

    def hand_target(self, world):
        """Where the holding hand's bone must be for the model to stand at `world`."""
        return rigid(world @ self.in_hand.inverted())

    def follow(self, hand):
        """Puts the model where the game draws it: on the hand bone, at its place in the hand."""
        vl.update()
        self.obj.matrix_world = hand.frame() @ self.in_hand @ self.node
        vl.update()
        return hand.frame() @ self.in_hand

    def point(self, world, p):
        return world @ Vector(p)


# ---------------------------------------------------------------- keys, clips, renders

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


def use(action):
    arm.animation_data.action = action
    arm.animation_data.action_slot = action.slots[0]


CAM = None


def setup_render():
    global CAM
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = scene.render.resolution_y = 520
    scene.render.image_settings.file_format = 'PNG'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'MATERIAL'
    for o in bpy.data.objects:
        if o.name.startswith('ShapeA') or o.name.startswith('WGT') or o.name in ('Animation_Area_Reference', 'Root_Animation_Area', 'Knee', 'Armature_Prop'):
            o.hide_render = True
    CAM = bpy.data.objects.new('AuthorCam', bpy.data.cameras.new('AuthorCam'))
    scene.collection.objects.link(CAM)
    scene.camera = CAM


def shot(path, loc, target, lens=50):
    CAM.data.lens = lens
    CAM.location = loc
    CAM.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


BODY_VIEWS = {
    'front': ((0.0, -3.0, 1.35), (0, -0.1, 1.1)),
    'right': ((-3.0, -0.2, 1.35), (0, -0.2, 1.1)),
    'back': ((0.5, 3.0, 1.9), (0, -0.1, 1.15)),
    'top': ((0, -0.3, 4.2), (0, -0.3, 1.2)),
}


def look(tag, hands, weapons):
    """Renders the pose of the moment: the body from four sides, then each given hand close up from four."""
    if arm.animation_data and arm.animation_data.action and STAGE == 'look-pose':
        arm.animation_data.action = None
    for o in WEAPONS.values():
        o.obj.hide_render = o not in weapons
    for view, (loc, target) in BODY_VIEWS.items():
        shot(os.path.join(SHOTS, '%s_%s.png' % (tag, view)), loc, target)
    for hand in hands:
        frame = hand.frame()
        centre = frame @ Vector((hand.palm.x * 0.03, 0.08, 0))
        for view, offset in (('palm', hand.palm * 0.55), ('thumb', Vector((0, 0, 0.55))), ('back', hand.palm * -0.55), ('tips', Vector((0, 0.55, 0)) + hand.palm * 0.15)):
            eye = frame @ (Vector((hand.palm.x * 0.03, 0.08, 0)) + offset)
            shot(os.path.join(SHOTS, '%s_hand%s_%s.png' % (tag, hand.side, view)), eye, centre, lens=60)


def export_clip(action, last, name):
    use(action)
    scene.frame_start, scene.frame_end = 1, last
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


def r3(v):
    return [round(x, 4) for x in v]


def clearance(a, b, centre):
    """The least distance from the segment a-b to a point."""
    d = b - a
    t = max(0.0, min(1.0, (Vector(centre) - a).dot(d) / d.dot(d)))
    return (a + d * t - Vector(centre)).length


# ---------------------------------------------------------------- the avatar's own gaits

GAITS = NativeGaits()
FREE = re.compile(r'Avatar_(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot|ToeBase)$')
FINGER = re.compile(r'Avatar_(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$')
HIPS_IN_CTRL = None


def control_of(name):
    """The control that carries a deform bone when arms and legs are in forward kinematics."""
    if name == 'Avatar_Hips':
        return 'CTRL_Avatar_Hips'
    if name in ('Avatar_Spine', 'Avatar_Spine1', 'Avatar_Spine2'):
        return 'CTRL_FK_' + name
    if name in ('Avatar_Neck', 'Avatar_Head'):
        return 'CTRL_' + name
    m = FREE.match(name)
    if m:
        side = m.group(1)[0]
        return ('CTRL_Avatar_Shoulder.%s' if m.group(2) == 'Shoulder' else 'CTRL_FK_Avatar_' + m.group(2) + '.%s') % side
    m = FINGER.match(name)
    if m:
        return 'CTRL_Avatar_Hand%s%s.%s' % (m.group(2), m.group(3), m.group(1)[0])
    return None


def native_pose(clip, key, keep_right_arm=False):
    """Puts the rig in the avatar's own pose at a key of one of its clips, every bone but the right arm's (the
    weapon's), and returns the bones' frames."""
    global HIPS_IN_CTRL
    reset_all()
    body = arm.pose.bones['CTRL_Avatar_UpperBody']
    for prop in ('FK > IK Leg L', 'FK > IK Leg R', 'FK > IK Arm L', 'FK > IK Arm R'):
        body[prop] = 0.0
    body.location = body.location
    vl.update()
    if HIPS_IN_CTRL is None:
        ctrl = rigid(arm.matrix_world @ arm.pose.bones['CTRL_Avatar_Hips'].matrix)
        HIPS_IN_CTRL = ctrl.inverted() @ bone_frame(arm, 'Avatar_Hips')
    frames = GAITS.frames(clip, key)
    for name in GAITS.order:
        ctrl = control_of(name)
        if ctrl is None or (not keep_right_arm and name.startswith('Avatar_Right') and ('Arm' in name or 'Hand' in name)):
            continue
        set_world(ctrl, frames[name] @ HIPS_IN_CTRL.inverted() if name == 'Avatar_Hips' else frames[name])
    return frames


def stride_start(clip):
    """The key at which the left foot passes the right one going forward, and the feet's gap (left ahead of right,
    metres) at every key from there: where a moving clip starts, so the game can start it on that step."""
    count = GAITS.keys(clip)
    gap = []
    for key in range(count):
        frames = GAITS.frames(clip, key)
        gap.append(-(frames['Avatar_LeftFoot'].translation.y - frames['Avatar_RightFoot'].translation.y))
    start = next((k for k in range(count) if gap[k - 1] < 0 <= gap[k]), 0)
    return start, [round(gap[(start + k) % count], 3) for k in range(count)]


class Carry:
    """A weapon carried through one of the avatar's own clips. `grip_at`, `axis_to` and `up_to` say where the weapon
    stands against the idle's first key (its grip point, where its `point_axis` goes, what its `up_axis` leans to);
    the fist keeps that place against the chest, adds `swing` of what the right hand does in the clip (to the side,
    ahead, up), the weapon turns `follow` of the way with the chest and tips back `lag` radians for each metre the
    fist is ahead of its middle place."""

    def __init__(self, weapon, grip_at, point_axis, axis_to, up_axis, up_to, pole, swing=(0.15, 0.3, 0.3), follow=0.4, lag=1.2):
        self.weapon, self.point_axis, self.up_axis = weapon, point_axis, up_axis
        self.axis_to, self.up_to = Vector(axis_to).normalized(), Vector(up_to)
        self.swing, self.follow, self.lag = swing, follow, lag
        base = GAITS.frames('idle', 0)
        self.chest = base['Avatar_Spine2'].copy()
        self.offset = Vector(grip_at) - self.chest.translation
        self.pole = Vector(pole) - self.chest.translation
        self.hand = {}

    def hand_swing(self, clip, key):
        """The right hand's place against the chest at that key of the avatar's own clip, less its middle place."""
        if clip not in self.hand:
            places = []
            for k in range(GAITS.keys(clip)):
                frames = GAITS.frames(clip, k)
                places.append(frames['Avatar_RightHand'].translation - frames['Avatar_Spine2'].translation)
            middle = sum(places, Vector()) / len(places)
            self.hand[clip] = [p - middle for p in places]
        return self.hand[clip][key]

    def pose(self, clip, key):
        frames = native_pose(clip, key)
        chest = frames['Avatar_Spine2']
        turn = (chest.to_3x3() @ self.chest.to_3x3().inverted()).to_quaternion()
        sway = Quaternion().slerp(turn, self.follow)
        swing = self.hand_swing(clip, key)
        grip = chest.translation + self.offset + Vector((swing.x * self.swing[0], swing.y * self.swing[1], swing.z * self.swing[2]))
        tip = sway @ Quaternion((1, 0, 0), self.lag * swing.y)
        world = self.weapon.world_for(grip, self.point_axis, tip @ self.axis_to, self.up_axis, tip @ self.up_to)
        miss = RIGHT.reach(self.weapon.hand_target(world), chest.translation + self.pole)
        lay(FISTS[self.weapon.name])
        return self.weapon.follow(RIGHT), miss


def carry_clips(tag, carry, check=None):
    """The four loops of a carried weapon, each as long as the avatar's own stride: frame 1 is the stride's start
    key, the last frame is frame 1 again. Returns (action, last frame, file name) for each."""
    out = []
    for clip in ('idle', 'walk', 'jog', 'run'):
        count = GAITS.keys(clip)
        start, gap = (0, None) if clip == 'idle' else stride_start(clip)
        action = new_action('%s%s' % (tag.title(), clip.title()))
        worst_reach, worst_miss, nearest = 0.0, 0.0, 9.0
        for step in range(count + 1):
            world, miss = carry.pose(clip, (start + step) % count)
            key_all(step + 1, deform=step in (0, count))
            worst_reach, worst_miss = max(worst_reach, RIGHT.stretch), max(worst_miss, miss[0])
            if check:
                nearest = min(nearest, check(world))
        print('CLIP %s %s: %d frames (%.3f s), starts at the clip\'s key %d; arm at most at %.0f%% of its length, off its target by %.1f mm%s' % (
            tag, clip, count, count / 30, start, worst_reach * 100, worst_miss * 1000, ', nearest to the helmet\'s middle %.2f m' % nearest if check else ''))
        if gap:
            print('   feet gap from there (left ahead of right, m):', gap)
        out.append((action, count + 1, '%s_%s_emote.glb' % (tag, clip)))
    return out


def film(tag, carry, clip, weapon, views=('front', 'right', 'back')):
    """Six keys of a loop, side by side, from each view."""
    # A render reads the active action again and would put its keys back over the pose of the moment.
    arm.animation_data.action = None
    count = GAITS.keys(clip)
    start = 0 if clip == 'idle' else stride_start(clip)[0]
    for o in WEAPONS.values():
        o.obj.hide_render = o is not weapon
    for index in range(6):
        carry.pose(clip, (start + index * count // 6) % count)
        for view in views:
            shot(os.path.join(SHOTS, '%s_%s_%s_%d.png' % (tag, clip, view, index)), *BODY_VIEWS[view])


# ---------------------------------------------------------------- the three classes

capture_base()
arm.animation_data.action = None
reset_all()
RIGHT, LEFT = Hand('R'), Hand('L')
print('HAND R axis', r3(RIGHT.axis), 'palm', r3(RIGHT.palm), 'finger half thickness', round(RIGHT.finger, 4), 'knuckles', r3(RIGHT.middle))
print('HAND L axis', r3(LEFT.axis), 'palm', r3(LEFT.palm), 'finger half thickness', round(LEFT.finger, 4), 'knuckles', r3(LEFT.middle))

MAUL = Weapon('maul', 'assets/Models/weapons/shock_maul.glb', 1.0)
PISTOL = Weapon('pistol', 'assets/Models/blaster-kit/blaster-q.glb', 0.4)
RIFLE = Weapon('rifle', 'assets/Models/blaster-kit/blaster-g.glb', 0.9)
WEAPONS = {'maul': MAUL, 'pistol': PISTOL, 'rifle': RIFLE}

# The maul (tools/base-kit/build-shock-maul.py): along its +Z from the pommel, its grip between the pommel (to 0.06)
# and the guard (from 0.184), 0.032 in radius; the head's wide faces along its X, turned the way the knuckles face.
MAUL.hold(RIGHT, MAUL.line((0, 0, 0.122), (0, 0, 1), (1, 0, 0)), 0.032)
# Kenney's blasters (their barrel along +Y once in Blender, their top +Z): the handle is a slanted bar, 16 degrees
# off the upright, 0.085 by 0.07 across in the file. The hand sits with its index at the trigger guard.
HANDLE_AXIS = Vector((0, 0.281, 0.960))
HANDLE_FORWARD = Vector((0, 0.960, -0.281))
PISTOL.hold(RIGHT, PISTOL.line((0, -0.290, -0.129), HANDLE_AXIS, HANDLE_FORWARD), 0.0155, back=0.012)
RIFLE.hold(RIGHT, RIFLE.line((0, -0.267, -0.092), HANDLE_AXIS, HANDLE_FORWARD), 0.034)
# The carbine's second line, for the left hand: under the body's block ahead of the trigger (0.14 long from -0.06,
# its underside 0.08 under the origin), the hand's fingers reaching across to the gun's right, its thumb forward.
RIFLE_FORE = RIFLE.line((0, 0.0, -0.035), (0, 1, 0), (1, 0, 0))
RIFLE_FORE_RADIUS = 0.045

# The fingers, closed once per weapon on its handle, with the hand where it hangs.
FISTS = {}
for weapon, trigger in ((MAUL, None), (PISTOL, (28, 38, 22)), (RIFLE, (25, 40, 25))):
    reset_all()
    world = weapon.follow(RIGHT)
    line = world @ weapon.grip
    fingers = close_fingers(RIGHT, line.translation, (line.to_3x3() @ Vector((0, 0, 1))).normalized(), weapon.radius, trigger=trigger)
    fingers.update(thumb_pose(RIGHT, 32, (22, 30)))
    FISTS[weapon.name] = fingers
reset_all()


def spine(lean=0.0, turn=0.0, side=0.0):
    for bone in ('CTRL_FK_Avatar_Spine', 'CTRL_FK_Avatar_Spine1', 'CTRL_FK_Avatar_Spine2'):
        if lean:
            rl(bone, 'X', lean / 3)
        if side:
            rl(bone, 'Y', side / 3)
        if turn:
            rw(bone, 'Z', turn / 3)


def report(tag, weapon, world, miss):
    print('POSE %s: hand off its target by %.1f mm and %.1f degrees, the arm at %.0f%% of its length' % (tag, miss[0] * 1000, miss[1], RIGHT.stretch * 100))
    return world


# The helmet and the Bulwark's pauldrons, as spheres to keep clear of (the suit's helmet is about 0.21 m in radius
# around the head's middle; a pauldron box is 0.26 across on the shoulder).
def head_centre():
    return head_of('Avatar_Head') + Vector((0, -0.02, 0.10))


# The maul at the ready: the fist at the right hip's height in front of the body, the shaft rising outward and
# forward, its head beside the helmet, never across it.
MAUL_CARRY = Carry(MAUL, (-0.30, -0.24, 1.05), (0, 0, 1), (-0.20, -0.33, 0.92), (1, 0, 0), FORWARD, (-0.75, 0.35, 0.85))
# The pistol at the low ready: the elbow bent by the side, the barrel ahead and a little down.
PISTOL_CARRY = Carry(PISTOL, (-0.27, -0.30, 1.06), (0, 1, 0), (0.06, -0.93, -0.36), (0, 0, 1), UP, (-0.70, 0.40, 0.80), lag=0.8)


def medic_shot(kick=0.0, twist=0.0):
    """The shot: the arm out, the barrel level along the aim; `kick` lifts the muzzle and pushes back; `twist` turns
    the chest, the head and the arm toward the aim, degrees to the avatar's left (+) or right (-), for a hero who
    runs one way and shoots another (the Shooter's turned clips do the same)."""
    native_pose('idle', 0, keep_right_arm=True)
    turn = Quaternion((0, 0, 1), math.radians(twist))
    for bone in ('CTRL_FK_Avatar_Spine', 'CTRL_FK_Avatar_Spine1', 'CTRL_FK_Avatar_Spine2'):
        rl(bone, 'X', 2 / 3)
        rw(bone, 'Z', (twist - 8) / 3)
    if twist:
        rw('CTRL_Avatar_Head', 'Z', twist * 0.6)
    barrel = turn @ (FORWARD + UP * 0.16 * kick).normalized()
    at = turn @ Vector((-0.20, -0.47 + 0.035 * kick, 1.36 + 0.02 * kick))
    world = PISTOL.world_for(at, (0, 1, 0), barrel, (0, 0, 1), UP)
    miss = RIGHT.reach(PISTOL.hand_target(world), turn @ Vector((-0.60, 0.20, 0.95)))
    lay(FISTS['pistol'])
    return report('medic shot twist %d' % twist, PISTOL, PISTOL.follow(RIGHT), miss)


# Where the carbine stands in the aim, by its grip's middle: the barrel along the heading at 1.43 m, the butt plate
# (0.40 m behind the model's origin) on the front of the right shoulder, 0.10 m ahead of the joint, where a suit's
# chest plate ends.
RIFLE_AT = Vector((-0.115, -0.25, 1.275))
RIFLE_POLE_R = Vector((-0.60, 0.10, 0.95))
RIFLE_POLE_L = Vector((0.30, -0.25, 0.85))


def shooter_aim(kick=0.0, twist=0.0):
    """The carbine at the shoulder, both hands on it; `twist` turns the chest and the gun toward the aim, degrees to
    the avatar's left (+) or right (-); `kick` pushes the gun back and lifts the barrel."""
    reset_all()
    # A bladed stance: the chest turned 24 degrees to the avatar's right, the left shoulder forward, so the left
    # arm reaches its hold bent (at 18 degrees it was stretched straight and 13 mm short).
    for bone in ('CTRL_FK_Avatar_Spine', 'CTRL_FK_Avatar_Spine1', 'CTRL_FK_Avatar_Spine2'):
        rl(bone, 'Y', -8)
        rl(bone, 'X', -1 if kick else 1.5)
        if twist:
            rw(bone, 'Z', twist / 3)
    rl('CTRL_Avatar_Head', 'Z', 8)
    rl('CTRL_Avatar_Head', 'X', 4)
    if twist:
        rw('CTRL_Avatar_Head', 'Z', twist)
    turn = Quaternion((0, 0, 1), math.radians(twist))
    barrel = turn @ (FORWARD + UP * 0.07 * kick).normalized()
    world = RIFLE.world_for(turn @ (RIFLE_AT + Vector((0, 0.03, 0.012)) * kick), (0, 1, 0), barrel, (0, 0, 1), UP)
    miss = RIGHT.reach(RIFLE.hand_target(world), turn @ RIFLE_POLE_R)
    lay(FISTS['rifle'])
    # The left hand on the gun where the right hand really holds it.
    held = RIFLE.follow(RIGHT)
    fore = rigid(held @ RIFLE_FORE)
    miss_left = LEFT.reach(rigid(fore @ LEFT.fist(RIFLE_FORE_RADIUS * RIFLE.scale).inverted()), turn @ RIFLE_POLE_L)
    key = 'rifle fore'
    if key not in FISTS:
        fingers = close_fingers(LEFT, fore.translation, (fore.to_3x3() @ Vector((0, 0, 1))).normalized(), RIFLE_FORE_RADIUS * RIFLE.scale, limits=(80, 95, 70))
        fingers.update(thumb_pose(LEFT, 12, (10, 15)))
        FISTS[key] = fingers
    lay(FISTS[key])
    print('POSE shooter twist %d kick %d: right hand off by %.1f mm %.1f deg (arm at %.0f%%), left by %.1f mm %.1f deg (arm at %.0f%%)' % (
        twist, kick, miss[0] * 1000, miss[1], RIGHT.stretch * 100, miss_left[0] * 1000, miss_left[1], LEFT.stretch * 100))
    return RIFLE.follow(RIGHT)


def scene_values():
    """The values the game needs (WEAPON_HOLD in src/shared/config.ts)."""
    print('\nSCENE VALUES')
    for weapon in (MAUL, PISTOL):
        position, rotation, scale = in_scene(Matrix.Identity(4), weapon.in_hand)
        print('  %s: position %s rotation %s scale %.3f' % (weapon.name, r3(position), r3(rotation), scale))
    # The carbine hangs from a holder whose +Z is the barrel and +Y the gun's top, at the model's origin (the game
    # kicks that holder at each round); the model keeps its half turn and its place in it.
    child = trs((0, 0.09, 0.171), euler_y(180), 0.9)
    position, rotation, scale = in_scene(Matrix.Identity(4), RIFLE.in_hand)
    holder = trs(position, rotation, scale) @ child.inverted()
    p, q, s = holder.decompose()
    print('  rifle holder: position %s rotation %s scale %.3f' % (r3(p), r3((q.x, q.y, q.z, q.w)), sum(s) / 3))


def muzzle_from_feet(world, model_point):
    p = world @ Vector(model_point)
    return {'forward': round(-p.y, 3), 'right': round(-p.x, 3), 'up': round(p.z, 3)}


def wanted(name):
    return ONLY is None or name in ONLY


setup_render()
ACTIONS = []

if STAGE == 'film':
    setup = {'bulwark': (MAUL_CARRY, MAUL), 'medic': (PISTOL_CARRY, PISTOL)}
    for who in (ONLY or ['bulwark']):
        for clip in ARGS[4].split(',') if len(ARGS) > 4 else ('jog',):
            film(who, setup[who][0], clip, setup[who][1])
    sys.exit(0)

if wanted('bulwark'):
    def helmet_gap(world):
        return clearance(MAUL.point(world, (0, 0, 0)), MAUL.point(world, (0, 0, 0.981)), head_centre())

    ACTIONS += carry_clips('maul', MAUL_CARRY, helmet_gap)
    arm.animation_data.action = None
    MAUL_CARRY.pose('idle', 0)
    look('bulwark_idle', (RIGHT,), (MAUL,))
    for clip in ('jog', 'run'):
        film('bulwark', MAUL_CARRY, clip, MAUL)

if wanted('medic'):
    ACTIONS += carry_clips('pistol', PISTOL_CARRY)
    arm.animation_data.action = None
    PISTOL_CARRY.pose('idle', 0)
    look('medic_idle', (RIGHT,), (PISTOL,))
    film('medic', PISTOL_CARRY, 'jog', PISTOL)
    # The shot: up at once, the kick, held out while shots follow each other (the pistol's cooldown is 0.45 s),
    # then back to the hold. 0.67 s. Straight, and turned 45 and 80 degrees to each side.
    for name, twist in (('', 0), ('_L45', 45), ('_L80', 80), ('_R45', -45), ('_R80', -80)):
        fire = new_action('PistolShot' + name)
        world = medic_shot(0, twist)
        key_all(1, deform=True)
        if not name:
            print('  pistol muzzle in the shot, from the feet:', muzzle_from_feet(world, (0, 0.355, 0.085)))
            look('medic_shot', (RIGHT,), (PISTOL,))
        else:
            for o in WEAPONS.values():
                o.obj.hide_render = o is not PISTOL
            shot(os.path.join(SHOTS, 'medic_shot%s_top.png' % name), *BODY_VIEWS['top'])
        medic_shot(1.0, twist)
        key_all(3)
        medic_shot(0, twist)
        key_all(7)
        key_all(14)
        PISTOL_CARRY.pose('idle', 0)
        key_all(21, deform=True)
        ACTIONS.append((fire, 21, 'pistol_shot%s_emote.glb' % name))

if wanted('shooter'):
    for name, twist in (('', 0), ('_L45', 45), ('_L80', 80), ('_R45', -45), ('_R80', -80)):
        aim = new_action('RifleAim' + name)
        world = shooter_aim(0, twist)
        key_all(1, deform=True)
        key_all(30)
        if not name:
            print('  rifle muzzle in the aim, from the feet:', muzzle_from_feet(world, (0, 0.348, 0.085)), 'barrel', r3(world.to_3x3().normalized() @ Vector((0, 1, 0))))
            look('shooter_aim', (RIGHT, LEFT), (RIFLE,))
        elif STAGE == 'look' or True:
            for o in WEAPONS.values():
                o.obj.hide_render = o is not RIFLE
            shot(os.path.join(SHOTS, 'shooter_aim%s_top.png' % name), *BODY_VIEWS['top'])
        burst = new_action('RifleBurst' + name)
        shooter_aim(0, twist)
        key_all(1, deform=True)
        shooter_aim(1, twist)
        key_all(2)
        shooter_aim(0, twist)
        key_all(9)
        ACTIONS.append((aim, 30, 'rifle_aim%s_emote.glb' % name))
        ACTIONS.append((burst, 9, 'rifle_burst%s_emote.glb' % name))

scene_values()

if STAGE == 'all':
    if bpy.data.actions.get('Starting_Pose'):
        bpy.data.actions.remove(bpy.data.actions['Starting_Pose'])
    for o in list(bpy.data.objects):
        if o.name != 'Armature':
            bpy.data.objects.remove(o, do_unlink=True)
    for action, last, name in ACTIONS:
        export_clip(action, last, name)
