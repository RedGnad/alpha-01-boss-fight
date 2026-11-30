import { AvatarAttach, ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId, CLASS_INFO } from '../shared/classes'
import { AttackKind, BOSS_CLOSE, BOSS_SCALE, FEEDBACK, MIMIC, MimicAction, WEAPONS } from '../shared/config'
import { room } from '../shared/messages'
import { tryHeroAttack } from './hero-attack'
import { possessionBodyScale, possessionRoar } from './possession-fx'
import { animateMimicVisual, buildMimicVisual, destroyMimicVisual, flashMimicVisual, MimicVisual, Motion, Pose, setPose, startBodyMove, stopBodyMove, joltMimicVisual, setEnraged, setMassSeeThrough, setRoar } from './mimic-visual'
import { getRigDistance } from './shoulder-camera'
import { playMimicStep } from './sounds'
import { isEndCinematicRunning } from './end-cinematic'
import { findPlayerEntity, getBossRig, getMatchState, getMimic, getMyAddress, getMyPlayer } from './state'

// The possessed player's mimic: built locally on every client as children of the boss rig, whose
// AvatarAttach (hip anchor) is synced by the server (docs: 3d-content-essentials/entity-positioning).
// Measured on 18 Nov 2026: the hip anchor's frame is upside down (about 180 degrees around a horizontal
// axis) and wobbles with the walk. The Explorer writes the anchor's pose back into the rig's Transform,
// relative to the player (player-avatar skill, Avatar Attachments), so a child node applies the inverse of
// that rotation every frame: the body stays upright and level, and its lift really points up.

// Bigger than the base mimic (docs/state.md, page 2), with thinner limbs than a plain scale-up.
const LIMB_THICKNESS = 0.55
const HIP_HEIGHT = 0.9
const LIFT = BOSS_SCALE * 1.0 - HIP_HEIGHT

type Visual = {
  rig: Entity
  upright: Entity
  body: MimicVisual
  hitbox: Entity | null
  mine: boolean
  clickClass: number
  // The boss player's last position and smoothed speed, for the walk.
  last: Vector3 | null
  speed: number
  // How long its own player's camera has been too close, or far enough again, in seconds (clearView).
  pressed: number
}

let visual: Visual | null = null
// The boss's own moves, from the telegraphs: wind-up until the impact, then strike and recovery.
let moveTimeline: { windupUntil: number; strikeUntil: number; recoveryUntil: number } | null = null

export function isPossessedHitbox(entity: Entity): boolean {
  return visual !== null && visual.hitbox === entity
}

export function flashPossessedMimic(): void {
  if (visual) flashMimicVisual(visual.body, FEEDBACK.bodyFlashMs)
}

// The berserk's look and its first jolt (berserk-fx.ts).
export function setPossessedEnraged(on: boolean): void {
  if (visual) setEnraged(visual.body, on)
}

export function joltPossessedMimic(strength: number): void {
  if (visual) joltMimicVisual(visual.body, strength)
}

// Where a hit on the boss shows: above the boss player's avatar.
export function getPossessedHitPoint(): Vector3 | null {
  const boss = getMatchState()?.bossAddress ?? ''
  const entity = boss ? findPlayerEntity(boss) : null
  const at = entity !== null ? Transform.getOrNull(entity)?.position : undefined
  return at ? Vector3.create(at.x, at.y + BOSS_SCALE * 1.6, at.z) : null
}

export function onBossMoveTelegraphed(windupMs: number): void {
  const now = Date.now()
  moveTimeline = { windupUntil: now + windupMs, strikeUntil: now + windupMs + 250, recoveryUntil: now + windupMs + 850 }
}

// The boss's body delivers its move (mimic-visual.ts, BodyMove); its own player sees it too, through the see-through
// body (it saw nothing of its moves but the floor's warning: founder, 24 Nov).
export function startPossessedMove(id: number, kind: AttackKind, dirX: number, dirZ: number, reach: number, windupMs: number, travelMs: number): void {
  if (visual) startBodyMove(visual.body, id, kind, dirX, dirZ, reach, windupMs, travelMs)
}

