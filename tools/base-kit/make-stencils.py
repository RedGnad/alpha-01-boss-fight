"""The floor markings that name each space in front of its doors (founder, 26 Nov: "avoir des zones et une réflexion
sur l'espace"): white stencilled words in the HUD's own font, on a transparent ground, 16 cells of 512 x 128 px in one
1024 px image (2 columns, 8 rows), and the list of the words in their cells for the shell's builder.
Writes <out>/stencils.png and <out>/stencils.json. Run from the scene root:
  python3 tools/base-kit/make-stencils.py tools/base-kit/textures
"""
import json
import sys

from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1]
WORDS = ['REACTOR', 'RING', 'AIRLOCK', 'BRIDGE', 'OBSERVATORY', 'CREW QUARTERS', 'ENGINE ROOM', 'GENERATOR HALL', 'CARGO BAY',
         'CARGO HOLD', 'WEST GALLERY', 'EAST GALLERY', 'PASSAGE']
FONT = 'assets/fonts/ChakraPetch-Bold.ttf'
image = Image.new('RGBA', (1024, 1024), (255, 255, 255, 0))
draw = ImageDraw.Draw(image)
for i, word in enumerate(WORDS):
    size = 84
    while True:
        font = ImageFont.truetype(FONT, size)
        left, top, right, bottom = draw.textbbox((0, 0), word, font=font)
        if right - left <= 470 and bottom - top <= 96:
            break
        size -= 2
    cx, cy = (i % 2) * 512 + 256, (i // 2) * 128 + 64
    draw.text((cx - (left + right) / 2, cy - (top + bottom) / 2), word, font=font, fill=(235, 240, 245, 215))
    # A thin rule under the word, as on a painted deck.
    draw.rectangle([cx - 235, cy + 52, cx + 235, cy + 56], fill=(235, 240, 245, 215))
image.save(f'{OUT}/stencils.png')
json.dump(WORDS, open(f'{OUT}/stencils.json', 'w'))
print(len(WORDS), 'words')
