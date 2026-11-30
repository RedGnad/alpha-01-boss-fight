import { engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { Trap } from '../shared/components'
import { ABILITIES, MimicMode, Phase } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { floorHeight } from '../shared/ship-layout'
import { log } from './log'
import { getPhase, onPhaseChange } from './match'
import { perShip, syncShipEntity, toScene } from './ships'

// The Shooter's F (docs/state.md, classes): a trap thrown on the floor, after Forsaken's Taph ("Beartrap"). The
// mimic, or the player-boss, stepping on it is held in place for ABILITIES.trap.holdMs and takes its damage (founder,
// 20 Nov: it used to slow it); the trap is spent. The damage is dealt by the listeners (server.ts), as a hit from the
// Shooter who set it. A Shooter keeps at
// most `maxAlive` traps; the oldest goes when a new one lands. Traps are server entities with a synced Transform.
// A small mimic stepping on it springs it too since 30 Nov (founder: "un problème est que les bébés mimics ne sont pas
// arrêtés par les traps"): every small one within its reach is held and takes its damage (minions.ts), and the trap is
// spent all the same.

type Placed = { entity: Entity; owner: string; x: number; z: number; expiresAt: number; placedAt: number }

const S = perShip(() => ({
  traps: new Map<number, Placed>(),
  nextTrapId: 1,
  heldUntil: 0,
  // Who answers where the mimic's body is (mimic-ai.ts and final.ts register it): its mode and position.
  bodyProvider: (() => null) as () => { mode: MimicMode; x: number; z: number } | null,
  triggerListeners: ([]) as ((owner: string, x: number, z: number) => void)[]
}))

export function initTraps(provider: () => { mode: MimicMode; x: number; z: number } | null): void {
  S.bodyProvider = provider
  onPhaseChange((phase) => {
    if (phase !== Phase.Hunt && phase !== Phase.Final) clearTraps()
  })
}

export function onTrapTriggered(listener: (owner: string, x: number, z: number) => void): void {
  S.triggerListeners.push(listener)
}

function clearTraps(): void {
  for (const trap of S.traps.values()) engine.removeEntity(trap.entity)
  S.traps.clear()
  S.heldUntil = 0
}

function removeTrap(id: number): void {
  const trap = S.traps.get(id)
  if (!trap) return
  engine.removeEntity(trap.entity)
  S.traps.delete(id)
}

export function placeTrap(owner: string, x: number, z: number): boolean {
  const phase = getPhase()
  if (phase !== Phase.Hunt && phase !== Phase.Final) return false
  // The oldest of this Shooter's traps goes when the limit is reached.
  const own = Array.from(S.traps.entries()).filter(([, trap]) => trap.owner === owner)
  if (own.length >= ABILITIES.trap.maxAlive) {
    own.sort((a, b) => a[1].placedAt - b[1].placedAt)
    removeTrap(own[0][0])
  }
  const entity = engine.addEntity()
  const trapId = S.nextTrapId++
  Transform.create(entity, { position: toScene(Vector3.create(x, floorHeight(x, z) + 0.02, z)) })
  Trap.create(entity, { trapId, owner })
  syncShipEntity(entity, [Transform.componentId, Trap.componentId])
  const now = Date.now()
  S.traps.set(trapId, { entity, owner, x, z, expiresAt: now + ABILITIES.trap.lifeMs, placedAt: now })
  return true
}

// Speed factor for the mimic's body: 0 while a trap holds it.
export function getTrapSlowFactor(): number {
  return Date.now() < S.heldUntil ? 0 : 1
}

export function isTrapSlowing(): boolean {
  return Date.now() < S.heldUntil
}

// How far along a straight run from (x, z) the first trap would close on a body, or null when none stands on the
// way: the run's point nearest a trap, when it passes within the trap's reach.
export function firstTrapAlong(x: number, z: number, dirX: number, dirZ: number, length: number): number | null {
  let first: number | null = null
  for (const trap of S.traps.values()) {
    const along = (trap.x - x) * dirX + (trap.z - z) * dirZ
    if (along <= 0 || along > length + ABILITIES.trap.triggerRadius) continue
    const reached = Math.min(along, length)
    if (distance2d(x + dirX * reached, z + dirZ * reached, trap.x, trap.z) > ABILITIES.trap.triggerRadius) continue
    if (first === null || reached < first) first = reached
  }
  return first
}

// The trap a small mimic at (x, z) stands on, sprung: who set it and where it lay, or null.
export function springTrapAt(x: number, z: number): { owner: string; x: number; z: number } | null {
  for (const [id, trap] of Array.from(S.traps)) {
    if (distance2d(trap.x, trap.z, x, z) > ABILITIES.trap.triggerRadius) continue
    removeTrap(id)
    return { owner: trap.owner, x: trap.x, z: trap.z }
  }
  return null
}

export function trapSystem(): void {
  if (S.traps.size === 0) return
  const now = Date.now()
  const body = S.bodyProvider()
  for (const [id, trap] of Array.from(S.traps)) {
    if (now >= trap.expiresAt) {
      removeTrap(id)
      continue
    }
    if (!body || body.mode === MimicMode.None) continue
    if (distance2d(trap.x, trap.z, body.x, body.z) > ABILITIES.trap.triggerRadius) continue
    removeTrap(id)
    S.heldUntil = now + ABILITIES.trap.holdMs
    log(`trap of ${trap.owner} holds the mimic`)
    for (const listener of S.triggerListeners) listener(trap.owner, trap.x, trap.z)
  }
}
