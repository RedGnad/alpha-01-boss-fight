# Writes assets/images/smoke.png: a 64 x 64 soft round puff (white, alpha falling off from the centre, with a little
# fixed-seed noise so puffs do not look like discs), for the class capsules' smoke (src/client/class-pads.ts).
# Pure Python (zlib + struct), no dependency. Run from the scene root: python3 -I tools/vfx/make-smoke-texture.py
import math
import random
import struct
import zlib

SIZE = 64
random.seed(7)
rows = []
for y in range(SIZE):
    row = bytearray([0])  # filter type 0 for this scanline
    for x in range(SIZE):
        dx = (x + 0.5) / SIZE * 2 - 1
        dy = (y + 0.5) / SIZE * 2 - 1
        d = math.sqrt(dx * dx + dy * dy)
        soft = max(0.0, 1.0 - d) ** 1.6
        noise = 0.85 + 0.3 * random.random()
        alpha = int(max(0, min(255, 255 * soft * noise)))
        row += bytes([255, 255, 255, alpha])
    rows.append(bytes(row))

def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xFFFFFFFF)

png = b'\x89PNG\r\n\x1a\n'
png += chunk(b'IHDR', struct.pack('>IIBBBBB', SIZE, SIZE, 8, 6, 0, 0, 0))
png += chunk(b'IDAT', zlib.compress(b''.join(rows), 9))
png += chunk(b'IEND', b'')
with open('assets/images/smoke.png', 'wb') as f:
    f.write(png)
print('assets/images/smoke.png written')
