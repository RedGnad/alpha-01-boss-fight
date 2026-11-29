import { engine, InputAction, inputSystem, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { ClassId, CLASS_INFO } from '../shared/classes'
import { ABILITIES, BOSS_SCALE, BULWARK_FX, CREATURE, MimicMode, Phase } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { room } from '../shared/messages'
import { freeDistance } from '../shared/ship-layout'
import { isMeBoss, onBossStunned } from './boss-controls'
import { isConsoleOpen } from './console-game'
import { playActionEmote, releasePose, syncDownedPose } from './emotes'
import { onFragmentPicked } from './fragments-view'
import { setInputLock } from './input-lock'
import { startChargedShot } from './shooter'
import { getRigYaw } from './shoulder-camera'
import { swingAtNothing } from './hero-attack'
import { getSurgeShare, throwNaniteCanister } from './medic-fx'
import { ignoreStaminaFor } from './stamina'
import { displayName, findHeroPosition, getMatchState, getMimic, getMyAddress, getMyPlayer, getPlayers, isActiveHero } from './state'
import { getComputerMimicHitPoint } from './computer-mimic'
import { getPossessedHitPoint } from './mimic'
import { showToast } from './toast'
import { movePlayer } from './ship-space'
import { setChargeReady, startChargeTrail } from './bulwark-fx'

// The heroes' abilities on E and F (docs/state.md, page 3), read as global inputs: E is IA_PRIMARY and F is
// IA_SECONDARY, both with on-screen buttons on mobile (docs: interactivity/button-events/system-based-events,
// build-for-mobile/develop/input-on-mobile). The weapons on click live with their targets (computer-mimic.ts,
// mimic.ts) and with the Shooter's gun (shooter.ts). Server feedback events drive cooldowns and toasts.
// Each action shows on the avatar (emotes.ts). A downed hero cannot move until revived and sits on the floor;
// a dead one watches, unseen by the others.

const readyAt: Record<number, number> = { 1: 0, 2: 0 }
// Each ability's last full cooldown, for the action tiles' draining bar.
const totalMs: Record<number, number> = { 1: 1, 2: 1 }

setChargeReady(() => Date.now() >= readyAt[1])

export function getAbilityCooldown(slot: number): number {
  return Math.max(0, Math.ceil((readyAt[slot] - Date.now()) / 1000))
}

// The share of the slot's cooldown still to run: 1 just used, 0 ready.
export function getAbilityCooldownRatio(slot: number): number {
  const remaining = readyAt[slot] - Date.now()
  return remaining > 0 ? Math.min(1, remaining / totalMs[slot]) : 0
}

// In a fight, and before the match once a class is chosen, to try the kit in the lobby (founder, 24 Nov).
function fighting(): boolean {
  const phase = getMatchState()?.phase
  return phase === Phase.Hunt || phase === Phase.Final || phase === Phase.Lobby || phase === Phase.ClassChoice
}

function heading(): { x: number; z: number } {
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

// The Medic's kit goes to the most hurt ally standing within range, a computer ally included (the server accepts
// them; before 20 Nov the client skipped them, so a lone Medic never had a target).
function send(slot: number, target = '', dir = { x: 0, z: 0 }): void {
  room.send('ability', { slot, target, dirX: dir.x, dirZ: dir.z }).catch((error) => console.error('[CLIENT] ability failed', error))
}

function useAbility(slot: number): void {
  const me = getMyPlayer()
  if (!me || !CLASS_INFO[me.classId]) return
  const info = CLASS_INFO[me.classId]
  const name = slot === 1 ? info.e : info.f
  if (!name) return
  if (Date.now() < readyAt[slot]) {
    showToast(`${name} ready in ${getAbilityCooldown(slot)} s`, 1)
    return
  }

  if (me.classId === ClassId.Bulwark && slot === 1) {
    // The charge: a burst forward along the camera's heading, stopped before walls; turned to the mimic and stopped
    // in front of it when it stands nearly ahead and in reach (ABILITIES.charge.aimAngle, stopShort).
    let dir = heading()
    const own = Transform.getOrNull(engine.PlayerEntity)?.position
    if (own) {
      let reach = ABILITIES.charge.distance
      const mimic = getMimic()
      const possessed = mimic?.state.mode === MimicMode.Possessed
      const body = possessed ? getPossessedHitPoint() : getComputerMimicHitPoint()
      if (body) {
        const dx = body.x - own.x
        const dz = body.z - own.z
        const away = Math.sqrt(dx * dx + dz * dz)
        const scale = possessed ? BOSS_SCALE : 1
        if (away > 0.2 && away <= ABILITIES.charge.distance + ABILITIES.charge.hitRange && (dx * dir.x + dz * dir.z) / away >= Math.cos((ABILITIES.charge.aimAngle * Math.PI) / 180)) {
          dir = { x: dx / away, z: dz / away }
          reach = Math.min(reach, Math.max(0.6, away - ABILITIES.charge.stopShort * scale))
        }
      }
      const free = freeDistance(own.x, own.z, dir.x, dir.z, reach)
      const end = Vector3.create(own.x + dir.x * free, own.y, own.z + dir.z * free)
      // The move and the trail are shown whatever the room left: against the mimic the run is a step or nothing, and
      // the trail runs on ahead (BULWARK_FX.trailMin).
      const shown = freeDistance(own.x, own.z, dir.x, dir.z, Math.max(free, BULWARK_FX.trailMin))
      // An upper-body emote keeps playing through a scripted move (player-avatar skill, "Emote masks").
      playActionEmote('charge')
      startChargeTrail(own, Vector3.create(own.x + dir.x * shown, own.y, own.z + dir.z * shown), end)
      if (free > 0.5) {
        ignoreStaminaFor(ABILITIES.charge.travelMs + 300)
        movePlayer({ newRelativePosition: end, avatarTarget: Vector3.add(end, Vector3.create(dir.x, 0, dir.z)), duration: ABILITIES.charge.travelMs / 1000 }).catch(() => undefined)
      }
    }
    send(1, '', dir)
  } else if (me.classId === ClassId.Medic && slot === 1) {
    // The nanite grenade lands ahead, along the camera's heading (ABILITIES.healGrenade); the canister flies there.
    playActionEmote('throw')
    const dir = heading()
    throwNaniteCanister(dir)
    send(1, '', dir)
  } else if (me.classId === ClassId.Medic && slot === 2) {
    // The surge waits for its charge, filled by healing (ABILITIES.surge).
    if (getSurgeShare() < 100) {
      showToast(`Surge ${getSurgeShare()}%: heal your allies to charge it`, 1.5)
      return
    }
    playActionEmote('charge')
    send(2)
  } else if (me.classId === ClassId.Shooter && slot === 1) {
    // The charged shot: one second of charge, then the heavy shot along the reticle (shooter.ts).
    if (!startChargedShot()) return
    showToast('Charging...', 1)
    send(1)
  } else if (me.classId === ClassId.Shooter && slot === 2) {
    // The trap lands ahead, along the camera's heading.
    playActionEmote('throw')
    send(2, '', heading())
  } else {
    send(slot)
  }
}

export function heroControlSystem(): void {
  const me = getMyPlayer()
  setInputLock('downed', me !== null && me.downed)
  syncDownedPose(me !== null && me.downed)
  // The console micro-game keeps E and F while it is open.
  if (isMeBoss() || !fighting() || !isActiveHero(me) || isConsoleOpen()) return
  if (inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) useAbility(1)
  if (inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)) useAbility(2)
  // A click no hitbox took: the baton or the pistol in the air (hero-attack.ts).
  if (me && !me.downed && inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)) swingAtNothing(me.classId)
}

