"""The game's hand anchor, rebuilt in Blender: where a model hung on an avatar's hand stands, computed, not set by
eye in the Explorer.

What the Explorer does (unity-explorer, AvatarAttachUtils.cs and AvatarBase.prefab, read 27 Nov 2026): the entity that
carries AvatarAttach with AAPT_RIGHT_HAND takes, every frame, the world position and rotation of the avatar's
`Avatar_RightHand` bone itself (the prefab's RightHandAnchorPoint is that bone's own transform, at the wrist), not
its scale. A child of that entity is therefore placed in the bone's own frame.

The bone's frame in the game against the same bone on the official rig in Blender (Avatar_File.blend):
- a point of Blender's world (x, y, z), Z up, the avatar facing -Y, is the scene's (-x, z, -y), Y up, facing +Z
  (the two worlds are mirror images: Blender is right-handed, the scene left-handed);
- the bone's own axes keep Y (along the bone, wrist to fingers) and Z (the thumb's side), and X is mirrored. Read
  from the data, not assumed: the prefab places Avatar_RightHandIndex1 at (-0.779, 9.235, 2.757) cm in the hand's
  frame and the rig at (0.779, 9.235, 2.757); the right shoulder in Spine2 at (7, 11.431, 0) against (-7, 11.431, 0).
  In the game the anchor's +X therefore comes out of the palm, +Y runs to the fingers, +Z to the thumb.
- a glTF model's own space follows the same mirror: its (x, y, z) is Blender's (x, -z, y) once imported there and
  the Explorer's (-x, y, z).

So with B the bone's matrix in Blender's world, W a model's matrix there, MIRROR the world's mirror and FLIP_X the
bone's, the model's Transform under the anchor is L = FLIP_X . B^-1 . W . MIRROR^-1, and back W = B . FLIP_X . L . MIRROR.
"""
import math

from mathutils import Matrix, Quaternion, Vector

MIRROR = Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
FLIP_X = Matrix.Diagonal((-1, 1, 1, 1))


def bone_frame(arm, name):
    """The bone's frame in Blender's world, metres, its axes of length one."""
    pose = arm.matrix_world @ arm.pose.bones[name].matrix
    frame = pose.to_3x3().normalized().to_4x4()
    frame.translation = pose.translation
    return frame


def trs(position=(0, 0, 0), rotation=(0, 0, 0, 1), scale=1.0):
    """A scene Transform as a matrix: position, rotation as the scene writes it (x, y, z, w), one scale."""
    x, y, z, w = rotation
    return Matrix.Translation(Vector(position)) @ Quaternion((w, x, y, z)).to_matrix().to_4x4() @ Matrix.Scale(scale, 4)


def euler_x(degrees):
    """Quaternion.fromEulerDegrees(degrees, 0, 0) of the SDK, as (x, y, z, w)."""
    return (math.sin(math.radians(degrees) / 2), 0, 0, math.cos(math.radians(degrees) / 2))


def euler_y(degrees):
    return (0, math.sin(math.radians(degrees) / 2), 0, math.cos(math.radians(degrees) / 2))


def euler_z(degrees):
    return (0, 0, math.sin(math.radians(degrees) / 2), math.cos(math.radians(degrees) / 2))


def in_blender(bone, local):
    """Where a model stands in Blender's world when the game hangs it under the hand anchor with Transform `local`."""
    return bone @ FLIP_X @ local @ MIRROR


def in_scene(bone, world):
    """The scene Transform (position, rotation x y z w, scale) that puts a model where `world` has it in Blender."""
    local = FLIP_X @ bone.inverted() @ world @ MIRROR.inverted()
    position, rotation, scale = local.decompose()
    return tuple(position), (rotation.x, rotation.y, rotation.z, rotation.w), sum(scale) / 3
