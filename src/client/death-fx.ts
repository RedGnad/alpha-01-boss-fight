import { engine, Entity, LightSource, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { END_CINEMATIC } from '../shared/config'

// The mimic's death in the end cinematic (END_CINEMATIC.death in config.ts; end-cinematic.ts starts it and bursts
// it): shafts of light break out of its core one after the other, faster and faster, its heart swells, a light
// rises; then it goes in a ball of light, a ring across the deck and a white flash on the screen.
// A shaft is two sheets crossed along its line, the beam's image on them, bright at the core and gone at its far
// end; the shafts turn slowly together about the upright.

type Ray = { pivot: Entity; sheets: Entity[]; at: number; length: number }
type Death = {
  startedAt: number
  burstAt: number
  spin: Entity
  rays: Ray[]
  heart: Entity
  light: Entity
  ball: Entity | null
  ring: Entity | null
  scale: number
  shown: number
  onRay: () => void
}

const D = END_CINEMATIC.death
const TINT = Color3.create(D.color.r, D.color.g, D.color.b)
let death: Death | null = null

function lit(texture: string | null, glow: number, alpha = 1) {
  return {
    ...(texture ? { texture: Material.Texture.Common({ src: texture }), emissiveTexture: Material.Texture.Common({ src: texture }) } : {}),
    albedoColor: Color4.create(TINT.r, TINT.g, TINT.b, alpha),
    emissiveColor: TINT,
    emissiveIntensity: glow,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

// A fixed spread of directions, mostly sideways and up: the same on every client and every time.
function direction(index: number, count: number): Vector3 {
  const around = (index * 137.5 * Math.PI) / 180
  const up = -0.12 + 0.85 * (((index * 7) % count) / (count - 1))
  const flat = Math.sqrt(Math.max(0, 1 - up * up))
  return Vector3.create(Math.cos(around) * flat, up, Math.sin(around) * flat)
}

// `parent`: the cinematic's root, where the mimic stands; `height`: its core above the floor; `onRay`: called as
// each shaft breaks out.
export function startMimicDeath(parent: Entity, height: number, scale: number, onRay: () => void): void {
  stopMimicDeath()
  const spin = engine.addEntity()
  Transform.create(spin, { parent, position: Vector3.create(0, height, 0) })
  const rays: Ray[] = D.rays.map((at, i) => {
    const pivot = engine.addEntity()
    Transform.create(pivot, { parent: spin, rotation: Quaternion.fromToRotation(Vector3.Up(), direction(i, D.rays.length)) })
    const sheets = [0, 90].map((turn) => {
      const sheet = engine.addEntity()
      Transform.create(sheet, { parent: pivot, rotation: Quaternion.fromEulerDegrees(0, turn, 0), scale: Vector3.Zero() })
      MeshRenderer.setPlane(sheet)
      Material.setPbrMaterial(sheet, lit(D.texture, D.glow))
      return sheet
    })
    return { pivot, sheets, at, length: D.length.min + (D.length.max - D.length.min) * (((i * 5) % D.rays.length) / (D.rays.length - 1)) }
  })
  const heart = engine.addEntity()
  Transform.create(heart, { parent: spin, scale: Vector3.Zero() })
  MeshRenderer.setSphere(heart)
  Material.setPbrMaterial(heart, lit(null, D.heart.glow))
  const light = engine.addEntity()
  Transform.create(light, { parent: spin })
  LightSource.create(light, { type: LightSource.Type.Point({}), color: TINT, intensity: D.light.from, range: D.light.range })
  death = { startedAt: Date.now(), burstAt: 0, spin, rays, heart, light, ball: null, ring: null, scale, shown: 0, onRay }
}

// It goes: the shafts and the heart vanish into a ball of light that swells and fades, a ring runs out over the deck.
export function burstMimicDeath(): void {
  if (!death || death.burstAt !== 0) return
  death.burstAt = Date.now()
  for (const ray of death.rays) for (const sheet of ray.sheets) Transform.getMutable(sheet).scale = Vector3.Zero()
  Transform.getMutable(death.heart).scale = Vector3.Zero()
  const ball = engine.addEntity()
  Transform.create(ball, { parent: death.spin, scale: Vector3.Zero() })
  MeshRenderer.setSphere(ball)
  Material.setPbrMaterial(ball, lit(null, 9))
  const ring = engine.addEntity()
  const height = Transform.get(death.spin).position.y
  Transform.create(ring, { parent: death.spin, position: Vector3.create(0, 0.08 - height, 0), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(ring)
  Material.setPbrMaterial(ring, lit(D.ring.texture, 6))
  death.ball = ball
  death.ring = ring
}

export function stopMimicDeath(): void {
  if (!death) return
  engine.removeEntityWithChildren(death.spin)
  death = null
}

// The white flash on the screen at the burst, 0 to 1.
export function getDeathFlash(): number {
  if (!death || death.burstAt === 0) return 0
  const t = (Date.now() - death.burstAt) / 1000 / D.flash.seconds
  return t < 1 ? (1 - t) * D.flash.alpha : 0
}

// How far the cinematic's picture trembles now, metres at the point its camera looks at.
export function getDeathShake(): number {
  if (!death) return 0
  if (death.burstAt !== 0) {
    const t = (Date.now() - death.burstAt) / 1000 / D.shake.seconds
    return t < 1 ? D.shake.burst * (1 - t) : 0
  }
  return D.shake.rays * Math.min(1, death.shown / D.rays.length)
}

function setGlow(entity: Entity, glow: number, alpha: number): void {
  const material = Material.getMutableOrNull(entity)
  if (material?.material?.$case !== 'pbr') return
  material.material.pbr.emissiveIntensity = glow
  material.material.pbr.albedoColor = Color4.create(TINT.r, TINT.g, TINT.b, alpha)
}

export function mimicDeathSystem(dt: number): void {
  if (!death) return
  const now = Date.now()
  if (death.burstAt !== 0) {
    const since = (now - death.burstAt) / 1000
    if (death.ball) {
      const t = Math.min(1, since / D.ball.seconds)
      const size = D.ball.to * (1 - (1 - t) * (1 - t))
      Transform.getMutable(death.ball).scale = t < 1 ? Vector3.create(size, size, size) : Vector3.Zero()
      setGlow(death.ball, 9 * (1 - t), 1 - t)
    }
    if (death.ring) {
      const t = Math.min(1, since / D.ring.seconds)
      const size = D.ring.to * 2 * (1 - (1 - t) * (1 - t))
      Transform.getMutable(death.ring).scale = t < 1 ? Vector3.create(size, size, 1) : Vector3.Zero()
      setGlow(death.ring, 6 * (1 - t), 1 - t)
    }
    const fade = Math.max(0, 1 - since / D.light.fadeSeconds)
    const light = LightSource.getMutable(death.light)
    light.intensity = D.light.burst * fade * fade
    light.active = fade > 0
    return
  }
  const elapsed = (now - death.startedAt) / 1000
  const last = D.rays[D.rays.length - 1]
  const progress = Math.min(1, elapsed / last)
  const spin = Transform.getMutable(death.spin)
  spin.rotation = Quaternion.multiply(spin.rotation, Quaternion.fromEulerDegrees(0, D.spin * dt, 0))
  let shown = 0
  for (const ray of death.rays) {
    const since = elapsed - ray.at
    if (since < 0) continue
    shown += 1
    const grown = Math.min(1, since / D.growSeconds)
    const length = ray.length * grown * (0.92 + 0.16 * Math.random())
    const width = D.width * (0.8 + 0.4 * Math.random())
    for (const sheet of ray.sheets) {
      const transform = Transform.getMutable(sheet)
      transform.position = Vector3.create(0, length / 2, 0)
      transform.scale = Vector3.create(width, length, 1)
    }
  }
  if (shown > death.shown) {
    death.shown = shown
    death.onRay()
  }
  const heart = death.scale * (D.heart.from + (D.heart.to - D.heart.from) * progress) * (0.94 + 0.12 * Math.random())
  Transform.getMutable(death.heart).scale = Vector3.create(heart, heart, heart)
  LightSource.getMutable(death.light).intensity = (D.light.from + (D.light.to - D.light.from) * progress * progress) * (0.9 + 0.2 * Math.random())
}