function onFx(data: { kind: string; address: string; amount: number }): void {
  const me = getMyAddress()
  const mine = data.address === me
  const name = displayName(data.address)
  switch (data.kind) {
    case 'down':
      showToast(mine ? 'You are down! Allies revive you by standing close' : `${name} is down! Stand next to them to revive`, 2.5)
      break
    case 'dead':
      if (mine) releasePose()
      showToast(mine ? 'You are dead. Watch the fight' : `${name} is dead`, 3)
      break
    case 'revive':
      showToast(mine ? 'You are back on your feet' : `${name} is back up`, 2)
      break
    case 'heal':
      if (mine) showToast(`Healed: +${data.amount} health`, 1.5)
      break
    case 'surgeNotReady':
      if (mine) showToast(`Surge ${data.amount}%: heal your allies to charge it`, 1.5)
      break
    case 'surge':
      if (!mine) showToast(`${name}'s surge: protected, the fallen stand up`, 2)
      break
    case 'protected':
      if (mine) showToast('Protected for a few seconds', 1.5)
      break
    case 'charge':
    case 'healGrenade':
    case 'chargedShot':
      if (mine) {
        readyAt[1] = Date.now() + data.amount
        totalMs[1] = Math.max(1, data.amount)
      }
      break
    case 'shield':
    case 'trap':
      if (mine) {
        readyAt[2] = Date.now() + data.amount
        totalMs[2] = Math.max(1, data.amount)
      }
      if (mine && data.kind === 'shield') showToast('Shield up: you and the allies around you take less damage', 2)
      break
    case 'notReady':
      if (mine) showToast(`Not ready: ${Math.ceil(data.amount / 1000)} s`, 1)
      break
    case 'stun':
      showToast(mine ? 'Stunned it! Hit hard now' : `${name} stunned the ${CREATURE.name}! Hit hard now`, 2)
      break
    // A charge that reached nothing says so by what it shows (bulwark-fx.ts), not by a line of text (founder, 26
    // Nov: "il y a bien un texte mais je comprends pas").
    case 'tooFar':
      if (mine) showToast('Too far', 1)
      break
    case 'noTarget':
      if (mine) showToast('No ally close enough', 1.5)
      break
    case 'fragment':
      if (mine) onFragmentPicked(data.amount)
      break
    case 'console':
      if (mine) showToast(getMatchState()?.phase === Phase.Final ? 'Purge launched!' : 'Console rebooted: your infection rises', 2)
      break
    case 'bossStunned':
      if (mine) onBossStunned(data.amount)
      else showToast('The boss is stunned! Hit hard now', 1.5)
      break
  }
}

export function setupHeroControls(): void {
  room.onMessage('fx', onFx)
}
