import {
  AvatarAnchorPointType,
  AvatarAttach,
  AvatarShape,
  EasingFunction,
  engine,
  Entity,
  LightSource,
  MainCamera,
  Material,
  MeshRenderer,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  Transform,
  Tween,
  VirtualCamera
} from '@dcl/sdk/ecs'
import { classOf, suitOpenFor, uniformFor } from './class-uniform'
import { attachHelmet, playHelmet } from './helmet-fold'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { BotBody } from '../shared/components'
import { BASE_WEARABLE_URN, BOSS_SCALE, BOTS, END_CINEMATIC, END_SECONDS, HELMET_FOLD, MIMIC_HOME, MimicMode, Phase, Result } from '../shared/config'
import { floorHeight, freeDistance, SPAWN } from '../shared/ship-layout'
import { setInputLock } from './input-lock'
import { burstMimicDeath, getDeathShake, mimicDeathSystem, startMimicDeath, stopMimicDeath } from './death-fx'
import { animateMimicVisual, buildMimicVisual, destroyMimicVisual, flashMimicVisual, joltMimicVisual, MimicVisual } from './mimic-visual'
import { releaseCamera } from './shoulder-camera'
import { playSfx, SFX } from './sounds'
import { findPlayerEntity, getDrawResult, getMatchState, getMimic, getPlayers } from './state'
import { shipEntities, movePlayer } from './ship-space'

// The end screen's cinematics (founder, 24 Nov 2026), played where the mimic stands at the end, dead or alive ("la ou
// le mimic est mort ou vivant a la fin de partie si c'est possible"; where no camera spot is free of walls around it,
// the reactor's centre instead):
// - the heroes win: the mimic shakes and bursts; the hero it held comes back, crouched, and gets up; the others walk
//   to him and put a hand on his shoulder ("tout le monde lui touche l'epaule car il est sauve");
// - the mimic wins: the hero it holds rises out of its top, still in it up to the pelvis, hanging in the air, arms
//   spread, fingers hooked, two glowing red eyes.
// The cast are AvatarShape copies of the heroes (their look from their profile, the computer allies' from their own
// AvatarShape), the clips are tools/emotes/build-end-cinematic.py's; the real avatars are hidden meanwhile
// (boss-avatar.ts asks getCinematicCast). Every client stages the same shot from the same synced state.
// The cast wear their class's suit with the helmet off, and over it the helmet in plates hung on their head, closed
// at first, then folding away (helmet-fold.ts, HELMET_FOLD in config.ts; founder, 26 Nov: "on verrait d'abord le ou
// les persos avec le casque puis il se déplie pour montrer les têtes"): the others' as they watch the mimic burst,
// the saved hero's as he gets up, the kept hero's as he rises out of the mimic.

// A hero as they are out of the team's suit: their own wearables, and the class they played.
type Look = { classId: number; bodyShape: string; wearables: string[]; emotes: string[]; skinColor?: Color3; hairColor?: Color3; eyeColor?: Color3 }
type Member = { entity: Entity; id: string; shown: boolean; look: Look }
type Stage = {
  startedAt: number
  heroesWon: boolean
  at: Vector3
  yaw: number
  root: Entity
  camera: Entity
  lookAt: Entity
  mimic: MimicVisual | null
  mimicRoot: Entity | null
  saved: Member | null
  friends: { member: Member; spot: Vector3; clip: string }[]
  extras: Member[]
  villain: Member | null
  // The risen hero's head (an anchor on its bone), watched until it holds still: then `light` runs, once.
  head: { anchor: Entity; rootY: number; last: Vector3 | null; stillSince: number; light: () => void } | null
  eyes: Entity[]
  fx: Entity[]
  // Timed steps not done yet.
  steps: { at: number; run: () => void }[]
  // Copies replaced by another (swap), removed a moment later.
  retired: Member[]
  // The player stands by the stage, not in the lobby yet.
  away: boolean
}

let stage: Stage | null = null
let lastPhase = -1
// Where the mimic was last seen during the fight: the stage of the end.
let lastMimicAt: Vector3 | null = null
let lastMimicScale = BOSS_SCALE
let cameraToRemove: Entity | null = null
let castCount = 0
// Each hero's look, kept through the fight: a computer ally taken by the mimic loses its body at the possession, and a
// player may leave before the end.
const looks = new Map<string, Look>()
// The hero the mimic took at the switch: a player (the match's boss) or a computer ally (only the draw names it).
let heldAddress = ''

