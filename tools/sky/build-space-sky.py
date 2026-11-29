"""Renders the ship's sky: an equirectangular 2:1 panorama (docs: Skybox, skyboxTexture; lighting-environment skill)
of the Moon seen from the landed ship: a grey cratered ground to the horizon, a black sky full of stars, the Earth
over the horizon, a low sun casting long shadows. Made here from procedural textures (founder, 23 Nov: "une skybox
spatiale... des hublots qui donnent sur un sol lunaire"), the Earth from NASA's public-domain day and night maps in
tools/sky/src (24 Nov: bigger, worked, with the cities lit on its night side; credits in NOTICE.md). The panorama
cannot exceed 4096 x 2048 (lighting-environment skill): the Earth, 21 degrees across, is about 240 px wide in it. The game
ships it at 1024 x 512 (width argument 1024): online, every scene image is shrunk to fit 1024 x 1024 (below, stars).
EARTH_TEST=1 renders a close look at the Earth alone instead, COMET_TEST=1 one at the comet.

Run headless with Blender 4.x or 5.x:
  Blender --background --factory-startup --python tools/sky/build-space-sky.py -- <out.jpg> [width] [samples]
  SKY_BOX_DIR=assets/images/sky Blender ... -- unused.jpg 4096 [samples]   (the sky box the game ships, see below)
The image centre faces +Z in the scene (north); its top row is the zenith.
"""
import bpy, math, os, sys
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['/tmp/sky.jpg']
OUT = ARGS[0]
WIDTH = int(ARGS[1]) if len(ARGS) > 1 else 4096
SAMPLES = int(ARGS[2]) if len(ARGS) > 2 else 96

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.render.resolution_x = WIDTH
scene.render.resolution_y = WIDTH // 2
scene.render.image_settings.file_format = 'JPEG'
scene.render.image_settings.quality = 88
scene.view_settings.view_transform = 'Standard'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for device in prefs.devices:
        device.use = True
    scene.cycles.device = 'GPU'
except Exception as error:  # CPU otherwise
    print('GPU not available:', error)


