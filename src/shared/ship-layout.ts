// The ship's plan: one source for everything that must agree. The composite generator (tools/ship/generate-ship.mjs)
// and the Blender shell builders (through tools/ship/export-plan.mjs) build the ship from it, the minimap is drawn from
// it (tools/ship/draw-minimap.mjs), the server computes the mimic's line of sight and every route from it. Plain data
// and functions only: the tools load this file with Node's type stripping.
//
// Three plans, one live at a time (SHIP_PLAN; switch with `node --experimental-strip-types tools/ship/use-plan.mjs
// round2|round|square`, which also rewrites scene.json's parcels and spawn, the composite and the minimap):
// - 'round2', the round ship v2 (founder, 23 Nov 2026, after testing v1: "dans l'ancienne version il fallait des fois
//   passer par plusieurs pièces pour accéder aux consoles... une v2 un peu plus complexe... une plus grande map";
//   plan validated the same day, "ok lance les 4"): 80 m, two rings joined by four rooms, the consoles off the outer
//   gallery. Concept: docs/concept/round-ship-v2/plan.png.
// - 'round', the round ship v1 (founder, 23 Nov 2026: "j'aimerais du rond... des couloirs cylindriques, en courbes, avec
//   des hublots ronds, une map plus circulaire"; first draft validated the same night: "je valide le premier jet, on
//   teste ça"). Concept, plan and renders: docs/concept/round-ship/, tools/ship/round/concept.py.
// - 'square', the ship v5 validated on 20 Nov (docs/state.md, "The ship"), kept to compare.
// Both keep the game's rules: the reactor at the centre, the mimic's lair and the final's arena; a ring lane around it,
// the patrol's lap; two mission rooms as dead ends with a console each; a lane along the north hull with the bridge's
// console; the lobby and its airlock in the south. 64 x 64 m scenes (80 m for round2), 6 m under the ceiling as the
// official guidance asks for the third-person camera (add-3d-models skill, "Scale interiors up for the third-person
// camera").
export type ShipPlan = 'round2' | 'round' | 'square'
export const SHIP_PLAN: ShipPlan = 'round2'

// The square plan's scale (founder, 23 Nov: "les couloirs sont petits... pouvoir grossir pour tester"): every
// horizontal measure of the square plan is written for scale 1 (the 64 m ship) and multiplied by it once. Keep the ship
// a whole number of parcels (64 x scale divisible by 16): 1, 1.25 or 1.5. To switch:
//   node --experimental-strip-types tools/ship/apply-scale.mjs 1.25
// The round plans are drawn for their own size: they keep scale 1.
export const SHIP_SCALE = 1
const S = SHIP_SCALE
const BASE_SIZE = 64
export const SHIP_SIZE = (SHIP_PLAN as ShipPlan) === 'round2' ? 80 : BASE_SIZE * S
export const WALL_HEIGHT = 6
export const CEILING_HEIGHT = 6
export const WALL_THICKNESS = 0.4
const HALF_WALL = WALL_THICKNESS / 2

export type Point = { x: number; z: number }
export type Segment = { x1: number; z1: number; x2: number; z2: number }
// rotationY turns a door frame (or the airlock's panel) built along x into its wall.
export type Door = { x: number; z: number; width: number; name: string; rotationY: number; alongX?: boolean; airlock?: boolean; height?: number }
export type Circle = { x: number; z: number; r: number }
export type ConsoleSpot = { name: string; place: string; x: number; z: number; rotationY: number; zone: Point }
export type Waypoint = { id: number; x: number; z: number; links: number[] }
export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number }
// The waypoint network: built on first use, by the server only (the clients never walk it).
type Graph = { points: Point[]; links: [number, number][]; patrol: number[] }

// Everything the game reads from a plan.
type ShipData = {
  walls: Segment[] // wall centre lines, WALL_THICKNESS thick
  circles: Circle[] // round obstacles: pillars, round machinery
  sightOnly: Segment[] // closed to sight and dashes, not walls: the airlock's opening
  doors: Door[]
  doorHeight: number
  reactor: Point
  pillars: Point[]
  lights: { name: string; x: number; z: number }[]
  consoles: ConsoleSpot[]
  turrets: { west: Point; east: Point }
  // Two turrets in the reactor hall (the bridge's reactor lock), clear of its doors and pillars.
  reactorTurrets: Point[]
  spawn: Point
  capsules: { name: string; x: number; z: number; rotationY: number }[]
  shipEntry: Point
  graph: () => Graph
  isInLobby: (x: number, z: number) => boolean
  isClosed: (x: number, z: number) => boolean // inside machinery, a block, or out of the hull
  inReactorHall: (x: number, z: number) => boolean
  // How far from the hull's inner face a point is (negative: beyond it).
  insideHull: (x: number, z: number) => number
  clamp: (x: number, z: number, margin: number) => Point
}

// Obstacles as capsules (a segment and a radius): walls are their centre line and half their thickness; pillars and
// round machinery a point and their radius. Each carries its bounding box, to skip it cheaply.
type Capsule = { x1: number; z1: number; x2: number; z2: number; r: number } & Rect
function capsule(x1: number, z1: number, x2: number, z2: number, r: number): Capsule {
  return { x1, z1, x2, z2, r, minX: Math.min(x1, x2) - r, maxX: Math.max(x1, x2) + r, minZ: Math.min(z1, z2) - r, maxZ: Math.max(z1, z2) + r }
}

const deg = (radians: number): number => (radians * 180) / Math.PI
const rad = (degrees: number): number => (degrees * Math.PI) / 180
const round2 = (value: number): number => Math.round(value * 100) / 100

