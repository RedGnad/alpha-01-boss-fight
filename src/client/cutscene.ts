import { engine, Entity, InputAction, inputSystem, MainCamera, PointerEventType, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { setInputLock } from './input-lock'
import { releaseCamera } from './shoulder-camera'

// A cutscene: a list of shots, each a camera that travels from one place to another while it turns from one point
// to another, cut one after the other (docs: 3d-content-essentials/camera, VirtualCamera + MainCamera; the scene
// drives the camera's Transform every frame, camera-control skill, "a controllable camera"). The player is frozen
// for its length (interactivity/avatars/locomotion, InputModifier) and gets the camera back at the end, or at once
// by a key when the cutscene can be skipped. The HUD draws black bars and the cutscene's own overlay over it
// (cutscene-ui.tsx) from getCutscene().
// A lens is read only when a camera becomes the active one (camera-control skill), so each shot has its own camera.

export type Point3 = { x: number; y: number; z: number }
// `seconds`: the shot's length. `fov`: its lens, degrees. The camera goes `from` -> `to`, looking `lookFrom` ->
// `lookTo`, easing in and out.
export type Shot = { seconds: number; fov: number; from: Point3; to: Point3; lookFrom: Point3; lookTo: Point3 }

type Running = {
  name: string
  shots: Shot[]
  index: number
  startedAt: number
  shotStartedAt: number
  camera: Entity
  skippable: boolean
  onEnd?: () => void
  look?: (seconds: number) => Point3 | null
  eye?: (seconds: number) => Point3 | null
}

// A released camera is removed a second later, so the Explorer can blend back from it (camera-control skill).
const REMOVE_AFTER_MS = 1000
// Every cutscene ends by itself: a shot list's own length, never an event that may not come.
let running: Running | null = null
const stale: { entity: Entity; at: number }[] = []
let shake = { degrees: 0, from: 0, until: 0 }

function vec(p: Point3): Vector3 {
  return Vector3.create(p.x, p.y, p.z)
}

function shotCamera(shot: Shot, blendSeconds: number): Entity {
  const camera = engine.addEntity()
  const at = vec(shot.from)
  Transform.create(camera, { position: at, rotation: Quaternion.fromLookAt(at, vec(shot.lookFrom)) })
  VirtualCamera.create(camera, { fov: shot.fov, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(blendSeconds) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  return camera
}

// A camera put in place ahead of a cutscene, behind a black screen (arrival.ts): the Explorer goes on showing the
// player's own camera for a frame or more after a virtual camera is named (filmed at 20 frames a second, 28 Nov:
// one frame of the lobby in full light between the black and the first shot, four starts out of four). The
// cutscene started next takes this camera for its first shot (`camera`), so nothing switches as the picture opens.
export function aimCamera(shot: Shot): Entity {
  return shotCamera(shot, 0)
}

// `blendIn`: seconds the view takes to reach the first shot (0: a cut). `skippable`: E, Space or a click ends it.
// `look` and `eye`: where the camera looks and where it stands at that second of the cutscene, in place of the shot's
// own points, to follow a thing that moves (null: the shot's own).
export function startCutscene(
  name: string,
  shots: Shot[],
  options: {
    blendIn?: number
    skippable?: boolean
    onEnd?: () => void
    look?: (seconds: number) => Point3 | null
    eye?: (seconds: number) => Point3 | null
    camera?: Entity
  } = {}
): void {
  if (running) endCutscene()
  if (shots.length === 0) return
  const now = Date.now()
  setInputLock(`cutscene:${name}`, true)
  running = { name, shots, index: 0, startedAt: now, shotStartedAt: now, camera: options.camera ?? shotCamera(shots[0], options.blendIn ?? 0), skippable: options.skippable === true, onEnd: options.onEnd, look: options.look, eye: options.eye }
}

export function endCutscene(): void {
  if (!running) return
  const ended = running
  running = null
  setInputLock(`cutscene:${ended.name}`, false)
  releaseCamera(ended.camera)
  stale.push({ entity: ended.camera, at: Date.now() + REMOVE_AFTER_MS })
  shake = { degrees: 0, from: 0, until: 0 }
  if (ended.onEnd) ended.onEnd()
}

// The running cutscene: its name, the seconds since it started and its whole length.
export function getCutscene(): { name: string; seconds: number; total: number; skippable: boolean } | null {
  if (!running) return null
  return { name: running.name, seconds: (Date.now() - running.startedAt) / 1000, total: running.shots.reduce((sum, shot) => sum + shot.seconds, 0), skippable: running.skippable }
}

// The picture trembles, `degrees` at most, dying out over `ms`.
export function shakeCutscene(degrees: number, ms: number): void {
  const now = Date.now()
  shake = { degrees, from: now, until: now + ms }
}

function eased(t: number): number {
  return t * t * (3 - 2 * t)
}

export function cutsceneSystem(): void {
  const now = Date.now()
  for (let i = stale.length - 1; i >= 0; i--) {
    if (now < stale[i].at) continue
    engine.removeEntity(stale[i].entity)
    stale.splice(i, 1)
  }
  if (!running) return
  if (running.skippable && now - running.startedAt > 600) {
    const pressed =
      inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN) ||
      inputSystem.isTriggered(InputAction.IA_JUMP, PointerEventType.PET_DOWN) ||
      inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)
    if (pressed) {
      endCutscene()
      return
    }
  }
  let shot = running.shots[running.index]
  while (now - running.shotStartedAt >= shot.seconds * 1000) {
    if (running.index === running.shots.length - 1) {
      endCutscene()
      return
    }
    // The next shot: a cut to its own camera.
    running.shotStartedAt += shot.seconds * 1000
    running.index += 1
    shot = running.shots[running.index]
    stale.push({ entity: running.camera, at: now + REMOVE_AFTER_MS })
    running.camera = shotCamera(shot, 0)
  }
  const t = eased(Math.min(1, (now - running.shotStartedAt) / (shot.seconds * 1000)))
  const clock = (now - running.startedAt) / 1000
  const stood = running.eye ? running.eye(clock) : null
  const at = stood ? vec(stood) : Vector3.lerp(vec(shot.from), vec(shot.to), t)
  let look = Vector3.lerp(vec(shot.lookFrom), vec(shot.lookTo), t)
  const followed = running.look ? running.look(clock) : null
  if (followed) look = vec(followed)
  if (now < shake.until) {
    const left = (shake.until - now) / (shake.until - shake.from)
    const reach = Vector3.distance(at, look) * Math.tan((shake.degrees * left * Math.PI) / 180)
    look = Vector3.create(look.x + (Math.random() * 2 - 1) * reach, look.y + (Math.random() * 2 - 1) * reach, look.z + (Math.random() * 2 - 1) * reach)
  }
  const transform = Transform.getMutable(running.camera)
  transform.position = at
  transform.rotation = Quaternion.fromLookAt(at, look)
}
