import {
  AudioSource,
  Billboard,
  BillboardMode,
  ColliderLayer,
  engine,
  Entity,
  GltfContainer,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  PBParticleSystem_SimulationSpace,
  Transform,
  Tween
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ConsoleState, Minion } from '../shared/components'
import { AID_FX, AID_LOOK, AID_REVEAL, AidKind, CONSOLE_AIDS, Phase, TURRET, TURRET_POSTS } from '../shared/config'
import { floorHeight, hasLineOfSight, REACTOR, REACTOR_HALL } from '../shared/ship-layout'
import { room } from '../shared/messages'
import { isMeBoss } from './boss-controls'
import { getComputerMimicPosition } from './computer-mimic'
import { playSfx, SFX } from './sounds'
import { findHeroPosition, findPlayerEntity, getConsoleState, getMatchState, getMyAddress, getMyPlayer, getPlayers, isActiveHero, isTeamBoosted } from './state'
import { showToast } from './toast'
import { shipEntities } from './ship-space'

// The consoles' aids (founder, 23 Nov: each changes how the round plays, each with strong, readable effects; AID_LOOK),
// drawn by each client from the synced console states and the server's fx:
// - the turrets (the generator hall's two in the ring, the bridge's two in the reactor): they rise out of the floor,
//   the head tracks its target, each shot flashes at the barrel that fired and draws a beam to its target;
// - the bridge's force field on the reactor's floor: it spreads over the room, a lattice of light turning, waves of
//   light running out to its rim, a hum;
// - the cargo hold's supplies: a green column on each hero healed; then, to the end of the round, an orange ring with
//   rising sparks at each standing hero's feet (and the boost in the HUD, hud.tsx).
// At the start of the final one line says which aids fight.

type Turret = {
  id: number
  x: number
  z: number
  base: Entity
  head: Entity
  flash: Entity
  risingSince: number
  shotAt: number
  shotTarget: string
  barrel: number
  sightAt: number
  seesMimic: boolean
  rotation: Quaternion
}
type Field = { root: Entity; floorSpin: Entity; floor: Entity; waves: Entity[]; bornAt: number }
type Aura = { root: Entity; ring: Entity; sparks: Entity | null }
type Column = { entity: Entity; address: string; bornAt: number }

const turrets = new Map<number, Turret>()
const beams: { entity: Entity; until: number }[] = []
const auras = new Map<string, Aura>()
const columns: Column[] = []
let field: Field | null = null
let fieldSound: Entity | null = null
let fieldSoundVolume = 0
let fieldSoundWritten = 0
// Aids whose console came online just now: their turrets rise and the field grows, instead of standing there at once.
const justOnline = new Set<number>()
// The final's line about the aids: when to show it (0 none), and the phase seen last, to catch the final's start.
let aidLineAt = 0
let lastPhase = -1
let lastFrameAt = 0

const T = AID_LOOK.turret
const F = AID_LOOK.field
const S = AID_LOOK.supply
const FIELD_COLOR = Color3.create(F.color.r, F.color.g, F.color.b)
const BOOST_COLOR = Color3.create(S.boostColor.r, S.boostColor.g, S.boostColor.b)

// Whether the console that drew this aid this round is online.
export function isAidOnline(aid: AidKind): boolean {
  for (const [, state] of shipEntities(ConsoleState)) if (state.aid === aid) return state.done
  return false
}

function smooth(x: number): number {
  const k = x < 0 ? 0 : x > 1 ? 1 : x
  return k * k * (3 - 2 * k)
}

function between(range: number[]): number {
  return range[0] + Math.random() * (range[1] - range[0])
}

