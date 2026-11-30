import { engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { Minion } from '../shared/components'
import { ABILITIES, AidKind, MINIONS, Phase, SLOW_FIELD } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { floorHeight, freeDistance, hasLineOfSight, inReactorHall, onReactorPlatform } from '../shared/ship-layout'
import { damagePlayer, getActiveHeroes, getServerPlayerPosition, heroStrength, sendFx } from './combat'
import { isAidActive } from './consoles'
import { log } from './log'
import { getPhase, onPhaseChange } from './match'
import { Navigator } from './nav'
import { perShip, syncShipEntity, toScene } from './ships'
import { springTrapAt } from './traps'

// The small mimics of the final (founder, 20 Nov; MINIONS in config.ts): the boss, standing on the reactor's central
// platform (founder, 21 Nov), summons a few of them; each one chases the nearest standing hero on its own and bites, and a few hits kill it.
// Server entities with a synced Transform and Minion state, moved along the waypoints like the computer allies;
// the clients draw them (client/minions-view.ts) and send the hits, which the server checks here and in combat.ts.

// `heldUntil`: a Shooter's trap holds it in place until then; it still bites who stands against it.
type Live = { id: number; entity: Entity; nav: Navigator; health: number; nextBiteAt: number; heldUntil: number }

const S = perShip(() => ({
  minions: new Map<number, Live>(),
  nextId: 1,
  finalStartedAt: 0,
  lastSummonAt: 0,
  stepTimer: 0,
  targets: new Map<number, number>()
}))

export function initMinions(): void {
  onPhaseChange((phase) => {
    if (phase === Phase.Final) {
      S.finalStartedAt = Date.now()
      S.lastSummonAt = 0
    } else {
      clearMinions()
    }
  })
}

function clearMinions(): void {
  for (const minion of S.minions.values()) engine.removeEntity(minion.entity)
  S.minions.clear()
}

export function inReactorRoom(x: number, z: number): boolean {
  return inReactorHall(x, z)
}

// When the boss may summon next: firstAfterMs into the final, then cooldownMs after each summon.
export function summonReadyAt(): number {
  if (getPhase() !== Phase.Final) return Infinity
  return Math.max(S.finalStartedAt + MINIONS.firstAfterMs, S.lastSummonAt > 0 ? S.lastSummonAt + MINIONS.cooldownMs : 0)
}

export function canSummon(now: number): boolean {
  return getPhase() === Phase.Final && now >= summonReadyAt() && S.minions.size < MINIONS.maxAlive
}

// The boss at (x, z) summons: a ring of small mimics around it, never more than maxAlive in all.
export function summonAt(x: number, z: number, source: string): boolean {
  const now = Date.now()
  if (!canSummon(now) || !onReactorPlatform(x, z)) return false
  S.lastSummonAt = now
  const count = Math.min(MINIONS.count, MINIONS.maxAlive - S.minions.size)
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2
    let px = x + Math.cos(angle) * MINIONS.spawnRing
    let pz = z + Math.sin(angle) * MINIONS.spawnRing
    if (!hasLineOfSight(x, z, px, pz)) {
      px = x
      pz = z
    }
    spawn(px, pz)
  }
  log(`${source} summons ${count} small mimics`)
  sendFx('summoned', source, count)
  return true
}

function spawn(x: number, z: number): void {
  const entity = engine.addEntity()
  const id = S.nextId++
  Transform.create(entity, { position: toScene(Vector3.create(x, floorHeight(x, z), z)) })
  Minion.create(entity, { minionId: id, health: MINIONS.health, maxHealth: MINIONS.health })
  syncShipEntity(entity, [Transform.componentId, Minion.componentId])
  S.minions.set(id, { id, entity, nav: new Navigator(x, z), health: MINIONS.health, nextBiteAt: Date.now() + 800, heldUntil: 0 })
}

