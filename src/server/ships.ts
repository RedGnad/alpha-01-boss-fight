import { Entity } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { syncEntity } from '@dcl/sdk/network'
import { ShipTag } from '../shared/components'
import { SHIP_COUNT, shipOrigin } from '../shared/ship-layout'

// One match per ship (ship-layout.ts, SHIP_COUNT), all run by this one server. Every module of the server keeps its
// working state in `perShip`: one copy per ship, and the code reads the copy of the ship "in play". A ship is in play
// while its systems tick (forEachShip in server.ts) and while a message from one of its players is handled (inShip,
// with the sender's ship). Nothing else changes in the modules: they still think of one match, in ship-local
// coordinates. A callback kept for later (a timer's `run`, a listener) lives in its ship's own copy, so it runs with
// that ship in play.

// The entity ids the fixed singletons take (config.ts, SyncId) are shifted by this much for each ship.
const SYNC_ID_STRIDE = 100

let current = 0

export function currentShip(): number {
  return current
}

export function inShip<T>(ship: number, run: () => T): T {
  const before = current
  current = ship
  try {
    return run()
  } finally {
    current = before
  }
}

export function forEachShip(run: (ship: number) => void): void {
  for (let ship = 0; ship < SHIP_COUNT; ship++) inShip(ship, () => run(ship))
}

// A module's state, one copy per ship, made the first time that ship reads it.
export function perShip<T extends object>(init: () => T): T {
  const copies: (T | undefined)[] = []
  const copy = (): T => {
    let made = copies[current]
    if (!made) {
      made = init()
      copies[current] = made
    }
    return made
  }
  return new Proxy({} as T, {
    get: (_, key) => (copy() as Record<PropertyKey, unknown>)[key],
    set: (_, key, value) => {
      ;(copy() as Record<PropertyKey, unknown>)[key] = value
      return true
    }
  })
}

// Ship-local to scene coordinates and back, for the ship in play: only the Transforms the server syncs and the
// players' positions it reads are in scene coordinates.
export function toScene(local: { x: number; y: number; z: number }): Vector3 {
  const origin = shipOrigin(current)
  return Vector3.create(local.x + origin.x, local.y, local.z + origin.z)
}

export function toShip(scene: { x: number; y: number; z: number }, ship = current): Vector3 {
  const origin = shipOrigin(ship)
  return Vector3.create(scene.x - origin.x, scene.y, scene.z - origin.z)
}

// syncEntity for an entity of the ship in play: tagged with its ship, a fixed id shifted per ship.
export function syncShipEntity(entity: Entity, componentIds: number[], enumId?: number): void {
  ShipTag.createOrReplace(entity, { ship: current })
  if (enumId === undefined) syncEntity(entity, [...componentIds, ShipTag.componentId])
  else syncEntity(entity, [...componentIds, ShipTag.componentId], enumId + SYNC_ID_STRIDE * current)
}