def node_material(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    return material, material.node_tree.nodes, material.node_tree.links


# The ground: a wide plane, gently rolling, with crater-like pits in its bump and grey regolith shades.
bpy.ops.mesh.primitive_plane_add(size=6000, location=(0, 0, 0))
ground = bpy.context.object
ground.name = 'Ground'
modifier = ground.modifiers.new('Subdivide', 'SUBSURF')
modifier.subdivision_type = 'SIMPLE'
modifier.levels = modifier.render_levels = 9
hills = bpy.data.textures.new('Hills', 'CLOUDS')
hills.noise_scale = 420
hills.noise_depth = 2
displace = ground.modifiers.new('Displace', 'DISPLACE')
displace.texture = hills
displace.texture_coords = 'GLOBAL'
# Low rolling ground (founder, 24 Nov: "un relief dommage... à la première image du jeu on loupe l'occasion d'avoir
# l'horizon lunaire": hills of +-30 m a few hundred metres off rose above the lobby's portholes): +-8 m, so the
# horizon stays near eye level all round.
displace.strength = 16
displace.mid_level = 0.5
material, nodes, links = node_material('Regolith')
out = nodes['Material Output']
bsdf = nodes['Principled BSDF']
bsdf.inputs['Roughness'].default_value = 0.95
coords = nodes.new('ShaderNodeTexCoord')
shade = nodes.new('ShaderNodeTexNoise')
shade.inputs['Scale'].default_value = 0.02
shade.inputs['Detail'].default_value = 6
ramp = nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color = (0.16, 0.16, 0.16, 1)
ramp.color_ramp.elements[1].color = (0.42, 0.41, 0.40, 1)
links.new(coords.outputs['Object'], shade.inputs['Vector'])
links.new(shade.outputs['Fac'], ramp.inputs['Fac'])
links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
# Craters: around each Voronoi point a bowl, a raised rim, then flat ground (a plain distance bump drew a ridge on
# every cell edge, a hammered-metal look).
def crater_layer(scale):
    cells = nodes.new('ShaderNodeTexVoronoi')
    cells.inputs['Scale'].default_value = scale
    links.new(coords.outputs['Object'], cells.inputs['Vector'])
    profile = nodes.new('ShaderNodeFloatCurve')
    curve = profile.mapping.curves[0]
    curve.points[0].location = (0.0, 0.15)
    curve.points[1].location = (1.0, 0.5)
    curve.points.new(0.16, 0.62)
    curve.points.new(0.24, 0.5)
    # Clamped handles: auto ones overshoot between the points and drew faint ridges on the cell edges.
    for point in curve.points:
        point.handle_type = 'AUTO_CLAMPED'
    profile.mapping.update()
    links.new(cells.outputs['Distance'], profile.inputs['Value'])
    return profile.outputs['Value']

mix = nodes.new('ShaderNodeMath')
mix.operation = 'ADD'
links.new(crater_layer(0.012), mix.inputs[0])
links.new(crater_layer(0.2), mix.inputs[1])
bump = nodes.new('ShaderNodeBump')
bump.inputs['Strength'].default_value = 1.0
bump.inputs['Distance'].default_value = 3.0
links.new(mix.outputs['Value'], bump.inputs['Height'])
links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
ground.data.materials.append(material)
bpy.ops.object.shade_smooth()
ground.location.z = -0.3

# Around the ship the ground is cut finer (the wide plane's 12 m facets read as slabs up close), with the same hills
# and small rocks and pits of its own.
bpy.ops.mesh.primitive_plane_add(size=700, location=(0, 0, 0))
near = bpy.context.object
near.name = 'Near ground'
cut = near.modifiers.new('Subdivide', 'SUBSURF')
cut.subdivision_type = 'SIMPLE'
cut.levels = cut.render_levels = 10
near_hills = near.modifiers.new('Displace', 'DISPLACE')
near_hills.texture = hills
near_hills.texture_coords = 'GLOBAL'
near_hills.strength = 16
near_hills.mid_level = 0.5
rocks = bpy.data.textures.new('Rocks', 'CLOUDS')
rocks.noise_scale = 6
rocks.noise_depth = 3
near_rocks = near.modifiers.new('Rocks', 'DISPLACE')
near_rocks.texture = rocks
near_rocks.texture_coords = 'GLOBAL'
near_rocks.strength = 0.5
near.data.materials.append(material)
bpy.ops.object.shade_smooth()

# The ship stands on the ground (founder, 24 Nov: "on veut être au sol"): the hills are random, so the ground right
# under the camera may lie well below or above it, as if the base stood on a cliff or in a pit. Its height there is
# read once the hills are applied, and both grounds are moved so the camera is its 2 m above it.
def height_under_camera(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    nearest = min(mesh.vertices, key=lambda v: (obj.matrix_world @ v.co).xy.length)
    z = (obj.matrix_world @ nearest.co).z
    evaluated.to_mesh_clear()
    return z

under = height_under_camera(near)
near.location.z -= under
ground.location.z -= under
print(f'GROUND under the camera was {under:+.2f} m, moved to 0')

# The Earth (founder, 24 Nov: "plus travaillée et plus grosse, avec les villes illuminées dans sa partie sombre"):
# NASA's Blue Marble (day, July 2004) and Black Marble (night lights, 2016) maps, public domain, credited in NOTICE.md
# (tools/sky/src). About 21 degrees across, over the horizon to the south. It is self-lit in its shader, so its
# phase is set apart from the Moon's sun: lit from the right, its left part in night with the cities' lights, Europe
# near the terminator; procedural clouds over the day side dim the lights under them; a blue rim of atmosphere.
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'src')
# To the south since 24 Nov (founder: "la Terre est côté sas, j'aimerais qu'elle soit de l'autre côté pour qu'on puisse
# la voir quand on spawn"): the spawn faces south; between the middle class capsule and a side one (they stand 0 and
# 34 degrees off the spawn's line), 16 degrees up: above the far wall's top seen through the lobby's dome, and inside
# the third-person camera's default view.
EARTH = {'distance': 2600, 'radius': 480, 'elevation': 16, 'azimuth': 197, 'facing_latitude': 22, 'facing_longitude': 28, 'roll': -14}
elevation = math.radians(EARTH['elevation'])
azimuth = math.radians(EARTH['azimuth'])
toward = Vector((math.sin(azimuth) * math.cos(elevation), math.cos(azimuth) * math.cos(elevation), math.sin(elevation)))
earth_at = Vector((0, 0, 2)) + toward * EARTH['distance']
bpy.ops.mesh.primitive_uv_sphere_add(segments=192, ring_count=96, radius=EARTH['radius'], location=earth_at)
earth = bpy.context.object
earth.name = 'Earth'
bpy.ops.object.shade_smooth()
# Turned so the chosen point (latitude, longitude) faces the camera, north up on screen rolled by `roll` degrees: the
# sphere's own directions for two points of the map are read from its UVs (equirectangular: u 0.5 is longitude 0).
def map_direction(target_u, target_v):
    mesh = earth.data
    uv_layer = mesh.uv_layers.active.data
    best, best_d = None, 9
    for loop in mesh.loops:
        u, v = uv_layer[loop.index].uv
        d = abs(u - target_u) + abs(v - target_v)
        if d < best_d:
            best, best_d = mesh.vertices[loop.vertex_index].co.normalized(), d
    return best

d0 = map_direction(0.5, 0.5)
d90 = map_direction(0.75, 0.5)
north = map_direction(0.5, 0.995)
lat_c, lon_c = math.radians(EARTH['facing_latitude']), math.radians(EARTH['facing_longitude'])
facing = (math.cos(lat_c) * (math.cos(lon_c) * d0 + math.sin(lon_c) * d90) + math.sin(lat_c) * north).normalized()

def frame(forward, upward):
    side = forward.cross(upward).normalized()
    upward = side.cross(forward).normalized()
    return Matrix((forward, side, upward)).transposed()

right = toward.cross(Vector((0, 0, 1))).normalized()
up = right.cross(toward).normalized()
roll = math.radians(EARTH['roll'])
screen_north = (up * math.cos(roll) + right * math.sin(roll)).normalized()
turn = frame(-toward, screen_north) @ frame(facing, north).inverted()
earth.rotation_mode = 'QUATERNION'
earth.rotation_quaternion = turn.to_quaternion()
light = (right * 0.97 - toward * 0.12 + up * 0.18).normalized()

material, nodes, links = node_material('Earth')
for node in list(nodes):
    nodes.remove(node)
output = nodes.new('ShaderNodeOutputMaterial')
emission = nodes.new('ShaderNodeEmission')
emission.inputs['Strength'].default_value = 1.0
links.new(emission.outputs['Emission'], output.inputs['Surface'])
uv = nodes.new('ShaderNodeTexCoord')
day = nodes.new('ShaderNodeTexImage')
day.image = bpy.data.images.load(os.path.join(SRC, 'blue-marble-200407-5400.jpg'))
night = nodes.new('ShaderNodeTexImage')
night.image = bpy.data.images.load(os.path.join(SRC, 'black-marble-2016-3600.jpg'))
for tex in (day, night):
    links.new(uv.outputs['UV'], tex.inputs['Vector'])
geometry = nodes.new('ShaderNodeNewGeometry')
lit = nodes.new('ShaderNodeVectorMath')
lit.operation = 'DOT_PRODUCT'
lit.inputs[1].default_value = light
links.new(geometry.outputs['Normal'], lit.inputs[0])
# Day mask: a soft terminator, a few degrees wide.
day_mask = nodes.new('ShaderNodeMapRange')
day_mask.interpolation_type = 'SMOOTHSTEP'
day_mask.inputs['From Min'].default_value = -0.06
day_mask.inputs['From Max'].default_value = 0.22
links.new(lit.outputs['Value'], day_mask.inputs['Value'])
# Light on the day side: brighter where the sun is high.
shade = nodes.new('ShaderNodeMapRange')
shade.inputs['From Min'].default_value = 0.0
shade.inputs['From Max'].default_value = 1.0
shade.inputs['To Min'].default_value = 0.35
shade.inputs['To Max'].default_value = 1.35
links.new(lit.outputs['Value'], shade.inputs['Value'])
# Clouds: procedural, thin and streaky.
clouds = nodes.new('ShaderNodeTexNoise')
clouds.inputs['Scale'].default_value = 6.0
clouds.inputs['Detail'].default_value = 12
clouds.inputs['Roughness'].default_value = 0.62
links.new(uv.outputs['Generated'], clouds.inputs['Vector'])
cloud_mask = nodes.new('ShaderNodeMapRange')
cloud_mask.interpolation_type = 'SMOOTHSTEP'
cloud_mask.inputs['From Min'].default_value = 0.55
cloud_mask.inputs['From Max'].default_value = 0.72
cloud_mask.inputs['To Max'].default_value = 0.85
links.new(clouds.outputs['Fac'], cloud_mask.inputs['Value'])
with_clouds = nodes.new('ShaderNodeMix')
with_clouds.data_type = 'RGBA'
with_clouds.inputs['B'].default_value = (0.96, 0.97, 1.0, 1)
links.new(cloud_mask.outputs['Result'], with_clouds.inputs['Factor'])
links.new(day.outputs['Color'], with_clouds.inputs['A'])
day_lit = nodes.new('ShaderNodeVectorMath')
day_lit.operation = 'SCALE'
links.new(with_clouds.outputs['Result'], day_lit.inputs[0])
day_weight = nodes.new('ShaderNodeMath')
day_weight.operation = 'MULTIPLY'
links.new(day_mask.outputs['Result'], day_weight.inputs[0])
links.new(shade.outputs['Result'], day_weight.inputs[1])
links.new(day_weight.outputs['Value'], day_lit.inputs['Scale'])
# Night: the lights, warm, where the day mask is off and no cloud covers them.
only_lights = nodes.new('ShaderNodeGamma')
only_lights.inputs['Gamma'].default_value = 2.4
links.new(night.outputs['Color'], only_lights.inputs['Color'])
night_warm = nodes.new('ShaderNodeMix')
night_warm.data_type = 'RGBA'
night_warm.blend_type = 'MULTIPLY'
night_warm.inputs['Factor'].default_value = 1.0
night_warm.inputs['B'].default_value = (1.0, 0.78, 0.45, 1)
links.new(only_lights.outputs['Color'], night_warm.inputs['A'])
dark = nodes.new('ShaderNodeMath')
dark.operation = 'SUBTRACT'
dark.inputs[0].default_value = 1.0
links.new(day_mask.outputs['Result'], dark.inputs[1])
clear = nodes.new('ShaderNodeMath')
clear.operation = 'SUBTRACT'
clear.inputs[0].default_value = 1.0
links.new(cloud_mask.outputs['Result'], clear.inputs[1])
night_weight = nodes.new('ShaderNodeMath')
night_weight.operation = 'MULTIPLY'
links.new(dark.outputs['Value'], night_weight.inputs[0])
links.new(clear.outputs['Value'], night_weight.inputs[1])
night_gain = nodes.new('ShaderNodeMath')
night_gain.operation = 'MULTIPLY'
night_gain.inputs[1].default_value = 6.0
links.new(night_weight.outputs['Value'], night_gain.inputs[0])
night_lit = nodes.new('ShaderNodeVectorMath')
night_lit.operation = 'SCALE'
links.new(night_warm.outputs['Result'], night_lit.inputs[0])
links.new(night_gain.outputs['Value'], night_lit.inputs['Scale'])
total = nodes.new('ShaderNodeVectorMath')
total.operation = 'ADD'
links.new(day_lit.outputs['Vector'], total.inputs[0])
links.new(night_lit.outputs['Vector'], total.inputs[1])
links.new(total.outputs['Vector'], emission.inputs['Color'])
earth.data.materials.append(material)

# The atmosphere: a shell a little larger, a blue glow at the rim, stronger on the day side, see-through elsewhere.
bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=64, radius=EARTH['radius'] * 1.035, location=earth_at)
air = bpy.context.object
air.name = 'Atmosphere'
bpy.ops.object.shade_smooth()
material, nodes, links = node_material('Atmosphere')
for node in list(nodes):
    nodes.remove(node)
