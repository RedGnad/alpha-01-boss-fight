import { engine, Entity, NetworkEntity, RESERVED_STATIC_ENTITIES, Transform, TransformType } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { movePlayerTo } from '~system/RestrictedActions'
import { PlayerState, ShipTag } from '../shared/components'
import { shipOrigin, SHIP_SIZE, SPAWN } from '../shared/ship-layout'

// Several ships in one scene (ship-layout.ts, SHIP_COUNT). A client shows one ship, its player's own, and all of its
// code counts positions from that ship's corner ("ship-local"), exactly as when the scene held a single ship. This
// module is the only place that knows the ship stands elsewhere in the scene:
// - everything the client builds hangs under one root entity placed at the ship's origin: Transform.create and
//   createOrReplace give that root as the parent of an entity created without one, and the entities of the composite
//   are adopted the same way (adoptStrays). Read back, such an entity still shows no parent;
// - what the engine places in scene coordinates is read ship-local: Transform.get and getOrNull shift the position of
//   an entity that has no parent (the player, the camera, the other avatars, the entities the server syncs);
// - the three calls that speak scene coordinates to the engine go through here: movePlayer, and a raycast's hit
//   point (toLocal).
// The server's synced entities carry their ship (ShipTag): shipEntities() is engine.getEntitiesWith for this
// player's ship only. The server sends each player to a ship (server/roster.ts); when it changes, the root moves
// there and the player is moved to that ship's lobby.

const ADOPT_EVERY_MS = 1000
// Farther than this from the ship's centre, the avatar is not in its ship: it is moved to the lobby.
const AWAY = SHIP_SIZE

let root: Entity | null = null
let ship = 0
let origin = shipOrigin(0)
let known = false
let adoptedAt = 0

function isReserved(entity: Entity): boolean {
  return ((entity as number) & 0xffff) < RESERVED_STATIC_ENTITIES
}

// An entity this client owns and places itself: not the engine's (the players, the camera), not the server's.
function isOurs(entity: Entity): boolean {
  return entity !== root && !isReserved(entity) && !NetworkEntity.has(entity) && !ShipTag.has(entity)
}

function hasNoParent(value: { parent?: Entity }): boolean {
  return value.parent === undefined || (value.parent as number) === 0
}

export function setupShipSpace(): void {
  if (root !== null) return
  const made = engine.addEntity()
  const rawCreate = Transform.create.bind(Transform)
  const rawCreateOrReplace = Transform.createOrReplace.bind(Transform)
  const rawGet = Transform.get.bind(Transform)
  const rawGetOrNull = Transform.getOrNull.bind(Transform)
  rawCreate(made, { position: Vector3.create(origin.x, 0, origin.z) })
  root = made

  const under = <T extends { parent?: Entity } | undefined>(entity: Entity, value: T): T => {
    if (!isOurs(entity) || (value && !hasNoParent(value))) return value
    return { ...(value ?? {}), parent: made } as T
  }
  const seen = <T extends TransformType | null>(entity: Entity, value: T): T => {
    if (value === null || entity === made) return value
    if (value.parent === made) return { ...value, parent: undefined }
    if (!hasNoParent(value)) return value
    return { ...value, position: Vector3.create(value.position.x - origin.x, value.position.y, value.position.z - origin.z) }
  }
  Transform.create = (entity, value) => rawCreate(entity, under(entity, value))
  Transform.createOrReplace = (entity, value) => rawCreateOrReplace(entity, under(entity, value))
  Transform.get = (entity) => seen(entity, rawGet(entity) as TransformType)
  Transform.getOrNull = (entity) => seen(entity, rawGetOrNull(entity) as TransformType | null)
  adoptStrays()
}

// The composite's entities, and any made before setupShipSpace ran: under the root too.
function adoptStrays(): void {
  if (root === null) return
  for (const [entity, value] of engine.getEntitiesWith(Transform)) {
    if (!isOurs(entity) || !hasNoParent(value)) continue
    Transform.getMutable(entity).parent = root
  }
}

export function myShip(): number {
  return ship
}

export function toLocal(scene: { x: number; y: number; z: number }): Vector3 {
  return Vector3.create(scene.x - origin.x, scene.y, scene.z - origin.z)
}

function toScene(local: { x: number; y: number; z: number }): Vector3 {
  return Vector3.create(local.x + origin.x, local.y, local.z + origin.z)
}

// movePlayerTo in ship-local coordinates.
export function movePlayer(move: { newRelativePosition: Vector3; cameraTarget?: Vector3; avatarTarget?: Vector3; duration?: number }) {
  return movePlayerTo({
    ...move,
    newRelativePosition: toScene(move.newRelativePosition),
    cameraTarget: move.cameraTarget ? toScene(move.cameraTarget) : undefined,
    avatarTarget: move.avatarTarget ? toScene(move.avatarTarget) : undefined
  })
}

// engine.getEntitiesWith for the synced entities of this player's ship; a Transform among the components comes back
// ship-local.
export const shipEntities = function* (...components: Parameters<typeof engine.getEntitiesWith>) {
  for (const row of engine.getEntitiesWith(...components)) {
    const entity = row[0] as Entity
    if (ShipTag.getOrNull(entity)?.ship !== ship) continue
    for (let i = 0; i < components.length; i++) if (components[i].componentId === Transform.componentId) (row as unknown[])[i + 1] = Transform.get(entity)
    yield row
  }
} as typeof engine.getEntitiesWith

function assignedShip(): number | null {
  const me = getPlayer()?.userId.toLowerCase()
  if (!me) return null
  for (const [entity, state] of engine.getEntitiesWith(PlayerState)) {
    if (state.address !== me) continue
    return ShipTag.getOrNull(entity)?.ship ?? null
  }
  return null
}

// First of the client's systems: which ship this player was sent to, the root there, the player in its lobby.
export function shipSpaceSystem(): void {
  if (root === null) return
  const now = Date.now()
  if (now - adoptedAt > ADOPT_EVERY_MS) {
    adoptedAt = now
    adoptStrays()
  }
  const assigned = assignedShip()
  if (assigned === null || (known && assigned === ship)) return
  known = true
  ship = assigned
  origin = shipOrigin(ship)
  Transform.getMutable(root).position = Vector3.create(origin.x, 0, origin.z)
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  const away = !at || Math.hypot(at.x - SHIP_SIZE / 2, at.z - SHIP_SIZE / 2) > AWAY
  console.log(`[CLIENT] ship ${ship}${away ? ', moved to its lobby' : ''}`)
  if (away) movePlayer({ newRelativePosition: Vector3.create(SPAWN.x, 0, SPAWN.z) }).catch((error) => console.error('[CLIENT] move to the ship failed', error))
}
