import { engine, Transform } from '@dcl/sdk/ecs'
import { Color3, Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { BATON_COMBO, PISTOL_SHOT_TURNED, SHOT_FEEL, WEAPONS } from '../shared/config'
import { room } from '../shared/messages'
import { showHeavyBlowRing } from './bulwark-fx'
import { ActionEmote, playActionEmote } from './emotes'
import { aimTurn, turnToShot } from './shooter'
import { getAimRay, isRigActive } from './shoulder-camera'
import { Blow, showBlow } from './melee-fx'
import { launchBolt } from './shot-fx'
import { playSfx, playWeaponSound, SFX } from './sounds'
import { getMyAddress } from './state'

// The Bulwark's baton swing and the Medic's pistol shot, as the player sees and hears them. A click on the mimic or a
// small mimic within reach plays them and tells the server (their hitboxes' handlers: mimic.ts, computer-mimic.ts,
// minions-view.ts); a click anywhere else during a fight plays them too, with no hit (founder, 24 Nov: "on devrait
// pouvoir tirer et taper même quand le mimic n'est pas apparu ou même quand on n'est pas à portée").
// The SDK's pointer-event system runs before the scene's own systems in a tick, so a hitbox's handler has already
// played the attack when swingAtNothing looks at the same click.

// The Bulwark's combo as this client plays it (BATON_COMBO, founder 24 Nov): the swing, the jab of the other fist,
// the heavy two-handed blow. Any swing within the window plays the chain's next move, in the air too (founder, 24
// Nov: "je vois pas de combo quand je spamme l'attaque, toujours le même visuel": the chain only followed hits, and
// the lobby has nothing to hit); a pause starts it again. The server counts the damage from its own record of the
// hits and says which move landed ('combo'): the heavy blow's landing crackles (the baton is electric).
const COMBO_MOVES: ActionEmote[] = ['baton', 'batonJab', 'batonHeavy']
const COMBO_BLOWS: Blow[] = ['swing', 'jab', 'heavy']
let lastAttackAt = 0
let comboStep = 0
const PISTOL_GREEN = Color3.create(0.3, 1, 0.5)
const PISTOL_REACH = 18

// The Medic's pistol muzzle, from the feet along the avatar's heading, or toward `facing` when the body is turning
// there (SHOT_FEEL.pistol.muzzleWorld).
function pistolMuzzle(facing: Vector3 | null = null): Vector3 | null {
  const transform = Transform.getOrNull(engine.PlayerEntity)
  if (!transform) return null
  const at = SHOT_FEEL.pistol.muzzleWorld
  const toward = facing ? Vector3.create(facing.x - transform.position.x, 0, facing.z - transform.position.z) : null
  const forward = toward && Vector3.length(toward) > 0.01 ? Vector3.normalize(toward) : Vector3.rotate(Vector3.Forward(), transform.rotation)
  const right = Vector3.create(forward.z, 0, -forward.x)
  return Vector3.add(transform.position, Vector3.create(forward.x * at.forward + right.x * at.right, at.up, forward.z * at.forward + right.z * at.right))
}

// The player's own body, its feet and heading, for its blows (melee-fx.ts).
function ownBody(): { at: Vector3; yaw: number } | null {
  const transform = Transform.getOrNull(engine.PlayerEntity)
  if (!transform) return null
  const forward = Vector3.rotate(Vector3.Forward(), transform.rotation)
  return { at: transform.position, yaw: (Math.atan2(forward.x, forward.z) * 180) / Math.PI }
}

// When this player's last blow or pistol shot left, for the reticle (reticle-ui.tsx).
export function getLastAttackAt(): number {
  return lastAttackAt
}

// Where a shot in the air goes: straight out of the camera, along the reticle of the shoulder camera when it is on.
function airTarget(): Vector3 | null {
  const aim = getAimRay()
  if (aim) return Vector3.add(aim.origin, Vector3.scale(aim.direction, PISTOL_REACH))
  const camera = Transform.getOrNull(engine.CameraEntity)
  if (!camera) return null
  return Vector3.add(camera.position, Vector3.scale(Vector3.rotate(Vector3.Forward(), camera.rotation), PISTOL_REACH))
}

// `target`: what the click aimed at (a hit), else none (a swing or a shot in the air).
function playHeroAttack(classId: number, landed = true, target: Vector3 | null = null): void {
  const now = Date.now()
  if (classId === ClassId.Bulwark) {
    comboStep = now - lastAttackAt <= BATON_COMBO.windowMs ? (comboStep + 1) % COMBO_MOVES.length : 0
    playActionEmote(COMBO_MOVES[comboStep])
    showBlow(COMBO_BLOWS[comboStep], ownBody)
    // The last move's reach, drawn on the deck (BATON_COMBO.sweep).
    if (comboStep === COMBO_MOVES.length - 1) showHeavyBlowRing()
  } else {
    // The Medic: the body turns to the shot while standing, as the Shooter's does (founder, 24 Nov: "le suivi du perso
    // vers le sens de tir, comme on le fait quand on tire avec le shooter"), the arm out, a green bolt to the target or
    // into the air.
    const to = target ?? airTarget()
    const turned = to !== null && turnToShot(to)
    // Running, the body keeps its heading: the chest turns toward the aim instead (PISTOL_SHOT_TURNED).
    const turn = turned || !isRigActive() ? '' : aimTurn(now)
    playActionEmote('pistol', turn ? PISTOL_SHOT_TURNED(turn) : undefined)
    const from = pistolMuzzle(turned || turn ? to : null)
    if (from && to) launchBolt(from, to, landed && target !== null, false, PISTOL_GREEN)
  }
  lastAttackAt = now
  playWeaponSound(classId)
}

function weaponCooldown(classId: number): number {
  return classId === ClassId.Bulwark ? WEAPONS.baton.cooldownMs : WEAPONS.pistol.cooldownMs
}

// A click on a target: the swing or the shot if the weapon is ready, and whether it was. The hitboxes' handlers tell
// the server only then (founder, 26 Nov: "je peux spammer les coups et il tape à chaque, pareil pour le pistolet du
// medic": a click on the mimic played the attack with no wait, and the server took one every 0.8 cooldown).
export function tryHeroAttack(classId: number, target: Vector3 | null): boolean {
  if (Date.now() - lastAttackAt < weaponCooldown(classId)) return false
  playHeroAttack(classId, true, target)
  return true
}

export function setupHeroAttack(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'combo' && data.address === getMyAddress() && data.amount === BATON_COMBO.factors.length - 1) playSfx(SFX.stun, 0.55, 450, true)
  })
}

// A click that no hitbox took: the swing or the shot in the air, at most once per weapon cooldown (a click a hitbox
// took in the same tick counts as the last attack).
export function swingAtNothing(classId: number): void {
  if (classId !== ClassId.Bulwark && classId !== ClassId.Medic) return
  if (Date.now() - lastAttackAt < weaponCooldown(classId)) return
  playHeroAttack(classId, false)
}
