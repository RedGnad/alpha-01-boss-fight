import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { AttackKind, BOSS_SCALE, HIT_FEEL, TELEGRAPH } from '../shared/config'
import { insideCircle, insideLine } from '../shared/geometry'
import { room } from '../shared/messages'
import { floorHeight, hasLineOfSight } from '../shared/ship-layout'
import { cancelMoveFx, scheduleMoveFx } from './boss-move-fx'
import { lockForOwnDash, performOwnDash } from './boss-controls'
import { startComputerMove, stopComputerMove } from './computer-mimic'
import { onBossMoveTelegraphed, startPossessedMove, stopPossessedMove } from './mimic'
import { kickRig } from './shoulder-camera'
import { getMatchState, getMimic, getMyAddress } from './state'
import { showToast } from './toast'

// Warned attacks (docs/state.md, page 2): a lit shape on the floor during the wind-up, a flash at impact.
// At impact this client checks its own avatar against the shape and reports a hit; the server validates the
// report. Each move has one answer: step aside (slam), jump (spin), leave the trail (dash). Walls stop a move:
// the server ends lines at walls, and a spin does not reach through a wall (line of sight from its centre).

type Telegraph = {
  id: number
  kind: AttackKind
  entity: Entity
  // What fills it, and what edges it (TELEGRAPH), gone at the impact.
  fill: Entity
  edges: Entity[]
  x: number
  z: number
  dirX: number
  dirZ: number
  length: number
  width: number
  radius: number
  createdAt: number
  hitAt: number
  activeUntil: number
  reported: boolean
  struck: boolean
  // The spin: whether this avatar stood in its ring at the impact, decided at the end of the jump window.
  inRingAtImpact: boolean
  // This client's own move as the boss: no self-hit, and its own dash moves its avatar.
  mine: boolean
}

const COLORS: Record<number, Color3> = {
  [AttackKind.Slam]: Color3.create(1, 0.12, 0.08),
  [AttackKind.Spin]: Color3.create(0.8, 0.2, 1),
  [AttackKind.Dash]: Color3.create(1, 0.6, 0.05)
}

// The one answer a shape does not show by itself: the ring is jumped. The slam's line and the dash's trail read
// without a word (founder, 26 Nov: "les textes qui disent d'esquiver les attaques du boss c'est clairement en trop.
// à part celle qui dit jump à la limite").
const HINTS: Record<number, string> = {
  [AttackKind.Spin]: 'Spin! Jump'
}

const AIRBORNE_MARGIN = 0.3
// The spin is jumped if the avatar is off the floor at any moment from JUMP_EARLY_MS before its impact to JUMP_LATE_MS
// after (founder, 24 Nov: "quand je sautais pour esquiver le spin je me faisais toucher quand même": the check ran every
// frame for 150 ms after the impact, so landing in that time, or leaving the floor a frame late, counted as a hit).
const JUMP_EARLY_MS = 200
const JUMP_LATE_MS = 150
let lastAirborneAt = 0

const telegraphs = new Map<number, Telegraph>()

// Whether the mimic is winding up an attack right now (every warned attack is the mimic's or the boss's): the moment
// the Bulwark's charge can stun it.
export function isMimicWindingUp(): boolean {
  const now = Date.now()
  for (const t of telegraphs.values()) if (now < t.hitAt) return true
  return false
}

