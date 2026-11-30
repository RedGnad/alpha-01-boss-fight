"""The three classes' signs, painted on the back wall of their capsules (founder, 30 Nov 2026: "de grosses icônes
signifiantes au fond des capsules... qui fait comprendre en un clin d'oeil ce que c'est, simple et efficace et
lisible"; of a first glowing plane: "pas bien collées au fond de la paroi et pas au milieu centrées... un logo comme
en peinture et pas un truc qui glow"; of the first plain stencils: "du basique de basique, j'aimerais des icônes plus
travaillées avec des contours en rond ou un fond rond", and of four mockups, a ring, a full disc, a dial and two
paints: "je choisis 3").

Each sign is a small model, assets/Models/ui/class-sign-<class>.glb: a patch of a cylinder that follows the capsule's
round back wall, its picture inside the file. The picture is a stencil sprayed in matt paint, in the class's colour
lightened: flat, hard edged, a little uneven, a few chips and scratches; no light of its own beyond a faint lift so
it does not go muddy in the capsule's shade.
  - the badge, the same for the three: a dial, a thin ring, graduations every ten degrees, an outer ring in three arcs;
  - Bulwark: a shield with a chevron cut in its heart; Shooter: a sight (two rings, eight marks, a dot); Medic: a
    cross with a pulse cut through it.

The patch is written round its own axis: the game stands it on the back wall's axis (CLASS_SIGN in
src/shared/config.ts, measured on the capsule's model). RADIUS is the wall's own radius less a few millimetres.
Run from the scene root (system Python, with Pillow): python3 tools/ui/make-class-signs.py
"""
import io, json, math, random, struct
from PIL import Image, ImageChops, ImageDraw, ImageFilter

RADIUS = 0.905   # metres from the axis: the wall is 0.93 away at the sign's height
ARC = 1.45       # metres along the wall
HEIGHT = 1.45    # metres
SEGMENTS = 16
S = 2048         # drawn at twice the size, then halved
C = S // 2
U = S / 1024     # the drawings below are written for a 1024 px square
PICTURE = 1024
PAINT = {  # the class's colour (src/shared/classes.ts)
    'bulwark': (0.25, 0.55, 1.0),
    'shooter': (1.0, 0.55, 0.15),
    'medic': (0.3, 1.0, 0.5),
}
LIGHTEN = 0.42   # lightened as a paint would be to read on the wall's blue
LIFT = 0.3       # the share of the paint's colour given as its own light


def poly(draw, points, k, fill, dy=0):
    draw.polygon([(C + x * k * U, C + (y + dy) * k * U) for x, y in points], fill=fill)


def shield_outline(scale=1.0, dy=0):
    top = [(-262, -250), (0, -322), (262, -250), (262, 10)]
    side = []
    for i in range(1, 13):
        t = i / 12
        # A curve from the right side down to the point.
        x = (1 - t) ** 2 * 262 + 2 * (1 - t) * t * 250 + t * t * 0
        y = (1 - t) ** 2 * 10 + 2 * (1 - t) * t * 235 + t * t * 345
        side.append((x, y))
    right = top + side
    left = [(-x, y) for x, y in reversed(side[:-1])] + [(-262, 10)]
    return [(x * scale, y * scale + dy) for x, y in right + left]


def shield(draw, k):
    poly(draw, shield_outline(), k, 255)
    poly(draw, shield_outline(0.80, 2), k, 0)
    poly(draw, shield_outline(0.62, 4), k, 255)
    # A chevron cut out of its heart.
    poly(draw, [(-118, -108), (0, 6), (118, -108), (118, -42), (0, 72), (-118, -42)], k, 0, dy=-8)


