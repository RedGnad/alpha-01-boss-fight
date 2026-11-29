"""The whole base's frame and programme as two drawings, to look at before any model (founder, 27 Nov, after the
reactor hall's study: "c'est bien mieux. Par contre toute la base doit suivre la méthode pro, et même le lobby").

Read from the plan (round2-plan.json), so every room is at its real place and size:
- frame-plan.jpg: the base from above. Left, as built: rooms in a disc. Right, the proposal: one frame for the whole
  base (sixteen spokes from the reactor's wall to the hull, one under each rib of the reactor's dome; ring beams where
  the walls already run), the reactor's cradle, the lobby's own ribs and its line from the spawn to the airlock, and
  each room's job and strong object written on it;
- frame-cut.jpg: a cut from the lobby (south) to the bridge (north) through the reactor, heights to scale: where the
  base is low and where it is tall, as built and as proposed.
Run from the scene root (system Python, with Pillow):
  python3 tools/ship/round/study-base-frame.py tools/ship/round/round2-plan.json docs/concept/base-frame
"""
import json
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFont

PLAN, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
P = json.load(open(PLAN))['POLAR']
CX, CZ = P['centre']['x'], P['centre']['z']
HULL = P['hullR']
OVAL = P['oval']
SCALE = 11  # pixels a metre
BACK, WALLS, ROOM, FRAME, LIGHT, TEXT, ACCENT, FAINT = (16, 18, 26), (150, 154, 166), (52, 56, 68), (230, 232, 240), (70, 210, 255), (235, 236, 242), (255, 150, 40), (95, 100, 114)
ROOMS = (70, 74, 88)

# Each place's job in the station, and the one object it is known by (the blocks of the plan are the ones that
# exist today; a star marks what the proposal adds).
PROGRAMME = {
    'Reactor': ('THE HEART', 'final arena', 'the core in its cradle *'),
    'Ring': ('THE SPINE', 'the lap, the chase', 'a frame every 22.5 degrees *'),
    'Observation deck': ('OBSERVATION', 'a quiet end', 'the telescope'),
    'Crew quarters': ('CREW QUARTERS', 'a quiet end', 'the bunks'),
    'Engine room': ('ENGINE ROOM', 'fed by the heart', 'the turbine'),
    'Generator hall': ('GENERATORS', 'console West', 'the pumps'),
    'Cargo bay': ('CARGO BAY', 'stock', 'the crates'),
    'Cargo hold': ('CARGO HOLD', 'console East', 'the containers'),
    'Bridge': ('THE BRIDGE', 'console North', 'the chart tables, the view'),
    'West gallery': ('WEST GALLERY', 'the hull walk', 'the portholes'),
    'East gallery': ('EAST GALLERY', 'the hull walk', 'the portholes'),
    'Airlock tube': ('AIRLOCK', 'the threshold', 'low before the ring'),
}


def font(size):
    for path in ('/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/System/Library/Fonts/Helvetica.ttc'):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def polar(angle, radius):
    a = math.radians(angle)
    return CX + radius * math.cos(a), CZ + radius * math.sin(a)


class Sheet:
    def __init__(self, width, height, left, top):
        self.image = Image.new('RGB', (width, height), BACK)
        self.draw = ImageDraw.Draw(self.image)
        self.left, self.top = left, top

    def at(self, x, z):
        return (self.left + (x - (CX - HULL)) * SCALE, self.top + ((CZ + HULL) - z) * SCALE)

    def line(self, a, b, colour, width=2):
        self.draw.line([self.at(*a), self.at(*b)], fill=colour, width=width)

    def arc(self, radius, start, end, colour, width=2):
        points = [self.at(*polar(start + (end - start) * i / 96, radius)) for i in range(97)]
        self.draw.line(points, fill=colour, width=width, joint='curve')

    def dot(self, place, radius, colour):
        x, y = self.at(*place)
        self.draw.ellipse([x - radius, y - radius, x + radius, y + radius], fill=colour)

    def label(self, place, lines, colours, size=13, anchor='mm'):
        x, y = self.at(*place)
        y -= (len(lines) - 1) * (size + 2) / 2
        for text, colour in zip(lines, colours):
            self.draw.text((x, y), text, fill=colour, font=font(size), anchor=anchor)
            y += size + 3


