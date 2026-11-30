"""Lights the key art of the three heroes (docs/concept/ui/key-art-three-classes.png, a picture taken in the game) with a
violet-red light, low and in front of them, as if the Parasite stood there (founder, 30 Nov 2026: "on peut mettre une
lumière rouge devant les 3 personnages ? Pour l'effet dramatique sur ce visuel", then "un peu plus violette rouge", and
of two tints, "2"). Done on the picture: a scene light does not colour the avatars' suits in the Explorer.
Each hero is a hand-drawn mask; inside it the light falls off toward the outline and toward the head; what shines by
itself (visors, lamps, the maul) keeps its colour; the room behind falls back, with a red haze over the deck.
Run from the scene root (system Python, with Pillow), on the picture tools/ui/remove-earth.py gives, then
tools/ui/make-thumbnail.py on the result:
  python3 -I tools/ui/light-key-art.py <without the Earth.png> docs/concept/ui/key-art-red.png 0.88 0.52 0.55 0.55 0.4
The numbers: strength, the room's share of its light, the light left on the walls, the haze, how violet the red is.
"""
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

def masks(size):
    w, h = size
    out = []
    def fig(shapes):
        m = Image.new('L', (w, h), 0)
        d = ImageDraw.Draw(m)
        for kind, pts in shapes:
            if kind == 'e':
                cx, cy, rx, ry = pts
                d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
            else:
                d.polygon(pts, fill=255)
        return m
    # The maul stays out of it: it shines by itself.
    bulwark = fig([
        ('e', (952, 504, 94, 92)), ('p', [(840, 488), (1064, 488), (1064, 548), (840, 548)]),
        ('p', [(765, 690), (775, 660), (800, 632), (850, 612), (900, 600), (1000, 598), (1060, 608), (1110, 632), (1138, 665), (1138, 690), (1110, 697), (1070, 690), (1066, 760), (1074, 808), (1040, 818), (1034, 878), (1058, 930), (1060, 1000), (1072, 1018), (1072, 1172), (832, 1172), (832, 1015), (845, 1000), (848, 930), (865, 878), (868, 812), (836, 808), (848, 740), (850, 690), (800, 697)]),
        ('p', [(800, 697), (850, 690), (845, 760), (812, 830), (802, 850), (802, 900), (770, 912), (728, 906), (718, 880), (722, 840), (745, 790), (780, 730)]),
        ('p', [(1066, 690), (1112, 692), (1116, 760), (1104, 800), (1130, 836), (1142, 900), (1140, 1000), (1120, 1070), (1086, 1078), (1074, 1020), (1084, 968), (1052, 860), (1060, 800)]),
        ('p', [(738, 812), (776, 800), (806, 930), (790, 952), (768, 940)]),
    ])
    shooter = fig([
        ('e', (482, 596, 82, 78)), ('e', (410, 570, 18, 18)),
        ('p', [(430, 690), (470, 676), (540, 676), (560, 690), (600, 715), (616, 738), (580, 740), (575, 800), (556, 850), (530, 870), (545, 905), (568, 940), (555, 960), (548, 1172), (380, 1172), (384, 965), (388, 930), (398, 870), (400, 800), (440, 730)]),
        ('p', [(314, 655), (384, 650), (430, 700), (448, 720), (450, 750), (520, 760), (530, 830), (440, 835), (360, 860), (322, 830), (350, 790), (340, 720), (318, 710)]),
    ])
    medic = fig([
        ('e', (1408, 598, 82, 72)), ('p', [(1390, 518), (1430, 518), (1430, 540), (1390, 540)]),
        ('p', [(1330, 690), (1400, 676), (1450, 678), (1500, 690), (1550, 715), (1556, 740), (1510, 740), (1516, 830), (1482, 840), (1480, 905), (1500, 940), (1500, 965), (1510, 1172), (1342, 1172), (1342, 965), (1346, 930), (1362, 880), (1360, 825), (1332, 820), (1330, 770)]),
        ('p', [(1300, 700), (1336, 680), (1366, 690), (1366, 760), (1330, 800), (1300, 826), (1268, 800), (1264, 770)]),
        ('p', [(1506, 740), (1552, 742), (1552, 820), (1570, 872), (1582, 968), (1570, 1020), (1552, 1100), (1526, 1100), (1526, 1020), (1508, 880)]),
    ])
    return bulwark, shooter, medic


