"""Makes the base's textures from the passes of tools/base-kit/bake-tiles.py: each tile's colour darkened by its
occlusion (up to 60 %), then brought to the brightness the Sci-fi pack's surfaces had (TARGET: their mean colour was
201 of 255 for the light panels and the floor, 121 for the reactor's dark panels), so the scene's light falls on the
base as it did (founder, 26 Nov: "on avait fait un bon travail de lumière, c'était parfait avant"); the normal maps
as they are; the passes removed. Writes the plain colours as <dir>/plain/<tile>.jpg, with wall_dark.jpg and
wall_tech_dark.jpg (the reactor's walls), and <dir>/<tile>_normal.png, <dir>/wall_tech_emit_<state>.jpg. The textures
the shell loads, <dir>/<tile>.jpg, are made from the plain ones by tools/base-kit/enrich-tiles.py (the worked-metal
finish, validated by the founder on 26 Nov).
Run from the scene root:
  python3 tools/base-kit/finish-tiles.py tools/base-kit/textures
  python3 tools/base-kit/enrich-tiles.py tools/base-kit/textures/plain tools/base-kit/textures
"""
import os
import sys

from PIL import Image, ImageChops, ImageEnhance, ImageStat

DIR = sys.argv[1]
TARGET = {'wall': 201, 'plate': 201, 'deck': 201, 'wall_dark': 121}


def mean(image):
    return sum(ImageStat.Stat(image).mean) / 3


def gain_for(image, target):
    """The brightness gain that brings `image` to a mean of `target` (found in steps: the highlights clip)."""
    gain = 1.0
    for _ in range(6):
        gain *= target / mean(ImageEnhance.Brightness(image).enhance(gain))
    return gain


def brightened(image, gain):
    return ImageEnhance.Brightness(image).enhance(gain)


PLAIN = f'{DIR}/plain'
os.makedirs(PLAIN, exist_ok=True)
lit = {}
for tile in ('wall', 'wall_tech', 'plate', 'deck'):
    colour = Image.open(f'{DIR}/_{tile}_colour.png').convert('RGB')
    occlusion = Image.open(f'{DIR}/_{tile}_ao.png').convert('L').point(lambda v: int(255 * (0.4 + 0.6 * v / 255)))
    lit[tile] = ImageChops.multiply(colour, Image.merge('RGB', (occlusion, occlusion, occlusion)))
    Image.open(f'{DIR}/_{tile}_normal.png').convert('RGB').save(f'{DIR}/{tile}_normal.png')
for tile in ('plate', 'deck'):
    brightened(lit[tile], gain_for(lit[tile], TARGET[tile])).save(f'{PLAIN}/{tile}.jpg', quality=90)
# The equipment bay takes the calm wall's own gain, so its panels are the calm wall's panels and its equipment is
# darker on them; the same for the reactor's darker walls.
for suffix, target in (('', TARGET['wall']), ('_dark', TARGET['wall_dark'])):
    gain = gain_for(lit['wall'], target)
    brightened(lit['wall'], gain).save(f'{PLAIN}/wall{suffix}.jpg', quality=90)
    brightened(lit['wall_tech'], gain).save(f'{PLAIN}/wall_tech{suffix}.jpg', quality=90)
for state in ('intact', 'alert', 'taken'):
    Image.open(f'{DIR}/_wall_tech_emit_{state}.png').convert('RGB').save(f'{DIR}/wall_tech_emit_{state}.jpg', quality=90)
for name in os.listdir(DIR):
    if name.startswith('_'):
        os.remove(f'{DIR}/{name}')
for name in ('wall', 'wall_dark', 'wall_tech', 'wall_tech_dark', 'plate', 'deck'):
    print(name, round(mean(Image.open(f'{PLAIN}/{name}.jpg').convert('RGB'))))