def base(sheet, proposed):
    # The rooms, filled, then their walls.
    for layer in P['layers']:
        for space in layer['spaces']:
            ring = [sheet.at(*polar(space['from'] + (space['to'] - space['from']) * i / 48, layer['r1'])) for i in range(49)]
            ring += [sheet.at(*polar(space['to'] - (space['to'] - space['from']) * i / 48, layer['r0'])) for i in range(49)]
            sheet.draw.polygon(ring, fill=ROOM)
    oval = [sheet.at(OVAL['x'] + OVAL['a'] * math.cos(math.radians(a)), OVAL['z'] + OVAL['b'] * math.sin(math.radians(a))) for a in range(0, 360, 3)]
    sheet.draw.polygon(oval, fill=ROOM)
    sheet.draw.line(oval + oval[:1], fill=WALLS, width=2)
    for layer in P['layers']:
        for space in layer['spaces']:
            sheet.arc(layer['r1'], space['from'], space['to'], WALLS)
            sheet.arc(layer['r0'], space['from'], space['to'], WALLS) if layer['r0'] else None
            if space['to'] - space['from'] < 360:
                for edge in (space['from'], space['to']):
                    sheet.line(polar(edge, layer['r0']), polar(edge, layer['r1']), WALLS)
    sheet.arc(HULL, 0, 360, WALLS, 3)
    for angle in P['pillars']['angles']:
        sheet.dot(polar(angle, P['pillars']['radius']), 5, WALLS)
    if not proposed:
        for layer in P['layers']:
            for space in layer['spaces']:
                middle = polar((space['from'] + space['to']) / 2 if space['to'] - space['from'] < 360 else 90, (layer['r0'] + layer['r1']) / 2 if layer['r0'] else 9)
                if space['name'] in PROGRAMME and 'passage' not in space['name']:
                    sheet.label(middle, [space['name']], [FAINT], 12)
        sheet.label((OVAL['x'], OVAL['z'] - 3), ['Lobby'], [FAINT], 12)
        return
    # The frame: sixteen spokes from the reactor's wall to the hull, ring beams where the walls run.
    for n in range(16):
        sheet.line(polar(n * 22.5, 16), polar(n * 22.5, HULL), FRAME, 3)
        sheet.dot(polar(n * 22.5, 16), 5, FRAME)
        sheet.dot(polar(n * 22.5, HULL), 5, FRAME)
    for radius in (16, 22, 29.5, 35, HULL):
        sheet.arc(radius, 0, 360, FRAME, 3)
    # The reactor's cradle: four legs, an arm from each to the ring that holds the core.
    for angle in P['pillars']['angles']:
        sheet.line(polar(angle, 2.5), polar(angle, 16), FRAME, 5)
        sheet.dot(polar(angle, P['pillars']['radius']), 9, FRAME)
    sheet.arc(2.5, 0, 360, FRAME, 5)
    sheet.dot((CX, CZ), 10, LIGHT)
    sheet.arc(5.85, 0, 360, LIGHT, 2)
    # The lobby: its own ribs landing on its wall, and the line from the spawn through the capsules' arc to the airlock.
    for a in range(0, 360, 30):
        edge = (OVAL['x'] + OVAL['a'] * math.cos(math.radians(a)), OVAL['z'] + OVAL['b'] * math.sin(math.radians(a)))
        if math.hypot(edge[0] - CX, edge[1] - CZ) > HULL - 1:
            sheet.line((OVAL['x'], OVAL['z']), edge, FRAME, 2)
            sheet.dot(edge, 5, FRAME)
    sheet.line((OVAL['x'], OVAL['z'] - OVAL['b'] + 2), polar(270, 22), LIGHT, 3)
    # Each place's job and its strong object (a place made of two rings of the plan is named once).
    named = set()
    for layer in P['layers']:
        for space in layer['spaces']:
            if space['name'] not in PROGRAMME or space['name'] in named:
                continue
            named.add(space['name'])
            job, play, thing = PROGRAMME[space['name']]
            if space['name'] == 'Reactor':
                sheet.label((CX, CZ + 8.5), [job, play, thing], [TEXT, LIGHT, ACCENT], 13)
            elif space['name'] == 'Ring':
                sheet.label(polar(100, 19), [job], [TEXT], 12)
                sheet.label(polar(255, 19), [thing], [ACCENT], 11)
            elif space['name'] == 'Airlock tube':
                sheet.label((CX + 9.5, CZ - 25.5), [job, thing], [TEXT, ACCENT], 11)
            elif 'gallery' in space['name']:
                sheet.label(polar((space['from'] + space['to']) / 2 - (0 if 'West' in space['name'] else 30), 37.2), [job], [TEXT], 10)
            else:
                middle = polar((space['from'] + space['to']) / 2, (layer['r0'] + layer['r1']) / 2)
                sheet.label(middle, [job, play, thing], [TEXT, LIGHT, ACCENT], 11)
    sheet.label((OVAL['x'], OVAL['z'] - 6), ['THE DOCK', 'arrival, the class capsules', 'the capsules on a gantry *, the airlock gate *'], [TEXT, LIGHT, ACCENT], 12)