def gradient(size, top, bottom, y0, y1):
    """A vertical ramp of `top` at y0 to `bottom` at y1."""
    w, h = size
    ramp = Image.new('L', (1, h))
    for y in range(h):
        t = max(0.0, min(1.0, (y - y0) / (y1 - y0)))
        ramp.putpixel((0, y), int(255 * (top + (bottom - top) * t)))
    return ramp.resize((w, h))


def radial(size, cx, cy, rx, ry, power=1.6):
    w, h = size
    s = 8
    small = Image.new('L', (w // s, h // s))
    px = small.load()
    for y in range(h // s):
        for x in range(w // s):
            d = (((x * s - cx) / rx) ** 2 + ((y * s - cy) / ry) ** 2) ** 0.5
            px[x, y] = int(255 * max(0.0, 1 - d) ** power)
    return small.resize((w, h), Image.BICUBIC)


def light(art, strength, ambient, floor, haze, violet=0.15):
    base = art.convert('RGB')
    size = base.size
    figs = masks(size)
    figure = Image.new('L', size, 0)
    for m in figs:
        figure = ImageChops.lighter(figure, m)
    soft = figure.filter(ImageFilter.GaussianBlur(3))
    # The form: a figure's inside rounds toward the light, its outline turns away from it; the light stands low.
    form = figure.filter(ImageFilter.GaussianBlur(20)).point(lambda v: max(0, min(255, int((v - 92) * 1.6))))
    lows = gradient(size, 0.42, 1.0, 430, 1010)
    key = ImageChops.multiply(ImageChops.multiply(form, lows), soft)
    # The walls and the capsules behind catch what is left of it, near the deck.
    far = ImageChops.multiply(gradient(size, 0.0, floor, 560, 1172), ImageChops.invert(soft))
    far = ImageChops.multiply(far, radial(size, 950, 1250, 1250, 900, 0.8))
    k = ImageChops.add(key, far)
    # What shines by itself keeps its colour: the visors, the lamps, the blue of the maul.
    r, g, b = base.split()
    glow = ImageChops.subtract(b, r).point(lambda v: max(0, min(255, (v - 8) * 14)))
    bright = ImageChops.lighter(g, b).point(lambda v: max(0, min(255, (v - 205) * 8)))
    shine = ImageChops.multiply(glow, bright).filter(ImageFilter.GaussianBlur(2))
    k = ImageChops.multiply(k, ImageChops.invert(shine))
    k = k.point(lambda v: int(v * strength))
    # The room falls back.
    dark = base.point(lambda v: int(v * ambient))
    keep = ImageChops.lighter(shine, gradient(size, 1.0, 0.0, 300, 640))
    room = Image.composite(base, dark, keep)
    lum = base.convert('L').point(lambda v: min(255, int(255 * (v / 255) ** 0.85)))
    red = Image.merge('RGB', (lum.point(lambda v: min(255, int(v * 1.15))), lum.point(lambda v: int(v * 0.10)), lum.point(lambda v: int(v * violet))))
    lit = Image.composite(red, room, k)
    # A red breath rising from the deck in front of them.
    breath = radial(size, 950, 1330, 1300, 720, 1.5).point(lambda v: int(v * haze))
    breath = ImageChops.multiply(breath, ImageChops.invert(shine))
    hz = Image.merge('RGB', (breath.point(lambda v: int(v * 0.85)), breath.point(lambda v: int(v * 0.08)), breath.point(lambda v: int(v * violet * 1.25))))
    return ImageChops.screen(lit, hz)


if __name__ == '__main__':
    src, out, strength, ambient, floor, haze, violet = sys.argv[1], sys.argv[2], *map(float, sys.argv[3:8])
    lit = light(Image.open(src), strength, ambient, floor, haze, violet)
    lit.save(out, optimize=True)
    print(out, lit.size)