function material(color: Color3, alpha: number, glow: number) {
  return {
    albedoColor: Color4.create(color.r, color.g, color.b, alpha),
    emissiveColor: color,
    emissiveIntensity: glow,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

function edgeColor(color: Color3): Color3 {
  const k = TELEGRAPH.edge.white
  return Color3.create(color.r + (1 - color.r) * k, color.g + (1 - color.g) * k, color.b + (1 - color.b) * k)
}

// The shape in three parts (TELEGRAPH in config.ts): a dim floor for where, a bright edge on the hit's exact limit, and
// a fill that grows from the attacker and reaches the edge as the blow lands, for when.
function createShape(t: Telegraph): void {
  const y = floorHeight(t.x, t.z) + 0.08
  const color = COLORS[t.kind] ?? Color3.Red()
  const { edge } = TELEGRAPH
  if (t.kind === AttackKind.Spin) {
    Transform.create(t.entity, { position: Vector3.create(t.x, y + 0.4, t.z), scale: Vector3.create(t.radius * 2, 0.04, t.radius * 2) })
    MeshRenderer.setCylinder(t.entity)
    Transform.create(t.fill, { position: Vector3.create(t.x, y + 0.414, t.z), scale: Vector3.create(0, 0.04, 0) })
    MeshRenderer.setCylinder(t.fill)
    const ring = engine.addEntity()
    const across = (t.radius * 2) / edge.ringShare
    Transform.create(ring, { position: Vector3.create(t.x, y + 0.45, t.z), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.create(across, across, 1) })
    MeshRenderer.setPlane(ring)
    const picture = Material.Texture.Common({ src: edge.ringTexture })
    Material.setPbrMaterial(ring, { ...material(edgeColor(color), 1, edge.glow), texture: picture, emissiveTexture: picture, metallic: 0, roughness: 1, specularIntensity: 0 })
    t.edges.push(ring)
  } else {
    const yaw = (Math.atan2(t.dirX, t.dirZ) * 180) / Math.PI
    const rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
    // `along` the line from its start, `aside` to its right, in metres.
    const place = (along: number, aside: number, up: number) =>
      Vector3.create(t.x + t.dirX * along + t.dirZ * aside, y + up, t.z + t.dirZ * along - t.dirX * aside)
    Transform.create(t.entity, { position: place(t.length / 2, 0, 0), rotation, scale: Vector3.create(t.width, 0.04, t.length) })
    MeshRenderer.setBox(t.entity)
    Transform.create(t.fill, { position: place(0, 0, 0.012), rotation, scale: Vector3.create(t.width, 0.04, 0) })
    MeshRenderer.setBox(t.fill)
    const line = (position: Vector3, width: number, length: number) => {
      const entity = engine.addEntity()
      Transform.create(entity, { position, rotation, scale: Vector3.create(width, 0.05, length) })
      MeshRenderer.setBox(entity)
      Material.setPbrMaterial(entity, material(edgeColor(color), 0.95, edge.glow))
      t.edges.push(entity)
    }
    const inner = (t.width - edge.width) / 2
    line(place(t.length / 2, inner, 0.02), edge.width, t.length)
    line(place(t.length / 2, -inner, 0.02), edge.width, t.length)
    line(place(t.length - edge.width / 2, 0, 0.02), t.width, edge.width)
  }
  Material.setPbrMaterial(t.entity, material(color, TELEGRAPH.floor.alpha, TELEGRAPH.floor.glow))
  Material.setPbrMaterial(t.fill, material(color, TELEGRAPH.fill.from, TELEGRAPH.fill.glow))
}

// The fill at `progress` of the wind-up (0 to 1).
function showFill(t: Telegraph, progress: number): void {
  const transform = Transform.getMutable(t.fill)
  if (t.kind === AttackKind.Spin) {
    transform.scale = Vector3.create(t.radius * 2 * progress, 0.04, t.radius * 2 * progress)
  } else {
    const length = t.length * progress
    transform.scale = Vector3.create(t.width, 0.04, length)
    transform.position = Vector3.create(t.x + t.dirX * (length / 2), transform.position.y, t.z + t.dirZ * (length / 2))
  }
  const { from, to, glow } = TELEGRAPH.fill
  Material.setPbrMaterial(t.fill, material(COLORS[t.kind] ?? Color3.Red(), from + (to - from) * progress, glow * (1 + progress)))
}

// The fill and the edges go at the impact: the flash is the whole shape's.
function removeParts(t: Telegraph): void {
  for (const entity of [t.fill, ...t.edges]) engine.removeEntity(entity)
  t.edges = []
}

function onTelegraph(data: {
  id: number
  kind: number
  x: number
  z: number
  dirX: number
  dirZ: number
  length: number
  width: number
  radius: number
  windupMs: number
  activeMs: number
  owner: string
}): void {
  const now = Date.now()
  const me = getMyAddress()
  const t: Telegraph = {
    id: data.id,
    kind: data.kind,
    entity: engine.addEntity(),
    fill: engine.addEntity(),
    edges: [],
    x: data.x,
    z: data.z,
    dirX: data.dirX,
    dirZ: data.dirZ,
    length: data.length,
    width: data.width,
    radius: data.radius,
    createdAt: now,
    hitAt: now + data.windupMs,
    activeUntil: now + data.windupMs + data.activeMs,
    reported: false,
    struck: false,
    inRingAtImpact: false,
    mine: data.owner !== '' && data.owner === me
  }
  createShape(t)
  telegraphs.set(t.id, t)
  // The mover's body delivers the blow (mimic-visual.ts, BodyMove) and the floor shows it land (boss-move-fx.ts): the
  // player-boss (owner: their address) or the computer mimic (owner: none), in the hunt and in the final.
  const reach = data.kind === AttackKind.Spin ? data.radius : data.length
  const byBoss = data.owner !== '' && data.owner === getMatchState()?.bossAddress
  if (byBoss) {
    onBossMoveTelegraphed(data.windupMs)
    startPossessedMove(data.id, data.kind, data.dirX, data.dirZ, reach, data.windupMs, data.activeMs)
  } else if (data.owner === '') {
    startComputerMove(data.id, data.kind, data.dirX, data.dirZ, reach, data.windupMs, data.activeMs)
  }
  const mimicScale = getMimic()?.state.scale ?? 1
  scheduleMoveFx({ ...data, kind: data.kind, bodyScale: byBoss ? BOSS_SCALE : mimicScale > 0 ? mimicScale : 1 })
  if (t.mine && t.kind === AttackKind.Dash) lockForOwnDash(t.hitAt, data.activeMs)
  if (!t.mine && HINTS[t.kind] && nearMe(t)) showToast(HINTS[t.kind], 1.5)
}

// Only warn players close enough to care.
function nearMe(t: Telegraph): boolean {
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!me) return false
  const reach = Math.max(t.length, t.radius) + 6
  return Math.abs(me.x - t.x) < reach && Math.abs(me.z - t.z) < reach
}

function remove(id: number): void {
  const t = telegraphs.get(id)
  if (!t) return
  engine.removeEntity(t.entity)
  if (!t.struck) removeParts(t)
  telegraphs.delete(id)
}

function isInside(t: Telegraph, position: Vector3): boolean {
  if (!hasLineOfSight(t.x, t.z, position.x, position.z)) return false
  // The spin's ring: whether the avatar jumped it is decided apart (telegraphSystem, JUMP_EARLY_MS).
  if (t.kind === AttackKind.Spin) return insideCircle(position.x, position.z, t.x, t.z, t.radius)
  return insideLine(position.x, position.z, t.x, t.z, t.dirX, t.dirZ, t.length, t.width)
}

function report(t: Telegraph): void {
  room.send('hitMe', { attackId: t.id }).catch((error) => console.error('[CLIENT] hitMe failed', error))
}

export function telegraphSystem(): void {
  const now = Date.now()
  const player = Transform.getOrNull(engine.PlayerEntity)
  // Leg height: a jump clears the spin.
  if (player && player.position.y > floorHeight(player.position.x, player.position.z) + AIRBORNE_MARGIN) lastAirborneAt = now

  for (const t of telegraphs.values()) {
    if (now < t.hitAt) {
      showFill(t, (now - t.createdAt) / Math.max(1, t.hitAt - t.createdAt))
      continue
    }

    if (!t.struck) {
      t.struck = true
      removeParts(t)
      Material.setPbrMaterial(t.entity, material(Color3.White(), 0.85, 4))
      // The blow shakes the camera of who delivers it and of who stands by it (the cameras the scene steers).
      if (t.mine || nearMe(t)) kickRig(0, t.mine ? HIT_FEEL.strikeShake : HIT_FEEL.nearStrikeShake)
      if (t.mine && t.kind === AttackKind.Dash) performOwnDash(t.x + t.dirX * t.length, t.z + t.dirZ * t.length)
      if (t.kind === AttackKind.Spin && player && !t.mine) t.inRingAtImpact = isInside(t, player.position)
    }

    if (t.kind === AttackKind.Spin) {
      // Decided once the jump window has passed: in the ring at the impact and never off the floor around it.
      if (!t.reported && t.inRingAtImpact && now >= t.hitAt + JUMP_LATE_MS) {
        t.reported = true
        if (lastAirborneAt < t.hitAt - JUMP_EARLY_MS) report(t)
      }
    } else if (player && !t.mine && !t.reported && now <= Math.max(t.activeUntil, t.hitAt + 150) && isInside(t, player.position)) {
      // Reported once, at impact or while a dash is still running along its trail.
      t.reported = true
      report(t)
    }

    if (now > Math.max(t.activeUntil, t.hitAt) + 300) remove(t.id)
  }
}

export function clearTelegraphs(): void {
  for (const id of Array.from(telegraphs.keys())) remove(id)
}

export function setupTelegraphs(): void {
  room.onMessage('telegraph', onTelegraph)
  room.onMessage('cancelAttack', (data) => {
    remove(data.id)
    cancelMoveFx(data.id)
    stopPossessedMove(data.id)
    stopComputerMove(data.id)
  })
}
