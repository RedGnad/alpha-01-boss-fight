# Writes the two sprites of the possession (src/client/possession-fx.ts), white so the material and the particles tint
# them:
# - assets/images/spark.png, 64 x 64: a bright dot with a soft halo, for the sparks and the rising motes;
# - assets/images/ring.png, 256 x 256: a thin ring with soft edges, for the shock waves on the floor.
# Pure Python (zlib + struct), no dependency. Run from the scene root: python3 -I tools/vfx/make-possession-textures.py
import math
import struct
import zlib


def write_png(path, size, alpha_at):
    rows = []
    for y in range(size):
        row = bytearray([0])  # filter type 0 for this scanline
        for x in range(size):
            dx = (x + 0.5) / size * 2 - 1
            dy = (y + 0.5) / size * 2 - 1
            alpha = int(max(0, min(255, 255 * alpha_at(math.sqrt(dx * dx + dy * dy)))))
            row += bytes([255, 255, 255, alpha])
        rows.append(bytes(row))

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(b''.join(rows), 9))
    png += chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)
    print(path, 'written')


# A hard core to a third of the radius, then a halo falling off.
def spark(d):
    if d >= 1:
        return 0.0
    return 1.0 if d < 0.3 else (1 - (d - 0.3) / 0.7) ** 2.2


# A band centred at 0.82 of the radius, sharp outside and trailing inside, like a wave moving out.
def ring(d):
    centre = 0.82
    if d > centre:
        return max(0.0, 1 - (d - centre) / 0.06) ** 1.5
    return max(0.0, 1 - (centre - d) / 0.22) ** 2.0


write_png('assets/images/spark.png', 64, spark)
write_png('assets/images/ring.png', 256, ring)
