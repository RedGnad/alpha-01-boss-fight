// Checks the live plan (src/shared/ship-layout.ts) before anyone walks it:
// 1. every waypoint and every link leaves the mimic's body (1.2 m) clear of walls, pillars and blocks;
// 2. the waypoint graph is one piece;
// 3. the spawn, the class capsules and the consoles stand where they should, clear of the walls;
// 4. the movers' Navigator (src/server/nav.ts), with a fake clock, reaches every console's stand point from every free
//    2 m of the ship.
// Run from the scene root:
//   npx esbuild tools/ship/check-plan.ts --bundle --platform=node --log-level=warning --outfile=<scratch>/check-plan.js && node <scratch>/check-plan.js
let fakeNow = 1_000_000
Date.now = () => fakeNow
import { Navigator } from '../../src/server/nav'
import {
  CLASS_CAPSULES,
  CONSOLE_SPOTS,
  freeDistance,
  getPatrol,
  getWaypoints,
  hasClearPath,
  hasLineOfSight,
  isClosed,
  isInLobby,
  nearestWaypoint,
  openSpotNear,
  SHIP_ENTRY,
  SHIP_PLAN,
  SHIP_SIZE,
  SPAWN
} from '../../src/shared/ship-layout'

const WAYPOINTS = getWaypoints()
const PATROL = getPatrol()

const MIMIC_BODY = 1.2
let problems = 0
const report = (line: string): void => {
  problems++
  console.log('  PROBLEM', line)
}
// Room around a point: the free distance in 16 directions, the smallest.
const room = (x: number, z: number, upTo = 3): number => {
  let least = upTo
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8
    least = Math.min(least, freeDistance(x, z, Math.sin(a), Math.cos(a), upTo, 0))
  }
  return least
}