output = nodes.new('ShaderNodeOutputMaterial')
mix = nodes.new('ShaderNodeMixShader')
clear_shader = nodes.new('ShaderNodeBsdfTransparent')
glow = nodes.new('ShaderNodeEmission')
glow.inputs['Color'].default_value = (0.32, 0.6, 1.0, 1)
glow.inputs['Strength'].default_value = 2.2
facing = nodes.new('ShaderNodeLayerWeight')
facing.inputs['Blend'].default_value = 0.35
rim = nodes.new('ShaderNodeMath')
rim.operation = 'POWER'
rim.inputs[1].default_value = 2.5
links.new(facing.outputs['Facing'], rim.inputs[0])
geometry = nodes.new('ShaderNodeNewGeometry')
side = nodes.new('ShaderNodeVectorMath')
side.operation = 'DOT_PRODUCT'
side.inputs[1].default_value = light
links.new(geometry.outputs['Normal'], side.inputs[0])
side_mask = nodes.new('ShaderNodeMapRange')
side_mask.inputs['From Min'].default_value = -0.4
side_mask.inputs['From Max'].default_value = 0.4
side_mask.inputs['To Min'].default_value = 0.08
links.new(side.outputs['Value'], side_mask.inputs['Value'])
amount = nodes.new('ShaderNodeMath')
amount.operation = 'MULTIPLY'
amount.use_clamp = True
links.new(rim.outputs['Value'], amount.inputs[0])
links.new(side_mask.outputs['Result'], amount.inputs[1])
links.new(amount.outputs['Value'], mix.inputs['Fac'])
links.new(clear_shader.outputs['BSDF'], mix.inputs[1])
links.new(glow.outputs['Emission'], mix.inputs[2])
links.new(mix.outputs['Shader'], output.inputs['Surface'])
air.data.materials.append(material)

