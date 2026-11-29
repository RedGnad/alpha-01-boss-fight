"""Installs the clips built by build-weapon-holds.py into assets/animations, and writes each moving hold loop (the
Bulwark's and the Medic's walk, jog and run) as four files that start a quarter of a stride apart.

Why (founder, 27 Nov 2026, of loops that waited for their step: "l'animation met un petit moment à se déclencher à
la course, c'est pas instantané"): a scene can start a clip but not say where in it, and a hold loop must start on
the step the legs are on, or the chest swings against them. One file a stride made the game wait for that step, up
to 0.67 s of standing chest over running legs. Four files a quarter of a stride apart let it start at once with
the one that matches the legs (src/client/gait.ts reads the feet), an eighth of a stride off at most.

Each file also starts LEAD_FRAMES ahead of its quarter: measured in the Explorer the same day (the feet and both
hands read through attached entities over 280 frames of jog and run, fitted against the clips: docs/state.md), a
clip the scene asks for is on the avatar 60 ms later.

No Blender needed: a loop's first and last keys are the same pose, so a later start is the same keys turned round.
  python3 tools/emotes/make-phase-variants.py <folder of build-weapon-holds.py's clips> assets/animations
"""
import json, os, shutil, struct, sys

SRC, OUT = sys.argv[1], sys.argv[2]
QUARTERS = 4
LEAD_FRAMES = 2
MOVING = [f'{weapon}_{gait}' for weapon in ('maul', 'pistol') for gait in ('walk', 'jog', 'run')]
SIZE = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}


def turned(path, shift):
    """The clip's bytes with every animated channel starting `shift` keys later."""
    data = bytearray(open(path, 'rb').read())
    length = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + length])
    base = 20 + length + 8
    animation = doc['animations'][0]
    keys = max(doc['accessors'][s['input']]['count'] for s in animation['samplers'])
    loop = keys - 1
    done = set()
    for sampler in animation['samplers']:
        accessor = doc['accessors'][sampler['output']]
        if accessor['count'] != keys or sampler['output'] in done:
            continue
        done.add(sampler['output'])
        view = doc['bufferViews'][accessor['bufferView']]
        width = SIZE[accessor['type']]
        start = base + view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
        values = [struct.unpack_from('<%df' % width, data, start + 4 * width * i) for i in range(keys)]
        # A rotation and its negative are the same turn: past the loop's end the keys keep the sign the end has, so
        # no key pair is blended the long way round.
        flip = width == 4 and sum(a * b for a, b in zip(values[0], values[loop])) < 0
        out = []
        for i in range(keys):
            m = i + shift
            if m <= loop:
                out.append(values[m])
            else:
                value = values[m - loop]
                out.append(tuple(-v for v in value) if flip else value)
        for i, value in enumerate(out):
            struct.pack_into('<%df' % width, data, start + 4 * width * i, *value)
    return bytes(data), loop


os.makedirs(OUT, exist_ok=True)
for name in sorted(os.listdir(SRC)):
    if not name.endswith('_emote.glb'):
        continue
    stem = name[:-len('_emote.glb')]
    if stem not in MOVING:
        shutil.copyfile(os.path.join(SRC, name), os.path.join(OUT, name))
        continue
    for quarter in range(QUARTERS):
        data, loop = turned(os.path.join(SRC, name), 0)
        shift = (round(quarter * loop / QUARTERS) + LEAD_FRAMES) % loop
        data, _ = turned(os.path.join(SRC, name), shift)
        open(os.path.join(OUT, f'{stem}_q{quarter}_emote.glb'), 'wb').write(data)
    print(stem, 'a stride of', loop, 'keys, starts at', [(round(q * loop / QUARTERS) + LEAD_FRAMES) % loop for q in range(QUARTERS)])
print('installed in', OUT)
