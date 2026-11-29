import {
  Billboard,
  BillboardMode,
  engine,
  Entity,
  LightSource,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { BotBody } from '../shared/components'
import { HUD_STYLE, Phase, POSSESSION_FX } from '../shared/config'
import { playSfx, SFX } from './sounds'
import { findPlayerEntity, getDrawResult, getMatchState } from './state'
import { shipEntities } from './ship-space'

// The possession at the contact of the switch's rush, on every client (POSSESSION_FX in config.ts): the impact, the
// black pool, the tentacles climbing around the host, the cage closing over the head, the cocoon, then the burst
// where the full-size mimic pops out in the host's place. Built from primitives and particles (docs:
// 3d-content-essentials/shape-components, particle-system, lights), parked at scale zero between possessions.
// A tentacle is a chain of stretched spheres along a path, each turned along the path, overlapping so it reads as one
// body; it grows by showing its chain from the base up.
// This module owns the start of a possession (the draw's sequence number changes at the contact); the camera
// (cinematic.ts), the avatar's hiding (boss-avatar.ts) and the boss body's pop (mimic.ts, computer-mimic.ts) read it.

const FX = POSSESSION_FX
const MIMIC_TINT = Color3.create(HUD_STYLE.colors.mimic.r, HUD_STYLE.colors.mimic.g, HUD_STYLE.colors.mimic.b)
const INK = { albedoColor: Color4.create(0.015, 0.012, 0.02, 1), metallic: 0.55, roughness: 0.16, castShadows: false }
const TIP = {
  albedoColor: Color4.create(MIMIC_TINT.r * 0.5, MIMIC_TINT.g * 0.5, MIMIC_TINT.b * 0.5, 1),
  emissiveColor: MIMIC_TINT,
  emissiveIntensity: 3.5,
  castShadows: false
}
// The pool's glowing rim and the cocoon's dull glow.
const RIM = { albedoColor: Color4.create(MIMIC_TINT.r, MIMIC_TINT.g, MIMIC_TINT.b, 1), emissiveColor: MIMIC_TINT, emissiveIntensity: 2.5, castShadows: false }
const COCOON = { albedoColor: Color4.create(0.03, 0.01, 0.03, 1), emissiveColor: MIMIC_TINT, emissiveIntensity: 0.35, metallic: 0.5, roughness: 0.2, castShadows: false }
// Each tentacle's last segments glow.
const GLOWING_TIP_SEGMENTS = 2

type Tentacle = { segments: Entity[]; angle: number; turn: number; height: number; phase: number }

type Parts = {
  root: Entity
  flash: Entity
  burstFlash: Entity
  wave: Entity
  burstWave: Entity
  pool: Entity
  rim: Entity
  cocoon: Entity
  light: Entity
  wraps: Tentacle[]
  cages: Tentacle[]
}

export type Possession = {
  id: number
  host: string
  startedAt: number
  // The host's feet at the contact, and the way the host faced.
  origin: Vector3
  facing: Vector3
}

type Play = Possession & {
  stage: number
  revealed: boolean
  cleared: boolean
  emitters: { impact: Entity | null; motes: Entity | null; burst: Entity[] }
}

let parts: Parts | null = null
let play: Play | null = null
let lastSeenSeq = -1
let nextId = 1

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}

function easeOut(x: number): number {
  const k = clamp01(x)
  return 1 - (1 - k) * (1 - k)
}

function smooth(x: number): number {
  const k = clamp01(x)
  return k * k * (3 - 2 * k)
}

function hide(entity: Entity): void {
  const transform = Transform.getMutable(entity)
  if (transform.scale.x !== 0 || transform.scale.y !== 0) transform.scale = Vector3.Zero()
}

function sphere(parent: Entity, look: Parameters<typeof Material.setPbrMaterial>[1]): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, scale: Vector3.Zero() })
  MeshRenderer.setSphere(entity)
  Material.setPbrMaterial(entity, look)
  return entity
}

function disc(parent: Entity, look: Parameters<typeof Material.setPbrMaterial>[1]): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, scale: Vector3.Zero() })
  MeshRenderer.setCylinder(entity, 0.5, 0.5)
  Material.setPbrMaterial(entity, look)
  return entity
}

