# Writes the HUD's textures (founder, 20 Nov: the HUD is the ship's terminal, docs/state.md):
# - assets/images/hud-frame.png, 96 x 96: the panel, cut at the top-left and bottom-right corners, a thin white edge
#   with a glow outside and a dark translucent fill. White so the HUD tints it (the class, the ship, the mimic);
#   drawn as nine slices, so its corners keep their shape at any panel size (slices of 24 px, 0.25 of the texture);
# - assets/images/hud-frame-lit.png: the same with a grey fill, so the tint colours the inside (a ready action);
# - assets/images/hud-chip.png, 32 x 32: a solid chip with cut corners (class badges, key labels);
# - assets/images/hud-scanlines.png, 8 x 512: faint horizontal lines every 4 px, stretched over the screen when the
#   player's infection runs high.
# Pure Python (zlib + struct), no dependency: python3 -I tools/ui/make-hud-frame.py (paths are from the scene root).
import math
import os
import struct
import zlib


ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def write_png(path, width, height, pixels):
    path = os.path.join(ROOT, path)
    raw = b''.join(b'\x00' + bytes(row) for row in pixels)

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(raw, 9))
    png += chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


def chamfer_distance(px, py, lo, hi, cut):
    return min(
        px - lo,
        hi - px,
        py - lo,
        hi - py,
        ((px - lo) + (py - lo) - cut) / math.sqrt(2),
        ((hi - px) + (hi - py) - cut) / math.sqrt(2),
    )


def panel(size, margin, cut, edge, fill, glow_alpha):
    rows = []
    for y in range(size):
        row = []
        for x in range(size):
            d = chamfer_distance(x + 0.5, y + 0.5, margin, size - margin, cut)
            if d < 0:
                glow = max(0.0, 1 + d / margin) ** 2 * glow_alpha
                row += [255, 255, 255, int(255 * glow)]
            elif d < edge:
                row += [255, 255, 255, 255]
            elif d < edge + 1:
                k = d - edge  # blend from the edge into the fill
                row += [int(255 * (1 - k) + c * k) for c in fill]
            else:
                row += list(fill)
        rows.append(row)
    return rows


# The panel: 96 px, a 10 px halo outside a 2.5 px edge, corners cut by 14 px, slices of 24 px (0.25).
SIZE, MARGIN, CUT, EDGE = 96, 10, 14, 2.5
write_png('assets/images/hud-frame.png', SIZE, SIZE, panel(SIZE, MARGIN, CUT, EDGE, (10, 16, 30, 214), 0.7))
# The same panel with a grey fill, so the tint colours the inside too: a ready action tile.
write_png('assets/images/hud-frame-lit.png', SIZE, SIZE, panel(SIZE, MARGIN, CUT, EDGE, (96, 96, 96, 226), 0.8))
# A small solid chip with cut corners and no halo: class badges and key labels, tinted.
CHIP = 32
chip = []
for y in range(CHIP):
    row = []
    for x in range(CHIP):
        d = chamfer_distance(x + 0.5, y + 0.5, 0, CHIP, 9)
        a = max(0.0, min(1.0, d + 0.5))
        row += [255, 255, 255, int(255 * a)]
    chip.append(row)
write_png('assets/images/hud-chip.png', CHIP, CHIP, chip)

LINES_W, LINES_H = 8, 512
rows = []
for y in range(LINES_H):
    alpha = 46 if y % 4 < 2 else 0
    rows.append([255, 255, 255, alpha] * LINES_W)
write_png('assets/images/hud-scanlines.png', LINES_W, LINES_H, rows)
print('hud-frame.png, hud-frame-lit.png, hud-chip.png and hud-scanlines.png written in assets/images')
