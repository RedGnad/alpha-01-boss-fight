"""The round ship, a concept (founder, 23 Nov: "j'aimerais du rond... des couloirs cylindriques, en courbes, avec des
hublots ronds, une map plus circulaire... une vraie architecture"). Shared numbers for the plan drawing
(concept-plan.py) and the Blender concept renders (concept-renders.py). Scene metres, the ship's centre at (32, 32),
angles in degrees counter-clockwise from east (+x), north is 90 (+z).

The game's rules kept from the square ship (docs/state.md, "The ship"): the reactor at the centre, lair and final
arena; a ring lane around it, the patrol's lap; two mission pods as dead ends, each console at the deepest point; a
lane along the north hull (crew quarters, bridge with the third console, observation deck) open on the ring at both
ends; the lobby and its airlock in the south; closed machinery between.
"""
import math

C = (32.0, 32.0)
HULL_R = 31.5          # the hull, 0.5 m inside the 64 m scene
REACTOR_R = 15.0       # the reactor hall's wall
RING_IN, RING_OUT = REACTOR_R, 21.0   # the ring corridor between the reactor and the pods, 6 m wide
RING_MID = (RING_IN + RING_OUT) / 2   # its centre line: a lap of 2 pi 18 = 113 m (the square ring's was 136 m)
VAULT_SPRING = 3.2     # where the ring's vault starts; its apex is 3.2 + 3 = 6.2 m
DOME_H = 11.0          # the reactor's glass dome, at its top
PILLAR_R = 9.5         # four columns around the core
CORE_R = 5.85          # the reactor's platform (unchanged)

# Doors in the reactor wall and in the ring's outer wall: (angle, width).
REACTOR_DOORS = [(90, 6.4), (270, 6.4)]
RING_DOORS = [
    (270, 6.4, 'Airlock'),
    (205, 4.4, 'Engine pod'),
    (335, 4.4, 'Cargo pod'),
    (140, 4.4, 'Crew quarters'),
    (40, 4.4, 'Observation deck'),
]

# The outer belt (from the ring to the hull) cut by radial walls into pods: (name, from angle, to angle, kind).
PODS = [
    ('Lobby', 250, 290, 'lobby'),
    ('Engine pod', 160, 245, 'mission'),
    ('Cargo pod', 295, 380, 'mission'),   # through east: 295 to 20
    ('Crew quarters', 115, 155, 'lane'),
    ('Bridge', 65, 115, 'lane'),
    ('Observation deck', 25, 65, 'lane'),
]
# Doors between neighbouring lane rooms (on the radial wall at that angle, centred at this radius).
LANE_DOORS = [(115, 26.0), (65, 26.0)]
# Consoles at the deepest point of their room, against the hull.
CONSOLES = [('West console', 200, 29.0), ('North console', 90, 29.0), ('East console', 345, 29.0)]
TURRETS = [(180, RING_MID), (0, RING_MID)]
# Blocks to run around before each console (the square ship's turbine, pumps, crates, containers, command table):
# (name, angle, radius, half size along, half size across) as round machinery islands or boxes.
BLOCKS = [
    ('Turbine', 222, 26.0, 3.0, 'round'),
    ('Pumps', 185, 25.5, 2.0, 'box'),
    ('Crates', 318, 26.0, 2.2, 'box'),
    ('Containers', 0, 25.0, 2.0, 'box'),
    ('Command table', 90, 24.5, 2.2, 'box'),
    ('Telescope', 45, 26.5, 1.6, 'round'),
]
# The lobby: the spawn and the three class capsules on an arc around it (6.75 m away in the square ship).
SPAWN = (270, 27.8)
CAPSULES = [(258, 24.0), (270, 23.4), (282, 24.0)]
PORTHOLE_D = 1.9       # round portholes, every PORTHOLE_EVERY metres of hull along the pods and the lane
PORTHOLE_EVERY = 6.0
PORTHOLE_Y = 2.6       # their centre's height


def at(angle, radius):
    a = math.radians(angle)
    return (C[0] + radius * math.cos(a), C[1] + radius * math.sin(a))
