import {
  ColliderLayer,
  EasingFunction,
  engine,
  Entity,
  GltfContainer,
  Material,
  MeshRenderer,
  TextShape,
  Transform,
  Tween
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { Phase } from '../shared/config'
import { AIRLOCK_BOW, AIRLOCK_HEIGHT, CLASS_CAPSULES, DOORS, isInLobby, SHIP_ENTRY, SPAWN, WALL_THICKNESS } from '../shared/ship-layout'
import { insistOnPose } from './shooter'
import { playSfx, SFX } from './sounds'
import { getMatchState, getMyPlayer } from './state'
import { movePlayer } from './ship-space'

// The airlock between the lobby and the ship (ship v5, founder's rules of 20 Nov 2026, docs/state.md "The ship"):
// - it opens for a player who has a class, before the match; it is shut during the match;
// - when the match starts, a player still in the lobby is moved aboard;
// - when the next round's lobby opens, everyone is moved back to the lobby.
// The door is created by each client without syncEntity, so it exists for this player only: one player can walk
// through while another, without a class, is stopped (docs: networking/serverless-multiplayer, "each player interacts
// with the environment independently"). Its leaf carries its own collider box, which blocks the player while shut and
// slides away with it (docs: 3d-content-essentials/colliders).
// Moves use movePlayerTo, inside the scene's bounds (docs: interactivity/avatars/move-player).

const DOOR = DOORS.find((door) => door.airlock)!
// The door (founder, 23 Nov: "une porte en métal avec du jaune et noir warning danger"): one steel leaf with hazard
// bands (tools/ship/build-airlock-door.py), 4.4 x 3 m, fitted to the plan's opening. To open, it slides up into the
// wall above the opening (founder, 23 Nov: "coulisser vers le haut"; 24 Nov: one sliding door rather than two leaves
// rising, "son design... fait pour une porte à deux battants"): the round ship v2's airlock is 3 m high under 3 m of
// wall.
const LEAF_MODEL = 'assets/Models/ship/airlock_door.glb'
const LEAF_WIDTH = 4.4
const LEAF_HEIGHT = 3
const SLIDE_MS = 1300
// The leaf is made 0.22 m thick, with strips and bolts out to 0.34 m; at this share it and the curve's bow
// (AIRLOCK_BOW) stay inside the 0.4 m wall once raised.
const LEAF_DEPTH = 0.85
// Just above the opening's top, so the leaf's foot does not lie in the lintel's underside.
const RAISED = AIRLOCK_HEIGHT + 0.01
// The sign over the door, on the lobby's side (founder, 23 Nov: "le texte danger zone c'est juste un texte flottant,
// je préfère un vrai panneau"): a steel plate framed with hazard bands (tools/ship/build-airlock-sign.py, 3.2 x 1 m,
// 0.08 m thick, its face toward its local -Z, the side a TextShape reads from: advanced-rendering skill), its words
// written on its face. Its foot clears the door frame's lintel trim (0.3 m above the opening).
const SIGN_MODEL = 'assets/Models/ship/airlock_sign.glb'
const SIGN_WIDTH = 3.2
const SIGN_DEPTH = 0.08
const SIGN_HEIGHT = AIRLOCK_HEIGHT + 0.95
// TextShape's size is in world units: 10 is about 1 m tall (advanced-rendering skill).
const SIGN_FONT = 2.6

// A lamp over the door on each side: red while shut, green while open.
const SHUT_COLOR = Color4.create(0.55, 0.08, 0.1, 1)
const SHUT_GLOW = Color3.create(1, 0.15, 0.2)
const OPEN_COLOR = Color4.create(0.1, 0.55, 0.2, 1)
const OPEN_GLOW = Color3.create(0.2, 1, 0.4)

let door: Entity | null = null
let lamps: Entity[] = []
let label: Entity | null = null
let lastOpen: boolean | null = null
let lastText = ''
let lastPhase = -1
// Set once the player was sent to the lobby for this lobby phase, so the move is asked once.
let movedToLobby = false
// When the player's class was set (0: no class): the door opens OPEN_DELAY_MS later, not at once (founder, 24 Nov, 1.5 s then 2.5 s:
// "attends une ou deux secondes avant d'ouvrir le sas quand la classe a été choisie").
let classSince = 0
const OPEN_DELAY_MS = 2500

const normal = Vector3.create(Math.sin((DOOR.rotationY * Math.PI) / 180), 0, Math.cos((DOOR.rotationY * Math.PI) / 180))
// The door's normal points away from the round ship's centre (its rotation is 90 degrees less the door's angle): the
// door sits AIRLOCK_BOW back toward the centre.
const SHUT = Vector3.create(DOOR.x - normal.x * AIRLOCK_BOW, 0, DOOR.z - normal.z * AIRLOCK_BOW)
const OPEN = Vector3.create(SHUT.x, RAISED, SHUT.z)

export function setupAirlock(): void {
  // The moving entity carries the leaf, which hangs from it at the opening's middle, along the wall.
  door = engine.addEntity()
  Transform.create(door, { position: SHUT })
  const leaf = engine.addEntity()
  Transform.create(leaf, {
    parent: door,
    rotation: Quaternion.fromEulerDegrees(0, DOOR.rotationY, 0),
    scale: Vector3.create(DOOR.width / LEAF_WIDTH, AIRLOCK_HEIGHT / LEAF_HEIGHT, LEAF_DEPTH)
  })
  GltfContainer.create(leaf, {
    src: LEAF_MODEL,
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS | ColliderLayer.CL_POINTER
  })
  // The lamps: on the ship's side one over the door; on the lobby's side one each side of the sign.
  const along = Vector3.create(Math.cos((DOOR.rotationY * Math.PI) / 180), 0, -Math.sin((DOOR.rotationY * Math.PI) / 180))
  const face = WALL_THICKNESS / 2 + 0.05
  const lampSpots = [
    Vector3.create(DOOR.x - normal.x * face, AIRLOCK_HEIGHT + 0.55, DOOR.z - normal.z * face),
    ...[-1, 1].map((side) =>
      Vector3.create(DOOR.x + normal.x * face + along.x * side * (SIGN_WIDTH / 2 + 0.35), SIGN_HEIGHT, DOOR.z + normal.z * face + along.z * side * (SIGN_WIDTH / 2 + 0.35))
    )
  ]
  lampSpots.forEach((spot, k) => {
    const lamp = engine.addEntity()
    Transform.create(lamp, {
      position: spot,
      rotation: Quaternion.fromEulerDegrees(0, DOOR.rotationY, 0),
      scale: k === 0 ? Vector3.create(1.2, 0.18, 0.08) : Vector3.create(0.22, 0.7, 0.08)
    })
    MeshRenderer.setBox(lamp)
    Material.setPbrMaterial(lamp, { albedoColor: SHUT_COLOR, emissiveColor: SHUT_GLOW, emissiveIntensity: 2 })
    lamps.push(lamp)
  })

  // The sign, turned so its face (local -Z) looks into the lobby, along the door's normal.
  const facing = Quaternion.fromEulerDegrees(0, DOOR.rotationY + 180, 0)
  const sign = engine.addEntity()
  const signAt = WALL_THICKNESS / 2 + SIGN_DEPTH / 2 + 0.01
  Transform.create(sign, { position: Vector3.create(DOOR.x + normal.x * signAt, SIGN_HEIGHT, DOOR.z + normal.z * signAt), rotation: facing })
  GltfContainer.create(sign, { src: SIGN_MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  label = engine.addEntity()
  const textAt = signAt + SIGN_DEPTH / 2 + 0.03
  Transform.create(label, { position: Vector3.create(DOOR.x + normal.x * textAt, SIGN_HEIGHT, DOOR.z + normal.z * textAt), rotation: facing })
  TextShape.create(label, { text: '', fontSize: SIGN_FONT, outlineWidth: 0.08, outlineColor: Color3.Black(), textColor: Color4.White() })
}

function setOpen(open: boolean): void {
  if (door === null || open === lastOpen) return
  const first = lastOpen === null
  lastOpen = open
  const to = open ? OPEN : SHUT
  if (first) Transform.getMutable(door).position = to
  else {
    // From where it stands now, so a door closing mid-rise goes back down from there (animations-tweens skill).
    Tween.createOrReplace(door, {
      mode: Tween.Mode.Move({ start: Transform.get(door).position, end: to }),
      duration: SLIDE_MS,
      easingFunction: EasingFunction.EF_EASEQUAD
    })
  }
  for (const lamp of lamps) {
    Material.setPbrMaterial(lamp, open ? { albedoColor: OPEN_COLOR, emissiveColor: OPEN_GLOW, emissiveIntensity: 2 } : { albedoColor: SHUT_COLOR, emissiveColor: SHUT_GLOW, emissiveIntensity: 2 })
  }
  if (!first) playSfx(SFX.door, 0.7)
}

// The warning sign's yellow, the hazard bands' (tools/ship/build-airlock-door.py).
const HAZARD_YELLOW = Color4.create(0.98, 0.76, 0.08, 1)

function setLabel(text: string, color: Color4 = Color4.White()): void {
  if (label === null || text === lastText) return
  lastText = text
  const shape = TextShape.getMutable(label)
  shape.text = text
  shape.textColor = color
}

function myPosition(): Vector3 | null {
  return Transform.getOrNull(engine.PlayerEntity)?.position ?? null
}

function moveAboard(): void {
  const at = myPosition()
  if (!at || !isInLobby(at.x, at.z)) return
  // A move by the scene can cut the Shooter's held pose: it is asked again right after (shooter.ts).
  insistOnPose()
  const target = Vector3.create(SHIP_ENTRY.x, 1, SHIP_ENTRY.z + 10)
  movePlayer({ newRelativePosition: Vector3.create(SHIP_ENTRY.x, 0, SHIP_ENTRY.z), cameraTarget: target, avatarTarget: target }).catch(
    (error) => console.error('[CLIENT] move aboard failed', error)
  )
}

function moveToLobby(): void {
  const at = myPosition()
  if (!at || isInLobby(at.x, at.z)) return
  const middle = CLASS_CAPSULES[1]
  const target = Vector3.create(middle.x, 1, middle.z)
  movePlayer({ newRelativePosition: Vector3.create(SPAWN.x, 0, SPAWN.z), cameraTarget: target, avatarTarget: target }).catch((error) =>
    console.error('[CLIENT] move to lobby failed', error)
  )
}

export function airlockSystem(): void {
  const match = getMatchState()
  const phase = match?.phase ?? Phase.Lobby
  const me = getMyPlayer()
  const hasClass = me !== null && me.classId !== ClassId.None
  const beforeMatch = phase === Phase.Lobby || phase === Phase.ClassChoice

  if (phase !== lastPhase) {
    // The match starts (the mimic's entrance), and again at the hunt in case the first move came too early.
    if ((phase === Phase.Entrance || phase === Phase.Hunt) && hasClass) moveAboard()
    lastPhase = phase
  }
  // Before a match, a player without a class belongs in the lobby: at the next round's lobby, and also after a reload
  // that found them aboard (no phase change is seen then), since the airlock stays shut for them. Only once the
  // match state and the player's own state have arrived, so a reload during a match does not send them out.
  if (match !== null && me !== null && beforeMatch && !hasClass && !movedToLobby) {
    movedToLobby = true
    moveToLobby()
  }
  if (!beforeMatch) movedToLobby = false

  if (!hasClass) classSince = 0
  else if (classSince === 0) classSince = Date.now()
  setOpen(beforeMatch && hasClass && Date.now() - classSince >= OPEN_DELAY_MS)
  // The sign always reads as a warning sign (founder, 23 Nov: "plutôt Danger Zone do not cross"; 24 Nov: "c'est un
  // panneau, il doit toujours afficher danger zone", the other states' lines were dropped); the HUD's line says what
  // to do and what crossing does (hud.tsx, lobbyLine).
  setLabel('DANGER ZONE\nDO NOT CROSS', HAZARD_YELLOW)
}
