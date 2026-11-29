"""The round ship v2, a concept (founder, 23 Nov 2026, after testing v1: "dans l'ancienne version il fallait des fois
passer par plusieurs pièces pour accéder aux consoles. Là toutes les salles de consoles sont connectées au couloir
circulaire... une v2 un peu plus complexe... une plus grande map"). Draws its plan for review, north up, labels in
French (the drawing is for the founder):
  python3 tools/ship/round/concept-v2-plan.py <out.png>

Two rings: the ring around the reactor (the mimic's patrol) and an outer gallery along the hull, a vaulted tube lined
with round portholes, joined by four rooms. The consoles hang off the outer gallery, so every console is three spaces
from the ring: a room, a passage, the gallery. 80 m (5 x 5 parcels), centre (40, 40); angles counter-clockwise from
east, north is 90.
"""
import math
import sys

from PIL import Image, ImageDraw, ImageFont

C = (40.0, 40.0)
SIZE = 80
HULL = 39.5
REACTOR = 16.0
RING_OUT = 22.0          # the ring: 16 to 22, centre line 19, a lap of 119 m
INNER_OUT = 29.5         # the four rooms joining the ring and the gallery
MIDDLE_OUT = 35.0        # passages, the two console halls, the bridge
GALLERY_IN = MIDDLE_OUT  # the gallery: 35 to the hull, 4.3 m wide

REACTOR_DOORS = [(90, 6.4), (270, 6.4)]
RING_DOORS = [(270, 6.4, 'sas'), (215, 4.4, ''), (145, 4.4, ''), (325, 4.4, ''), (35, 4.4, '')]
ROOMS = [  # inner layer, joining the ring to the gallery
    ('SALLE DES\nMACHINES', 195, 240),
    ('QUARTIERS', 125, 165),
    ('SOUTE', 300, 345),
    ('OBSERVATION', 15, 55),
]
PASSAGES = [(232, 4.4), (133, 4.4), (308, 4.4), (23, 4.4)]  # through the middle layer, room to gallery
HALLS = [  # console halls in the middle layer, one door on the gallery, the console at the far end
    ('HALL DU\nGÉNÉRATEUR', 180, 215, 211, 184),
    ('CALE', 325, 360, 329, 356),
]
BRIDGE = ('PASSERELLE', 65, 115)  # middle layer and gallery: the gallery runs through it
GALLERIES = [(115, 232), (308, 425)]  # west: 115 to 232; east: 308 to 65 (+360); both open into the bridge
LOBBY = (255, 285)  # middle layer and gallery, outside the ship; the airlock tube crosses the inner layer at 270
TUBE = (270, 4.4)
CONSOLES = [(184, 32.2), (90, 30.6), (356, 32.2)]
TURRETS = [(180, 19), (0, 19)]
BLOCKS = [('round', 203, 25.8, 2.2), ('box', 336, 25.8, 2.0), ('box', 156, 25.8, 1.6), ('round', 46, 26.0, 1.5),
          ('box', 77, 33.2, 1.3), ('box', 103, 33.2, 1.3), ('box', 200, 32.2, 1.2), ('box', 342, 32.2, 1.2)]

PX = 14
img = Image.new('RGB', (SIZE * PX, SIZE * PX + 130), (14, 16, 22))
d = ImageDraw.Draw(img)
try:
    font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 17)
    small = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 13)
    big = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 22)
except OSError:
    font = small = big = ImageFont.load_default()


def at(angle, radius):
    a = math.radians(angle)
    return C[0] + radius * math.cos(a), C[1] + radius * math.sin(a)


def p(x, z):
    return (x * PX, (SIZE - z) * PX)


def box(r):
    cx, cy = p(*C)
    return [cx - r * PX, cy - r * PX, cx + r * PX, cy + r * PX]


def band(r0, r1, a0, a1, fill):
    """An annular sector from r0 to r1, a0 to a1 counter-clockwise."""
    pts = []
    steps = max(2, int(abs(a1 - a0) / 2))
    for k in range(steps + 1):
        pts.append(p(*at(a0 + (a1 - a0) * k / steps, r1)))
    for k in range(steps, -1, -1):
        pts.append(p(*at(a0 + (a1 - a0) * k / steps, r0)))
    d.polygon(pts, fill=fill)


def arc(r, a0, a1, fill, width):
    d.arc(box(r), -a1, -a0, fill=fill, width=width)


