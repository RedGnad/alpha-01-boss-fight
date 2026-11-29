"""The avatar's own idle, walk, jog and run (native-gaits.json, extracted from the Explorer's source by
extract-native-gaits.py), as bone frames in Blender's world for the official rig.

Unity's frames become Blender's as weapon_twin.py tells: a point through MIRROR, a bone's own axes with X mirrored.
"""
import json, os

from mathutils import Matrix, Quaternion, Vector

from weapon_twin import FLIP_X, MIRROR

HERE = os.path.dirname(os.path.abspath(__file__))


def local(rot, pos):
    x, y, z, w = rot
    return Matrix.Translation(Vector(pos)) @ Quaternion((w, x, y, z)).to_matrix().to_4x4()


class NativeGaits:
    def __init__(self, path=os.path.join(HERE, 'native-gaits.json')):
        data = json.load(open(path))
        self.rest = data['rest']
        self.clips = data['clips']
        # Parents first.
        self.order = []
        left = [name for name in self.rest if name != 'Armature']
        done = {'Armature'}
        while left:
            for name in list(left):
                if self.rest[name]['parent'] in done:
                    self.order.append(name)
                    done.add(name)
                    left.remove(name)
        armature = self.rest['Armature']
        self.root = local(armature['rot'], armature['pos']) @ Matrix.Scale(0.01, 4)

    def keys(self, clip):
        """The clip's keys without its last, which repeats the first."""
        return self.clips[clip]['keys'] - 1

    def seconds(self, clip):
        return self.clips[clip]['seconds']

    def frames(self, clip=None, key=0):
        """Every bone's frame in Blender's world (unit axes, metres) at a key of a clip, or at rest."""
        bones = self.clips[clip]['bones'] if clip else {}
        unity = {'Armature': self.root}
        out = {}
        for name in self.order:
            rest = self.rest[name]
            curves = bones.get(name, {})
            rot = curves['rot'][key] if 'rot' in curves else rest['rot']
            pos = curves['pos'][key] if 'pos' in curves else rest['pos']
            unity[name] = unity[rest['parent']] @ local(rot, pos)
            world = unity[name]
            frame = (MIRROR.inverted() @ world.to_3x3().normalized().to_4x4() @ FLIP_X)
            frame.translation = MIRROR.inverted() @ world.translation
            out[name] = frame
        return out
