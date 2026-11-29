// Writes the live ship plan (src/shared/ship-layout.ts: the round ship of 23 Nov 2026, or the square v5 of 20 Nov)
// into assets/scene/main.composite.
// Run from the scene root, with the scene closed in the Creator Hub:
//   node --experimental-strip-types tools/ship/generate-ship.mjs
// It removes every entity whose name starts with "Arena/" (the v1 arena) or "Ship/" and writes the ship again,
// so hand edits made in the Creator Hub to those entities are lost on a re-run. Other entities are kept.
// The composite is in edit mode (it holds inspector::Nodes), so every entity is registered there too.
import { readFileSync, writeFileSync } from 'node:fs'
import {
  CEILING_HEIGHT,
  CLASS_CAPSULES,
  CONSOLE_SPOTS,
  PILLARS,
  DOORS,
  LIGHTS,
  REACTOR,
  SHIP_PLAN,
  SHIP_SIZE,
  SPAWN,
  SQUARE_SHAPES,
  WALL_HEIGHT,
  WALLS
} from '../../src/shared/ship-layout.ts'

const COMPOSITE = 'assets/scene/main.composite'
// The round ship: its whole shell (deck, walls, vault, dome, hull, machinery) is one model built in Blender from the
// plan (tools/ship/round/build-round-shell.py); the composite adds the reactor's platform, the consoles, the lamps and
// the class capsules. The square ship: the shell modelled in Blender from the plan (tools/ship/build-shell.py; founder,
// 23 Nov), or with --pack the Sci-fi pack's tiles and panels of 20 Nov, kept to compare the two.
const ROUND_PLAN = SHIP_PLAN !== 'square'
const PACK_WALLS = !ROUND_PLAN && process.argv.includes('--pack')
const SHELLS = { round2: 'assets/models/ship/round2_shell.glb', round: 'assets/models/ship/round_shell.glb', square: 'assets/models/ship/ship_shell.glb' }
const SHELL = SHELLS[SHIP_PLAN]
const SOLIDS = SQUARE_SHAPES.solids
const PREFIXES = ['Arena/', 'Ship/']
const PREFIX = 'Ship/'

const NAME_SCHEMA = {
  type: 'object',
  properties: { value: { type: 'string', serializationType: 'utf8-string' } },
  serializationType: 'map'
}

// Sci-fi pack items (Creator Hub asset pack "Sci-fi"), downloaded by tools/dl-asset.mjs; listed in NOTICE.md.
const MODELS = {
  floor: 'assets/asset-packs/lab_floor_tile/lab_floor_tile/lab_floor_tile.glb',
  wall: 'assets/asset-packs/lab_wall_panel/lab_wall_panel/lab_wall_panel.glb',
  door: 'assets/asset-packs/hallway_door_open/Hallway_Module_Door_02/Hallway_Module_Door_02.glb',
  reactorBase: 'assets/asset-packs/spaceship_platform/SpaceShipBase_01/SpaceShipBase_01.glb',
  pillar: 'assets/asset-packs/vertical_column/Column_01/Column_01.glb',
  crateYellow: 'assets/asset-packs/yellow_crate/CrateYellowBig_01/CrateYellowBig_01.glb',
  crateBlue: 'assets/asset-packs/grey_blue_crate/CrateBlueBig_01/CrateBlueBig_01.glb',
  console: 'assets/asset-packs/command_console/CommandControl_01/CommandControl_01.glb',
  // The Creator Hub's lab capsule, repainted to the ship by tools/ship/make-capsule-ship.py (founder, 21 Nov).
  capsule: 'assets/asset-packs/lab_capsule_door/lab_capsule_door_ship.glb',
  floorLight: 'assets/asset-packs/floor_light_disc/Light_04/Light_04.glb',
  lightColumn: 'assets/asset-packs/light_column/Light_02/Light_02.glb'
}

const CLASS_COLORS = {
  Bulwark: { color: [0.25, 0.55, 1], line: 'Protects and stuns' },
  Shooter: { color: [1, 0.55, 0.15], line: 'Ranged damage' },
  Medic: { color: [0.3, 1, 0.5], line: 'Heals and revives' }
}

const composite = JSON.parse(readFileSync(COMPOSITE, 'utf8'))

function component(name, jsonSchema) {
  let entry = composite.components.find((c) => c.name === name)
  if (!entry) {
    entry = jsonSchema ? { name, jsonSchema, data: {} } : { name, data: {} }
    composite.components.push(entry)
  }
  return entry
}

