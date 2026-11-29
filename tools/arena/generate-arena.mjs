// Writes the spaceship arena into assets/scene/main.composite.
// Run from the scene root, with the scene closed in the Creator Hub: node tools/arena/generate-arena.mjs
// It removes every entity whose name starts with "Arena/" and writes the layout again, so hand edits made in the
// Creator Hub to those entities are lost on a re-run. Entities with other names are kept.
// The composite is in edit mode (it holds inspector::Nodes), so every entity is registered there too.
import { readFileSync, writeFileSync } from 'node:fs'

const COMPOSITE = 'assets/scene/main.composite'
const PREFIX = 'Arena/'
const SIZE = 48
const CENTER = SIZE / 2

const NAME_SCHEMA = {
  type: 'object',
  properties: { value: { type: 'string', serializationType: 'utf8-string' } },
  serializationType: 'map'
}

// Sci-fi pack items (Creator Hub asset pack "Sci-fi"), downloaded by tools/dl-asset.mjs.
const MODELS = {
  floor: 'assets/asset-packs/lab_floor_tile/lab_floor_tile/lab_floor_tile.glb',
  wall: 'assets/asset-packs/lab_wall_panel/lab_wall_panel/lab_wall_panel.glb',
  coreBase: 'assets/asset-packs/spaceship_platform/SpaceShipBase_01/SpaceShipBase_01.glb',
  pillar: 'assets/asset-packs/vertical_column/Column_01/Column_01.glb',
  crateYellow: 'assets/asset-packs/yellow_crate/CrateYellowBig_01/CrateYellowBig_01.glb',
  crateBlue: 'assets/asset-packs/grey_blue_crate/CrateBlueBig_01/CrateBlueBig_01.glb',
  console: 'assets/asset-packs/command_console/CommandControl_01/CommandControl_01.glb',
  pad: 'assets/asset-packs/glowing_light_platform/glowing_light_platform/glowing_light_platform.glb',
  floorLight: 'assets/asset-packs/floor_light_disc/Light_04/Light_04.glb',
  lightColumn: 'assets/asset-packs/light_column/Light_02/Light_02.glb'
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

// 1. Drop the previous arena.
const names = component('core-schema::Name', NAME_SCHEMA)
const oldIds = new Set(
  Object.entries(names.data)
    .filter(([, value]) => String(value.json.value).startsWith(PREFIX))
    .map(([id]) => Number(id))
)
for (const entry of composite.components) {
  for (const id of Object.keys(entry.data)) if (oldIds.has(Number(id))) delete entry.data[id]
}
const nodesComponent = composite.components.find((c) => c.name === 'inspector::Nodes')
const nodes = nodesComponent.data['0'].json.value
nodesComponent.data['0'].json.value = nodes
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

function round(value) {
  return Math.round(value * 1000) / 1000
}

function addEntity(name, { parent = 0, position = [0, 0, 0], rotationY = 0, scale = [1, 1, 1] } = {}) {
  const id = nextId++
  transforms.data[id] = {
    json: {
      position: { x: round(position[0]), y: round(position[1]), z: round(position[2]) },
      rotation: yRotation(rotationY),
      scale: { x: scale[0], y: scale[1], z: scale[2] },
      parent
    }
  }
  names.data[id] = { json: { value: `${PREFIX}${name}` } }
  const tree = nodesComponent.data['0'].json.value
  tree.push({ entity: id, children: [] })
  const parentNode = tree.find((node) => node.entity === parent)
  parentNode.children.push(id)
  return id
}

function addGroup(name, open = false) {
  const id = addEntity(name)
  const node = nodesComponent.data['0'].json.value.find((n) => n.entity === id)
  node.open = open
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
      pbr: {
        albedoColor: { r, g, b, a: 1 },
        emissiveColor: { r, g, b },
        emissiveIntensity: intensity,
        metallic: 0.2,
        roughness: 0.4
      }
    }
  }
}

// Floor: 12 x 12 tiles of 4 m, slightly above the default ground.
const floor = addGroup('Floor')
for (let i = 0; i < SIZE / 4; i++) {
  for (let j = 0; j < SIZE / 4; j++) {
    addModel(`Floor/Tile ${i}-${j}`, MODELS.floor, { parent: floor, position: [2 + 4 * i, 0.02, 2 + 4 * j] })
  }
}

// Hull walls: two rows of 4 m panels on every side keep players inside the scene.
const walls = addGroup('Walls')
const inset = 0.3
for (let row = 0; row < 2; row++) {
  for (let i = 0; i < SIZE / 4; i++) {
    const along = 2 + 4 * i
    const y = row * 4
    addModel(`Walls/South ${row}-${i}`, MODELS.wall, { parent: walls, position: [along, y, inset] })
    addModel(`Walls/North ${row}-${i}`, MODELS.wall, { parent: walls, position: [along, y, SIZE - inset], rotationY: 180 })
    addModel(`Walls/West ${row}-${i}`, MODELS.wall, { parent: walls, position: [inset, y, along], rotationY: 90 })
    addModel(`Walls/East ${row}-${i}`, MODELS.wall, { parent: walls, position: [SIZE - inset, y, along], rotationY: -90 })
  }
}

