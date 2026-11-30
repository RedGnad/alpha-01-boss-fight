import {
  ColliderLayer,
  engine,
  Entity,
  MainCamera,
  PointerLock,
  PrimaryPointerInfo,
  raycastSystem,
  RaycastQueryType,
  Transform,
  VirtualCamera
} from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { BOUNDS_MARGIN, HIT_FEEL } from '../shared/config'
import { clampToShip } from '../shared/ship-layout'

// A third-person camera steered with the mouse, for the Shooter's over-the-shoulder aim and the bigger boss
// (docs/state.md, pages 2 and 3). A virtual camera follows the avatar; yaw and pitch come from the mouse
// movement, which keeps reporting while the cursor is locked (docs: interactivity/mouse-movement;
// 3d-content-essentials/camera, VirtualCamera). On a touch screen the mouse movement is always 0, so the yaw
// follows the avatar's own heading instead: the camera still works there, without free aim.

export type RigOptions = {
  // Offset from the pivot, in the camera's own frame: right, up, back.
  right: number
  up: number
  back: number
  // Pivot height above the avatar's feet.
  pivotHeight: number
  fov: number
  startPitch: number
}

const SENSITIVITY = 0.15

// A virtual camera ignores colliders (docs: 3d-content-essentials/camera). Each frame one ray from the pivot
// toward the wanted camera spot finds the first wall or the ceiling, and the camera stops just before it
// (docs: interactivity/raycasting).
const WALL_MARGIN = 0.35

// Release with undefined, before removing the camera entity (docs: camera), and only when this camera is still
// the active one: another shot may have taken over since.
export function releaseCamera(camera: Entity): void {
  const mainCamera = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (mainCamera && mainCamera.virtualCameraEntity === camera) mainCamera.virtualCameraEntity = undefined
}

type Rig = { camera: Entity; probe: Entity; yaw: number; pitch: number; options: RigOptions; clearance: number }

// Turns the steered camera, if there is one, to a heading in degrees (entrance-camera.ts, as its cutscene ends).
export function aimRig(yaw: number): void {
  if (rig) rig.yaw = yaw
}

let rig: Rig | null = null
let cameraToRemove: Entity | null = null
// The camera's kick and shake (HIT_FEEL), in degrees: on the picture only, the aim does not move (getAimRay).
let kick = 0
let shake = 0
let shakePitch = 0
let shakeYaw = 0

// A round leaves the gun (`pitchDeg` up) or a blow lands (`shakeDeg`). Nothing without a steered camera.
export function kickRig(pitchDeg: number, shakeDeg = 0): void {
  if (!rig) return
  kick = Math.max(kick, pitchDeg)
  shake = Math.max(shake, shakeDeg)
}

function playerYaw(): number {
  const rotation = Transform.getOrNull(engine.PlayerEntity)?.rotation
  if (!rotation) return 0
  const forward = Vector3.rotate(Vector3.Forward(), rotation)
  return (Math.atan2(forward.x, forward.z) * 180) / Math.PI
}

export function isRigActive(): boolean {
  return rig !== null
}

export function startRig(options: RigOptions): void {
  if (rig) stopRig()
  const camera = engine.addEntity()
  Transform.create(camera, {})
  VirtualCamera.create(camera, { fov: options.fov, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0.3) } })
  const probe = engine.addEntity()
  Transform.create(probe, {})
  rig = { camera, probe, yaw: playerYaw(), pitch: options.startPitch, options, clearance: Infinity }
  updateCamera(rig)
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: true })
}

export function stopRig(): void {
  if (!rig) return
  releaseCamera(rig.camera)
  cameraToRemove = rig.camera
  engine.removeEntity(rig.probe)
  rig = null
}

function rotationOf(current: Rig): Quaternion {
  return Quaternion.fromEulerDegrees(current.pitch, current.yaw, 0)
}

function pivotOf(current: Rig): Vector3 {
  const feet = Transform.getOrNull(engine.PlayerEntity)?.position ?? Vector3.Zero()
  return Vector3.create(feet.x, feet.y + current.options.pivotHeight, feet.z)
}

// Inside the hull (a square in the square ship, a circle in the round one).
function clampInside(position: Vector3): Vector3 {
  const inside = clampToShip(position.x, position.z, BOUNDS_MARGIN)
  return Vector3.create(inside.x, Math.max(0.3, position.y), inside.z)
}

function updateCamera(current: Rig): void {
  const rotation = rotationOf(current)
  const offset = Vector3.rotate(Vector3.create(current.options.right, current.options.up, -current.options.back), rotation)
  const pivot = pivotOf(current)
  const wanted = Vector3.length(offset)
  const distance = Math.min(wanted, Math.max(0.5, current.clearance - WALL_MARGIN))
  const transform = Transform.getMutable(current.camera)
  transform.position = clampInside(Vector3.add(pivot, Vector3.scale(Vector3.normalize(offset), distance)))
  transform.rotation = kick > 0 || shake > 0 ? Quaternion.fromEulerDegrees(current.pitch - kick + shakePitch, current.yaw + shakeYaw, 0) : rotation

  // Look for the first wall between the pivot and the wanted spot; the answer arrives next frame.
  Transform.getMutable(current.probe).position = pivot
  const probeRig = current
  raycastSystem.registerGlobalDirectionRaycast(
    {
      entity: current.probe,
      opts: { direction: Vector3.normalize(offset), maxDistance: wanted, queryType: RaycastQueryType.RQT_HIT_FIRST, collisionMask: ColliderLayer.CL_PHYSICS }
    },
    (result) => {
      if (rig !== probeRig) return
      probeRig.clearance = result.hits.length > 0 && result.hits[0].length !== undefined ? result.hits[0].length : Infinity
    }
  )
}

// The aim: where the camera looks from, and which way. The reticle sits at the screen centre.
export function getAimRay(): { origin: Vector3; direction: Vector3 } | null {
  if (!rig) return null
  return { origin: Transform.get(rig.camera).position, direction: Vector3.rotate(Vector3.Forward(), rotationOf(rig)) }
}

export function getRigYaw(): number | null {
  return rig ? rig.yaw : null
}

function turnToward(from: number, to: number, ratio: number): number {
  const diff = ((to - from + 540) % 360) - 180
  return from + diff * ratio
}

export function shoulderCameraSystem(dt: number): void {
  if (cameraToRemove !== null) {
    engine.removeEntity(cameraToRemove)
    cameraToRemove = null
  }
  if (!rig) {
    kick = 0
    shake = 0
    return
  }
  kick = kick > 0.01 ? kick * Math.exp(-dt * HIT_FEEL.kickRecover) : 0
  shake = shake > 0.01 ? shake * Math.exp(-dt * HIT_FEEL.shakeRecover) : 0
  shakePitch = (Math.random() * 2 - 1) * shake
  shakeYaw = (Math.random() * 2 - 1) * shake
  const locked = PointerLock.getOrNull(engine.CameraEntity)?.isPointerLocked ?? false
  const delta = PrimaryPointerInfo.getOrNull(engine.RootEntity)?.screenDelta
  if (locked && delta && (delta.x !== 0 || delta.y !== 0)) {
    rig.yaw = (rig.yaw + delta.x * SENSITIVITY) % 360
    rig.pitch = Math.max(-60, Math.min(70, rig.pitch + delta.y * SENSITIVITY))
  } else if (!locked) {
    // No mouse aim (touch screen, or the cursor freed with Esc): the camera follows the body's heading.
    rig.yaw = turnToward(rig.yaw, playerYaw(), Math.min(1, dt * 5))
  }
  updateCamera(rig)
}