function glowMaterial(entity: Entity, texture: string, color: Color3, alpha: number, intensity: number): void {
  Material.setPbrMaterial(entity, {
    texture: Material.Texture.Common({ src: texture }),
    emissiveTexture: Material.Texture.Common({ src: texture }),
    albedoColor: Color4.create(color.r, color.g, color.b, alpha),
    emissiveColor: color,
    emissiveIntensity: intensity,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
}

// Where the turrets, the beams and the sparks aim: a small mimic ("minion:<id>"), the boss's avatar, or the computer
// mimic's body.
function targetPoint(address: string): Vector3 | null {
  if (address.startsWith('minion:')) {
    const id = Number(address.slice('minion:'.length))
    for (const [entity, minion] of shipEntities(Minion, Transform)) {
      if (minion.minionId === id) return Vector3.add(Transform.get(entity).position, Vector3.create(0, 0.8, 0))
    }
    return null
  }
  if (address) {
    const entity = findPlayerEntity(address)
    const position = entity !== null ? Transform.getOrNull(entity)?.position : undefined
    return position ? Vector3.add(position, Vector3.create(0, 1.5, 0)) : null
  }
  const mimic = getComputerMimicPosition()
  return mimic ? Vector3.add(mimic, Vector3.create(0, 1.5, 0)) : null
}

// ---- Turrets ----

function homeYaw(turret: { x: number; z: number }): number {
  return (Math.atan2(REACTOR.x - turret.x, REACTOR.z - turret.z) * 180) / Math.PI
}

function buildTurret(post: { id: number; x: number; z: number }): Turret {
  const base = engine.addEntity()
  Transform.create(base, { position: Vector3.create(post.x, floorHeight(post.x, post.z), post.z) })
  GltfContainer.create(base, { src: T.base, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS })
  const rotation = Quaternion.fromEulerDegrees(0, homeYaw(post), 0)
  const head = engine.addEntity()
  Transform.create(head, { parent: base, position: Vector3.create(0, T.headHeight, 0), rotation })
  GltfContainer.create(head, { src: T.head, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  const flash = engine.addEntity()
  Transform.create(flash, { scale: Vector3.Zero() })
  MeshRenderer.setPlane(flash)
  Billboard.create(flash, { billboardMode: BillboardMode.BM_ALL })
  glowMaterial(flash, T.flashTexture, Color3.create(1, 0.85, 0.55), 1, 6)
  return { id: post.id, x: post.x, z: post.z, base, head, flash, risingSince: 0, shotAt: 0, shotTarget: '', barrel: 0, sightAt: 0, seesMimic: false, rotation }
}

function removeTurret(turret: Turret): void {
  engine.removeEntity(turret.flash)
  engine.removeEntity(turret.head)
  engine.removeEntity(turret.base)
}

function baseHeight(turret: Turret, now: number): number {
  const floor = floorHeight(turret.x, turret.z)
  if (turret.risingSince === 0) return floor
  const k = smooth((now - turret.risingSince) / (AID_REVEAL.riseSeconds * 1000))
  if (k >= 1) turret.risingSince = 0
  return floor - T.sink * (1 - k)
}

function headPosition(turret: Turret): Vector3 {
  const base = Transform.get(turret.base).position
  return Vector3.create(turret.x, base.y + T.headHeight, turret.z)
}

function muzzle(turret: Turret, rotation: Quaternion): Vector3 {
  const offset = T.muzzles[turret.barrel]
  return Vector3.add(headPosition(turret), Vector3.rotate(Vector3.create(offset.x, offset.y, offset.z), rotation))
}

function updateTurret(turret: Turret, now: number, dt: number, fighting: boolean, bossAddress: string): void {
  Transform.getMutable(turret.base).position = Vector3.create(turret.x, baseHeight(turret, now), turret.z)
  const from = headPosition(turret)
  let target: Vector3 | null = now - turret.shotAt < T.trackMs ? targetPoint(turret.shotTarget) : null
  if (!target && fighting) {
    const mimic = targetPoint(bossAddress)
    if (mimic && now >= turret.sightAt) {
      turret.sightAt = now + T.sightCheckMs
      turret.seesMimic = Math.hypot(mimic.x - turret.x, mimic.z - turret.z) <= TURRET.range && hasLineOfSight(turret.x, turret.z, mimic.x, mimic.z)
    }
    if (mimic && turret.seesMimic) target = mimic
  }
  const wanted = target
    ? Quaternion.fromLookAt(from, target)
    : Quaternion.fromEulerDegrees(0, homeYaw(turret) + T.scanDegrees * Math.sin(now / T.scanMs + turret.id * 1.7), 0)
  turret.rotation = Quaternion.slerp(turret.rotation, wanted, Math.min(1, dt * T.turnRate))
  Transform.getMutable(turret.head).rotation = turret.rotation
}

function beam(from: Vector3, to: Vector3): void {
  const length = Vector3.distance(from, to)
  if (length < 0.1) return
  const entity = engine.addEntity()
  Transform.create(entity, {
    position: Vector3.lerp(from, to, 0.5),
    rotation: Quaternion.fromLookAt(from, to),
    scale: Vector3.create(AID_FX.beamWidth, AID_FX.beamWidth, length)
  })
  MeshRenderer.setBox(entity)
  Material.setPbrMaterial(entity, { albedoColor: Color4.create(0.3, 0.9, 1, 1), emissiveColor: Color3.create(0.3, 0.9, 1), emissiveIntensity: 6 })
  beams.push({ entity, until: Date.now() + AID_FX.beamMs })
}

function fire(turret: Turret, address: string): void {
  const now = Date.now()
  turret.shotAt = now
  turret.shotTarget = address
  turret.barrel = 1 - turret.barrel
  const to = targetPoint(address)
  if (!to) return
  // The head snaps onto the target as it fires, so the beam leaves the barrel's mouth.
  turret.rotation = Quaternion.fromLookAt(headPosition(turret), to)
  Transform.getMutable(turret.head).rotation = turret.rotation
  const from = muzzle(turret, turret.rotation)
  beam(from, to)
  const flash = Transform.getMutable(turret.flash)
  flash.position = from
  flash.scale = Vector3.create(T.flashSize, T.flashSize, T.flashSize)
  beams.push({ entity: turret.flash, until: now + T.flashMs })
}

// The shot is heard by the boss it hits and by whoever stands near the turret.
function shotHeard(turret: Turret): boolean {
  if (isMeBoss()) return true
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  return me !== undefined && Vector3.distance(me, Vector3.create(turret.x, me.y, turret.z)) <= AID_FX.soundRange
}

// ---- The force field ----

// The field lies on the reactor's floor (founder, 24 Nov: the dome and the bolts were "trop, on voit rien... je parlais
// plutôt d'un truc au sol"): the lattice turning, waves of light running from the centre to the rim.
function flatPlane(parent: Entity, texture: string, size: number, alpha: number, glow: number): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.create(size, size, 1) })
  MeshRenderer.setPlane(entity)
  glowMaterial(entity, texture, FIELD_COLOR, alpha, glow)
  return entity
}

function buildField(grow: boolean, now: number): Field {
  const y = floorHeight(REACTOR_HALL.x, REACTOR_HALL.z)
  const root = engine.addEntity()
  Transform.create(root, { position: Vector3.create(REACTOR_HALL.x, y, REACTOR_HALL.z), scale: grow ? Vector3.create(0.01, 1, 0.01) : Vector3.One() })
  const floorSpin = engine.addEntity()
  Transform.create(floorSpin, { parent: root, position: Vector3.create(0, 0.05, 0) })
  Tween.setRotateContinuous(floorSpin, Quaternion.fromEulerDegrees(0, 90, 0), F.floorSpin)
  const floor = flatPlane(floorSpin, F.floorTexture, F.radius * 2, F.floorAlpha, F.floorGlow)
  const waves: Entity[] = []
  for (let i = 0; i < F.waves; i++) {
    const holder = engine.addEntity()
    Transform.create(holder, { parent: root, position: Vector3.create(0, 0.07 + 0.01 * i, 0), scale: Vector3.Zero() })
    flatPlane(holder, S.ringTexture, 1, 0.9, 3)
    waves.push(holder)
  }
  return { root, floorSpin, floor, waves, bornAt: grow ? now : 0 }
}

function removeField(): void {
  if (!field) return
  for (const holder of field.waves) removeEntityWithChildren(holder)
  engine.removeEntity(field.floor)
  engine.removeEntity(field.floorSpin)
  engine.removeEntity(field.root)
  field = null
}

function removeEntityWithChildren(entity: Entity): void {
  for (const [child, transform] of engine.getEntitiesWith(Transform)) if (transform.parent === entity) engine.removeEntity(child)
  engine.removeEntity(entity)
}

function updateField(current: Field, now: number): void {
  if (current.bornAt > 0) {
    const k = smooth((now - current.bornAt) / (AID_REVEAL.fieldGrowSeconds * 1000))
    const s = Math.max(0.01, k)
    Transform.getMutable(current.root).scale = Vector3.create(s, 1, s)
    if (k >= 1) current.bornAt = 0
  }
  // Each wave grows from the centre to the rim in waveMs, the next one half a period behind.
  current.waves.forEach((holder, i) => {
    const k = ((now / F.waveMs + i / current.waves.length) % 1 + 1) % 1
    const size = F.radius * 2 * k
    Transform.getMutable(holder).scale = Vector3.create(size, 1, size)
  })
}

function sourceOnCamera(): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent: engine.CameraEntity })
  return entity
}

