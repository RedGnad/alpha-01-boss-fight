// Writes scene.json's parcels for the live plan and SHIP_COUNT (src/shared/ship-layout.ts), the same list
// tools/ship/use-plan.mjs writes, without touching the plan, the spawn or the composite. Run from the scene root after
// changing SHIP_COUNT, the scene closed in the Creator Hub, then restart the preview and the Explorer:
//   node --experimental-strip-types tools/ship/update-parcels.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const plan = await import(pathToFileURL('src/shared/ship-layout.ts').href)
const count = plan.SHIP_SIZE / 16
const scene = JSON.parse(readFileSync('scene.json', 'utf8'))
const parcels = []
for (let x = 0; x < count; x++) for (let y = 0; y < count; y++) parcels.push(`${x},${y}`)
parcels.push(...(plan.EXTRA_PARCELS ?? []))
for (const parcel of plan.SKY_BOX_PARCELS ?? []) if (!parcels.includes(parcel)) parcels.push(parcel)
scene.scene = { ...scene.scene, parcels, base: '0,0' }
writeFileSync('scene.json', `${JSON.stringify(scene, null, 2)}\n`)
console.log(`${parcels.length} parcels for ${plan.SHIP_COUNT} ships`)