export function stopPossessedMove(id: number): void {
  if (visual) stopBodyMove(visual.body, id)
}

function destroy(): void {
  if (!visual) return
  destroyMimicVisual(visual.body)
  if (visual.hitbox !== null) {
    pointerEventsSystem.removeOnPointerDown(visual.hitbox)
    engine.removeEntity(visual.hitbox)
  }
  engine.removeEntity(visual.upright)
  visual = null
  moveTimeline = null
  console.log('[CLIENT] possessed mimic removed')
}

// Baton and pistol hit by clicking the body; the Shooter's gun uses the global click and the raycast.
function updateClick(current: Visual): void {
  if (current.hitbox === null) return
  const classId = getMyPlayer()?.classId ?? ClassId.None
  if (classId === current.clickClass) return
  pointerEventsSystem.removeOnPointerDown(current.hitbox)
  current.clickClass = classId
  const range = classId === ClassId.Bulwark ? WEAPONS.baton.range : classId === ClassId.Medic ? WEAPONS.pistol.range : 0
  if (range === 0) return
  pointerEventsSystem.onPointerDown(
    {
      entity: current.hitbox,
      opts: { button: InputAction.IA_POINTER, hoverText: `${CLASS_INFO[classId].weapon}: hit the boss`, maxDistance: range + MIMIC.radius * BOSS_SCALE + 1 }
    },
    () => {
      if (!tryHeroAttack(classId, getPossessedHitPoint())) return
      room.send('attackMimic', {}).catch((error) => console.error('[CLIENT] attackMimic failed', error))
    }
  )
}

function currentPose(): Pose {
  if (getMimic()?.state.action === MimicAction.Stunned) return 'stunned'
  if (!moveTimeline) return 'idle'
  const now = Date.now()
  if (now < moveTimeline.windupUntil) return 'windup'
  if (now < moveTimeline.strikeUntil) return 'strike'
  if (now < moveTimeline.recoveryUntil) return 'recovery'
  moveTimeline = null
  return 'idle'
}

