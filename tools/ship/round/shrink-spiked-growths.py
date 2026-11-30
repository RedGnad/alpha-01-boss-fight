"""Makes the Parasite's growths that carry spikes a little smaller, in the base's model itself (founder, 30 Nov 2026:
"celles avec pics doivent être légèrement plus petites car là avec les pics elles sont plus grosses").

The growths are plain spheres in two meshes of the shell, `Mimic growths` and `Mimic embers`
(tools/ship/round/build-polar-shell.py), and their zones are in src/shared/growths.ts. This script moves only the
vertices of the spheres that belong to a spiked zone, nothing else in the file: each sphere is found as a connected
piece of its mesh, given to the nearest zone, shrunk to SCALE of its size and brought back against what it touched.
  - a wall's growth: the whole cluster is shrunk toward the wall's foot at the zone's middle, so every sphere stays
    sunk in the wall or lying on the deck as it was;
  - a pillar's heap: a sphere on the deck stays on the deck, nearer the pillar; a sphere on the pillar keeps its
    height and stays sunk in it by the same share of its size.
The small beads strung along the walls' lines are left alone.

Which zones carry spikes is the game's rule (PARASITE_MATTER.growths.bare in src/shared/config.ts): every zone
whose index is not the last of each group of BARE.

Run once on a freshly built shell (it refuses a shell already done, marked in the file's `asset.extras`); system
Python, no Blender:
  python3 tools/ship/round/shrink-spiked-growths.py assets/Models/ship/round2_shell.glb [--dry]
A scene position (x, y, z) is (-x, y, z) in the file.
"""
import json, math, re, struct, sys

PATH = sys.argv[1]
DRY = '--dry' in sys.argv
ROOT = PATH.split('assets/')[0]
SCALE = 0.84
BARE = 3
PILLAR = 0.6  # the plan's pillars (round2-plan.json, POLAR.pillars.size)
MARK = 'spikedGrowthsScale'


def spiked(index):
    return index % BARE != BARE - 1


zones = []
for m in re.finditer(r'\{ x: ([-\d.]+), z: ([-\d.]+), nx: ([-\d.]+), nz: ([-\d.]+), along: ([-\d.]+), out: ([-\d.]+) \}', open(ROOT + 'src/shared/growths.ts').read()):
    zones.append(tuple(float(v) for v in m.groups()))

data = bytearray(open(PATH, 'rb').read())
json_len = struct.unpack_from('<I', data, 12)[0]
gltf = json.loads(bytes(data[20:20 + json_len]))
if MARK in gltf['asset'].get('extras', {}):
    raise SystemExit(f'already done (scale {gltf["asset"]["extras"][MARK]}): rebuild the shell first')
BIN = 20 + json_len + 8


def view(accessor):
    a = gltf['accessors'][accessor]
    bv = gltf['bufferViews'][a['bufferView']]
    assert bv.get('byteStride') in (None, 12) or a['type'] != 'VEC3', bv
    return a, BIN + bv.get('byteOffset', 0) + a.get('byteOffset', 0)


def find(parent):
    while parent_of[parent] != parent:
        parent_of[parent] = parent_of[parent_of[parent]]
        parent = parent_of[parent]
    return parent


