import {
  ColliderLayer,
  engine,
  Entity,
  InputAction,
  inputSystem,
  PointerEventType,
  raycastSystem,
  RaycastQueryType,
  Transform
} from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { ABILITIES, HIT_FEEL, Phase, SHOOTER_TURN, SHOT_FEEL, SHOT_TURN, WEAPONS } from '../shared/config'
import { room } from '../shared/messages'
import { isMeBoss } from './boss-controls'
import { isClassCapsuleChanging, isInClassCapsule } from './class-pads'
import { isMimicHitbox } from './computer-mimic'
import { isConsoleOpen } from './console-game'
import { endShooterPose, getShooterPose, getShooterTurn, setShooterPose, ShooterTurn, sinceActionEmote } from './emotes'
import { isPossessedHitbox } from './mimic'
import { isMinionHitbox } from './minions-view'
import { getAimRay, getRigYaw, isRigActive, kickRig, startRig, stopRig } from './shoulder-camera'
import { launchBolt, muzzleFlash, setCharge } from './shot-fx'
import { playSfx, SFX } from './sounds'
import { getMatchState, getMyPlayer, isActiveHero } from './state'
import { movePlayer, toLocal } from './ship-space'

// The over-the-shoulder aim of the two classes that shoot, and the Shooter's gun (docs/state.md, page 3). The Medic
// has the same camera and reticle since 27 Nov (founder: "autant mettre le tps sur le medic et lui mettre la
// rotation du perso au tir aussi"); its pistol still fires by a click on a body through the reticle
// (hero-attack.ts). The Shooter's shot follows the
// camera ray through the reticle (docs: interactivity/raycasting), so it lands where the reticle points
// whatever way the body faces; the avatar turns toward the aim point on each shot (docs:
// interactivity/avatars/move-player, avatarTarget), only while standing (SHOOTER_TURN). Measured on 18 Nov 2026: 3 to 5 degrees left between body
// and aim, against the 90 degrees Rob a Base measured (docs/test-a-2026-11-18.md). The gun in the hand is drawn by
// weapons-view.ts for every hero. The charged shot (E) fires through the same ray, once its second has passed.

const SHOULDER = { right: 0.75, up: 0.25, back: 2.6, pivotHeight: 1.55, fov: 60, startPitch: 5 }
// Colliders a shot stops on: walls (physics) and the mimic's body (custom layer 1).
const SHOT_MASK = ColliderLayer.CL_PHYSICS | ColliderLayer.CL_CUSTOM1

let active = false
let rayOrigin: Entity | null = null
// The charged shot in progress: it fires by itself when the charge is full.
let chargeFiresAt = 0
let lastShotAt = 0
// The firing kick lasts until then (SHOT_FEEL.burstEndMs after the last round); the aim pose was last asked then.
let burstUntil = 0
let aimAskedAt = 0
// After a phase change or a move by the scene (the airlock), the aim pose is asked again often for a short while, so a
// pose the move or the change cut comes back at once instead of at the next refresh.
let insistUntil = 0
let lastPhaseSeen = -1
const INSIST_MS = 2500
const INSIST_EVERY_MS = 300

export function insistOnPose(): void {
  insistUntil = Date.now() + INSIST_MS
}
// Where the avatar stood last frame, and when it last moved (SHOOTER_TURN).
let lastFeet: Vector3 | null = null
let lastFeetAt = 0
let movedAt = 0

function isStanding(now: number): boolean {
  return now - movedAt > SHOOTER_TURN.stillHoldMs
}

function trackMovement(now: number): void {
  const feet = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!feet) return
  if (lastFeet !== null && now > lastFeetAt) {
    const speed = (Math.hypot(feet.x - lastFeet.x, feet.z - lastFeet.z) * 1000) / (now - lastFeetAt)
    if (speed > SHOOTER_TURN.stillSpeed) movedAt = now
  }
  lastFeet = Vector3.clone(feet)
  lastFeetAt = now
}

// When this player's last round left, for the reticle (reticle-ui.tsx).
export function getLastShotAt(): number {
  return lastShotAt
}

// The shoulder camera is on (the Shooter's or the Medic's): the HUD draws the reticle.
export function isShooterAiming(): boolean {
  return active
}

// Out of the shoulder camera in the lobby (a capsule entered, founder, 30 Nov: "la caméra a un mouvement pas très
// satisfaisant en se remettant par défaut, on la voit partir aux fraises une fraction de seconde"): the Explorer takes
// its own camera back where it last pointed, however long ago, and swings. So it is turned first to where the shoulder
// camera looks: a look asked while a scene camera is on waits, and is applied as the Explorer's own comes back
// (unity-explorer, ApplyCinemachineCameraInputSystem, ForceLookAt). Not in a fight: it goes through a move on the spot.
function handCameraBack(yaw: number): void {
  const phase = getMatchState()?.phase
  if (phase !== Phase.Lobby && phase !== Phase.ClassChoice) return
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!at) return
  const heading = (yaw * Math.PI) / 180
  const target = Vector3.create(at.x + Math.sin(heading) * 6, at.y + 1.4, at.z + Math.cos(heading) * 6)
  movePlayer({ newRelativePosition: Vector3.create(at.x, at.y, at.z), cameraTarget: target, avatarTarget: target }).catch(() => undefined)
}

