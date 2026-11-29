"""Cuts the sky box's faces, rendered n times bigger by tools/sky/build-space-sky.py (SKY_BOX_TILES=n), into images
of 1024 px: <face>_<row>_<column>.jpg, row 0 the face's top, column 0 its left (src/client/sky-box.ts lays them out).
A wall is n columns by n / 2 rows, the ceiling and the ground n by n. A third argument cuts fewer tiles than the
faces were rendered for: each face is first brought down to that many tiles' width (2: a face 2048 px wide, about the
screen's own sharpness at the default field of view, 16 images in all instead of 64 at 4). Run from the scene root:
  python3 tools/sky/cut-sky-tiles.py <dir of the big faces> assets/images/sky [tiles]
"""
import os
import sys

from PIL import Image

SRC, OUT = sys.argv[1], sys.argv[2]
TILES = int(sys.argv[3]) if len(sys.argv) > 3 else 0
Image.MAX_IMAGE_PIXELS = None
os.makedirs(OUT, exist_ok=True)
count = 0
for face in ('north', 'east', 'south', 'west', 'top', 'ground'):
    image = Image.open(f'{SRC}/{face}.png').convert('RGB')
    if TILES and image.width > TILES * 1024:
        image = image.resize((TILES * 1024, image.height * TILES * 1024 // image.width), Image.LANCZOS)
    for row in range(image.height // 1024):
        for column in range(image.width // 1024):
            image.crop((column * 1024, row * 1024, (column + 1) * 1024, (row + 1) * 1024)).save(f'{OUT}/{face}_{row}_{column}.jpg', quality=95)
            count += 1
    print(face, image.size)
print(count, 'tiles')
