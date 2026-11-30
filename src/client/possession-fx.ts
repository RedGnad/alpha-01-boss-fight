import {
  AvatarAnchorPointType,
  AvatarAttach,
  AvatarShape,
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
import { HUD_STYLE, Phase, POSSESSION_FX, SWITCH_SECONDS } from '../shared/config'
import { playSfx, SFX } from './sounds'
import { findPlayerEntity, getDrawResult, getMatchState } from './state'
import { shipEntities } from './ship-space'

// The possession at the contact of the switch's rush, on every client (POSSESSION_FX in config.ts): the impact, the
// black pool, then the Parasite taking control of its host: tentacles whip out of the pool and catch the host's
// ankles, wrists and waist, pull taut and hold the body up like a puppet's; a thick one rises behind, arches over and
// plunges into the nape of the neck; its matter takes the skull; then the full-size Parasite stands in the host's
// place.
// Played round the host's own skeleton since 30 Nov (founder: "pas faite en fonction du squelette du personnage
// pris, là où ça pourrait être très dramatique... pas une grosse boule"; then, of a first version that hung clots on
// every bone: "ça suit strictement le squelette au lieu de jouer autour... il faut garder ce genre d'idée [the
// tentacles] mais plus penser à un parasite extraterrestre qui vient pour contrôler le user, là on dirait juste une
// armure de boules"). Each tentacle runs from a place on the pool's rim to one bone of the host's avatar, wherever
// the possession's clip takes it (thrown, lifted, arms flung wide, curled): an entity hung on the bone with
// AvatarAttach (a player by their address, a computer ally by its AvatarShape's id, as the helmets and the weapons
// do) is given the bone's place every frame, and the Explorer writes it back into the entity's Transform, relative
// to the local player (player-avatar skill). A tentacle is a chain of stretched spheres along a path, each turned
// along the path, overlapping so it reads as one body; it shoots out by showing its chain from the base up.
// Built from primitives and particles (docs: 3d-content-essentials/shape-components, particle-system, lights); the
// flashes, the pool and the light are parked at scale zero between possessions, the hold is made at the contact and
// removed at the reveal.
// This module owns the start of a possession (the draw's sequence number changes at the contact); the camera
// (cinematic.ts), the avatar's hiding (boss-avatar.ts) and the boss body's pop (mimic.ts, computer-mimic.ts) read it.

const FX = POSSESSION_FX
const MIMIC_TINT = Color3.create(HUD_STYLE.colors.mimic.r, HUD_STYLE.colors.mimic.g, HUD_STYLE.colors.mimic.b)
const INK = { albedoColor: Color4.create(0.015, 0.012, 0.02, 1), metallic: 0.55, roughness: 0.16, castShadows: false }
// The Parasite's own black matter (mimic-visual.ts, BLACK), for the clots it leaves on the host.
const MATTER = { albedoColor: Color4.create(0.02, 0.02, 0.025, 1), metallic: 0.3, roughness: 0.35, castShadows: false }
// A tentacle's end glows in the Parasite's colour: where it takes hold.
const TIP = {
  albedoColor: Color4.create(MIMIC_TINT.r * 0.5, MIMIC_TINT.g * 0.5, MIMIC_TINT.b * 0.5, 1),
  emissiveColor: MIMIC_TINT,
  emissiveIntensity: 3.5,
  castShadows: false
}
// The pool's glowing rim.
const RIM = { albedoColor: Color4.create(MIMIC_TINT.r, MIMIC_TINT.g, MIMIC_TINT.b, 1), emissiveColor: MIMIC_TINT, emissiveIntensity: 2.5, castShadows: false }

// The catches, in their order: the bone each tentacle goes for, when it shoots out (seconds from the contact) and
// for how long, its thickness at the pool and at the bone, how high it arches, how many spheres it is made of, and
// where on the rim it starts: `turn` radians round from the bone's own side, or from behind the host (`behind`).
// `rest` is where the bone is taken to be until the Explorer has told its place (x to the host's right, y up, z ahead).
// `clots`: the spheres of matter left on the bone once caught.
type Catch = {
  bone: AvatarAnchorPointType
  from: number
  shoot: number
  thick: number
  thin: number
  arch: number
  segments: number
  turn: number
  behind: boolean
  rest: { x: number; y: number; z: number }
  clots: number
}
const CATCHES: Catch[] = [
  { bone: AvatarAnchorPointType.AAPT_LEFT_FOOT, from: 0.2, shoot: 0.2, thick: 0.2, thin: 0.09, arch: 0.35, segments: 10, turn: 0.7, behind: false, rest: { x: -0.12, y: 0.1, z: 0 }, clots: 2 },
  { bone: AvatarAnchorPointType.AAPT_RIGHT_FOOT, from: 0.3, shoot: 0.2, thick: 0.2, thin: 0.09, arch: 0.35, segments: 10, turn: -0.7, behind: false, rest: { x: 0.12, y: 0.1, z: 0 }, clots: 2 },
  { bone: AvatarAnchorPointType.AAPT_LEFT_HAND, from: 0.5, shoot: 0.22, thick: 0.2, thin: 0.075, arch: 0.75, segments: 14, turn: 0.4, behind: false, rest: { x: -0.45, y: 1.3, z: 0 }, clots: 2 },
  { bone: AvatarAnchorPointType.AAPT_RIGHT_HAND, from: 0.62, shoot: 0.22, thick: 0.2, thin: 0.075, arch: 0.75, segments: 14, turn: -0.4, behind: false, rest: { x: 0.45, y: 1.3, z: 0 }, clots: 2 },
  { bone: AvatarAnchorPointType.AAPT_HIP, from: 0.85, shoot: 0.22, thick: 0.24, thin: 0.11, arch: 0.5, segments: 12, turn: 2.6, behind: true, rest: { x: 0, y: 1, z: 0 }, clots: 2 },
  // The one that takes control: thick, from behind, over the head and into the nape of the neck.
  { bone: AvatarAnchorPointType.AAPT_NECK, from: 1.2, shoot: 0.34, thick: 0.34, thin: 0.14, arch: 1.25, segments: 18, turn: 0.25, behind: true, rest: { x: 0, y: 1.5, z: 0 }, clots: 3 }
]
// Once the neck is caught, the matter takes the skull, then the chest: clots on those bones, each after the one before.
const TAKEN: { bone: AvatarAnchorPointType; after: number; count: number; radius: number; spread: number; y: number }[] = [
  { bone: AvatarAnchorPointType.AAPT_HEAD, after: 0.12, count: 6, radius: 0.105, spread: 0.085, y: 0.07 },
  { bone: AvatarAnchorPointType.AAPT_SPINE2, after: 0.4, count: 3, radius: 0.12, spread: 0.1, y: 0.08 }
]
const CLOT_STEP = 0.06
// The sides a bone's clots sit on, round it.
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7, 0.7],
  [-0.7, -0.7]
]

