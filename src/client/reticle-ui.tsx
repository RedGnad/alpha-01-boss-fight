import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { ABILITIES, RETICLE } from '../shared/config'
import { getLastAttackAt } from './hero-attack'
import { ScreenCentre } from './hud-style'
import { getChargeLeft, getLastShotAt, isShooterAiming } from './shooter'
import { getMyPlayer } from './state'

// The reticles of the two guns (RETICLE in config.ts; founder, 30 Nov: "un petit réticule, même quatre traits, pour quand
// on tient une arme à distance, un par arme différente entre le shooter et le medic serait bien, mais des trucs
// discrets"): the rifle's four strokes round a dot, which open at each round and close in while the charged shot
// gathers; the pistol's two corners, which open at each shot. Placed from the window's true centre, where the rounds go.

type Stroke = { key: string; left: number; top: number; width: number; height: number }

function Strokes(props: { strokes: Stroke[]; color: Color4 }) {
  return (
    <ScreenCentre>
      {props.strokes.map((s) => (
        <UiEntity
          key={`${s.key}-shade`}
          uiTransform={{ positionType: 'absolute', position: { left: s.left - 1, top: s.top - 1 }, width: s.width + 2, height: s.height + 2, pointerFilter: 'none' }}
          uiBackground={{ color: Color4.create(0, 0, 0, RETICLE.shade) }}
        />
      ))}
      {props.strokes.map((s) => (
        <UiEntity
          key={s.key}
          uiTransform={{ positionType: 'absolute', position: { left: s.left, top: s.top }, width: s.width, height: s.height, pointerFilter: 'none' }}
          uiBackground={{ color: props.color }}
        />
      ))}
    </ScreenCentre>
  )
}

// How open it stands after a round that left `at`: 1 as it leaves, 0 `openMs` later.
function opened(at: number): number {
  const k = (Date.now() - at) / RETICLE.openMs
  return k >= 0 && k < 1 ? (1 - k) * (1 - k) : 0
}

export function Reticle() {
  if (!isShooterAiming()) return null
  const medic = getMyPlayer()?.classId === ClassId.Medic
  const { thick, dot } = RETICLE
  const centre: Stroke = { key: 'dot', left: -dot / 2, top: -dot / 2, width: dot, height: dot }
  if (medic) {
    const { gap, length, open, color } = RETICLE.pistol
    const away = gap + open * opened(getLastAttackAt())
    // Two corners, top left and bottom right.
    const strokes: Stroke[] = [
      centre,
      { key: 'tl-h', left: -away, top: -away, width: length, height: thick },
      { key: 'tl-v', left: -away, top: -away, width: thick, height: length },
      { key: 'br-h', left: away - length, top: away - thick, width: length, height: thick },
      { key: 'br-v', left: away - thick, top: away - length, width: thick, height: length }
    ]
    return <Strokes strokes={strokes} color={Color4.create(color.r, color.g, color.b, RETICLE.alpha)} />
  }
  const { gap, length, open, charged, color } = RETICLE.rifle
  const left = getChargeLeft()
  const charge = left > 0 ? 1 - Math.min(1, (left * 1000) / ABILITIES.chargedShot.chargeMs) : 0
  const away = (left > 0 ? gap + (charged - gap) * charge : gap) + open * opened(getLastShotAt())
  const strokes: Stroke[] = [
    centre,
    { key: 'up', left: -thick / 2, top: -away - length, width: thick, height: length },
    { key: 'down', left: -thick / 2, top: away, width: thick, height: length },
    { key: 'left', left: -away - length, top: -thick / 2, width: length, height: thick },
    { key: 'right', left: away, top: -thick / 2, width: length, height: thick }
  ]
  return <Strokes strokes={strokes} color={Color4.create(color.r, color.g, color.b, RETICLE.alpha)} />
}
