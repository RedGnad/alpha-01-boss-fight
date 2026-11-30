import { engine, Entity, MainCamera } from '@dcl/sdk/ecs'

// Giving the view back to the player. A released scene camera is kept REMOVE_AFTER_MS before its entity goes: the
// Explorer glides back from it to its own camera, and an entity removed at once drops its camera to the scene's origin,
// outside the base, so the glide started from there (founder, 30 Nov, of a capsule entered from the shoulder view: "elle
// part d'un endroit carrément hors de la base pour revenir au lobby"; unity-explorer, VirtualCameraSystem: the camera
// goes back to its pool with its entity; camera-control skill: remove it about a second later). Filmed that day as "a
// frame of the base's outside" after the switch and the end scene: every camera of the game was removed on the next
// frame, but the cutscenes' (cutscene.ts).

const REMOVE_AFTER_MS = 1500
const retired: { entity: Entity; at: number }[] = []

// Release with undefined, before removing the camera entity (docs: camera), and only when this camera is still
// the active one: another shot may have taken over since.
export function releaseCamera(camera: Entity): void {
  const mainCamera = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (mainCamera && mainCamera.virtualCameraEntity === camera) mainCamera.virtualCameraEntity = undefined
}

// Releases a camera and removes it later, with what it looks at (`others`).
export function retireCamera(camera: Entity, ...others: Entity[]): void {
  releaseCamera(camera)
  const at = Date.now() + REMOVE_AFTER_MS
  for (const entity of [camera, ...others]) retired.push({ entity, at })
}

export function retiredCamerasSystem(): void {
  const now = Date.now()
  while (retired.length > 0 && now >= retired[0].at) engine.removeEntity(retired.shift()!.entity)
}
