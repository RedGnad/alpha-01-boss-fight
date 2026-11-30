import { Billboard, BillboardMode, engine, Entity, LightSource, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { SHOT_FEEL } from '../shared/config'
import { getMyAddress } from './state'
import { getGunGrip, gripRotation } from './weapons-view'

// What a Shooter's round looks like, after the founder's Rob a Base (SHOT_FEEL): a star flash at the muzzle, the gun
// kicking up and settling, a bolt that flies from the muzzle to where the reticle points, and a burst where it lands.
// Drawn by the shooter's own client. Small pools of entities are reused and parked out of sight between rounds.
// Docs: 3d-content-essentials/entity-positioning (parenting, attach to an avatar), advanced-rendering (textures with
// alpha, emissive), 3d-content-essentials/billboards (the sprites face the camera).

type Bolt = { entity: Entity; sheath: Entity; trail: Entity; trailAt: number; origin: Vector3; dir: Vector3; rot: Quaternion; at: number; end: number; speed: number; width: number; length: number; heavy: boolean; impact: number; tint: Color3 }
type Puff = { entity: Entity; at: number; size: number; tint: string }

const BOLT_POOL = 12
const PUFF_POOL = 10
const SPARK_POOL = 40
const RING_POOL = 5
const PARKED = Vector3.create(0, -60, 0)
const BOLT_COLOR = Color3.create(1, 0.85, 0.45)
const HEAVY_COLOR = Color3.create(1, 0.3, 0.1)
const HIT_COLOR = Color3.create(1, 0.91, 0.66)
const WALL_COLOR = Color3.create(0.75, 0.78, 0.85)

const bolts: Bolt[] = []
let nextBolt = 0
const puffs: Puff[] = []
let nextPuff = 0
// The flash rides the local player's gun grip; it is rebuilt when the gun is.
let flash: Entity | null = null
let flashParts: Entity[] = []
let flashGrip: Entity | null = null
let flashScale = 0
let flashPeak = 0
let recoil = 0
// The charged shot gathering at the muzzle: how far along it is (0 to 1), -1 when none; its motes ride the grip.
let charge = -1
let motes: Entity[] = []
// Sparks thrown back from where a round lands, and the ring it leaves on a body.
type Spark = { entity: Entity; from: Vector3; dir: Vector3; at: number; size: number; tint: string }
const sparks: Spark[] = []
let nextSpark = 0
type Ring = { entity: Entity; at: number; tint: string }
const rings: Ring[] = []
let nextRing = 0
// The light a round throws as it leaves the muzzle.
let muzzleLight: Entity | null = null
let muzzleLitAt = 0
let muzzlePower = 0
// The ring where a charged shot lands.
let shock: { entity: Entity; at: number } | null = null

function ensurePools(): void {
  if (bolts.length > 0) return
  for (let i = 0; i < BOLT_POOL; i++) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: PARKED, scale: Vector3.Zero() })
    MeshRenderer.setBox(entity)
    coreMaterial(entity)
    const sheath = engine.addEntity()
    Transform.create(sheath, { position: PARKED, scale: Vector3.Zero() })
    MeshRenderer.setCylinder(sheath)
    const trail = engine.addEntity()
    Transform.create(trail, { position: PARKED, scale: Vector3.Zero() })
    MeshRenderer.setBox(trail)
    sheathMaterial(sheath, trail, BOLT_COLOR)
    bolts.push({ entity, sheath, trail, trailAt: 0, origin: PARKED, dir: Vector3.Forward(), rot: Quaternion.Identity(), at: 0, end: 0, speed: SHOT_FEEL.tracerSpeed, width: 0, length: SHOT_FEEL.tracerLength, heavy: false, impact: 0, tint: BOLT_COLOR })
  }
  for (let i = 0; i < PUFF_POOL; i++) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: PARKED, scale: Vector3.Zero() })
    MeshRenderer.setPlane(entity)
    Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
    puffs.push({ entity, at: 0, size: 0, tint: '' })
  }
}