def plan():
    width = int((2 * HULL + 6) * SCALE)
    height = int((2 * HULL + OVAL['b'] + 8) * SCALE)
    sheets = []
    for proposed in (False, True):
        sheet = Sheet(width, height + 40, 3 * SCALE, 40 + 2 * SCALE)
        base(sheet, proposed)
        sheet.draw.text((width / 2, 20), 'THE FRAME AND EACH ROOM\'S JOB (proposal)' if proposed else 'AS BUILT', fill=TEXT, font=font(20), anchor='mm')
        sheets.append(sheet.image)
    both = Image.new('RGB', (width * 2 + 16, height + 40), (8, 9, 14))
    both.paste(sheets[0], (0, 0))
    both.paste(sheets[1], (width + 16, 0))
    both.save(os.path.join(OUT, 'frame-plan.jpg'), quality=90)


def cut():
    """South to north through the reactor: the lobby, the airlock, the ring, the hall, the ring, the bridge."""
    px = 14
    south, north = OVAL['z'] - OVAL['b'] - 2, CZ + HULL + 2
    width, height = int((north - south) * px), 15 * px + 90
    sheets = []
    for proposed in (False, True):
        image = Image.new('RGB', (width, height), BACK)
        draw = ImageDraw.Draw(image)
        floor = height - 46

        def at(z, y):
            return ((z - south) * px, floor - y * px)

        def room(z0, z1, wall, top, name, arch=True):
            points = [at(z0, 0), at(z0, wall)]
            if arch and top > wall:
                points += [at(z0 + (z1 - z0) * i / 24, wall + (top - wall) * math.sin(math.pi * i / 24) ** 0.9) for i in range(1, 24)]
            points += [at(z1, wall if arch else top), at(z1, 0)]
            if not arch:
                points = [at(z0, 0), at(z0, top), at(z1, top), at(z1, 0)]
            draw.polygon(points, fill=ROOM)
            draw.line(points, fill=WALLS, width=2)
            draw.text(((at(z0, 0)[0] + at(z1, 0)[0]) / 2, floor + 14), name, fill=TEXT, font=font(12), anchor='mm')
            draw.text(((at(z0, 0)[0] + at(z1, 0)[0]) / 2, floor + 30), '%g m' % top, fill=FAINT, font=font(11), anchor='mm')

        draw.line([at(south, 0), at(north, 0)], fill=WALLS, width=3)
        lobby_end = CZ - 29.5
        room(OVAL['z'] - OVAL['b'], lobby_end, 6, OVAL['dome'], 'LOBBY')
        room(lobby_end, CZ - 22, 3.2, 4.4, 'AIRLOCK')
        room(CZ - 22, CZ - 16, 3.2, 5.0, 'RING')
        room(CZ - 16, CZ + 16, 6, 11, 'REACTOR HALL')
        room(CZ + 16, CZ + 22, 3.2, 5.0, 'RING')
        draw.rectangle([at(CZ + 22, 6)[0], at(CZ + 22, 6)[1], at(CZ + 29.5, 0)[0], at(CZ + 29.5, 0)[1]], fill=(34, 36, 46), outline=WALLS)
        room(CZ + 29.5, CZ + HULL, 6, 6, 'BRIDGE', arch=False)
        # A hero, and the boss on the platform.
        for z in (OVAL['z'], CZ - 19, CZ - 9):
            draw.rectangle([at(z, 1.8)[0] - 3, at(z, 1.8)[1], at(z, 0)[0] + 3, at(z, 0)[1]], fill=ACCENT)
        draw.rectangle([at(CZ - 5.85, 0.39)[0], at(CZ - 5.85, 0.39)[1], at(CZ + 5.85, 0)[0], at(CZ + 5.85, 0)[1]], fill=FAINT)
        draw.ellipse([at(CZ - 2, 4.4)[0], at(CZ - 2, 4.4)[1], at(CZ + 2, 0.4)[0], at(CZ + 2, 0.4)[1]], fill=(240, 40, 150))
        if not proposed:
            for z in (CZ - 7.07, CZ + 7.07):
                draw.rectangle([at(z, 6)[0] - 8, at(z, 6)[1], at(z, 0)[0] + 8, at(z, 0)[1]], fill=WALLS)
            draw.rectangle([at(CZ, 11)[0] - 6, at(CZ, 11)[1], at(CZ, 7.4)[0] + 6, at(CZ, 7.4)[1]], fill=LIGHT)
        else:
            # The cradle and the ring beams, the portals, the lobby's gate and gantry.
            for sign in (-1, 1):
                z = CZ + sign * 7.07
                draw.rectangle([at(z, 6)[0] - 9, at(z, 6)[1], at(z, 0)[0] + 9, at(z, 0)[1]], fill=FRAME)
                arm = [at(z + (sign * 1.77 - sign * 7.07) * s, 6 + 2.4 * math.sin(s * math.pi / 2) ** 0.8) for s in (k / 12 for k in range(13))]
                draw.line(arm, fill=FRAME, width=9)
                draw.line([at(z, 5.6), at(CZ + sign * 16, 5.6)], fill=FRAME, width=6)
            draw.rectangle([at(CZ - 2.5, 8.9)[0], at(CZ - 2.5, 8.9)[1], at(CZ + 2.5, 8.0)[0], at(CZ + 2.5, 8.0)[1]], fill=FRAME)
            draw.polygon([at(CZ - 1.1, 7.6), at(CZ + 1.1, 7.6), at(CZ, 6.6)], fill=LIGHT)
            draw.rectangle([at(CZ, 11)[0] - 5, at(CZ, 11)[1], at(CZ, 8.9)[0] + 5, at(CZ, 8.9)[1]], fill=LIGHT)
            for z, top in ((OVAL['z'] - OVAL['b'], 6), (lobby_end, 6), (CZ - 22, 3.2), (CZ - 16, 6), (CZ + 16, 6), (CZ + 22, 3.2), (CZ + 29.5, 6), (CZ + HULL, 6)):
                draw.rectangle([at(z, top)[0] - 7, at(z, top)[1] - 7, at(z, top)[0] + 7, at(z, top)[1] + 7], fill=FRAME)
            for z in (CZ - 16, CZ + 16):
                draw.rectangle([at(z, 4.9)[0] - 20, at(z, 4.9)[1], at(z, 4.0)[0] + 20, at(z, 4.0)[1]], fill=FRAME)
            draw.rectangle([at(lobby_end, 7.5)[0] - 16, at(lobby_end, 7.5)[1], at(lobby_end, 4.4)[0] + 6, at(lobby_end, 4.4)[1]], fill=FRAME)
            draw.line([at(OVAL['z'] - 4, 5.2), at(OVAL['z'] + 4, 5.2)], fill=FRAME, width=6)
            for z in (OVAL['z'] - 2, OVAL['z'] + 1):
                draw.line([at(z, 5.2), at(z, 3.4)], fill=LIGHT, width=3)
                draw.rectangle([at(z, 3.4)[0] - 9, at(z, 3.4)[1], at(z, 0)[0] + 9, at(z, 0)[1]], outline=FRAME, width=3)
        draw.text((14, 14), 'THE PROPOSAL: the same heights, a frame one can read, the heart held in its cradle' if proposed else 'AS BUILT, from the lobby (south) to the bridge (north)', fill=TEXT, font=font(18))
        sheets.append(image)
    both = Image.new('RGB', (width, height * 2 + 12), (8, 9, 14))
    both.paste(sheets[0], (0, 0))
    both.paste(sheets[1], (0, height + 12))
    both.save(os.path.join(OUT, 'frame-cut.jpg'), quality=90)


plan()
cut()
print('drawn in', OUT)
