"""The three classes' signs, painted on the back wall of their capsules (founder, 30 Nov 2026: "de grosses icônes
signifiantes au fond des capsules... qui fait comprendre en un clin d'oeil ce que c'est, simple et efficace et
lisible", then, of a first glowing plane: "pas bien collées au fond de la paroi et pas au milieu centrées... un logo
comme en peinture et pas un truc qui glow").

Each sign is a small model, assets/Models/ui/class-sign-<class>.glb: a patch of a cylinder that follows the capsule's
round back wall, its picture inside the file. The picture is a stencil sprayed in matt paint: flat, hard edged, a
little uneven, a few chips; no light of its own beyond a faint lift so it does not go muddy in the capsule's shade.
  - Bulwark: a shield; Shooter: a sight (a ring, four marks, a dot); Medic: a cross.
Each is its own mirror image, so the file's mirrored X changes nothing.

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
S = 1024         # drawn at twice the size, then halved
PAINT = {  # the class's colour (src/shared/classes.ts), lightened as a paint would be to read on dark metal
    'bulwark': (0.25, 0.55, 1.0),
    'shooter': (1.0, 0.55, 0.15),
    'medic': (0.3, 1.0, 0.5),
}
LIGHTEN = 0.4
LIFT = 0.3       # the share of the paint's colour given as its own light


def shield(draw):
    draw.polygon([(512, 96), (840, 200), (840, 520), (512, 930), (184, 520), (184, 200)], fill=255)
    draw.polygon([(512, 196), (748, 270), (748, 500), (512, 800), (276, 500), (276, 270)], fill=0)
    draw.rectangle([476, 196, 548, 800], fill=255)
    draw.rectangle([276, 400, 748, 472], fill=255)


def sight(draw):
    draw.ellipse([172, 172, 852, 852], fill=255)
    draw.ellipse([252, 252, 772, 772], fill=0)
    for box in ([476, 60, 548, 340], [476, 684, 548, 964], [60, 476, 340, 548], [684, 476, 964, 548]):
        draw.rectangle(box, fill=255)
    draw.ellipse([452, 452, 572, 572], fill=255)


def cross(draw):
    draw.rounded_rectangle([382, 132, 642, 892], radius=28, fill=255)
    draw.rounded_rectangle([132, 382, 892, 642], radius=28, fill=255)


def picture(shape, seed):
    """The stencil as an RGBA picture: white paint, uneven, chipped here and there."""
    rng = random.Random(seed)
    mask = Image.new('L', (S, S), 0)
    shape(ImageDraw.Draw(mask))
    # Chips: a coarse noise, kept where it peaks, bites small holes into the paint.
    noise = Image.effect_noise((S // 8, S // 8), 64).resize((S, S), Image.BICUBIC).filter(ImageFilter.GaussianBlur(5))
    chips = noise.point(lambda v: 255 if v > 176 else 0)
    # Scratches: a few thin strokes through it.
    draw = ImageDraw.Draw(chips)
    for _ in range(9):
        x, y = rng.uniform(120, 900), rng.uniform(120, 900)
        a, length = rng.uniform(0, math.pi), rng.uniform(60, 190)
        draw.line([(x, y), (x + math.cos(a) * length, y + math.sin(a) * length)], fill=255, width=rng.choice((3, 4, 5)))
    mask = ImageChops.subtract(mask, chips)
    # The paint is not even: a slow mottling of its white.
    tone = Image.effect_noise((S // 16, S // 16), 40).resize((S, S), Image.BICUBIC).filter(ImageFilter.GaussianBlur(12))
    tone = tone.point(lambda v: max(200, min(255, 228 + (v - 128) // 2)))
    out = Image.merge('RGBA', (tone, tone, tone, mask)).resize((512, 512), Image.LANCZOS)
    data = io.BytesIO()
    out.save(data, 'PNG', optimize=True)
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


def glb(name, png, colour):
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
    paint = [c + (1 - c) * LIGHTEN for c in colour]
    gltf = {
        'asset': {'version': '2.0', 'generator': 'tools/ui/make-class-signs.py'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'name': 'Class sign', 'mesh': 0}],
        'meshes': [{'name': 'Class sign', 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
        'materials': [{
            'name': f'Class paint {name}',
            'pbrMetallicRoughness': {'baseColorFactor': paint + [1.0], 'baseColorTexture': {'index': 0}, 'metallicFactor': 0.0, 'roughnessFactor': 0.92},
            'emissiveFactor': [c * LIFT for c in paint],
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


for seed, (name, shape) in enumerate((('bulwark', shield), ('shooter', sight), ('medic', cross))):
    print(*glb(name, picture(shape, seed + 7), PAINT[name]))