// The class capsules (founder, 20 Nov: step into a capsule instead of onto a pad) sit on an arc south of the spawn,
// which faces south, at -50, 0 and +50 degrees from south, each turned to face the spawn (its door and steps on its
// local +Z). The capsule is the Creator Hub's "lab_capsule_door" (3.6 x 5.2 x 3.9 m, NOTICE.md).
const CAPSULE_NAMES = ['Bulwark', 'Shooter', 'Medic']
function capsulesSouthOf(spawn: Point, distance: number): ShipData['capsules'] {
  return [-50, 0, 50].map((angle, i) => {
    const x = round2(spawn.x + distance * Math.sin(rad(angle)))
    const z = round2(spawn.z - distance * Math.cos(rad(angle)))
    return { name: CAPSULE_NAMES[i], x, z, rotationY: Math.round(deg(Math.atan2(spawn.x - x, spawn.z - z))) }
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// The square ship v5 (20 Nov 2026).
// - The lobby is a small room outside the ship, in a notch of its south hull (24..40 x 0..12). One airlock door leads
//   into the ring's south hall: it opens for a player who has a class, and closes when the match starts.
// - The ring is the main lane around the reactor (patrol lap 136 m); its sides differ.
// - Two mission wings are dead ends on purpose, each an L around a south corner of the ring, one door each, the console
//   at the deepest point behind blocks to run around.
// - A secondary lane to the north: crew quarters > bridge > observation deck, open on the ring at both ends.
// ---------------------------------------------------------------------------------------------------------------------
function buildSquare(): ShipData & { blocks: Segment[]; solids: Segment[]; lobby: Rect } {
  const NEAR = 0.3 / S
  const FAR = BASE_SIZE - 0.3 / S
  const WIDE = 6.4
  const NARROW = 4
  const scalePoint = <T extends Point>(p: T): T => ({ ...p, x: p.x * S, z: p.z * S })
  const scaleRect = <T extends Segment>(r: T): T => ({ ...r, x1: r.x1 * S, z1: r.z1 * S, x2: r.x2 * S, z2: r.z2 * S })
  type Opening = { at: number; width: number; name: string; airlock?: boolean }
  const doors: Door[] = []
  const walls: Segment[] = []
  const wallX = (z: number, x1: number, x2: number, openings: Opening[] = []): void => {
    let from = x1
    for (const o of openings) {
      walls.push({ x1: from * S, z1: z * S, x2: (o.at - o.width / 2) * S, z2: z * S })
      from = o.at + o.width / 2
      doors.push({ x: o.at * S, z: z * S, alongX: true, rotationY: 0, width: o.width * S, name: o.name, airlock: o.airlock })
    }
    walls.push({ x1: from * S, z1: z * S, x2: x2 * S, z2: z * S })
  }
  const wallZ = (x: number, z1: number, z2: number, openings: Opening[] = []): void => {
    let from = z1
    for (const o of openings) {
      walls.push({ x1: x * S, z1: from * S, x2: x * S, z2: (o.at - o.width / 2) * S })
      from = o.at + o.width / 2
      doors.push({ x: x * S, z: o.at * S, alongX: false, rotationY: 90, width: o.width * S, name: o.name, airlock: o.airlock })
    }
    walls.push({ x1: x * S, z1: from * S, x2: x * S, z2: z2 * S })
  }
  const blocks = (
    [
      { name: 'Turbine', x1: 3.5, z1: 15, x2: 6.5, z2: 21 },
      { name: 'Pumps', x1: 11.5, z1: 4, x2: 15.5, z2: 7.5 },
      { name: 'Cabins', x1: 5, z1: 53, x2: 17, z2: 60 },
      { name: 'Command table', x1: 29, z1: 58, x2: 35, z2: 61 },
      { name: 'Telescope', x1: 54, z1: 54, x2: 58, z2: 59 },
      { name: 'Crates', x1: 47, z1: 4, x2: 52, z2: 7.5 },
      { name: 'Containers', x1: 57.5, z1: 14, x2: 60.5, z2: 21 }
    ] as (Segment & { name: string })[]
  ).map(scaleRect)

  wallZ(24, NEAR, 12)
  wallZ(40, NEAR, 12)
  wallX(12, 10, 54, [
    { at: 32, width: WIDE, name: 'Airlock', airlock: true },
    { at: 43, width: NARROW, name: 'Cargo wing door' }
  ])
  wallZ(10, 12, 48, [{ at: 24, width: NARROW, name: 'Engine wing door' }])
  wallZ(54, 12, 48)
  wallX(30, NEAR, 10)
  wallX(30, 54, FAR)
  wallX(48, NEAR, FAR, [
    { at: 19, width: NARROW, name: 'Crew quarters door' },
    { at: 51, width: NARROW, name: 'Observation deck door' }
  ])
  wallX(20, 16, 48, [{ at: 28, width: WIDE, name: 'Reactor south door' }])
  wallX(44, 16, 48, [{ at: 36, width: WIDE, name: 'Reactor north door' }])
  wallZ(16, 20, 44)
  wallZ(48, 20, 44)
  wallZ(22, 48, FAR, [{ at: 56, width: NARROW, name: 'Crew quarters to bridge' }])
  wallX(52, 22, 46)
  wallZ(46, 48, FAR, [{ at: 58, width: NARROW, name: 'Bridge to observation deck' }])
  for (const b of blocks) {
    walls.push({ x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z1 }, { x1: b.x1, z1: b.z2, x2: b.x2, z2: b.z2 })
    walls.push({ x1: b.x1, z1: b.z1, x2: b.x1, z2: b.z2 }, { x1: b.x2, z1: b.z1, x2: b.x2, z2: b.z2 })
  }

  const solids = [
    { x1: 22, z1: 48, x2: 46, z2: 52 },
    { x1: 0, z1: 30, x2: 10, z2: 48 },
    { x1: 54, z1: 30, x2: 64, z2: 48 }
  ].map(scaleRect)
  const lobby = { minX: 24 * S, maxX: 40 * S, minZ: 0, maxZ: 12 * S }
  const airlock = doors.find((door) => door.airlock)!
  const reactorWalls = { minX: 16 * S, maxX: 48 * S, minZ: 20 * S, maxZ: 44 * S }
  const spawn = scalePoint({ x: 32, z: 9.25 })
  const inRect = (x: number, z: number, r: Segment): boolean => x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2

  // Waypoints (the lobby has none: nobody walks there during a match). Every link is a straight line through a door,
  // with room for the mimic's body (checked by script on 20 Nov).
  const points: [number, number][] = [
    [13, 16], [28, 16], [32, 16], [43, 16], [51, 16], [51, 46], [36, 46], [19, 46], [13, 46], [13, 24], // 0-9 the ring
    [28, 24], [32, 32], [36, 40], // 10-12 the reactor
    [8, 24], [8.2, 12.5], [1.9, 24], [1.9, 12.5], [9.5, 2.2], [8.5, 9.8], [19.5, 9.8], [19.5, 2.2], // 13-20 engine wing
    [19.5, 50.5], [2.6, 50.5], [2.6, 61.8], [19.5, 61.8], [19.5, 56], // 21-25 crew quarters
    [25.5, 56], [42, 54.5], [42, 58], // 26-28 bridge
    [49.5, 58], [51, 51], [61, 51], [61, 61.5], [49.5, 61.5], // 29-33 observation deck
    [43, 9.5], [44.5, 2.2], [55.8, 2.2], [55.8, 9.8], [62.1, 9.8], [55.8, 24], [62.1, 23.5] // 34-40 cargo wing
  ]
  const links: [number, number][] = [
    [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 0],
    [1, 10], [10, 11], [11, 12], [12, 6],
    [9, 13], [13, 15], [15, 16], [13, 14], [14, 16], [14, 18], [16, 17], [17, 18], [18, 19], [17, 20], [19, 20],
    [7, 21], [21, 22], [22, 23], [23, 24], [24, 25], [25, 21], [25, 26], [26, 27], [27, 28], [28, 29], [29, 30], [30, 31],
    [31, 32], [32, 33], [33, 29], [30, 5],
    [3, 34], [34, 35], [34, 37], [35, 36], [36, 37], [37, 38], [36, 38], [37, 39], [38, 40], [39, 40]
  ]
  const consoles: ConsoleSpot[] = [
    { name: 'West', place: 'Engine wing', x: 21.1, z: 6, rotationY: -90, zone: { x: 18.8, z: 6 } },
    { name: 'North', place: 'Bridge', x: 25, z: BASE_SIZE - 3.2, rotationY: 180, zone: { x: 25, z: BASE_SIZE - 5.5 } },
    { name: 'East', place: 'Cargo wing', x: BASE_SIZE - 3.2, z: 26.5, rotationY: -90, zone: { x: BASE_SIZE - 5.5, z: 26.5 } }
  ].map((spot) => ({ ...scalePoint(spot), zone: scalePoint(spot.zone) }))

  return {
    walls,
    circles: [
      { x: 24, z: 26 },
      { x: 40, z: 26 },
      { x: 24, z: 38 },
      { x: 40, z: 38 }
    ].map((p) => ({ ...scalePoint(p), r: 0.5 })),
    sightOnly: [{ x1: airlock.x - airlock.width / 2, z1: airlock.z, x2: airlock.x + airlock.width / 2, z2: airlock.z }],
    doors,
    doorHeight: 5,
    reactor: scalePoint({ x: 32, z: 32 }),
    pillars: [
      { x: 24, z: 26 },
      { x: 40, z: 26 },
      { x: 24, z: 38 },
      { x: 40, z: 38 }
    ].map(scalePoint),
    lights: [
      { name: 'Reactor', x: 32, z: 32 },
      { name: 'Lobby', x: 32, z: 6 },
      { name: 'Engine wing', x: 8, z: 10 },
      { name: 'Cargo wing', x: 56, z: 10 },
      { name: 'Bridge', x: 37, z: 55 },
      { name: 'Ring SW', x: 13, z: 16 },
      { name: 'Ring NE', x: 51, z: 46 },
      { name: 'Ring hall', x: 40, z: 16 }
    ].map(scalePoint),
    consoles,
    turrets: { west: scalePoint({ x: 13, z: 36 }), east: scalePoint({ x: 51, z: 34 }) },
    reactorTurrets: [scalePoint({ x: 20, z: 32 }), scalePoint({ x: 44, z: 32 })],
    spawn,
    // Facing south (180), 6.75 m away: the middle one keeps 0.6 m from the hull, the side ones from the lobby's walls.
    capsules: capsulesSouthOf(spawn, 6.75),
    shipEntry: scalePoint({ x: 32, z: 15 }),
    graph: () => ({ points: points.map(([x, z]) => ({ x: x * S, z: z * S })), links, patrol: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }),
    isInLobby: (x, z) => x > lobby.minX && x < lobby.maxX && z > lobby.minZ && z < lobby.maxZ,
    isClosed: (x, z) => solids.some((s) => inRect(x, z, s)) || blocks.some((b) => inRect(x, z, b)) || x < 0 || z < 0 || x > SHIP_SIZE || z > SHIP_SIZE,
    inReactorHall: (x, z) => x > reactorWalls.minX + 0.5 && x < reactorWalls.maxX - 0.5 && z > reactorWalls.minZ + 0.5 && z < reactorWalls.maxZ - 0.5,
    insideHull: (x, z) => Math.min(x, z, SHIP_SIZE - x, SHIP_SIZE - z),
    clamp: (x, z, margin) => ({ x: Math.max(margin, Math.min(SHIP_SIZE - margin, x)), z: Math.max(margin, Math.min(SHIP_SIZE - margin, z)) }),
    blocks,
    solids,
    lobby
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The round ship (23 Nov 2026). Angles in degrees counter-clockwise from east (+x), north (+z) is 90; radii from the
// ship's centre.
// - The reactor hall (15 m radius) under a glass dome: the mimic's lair and the final's arena, two doors (north, south).
// - The ring around it, a curved corridor 6 m wide under a vault with round skylights: the patrol's lap (113 m).
// - The outer belt, from the ring to the hull, cut by radial walls into pods: the lobby and its airlock (south); the
//   engine pod (west) and the cargo pod (east), dead ends with a console each and machinery to run around; along the
//   north hull the crew quarters, the bridge (third console) and the observation deck, a lane open on the ring at both
//   ends. Narrow closed machinery between the pods. Round portholes along the hull (the shell's, not the plan's).
// ---------------------------------------------------------------------------------------------------------------------
export const ROUND = {
  centre: { x: 32, z: 32 },
  hullR: 31.5,
  reactorR: 15,
  ringOut: 21,
  ringMid: 18,
  // The ring's vault springs from both walls at this height; its apex is at WALL_HEIGHT.
  vaultSpring: 3.2,
  domeTop: 11,
  // Doors are 4 m high: the computer boss of the final is twice the mimic's size (COMPUTER_BOSS.scale in config.ts).
  doorHeight: 4,
  pillarRadius: 9.5,
  pillarSize: 0.6,
  reactorDoors: [
    { angle: 90, width: 6.4, name: 'Reactor north door' },
    { angle: 270, width: 6.4, name: 'Reactor south door' }
  ],
  ringDoors: [
    { angle: 270, width: 6.4, name: 'Airlock', airlock: true },
    { angle: 205, width: 4.4, name: 'Engine pod door' },
    { angle: 335, width: 4.4, name: 'Cargo pod door' },
    { angle: 140, width: 4.4, name: 'Crew quarters door' },
    { angle: 40, width: 4.4, name: 'Observation deck door' }
  ],
  // The belt's rooms, from one angle to the other counter-clockwise (the cargo pod runs through east: 295 to 380).
  pods: [
    { name: 'Lobby', from: 250, to: 290, kind: 'lobby' },
    { name: 'Engine pod', from: 160, to: 245, kind: 'mission' },
    { name: 'Cargo pod', from: 295, to: 380, kind: 'mission' },
    { name: 'Crew quarters', from: 115, to: 155, kind: 'lane' },
    { name: 'Bridge', from: 65, to: 115, kind: 'lane' },
    { name: 'Observation deck', from: 25, to: 65, kind: 'lane' }
  ],
  // Doors in the radial walls between the lane's rooms, centred at this radius.
  laneDoors: [
    { angle: 115, radius: 26, width: 4.4, name: 'Crew quarters to bridge' },
    { angle: 65, radius: 26, width: 4.4, name: 'Bridge to observation deck' }
  ],
  // Machinery to run around: round (radius) or boxes (half sizes across the radius and along it), each turned to
  // face the centre. Gaps of at least 2.6 m leave the mimic (2.4 m across) a way round.
  blocks: [
    { name: 'Turbine', angle: 222, radius: 26.2, shape: 'round', size: 2.0 },
    { name: 'Pumps', angle: 182, radius: 26, shape: 'box', halfRadial: 0.8, halfAlong: 1.3 },
    { name: 'Crates', angle: 318, radius: 26, shape: 'box', halfRadial: 1.2, halfAlong: 1.2 },
    { name: 'Containers', angle: 2, radius: 25.5, shape: 'box', halfRadial: 0.9, halfAlong: 2.2 },
    { name: 'Command table', angle: 90, radius: 23.4, shape: 'box', halfRadial: 1.0, halfAlong: 2.6 },
    { name: 'Telescope', angle: 45, radius: 26.5, shape: 'round', size: 1.6 }
  ],
  consoleRadius: 28.8,
  consoleZoneRadius: 26.5,
  portholes: { diameter: 1.9, every: 6, height: 2.6 },
  skylightEvery: 24
} as const

const ARC_STEP = 5
export function roundAt(angle: number, radius: number): Point {
  return { x: ROUND.centre.x + radius * Math.cos(rad(angle)), z: ROUND.centre.z + radius * Math.sin(rad(angle)) }
}
// The angle of a point around the round ship's centre, in [0, 360).
export function roundAngle(x: number, z: number): number {
  const a = deg(Math.atan2(z - ROUND.centre.z, x - ROUND.centre.x))
  return a < 0 ? a + 360 : a
}
function angleWithin(angle: number, from: number, to: number): boolean {
  const span = (((to - from) % 360) + 360) % 360
  const offset = (((angle - from) % 360) + 360) % 360
  return offset >= 0 && offset <= span
}

function buildRound(): ShipData {
  const R = ROUND
  const walls: Segment[] = []
  const circles: Circle[] = []
  const doors: Door[] = []
  const arc = (radius: number, from: number, to: number): void => {
    const count = Math.max(1, Math.ceil((to - from) / ARC_STEP))
    for (let k = 0; k < count; k++) {
      const a = roundAt(from + ((to - from) * k) / count, radius)
      const b = roundAt(from + ((to - from) * (k + 1)) / count, radius)
      walls.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z })
    }
  }
  // A circular wall with door gaps; each gap is as wide as the door along the wall's centre line.
  const circleWall = (radius: number, openings: readonly { angle: number; width: number; name: string; airlock?: boolean }[]): void => {
    const gaps = openings
      .map((o) => ({ ...o, half: deg(o.width / 2 / radius) }))
      .sort((a, b) => a.angle - b.angle)
    if (gaps.length === 0) return arc(radius, 0, 360)
    for (let i = 0; i < gaps.length; i++) {
      const gap = gaps[i]
      const next = gaps[(i + 1) % gaps.length]
      const end = next.angle - next.half + (i + 1 === gaps.length ? 360 : 0)
      arc(radius, gap.angle + gap.half, end)
      const p = roundAt(gap.angle, radius)
      doors.push({ x: p.x, z: p.z, width: gap.width, name: gap.name, rotationY: 90 - gap.angle, airlock: gap.airlock })
    }
  }
  circleWall(R.hullR, [])
  circleWall(R.ringOut, R.ringDoors)
  circleWall(R.reactorR, R.reactorDoors)

  // Radial walls between the pods, from the ring's wall to the hull, with the lane's doors.
  const radialAngles = new Set<number>()
  for (const pod of R.pods) {
    radialAngles.add(pod.from % 360)
    radialAngles.add(pod.to % 360)
  }
  for (const angle of radialAngles) {
    const door = R.laneDoors.find((d) => d.angle === angle)
    const spans = door
      ? [
          [R.ringOut, door.radius - door.width / 2],
          [door.radius + door.width / 2, R.hullR]
        ]
      : [[R.ringOut, R.hullR]]
    for (const [from, to] of spans) {
      const a = roundAt(angle, from)
      const b = roundAt(angle, to)
      walls.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z })
    }
    if (door) {
      const p = roundAt(angle, door.radius)
      doors.push({ x: p.x, z: p.z, width: door.width, name: door.name, rotationY: -angle })
    }
  }

  // Machinery: round blocks are circles; boxes are four walls inset by half a wall, so their outer faces are the box.
  for (const block of R.blocks) {
    const c = roundAt(block.angle, block.radius)
    if (block.shape === 'round') {
      circles.push({ x: c.x, z: c.z, r: block.size })
      continue
    }
    const out = { x: Math.cos(rad(block.angle)), z: Math.sin(rad(block.angle)) }
    const along = { x: -out.z, z: out.x }
    const hr = block.halfRadial - HALF_WALL
    const ha = block.halfAlong - HALF_WALL
    const corner = (sr: number, sa: number): Point => ({ x: c.x + out.x * hr * sr + along.x * ha * sa, z: c.z + out.z * hr * sr + along.z * ha * sa })
    const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
    for (let k = 0; k < 4; k++) {
      const a = corners[k]
      const b = corners[(k + 1) % 4]
      walls.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z })
    }
  }
  for (let k = 0; k < 4; k++) {
    const p = roundAt(45 + 90 * k, R.pillarRadius)
    circles.push({ x: p.x, z: p.z, r: R.pillarSize })
  }

  const airlock = doors.find((door) => door.airlock)!
  const radiusOf = (x: number, z: number): number => Math.hypot(x - R.centre.x, z - R.centre.z)
  const inPod = (x: number, z: number, name: string): boolean => {
    const pod = R.pods.find((p) => p.name === name)!
    const r = radiusOf(x, z)
    return r > R.ringOut + HALF_WALL && r < R.hullR - HALF_WALL && angleWithin(roundAngle(x, z), pod.from, pod.to)
  }
  const inMachinery = (x: number, z: number): boolean => {
    const r = radiusOf(x, z)
    if (r <= R.ringOut || r >= R.hullR) return false
    const angle = roundAngle(x, z)
    return !R.pods.some((pod) => angleWithin(angle, pod.from, pod.to))
  }
  const inBlock = (x: number, z: number): boolean =>
    R.blocks.some((block) => {
      const c = roundAt(block.angle, block.radius)
      if (block.shape === 'round') return Math.hypot(x - c.x, z - c.z) < block.size
      const out = { x: Math.cos(rad(block.angle)), z: Math.sin(rad(block.angle)) }
      const dr = (x - c.x) * out.x + (z - c.z) * out.z
      const da = -(x - c.x) * out.z + (z - c.z) * out.x
      return Math.abs(dr) < block.halfRadial && Math.abs(da) < block.halfAlong
    })

  // Spawn by the airlock (2.5 m from it), facing south; the capsules between it and the hull, 5.4 m away, the side
  // ones 2.8 m from the lobby's walls and the middle one 0.3 m from the hull (checked by script on 23 Nov).
  const spawn = { x: 32, z: 8.5 }
  const consoles: ConsoleSpot[] = [
    { name: 'West', place: 'Engine pod', angle: 200 },
    { name: 'North', place: 'Bridge', angle: 90 },
    { name: 'East', place: 'Cargo pod', angle: 345 }
  ].map((c) => {
    const p = roundAt(c.angle, R.consoleRadius)
    const zone = roundAt(c.angle, R.consoleZoneRadius)
    return { name: c.name, place: c.place, x: p.x, z: p.z, rotationY: Math.round(deg(Math.atan2(zone.x - p.x, zone.z - p.z))), zone }
  })

  const graph = (): Graph => {
    // Waypoints. The ring: every 15 degrees on its centre line, plus one at each door. The reactor: its centre and eight
    // points 12.5 m out, clear of the pillars. Each pod (the north lane's three rooms as one): a few named points (inside
    // its door, by its console, at its ends) and eight points around each block, kept where the mimic's body fits
    // (MIMIC_ROOM); within a pod, every two points that the mimic's body can walk between in a straight line are linked.
    // Checked by tools/ship/check-plan.ts.
    const MIMIC_ROOM = 1.25
    const LINK_MAX = 16
    const obstacles = [...walls.map((w) => capsule(w.x1, w.z1, w.x2, w.z2, HALF_WALL)), ...circles.map((c) => capsule(c.x, c.z, c.x, c.z, c.r))]
    const roomAt = (p: Point): number =>
      Math.min(R.hullR - HALF_WALL - radiusOf(p.x, p.z), ...obstacles.map((c) => pointSegmentDistance(p.x, p.z, c.x1, c.z1, c.x2, c.z2) - c.r))
    const ringAngles = Array.from(new Set([...Array.from({ length: 24 }, (_, k) => k * 15), ...R.ringDoors.map((d) => d.angle)])).sort((a, b) => a - b)
    const points: Point[] = []
    const id = new Map<string, number>()
    const add = (name: string, p: Point): number => {
      id.set(name, points.length)
      points.push(p)
      return points.length - 1
    }
    for (const angle of ringAngles) add(`ring ${angle}`, roundAt(angle, R.ringMid))
    add('reactor', R.centre)
    for (let k = 0; k < 8; k++) add(`reactor ${k * 45}`, roundAt(k * 45, 12.5))
    const links: [number, number][] = []
    const link = (a: string, b: string): void => {
      const ia = id.get(a)
      const ib = id.get(b)
      if (ia === undefined || ib === undefined) throw new Error(`round plan: no waypoint ${ia === undefined ? a : b}`)
      links.push([ia, ib])
    }
    ringAngles.forEach((angle, k) => link(`ring ${angle}`, `ring ${ringAngles[(k + 1) % ringAngles.length]}`))
    for (let k = 0; k < 8; k++) link(`reactor ${k * 45}`, `reactor ${((k + 1) % 8) * 45}`)
    for (const angle of [0, 90, 180, 270]) link('reactor', `reactor ${angle}`)
    link('reactor 90', 'ring 90')
    link('reactor 270', 'ring 270')

    const pods: { rooms: string[]; named: [string, number, number][]; blocks: string[]; doors: [string, string][] }[] = [
      {
        rooms: ['Engine pod'],
        named: [['engine door', 205, 23.2], ['engine console', 200, 26.2], ['engine east', 168, 26.2], ['engine west', 236, 26.2]],
        blocks: ['Turbine', 'Pumps'],
        doors: [['ring 205', 'engine door']]
      },
      {
        rooms: ['Cargo pod'],
        named: [['cargo door', 335, 23.2], ['cargo console', 345, 26.2], ['cargo west', 303, 26], ['cargo east', 13, 26]],
        blocks: ['Crates', 'Containers'],
        doors: [['ring 335', 'cargo door']]
      },
      {
        rooms: ['Crew quarters', 'Bridge', 'Observation deck'],
        named: [
          ['crew door', 140, 23.2], ['crew middle', 135, 26.5], ['crew far', 150, 26], ['crew lane', 119.5, 26],
          ['bridge west', 110.5, 26], ['bridge console', 90, 26.6], ['bridge east', 69.5, 26],
          ['observation lane', 60.5, 26], ['observation middle', 54, 26.5], ['observation door', 40, 23.2], ['observation far', 30, 26]
        ],
        blocks: ['Command table', 'Telescope'],
        doors: [['ring 140', 'crew door'], ['ring 40', 'observation door']]
      }
    ]
    for (const pod of pods) {
      const ids: number[] = []
      for (const [name, angle, radius] of pod.named) ids.push(add(name, roundAt(angle, radius)))
      for (const name of pod.blocks) {
        const block = R.blocks.find((b) => b.name === name)!
        const c = roundAt(block.angle, block.radius)
        const out = { x: Math.cos(rad(block.angle)), z: Math.sin(rad(block.angle)) }
        const along = { x: -out.z, z: out.x }
        // Round blocks: eight points 1.5 m beyond the rim, so the chord between two neighbours keeps 1.2 m from it.
        // Boxes: the four sides' middles 1.4 m out, the four corners 1.25 m out on both axes.
        const halfR = block.shape === 'round' ? block.size : block.halfRadial
        const halfA = block.shape === 'round' ? block.size : block.halfAlong
        const around: [number, number][] =
          block.shape === 'round'
            ? Array.from({ length: 8 }, (_, k) => [(halfR + 1.5) * Math.cos((k * Math.PI) / 4), (halfR + 1.5) * Math.sin((k * Math.PI) / 4)])
            : [[halfR + 1.4, 0], [-halfR - 1.4, 0], [0, halfA + 1.4], [0, -halfA - 1.4], [halfR + 1.25, halfA + 1.25], [halfR + 1.25, -halfA - 1.25], [-halfR - 1.25, halfA + 1.25], [-halfR - 1.25, -halfA - 1.25]]
        around.forEach(([dr, da], k) => {
          const p = { x: c.x + out.x * dr + along.x * da, z: c.z + out.z * dr + along.z * da }
          const inside = pod.rooms.some((room) => inPod(p.x, p.z, room))
          if (inside && roomAt(p) >= MIMIC_ROOM) ids.push(add(`${name} ${k}`, p))
        })
      }
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = points[ids[i]]
          const b = points[ids[j]]
          if (Math.hypot(a.x - b.x, a.z - b.z) <= LINK_MAX && pathClearAmong(obstacles, a.x, a.z, b.x, b.z, MIMIC_ROOM - 0.05)) links.push([ids[i], ids[j]])
        }
      }
      for (const [a, b] of pod.doors) link(a, b)
    }
    return { points, links, patrol: ringAngles.map((angle) => id.get(`ring ${angle}`)!) }
  }

  return {
    walls,
    circles,
    sightOnly: [
      {
        x1: airlock.x - (airlock.width / 2) * Math.cos(rad(airlock.rotationY)),
        z1: airlock.z + (airlock.width / 2) * Math.sin(rad(airlock.rotationY)),
        x2: airlock.x + (airlock.width / 2) * Math.cos(rad(airlock.rotationY)),
        z2: airlock.z - (airlock.width / 2) * Math.sin(rad(airlock.rotationY))
      }
    ],
    doors,
    doorHeight: R.doorHeight,
    reactor: R.centre,
    pillars: Array.from({ length: 4 }, (_, k) => roundAt(45 + 90 * k, R.pillarRadius)),
    // Eight point lights, the mobile app's soft limit (lighting-environment skill, "Mobile light budget"): the ring is
    // lit by the shell's glowing bands.
    lights: [
      { name: 'Reactor', ...R.centre },
      { name: 'Lobby', ...roundAt(270, 26.5) },
      { name: 'Ring south', ...roundAt(270, R.ringMid) },
      { name: 'Engine pod', ...roundAt(205, 26) },
      { name: 'Cargo pod', ...roundAt(335, 26) },
      { name: 'Crew quarters', ...roundAt(135, 26) },
      { name: 'Bridge', ...roundAt(90, 27) },
      { name: 'Observation deck', ...roundAt(45, 26) }
    ],
    consoles,
    turrets: { west: roundAt(180, R.ringMid), east: roundAt(0, R.ringMid) },
    reactorTurrets: [roundAt(180, R.reactorR - 2.4), roundAt(0, R.reactorR - 2.4)],
    spawn,
    capsules: capsulesSouthOf(spawn, 5.4),
    shipEntry: roundAt(270, R.ringMid),
    graph,
    isInLobby: (x, z) => inPod(x, z, 'Lobby'),
    isClosed: (x, z) => radiusOf(x, z) > R.hullR - HALF_WALL || inMachinery(x, z) || inBlock(x, z),
    inReactorHall: (x, z) => radiusOf(x, z) < R.reactorR - HALF_WALL - 0.3,
    insideHull: (x, z) => R.hullR - HALF_WALL - radiusOf(x, z),
    clamp: (x, z, margin) => {
      const r = radiusOf(x, z)
      const max = R.hullR - HALF_WALL - margin
      if (r <= max) return { x, z }
      return { x: R.centre.x + ((x - R.centre.x) / r) * max, z: R.centre.z + ((z - R.centre.z) / r) * max }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Polar plans: a ship described as rings of spaces around its centre (the round ship v2). Each layer runs from one
// radius to the next and is cut into named spaces by angle (degrees counter-clockwise from east; north is 90); what no
// space covers is closed machinery. Walls stand wherever two different spaces meet (or a space meets machinery),
// except between the pairs listed `open` and where a door is cut; the hull closes the outermost radius. The waypoints
// are sampled inside each space and linked wherever the mimic's body walks straight (checked by
// tools/ship/check-plan.ts).
// ---------------------------------------------------------------------------------------------------------------------
type PolarSpace = { name: string; from: number; to: number }
type PolarLayer = { r0: number; r1: number; spaces: PolarSpace[] }
// `height` when the door is lower than the plan's doorHeight (the airlock, which only the players cross).
type PolarDoor = { name: string; width: number; airlock?: boolean; height?: number; kind: 'arc' | 'radial'; angle: number; radius: number }
type PolarBlock =
  | { name: string; angle: number; radius: number; shape: 'round'; size: number }
  | { name: string; angle: number; radius: number; shape: 'box'; halfRadial: number; halfAlong: number }
type PolarAt = { angle: number; radius: number }
type Facing = 'centre' | 'out' | 'ccw' | 'cw'
// How the Blender shell roofs each space (tools/ship/round/build-polar-shell.py): a vault along the ring (springing at
// `spring` m), a tube along the radius, a dome, a glass roof on beams, or a flat ceiling.
type Roof =
  | { kind: 'flat' }
  | { kind: 'glass' }
  | { kind: 'glassVault'; spring: number }
  | { kind: 'dome'; top: number }
  | { kind: 'vault'; spring: number; skylights: number }
  | { kind: 'tube'; spring: number }
export type PolarSpec = {
  centre: Point
  size: number
  hullR: number
  layers: PolarLayer[]
  open: [string, string][]
  doors: PolarDoor[]
  doorHeight: number
  blocks: PolarBlock[]
  pillars: { radius: number; size: number; angles: number[] }
  consoles: { name: string; place: string; angle: number; radius: number; facing: Facing }[]
  turrets: { west: PolarAt; east: PolarAt }
  lights: { name: string; angle: number; radius: number }[]
  spawn: PolarAt
  capsuleDistance: number
  shipEntry: PolarAt
  lobby: string
  ring: string
  noWaypoints: string[]
  roofs: Record<string, Roof>
  portholes: { diameter: number; every: number; height: number }
  // The lobby as an oval outside the polar layers (founder, 24 Nov: "plus rond, ovale"), centred at (x, z) in scene
  // metres, `a` across x and `b` along z (half-axes), cut by the circle of radius `cut` round the centre (the
  // airlock's wall), under a glass dome rising to `dome` metres. It leaves the hull into the parcels in `parcels`.
  oval?: { x: number; z: number; a: number; b: number; cut: number; dome: number; parcels: string[] }
  // The class capsules where they stand, when not on the default arc south of the spawn.
  capsules?: Point[]
}
// A wall as the Blender shell builds it: an arc of a circle or a straight run along a radius, with the space on each
// side (null: machinery), so only faces that someone can see are modelled.
export type WallPiece =
  | { kind: 'arc'; radius: number; from: number; to: number; inside: string | null; outside: string | null }
  | { kind: 'radial'; angle: number; from: number; to: number; ccw: string | null; cw: string | null }
  // A straight run of the oval lobby's wall, `inside` the space toward the oval's centre.
  | { kind: 'segment'; x1: number; z1: number; x2: number; z2: number; inside: string }

export const ROUND2: PolarSpec = {
  centre: { x: 40, z: 40 },
  size: 80,
  hullR: 39.5,
  layers: [
    { r0: 0, r1: 16, spaces: [{ name: 'Reactor', from: 0, to: 360 }] },
    { r0: 16, r1: 22, spaces: [{ name: 'Ring', from: 0, to: 360 }] },
    {
      r0: 22,
      r1: 29.5,
      spaces: [
        { name: 'Observation deck', from: 15, to: 55 },
        { name: 'Crew quarters', from: 125, to: 165 },
        { name: 'Engine room', from: 195, to: 240 },
        { name: 'Airlock tube', from: 264.5, to: 275.5 },
        { name: 'Cargo bay', from: 300, to: 345 }
      ]
    },
    {
      r0: 29.5,
      r1: 35,
      spaces: [
        { name: 'Observation passage', from: 18, to: 28 },
        { name: 'Bridge', from: 65, to: 115 },
        { name: 'Crew passage', from: 128, to: 138 },
        { name: 'Generator hall', from: 180, to: 215 },
        { name: 'Engine passage', from: 227, to: 237 },
        // The lobby was here, 244 to 296 degrees, through layer 4 (23 Nov); since 24 Nov it is the oval (`oval`).
        { name: 'Cargo passage', from: 303, to: 313 },
        { name: 'Cargo hold', from: 325, to: 360 }
      ]
    },
    {
      r0: 35,
      r1: 39.5,
      spaces: [
        { name: 'Bridge', from: 65, to: 115 },
        { name: 'West gallery', from: 115, to: 240 },
        { name: 'East gallery', from: 300, to: 425 }
      ]
    }
  ],
  // The galleries run through the bridge.
  open: [
    ['Bridge', 'West gallery'],
    ['Bridge', 'East gallery']
  ],
  doors: [
    { name: 'Reactor north door', kind: 'arc', radius: 16, angle: 90, width: 6.4 },
    { name: 'Reactor south door', kind: 'arc', radius: 16, angle: 270, width: 6.4 },
    { name: 'Observation deck door', kind: 'arc', radius: 22, angle: 35, width: 4.4 },
    { name: 'Crew quarters door', kind: 'arc', radius: 22, angle: 145, width: 4.4 },
    { name: 'Engine room door', kind: 'arc', radius: 22, angle: 215, width: 4.4 },
    { name: 'Airlock tube door', kind: 'arc', radius: 22, angle: 270, width: 4.4 },
    { name: 'Cargo bay door', kind: 'arc', radius: 22, angle: 325, width: 4.4 },
    { name: 'Observation passage in', kind: 'arc', radius: 29.5, angle: 23, width: 4.4 },
    { name: 'Crew passage in', kind: 'arc', radius: 29.5, angle: 133, width: 4.4 },
    { name: 'Engine passage in', kind: 'arc', radius: 29.5, angle: 232, width: 4.4 },
    // 3 m high: only the players cross it, before the match, and its door slides up into the 3 m of wall above it
    // (founder, 23 Nov: "une petite animation pour la porte du sas... coulisser vers le haut").
    { name: 'Airlock', kind: 'arc', radius: 29.5, angle: 270, width: 4.4, airlock: true, height: 3 },
    { name: 'Cargo passage in', kind: 'arc', radius: 29.5, angle: 308, width: 4.4 },
    { name: 'Observation passage out', kind: 'arc', radius: 35, angle: 23, width: 4.4 },
    { name: 'Crew passage out', kind: 'arc', radius: 35, angle: 133, width: 4.4 },
    { name: 'Generator hall door', kind: 'arc', radius: 35, angle: 209, width: 4.4 },
    { name: 'Engine passage out', kind: 'arc', radius: 35, angle: 232, width: 4.4 },
    { name: 'Cargo passage out', kind: 'arc', radius: 35, angle: 308, width: 4.4 },
    { name: 'Cargo hold door', kind: 'arc', radius: 35, angle: 331, width: 4.4 }
  ],
  // 4 m high: the final's computer boss is twice the mimic's size (COMPUTER_BOSS.scale in config.ts).
  doorHeight: 4,
  // Each block touches a wall or leaves at least 2.6 m around it: no gap a hero can loop through that the mimic
  // (2.4 m across) cannot.
  blocks: [
    { name: 'Turbine', angle: 205, radius: 27.1, shape: 'round', size: 2.1 },
    { name: 'Bunks', angle: 160.5, radius: 27.6, shape: 'box', halfRadial: 1.6, halfAlong: 2.2 },
    { name: 'Crates', angle: 340.5, radius: 27.6, shape: 'box', halfRadial: 1.6, halfAlong: 2.2 },
    { name: 'Telescope', angle: 51.2, radius: 27.3, shape: 'round', size: 1.8 },
    { name: 'Chart table west', angle: 77, radius: 34.5, shape: 'box', halfRadial: 1.3, halfAlong: 1.3 },
    { name: 'Chart table east', angle: 103, radius: 34.5, shape: 'box', halfRadial: 1.3, halfAlong: 1.3 },
    { name: 'Pumps', angle: 198, radius: 30.9, shape: 'box', halfRadial: 1.2, halfAlong: 1.4 },
    { name: 'Containers', angle: 343, radius: 30.9, shape: 'box', halfRadial: 1.2, halfAlong: 1.8 }
  ],
  pillars: { radius: 10, size: 0.6, angles: [45, 135, 225, 315] },
  consoles: [
    { name: 'West', place: 'Generator hall', angle: 183, radius: 32.25, facing: 'ccw' },
    { name: 'North', place: 'Bridge', angle: 90, radius: 30.7, facing: 'out' },
    { name: 'East', place: 'Cargo hold', angle: 357, radius: 32.25, facing: 'cw' }
  ],
  // Against the ring's outer wall since 23 Nov (were in its middle, on the walking line): the mimic and the allies pass
  // beside the turret's base, and the turret sees further along the curve (40 degrees each way instead of 33).
  turrets: { west: { angle: 180, radius: 21 }, east: { angle: 0, radius: 21 } },
  // Eight point lights, the mobile app's soft limit (lighting-environment skill, "Mobile light budget"): the consoles'
  // rooms, the rooms on the way, the lobby and the reactor; the ring and the galleries are lit by the shell's bands.
  lights: [
    { name: 'Reactor', angle: 0, radius: 0 },
    { name: 'Lobby', angle: 270, radius: 41 },
    { name: 'Generator hall', angle: 197, radius: 32.25 },
    { name: 'Cargo hold', angle: 343, radius: 32.25 },
    { name: 'Bridge', angle: 90, radius: 34.5 },
    { name: 'Engine room', angle: 220, radius: 25.5 },
    { name: 'Crew quarters', angle: 140, radius: 25.5 },
    { name: 'Cargo bay', angle: 320, radius: 25.5 }
  ],
  // 2 m inside the airlock, facing south toward the capsules, on an arc 12.5 m away (founder, 24 Nov: "les capsules
  // sont trop proches du spawn", 5 m before).
  spawn: { angle: 270, radius: 31.5 },
  capsuleDistance: 12.5,
  capsules: [
    { x: 31.5, z: -1 },
    { x: 40, z: -4 },
    { x: 48.5, z: -1 }
  ],
  shipEntry: { angle: 270, radius: 19 },
  lobby: 'Lobby',
  ring: 'Ring',
  noWaypoints: ['Lobby'],
  roofs: {
    Reactor: { kind: 'dome', top: 11 },
    // Sixteen skylights, one between two spokes of the frame (tools/ship/round/build-polar-shell.py, SPOKE; fifteen
    // until 27 Nov: a heavy rib would have crossed four of them).
    Ring: { kind: 'vault', spring: 3.2, skylights: 16 },
    'West gallery': { kind: 'vault', spring: 3.8, skylights: 9 },
    'East gallery': { kind: 'vault', spring: 3.8, skylights: 9 },
    'Airlock tube': { kind: 'tube', spring: 3.2 },
    'Observation passage': { kind: 'tube', spring: 3.2 },
    'Crew passage': { kind: 'tube', spring: 3.2 },
    'Engine passage': { kind: 'tube', spring: 3.2 },
    'Cargo passage': { kind: 'tube', spring: 3.2 }
  },
  portholes: { diameter: 1.9, every: 7, height: 2.4 },
  // Founder, 24 Nov: "plus large" (the lobby was 10 m deep), outward into three more parcels, "plus rond, ovale"
  // (docs/concept/oval-lobby/plan.png): 32 m across, 25.5 m from the airlock to the far wall, under a glass dome.
  oval: { x: 40, z: -2, a: 16, b: 13, cut: 29.5, dome: 13, parcels: ['1,-1', '2,-1', '3,-1'] }
}

function angleIn(angle: number, from: number, to: number): boolean {
  if (to - from >= 360) return true
  return angleWithin(angle, from, to)
}

function buildPolar(spec: PolarSpec): ShipData & { pieces: WallPiece[] } {
  const C = spec.centre
  const at = (angle: number, radius: number): Point => ({ x: C.x + radius * Math.cos(rad(angle)), z: C.z + radius * Math.sin(rad(angle)) })
  const angleOf = (x: number, z: number): number => {
    const a = deg(Math.atan2(z - C.z, x - C.x))
    return a < 0 ? a + 360 : a
  }
  const radiusOf = (x: number, z: number): number => Math.hypot(x - C.x, z - C.z)
  const spaceIn = (k: number, angle: number): string | null => spec.layers[k]?.spaces.find((s) => angleIn(angle, s.from, s.to))?.name ?? null
  const layerOf = (r: number): number => spec.layers.findIndex((l) => r >= l.r0 && r < l.r1)
  const oval = spec.oval
  // Inside the oval lobby's wall centre line (margin > 0: that far inside it).
  const inOval = (x: number, z: number, margin = 0): boolean =>
    oval !== undefined && ((x - oval.x) / (oval.a - margin)) ** 2 + ((z - oval.z) / (oval.b - margin)) ** 2 < 1 && radiusOf(x, z) >= oval.cut + margin
  const ovalAt = (t: number): Point => ({ x: oval!.x + oval!.a * Math.cos(t), z: oval!.z + oval!.b * Math.sin(t) })
  // The angles (round the centre) where the oval's outline crosses the circle of radius r.
  const ovalCrossings = (r: number): number[] => {
    if (!oval) return []
    const f = (angle: number): number => {
      const p = at(angle, r)
      return ((p.x - oval.x) / oval.a) ** 2 + ((p.z - oval.z) / oval.b) ** 2 - 1
    }
    const out: number[] = []
    for (let i = 0; i < 3600; i++) {
      let lo = i / 10
      let hi = (i + 1) / 10
      if (f(lo) * f(hi) > 0) continue
      for (let n = 0; n < 40; n++) {
        const mid = (lo + hi) / 2
        if (f(lo) * f(mid) <= 0) hi = mid
        else lo = mid
      }
      out.push((lo + hi) / 2)
    }
    return out
  }
  const spaceAt = (x: number, z: number): string | null => {
    if (inOval(x, z)) return spec.lobby
    const r = radiusOf(x, z)
    const k = layerOf(r)
    return k < 0 ? null : spaceIn(k, angleOf(x, z))
  }
  const isOpenPair = (a: string | null, b: string | null): boolean =>
    a !== null && b !== null && spec.open.some(([p, q]) => (p === a && q === b) || (p === b && q === a))
  const needsWall = (a: string | null, b: string | null): boolean => a !== b && !(a === null && b === null) && !isOpenPair(a, b)
  const norm = (a: number): number => ((a % 360) + 360) % 360

  const pieces: WallPiece[] = []
  const doors: Door[] = []
  const doorGap = (d: PolarDoor): number => deg(d.width / 2 / d.radius)
  // Circular walls between layers, and the hull.
  for (let k = 0; k < spec.layers.length; k++) {
    const radius = spec.layers[k].r1
    const hull = k === spec.layers.length - 1
    const arcDoors = spec.doors.filter((d) => d.kind === 'arc' && Math.abs(d.radius - radius) < 0.01)
    const cuts = new Set<number>([0, 360])
    for (const layer of [spec.layers[k], spec.layers[k + 1]]) {
      for (const s of layer?.spaces ?? []) {
        cuts.add(norm(s.from))
        cuts.add(norm(s.to) === 0 && s.to !== 0 ? 360 : norm(s.to))
      }
    }
    for (const d of arcDoors) {
      cuts.add(norm(d.angle - doorGap(d)))
      cuts.add(norm(d.angle + doorGap(d)))
    }
    for (const angle of ovalCrossings(radius)) cuts.add(angle)
    // Each side of the circle, the oval lobby where it covers it.
    const cell = (layer: number, angle: number, r: number): string | null => {
      const p = at(angle, r)
      return inOval(p.x, p.z) ? spec.lobby : spaceIn(layer, angle)
    }
    const marks = Array.from(cuts).sort((a, b) => a - b)
    let run: { from: number; to: number; inside: string | null; outside: string | null } | null = null
    const flush = (): void => {
      if (run) pieces.push({ kind: 'arc', radius, ...run })
      run = null
    }
    for (let i = 0; i + 1 < marks.length; i++) {
      const a0 = marks[i]
      const a1 = marks[i + 1]
      if (a1 - a0 < 1e-6) continue
      const mid = (a0 + a1) / 2
      const inside = cell(k, mid, radius - 0.05)
      const outside = cell(k + 1, mid, radius + 0.05)
      const gap = arcDoors.some((d) => angleIn(mid, d.angle - doorGap(d), d.angle + doorGap(d)))
      // The hull runs all round, but where the oval lobby passes through it.
      const wall = !gap && (hull ? !(inside === spec.lobby && outside === spec.lobby) : needsWall(inside, outside))
      if (!wall) {
        flush()
        continue
      }
      if (run && Math.abs(run.to - a0) < 1e-6 && run.inside === inside && run.outside === outside) run.to = a1
      else {
        flush()
        run = { from: a0, to: a1, inside, outside }
      }
    }
    flush()
    for (const d of arcDoors) {
      const p = at(d.angle, d.radius)
      doors.push({ x: p.x, z: p.z, width: d.width, name: d.name, rotationY: 90 - d.angle, airlock: d.airlock, height: d.height })
    }
  }
  // Radial walls inside each layer, where the space changes.
  for (let k = 0; k < spec.layers.length; k++) {
    const layer = spec.layers[k]
    const angles = new Set<number>()
    for (const s of layer.spaces) {
      if (s.to - s.from >= 360) continue
      angles.add(norm(s.from))
      angles.add(norm(s.to))
    }
    for (const angle of angles) {
      const ccw = spaceIn(k, angle + 0.01)
      const cw = spaceIn(k, angle - 0.01)
      if (!needsWall(ccw, cw)) continue
      const door = spec.doors.find((d) => d.kind === 'radial' && Math.abs(norm(d.angle) - angle) < 0.01 && d.radius > layer.r0 && d.radius < layer.r1)
      const spans = door
        ? [
            [layer.r0, door.radius - door.width / 2],
            [door.radius + door.width / 2, layer.r1]
          ]
        : [[layer.r0, layer.r1]]
      for (const [from, to] of spans) pieces.push({ kind: 'radial', angle, from, to, ccw, cw })
      if (door) {
        const p = at(angle, door.radius)
        doors.push({ x: p.x, z: p.z, width: door.width, name: door.name, rotationY: -angle, airlock: door.airlock })
      }
    }
  }

  // The oval lobby's wall, round the south from where it meets the airlock's wall on one side to the other.
  if (oval) {
    const crossing = (side: number): number => {
      let lo = 0
      let hi = Math.PI / 2
      for (let n = 0; n < 50; n++) {
        const mid = (lo + hi) / 2
        const p = ovalAt(Math.PI / 2 + side * mid)
        if (radiusOf(p.x, p.z) < oval.cut) lo = mid
        else hi = mid
      }
      return (lo + hi) / 2
    }
    const t0 = Math.PI / 2 + crossing(1)
    const t1 = Math.PI / 2 - crossing(-1) + 2 * Math.PI
    const count = 64
    for (let i = 0; i < count; i++) {
      const a = ovalAt(t0 + ((t1 - t0) * i) / count)
      const b = ovalAt(t0 + ((t1 - t0) * (i + 1)) / count)
      pieces.push({ kind: 'segment', x1: a.x, z1: a.z, x2: b.x, z2: b.z, inside: spec.lobby })
    }
  }

  // Wall centre lines for sight and collisions: arcs in steps of at most ARC_STEP degrees.
  const walls: Segment[] = []
  for (const piece of pieces) {
    if (piece.kind === 'segment') {
      walls.push({ x1: piece.x1, z1: piece.z1, x2: piece.x2, z2: piece.z2 })
    } else if (piece.kind === 'arc') {
      const count = Math.max(1, Math.ceil((piece.to - piece.from) / ARC_STEP))
      for (let i = 0; i < count; i++) {
        const a = at(piece.from + ((piece.to - piece.from) * i) / count, piece.radius)
        const b = at(piece.from + ((piece.to - piece.from) * (i + 1)) / count, piece.radius)
        walls.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z })
      }
    } else {
      const a = at(piece.angle, piece.from)
      const b = at(piece.angle, piece.to)
      walls.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z })
    }
  }
  const circles: Circle[] = []
  for (const block of spec.blocks) {
    const c = at(block.angle, block.radius)
    if (block.shape === 'round') {
      circles.push({ x: c.x, z: c.z, r: block.size })
      continue
    }
    const out = { x: Math.cos(rad(block.angle)), z: Math.sin(rad(block.angle)) }
    const along = { x: -out.z, z: out.x }
    const hr = block.halfRadial - HALF_WALL
    const ha = block.halfAlong - HALF_WALL
    const corner = (sr: number, sa: number): Point => ({ x: c.x + out.x * hr * sr + along.x * ha * sa, z: c.z + out.z * hr * sr + along.z * ha * sa })
    const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]
    for (let i = 0; i < 4; i++) walls.push({ x1: corners[i].x, z1: corners[i].z, x2: corners[(i + 1) % 4].x, z2: corners[(i + 1) % 4].z })
  }
  for (const angle of spec.pillars.angles) {
    const p = at(angle, spec.pillars.radius)
    circles.push({ x: p.x, z: p.z, r: spec.pillars.size })
  }
  const inBlock = (x: number, z: number): boolean =>
    spec.blocks.some((block) => {
      const c = at(block.angle, block.radius)
      if (block.shape === 'round') return Math.hypot(x - c.x, z - c.z) < block.size
      const out = { x: Math.cos(rad(block.angle)), z: Math.sin(rad(block.angle)) }
      const dr = (x - c.x) * out.x + (z - c.z) * out.z
      const da = -(x - c.x) * out.z + (z - c.z) * out.x
      return Math.abs(dr) < block.halfRadial && Math.abs(da) < block.halfAlong
    })

  const airlock = doors.find((door) => door.airlock)!
  const hullInner = spec.hullR - HALF_WALL
  const spawn = at(spec.spawn.angle, spec.spawn.radius)
  const roundedSpawn = { x: round2(spawn.x), z: round2(spawn.z) }
  const consoles: ConsoleSpot[] = spec.consoles.map((c) => {
    const p = at(c.angle, c.radius)
    const radial = { x: Math.cos(rad(c.angle)), z: Math.sin(rad(c.angle)) }
    const face =
      c.facing === 'centre' ? { x: -radial.x, z: -radial.z } : c.facing === 'out' ? radial : c.facing === 'ccw' ? { x: -radial.z, z: radial.x } : { x: radial.z, z: -radial.x }
    const zone = { x: p.x + face.x * 2.3, z: p.z + face.z * 2.3 }
    return { name: c.name, place: c.place, x: p.x, z: p.z, rotationY: Math.round(deg(Math.atan2(face.x, face.z))), zone }
  })

  // The waypoint network, built on first use.
  const graph = (): Graph => {
    const MIMIC_ROOM = 1.25
    const LINK_MAX = 12
    const obstacles = [...walls.map((w) => capsule(w.x1, w.z1, w.x2, w.z2, HALF_WALL)), ...circles.map((c) => capsule(c.x, c.z, c.x, c.z, c.r))]
    const roomAt = (p: Point): number => {
      let least = hullInner - radiusOf(p.x, p.z)
      for (const c of obstacles) least = Math.min(least, pointSegmentDistance(p.x, p.z, c.x1, c.z1, c.x2, c.z2) - c.r)
      return least
    }
    // Spaces joined by an open boundary walk as one.
    const groupOf = (name: string): string => {
      for (const [a, b] of spec.open) if (a === name || b === name) return [a, b].sort().join('+')
      return name
    }
    const points: Point[] = []
    const members = new Map<string, number[]>()
    const join = (group: string, id: number): void => {
      if (!members.has(group)) members.set(group, [])
      members.get(group)!.push(id)
    }
    const ringIds: { id: number; angle: number }[] = []
    const ringMid = (() => {
      const k = spec.layers.findIndex((l) => l.spaces.some((s) => s.name === spec.ring))
      return (spec.layers[k].r0 + spec.layers[k].r1) / 2
    })()
    const keep = (p: Point, space: string): boolean => !spec.noWaypoints.includes(space) && spaceAt(p.x, p.z) === space && !inBlock(p.x, p.z) && roomAt(p) >= MIMIC_ROOM
    spec.layers.forEach((layer) => {
      for (const s of layer.spaces) {
        if (spec.noWaypoints.includes(s.name)) continue
        const depth = layer.r1 - layer.r0 - WALL_THICKNESS
        const radii = layer.r0 === 0 ? [0, layer.r1 * 0.45, layer.r1 - HALF_WALL - 2.6] : depth < 7 ? [(layer.r0 + layer.r1) / 2] : [layer.r0 + HALF_WALL + 1.6, layer.r1 - HALF_WALL - 1.6]
        const span = s.to - s.from
        for (const r of radii) {
          const count = r === 0 ? 1 : Math.max(1, Math.ceil((rad(span) * r) / 4.5))
          for (let i = 0; i < count; i++) {
            const angle = s.from + (span * (i + 0.5)) / count
            const p = r === 0 ? { ...C } : at(angle, r)
            if (!keep(p, s.name)) continue
            const id = points.length
            points.push(p)
            join(groupOf(s.name), id)
            if (s.name === spec.ring && Math.abs(r - ringMid) < 0.01) ringIds.push({ id, angle: norm(angle) })
          }
        }
      }
    })
    // Eight points around each block (round: 1.5 m beyond the rim; boxes: the sides' middles 1.4 m out, the corners
    // 1.25 m out on both axes), so the way round it is walked.
    for (const block of spec.blocks) {
      const c = at(block.angle, block.radius)
      const out = { x: Math.cos(rad(block.angle)), z: Math.sin(rad(block.angle)) }
      const along = { x: -out.z, z: out.x }
      const halfR = block.shape === 'round' ? block.size : block.halfRadial
      const halfA = block.shape === 'round' ? block.size : block.halfAlong
      const around: [number, number][] =
        block.shape === 'round'
          ? Array.from({ length: 8 }, (_, k) => [(halfR + 1.5) * Math.cos((k * Math.PI) / 4), (halfR + 1.5) * Math.sin((k * Math.PI) / 4)] as [number, number])
          : [[halfR + 1.4, 0], [-halfR - 1.4, 0], [0, halfA + 1.4], [0, -halfA - 1.4], [halfR + 1.25, halfA + 1.25], [halfR + 1.25, -halfA - 1.25], [-halfR - 1.25, halfA + 1.25], [-halfR - 1.25, -halfA - 1.25]]
      for (const [dr, da] of around) {
        const p = { x: c.x + out.x * dr + along.x * da, z: c.z + out.z * dr + along.z * da }
        const space = spaceAt(p.x, p.z)
        if (space === null || !keep(p, space)) continue
        points.push(p)
        join(groupOf(space), points.length - 1)
      }
    }
    // Every door: a point in its opening, joined to both sides, and one 1.8 m out on each side.
    for (const d of spec.doors) {
      const c = at(d.angle, d.radius)
      const normal = d.kind === 'arc' ? { x: Math.cos(rad(d.angle)), z: Math.sin(rad(d.angle)) } : { x: -Math.sin(rad(d.angle)), z: Math.cos(rad(d.angle)) }
      const sides: [Point, string | null][] = [-1, 1].map((side) => {
        const p = { x: c.x + normal.x * 1.8 * side, z: c.z + normal.z * 1.8 * side }
        return [p, spaceAt(p.x, p.z)] as [Point, string | null]
      })
      if (sides.some(([, space]) => space === null || spec.noWaypoints.includes(space))) continue
      const id = points.length
      points.push(c)
      for (const [p, space] of sides) {
        join(groupOf(space!), id)
        if (!keep(p, space!)) continue
        points.push(p)
        join(groupOf(space!), points.length - 1)
      }
    }
    const links: [number, number][] = []
    for (const ids of members.values()) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = points[ids[i]]
          const b = points[ids[j]]
          if (Math.hypot(a.x - b.x, a.z - b.z) <= LINK_MAX && pathClearAmong(obstacles, a.x, a.z, b.x, b.z, MIMIC_ROOM - 0.05)) links.push([ids[i], ids[j]])
        }
      }
    }
    return { points, links, patrol: ringIds.sort((a, b) => a.angle - b.angle).map((r) => r.id) }
  }

  return {
    walls,
    circles,
    sightOnly: [
      {
        x1: airlock.x - (airlock.width / 2) * Math.cos(rad(airlock.rotationY)),
        z1: airlock.z + (airlock.width / 2) * Math.sin(rad(airlock.rotationY)),
        x2: airlock.x + (airlock.width / 2) * Math.cos(rad(airlock.rotationY)),
        z2: airlock.z - (airlock.width / 2) * Math.sin(rad(airlock.rotationY))
      }
    ],
    doors,
    doorHeight: spec.doorHeight,
    reactor: { ...C },
    pillars: spec.pillars.angles.map((angle) => at(angle, spec.pillars.radius)),
    lights: spec.lights.map((l) => ({ name: l.name, ...at(l.angle, l.radius) })),
    consoles,
    turrets: { west: at(spec.turrets.west.angle, spec.turrets.west.radius), east: at(spec.turrets.east.angle, spec.turrets.east.radius) },
    // Against the reactor's wall, where the movers' paths along it pass 1.9 m away (tools: a scan of the graph's links).
    reactorTurrets: [at(190, spec.layers[0].r1 - 1.1), at(0, spec.layers[0].r1 - 1.1)],
    spawn: roundedSpawn,
    capsules: spec.capsules
      ? spec.capsules.map((p, i) => ({ name: CAPSULE_NAMES[i], x: p.x, z: p.z, rotationY: Math.round(deg(Math.atan2(roundedSpawn.x - p.x, roundedSpawn.z - p.z))) }))
      : capsulesSouthOf(roundedSpawn, spec.capsuleDistance),
    shipEntry: at(spec.shipEntry.angle, spec.shipEntry.radius),
    graph,
    isInLobby: (x, z) => spaceAt(x, z) === spec.lobby,
    isClosed: (x, z) => !inOval(x, z, HALF_WALL) && (radiusOf(x, z) > hullInner || spaceAt(x, z) === null || inBlock(x, z)),
    inReactorHall: (x, z) => radiusOf(x, z) < spec.layers[0].r1 - HALF_WALL - 0.3,
    // In the oval lobby the hull is no limit: its own wall is among the obstacles.
    insideHull: (x, z) => (inOval(x, z) ? 99 : hullInner - radiusOf(x, z)),
    clamp: (x, z, margin) => {
      const r = radiusOf(x, z)
      const max = hullInner - margin
      const inHull = r <= max ? { x, z } : { x: C.x + ((x - C.x) / r) * max, z: C.z + ((z - C.z) / r) * max }
      if (!oval) return inHull
      // Or inside the oval lobby, its wall `margin` away: whichever is nearer.
      const a = oval.a - HALF_WALL - margin
      const b = oval.b - HALF_WALL - margin
      const v = Math.hypot((x - oval.x) / a, (z - oval.z) / b)
      const inLobby = v <= 1 && radiusOf(x, z) >= oval.cut ? { x, z } : { x: oval.x + (x - oval.x) / Math.max(v, 1), z: oval.z + (z - oval.z) / Math.max(v, 1) }
      return Math.hypot(inLobby.x - x, inLobby.z - z) < Math.hypot(inHull.x - x, inHull.z - z) ? inLobby : inHull
    },
    pieces
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The live plan.
// ---------------------------------------------------------------------------------------------------------------------
const SQUARE = buildSquare()
const LIVE = SHIP_PLAN as ShipPlan
const POLAR = LIVE === 'round2' ? buildPolar(ROUND2) : null
const SHIP: ShipData = POLAR ?? (LIVE === 'round' ? buildRound() : SQUARE)

// Parcels beyond the ship's square, for the oval lobby (scene.json, tools/ship/use-plan.mjs).
export const EXTRA_PARCELS: string[] = LIVE === 'round2' ? ROUND2.oval?.parcels ?? [] : []

// The sky box (founder, 24 Nov: the sky pixelated online, "le ciel est très pixélisé", yet the lunar horizon, the
// Earth and the comet are "un de nos éléments clés"). Online every scene image is cut to 1024 px (docs:
// scenes-sdk7/optimizing/scene-limitations), a single 360-degree Skybox image too; Decentraland's own sky example
// (decentraland-scenes/skybox-ai-sdk7) puts one image on each face of a big box inside a large World scene, a World's
// parcels being free (same docs page, up to 300 x 300). The box is centred on the station, `half` metres to each wall;
// a wall runs from the ground to `half` high and the ceiling closes it there; the images are rendered from `eye`
// metres above the ground at its centre (tools/sky/build-space-sky.py, SKY_BOX_DIR). Its parcels, with one parcel of
// margin, join the scene's (tools/ship/use-plan.mjs).
export const SKY_BOX = { x: 40, z: 32, half: 200, eye: 2 }
// Several ships in one scene (founder, 25 Nov: "ok pour plusieurs vaisseaux dans une seule scène, comme Dead Surge",
// dcl-regenesislabs/dead-surge: four arenas in one scene, one server): SHIP_COUNT copies of the station, each with
// its own match of MATCH_MAX_PLAYERS players at most (config.ts), its own lobby and its own sky box, SHIP_PITCH metres
// apart along x (28 parcels: a sky box and its margin, so the boxes never touch and each hides the others). Every
// position in the game's code is counted from its own ship's corner ("ship-local"); only what the engine reads or
// writes is in scene coordinates: the server adds a ship's origin to the Transforms it syncs (server/ships.ts), and
// each client shows one ship, its own, moved to that origin (client/ship-space.ts).
export const SHIP_COUNT = 4
export const SHIP_PITCH = 448
// The ship the first players are sent to, the others following in order (server/roster.ts). 0 in play; another one
// to test alone a ship that does not stand at the scene's origin.
export const FIRST_SHIP = 0
export function shipOrigin(ship: number): Point {
  return { x: ship * SHIP_PITCH, z: 0 }
}
export const SKY_BOX_PARCELS: string[] = (() => {
  const parcels: string[] = []
  const from = (v: number) => Math.floor((v - SKY_BOX.half) / 16) - 1
  const to = (v: number) => Math.floor((v + SKY_BOX.half) / 16) + 1
  for (let ship = 0; ship < SHIP_COUNT; ship++) {
    const origin = shipOrigin(ship)
    const shiftX = Math.round(origin.x / 16)
    const shiftY = Math.round(origin.z / 16)
    for (let x = from(SKY_BOX.x); x <= to(SKY_BOX.x); x++) for (let y = from(SKY_BOX.z); y <= to(SKY_BOX.z); y++) parcels.push(`${x + shiftX},${y + shiftY}`)
  }
  return parcels
})()
export const WALLS: Segment[] = SHIP.walls
export const CIRCLES: Circle[] = SHIP.circles
export const DOORS: Door[] = SHIP.doors
export const DOOR_HEIGHT = SHIP.doorHeight
// How high the airlock's opening is: its own height where the plan gives one, else the doors' (src/client/airlock.ts).
export const AIRLOCK_HEIGHT = SHIP.doors.find((door) => door.airlock)?.height ?? SHIP.doorHeight
// On a round ship the airlock's wall is a circle and its door a straight plate on its tangent, whose ends stand off the
// curve by sqrt(r^2 + (w/2)^2) - r: the door sits half that far inward, so a plate thinner than the wall stays inside it
// when raised (src/client/airlock.ts). 0 on the square ship.
const AIRLOCK_CENTRE = LIVE === 'round2' ? ROUND2.centre : LIVE === 'round' ? ROUND.centre : null
export const AIRLOCK_BOW = (() => {
  const door = SHIP.doors.find((d) => d.airlock)
  if (!door || !AIRLOCK_CENTRE) return 0
  const r = Math.hypot(door.x - AIRLOCK_CENTRE.x, door.z - AIRLOCK_CENTRE.z)
  return (Math.sqrt(r * r + (door.width / 2) ** 2) - r) / 2
})()
export const REACTOR: Point = SHIP.reactor
export const REACTOR_PLATFORM = { radius: 5.85, top: 0.39 }
export const PILLARS: Point[] = SHIP.pillars
export const LIGHTS = SHIP.lights
export const CONSOLE_SPOTS: ConsoleSpot[] = SHIP.consoles
export const TURRET_SPOTS = SHIP.turrets
export const REACTOR_TURRET_SPOTS: Point[] = SHIP.reactorTurrets
export const SPAWN: Point = SHIP.spawn
export const CLASS_CAPSULES = SHIP.capsules
export const SHIP_ENTRY: Point = SHIP.shipEntry
// The square plan's own shapes, for its tools (tools/ship/build-shell.py, the pack walls, its minimap).
export const SQUARE_SHAPES = { blocks: SQUARE.blocks, solids: SQUARE.solids, lobby: SQUARE.lobby }
// The polar plan's walls with the spaces on their sides, for its Blender shell (empty for the other plans).
export const WALL_PIECES: WallPiece[] = POLAR?.pieces ?? []

export function isInLobby(x: number, z: number): boolean {
  return SHIP.isInLobby(x, z)
}
// Inside machinery, a block or beyond the hull: nobody stands there.
export function isClosed(x: number, z: number): boolean {
  return SHIP.isClosed(x, z)
}
// The reactor's hall, where the slowing field holds the small mimics (minions.ts) and the mimic (mimic-ai.ts).
export function inReactorHall(x: number, z: number): boolean {
  return SHIP.inReactorHall(x, z)
}
// The reactor hall's floor, for the slowing field's glow (aids-view.ts): a disc in the round ship, a rectangle in the
// square one, half a metre inside the walls.
const ROUND_HALL = LIVE === 'round2' ? { centre: ROUND2.centre, r: ROUND2.layers[0].r1 } : { centre: ROUND.centre, r: ROUND.reactorR }
export const REACTOR_HALL =
  LIVE !== 'square'
    ? { round: true, x: ROUND_HALL.centre.x, z: ROUND_HALL.centre.z, sizeX: 2 * (ROUND_HALL.r - HALF_WALL - 0.3), sizeZ: 2 * (ROUND_HALL.r - HALF_WALL - 0.3) }
    : { round: false, x: 32 * S, z: 32 * S, sizeX: 32 * S - 1, sizeZ: 24 * S - 1 }
// Keeps a point inside the hull.
export function clampToShip(x: number, z: number, margin = 0.8): Point {
  return SHIP.clamp(x, z, margin)
}

let waypoints: Waypoint[] | null = null
let patrol: number[] = []
function buildGraph(): Waypoint[] {
  const graph = SHIP.graph()
  const list = graph.points.map((p, id) => ({ id, x: p.x, z: p.z, links: [] as number[] }))
  for (const [a, b] of graph.links) {
    if (!list[a].links.includes(b)) list[a].links.push(b)
    if (!list[b].links.includes(a)) list[b].links.push(a)
  }
  patrol = graph.patrol
  return list
}
// The waypoints, built on first use (server side: the movers, nav.ts).
export function getWaypoints(): Waypoint[] {
  if (waypoints === null) waypoints = buildGraph()
  return waypoints
}
// The mimic's patrol: waypoint ids around the ring, in order.
export function getPatrol(): number[] {
  getWaypoints()
  return patrol
}

const OBSTACLES: Capsule[] = [
  ...SHIP.walls.map((w) => capsule(w.x1, w.z1, w.x2, w.z2, HALF_WALL)),
  ...SHIP.circles.map((c) => capsule(c.x, c.z, c.x, c.z, c.r)),
  ...SHIP.sightOnly.map((w) => capsule(w.x1, w.z1, w.x2, w.z2, HALF_WALL))
]
// Walls as thin rectangles' bounds, for tools that draw them.
export const WALL_RECTS: Rect[] = OBSTACLES.map(({ minX, maxX, minZ, maxZ }) => ({ minX, maxX, minZ, maxZ }))

function pointSegmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax
  const dz = bz - az
  const length2 = dx * dx + dz * dz
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / length2))
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t))
}

function segmentsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx)
  const d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx)
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
  const d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

function segmentCapsuleDistance(ax: number, az: number, bx: number, bz: number, c: Capsule): number {
  if (segmentsCross(ax, az, bx, bz, c.x1, c.z1, c.x2, c.z2)) return 0
  return Math.min(
    pointSegmentDistance(ax, az, c.x1, c.z1, c.x2, c.z2),
    pointSegmentDistance(bx, bz, c.x1, c.z1, c.x2, c.z2),
    pointSegmentDistance(c.x1, c.z1, ax, az, bx, bz),
    pointSegmentDistance(c.x2, c.z2, ax, az, bx, bz)
  )
}

function pathClearAmong(obstacles: Capsule[], ax: number, az: number, bx: number, bz: number, clearance: number): boolean {
  const minX = Math.min(ax, bx) - clearance
  const maxX = Math.max(ax, bx) + clearance
  const minZ = Math.min(az, bz) - clearance
  const maxZ = Math.max(az, bz) + clearance
  for (const c of obstacles) {
    if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ) continue
    if (segmentCapsuleDistance(ax, az, bx, bz, c) < c.r + clearance) return false
  }
  return true
}

// True when a line from a to b keeps `clearance` metres from every wall, pillar and block (0: a thin sight line).
export function hasClearPath(ax: number, az: number, bx: number, bz: number, clearance: number): boolean {
  return pathClearAmong(OBSTACLES, ax, az, bx, bz, clearance)
}