function glowSprite(texture: string, alpha: number, glow: number) {
  return {
    texture: Material.Texture.Common({ src: texture }),
    emissiveTexture: Material.Texture.Common({ src: texture }),
    albedoColor: Color4.create(MIMIC_TINT.r, MIMIC_TINT.g, MIMIC_TINT.b, alpha),
    emissiveColor: MIMIC_TINT,
    emissiveIntensity: glow,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

// A flash facing the camera, at chest height.
function flashSprite(parent: Entity): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position: Vector3.create(0, FX.light.height, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(entity)
  Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
  Material.setPbrMaterial(entity, { ...glowSprite(FX.sparkTexture, 1, 5), albedoColor: Color4.create(1, 0.75, 0.95, 1) })
  return entity
}

// A shock wave lying on the floor.
function waveSprite(parent: Entity): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position: Vector3.create(0, 0.04, 0), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(entity)
  Material.setPbrMaterial(entity, glowSprite(FX.ringTexture, 1, 4))
  return entity
}

function tentacles(root: Entity, count: number, segments: number, offset: number, alternate: boolean): Tentacle[] {
  const result: Tentacle[] = []
  for (let i = 0; i < count; i++) {
    const chain: Entity[] = []
    for (let j = 0; j < segments; j++) chain.push(sphere(root, j >= segments - GLOWING_TIP_SEGMENTS ? TIP : INK))
    result.push({
      segments: chain,
      angle: offset + (i / count) * Math.PI * 2,
      turn: alternate && i % 2 === 1 ? -1 : 1,
      height: 0.88 + ((i * 7) % 5) * 0.045,
      phase: i * 1.7
    })
  }
  return result
}

function ensureParts(): Parts {
  if (parts) return parts
  const root = engine.addEntity()
  Transform.create(root, {})
  const light = engine.addEntity()
  Transform.create(light, { parent: root, position: Vector3.create(0, FX.light.height, 0) })
  LightSource.create(light, { type: LightSource.Type.Point({}), color: MIMIC_TINT, intensity: 0, range: FX.light.range, active: false })
  parts = {
    root,
    flash: flashSprite(root),
    burstFlash: flashSprite(root),
    wave: waveSprite(root),
    burstWave: waveSprite(root),
    pool: disc(root, INK),
    rim: disc(root, RIM),
    cocoon: sphere(root, COCOON),
    light,
    wraps: tentacles(root, FX.wrapCount, FX.wrapSegments, 0, true),
    cages: tentacles(root, FX.cageCount, FX.cageSegments, Math.PI / FX.cageCount, false)
  }
  return parts
}

// Shows a chain along `pointAt` (u from 0 at the base to 1 at the tip) up to `growth`, the newest segment partly
// grown, each segment stretched between its two path points and overlapping its neighbours.
function placeChain(tentacle: Tentacle, pointAt: (u: number) => Vector3, growth: number, base: number, tip: number): void {
  const n = tentacle.segments.length
  let from = pointAt(0)
  for (let j = 0; j < n; j++) {
    const u0 = j / n
    const u1 = (j + 1) / n
    const next = pointAt(u1)
    const entity = tentacle.segments[j]
    if (growth <= u0) {
      hide(entity)
      from = next
      continue
    }
    const end = Vector3.lerp(from, next, Math.min(1, (growth - u0) / (u1 - u0)))
    const direction = Vector3.subtract(end, from)
    const length = Vector3.length(direction)
    const width = base + (tip - base) * ((u0 + u1) / 2)
    const transform = Transform.getMutable(entity)
    transform.position = Vector3.lerp(from, end, 0.5)
    if (length > 0.001) transform.rotation = Quaternion.fromToRotation(Vector3.Forward(), direction)
    transform.scale = Vector3.create(width, width, length * 1.6 + width * 0.4)
    from = next
  }
}

// The spiral around the body: it flares out at the floor like roots, narrows toward the shoulders, and writhes.
function wrapPoint(tentacle: Tentacle, u: number, radius: number, t: number): Vector3 {
  const angle = tentacle.angle + tentacle.turn * u * Math.PI * 2 * FX.wrapTurns + t * 0.7 * tentacle.turn
  const r = radius * (1 - 0.22 * u) + 0.5 * Math.pow(1 - u, 4) + 0.035 * Math.sin(t * 7 + tentacle.phase + u * 9)
  return Vector3.create(Math.cos(angle) * r, FX.wrapHeight * tentacle.height * u, Math.sin(angle) * r)
}

// The cage: from the pool's edge up and over the head, the tips closing together above it (`close` from 0 to 1).
function cagePoint(tentacle: Tentacle, u: number, poolRadius: number, close: number, t: number): Vector3 {
  const r0 = poolRadius * 0.9
  const r1 = poolRadius * 1.3
  const y1 = FX.cageHeight * 0.7
  const openRadius = poolRadius * 1.15
  const r2 = openRadius + (0.1 - openRadius) * close
  const y2 = FX.cageHeight * (0.93 + 0.07 * close)
  const a = 1 - u
  const r = a * a * r0 + 2 * a * u * r1 + u * u * r2 + 0.07 * Math.sin(t * 5 + tentacle.phase + u * 6) * u
  const y = 2 * a * u * y1 + u * u * y2
  const angle = tentacle.angle + 0.45 * u + 0.08 * Math.sin(t * 3 + tentacle.phase)
  return Vector3.create(Math.cos(angle) * r, y, Math.sin(angle) * r)
}

function emitter(parent: Entity, position: Vector3, rotation: Quaternion | null, settings: Parameters<typeof ParticleSystem.create>[1]): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position, ...(rotation ? { rotation } : {}) })
  ParticleSystem.create(entity, settings)
  return entity
}

