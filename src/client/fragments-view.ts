import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { Fragment } from '../shared/components'
import { FRAGMENT, Phase } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { room } from '../shared/messages'
import { getMatchState } from './state'
import { showToast } from './toast'
import { shipEntities } from './ship-space'

// Fragments on the floor: a glowing shard drawn locally on each synced fragment, picked up by walking
// over it (no button needed, works the same on touch screens).

type Shown = { shard: Entity; requested: boolean }

const shown = new Map<Entity, Shown>()
let elapsed = 0

export function fragmentViewSystem(dt: number): void {
  elapsed += dt
  const player = Transform.getOrNull(engine.PlayerEntity)?.position
  const present = new Set<Entity>()

  for (const [entity, fragment] of shipEntities(Fragment, Transform)) {
    present.add(entity)
    let view = shown.get(entity)
    if (!view) {
      const shard = engine.addEntity()
      Transform.create(shard, { parent: entity, scale: Vector3.create(0.45, 0.8, 0.45) })
      MeshRenderer.setBox(shard)
      Material.setPbrMaterial(shard, {
        albedoColor: Color4.create(0.6, 0.2, 1, 1),
        emissiveColor: Color3.create(0.7, 0.3, 1),
        emissiveIntensity: 3
      })
      view = { shard, requested: false }
      shown.set(entity, view)
    }
    const transform = Transform.getMutable(view.shard)
    transform.rotation = Quaternion.fromEulerDegrees(25, elapsed * 120, 25)
    transform.position = Vector3.create(0, Math.sin(elapsed * 3) * 0.15, 0)

    const at = Transform.get(entity).position
    if (player && !view.requested && distance2d(player.x, player.z, at.x, at.z) <= FRAGMENT.pickupRadius) {
      view.requested = true
      room.send('pickFragment', { fragmentId: fragment.fragmentId }).catch((error) => console.error('[CLIENT] pickFragment failed', error))
    }
  }

  for (const [entity, view] of shown) {
    if (present.has(entity)) continue
    engine.removeEntity(view.shard)
    shown.delete(entity)
  }
}

// In the final a fragment heals less and gives no infection (FRAGMENT.finalHeal: the draw is done).
export function onFragmentPicked(amount: number): void {
  const final = getMatchState()?.phase === Phase.Final
  showToast(final ? `Fragment: +${amount} health` : `Fragment: +${amount} health, infection rises`, 2)
}
