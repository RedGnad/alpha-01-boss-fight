import { ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { CLASS_INFO, ClassId } from '../shared/classes'
import { Minion } from '../shared/components'
import { FEEDBACK, HIT_FEEL, MINIONS, Phase, WEAPONS } from '../shared/config'
import { room } from '../shared/messages'
import { tryHeroAttack } from './hero-attack'
import { animateMimicVisual, buildMimicVisual, destroyMimicVisual, flashMimicVisual, joltMimicVisual, MimicVisual, Motion, setPose } from './mimic-visual'
import { playSfxAt, SFX } from './sounds'
import { getMatchState, getMyPlayer } from './state'
import { shipEntities } from './ship-space'

// The small mimics of the final (server/minions.ts, founder, 20 Nov), drawn by every client from the server's synced
// entities: the mimic's own black body at MINIONS.scale, walking toward its prey, with a hitbox the Shooter's ray
// stops on (custom layer 1, as the mimic's) and the baton or the pistol clicks (docs: interactivity/click-events).

// `at`: where the body follows its server place; `biteAt`: when it last bit (the lunge's clock).
type Shown = { display: Entity; body: MimicVisual; hitbox: Entity; minionId: number; health: number; clickClass: number; speed: number; at: Vector3; biteAt: number }

// A small mimic's bite (founder, 27 Nov: "les bébés mimic n'ont pas d'animation d'attaque, il leur faudrait une
// animation d'attaque rapide juste pour eux, vu qu'ils attaquent rapidement"): at the bite the body snaps `lunge`
// metres at its hero in `outMs`, its tentacles lashing (the mimic's own strike pose) for `strikeMs`, and is back
// by `backMs`. The server's 'bite' says which one (its id in amount).
const BITE = { lunge: 0.6, outMs: 70, strikeMs: 170, backMs: 280 }

const shown = new Map<Entity, Shown>()
const hitboxes = new Map<Entity, number>()
const FOLLOW_RATE = 10

export function isMinionHitbox(entity: Entity): boolean {
  return hitboxes.has(entity)
}

function weaponRange(classId: number): number {
  if (classId === ClassId.Bulwark) return WEAPONS.baton.range
  if (classId === ClassId.Medic) return WEAPONS.pistol.range
  return 0
}

// The click follows the local player's class: the Shooter fires with the global click instead.
function updateClick(current: Shown): void {
  const classId = getMyPlayer()?.classId ?? ClassId.None
  if (classId === current.clickClass) return
  pointerEventsSystem.removeOnPointerDown(current.hitbox)
  current.clickClass = classId
  const range = weaponRange(classId)
  if (range === 0) return
  const id = current.minionId
  pointerEventsSystem.onPointerDown(
    { entity: current.hitbox, opts: { button: InputAction.IA_POINTER, hoverText: `${CLASS_INFO[classId].weapon}: hit it`, maxDistance: range + MINIONS.radius + 1 } },
    () => {
      const at = Transform.getOrNull(current.display)?.position
      if (!tryHeroAttack(classId, at ? Vector3.create(at.x, at.y + MINIONS.scale, at.z) : null)) return
      room.send('attackMinion', { minionId: id }).catch((error) => console.error('[CLIENT] attackMinion failed', error))
    }
  )
}

function build(source: Entity, minionId: number, health: number): Shown {
  const at = Transform.get(source)
  const display = engine.addEntity()
  Transform.create(display, { position: Vector3.clone(at.position), rotation: at.rotation })
  // A plain core for the small ones (mimic-visual.ts, CLUMP): there are many of them, and they are small.
  const body = buildMimicVisual(display, MINIONS.scale, Vector3.create(0, MINIONS.scale, 0), 1, false)
  const hitbox = engine.addEntity()
  const size = MINIONS.radius * 2
  Transform.create(hitbox, { parent: display, position: Vector3.create(0, MINIONS.scale, 0), scale: Vector3.create(size, size, size) })
  MeshCollider.setSphere(hitbox, ColliderLayer.CL_POINTER | ColliderLayer.CL_CUSTOM1)
  hitboxes.set(hitbox, minionId)
  return { display, body, hitbox, minionId, health, clickClass: -1, speed: 0, at: Vector3.clone(at.position), biteAt: 0 }
}

function destroy(source: Entity): void {
  const current = shown.get(source)
  if (!current) return
  // Gone in a fight: it died (the round's end clears them silently).
  const phase = getMatchState()?.phase
  if (phase === Phase.Hunt || phase === Phase.Final) playSfxAt(SFX.minionDeath, Transform.get(current.display).position, 0.8)
  pointerEventsSystem.removeOnPointerDown(current.hitbox)
  hitboxes.delete(current.hitbox)
  destroyMimicVisual(current.body)
  engine.removeEntity(current.hitbox)
  engine.removeEntity(current.display)
  shown.delete(source)
}

export function setupMinionsView(): void {
  room.onMessage('fx', (data) => {
    if (data.kind !== 'bite') return
    for (const current of shown.values()) if (current.minionId === data.amount) current.biteAt = Date.now()
  })
}

export function minionsViewSystem(dt: number): void {
  const alive = new Set<Entity>()
  for (const [entity, minion] of shipEntities(Minion, Transform)) {
    alive.add(entity)
    let current = shown.get(entity)
    if (!current) {
      current = build(entity, minion.minionId, minion.health)
      shown.set(entity, current)
    }
    updateClick(current)
    // A hit: the body flashes.
    if (minion.health < current.health) {
      flashMimicVisual(current.body, FEEDBACK.bodyFlashMs)
      joltMimicVisual(current.body, HIT_FEEL.minionJolt)
    }
    current.health = minion.health

    const target = Transform.get(entity)
    const transform = Transform.getMutable(current.display)
    const before = current.at
    const position = Vector3.lerp(before, target.position, Math.min(1, dt * FOLLOW_RATE))
    current.at = position
    transform.rotation = target.rotation
    // The bite: out fast along its heading, back slower.
    const since = Date.now() - current.biteAt
    const biting = since < BITE.backMs
    const out = !biting ? 0 : since < BITE.outMs ? since / BITE.outMs : 1 - (since - BITE.outMs) / (BITE.backMs - BITE.outMs)
    const ahead = Vector3.rotate(Vector3.Forward(), target.rotation)
    transform.position = Vector3.create(position.x + ahead.x * BITE.lunge * out, position.y, position.z + ahead.z * BITE.lunge * out)
    setPose(current.body, biting && since < BITE.strikeMs ? 'strike' : 'idle')
    const dx = position.x - before.x
    const dz = position.z - before.z
    current.speed += ((dt > 0 ? Math.sqrt(dx * dx + dz * dz) / dt : 0) - current.speed) * Math.min(1, dt * 10)
    const r = transform.rotation
    const local = Vector3.rotate(Vector3.create(dx, 0, dz), Quaternion.create(-r.x, -r.y, -r.z, r.w))
    const motion: Motion = { speed: current.speed, dirX: local.x, dirZ: local.z }
    animateMimicVisual(current.body, dt, 1.6, motion)
  }
  for (const entity of Array.from(shown.keys())) if (!alive.has(entity)) destroy(entity)
}