function oneShot(count: number) {
  return { rate: 0, loop: false, bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] } }
}

const WHITE_HOT = Color4.create(1, 0.85, 1, 1)
const TINT_4 = Color4.create(MIMIC_TINT.r, MIMIC_TINT.g, MIMIC_TINT.b, 1)
const TINT_OUT = Color4.create(MIMIC_TINT.r, MIMIC_TINT.g, MIMIC_TINT.b, 0)

function impactSparks(root: Entity): Entity {
  return emitter(root, Vector3.create(0, FX.light.height, 0), null, {
    ...oneShot(FX.particles.impact),
    maxParticles: FX.particles.impact,
    lifetime: 0.55,
    gravity: 0.6,
    initialSize: { start: 0.1, end: 0.22 },
    sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 3, end: 7 },
    initialColor: { start: TINT_4, end: WHITE_HOT },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: FX.sparkTexture },
    shape: ParticleSystem.Shape.Sphere({ radius: 0.35 })
  })
}

// Motes rising from the pool along the tentacles: a cone turned to point up.
function risingMotes(root: Entity): Entity {
  return emitter(root, Vector3.create(0, 0.05, 0), Quaternion.fromEulerDegrees(-90, 0, 0), {
    rate: 55,
    loop: true,
    maxParticles: FX.particles.motes,
    lifetime: 1.1,
    gravity: -0.25,
    initialSize: { start: 0.06, end: 0.14 },
    sizeOverTime: { start: 1, end: 0.2 },
    initialVelocitySpeed: { start: 1.1, end: 2.4 },
    initialColor: { start: TINT_4, end: WHITE_HOT },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: FX.sparkTexture },
    shape: ParticleSystem.Shape.Cone({ angle: 12, radius: FX.poolRadius * 0.8 })
  })
}