def radial(a, r0, r1, fill, width):
    d.line([p(*at(a, r0)), p(*at(a, r1))], fill=fill, width=width)


def label(text, angle, radius, f=font, color=(225, 232, 240)):
    x, y = p(*at(angle, radius))
    bb = d.multiline_textbbox((0, 0), text, font=f, align='center')
    d.multiline_text((x - (bb[2] - bb[0]) / 2, y - (bb[3] - bb[1]) / 2), text, font=f, fill=color, align='center')


WALL = (205, 214, 226)
DOOR = (60, 225, 255)
CLOSED = (24, 27, 34)
ROOM = (64, 52, 84)
HALL = (34, 70, 74)
GALLERY = (52, 66, 92)
RING = (70, 76, 88)

d.ellipse(box(HULL), fill=CLOSED)
for name, a0, a1 in ROOMS:
    band(RING_OUT, INNER_OUT, a0, a1, ROOM)
for a0, a1 in GALLERIES:
    band(GALLERY_IN, HULL, a0, a1, GALLERY)
band(INNER_OUT, HULL, BRIDGE[1], BRIDGE[2], (90, 70, 60))
for name, a0, a1, door, console in HALLS:
    band(INNER_OUT, MIDDLE_OUT, a0, a1, HALL)
for a, w in PASSAGES:
    half = math.degrees(w / 2 / ((INNER_OUT + MIDDLE_OUT) / 2))
    band(INNER_OUT, MIDDLE_OUT, a - half, a + half, GALLERY)
band(INNER_OUT, HULL, LOBBY[0], LOBBY[1], (46, 58, 82))
half = math.degrees(TUBE[1] / 2 / 26)
band(RING_OUT, INNER_OUT, TUBE[0] - half, TUBE[0] + half, (46, 58, 82))
d.ellipse(box(RING_OUT), fill=RING)
d.ellipse(box(REACTOR), fill=(52, 58, 72))
d.ellipse(box(5.85), fill=(40, 120, 140), outline=DOOR, width=2)
for k in range(4):
    x, y = p(*at(45 + 90 * k, 10))
    d.rectangle([x - 7, y - 7, x + 7, y + 7], fill=(150, 158, 170))


def wall_circle(r, doors, width=4):
    cuts = sorted((a - math.degrees(w / 2 / r), a + math.degrees(w / 2 / r)) for a, w, *_ in doors)
    start = cuts[-1][1] - 360 if cuts else 0
    for c0, c1 in cuts:
        arc(r, start, c0, WALL, width)
        arc(r, c0, c1, DOOR, 3)
        start = c1
    if not cuts:
        arc(r, 0, 360, WALL, width)


arc(HULL, 0, 360, WALL, 6)
wall_circle(REACTOR, REACTOR_DOORS)
wall_circle(RING_OUT, [(a, w) for a, w, _ in RING_DOORS])
# Outlines of the inner rooms, the halls, the bridge, the lobby, the passages and the galleries.
for name, a0, a1 in ROOMS:
    arc(INNER_OUT, a0, a1, WALL, 4)
    radial(a0, RING_OUT, INNER_OUT, WALL, 4)
    radial(a1, RING_OUT, INNER_OUT, WALL, 4)
for name, a0, a1, door, console in HALLS:
    arc(INNER_OUT, a0, a1, WALL, 4)
    radial(a0, INNER_OUT, MIDDLE_OUT, WALL, 4)
    radial(a1, INNER_OUT, MIDDLE_OUT, WALL, 4)
for a0, a1 in GALLERIES:
    arc(GALLERY_IN, a0, a1, WALL, 4)
radial(BRIDGE[1], INNER_OUT, GALLERY_IN, WALL, 4)
radial(BRIDGE[2], INNER_OUT, GALLERY_IN, WALL, 4)
arc(INNER_OUT, BRIDGE[1], BRIDGE[2], WALL, 4)
for a, w in PASSAGES:
    half = math.degrees(w / 2 / 32)
    radial(a - half, INNER_OUT, MIDDLE_OUT, WALL, 3)
    radial(a + half, INNER_OUT, MIDDLE_OUT, WALL, 3)
    arc(INNER_OUT, a - half, a + half, DOOR, 3)
    arc(MIDDLE_OUT, a - half, a + half, DOOR, 3)