export function isEndCinematicRunning(): boolean {
  return stage !== null
}

// Where the boss's red light stands in the end scene it has won, or null (boss-light.ts): before the body, toward the
// camera, so it lights what the camera sees of it (under the body it showed as a few red glints).
export function getBossVictorySpot(): { x: number; z: number } | null {
  if (!stage || stage.heroesWon) return null
  const ahead = rotateY(stage.yaw, 0, END_CINEMATIC.redAhead)
  return { x: stage.at.x + ahead.x, z: stage.at.z + ahead.z }
}

// How black the screen is as the end scene opens (END_CINEMATIC.fade), 0 to 1.
export function getEndFade(): number {
  if (!stage) return 0
  const { hold, seconds } = END_CINEMATIC.fade
  return Math.max(0, Math.min(1, 1 - ((Date.now() - stage.startedAt) / 1000 - hold) / seconds))
}

// The AvatarShape ids to keep visible while the cinematic runs (everyone else is hidden), or null when it does not.
export function getCinematicCast(): string[] | null {
  if (!stage) return null
  const shown: string[] = []
  for (const member of allMembers(stage)) if (member.shown) shown.push(member.id)
  return shown
}

function allMembers(current: Stage): Member[] {
  const members: Member[] = []
  if (current.saved) members.push(current.saved)
  if (current.villain) members.push(current.villain)
  for (const friend of current.friends) members.push(friend.member)
  members.push(...current.extras)
  return members
}

function trackMimic(): void {
  const match = getMatchState()
  const mimic = getMimic()
  if (!match || !mimic) return
  if (mimic.state.mode === MimicMode.Computer) {
    const at = Transform.getOrNull(mimic.entity)?.position
    if (at) {
      lastMimicAt = Vector3.create(at.x, 0, at.z)
      lastMimicScale = mimic.state.scale > 0 ? mimic.state.scale : 1
    }
    return
  }
  if (match.bossAddress) {
    const entity = findPlayerEntity(match.bossAddress)
    const at = entity !== null ? Transform.getOrNull(entity)?.position : undefined
    if (at) {
      lastMimicAt = Vector3.create(at.x, 0, at.z)
      lastMimicScale = BOSS_SCALE
    }
  }
}

function yawOf(dx: number, dz: number): number {
  return (Math.atan2(dx, dz) * 180) / Math.PI
}

function rotateY(yaw: number, x: number, z: number): { x: number; z: number } {
  const r = (yaw * Math.PI) / 180
  return { x: x * Math.cos(r) + z * Math.sin(r), z: -x * Math.sin(r) + z * Math.cos(r) }
}

// The camera's side of the stage: the direction with the most room before a wall, out of sixteen; none with room
// enough for the shot moves the stage to the reactor's centre.
function chooseShot(at: Vector3): { at: Vector3; dirX: number; dirZ: number; distance: number } {
  for (const point of [at, MIMIC_HOME]) {
    let best = { dirX: 0, dirZ: 1, free: 0 }
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2
      const dirX = Math.sin(angle)
      const dirZ = Math.cos(angle)
      const free = freeDistance(point.x, point.z, dirX, dirZ, END_CINEMATIC.camera.maxDistance + 0.6)
      if (free > best.free) best = { dirX, dirZ, free }
    }
    const distance = Math.min(END_CINEMATIC.camera.maxDistance, best.free - 0.6)
    if (distance >= END_CINEMATIC.camera.minDistance || point === MIMIC_HOME) {
      return { at: Vector3.create(point.x, floorHeight(point.x, point.z), point.z), dirX: best.dirX, dirZ: best.dirZ, distance: Math.max(2.5, distance) }
    }
  }
  return { at: MIMIC_HOME, dirX: 0, dirZ: 1, distance: END_CINEMATIC.camera.minDistance }
}

// A free spot out of the camera's sight by its side: behind it, or to its left or right.
function standBeside(camera: Vector3, dirX: number, dirZ: number): Vector3 | null {
  const { aside } = END_CINEMATIC
  for (const [x, z] of [
    [dirX, dirZ],
    [dirZ, -dirX],
    [-dirZ, dirX]
  ]) {
    if (freeDistance(camera.x, camera.z, x, z, aside + 0.5) < aside + 0.4) continue
    const px = camera.x + x * aside
    const pz = camera.z + z * aside
    return Vector3.create(px, floorHeight(px, pz), pz)
  }
  return null
}

