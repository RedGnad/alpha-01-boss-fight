"""The consoles' markers on the mini-map, as one sheet of sprites (assets/images/ui/console-markers.png; founder, 27
Nov: "sur la mini map il faut beaucoup plus mettre en avant les consoles, avec couleurs et animations, c'est pas bon
qu'elles soient visibles et jaunes uniquement quand elles sont en train d'être faites"; the mock he validated:
docs/concept/ui/minimap-consoles.jpg). A marker is a diamond with a sign, so a console's state is said by a shape and
a sign as well as by a colour (Game Accessibility Guidelines, "Ensure no essential information is conveyed by a fixed
colour alone"; Xbox Accessibility Guideline 103), and a ring that fills with the work done.
Drawn white on nothing, the dark parts kept dark: the mini-map tints a sprite with its state's colour (a tint
multiplies, so white takes the colour and dark stays dark). Four columns by four rows of CELL px:
  row 0: to do (a full diamond, "!"), full (a full diamond, three dots: its three heroes), online (a dark diamond,
         its edge and a check), spent (the edge alone);
  rows 1 to 3: the ring at 1/12 to 12/12 of its turn, from the top, clockwise.
Run from the scene root (system Python, with Pillow): python3 tools/ui/make-console-markers.py
"""
import math

from PIL import Image, ImageDraw, ImageFont

CELL, SCALE = 64, 4
big = CELL * SCALE
sheet = Image.new('RGBA', (CELL * 4, CELL * 4), (0, 0, 0, 0))
DARK = (14, 12, 6, 255)
WHITE = (255, 255, 255, 255)


def cell():
    image = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    return image, ImageDraw.Draw(image)


def diamond(draw, half, fill, edge, width):
    c = big / 2
    points = [(c, c - half), (c + half, c), (c, c + half), (c - half, c)]
    draw.polygon(points, fill=fill)
    draw.line(points + points[:1], fill=edge, width=width, joint='curve')


def put(image, column, row):
    sheet.paste(image.resize((CELL, CELL), Image.LANCZOS), (column * CELL, row * CELL))


font = ImageFont.truetype('assets/fonts/ChakraPetch-Bold.ttf', int(big * 0.62))
image, draw = cell()
diamond(draw, big * 0.46, WHITE, DARK, 18)
draw.text((big / 2, big / 2 + 4), '!', fill=DARK, font=font, anchor='mm')
put(image, 0, 0)
image, draw = cell()
diamond(draw, big * 0.46, WHITE, DARK, 18)
for k in (-1, 0, 1):
    x = big / 2 + k * big * 0.17
    draw.ellipse([x - big * 0.06, big / 2 - big * 0.06, x + big * 0.06, big / 2 + big * 0.06], fill=DARK)
put(image, 1, 0)
image, draw = cell()
diamond(draw, big * 0.42, (16, 22, 30, 255), WHITE, 22)
c, k = big / 2, big * 0.11
draw.line([(c - k * 1.4, c), (c - k * 0.3, c + k), (c + k * 1.5, c - k * 1.1)], fill=WHITE, width=26, joint='curve')
put(image, 2, 0)
image, draw = cell()
diamond(draw, big * 0.38, (16, 20, 28, 200), WHITE, 16)
put(image, 3, 0)
for step in range(1, 13):
    image, draw = cell()
    inset = big * 0.07
    draw.arc([inset, inset, big - inset, big - inset], -90, -90 + 360 * step / 12, fill=WHITE, width=int(big * 0.11))
    put(image, (step - 1) % 4, 1 + (step - 1) // 4)
sheet.save('assets/images/ui/console-markers.png')
print('written', sheet.size)