// The burst: red sparks, black shards falling back, a puff of dark smoke.
function burstEmitters(root: Entity): Entity[] {
  const centre = Vector3.create(0, FX.light.height, 0)
  return [
    emitter(root, centre, null, {
      ...oneShot(FX.particles.sparks),
      maxParticles: FX.particles.sparks,
      lifetime: 0.75,
      gravity: 0.5,
      initialSize: { start: 0.14, end: 0.3 },
      sizeOverTime: { start: 1, end: 0 },
      initialVelocitySpeed: { start: 6, end: 13 },
      initialColor: { start: TINT_4, end: WHITE_HOT },
      colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
      blendMode: PBParticleSystem_BlendMode.PSB_ADD,
      texture: { src: FX.sparkTexture },
      shape: ParticleSystem.Shape.Sphere({ radius: 0.6 })
    }),
    emitter(root, centre, null, {
      ...oneShot(FX.particles.shards),
      maxParticles: FX.particles.shards,
      lifetime: 0.95,
      gravity: 1.6,
      initialSize: { start: 0.2, end: 0.45 },
      sizeOverTime: { start: 1, end: 0.3 },
      initialVelocitySpeed: { start: 4, end: 9 },
      initialColor: { start: Color4.create(0.02, 0.01, 0.03, 1), end: Color4.create(0.12, 0.02, 0.1, 1) },
      colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
      blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
      texture: { src: FX.sparkTexture },
      shape: ParticleSystem.Shape.Sphere({ radius: 0.5 })
    }),
    emitter(root, Vector3.create(0, 0.9, 0), null, {
      ...oneShot(FX.particles.smoke),
      maxParticles: FX.particles.smoke,
      lifetime: 1.2,
      gravity: -0.1,
      initialSize: { start: 0.8, end: 1.4 },
      sizeOverTime: { start: 1, end: 2.6 },
      initialVelocitySpeed: { start: 1, end: 2.6 },
      initialColor: { start: Color4.create(0.05, 0.01, 0.06, 0.75), end: Color4.create(0.2, 0.03, 0.16, 0.6) },
      colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
      blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
      texture: { src: 'assets/images/smoke.png' },
      shape: ParticleSystem.Shape.Sphere({ radius: 0.7 })
    })
  ]
}

// Where the host stands and faces: a player's avatar, or a computer ally's synced body.
function hostPose(host: string): { position: Vector3; forward: Vector3 } | null {
  let entity: Entity | null = null
  if (host.startsWith('bot:')) {
    for (const [body, data] of shipEntities(BotBody)) if (data.address === host) entity = body
  } else {
    entity = findPlayerEntity(host)
  }
  const transform = entity !== null ? Transform.getOrNull(entity) : null
  if (!transform) return null
  const forward = Vector3.rotate(Vector3.Forward(), transform.rotation)
  const flat = Vector3.create(forward.x, 0, forward.z)
  return { position: Vector3.clone(transform.position), forward: Vector3.length(flat) > 0.01 ? Vector3.normalize(flat) : Vector3.Forward() }
}

function removeEmitters(current: Play): void {
  if (current.emitters.impact !== null) engine.removeEntity(current.emitters.impact)
  if (current.emitters.motes !== null) engine.removeEntity(current.emitters.motes)
  for (const entity of current.emitters.burst) engine.removeEntity(entity)
  current.emitters = { impact: null, motes: null, burst: [] }
}

function clearVisuals(current: Play): void {
  if (current.cleared || !parts) return
  current.cleared = true
  removeEmitters(current)
  for (const entity of [parts.flash, parts.burstFlash, parts.wave, parts.burstWave, parts.pool, parts.rim, parts.cocoon]) hide(entity)
  for (const tentacle of [...parts.wraps, ...parts.cages]) for (const entity of tentacle.segments) hide(entity)
  LightSource.getMutable(parts.light).active = false
}

function start(host: string): void {
  const pose = hostPose(host)
  if (!pose) {
    console.log(`[CLIENT] possession: no body found for ${host}, no effect`)
    return
  }
  const built = ensureParts()
  if (play) clearVisuals(play)
  play = {
    id: nextId++,
    host,
    startedAt: Date.now(),
    origin: pose.position,
    facing: pose.forward,
    stage: 0,
    revealed: false,
    cleared: false,
    emitters: { impact: impactSparks(built.root), motes: null, burst: [] }
  }
  Transform.getMutable(built.root).position = pose.position
  const light = LightSource.getMutable(built.light)
  light.active = true
  light.intensity = FX.light.burst * 0.5
  playSfx(SFX.hurt, 0.9)
  console.log(`[CLIENT] possession of ${host} starts`)
}

