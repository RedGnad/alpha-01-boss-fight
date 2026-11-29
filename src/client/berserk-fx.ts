import { engine, Entity, LightSource, Material, MaterialTransparencyMode, MeshRenderer, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { BERSERK_FX, MimicMode, Phase, POSSESSION_FX } from '../shared/config'
import { joltComputerMimic, setComputerMimicEnraged } from './computer-mimic'
import { joltPossessedMimic, setPossessedEnraged } from './mimic'
import { kickRig } from './shoulder-camera'
import { mimicPosition, playSfx, SFX } from './sounds'
import { getMatchState, getMimic } from './state'

// The berserk as the players see it (BERSERK_FX in config.ts): shown on the boss itself, where everyone is already
// looking, with no camera taken from anyone in the middle of the fight. As it starts, the body jolts, a red ring
// runs out over the deck from under it, a red light bursts, sparks fly and every screen flashes red once (hud.tsx
// reads getBerserkFlash); for as long as it lasts the body glows like embers (mimic-visual.ts, setEnraged), and a
// red light and rising embers stay on it.

type Fx = { startedAt: number; root: Entity; ring: Entity; light: Entity; embers: Entity; sparks: Entity | null; rung: boolean }

const B = BERSERK_FX
const RED = Color3.create(B.color.r, B.color.g, B.color.b)
let fx: Fx | null = null

function isBerserk(): boolean {
  const match = getMatchState()
  return match?.phase === Phase.Final && match.berserk === true
}

function enrage(on: boolean): void {
  setComputerMimicEnraged(on)
  setPossessedEnraged(on)
}

function start(at: { x: number; z: number }): void {
  const root = engine.addEntity()
  Transform.create(root, { position: Vector3.create(at.x, 0, at.z) })
  const ring = engine.addEntity()
  Transform.create(ring, { parent: root, position: Vector3.create(0, 0.09, 0), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(ring)
  Material.setPbrMaterial(ring, {
    texture: Material.Texture.Common({ src: B.ring.texture }),
    emissiveTexture: Material.Texture.Common({ src: B.ring.texture }),
    albedoColor: Color4.create(RED.r, RED.g, RED.b, 1),
    emissiveColor: RED,
    emissiveIntensity: B.ring.glow,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
  const light = engine.addEntity()
  Transform.create(light, { parent: root, position: Vector3.create(0, B.light.height, 0) })
  LightSource.create(light, { type: LightSource.Type.Point({}), color: RED, intensity: B.light.hold, range: B.light.range })
  // Embers rising off the body for as long as the berserk lasts.
  const embers = engine.addEntity()
  Transform.create(embers, { parent: root, position: Vector3.create(0, 1.6, 0) })
  ParticleSystem.create(embers, {
    rate: B.embers.rate,
    maxParticles: B.embers.max,
    lifetime: B.embers.lifetime,
    gravity: -0.35,
    initialSize: { start: 0.1, end: 0.26 },
    sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 0.4, end: 1.4 },
    initialColor: { start: Color4.create(1, 0.2, 0.05, 1), end: Color4.create(1, 0.55, 0.15, 1) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: POSSESSION_FX.sparkTexture },
    shape: ParticleSystem.Shape.Sphere({ radius: 1.3 }),
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })
  fx = { startedAt: Date.now(), root, ring, light, embers, sparks: null, rung: false }
  // The first beat: the body flinches, the roar.
  if (getMimic()?.state.mode === MimicMode.Possessed) joltPossessedMimic(B.jolt)
  else joltComputerMimic(B.jolt)
  playSfx(SFX.berserk, 0.95)
}

function stop(): void {
  enrage(false)
  if (!fx) return
  engine.removeEntityWithChildren(fx.root)
  fx = null
}

// The red flash on every screen as the ring bursts, 0 to 1.
export function getBerserkFlash(): number {
  if (!fx) return 0
  const t = ((Date.now() - fx.startedAt) / 1000 - B.ringAfter) / B.flash.seconds
  return t >= 0 && t < 1 ? (1 - t) * B.flash.alpha : 0
}

export function berserkFxSystem(): void {
  if (!isBerserk()) {
    if (fx) stop()
    return
  }
  const at = mimicPosition()
  if (!fx) {
    if (!at) return
    start(at)
  }
  const current = fx
  if (!current) return
  // The body's look, again each frame: a body built after the start takes it too.
  enrage(true)
  if (at) Transform.getMutable(current.root).position = Vector3.create(at.x, 0, at.z)
  const since = (Date.now() - current.startedAt) / 1000 - B.ringAfter
  if (since >= 0 && !current.rung) {
    current.rung = true
    kickRig(0, B.kick)
    const sparks = engine.addEntity()
    Transform.create(sparks, { parent: current.root, position: Vector3.create(0, 1.8, 0) })
    ParticleSystem.create(sparks, {
      rate: 0,
      loop: false,
      bursts: { values: [{ time: 0, count: B.sparks, cycles: 1, interval: 0.01, probability: 1 }] },
      maxParticles: B.sparks,
      lifetime: 0.9,
      gravity: 0.5,
      initialSize: { start: 0.14, end: 0.34 },
      sizeOverTime: { start: 1, end: 0 },
      initialVelocitySpeed: { start: 6, end: 14 },
      initialColor: { start: Color4.create(1, 0.15, 0.05, 1), end: Color4.create(1, 0.7, 0.3, 1) },
      colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
      blendMode: PBParticleSystem_BlendMode.PSB_ADD,
      texture: { src: POSSESSION_FX.sparkTexture },
      shape: ParticleSystem.Shape.Sphere({ radius: 1 })
    })
    current.sparks = sparks
  }
  // The ring runs out and fades; the light bursts, then settles to the glow it keeps.
  const ringT = since < 0 ? 0 : Math.min(1, since / B.ring.seconds)
  const size = B.ring.to * 2 * (1 - (1 - ringT) * (1 - ringT))
  Transform.getMutable(current.ring).scale = since >= 0 && ringT < 1 ? Vector3.create(size, size, 1) : Vector3.Zero()
  const ring = Material.getMutableOrNull(current.ring)
  if (ring?.material?.$case === 'pbr') {
    ring.material.pbr.emissiveIntensity = B.ring.glow * (1 - ringT)
    ring.material.pbr.albedoColor = Color4.create(RED.r, RED.g, RED.b, 1 - ringT)
  }
  const burst = since < 0 ? 0 : Math.max(0, 1 - since / B.light.fadeSeconds)
  LightSource.getMutable(current.light).intensity = (B.light.hold + (B.light.burst - B.light.hold) * burst * burst) * (0.92 + 0.16 * Math.random())
}
