import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { REVIVE, REVIVE_RING } from '../shared/config'
import { floorHeight } from '../shared/ship-layout'
import { findHeroPosition, getPlayers } from './state'

// A ring on the floor around each downed hero, as wide as the revive's reach (REVIVE.range): it shows where to stand,
// and a disc fills it as the revive progresses (founder, 20 Nov: the UX should show what can be done). Everyone sees
// it; it is drawn by each client from the synced player state, so nothing extra is sent.

type Ring = { root: Entity; edge: Entity; fill: Entity }

const rings = new Map<string, Ring>()

function build(): Ring {
  const root = engine.addEntity()
  Transform.create(root, {})
  const edge = engine.addEntity()
  Transform.create(edge, { parent: root, scale: Vector3.create(REVIVE.range * 2, REVIVE_RING.thickness, REVIVE.range * 2) })
  MeshRenderer.setCylinder(edge)
  const e = REVIVE_RING.edgeColor
  Material.setPbrMaterial(edge, { albedoColor: Color4.create(e.r, e.g, e.b, 0.35), emissiveColor: Color3.create(e.r, e.g, e.b), emissiveIntensity: 1.2 })
  const fill = engine.addEntity()
  Transform.create(fill, { parent: root, position: Vector3.create(0, REVIVE_RING.thickness, 0), scale: Vector3.create(0, REVIVE_RING.thickness, 0) })
  MeshRenderer.setCylinder(fill)
  const f = REVIVE_RING.fillColor
  Material.setPbrMaterial(fill, { albedoColor: Color4.create(f.r, f.g, f.b, 0.6), emissiveColor: Color3.create(f.r, f.g, f.b), emissiveIntensity: 1.6 })
  return { root, edge, fill }
}

function remove(address: string): void {
  const ring = rings.get(address)
  if (!ring) return
  engine.removeEntity(ring.fill)
  engine.removeEntity(ring.edge)
  engine.removeEntity(ring.root)
  rings.delete(address)
}

export function reviveRingSystem(): void {
  const downed = new Set<string>()
  for (const player of getPlayers()) {
    if (!player.downed || player.dead) continue
    const at = findHeroPosition(player.address)
    if (!at) continue
    downed.add(player.address)
    let ring = rings.get(player.address)
    if (!ring) {
      ring = build()
      rings.set(player.address, ring)
    }
    Transform.getMutable(ring.root).position = Vector3.create(at.x, floorHeight(at.x, at.z) + REVIVE_RING.height, at.z)
    // The disc's area follows the progress, so it reads as a fill from the centre.
    const size = REVIVE.range * 2 * Math.sqrt(Math.max(0, Math.min(100, player.revive)) / 100)
    Transform.getMutable(ring.fill).scale = Vector3.create(size, REVIVE_RING.thickness, size)
  }
  for (const address of Array.from(rings.keys())) if (!downed.has(address)) remove(address)
}
