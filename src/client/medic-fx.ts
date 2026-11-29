import {
  EasingFunction,
  engine,
  Entity,
  GltfContainer,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  Transform,
  Tween
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ABILITIES, POSSESSION_FX } from '../shared/config'
import { room } from '../shared/messages'
import { freeDistance } from '../shared/ship-layout'
import { playSfx, playSfxAt, SFX } from './sounds'
import { findHeroPosition, getMyAddress } from './state'

// What everyone sees of the Medic's kit (ABILITIES.healGrenade and .surge, 24 Nov): where a nanite grenade lands, a
// dome of green hexagons swells over its radius (founder: "un dôme avec ses effets"), a ring on the floor and green
// motes, then fades; when a Medic unleashes the surge, a wider ring runs out to the surge's range around them. The
// server tells where the grenade landed ('healBurst', the place packed in the amount, combat.ts packPlace) and who
// surged ('surge'). The thrower also sees the canister fly there (Kenney's "grenade-a", CC0).

const GREEN = Color3.create(0.3, 1, 0.5)
const RING_MS = 500
const LINGER_MS = 900
const DOME = { growMs: 320, holdMs: 500, fadeMs: 700, texture: 'assets/images/nanite-hex.png', alpha: 0.55 }
const CANISTER = { src: 'assets/Models/blaster-kit/grenade-a.glb', scale: 1.2, arc: 1.6, handUp: 1.5 }

let surgeShare = 0
const toRemove: { entity: Entity; at: number }[] = []
// Domes fading out: their entity, when they started, and the last alpha written.
const domes: { entity: Entity; at: number; alpha: number }[] = []
// The canister in flight: from, to, when it left.
let canister: { entity: Entity; from: Vector3; to: Vector3; at: number } | null = null

// The Medic's own surge charge, 0 to 100, for the action tile.
export function getSurgeShare(): number {
  return surgeShare
}

function unpackPlace(amount: number): { x: number; z: number } {
  return { x: Math.floor(amount / 10000) / 10 - 50, z: (amount % 10000) / 10 - 50 }
}

function ring(at: { x: number; z: number }, radius: number, glow: number): void {
  const entity = engine.addEntity()
  const start = Vector3.create(0.2, 0.02, 0.2)
  const end = Vector3.create(radius * 2, 0.02, radius * 2)
  Transform.create(entity, { position: Vector3.create(at.x, 0.08, at.z), scale: start })
  MeshRenderer.setCylinder(entity)
  Material.setPbrMaterial(entity, {
    albedoColor: Color4.create(GREEN.r, GREEN.g, GREEN.b, 0.35),
    emissiveColor: GREEN,
    emissiveIntensity: glow,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
  Tween.create(entity, { mode: Tween.Mode.Scale({ start, end }), duration: RING_MS, easingFunction: EasingFunction.EF_EASEOUTQUAD })
  toRemove.push({ entity, at: Date.now() + LINGER_MS })
}

function motes(at: { x: number; z: number }, count: number): void {
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(at.x, 0.5, at.z) })
  ParticleSystem.create(entity, {
    rate: 0,
    loop: false,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    maxParticles: count,
    lifetime: 1.0,
    gravity: -0.6,
    initialSize: { start: 0.12, end: 0.26 },
    sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 1, end: 3 },
    initialColor: { start: Color4.create(0.3, 1, 0.5, 1), end: Color4.create(0.85, 1, 0.9, 1) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: POSSESSION_FX.sparkTexture },
    shape: ParticleSystem.Shape.Sphere({ radius: 0.8 })
  })
  toRemove.push({ entity, at: Date.now() + 1600 })
}