// The core of a bolt, white-hot whatever the weapon.
function coreMaterial(entity: Entity): void {
  Material.setPbrMaterial(entity, { albedoColor: Color4.White(), emissiveColor: Color3.create(1, 0.97, 0.9), emissiveIntensity: 7, castShadows: false })
}

// The sheath round it and the line it leaves, in the weapon's colour.
function sheathMaterial(sheath: Entity, trail: Entity, color: Color3): void {
  const glow = { emissiveColor: color, transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND, castShadows: false, metallic: 0, roughness: 1 }
  Material.setPbrMaterial(sheath, { ...glow, albedoColor: Color4.create(color.r, color.g, color.b, 0.4), emissiveIntensity: 3.5 })
  Material.setPbrMaterial(trail, { ...glow, albedoColor: Color4.create(color.r, color.g, color.b, 0.7), emissiveIntensity: 4 })
}

// Sparks thrown back toward the shooter from where a round lands.
function throwSparks(at: Vector3, back: Vector3, color: Color3, count: number): void {
  const tint = `${color.r},${color.g},${color.b}`
  for (let i = 0; i < count; i++) {
    if (sparks.length < SPARK_POOL) {
      const entity = engine.addEntity()
      Transform.create(entity, { position: PARKED, scale: Vector3.Zero() })
      MeshRenderer.setBox(entity)
      sparks.push({ entity, from: PARKED, dir: Vector3.Up(), at: 0, size: 1, tint: '' })
    }
    const spark = sparks[nextSpark % sparks.length]
    nextSpark = (nextSpark + 1) % SPARK_POOL
    if (spark.tint !== tint) {
      spark.tint = tint
      Material.setPbrMaterial(spark.entity, { albedoColor: Color4.create(color.r, color.g, color.b, 1), emissiveColor: color, emissiveIntensity: 5, castShadows: false })
    }
    const wild = () => (Math.random() * 2 - 1) * 1.1
    spark.dir = Vector3.normalize(Vector3.create(back.x * 0.6 + wild(), back.y * 0.6 + Math.abs(wild()) * 0.8, back.z * 0.6 + wild()))
    spark.from = at
    spark.at = Date.now()
    spark.size = 0.6 + Math.random() * 0.7
  }
}

// A ring facing the camera where a round lands on a body.
function ringAt(at: Vector3, color: Color3): void {
  if (rings.length < RING_POOL) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: PARKED, scale: Vector3.Zero() })
    MeshRenderer.setPlane(entity)
    Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
    rings.push({ entity, at: 0, tint: '' })
  }
  const ring = rings[nextRing % rings.length]
  nextRing = (nextRing + 1) % RING_POOL
  const tint = `${color.r},${color.g},${color.b}`
  if (ring.tint !== tint) {
    ring.tint = tint
    Material.setPbrMaterial(ring.entity, {
      texture: Material.Texture.Common({ src: SHOT_FEEL.shockTexture }),
      emissiveTexture: Material.Texture.Common({ src: SHOT_FEEL.shockTexture }),
      albedoColor: Color4.create(color.r, color.g, color.b, 1),
      emissiveColor: color,
      emissiveIntensity: 4,
      metallic: 0,
      roughness: 1,
      specularIntensity: 0,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      castShadows: false
    })
  }
  ring.at = Date.now()
  Transform.getMutable(ring.entity).position = at
}

function lightMuzzle(at: Vector3, color: Color3, heavy: boolean): void {
  if (muzzleLight === null) {
    muzzleLight = engine.addEntity()
    Transform.create(muzzleLight, { position: at })
    LightSource.create(muzzleLight, { type: LightSource.Type.Point({}), color, intensity: 0, range: SHOT_FEEL.light.range })
  }
  Transform.getMutable(muzzleLight).position = at
  LightSource.getMutable(muzzleLight).color = color
  muzzlePower = heavy ? SHOT_FEEL.light.heavy : SHOT_FEEL.light.intensity
  muzzleLitAt = Date.now()
}

