import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { BREACH, ENTRANCE_SHOT, Phase } from '../shared/config'
import { REACTOR, REACTOR_PLATFORM } from '../shared/ship-layout'
import { getMatchState } from './state'

// The breach (BREACH in config.ts): what the mimic does to the reactor's top as it comes out, so it breaks through
// it and does not pass through it. On the entrance's clock: black cracks run out from the middle of the plate before
// anything shows, the breach opens under the mimic as it rises, clots of its black matter swell round the hole, and
// the cracks jump further when it strikes. The marks stay for the match and go with the return to the lobby; a
// client that arrives mid-match gets them whole.
// The cracks and the breach are flat images laid on the plate (tools/vfx/make-breach-textures.py), grown from
// their middle; the clots are the mimic's own black spheres, set in the plate, with no collider.

type Clot = { entity: Entity; size: number; at: number }
type Breach = { cracks: Entity; stain: Entity; clots: Clot[] }

const TOP = REACTOR_PLATFORM.top
const MATTER = { albedoColor: Color4.create(0.02, 0.02, 0.025, 1), metallic: 0.3, roughness: 0.35 }
let breach: Breach | null = null
// When the entrance began, ms (0: the marks are shown whole).
let startedAt = 0
let settled = false
let lastPhase = -1

function mark(texture: string, height: number, turn: number): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, {
    position: Vector3.create(REACTOR.x, TOP + height, REACTOR.z),
    rotation: Quaternion.multiply(Quaternion.fromEulerDegrees(0, turn, 0), Quaternion.fromEulerDegrees(90, 0, 0)),
    scale: Vector3.Zero()
  })
  MeshRenderer.setPlane(entity)
  Material.setPbrMaterial(entity, {
    texture: Material.Texture.Common({ src: texture }),
    metallic: 0.1,
    roughness: 0.5,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
  return entity
}

function build(): Breach {
  const { cracks, stain, clots, lift } = BREACH
  const made: Clot[] = []
  for (let i = 0; i < clots.count; i++) {
    // A fixed scatter round the hole: the same on every client.
    const around = (i * 137.5 * Math.PI) / 180
    const share = (i * 0.618) % 1
    const out = clots.radius.min + (clots.radius.max - clots.radius.min) * share
    const size = clots.size.max - (clots.size.max - clots.size.min) * share
    const entity = engine.addEntity()
    Transform.create(entity, { position: Vector3.create(REACTOR.x + Math.cos(around) * out, TOP + size * 0.08, REACTOR.z + Math.sin(around) * out), scale: Vector3.Zero() })
    MeshRenderer.setSphere(entity)
    Material.setPbrMaterial(entity, MATTER)
    made.push({ entity, size, at: clots.from + i * clots.every })
  }
  return { cracks: mark(cracks.texture, lift, 0), stain: mark(stain.texture, lift * 2, 40), clots: made }
}

function clear(): void {
  if (!breach) return
  for (const entity of [breach.cracks, breach.stain, ...breach.clots.map((clot) => clot.entity)]) engine.removeEntity(entity)
  breach = null
}

function eased(t: number): number {
  const u = Math.max(0, Math.min(1, t))
  return 1 - (1 - u) * (1 - u)
}

export function breachSystem(): void {
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase !== lastPhase) {
    lastPhase = phase
    if (phase === Phase.Lobby || phase === Phase.ClassChoice) clear()
    else if (phase === Phase.Entrance) {
      clear()
      breach = build()
      startedAt = Date.now()
      settled = false
    } else if (!breach) {
      breach = build()
      startedAt = 0
      settled = false
    }
  }
  if (!breach || settled) return
  const { cracks, stain, clots } = BREACH
  const t = startedAt === 0 ? Infinity : (Date.now() - startedAt) / 1000
  // The cracks: from a small star to their full reach, and a jump more as the mimic strikes.
  const run = t < cracks.from ? 0 : cracks.start + (1 - cracks.start) * eased((t - cracks.from) / cracks.seconds)
  const jump = 1 + (cracks.roarGrow - 1) * eased((t - ENTRANCE_SHOT.roarAt) / 0.2)
  const span = cracks.size * run * jump
  Transform.getMutable(breach.cracks).scale = Vector3.create(span, span, 1)
  // The breach opens just before the body comes through it.
  const open = stain.size * eased((t - (ENTRANCE_SHOT.riseAt - stain.before)) / stain.seconds)
  Transform.getMutable(breach.stain).scale = Vector3.create(open, open, 1)
  // The clots swell one after the other, a little past their size, and settle.
  for (const clot of breach.clots) {
    const u = Math.max(0, Math.min(1, (t - clot.at) / clots.popSeconds))
    const size = clot.size * (u < 1 ? u * (1 + 0.35 * Math.sin(u * Math.PI)) : 1)
    Transform.getMutable(clot.entity).scale = Vector3.create(size, size * 0.8, size)
  }
  settled = t > ENTRANCE_SHOT.roarAt + 1
}