// 1. Drop the previous arena and ship.
const names = component('core-schema::Name', NAME_SCHEMA)
const oldIds = new Set(
  Object.entries(names.data)
    .filter(([, value]) => PREFIXES.some((prefix) => String(value.json.value).startsWith(prefix)))
    .map(([id]) => Number(id))
)
for (const entry of composite.components) {
  for (const id of Object.keys(entry.data)) if (oldIds.has(Number(id))) delete entry.data[id]
}
const nodesComponent = composite.components.find((c) => c.name === 'inspector::Nodes')
nodesComponent.data['0'].json.value = nodesComponent.data['0'].json.value
  .filter((node) => !oldIds.has(node.entity))
  .map((node) => ({ ...node, children: node.children.filter((child) => !oldIds.has(child)) }))

// 2. Allocate ids after the highest one still used.
let nextId = 511
for (const entry of composite.components) {
  for (const id of Object.keys(entry.data)) nextId = Math.max(nextId, Number(id))
}
nextId += 1

const transforms = component('core::Transform')
const gltfs = component('core::GltfContainer')
const meshes = component('core::MeshRenderer')
const materials = component('core::Material')
const texts = component('core::TextShape')
const billboards = component('core::Billboard')

function yRotation(degrees) {
  const half = (degrees * Math.PI) / 360
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }
}


const round = (value) => Math.round(value * 1000) / 1000

function addEntity(name, { parent = 0, position = [0, 0, 0], rotationY = 0, rotation = null, scale = [1, 1, 1] } = {}) {
  const id = nextId++
  transforms.data[id] = {
    json: {
      position: { x: round(position[0]), y: round(position[1]), z: round(position[2]) },
      rotation: rotation ?? yRotation(rotationY),
      scale: { x: round(scale[0]), y: round(scale[1]), z: round(scale[2]) },
      parent
    }
  }
  names.data[id] = { json: { value: `${PREFIX}${name}` } }
  const tree = nodesComponent.data['0'].json.value
  tree.push({ entity: id, children: [] })
  tree.find((node) => node.entity === parent).children.push(id)
  return id
}

function addGroup(name, open = false) {
  const id = addEntity(name)
  nodesComponent.data['0'].json.value.find((n) => n.entity === id).open = open
  return id
}

// Every model of the pack ships invisible _collider meshes: they collide, the visible meshes do not.
function addModel(name, src, options) {
  const id = addEntity(name, options)
  gltfs.data[id] = { json: { src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 3 } }
  return id
}

function emissive(r, g, b, intensity) {
  return {
    material: {
      $case: 'pbr',
      pbr: { albedoColor: { r, g, b, a: 1 }, emissiveColor: { r, g, b }, emissiveIntensity: intensity, metallic: 0.2, roughness: 0.4 }
    }
  }
}

// Floor: tiles of 4 m (16 x 16 on the 64 m scene), slightly above the default ground; none inside the closed areas.
const insideSolid = (x1, z1, x2, z2) => SOLIDS.some((s) => x1 >= s.x1 && x2 <= s.x2 && z1 >= s.z1 && z2 <= s.z2)
if (!PACK_WALLS) {
  // The shell carries its own _collider meshes (walls, hull, deck): visible meshes collide with nothing.
  const shell = addEntity('Shell')
  gltfs.data[shell] = { json: { src: SHELL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 3 } }
}
const floor = PACK_WALLS ? addGroup('Floor') : -1
for (let i = 0; PACK_WALLS && i < SHIP_SIZE / 4; i++) {
  for (let j = 0; j < SHIP_SIZE / 4; j++) {
    if (insideSolid(4 * i, 4 * j, 4 * i + 4, 4 * j + 4)) continue
    addModel(`Floor/Tile ${i}-${j}`, MODELS.floor, { parent: floor, position: [2 + 4 * i, 0.02, 2 + 4 * j] })
  }
}