function lookOf(address: string): Look | null {
  return readLook(address) ?? looks.get(address) ?? null
}

function trackLooks(): void {
  for (const player of getPlayers()) {
    if (player.classId === 0 || looks.has(player.address)) continue
    const look = readLook(player.address)
    if (look) looks.set(player.address, look)
  }
}

function readLook(address: string): Look | null {
  if (address.startsWith('bot:')) {
    for (const [entity, body] of shipEntities(BotBody)) {
      if (body.address !== address) continue
      const shape = AvatarShape.getOrNull(entity)
      if (!shape) return null
      const def = BOTS.find((bot) => bot.address === address)
      if (!def) return null
      return { classId: def.classId, bodyShape: shape.bodyShape ?? '', wearables: def.own.map((name) => `${BASE_WEARABLE_URN}${name}`), emotes: [...shape.emotes], skinColor: shape.skinColor, hairColor: shape.hairColor, eyeColor: shape.eyeColor }
    }
    return null
  }
  const player = getPlayer({ userId: address })
  if (!player) return null
  return {
    classId: classOf(address),
    bodyShape: player.avatar?.bodyShapeUrn ?? 'urn:decentraland:off-chain:base-avatars:BaseMale',
    wearables: [...player.wearables],
    emotes: [...player.emotes],
    skinColor: player.avatar?.skinColor,
    hairColor: player.avatar?.hairColor,
    eyeColor: player.avatar?.eyesColor
  }
}

// What a hero's copy wears in the end (founder, 26 Nov: "dans la cinématique de fin la personne qui s'est faite
// posséder n'ait plus son wearable et ait son apparence de base. Qu'elle ait gagné ou non. Et si on peut enlever juste
// le casque des autres, pour qu'on les voie quand ils ont gagné"; then, for the hero the mimic keeps and for the
// one the others free, the suit as well): a `Look` is a hero's own look, and every copy wears its class's suit with
// the helmet off over its own head (class-uniform.ts).
function suited(look: Look): Look {
  return { ...look, wearables: suitOpenFor(look.classId, look.bodyShape, look.wearables) ?? uniformFor(look.classId, look.wearables) ?? look.wearables }
}

// A copy of a hero, playing `clip` from its creation. Measured in the Explorer (24 Nov, three copies side by side): a
// copy made by the scene plays a clip given when it is created, and ignores one set on it later, cleared first or
// not. So each copy is made at the moment its clip starts, and a copy that walks somewhere first is replaced, on the
// spot, by one that plays the clip (swap()).
function addMember(look: Look, position: Vector3, yaw: number, clip = ''): Member {
  const entity = engine.addEntity()
  const id = `end-cast-${castCount++}`
  Transform.create(entity, { position, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  AvatarShape.create(entity, {
    id,
    name: '',
    bodyShape: look.bodyShape,
    wearables: look.wearables,
    emotes: look.emotes,
    skinColor: look.skinColor,
    hairColor: look.hairColor,
    eyeColor: look.eyeColor,
    expressionTriggerId: clip || undefined,
    expressionTriggerTimestamp: clip ? 1 : 0
  })
  return { entity, id, shown: true, look }
}

// The walker stays a moment under its replacement (same look, same spot; the clips start idle), so the swap does not
// show while the new copy loads.
function swap(current: Stage, member: Member, position: Vector3, yaw: number, clip: string): Member {
  const next = addMember(member.look, position, yaw, clip)
  current.steps.push({ at: (Date.now() - current.startedAt) / 1000 + END_CINEMATIC.swapOverlapSeconds, run: () => engine.removeEntity(member.entity) })
  current.steps.sort((a, b) => a.at - b.at)
  current.retired.push(member)
  return next
}

// The helmet on a copy's head, closed, folding away `openAt` seconds into the end screen; it goes with the stage.
function helmetOn(current: Stage, member: Member, openAt: number): void {
  const helmet = attachHelmet(member.id, member.look.classId, true)
  if (!helmet) return
  current.eyes.push(helmet.model, helmet.anchor)
  current.steps.push({ at: openAt, run: () => playHelmet(helmet, 'Open') })
  current.steps.sort((a, b) => a.at - b.at)
}

function spark(parent: Entity, height: number, count: number, color: Color4): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position: Vector3.create(0, height, 0) })
  ParticleSystem.create(entity, {
    rate: 0,
    loop: false,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    maxParticles: count,
    lifetime: 1.0,
    gravity: 0.7,
    initialSize: { start: 0.16, end: 0.4 },
    sizeOverTime: { start: 1, end: 0 },
    initialVelocitySpeed: { start: 5, end: 12 },
    initialColor: { start: color, end: Color4.create(1, 0.9, 1, 1) },
    colorOverTime: { start: Color4.White(), end: Color4.create(1, 1, 1, 0) },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    texture: { src: END_CINEMATIC.sparkTexture },
    shape: ParticleSystem.Shape.Sphere({ radius: 0.8 })
  })
  return entity
}

