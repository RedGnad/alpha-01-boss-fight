import { engine, Entity, LightSource, Material, MaterialTransparencyMode, MeshRenderer, ParticleSystem, PBParticleSystem_BlendMode, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { Phase, POSSESSION_FX, PURGE, PURGE_FX } from '../shared/config'
import { room } from '../shared/messages'
import { REACTOR, REACTOR_PLATFORM } from '../shared/ship-layout'
import { playSfx, SFX } from './sounds'
import { getMatchState } from './state'

// The purge of the final as the players see it (docs/state.md, founder, 21 Nov; server/purge.ts): the ship defends
// itself, in its own cyan. It hits the boss anywhere in the ship (founder, 22 Nov), so every screen shows it: a
// countdown while it warns, a cyan flash at the blast (hud.tsx reads both here). While it warns, a siren and the reactor's core glowing brighter and faster; at the blast, a
// column of plasma from the core to the ceiling, a wave across the whole reactor room, sparks and a flash of light.
// Placeholders in code: an emissive sphere and cylinder, the possession's ring sprite (assets/images/ring.png) and
// spark texture; a point light (docs: 3d-content-essentials/lights) and a particle burst (particle-system skill).

const CYAN = Color3.create(PURGE_FX.color.r, PURGE_FX.color.g, PURGE_FX.color.b)
const CYAN_4 = Color4.create(CYAN.r, CYAN.g, CYAN.b, 1)
const WHITE_HOT = Color4.create(0.85, 1, 1, 1)

type Parts = { root: Entity; core: Entity; column: Entity; wave: Entity; wall: Entity[]; light: Entity; sparks: Entity | null }
type Play = { warnAt: number; blastAt: number }

let parts: Parts | null = null
let play: Play | null = null

function glow(alpha: number, intensity: number, texture?: string) {
  return {
    ...(texture ? { texture: Material.Texture.Common({ src: texture }), emissiveTexture: Material.Texture.Common({ src: texture }) } : {}),
    albedoColor: Color4.create(CYAN.r, CYAN.g, CYAN.b, alpha),
    emissiveColor: CYAN,
    emissiveIntensity: intensity,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

function ensureParts(): Parts {
  if (parts) return parts
  const root = engine.addEntity()
  Transform.create(root, { position: Vector3.create(REACTOR.x, REACTOR_PLATFORM.top, REACTOR.z) })
  const core = engine.addEntity()
  Transform.create(core, { parent: root, position: Vector3.create(0, 1.6, 0), scale: Vector3.Zero() })
  MeshRenderer.setSphere(core)
  Material.setPbrMaterial(core, glow(0.55, 3))
  const column = engine.addEntity()
  Transform.create(column, { parent: root, scale: Vector3.Zero() })
  MeshRenderer.setCylinder(column)
  Material.setPbrMaterial(column, glow(0.6, 4))
  const wave = engine.addEntity()
  Transform.create(wave, { parent: root, position: Vector3.create(0, 0.08, 0), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(wave)
  Material.setPbrMaterial(wave, glow(1, 5, POSSESSION_FX.ringTexture))
  const light = engine.addEntity()
  Transform.create(light, { parent: root, position: Vector3.create(0, 3, 0) })
  LightSource.create(light, { type: LightSource.Type.Point({}), color: CYAN, intensity: 0, range: PURGE_FX.light.range, active: false })
  // The blast's front: a low wall of light in panels round the core, each seen from both its sides (a plane shows
  // one face), which runs out with the ring to the hull (PURGE_FX), so a hero far from the reactor sees it pass.
  const wall: Entity[] = []
  for (let i = 0; i < PURGE_FX.wallSegments * 2; i++) {
    const panel = engine.addEntity()
    Transform.create(panel, { parent: root, scale: Vector3.Zero() })
    MeshRenderer.setPlane(panel)
    Material.setPbrMaterial(panel, glow(1, 4, PURGE_FX.wallTexture))
    wall.push(panel)
  }
  parts = { root, core, column, wave, wall, light, sparks: null }
  return parts
}

function hide(built: Parts): void {
  Transform.getMutable(built.core).scale = Vector3.Zero()
  Transform.getMutable(built.column).scale = Vector3.Zero()
  Transform.getMutable(built.wave).scale = Vector3.Zero()
  for (const panel of built.wall) Transform.getMutable(panel).scale = Vector3.Zero()
  LightSource.getMutable(built.light).active = false
  if (built.sparks !== null) {
    engine.removeEntity(built.sparks)
    built.sparks = null
  }
}

function sparks(root: Entity): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent: root, position: Vector3.create(0, 1.6, 0) })
  ParticleSystem.create(entity, {
    rate: 0,
    loop: false,
    bursts: { values: [{ time: 0, count: PURGE_FX.sparks, cycles: 1, interval: 0.01, probability: 1 }] },
    maxParticles: PURGE_FX.sparks,
    lifetime: 0.9,
    gravity: 0.4,
    initialSize: { start: 0.14, end: 0.32 },
    sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 7, end: 15 },
    initialColor: { start: CYAN_4, end: WHITE_HOT },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: POSSESSION_FX.sparkTexture },
    shape: ParticleSystem.Shape.Sphere({ radius: 1 })
  })
  return entity
}