// The hum, loud inside the reactor, fading out `soundFade` metres beyond its wall; silent when the field is off. It
// never jumps (founder, 24 Nov: nothing starts or stops dry): its volume moves toward where it should be at
// F.soundRamp a second.
function updateFieldSound(on: boolean, dt: number): void {
  let target = 0
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (on && me) {
    const beyond = Math.hypot(me.x - REACTOR_HALL.x, me.z - REACTOR_HALL.z) - F.radius
    target = F.soundVolume * Math.max(0, Math.min(1, 1 - beyond / F.soundFade))
  }
  const current = Math.max(0, fieldSoundVolume)
  const step = F.soundRamp * dt
  const volume = target > current ? Math.min(target, current + step) : Math.max(target, current - step)
  fieldSoundVolume = volume
  // The source is written when the volume moved enough, or reached silence.
  if (Math.abs(volume - fieldSoundWritten) < 0.01 && !(volume === 0 && fieldSoundWritten > 0)) return
  fieldSoundWritten = volume
  if (!fieldSound) fieldSound = sourceOnCamera()
  const source = AudioSource.getMutableOrNull(fieldSound)
  if (volume <= 0) {
    if (source) source.playing = false
    return
  }
  if (source && source.playing) source.volume = volume
  else AudioSource.createOrReplace(fieldSound, { audioClipUrl: F.sound, playing: true, loop: true, volume, global: true })
}