type Clot = { entity: Entity; size: number; at: number; index: number }
// A tentacle on its way or holding: its chain, the entity that follows its bone, its place on the rim once chosen.
type Tentacle = { plan: Catch; segments: Entity[]; anchor: Entity; base: Vector3 | null; phase: number }
type Grip = { anchors: Entity[]; tentacles: Tentacle[]; clots: Clot[] }

type Parts = {
  root: Entity
  flash: Entity
  burstFlash: Entity
  wave: Entity
  burstWave: Entity
  pool: Entity
  rim: Entity
  light: Entity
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
  revealed: boolean
  cleared: boolean
  emitters: { impact: Entity | null; motes: Entity | null; burst: Entity[] }
  grip: Grip | null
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
    light
  }
  return parts
}

// The host's avatar, as AvatarAttach names it: a player's address, a computer ally's AvatarShape id.
function hostAvatarId(host: string): string | null {
  if (!host.startsWith('bot:')) return host
  for (const [body, data] of shipEntities(BotBody)) if (data.address === host) return AvatarShape.getOrNull(body)?.id ?? null
  return null
}

function boneAnchor(avatarId: string, bone: AvatarAnchorPointType): Entity {
  const anchor = engine.addEntity()
  Transform.create(anchor, {})
  AvatarAttach.create(anchor, { avatarId, anchorPointId: bone })
  return anchor
}

// A bone's clots, hung under its anchor at no size, to show from `at` on.
function addClots(grip: Grip, anchor: Entity, count: number, radius: number, spread: number, y: number, at: number): void {
  for (let i = 0; i < count; i++) {
    const entity = sphere(anchor, MATTER)
    Transform.getMutable(entity).position = Vector3.create(SIDES[i % 6][0] * spread, y + (i % 3) * 0.025, SIDES[i % 6][1] * spread)
    grip.clots.push({ entity, size: radius * 2, at: at + i * CLOT_STEP, index: grip.clots.length })
  }
}

