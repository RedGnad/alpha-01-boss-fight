"""The suit's helmet as plates that fold away, and the fold itself (founder, 26 Nov: "une animation du casque qui
s'ouvre et se ferme, ou du moins qui s'assemble et se désassemble... qui s'assemble quand le perso choisit sa classe
et qui se désassemble pour la cinématique de fin où on verrait d'abord le ou les persos avec le casque puis il se
déplie pour montrer les têtes"). Read by build-helmet-fold.py (the picture he validated) and by
build-helmet-attach.py (the model the scene hangs on a hero's head).

The helmet is the one of build-suit.py (same measures of the head, same shape, same visor and stripe), cut another
way: in bands that run from ear to ear over the head, like the ribs of a pram's hood. Each band turns about the line
through the ears, so it slides over the skull and never through it.
The model he named is Dead Space's helmet (the same day: "si tu as besoin d'un exemple je pense au casque dans Dead
Space"), whose helmet "splits in half and separates into several pieces that fold into the front and back of the
suit" (Game Informer, "Anatomy of a character: Dead Space 2", 18 Dec 2009). A first fold opened at the crown; his
answer: "ce serait plus logique que ça se déplie depuis les visières non ? En pacman un peu du genre, mais bien fait
selon notre DA de casque et comme Dead Space, que ce soit un peu impressionnant visuellement". So it opens at the
visor, like a mouth (validated on the picture the same day: "je valide, mets ça"):
- the helmet cracks along the visor's middle line: the brow lifts, the jaw drops, half of the glass with each;
- above the line, five plates slide back over the crown one under the push of the other, and arrive stacked on the
  nape together;
- below it, the jaw is two halves of two plates each: the upper plate slides down over the chin's, then the halves
  swing out from the ears like mandibles;
- the ear caps turn, and all of it sinks into the collar: the stack at the back, a mandible on each side.
Every plate's edge is a lip of the class's light, so the seams glow as they part. Played backwards it is the helmet
assembling.
"""
import math

import bmesh
from mathutils import Matrix, Vector

# The fold, in seconds. CRACK: the mouth opens at the visor. The plates above slide back from SLIDE[0] to SLIDE[1],
# the jaw's upper plate down over the chin's from JAW[0] to JAW[1], the mandibles swing out from SWING[0] to
# SWING[1], the ear caps turn over SPIN, and everything sinks into the collar over SINK.
# UPPER plates above the visor's line and LOWER below it on each side; the bands stop CAP degrees from the line
# through the ears (the ear caps), the helmet's shell from LOW degrees under the chin to HIGH on the nape, counted
# from straight up, the front negative. LIFT: how far a moving plate stands off the helmet (a share of its size), so
# it clears the plates it passes over, which are not quite round.
UPPER, LOWER, CAP, LOW, HIGH = 5, 2, 24.0, -150.0, 150.0
CRACK, SLIDE, JAW, SWING, SPIN, SINK = 0.16, (0.14, 0.74), (0.14, 0.5), (0.4, 0.8), (0.5, 0.95), (0.78, 1.1)
CRACK_UP, CRACK_DOWN, SWING_OUT, LIFT = 13.0, 9.0, 46.0, 0.07
DURATION = SINK[1]
# What is left of a piece once it has sunk: a scale of nothing cannot be keyed (no rotation can be read from it).
GONE = 0.001

# A face's material.
PLATE, DARK, ACCENT, VISOR, GLOW = range(5)
ACCENTS = {'bulwark': (0.08, 0.3, 0.9), 'shooter': (0.95, 0.36, 0.06), 'medic': (0.12, 0.72, 0.3)}
# The suit's own colours (build-suit.py, MATS): plate, dark, the class's, the visor's glass and its light.
COLOURS = {PLATE: (0.62, 0.65, 0.72), DARK: (0.15, 0.16, 0.2), VISOR: (0.02, 0.2, 0.34)}
VISOR_LIGHT = (0.0, 0.32, 0.8)

VISORS = {
    # Front is -y. A slit under a brow; a band; a wide open face.
    'bulwark': lambda d: d.y < -0.5 and -0.04 < d.z < 0.2,
    'shooter': lambda d: d.y < -0.3 and -0.14 < d.z < 0.3,
    'medic': lambda d: d.y < -0.18 and -0.36 < d.z < 0.46,
}
VISOR_HEIGHTS = {'bulwark': (-0.04, 0.2), 'shooter': (-0.14, 0.3), 'medic': (-0.36, 0.46)}
STRIPES = {
    'bulwark': lambda d: abs(d.x) < 0.2 and (d.z > 0.3 or d.y > 0.5),
    'shooter': lambda d: 0.18 < d.x < 0.5 and (d.z > 0.2 or d.y > 0.4),
    'medic': lambda d: abs(d.y - 0.12) < 0.17 and d.z > 0.05,
}


