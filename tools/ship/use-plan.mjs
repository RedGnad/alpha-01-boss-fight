// Switches the game between the ship plans (src/shared/ship-layout.ts, SHIP_PLAN): 'round2', the round ship v2 of
// 23 Nov 2026 (80 m, 5 x 5 parcels), 'round', the round ship v1 of the same day, or 'square', the ship v5 of 20 Nov,
// kept to compare (founder, 23 Nov: "on peut tester et voir si on préfère ce qu'on fait ou notre version actuelle"). Everything that depends on the plan follows: SHIP_PLAN, scene.json's
// parcels and spawn, the plan exported for Blender, the ship in the composite (tools/ship/generate-ship.mjs). With
// --build it also rebuilds the plan's shell in Blender (/Applications/Blender.app or $BLENDER) and its minimap; without
// it, the shell and minimap already in assets/ are kept. Run from the scene root, the scene closed in the Creator Hub:
//   node --experimental-strip-types tools/ship/use-plan.mjs round2 [--build]
// then restart the preview and the Explorer (a spawn or parcel change is not hot-reloaded, create-scene skill).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const LAYOUT = 'src/shared/ship-layout.ts'
const PARCEL = 16
const wanted = process.argv[2]
const build = process.argv.includes('--build')
if (wanted !== 'round2' && wanted !== 'round' && wanted !== 'square') {
  console.error('Give the plan: round2, round or square')
  process.exit(1)
}

// 1. The live plan.
const layout = readFileSync(LAYOUT, 'utf8')
const pattern = /export const SHIP_PLAN: ShipPlan = '(round2|round|square)'/
if (!pattern.test(layout)) throw new Error(`SHIP_PLAN not found in ${LAYOUT}`)
writeFileSync(LAYOUT, layout.replace(pattern, `export const SHIP_PLAN: ShipPlan = '${wanted}'`))
const plan = await import(`${pathToFileURL(LAYOUT).href}?plan=${wanted}-${Date.now()}`)
const count = plan.SHIP_SIZE / PARCEL

// 2. scene.json: n x n parcels from 0,0, the spawn by the airlock facing south toward the class capsules.
const scene = JSON.parse(readFileSync('scene.json', 'utf8'))
const parcels = []
for (let x = 0; x < count; x++) for (let y = 0; y < count; y++) parcels.push(`${x},${y}`)
// The round ship v2's oval lobby leaves the square southward (founder, 24 Nov): its parcels have y = -1. The scene's
// bounds are the rectangle round all its parcels, positions counted from the base parcel (unity-explorer,
// ParcelMathHelper.CreateSceneGeometry), so the base stays 0,0 and the lobby takes negative z.
parcels.push(...(plan.EXTRA_PARCELS ?? []))
// The sky box's parcels around the station (ship-layout.ts, SKY_BOX), each once.
for (const parcel of plan.SKY_BOX_PARCELS ?? []) if (!parcels.includes(parcel)) parcels.push(parcel)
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

// 3. The plan for Blender, the shell and the minimap, the ship in the composite: each in a process of its own.
const node = (script, ...args) => execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', script, ...args], { stdio: 'inherit' })
const blender = process.env.BLENDER ?? '/Applications/Blender.app/Contents/MacOS/Blender'
if (wanted === 'round2') {
  const json = 'tools/ship/round/round2-plan.json'
  node('tools/ship/export-plan.mjs', json)
  if (build || !existsSync('assets/models/ship/round2_shell.glb')) {
    execFileSync(blender, ['--background', '--factory-startup', '--python', 'tools/ship/round/build-polar-shell.py', '--', json, '.', 'assets/models/ship/round2_shell.glb'], { stdio: 'ignore' })
    execFileSync('python3', ['-I', 'tools/ship/round/draw-polar-minimap.py', json, 'assets/images/minimap-round2.png'], { stdio: 'inherit' })
  }
} else if (wanted === 'round') {
  const json = 'tools/ship/round/round-plan.json'
  node('tools/ship/export-plan.mjs', json)
  if (build || !existsSync('assets/models/ship/round_shell.glb')) {
    execFileSync(blender, ['--background', '--factory-startup', '--python', 'tools/ship/round/build-round-shell.py', '--', json, '.', 'assets/models/ship/round_shell.glb'], { stdio: 'ignore' })
    execFileSync('python3', ['-I', 'tools/ship/round/draw-round-minimap.py', json, 'assets/images/minimap-round.png'], { stdio: 'inherit' })
  }
} else {
  node('tools/ship/export-plan.mjs', 'tools/ship/plan.json')
  if (build || !existsSync('assets/models/ship/ship_shell.glb')) {
    execFileSync(blender, ['--background', '--factory-startup', '--python', 'tools/ship/build-shell.py', '--', 'tools/ship/plan.json', 'tools/ship/textures', 'assets/models/ship/ship_shell.glb'], { stdio: 'ignore' })
    node('tools/ship/draw-minimap.mjs')
    execFileSync('qlmanage', ['-t', '-s', '512', '-o', 'tools/ship', 'tools/ship/minimap.svg'], { stdio: 'ignore' })
    renameSync('tools/ship/minimap.svg.png', 'assets/images/minimap.png')
  }
}
node('tools/ship/generate-ship.mjs')
console.log(`Plan ${wanted}: spawn (${plan.SPAWN.x}, ${plan.SPAWN.z}). Restart the preview and the Explorer.`)
