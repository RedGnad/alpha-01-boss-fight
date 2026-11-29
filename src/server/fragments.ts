import { engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { Fragment } from '../shared/components'
import { FRAGMENT, INFECTION_GAIN, Phase } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { clampToShip, floorHeight, hasLineOfSight } from '../shared/ship-layout'
import { addInfection, getServerPlayerPosition, isActiveHero, sendFx } from './combat'
import { log } from './log'
import { getPhase, onPhaseChange } from './match'
import { getMutablePlayerState } from './roster'
import { perShip, syncShipEntity, toScene, toShip } from './ships'

// Fragments (docs/state.md, page 2): the mimic drops them when hit, in the dangerous ring around it. Picking one
// heals at once and raises infection; in the final it heals less and gives none (FRAGMENT). Players pick them by
// walking in (the client asks); the computer allies through the server (bots.ts).

type Dropped = { entity: Entity; expiresAt: number }

const S = perShip(() => ({
  dropped: new Map<number, Dropped>(),
  nextFragmentId: 1,
  // The shared rhythm of drops (FRAGMENT.dropEveryMs).
  nextDropAt: 0
}))

export function initFragments(): void {
  onPhaseChange((phase) => {
    if (phase !== Phase.Hunt && phase !== Phase.Final) clearFragments()
  })
}

function clearFragments(): void {
  for (const fragment of S.dropped.values()) engine.removeEntity(fragment.entity)
  S.dropped.clear()
  S.nextDropAt = 0
}

export function maybeDropFragment(near: Vector3): void {
  const phase = getPhase()
  if (phase !== Phase.Hunt && phase !== Phase.Final) return
  const now = Date.now()
  if (now < S.nextDropAt || S.dropped.size >= FRAGMENT.max || Math.random() > FRAGMENT.dropChance) return
  // A spot in the open near the mimic, on its side of the walls.
  let spot: { x: number; z: number } | null = null
  for (let attempt = 0; attempt < 6 && !spot; attempt++) {
    const angle = Math.random() * Math.PI * 2
    const radius = FRAGMENT.minRadius + Math.random() * (FRAGMENT.maxRadius - FRAGMENT.minRadius)
    const candidate = clampToShip(near.x + Math.cos(angle) * radius, near.z + Math.sin(angle) * radius, 1.5)
    if (hasLineOfSight(near.x, near.z, candidate.x, candidate.z)) spot = candidate
  }
  if (!spot) return
  const { x, z } = spot
  S.nextDropAt = now + FRAGMENT.dropEveryMs

  const entity = engine.addEntity()
  const fragmentId = S.nextFragmentId++
  Transform.create(entity, { position: toScene(Vector3.create(x, floorHeight(x, z) + 0.9, z)) })
  Fragment.create(entity, { fragmentId })
  syncShipEntity(entity, [Transform.componentId, Fragment.componentId])
  S.dropped.set(fragmentId, { entity, expiresAt: Date.now() + FRAGMENT.lifeMs })
}

export function fragmentSystem(): void {
  const now = Date.now()
  for (const [id, fragment] of S.dropped) {
    if (now < fragment.expiresAt) continue
    engine.removeEntity(fragment.entity)
    S.dropped.delete(id)
  }
}

export function handlePickFragment(sender: string, fragmentId: number): void {
  const fragment = S.dropped.get(fragmentId)
  if (!fragment || !isActiveHero(sender)) return
  const own = getServerPlayerPosition(sender)
  const at = toShip(Transform.get(fragment.entity).position)
  if (own && distance2d(own.x, own.z, at.x, at.z) > FRAGMENT.pickupRadius + 1.5) return
  pick(sender, fragmentId)
}

// A computer ally standing on a fragment picks it (bots.ts).
export function botPickFragment(address: string, fragmentId: number): void {
  if (S.dropped.has(fragmentId) && isActiveHero(address)) pick(address, fragmentId)
}

function pick(address: string, fragmentId: number): void {
  const fragment = S.dropped.get(fragmentId)
  if (!fragment) return
  engine.removeEntity(fragment.entity)
  S.dropped.delete(fragmentId)
  const final = getPhase() === Phase.Final
  const heal = final ? FRAGMENT.finalHeal : FRAGMENT.heal
  const state = getMutablePlayerState(address)
  if (state) state.health = Math.min(state.maxHealth, state.health + heal)
  if (!final) addInfection(address, INFECTION_GAIN.fragment)
  sendFx('fragment', address, heal)
  log(`fragment ${fragmentId} picked by ${address}`)
}

// The nearest fragment within `range` of (x, z) and in sight, for a computer ally.
export function nearestFragment(x: number, z: number, range: number): { id: number; x: number; z: number } | null {
  let best: { id: number; x: number; z: number } | null = null
  let bestDist = range
  for (const [id, fragment] of S.dropped) {
    const at = toShip(Transform.get(fragment.entity).position)
    const dist = distance2d(x, z, at.x, at.z)
    if (dist > bestDist || !hasLineOfSight(x, z, at.x, at.z)) continue
    best = { id, x: at.x, z: at.z }
    bestDist = dist
  }
  return best
}
