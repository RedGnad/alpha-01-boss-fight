"""Extracts the avatar's own idle, walk, jog and run from the Decentraland Explorer's source into
tools/emotes/native-gaits.json, for build-weapon-holds.py: a hero who holds a weapon keeps the avatar's own upper
body (chest, head, free arm) under it instead of a frozen pose (founder, 27 Nov 2026: "t'as juste figé les armes du
medic et du bulwark quand ils courent, c'est juste feignant").

The clips are Unity .anim files of decentraland/unity-explorer (Apache-2.0; NOTICE.md; branch dev at d56f0920ce), read
as text:
  Explorer/Assets/DCL/AvatarRendering/AvatarShape/Assets/Animations/{Idle,Walk,Jog,Run}.anim
and the skeleton's rest pose is its AvatarBase.prefab (.../AvatarShape/Assets/AvatarBase.prefab). Fetch them with
  gh api repos/decentraland/unity-explorer/contents/<path> -H "Accept: application/vnd.github.raw" > <file>
then: python3 tools/emotes/extract-native-gaits.py <folder with the four .anim and AvatarBase.prefab>

The file keeps, per clip, its length and each bone's local rotation (x, y, z, w) and position at every key (the clips
are keyed 30 times a second), in Unity's own frames (left-handed, centimetres under the armature), and the rest pose.
What the Explorer does with them (CharacterAnimator.controller and AnimationMovementBlendLogic.cs, read the same
day): idle, walk, jog and run are whole clips at their own speed (1 s, 0.667 s and 0.533 s a stride), picked by the
kind of movement, whatever speed a scene sets for it.
"""
import json, os, re, sys

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'native-gaits.json')
VEC = re.compile(r'([xyzw]): (-?[0-9.eE+-]+)')


def read_clip(path):
    section, bones, keys, stop = None, {}, [], None
    for line in open(path, encoding='utf-8-sig'):
        if line.startswith('  m_') and line.rstrip().endswith(('Curves:', 'Curves: []')):
            section = line.strip().split(':')[0]
            keys = []
            continue
        if line.startswith('  m_') or line.startswith('    m_StopTime'):
            if 'm_StopTime' in line and stop is None:
                stop = float(line.split(':')[1])
            if line.startswith('  m_'):
                section = None
            continue
        if section not in ('m_RotationCurves', 'm_PositionCurves'):
            continue
        text = line.strip()
        if text.startswith('time:'):
            keys.append([float(text.split(':')[1]), None])
        elif text.startswith('value:') and keys and keys[-1][1] is None:
            values = dict(VEC.findall(text))
            keys[-1][1] = [float(values[k]) for k in ('xyzw' if section == 'm_RotationCurves' else 'xyz')]
        elif text.startswith('path:'):
            name = text.split(':', 1)[1].strip().split('/')[-1]
            bones.setdefault(name, {})['rot' if section == 'm_RotationCurves' else 'pos'] = keys
            keys = []
    return stop, bones


def at(keys, t, rotation):
    """A curve's value at a time, between its two nearest keys."""
    if t <= keys[0][0]:
        return keys[0][1]
    if t >= keys[-1][0]:
        return keys[-1][1]
    k = max(i for i in range(len(keys) - 1) if keys[i][0] <= t)
    (t0, a), (t1, b) = keys[k], keys[k + 1]
    u = (t - t0) / (t1 - t0)
    if rotation and sum(x * y for x, y in zip(a, b)) < 0:
        b = [-x for x in b]
    value = [x + (y - x) * u for x, y in zip(a, b)]
    if rotation:
        length = sum(x * x for x in value) ** 0.5
        value = [x / length for x in value]
    return value


def read_rest(path):
    text = open(path).read()
    objects = {}
    for doc in re.split(r'^--- ', text, flags=re.M)[1:]:
        head, _, body = doc.partition('\n')
        m = re.match(r'!u!(\d+) &(-?\d+)', head)
        if m:
            objects[m.group(2)] = (m.group(1), body)
    names = {k: re.search(r'm_Name: (.*)', b).group(1) for k, (t, b) in objects.items() if t == '1' and re.search(r'm_Name: (.*)', b)}
    rest = {}
    for k, (t, b) in objects.items():
        if t != '4':
            continue
        owner = re.search(r'm_GameObject: \{fileID: (-?\d+)\}', b)
        name = names.get(owner.group(1)) if owner else None
        if not name or not (name.startswith('Avatar_') or name == 'Armature'):
            continue
        rot = dict(VEC.findall(re.search(r'm_LocalRotation: \{(.*)\}', b).group(1)))
        pos = dict(VEC.findall(re.search(r'm_LocalPosition: \{(.*)\}', b).group(1)))
        father = re.search(r'm_Father: \{fileID: (-?\d+)\}', b).group(1)
        father_owner = re.search(r'm_GameObject: \{fileID: (-?\d+)\}', objects[father][1]) if father in objects else None
        rest[name] = {'rot': [float(rot[c]) for c in 'xyzw'], 'pos': [float(pos[c]) for c in 'xyz'],
                      'parent': names.get(father_owner.group(1)) if father_owner else None}
    return rest


out = {'source': 'decentraland/unity-explorer (Apache-2.0), AvatarShape/Assets/Animations and AvatarBase.prefab', 'rest': read_rest(os.path.join(SRC, 'AvatarBase.prefab')), 'clips': {}}
for clip in ('Idle', 'Walk', 'Jog', 'Run'):
    stop, bones = read_clip(os.path.join(SRC, clip + '.anim'))
    times = [k[0] for k in bones['Avatar_Hips']['rot']]
    step = times[1] - times[0]
    assert all(abs(times[i] - i * step) < 1e-4 for i in range(len(times))), 'keys are not evenly spaced'
    packed = {}
    for name, curves in bones.items():
        if not name.startswith('Avatar_'):
            continue
        entry = {}
        for kind, keys in curves.items():
            # A curve that does not change has only its two end keys: every curve is read at the clip's own key times.
            entry[kind] = [[round(v, 6) for v in at(keys, t, kind == 'rot')] for t in times]
        packed[name] = entry
    out['clips'][clip.lower()] = {'seconds': stop, 'step': round(step, 6), 'keys': len(times), 'bones': packed}
    print(clip, 'seconds', stop, 'keys', len(times), 'step', round(step, 5), 'bones', len(packed))
json.dump(out, open(OUT, 'w'), separators=(',', ':'))
print('written', OUT, os.path.getsize(OUT), 'bytes; rest bones', len(out['rest']))
