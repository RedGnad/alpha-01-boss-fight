"""Writes the mimic's colour gradient for the HUD's bars (founder, 24 Nov 2026: "un gradient de couleur rouge magenta au
lieu de juste rouge ou magenta, pour l'HUD du boss"): the mimic's crimson (HUD_STYLE.colors.mimic) on the left, its
former magenta (HUD_STYLE.colors.mimicEnd, the mimic's colour until 23 Nov) on the right, 256 x 8 px. A bar stretches it
over its fill. Run from the scene root: python3 tools/ui/make-mimic-gradient.py
"""
from PIL import Image

LEFT = (0.95, 0.08, 0.16)
RIGHT = (1.0, 0.184, 0.702)
W, H = 256, 8
image = Image.new('RGBA', (W, H))
for x in range(W):
    t = x / (W - 1)
    rgb = tuple(round(255 * (a + (b - a) * t)) for a, b in zip(LEFT, RIGHT))
    for y in range(H):
        image.putpixel((x, y), rgb + (255,))
image.save('assets/images/ui/mimic-gradient.png')
print('written assets/images/ui/mimic-gradient.png')