// The star: two quads facing the camera, the second smaller and turned, so it has body (Rob a Base's flash).
function ensureFlash(): void {
  const grip = getGunGrip(getMyAddress())
  if (grip === flashGrip) return
  if (flash !== null) {
    for (const part of flashParts) engine.removeEntity(part)
    for (const mote of motes) engine.removeEntity(mote)
    engine.removeEntity(flash)
  }
  flash = null
  flashParts = []
  motes = []
  flashGrip = grip
  if (grip === null) return
  const muzzle = SHOT_FEEL.muzzle
  flash = engine.addEntity()
  Transform.create(flash, { parent: grip, position: Vector3.create(muzzle.x, muzzle.y, muzzle.z), scale: Vector3.Zero() })
  Billboard.create(flash, { billboardMode: BillboardMode.BM_ALL })
  const petals: [number, number, number][] = [
    [0, 1, 3.6],
    [45, 0.62, 2.6]
  ]
  petals.forEach(([roll, size, glow], i) => {
    const quad = engine.addEntity()
    Transform.create(quad, {
      parent: flash as Entity,
      position: Vector3.create(0, 0, 0.015 * i),
      rotation: Quaternion.fromEulerDegrees(0, 0, roll),
      scale: Vector3.create(size, size, 1)
    })
    MeshRenderer.setPlane(quad)
    Material.setPbrMaterial(quad, {
      texture: Material.Texture.Common({ src: SHOT_FEEL.flashTexture }),
      emissiveTexture: Material.Texture.Common({ src: SHOT_FEEL.flashTexture }),
      albedoColor: Color4.White(),
      emissiveColor: Color3.White(),
      emissiveIntensity: glow,
      metallic: 0,
      roughness: 1,
      specularIntensity: 0,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      castShadows: false
    })
    flashParts.push(quad)
  })
}

// The charged shot gathers (SHOT_FEEL.charge): `progress` from 0 to 1 while it charges, null when it fires or is
// called off.
export function setCharge(progress: number | null): void {
  charge = progress === null ? -1 : Math.max(0, Math.min(1, progress))
}

function ensureMotes(): void {
  if (motes.length > 0 || flashGrip === null) return
  const muzzle = SHOT_FEEL.muzzle
  for (let i = 0; i < 3; i++) {
    const mote = engine.addEntity()
    Transform.create(mote, { parent: flashGrip, position: Vector3.create(muzzle.x, muzzle.y, muzzle.z), scale: Vector3.Zero() })
    MeshRenderer.setSphere(mote)
    Material.setPbrMaterial(mote, { albedoColor: Color4.create(1, 0.6, 0.3, 1), emissiveColor: Color3.create(1, 0.55, 0.2), emissiveIntensity: 6, castShadows: false })
    motes.push(mote)
  }
}

// The round leaves the gun: the flash lights (a new size each time) and the gun kicks.
export function muzzleFlash(heavy: boolean): void {
  ensureFlash()
  flashPeak = SHOT_FEEL.flashPeak * (heavy ? 1.6 : 1) * (0.85 + Math.random() * 0.3)
  flashScale = flashPeak
  if (flash !== null) Transform.getMutable(flash).scale = Vector3.create(flashScale, flashScale, flashScale)
  recoil = heavy ? 1.5 : 1
}

