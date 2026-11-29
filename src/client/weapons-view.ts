import { AvatarAnchorPointType, AvatarAttach, AvatarShape, engine, Entity, GltfContainer, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { BotBody } from '../shared/components'
import { Phase, SHOT_FEEL, WEAPON_HOLD } from '../shared/config'
import { isClassCapsuleChanging } from './class-pads'
import { getMatchState, getPlayers } from './state'
import { shipEntities } from './ship-space'

// Every hero holds their class's weapon in the right hand during the fight (founder, 18 Nov: "avec l'arme tenue en
// main"), seen by everyone: each client attaches one to every hero it sees (docs: 3d-content-essentials/
// entity-positioning, attach to an avatar, AvatarAttach with the hand anchor). Primitives made in code until the
// founder's models. The computer allies are NPC avatars: their weapon goes in their hand the same way, through the
// AvatarShape's id (official test scene 4,19-avatar-shape-movement). Riding the body entity instead left it floating
// beside them: the server moves that entity in steps while the engine walks the avatar smoothly between them (founder,
// 21 Nov). A hero holds the weapon from the moment their class capsule opens again (founder, 21 Nov), not only from
// the mimic's entrance.
// Where each model sits in the hand is computed, not set by eye (WEAPON_HOLD and SHOT_FEEL.grip in config.ts): the
// anchor is the avatar's right hand bone, its +X out of the palm, +Y to the fingers, +Z to the thumb.

// `body` is the NPC body a computer ally's weapon rides, null for a player. `grip` is the holder a Shooter's gun
// hangs from (SHOT_FEEL.grip); shooter.ts kicks the local player's on each round.
type Held = { anchor: Entity; parts: Entity[]; classId: number; body: Entity | null; grip: Entity | null }

const held = new Map<string, Held>()

// A weapon model under `parent`. No collider: it rides an avatar, and a collider there would push the camera and
// swallow clicks (Rob a Base's rule).
function model(parent: Entity, src: string, position: Vector3, rotation: Quaternion, scale: number): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position, rotation, scale: Vector3.create(scale, scale, scale) })
  GltfContainer.create(entity, { src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  return entity
}

function buildWeapon(parent: Entity, classId: number): Entity[] {
  if (classId === ClassId.Shooter) {
    // The two-handed orange carbine (SHOT_FEEL.rifle), in its holder.
    const rifle = SHOT_FEEL.rifle
    return [model(parent, rifle.src, Vector3.create(rifle.x, rifle.y, rifle.z), Quaternion.fromEulerDegrees(0, rifle.yaw, 0), rifle.scale)]
  }
  // The Bulwark's shock maul, our own model (tools/base-kit/build-shock-maul.py; founder, 26 Nov: "l'arme du bulwark
  // c'est toujours un bâton nul visuellement"), or the Medic's pistol, Kenney's Blaster Kit "blaster-q" (24 Nov:
  // "l'arme est juste un pavé... c'est moche").
  const hold = classId === ClassId.Bulwark ? WEAPON_HOLD.maul : WEAPON_HOLD.pistol
  const q = hold.rotation
  return [model(parent, hold.src, Vector3.create(hold.position.x, hold.position.y, hold.position.z), Quaternion.create(q.x, q.y, q.z, q.w), hold.scale)]
}

function drop(address: string): void {
  const weapon = held.get(address)
  if (!weapon) return
  for (const entity of weapon.parts) engine.removeEntity(entity)
  if (weapon.grip !== null) engine.removeEntity(weapon.grip)
  engine.removeEntity(weapon.anchor)
  held.delete(address)
}

export function gripPosition(): Vector3 {
  const at = SHOT_FEEL.grip.position
  return Vector3.create(at.x, at.y, at.z)
}

export function gripRotation(): Quaternion {
  const q = SHOT_FEEL.grip.rotation
  return Quaternion.create(q.x, q.y, q.z, q.w)
}

// The holder of a player Shooter's gun, or null.
export function getGunGrip(address: string): Entity | null {
  return held.get(address)?.grip ?? null
}

function botBodyOf(address: string): Entity | null {
  for (const [entity, body] of shipEntities(BotBody)) if (body.address === address) return entity
  return null
}

export function weaponsViewSystem(): void {
  const match = getMatchState()
  const phase = match?.phase ?? Phase.Lobby
  const fighting = phase === Phase.Entrance || phase === Phase.Hunt || phase === Phase.Switch || phase === Phase.Final
  const choosing = phase === Phase.Lobby || phase === Phase.ClassChoice
  const wanted = new Map<string, number>()
  if ((fighting || choosing) && match) {
    for (const p of getPlayers()) {
      if (p.classId === ClassId.None || p.dead || p.address === match.bossAddress) continue
      if (choosing && isClassCapsuleChanging(p.classId)) continue
      wanted.set(p.address, p.classId)
    }
  }

  for (const [address, weapon] of Array.from(held)) {
    const stale = weapon.body !== null && botBodyOf(address) !== weapon.body
    if (stale || wanted.get(address) !== weapon.classId) drop(address)
  }
  for (const [address, classId] of wanted) {
    if (held.has(address)) continue
    const body = address.startsWith('bot:') ? botBodyOf(address) : null
    if (address.startsWith('bot:') && body === null) continue
    const avatarId = body !== null ? AvatarShape.getOrNull(body)?.id : address
    if (!avatarId) continue
    const anchor = engine.addEntity()
    Transform.create(anchor, {})
    AvatarAttach.create(anchor, { avatarId, anchorPointId: AvatarAnchorPointType.AAPT_RIGHT_HAND })
    let grip: Entity | null = null
    if (classId === ClassId.Shooter) {
      grip = engine.addEntity()
      Transform.create(grip, { parent: anchor, position: gripPosition(), rotation: gripRotation() })
    }
    held.set(address, { anchor, parts: buildWeapon(grip ?? anchor, classId), classId, body, grip })
  }
}
