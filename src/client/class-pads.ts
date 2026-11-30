import {
  Animator,
  ColliderLayer,
  engine,
  Entity,
  GltfContainer,
  GltfNodeModifiers,
  ParticleSystem,
  TextShape,
  Transform
} from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { CLASS_INFO, ClassId, controlsLine, PLAYABLE_CLASSES } from '../shared/classes'
import { CLASS_CAPSULE, CLASS_SIGN, GROWTHS_NODE, LOBBY_CROWN_NODES, Phase, SHIP_NAMES } from '../shared/config'
import { room } from '../shared/messages'
import { parasiteMatter } from './mimic-visual'
import { showToast } from './toast'
import { playSfx, SFX } from './sounds'
import { getMatchState, getMyPlayer, getPlayers } from './state'

// Class choice: stand inside a class capsule, or click it (founder, 20 Nov: capsules instead of floor pads). The
// capsules are composite entities found by name (tools/ship/generate-ship.mjs), the Creator Hub's "lab_capsule_door"
// model with its two door clips. When anyone takes a class, that class's capsule plays the change for everyone: the
// doors close, smoke fills it and stays inside, the doors open again and a little of it rolls out. It is driven by the synced player state, so each client plays
// it without any extra message.
// Docs: 3d-content-essentials/trigger-areas and interactivity/click-events (the choice), 3d-content-essentials/
// 3d-model-animations (the doors' clips on an Animator), tutorials-and-examples/gameplay-interaction/particle-system
// (the smoke). Short on purpose (founder, 20 Nov): no camera shot and no hold, the doors close fast and a dense burst
// of smoke fills the capsule around the player inside (CLASS_CAPSULE).

const OPEN = 'teleportOpen'
const CLOSE = 'teleportClose'

type Capsule = { classId: number; entity: Entity; smoke: Entity[]; step: 'idle' | 'changing'; nextAt: number }

const capsules = new Map<number, Capsule>()
// The capsule the local player stands in, checked every frame (not a trigger's enter event, which never fires for a
// player already inside when the scene loads: the founder's test of 20 Nov).
let standingIn = 0
const lastClass = new Map<string, number>()
let retryAt = 0

function canChooseNow(): boolean {
  const match = getMatchState()
  return match !== null && (match.phase === Phase.Lobby || match.phase === Phase.ClassChoice)
}

function choose(classId: number): void {
  if (!canChooseNow()) return
  if (getMyPlayer()?.classId === classId) return
  // No beep of its own (founder, 24 Nov: "le bip de choix de classe, en trop"): the capsule's doors are its sound.
  room.send('chooseClass', { classId }).catch((error) => console.error('[CLIENT] chooseClass failed', error))
  showToast(`You are the ${CLASS_INFO[classId].name}: ${controlsLine(classId)}`, 4)
}

function playDoors(entity: Entity, clip: string): void {
  Animator.playSingleAnimation(entity, clip, true)
}

// While the doors are shut: one dense cloud kept inside the capsule (CLASS_CAPSULE: small slow puffs born in a ball
// around the hero, their speed capped).
function startSmoke(capsule: Capsule): void {
  const smoke = engine.addEntity()
  Transform.create(smoke, { parent: capsule.entity, position: Vector3.create(0, CLASS_CAPSULE.smokeHeight, 0) })
  ParticleSystem.create(smoke, {
    rate: CLASS_CAPSULE.smokeRate,
    maxParticles: CLASS_CAPSULE.smokeMaxParticles,
    lifetime: CLASS_CAPSULE.smokeLifetime,
    gravity: -0.1,
    initialSize: { start: 0.45, end: 0.8 },
    sizeOverTime: { start: 1, end: 1.7 },
    initialVelocitySpeed: { start: 0.05, end: CLASS_CAPSULE.smokeSpeed },
    limitVelocity: { speed: CLASS_CAPSULE.smokeSpeed, dampen: 1 },
    colorOverTime: { start: Color4.create(0.88, 0.95, 1, 0.85), end: Color4.create(0.88, 0.95, 1, 0) },
    // A burst at once, so the capsule fills in a breath, then the steady rate keeps it full.
    bursts: { values: [{ time: 0, count: CLASS_CAPSULE.smokeBurst, cycles: 1, interval: 0.01, probability: 1 }] },
    // A soft round puff (tools/vfx/make-smoke-texture.py); without a texture each particle is a white square.
    texture: { src: CLASS_CAPSULE.smokeTexture },
    shape: ParticleSystem.Shape.Sphere({ radius: CLASS_CAPSULE.smokeRadius })
  })
  capsule.smoke = [smoke]
}