// ---- The supplies ----

function healColumn(address: string): void {
  const at = findHeroPosition(address)
  if (!at) return
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(at.x, floorHeight(at.x, at.z), at.z), scale: Vector3.create(1.3, 0.01, 1.3) })
  MeshRenderer.setCylinder(entity, 0.5, 0.35)
  columns.push({ entity, address, bornAt: Date.now() })
}

function updateColumns(now: number): void {
  for (let i = columns.length - 1; i >= 0; i--) {
    const column = columns[i]
    const k = (now - column.bornAt) / S.healMs
    if (k >= 1) {
      engine.removeEntity(column.entity)
      columns.splice(i, 1)
      continue
    }
    const at = findHeroPosition(column.address)
    const height = S.healHeight * smooth(k / 0.3)
    const transform = Transform.getMutable(column.entity)
    if (at) transform.position = Vector3.create(at.x, floorHeight(at.x, at.z) + height / 2, at.z)
    transform.scale = Vector3.create(1.3, Math.max(0.01, height), 1.3)
    const alpha = 0.55 * (1 - smooth((k - 0.4) / 0.6))
    const c = S.healColor
    Material.setPbrMaterial(column.entity, {
      albedoColor: Color4.create(c.r, c.g, c.b, alpha),
      emissiveColor: Color3.create(c.r, c.g, c.b),
      emissiveIntensity: 3 * alpha,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
    })
  }
}

function boostSparks(parent: Entity): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position: Vector3.create(0, 0.9, 0) })
  ParticleSystem.create(entity, {
    rate: 14,
    maxParticles: 20,
    lifetime: 1.1,
    gravity: -0.25,
    initialSize: { start: 0.08, end: 0.16 },
    sizeOverTime: { start: 1, end: 0.2 },
    initialVelocitySpeed: { start: 0.4, end: 1.2 },
    initialColor: { start: Color4.create(1, 0.78, 0.25, 1), end: Color4.create(1, 0.45, 0.05, 1) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: S.sparkTexture },
    shape: ParticleSystem.Shape.Box({ size: Vector3.create(0.9, 1.6, 0.9) }),
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })
  return entity
}

function buildAura(): Aura {
  const root = engine.addEntity()
  Transform.create(root, {})
  const ring = engine.addEntity()
  Transform.create(ring, { parent: root, position: Vector3.create(0, 0.06, 0), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.create(S.ringSize, S.ringSize, 1) })
  MeshRenderer.setPlane(ring)
  glowMaterial(ring, S.ringTexture, BOOST_COLOR, 0.95, 3)
  return { root, ring, sparks: null }
}

function removeAura(address: string): void {
  const aura = auras.get(address)
  if (!aura) return
  if (aura.sparks) engine.removeEntity(aura.sparks)
  engine.removeEntity(aura.ring)
  engine.removeEntity(aura.root)
  auras.delete(address)
}

// Once the supplies came, each standing hero wears the boost. The sparks pause during the switch, which has its own.
function updateAuras(now: number, phase: number, bossAddress: string): void {
  const on = isTeamBoosted() && (phase === Phase.Hunt || phase === Phase.Switch || phase === Phase.Final)
  const wearing = new Set<string>()
  if (on) {
    for (const player of getPlayers()) {
      if (player.classId === 0 || player.downed || player.dead || player.address === bossAddress) continue
      const at = findHeroPosition(player.address)
      if (!at) continue
      wearing.add(player.address)
      let aura = auras.get(player.address)
      if (!aura) {
        aura = buildAura()
        auras.set(player.address, aura)
      }
      const root = Transform.getMutable(aura.root)
      root.position = Vector3.create(at.x, floorHeight(at.x, at.z), at.z)
      root.rotation = Quaternion.fromEulerDegrees(0, ((now / 1000) * S.ringSpin) % 360, 0)
      const pulse = 1 + 0.08 * Math.sin(now / 160)
      Transform.getMutable(aura.ring).scale = Vector3.create(S.ringSize * pulse, S.ringSize * pulse, 1)
      if (phase === Phase.Switch && aura.sparks) {
        engine.removeEntity(aura.sparks)
        aura.sparks = null
      } else if (phase !== Phase.Switch && !aura.sparks) {
        aura.sparks = boostSparks(aura.root)
      }
    }
  }
  for (const address of Array.from(auras.keys())) if (!wearing.has(address)) removeAura(address)
}

