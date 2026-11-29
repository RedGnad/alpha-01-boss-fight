"""Models the lobby's outer airlock (founder, 28 Nov 2026, once the arrival showed the team's ship landing outside: "ce
serait super de faire un joli portail de sas vers l'extérieur comme si l'équipe était passée par là. Pas une vraie
porte mais juste pour la cohérence"): the way in from the Moon, shut behind the team. It stands against the lobby's
south wall, between its two windows there, round the foot of the pier that stands in the middle (the wall has no
free stretch: tools/ship/round/build-polar-shell.py, LOBBY_PORTS and LOBBY_PIERS), and faces the dropship's pad.
A detail of the room, kept quiet (his word on the first version, which had a stencilled sign and hazard paint: "pas
besoin d'écrire surface airlock ou de mettre des rayures jaunes, c'est juste un détail cette porte pas un élément
important"): a collar 3.6 m wide and 3.7 m high that stands 1 m into the lobby, its top corners cut; in it, 0.2 m
back, a door of two leaves, a dark porthole in each; a small control panel on its right, a dark threshold on the
deck, the station's cyan along the collar's edges. And it reads as sealed, so nobody tries it (his word again: "il
faut que ça apparaisse comme scellé, il faut pas que les joueurs essaient de passer"): two heavy bars lie across both
leaves in their clamps, a lock block sits on the seam, and the only lights on the door are red: the lock's, the line
over the door, the panel's screen. The same collar, thinner, on the wall's outer face. No words, no yellow.
The station's own surfaces (tools/base-kit/textures).
Blender: Z up; the wall's inner face is the plane Y = 0 and the lobby is toward -Y (in the scene the model looks
toward +z: place it on the wall's inner face, unturned, on a wall that faces north). One collider box, *_collider.
Run (Blender 4.2 or later):
  Blender --background --factory-startup --python tools/ship/build-outer-airlock.py -- <out.glb> [<preview.png>]
"""
import bpy, math, os, sys
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = ARGS[0]
PREVIEW = ARGS[1] if len(ARGS) > 1 else None
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KTEX = f'{ROOT}/tools/base-kit/textures'
TEX = f'{ROOT}/tools/ship/textures'

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
from meshkit import Part, box, cyl, disc, export, material, quad  # noqa: E402 (after the scene is emptied)

WALL = 0.4
PLATE = material('Collar plating', metallic=0.2, roughness=0.42, image=f'{KTEX}/plate.jpg', normal=f'{KTEX}/plate_normal.png')
STEEL = material('Dark steel', color=(0.16, 0.17, 0.2, 1), metallic=0.5, roughness=0.4)
DOOR = material('Door steel', color=(0.46, 0.48, 0.52, 1), metallic=0.65, roughness=0.38)
GEAR = material('Pipe metal', color=(0.5, 0.52, 0.56, 1), metallic=0.6, roughness=0.35)
CYAN = material('Cyan light', color=(0.2, 0.75, 0.9, 1), metallic=0.0, roughness=0.3, emission=(0.3, 0.9, 1.0, 1), glow=5.0)
RED = material('Lock light', color=(0.5, 0.04, 0.03, 1), metallic=0.0, roughness=0.3, emission=(1.0, 0.1, 0.06, 1), glow=3.0)
BAR = material('Lock bars', color=(0.09, 0.095, 0.11, 1), metallic=0.6, roughness=0.45)
GLASS = material('Porthole glass', color=(0.02, 0.03, 0.05, 1), metallic=0.0, roughness=0.06)

plate, steel, door, pipes = Part('Collar', PLATE, 2.4), Part('Dark steel', STEEL), Part('Door', DOOR), Part('Pipes', GEAR)
cyan, red, bars, glass = Part('Cyan lights', CYAN), Part('Lock lights', RED), Part('Lock bars', BAR), Part('Portholes', GLASS)
collider = Part('Portal_collider', None)
PARTS = (plate, steel, door, pipes, cyan, red, bars, glass)

# The collar's outline and its opening, (x, z) from one foot over the top to the other.
OUTER = [(-1.8, 0), (-1.8, 3.0), (-1.2, 3.7), (1.2, 3.7), (1.8, 3.0), (1.8, 0)]
INNER = [(-1.15, 0), (-1.15, 2.5), (-0.72, 2.95), (0.72, 2.95), (1.15, 2.5), (1.15, 0)]
MIDDLE = Vector((0, 0, 1.6))


