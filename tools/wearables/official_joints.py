"""Puts the bones of a wearable's GLB in the order the Explorer expects.
The Explorer skins every wearable against one array of the avatar's 62 bones and reads a mesh's bone numbers as
places in that array (unity-explorer, AvatarRendering: the first 62 of a renderer's bones are "the 62-bone base
array"), so a file's skin must list its joints in the official order, the one of the official wearables (read on
26 Nov 2026 in the test scene's green_hoodie_m_upper_body.glb and laurel_wreath_tiara.glb: decentraland/
sdk7-test-scenes, scenes/4,25-scene-wearables). Blender's glTF exporter lists a bone's children by name instead
(fingers: index, middle, pinky, ring, thumb; the neck before the right shoulder), so from the left hand's fingers on,
every bone number names another bone: our first suit's helmet and head, weighted to the head, followed the right arm
(founder, 26 Nov, in the game: "la tête est pas accrochée au corps normalement").
reorder(path) rewrites the file in place: the skin's joint list, its inverse bind matrices and every vertex's joint
numbers. Also a command: python3 tools/wearables/official_joints.py <file.glb>...
"""
import json
import struct
import sys

OFFICIAL = [
    'Avatar_Hips', 'Avatar_LeftUpLeg', 'Avatar_LeftLeg', 'Avatar_LeftFoot', 'Avatar_LeftToeBase',
    'Avatar_RightUpLeg', 'Avatar_RightLeg', 'Avatar_RightFoot', 'Avatar_RightToeBase', 'Avatar_Spine',
    'Avatar_Spine1', 'Avatar_Spine2', 'Avatar_LeftShoulder', 'Avatar_LeftArm', 'Avatar_LeftForeArm',
    'Avatar_LeftHand', 'Avatar_LeftHandThumb1', 'Avatar_LeftHandThumb2', 'Avatar_LeftHandThumb3',
    'Avatar_LeftHandThumb4', 'Avatar_LeftHandIndex1', 'Avatar_LeftHandIndex2', 'Avatar_LeftHandIndex3',
    'Avatar_LeftHandIndex4', 'Avatar_LeftHandMiddle1', 'Avatar_LeftHandMiddle2', 'Avatar_LeftHandMiddle3',
    'Avatar_LeftHandMiddle4', 'Avatar_LeftHandRing1', 'Avatar_LeftHandRing2', 'Avatar_LeftHandRing3',
    'Avatar_LeftHandRing4', 'Avatar_LeftHandPinky1', 'Avatar_LeftHandPinky2', 'Avatar_LeftHandPinky3',
    'Avatar_LeftHandPinky4', 'Avatar_RightShoulder', 'Avatar_RightArm', 'Avatar_RightForeArm', 'Avatar_RightHand',
    'Avatar_RightHandThumb1', 'Avatar_RightHandThumb2', 'Avatar_RightHandThumb3', 'Avatar_RightHandThumb4',
    'Avatar_RightHandIndex1', 'Avatar_RightHandIndex2', 'Avatar_RightHandIndex3', 'Avatar_RightHandIndex4',
    'Avatar_RightHandMiddle1', 'Avatar_RightHandMiddle2', 'Avatar_RightHandMiddle3', 'Avatar_RightHandMiddle4',
    'Avatar_RightHandRing1', 'Avatar_RightHandRing2', 'Avatar_RightHandRing3', 'Avatar_RightHandRing4',
    'Avatar_RightHandPinky1', 'Avatar_RightHandPinky2', 'Avatar_RightHandPinky3', 'Avatar_RightHandPinky4',
    'Avatar_Neck', 'Avatar_Head',
]


def reorder(path):
    data = open(path, 'rb').read()
    size = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20:20 + size])
    binary = bytearray(data[20 + size + 8:])
    changed = False
    done = set()
    for skin in gltf['skins']:
        names = [gltf['nodes'][n]['name'] for n in skin['joints']]
        if sorted(names) != sorted(OFFICIAL):
            raise SystemExit(f'{path}: the skin does not hold the 62 avatar bones')
        if names == OFFICIAL:
            continue
        changed = True
        # new_of[old place] = the bone's official place.
        new_of = [OFFICIAL.index(name) for name in names]
        old_of = [names.index(name) for name in OFFICIAL]
        skin['joints'] = [skin['joints'][old] for old in old_of]
        accessor = gltf['accessors'][skin['inverseBindMatrices']]
        view = gltf['bufferViews'][accessor['bufferView']]
        start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
        matrices = [bytes(binary[start + 64 * i:start + 64 * (i + 1)]) for i in range(len(names))]
        for place, old in enumerate(old_of):
            binary[start + 64 * place:start + 64 * (place + 1)] = matrices[old]
        for mesh in gltf['meshes']:
            for primitive in mesh['primitives']:
                index = primitive['attributes'].get('JOINTS_0')
                if index is None or index in done:
                    continue
                done.add(index)
                accessor = gltf['accessors'][index]
                view = gltf['bufferViews'][accessor['bufferView']]
                code, width = {5121: ('B', 1), 5123: ('H', 2)}[accessor['componentType']]
                start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
                stride = view.get('byteStride') or 4 * width
                for k in range(accessor['count']):
                    at = start + k * stride
                    joints = struct.unpack_from('<4' + code, binary, at)
                    struct.pack_into('<4' + code, binary, at, *(new_of[j] for j in joints))
    if not changed:
        return False
    text = json.dumps(gltf, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    binary += b'\0' * (-len(binary) % 4)
    total = 12 + 8 + len(text) + 8 + len(binary)
    with open(path, 'wb') as out:
        out.write(struct.pack('<4sII', b'glTF', 2, total))
        out.write(struct.pack('<I4s', len(text), b'JSON') + text)
        out.write(struct.pack('<I4s', len(binary), b'BIN\0') + bytes(binary))
    return True


if __name__ == '__main__':
    for file in sys.argv[1:]:
        print(file, 'reordered' if reorder(file) else 'already in the official order')
