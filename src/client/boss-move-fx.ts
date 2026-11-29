import {
  EasingFunction,
  engine,
  Entity,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  Transform,
  Tween
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { AttackKind, HUD_STYLE, POSSESSION_FX } from '../shared/config'
import { floorHeight } from '../shared/ship-layout'

// What the floor shows when a move of the mimic or the boss lands (founder, 24 Nov: "aucune attaque visuelle faite
// physiquement par le boss"), with the body's own gesture (mimic-visual.ts, BodyMove): the slam raises dust and red
// embers all along its line, the spin sends a dark ring out to its edge over a burst of dust, the dash leaves black
// spheres fading behind the body along its trail and dust where it stops. Scheduled at the impact from the
// telegraph (telegraphs.ts); a move the server calls off shows nothing.

export type MoveFxInput = {
  id: number
  kind: AttackKind
  x: number
  z: number
  dirX: number
  dirZ: number
  length: number
  width: number
  radius: number
  windupMs: number
  activeMs: number
  // The mover's body scale (1 a metre of core height): sizes the afterimages.
  bodyScale: number
}

const AFTERIMAGES = { count: 6, alpha: 0.55, fadeMs: 500 }
const RING = { growMs: 280, lingerMs: 600, alpha: 0.6 }

const pending: { id: number; at: number; run: () => void }[] = []
const toRemove: { entity: Entity; at: number }[] = []
const ghosts: { entity: Entity; at: number; alpha: number }[] = []

function later(entity: Entity, ms: number): void {
  toRemove.push({ entity, at: Date.now() + ms })
}

function crimson(): Color3 {
  const c = HUD_STYLE.colors.mimic
  return Color3.create(c.r, c.g, c.b)
}

// A burst of grey dust over a box on the floor (its yaw along a line), with red embers.
function dust(at: Vector3, yaw: number, size: Vector3, count: number): void {
  const rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
  const cloud = engine.addEntity()
  Transform.create(cloud, { position: at, rotation })
  ParticleSystem.create(cloud, {
    rate: 0,
    loop: false,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    maxParticles: count,
    lifetime: 0.9,
    gravity: -0.2,
    initialSize: { start: 0.5, end: 1.1 },
    sizeOverTime: { start: 0.6, end: 1.6 },
    initialVelocitySpeed: { start: 0.4, end: 1.4 },
    initialColor: { start: Color4.create(0.5, 0.47, 0.52, 0.7), end: Color4.create(0.35, 0.33, 0.38, 0.6) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
    texture: { src: POSSESSION_FX.sparkTexture },
    shape: ParticleSystem.Shape.Box({ size })
  })
  later(cloud, 1600)
  const embers = engine.addEntity()
  Transform.create(embers, { position: at, rotation })
  const c = crimson()
  const sparks = Math.max(10, Math.round(count * 0.5))
  ParticleSystem.create(embers, {
    rate: 0,
    loop: false,
    bursts: { values: [{ time: 0, count: sparks, cycles: 1, interval: 0.01, probability: 1 }] },
    maxParticles: sparks,
    lifetime: 0.6,
    gravity: 1.2,
    initialSize: { start: 0.08, end: 0.18 },
    sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 2, end: 5 },
    initialColor: { start: Color4.create(c.r, c.g, c.b, 1), end: Color4.create(1, 0.6, 0.4, 1) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: POSSESSION_FX.sparkTexture },
    shape: ParticleSystem.Shape.Box({ size })
  })
  later(embers, 1300)
}

function slamLands(m: MoveFxInput): void {
  const midX = m.x + m.dirX * (m.length / 2)
  const midZ = m.z + m.dirZ * (m.length / 2)
  const yaw = (Math.atan2(m.dirX, m.dirZ) * 180) / Math.PI
  const at = Vector3.create(midX, floorHeight(midX, midZ) + 0.25, midZ)
  dust(at, yaw, Vector3.create(m.width * 0.7, 0.2, m.length), Math.round(10 + m.length * 7))
}

function spinLands(m: MoveFxInput): void {
  const y = floorHeight(m.x, m.z) + 0.1
  const ring = engine.addEntity()
  const start = Vector3.create(0.6, 0.04, 0.6)
  const end = Vector3.create(m.radius * 2, 0.04, m.radius * 2)
  Transform.create(ring, { position: Vector3.create(m.x, y, m.z), scale: start })
  MeshRenderer.setCylinder(ring)
  const c = crimson()
  Material.setPbrMaterial(ring, {
    albedoColor: Color4.create(c.r * 0.4, c.g * 0.4, c.b * 0.4, RING.alpha),
    emissiveColor: c,
    emissiveIntensity: 1.8,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
  Tween.create(ring, { mode: Tween.Mode.Scale({ start, end }), duration: RING.growMs, easingFunction: EasingFunction.EF_EASEOUTQUAD })
  later(ring, RING.lingerMs)
  const side = m.radius * 1.6
  dust(Vector3.create(m.x, y + 0.15, m.z), 0, Vector3.create(side, 0.2, side), Math.round(12 + m.radius * 8))
}

// One afterimage of the dashing body: a black sphere where the core passed, fading out.
function afterimage(m: MoveFxInput, share: number): void {
  const x = m.x + m.dirX * m.length * share
  const z = m.z + m.dirZ * m.length * share
  const size = m.bodyScale * 1.0
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(x, floorHeight(x, z) + m.bodyScale, z), scale: Vector3.create(size, size * 0.9, size) })
  MeshRenderer.setSphere(entity)
  ghostLook(entity, AFTERIMAGES.alpha)
  ghosts.push({ entity, at: Date.now(), alpha: AFTERIMAGES.alpha })
}

function ghostLook(entity: Entity, alpha: number): void {
  Material.setPbrMaterial(entity, {
    albedoColor: Color4.create(0.02, 0.02, 0.025, alpha),
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    metallic: 0.3,
    roughness: 0.35
  })
}

// Schedules the move's floor effects at its impact.
export function scheduleMoveFx(m: MoveFxInput): void {
  const hitAt = Date.now() + m.windupMs
  if (m.kind === AttackKind.Slam) pending.push({ id: m.id, at: hitAt, run: () => slamLands(m) })
  else if (m.kind === AttackKind.Spin) pending.push({ id: m.id, at: hitAt, run: () => spinLands(m) })
  else if (m.kind === AttackKind.Dash) {
    const travel = Math.max(200, m.activeMs)
    for (let i = 0; i < AFTERIMAGES.count; i++) {
      const share = i / (AFTERIMAGES.count - 1)
      pending.push({ id: m.id, at: hitAt + travel * share, run: () => afterimage(m, share) })
    }
    const endX = m.x + m.dirX * m.length
    const endZ = m.z + m.dirZ * m.length
    const yaw = (Math.atan2(m.dirX, m.dirZ) * 180) / Math.PI
    pending.push({
      id: m.id,
      at: hitAt + travel,
      run: () => dust(Vector3.create(endX, floorHeight(endX, endZ) + 0.25, endZ), yaw, Vector3.create(m.width, 0.2, m.width), 24)
    })
  }
}

export function cancelMoveFx(id: number): void {
  for (let i = pending.length - 1; i >= 0; i--) if (pending[i].id === id) pending.splice(i, 1)
}

export function bossMoveFxSystem(): void {
  const now = Date.now()
  for (let i = pending.length - 1; i >= 0; i--) {
    if (now < pending[i].at) continue
    const item = pending[i]
    pending.splice(i, 1)
    item.run()
  }
  // The afterimages fade (alpha written in steps of 0.05).
  for (let i = ghosts.length - 1; i >= 0; i--) {
    const g = ghosts[i]
    const alpha = AFTERIMAGES.alpha * (1 - (now - g.at) / AFTERIMAGES.fadeMs)
    if (alpha <= 0) {
      engine.removeEntity(g.entity)
      ghosts.splice(i, 1)
      continue
    }
    const stepped = Math.round(alpha * 20) / 20
    if (stepped !== g.alpha) {
      g.alpha = stepped
      ghostLook(g.entity, stepped)
    }
  }
  for (let i = toRemove.length - 1; i >= 0; i--) {
    if (now < toRemove[i].at) continue
    engine.removeEntity(toRemove[i].entity)
    toRemove.splice(i, 1)
  }
}
