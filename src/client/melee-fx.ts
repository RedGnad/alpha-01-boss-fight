import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { SLASH_FX } from '../shared/config'

// The Bulwark's blows (SLASH_FX in config.ts): a crescent of electric light for the swing and for the last blow, a ring of
// force for the jab. Shown for the player's own swings at the click (hero-attack.ts) and for the other Bulwarks' blows as
// they land (hit-feedback.ts), each on the body it belongs to: `place` is asked every frame, so it follows a body that
// runs. Drawn from a small pool; no collider.

export type Blow = 'swing' | 'jab' | 'heavy'
type Place = () => { at: Vector3; yaw: number } | null
type Shown = { entity: Entity; blow: Blow; side: number; startAt: number; place: Place }

const POOL = 6
const PARKED = Vector3.create(0, -60, 0)
const COLOR = Color3.create(SLASH_FX.color.r, SLASH_FX.color.g, SLASH_FX.color.b)
const free: { slash: Entity[]; ring: Entity[] } = { slash: [], ring: [] }
const shown: Shown[] = []
let side = 1

function material(entity: Entity, src: string, alpha: number): void {
  const picture = Material.Texture.Common({ src })
  Material.setPbrMaterial(entity, {
    texture: picture,
    emissiveTexture: picture,
    albedoColor: Color4.create(COLOR.r, COLOR.g, COLOR.b, alpha),
    emissiveColor: COLOR,
    emissiveIntensity: SLASH_FX.glow * alpha,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
}

function take(kind: 'slash' | 'ring'): Entity | null {
  const pooled = free[kind].pop()
  if (pooled !== undefined) return pooled
  if (shown.length >= POOL) return null
  const entity = engine.addEntity()
  Transform.create(entity, { position: PARKED, scale: Vector3.Zero() })
  MeshRenderer.setPlane(entity)
  return entity
}

// A blow, on the body `place` gives; `late`: ms already gone in its clip (a blow known only as it lands).
export function showBlow(blow: Blow, place: Place, late = 0): void {
  const entity = take(blow === 'jab' ? 'ring' : 'slash')
  if (entity === null) return
  material(entity, blow === 'jab' ? SLASH_FX.ring : SLASH_FX.texture, 1)
  side = -side
  shown.push({ entity, blow, side, startAt: Date.now() + Math.max(0, SLASH_FX[blow].at - late), place })
}

function pose(current: Shown, k: number, at: Vector3, yaw: number): void {
  const transform = Transform.getMutable(current.entity)
  const eased = 1 - (1 - k) * (1 - k)
  const heading = Quaternion.fromEulerDegrees(0, yaw, 0)
  if (current.blow === 'swing') {
    const { size, sweep, height, tilt } = SLASH_FX.swing
    const turn = (eased - 0.5) * sweep * current.side
    // Lying flat, its top ahead of the body, tilted toward the side it comes from.
    transform.rotation = Quaternion.multiply(
      Quaternion.multiply(Quaternion.multiply(heading, Quaternion.fromEulerDegrees(0, turn, 0)), Quaternion.fromEulerDegrees(0, 0, tilt * current.side)),
      Quaternion.fromEulerDegrees(90, 0, 0)
    )
    const across = size * (0.82 + 0.18 * eased)
    transform.scale = Vector3.create(across * current.side, across, 1)
    transform.position = Vector3.create(at.x, at.y + height, at.z)
  } else if (current.blow === 'heavy') {
    const { size, from, to, height } = SLASH_FX.heavy
    const pitch = from + (to - from) * eased
    // Standing in the plane of the blow, its top ahead, coming down.
    transform.rotation = Quaternion.multiply(
      Quaternion.multiply(Quaternion.multiply(heading, Quaternion.fromEulerDegrees(pitch, 0, 0)), Quaternion.fromEulerDegrees(0, 0, 90)),
      Quaternion.fromEulerDegrees(90, 0, 0)
    )
    const across = size * (0.85 + 0.15 * eased)
    transform.scale = Vector3.create(-across, across, 1)
    transform.position = Vector3.create(at.x, at.y + height, at.z)
  } else {
    const { size, reach, height } = SLASH_FX.jab
    const ahead = Vector3.rotate(Vector3.Forward(), heading)
    const gone = 0.7 + (reach - 0.7) * eased
    transform.rotation = heading
    const across = size * (0.25 + 0.75 * eased)
    transform.scale = Vector3.create(across, across, 1)
    transform.position = Vector3.create(at.x + ahead.x * gone, at.y + height, at.z + ahead.z * gone)
  }
}

export function meleeFxSystem(): void {
  const now = Date.now()
  for (let i = shown.length - 1; i >= 0; i--) {
    const current = shown[i]
    if (now < current.startAt) continue
    const k = (now - current.startAt) / SLASH_FX[current.blow].ms
    const body = k < 1 ? current.place() : null
    if (!body) {
      const transform = Transform.getMutable(current.entity)
      transform.position = PARKED
      transform.scale = Vector3.Zero()
      free[current.blow === 'jab' ? 'ring' : 'slash'].push(current.entity)
      shown.splice(i, 1)
      continue
    }
    pose(current, k, body.at, body.yaw)
    // Full light for the first half, then it goes.
    material(current.entity, current.blow === 'jab' ? SLASH_FX.ring : SLASH_FX.texture, k < 0.5 ? 1 : Math.max(0, 2 * (1 - k)))
  }
}
