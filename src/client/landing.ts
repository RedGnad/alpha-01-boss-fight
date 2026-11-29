import {
  AudioSource,
  Billboard,
  BillboardMode,
  engine,
  Entity,
  GltfContainer,
  GltfContainerLoadingState,
  LightSource,
  LoadingState,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  PBParticleSystem_SimulationSpace,
  TextureWrapMode,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector2, Vector3 } from '@dcl/sdk/math'
import { GROUND_DETAIL, LANDING } from '../shared/config'
import { getCutscene, Point3, shakeCutscene } from './cutscene'
import { duckMusic } from './sounds'

// The team's dropship (LANDING in config.ts; the model: tools/ship/build-dropship.py). It stands on its pad outside
// the lobby for good, and the arrival's cutscene (arrival.ts) shows it come down there: this module moves it on the
// cutscene's clock, burns its engines, raises the dust and tells the camera where to stand and where to look: above
// the ship first, diving with it, then on the ground under it.
// - The ship is two models under one root that rides at the pads' height: the legs' rods and pads, and the body,
//   which hangs `legDrop` higher in flight and settles on the legs at the touch.
// - A flame is a sheet that turns about the upright to face the viewer (docs: 3d-content-essentials/billboard), so
//   seen from under the ship it shortens as a real one would; the glare at the bell's mouth faces the viewer fully.
// - The dust is two particle systems on the ground (particle-system skill): a stream whose rate steps up as the
//   ship nears, and a burst at the touch. Their sum stays under the scene's 1,000 particles.

type Burner = { flame: Entity; glare: Entity }
type Ship = { site: Entity; root: Entity; body: Entity; burners: Burner[]; light: Entity; pool: Entity }
type Play = { cutscene: string; dust: Entity | null; stage: number; burst: Entity | null; sound: Entity; touched: boolean; cooled: boolean }

const FIRE = Color3.create(LANDING.light.color.r, LANDING.light.color.g, LANDING.light.color.b)
const EMBER = Color3.create(1, 0.42, 0.12)
const HEADING = Quaternion.fromEulerDegrees(0, LANDING.yaw, 0)
// Parked for good (LANDING.parked): its place, its heading and its size once the cutscene is over.
const PARKED_AT = Vector3.create(LANDING.parked.x, 0, LANDING.parked.z)
const PARKED_HEADING = Quaternion.fromEulerDegrees(0, LANDING.parked.yaw, 0)
const PARKED_SIZE = Vector3.create(LANDING.parked.scale, LANDING.parked.scale, LANDING.parked.scale)

let ship: Ship | null = null
let play: Play | null = null

// A sheet of light: its texture, tinted, lit by itself, see-through.
function lit(texture: string, color: Color3, glow: number, alpha = 1) {
  return {
    texture: Material.Texture.Common({ src: texture }),
    emissiveTexture: Material.Texture.Common({ src: texture }),
    albedoColor: Color4.create(color.r, color.g, color.b, alpha),
    emissiveColor: color,
    emissiveIntensity: glow,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

function sheet(parent: Entity, position: Vector3, material: ReturnType<typeof lit>, mode?: BillboardMode): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position, scale: Vector3.Zero() })
  MeshRenderer.setPlane(entity)
  Material.setPbrMaterial(entity, material)
  if (mode !== undefined) Billboard.create(entity, { billboardMode: mode })
  return entity
}