// The hold on that avatar: a tentacle and an anchor for each catch, the clots each leaves, and the matter that takes
// the head and the chest once the neck is caught. The chains hang under the possession's root, at no size.
function buildGrip(avatarId: string, root: Entity): Grip {
  const grip: Grip = { anchors: [], tentacles: [], clots: [] }
  CATCHES.forEach((plan, i) => {
    const anchor = boneAnchor(avatarId, plan.bone)
    grip.anchors.push(anchor)
    const segments: Entity[] = []
    for (let j = 0; j < plan.segments; j++) segments.push(sphere(root, j === plan.segments - 1 ? TIP : INK))
    grip.tentacles.push({ plan, segments, anchor, base: null, phase: i * 1.7 })
    addClots(grip, anchor, plan.clots, plan.thin * 0.55, plan.thin * 0.5, 0, plan.from + plan.shoot)
  })
  const control = CATCHES[CATCHES.length - 1]
  for (const taken of TAKEN) {
    const anchor = boneAnchor(avatarId, taken.bone)
    grip.anchors.push(anchor)
    addClots(grip, anchor, taken.count, taken.radius, taken.spread, taken.y, control.from + control.shoot + taken.after)
  }
  return grip
}

function removeGrip(current: Play): void {
  if (!current.grip) return
  for (const clot of current.grip.clots) engine.removeEntity(clot.entity)
  for (const tentacle of current.grip.tentacles) for (const entity of tentacle.segments) engine.removeEntity(entity)
  for (const anchor of current.grip.anchors) engine.removeEntity(anchor)
  current.grip = null
}

// A clot's size at `t`: nothing before its time, a pop that overshoots, then it trembles; all of them swell together
// just before the reveal.
function clotScale(clot: Clot, t: number): number {
  const k = (t - clot.at) / FX.grip.popSeconds
  if (k <= 0) return 0
  const pop = k < 0.6 ? FX.grip.overshoot * easeOut(k / 0.6) : k < 1 ? FX.grip.overshoot + (1 - FX.grip.overshoot) * smooth((k - 0.6) / 0.4) : 1
  const tremble = 1 + FX.grip.tremble * Math.sin(t * 31 + clot.index * 1.7)
  const join = 1 + FX.grip.joinGrow * smooth((t - FX.grip.joinFrom) / (FX.revealAt - FX.grip.joinFrom))
  return clot.size * pop * tremble * join
}

// Where a caught bone is, in the possession's own frame (its root stands at the host's feet at the contact): the
// Explorer writes an attached entity's place relative to the local player. Until it has, the bone's resting place.
function boneAt(current: Play, tentacle: Tentacle): Vector3 {
  const written = Transform.getOrNull(tentacle.anchor)?.position
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (written && me && (written.x !== 0 || written.y !== 0 || written.z !== 0)) {
    return Vector3.create(me.x + written.x - current.origin.x, me.y + written.y - current.origin.y, me.z + written.z - current.origin.z)
  }
  const rest = tentacle.plan.rest
  const forward = current.facing
  return Vector3.create(forward.z * rest.x + forward.x * rest.z, rest.y, -forward.x * rest.x + forward.z * rest.z)
}

// Shows a chain along `pointAt` (u from 0 at the base to 1 at the tip) up to `growth`, the newest segment partly
// grown, each segment stretched between its two path points and overlapping its neighbours; `widthAt` gives its
// thickness along it.
function placeChain(segments: Entity[], pointAt: (u: number) => Vector3, growth: number, widthAt: (u: number) => number): void {
  const n = segments.length
  let from = pointAt(0)
  for (let j = 0; j < n; j++) {
    const u0 = j / n
    const u1 = (j + 1) / n
    const next = pointAt(u1)
    const entity = segments[j]
    if (growth <= u0) {
      hide(entity)
      from = next
      continue
    }
    const end = Vector3.lerp(from, next, Math.min(1, (growth - u0) / (u1 - u0)))
    const direction = Vector3.subtract(end, from)
    const length = Vector3.length(direction)
    const width = widthAt((u0 + u1) / 2)
    const transform = Transform.getMutable(entity)
    transform.position = Vector3.lerp(from, end, 0.5)
    if (length > 0.001) transform.rotation = Quaternion.fromToRotation(Vector3.Forward(), direction)
    transform.scale = Vector3.create(width, width, length * 1.6 + width * 0.4)
    from = next
  }
}