function setActive(on: boolean): void {
  if (on === active) return
  active = on
  if (on) {
    startRig(SHOULDER)
    rayOrigin = engine.addEntity()
    Transform.create(rayOrigin, {})
  } else {
    const yaw = getRigYaw()
    if (isRigActive()) stopRig()
    if (yaw !== null) handCameraBack(yaw)
    if (rayOrigin !== null) engine.removeEntity(rayOrigin)
    rayOrigin = null
    chargeFiresAt = 0
  }
}

// Seconds left on the charged shot, 0 when none is charging (the action bar shows it).
export function getChargeLeft(): number {
  return chargeFiresAt > 0 ? Math.max(0, (chargeFiresAt - Date.now()) / 1000) : 0
}

// E: the charge starts now (the server starts its clock on the same press) and fires in one second.
export function startChargedShot(): boolean {
  if (!active || chargeFiresAt > 0) return false
  chargeFiresAt = Date.now() + ABILITIES.chargedShot.chargeMs
  return true
}

// The body turns to face the shot while standing (SHOOTER_TURN): the turn is a move, which would halt a run. True when
// it turns (the Medic's pistol uses it too: hero-attack.ts).
export function turnToShot(end: Vector3): boolean {
  const self = Transform.getOrNull(engine.PlayerEntity)
  if (!self) return false
  const feet = self.position
  const facing = Vector3.rotate(Vector3.Forward(), self.rotation)
  const bodyYaw = Math.atan2(facing.x, facing.z)
  const aimYaw = Math.atan2(end.x - feet.x, end.z - feet.z)
  const off = Math.abs(((((aimYaw - bodyYaw) * 180) / Math.PI + 540) % 360) - 180)
  if (!isStanding(Date.now()) || off <= SHOOTER_TURN.standingOffDeg) return false
  movePlayer({ newRelativePosition: feet, avatarTarget: Vector3.create(end.x, feet.y, end.z) }).catch(() => undefined)
  return true
}

// Where the muzzle stands in the aim pose, along the aim heading (SHOT_FEEL.muzzleWorld).
function muzzle(): Vector3 {
  const feet = Transform.getOrNull(engine.PlayerEntity)?.position ?? Vector3.Zero()
  const yaw = ((getRigYaw() ?? 0) * Math.PI) / 180
  const at = SHOT_FEEL.muzzleWorld
  const forward = { x: Math.sin(yaw), z: Math.cos(yaw) }
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
  return Vector3.create(feet.x + forward.x * at.forward + right.x * at.right, feet.y + at.up, feet.z + forward.z * at.forward + right.z * at.right)
}

// The arms (SHOT_FEEL): the firing kick while rounds go, else the aim pose, asked again now and then and after any
// other action's emote has had its time; nothing outside the fight.
// The turned version of the pose for the angle between the aim and the body (SHOT_TURN): the legs run where the
// avatar faces, the chest and the gun turn toward the aim.
let turnShown: ShooterTurn = ''
let turnChangedAt = 0
export function aimTurn(now: number): ShooterTurn {
  const aimYaw = getRigYaw()
  const rotation = Transform.getOrNull(engine.PlayerEntity)?.rotation
  if (aimYaw === null || !rotation) return ''
  const forward = Vector3.rotate(Vector3.Forward(), rotation)
  const bodyYaw = (Math.atan2(forward.x, forward.z) * 180) / Math.PI
  const relative = ((aimYaw - bodyYaw + 540) % 360) - 180
  const size = Math.abs(relative)
  const shownSize = turnShown === '' ? 0 : turnShown.endsWith('45') ? 45 : 80
  let wanted = size < SHOT_TURN.midDeg ? 0 : size < SHOT_TURN.wideDeg ? 45 : 80
  if (wanted !== shownSize) {
    const bound = Math.min(wanted, shownSize) === 0 ? SHOT_TURN.midDeg : SHOT_TURN.wideDeg
    if (Math.abs(size - bound) < SHOT_TURN.hysteresisDeg) wanted = shownSize
  }
  // A positive angle is an aim to the right of the body (scene yaw: +Z ahead, +X to the right).
  const next = (wanted === 0 ? '' : `${relative >= 0 ? 'R' : 'L'}${wanted}`) as ShooterTurn
  if (next !== turnShown && now - turnChangedAt >= SHOT_TURN.minSwapMs) {
    turnShown = next
    turnChangedAt = now
  }
  return turnShown
}