export function setupLanding(): void {
  if (ship) return
  const { pad, flame, glare, light, pool } = LANDING
  const site = engine.addEntity()
  Transform.create(site, { position: Vector3.create(pad.x, 0, pad.z) })
  const root = engine.addEntity()
  Transform.create(root, { position: PARKED_AT, rotation: PARKED_HEADING, scale: PARKED_SIZE })
  const body = engine.addEntity()
  Transform.create(body, { parent: root })
  GltfContainer.create(body, { src: LANDING.body })
  const gear = engine.addEntity()
  Transform.create(gear, { parent: root })
  GltfContainer.create(gear, { src: LANDING.gear })
  const burners = LANDING.engines.map((at) => {
    const pivot = engine.addEntity()
    Transform.create(pivot, { parent: body, position: Vector3.create(at.x, flame.top, at.z) })
    return {
      flame: sheet(pivot, Vector3.Zero(), lit(flame.texture, Color3.White(), flame.glow), BillboardMode.BM_Y),
      glare: sheet(body, Vector3.create(at.x, glare.height, at.z), lit(glare.texture, FIRE, glare.glow), BillboardMode.BM_ALL)
    }
  })
  const lamp = engine.addEntity()
  Transform.create(lamp, { parent: body, position: Vector3.create(0, light.height, -0.9) })
  LightSource.create(lamp, { type: LightSource.Type.Point({}), color: FIRE, intensity: 0, range: light.range, active: false })
  // The engines' light on the ground: a soft disc lying on it, under the ship.
  const glow = sheet(site, Vector3.create(0, 0.04, 0), lit(pool.texture, FIRE, 0, 0))
  Transform.getMutable(glow).rotation = Quaternion.fromEulerDegrees(90, 0, 0)
  ship = { site, root, body, burners, light: lamp, pool: glow }
  // The ground's grain round the pad, for the views from close (GROUND_DETAIL).
  const { texture, tile, from, to, height } = GROUND_DETAIL
  const grain = engine.addEntity()
  Transform.create(grain, {
    position: Vector3.create((from.x + to.x) / 2, height, (from.z + to.z) / 2),
    rotation: Quaternion.fromEulerDegrees(90, 0, 0),
    scale: Vector3.create(to.x - from.x, to.z - from.z, 1)
  })
  MeshRenderer.setPlane(grain)
  Material.setPbrMaterial(grain, {
    // Its own colours, not the scene's light on them: black under the light, the image as its glow.
    texture: Material.Texture.Common({ src: texture, wrapMode: TextureWrapMode.TWM_REPEAT, tiling: Vector2.create((to.x - from.x) / tile, (to.z - from.z) / tile) }),
    emissiveTexture: Material.Texture.Common({ src: texture, wrapMode: TextureWrapMode.TWM_REPEAT, tiling: Vector2.create((to.x - from.x) / tile, (to.z - from.z) / tile) }),
    albedoColor: Color4.create(0, 0, 0, 1),
    emissiveColor: Color3.White(),
    emissiveIntensity: 1,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
}

// Whether the dropship's model is there to be filmed.
export function isLandingLoaded(): boolean {
  return ship !== null && GltfContainerLoadingState.getOrNull(ship.body)?.currentState === LoadingState.FINISHED
}

// The pads' height over the ground that many seconds into the descent: a steady braking that leaves `sink` m/s at
// the touch.
function altitude(seconds: number): number {
  const left = Math.max(0, LANDING.seconds - seconds)
  const brake = (LANDING.from - LANDING.sink * LANDING.seconds) / (LANDING.seconds * LANDING.seconds)
  return brake * left * left + LANDING.sink * left
}

// How far the body sits above its rest on the legs: `legDrop` in flight, the legs hanging; from the touch they take
// the weight, give and spring back.
function legs(seconds: number): number {
  const since = seconds - LANDING.seconds
  if (since <= 0) return LANDING.legDrop
  return LANDING.legDrop * Math.exp(-since / LANDING.settle.seconds) * Math.cos(2 * Math.PI * LANDING.settle.hz * since)
}

// What is left of the approach: 1 at the start, 0 at the touch.
function away(seconds: number): number {
  const left = Math.max(0, 1 - seconds / LANDING.seconds)
  return left * left
}

// Where the pads' middle is: behind the pad at first, along the ship's own heading.
function place(seconds: number): Vector3 {
  const back = Vector3.rotate(Vector3.create(0, 0, -LANDING.approach.back * away(seconds)), HEADING)
  return Vector3.create(LANDING.pad.x + back.x, altitude(seconds), LANDING.pad.z + back.z)
}

// Where the arrival's camera stands at that second: during the dive, above the ship and ahead of its nose, coming
// down with it and closing in; then where its second shot puts it (null).
export function landingEye(seconds: number): Point3 | null {
  const { dive } = LANDING
  if (seconds >= dive.seconds) return null
  const at = place(seconds)
  const k = seconds / dive.seconds
  return {
    x: at.x + dive.eye.x + (dive.eyeEnd.x - dive.eye.x) * k,
    y: at.y + dive.eye.y + (dive.eyeEnd.y - dive.eye.y) * k,
    z: at.z + dive.eye.z + (dive.eyeEnd.z - dive.eye.z) * k
  }
}

// Where the arrival's camera looks at that second: at the ship as it comes down, sliding to the landed picture.
export function landingLook(seconds: number): Point3 {
  const { pad, aim, dive } = LANDING
  const at = place(seconds)
  if (seconds < dive.seconds) return { x: at.x, y: at.y + legs(seconds) + dive.aim, z: at.z }
  const share = Math.max(0, Math.min(1, (seconds - aim.from) / (LANDING.seconds - aim.from)))
  const k = share * share * (3 - 2 * share)
  return {
    x: at.x + (pad.x + aim.at.x - at.x) * k,
    y: at.y + legs(seconds) + aim.height + (aim.at.y - (at.y + legs(seconds) + aim.height)) * k,
    z: at.z + (pad.z + aim.at.z - at.z) * k
  }
}

function dust(rate: number, burst: number): Entity {
  const d = LANDING.dust
  const entity = engine.addEntity()
  // A cone opens along its entity's forward: turned to the sky and opened wide, it throws the dust out over the ground.
  Transform.create(entity, { parent: ship?.site, position: Vector3.create(0, 0.3, 0), rotation: Quaternion.fromEulerDegrees(-90, 0, 0) })
  ParticleSystem.create(entity, {
    rate,
    loop: burst === 0,
    ...(burst > 0 ? { bursts: { values: [{ time: 0, count: burst, cycles: 1, interval: 0.01, probability: 1 }] } } : {}),
    maxParticles: burst > 0 ? burst : Math.ceil(d.rates[d.rates.length - 1] * d.lifetime),
    lifetime: d.lifetime,
    // The Moon's sixth of a g.
    gravity: 0.16,
    initialSize: d.size,
    sizeOverTime: { start: 1, end: d.grow },
    initialVelocitySpeed: d.speed,
    initialColor: { start: Color4.create(1, 1, 1, d.alpha), end: Color4.create(0.86, 0.86, 0.88, d.alpha * 0.7) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ALPHA,
    texture: { src: d.texture },
    shape: ParticleSystem.Shape.Cone({ angle: 84, radius: 3 }),
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })
  return entity
}

function flicker(): number {
  return 1 + (Math.random() * 2 - 1) * LANDING.flame.flicker
}

function animate(seconds: number): void {
  if (!ship || !play) return
  const L = LANDING
  const at = place(seconds)
  const lift = legs(seconds)
  const left = away(seconds)
  const landed = seconds >= L.seconds
  const root = Transform.getMutable(ship.root)
  root.position = at
  root.scale = Vector3.One()
  // Nose up while it brakes, a slight roll that dies with the approach.
  root.rotation = Quaternion.multiply(HEADING, Quaternion.fromEulerDegrees(-L.approach.pitch * left, 0, Math.sin(seconds * 2.3) * L.approach.roll * Math.sqrt(left)))
  Transform.getMutable(ship.body).position = Vector3.create(0, lift, 0)

  // The engines: full until just after the touch, then the flames die and the bells cool.
  const since = seconds - (L.seconds + L.cutAfter)
  const burn = since <= 0 ? 1 : Math.max(0, 1 - since / L.flame.dieSeconds)
  const heat = since <= 0 ? 1 : Math.max(0, 1 - since / L.glare.coolSeconds)
  for (const burner of ship.burners) {
    // From inside the bell down, cut where it meets the ground.
    const length = Math.min(L.flame.length * flicker(), at.y + lift + L.flame.top + 0.15) * burn
    const flame = Transform.getMutable(burner.flame)
    flame.position = Vector3.create(0, -length / 2, 0)
    flame.scale = burn > 0 ? Vector3.create(L.flame.width * flicker(), length, 1) : Vector3.Zero()
    const size = since <= 0 ? L.glare.size * flicker() : L.glare.size * (0.3 + 0.3 * heat)
    Transform.getMutable(burner.glare).scale = heat > 0 ? Vector3.create(size, size, 1) : Vector3.Zero()
    if (since > 0 && !play.cooled) {
      const material = Material.getMutableOrNull(burner.glare)
      if (material?.material?.$case === 'pbr') {
        material.material.pbr.emissiveColor = Color3.lerp(EMBER, FIRE, heat * heat)
        material.material.pbr.emissiveIntensity = L.glare.glow * heat
        material.material.pbr.albedoColor = Color4.create(1, 0.6 + 0.4 * heat, 0.3 + 0.7 * heat, heat)
      }
    }
  }
  if (since > 0 && heat <= 0) play.cooled = true
  const lamp = LightSource.getMutable(ship.light)
  lamp.active = burn > 0
  lamp.intensity = L.light.intensity * burn * (0.88 + 0.24 * Math.random())

  // The pool of light under the ship: wider and brighter as it nears.
  const reach = Math.max(0, 1 - at.y / L.pool.from)
  const span = L.pool.size * (0.45 + 0.55 * reach)
  Transform.getMutable(ship.pool).scale = burn > 0 && reach > 0 ? Vector3.create(span, span, 1) : Vector3.Zero()
  const pool = Material.getMutableOrNull(ship.pool)
  if (pool?.material?.$case === 'pbr') {
    pool.material.pbr.emissiveIntensity = L.pool.glow * reach * reach * burn * (0.9 + 0.2 * Math.random())
    pool.material.pbr.albedoColor = Color4.create(FIRE.r, FIRE.g, FIRE.b, reach * burn)
  }

  // The dust: from `dust.from` metres down, more of it in two steps; none once the engines are cut.
  if (burn >= 1 && at.y < L.dust.from) {
    const stage = at.y < L.dust.from / 5 ? 2 : at.y < L.dust.from / 2 ? 1 : 0
    if (play.dust === null) play.dust = dust(L.dust.rates[stage], 0)
    else if (stage !== play.stage) ParticleSystem.getMutable(play.dust).rate = L.dust.rates[stage]
    play.stage = stage
  } else if (burn < 1 && play.dust !== null && play.stage !== -1) {
    ParticleSystem.getMutable(play.dust).active = false
    play.stage = -1
  }

  // The picture trembles with the engines, more as they near; the touch jolts it once.
  if (landed && !play.touched) {
    play.touched = true
    play.burst = dust(0, L.dust.burst)
    shakeCutscene(L.shake.touch, L.shake.touchMs)
  } else if (!landed) {
    const close = (1 - at.y / L.from) ** 2
    shakeCutscene(L.shake.far + (L.shake.near - L.shake.far) * close, 250)
  }
}

// The ship at rest on its pad, its engines cold, nothing left of the landing.
function park(): void {
  if (!ship) return
  const root = Transform.getMutable(ship.root)
  root.position = PARKED_AT
  root.rotation = PARKED_HEADING
  root.scale = PARKED_SIZE
  Transform.getMutable(ship.body).position = Vector3.Zero()
  for (const burner of ship.burners) {
    Transform.getMutable(burner.flame).scale = Vector3.Zero()
    Transform.getMutable(burner.glare).scale = Vector3.Zero()
  }
  LightSource.getMutable(ship.light).active = false
  Transform.getMutable(ship.pool).scale = Vector3.Zero()
  if (!play) return
  for (const entity of [play.dust, play.burst, play.sound]) if (entity !== null) engine.removeEntity(entity)
  play = null
  duckMusic(1)
}

// The landing starts with the cutscene of that name and lives as long as it does (a skip parks the ship at once).
export function startLanding(cutscene: string): void {
  if (!ship || play) return
  const sound = engine.addEntity()
  Transform.create(sound, { parent: engine.CameraEntity })
  AudioSource.create(sound, { audioClipUrl: LANDING.sound, playing: true, loop: false, volume: LANDING.volume, global: true })
  for (const burner of ship.burners) Material.setPbrMaterial(burner.glare, lit(LANDING.glare.texture, FIRE, LANDING.glare.glow))
  play = { cutscene, dust: null, stage: -1, burst: null, sound, touched: false, cooled: false }
  duckMusic(LANDING.musicDuck)
  animate(0)
}

export function landingSystem(): void {
  if (!play) return
  const cutscene = getCutscene()
  if (!cutscene || cutscene.name !== play.cutscene) {
    park()
    return
  }
  animate(cutscene.seconds)
}
