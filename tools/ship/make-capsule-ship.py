"""Repaints the Creator Hub's lab capsule to the ship's look (founder, 21 Nov: "ça correspond pas à fond à notre DA"),
keeping the model and its door clips: per-node material overrides do not reach the doors and the glass (skinned
meshes, measured in the Explorer on 21 Nov), so the colours are changed in the files instead.

Writes, next to the original in assets/asset-packs/lab_capsule_door/:
- TeleporterA_Color_ship.png and TeleporterB_Color_ship.png: the white turns to dark blue-grey metal (its shading
  kept), the green panels to the ship's cyan, the orange rails to steel blue;
- lab_capsule_door_ship.glb: the same model pointing at those two textures, its glass and its lamp tinted cyan.

Run with Blender's Python (numpy and the image API):
  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/ship/make-capsule-ship.py
"""
import bpy, json, os, struct
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FOLDER = os.path.join(ROOT, 'assets', 'asset-packs', 'lab_capsule_door')

METAL = np.array([0.16, 0.19, 0.25])  # the ship's dark blue-grey
CYAN = np.array([0.20, 0.78, 0.92])  # the ship's cyan (HUD_STYLE.colors.ship, a little darker)
STEEL = np.array([0.32, 0.42, 0.56])  # steel blue for the rails


def recolor(name):
    img = bpy.data.images.load(os.path.join(FOLDER, name + '.png'))
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    rgb = px[..., :3]
    lum = rgb @ np.array([0.299, 0.587, 0.114])
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    out = rgb.copy()
    # Light and grey: the white shell, as dark metal that keeps the texture's shading.
    grey = sat < 0.18
    shade = (0.55 + 0.75 * lum)[..., None]
    out = np.where((grey & (lum > 0.45))[..., None], METAL * shade, out)
    # Dark greys stay dark, pulled a little toward the metal's blue.
    dark = grey & (lum <= 0.45)
    out = np.where(dark[..., None], rgb * 0.75 + METAL * 0.25 * (lum[..., None] * 2), out)
    # Green-teal panels (green above red): the ship's cyan, at the panel's brightness.
    teal = (sat >= 0.18) & (g > r) & (b > r * 0.9)
    out = np.where(teal[..., None], CYAN * (0.45 + 0.9 * lum)[..., None], out)
    # Orange and yellow (red above blue): steel blue rails.
    warm = (sat >= 0.18) & (r > b) & ~teal
    out = np.where(warm[..., None], STEEL * (0.6 + 0.6 * lum)[..., None], out)
    px[..., :3] = np.clip(out, 0, 1)
    res = bpy.data.images.new(name + '_ship', w, h, alpha=True)
    res.pixels = px.ravel().tolist()
    res.filepath_raw = os.path.join(FOLDER, name + '_ship.png')
    res.file_format = 'PNG'
    res.save()
    print('wrote', name + '_ship.png')


def rewrite_glb():
    src = os.path.join(FOLDER, 'lab_capsule_door.glb')
    data = open(src, 'rb').read()
    off = 12
    chunks = []
    while off < len(data):
        length, kind = struct.unpack_from('<II', data, off)
        chunks.append([kind, data[off + 8:off + 8 + length]])
        off += 8 + length
    for chunk in chunks:
        if chunk[0] != 0x4E4F534A:
            continue
        gltf = json.loads(chunk[1])
        for image in gltf.get('images', []):
            uri = image.get('uri', '')
            if uri in ('TeleporterA_Color.png', 'TeleporterB_Color.png'):
                image['uri'] = uri.replace('.png', '_ship.png')
        for material in gltf.get('materials', []):
            pbr = material.setdefault('pbrMetallicRoughness', {})
            if material.get('name') == 'TranspMirror':
                pbr['baseColorFactor'] = [0.25, 0.85, 1.0, 0.32]
            if material.get('name') == 'LightVisible':
                pbr['baseColorFactor'] = [0.25, 0.89, 1.0, 1.0]
                material['emissiveFactor'] = [0.25, 0.89, 1.0]
        text = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
        chunk[1] = text + b' ' * ((4 - len(text) % 4) % 4)
    body = b''.join(struct.pack('<II', len(c[1]), c[0]) + c[1] for c in chunks)
    out = struct.pack('<III', 0x46546C67, 2, 12 + len(body)) + body
    open(os.path.join(FOLDER, 'lab_capsule_door_ship.glb'), 'wb').write(out)
    print('wrote lab_capsule_door_ship.glb', len(out))


recolor('TeleporterA_Color')
recolor('TeleporterB_Color')
rewrite_glb()