// While a purge warns: the whole seconds left before the blast (3, 2, 1); null otherwise.
export function getPurgeCountdown(): number | null {
  if (!play || play.blastAt !== 0 || getMatchState()?.phase !== Phase.Final) return null
  const left = PURGE.warnMs - (Date.now() - play.warnAt)
  return left > 0 ? Math.ceil(left / 1000) : null
}

// Just after a blast: the flash's strength across the screen, from 1 down to 0 over PURGE.flashMs.
export function getPurgeFlash(): number {
  if (!play || play.blastAt === 0) return 0
  const t = (Date.now() - play.blastAt) / PURGE.flashMs
  return t >= 0 && t < 1 ? 1 - t : 0
}

export function setupPurgeFx(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'purgeWarn') {
      play = { warnAt: Date.now(), blastAt: 0 }
      playSfx(SFX.warning, 0.9, PURGE.warnMs)
    } else if (data.kind === 'purgeBlast') {
      const built = ensureParts()
      play = { warnAt: play?.warnAt ?? Date.now() - PURGE.warnMs, blastAt: Date.now() }
      if (built.sparks !== null) engine.removeEntity(built.sparks)
      built.sparks = sparks(built.root)
      playSfx(SFX.purge, 1)
    }
  })
}

export function purgeFxSystem(): void {
  if (!play) return
  const built = ensureParts()
  const now = Date.now()
  if (getMatchState()?.phase !== Phase.Final) {
    play = null
    hide(built)
    return
  }
  const light = LightSource.getMutable(built.light)
  light.active = true

  if (play.blastAt === 0) {
    // The warning: the core swells and pulses faster as the blast nears.
    const t = Math.min(1, (now - play.warnAt) / PURGE.warnMs)
    const pulse = 0.5 + 0.5 * Math.sin((now - play.warnAt) * 0.006 * (1 + t * 3))
    const size = PURGE_FX.coreRadius * 2 * (0.5 + 0.5 * t) * (0.85 + 0.15 * pulse)
    Transform.getMutable(built.core).scale = Vector3.create(size, size, size)
    light.intensity = PURGE_FX.light.warn * (0.3 + 0.7 * t) * (0.6 + 0.4 * pulse)
    // No blast heard after the warning and a margin: the warning ends on its own.
    if (now - play.warnAt > PURGE.warnMs + 1500) {
      play = null
      hide(built)
    }
    return
  }

  // The blast: the column bursts up and thins out, the wave runs across the room, the light flares then dies.
  const t = (now - play.blastAt) / (PURGE_FX.blastSeconds * 1000)
  if (t >= 1) {
    play = null
    hide(built)
    return
  }
  const open = Math.min(1, t / 0.12)
  const radius = PURGE_FX.columnRadius * open * (1 - t * 0.85)
  Transform.getMutable(built.column).scale = Vector3.create(radius * 2, PURGE_FX.columnHeight, radius * 2)
  Transform.getMutable(built.column).position = Vector3.create(0, PURGE_FX.columnHeight / 2, 0)
  const core = PURGE_FX.coreRadius * 2 * (1 - t)
  Transform.getMutable(built.core).scale = Vector3.create(core, core, core)
  const reach = PURGE_FX.waveRadius * Math.min(1, t / 0.7)
  Transform.getMutable(built.wave).scale = t < 0.85 ? Vector3.create(reach * 2, reach * 2, 1) : Vector3.Zero()
  // The wall at the wave's front: its panels stand on the circle of that radius, as wide as their share of it.
  const count = PURGE_FX.wallSegments
  const width = ((2 * Math.PI * reach) / count) * 1.03
  const fade = Math.max(0, 1 - t / 0.85)
  for (let i = 0; i < built.wall.length; i++) {
    const transform = Transform.getMutable(built.wall[i])
    if (t >= 0.85) {
      transform.scale = Vector3.Zero()
      continue
    }
    const angle = (360 * (i % count)) / count
    const radians = (angle * Math.PI) / 180
    transform.position = Vector3.create(Math.sin(radians) * reach, PURGE_FX.wallHeight / 2 - 0.1, Math.cos(radians) * reach)
    transform.rotation = Quaternion.fromEulerDegrees(0, i < count ? angle : angle + 180, 0)
    transform.scale = Vector3.create(width, PURGE_FX.wallHeight, 1)
    const material = Material.getMutableOrNull(built.wall[i])
    if (material?.material?.$case === 'pbr') material.material.pbr.emissiveIntensity = 4 * fade
  }
  light.intensity = PURGE_FX.light.blast * (1 - t) * (1 - t)
}
