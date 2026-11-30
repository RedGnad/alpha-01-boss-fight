import { engine, Entity, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { setInputLock } from './input-lock'
import { releaseCamera } from './shoulder-camera'
import { BOUNDS_MARGIN, POSSESSION_FX, SWITCH_SECONDS } from '../shared/config'
import { clampToShip, openSpotNear } from '../shared/ship-layout'
import { playPossession, releasePose } from './emotes'
import { getPossession, Possession } from './possession-fx'
import { getMyAddress } from './state'

// The switch camera on the possession (possession-fx.ts), for SWITCH_SECONDS from the contact, then control goes back
// to the player (docs: 3d-content-essentials/camera, VirtualCamera + MainCamera; freezing during the shot:
// interactivity/avatars/locomotion, InputModifier). The scene drives the virtual camera's Transform every frame
// (camera-control skill: a controllable camera): it cuts in close on the impact, drifts back through the grip, then
// pulls back and up to frame the boss bursting out, with a shake at the impact and at the burst.
// A player host is filmed from the front. A computer ally (the solo draw, 20 Nov): from beyond the ally, on the far
// side from the player, so the player's own avatar never stands between the camera and the possession.
// The drawn player plays the possession on their whole body, frozen so nothing interrupts it (docs:
// interactivity/avatars/avatar-animations, "freeze the avatar with Input Modifiers for the duration of the avatar
// animation").

const CAM = POSSESSION_FX.camera
// A possession seen this late (a slow load) is not filmed.
const MAX_LATE_MS = 1000

type Shot = {
  camera: Entity
  possession: Possession
  endsAt: number
  possessed: boolean
  // The way from the host to the camera, and how far the camera can go that way before a wall.
  way: Vector3
  near: number
  far: number
}

let lastPossessionId = 0
let shot: Shot | null = null
let cameraToRemove: Entity | null = null

// Inside the hull (a square in the square ship, a circle in the round one).
function clampInsideScene(position: Vector3): Vector3 {
  const inside = clampToShip(position.x, position.z, BOUNDS_MARGIN)
  return Vector3.create(inside.x, Math.max(BOUNDS_MARGIN, position.y), inside.z)
}

function smooth(x: number): number {
  const k = x < 0 ? 0 : x > 1 ? 1 : x
  return k * k * (3 - 2 * k)
}

// The camera at `t` seconds from the contact: its position and the point it looks at.
function poseAt(current: Shot, t: number): { position: Vector3; rotation: Quaternion } {
  const origin = current.possession.origin
  const drift = Math.min(1, t / CAM.pullFrom)
  const pull = smooth((t - CAM.pullFrom) / (POSSESSION_FX.revealAt + 0.35 - CAM.pullFrom))
  const amount = CAM.drift * drift * (1 - pull) + pull
  const distance = current.near + (current.far - current.near) * amount
  const height = CAM.nearHeight + (CAM.farHeight - CAM.nearHeight) * amount
  const sinceReveal = t - POSSESSION_FX.revealAt
  const shake =
    CAM.shake * Math.max(0, 1 - t / CAM.shakeSeconds) +
    (sinceReveal >= 0 ? CAM.shake * 1.6 * Math.max(0, 1 - sinceReveal / CAM.shakeSeconds) : 0) +
    // The new boss's roar (POSSESSION_FX.reveal).
    (sinceReveal >= POSSESSION_FX.reveal.roarAt ? CAM.shake * 2.2 * Math.max(0, 1 - (sinceReveal - POSSESSION_FX.reveal.roarAt) / 0.45) : 0)
  const position = clampInsideScene(
    Vector3.create(
      origin.x + current.way.x * distance + Math.sin(t * 91) * shake,
      origin.y + height + Math.sin(t * 77 + 1) * shake,
      origin.z + current.way.z * distance
    )
  )
  const focus = Vector3.create(origin.x, origin.y + CAM.focusFrom + (CAM.focusTo - CAM.focusFrom) * pull, origin.z)
  return { position, rotation: Quaternion.fromLookAt(position, focus) }
}

function startShot(possession: Possession): void {
  const origin = possession.origin
  let preferred = possession.facing
  if (possession.host.startsWith('bot:')) {
    const me = Transform.getOrNull(engine.PlayerEntity)?.position
    const away = me ? Vector3.create(origin.x - me.x, 0, origin.z - me.z) : Vector3.Zero()
    if (Vector3.length(away) > 0.5) preferred = Vector3.normalize(away)
  }
  // The furthest open spot that way sets the line the camera moves along (a virtual camera ignores colliders).
  const spot = openSpotNear(origin.x, origin.z, preferred.x, preferred.z, CAM.far)
  const offset = Vector3.create(spot.x - origin.x, 0, spot.z - origin.z)
  const room = Vector3.length(offset)
  const way = room > 0.3 ? Vector3.scale(offset, 1 / room) : preferred
  const far = Math.max(1.2, room)
  const near = Math.min(CAM.near, far)

  const camera = engine.addEntity()
  const possessed = possession.host === getMyAddress()
  const current: Shot = { camera, possession, endsAt: possession.startedAt + SWITCH_SECONDS * 1000, possessed, way, near, far }
  const pose = poseAt(current, (Date.now() - possession.startedAt) / 1000)
  Transform.create(camera, { position: pose.position, rotation: pose.rotation })
  VirtualCamera.create(camera, { fov: CAM.fov, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(CAM.enterSeconds) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  setInputLock('switchShot', true)
  if (possessed) playPossession()
  shot = current
  console.log(`[CLIENT] switch camera on ${possession.host}`)
}

function endShot(current: Shot): void {
  if (current.possessed) releasePose()
  setInputLock('switchShot', false)
  releaseCamera(current.camera)
  cameraToRemove = current.camera
  shot = null
}

export function cinematicSystem(): void {
  if (cameraToRemove !== null) {
    engine.removeEntity(cameraToRemove)
    cameraToRemove = null
  }

  if (shot) {
    const now = Date.now()
    if (now >= shot.endsAt) {
      endShot(shot)
      return
    }
    const pose = poseAt(shot, (now - shot.possession.startedAt) / 1000)
    const transform = Transform.getMutable(shot.camera)
    transform.position = pose.position
    transform.rotation = pose.rotation
    return
  }

  const possession = getPossession()
  if (!possession || possession.id === lastPossessionId) return
  lastPossessionId = possession.id
  if (Date.now() - possession.startedAt > MAX_LATE_MS) return
  startShot(possession)
}