function domeLook(entity: Entity, alpha: number): void {
  Material.setPbrMaterial(entity, {
    texture: Material.Texture.Common({ src: DOME.texture }),
    albedoColor: Color4.create(GREEN.r, GREEN.g, GREEN.b, alpha),
    emissiveTexture: Material.Texture.Common({ src: DOME.texture }),
    emissiveColor: GREEN,
    emissiveIntensity: 2.2 * alpha,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
}

// A dome over the grenade's radius: a sphere on the floor (its lower half lies below the deck), swelling, then fading.
function dome(at: { x: number; z: number }, radius: number): void {
  const entity = engine.addEntity()
  const start = Vector3.create(0.2, 0.2, 0.2)
  const end = Vector3.create(radius * 2, radius * 1.6, radius * 2)
  Transform.create(entity, { position: Vector3.create(at.x, 0.02, at.z), scale: start })
  MeshRenderer.setSphere(entity)
  domeLook(entity, DOME.alpha)
  Tween.create(entity, { mode: Tween.Mode.Scale({ start, end }), duration: DOME.growMs, easingFunction: EasingFunction.EF_EASEOUTBACK })
  domes.push({ entity, at: Date.now(), alpha: DOME.alpha })
}

// The thrower's canister, in an arc from the hand to where the server will burst it (the same rule: along the
// heading, short of the walls, ABILITIES.healGrenade.throwRange).
export function throwNaniteCanister(dir: { x: number; z: number }): void {
  const own = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!own) return
  const length = Math.hypot(dir.x, dir.z)
  if (length < 0.1) return
  const ux = dir.x / length
  const uz = dir.z / length
  const reach = freeDistance(own.x, own.z, ux, uz, ABILITIES.healGrenade.throwRange, 0.6)
  if (canister) engine.removeEntity(canister.entity)
  const entity = engine.addEntity()
  const from = Vector3.create(own.x + ux * 0.4, own.y + CANISTER.handUp, own.z + uz * 0.4)
  const to = Vector3.create(own.x + ux * reach, own.y + 0.1, own.z + uz * reach)
  Transform.create(entity, { position: from, scale: Vector3.create(CANISTER.scale, CANISTER.scale, CANISTER.scale) })
  GltfContainer.create(entity, { src: CANISTER.src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  canister = { entity, from, to, at: Date.now() }
}

export function setupMedicFx(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'healBurst') {
      const at = unpackPlace(data.amount)
      dome(at, ABILITIES.healGrenade.radius)
      ring(at, ABILITIES.healGrenade.radius, 2.5)
      motes(at, 40)
      playSfxAt(SFX.heal, at, 0.9)
    } else if (data.kind === 'surge') {
      const at = findHeroPosition(data.address)
      if (at) {
        ring({ x: at.x, z: at.z }, ABILITIES.surge.range, 3.5)
        motes({ x: at.x, z: at.z }, 70)
      }
      playSfx(SFX.revive, data.address === getMyAddress() ? 0.9 : 0.5)
    } else if (data.kind === 'surgeCharge' && data.address === getMyAddress()) {
      surgeShare = data.amount
    }
  })
}

export function medicFxSystem(): void {
  const now = Date.now()
  // The canister's arc, a parabola over the throw, tumbling.
  if (canister) {
    const t = Math.min(1, (now - canister.at) / ABILITIES.healGrenade.travelMs)
    const flat = Vector3.lerp(canister.from, canister.to, t)
    const transform = Transform.getMutable(canister.entity)
    transform.position = Vector3.create(flat.x, flat.y + CANISTER.arc * 4 * t * (1 - t), flat.z)
    transform.rotation = Quaternion.fromEulerDegrees(t * 540, 0, t * 200)
    if (t >= 1) {
      engine.removeEntity(canister.entity)
      canister = null
    }
  }
  // The domes hold, then fade out (alpha written in steps of 0.05).
  for (let i = domes.length - 1; i >= 0; i--) {
    const d = domes[i]
    const age = now - d.at - DOME.growMs - DOME.holdMs
    if (age < 0) continue
    const alpha = Math.max(0, DOME.alpha * (1 - age / DOME.fadeMs))
    if (alpha <= 0) {
      engine.removeEntity(d.entity)
      domes.splice(i, 1)
      continue
    }
    const stepped = Math.round(alpha * 20) / 20
    if (stepped !== d.alpha) {
      d.alpha = stepped
      domeLook(d.entity, stepped)
    }
  }
  for (let i = toRemove.length - 1; i >= 0; i--) {
    if (now < toRemove[i].at) continue
    engine.removeEntity(toRemove[i].entity)
    toRemove.splice(i, 1)
  }
}