# The sun: 24 degrees up, behind the camera's left shoulder, white, hard light for long shadows.
bpy.ops.object.light_add(type='SUN', rotation=(math.radians(66), 0, math.radians(-140)))
sun = bpy.context.object
sun.data.energy = 5.0
sun.data.angle = math.radians(0.5)

# The sky: black, full of small stars of varying brightness, a faint band of the Milky Way.
world = bpy.data.worlds.new('Space')
scene.world = world
world.use_nodes = True
nodes = world.node_tree.nodes
links = world.node_tree.links
background = nodes['Background']
coords = nodes.new('ShaderNodeTexCoord')
# One star in about one cell out of eight, a disc about a pixel wide at 4096 px, of random brightness. At 1024 px (the
# size the game ships since 24 Nov: online, the desktop client fetches scene images through Decentraland's media
# converter, which shrinks them to fit 1024 x 1024, decentraland/metamorph ConverterService, Resize("1024x1024>"), and
# a 4096 sky came out blocky with its stars smeared), the cells are four times bigger, so a star stays about a pixel
# wide (a smaller disc in its cell), and one cell in five and a half holds one: fewer, clearer stars than the 4096
# sky's thousands, which the converter smeared into a grey haze.
SMALL = WIDTH <= 1024
stars = nodes.new('ShaderNodeTexVoronoi')
stars.feature = 'F1'
stars.inputs['Scale'].default_value = 50 if SMALL else 200
star_ramp = nodes.new('ShaderNodeValToRGB')
star_ramp.color_ramp.elements[0].position = 0.0
star_ramp.color_ramp.elements[0].color = (1, 1, 1, 1)
star_ramp.color_ramp.elements[1].position = 0.22 if SMALL else 0.3
star_ramp.color_ramp.elements[1].color = (0, 0, 0, 1)
split = nodes.new('ShaderNodeSeparateColor')
keep = nodes.new('ShaderNodeMath')
keep.operation = 'GREATER_THAN'
keep.inputs[1].default_value = 0.82 if SMALL else 0.92
weight = nodes.new('ShaderNodeMath')
weight.operation = 'MULTIPLY'
twinkle = nodes.new('ShaderNodeMath')
twinkle.operation = 'MULTIPLY'
twinkle.inputs[1].default_value = 3.0
bright = nodes.new('ShaderNodeMath')
bright.operation = 'MULTIPLY'
band = nodes.new('ShaderNodeTexNoise')
band.inputs['Scale'].default_value = 3
band.inputs['Detail'].default_value = 10
band_ramp = nodes.new('ShaderNodeValToRGB')
band_ramp.color_ramp.elements[0].position = 0.6
band_ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
band_ramp.color_ramp.elements[1].position = 0.85
band_ramp.color_ramp.elements[1].color = (0.012, 0.012, 0.018, 1)
add = nodes.new('ShaderNodeMix')
add.data_type = 'RGBA'
add.blend_type = 'ADD'
add.inputs['Factor'].default_value = 1
links.new(coords.outputs['Generated'], stars.inputs['Vector'])
links.new(stars.outputs['Distance'], star_ramp.inputs['Fac'])
links.new(stars.outputs['Color'], split.inputs['Color'])
links.new(split.outputs[0], keep.inputs[0])
links.new(keep.outputs['Value'], weight.inputs[0])
links.new(split.outputs[1], twinkle.inputs[0])
links.new(twinkle.outputs['Value'], weight.inputs[1])
links.new(star_ramp.outputs['Color'], bright.inputs[0])
links.new(weight.outputs['Value'], bright.inputs[1])
links.new(coords.outputs['Generated'], band.inputs['Vector'])
links.new(band.outputs['Fac'], band_ramp.inputs['Fac'])
links.new(bright.outputs['Value'], add.inputs['A'])
links.new(band_ramp.outputs['Color'], add.inputs['B'])
links.new(add.outputs['Result'], background.inputs['Color'])
background.inputs['Strength'].default_value = 1.0

