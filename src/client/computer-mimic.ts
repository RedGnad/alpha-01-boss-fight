import { ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId, CLASS_INFO } from '../shared/classes'
import { AttackKind, CREATURE, ENTRANCE_SHOT, FEEDBACK, HuntMode, MIMIC, MIMIC_HOME, MimicMode, Phase, WEAPONS } from '../shared/config'
import { room } from '../shared/messages'
import { tryHeroAttack } from './hero-attack'
import { animateMimicVisual, buildMimicVisual, destroyMimicVisual, flashMimicVisual, MimicVisual, Motion, poseOf, setPose, setRushing, startBodyMove, stopBodyMove, joltMimicVisual, setEnraged, setRoar } from './mimic-visual'
import { isEndCinematicRunning } from './end-cinematic'
import { displayName, getMatchState, getMimic, getMyAddress, getMyPlayer } from './state'
import { possessionBodyScale, possessionRoar } from './possession-fx'
import { showToast } from './toast'
import { playMimicStep, playSfx, SFX } from './sounds'

// The computer mimic on each client, from the server's synced entity: the hunt, or the boss of the final when the
// computer plays it in an ally's place (COMPUTER_BOSS).
// Its display eases toward the synced position (10 updates a second), so the chase looks continuous.
// One sphere collider serves both weapons: the pointer layer for a click with the baton or the pistol
// (docs: interactivity/button-events/click-events), custom layer 1 for the gun's raycast
// (docs: 3d-content-essentials/colliders, collision layers).

const FOLLOW_RATE = 10
// The entrance's rise: when and how long the cutscene has it (ENTRANCE_SHOT).
const RISE_SECONDS = ENTRANCE_SHOT.riseSeconds
const RISE_DEPTH = 4

type Shown = { display: Entity; body: MimicVisual; hitbox: Entity; scale: number; clickClass: number; speed: number }

let shown: Shown | null = null
let riseElapsed = RISE_SECONDS
let lastPhase = -1

export function isMimicHitbox(entity: Entity): boolean {
  return shown !== null && entity === shown.hitbox
}

export function getComputerMimicPosition(): Vector3 | null {
  return shown ? Transform.get(shown.display).position : null
}

// Where a hit shows: the body's centre, above the floor.
export function getComputerMimicHitPoint(): Vector3 | null {
  if (!shown) return null
  const at = Transform.get(shown.display).position
  return Vector3.create(at.x, at.y + shown.scale * 1.6, at.z)
}

// The computer mimic's body delivers its move (mimic-visual.ts, BodyMove), in the hunt and as the final's boss.
export function startComputerMove(id: number, kind: AttackKind, dirX: number, dirZ: number, reach: number, windupMs: number, travelMs: number): void {
  if (shown) startBodyMove(shown.body, id, kind, dirX, dirZ, reach, windupMs, travelMs)
}

export function stopComputerMove(id: number): void {
  if (shown) stopBodyMove(shown.body, id)
}

export function flashComputerMimic(): void {
  if (shown) flashMimicVisual(shown.body, FEEDBACK.bodyFlashMs)
}

// The berserk's look and its first jolt (berserk-fx.ts).
export function setComputerMimicEnraged(on: boolean): void {
  if (shown) setEnraged(shown.body, on)
}

export function joltComputerMimic(strength: number): void {
  if (shown) joltMimicVisual(shown.body, strength)
}

// Baton or pistol: the swing or the shot shows on the avatar at once, the server decides the hit.
function attack(): void {
  if (!tryHeroAttack(getMyPlayer()?.classId ?? 0, getComputerMimicHitPoint())) return
  room.send('attackMimic', {}).catch((error) => console.error('[CLIENT] attackMimic failed', error))
}

function weaponRange(classId: number): number {
  if (classId === ClassId.Bulwark) return WEAPONS.baton.range
  if (classId === ClassId.Medic) return WEAPONS.pistol.range
  return 0
}

// The click handler follows the local player's class: the Shooter fires with the global click instead.
function updateClick(current: Shown): void {
  const classId = getMyPlayer()?.classId ?? ClassId.None
  if (classId === current.clickClass) return
  pointerEventsSystem.removeOnPointerDown(current.hitbox)
  current.clickClass = classId
  const range = weaponRange(classId)
  if (range === 0) return
  pointerEventsSystem.onPointerDown(
    {
      entity: current.hitbox,
      opts: {
        button: InputAction.IA_POINTER,
        hoverText: `${CLASS_INFO[classId].weapon}: hit the ${CREATURE.name}`,
        maxDistance: range + MIMIC.radius * current.scale + 1
      }
    },
    attack
  )
}

