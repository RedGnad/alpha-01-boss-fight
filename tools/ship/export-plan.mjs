// Writes the live ship plan (src/shared/ship-layout.ts) as JSON for the Blender shell builders, which cannot read
// TypeScript: tools/ship/build-shell.py for the square plan, tools/ship/round/build-round-shell.py for the round v1,
// tools/ship/round/build-polar-shell.py for the round v2.
// Run from the scene root:
//   node --experimental-strip-types tools/ship/export-plan.mjs <out.json>
import { writeFileSync } from 'node:fs'
import {
  CEILING_HEIGHT,
  CIRCLES,
  CLASS_CAPSULES,
  CONSOLE_SPOTS,
  DOOR_HEIGHT,
  DOORS,
  LIGHTS,
  PILLARS,
  ROUND,
  ROUND2,
  SHIP_PLAN,
  SHIP_SCALE,
  SHIP_SIZE,
  SPAWN,
  SQUARE_SHAPES,
  WALL_HEIGHT,
  WALL_PIECES,
  WALL_THICKNESS,
  WALLS
} from '../../src/shared/ship-layout.ts'

const out = process.argv[2] ?? 'plan.json'
const shared = { SHIP_PLAN, SHIP_SCALE, SHIP_SIZE, WALL_HEIGHT, CEILING_HEIGHT, WALL_THICKNESS, DOOR_HEIGHT, WALLS, CIRCLES, DOORS }
const plan =
  SHIP_PLAN === 'round2'
    ? { ...shared, POLAR: ROUND2, WALL_PIECES, CONSOLE_SPOTS, CLASS_CAPSULES, SPAWN, PILLARS, LIGHTS }
    : SHIP_PLAN === 'round'
      ? { ...shared, ROUND, CONSOLE_SPOTS, CLASS_CAPSULES, SPAWN, PILLARS, LIGHTS }
      : { ...shared, HULL_INSET: 0.3, SOLIDS: SQUARE_SHAPES.solids, BLOCKS: SQUARE_SHAPES.blocks, LOBBY: SQUARE_SHAPES.lobby }
writeFileSync(out, JSON.stringify(plan, null, 1))
console.log(`${SHIP_PLAN} plan written to ${out}: ${WALLS.length} walls, ${DOORS.length} doors, ${SHIP_SIZE} m`)
