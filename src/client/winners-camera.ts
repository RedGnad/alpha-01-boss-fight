import { engine, Entity, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { setInputLock } from './input-lock'
import { releaseCamera } from './shoulder-camera'
import { BOUNDS_MARGIN, Phase, Result, WINNERS_CAMERA_SECONDS } from '../shared/config'
import { clampToShip, openSpotNear } from '../shared/ship-layout'
import { isEndCinematicRunning } from './end-cinematic'
import { findPlayerEntity, getMatchState, getPlayers } from './state'

// The winners' camera at the end screen (docs/state.md, page 4): a short shot on the boss when it won,
// on a standing hero when the heroes won (docs: 3d-content-essentials/camera). No shot when nobody can be shown.

let lastPhase = -1
let shot: { camera: Entity; endsAt: number } | null = null
let cameraToRemove: Entity | null = null

function winnerAddress(): string {
  const match = getMatchState()
  if (!match) return ''
  if (match.result === Result.Mimic) return match.bossAddress
  const standing = getPlayers().find((p) => p.classId !== 0 && !p.downed && !p.dead && p.address !== match.bossAddress && !p.isBot)
  return standing ? standing.address : ''
}

function start(): void {
  const address = winnerAddress()
  const entity = address ? findPlayerEntity(address) : null
  const transform = entity !== null ? Transform.getOrNull(entity) : null
  if (!transform) return
  const target = transform.position
  // In front of the winner, on their side of the walls (a virtual camera ignores colliders).
  const forward = Vector3.rotate(Vector3.Forward(), transform.rotation)
  const spot = openSpotNear(target.x, target.z, forward.x, forward.z, 4)
  const inside = clampToShip(spot.x, spot.z, BOUNDS_MARGIN)
  const position = Vector3.create(inside.x, target.y + 2, inside.z)
  const camera = engine.addEntity()
  Transform.create(camera, { position, rotation: Quaternion.fromLookAt(position, Vector3.add(target, Vector3.create(0, 1.2, 0))) })
  VirtualCamera.create(camera, { fov: 50, lookAtEntity: entity ?? undefined, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0.8) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  setInputLock('winnersShot', true)
  shot = { camera, endsAt: Date.now() + WINNERS_CAMERA_SECONDS * 1000 }
}

function end(): void {
  if (!shot) return
  setInputLock('winnersShot', false)
  releaseCamera(shot.camera)
  cameraToRemove = shot.camera
  shot = null
}

export function winnersCameraSystem(): void {
  if (cameraToRemove !== null) {
    engine.removeEntity(cameraToRemove)
    cameraToRemove = null
  }
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase !== lastPhase) {
    // The end screen's cinematic films the end when it could be staged (end-cinematic.ts).
    if (phase === Phase.End && !shot && !isEndCinematicRunning()) start()
    lastPhase = phase
  }
  if (shot && (Date.now() >= shot.endsAt || phase !== Phase.End)) end()
}