// The bolt flies from `from` to `to`; `onTarget` bursts it on the mimic, otherwise a small puff on the wall.
// `color`: another tint than the Shooter's rounds (the Medic's pistol, green).
export function launchBolt(from: Vector3, to: Vector3, onTarget: boolean, heavy: boolean, color?: Color3): void {
  ensurePools()
  const line = Vector3.subtract(to, from)
  const end = Vector3.length(line)
  if (end < 0.05) return
  const bolt = bolts[nextBolt]
  nextBolt = (nextBolt + 1) % bolts.length
  const tint = color ?? (heavy ? HEAVY_COLOR : BOLT_COLOR)
  if (bolt.tint !== tint) sheathMaterial(bolt.sheath, bolt.trail, tint)
  bolt.tint = tint
  bolt.origin = from
  bolt.dir = Vector3.scale(line, 1 / end)
  bolt.rot = Quaternion.fromLookAt(from, to)
  bolt.at = Date.now()
  bolt.end = end
  bolt.speed = color ? SHOT_FEEL.tracerSpeed : SHOT_FEEL.rifleSpeed
  bolt.width = heavy ? SHOT_FEEL.heavyWidth : SHOT_FEEL.tracerWidth
  bolt.length = heavy ? SHOT_FEEL.heavyLength : SHOT_FEEL.tracerLength
  bolt.heavy = heavy && onTarget
  bolt.trailAt = 0
  lightMuzzle(from, tint, heavy)
  bolt.impact = onTarget ? SHOT_FEEL.impactSize * (heavy ? 1.6 : 1) : SHOT_FEEL.wallImpactSize
  placeBolt(bolt, Math.min(SHOT_FEEL.tracerHeadStart, end))
}

function placeBolt(bolt: Bolt, head: number): void {
  const tail = Math.max(0, head - bolt.length)
  const mid = (head + tail) / 2
  const transform = Transform.getMutable(bolt.entity)
  transform.position = Vector3.add(bolt.origin, Vector3.scale(bolt.dir, mid))
  transform.rotation = bolt.rot
  const length = Math.max(0.01, head - tail)
  transform.scale = Vector3.create(bolt.width, bolt.width, length)
  // The sheath, a cylinder along its own Y, a little shorter than the core so the tips are white.
  const sheath = Transform.getMutable(bolt.sheath)
  sheath.position = transform.position
  sheath.rotation = Quaternion.multiply(bolt.rot, Quaternion.fromEulerDegrees(90, 0, 0))
  sheath.scale = Vector3.create(bolt.width * SHOT_FEEL.sheath, length * 0.94, bolt.width * SHOT_FEEL.sheath)
  // The line of light behind it, from the muzzle to its tail.
  placeTrail(bolt, tail, 1)
}

function placeTrail(bolt: Bolt, length: number, share: number): void {
  const trail = Transform.getMutable(bolt.trail)
  const width = SHOT_FEEL.trailWidth * (bolt.width / SHOT_FEEL.tracerWidth) * share
  trail.position = Vector3.add(bolt.origin, Vector3.scale(bolt.dir, length / 2))
  trail.rotation = bolt.rot
  trail.scale = Vector3.create(width, width, Math.max(0.01, length))
}

function park(entity: Entity): void {
  const transform = Transform.getMutable(entity)
  transform.position = PARKED
  transform.scale = Vector3.Zero()
}

function burst(at: Vector3, size: number, color: Color3): void {
  const puff = puffs[nextPuff]
  nextPuff = (nextPuff + 1) % puffs.length
  const tint = `${color.r},${color.g},${color.b}`
  if (puff.tint !== tint) {
    puff.tint = tint
    Material.setPbrMaterial(puff.entity, {
      texture: Material.Texture.Common({ src: SHOT_FEEL.impactTexture }),
      emissiveTexture: Material.Texture.Common({ src: SHOT_FEEL.impactTexture }),
      albedoColor: Color4.create(color.r, color.g, color.b, 1),
      emissiveColor: color,
      emissiveIntensity: 2.2,
      metallic: 0,
      roughness: 1,
      specularIntensity: 0,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_TEST,
      alphaTest: 0.5,
      castShadows: false
    })
  }
  puff.at = Date.now()
  puff.size = size
  const transform = Transform.getMutable(puff.entity)
  transform.position = at
  transform.scale = Vector3.create(0.2, 0.2, 1)
}