function holdPose(now: number, fighting: boolean): void {
  if (!fighting) {
    endShooterPose()
    return
  }
  const turn = aimTurn(now)
  if (now < burstUntil) {
    if (getShooterPose() !== 'burst' || getShooterTurn() !== turn) setShooterPose('burst', turn)
    return
  }
  if (sinceActionEmote() < SHOT_FEEL.actionGapMs) return
  const every = now < insistUntil ? INSIST_EVERY_MS : SHOT_FEEL.aimRefreshMs
  if (getShooterPose() !== 'aim' || getShooterTurn() !== turn || now - aimAskedAt > every) {
    setShooterPose('aim', turn)
    aimAskedAt = now
  }
}

function shoot(charged = false): void {
  const aim = getAimRay()
  if (!aim || rayOrigin === null) return
  const now = Date.now()
  if (!charged && now - lastShotAt < WEAPONS.gun.cooldownMs) return
  lastShotAt = now
  // The round: sound, flash, kick, and the arms' firing loop (no animation per round: Rob a Base's rule).
  playSfx(charged ? SFX.chargedShot : SFX.shot, charged ? 1 : 0.7)
  muzzleFlash(charged)
  kickRig(charged ? HIT_FEEL.heavyKick : HIT_FEEL.shotKick, charged ? HIT_FEEL.heavyShake : 0)
  burstUntil = now + SHOT_FEEL.burstEndMs
  if (getShooterPose() !== 'burst') setShooterPose('burst', aimTurn(now))
  // The ray starts at the avatar's depth along the camera ray: what lies between the camera and the
  // character cannot be hit, and the body never turns around to shoot backwards.
  const direction = aim.direction
  const origin = Vector3.add(aim.origin, Vector3.scale(direction, SHOULDER.back))
  Transform.getMutable(rayOrigin).position = origin
  raycastSystem.registerGlobalDirectionRaycast(
    { entity: rayOrigin, opts: { direction, maxDistance: WEAPONS.gun.range, queryType: RaycastQueryType.RQT_HIT_FIRST, collisionMask: SHOT_MASK } },
    (result) => {
      const hit = result.hits[0]
      const end = hit?.position
        ? toLocal(hit.position)
        : Vector3.add(origin, Vector3.scale(direction, WEAPONS.gun.range))
      const entity = hit?.entityId as Entity | undefined
      const onTarget = entity !== undefined && (isMimicHitbox(entity) || isPossessedHitbox(entity) || isMinionHitbox(entity))
      launchBolt(muzzle(), end, onTarget, charged)
      if (onTarget) {
        playSfx(SFX.hitmark, 0.6)
        room
          .send('shoot', { ox: origin.x, oy: origin.y, oz: origin.z, dx: direction.x, dy: direction.y, dz: direction.z, charged })
          .catch((error) => console.error('[CLIENT] shoot failed', error))
      }
      turnToShot(end)
    }
  )
}

export function shooterSystem(): void {
  const now = Date.now()
  trackMovement(now)
  const me = getMyPlayer()
  const phase = getMatchState()?.phase
  if (phase !== undefined && phase !== lastPhaseSeen) {
    lastPhaseSeen = phase
    insistOnPose()
  }
  const shooter = me !== null && me.classId === ClassId.Shooter
  const aims = me !== null && (shooter || me.classId === ClassId.Medic)
  const living = me !== null && aims && !me.dead && !isMeBoss()
  // In a fight, and in the lobby once out of the capsule, to try the gun before the match (founder, 24 Nov).
  const practice = (phase === Phase.Lobby || phase === Phase.ClassChoice) && me !== null && !isClassCapsuleChanging(me.classId) && !isInClassCapsule(me.classId)
  setActive(living && (phase === Phase.Hunt || phase === Phase.Final || practice))
  // The arms hold the aim as soon as the class capsule opens again (founder, 21 Nov: the weapon from the capsule on),
  // while standing (a downed hero's pose holds itself).
  const choosing = (phase === Phase.Lobby || phase === Phase.ClassChoice) && me !== null && !isClassCapsuleChanging(ClassId.Shooter)
  const fightPhase = choosing || phase === Phase.Entrance || phase === Phase.Hunt || phase === Phase.Final
  holdPose(now, living && shooter && fightPhase && me !== null && !me.downed)
  // What follows is the Shooter's gun alone.
  if (!shooter || !active || !isRigActive() || !isActiveHero(me)) {
    chargeFiresAt = 0
    setCharge(null)
    return
  }
  if (chargeFiresAt > 0) {
    // Charging: the normal gun waits for the heavy shot; the charge shows at the muzzle and in the camera.
    if (now >= chargeFiresAt) {
      chargeFiresAt = 0
      setCharge(null)
      shoot(true)
    } else {
      const progress = 1 - (chargeFiresAt - now) / ABILITIES.chargedShot.chargeMs
      setCharge(progress)
      kickRig(0, SHOT_FEEL.charge.shake * progress)
    }
    return
  }
  // The console micro-game takes the clicks while it is open.
  if (!isConsoleOpen() && inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)) shoot()
}
