"""Dresses the starry sky's faces: stars of unequal light, drawn sharp, and a coloured veil.
The stars (founder, 26 Nov: "les étoiles, on peut et doit faire en sorte qu'elles ne brillent pas toutes de la même
intensité non ? Un ciel spatial quoi... même si on doit pas en faire trop"): the render draws them all alike, as soft
discs. Each one is found for itself, taken out, and drawn again at the size the game ships: most faint and a pixel
wide, a few bright with a faint glow, each with a faint tint, cold or warm (a real sky: few bright stars, many faint
ones).
The veil (founder, 26 Nov: "ajouter un peu de noise texture coloré magenta ou magenta et jaune dans le ciel étoilé,
très subtil pour pas être du bruit mais pour apporter des choses intéressantes. À tester"): wisps of the mimic's
magenta with a little yellow in their hearts, never brighter than STRENGTH (a share of full white; 0.24 was "trop
discret", founder, 26 Nov), none near the horizon, none over the Earth or the ground. The wisps are drawn from each
pixel's direction in the sky, so they run across the faces' edges without a seam; they are computed small (they are
soft) and enlarged.
Reads <src>/<face>.png (the faces rendered by build-space-sky.py for a box `HALF` metres to a side from an eye `EYE`
metres up), writes <out>/<face>.png at the width the game ships (2048 by default); the ground is only resized. Then
cut-sky-tiles.py. Run from the scene root:
  python3 tools/sky/add-nebula.py <src dir> <out dir> [width]
"""
import math
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
# The width of a face as the game ships it (two images of 1024 px): the stars are drawn at that size, not shrunk.
WIDTH = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
Image.MAX_IMAGE_PIXELS = None
HALF, EYE = 200.0, 2.0
STRENGTH = 0.42
MAGENTA, YELLOW = (255, 40, 165), (255, 190, 70)
SMALL = 256
random.seed(26)


def hashed(x, y, z):
    n = (x * 374761393 + y * 668265263 + z * 2147483647) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


def noise(x, y, z):
    xi, yi, zi = math.floor(x), math.floor(y), math.floor(z)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)
    def at(i, j, k):
        return hashed(xi + i, yi + j, zi + k)
    x00 = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * u
    x10 = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * u
    x01 = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * u
    x11 = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * u
    y0 = x00 + (x10 - x00) * v
    y1 = x01 + (x11 - x01) * v
    return y0 + (y1 - y0) * w


def fbm(x, y, z):
    total, gain, size = 0.0, 0.5, 1.0
    for _ in range(4):
        total += noise(x * size, y * size, z * size) * gain
        gain *= 0.5
        size *= 2.03
    return total / 0.9375


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def veil(direction):
    """The veil's colour (0 to 1 a channel) in a direction of the sky (scene axes: x east, y up, z north)."""
    x, y, z = direction
    length = math.sqrt(x * x + y * y + z * z)
    x, y, z = x / length, y / length, z / length
    rise = smooth(0.06, 0.24, y)
    if rise <= 0:
        return (0, 0, 0)
    wisp = smooth(0.44, 0.8, fbm(x * 1.7 + 11.3, y * 1.7 + 4.1, z * 1.7 + 7.9))
    if wisp <= 0:
        return (0, 0, 0)
    warm = smooth(0.5, 0.72, fbm(x * 3.3 + 31.7, y * 3.3 + 17.3, z * 3.3 + 2.2)) * wisp
    amount = wisp * rise * STRENGTH
    return tuple((MAGENTA[c] * (1 - warm) + YELLOW[c] * warm) / 255 * amount for c in range(3))