# A comet (founder, 24 Nov: "une comète lumineuse dans le ciel... de l'autre côté que le côté de la Terre"): opposite
# the Earth, to the north, 24 degrees up, seen through the ship's north portholes. A bright head and two tails, the
# broad dust tail, a little curved, and the narrow blue ion tail, straight, drawn as glows added over the sky (a
# transparent surface plus emission), in the plane facing the camera. A real comet does not move to the eye within
# minutes, so a fixed one in the sky is true to life. Its tail rises to the right, `tail_angle` degrees over the horizon.
# Violet (founder, 24 Nov: "avec de la lumière violette ou un glow violet"), then the mimic's red-to-magenta gradient
# (24 Nov, later: "un gradient de couleur rouge magenta... la comète dans le ciel"): a white-hot core in a magenta
# coma, both tails magenta at the head turning red toward their ends.
COMET = {'distance': 2000, 'elevation': 24, 'azimuth': EARTH['azimuth'] - 180, 'tail_degrees': 26, 'tail_angle': 38}
comet_dir = Vector((math.sin(math.radians(COMET['azimuth'])) * math.cos(math.radians(COMET['elevation'])),
                    math.cos(math.radians(COMET['azimuth'])) * math.cos(math.radians(COMET['elevation'])),
                    math.sin(math.radians(COMET['elevation']))))
