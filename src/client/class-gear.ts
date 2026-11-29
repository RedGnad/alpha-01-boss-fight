import { AvatarAnchorPointType, AvatarAttach, engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { CLASS_INFO, ClassId } from '../shared/classes'
import { CLASS_GEAR, CLASS_SUIT } from '../shared/config'
import { getMatchState, getPlayers } from './state'

// A player's class shows on their avatar (founder, 20 Nov: "je ne vois aucun élément de ma classe sur mon
// personnage"): a glowing pauldron in the class colour on each shoulder, from the moment the class is taken, seen by
// everyone. A scene cannot change a player's wearables, so these are pieces attached to the avatar's shoulder bones
// (docs: 3d-content-essentials/entity-positioning, "Attach an entity to an avatar"). Primitives made in code until
// the founder's models. Computer allies wear real base wearables of their class instead (config.ts, BOTS). The boss
// and the dead wear none.

type Gear = { classId: number; anchors: Entity[]; parts: Entity[] }

const worn = new Map<string, Gear>()

function pauldron(address: string, anchorPointId: AvatarAnchorPointType, classId: number): { anchor: Entity; part: Entity } {
  const anchor = engine.addEntity()
  Transform.create(anchor, {})
  AvatarAttach.create(anchor, { avatarId: address, anchorPointId })
  const part = engine.addEntity()
  const size = CLASS_GEAR.pauldron
  Transform.create(part, { parent: anchor, position: Vector3.create(0, CLASS_GEAR.lift, 0), scale: Vector3.create(size.x, size.y, size.z) })
  MeshRenderer.setSphere(part)
  const c = CLASS_INFO[classId].color
  Material.setPbrMaterial(part, {
    albedoColor: Color4.create(c.r, c.g, c.b, 1),
    emissiveColor: Color3.create(c.r, c.g, c.b),
    emissiveIntensity: CLASS_GEAR.glow,
    metallic: 0.5,
    roughness: 0.35
  })
  return { anchor, part }
}

function remove(address: string): void {
  const gear = worn.get(address)
  if (!gear) return
  for (const entity of gear.parts) engine.removeEntity(entity)
  for (const entity of gear.anchors) engine.removeEntity(entity)
  worn.delete(address)
}

export function classGearSystem(): void {
  const boss = getMatchState()?.bossAddress ?? ''
  const wanted = new Map<string, number>()
  for (const p of getPlayers()) {
    if (p.isBot || p.dead || p.classId === ClassId.None || p.address === boss) continue
    // A class with a suit of its own shows on the suit (its pauldrons, its colours): no pieces added.
    if (CLASS_SUIT[p.classId]) continue
    wanted.set(p.address, p.classId)
  }
  for (const [address, gear] of Array.from(worn)) if (wanted.get(address) !== gear.classId) remove(address)
  for (const [address, classId] of wanted) {
    if (worn.has(address)) continue
    const left = pauldron(address, AvatarAnchorPointType.AAPT_LEFT_SHOULDER, classId)
    const right = pauldron(address, AvatarAnchorPointType.AAPT_RIGHT_SHOULDER, classId)
    worn.set(address, { classId, anchors: [left.anchor, right.anchor], parts: [left.part, right.part] })
  }
}