// The draw's sequence number changes at the contact; a draw made before this client joined is not replayed.
function detect(): void {
  if (!isStateSyncronized()) return
  const draw = getDrawResult()
  if (!draw) return
  if (lastSeenSeq < 0) {
    lastSeenSeq = draw.seq
    return
  }
  if (draw.seq === lastSeenSeq) return
  lastSeenSeq = draw.seq
  if (draw.winner) start(draw.winner)
}

function elapsed(current: Possession): number {
  return (Date.now() - current.startedAt) / 1000
}

export function getPossession(): Possession | null {
  detect()
  return play
}

// The boss body's size factor: hidden until the reveal, then a pop that overshoots and settles at 1. 1 when no
// possession played here (a client that joined after it).
export function possessionBodyScale(): number {
  detect()
  if (!play) return 1
  const t = elapsed(play)
  if (t < FX.revealAt) return 0
  const k = clamp01((t - FX.revealAt) / FX.popSeconds)
  if (k < 0.55) return FX.popFrom + (FX.popOvershoot - FX.popFrom) * easeOut(k / 0.55)
  return FX.popOvershoot + (1 - FX.popOvershoot) * smooth((k - 0.55) / 0.45)
}

// From the reveal on, the host's avatar is hidden: the mimic stands in its place.
export function isHostRevealed(address: string): boolean {
  detect()
  return play !== null && play.host === address && elapsed(play) >= FX.revealAt
}

function flashAt(entity: Entity, k: number, size: number): void {
  if (k < 0 || k >= 1) {
    hide(entity)
    return
  }
  const s = size * (k < 0.2 ? k / 0.2 : Math.pow(1 - (k - 0.2) / 0.8, 1.5))
  Transform.getMutable(entity).scale = Vector3.create(s, s, s)
}

function waveAt(entity: Entity, k: number, radius: number): void {
  if (k < 0 || k >= 1) {
    hide(entity)
    return
  }
  const r = 0.3 + (radius - 0.3) * easeOut(k)
  Transform.getMutable(entity).scale = Vector3.create(r * 2, r * 2, 1)
  Material.setPbrMaterial(entity, glowSprite(FX.ringTexture, Math.pow(1 - k, 1.5), 4))
}

function poolRadiusAt(t: number): number {
  const spread = easeOut((t - FX.poolFrom) / FX.poolSeconds)
  if (spread <= 0) return 0
  const end = FX.poolFrom + FX.poolSeconds
  const radius = FX.poolRadius * spread + (t > end ? FX.poolGrowth * clamp01((t - end) / (FX.revealAt - end)) : 0)
  if (t < FX.revealAt) return radius
  // After the burst the ink drains into the boss.
  const full = FX.poolRadius + FX.poolGrowth
  return full * (1 - smooth((t - FX.revealAt) / 0.5))
}

function lightAt(t: number): number {
  let intensity = 0
  if (t < FX.flashSeconds) intensity = FX.light.burst * 0.5 * (1 - t / FX.flashSeconds)
  if (t >= FX.wrapFrom && t < FX.revealAt) {
    const flicker = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7)
    intensity = Math.max(intensity, FX.light.intensity * (0.15 + 0.85 * smooth((t - FX.wrapFrom) / (FX.revealAt - FX.wrapFrom))) * flicker)
  }
  if (t >= FX.revealAt) intensity = FX.light.burst * Math.max(0, 1 - (t - FX.revealAt) / 0.6)
  return intensity
}