for name, a0, a1, door, console in HALLS:
    half = math.degrees(4.4 / 2 / MIDDLE_OUT)
    arc(MIDDLE_OUT, door - half, door + half, DOOR, 5)
for a in (LOBBY[0], LOBBY[1]):
    radial(a, INNER_OUT, HULL, WALL, 4)
arc(INNER_OUT, LOBBY[0], LOBBY[1], WALL, 4)
half = math.degrees(TUBE[1] / 2 / 26)
radial(TUBE[0] - half, RING_OUT, INNER_OUT, WALL, 3)
radial(TUBE[0] + half, RING_OUT, INNER_OUT, WALL, 3)
arc(INNER_OUT, TUBE[0] - half, TUBE[0] + half, (224, 72, 95), 5)
# Gallery ends, round portholes along the gallery, the bridge and the lobby.
for a in (232, 308):
    radial(a, GALLERY_IN, HULL, WALL, 4)
spans = [(115, 232), (308, 425), (65, 115), LOBBY]
for a0, a1 in spans:
    count = int(math.radians(a1 - a0) * HULL // 7)
    for k in range(count):
        x, y = p(*at(a0 + (a1 - a0) * (k + 0.5) / count, HULL - 0.2))
        d.ellipse([x - 12, y - 12, x + 12, y + 12], fill=(150, 220, 255), outline=(20, 30, 40), width=2)
for shape, a, r, s in BLOCKS:
    x, y = p(*at(a, r))
    h = s * PX
    if shape == 'round':
        d.ellipse([x - h, y - h, x + h, y + h], fill=(120, 128, 140), outline=WALL, width=2)
    else:
        d.rectangle([x - h, y - h, x + h, y + h], fill=(120, 128, 140), outline=WALL, width=2)
for a, r in CONSOLES:
    x, y = p(*at(a, r))
    d.rectangle([x - 11, y - 11, x + 11, y + 11], fill=(255, 205, 60), outline=(30, 30, 30), width=2)
for a, r in TURRETS:
    x, y = p(*at(a, r))
    d.polygon([(x, y - 12), (x - 11, y + 9), (x + 11, y + 9)], fill=(240, 80, 90))
x, y = p(*at(270, 31.5))
d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(255, 255, 255))
for a in (262, 270, 278):
    x, y = p(*at(a, 36.5))
    d.ellipse([x - 12, y - 12, x + 12, y + 12], outline=(255, 255, 255), width=3)

label('RÉACTEUR', 90, 8.5, big)
label('ANNEAU (patrouille 119 m)', 112, 19, small)
for name, a0, a1 in ROOMS:
    label(name, (a0 + a1) / 2 + (6 if name == 'SOUTE' else 0), 27.5, small)
for name, a0, a1, door, console in HALLS:
    label(name, (a0 + a1) / 2 + 3, 32.2, small)
label('PASSERELLE', 90, 37.3)
label('GALERIE', 160, 37.25, small)
label('GALERIE', 20, 37.25, small)
label('LOBBY + sas', 270, 34.0, small)
label('machinerie', 90, 25.8, small, (110, 116, 128))

y0 = SIZE * PX + 14
d.rectangle([20, y0, 20 + 10 * PX, y0 + 6], fill=WALL)
d.text((20, y0 + 12), '10 m', font=small, fill=WALL)
items = [((255, 205, 60), 'console'), ((240, 80, 90), 'tourelle'), ((150, 220, 255), 'hublot rond'), (DOOR, 'porte'), ((255, 255, 255), 'spawn et capsules')]
x = 200
for color, text in items:
    d.rectangle([x, y0, x + 16, y0 + 16], fill=color)
    d.text((x + 22, y0), text, font=font, fill=(220, 226, 234))
    x += 22 + d.textbbox((0, 0), text, font=font)[2] + 24
d.text((20, y0 + 42), 'Vaisseau rond v2, 80 m (5 x 5 parcelles) : deux anneaux reliés par quatre salles,', font=font, fill=(220, 226, 234))
d.text((20, y0 + 64), 'la galerie : un tube voûté le long de la coque, bordé de hublots ; chaque console à trois espaces de l\'anneau.', font=font, fill=(220, 226, 234))
d.text((20, y0 + 86), 'Concept à valider. Nord en haut.', font=font, fill=(220, 226, 234))
img.save(sys.argv[1])
print('PLAN', sys.argv[1])