def lift_stars(base, wide):
    """The stars of `base`, each found for itself (a small bright spot standing out of its surroundings, gathered
    pixel by pixel; `wide` is white where the sky is bare, so nothing of the Earth or the ground is taken), and `base`
    without them. A first version drew the stars' lots by square cells of the picture and multiplied all that lay in
    a cell, the sky's faint haze and the Earth's dark side with it, which showed as blocks (founder, 26 Nov: "des
    taches un peu pixelisées dans le ciel et sur la terre")."""
    w, h = base.size
    grey = base.convert('L')
    spots = ImageChops.subtract(grey, grey.filter(ImageFilter.GaussianBlur(7))).point(lambda v: 255 if v > 24 else 0)
    spots = ImageChops.multiply(spots, wide.point(lambda v: 255 if v > 250 else 0)).filter(ImageFilter.MaxFilter(3))
    data = spots.tobytes()
    lit = {i for i in range(len(data)) if data[i]}
    taken = bytearray(len(data))
    stars = []
    while lit:
        # One star: the spot's pixels, gathered from one of them.
        todo = [lit.pop()]
        star = []
        while todo:
            i = todo.pop()
            star.append(i)
            x = i % w
            for n in (i - w, i + w, i - 1 if x > 0 else -1, i + 1 if x < w - 1 else -1):
                if n in lit:
                    lit.remove(n)
                    todo.append(n)
        if len(star) > 400:
            continue
        for i in star:
            taken[i] = 255
        stars.append((sum(i % w for i in star) / len(star) + 0.5, sum(i // w for i in star) / len(star) + 0.5))
    # A little wider than the spots, so nothing of a star's soft edge stays behind.
    mask = Image.frombytes('L', (w, h), bytes(taken)).filter(ImageFilter.MaxFilter(5))
    return stars, ImageChops.subtract(base, ImageChops.multiply(base, Image.merge('RGB', (mask, mask, mask))))


def stamp(pixels, size, cx, cy, radius, colour, level):
    """A star drawn sharp: a disc `radius` pixels wide with one pixel of soft edge, added to what is there."""
    for y in range(int(cy - radius - 1), int(cy + radius + 2)):
        for x in range(int(cx - radius - 1), int(cx + radius + 2)):
            if not (0 <= x < size[0] and 0 <= y < size[1]):
                continue
            cover = max(0.0, min(1.0, radius + 0.5 - math.hypot(x + 0.5 - cx, y + 0.5 - cy)))
            if cover > 0:
                was = pixels[x, y]
                pixels[x, y] = tuple(min(255, int(was[k] + colour[k] * level * cover)) for k in range(3))


def draw_stars(sky, stars, scale):
    """The stars drawn again at the picture's own size, sharp, of unequal light (few bright, many faint: the cube
    keeps most lots low). Founder, 26 Nov: "les étoiles sont un peu floues, c'est le seul élément que je trouve flou":
    the render's soft discs, shrunk with the picture and haloed, came out 4 to 7 pixels wide."""
    pixels = sky.load()
    for cx, cy in stars:
        lot = random.random() ** 3
        t = random.random()
        colour = (255, 232, 205) if t < 0.2 else (208, 226, 255) if t < 0.5 else (255, 255, 255)
        stamp(pixels, sky.size, cx * scale, cy * scale, 0.55 + 0.8 * lot, colour, 0.3 + 0.7 * lot)
        if lot > 0.55:
            stamp(pixels, sky.size, cx * scale, cy * scale, 2.6, colour, 0.1 * lot)


# Each face: its small size, and the sky's direction at (u, v), u to the image's right, v down from its top.
WALLS = {'north': ((0, 0, 1), (1, 0, 0)), 'east': ((1, 0, 0), (0, 0, -1)), 'south': ((0, 0, -1), (-1, 0, 0)), 'west': ((-1, 0, 0), (0, 0, 1))}


def wall(forward, right):
    def at(u, v):
        r, up = (u - 0.5) * 2 * HALF, (1 - v) * HALF - EYE
        return (forward[0] * HALF + right[0] * r, up, forward[2] * HALF + right[2] * r)
    return at


def top(u, v):
    return ((u - 0.5) * 2 * HALF, HALF - EYE, (v - 0.5) * 2 * HALF)


for face in ('north', 'east', 'south', 'west', 'top'):
    base = Image.open(f'{SRC}/{face}.png').convert('RGB')
    w, h = SMALL, SMALL * base.height // base.width
    at = top if face == 'top' else wall(*WALLS[face])
    small = Image.new('RGB', (w, h))
    pixels = small.load()
    for j in range(h):
        for i in range(w):
            pixels[i, j] = tuple(int(c * 255) for c in veil(at((i + 0.5) / w, (j + 0.5) / h)))
    layer = small.resize(base.size, Image.BICUBIC).filter(ImageFilter.GaussianBlur(base.width / 400))
    # Nothing over what is already bright and wide (the Earth, the ground): the stars are too small to count.
    wide = base.convert('L').filter(ImageFilter.GaussianBlur(base.width / 180)).point(lambda v: 255 - max(0, min(255, (v - 14) * 9)))
    stars, bare = lift_stars(base, wide)
    # The Earth's night side is dark, yet the veil is behind the Earth: its whole disc is kept clear. The disc is the
    # one wide bright thing about as tall as it is wide, above the ground's strip (the stars are worn away first).
    sky = base.convert('L').crop((0, 0, base.width, int(base.height * 0.9))).resize((base.width // 8, int(base.height * 0.9) // 8))
    box = sky.point(lambda v: 255 if v > 60 else 0).filter(ImageFilter.MinFilter(5)).getbbox()
    if box and box[2] - box[0] > 30 and 0.8 < (box[2] - box[0]) / max(1, box[3] - box[1]) < 1.25:
        disc = Image.new('L', base.size, 255)
        grow = 3
        ImageDraw.Draw(disc).ellipse([(box[0] - grow) * 8, (box[1] - grow) * 8, (box[2] + grow) * 8, (box[3] + grow) * 8], fill=0)
        wide = ImageChops.multiply(wide, disc.filter(ImageFilter.GaussianBlur(10)))
    layer = ImageChops.multiply(layer, Image.merge('RGB', (wide, wide, wide)))
    # The sky without its stars and with its veil, brought to the shipped size; then the stars, drawn at that size.
    scale = WIDTH / base.width
    out = ImageChops.add(bare, layer).resize((WIDTH, round(base.height * scale)), Image.LANCZOS)
    draw_stars(out, stars, scale)
    out.save(f'{OUT}/{face}.png')
    print(face, out.size, len(stars), 'stars, veil up to', max(layer.getextrema(), key=lambda e: e[1])[1])
ground = Image.open(f'{SRC}/ground.png').convert('RGB')
ground.resize((WIDTH, WIDTH), Image.LANCZOS).save(f'{OUT}/ground.png')
