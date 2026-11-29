import { engine, Entity, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { MimicMode, Phase, RUSH_CAMERA } from '../shared/config'
import { openSpotNear } from '../shared/ship-layout'
import { getComputerMimicPosition } from './computer-mimic'
import { setInputLock } from './input-lock'
import { releaseCamera } from './shoulder-camera'
import { findHeroPosition, getMatchState, getMimic } from './state'

// The switch's rush, seen (founder, 23 Nov: "quand le mimic passe en 2ème phase c'est dur à comprendre... ce serait
// bien que la caméra soit tournée vers lui quand il court vers le joueur qu'il va posséder"): while the mimic runs at
// its host, every player's camera follows it from behind and above, its host ahead of it in the frame, and the player
// is frozen as in the other shots. The possession shot (cinematic.ts) takes over at the contact. The camera keeps to
// open floor behind the mimic (a virtual camera ignores colliders: docs, 3d-content-essentials/camera).

let shot: { camera: Entity } | null = null
let cameraToRemove: Entity | null = null

function end(): void {
  if (!shot) return
  setInputLock('rushShot', false)
  releaseCamera(shot.camera)
  cameraToRemove = shot.camera
  shot = null
}

// Where the camera should stand: behind the mimic, on the side away from its host, and above it.
function spotBehind(mimic: Vector3, host: Vector3 | null): Vector3 {
  const away = host ? Vector3.create(mimic.x - host.x, 0, mimic.z - host.z) : Vector3.create(0, 0, -1)
  const length = Vector3.length(away)
  const way = length > 0.3 ? Vector3.scale(away, 1 / length) : Vector3.create(0, 0, -1)
  const spot = openSpotNear(mimic.x, mimic.z, way.x, way.z, RUSH_CAMERA.back)
  return Vector3.create(spot.x, mimic.y + RUSH_CAMERA.up, spot.z)
}

export function rushCameraSystem(dt: number): void {
  if (cameraToRemove !== null) {
    engine.removeEntity(cameraToRemove)
    cameraToRemove = null
  }
  const mimic = getMimic()
  const at = getComputerMimicPosition()
  const rushing = getMatchState()?.phase === Phase.Switch && mimic?.state.mode === MimicMode.Computer && mimic.state.rushing
  if (!rushing || !at || !mimic) {
    end()
    return
  }
  const host = findHeroPosition(mimic.state.target)
  const wanted = spotBehind(at, host)
  const focus = Vector3.create(at.x, at.y + RUSH_CAMERA.lookUp, at.z)
  if (!shot) {
    const camera = engine.addEntity()
    Transform.create(camera, { position: wanted, rotation: Quaternion.fromLookAt(wanted, focus) })
    VirtualCamera.create(camera, { fov: RUSH_CAMERA.fov, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(RUSH_CAMERA.enterSeconds) } })
    MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
    setInputLock('rushShot', true)
    shot = { camera }
    return
  }
  const transform = Transform.getMutable(shot.camera)
  const position = Vector3.lerp(transform.position, wanted, Math.min(1, dt * RUSH_CAMERA.follow))
  transform.position = position
  transform.rotation = Quaternion.fromLookAt(position, focus)
}
