import { ColliderLayer, engine, Entity, MainCamera, raycastSystem, RaycastQueryType, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { BotBody } from '../shared/components'
import { BOUNDS_MARGIN, CREATURE, Phase, SPECTATOR } from '../shared/config'
import { room } from '../shared/messages'
import { clampToShip, openSpotNear } from '../shared/ship-layout'
import { getComputerMimicPosition } from './computer-mimic'
import { setInputLock } from './input-lock'
import { releaseCamera } from './shoulder-camera'
import { displayName, findHeroPosition, findPlayerEntity, getMatchState, getMyAddress, getMyPlayer, getPlayers } from './state'
import { showToast } from './toast'
import { shipEntities, movePlayer } from './ship-space'

// The spectator mode (docs/state.md, founder, 21 Nov: Forsaken's model plus a choice). A player who joined during
// the match, and a dead hero, watch through a camera behind one character, with arrows from hero to hero and to the
// mimic; another player's own screen cannot be shown, so the camera films their character. A late joiner watching a
// computer ally that stands may take its place: the server hands them the ally's class, health and infection
// (bots.ts) and the player is moved where the ally stood (docs: interactivity/avatars/move-player).
// The camera is a VirtualCamera the scene moves every frame (camera-control skill), kept in open space along the
// line behind the watched character (openSpotNear, as the switch camera does), and pulled in short of the first
// collider between the character and the camera (a ray, as the shoulder camera does), so it never films through a
// pillar or a wall. It runs in the hunt and the final only: the entrance, the switch and the end have their own
// shots. The player stands still meanwhile.

export type SpectatorTarget = { key: string; name: string; bot: boolean; standing: boolean; mimic: boolean }

const MIMIC_KEY = 'mimic'

let camera: Entity | null = null
let cameraToRemove: Entity | null = null
// The ray's start, and how far the camera may go before the first collider (the answer arrives the next frame).
let probe: Entity | null = null
let clearance = Infinity
const WALL_MARGIN = 0.4
let watching = ''
let behind = Vector3.create(0, 0, -1)
let lastFocus: Vector3 | null = null
let seat: { address: string; position: Vector3 } | null = null

// Why this player watches: 'late' joined during the match, 'dead' died in it; null when they play.
export function spectatorReason(): 'late' | 'dead' | null {
  const match = getMatchState()
  if (!match || (match.phase !== Phase.Hunt && match.phase !== Phase.Final)) return null
  const me = getMyPlayer()
  if (!me || me.address === match.bossAddress) return null
  if (me.classId === ClassId.None) return 'late'
  return me.dead ? 'dead' : null
}

export function isSpectating(): boolean {
  return spectatorReason() !== null
}

// Who can be watched: every hero still in the fight (standing or down), then the mimic or the boss.
export function spectatorTargets(): SpectatorTarget[] {
  const match = getMatchState()
  const me = getMyAddress()
  const boss = match?.bossAddress ?? ''
  const list: SpectatorTarget[] = []
  for (const p of getPlayers()) {
    if (p.classId === ClassId.None || p.dead || p.address === boss || p.address === me) continue
    list.push({ key: p.address, name: displayName(p.address), bot: p.isBot, standing: !p.downed, mimic: false })
  }
  const final = match?.phase === Phase.Final
  if (boss) list.push({ key: boss, name: `The boss (${displayName(boss)})`, bot: false, standing: true, mimic: true })
  else if (getComputerMimicPosition()) list.push({ key: MIMIC_KEY, name: final ? 'The boss' : `The ${CREATURE.name}`, bot: false, standing: true, mimic: true })
  return list
}

export function getWatched(): SpectatorTarget | null {
  const list = spectatorTargets()
  return list.find((t) => t.key === watching) ?? list[0] ?? null
}

export function watchNext(step: number): void {
  const list = spectatorTargets()
  if (list.length === 0) return
  const index = Math.max(0, list.findIndex((t) => t.key === watching))
  watching = list[(index + step + list.length) % list.length].key
  lastFocus = null
  faceBehind(watching)
}

// The entity that shows a character, for the way it faces: a computer ally's body or a player's avatar.
function targetEntity(key: string): Entity | null {
  if (key === MIMIC_KEY) return null
  if (key.startsWith('bot:')) {
    for (const [entity, body] of shipEntities(BotBody)) if (body.address === key) return entity
    return null
  }
  return findPlayerEntity(key)
}

// A new character to watch: the camera starts behind it, the way it faces.
function faceBehind(key: string): void {
  const entity = targetEntity(key)
  const rotation = entity !== null ? Transform.getOrNull(entity)?.rotation : undefined
  if (!rotation) return
  const forward = Vector3.rotate(Vector3.Forward(), rotation)
  const flat = Vector3.create(-forward.x, 0, -forward.z)
  if (Vector3.length(flat) > 0.1) behind = Vector3.normalize(flat)
  clearance = Infinity
}

// The late joiner's choice: take the watched computer ally's place.
export function takeWatchedSeat(): void {
  const target = getWatched()
  if (spectatorReason() !== 'late' || !target || !target.bot || !target.standing) return
  const position = findHeroPosition(target.key)
  if (!position) return
  seat = { address: target.key, position: Vector3.clone(position) }
  room.send('takeSeat', { bot: target.key }).catch((error) => console.error('[CLIENT] takeSeat failed', error))
}

function targetPosition(key: string): Vector3 | null {
  if (key === MIMIC_KEY) return getComputerMimicPosition()
  return findHeroPosition(key)
}

// Inside the hull (a square in the square ship, a circle in the round one).
function clampInsideScene(position: Vector3): Vector3 {
  const inside = clampToShip(position.x, position.z, BOUNDS_MARGIN)
  return Vector3.create(inside.x, Math.max(0.5, position.y), inside.z)
}

function start(): void {
  if (probe === null) {
    probe = engine.addEntity()
    Transform.create(probe, {})
  }
  camera = engine.addEntity()
  Transform.create(camera, {})
  VirtualCamera.create(camera, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(SPECTATOR.enterSeconds) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  setInputLock('spectate', true)
  lastFocus = null
}

function stop(): void {
  if (camera === null) return
  releaseCamera(camera)
  cameraToRemove = camera
  camera = null
  setInputLock('spectate', false)
}

export function setupSpectator(): void {
  room.onMessage('fx', (data) => {
    if (data.address !== getMyAddress()) return
    if (data.kind === 'seatTaken' && seat) {
      const at = seat.position
      seat = null
      void movePlayer({ newRelativePosition: Vector3.create(at.x, at.y + 0.1, at.z) })
      showToast('You take their place: fight!', 3)
    } else if (data.kind === 'seatRefused') {
      seat = null
      showToast('That ally cannot be taken now', 2)
    }
  })
}

export function spectatorSystem(dt: number): void {
  if (cameraToRemove !== null) {
    engine.removeEntity(cameraToRemove)
    cameraToRemove = null
  }
  if (!isSpectating()) {
    stop()
    return
  }
  if (camera === null) start()
  const current = camera!
  // Another shot may have taken the screen and handed it back: the spectator camera takes it again.
  const main = MainCamera.getOrNull(engine.CameraEntity)
  if (!main || main.virtualCameraEntity !== current) MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: current })

  const target = getWatched()
  if (!target) return
  if (watching !== target.key) {
    watching = target.key
    lastFocus = null
    faceBehind(watching)
  }
  const at = targetPosition(target.key)
  if (!at) return
  const focus = Vector3.create(at.x, at.y + (target.mimic ? SPECTATOR.mimicFocus : SPECTATOR.focus), at.z)
  // Behind the way it moves, turning slowly, so the camera does not swing on every step.
  if (lastFocus) {
    const moveX = focus.x - lastFocus.x
    const moveZ = focus.z - lastFocus.z
    const speed = Math.hypot(moveX, moveZ) / Math.max(dt, 0.001)
    if (speed > 1) {
      const k = Math.min(1, dt * SPECTATOR.turnRate)
      const wanted = Vector3.create(-moveX, 0, -moveZ)
      behind = Vector3.normalize(Vector3.lerp(behind, Vector3.normalize(wanted), k))
    }
  }
  const distance = target.mimic ? SPECTATOR.mimicDistance : SPECTATOR.distance
  const spot = openSpotNear(focus.x, focus.z, behind.x, behind.z, distance)
  const open = Vector3.create(spot.x, focus.y + SPECTATOR.height, spot.z)
  const offset = Vector3.subtract(open, focus)
  const wanted = Vector3.length(offset)
  const way = wanted > 0.01 ? Vector3.scale(offset, 1 / wanted) : Vector3.Up()
  const reach = Math.min(wanted, Math.max(0.8, clearance - WALL_MARGIN))
  const wantedPosition = clampInsideScene(Vector3.add(focus, Vector3.scale(way, reach)))
  if (probe !== null) {
    Transform.getMutable(probe).position = focus
    raycastSystem.registerGlobalDirectionRaycast(
      { entity: probe, opts: { direction: way, maxDistance: wanted, queryType: RaycastQueryType.RQT_HIT_FIRST, collisionMask: ColliderLayer.CL_PHYSICS } },
      (result) => {
        clearance = result.hits.length > 0 && result.hits[0].length !== undefined ? result.hits[0].length : Infinity
      }
    )
  }
  const transform = Transform.getMutable(current)
  const jump = lastFocus === null
  transform.position = jump ? wantedPosition : Vector3.lerp(transform.position, wantedPosition, Math.min(1, dt * SPECTATOR.followRate))
  transform.rotation = Quaternion.fromLookAt(transform.position, focus)
  lastFocus = focus
}