comet_head = Vector((0, 0, 2)) + comet_dir * COMET['distance']
comet_right = comet_dir.cross(Vector((0, 0, 1))).normalized()
comet_up = comet_right.cross(comet_dir).normalized()
tail_angle = math.radians(COMET['tail_angle'])
tail_axis = comet_right * math.cos(tail_angle) + comet_up * math.sin(tail_angle)
tail_side = -comet_right * math.sin(tail_angle) + comet_up * math.cos(tail_angle)
degree = COMET['distance'] * math.tan(math.radians(1))  # metres for one degree at the comet's distance


def glow_material(name, color, strength, along_power, across_power, radial=False, color_end=None):
    """Emission added over what lies behind (an Add shader with a white Transparent BSDF). On a strip, the glow fades
    along its length (UV x, 0 at the head) by `along_power` and across it (UV y) by `across_power`; on a disc
    (`radial`), from its centre (UV 0.5, 0.5) outward."""
    material, nodes, links = node_material(name)
    output = nodes['Material Output']
    nodes.remove(nodes['Principled BSDF'])
    uv = nodes.new('ShaderNodeTexCoord')
    xyz = nodes.new('ShaderNodeSeparateXYZ')
    links.new(uv.outputs['UV'], xyz.inputs['Vector'])

    def math_node(operation, a, b=None):
        node = nodes.new('ShaderNodeMath')
        node.operation = operation
        for index, value in enumerate((a, b)):
            if value is None:
                continue
            if isinstance(value, (int, float)):
                node.inputs[index].default_value = value
            else:
                links.new(value, node.inputs[index])
        return node.outputs['Value']

    if radial:
        dx = math_node('SUBTRACT', xyz.outputs['X'], 0.5)
        dy = math_node('SUBTRACT', xyz.outputs['Y'], 0.5)
        r = math_node('MULTIPLY', math_node('SQRT', math_node('ADD', math_node('MULTIPLY', dx, dx), math_node('MULTIPLY', dy, dy))), 2.0)
        mask = math_node('POWER', math_node('MAXIMUM', math_node('SUBTRACT', 1.0, r), 0.0), along_power)
    else:
        along = math_node('POWER', math_node('SUBTRACT', 1.0, xyz.outputs['X']), along_power)
        centred = math_node('ABSOLUTE', math_node('SUBTRACT', math_node('MULTIPLY', xyz.outputs['Y'], 2.0), 1.0))
        across = math_node('POWER', math_node('MAXIMUM', math_node('SUBTRACT', 1.0, centred), 0.0), across_power)
        mask = math_node('MULTIPLY', along, across)
    emission = nodes.new('ShaderNodeEmission')
    emission.inputs['Color'].default_value = color
    if color_end is not None and not radial:
        # Along the strip (UV x, 0 at the head): from `color` to `color_end`, reached early (x^0.4), since the tail's
        # end fades out and a late red did not show.
        mix = nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.inputs['A'].default_value = color
        mix.inputs['B'].default_value = color_end
        links.new(math_node('POWER', xyz.outputs['X'], 0.4), mix.inputs['Factor'])
        links.new(mix.outputs['Result'], emission.inputs['Color'])
    links.new(math_node('MULTIPLY', mask, strength), emission.inputs['Strength'])
    transparent = nodes.new('ShaderNodeBsdfTransparent')
    add_shader = nodes.new('ShaderNodeAddShader')
    links.new(transparent.outputs['BSDF'], add_shader.inputs[0])
    links.new(emission.outputs['Emission'], add_shader.inputs[1])
    links.new(add_shader.outputs['Shader'], output.inputs['Surface'])
    return material