export function hasLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
  return hasClearPath(ax, az, bx, bz, 0)
}

// A straight walk the movers may take (nav.ts): in sight, and either short or clear of the walls by `clearance`, so
// a body does not graze the curved walls along a long chord.
const SHORT_WALK = 4
export function canWalkStraight(ax: number, az: number, bx: number, bz: number, clearance: number): boolean {
  if (!hasLineOfSight(ax, az, bx, bz)) return false
  return Math.hypot(bx - ax, bz - az) <= SHORT_WALK || hasClearPath(ax, az, bx, bz, clearance)
}

// How far one can go from (x, z) along a direction before coming within `margin` of a wall, a pillar or the
// hull, up to maxDistance. Used to stop charges, dashes and attack lines at walls.
export function freeDistance(x: number, z: number, dirX: number, dirZ: number, maxDistance: number, margin = 0.6): number {
  const step = 0.25
  let free = 0
  for (let d = step; d <= maxDistance + 0.001; d += step) {
    const px = x + dirX * d
    const pz = z + dirZ * d
    if (SHIP.insideHull(px, pz) < margin) break
    let blocked = false
    for (const c of OBSTACLES) {
      if (px < c.minX - margin || px > c.maxX + margin || pz < c.minZ - margin || pz > c.maxZ + margin) continue
      if (pointSegmentDistance(px, pz, c.x1, c.z1, c.x2, c.z2) < c.r + margin) {
        blocked = true
        break
      }
    }
    if (blocked) break
    free = d
  }
  return free
}