// Hull: one row of 4 m panels stretched to the wall height on every side keeps players inside the scene (the ceiling
// closes the top). One row instead of two since the 64 m ship (19 Nov), for the mobile limits on entities and colliders
// (optimize-scene skill, Mobile Scene Limits).
const hull = PACK_WALLS ? addGroup('Hull') : -1
const inset = 0.3
const hullScale = [1, WALL_HEIGHT / 4, 1]
for (let i = 0; PACK_WALLS && i < SHIP_SIZE / 4; i++) {
  const along = 2 + 4 * i
  addModel(`Hull/South ${i}`, MODELS.wall, { parent: hull, position: [along, 0, inset], scale: hullScale })
  addModel(`Hull/North ${i}`, MODELS.wall, { parent: hull, position: [along, 0, SHIP_SIZE - inset], rotationY: 180, scale: hullScale })
  addModel(`Hull/West ${i}`, MODELS.wall, { parent: hull, position: [inset, 0, along], rotationY: 90, scale: hullScale })
  addModel(`Hull/East ${i}`, MODELS.wall, { parent: hull, position: [SHIP_SIZE - inset, 0, along], rotationY: -90, scale: hullScale })
}

// Walls, the blocks to run around included: each segment is filled with panels stretched to fit it exactly.
const walls = PACK_WALLS ? addGroup('Walls') : -1
WALLS.forEach((segment, s) => {
  if (!PACK_WALLS) return
  const alongX = segment.z1 === segment.z2
  const length = alongX ? Math.abs(segment.x2 - segment.x1) : Math.abs(segment.z2 - segment.z1)
  if (length < 0.05) return
  const count = Math.max(1, Math.round(length / 4))
  const width = length / count
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count
    const x = segment.x1 + (segment.x2 - segment.x1) * t
    const z = segment.z1 + (segment.z2 - segment.z1) * t
    addModel(`Walls/Wall ${s}-${k}`, MODELS.wall, {
      parent: walls,
      position: [x, 0, z],
      rotationY: alongX ? 0 : 90,
      scale: [width / 4, WALL_HEIGHT / 4, 1]
    })
  }
})

// A glass ceiling over the whole ship (founder, 23 Nov: "un plafond en verre et une skybox spatiale"): 8 m panes of
// faintly blue glass in a grid of dark metal beams, the Moon's sky above (src/client/sky.ts). No collider: nobody
// reaches 6 m.
const ceiling = ROUND_PLAN ? -1 : addGroup('Ceiling')
const CEILING_PANEL = 8
const GLASS = {
  material: {
    $case: 'pbr',
    pbr: { albedoColor: { r: 0.55, g: 0.8, b: 1, a: 0.12 }, metallic: 0.1, roughness: 0.05, transparencyMode: 2 }
  }
}
const BEAM = { material: { $case: 'pbr', pbr: { albedoColor: { r: 0.16, g: 0.18, b: 0.22, a: 1 }, metallic: 0.8, roughness: 0.35 } } }
const BOX = { mesh: { $case: 'box', box: { uvs: [] } } }
for (let i = 0; !ROUND_PLAN && i < SHIP_SIZE / CEILING_PANEL; i++) {
  for (let j = 0; j < SHIP_SIZE / CEILING_PANEL; j++) {
    const pane = addEntity(`Ceiling/Glass ${i}-${j}`, {
      parent: ceiling,
      position: [CEILING_PANEL / 2 + CEILING_PANEL * i, CEILING_HEIGHT, CEILING_PANEL / 2 + CEILING_PANEL * j],
      scale: [CEILING_PANEL, 0.04, CEILING_PANEL]
    })
    meshes.data[pane] = { json: BOX }
    materials.data[pane] = { json: GLASS }
  }
}
for (let k = 0; !ROUND_PLAN && k <= SHIP_SIZE / CEILING_PANEL; k++) {
  const along = Math.min(SHIP_SIZE - 0.15, Math.max(0.15, k * CEILING_PANEL))
  const beamX = addEntity(`Ceiling/Beam X ${k}`, { parent: ceiling, position: [SHIP_SIZE / 2, CEILING_HEIGHT - 0.15, along], scale: [SHIP_SIZE, 0.35, 0.3] })
  meshes.data[beamX] = { json: BOX }
  materials.data[beamX] = { json: BEAM }
  const beamZ = addEntity(`Ceiling/Beam Z ${k}`, { parent: ceiling, position: [along, CEILING_HEIGHT - 0.15, SHIP_SIZE / 2], scale: [0.3, 0.35, SHIP_SIZE] })
  meshes.data[beamZ] = { json: BOX }
  materials.data[beamZ] = { json: BEAM }
}

// Lights under the ceiling.
const lightSources = component('core::LightSource')
const lamps = addGroup('Lamps')
for (const lamp of LIGHTS) {
  const id = addEntity(`Lamps/${lamp.name}`, { parent: lamps, position: [lamp.x, CEILING_HEIGHT - 0.8, lamp.z] })
  lightSources.data[id] = {
    json: { active: true, color: { r: 0.75, g: 0.85, b: 1 }, intensity: 60000, range: -1, shadow: false, type: { $case: 'point', point: {} } }
  }
}