def sight(draw, k):
    def ring(r1, r0):
        draw.ellipse([C - r1 * k * U, C - r1 * k * U, C + r1 * k * U, C + r1 * k * U], fill=255)
        draw.ellipse([C - r0 * k * U, C - r0 * k * U, C + r0 * k * U, C + r0 * k * U], fill=0)
    ring(292, 238)
    for a in range(4):
        ca, sa = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2)
        px, py = -sa, ca
        pts = [(ca * 150 + px * 23, sa * 150 + py * 23), (ca * 345 + px * 23, sa * 345 + py * 23), (ca * 345 - px * 23, sa * 345 - py * 23), (ca * 150 - px * 23, sa * 150 - py * 23)]
        poly(draw, pts, k, 255)
    for a in range(4):
        b = math.pi / 4 + a * math.pi / 2
        ca, sa = math.cos(b), math.sin(b)
        px, py = -sa, ca
        pts = [(ca * 190 + px * 10, sa * 190 + py * 10), (ca * 238 + px * 10, sa * 238 + py * 10), (ca * 238 - px * 10, sa * 238 - py * 10), (ca * 190 - px * 10, sa * 190 - py * 10)]
        poly(draw, pts, k, 255)
    for r, fill in ((118, 255), (98, 0), (36, 255)):
        draw.ellipse([C - r * k * U, C - r * k * U, C + r * k * U, C + r * k * U], fill=fill)


def cross(draw, k):
    a, b, r = 108, 322, 26
    a, b, r = a * k * U, b * k * U, r * k * U
    draw.rounded_rectangle([C - a, C - b, C + a, C + b], radius=r, fill=255)
    draw.rounded_rectangle([C - b, C - a, C + b, C + a], radius=r, fill=255)
    # A pulse cut through it.
    line = [(-330, 0), (-170, 0), (-118, -62), (-62, 84), (0, -150), (58, 96), (104, 0), (330, 0)]
    draw.line([(C + x * k * U, C + y * k * U) for x, y in line], fill=0, width=int(26 * k * U), joint='curve')


GLYPH = {'bulwark': shield, 'shooter': sight, 'medic': cross}


def disc(r):
    m = Image.new('L', (S, S), 0)
    ImageDraw.Draw(m).ellipse([C - r * U, C - r * U, C + r * U, C + r * U], fill=255)
    return m


def band(r1, r0, gaps=(), gap_deg=0):
    m = ImageChops.subtract(disc(r1), disc(r0))
    d = ImageDraw.Draw(m)
    for g in gaps:
        d.pieslice([C - (r1 + 4) * U, C - (r1 + 4) * U, C + (r1 + 4) * U, C + (r1 + 4) * U], g - gap_deg / 2, g + gap_deg / 2, fill=0)
    return m


def glyph(name, k):
    m = Image.new('L', (S, S), 0)
    GLYPH[name](ImageDraw.Draw(m), k)
    return m


def wear(mask, seed):
    rng = random.Random(seed)
    random.seed(seed)
    noise = Image.effect_noise((128, 128), 64).resize((S, S), Image.BICUBIC).filter(ImageFilter.GaussianBlur(5 * U))
    chips = noise.point(lambda v: 255 if v > 180 else 0)
    d = ImageDraw.Draw(chips)
    for _ in range(8):
        x, y = rng.uniform(120, 900) * U, rng.uniform(120, 900) * U
        a, length = rng.uniform(0, math.pi), rng.uniform(60, 190) * U
        d.line([(x, y), (x + math.cos(a) * length, y + math.sin(a) * length)], fill=255, width=int(rng.choice((3, 4)) * U))
    return ImageChops.subtract(mask, chips)


