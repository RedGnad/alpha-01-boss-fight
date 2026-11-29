import {
  Animator,
  AvatarAnchorPointType,
  AvatarAttach,
  Billboard,
  BillboardMode,
  engine,
  Entity,
  GltfContainer,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { CLASS_INFO } from '../shared/classes'
import { HELMET_FOLD } from '../shared/config'

// The suit's helmet in plates, hung on an avatar's head (HELMET_FOLD in config.ts; the model and its clips:
// tools/wearables/build-helmet-attach.py). AvatarAttach with the head's anchor gives the entity the head bone's own
// place and turn every frame, on a player (their address) or on a copy the scene made (its AvatarShape's id), and
// the Explorer keeps the entity out of sight until that avatar is there (unity-explorer, AvatarAttachHandlerSystem).
// The model hangs under it at the helmet's centre. With no clip playing its plates are gone; `Closed` holds the
// helmet closed, `Assemble` builds it and ends closed, `Open` folds it away and ends gone.
// A helmet hung before its moment is kept at no size until showHelmet: as it loaded, the Explorer drew it whole for
// a moment, before any clip (founder, 26 Nov: "le casque apparaît en entier, pendant une fraction de seconde, quand
// on rentre dans une capsule, avant de disparaître et de faire l'animation").

export type FoldHelmet = { anchor: Entity; model: Entity }
export type FoldClip = 'Closed' | 'Assemble' | 'Open'

const CLIPS: FoldClip[] = ['Closed', 'Assemble', 'Open']

// A helmet on that avatar's head, closed or not there yet. Null: no helmet for that class.
export function attachHelmet(avatarId: string, classId: number, closed: boolean): FoldHelmet | null {
  const src = HELMET_FOLD.models[classId]
  if (!src) return null
  const anchor = engine.addEntity()
  Transform.create(anchor, {})
  AvatarAttach.create(anchor, { avatarId, anchorPointId: AvatarAnchorPointType.AAPT_HEAD })
  const model = engine.addEntity()
  const at = HELMET_FOLD.centre
  Transform.create(model, { parent: anchor, position: Vector3.create(at.x, at.y, at.z), scale: closed ? Vector3.One() : Vector3.Zero() })
  // Nothing of it stops a hero or a click.
  GltfContainer.create(model, { src, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  Animator.create(model, {
    states: CLIPS.map((clip) => ({ clip, playing: closed && clip === 'Closed', loop: clip === 'Closed', speed: 1, weight: 1, shouldReset: true }))
  })
  return { anchor, model }
}

// `Assemble` and `Open` play once and hold their last frame.
export function playHelmet(helmet: FoldHelmet, clip: FoldClip): void {
  Animator.playSingleAnimation(helmet.model, clip, true)
}

// A helmet hung out of sight, at its size from now on.
export function showHelmet(helmet: FoldHelmet): void {
  Transform.getMutable(helmet.model).scale = Vector3.One()
}

export function removeHelmet(helmet: FoldHelmet): void {
  engine.removeEntity(helmet.model)
  engine.removeEntity(helmet.anchor)
}

// The suit comes online: a ring of the class's light runs out from the helmet, HELMET_FOLD.pulse (metres across, from
// and to, and its time). It marks the moment the model gives way to the suit's own helmet, so the eye is on the
// light when the surface under it changes hands.
type Pulse = { anchor: Entity; ring: Entity; at: number }
const pulses: Pulse[] = []

export function pulseHelmet(avatarId: string, classId: number): void {
  const color = CLASS_INFO[classId]?.color
  if (!color) return
  const anchor = engine.addEntity()
  Transform.create(anchor, {})
  AvatarAttach.create(anchor, { avatarId, anchorPointId: AvatarAnchorPointType.AAPT_HEAD })
  const ring = engine.addEntity()
  const at = HELMET_FOLD.centre
  Transform.create(ring, { parent: anchor, position: Vector3.create(at.x, at.y, at.z), scale: Vector3.Zero() })
  MeshRenderer.setPlane(ring)
  Billboard.create(ring, { billboardMode: BillboardMode.BM_ALL })
  const tint = Color3.create(color.r, color.g, color.b)
  Material.setPbrMaterial(ring, {
    texture: Material.Texture.Common({ src: HELMET_FOLD.pulse.texture }),
    emissiveTexture: Material.Texture.Common({ src: HELMET_FOLD.pulse.texture }),
    albedoColor: Color4.create(color.r, color.g, color.b, 1),
    emissiveColor: tint,
    emissiveIntensity: 3,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
  pulses.push({ anchor, ring, at: Date.now() })
}

export function helmetPulseSystem(): void {
  const now = Date.now()
  for (let i = pulses.length - 1; i >= 0; i--) {
    const pulse = pulses[i]
    const t = (now - pulse.at) / HELMET_FOLD.pulse.ms
    if (t >= 1) {
      engine.removeEntity(pulse.ring)
      engine.removeEntity(pulse.anchor)
      pulses.splice(i, 1)
      continue
    }
    // Fast out, then slowing; it thins to nothing as it goes.
    const eased = 1 - (1 - t) * (1 - t)
    const size = HELMET_FOLD.pulse.from + (HELMET_FOLD.pulse.to - HELMET_FOLD.pulse.from) * eased
    Transform.getMutable(pulse.ring).scale = Vector3.create(size, size, 1)
    const material = Material.getMutableOrNull(pulse.ring)
    if (material?.material?.$case === 'pbr') material.material.pbr.emissiveIntensity = 3 * (1 - t)
  }
}