// Door frames from the pack's hallway door (6.24 m wide), centred in each opening and narrowed to it. The airlock's
// door panel is the client's own (src/client/airlock.ts).
const DOOR_FRAME_OPENING = 6.4
const doors = ROUND_PLAN ? -1 : addGroup('Doors', true)
for (const door of ROUND_PLAN ? [] : DOORS) {
  addModel(`Doors/${door.name}`, MODELS.door, {
    parent: doors,
    position: [door.alongX ? door.x : door.x - 0.1, 0, door.alongX ? door.z - 0.1 : door.z],
    rotationY: door.alongX ? 0 : 90,
    scale: [door.width / DOOR_FRAME_OPENING, 1.05, 1]
  })
}

// The reactor: the mimic's lair at the centre, on a low platform (under the 0.4 m step height). No core cylinder since
// 20 Nov (founder: it hid the mimic's entrance).
const reactor = addGroup('Reactor', true)
addModel('Reactor/Base', MODELS.reactorBase, { parent: reactor, position: [REACTOR.x, 0, REACTOR.z], scale: [0.8, 0.42, 0.8] })
// Four pillars in the reactor room, to circle around (the round shell models its own).
for (const [k, { x, z }] of ROUND_PLAN ? [] : PILLARS.entries()) {
  addModel(`Reactor/Pillar ${k}`, MODELS.pillar, { parent: reactor, position: [x, 0, z], scale: [1.6, 1.3, 1.6] })
}

// Consoles at the far end of their rooms, each between two light columns against the wall behind it (closer to the
// console in the round ship v1, where the hull curves 2.5 m behind it; none in v2, whose halls are 5 m wide).
const COLUMN_BACK = ROUND_PLAN ? 1.1 : 1.9
const CONSOLE_COLUMNS = SHIP_PLAN !== 'round2'
const consoles = addGroup('Consoles', true)
const dressing = addGroup('Dressing')
for (const spot of CONSOLE_SPOTS) {
  addModel(`Consoles/${spot.name} console`, MODELS.console, { parent: consoles, position: [spot.x, 0, spot.z], rotationY: spot.rotationY })
  const radians = (spot.rotationY * Math.PI) / 180
  const backX = -Math.sin(radians)
  const backZ = -Math.cos(radians)
  for (const side of CONSOLE_COLUMNS ? [-1, 1] : []) {
    addModel(`Dressing/${spot.name} console light ${side < 0 ? 'left' : 'right'}`, MODELS.lightColumn, {
      parent: dressing,
      position: [spot.x + backX * COLUMN_BACK + backZ * side * 2.6, 0, spot.z + backZ * COLUMN_BACK - backX * side * 2.6],
      scale: [1.3, 1.3, 1.3]
    })
  }
}

// Cover crates in the ring, against its outer walls between the doors, to break the mimic's line of sight; 1.1 m from
// the wall line, so the mimic (1.2 m body radius) walking the corridor's centre line passes them. None on the north
// catwalk (4 m wide), none by the turrets (ship-layout.ts, TURRET_SPOTS).
// The square ship only: the round shell models its own machinery and lights.
const crates = ROUND_PLAN ? -1 : addGroup('Crates')
const S = SHIP_SIZE
const CRATES = [
  { x: 11.1, z: 31, rotationY: 90, model: MODELS.crateYellow },
  { x: 11.1, z: 41, rotationY: 90, model: MODELS.crateBlue },
  { x: 52.9, z: 26, rotationY: 90, model: MODELS.crateBlue },
  { x: 52.9, z: 41, rotationY: 90, model: MODELS.crateYellow },
  { x: 20, z: 13.1, rotationY: 0, model: MODELS.crateBlue },
  { x: 50.5, z: 13.1, rotationY: 0, model: MODELS.crateYellow }
]
;(ROUND_PLAN ? [] : CRATES).forEach((crate, k) => {
  addModel(`Crates/Stack ${k} bottom`, crate.model, { parent: crates, position: [crate.x, 0, crate.z], rotationY: crate.rotationY })
  addModel(`Crates/Stack ${k} top`, crate.model, { parent: crates, position: [crate.x, 0.82, crate.z], rotationY: crate.rotationY + 8 })
})