// A hit on a small mimic; false when it is gone already.
export function damageMinion(id: number, amount: number, source: string): boolean {
  const minion = S.minions.get(id)
  if (!minion) return false
  const dealt = Math.max(1, Math.round(amount))
  minion.health = Math.max(0, minion.health - dealt)
  sendFx('minionHit', source, dealt)
  if (minion.health > 0) {
    Minion.getMutable(minion.entity).health = minion.health
    return true
  }
  engine.removeEntity(minion.entity)
  S.minions.delete(id)
  log(`small mimic ${id} destroyed by ${source}`)
  return true
}

// Shoves a small mimic, short of walls; not one that a trap holds.
export function pushMinion(id: number, dirX: number, dirZ: number, metres: number): void {
  const minion = S.minions.get(id)
  if (!minion || Date.now() < minion.heldUntil) return
  const reach = freeDistance(minion.nav.x, minion.nav.z, dirX, dirZ, metres, MINIONS.radius * 0.6)
  if (reach > 0.05) minion.nav.place(minion.nav.x + dirX * reach, minion.nav.z + dirZ * reach)
}

// The small mimics standing where `inside` says (the purge, purge.ts).
export function minionsWhere(inside: (x: number, z: number) => boolean): number[] {
  return Array.from(S.minions.values())
    .filter((minion) => inside(minion.nav.x, minion.nav.z))
    .map((minion) => minion.id)
}

export function getMinionPosition(id: number): Vector3 | null {
  const minion = S.minions.get(id)
  return minion ? Vector3.create(minion.nav.x, floorHeight(minion.nav.x, minion.nav.z), minion.nav.z) : null
}

export function listMinions(): { id: number; position: Vector3 }[] {
  return Array.from(S.minions.values()).map((minion) => ({ id: minion.id, position: Vector3.create(minion.nav.x, floorHeight(minion.nav.x, minion.nav.z), minion.nav.z) }))
}

// The nearest small mimic within `range` of (x, z) and in sight, for the computer allies.
export function nearestMinion(x: number, z: number, range: number): { id: number; position: Vector3 } | null {
  let best: { id: number; position: Vector3 } | null = null
  let bestDist = range
  for (const minion of listMinions()) {
    const dist = distance2d(x, z, minion.position.x, minion.position.z)
    if (dist <= bestDist && hasLineOfSight(x, z, minion.position.x, minion.position.z)) {
      best = minion
      bestDist = dist
    }
  }
  return best
}

// A small mimic's place around the hero it chases: on a ring inside its bite range, at an angle of its own (the golden
// angle apart, so any few of them spread evenly), or the hero's own spot when a wall stands in between.
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
function slotAround(id: number, x: number, z: number): { x: number; z: number } {
  const angle = id * GOLDEN_ANGLE
  const dirX = Math.cos(angle)
  const dirZ = Math.sin(angle)
  const reach = Math.min(MINIONS.slotRadius, freeDistance(x, z, dirX, dirZ, MINIONS.slotRadius, MINIONS.radius * 0.6))
  return { x: x + dirX * reach, z: z + dirZ * reach }
}

// Two small mimics closer than their bodies push each other apart, each by half the overlap (the separation rule of
// Reynolds' boids), stopped at walls.
function separate(): void {
  const now = Date.now()
  const list = Array.from(S.minions.values())
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i].nav
      const b = list[j].nav
      let dx = b.x - a.x
      let dz = b.z - a.z
      let gap = Math.sqrt(dx * dx + dz * dz)
      if (gap >= MINIONS.spacing) continue
      if (gap < 0.01) {
        dx = Math.cos(list[j].id)
        dz = Math.sin(list[j].id)
        gap = 1
      } else {
        dx /= gap
        dz /= gap
      }
      const push = (MINIONS.spacing - Math.min(gap, MINIONS.spacing)) / 2
      const pushA = Math.min(push, freeDistance(a.x, a.z, -dx, -dz, push, 0.5))
      const pushB = Math.min(push, freeDistance(b.x, b.z, dx, dz, push, 0.5))
      // One that a trap holds is not pushed out of it.
      if (now >= list[i].heldUntil) a.place(a.x - dx * pushA, a.z - dz * pushA)
      if (now >= list[j].heldUntil) b.place(b.x + dx * pushB, b.z + dz * pushB)
    }
  }
}