def comet_strip(name, length_deg, width_from_deg, width_to_deg, bend_deg, material, offset):
    """A tail: a strip from the head along tail_axis, `length_deg` long, widening, bent sideways by `bend_deg` at its
    end (a curve growing with the square of the distance), `offset` metres toward the camera so the tails layer."""
    import bmesh
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    steps = 40
    rows = []
    for i in range(steps + 1):
        t = i / steps
        centre = comet_head - comet_dir * offset + tail_axis * (length_deg * degree * t) + tail_side * (bend_deg * degree * t * t)
        half = (width_from_deg + (width_to_deg - width_from_deg) * t) * degree / 2
        rows.append((t, bm.verts.new(centre - tail_side * half), bm.verts.new(centre + tail_side * half)))
    for (t0, a0, b0), (t1, a1, b1) in zip(rows, rows[1:]):
        face = bm.faces.new((a0, a1, b1, b0))
        for loop, uv in zip(face.loops, ((t0, 0), (t1, 0), (t1, 1), (t0, 1))):
            loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material)
    return obj


def comet_disc(name, radius_deg, material, offset):
    import bmesh
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    centre = comet_head - comet_dir * offset
    middle = bm.verts.new(centre)
    ring = []
    for k in range(48):
        a = 2 * math.pi * k / 48
        ring.append((math.cos(a), math.sin(a), bm.verts.new(centre + (comet_right * math.cos(a) + comet_up * math.sin(a)) * radius_deg * degree)))
    for (c0, s0, v0), (c1, s1, v1) in zip(ring, ring[1:] + ring[:1]):
        face = bm.faces.new((middle, v0, v1))
        for loop, uv in zip(face.loops, ((0.5, 0.5), (0.5 + c0 / 2, 0.5 + s0 / 2), (0.5 + c1 / 2, 0.5 + s1 / 2))):
            loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material)
    return obj


comet_strip('Comet dust tail', COMET['tail_degrees'], 0.5, 5.5, 3.0,
            glow_material('Comet dust', (0.95, 0.2, 0.85, 1), 1.6, 1.6, 1.4, color_end=(1.0, 0.1, 0.2, 1)), 0)
comet_strip('Comet ion tail', COMET['tail_degrees'] * 1.15, 0.25, 1.4, -0.6,
            glow_material('Comet ions', (1.0, 0.35, 0.95, 1), 1.4, 1.2, 2.2, color_end=(1.0, 0.15, 0.3, 1)), 1)
comet_disc('Comet coma', 2.0, glow_material('Comet coma', (0.95, 0.15, 0.75, 1), 3.4, 0, 0, radial=True), 2)
comet_disc('Comet core', 0.22, glow_material('Comet core', (1.0, 0.9, 0.97, 1), 14.0, 0, 0, radial=True), 3)
# Its glow's power on the disc: steep, so the coma fades smoothly into the sky.
for name, power in (('Comet coma', 3.0), ('Comet core', 1.5)):
    for node in bpy.data.materials[name].node_tree.nodes:
        if node.type == 'MATH' and node.operation == 'POWER':
            node.inputs[1].default_value = power

# The camera: 2 m above the ground, level, equirectangular; Blender's +Y is the scene's north (+Z).
bpy.ops.object.camera_add(location=(0, 0, 2), rotation=(math.radians(90), 0, 0))
camera = bpy.context.object
camera.data.type = 'PANO'
try:
    camera.data.panorama_type = 'EQUIRECTANGULAR'
except AttributeError:
    camera.data.cycles.panorama_type = 'EQUIRECTANGULAR'
camera.data.clip_end = 20000
scene.camera = camera