// Crate stacks in room corners, away from the doors and the waypoint lines (ship-layout.ts, POINTS and LINKS).
const STACKS = [
  // Lobby, its south corners
  [25.4, 1.4, 2], [38.6, 1.4, 1],
  // Engine wing: the top of its west band, its south-west corner
  [1.4, 28.6, 2], [8.6, 28.6, 1], [1.4, 1.4, 2],
  // Cargo wing: the top of its east band, the west end of its south arm, its south-east corner
  [55.4, 28.6, 2], [41.4, 1.4, 1], [62.6, 1.4, 2],
  // Bridge, its north-east corner
  [44.6, 62.6, 2]
]
;(ROUND_PLAN ? [] : STACKS).forEach(([x, z, height], k) => {
  const model = k % 2 === 0 ? MODELS.crateBlue : MODELS.crateYellow
  for (let level = 0; level < height; level++) {
    addModel(`Dressing/Stack ${k} level ${level}`, model, { parent: dressing, position: [x, 0.82 * level, z], rotationY: level * 11 + k * 23 })
  }
})

// Glowing fixtures: by the reactor doors, in the ring corners, and in the rooms that have no point light (eight lamps
// for the whole ship, see LIGHTS in ship-layout.ts): the crew quarters and the observation deck.
const lights = ROUND_PLAN ? -1 : addGroup('Lights')
const FLOOR_LIGHTS = [[25, 21.5], [31, 21.5], [33, 42.5], [39, 42.5]]
;(ROUND_PLAN ? [] : FLOOR_LIGHTS).forEach(([x, z], k) => addModel(`Lights/Floor light ${k}`, MODELS.floorLight, { parent: lights, position: [x, 0.03, z] }))
const COLUMNS = [
  // Ring corners
  [11.2, 13.2], [S - 11.2, 13.2], [11.2, 46.8], [S - 11.2, 44.8],
  // Crew quarters and observation deck, against their walls beside the paths
  [1.2, 56.5], [21, 52.5], [S - 1.2, 56.5], [47, 54]
]
;(ROUND_PLAN ? [] : COLUMNS).forEach(([x, z], k) => addModel(`Lights/Corner light ${k}`, MODELS.lightColumn, { parent: lights, position: [x, 0, z], scale: [1.6, 1.6, 1.6] }))

// Class capsules in the lobby (founder, 20 Nov: step into a capsule instead of onto a pad). Each faces the spawn, a
// glow in its class colour on the floor around it and its label floating in front, above the steps, so all three
// read on arrival. The doors, the smoke and the class choice are the client's (src/client/class-pads.ts).
const LABEL_AHEAD = 2.6
const LABEL_HEIGHT = 4.3
const capsules = addGroup('Class capsules', true)
for (const capsule of CLASS_CAPSULES) {
  const toSpawn = Math.hypot(SPAWN.x - capsule.x, SPAWN.z - capsule.z) || 1
  const labelX = capsule.x + ((SPAWN.x - capsule.x) / toSpawn) * LABEL_AHEAD
  const labelZ = capsule.z + ((SPAWN.z - capsule.z) / toSpawn) * LABEL_AHEAD
  const look = CLASS_COLORS[capsule.name]
  addModel(`Class capsules/${capsule.name} capsule`, MODELS.capsule, {
    parent: capsules,
    position: [capsule.x, 0, capsule.z],
    rotationY: capsule.rotationY
  })
  const glow = addEntity(`Class capsules/${capsule.name} glow`, { parent: capsules, position: [capsule.x, 0.04, capsule.z], scale: [4.6, 0.03, 4.6] })
  meshes.data[glow] = { json: { mesh: { $case: 'cylinder', cylinder: { radiusTop: 0.5, radiusBottom: 0.5 } } } }
  materials.data[glow] = { json: emissive(look.color[0], look.color[1], look.color[2], 1.2) }
  const label = addEntity(`Class capsules/${capsule.name} label`, { parent: capsules, position: [labelX, LABEL_HEIGHT, labelZ] })
  texts.data[label] = {
    json: {
      text: `${capsule.name.toUpperCase()}\n${look.line}`,
      fontSize: 1.6,
      textColor: { r: look.color[0], g: look.color[1], b: look.color[2], a: 1 },
      outlineWidth: 0.1,
      outlineColor: { r: 0, g: 0, b: 0 }
    }
  }
  billboards.data[label] = { json: { billboardMode: 2 } }
}

writeFileSync(COMPOSITE, JSON.stringify(composite, null, 2) + '\n')
console.log(`ship written up to entity ${nextId - 1}, ${oldIds.size} old entities removed`)