export function possessionFxSystem(): void {
  detect()
  const phase = getMatchState()?.phase
  if (play && phase !== Phase.Switch && phase !== Phase.Final) {
    // A new round: the last possession is forgotten.
    clearVisuals(play)
    play = null
  }
  if (!play || play.cleared || !parts) return
  const current = play
  const t = elapsed(current)

  if (t >= FX.revealAt + FX.lingerSeconds) {
    clearVisuals(current)
    return
  }

  flashAt(parts.flash, t / FX.flashSeconds, FX.flashSize)
  waveAt(parts.wave, t / FX.waveSeconds, FX.waveRadius)
  if (current.emitters.impact !== null && t > 0.8) {
    engine.removeEntity(current.emitters.impact)
    current.emitters.impact = null
  }

  const poolRadius = poolRadiusAt(t)
  if (poolRadius > 0.01) {
    Transform.getMutable(parts.pool).position = Vector3.create(0, 0.015, 0)
    Transform.getMutable(parts.pool).scale = Vector3.create(poolRadius * 2, 0.02, poolRadius * 2)
    Transform.getMutable(parts.rim).position = Vector3.create(0, 0.008, 0)
    Transform.getMutable(parts.rim).scale = Vector3.create(poolRadius * 2.14, 0.012, poolRadius * 2.14)
  } else {
    hide(parts.pool)
    hide(parts.rim)
  }

  const light = LightSource.getMutable(parts.light)
  light.intensity = lightAt(t)

  if (t >= FX.wrapFrom && current.emitters.motes === null && t < FX.cocoonFrom) {
    current.emitters.motes = risingMotes(parts.root)
  }
  if (current.emitters.motes !== null && t >= FX.cocoonFrom + 0.1) {
    const motes = ParticleSystem.getMutableOrNull(current.emitters.motes)
    if (motes) motes.active = false
  }

  if (!current.revealed && t < FX.revealAt) {
    // The spiral grows, then tightens around the body.
    const wrapEnd = FX.wrapFrom + FX.wrapSeconds
    const growth = smooth((t - FX.wrapFrom) / FX.wrapSeconds)
    const radius = FX.wrapRadius + (FX.wrapTightRadius - FX.wrapRadius) * smooth((t - wrapEnd) / (FX.revealAt - wrapEnd))
    for (const tentacle of parts.wraps) {
      placeChain(tentacle, (u) => wrapPoint(tentacle, u, radius, t), growth, FX.wrapThickness.base, FX.wrapThickness.tip)
    }
    // The cage rises from the pool's edge, then closes over the head.
    const cageGrowth = smooth((t - FX.cageFrom) / FX.cageSeconds)
    const closeFrom = FX.cageFrom + FX.cageSeconds * 0.55
    const close = smooth((t - closeFrom) / (FX.cocoonFrom + 0.1 - closeFrom))
    const edge = Math.max(FX.poolRadius, poolRadius)
    for (const tentacle of parts.cages) {
      placeChain(tentacle, (u) => cagePoint(tentacle, u, edge, close, t), cageGrowth, FX.cageThickness.base, FX.cageThickness.tip)
    }
    // The cocoon swallows the host, beating.
    const k = (t - FX.cocoonFrom) / FX.cocoonSeconds
    if (k > 0) {
      const beat = 1 + 0.05 * Math.sin(t * 30)
      const size = easeOut(k) * beat
      const transform = Transform.getMutable(parts.cocoon)
      transform.position = Vector3.create(0, (FX.cocoonSize.height / 2) * size, 0)
      transform.scale = Vector3.create(FX.cocoonSize.width * size, FX.cocoonSize.height * size, FX.cocoonSize.width * size)
    }
  }

  if (!current.revealed && t >= FX.revealAt) {
    current.revealed = true
    hide(parts.cocoon)
    for (const tentacle of [...parts.wraps, ...parts.cages]) for (const entity of tentacle.segments) hide(entity)
    if (current.emitters.motes !== null) {
      engine.removeEntity(current.emitters.motes)
      current.emitters.motes = null
    }
    current.emitters.burst = burstEmitters(parts.root)
    // The mimic bursts out of its host: it lands (the ship's explosion was played here until 24 Nov).
    playSfx(SFX.slam, 1, 0, true)
    console.log(`[CLIENT] possession of ${current.host}: reveal`)
  }
  if (current.revealed) {
    const k = (t - FX.revealAt) / FX.burstSeconds
    flashAt(parts.burstFlash, k, FX.burstFlashSize)
    waveAt(parts.burstWave, (t - FX.revealAt) / (FX.waveSeconds * 1.2), FX.burstWaveRadius)
  }
}
