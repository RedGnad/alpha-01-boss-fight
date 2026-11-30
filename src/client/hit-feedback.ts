import { Billboard, BillboardMode, engine, Entity, Material, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { BotBody } from '../shared/components'
import { FEEDBACK, HIT_FEEL, MimicMode, SHOT_FEEL, WEAPONS } from '../shared/config'
import { room } from '../shared/messages'
import { isMeBoss } from './boss-controls'
import { flashComputerMimic, getComputerMimicHitPoint } from './computer-mimic'
import { playActionEmote } from './emotes'
import { flashPossessedMimic, getPossessedHitPoint } from './mimic'
import { Blow, showBlow } from './melee-fx'
import { impactBurst, launchBolt } from './shot-fx'
import { kickRig } from './shoulder-camera'
import { findPlayerEntity, getMimic, getMyAddress, getPlayers } from './state'
import { shipEntities } from './ship-space'

// Clear feedback when a hit lands and when one is taken (founder, 18 Nov). On the target: the body flashes and a
// damage number rises above it, seen by everyone (docs: 3d-content-essentials/text, TextShape; entity-positioning,
// Billboard). For the attacker: a hit marker on the reticle. For the one hit: a red flash, the number on screen and
// a flinch on the avatar (the default emote getHit, upper body; docs: interactivity/avatars/avatar-animations).
// The computer allies' attacks draw a tracer (gun, pistol) or a spark (baton) from their body to the target.

type Floating = { entity: Entity; start: Vector3; bornAt: number; size: number }
type Flash = { entity: Entity; until: number }

const floating: Floating[] = []
const flashes: Flash[] = []
let hitMarkerUntil = 0
let hurtUntil = 0
let hurtText = ''
// What dealt it, when the ship did (a turret, the purge); empty for any other hit.
let hurtSource = ''
// How strong it shows, 0 to 1: the boss's ordinary hits are faint (FEEDBACK.bossHit; founder, 30 Nov: "il faudrait un
// peu atténuer les effets rouges de l'écran quand on est le boss et qu'on se fait tirer dessus... ça peut devenir
// lassant, et c'est normal de se prendre des tirs. On peut garder les effets forts pour quand on se prend une purge").
let hurtWeight = 1

const SHIP_CYAN = Color4.create(0.3, 0.9, 1, 1)
const PURGE_SOURCE = 'REACTOR PURGE'
// The baton is electric: its blow bursts blue-white where it lands.
const BATON_SPARK = Color3.create(0.6, 0.85, 1)
const BATON_REACH = 1.3
const MEDIC_GREEN = Color3.create(0.3, 1, 0.5)

export function isHitMarkerShowing(): boolean {
  return Date.now() < hitMarkerUntil
}

// The last hit this player took, while it shows: the screen flash, the number and, from the ship, its source.
export function getHurtFeedback(): { strength: number; text: string; source: string; weight: number } | null {
  const left = hurtUntil - Date.now()
  if (left <= 0) return null
  return { strength: left / FEEDBACK.hurtFlashMs, text: hurtText, source: hurtSource, weight: hurtWeight }
}

function floatNumber(at: Vector3, text: string, color: Color4, size: number): void {
  const entity = engine.addEntity()
  // Numbers born together stack upward instead of overlapping (measured 18 Nov: a 4 and a 3 landing on the same
  // frame read as 43), with a little sideways jitter.
  const now = Date.now()
  const recent = floating.filter((item) => now - item.bornAt < 350).length
  const start = Vector3.create(at.x + (Math.random() - 0.5) * 0.8, at.y + recent * 0.5, at.z + (Math.random() - 0.5) * 0.8)
  Transform.create(entity, { position: start })
  TextShape.create(entity, { text, fontSize: size, textColor: color, outlineWidth: 0.25, outlineColor: Color3.Black() })
  Billboard.create(entity, { billboardMode: BillboardMode.BM_Y })
  Transform.getMutable(entity).scale = Vector3.create(HIT_FEEL.popScale, HIT_FEEL.popScale, HIT_FEEL.popScale)
  floating.push({ entity, start, bornAt: Date.now(), size })
}

function targetHitPoint(): Vector3 | null {
  const mode = getMimic()?.state.mode
  if (mode === MimicMode.Computer) return getComputerMimicHitPoint()
  if (mode === MimicMode.Possessed) return getPossessedHitPoint()
  return null
}

function bodyPositionOf(address: string): Vector3 | null {
  if (address.startsWith('bot:')) {
    for (const [entity, body] of shipEntities(BotBody)) {
      if (body.address === address) return Transform.getOrNull(entity)?.position ?? null
    }
    return null
  }
  const entity = findPlayerEntity(address)
  return entity !== null ? Transform.getOrNull(entity)?.position ?? null : null
}

// Another Bulwark's chain, counted from its blows: which comes next, and when the last one landed.
const chains = new Map<string, { step: number; at: number }>()
const CHAIN: Blow[] = ['swing', 'jab', 'heavy']
const CHAIN_MS = 1100

// The blow of a Bulwark that is not this player, on its body, turned to what it hits.
function showOthersBlow(address: string, to: Vector3, heavy: boolean): void {
  const now = Date.now()
  const chain = chains.get(address)
  const step = chain && now - chain.at <= CHAIN_MS ? (chain.step + 1) % CHAIN.length : 0
  chains.set(address, { step, at: now })
  const blow: Blow = heavy ? 'heavy' : CHAIN[step]
  showBlow(
    blow,
    () => {
      const at = bodyPositionOf(address)
      return at ? { at, yaw: (Math.atan2(to.x - at.x, to.z - at.z) * 180) / Math.PI } : null
    },
    heavy ? 480 : 0
  )
}

// Where the muzzle of a gun held in the players' own pose stands, for a body at `from` that faces `to` (SHOT_FEEL).
function muzzleOf(from: Vector3, to: Vector3, classId: number): Vector3 {
  const gun = classId === ClassId.Medic ? SHOT_FEEL.pistol.muzzleWorld : SHOT_FEEL.muzzleWorld
  const away = Math.max(0.01, Math.hypot(to.x - from.x, to.z - from.z))
  const wayX = (to.x - from.x) / away
  const wayZ = (to.z - from.z) / away
  return Vector3.create(from.x + wayX * gun.forward + wayZ * gun.right, from.y + gun.up, from.z + wayZ * gun.forward - wayX * gun.right)
}

// A hit on the mimic or the boss, by anyone.
function onHit(attacker: string, amount: number): void {
  const mine = attacker === getMyAddress()
  const at = targetHitPoint()
  const big = amount >= 30
  const from = bodyPositionOf(attacker)
  const baton = getPlayers().find((player) => player.address === attacker)?.classId === ClassId.Bulwark
  // The combo's last blow (BATON_COMBO.factors): the heaviest of the three.
  const heavy = baton && amount >= WEAPONS.baton.damage * 1.4
  // A player's baton: the blow bursts at the baton's end, on the way to the body (a computer ally's: onBotAttack).
  if (baton && from && at && !attacker.startsWith('bot:')) {
    const gap = Math.hypot(at.x - from.x, at.z - from.z)
    const reach = Math.min(BATON_REACH, gap * 0.7) / Math.max(0.01, gap)
    impactBurst(Vector3.create(from.x + (at.x - from.x) * reach, from.y + 1.25, from.z + (at.z - from.z) * reach), heavy ? HIT_FEEL.heavyBurst : HIT_FEEL.batonBurst, BATON_SPARK)
  }
  // Another player's blow or round, seen as it lands (a computer ally's: onBotAttack; this player's own: at the click).
  const other = !mine && !attacker.startsWith('bot:') ? getPlayers().find((player) => player.address === attacker) : undefined
  if (other && from && at) {
    if (other.classId === ClassId.Bulwark) showOthersBlow(attacker, at, heavy)
    else launchBolt(muzzleOf(from, at, other.classId), at, true, other.classId === ClassId.Shooter && big, other.classId === ClassId.Medic ? MEDIC_GREEN : undefined)
  }
  // The boss reads its own losses on screen (below), not in numbers floating inside its own body.
  if (at && !isMeBoss()) floatNumber(at, `${amount}`, mine ? Color4.create(1, 0.85, 0.2, 1) : Color4.create(1, 1, 1, 0.9), big ? 9 : mine ? 6 : 4.5)
  if (getMimic()?.state.mode === MimicMode.Possessed) flashPossessedMimic()
  else flashComputerMimic()
  if (mine) hitMarkerUntil = Date.now() + FEEDBACK.hitMarkerMs
  // The boss feels the hits it takes.
  if (isMeBoss()) {
    showBossHit(FEEDBACK.hurtFlashMs * 0.6, amount, '', FEEDBACK.bossHit)
    kickRig(0, HIT_FEEL.hurtShake * Math.min(1, amount / 30))
  }
}

// A hit on the boss, on its own player's screen; a faint one does not cover a strong one that still shows.
function showBossHit(ms: number, amount: number, source: string, weight: number): void {
  const now = Date.now()
  if (now < hurtUntil && weight < hurtWeight) return
  hurtUntil = now + ms
  hurtText = `-${amount}`
  hurtSource = source
  hurtWeight = weight
}

// A hit from the consoles' aids in the final (server: final.ts turrets, purge.ts): the number rises over the boss in
// the ship's cyan for everyone, and the boss reads on screen what hit it (founder, 22 Nov: "rien n'indique que les
// consoles servent à quelque chose").
function onAidHit(source: string, amount: number): void {
  const at = targetHitPoint()
  if (at && !isMeBoss()) floatNumber(at, `${amount}`, SHIP_CYAN, amount >= 30 ? 9 : 5.5)
  if (getMimic()?.state.mode === MimicMode.Possessed) flashPossessedMimic()
  else flashComputerMimic()
  if (isMeBoss()) {
    // In full for the purge; a turret's round is one more shot, named.
    const purge = source === PURGE_SOURCE
    showBossHit(FEEDBACK.hurtFlashMs * (purge ? 1.5 : 0.8), amount, source, purge ? 1 : FEEDBACK.bossHit)
    kickRig(0, HIT_FEEL.hurtShake * (purge ? 1 : 0.4))
  }
}

// A hero took a hit.
function onHurt(victim: string, amount: number): void {
  if (victim === getMyAddress()) {
    hurtUntil = Date.now() + FEEDBACK.hurtFlashMs
    hurtText = `-${amount}`
    hurtSource = ''
    hurtWeight = 1
    playActionEmote('hurt')
    kickRig(0, HIT_FEEL.hurtShake)
    return
  }
  const at = bodyPositionOf(victim)
  if (at) floatNumber(Vector3.create(at.x, at.y + 2.3, at.z), `-${amount}`, Color4.create(1, 0.3, 0.25, 1), 5)
}

function onBotAttack(data: { address: string; classId: number; x: number; y: number; z: number }): void {
  const from = bodyPositionOf(data.address)
  const to = Vector3.create(data.x, data.y, data.z)
  if (!from) return
  if (data.classId === ClassId.Bulwark) {
    showOthersBlow(data.address, to, false)
    // The baton's burst, on the way to the body.
    const gap = Math.max(0.01, Math.hypot(to.x - from.x, to.z - from.z))
    const reach = Math.min(BATON_REACH, gap * 0.7) / gap
    impactBurst(Vector3.create(from.x + (to.x - from.x) * reach, from.y + 1.25, from.z + (to.z - from.z) * reach), HIT_FEEL.batonBurst, BATON_SPARK)
    return
  }
  // From the gun's muzzle, not the middle of the body (founder, 30 Nov: "les tirs partent pas de la hauteur du canon
  // sur l'animation des coéquipiers"): an ally holds its gun in the players' own pose since the same evening and faces
  // what it shoots. The round is the players' own (shot-fx.ts).
  if (Vector3.distance(from, to) > 0.5) launchBolt(muzzleOf(from, to, data.classId), to, true, false, data.classId === ClassId.Medic ? MEDIC_GREEN : undefined)
}

export function hitFeedbackSystem(): void {
  const now = Date.now()
  for (let i = floating.length - 1; i >= 0; i--) {
    const item = floating[i]
    const t = (now - item.bornAt) / FEEDBACK.damageNumberMs
    if (t >= 1) {
      engine.removeEntity(item.entity)
      floating.splice(i, 1)
      continue
    }
    const transform = Transform.getMutable(item.entity)
    transform.position = Vector3.create(item.start.x, item.start.y + t * 1.2, item.start.z)
    // It pops in bigger and settles.
    const pop = 1 + (HIT_FEEL.popScale - 1) * Math.max(0, 1 - (now - item.bornAt) / HIT_FEEL.popMs)
    transform.scale = Vector3.create(pop, pop, pop)
    const text = TextShape.getMutable(item.entity)
    const color = text.textColor ?? Color4.White()
    text.textColor = Color4.create(color.r, color.g, color.b, Math.min(1, 2 * (1 - t)))
  }
  for (let i = flashes.length - 1; i >= 0; i--) {
    if (now < flashes[i].until) continue
    engine.removeEntity(flashes[i].entity)
    flashes.splice(i, 1)
  }
}

export function setupHitFeedback(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'hit') onHit(data.address, data.amount)
    // A small mimic hit (server/minions.ts): the marker on the reticle, its body flashes by itself.
    if (data.kind === 'minionHit' && data.address === getMyAddress()) hitMarkerUntil = Date.now() + FEEDBACK.hitMarkerMs
    if (data.kind === 'hurt') onHurt(data.address, data.amount)
    if (data.kind === 'turretHit') onAidHit('TURRET', data.amount)
    if (data.kind === 'purgeHit') onAidHit(PURGE_SOURCE, data.amount)
  })
  room.onMessage('botAttack', onBotAttack)
}
