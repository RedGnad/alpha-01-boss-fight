import { Billboard, BillboardMode, engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ConsoleState } from '../shared/components'
import { AID_LABEL, AID_SUMMARY, CONSOLE, CONSOLE_AIDS, CONSOLE_LOOK_COLORS, CONSOLE_ZONE_FX, CONSOLE_ZONE_RADIUS, Phase } from '../shared/config'
import { CONSOLE_SPOTS } from '../shared/ship-layout'
import { getMatchState } from './state'
import { shipEntities } from './ship-space'

// Each console's zone (a column of light over its pad and a thin ring on the deck: CONSOLE_ZONE_FX) and a label
// above the console, in the one colour code (CONSOLE_LOOK_COLORS):
// free grey, rebooting yellow, full orange, online green.
// The label says what to do and which aid the console gives for the final (docs/state.md, the ship: a tooltip on
// every interaction); in the final, that it purges the reactor (founder, 21 Nov). The micro-game is console-game.ts.

type View = { ring: Entity; wide: Entity; core: Entity; label: Entity; look: string }
export type ConsoleLook = keyof typeof CONSOLE_LOOK_COLORS

// A console's state in the one colour code (CONSOLE_LOOK_COLORS), shared by the room, the HUD and the mini-map. In the
// final every console is a purge control again, online or not.
export function isPurgeTime(): boolean {
  return getMatchState()?.phase === Phase.Final
}

export function consoleLook(state: { done: boolean; workers: number; purged: boolean }): ConsoleLook {
  if (state.done && !isPurgeTime()) return 'done'
  if (state.purged && isPurgeTime()) return 'spent'
  if (state.workers >= CONSOLE.maxWorkers) return 'full'
  return state.workers > 0 ? 'working' : 'idle'
}

const views = new Map<number, View>()

// A sheet of light over the pad: the beam's texture, tinted, lit by itself, see-through.
function lightMaterial(texture: string, color: Color3, glow: number) {
  return {
    texture: Material.Texture.Common({ src: texture }),
    emissiveTexture: Material.Texture.Common({ src: texture }),
    albedoColor: Color4.create(color.r, color.g, color.b, 1),
    emissiveColor: color,
    emissiveIntensity: glow,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

// A shaft of that width over the zone's middle, turned to whoever looks at it.
function shaft(x: number, z: number, width: number, height: number): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(x, height / 2 + 0.04, z), scale: Vector3.Zero() })
  MeshRenderer.setPlane(entity)
  Billboard.create(entity, { billboardMode: BillboardMode.BM_Y })
  return entity
}

export function setupConsoleViews(): void {
  const fx = CONSOLE_ZONE_FX
  for (const station of CONSOLE_AIDS) {
    const spot = CONSOLE_SPOTS.find((s) => s.name === station.name)
    if (!spot) continue
    // The zone's edge: a thin ring on the deck.
    const ring = engine.addEntity()
    Transform.create(ring, { position: Vector3.create(spot.zone.x, 0.06, spot.zone.z), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
    MeshRenderer.setPlane(ring)
    const wide = shaft(spot.zone.x, spot.zone.z, fx.width, fx.height)
    const core = shaft(spot.zone.x, spot.zone.z, fx.core, fx.height)
    // Above the console itself, behind the zone, so it does not cover the view of a player in the zone.
    const label = engine.addEntity()
    Transform.create(label, { position: Vector3.create(spot.x, 3.4, spot.z) })
    TextShape.create(label, { text: '', fontSize: 1.4, outlineWidth: 0.1, outlineColor: Color3.Black() })
    Billboard.create(label, { billboardMode: BillboardMode.BM_Y })
    views.set(station.id, { ring, wide, core, label, look: '' })
  }
}

export function consoleViewSystem(): void {
  for (const [, state] of shipEntities(ConsoleState)) {
    const view = views.get(state.consoleId)
    const station = CONSOLE_AIDS[state.consoleId]
    if (!view || !station) continue
    const look = consoleLook(state)
    const purge = isPurgeTime()
    const name = `${station.place.toUpperCase()} ${purge ? 'PURGE' : 'CONSOLE'} ${state.progress}%`
    const what = purge ? 'it purges the reactor' : AID_LABEL[state.aid]
    const text =
      look === 'spent'
        ? `${station.place.toUpperCase()} PURGE USED\nThis console has purged the ship`
        : purge && look === 'idle'
        ? `${name}\nStand on the pad to purge the reactor`
        : look === 'done'
        ? `${station.place.toUpperCase()} ONLINE\n${AID_SUMMARY[state.aid]}`
        : look === 'full'
          ? `${name}, FULL (${state.workers}/${CONSOLE.maxWorkers})\nWait for a place: ${what}`
          : look === 'working'
            ? `${name}, ${state.workers} at work\nStand on the pad to join: ${what}`
            : `${name}, free\nStand on the pad to reboot: ${AID_LABEL[state.aid]}`
    const tint = CONSOLE_LOOK_COLORS[look]
    const label = TextShape.getMutable(view.label)
    if (label.text !== text) {
      label.text = text
      label.textColor = Color4.create(tint.r, tint.g, tint.b, 1)
    }
    const fx = CONSOLE_ZONE_FX
    // Rebooted, or spent in the final: nothing is left on the deck.
    const lit = look !== 'done' && look !== 'spent'
    if (view.look !== look) {
      view.look = look
      const color = Color3.create(tint.r, tint.g, tint.b)
      Transform.getMutable(view.ring).scale = lit ? Vector3.create(CONSOLE_ZONE_RADIUS * 2, CONSOLE_ZONE_RADIUS * 2, 1) : Vector3.Zero()
      Transform.getMutable(view.wide).scale = lit ? Vector3.create(fx.width, fx.height, 1) : Vector3.Zero()
      Transform.getMutable(view.core).scale = lit ? Vector3.create(fx.core, fx.height, 1) : Vector3.Zero()
      if (lit) {
        Material.setPbrMaterial(view.ring, lightMaterial(fx.ring, color, fx.ringGlow))
        Material.setPbrMaterial(view.wide, lightMaterial(fx.beam, color, fx.low))
        Material.setPbrMaterial(view.core, lightMaterial(fx.beam, color, fx.high))
      }
    }
    if (lit) {
      // To do: the light breathes; being worked: it holds, brighter.
      const breath = 0.5 - 0.5 * Math.cos((2 * Math.PI * (Date.now() % fx.breatheMs)) / fx.breatheMs)
      const glow = look === 'idle' ? fx.low + (fx.high - fx.low) * breath : fx.working
      for (const entity of [view.wide, view.core]) {
        const material = Material.getMutableOrNull(entity)
        if (material?.material?.$case === 'pbr') material.material.pbr.emissiveIntensity = entity === view.core ? glow * 1.4 : glow
      }
    }
  }
}