// As the doors open: a few puffs roll out through the door (the capsule's local +Z), bigger and faster.
function spillSmoke(capsule: Capsule): void {
  const smoke = engine.addEntity()
  Transform.create(smoke, { parent: capsule.entity, position: Vector3.create(0, 0.5, CLASS_CAPSULE.spillDistance) })
  ParticleSystem.create(smoke, {
    rate: 0,
    loop: false,
    maxParticles: CLASS_CAPSULE.spillBurst * CLASS_CAPSULE.spillCycles,
    lifetime: 1.4,
    gravity: -0.12,
    initialSize: { start: 0.6, end: 1.0 },
    sizeOverTime: { start: 1, end: 2.4 },
    initialVelocitySpeed: { start: 0.5, end: 1.3 },
    colorOverTime: { start: Color4.create(0.88, 0.95, 1, 0.6), end: Color4.create(0.88, 0.95, 1, 0) },
    bursts: { values: [{ time: 0, count: CLASS_CAPSULE.spillBurst, cycles: CLASS_CAPSULE.spillCycles, interval: 0.15, probability: 1 }] },
    texture: { src: CLASS_CAPSULE.smokeTexture },
    shape: ParticleSystem.Shape.Box({ size: Vector3.create(0.9, 0.8, 0.4) })
  })
  removals.push({ entity: smoke, at: Date.now() + 1400 + CLASS_CAPSULE.spillCycles * 150 + 300 })
}

function stopSmoke(capsule: Capsule): void {
  for (const entity of capsule.smoke) {
    const smoke = ParticleSystem.getMutableOrNull(entity)
    if (smoke) smoke.active = false
    // Let the last puffs fade before the emitter goes.
    removals.push({ entity, at: Date.now() + CLASS_CAPSULE.smokeLifetime * 1000 })
  }
  capsule.smoke = []
}

const removals: { entity: Entity; at: number }[] = []

// Someone took this capsule's class: the doors close and the smoke bursts at once, then the doors open again (a new
// change restarts it).
function playChange(capsule: Capsule): void {
  stopSmoke(capsule)
  playDoors(capsule.entity, CLOSE)
  startSmoke(capsule)
  playSfx(SFX.capsule, 0.6)
  capsule.step = 'changing'
  capsule.nextAt = Date.now() + CLASS_CAPSULE.closeMs + CLASS_CAPSULE.smokeMs
}

// The capsules are the repainted copy of the model (the composite's src, tools/ship/make-capsule-ship.py; node
// overrides do not reach its doors and glass, skinned meshes). Their cables and pipes take the class's colour through
// per-node material overrides, which do reach them (docs: advanced-rendering, GltfNodeModifiers).
const CABLE_NODES = ['origin/BezierCurve.001', 'origin/Cylinder.017', 'origin/Cylinder.022', 'origin/Cylinder.024', 'origin/Cylinder.025', 'origin/Cylinder.026', 'origin/Cylinder.027', 'origin/Cylinder.028']

function restyle(entity: Entity, color: { r: number; g: number; b: number }): void {
  const cable = {
    $case: 'pbr' as const,
    pbr: { albedoColor: Color4.create(color.r, color.g, color.b, 1), emissiveColor: Color3.create(color.r, color.g, color.b), emissiveIntensity: CLASS_CAPSULE.trimGlow, metallic: 0.3, roughness: 0.5 }
  }
  GltfNodeModifiers.createOrReplace(entity, { modifiers: CABLE_NODES.map((path) => ({ path, material: { material: cable } })) })
}

