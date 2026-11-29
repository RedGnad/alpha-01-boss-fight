import { engine, InputAction, inputSystem, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { AttackKind, BERSERK, BOSS_MOVES, Phase } from '../shared/config'
import { room } from '../shared/messages'
import { setInputLock } from './input-lock'
import { getRigYaw, isRigActive, startRig, stopRig } from './shoulder-camera'
import { ignoreStaminaFor } from './stamina'
import { getMatchState, getMimic, getMyAddress } from './state'
import { showToast } from './toast'
import { movePlayer } from './ship-space'

// The possessed player (docs/state.md, pages 2 and 3): three moves on three keys, click slams along the camera's
// heading, E spins, F dashes (global inputs, docs: interactivity/button-events/system-based-events; on mobile,
// click, E and F have buttons, docs: build-for-mobile/develop/input-on-mobile). The boss is bigger than the base
// mimic, so it gets its own camera, behind and above, pulled in before walls and the ceiling.

// Behind and above the bigger boss, under the 6 m ceiling (about 4.6 m up, 5 m behind).
const BOSS_CAMERA = { right: 0, up: 0.8, back: 5.5, pivotHeight: 2, fov: 65, startPitch: 20 }

const readyAt: Record<number, number> = {}
// Each move's last full cooldown, for the action tiles' draining bar.
const totalMs: Record<number, number> = {}
let stunnedUntil = 0
let cameraOn = false

export function isMeBoss(): boolean {
  const match = getMatchState()
  const me = getMyAddress()
  return match !== null && me !== '' && match.bossAddress === me
}

function aimHeading(): { x: number; z: number } {
  const yaw = getRigYaw()
  if (yaw !== null) {
    const radians = (yaw * Math.PI) / 180
    return { x: Math.sin(radians), z: Math.cos(radians) }
  }
  const rotation = Transform.getOrNull(engine.CameraEntity)?.rotation
  if (!rotation) return { x: 0, z: 1 }
  const forward = Vector3.rotate(Vector3.Forward(), rotation)
  const length = Math.sqrt(forward.x * forward.x + forward.z * forward.z) || 1
  return { x: forward.x / length, z: forward.z / length }
}

function tryMove(kind: AttackKind, cooldownMs: number, name: string): void {
  const now = Date.now()
  if (now < stunnedUntil) {
    showToast('Stunned!', 1)
    return
  }
  if (now < (readyAt[kind] ?? 0)) {
    showToast(`${name} ready in ${Math.ceil(((readyAt[kind] ?? 0) - now) / 1000)} s`, 1)
    return
  }
  // Held by a trap: no dash (the server refuses it too), and its cooldown is not spent.
  if (kind === AttackKind.Dash && getMimic()?.state.slowed) {
    showToast('Trapped!', 1)
    return
  }
  const berserk = getMatchState()?.berserk === true
  totalMs[kind] = cooldownMs * (berserk ? BERSERK.cooldownFactor : 1)
  readyAt[kind] = now + totalMs[kind]
  const dir = aimHeading()
  room.send('bossMove', { kind, dirX: dir.x, dirZ: dir.z }).catch((error) => console.error('[CLIENT] bossMove failed', error))
}

// One move's state for the action tiles: seconds left and the share of the cooldown still to run (0 when ready).
export function getBossMoveState(kind: AttackKind): { left: number; ratio: number } {
  const remaining = Math.max(0, (readyAt[kind] ?? 0) - Date.now())
  return { left: Math.ceil(remaining / 1000), ratio: remaining > 0 ? Math.min(1, remaining / (totalMs[kind] || remaining)) : 0 }
}

export function isBossStunnedNow(): boolean {
  return Date.now() < stunnedUntil
}

// The boss's own dash moves its avatar over 0.3 s (performOwnDash), a move the player's own keys cancel (docs:
// movePlayerTo with a duration resolves unsuccessful when "the player interrupted the movement with input"): a boss
// running when it fired saw nothing happen (founder, 24 Nov). The keys are held from just before the impact to just
// after the travel.
const DASH_LOCK = { beforeMs: 150, afterMs: 150 }
let dashLock = { from: 0, until: 0 }

export function lockForOwnDash(hitAt: number, travelMs: number): void {
  dashLock = { from: hitAt - DASH_LOCK.beforeMs, until: hitAt + Math.max(300, travelMs) + DASH_LOCK.afterMs }
}

export function bossControlSystem(): void {
  const now = Date.now()
  setInputLock('bossStunned', now < stunnedUntil)
  setInputLock('bossDash', now >= dashLock.from && now < dashLock.until)

  const final = getMatchState()?.phase === Phase.Final
  const boss = isMeBoss()
  if (boss && final && !cameraOn) {
    cameraOn = true
    startRig(BOSS_CAMERA)
  } else if ((!boss || !final) && cameraOn) {
    cameraOn = false
    if (isRigActive()) stopRig()
  }
  if (!boss || !final) {
    stunnedUntil = 0
    return
  }
  if (inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)) tryMove(AttackKind.Slam, BOSS_MOVES.slam.cooldownMs, 'Slam')
  if (inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) tryMove(AttackKind.Spin, BOSS_MOVES.spin.cooldownMs, 'Spin')
  if (inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)) tryMove(AttackKind.Dash, BOSS_MOVES.dash.cooldownMs, 'Dash')
}

// Called by the telegraph view at the impact of this player's own dash; the server stopped the trail at walls.
export function performOwnDash(endX: number, endZ: number): void {
  const position = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!position) return
  ignoreStaminaFor(600)
  movePlayer({ newRelativePosition: Vector3.create(endX, position.y, endZ), duration: 0.3 }).catch(() => undefined)
}

export function onBossStunned(ms: number): void {
  stunnedUntil = Date.now() + ms
  showToast('You are stunned!', Math.ceil(ms / 1000))
}