console.log(`plan ${SHIP_PLAN}: ${WAYPOINTS.length} waypoints, patrol of ${PATROL.length}`)
// 1. Waypoints and links.
for (const p of WAYPOINTS) {
  const free = room(p.x, p.z)
  if (free < MIMIC_BODY) report(`waypoint ${p.id} (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) has ${free.toFixed(2)} m of room`)
  for (const q of p.links) {
    if (q < p.id) continue
    const other = WAYPOINTS[q]
    if (!hasClearPath(p.x, p.z, other.x, other.z, MIMIC_BODY)) report(`link ${p.id}-${q} grazes a wall for the mimic's body`)
  }
}
// 2. One piece.
const seen = new Set<number>([0])
const queue = [0]
while (queue.length > 0) {
  const at = queue.pop()!
  for (const next of WAYPOINTS[at].links) if (!seen.has(next)) (seen.add(next), queue.push(next))
}
if (seen.size !== WAYPOINTS.length) {
  const cut = WAYPOINTS.filter((p) => !seen.has(p.id)).map((p) => `${p.id} (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) links [${p.links}]`)
  report(`graph in pieces: ${cut.length} waypoints unreachable from 0: ${cut.join('; ')}`)
}
let lap = 0
for (let k = 0; k < PATROL.length; k++) {
  const a = WAYPOINTS[PATROL[k]]
  const b = WAYPOINTS[PATROL[(k + 1) % PATROL.length]]
  lap += Math.hypot(a.x - b.x, a.z - b.z)
}
console.log(`patrol lap ${lap.toFixed(0)} m`)
// 3. Places.
if (!isInLobby(SPAWN.x, SPAWN.z)) report('spawn outside the lobby')
console.log(`spawn (${SPAWN.x}, ${SPAWN.z}) room ${room(SPAWN.x, SPAWN.z).toFixed(2)} m; ship entry room ${room(SHIP_ENTRY.x, SHIP_ENTRY.z).toFixed(2)} m`)
for (const c of CLASS_CAPSULES) {
  // The capsule's footprint (3.6 x 3.9 m), turned to face the spawn: its corners and edge midpoints inside the lobby.
  const a = (c.rotationY * Math.PI) / 180
  const fx = Math.sin(a)
  const fz = Math.cos(a)
  for (const [along, across] of [[-1.95, -1.8], [-1.95, 1.8], [1.95, -1.8], [1.95, 1.8], [-1.95, 0], [0, -1.8], [0, 1.8]]) {
    const x = c.x + fx * along + fz * across
    const z = c.z + fz * along - fx * across
    if (!isInLobby(x, z)) report(`capsule ${c.name}: its footprint leaves the lobby at (${x.toFixed(1)}, ${z.toFixed(1)})`)
  }
  console.log(`capsule ${c.name} (${c.x}, ${c.z}) faces ${c.rotationY}, ${Math.hypot(c.x - SPAWN.x, c.z - SPAWN.z).toFixed(2)} m from the spawn`)
}
for (const spot of CONSOLE_SPOTS) {
  const zoneRoom = room(spot.zone.x, spot.zone.z)
  console.log(`console ${spot.name} (${spot.place}) at (${spot.x.toFixed(1)}, ${spot.z.toFixed(1)}) faces ${spot.rotationY}, zone room ${zoneRoom.toFixed(2)} m`)
  if (zoneRoom < 1) report(`console ${spot.name}: its zone has ${zoneRoom.toFixed(2)} m of room`)
  if (isClosed(spot.zone.x, spot.zone.z)) report(`console ${spot.name}: its zone is in a closed area`)
}
// 4. Navigation to every console's two stand points (bots.ts stands them 1.3 m to each side of the zone).
const stand = (spot: (typeof CONSOLE_SPOTS)[number], slot: number) => {
  const faceX = spot.zone.x - spot.x
  const faceZ = spot.zone.z - spot.z
  const length = Math.hypot(faceX, faceZ) || 1
  const side = slot % 2 === 0 ? 1 : -1
  return openSpotNear(spot.zone.x, spot.zone.z, (-faceZ / length) * side, (faceX / length) * side, 1.3)
}
let tried = 0
const crossings = new Map<string, { count: number; start: string }>()
for (const spot of CONSOLE_SPOTS) {
  for (const slot of [0, 1]) {
    const goal = stand(spot, slot)
    const ends = new Map<string, { count: number; start: string }>()
    for (let x = 1; x < SHIP_SIZE; x += 2) {
      for (let z = 1; z < SHIP_SIZE; z += 2) {
        if (isClosed(x, z) || isInLobby(x, z) || room(x, z, 0.5) < 0.45) continue
        for (const clearance of [0.5, 1]) {
          tried++
          const nav = new Navigator(x, z, clearance)
          let arrived = false
          for (let t = 0; t < 500 && !arrived; t++) {
            fakeNow += 100
            const fromX = nav.x
            const fromZ = nav.z
            arrived = Math.hypot(nav.x - goal.x, nav.z - goal.z) <= 0.6 || nav.follow(goal.x, goal.z, 7.5, 0.1)
            // No step may pass through a wall (founder, 23 Nov: "je suis sûr d'avoir vu un bot traverser un mur").
            if (!hasLineOfSight(fromX, fromZ, nav.x, nav.z)) {
              const key = `step through a wall near (${nav.x.toFixed(1)}, ${nav.z.toFixed(1)}) route ${nav.routeKey}`
              const entry = crossings.get(key) ?? { count: 0, start: `(${x}, ${z}) to ${spot.name}` }
              entry.count++
              crossings.set(key, entry)
            }
          }
          if (!arrived) {
            const key = `clearance ${clearance} stuck near (${nav.x.toFixed(0)}, ${nav.z.toFixed(0)}) route ${nav.routeKey} nearest ${nearestWaypoint(nav.x, nav.z)}>${nearestWaypoint(goal.x, goal.z)}`
            const entry = ends.get(key) ?? { count: 0, start: `(${x}, ${z})` }
            entry.count++
            ends.set(key, entry)
          }
        }
      }
    }
    for (const [key, { count, start }] of ends) report(`${spot.name} slot ${slot}: ${count} x ${key}, e.g. from ${start}`)
  }
}
for (const [key, { count, start }] of crossings) report(`${count} x ${key}, e.g. from ${start}`)
console.log(`navigation: ${tried} walks tried`)
console.log(problems === 0 ? 'PLAN OK' : `${problems} PROBLEMS`)
process.exit(problems === 0 ? 0 : 1)
