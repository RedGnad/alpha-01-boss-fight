import { engine, Entity, LightSource, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ENTRANCE_SHOT, HUD_STYLE, Phase } from '../shared/config'
import { isInLobby, REACTOR } from '../shared/ship-layout'
import { getCutscene, shakeCutscene, Shot, startCutscene } from './cutscene'
import { movePlayer } from './ship-space'
import { insistOnPose } from './shooter'
import { aimRig } from './shoulder-camera'
import { getMatchState, getMyPlayer } from './state'

// The mimic's entrance (ENTRANCE_SHOT in config.ts): a cutscene of four shots around the reactor while it comes up,
// with a red light under it, a ring over the deck and a shake when it strikes. Until 27 Nov this was one fixed
// camera 8.5 m away for 4 s (founder: "filmé de loin, le mimic n'est pas impressionnant ni vraiment annoncé de
// manière dramatique"). Players are frozen during the shots, then get the camera back. The body's rise is
// computer-mimic.ts's, the sounds are sounds.ts's, the name on the screen cutscene-ui.tsx's: all on the same clock.

const NAME = 'entrance'
const TINT = Color3.create(HUD_STYLE.colors.mimic.r, HUD_STYLE.colors.mimic.g, HUD_STYLE.colors.mimic.b)

let lastPhase = -1
let light: Entity | null = null
let ring: { entity: Entity; at: number } | null = null
let risen = false
let roared = false
// When to turn the player to the reactor: as the cutscene ends, and once more a moment later.
let faceAt: number[] = []

function shots(): Shot[] {
  const at = (p: { x: number; y: number; z: number }) => ({ x: REACTOR.x + p.x, y: p.y, z: REACTOR.z + p.z })
  return ENTRANCE_SHOT.shots.map((shot) => ({ ...shot, from: at(shot.from), to: at(shot.to), lookFrom: at(shot.lookFrom), lookTo: at(shot.lookTo) }))
}

function clear(): void {
  if (light !== null) engine.removeEntity(light)
  light = null
  if (ring !== null) engine.removeEntity(ring.entity)
  ring = null
}

// The cutscene over, the player looks at what came out of the reactor, wherever they looked before it (founder,
// 30 Nov: "à la fin de la cutscene le perso fait face à la porte derrière je ne sais pas pourquoi"; not reproduced
// in three starts where the player crosses the airlock and waits: the view came back the way it looked before the
// cutscene, so toward the door for whoever had turned round or been moved aboard from the lobby). The avatar and
// the Explorer's own camera by a move to where the player stands (docs: move-player, cameraTarget and avatarTarget),
// the Shooter's steered camera by its heading. A watcher in the lobby is left alone.
function faceTheReactor(): void {
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  const me = getMyPlayer()
  if (!at || !me || me.classId === 0 || me.dead || isInLobby(at.x, at.z)) return
  // A move by the scene can cut the Shooter's held pose: it is asked again right after (shooter.ts).
  insistOnPose()
  const target = Vector3.create(REACTOR.x, 1.5, REACTOR.z)
  aimRig((Math.atan2(REACTOR.x - at.x, REACTOR.z - at.z) * 180) / Math.PI)
  movePlayer({ newRelativePosition: Vector3.create(at.x, at.y, at.z), cameraTarget: target, avatarTarget: target }).catch((error) =>
    console.error('[CLIENT] facing the reactor failed', error)
  )
}

function start(): void {
  clear()
  risen = false
  roared = false
  light = engine.addEntity()
  Transform.create(light, { position: Vector3.create(REACTOR.x, ENTRANCE_SHOT.light.height, REACTOR.z) })
  LightSource.create(light, { type: LightSource.Type.Point({}), color: TINT, intensity: 0, range: ENTRANCE_SHOT.light.range, active: true })
  startCutscene(NAME, shots(), {
    blendIn: 0.5,
    onEnd: () => {
      clear()
      const now = Date.now()
      faceAt = [now, now + 350]
    }
  })
}

// The ring that runs out over the deck when the mimic strikes.
function strike(now: number): void {
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(REACTOR.x, 0.07, REACTOR.z), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(entity)
  Material.setPbrMaterial(entity, {
    texture: Material.Texture.Common({ src: ENTRANCE_SHOT.ring.texture }),
    emissiveTexture: Material.Texture.Common({ src: ENTRANCE_SHOT.ring.texture }),
    albedoColor: Color4.create(TINT.r, TINT.g, TINT.b, 1),
    emissiveColor: TINT,
    emissiveIntensity: 4,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
  ring = { entity, at: now }
}

export function entranceCameraSystem(): void {
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase !== lastPhase) {
    if (phase === Phase.Entrance) start()
    lastPhase = phase
  }
  const now = Date.now()
  while (faceAt.length > 0 && now >= faceAt[0]) {
    faceAt.shift()
    faceTheReactor()
  }
  if (ring !== null) {
    const t = (now - ring.at) / ENTRANCE_SHOT.ring.ms
    if (t >= 1) {
      engine.removeEntity(ring.entity)
      ring = null
    } else {
      const size = ENTRANCE_SHOT.ring.to * (1 - (1 - t) * (1 - t))
      Transform.getMutable(ring.entity).scale = Vector3.create(size, size, 1)
      const material = Material.getMutableOrNull(ring.entity)
      if (material?.material?.$case === 'pbr') material.material.pbr.emissiveIntensity = 4 * (1 - t)
    }
  }
  const cutscene = getCutscene()
  if (!cutscene || cutscene.name !== NAME || light === null) return
  const t = cutscene.seconds
  const lamp = LightSource.getMutable(light)
  if (t < ENTRANCE_SHOT.riseAt) {
    // The reactor's floor glows and stutters before anything shows.
    lamp.intensity = ENTRANCE_SHOT.light.intensity * (t / ENTRANCE_SHOT.riseAt) * (Math.random() < 0.25 ? 0.25 : 1)
  } else if (t < ENTRANCE_SHOT.roarAt) {
    lamp.intensity = ENTRANCE_SHOT.light.intensity
    if (!risen) {
      risen = true
      shakeCutscene(ENTRANCE_SHOT.shake.rise, ENTRANCE_SHOT.riseSeconds * 1000)
    }
  } else {
    if (!roared) {
      roared = true
      shakeCutscene(ENTRANCE_SHOT.shake.roar, 700)
      strike(now)
    }
    const since = (t - ENTRANCE_SHOT.roarAt) * 1000
    const burst = Math.max(0, 1 - since / ENTRANCE_SHOT.light.flashMs)
    lamp.intensity = ENTRANCE_SHOT.light.intensity + (ENTRANCE_SHOT.light.flash - ENTRANCE_SHOT.light.intensity) * burst
  }
}