// A burst where a blow lands that is no round: the baton's (hit-feedback.ts).
export function impactBurst(at: Vector3, size: number, color: Color3): void {
  ensurePools()
  burst(at, size, color)
}

// A ring running out from where the charged shot landed.
function shockAt(at: Vector3): void {
  if (shock === null) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: PARKED, scale: Vector3.Zero() })
    MeshRenderer.setPlane(entity)
    Billboard.create(entity, { billboardMode: BillboardMode.BM_ALL })
    Material.setPbrMaterial(entity, {
      texture: Material.Texture.Common({ src: SHOT_FEEL.shockTexture }),
      emissiveTexture: Material.Texture.Common({ src: SHOT_FEEL.shockTexture }),
      albedoColor: Color4.create(HEAVY_COLOR.r, HEAVY_COLOR.g, HEAVY_COLOR.b, 1),
      emissiveColor: HEAVY_COLOR,
      emissiveIntensity: 4,
      metallic: 0,
      roughness: 1,
      specularIntensity: 0,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      castShadows: false
    })
    shock = { entity, at: 0 }
  }
  shock.at = Date.now()
  Transform.getMutable(shock.entity).position = at
}

export function shotFxSystem(dt: number): void {
  const now = Date.now()

  // The charge at the muzzle: the star grows and turns, the motes spiral in; all gone when it fires.
  if (charge >= 0) {
    ensureFlash()
    ensureMotes()
    const c = SHOT_FEEL.charge
    if (flash !== null) {
      const size = c.from + (c.to - c.from) * charge + Math.sin(now / 25) * 0.03
      Transform.getMutable(flash).scale = Vector3.create(size, size, size)
      flashParts.forEach((quad, i) => {
        Transform.getMutable(quad).rotation = Quaternion.fromEulerDegrees(0, 0, i * 45 + (now * (0.25 + charge * 0.7) * (i === 0 ? 1 : -1.3)) % 360)
      })
    }
    const muzzle = SHOT_FEEL.muzzle
    motes.forEach((mote, i) => {
      const angle = now / (110 - charge * 60) + (i * Math.PI * 2) / 3
      const radius = c.motes * (1 - charge) + 0.04
      const transform = Transform.getMutable(mote)
      transform.position = Vector3.create(muzzle.x + Math.cos(angle) * radius, muzzle.y + Math.sin(angle) * radius, muzzle.z)
      const size = 0.03 + charge * 0.03
      transform.scale = Vector3.create(size, size, size)
    })
  } else if (motes.length > 0 && Transform.get(motes[0]).scale.x > 0) {
    for (const mote of motes) Transform.getMutable(mote).scale = Vector3.Zero()
    if (flash !== null && flashScale <= 0) Transform.getMutable(flash).scale = Vector3.Zero()
  }

  if (shock !== null && shock.at > 0) {
    const age = now - shock.at
    const transform = Transform.getMutable(shock.entity)
    if (age >= SHOT_FEEL.shockMs) {
      shock.at = 0
      transform.position = PARKED
      transform.scale = Vector3.Zero()
    } else {
      const k = age / SHOT_FEEL.shockMs
      const size = 0.4 + (SHOT_FEEL.shockSize - 0.4) * (1 - (1 - k) * (1 - k))
      transform.scale = Vector3.create(size, size, 1)
    }
  }

  if (flashScale > 0 && flash !== null) {
    flashScale = Math.max(0, flashScale - (dt * 1000 * flashPeak) / SHOT_FEEL.flashLifeMs)
    Transform.getMutable(flash).scale = Vector3.create(flashScale, flashScale, flashScale)
  }

  if (recoil > 0) {
    recoil = Math.max(0, recoil - dt * SHOT_FEEL.recoilPerSecond)
    const grip = getGunGrip(getMyAddress())
    if (grip !== null) {
      Transform.getMutable(grip).rotation = Quaternion.multiply(gripRotation(), Quaternion.fromEulerDegrees(-recoil * SHOT_FEEL.recoilDeg, 0, 0))
    }
  }

  if (muzzleLight !== null && muzzleLitAt > 0) {
    const k = (now - muzzleLitAt) / SHOT_FEEL.light.ms
    LightSource.getMutable(muzzleLight).intensity = muzzlePower * Math.max(0, 1 - k)
    if (k >= 1) muzzleLitAt = 0
  }

  for (const spark of sparks) {
    if (spark.at === 0) continue
    const k = (now - spark.at) / SHOT_FEEL.sparks.ms
    if (k >= 1) {
      spark.at = 0
      park(spark.entity)
      continue
    }
    const out = 1 - (1 - k) * (1 - k)
    const length = SHOT_FEEL.sparks.length * spark.size * (1 - k)
    const transform = Transform.getMutable(spark.entity)
    transform.position = Vector3.add(spark.from, Vector3.scale(spark.dir, SHOT_FEEL.sparks.reach * spark.size * out + length / 2))
    transform.rotation = Quaternion.fromLookAt(Vector3.Zero(), spark.dir)
    const width = SHOT_FEEL.sparks.width * (1 - k * 0.6)
    transform.scale = Vector3.create(width, width, Math.max(0.02, length))
  }

  for (const ring of rings) {
    if (ring.at === 0) continue
    const k = (now - ring.at) / SHOT_FEEL.ringMs
    if (k >= 1) {
      ring.at = 0
      park(ring.entity)
      continue
    }
    const size = SHOT_FEEL.ringSize * (0.25 + 0.75 * (1 - (1 - k) * (1 - k)))
    Transform.getMutable(ring.entity).scale = Vector3.create(size, size, 1)
  }

  for (const bolt of bolts) {
    // The line a landed bolt leaves thins out.
    if (bolt.trailAt > 0) {
      const k = (now - bolt.trailAt) / (bolt.width > SHOT_FEEL.tracerWidth ? SHOT_FEEL.heavyTrailMs : SHOT_FEEL.trailMs)
      if (k >= 1) {
        bolt.trailAt = 0
        park(bolt.trail)
      } else placeTrail(bolt, bolt.end, (1 - k) * (1 - k))
    }
    if (bolt.at === 0) continue
    const head = SHOT_FEEL.tracerHeadStart + ((now - bolt.at) / 1000) * bolt.speed
    if (head < bolt.end) {
      placeBolt(bolt, head)
      continue
    }
    bolt.at = 0
    bolt.trailAt = now
    park(bolt.entity)
    park(bolt.sheath)
    const at = Vector3.add(bolt.origin, Vector3.scale(bolt.dir, bolt.end))
    const onBody = bolt.impact >= SHOT_FEEL.impactSize
    burst(at, bolt.impact * (bolt.heavy ? 1.4 : 1), onBody ? HIT_COLOR : WALL_COLOR)
    throwSparks(at, Vector3.scale(bolt.dir, -1), bolt.tint, bolt.width > SHOT_FEEL.tracerWidth ? SHOT_FEEL.sparks.heavy : SHOT_FEEL.sparks.count)
    if (bolt.heavy) shockAt(at)
    else if (onBody) ringAt(at, bolt.tint)
  }

  for (const puff of puffs) {
    if (puff.at === 0) continue
    const age = now - puff.at
    const transform = Transform.getMutable(puff.entity)
    if (age >= SHOT_FEEL.impactLifeMs) {
      puff.at = 0
      transform.position = PARKED
      transform.scale = Vector3.Zero()
      continue
    }
    // Grows fast, ease-out, then holds until it goes.
    const k = Math.min(1, age / SHOT_FEEL.impactGrowMs)
    const size = 0.2 + (puff.size - 0.2) * (1 - (1 - k) * (1 - k))
    transform.scale = Vector3.create(size, size, 1)
  }
}