// ---- The final's line ----

function aidLine(): string {
  const parts: string[] = []
  if (isAidOnline(AidKind.RingTurrets)) parts.push('the ring turrets')
  if (isAidOnline(AidKind.ReactorLock)) parts.push('the reactor turrets and the force field')
  if (isTeamBoosted()) parts.push('the supply boost')
  if (isMeBoss()) return parts.length > 0 ? `${parts.join(', ')} fight against you` : 'No console rebooted: no aid against you'
  const side = isActiveHero(getMyPlayer()) ? 'with you' : 'for the heroes'
  return parts.length > 0 ? `${parts.join(', ')} fight ${side}` : 'No console rebooted: no aid in this final'
}

export function setupAidsView(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'aidOnline') {
      const aid = getConsoleState(data.amount)?.aid
      if (aid === undefined) return
      // The fx and the synced state may come in either order: what is already built starts rising from now.
      if (aid === AidKind.Supply) return
      for (const post of TURRET_POSTS) {
        if (post.aid !== aid) continue
        const built = turrets.get(post.id)
        if (built) built.risingSince = Date.now()
      }
      if (aid === AidKind.ReactorLock && field) field.bornAt = Date.now()
      justOnline.add(aid)
      playSfx(SFX.entrance, 0.6)
      return
    }
    if (data.kind === 'supplied') {
      healColumn(data.address)
      playSfx(SFX.heal, data.address === getMyAddress() ? 0.9 : 0.35)
      return
    }
    if (data.kind !== 'turret') return
    const turret = turrets.get(data.amount)
    if (!turret) return
    fire(turret, data.address)
    if (shotHeard(turret)) playSfx(SFX.shot, AID_FX.soundVolume)
  })
}

export function aidsViewSystem(): void {
  const now = Date.now()
  const dt = lastFrameAt > 0 ? Math.min(0.1, (now - lastFrameAt) / 1000) : 0
  lastFrameAt = now
  for (let i = beams.length - 1; i >= 0; i--) {
    if (now < beams[i].until) continue
    // A muzzle flash is kept and hidden; a beam is removed.
    if (Array.from(turrets.values()).some((turret) => turret.flash === beams[i].entity)) Transform.getMutable(beams[i].entity).scale = Vector3.Zero()
    else engine.removeEntity(beams[i].entity)
    beams.splice(i, 1)
  }

  const match = getMatchState()
  const phase = match?.phase ?? -1
  const fighting = phase === Phase.Hunt || phase === Phase.Final
  const shown = fighting || phase === Phase.Switch
  const bossAddress = match?.bossAddress ?? ''
  if (phase !== Phase.Hunt) justOnline.clear()
  if (phase !== lastPhase) {
    aidLineAt = phase === Phase.Final ? now + AID_FX.lineDelayMs : 0
    lastPhase = phase
  }
  if (aidLineAt > 0 && now >= aidLineAt) {
    aidLineAt = 0
    showToast(aidLine(), AID_FX.lineSeconds)
  }

  for (const post of TURRET_POSTS) {
    const online = shown && isAidOnline(post.aid)
    let turret = turrets.get(post.id)
    if (online && !turret) {
      turret = buildTurret(post)
      if (justOnline.has(post.aid)) turret.risingSince = now
      turrets.set(post.id, turret)
    } else if (!online && turret) {
      removeTurret(turret)
      turrets.delete(post.id)
      turret = undefined
    }
    if (turret) updateTurret(turret, now, dt, fighting, bossAddress)
  }

  const fieldOn = shown && isAidOnline(AidKind.ReactorLock)
  if (fieldOn && !field) field = buildField(justOnline.has(AidKind.ReactorLock), now)
  else if (!fieldOn && field) removeField()
  if (field) updateField(field, now)
  updateFieldSound(fieldOn, dt)

  updateColumns(now)
  updateAuras(now, phase, bossAddress)
}