export function setupClassPads(): void {
  // The lobby dome's crown ring casts no shadow on the lobby's floor (advanced-rendering skill, GltfNodeModifiers
  // castShadows; unity-explorer UpdateGltfNodeModifierSystem).
  const shell = engine.getEntityOrNullByName(SHIP_NAMES.shell) as Entity | null
  if (shell === null) console.error('[CLIENT] ship shell not found')
  else {
    // And the Parasite's growths take its new matter (founder, 30 Nov; growths-view.ts): one override more on the
    // same component, which holds all of the shell's.
    GltfNodeModifiers.createOrReplace(shell, {
      modifiers: [
        ...LOBBY_CROWN_NODES.map((path) => ({ path, castShadows: false })),
        { path: GROWTHS_NODE, material: { material: { $case: 'pbr' as const, pbr: parasiteMatter() } } }
      ]
    })
  }
  for (const classId of PLAYABLE_CLASSES) {
    const info = CLASS_INFO[classId]
    const entity = engine.getEntityOrNullByName(SHIP_NAMES.classCapsule(info.name)) as Entity | null
    if (entity === null) {
      console.error(`[CLIENT] class capsule not found: ${info.name}`)
      continue
    }
    // The class's sign painted on the capsule's back wall (CLASS_SIGN): a patch of the wall's own curve, stood on
    // the wall's axis in the capsule's own frame (its door is toward +Z).
    const sign = engine.addEntity()
    Transform.create(sign, { parent: entity, position: Vector3.create(CLASS_SIGN.axis.x, CLASS_SIGN.height, CLASS_SIGN.axis.z) })
    GltfContainer.create(sign, { src: CLASS_SIGN.model(info.name), visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    // The floating text over the capsule gives way to it.
    const label = engine.getEntityOrNullByName(`Ship/Class capsules/${info.name} label`) as Entity | null
    const text = label !== null ? TextShape.getMutableOrNull(label) : null
    if (text) text.text = ''
    // The doors stand open at rest: the open clip plays once and holds its last frame (animations-tweens skill).
    Animator.createOrReplace(entity, {
      states: [
        { clip: OPEN, playing: true, loop: false, speed: CLASS_CAPSULE.doorSpeed, weight: 1, shouldReset: true },
        { clip: CLOSE, playing: false, loop: false, speed: CLASS_CAPSULE.doorSpeed, weight: 1, shouldReset: true }
      ]
    })

    if (CLASS_CAPSULE.restyle) restyle(entity, info.color)
    // The capsule's walls and doors stop the hero but not the third-person camera (founder, 26 Nov: "quand on rentre
    // dans la capsule des fois la caméra part en fraise pendant une fraction de seconde"): a collider carrying both
    // the physics and the pointer layers blocks that camera (camera-control skill, "Camera and Colliders"), and the
    // composite gives the capsule both; nothing is clicked on it (the class is taken by stepping inside).
    const model = GltfContainer.getMutableOrNull(entity)
    if (model) model.invisibleMeshesCollisionMask = ColliderLayer.CL_PHYSICS

    // No click on the capsule (founder, 24 Nov: "qu'on ne puisse pas cliquer sur les capsules pour changer de classe,
    // juste rentrer dedans"): stepping inside picks the class (classCapsuleSystem); the click is the weapon's now that
    // the kit can be tried in the lobby.
    capsules.set(classId, { classId, entity, smoke: [], step: 'idle', nextAt: 0 })
  }
}

// The capsules' doors shut and held, then opened together (arrival.ts): a newcomer's first sight of the lobby is the
// three capsules opening in front of them, not doors that opened during the Explorer's loading.
export function shutClassCapsules(): void {
  for (const capsule of capsules.values()) if (capsule.step === 'idle') playDoors(capsule.entity, CLOSE)
}

export function openClassCapsules(sound: boolean): void {
  for (const capsule of capsules.values()) if (capsule.step === 'idle') playDoors(capsule.entity, OPEN)
  if (sound) playSfx(SFX.capsule, 0.6)
}

// True while that class's capsule plays its change (doors shut, smoke): the hero gets their weapon when it opens again.
export function isClassCapsuleChanging(classId: number): boolean {
  return capsules.get(classId)?.step === 'changing'
}

// True while the local player stands in that class's capsule or on its threshold (CLASS_CAPSULE.clearRadius).
export function isInClassCapsule(classId: number): boolean {
  const own = Transform.getOrNull(engine.PlayerEntity)?.position
  const capsule = capsules.get(classId)
  const at = capsule ? Transform.getOrNull(capsule.entity)?.position : undefined
  return own !== undefined && at !== undefined && Math.hypot(own.x - at.x, own.z - at.z) <= CLASS_CAPSULE.clearRadius
}

export function classCapsuleSystem(): void {
  const now = Date.now()
  // A class taken (or changed) before the match: that capsule plays the change. The first sight of a player only
  // records their class, so arriving in a lobby does not replay everyone's.
  // Standing inside a capsule picks its class, once per visit, before the match.
  const own = Transform.getOrNull(engine.PlayerEntity)?.position
  let inside = 0
  if (own) {
    for (const capsule of capsules.values()) {
      const at = Transform.getOrNull(capsule.entity)?.position
      if (at && Math.hypot(own.x - at.x, own.z - at.z) <= CLASS_CAPSULE.insideRadius) inside = capsule.classId
    }
  }
  if (inside !== standingIn) {
    standingIn = inside
    if (inside !== 0) choose(inside)
  } else if (inside !== 0 && canChooseNow() && getMyPlayer() !== null && getMyPlayer()!.classId !== inside && now >= retryAt) {
    // Still inside but the class did not take (the state was not ready, or the round had not opened): ask again.
    retryAt = now + CLASS_CAPSULE.retryMs
    choose(inside)
  }

  for (const player of getPlayers()) {
    const before = lastClass.get(player.address)
    lastClass.set(player.address, player.classId)
    if (before === undefined || before === player.classId || player.classId === ClassId.None || !canChooseNow()) continue
    const capsule = capsules.get(player.classId)
    if (capsule) playChange(capsule)
  }

  for (const capsule of capsules.values()) {
    if (capsule.step === 'idle' || now < capsule.nextAt) continue
    stopSmoke(capsule)
    spillSmoke(capsule)
    playDoors(capsule.entity, OPEN)
    playSfx(SFX.capsule, 0.6)
    capsule.step = 'idle'
  }

  for (let i = removals.length - 1; i >= 0; i--) {
    if (now < removals[i].at) continue
    engine.removeEntity(removals[i].entity)
    removals.splice(i, 1)
  }
}