def measure(head, head_bone_height):
    """The helmet's place and size from the official head mesh at rest and its head bone's height (world, metres),
    as build-suit.py takes them: (centre, radii, chin height)."""
    chin = head_bone_height - 0.12
    skull = [p for p in (head.matrix_world @ v.co for v in head.data.vertices) if p.z > chin]
    low = Vector((min(p.x for p in skull), min(p.y for p in skull), min(p.z for p in skull)))
    high = Vector((max(p.x for p in skull), max(p.y for p in skull), max(p.z for p in skull)))
    size = high - low
    centre = Vector((0.0, (low.y + high.y) / 2, (low.z + high.z) / 2 + 0.012))
    return centre, (size.x / 2 + 0.03, size.y / 2 + 0.034, size.z / 2 + 0.036), chin


def helmet_shape(d):
    # Narrower at the temples, longer at the back, flatter on top, a jaw in front, closing gently toward the neck.
    grow = 1.0
    if d.z < -0.45:
        grow *= 1 - 0.1 * (-0.45 - d.z) / 0.55
    if d.y < 0 and d.z < 0:
        grow *= 1 + 0.12 * min(1, -d.y) * min(1, -d.z * 2.5)
    top = 1 - 0.07 * (d.z - 0.7) / 0.3 if d.z > 0.7 else 1.0
    return Vector((d.x * 0.96 * grow, d.y * grow * (1.07 if d.y > 0 else 1.0), d.z * grow * top * (1.16 if d.z < 0 else 1.0)))


def direction(across, around):
    """The helmet's direction `across` degrees from the right ear's side, `around` degrees from straight up."""
    a, b = math.radians(across), math.radians(around)
    return Vector((math.cos(a), math.sin(a) * math.sin(b), math.sin(a) * math.cos(b)))


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def over(span, t):
    return ease((t - span[0]) / (span[1] - span[0]))


def sunk(at, amount):
    amount = min(amount, 1 - GONE)
    return Matrix.Translation(at * amount) @ Matrix.Diagonal((1 - amount, 1 - amount, 1 - amount, 1)) if amount > 0 else Matrix.Identity(4)


def grown(lift):
    return Matrix.Diagonal((lift, lift, lift, 1))


