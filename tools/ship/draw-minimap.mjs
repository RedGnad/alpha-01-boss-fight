// Draws the HUD mini-map's background of the square ship from src/shared/ship-layout.ts, north up, 512 x 512 px (8 px
// a metre), so the map follows the plan whenever the plan changes (the round ship's: tools/ship/round/
// draw-round-minimap.py). Run from the scene root (macOS: Quick Look converts the SVG):
//   node --experimental-strip-types tools/ship/draw-minimap.mjs
//   qlmanage -t -s 512 -o tools/ship tools/ship/minimap.svg && mv tools/ship/minimap.svg.png assets/images/minimap.png
// The players' dots and the consoles' squares (in their state's colour) are drawn over it by
// src/client/minimap-ui.tsx.
import { writeFileSync } from 'node:fs'
import { DOORS, SHIP_SIZE, SQUARE_SHAPES, WALLS } from '../../src/shared/ship-layout.ts'

const { blocks: BLOCKS, lobby: LOBBY, solids: SOLIDS } = SQUARE_SHAPES

const PX = 512
const K = PX / SHIP_SIZE
const X = (x) => x * K
const Y = (z) => (SHIP_SIZE - z) * K
const rect = (x1, z1, x2, z2, fill) =>
  `<rect x="${X(Math.min(x1, x2))}" y="${Y(Math.max(z1, z2))}" width="${Math.abs(x2 - x1) * K}" height="${Math.abs(z2 - z1) * K}" fill="${fill}"/>`

let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}" viewBox="0 0 ${PX} ${PX}">`
s += rect(0, 0, SHIP_SIZE, SHIP_SIZE, '#1e2735')
for (const solid of SOLIDS) s += rect(solid.x1, solid.z1, solid.x2, solid.z2, '#0b0e14')
s += rect(LOBBY.minX, LOBBY.minZ, LOBBY.maxX, LOBBY.maxZ, '#151b26')
for (const block of BLOCKS) s += rect(block.x1, block.z1, block.x2, block.z2, '#4a5568')
for (const w of WALLS) s += `<line x1="${X(w.x1)}" y1="${Y(w.z1)}" x2="${X(w.x2)}" y2="${Y(w.z2)}" stroke="#c8d3e3" stroke-width="4" stroke-linecap="square"/>`
const airlock = DOORS.find((door) => door.airlock)
if (airlock) s += `<line x1="${X(airlock.x - airlock.width / 2)}" y1="${Y(airlock.z)}" x2="${X(airlock.x + airlock.width / 2)}" y2="${Y(airlock.z)}" stroke="#e0485f" stroke-width="4"/>`
s += `<rect x="2" y="2" width="${PX - 4}" height="${PX - 4}" fill="none" stroke="#c8d3e3" stroke-width="4"/>`
s += '</svg>'
writeFileSync('tools/ship/minimap.svg', s)
console.log('tools/ship/minimap.svg written')
