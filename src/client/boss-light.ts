import { engine, Entity, LightSource, Transform } from '@dcl/sdk/ecs'
import { Color3, Vector3 } from '@dcl/sdk/math'
import { BOSS_LIGHT, END_CINEMATIC, HUD_STYLE, Phase } from '../shared/config'
import { getBossVictorySpot, isEndCinematicRunning } from './end-cinematic'
import { mimicPosition } from './sounds'
import { getMatchState } from './state'

// The red light under the Parasite (BOSS_LIGHT in config.ts): the one of the possession's shot, following the body
// through the final, fainter in the hunt, and before it in the end scene when it has won.

const TINT = Color3.create(HUD_STYLE.colors.mimic.r, HUD_STYLE.colors.mimic.g, HUD_STYLE.colors.mimic.b)
let light: Entity | null = null
let shown = 0
let clock = 0

function spot(): { x: number; z: number } | null {
  if (isEndCinematicRunning()) return getBossVictorySpot()
  const phase = getMatchState()?.phase
  return phase === Phase.Final || phase === Phase.Hunt ? mimicPosition() : null
}

export function bossLightSystem(dt: number): void {
  clock += dt
  const at = spot()
  const step = dt / BOSS_LIGHT.fadeSeconds
  shown = Math.max(0, Math.min(1, shown + (at ? step : -step)))
  if (shown <= 0) {
    if (light !== null) engine.removeEntity(light)
    light = null
    return
  }
  if (light === null) {
    light = engine.addEntity()
    Transform.create(light, { position: Vector3.create(at?.x ?? 0, BOSS_LIGHT.height, at?.z ?? 0) })
    LightSource.create(light, { type: LightSource.Type.Point({}), color: TINT, intensity: 0, range: BOSS_LIGHT.range })
  }
  if (at) Transform.getMutable(light).position = Vector3.create(at.x, BOSS_LIGHT.height, at.z)
  const { depth, rate } = BOSS_LIGHT.beat
  const hunt = getMatchState()?.phase === Phase.Hunt
  const base = hunt ? BOSS_LIGHT.hunt.intensity : BOSS_LIGHT.intensity * (isEndCinematicRunning() ? END_CINEMATIC.redStrength : 1)
  const source = LightSource.getMutable(light)
  source.range = hunt ? BOSS_LIGHT.hunt.range : BOSS_LIGHT.range
  source.intensity = base * shown * (1 - depth + depth * Math.sin(clock * Math.PI * 2 * rate))
}