// A tentacle at `t`: before its time, nothing; then it whips out of the rim toward its bone, catches it, pulls taut
// and holds, writhing less, while swells of matter run up it into the host, faster toward the reveal.
function placeTentacle(current: Play, tentacle: Tentacle, t: number): void {
  const plan = tentacle.plan
  if (t < plan.from) return
  const target = boneAt(current, tentacle)
  if (!tentacle.base) {
    // Its place on the rim: on the bone's own side of the host, or behind the host, turned round by `turn`.
    const flat = Math.sqrt(target.x * target.x + target.z * target.z)
    const forward = current.facing
    let x = plan.behind || flat < 0.12 ? -forward.x : target.x / flat
    let z = plan.behind || flat < 0.12 ? -forward.z : target.z / flat
    const cos = Math.cos(plan.turn)
    const sin = Math.sin(plan.turn)
    ;[x, z] = [x * cos - z * sin, x * sin + z * cos]
    tentacle.base = Vector3.create(x * FX.poolRadius * 0.85, 0.03, z * FX.poolRadius * 0.85)
  }
  const base = tentacle.base
  const sinceCatch = t - plan.from - plan.shoot
  const taut = smooth(sinceCatch / 0.3)
  const growth = easeOut((t - plan.from) / plan.shoot)
  // The path: a curve from the rim up and over to the bone, flatter once it pulls; the one from behind goes over
  // the bone and comes down on it.
  const lift = plan.arch * (1 - 0.5 * taut)
  const out = Math.sqrt(base.x * base.x + base.z * base.z) || 1
  const swell = 0.35 * (1 - taut)
  const control = plan.behind
    ? Vector3.create(target.x + (base.x / out) * 0.55, target.y + lift, target.z + (base.z / out) * 0.55)
    : Vector3.create((base.x + target.x) / 2 + (base.x / out) * swell, (base.y + target.y) / 2 + lift, (base.z + target.z) / 2 + (base.z / out) * swell)
  // Across the path, to writhe along.
  const along = Vector3.subtract(target, base)
  const side = Vector3.normalize(Vector3.create(-along.z, 0, along.x))
  const writhe = 0.07 * (1 - 0.65 * taut)
  const pointAt = (u: number): Vector3 => {
    const a = 1 - u
    const wave = writhe * Math.sin(t * 9 + tentacle.phase + u * 7) * Math.sin(Math.PI * u)
    return Vector3.create(
      a * a * base.x + 2 * a * u * control.x + u * u * target.x + side.x * wave,
      a * a * base.y + 2 * a * u * control.y + u * u * target.y,
      a * a * base.z + 2 * a * u * control.z + u * u * target.z + side.z * wave
    )
  }
  // The swell that runs up it once it holds, and the thickening as everything joins.
  const rate = FX.grip.swellFrom + (FX.grip.swellTo - FX.grip.swellFrom) * clamp01(t / FX.revealAt)
  const front = sinceCatch > 0 ? ((sinceCatch * rate) % 1.3) - 0.15 : -1
  const join = 1 + FX.grip.joinGrow * 0.7 * smooth((t - FX.grip.joinFrom) / (FX.revealAt - FX.grip.joinFrom))
  const widthAt = (u: number): number => {
    const bulge = front >= -0.15 ? 0.7 * Math.exp(-Math.pow((u - front) / 0.09, 2)) : 0
    return (plan.thick + (plan.thin - plan.thick) * u) * (1 + bulge) * join
  }
  placeChain(tentacle.segments, pointAt, growth, widthAt)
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
  removeGrip(current)
  for (const entity of [parts.flash, parts.burstFlash, parts.wave, parts.burstWave, parts.pool, parts.rim]) hide(entity)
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
    revealed: false,
    cleared: false,
    emitters: { impact: impactSparks(built.root), motes: null, burst: [] },
    grip: null
  }
  const avatarId = hostAvatarId(host)
  if (avatarId) play.grip = buildGrip(avatarId, built.root)
  else console.log(`[CLIENT] possession: no avatar found for ${host}, no grip`)
  Transform.getMutable(built.root).position = pose.position
  const light = LightSource.getMutable(built.light)
  light.active = true
  light.intensity = FX.light.burst * 0.5
  // The possession's own sound, on this scene's clock (it played at the rush's start until 30 Nov, seconds before).
  playSfx(SFX.switch, 0.9, 4800)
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

