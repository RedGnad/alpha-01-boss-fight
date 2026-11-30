"""The key art of the three heroes (docs/concept/ui/key-art-three-classes.png) without the Earth behind them: its disc,
seen through the dome, is painted over with the same night sky (founder, 30 Nov 2026: "une version de la miniature où on
voit pas la Terre derrière ?", then, of the two side by side: "met la 2 sur la vignette decentraland et itch").
What stands before the disc is outlined by hand (the rail, the wall, the lamp, the capsule, the maul, the heroes) and
kept; the dome's rib is painted again; the stars are as many and as bright as round it.
Run from the scene root (system Python, with Pillow), then tools/ui/light-key-art.py and tools/ui/make-thumbnail.py:
  python3 -I tools/ui/remove-earth.py docs/concept/ui/key-art-three-classes.png <out.png>
"""
import random, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

Z, OX = 1.7, 480
def pts(*zoom): return [(OX + x / Z, y / Z) for x, y in zoom]

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
w, h = im.size
mask = Image.new('L', (w * 2, h * 2), 0)
d = ImageDraw.Draw(mask)
def two(p): return [(x * 2, y * 2) for x, y in p]
cx, cy, r = 983, 447, 428
d.ellipse([2 * (cx - r), 2 * (cy - r), 2 * (cx + r), 2 * (cy + r)], fill=255)
# A soft rim, so the new sky melts into the picture's own.
mask = mask.filter(ImageFilter.GaussianBlur(30))
d = ImageDraw.Draw(mask)
keep = [
    # the rail and its light
    pts((-900, 400), (0, 458), (250, 491), (500, 515), (760, 532), (1000, 537), (1250, 534), (1450, 526), (1700, 508), (2400, 440),
        (2400, 580), (1700, 612), (1480, 628), (1250, 635), (1000, 640), (760, 637), (480, 627), (240, 602), (0, 574), (-900, 494)),
    # the wall under the dome
    pts((-900, 1076), (300, 1076), (700, 1079), (1100, 1081), (1250, 1072), (1420, 1060), (1700, 1036), (1700, 2000), (-900, 2000)),
    # the lamp over the Shooter's capsule, and the capsule
    pts((150, 555), (227, 562), (222, 738), (262, 745), (286, 770), (280, 800), (284, 880), (262, 896), (228, 902), (224, 966), (200, 1004), (150, 1010), (40, 900), (40, 730), (138, 730)),
    pts((120, 1030), (180, 1030), (225, 1040), (265, 1060), (300, 1085), (335, 1120), (335, 1300), (120, 1300)),
    # the maul and its glow
    pts((290, 626), (334, 622), (348, 700), (392, 752), (402, 850), (416, 900), (446, 1030), (478, 1200), (390, 1200), (354, 1060), (328, 920), (308, 860), (298, 770), (306, 740)),
    # the Bulwark
    pts((610, 830), (650, 830), (650, 916), (610, 916)), pts((955, 832), (996, 832), (996, 916), (955, 916)),
    pts((480, 1300), (484, 1142), (530, 1072), (600, 1036), (636, 1030), (668, 1020), (690, 1008), (700, 985), (906, 985), (912, 1008), (938, 1020), (968, 1030), (1010, 1032), (1080, 1072), (1121, 1142), (1124, 1300)),
    # the Medic: the ear, the lamp, the body
    pts((1417, 1002), (1450, 1002), (1450, 1058), (1417, 1058)), pts((1550, 874), (1620, 874), (1620, 920), (1550, 920)), pts((1446, 1060), (1800, 1060), (1800, 1300), (1446, 1300)),
]
for p in keep: d.polygon(two(p), fill=0)
def keep_ellipse(x, y, rx, ry):
    (ex, ey), = pts((x, y))
    rx, ry = rx / Z, ry / Z
    d.ellipse([2 * (ex - rx), 2 * (ey - ry), 2 * (ex + rx), 2 * (ey + ry)], fill=0)
keep_ellipse(803.5, 853, 162.5, 154.5)
keep_ellipse(1584, 1012, 142, 127)
mask = mask.resize((w, h), Image.LANCZOS)
# The sky's own colour round the disc, carried across it.
def avg(box): return im.crop(box).resize((1, 1), Image.BOX).getpixel((0, 0))
spots = [((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, avg(b)) for b in ((640, 5, 900, 50), (1120, 5, 1400, 50), (540, 60, 610, 200), (1420, 60, 1600, 260), (488, 390, 515, 440), (1390, 400, 1480, 470))]
gw, gh = 96, 60
grid = Image.new('RGB', (gw, gh))
for gy in range(gh):
    for gx in range(gw):
        x, y = gx * w / gw, gy * h / gh
        tot, col = 0.0, [0.0, 0.0, 0.0]
        for sx, sy, c in spots:
            k = 1 / (((x - sx) ** 2 + (y - sy) ** 2) + 9000) ** 1.1
            tot += k
            for i in range(3): col[i] += c[i] * k
        grid.putpixel((gx, gy), tuple(int(v / tot) for v in col))
sky = grid.resize((w, h), Image.BICUBIC)
# The stars, as many and as bright as round it.
rng = random.Random(41)
stars = Image.new('L', (w * 2, h * 2), 0)
sd = ImageDraw.Draw(stars)
for _ in range(170):
    x, y = rng.uniform(cx - r, cx + r), rng.uniform(cy - r, cy + r)
    size = rng.choice((1.0, 1.2, 1.4, 1.8, 2.4, 3.0, 4.2))
    sd.ellipse([2 * x - size, 2 * y - size, 2 * x + size, 2 * y + size], fill=int(rng.uniform(90, 235)))
stars = stars.resize((w, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.5))
sky = Image.composite(Image.new('RGB', (w, h), (232, 226, 232)), sky, stars)
# The dome's rib crosses the disc: painted again over the new sky.
rib = Image.new('L', (w * 2, h * 2), 0)
bd = ImageDraw.Draw(rib)
bd.polygon(two(pts((820, -10), (846, -10), (900, 122), (962, 262), (1061, 537), (1018, 537), (930, 290), (866, 122))), fill=255)
bd.polygon(two(pts((1047, 636), (1095, 636), (1136, 800), (1166, 1082), (1114, 1082), (1091, 850))), fill=255)
rib = rib.resize((w, h), Image.LANCZOS)
sky = Image.composite(Image.new('RGB', (w, h), (27, 22, 50)), sky, rib)
Image.composite(sky, im, mask.filter(ImageFilter.GaussianBlur(0.9))).save(out, optimize=True)