export function possessedMimicSystem(dt: number): void {
  const rig = getBossRig()
  const attach = rig ? AvatarAttach.getOrNull(rig.entity) : null
  const attachedTo = attach?.avatarId?.toLowerCase() ?? ''

  // Show only when the synced attachment names the boss: an AvatarAttach without avatarId would
  // attach to the local player instead.
  // The end screen's cinematic shows its own mimic (end-cinematic.ts).
  const shouldShow = rig !== null && attach !== null && rig.address !== '' && attachedTo === rig.address && !isEndCinematicRunning()
  if (!shouldShow) {
    destroy()
    return
  }

  if (visual && visual.rig !== rig.entity) destroy()
  if (!visual) {
    // The rig is synced without its Transform; the client gives it a local one to hang children from.
    if (!Transform.has(rig.entity)) Transform.create(rig.entity, {})
    const upright = engine.addEntity()
    Transform.create(upright, { parent: rig.entity })
    const body = buildMimicVisual(upright, BOSS_SCALE, Vector3.create(0, LIFT, 0), LIMB_THICKNESS)
    const mine = rig.address === getMyAddress()
    visual = { rig: rig.entity, upright, body, hitbox: null, mine, clickClass: -1, last: null, speed: 0, pressed: 0 }
    // The boss's own body is as solid as anyone sees it (founder, 26 Nov: "j'aimerais qu'on enlève la transparence
    // quand on joue le boss"; it was see-through at 0.5 so it did not block the view). No hitbox on one's own body.
    if (!mine) {
      const hitbox = engine.addEntity()
      const size = MIMIC.radius * 2 * BOSS_SCALE
      Transform.create(hitbox, { parent: upright, position: Vector3.create(0, LIFT, 0), scale: Vector3.create(size, size, size) })
      MeshCollider.setSphere(hitbox, ColliderLayer.CL_POINTER | ColliderLayer.CL_CUSTOM1)
      visual.hitbox = hitbox
    }
    console.log('[CLIENT] possessed mimic built')
  }
  updateClick(visual)
  if (visual.mine) clearView(visual, dt)

  // Cancel the hip's own rotation, written back by the Explorer every frame, and the avatar's: the body keeps its
  // facing in the base whichever way its player turns, and only its legs step the new way (founder, 23 Nov, of the
  // mimic: "un organisme vivant très différent"; done then for the computer mimic, "later" for the player's; 26 Nov:
  // "que les pattes suivent le mouvement mais sans tourner, de manière non humaine"). The rig's Transform is relative
  // to the avatar, so the body's rotation in the base is avatar x hip x upright: upright undoes both.
  const hip = Transform.getOrNull(visual.rig)?.rotation
  const avatar = findPlayerEntity(rig.address)
  const turned = avatar !== null ? Transform.getOrNull(avatar)?.rotation ?? null : null
  const upright = Transform.getMutable(visual.upright)
  if (hip) {
    const level = Quaternion.create(-hip.x, -hip.y, -hip.z, hip.w)
    upright.rotation = turned ? Quaternion.multiply(level, Quaternion.create(-turned.x, -turned.y, -turned.z, turned.w)) : level
  }
  // The possession (the switch): hidden in the cocoon, the mimic pops out at the reveal (possession-fx.ts).
  const grow = possessionBodyScale()
  if (Math.abs(upright.scale.x - grow) > 0.001) upright.scale = Vector3.create(grow, grow, grow)
  const pose = currentPose()
  setPose(visual.body, pose)
  // The body's frame is the base's own (it does not turn): a move's direction and the walk are given as they are.
  setRoar(visual.body, possessionRoar())
  const bossEntity = findPlayerEntity(rig.address)
  const bossAt = bossEntity !== null ? Transform.getOrNull(bossEntity)?.position : undefined
  if (animateMimicVisual(visual.body, dt, 1, bossMotion(visual, rig.address, dt), Quaternion.Identity(), bossAt ?? null, visual.mine) > 0) {
    const at = bossAt
    if (at) playMimicStep(at)
  }
}

// The player-boss's own mass goes see-through while a wall presses its camera into it, and only then (BOSS_CLOSE; founder,
// 30 Nov: "pouvoir le mettre transparent dans le cas où la caméra est vraiment très très proche, sans abuser car ça doit
// être exceptionnel").
function clearView(current: Visual, dt: number): void {
  const distance = getRigDistance()
  const on = current.body.massFaint
  const change = on ? distance === null || distance > BOSS_CLOSE.leave : distance !== null && distance < BOSS_CLOSE.enter
  current.pressed = change ? current.pressed + dt : 0
  if (current.pressed < BOSS_CLOSE.holdSeconds) return
  current.pressed = 0
  setMassSeeThrough(current.body, !on)
  console.log(`[CLIENT] own body ${on ? 'solid' : 'see-through'}, camera at ${distance === null ? 'none' : distance.toFixed(2)} m`)
}

// The walk follows the boss player's own movement, in the base's frame, which is the body's (it does not turn).
function bossMotion(current: Visual, address: string, dt: number): Motion | null {
  const entity = findPlayerEntity(address)
  const transform = entity !== null ? Transform.getOrNull(entity) : null
  if (!transform) return null
  const at = transform.position
  const last = current.last
  current.last = Vector3.clone(at)
  if (!last || dt <= 0) return null
  const dx = at.x - last.x
  const dz = at.z - last.z
  current.speed += (Math.sqrt(dx * dx + dz * dz) / dt - current.speed) * Math.min(1, dt * 10)
  return { speed: current.speed, dirX: dx, dirZ: dz }
}