if os.environ.get('COMET_TEST'):
    # A close look at the comet alone, to check its glow before the long panorama render.
    camera.data.type = 'PERSP'
    camera.rotation_euler = (comet_dir + tail_axis * 0.2).to_track_quat('-Z', 'Z').to_euler()
    camera.data.angle = math.radians(40)
    scene.render.resolution_x, scene.render.resolution_y = 1200, 800
if os.environ.get('EARTH_TEST'):
    # A close look at the Earth alone, to check its face, phase and lights before the long panorama render.
    camera.data.type = 'PERSP'
    camera.data.lens = 50
    camera.rotation_euler = toward.to_track_quat('-Z', 'Z').to_euler()
    camera.data.angle = math.radians(26)
    scene.render.resolution_x = scene.render.resolution_y = 900
# The sky box (founder, 24 Nov: the sky must be sharp online and keep the lunar horizon, the Earth and the comet).
# Online every scene image is cut to 1024 px (docs: scenes-sdk7/optimizing/scene-limitations), so a single 360-degree
# panorama is about 3 px a degree; Decentraland's own sky example (decentraland-scenes/skybox-ai-sdk7) puts one image
# on each face of a big box inside a large World scene instead. Here: four walls, a ceiling and the ground, each a
# perspective render from the camera's spot, which is the box's centre at eye height. A wall is `half` metres away,
# 2 x half wide, from the ground to `half` high: rendered 90 degrees wide at 1024 x 512, shifted up so its bottom row
# is the ground at the wall's foot (eye / half below the horizon). The ceiling covers the rest above, the ground is an
# orthographic view from above. src/client/sky-box.ts lays them out with the same numbers (SKY_BOX in ship-layout.ts).
BOX_DIR = os.environ.get('SKY_BOX_DIR')
if BOX_DIR:
    os.makedirs(BOX_DIR, exist_ok=True)
    half = float(os.environ.get('SKY_BOX_HALF', '200'))
    eye = 2.0
    below = eye / half
    camera.data.type = 'PERSP'
    camera.data.sensor_fit = 'HORIZONTAL'
    camera.data.clip_end = 20000
    scene.render.image_settings.quality = 92
    # SKY_BOX_TILES=n (founder, 26 Nov: "le ciel est un peu flou, pas très HD, on est au max là ?"): each face n times
    # wider and taller, as a PNG for tools/sky/cut-sky-tiles.py to cut into images of 1024 px, the cap for one image;
    # the scene then lays n x n planes a face (n x n/2 on a wall). Run with the width argument 4096 so the stars stay
    # the fine ones.
    TILES = int(os.environ.get('SKY_BOX_TILES', '1'))
    EXT = '.png' if TILES > 1 else '.jpg'
    if TILES > 1:
        scene.render.image_settings.file_format = 'PNG'
    # Walls: looking north, east, south, west, the image's right to the viewer's right, its bottom row at the wall's foot.
    for name, yaw in (('north', 0), ('east', -90), ('south', 180), ('west', 90)):
        camera.data.angle = math.radians(90)
        camera.data.shift_x = 0
        camera.data.shift_y = (0.5 - below) / 2
        camera.rotation_euler = (math.radians(90), 0, math.radians(yaw))
        scene.render.resolution_x, scene.render.resolution_y = 1024 * TILES, 512 * TILES
        scene.render.filepath = os.path.join(BOX_DIR, name + EXT)
        bpy.ops.render.render(write_still=True)
        print('RENDERED', scene.render.filepath)
    # Ceiling: looking up, the image's top to the south and its right to the east (as the scene lays it, a flat plane
    # seen from below); its edges meet the walls' tops, half - eye above the eye.
    camera.data.shift_y = 0
    camera.data.angle = 2 * math.atan(half / (half - eye))
    camera.rotation_euler = (math.radians(180), 0, 0)
    scene.render.resolution_x = scene.render.resolution_y = 1024 * TILES
    scene.render.filepath = os.path.join(BOX_DIR, 'top' + EXT)
    bpy.ops.render.render(write_still=True)
    print('RENDERED', scene.render.filepath)
    # Ground: straight down, orthographic over the box's floor, north up and east right (a map).
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 2 * half
    camera.location = (0, 0, 300)
    camera.rotation_euler = (0, 0, 0)
    scene.render.filepath = os.path.join(BOX_DIR, 'ground' + EXT)
    bpy.ops.render.render(write_still=True)
    print('RENDERED', scene.render.filepath)
    sys.exit(0)

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print('RENDERED', OUT)