// On the reactor's central platform: where the boss summons the small mimics (founder, 21 Nov: from the centre, not
// from the room's edge).
export function onReactorPlatform(x: number, z: number): boolean {
  const dx = x - REACTOR.x
  const dz = z - REACTOR.z
  return dx * dx + dz * dz <= REACTOR_PLATFORM.radius * REACTOR_PLATFORM.radius
}

// Height of the floor: the reactor's platform is a low step.
export function floorHeight(x: number, z: number): number {
  return onReactorPlatform(x, z) ? REACTOR_PLATFORM.top : 0
}

// The nearest waypoint reachable in a straight line, or the nearest one at all.
export function nearestWaypoint(x: number, z: number): number {
  let best = 0
  let bestDist = Infinity
  let bestVisible = -1
  let bestVisibleDist = Infinity
  for (const point of getWaypoints()) {
    const dist = (point.x - x) ** 2 + (point.z - z) ** 2
    if (dist < bestDist) {
      bestDist = dist
      best = point.id
    }
    if (dist < bestVisibleDist && hasLineOfSight(x, z, point.x, point.z)) {
      bestVisibleDist = dist
      bestVisible = point.id
    }
  }
  return bestVisible >= 0 ? bestVisible : best
}

// Shortest path over the graph (Dijkstra on straight-line edge lengths), as waypoint ids.
export function findPath(from: number, to: number): number[] {
  const WAYPOINTS = getWaypoints()
  const dist = WAYPOINTS.map(() => Infinity)
  const prev = WAYPOINTS.map(() => -1)
  const open = new Set<number>(WAYPOINTS.map((p) => p.id))
  dist[from] = 0
  while (open.size > 0) {
    let current = -1
    for (const id of open) if (current < 0 || dist[id] < dist[current]) current = id
    if (current < 0 || dist[current] === Infinity) break
    open.delete(current)
    if (current === to) break
    const a = WAYPOINTS[current]
    for (const next of a.links) {
      const b = WAYPOINTS[next]
      const alt = dist[current] + Math.sqrt((a.x - b.x) ** 2 + (a.z - b.z) ** 2)
      if (alt < dist[next]) {
        dist[next] = alt
        prev[next] = current
      }
    }
  }
  const path: number[] = []
  for (let at = to; at >= 0; at = prev[at]) {
    path.unshift(at)
    if (at === from) break
  }
  return path[0] === from ? path : [to]
}

// A spot about `distance` away from (x, z) with a clear view back to it, for scripted cameras: the preferred
// direction first, then the others around it, keeping the one with the most room.
export function openSpotNear(x: number, z: number, preferX: number, preferZ: number, distance: number): Point {
  const base = Math.atan2(preferX, preferZ)
  let best = { x, z }
  let bestFree = -1
  for (let k = 0; k < 8; k++) {
    const angle = base + ((k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 4
    const dirX = Math.sin(angle)
    const dirZ = Math.cos(angle)
    const free = Math.min(distance, freeDistance(x, z, dirX, dirZ, distance, 0.5))
    if (free > bestFree + 0.5) {
      bestFree = free
      best = { x: x + dirX * free, z: z + dirZ * free }
    }
    if (free >= distance) break
  }
  return best
}
