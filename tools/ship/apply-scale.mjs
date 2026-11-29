// Switches the ship to another scale (founder, 23 Nov: "pouvoir grossir pour tester"), everything that depends on it
// following: SHIP_SCALE in src/shared/ship-layout.ts, scene.json's parcels and spawn, the shell modelled in Blender
// (tools/ship/build-shell.py, Blender at /Applications/Blender.app or $BLENDER), the ship in the composite
// (tools/ship/generate-ship.mjs), and the minimap (tools/ship/draw-minimap.mjs). Run from the scene root:
//   node --experimental-strip-types tools/ship/apply-scale.mjs 1.25
// then restart the preview and the Explorer: a parcel change is not hot-reloaded (create-scene skill).
import { execFileSync } from 'node:child_process'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const LAYOUT = 'src/shared/ship-layout.ts'
const BASE_SIZE = 64
const PARCEL = 16

const scale = Number(process.argv[2])
if (!(scale > 0) || (BASE_SIZE * scale) % PARCEL !== 0) {
  console.error(`Give a scale that keeps the ship a whole number of parcels (64 x scale divisible by 16): 1, 1.25, 1.5`)
  process.exit(1)
}

// 1. The plan's scale (the square plan's only: the round ship is drawn for 64 m).
const layout = readFileSync(LAYOUT, 'utf8')
if (!layout.includes("export const SHIP_PLAN: ShipPlan = 'square'")) {
  console.error('The scale applies to the square ship: switch to it first (tools/ship/use-plan.mjs square)')
  process.exit(1)
}
const pattern = /export const SHIP_SCALE = [0-9.]+/
if (!pattern.test(layout)) throw new Error(`SHIP_SCALE not found in ${LAYOUT}`)
writeFileSync(LAYOUT, layout.replace(pattern, `export const SHIP_SCALE = ${scale}`))

// The plan as it now stands (a fresh import, after the rewrite).
const plan = await import(`${pathToFileURL(LAYOUT).href}?scale=${scale}`)
const count = plan.SHIP_SIZE / PARCEL

// 2. scene.json: n x n parcels from 0,0, the spawn by the airlock facing south as before.
const scene = JSON.parse(readFileSync('scene.json', 'utf8'))
const parcels = []
for (let x = 0; x < count; x++) for (let y = 0; y < count; y++) parcels.push(`${x},${y}`)
scene.scene = { ...scene.scene, parcels, base: '0,0' }
const round = (value) => Math.round(value * 100) / 100
scene.spawnPoints = [
  {
    name: 'spawn1',
    default: true,
    position: { x: [round(plan.SPAWN.x - 0.5), round(plan.SPAWN.x + 0.5)], y: [0, 0], z: [round(plan.SPAWN.z - 0.25), round(plan.SPAWN.z + 0.25)] },
    cameraTarget: { x: round(plan.SPAWN.x), y: 1, z: round(plan.SPAWN.z - 5.25) }
  }
]
writeFileSync('scene.json', `${JSON.stringify(scene, null, 2)}\n`)

// 3. The shell, the ship and the minimap, each from the plan in a process of its own.
const node = (script, ...args) => execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', script, ...args], { stdio: 'inherit' })
const blender = process.env.BLENDER ?? '/Applications/Blender.app/Contents/MacOS/Blender'
node('tools/ship/export-plan.mjs', 'tools/ship/plan.json')
execFileSync(blender, ['--background', '--factory-startup', '--python', 'tools/ship/build-shell.py', '--', 'tools/ship/plan.json', 'tools/ship/textures', 'assets/models/ship/ship_shell.glb'], { stdio: 'ignore' })
node('tools/ship/generate-ship.mjs')
node('tools/ship/draw-minimap.mjs')
execFileSync('qlmanage', ['-t', '-s', '512', '-o', 'tools/ship', 'tools/ship/minimap.svg'], { stdio: 'ignore' })
renameSync('tools/ship/minimap.svg.png', 'assets/images/minimap.png')

console.log(`Scale ${scale}: a ${plan.SHIP_SIZE} m ship on ${count} x ${count} parcels. Restart the preview and the Explorer.`)