def collar(depth, inside):
    """The collar standing `depth` out of the wall toward -Y, its door a fifth of the way in (in the lobby the
    windows' ledge, 0.7 m deep, and the pier run behind the door: seen in the Explorer, the ledge stood in front of a
    door set half-way); `inside`: the lobby's, with its control panel and its pipes."""
    front, back = -depth, -depth * 0.8
    at = lambda p, y: Vector((p[0], y, p[1]))
    for i in range(5):
        o0, o1, i0, i1 = OUTER[i], OUTER[i + 1], INNER[i], INNER[i + 1]
        # The face, the outer side and the reveal of this stretch.
        quad(plate, [at(o0, front), at(o1, front), at(i1, front), at(i0, front)], outward=(0, -1, 0))
        side = [at(o0, front), at(o1, front), at(o1, 0), at(o0, 0)]
        quad(plate, side, outward=(side[0] + side[1]) / 2 - Vector((0, front, 1.6)))
        reveal = [at(i0, front), at(i1, front), at(i1, back), at(i0, back)]
        quad(steel, reveal, outward=Vector((0, front, 1.4)) - (reveal[0] + reveal[1]) / 2)
    # The door: one plate the opening's shape, a seam down its middle, ribs, a line of light.
    quad(door, [at(INNER[0], back), at(INNER[5], back), at(INNER[4], back), at(INNER[1], back)], outward=(0, -1, 0))
    quad(door, [at(INNER[1], back), at(INNER[4], back), at(INNER[3], back), at(INNER[2], back)], outward=(0, -1, 0))
    box(steel, (-0.02, back - 0.035, 0), (0.02, back, 2.95))
    for s in (1, -1):
        # Each leaf: a dark kick plate along its foot, a rib, a dark porthole in its bezel, bolts.
        box(steel, (0.04 * s, back - 0.02, 0.06), (1.13 * s, back, 0.62), 0.008)
        box(steel, (0.04 * s, back - 0.03, 0.69), (1.13 * s, back, 0.75), 0.008)
        cyl(steel, (0.58 * s, back, 1.55), (0.58 * s, back - 0.06, 1.55), 0.27, 0.25, 24)
        disc(glass, (0.58 * s, back - 0.061, 1.55), 0.2, (0, -1, 0), 24)
        for z in (0.45, 1.5, 2.45):
            box(steel, (1.04 * s, back - 0.025, z - 0.025), (1.09 * s, back, z + 0.025))
        # The clamps that hold the lock bars to the opening's sides.
        for z in (1.0, 2.1):
            box(steel, (0.98 * s, back - 0.16, z - 0.14), (1.15 * s, back, z + 0.14), 0.015)
    # Sealed: two heavy bars across both leaves, a lock block on the seam with its red light.
    for z in (1.0, 2.1):
        box(bars, (-1.08, back - 0.12, z - 0.075), (1.08, back - 0.02, z + 0.075), 0.015)
        box(steel, (-0.17, back - 0.15, z - 0.12), (0.17, back - 0.02, z + 0.12), 0.015)
    box(steel, (-0.2, back - 0.17, 1.38), (0.2, back - 0.03, 1.72), 0.02)
    box(red, (-0.11, back - 0.178, 1.52), (0.11, back - 0.17, 1.58))
    for s in (1, -1):
        # On the collar's face: a thin line of light up its outer edge.
        box(cyan, (1.66 * s, front - 0.012, 0.3), (1.7 * s, front, 2.6))
    # A red line over the door: locked.
    box(red, (-0.5, front - 0.012, 3.03), (0.5, front, 3.065))
    # The threshold: a dark plate on the deck.
    box(steel, (-1.8, front - 0.6, 0), (1.8, front, 0.03), 0.01)
    if not inside:
        return
    # The control panel on the right of the door: its screen red, two dead keys.
    box(steel, (1.24, front - 0.06, 1.1), (1.56, front, 1.6), 0.012)
    quad(red, [(1.28, front - 0.062, 1.36), (1.52, front - 0.062, 1.36), (1.52, front - 0.062, 1.55), (1.28, front - 0.062, 1.55)], outward=(0, -1, 0))
    for k in range(2):
        box(pipes, (1.29 + 0.1 * k, front - 0.075, 1.17), (1.35 + 0.1 * k, front - 0.06, 1.24))
    # A pipe up each side of the collar and into the wall, in its clamps.
    for s in (1, -1):
        cyl(pipes, (1.92 * s, front / 2, 0), (1.92 * s, front / 2, 3.0), 0.06, None, 12)
        cyl(pipes, (1.92 * s, front / 2, 3.0), (1.92 * s, 0, 3.0), 0.06, None, 12)
        for z in (0.7, 1.9):
            box(steel, (1.8 * s, front / 2 - 0.09, z - 0.05), (2.0 * s, front / 2 + 0.09, z + 0.05), 0.012)


collar(1.0, True)
# The same collar on the wall's outer face, thinner: turned round the upright and moved through the wall.
OUTSIDE = Matrix.Translation((0, WALL, 0)) @ Matrix.Rotation(math.pi, 4, 'Z')
for part in PARTS:
    part.matrix = OUTSIDE
collar(0.6, False)
box(collider, (-1.8, -1.0, 0), (1.8, 0, 3.7))

objects = [p.object() for p in (*PARTS, collider)]
export(objects, OUT)

if PREVIEW:
    for obj in objects:
        if obj.name.endswith('_collider'):
            obj.hide_render = True
    for loc, energy in (((-2.5, -6, 4.5), 1400), ((3.5, -5, 2), 500)):
        bpy.ops.object.light_add(type='POINT', location=loc)
        bpy.context.object.data.energy = energy
    world = bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.2, 0.22, 0.3, 1)
    wall = bpy.data.objects.new('Wall', bpy.data.meshes.new('Wall'))
    import bmesh
    wm = bmesh.new()
    bmesh.ops.create_cube(wm, size=1.0)
    bmesh.ops.transform(wm, matrix=Matrix.Translation((0, WALL / 2, 3)) @ Matrix.Diagonal((14, WALL - 0.002, 6, 1)), verts=wm.verts[:])
    wm.to_mesh(wall.data)
    wm.free()
    scene.collection.objects.link(wall)
    wall.data.materials.append(material('Wall', color=(0.55, 0.55, 0.62, 1), metallic=0.2, roughness=0.5))
    for engine in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.view_settings.view_transform = 'Standard'
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = (2.6, -6.4, 1.7)
    cam.rotation_euler = (Vector((0, -0.4, 1.85)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 30
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print('RENDERED', PREVIEW)