def tone():
    t = Image.effect_noise((64, 64), 40).resize((S, S), Image.BICUBIC).filter(ImageFilter.GaussianBlur(12 * U))
    return t.point(lambda v: max(205, min(255, 230 + (v - 128) // 2)))


def tinted(t, colour):
    return Image.merge('RGB', [t.point(lambda v, c=c: int(v * c)) for c in colour])


def picture(name, seed):
    """The sign as a PNG: the dial and the class's glyph, in its lightened colour."""
    mask = ImageChops.lighter(band(492, 448, (90, 210, 330), 13), band(382, 366))
    d = ImageDraw.Draw(mask)
    for i in range(36):
        a = math.radians(i * 10)
        long = i % 3 == 0
        r0, r1 = (396, 432) if long else (404, 426)
        d.line([(C + math.cos(a) * r0 * U, C + math.sin(a) * r0 * U), (C + math.cos(a) * r1 * U, C + math.sin(a) * r1 * U)], fill=255, width=int((11 if long else 7) * U))
    mask = ImageChops.lighter(mask, glyph(name, 0.9))
    light = tuple(v + (1 - v) * LIGHTEN for v in PAINT[name])
    out = Image.merge('RGBA', (*tinted(tone(), light).split(), wear(mask, seed)))
    data = io.BytesIO()
    out.resize((PICTURE, PICTURE), Image.LANCZOS).save(data, 'PNG', optimize=True)
    return data.getvalue()


def patch():
    """A patch of the cylinder's inside, seen from the axis: positions, normals, texture coordinates, triangles."""
    half = ARC / RADIUS / 2
    positions, normals, uvs, indices = [], [], [], []
    for i in range(SEGMENTS + 1):
        t = i / SEGMENTS
        a = -half + 2 * half * t
        for v, y in ((0.0, HEIGHT / 2), (1.0, -HEIGHT / 2)):
            # The back wall is toward -Z; the normal looks back at the axis.
            positions.append((math.sin(a) * RADIUS, y, -math.cos(a) * RADIUS))
            normals.append((-math.sin(a), 0.0, math.cos(a)))
            uvs.append((t, v))
    for i in range(SEGMENTS):
        a, b, c, d = 2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 3
        indices += [a, b, c, c, b, d]
    return positions, normals, uvs, indices


def glb(name, png):
    positions, normals, uvs, indices = patch()
    blobs = [
        b''.join(struct.pack('<3f', *p) for p in positions),
        b''.join(struct.pack('<3f', *n) for n in normals),
        b''.join(struct.pack('<2f', *t) for t in uvs),
        struct.pack(f'<{len(indices)}H', *indices),
        png,
    ]
    views, offset, binary = [], 0, b''
    for blob in blobs:
        blob += b'\0' * (-len(blob) % 4)
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(blob)})
        binary += blob
        offset += len(blob)
    views[4]['byteLength'] = len(png)
    gltf = {
        'asset': {'version': '2.0', 'generator': 'tools/ui/make-class-signs.py'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'name': 'Class sign', 'mesh': 0}],
        'meshes': [{'name': 'Class sign', 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
        'materials': [{
            'name': f'Class paint {name}',
            'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0.0, 'roughnessFactor': 0.92},
            'emissiveFactor': [LIFT, LIFT, LIFT],
            'emissiveTexture': {'index': 0},
            'alphaMode': 'MASK',
            'alphaCutoff': 0.5,
            'doubleSided': True,
        }],
        'textures': [{'source': 0, 'sampler': 0}],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'images': [{'bufferView': 4, 'mimeType': 'image/png'}],
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': len(positions), 'type': 'VEC3',
             'min': [min(p[k] for p in positions) for k in range(3)], 'max': [max(p[k] for p in positions) for k in range(3)]},
            {'bufferView': 1, 'componentType': 5126, 'count': len(normals), 'type': 'VEC3'},
            {'bufferView': 2, 'componentType': 5126, 'count': len(uvs), 'type': 'VEC2'},
            {'bufferView': 3, 'componentType': 5123, 'count': len(indices), 'type': 'SCALAR'},
        ],
        'bufferViews': views,
        'buffers': [{'byteLength': len(binary)}],
    }
    text = json.dumps(gltf, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    body = struct.pack('<I', len(text)) + b'JSON' + text + struct.pack('<I', len(binary)) + b'BIN\0' + binary
    path = f'assets/Models/ui/class-sign-{name}.glb'
    open(path, 'wb').write(b'glTF' + struct.pack('<II', 2, 12 + len(body)) + body)
    return path, 12 + len(body)


for seed, name in enumerate(('bulwark', 'shooter', 'medic')):
    print(*glb(name, picture(name, seed + 16)))