function build(position: Vector3, scale: number): Shown {
  const display = engine.addEntity()
  Transform.create(display, { position: Vector3.clone(position) })
  // The core floats about one metre per unit of scale above the floor; the legs reach down to it.
  const body = buildMimicVisual(display, scale, Vector3.create(0, scale, 0))
  const hitbox = engine.addEntity()
  const size = MIMIC.radius * 2 * scale
  Transform.create(hitbox, { parent: display, position: Vector3.create(0, scale, 0), scale: Vector3.create(size, size, size) })
  MeshCollider.setSphere(hitbox, ColliderLayer.CL_POINTER | ColliderLayer.CL_CUSTOM1)
  return { display, body, hitbox, scale, clickClass: -1, speed: 0 }
}

function destroy(): void {
  if (!shown) return
  pointerEventsSystem.removeOnPointerDown(shown.hitbox)
  destroyMimicVisual(shown.body)
  engine.removeEntity(shown.hitbox)
  engine.removeEntity(shown.display)
  shown = null
}

// The switch's warning (SWITCH_RUSH): the host learns the mimic is coming for them, everyone else whom it goes for.
export function setupSwitchWarnings(): void {
  room.onMessage('fx', (data) => {
    if (data.kind !== 'rushTarget') return
    const mine = data.address === getMyAddress()
    showToast(mine ? `THE ${CREATURE.upper} IS COMING FOR YOU` : `The ${CREATURE.name} goes for ${displayName(data.address)}`, 3)
    playSfx(SFX.warning, mine ? 1 : 0.6)
  })
}

export function computerMimicSystem(dt: number): void {
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase !== lastPhase) {
    if (phase === Phase.Entrance) riseElapsed = -ENTRANCE_SHOT.riseAt
    lastPhase = phase
  }

  const mimic = getMimic()
  // The end screen's cinematic shows its own mimic (end-cinematic.ts).
  if (!mimic || mimic.state.mode !== MimicMode.Computer || isEndCinematicRunning()) {
    destroy()
    return
  }
  const synced = Transform.getOrNull(mimic.entity)
  const target = synced?.position ?? MIMIC_HOME
  const scale = mimic.state.scale > 0 ? mimic.state.scale : 1
  if (shown && shown.scale !== scale) destroy()
  if (!shown) shown = build(target, scale)
  updateClick(shown)

  const transform = Transform.getMutable(shown.display)
  const before = transform.position
  const follow = Math.min(1, dt * FOLLOW_RATE)
  let position = Vector3.lerp(transform.position, target, follow)
  // Entrance: the mimic climbs out of the reactor.
  if (riseElapsed < RISE_SECONDS) {
    riseElapsed += dt
    const t = Math.max(0, Math.min(1, riseElapsed / RISE_SECONDS))
    position = Vector3.create(target.x, target.y - RISE_DEPTH * (1 - t * t), target.z)
  }
  transform.position = position
  // The body's turn comes in steps of the server's sync (10 a second): eased here, like the position.
  if (synced) transform.rotation = Quaternion.slerp(transform.rotation, synced.rotation, follow)
  // The boss in an ally's place: hidden in the cocoon, it pops out at the possession's reveal (possession-fx.ts).
  if (shown.scale > 1) {
    const factor = possessionBodyScale()
    if (Math.abs(transform.scale.x - factor) > 0.001) transform.scale = Vector3.create(factor, factor, factor)
  }

  // The walk: the displayed body's own speed and direction, turned into its frame.
  const dx = position.x - before.x
  const dz = position.z - before.z
  const distance = Math.sqrt(dx * dx + dz * dz)
  shown.speed += ((dt > 0 ? distance / dt : 0) - shown.speed) * Math.min(1, dt * 10)
  const rotation = transform.rotation
  const local = Vector3.rotate(Vector3.create(dx, 0, dz), Quaternion.create(-rotation.x, -rotation.y, -rotation.z, rotation.w))
  const motion: Motion = { speed: riseElapsed < RISE_SECONDS ? 0 : shown.speed, dirX: local.x, dirZ: local.z }

  setPose(shown.body, poseOf(mimic.state.action))
  // The rush of the switch: the mimic's red, and its legs at full speed.
  setRushing(shown.body, mimic.state.rushing)
  // Out of breath: the body slows down, the cue that it can be outrun.
  const pace = mimic.state.rushing ? 2.6 : mimic.state.tired ? 0.5 : mimic.state.huntMode === HuntMode.Chase ? 1.6 : 1
  setRoar(shown.body, possessionRoar())
  const place = Transform.get(shown.display).position
  if (animateMimicVisual(shown.body, dt, pace, motion, transform.rotation, place) > 0) playMimicStep(place)
}