// The reveal's beat (POSSESSION_FX.reveal): while the new boss roars, its body throws its spikes out (mimic.ts,
// computer-mimic.ts), and from the card's moment a card on the screen names it (hud.tsx).
export function possessionRoar(): boolean {
  detect()
  if (!play) return false
  const t = elapsed(play) - FX.revealAt - FX.reveal.roarAt
  return t >= 0 && t < FX.reveal.roarSeconds
}

export function possessionCard(): { host: string; seconds: number } | null {
  detect()
  if (!play) return null
  const t = elapsed(play) - FX.revealAt - FX.reveal.cardFrom
  // It stays a moment into the final.
  return t >= 0 && elapsed(play) < SWITCH_SECONDS + 1.4 ? { host: play.host, seconds: t } : null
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

// The light under the host: the impact's flash, then a heart beating faster and faster up to the reveal, then the
// burst dying away.
function lightAt(t: number): number {
  let intensity = 0
  if (t < FX.flashSeconds) intensity = FX.light.burst * 0.5 * (1 - t / FX.flashSeconds)
  if (t >= FX.motesFrom && t < FX.revealAt) {
    const u = (t - FX.motesFrom) / (FX.revealAt - FX.motesFrom)
    // The beat's phase, its rate rising from heart.from to heart.to beats a second.
    const beats = FX.heart.from * (t - FX.motesFrom) + ((FX.heart.to - FX.heart.from) * (t - FX.motesFrom) * u) / 2
    const beat = Math.pow(Math.max(0, Math.sin(beats * Math.PI * 2)), 4)
    intensity = Math.max(intensity, FX.light.intensity * (0.15 + 0.85 * smooth(u)) * (0.3 + 0.7 * beat))
  }
  if (t >= FX.revealAt) intensity = FX.light.burst * Math.max(0, 1 - (t - FX.revealAt) / 0.6)
  // The roar: a second, shorter burst.
  const roar = t - FX.revealAt - FX.reveal.roarAt
  if (roar >= 0) intensity = Math.max(intensity, FX.light.burst * 0.7 * Math.max(0, 1 - roar / 0.5))
  // The hold on the new boss: a glow stays under it, beating slowly, so its black body reads against the base until
  // the shot ends (filmed without it, 30 Nov: a black shape in a dark corridor once the bursts had died).
  if (t >= FX.revealAt) {
    const left = Math.max(0, Math.min(1, (SWITCH_SECONDS + 0.3 - t) / 0.5))
    const beat = 0.75 + 0.25 * Math.sin((t - FX.revealAt) * Math.PI * 2 * 1.4)
    intensity = Math.max(intensity, FX.light.intensity * FX.reveal.glow * beat * left)
  }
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
  // The impact's wave; the same sprite runs out again, wider, when the new boss roars.
  const roar = t - FX.revealAt - FX.reveal.roarAt
  if (roar >= 0) waveAt(parts.wave, roar / (FX.waveSeconds * 1.3), FX.burstWaveRadius * 1.25)
  else waveAt(parts.wave, t / FX.waveSeconds, FX.waveRadius)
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

  if (t >= FX.motesFrom && current.emitters.motes === null && t < FX.grip.joinFrom) {
    current.emitters.motes = risingMotes(parts.root)
  }
  if (current.emitters.motes !== null && t >= FX.grip.joinFrom + 0.1) {
    const motes = ParticleSystem.getMutableOrNull(current.emitters.motes)
    if (motes) motes.active = false
  }

  if (!current.revealed && t < FX.revealAt && current.grip) {
    // The tentacles catch the host and hold, and the matter takes the head.
    for (const tentacle of current.grip.tentacles) placeTentacle(current, tentacle, t)
    for (const clot of current.grip.clots) {
      const size = clotScale(clot, t)
      Transform.getMutable(clot.entity).scale = Vector3.create(size, size, size)
    }
  }

  if (!current.revealed && t >= FX.revealAt) {
    current.revealed = true
    removeGrip(current)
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