moved = kept = beads = 0
per_zone = [0] * len(zones)
for node in gltf['nodes']:
    if node.get('name') not in ('Mimic growths', 'Mimic embers'):
        continue
    assert not any(k in node for k in ('translation', 'rotation', 'scale', 'matrix')), node
    for prim in gltf['meshes'][node['mesh']]['primitives']:
        pa, p_off = view(prim['attributes']['POSITION'])
        count = pa['count']
        pos = [list(struct.unpack_from('<3f', data, p_off + 12 * i)) for i in range(count)]
        ia, i_off = view(prim['indices'])
        fmt = {5123: 'H', 5125: 'I'}[ia['componentType']]
        idx = struct.unpack_from(f'<{ia["count"]}{fmt}', data, i_off)
        # Weld the vertices that stand at the same place, then join what a triangle joins: one piece is one sphere.
        welded, key_of = {}, []
        for p in pos:
            key = (round(p[0], 4), round(p[1], 4), round(p[2], 4))
            key_of.append(welded.setdefault(key, len(welded)))
        parent_of = list(range(len(welded)))
        for k in range(0, len(idx), 3):
            a, b, c = find(key_of[idx[k]]), find(key_of[idx[k + 1]]), find(key_of[idx[k + 2]])
            parent_of[b] = a
            parent_of[c] = a
        pieces = {}
        for i in range(count):
            pieces.setdefault(find(key_of[i]), []).append(i)
        for members in pieces.values():
            n = len(members)
            cx = sum(pos[i][0] for i in members) / n
            cy = sum(pos[i][1] for i in members) / n
            cz = sum(pos[i][2] for i in members) / n
            r = sum(math.dist(pos[i], (cx, cy, cz)) for i in members) / n
            x, z = -cx, cz  # the scene's own metres
            # A bead on a wall's line: left where it is.
            if r <= 0.065 and 1.42 <= cy <= 1.66:
                beads += 1
                continue
            best = None
            for index, (zx, zz, nx, nz, along, out) in enumerate(zones):
                dx, dz = x - zx, z - zz
                if nx == 0 and nz == 0:
                    d = math.hypot(dx, dz)
                    if d > PILLAR + 3.4:
                        continue
                    score = (d / 3.4) ** 2
                else:
                    t = dx * -nz + dz * nx
                    o = dx * nx + dz * nz
                    # On this side of the wall, and no farther along it than a cluster reaches.
                    if o < -r or o > 1.3 or abs(t) > along * 2.4:
                        continue
                    score = (t / (along * 2.4)) ** 2 + (o / 1.3) ** 2 * 0.25
                if best is None or score < best[0]:
                    best = (score, index)
            if best is None or not spiked(best[1]):
                kept += 1
                continue
            index = best[1]
            zx, zz, nx, nz, along, out = zones[index]
            r2 = r * SCALE
            if nx == 0 and nz == 0:
                dx, dz = x - zx, z - zz
                d = math.hypot(dx, dz)
                if cy <= r * 0.8 + 0.02:
                    # On the deck: still on the deck, its way from the pillar's foot shrunk.
                    foot = PILLAR + 0.18
                    d2 = foot + 0.5 * r2 + SCALE * max(0, d - foot - 0.5 * r)
                    y2 = r2 * 0.8
                else:
                    # On the pillar: its height kept, sunk by the same share of its size.
                    d2 = d - 0.5 * (r - r2)
                    y2 = cy
                x2, z2 = zx + dx / d * d2, zz + dz / d * d2
            else:
                x2, z2 = zx + (x - zx) * SCALE, zz + (z - zz) * SCALE
                y2 = cy * SCALE
            for i in members:
                pos[i] = [-x2 + (pos[i][0] - cx) * SCALE, y2 + (pos[i][1] - cy) * SCALE, z2 + (pos[i][2] - cz) * SCALE]
            moved += 1
            per_zone[index] += 1
        for i in range(count):
            struct.pack_into('<3f', data, p_off + 12 * i, *pos[i])
        pa['min'] = [min(p[k] for p in pos) for k in range(3)]
        pa['max'] = [max(p[k] for p in pos) for k in range(3)]

print(f'{len(zones)} zones, {sum(1 for i in range(len(zones)) if spiked(i))} spiked; spheres: {moved} shrunk, {kept} kept, {beads} beads left')
print('spheres shrunk per zone:', per_zone)
if DRY:
    raise SystemExit('dry run: nothing written')
gltf['asset'].setdefault('extras', {})[MARK] = SCALE
text = json.dumps(gltf, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
out = bytearray(data[:12]) + struct.pack('<I', len(text)) + b'JSON' + text + data[20 + json_len:]
struct.pack_into('<I', out, 8, len(out))
open(PATH, 'wb').write(out)
print('written', PATH, len(out), 'bytes')