// Central core: a low platform (kept under the 0.4 m step height) and the reactor the mimic bursts out of.
const core = addGroup('Core', true)
addModel('Core/Base', MODELS.coreBase, { parent: core, position: [CENTER, 0, CENTER], scale: [1, 0.42, 1] })
const reactor = addEntity('Core/Reactor', { parent: core, position: [CENTER, 2, CENTER], scale: [3, 3.2, 3] })
meshes.data[reactor] = { json: { mesh: { $case: 'cylinder', cylinder: { radiusTop: 0.35, radiusBottom: 0.5 } } } }
materials.data[reactor] = { json: emissive(0.1, 0.85, 1, 2.5) }
for (let k = 0; k < 4; k++) {
  const angle = (k * Math.PI) / 2 + Math.PI / 4
  addModel(`Core/Light ${k}`, MODELS.floorLight, {
    parent: core,
    position: [CENTER + Math.cos(angle) * 9, 0.03, CENTER + Math.sin(angle) * 9]
  })
}

// Ring of pillars to run around in the final phase.
const pillars = addGroup('Pillars')
const PILLAR_RADIUS = 15
for (let k = 0; k < 8; k++) {
  const angle = (k * Math.PI) / 4 + Math.PI / 8
  addModel(`Pillars/Pillar ${k}`, MODELS.pillar, {
    parent: pillars,
    position: [CENTER + Math.cos(angle) * PILLAR_RADIUS, 0, CENTER + Math.sin(angle) * PILLAR_RADIUS],
    scale: [1.6, 1.6, 1.6]
  })
}

// Crate stacks for cover, between the pillars.
const crates = addGroup('Crates')
const CRATE_RADIUS = 19
for (let k = 0; k < 8; k++) {
  if (k === 6) continue // keep the path from the lobby to the core open
  const angle = (k * Math.PI) / 4
  const x = CENTER + Math.cos(angle) * CRATE_RADIUS
  const z = CENTER + Math.sin(angle) * CRATE_RADIUS
  const facing = -((angle * 180) / Math.PI) + 90
  const model = k % 2 === 0 ? MODELS.crateYellow : MODELS.crateBlue
  addModel(`Crates/Stack ${k} bottom`, model, { parent: crates, position: [x, 0, z], rotationY: facing })
  addModel(`Crates/Stack ${k} top`, model, { parent: crates, position: [x, 0.82, z], rotationY: facing + 8 })
}

// Three consoles at the edges, facing the core.
const consoles = addGroup('Consoles', true)
const CONSOLE_SPOTS = [
  { name: 'West', position: [5.5, 0, CENTER], rotationY: 90 },
  { name: 'North', position: [CENTER, 0, SIZE - 5.5], rotationY: 180 },
  { name: 'East', position: [SIZE - 5.5, 0, CENTER], rotationY: -90 }
]
for (const spot of CONSOLE_SPOTS) {
  addModel(`Consoles/${spot.name} console`, MODELS.console, { parent: consoles, position: spot.position, rotationY: spot.rotationY })
}

// Class pads in the lobby strip, south of the core.
const pads = addGroup('Class pads', true)
const PADS = [
  { name: 'Bulwark', x: CENTER - 8, color: [0.25, 0.55, 1], line: 'Protects and stuns' },
  { name: 'Shooter', x: CENTER, color: [1, 0.55, 0.15], line: 'Ranged damage' },
  { name: 'Medic', x: CENTER + 8, color: [0.3, 1, 0.5], line: 'Heals and revives' }
]
for (const pad of PADS) {
  addModel(`Class pads/${pad.name} pad`, MODELS.pad, { parent: pads, position: [pad.x, 0.03, 9], scale: [1.6, 1, 1.6] })
  const ring = addEntity(`Class pads/${pad.name} ring`, { parent: pads, position: [pad.x, 0.06, 9], scale: [3.4, 0.04, 3.4] })
  meshes.data[ring] = { json: { mesh: { $case: 'cylinder', cylinder: { radiusTop: 0.5, radiusBottom: 0.5 } } } }
  materials.data[ring] = { json: emissive(pad.color[0], pad.color[1], pad.color[2], 1.5) }
  const label = addEntity(`Class pads/${pad.name} label`, { parent: pads, position: [pad.x, 4.2, 10.5] })
  texts.data[label] = {
    json: {
      text: `${pad.name.toUpperCase()}\n${pad.line}`,
      fontSize: 2,
      textColor: { r: pad.color[0], g: pad.color[1], b: pad.color[2], a: 1 },
      outlineWidth: 0.1,
      outlineColor: { r: 0, g: 0, b: 0 }
    }
  }
  billboards.data[label] = { json: { billboardMode: 2 } }
  addModel(`Class pads/${pad.name} light`, MODELS.lightColumn, { parent: pads, position: [pad.x - 2.6, 0, 10.2], scale: [1.4, 1.4, 1.4] })
}

writeFileSync(COMPOSITE, JSON.stringify(composite, null, 2) + '\n')
console.log(`arena written up to entity ${nextId - 1}, ${oldIds.size} old arena entities removed`)