// A small mimic on a Shooter's trap springs it: all of them within the trap's reach are held for its time and take its
// damage, as the mimic does (traps.ts; founder, 30 Nov). The clients draw a cage round each (traps-view.ts).
function springTraps(now: number): void {
  for (const minion of Array.from(S.minions.values())) {
    if (now < minion.heldUntil) continue
    const trap = springTrapAt(minion.nav.x, minion.nav.z)
    if (!trap) continue
    const caught = minionsWhere((x, z) => distance2d(x, z, trap.x, trap.z) <= ABILITIES.trap.triggerRadius)
    log(`trap of ${trap.owner} holds ${caught.length} small mimics`)
    for (const id of caught) {
      const held = S.minions.get(id)
      if (held) held.heldUntil = now + ABILITIES.trap.holdMs
      sendFx('trappedSmall', trap.owner, id)
      damageMinion(id, heroStrength(ABILITIES.trap.damage), trap.owner)
    }
  }
}

export function minionSystem(dt: number): void {
  if (S.minions.size === 0 || getPhase() !== Phase.Final) return
  S.stepTimer += dt
  if (S.stepTimer * 1000 < MINIONS.stepMs) return
  const elapsed = S.stepTimer
  S.stepTimer = 0
  const now = Date.now()
  const heroes = getActiveHeroes()
  S.targets.clear()
  springTraps(now)
  for (const minion of S.minions.values()) {
    let best: { address: string; at: Vector3 } | null = null
    let bestDist = Infinity
    for (const address of heroes) {
      const at = getServerPlayerPosition(address)
      if (!at) continue
      const dist = distance2d(minion.nav.x, minion.nav.z, at.x, at.z)
      if (dist < bestDist) {
        best = { address, at }
        bestDist = dist
      }
    }
    if (!best) continue
    // The force field (the bridge console) slows them in the reactor room as it slows the mimic (founder, 22 Nov).
    const slowed = isAidActive(AidKind.ReactorLock) && inReactorRoom(minion.nav.x, minion.nav.z)
    const speed = MINIONS.speed * (slowed ? SLOW_FIELD.speedFactor : 1)
    // Each one heads for a place of its own around its hero (the action games' attack slots), not for the hero's
    // own position, so the swarm surrounds the hero instead of piling up in one spot (founder, 23 Nov).
    const slot = slotAround(minion.id, best.at.x, best.at.z)
    if (now >= minion.heldUntil && distance2d(minion.nav.x, minion.nav.z, slot.x, slot.z) > 0.3) minion.nav.follow(slot.x, slot.z, speed, elapsed)
    if (bestDist <= MINIONS.biteRange && now >= minion.nextBiteAt && hasLineOfSight(minion.nav.x, minion.nav.z, best.at.x, best.at.z)) {
      minion.nextBiteAt = now + MINIONS.biteEveryMs
      damagePlayer(best.address, MINIONS.damage, `minion ${minion.id}`)
      // Its "bite" sounds where it is (sounds.ts).
      sendFx('bite', best.address, minion.id)
    }
    const yaw = (Math.atan2(best.at.x - minion.nav.x, best.at.z - minion.nav.z) * 180) / Math.PI
    S.targets.set(minion.id, yaw)
  }
  separate()
  for (const minion of S.minions.values()) {
    const yaw = S.targets.get(minion.id)
    if (yaw === undefined) continue
    const transform = Transform.getMutable(minion.entity)
    transform.position = toScene(Vector3.create(minion.nav.x, floorHeight(minion.nav.x, minion.nav.z), minion.nav.z))
    transform.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
  }
}