class Helmet:
    """A class's helmet in pieces, each a bmesh about the helmet's centre (`pieces`: name to bmesh, each face's
    material_index one of PLATE, DARK, ACCENT, VISOR, GLOW), and `pose(t)`: each piece's place at `t` seconds of the
    fold, about the same centre (0: the helmet closed; DURATION and after: gone into the collar)."""

    def __init__(self, name, radii, chin_below):
        """`radii`: the helmet's three half sizes; `chin_below`: the chin's height under the helmet's centre (< 0)."""
        self.name, self.radii = name, radii
        self.heavy, self.light = name == 'bulwark', name == 'shooter'
        # The visor's middle line, where the helmet opens: the middle of the class's glass on the face.
        self.line = -math.degrees(math.acos(sum(VISOR_HEIGHTS[name]) / 2))
        self.up_span, self.down_span = (HIGH - self.line) / UPPER, (self.line - LOW) / LOWER
        front = -radii[1]
        self.pieces = {}
        for k in range(UPPER):
            self.pieces[f'Upper{k}'] = self.band(self.line + self.up_span * k, self.line + self.up_span * (k + 1))
        # The jaw's plates, from the visor's line down, a half on each side (R: the right one, +x).
        for side, tag in ((1, 'R'), (-1, 'L')):
            for k in range(LOWER):
                self.pieces[f'Jaw{tag}{k}'] = self.band(self.line - self.down_span * (k + 1), self.line - self.down_span * k,
                                                      across=(CAP, 90) if side > 0 else (90, 180 - CAP), across_steps=13, around_steps=6)
            self.pieces[f'Cap{tag}'] = self.cap(side)
        # The class's own piece over the visor (build-suit.py: the Bulwark's brow, the Medic's lamp) draws back into
        # the helmet as it cracks open: a slab riding a sliding plate looked clumsy.
        self.brow_at = Vector((0, front + 0.02, 0.062)) if self.heavy else Vector((0, front + 0.035, radii[2] * 0.66))
        if self.heavy:
            self.pieces['Brow'] = self.block(self.brow_at, (0.27, 0.07, 0.03), -12, PLATE)
        elif not self.light:
            self.pieces['Brow'] = self.block(self.brow_at, (0.075, 0.05, 0.036), -32, DARK)
        # Where it all sinks: the collar at the nape, and on each side under the ears.
        self.sink_back = Vector((0, radii[1] * 0.85, chin_below - 0.01))
        self.sink_side = {side: Vector((side * radii[0] * 0.8, 0, chin_below - 0.01)) for side in (1, -1)}
        # A mandible's hinge: an upright line under its ear.
        self.hinge = {side: Vector((side * radii[0] * 0.86, radii[1] * 0.1, 0)) for side in (1, -1)}

    def on_helmet(self, d, inside=False):
        p = helmet_shape(d) * (0.93 if inside else 1.0)
        return Vector((p.x * self.radii[0], p.y * self.radii[1], p.z * self.radii[2]))

    def kind(self, d):
        return VISOR if VISORS[self.name](d) else ACCENT if STRIPES[self.name](d) else PLATE

    def band(self, lo, hi, across=(CAP, 180 - CAP), across_steps=26, around_steps=8):
        """One plate: the helmet between `lo` and `hi` degrees around, and between the two `across` angles. Its edge
        is turned inward in two steps, a lip of light then a dark thickness."""
        bm = bmesh.new()
        grid = []
        for i in range(across_steps + 1):
            row = []
            for j in range(around_steps + 1):
                d = direction(across[0] + (across[1] - across[0]) * i / across_steps, lo + (hi - lo) * j / around_steps)
                row.append((d, bm.verts.new(self.on_helmet(d))))
            grid.append(row)
        for i in range(across_steps):
            for j in range(around_steps):
                quad = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
                centre = sum((q[0] for q in quad), Vector()).normalized()
                f = bm.faces.new([q[1] for q in quad])
                f.material_index = self.kind(centre)
                f.smooth = f.material_index != VISOR
        # The visor sits a little inside its frame.
        for row in grid:
            for d, v in row:
                if v.link_faces and all(f.material_index == VISOR for f in v.link_faces):
                    v.co = self.on_helmet(d, True)
        for scale, material in ((0.975, GLOW), (0.93, DARK)):
            rim = [e for e in bm.edges if e.is_boundary]
            made = bmesh.ops.extrude_edge_only(bm, edges=rim)
            for v in (g for g in made['geom'] if isinstance(g, bmesh.types.BMVert)):
                v.co *= scale
            for f in (g for g in made['geom'] if isinstance(g, bmesh.types.BMFace)):
                f.material_index = material
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return bm

    def cap(self, sign, steps=16):
        """An ear's cap: what the bands leave on each side, with the class's own block over the ear."""
        bm = bmesh.new()
        centre = bm.verts.new(self.on_helmet(Vector((sign, 0, 0))))
        ring = [bm.verts.new(self.on_helmet(direction(CAP if sign > 0 else 180 - CAP, 360 * k / steps)) * 1.01) for k in range(steps)]
        for k in range(steps):
            f = bm.faces.new([centre, ring[k], ring[(k + 1) % steps]])
            f.material_index = DARK
            f.smooth = True
        made = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.05 if self.heavy else 0.036, radius2=0.042 if self.heavy else 0.03, depth=0.034,
                                     matrix=Matrix.Translation((sign * (self.radii[0] + 0.005), 0.01, -0.01)) @ Matrix.Rotation(math.radians(90 * sign), 4, 'Y'))
        for v in made['verts']:
            for f in v.link_faces:
                f.material_index = DARK if self.heavy or self.light else PLATE
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return bm

    @staticmethod
    def block(at, size, tilt, material):
        bm = bmesh.new()
        made = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(at) @ Matrix.Rotation(math.radians(tilt), 4, 'X') @ Matrix.Diagonal((*size, 1)))
        for v in made['verts']:
            for f in v.link_faces:
                f.material_index = material
        return bm

    def pose(self, t):
        t = max(0.0, min(DURATION, t))
        places = {}
        sink = over(SINK, t)
        # Above the line: how far back the brow's front edge has come, first the crack, then the slide to the nape.
        # Each plate is pushed back by that edge once it reaches it, as far as the last plate's place.
        reach = HIGH - self.up_span - self.line
        pushed = max(CRACK_UP * ease(t / CRACK), reach * over(SLIDE, t))
        for k in range(UPPER):
            turn = max(0.0, min(pushed - self.up_span * k, reach - self.up_span * k))
            lift = 1 + LIFT * (UPPER - 1 - k) / (UPPER - 1) * ease(turn / (self.up_span * 0.5))
            places[f'Upper{k}'] = sunk(self.sink_back, sink) @ Matrix.Rotation(math.radians(-turn), 4, 'X') @ grown(lift)
        if 'Brow' in self.pieces:
            places['Brow'] = Matrix.Rotation(math.radians(-CRACK_UP * ease(t / CRACK)), 4, 'X') @ sunk(self.brow_at * 0.9, ease(t / (CRACK * 1.3)))
        # Below it: the upper plate drops with the crack, then slides down over the chin's; then each half swings out.
        drop = max(CRACK_DOWN * ease(t / CRACK), self.down_span * over(JAW, t))
        swing = SWING_OUT * over(SWING, t)
        spin = 120 * over(SPIN, t)
        for side, tag in ((1, 'R'), (-1, 'L')):
            hinge = Matrix.Translation(self.hinge[side]) @ Matrix.Rotation(math.radians(side * swing), 4, 'Z') @ Matrix.Translation(-self.hinge[side])
            for k in range(LOWER):
                turn = max(0.0, min(drop - self.down_span * k, self.down_span * (LOWER - 1 - k)))
                lift = 1 + LIFT * 0.6 * (LOWER - 1 - k) * ease(turn / (self.down_span * 0.5))
                places[f'Jaw{tag}{k}'] = sunk(self.sink_side[side], sink) @ hinge @ Matrix.Rotation(math.radians(turn), 4, 'X') @ grown(lift)
            places[f'Cap{tag}'] = sunk(self.sink_side[side], sink) @ Matrix.Rotation(math.radians(side * spin), 4, 'X')
        return places
