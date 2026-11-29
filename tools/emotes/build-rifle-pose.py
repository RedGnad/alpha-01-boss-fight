"""SUPERSEDED on 27 Nov 2026: build-weapon-holds.py now builds the rifle clips, with both hands on the game's real model.
Running this script again would overwrite them with the first pose. Kept as the record of that pose.

Builds the Shooter's rifle clips on the official Decentraland avatar rig (founder, 20 Nov: "une vraie pose de tir
au fusil à deux mains"). Run headless with Blender 5.x on Avatar_File.blend (docs: emotes/avatar-rig; the
avatar-animations skill's patterns, which these helpers follow):

  Blender --background Avatar_File.blend --python tools/emotes/build-rifle-pose.py -- pose <shots dir>
  Blender --background Avatar_File.blend --python tools/emotes/build-rifle-pose.py -- all <shots dir> <out dir>

`pose` renders the aim and kick poses from five angles with a stand-in rifle; `all` also exports
rifle_aim_emote.glb (the held pose, looped by the scene) and rifle_burst_emote.glb (the kick, one cycle as long as the
gun's cooldown). Blender world: Z up, the avatar faces -Y, its left is +X. Positions in metres.

`variants <shots dir> <out dir>` exports the same two clips with the chest turned toward the aim while the legs run
another way (founder, 23 Nov: "courir d'un côté et tirer de l'autre"; the avatar's own walk cannot be replaced, so only
the upper body, which the scene's mask plays over the run, turns): 45 and 80 degrees to the avatar's left (L) and right
(R), as rifle_aim_L45_emote.glb ... rifle_burst_R80_emote.glb, and renders each from above. The chest turns through
the three spine bones, the hands' targets turn with it about the spine, the head follows the aim.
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

# The rifle as the pose holds it, sized on the game's carbine (Kenney's blaster-g: its barrel runs about 0.16 m above
# its handle): the barrel axis straight ahead (-Y) from the right shoulder pocket, the right hand on the handle under
# it, the left hand forward under the barrel.
STOCK = Vector((-0.14, -0.04, 1.42))
GRIP_R = Vector((-0.14, -0.27, 1.26))
FORE_L = Vector((-0.10, -0.50, 1.33))
POLE_R = Vector((-0.55, 0.05, 1.00))
POLE_L = Vector((0.20, -0.30, 0.95))
# The kick: the gun pushes back into the shoulder and the barrel rises.
KICK_R = Vector((0.0, 0.03, 0.02))
KICK_L = Vector((0.0, 0.03, 0.05))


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


def curl(s, amounts, thumb):
    for finger in ('Index', 'Middle', 'Ring', 'Pinky'):
        for joint, deg in zip((1, 2, 3), amounts):
            rl('CTRL_Avatar_Hand%s%d.%s' % (finger, joint, s), 'Z', deg)
    for joint, deg in zip((2, 3), thumb):
        rl('CTRL_Avatar_HandThumb%d.%s' % (joint, s), 'Z', deg)


# Hand orientations, about world axes, in order (found by rendering: see the contact sheets).
# The right hand turns its palm inward (+X) onto the grip; the left hand turns palm up under the barrel, its
# fingers toward the avatar's right (-X) around the far side.
ROT_R = [('Y', -90)]
ROT_L = [('Z', -90), ('X', 180)]


def rifle_pose(kick=False, twist=0.0):
    """The rifle held at the shoulder; `twist` turns the chest toward the aim, degrees to the avatar's left (+) or
    right (-), about the world Z axis through the spine."""
    reset_all()
    # A bladed stance: the chest turns a little to the avatar's right and leans in; the head keeps its world
    # orientation (Inherit Rotation 0) and tilts toward the stock.
    for bone in ('CTRL_FK_Avatar_Spine', 'CTRL_FK_Avatar_Spine1', 'CTRL_FK_Avatar_Spine2'):
        rl(bone, 'Y', -6)
        rl(bone, 'X', -1 if kick else 1.5)
        if twist:
            rw(bone, 'Z', twist / 3)
    rl('CTRL_Avatar_Head', 'Z', 8)
    rl('CTRL_Avatar_Head', 'X', 4)
    if twist:
        rw('CTRL_Avatar_Head', 'Z', twist)
    turn = Quaternion((0, 0, 1), math.radians(twist))
    ik_hand('R', turn @ (GRIP_R + (KICK_R if kick else Vector())), ROT_R + [('Z', twist)], turn @ POLE_R)
    ik_hand('L', turn @ (FORE_L + (KICK_L if kick else Vector())), ROT_L + [('Z', twist)], turn @ POLE_L)
    curl('R', (55, 60, 45), (25, 30))
    curl('L', (35, 40, 30), (15, 20))
    vl.update()


def report(tag):
    vl.update()
    r3 = lambda v: [round(x, 3) for x in v]
    print('POSE', tag, 'handR', r3(wpos('Avatar_RightHand')), 'handL', r3(wpos('Avatar_LeftHand')),
          'missR', round((wpos('Avatar_RightHand') - GRIP_R).length, 3), 'missL', round((wpos('Avatar_LeftHand') - FORE_L).length, 3),
          'head', r3(wpos('Avatar_Head')))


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


def stand_in_rifle():
    """A grey box along the barrel line and a grip under it, for the renders only (removed before export)."""
    mesh = bpy.data.meshes.new('RifleStandIn')
    obj = bpy.data.objects.new('RifleStandIn', mesh)
    scene.collection.objects.link(obj)
    import bmesh
    bm = bmesh.new()
    length = 0.8
    center = STOCK + Vector((0, -length / 2, 0))
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.08, v.co.y * length, v.co.z * 0.10)) + center
    grip = bmesh.new()
    bmesh.ops.create_cube(grip, size=1.0)
    for v in grip.verts:
        v.co = Vector((v.co.x * 0.04, v.co.y * 0.05, v.co.z * 0.14)) + GRIP_R + Vector((0, 0, 0.05))
    bm.to_mesh(mesh)
    gm = bpy.data.meshes.new('GripStandIn')
    grip.to_mesh(gm)
    gobj = bpy.data.objects.new('GripStandIn', gm)
    scene.collection.objects.link(gobj)
    return [obj, gobj]


def setup_render():
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = scene.render.resolution_y = 480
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
    'frontal': ((0, -2.6, 1.40), (0, -0.25, 1.20)),
    'right': ((-2.6, -0.35, 1.40), (0, -0.30, 1.25)),
    'left': ((2.6, -0.35, 1.40), (0, -0.30, 1.25)),
    'top': ((0, -0.4, 3.3), (0, -0.40, 1.20)),
    'three': ((-1.7, -2.0, 1.75), (0, -0.30, 1.20)),
    'hands_right': ((-0.95, -0.40, 1.45), (-0.10, -0.40, 1.30)),
    'hands_front': ((-0.25, -1.35, 1.40), (-0.10, -0.40, 1.30)),
    'hands_below': ((-0.10, -0.55, 0.55), (-0.10, -0.40, 1.30)),
}

capture_base()
act = new_action('RifleAim')
rifle_pose(False)
report('aim')
key_all(1, deform=True)
key_all(30)
kick_act = new_action('RifleBurst')
rifle_pose(False)
key_all(1, deform=True)
rifle_pose(True)
report('kick')
key_all(2)
rifle_pose(False)
key_all(9)

if STAGE in ('pose', 'all'):
    cam = setup_render()
    props = stand_in_rifle()
    arm.animation_data.action = act
    arm.animation_data.action_slot = act.slots[0]
    for view, (loc, target) in VIEWS.items():
        aim(cam, loc, target)
        render(os.path.join(SHOTS, 'aim_%s.png' % view), 1)
    for o in props:
        bpy.data.objects.remove(o, do_unlink=True)

if STAGE == 'all':
    if bpy.data.actions.get('Starting_Pose'):
        bpy.data.actions.remove(bpy.data.actions['Starting_Pose'])
    for o in list(bpy.data.objects):
        if o.name != 'Armature':
            bpy.data.objects.remove(o, do_unlink=True)

    def export_clip(action, last, path):
        arm.animation_data.action = action
        arm.animation_data.action_slot = action.slots[0]
        scene.frame_start = 1
        scene.frame_end = last
        scene.frame_set(1)
        for o in scene.objects:
            o.select_set(o == arm)
        vl.objects.active = arm
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_def_bones=True,
                                  export_force_sampling=True, export_frame_step=1, export_frame_range=True,
                                  export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
                                  export_anim_slide_to_zero=True, export_apply=False, export_materials='NONE',
                                  export_cameras=False, export_lights=False, export_yup=True)
        print('EXPORTED', path, os.path.getsize(path))

    export_clip(act, 30, os.path.join(OUT, 'rifle_aim_emote.glb'))
    export_clip(kick_act, 9, os.path.join(OUT, 'rifle_burst_emote.glb'))

if STAGE == 'variants':
    VARIANTS = [('L45', 45), ('L80', 80), ('R45', -45), ('R80', -80)]
    actions = []
    for name, twist in VARIANTS:
        aim_act = new_action('RifleAim' + name)
        rifle_pose(False, twist)
        report('aim ' + name)
        key_all(1, deform=True)
        key_all(30)
        burst_act = new_action('RifleBurst' + name)
        rifle_pose(False, twist)
        key_all(1, deform=True)
        rifle_pose(True, twist)
        key_all(2)
        rifle_pose(False, twist)
        key_all(9)
        actions.append((name, aim_act, burst_act))
    cam = setup_render()
    props = stand_in_rifle()
    for name, aim_act, _ in actions:
        arm.animation_data.action = aim_act
        arm.animation_data.action_slot = aim_act.slots[0]
        for view in ('top', 'three'):
            loc, target = VIEWS[view]
            aim(cam, loc, target)
            render(os.path.join(SHOTS, 'aim_%s_%s.png' % (name, view)), 1)
    for o in props:
        bpy.data.objects.remove(o, do_unlink=True)
    if bpy.data.actions.get('Starting_Pose'):
        bpy.data.actions.remove(bpy.data.actions['Starting_Pose'])
    for o in list(bpy.data.objects):
        if o.name != 'Armature':
            bpy.data.objects.remove(o, do_unlink=True)
    for name, aim_act, burst_act in actions:
        for action, last, clip in ((aim_act, 30, 'aim'), (burst_act, 9, 'burst')):
            arm.animation_data.action = action
            arm.animation_data.action_slot = action.slots[0]
            scene.frame_start = 1
            scene.frame_end = last
            scene.frame_set(1)
            for o in scene.objects:
                o.select_set(o == arm)
            vl.objects.active = arm
            path = os.path.join(OUT, 'rifle_%s_%s_emote.glb' % (clip, name))
            bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_def_bones=True,
                                      export_force_sampling=True, export_frame_step=1, export_frame_range=True,
                                      export_animation_mode='ACTIVE_ACTIONS', export_animations=True,
                                      export_anim_slide_to_zero=True, export_apply=False, export_materials='NONE',
                                      export_cameras=False, export_lights=False, export_yup=True)
            print('EXPORTED', path, os.path.getsize(path))