function start(): void {
  const match = getMatchState()
  if (!match || !lastMimicAt) return
  const heroesWon = match.result !== Result.Mimic
  const shot = chooseShot(lastMimicAt)
  const at = shot.at
  // Everyone faces the camera.
  const yaw = yawOf(shot.dirX, shot.dirZ)
  const startedAt = Date.now()
  const root = engine.addEntity()
  Transform.create(root, { position: at })

  // The camera: on the free side, slowly closing in (a Tween on its entity), aimed at the cast's chests.
  const look = END_CINEMATIC.camera
  const height = heroesWon ? look.heroHeight : look.mimicHeight
  const from = Vector3.create(at.x + shot.dirX * shot.distance, at.y + height, at.z + shot.dirZ * shot.distance)
  const closer = Math.max(2.4, shot.distance - look.pushIn)
  const to = Vector3.create(at.x + shot.dirX * closer, at.y + height, at.z + shot.dirZ * closer)
  const lookAt = engine.addEntity()
  Transform.create(lookAt, { parent: root, position: Vector3.create(0, heroesWon ? look.heroTarget : look.mimicTarget, 0) })
  const camera = engine.addEntity()
  Transform.create(camera, { position: from })
  Tween.create(camera, { mode: Tween.Mode.Move({ start: from, end: to }), duration: look.pushInSeconds * 1000, easingFunction: EasingFunction.EF_EASEOUTSINE })
  // A cut, under a moment of black (getEndFade): the camera flew there for a second from wherever it was, and from a
  // spectator's view, or with the player just moved to the lobby, that was through the hull and the walls (filmed
  // 30 Nov at eleven frames a second: nine frames of the base's outside, corridors and wall panels).
  VirtualCamera.create(camera, { fov: look.fov, lookAtEntity: lookAt, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: camera })
  setInputLock('endCinematic', true)
  // The player's own avatar out of the shot (the hiding area does not hide one's own avatar: 24 Nov, seen in the
  // Explorer), beside the camera. Not in the lobby as until 30 Nov: the Explorer only lights the lights near the player
  // (unity-explorer, LightSourceCullingSystem and LightSourceLodSystem: ranked and cut by their distance to the
  // character, not to the camera), so a scene that ended in the middle of the base had none of its own.
  const standby = standBeside(from, shot.dirX, shot.dirZ)
  const aside = standby ?? Vector3.create(SPAWN.x, 0, SPAWN.z)
  movePlayer({ newRelativePosition: aside }).catch((error) => console.error('[CLIENT] end cinematic move failed', error))

  // The hero it holds: the boss player, or the computer ally the draw gave it.
  const bossAddress = match.bossAddress || heldAddress
  // The mimic, standing where it was, its core at its scale above the floor: the boss's size whenever it holds a hero,
  // so the hero's body fits in it.
  const scale = bossAddress ? BOSS_SCALE : lastMimicScale
  const mimicRoot = engine.addEntity()
  Transform.create(mimicRoot, { parent: root, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  const mimic = buildMimicVisual(mimicRoot, scale, Vector3.create(0, scale, 0), scale >= BOSS_SCALE ? 0.55 : 1)

  stage = { startedAt, heroesWon, at, yaw, root, camera, lookAt, mimic, mimicRoot, saved: null, friends: [], extras: [], villain: null, head: null, eyes: [], fx: [], steps: [], retired: [], away: standby !== null }
  const current = stage
  // The key light on the cast, between them and the camera.
  const key = END_CINEMATIC.keyLight
  const keyLight = engine.addEntity()
  Transform.create(keyLight, {
    position: Vector3.create(at.x + shot.dirX * key.distance, at.y + (heroesWon ? look.heroTarget + 0.4 : look.mimicTarget), at.z + shot.dirZ * key.distance)
  })
  LightSource.create(keyLight, { type: LightSource.Type.Point({}), color: Color3.create(key.color.r, key.color.g, key.color.b), intensity: key.intensity, range: key.range })
  current.eyes.push(keyLight)
  const timing = END_CINEMATIC.timing
  if (heroesWon) {
    const others = getPlayers()
      .filter((p) => p.classId !== 0 && p.address !== bossAddress)
      .map((p) => p.address)
    // The hero the others free wears the suit too, helmet off (founder, 26 Nov: "remets le costume sans le casque au
    // héros de la cinématique quand il s'est fait sauver alors qu'il était corrompu, comme les autres").
    const freed = bossAddress ? lookOf(bossAddress) : null
    const saved = freed ? suited(freed) : null
    // Around the mimic at first, watching it; then each walks to the hero, the first two to his sides.
    const right = rotateY(yaw, 1, 0)
    const forward = rotateY(yaw, 0, 1)
    others.forEach((address, i) => {
      const own = lookOf(address)
      if (!own) return
      const lookData = suited(own)
      const angle = yaw + 180 + (i - (others.length - 1) / 2) * 50
      const around = rotateY(angle, 0, END_CINEMATIC.watchRadius)
      const watch = Vector3.create(at.x + around.x, at.y, at.z + around.z)
      // Watching the mimic with the helmet on, which folds away as it bursts.
      const member = addMember(lookData, watch, yawOf(-around.x, -around.z))
      helmetOn(current, member, HELMET_FOLD.watchOpen)
      if (i < 2 && saved) {
        // touch_R: at the hero's left, the right hand on his left shoulder; touch_L mirrors it (the clip's numbers).
        const side = i === 0 ? -1 : 1
        const spot = Vector3.create(
          at.x + right.x * END_CINEMATIC.friendDistance * side - forward.x * 0.02,
          at.y,
          at.z + right.z * END_CINEMATIC.friendDistance * side - forward.z * 0.02
        )
        current.friends.push({ member, spot, clip: side < 0 ? END_CINEMATIC.clips.touchRight : END_CINEMATIC.clips.touchLeft })
      } else {
        current.extras.push(member)
      }
    })
    current.steps.push(
      { at: timing.shake, run: () => current.mimic && flashMimicVisual(current.mimic, 600) },
      {
        // Its death: shafts of light break out of its core, the body jolting at each (death-fx.ts), to its sound.
        at: END_CINEMATIC.death.raysAt,
        run: () => {
          startMimicDeath(root, scale, scale, () => {
            if (!current.mimic) return
            joltMimicVisual(current.mimic, 1.1)
            flashMimicVisual(current.mimic, 160)
          })
          playSfx(SFX.mimicDeath, 1)
        }
      },
      {
        at: timing.burst,
        run: () => {
          if (current.mimic) destroyMimicVisual(current.mimic)
          current.mimic = null
          burstMimicDeath()
          current.fx.push(spark(root, scale, END_CINEMATIC.sparks, Color4.create(0.75, 0.3, 1, 1)))
          // The hero it held, back where it stood, crouched, getting up.
          if (saved) {
            current.saved = addMember(saved, at, yaw, END_CINEMATIC.clips.saved)
            helmetOn(current, current.saved, timing.burst + HELMET_FOLD.savedOpen)
          }
        }
      },
      { at: timing.burst + 0.4, run: () => current.fx.splice(1).forEach((entity) => engine.removeEntity(entity)) },
      {
        at: timing.gather,
        run: () => {
          for (const friend of current.friends) {
            const transform = Transform.getMutable(friend.member.entity)
            transform.position = friend.spot
            transform.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
          }
          // The others come closer behind him.
          current.extras.forEach((member, i) => {
            const back = rotateY(yaw, (i - (current.extras.length - 1) / 2) * 0.9, -1.1)
            const transform = Transform.getMutable(member.entity)
            transform.position = Vector3.create(at.x + back.x, at.y, at.z + back.z)
            transform.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
          })
        }
      },
      // One copy at a time, END_CINEMATIC.staggerSeconds apart: of two new clips started in the same frame, only one
      // played (24 Nov, seen in the Explorer; the other clip's file checked fine).
      ...current.friends.map((friend, i) => ({
        at: timing.touch + i * END_CINEMATIC.staggerSeconds,
        run: () => {
          friend.member = swap(current, friend.member, friend.spot, yaw, friend.clip)
        }
      })),
      ...current.extras.map((member, i) => ({
        at: timing.touch + (current.friends.length + i) * END_CINEMATIC.staggerSeconds,
        run: () => {
          const position = Transform.get(member.entity).position
          current.extras[i] = swap(current, member, Vector3.create(position.x, position.y, position.z), yaw, 'clap')
        }
      }))
    )
  } else if (bossAddress) {
    // The hero the mimic keeps comes out of it in their suit, helmet off (founder, 26 Nov, after the first version
    // showed them in their own clothes: "j'aimerais que le perso qui sort du mimic quand il a gagné en étant corrompu
    // ait aussi son wearable sans son casque").
    const own = lookOf(bossAddress)
    const lookData = own ? suited(own) : null
    if (lookData) {
      // Its pelvis ends at the core's top (the clip rises END_CINEMATIC.villain.rise from a standing pose).
      const villainAt = Vector3.create(at.x, at.y + END_CINEMATIC.villain.rootHeight, at.z)
      const face = END_CINEMATIC.villainLight
      const faceLight = engine.addEntity()
      Transform.create(faceLight, { position: Vector3.create(at.x + shot.dirX * face.distance, at.y + face.height, at.z + shot.dirZ * face.distance) })
      LightSource.create(faceLight, { type: LightSource.Type.Point({}), color: Color3.create(key.color.r, key.color.g, key.color.b), intensity: face.intensity, range: face.range })
      const under = END_CINEMATIC.underGlow
      const underLight = engine.addEntity()
      Transform.create(underLight, { position: Vector3.create(at.x + shot.dirX * 0.6, at.y + under.height, at.z + shot.dirZ * 0.6) })
      LightSource.create(underLight, { type: LightSource.Type.Point({}), color: Color3.create(under.color.r, under.color.g, under.color.b), intensity: under.intensity, range: under.range })
      current.eyes.push(faceLight, underLight)
      current.steps.push(
        {
          at: timing.rise,
          run: () => {
            current.villain = addMember(lookData, villainAt, yaw, END_CINEMATIC.clips.villain)
            const anchor = engine.addEntity()
            Transform.create(anchor, {})
            AvatarAttach.create(anchor, { avatarId: current.villain.id, anchorPointId: AvatarAnchorPointType.AAPT_HEAD })
            current.eyes.push(anchor)
            current.head = { anchor, rootY: villainAt.y, last: null, stillSince: 0, light: lightEyes }
            helmetOn(current, current.villain, timing.rise + HELMET_FOLD.villainOpen)
          }
        }
      )
      // The eyes, once he holds his final pose (END_CINEMATIC.villainStill).
      const lightEyes = () => {
        for (const eye of END_CINEMATIC.villain.eyes) {
          const offset = rotateY(yaw, eye.x, eye.z)
          const entity = engine.addEntity()
          Transform.create(entity, {
            position: Vector3.create(villainAt.x + offset.x, villainAt.y + eye.y, villainAt.z + offset.z),
            scale: Vector3.create(0.001, 0.001, 0.001)
          })
          MeshRenderer.setSphere(entity)
          Material.setPbrMaterial(entity, { albedoColor: Color4.create(1, 0.1, 0.05, 1), emissiveColor: Color3.create(1, 0.08, 0.04), emissiveIntensity: 12 })
          const size = END_CINEMATIC.villain.eyeSize
          Tween.create(entity, {
            mode: Tween.Mode.Scale({ start: Vector3.create(0.001, 0.001, 0.001), end: Vector3.create(size, size, size) }),
            duration: 400,
            easingFunction: EasingFunction.EF_EASEOUTQUAD
          })
          current.eyes.push(entity)
        }
        const glow = engine.addEntity()
        const front = rotateY(yaw, 0, 0.35)
        Transform.create(glow, { position: Vector3.create(villainAt.x + front.x, villainAt.y + END_CINEMATIC.villain.eyes[0].y, villainAt.z + front.z) })
        LightSource.create(glow, { type: LightSource.Type.Point({}), color: Color3.create(1, 0.1, 0.05), intensity: 3000, range: 2 })
        current.eyes.push(glow)
      }
    }
  }
  current.steps.sort((a, b) => a.at - b.at)
  console.log(`[CLIENT] end cinematic: ${heroesWon ? 'heroes' : 'mimic'} at (${at.x.toFixed(1)}, ${at.z.toFixed(1)}), camera ${shot.distance.toFixed(1)} m`)
}

// The next round starts from the lobby: the player goes back there under the last second of the scene.
function backToLobby(current: Stage): void {
  if (!current.away) return
  current.away = false
  movePlayer({ newRelativePosition: Vector3.create(SPAWN.x, 0, SPAWN.z) }).catch((error) => console.error('[CLIENT] end cinematic move failed', error))
}

function stop(): void {
  if (!stage) return
  const current = stage
  stage = null
  backToLobby(current)
  if (current.mimic) destroyMimicVisual(current.mimic)
  stopMimicDeath()
  for (const member of [...allMembers(current), ...current.retired]) engine.removeEntity(member.entity)
  for (const entity of [...current.eyes, ...current.fx, current.lookAt]) engine.removeEntity(entity)
  if (current.mimicRoot !== null) engine.removeEntity(current.mimicRoot)
  engine.removeEntity(current.root)
  releaseCamera(current.camera)
  cameraToRemove = current.camera
  setInputLock('endCinematic', false)
}

// The head's bone is read back relative to the local player (player-avatar skill: AvatarAttach).
function watchHead(current: Stage, elapsed: number, dt: number): void {
  const head = current.head
  if (!head) return
  const { height, speed, seconds, latest } = END_CINEMATIC.villainStill
  const written = Transform.getOrNull(head.anchor)?.position
  const me = Transform.getOrNull(engine.PlayerEntity)?.position
  const known = written && me && (written.x !== 0 || written.y !== 0 || written.z !== 0)
  const at = known ? Vector3.create(me.x + written.x, me.y + written.y, me.z + written.z) : null
  const up = at !== null && at.y - head.rootY >= height
  const moving = !at || !head.last || Vector3.distance(at, head.last) / Math.max(0.001, dt) > speed
  if (!up || moving) head.stillSince = elapsed
  head.last = at
  const still = up && elapsed - head.stillSince >= seconds
  if ((!still || elapsed < END_CINEMATIC.timing.eyes) && elapsed < latest) return
  current.head = null
  head.light()
  console.log(`[CLIENT] end cinematic: eyes at ${elapsed.toFixed(2)} s${still ? '' : ' (head never seen still)'}`)
}

export function endCinematicSystem(dt: number): void {
  if (cameraToRemove !== null) {
    engine.removeEntity(cameraToRemove)
    cameraToRemove = null
  }
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase === Phase.Hunt || phase === Phase.Switch || phase === Phase.Final) {
    trackMimic()
    trackLooks()
  }
  if (phase === Phase.Switch || phase === Phase.Final) heldAddress = getDrawResult()?.winner ?? heldAddress
  if (phase !== lastPhase) {
    if (phase === Phase.End) start()
    else stop()
    if (phase === Phase.Lobby) {
      lastMimicAt = null
      looks.clear()
      heldAddress = ''
    }
    lastPhase = phase
  }
  if (!stage) return
  const elapsed = (Date.now() - stage.startedAt) / 1000
  while (stage.steps.length > 0 && stage.steps[0].at <= elapsed) stage.steps.shift()!.run()
  if (elapsed >= END_SECONDS - 1) backToLobby(stage)
  watchHead(stage, elapsed, dt)
  if (stage.mimic) animateMimicVisual(stage.mimic, dt)
  // The mimic's death, and the picture trembling with it: the point the camera looks at is shaken.
  mimicDeathSystem(dt)
  const tremble = getDeathShake()
  const aim = stage.heroesWon ? END_CINEMATIC.camera.heroTarget : END_CINEMATIC.camera.mimicTarget
  const jitter = () => (Math.random() * 2 - 1) * tremble
  Transform.getMutable(stage.lookAt).position = tremble > 0 ? Vector3.create(jitter(), aim + jitter(), jitter()) : Vector3.create(0, aim, 0)
}
