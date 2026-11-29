import { engine, GltfContainer, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { OUTER_AIRLOCK } from '../shared/config'

// The lobby's outer airlock (OUTER_AIRLOCK in config.ts): a portal on the lobby's south wall, shut, which tells where
// the team came in from its dropship. Its model looks north, into the lobby, and brings its own collider.
export function setupOuterAirlock(): void {
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(OUTER_AIRLOCK.x, 0, OUTER_AIRLOCK.z) })
  GltfContainer.create(entity, { src: OUTER_AIRLOCK.model })
}
