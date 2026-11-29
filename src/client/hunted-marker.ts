import { AvatarAnchorPointType, AvatarAttach, Billboard, BillboardMode, engine, Entity, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { BotBody } from '../shared/components'
import { MimicMode } from '../shared/config'
import { getMimic } from './state'
import { shipEntities } from './ship-space'

// Who the computer mimic is after, above that hero's head for everyone (the aggro rule, MIMIC_AGGRO in config.ts):
// the team sees whom to protect, and hitting the mimic is how to pull it away. A player's marker rides the name tag
// anchor (docs: 3d-content-essentials/entity-positioning, attach to an avatar); a computer ally's rides its body.

let shown: { address: string; anchor: Entity; label: Entity } | null = null

function clear(): void {
  if (!shown) return
  engine.removeEntity(shown.label)
  engine.removeEntity(shown.anchor)
  shown = null
}

function botBodyOf(address: string): Entity | null {
  for (const [entity, body] of shipEntities(BotBody)) if (body.address === address) return entity
  return null
}

export function huntedMarkerSystem(): void {
  const mimic = getMimic()
  const target = mimic && mimic.state.mode === MimicMode.Computer ? mimic.state.target : ''
  if (shown && shown.address === target) return
  clear()
  if (!target) return
  const anchor = engine.addEntity()
  if (target.startsWith('bot:')) {
    const body = botBodyOf(target)
    if (body === null) {
      engine.removeEntity(anchor)
      return
    }
    Transform.create(anchor, { parent: body, position: Vector3.create(0, 2.7, 0) })
  } else {
    Transform.create(anchor, {})
    AvatarAttach.create(anchor, { avatarId: target, anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })
  }
  const label = engine.addEntity()
  Transform.create(label, { parent: anchor, position: Vector3.create(0, 0.45, 0) })
  TextShape.create(label, { text: 'HUNTED', fontSize: 2.2, textColor: Color4.create(1, 0.2, 0.15, 1), outlineWidth: 0.15, outlineColor: Color3.Black() })
  Billboard.create(label, { billboardMode: BillboardMode.BM_Y })
  shown = { address: target, anchor, label }
}
