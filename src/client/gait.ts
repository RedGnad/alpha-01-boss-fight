import { AvatarAnchorPointType, AvatarAttach, AvatarLocomotionSettings, engine, Entity, InputAction, inputSystem, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { DEFAULT_LOCOMOTION, GAIT } from '../shared/config'
import { getStamina } from './stamina'

// How the local player's avatar moves right now, and where its legs are in their stride (GAIT in config.ts), for the
// upper-body clips that must move with the legs (weapon-hold.ts).
// - The gait: the Explorer plays one whole clip for each kind of movement, idle, walk, jog or run, whatever speed a
//   scene sets for it (unity-explorer, AnimationMovementBlendLogic.cs). A scene is not told the kind: it is taken
//   from the keys as the avatar leaves a stand, then from the speed against the speeds set for the avatar.
// - The stride: an entity attached to a foot is given that foot's place every frame, and the Explorer writes it back
//   into the entity's Transform (player-avatar skill, AvatarAttach), so the scene can see the feet. Checked in the
//   Explorer on 27 Nov 2026: the gap between the feet swings 0.9 m each way in the jog, as in the Explorer's clip.

export type Gait = 'idle' | 'walk' | 'jog' | 'run'
export type MovingGait = Exclude<Gait, 'idle'>

let leftFoot: Entity | null = null
let rightFoot: Entity | null = null
let lastPlace: { x: number; z: number } | null = null
let speed = 0
let gait: Gait = 'idle'
let movingSince = 0
let pending: Gait = 'idle'
let pendingSince = 0
// The feet's gap (left ahead of right, metres) this frame and the last, and how fast it changes (m/s).
let gap = 0
let lastGap = 0
let gapRate = 0
let lastFrameAt = 0
// Whether the feet have been clearly apart each way since the last pass, the last pass (when, and the stride's phase
// there: 0 the left foot passing forward, 0.5 the right one), and the quarter the stride was in last frame.
let wasBehind = false
let wasAhead = false
let pass: { at: number; phase: number } | null = null
let phase: number | null = null
let lastQuarter = -1
let quarterStarted: number | null = null

function foot(anchorPointId: AvatarAnchorPointType): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, {})
  AvatarAttach.create(entity, { anchorPointId })
  return entity
}

function speeds(): { walk: number; jog: number; run: number } {
  const settings = AvatarLocomotionSettings.getOrNull(engine.PlayerEntity)
  return {
    walk: settings?.walkSpeed ?? DEFAULT_LOCOMOTION.walkSpeed,
    jog: settings?.jogSpeed ?? DEFAULT_LOCOMOTION.jogSpeed,
    run: settings?.runSpeed ?? DEFAULT_LOCOMOTION.runSpeed
  }
}

function bySpeed(metresPerSecond: number): MovingGait {
  const set = speeds()
  if (metresPerSecond < (set.walk + set.jog) / 2) return 'walk'
  return metresPerSecond < (set.jog + set.run) / 2 ? 'jog' : 'run'
}

// The gait the keys ask for (docs: interactivity/button-events, Shift runs, Control walks). An empty stamina bar
// keeps a hero at a jog (stamina.ts).
function byKeys(): MovingGait {
  if (inputSystem.isPressed(InputAction.IA_MODIFIER) && !getStamina().locked) return 'run'
  return inputSystem.isPressed(InputAction.IA_WALK) ? 'walk' : 'jog'
}

export function getGait(): Gait {
  return gait
}

// Where the legs are in their stride, 0 to 1 (0: the left foot passes the right one going forward), or null while
// it cannot be told.
export function getStridePhase(): number | null {
  return phase
}

// The quarter of the stride that started during this frame, or null.
export function quarterJustStarted(): number | null {
  return quarterStarted
}

// Moving for a while with no stride read: the feet cannot be seen (an Explorer that does not write them back).
export function strideOverdue(): boolean {
  return gait !== 'idle' && phase === null && Date.now() - movingSince > GAIT.overdueMs
}

function readGait(now: number): void {
  if (speed < GAIT.stillSpeed) {
    gait = 'idle'
    pending = 'idle'
    return
  }
  if (gait === 'idle') {
    gait = byKeys()
    movingSince = now
    pending = gait
    pendingSince = now
    return
  }
  const seen = bySpeed(speed)
  if (seen === gait || now - movingSince < GAIT.speedUpMs) {
    pending = gait
    return
  }
  if (seen !== pending) {
    pending = seen
    pendingSince = now
  } else if (now - pendingSince >= GAIT.settleMs) gait = seen
}

function readStride(now: number, dt: number, forward: Vector3): void {
  quarterStarted = null
  if (leftFoot === null || rightFoot === null) {
    leftFoot = foot(AvatarAnchorPointType.AAPT_LEFT_FOOT)
    rightFoot = foot(AvatarAnchorPointType.AAPT_RIGHT_FOOT)
    return
  }
  const left = Transform.getOrNull(leftFoot)?.position
  const right = Transform.getOrNull(rightFoot)?.position
  if (!left || !right) return
  lastGap = gap
  gap = (left.x - right.x) * forward.x + (left.z - right.z) * forward.z
  gapRate = (gap - lastGap) / dt
  if (gait === 'idle') {
    pass = null
    phase = null
    lastQuarter = -1
    wasBehind = false
    wasAhead = false
    lastFrameAt = now
    return
  }
  const period = GAIT.strideMs[gait]
  if (gap < -GAIT.strideGap) wasBehind = true
  if (gap > GAIT.strideGap) wasAhead = true
  // One foot passes the other: the moment inside the frame, from the gap on each side of it.
  const crossedUp = wasBehind && lastGap < 0 && gap >= 0
  const crossedDown = wasAhead && lastGap > 0 && gap <= 0
  if (crossedUp || crossedDown) {
    const share = gap === lastGap ? 1 : -lastGap / (gap - lastGap)
    pass = { at: lastFrameAt + (now - lastFrameAt) * share, phase: crossedUp ? 0 : 0.5 }
    if (crossedUp) wasBehind = false
    else wasAhead = false
  }
  lastFrameAt = now
  if (pass !== null && now - pass.at < period * 1.2) {
    phase = (pass.phase + (now - pass.at) / period) % 1
  } else {
    // No pass yet (a run just started): the feet's gap is a sine of the stride and its rate the cosine.
    pass = null
    const along = (gapRate * period) / (2000 * Math.PI)
    phase = Math.hypot(gap, along) < GAIT.startGap ? null : (Math.atan2(gap, along) / (2 * Math.PI) + 1) % 1
  }
  if (phase === null) {
    lastQuarter = -1
    return
  }
  const quarter = Math.floor(phase * GAIT.quarters) % GAIT.quarters
  if (quarter !== lastQuarter && lastQuarter !== -1) quarterStarted = quarter
  lastQuarter = quarter
}

export function gaitSystem(dt: number): void {
  const player = Transform.getOrNull(engine.PlayerEntity)
  if (!player || dt <= 0) return
  const now = Date.now()
  if (lastPlace) {
    const instant = Math.hypot(player.position.x - lastPlace.x, player.position.z - lastPlace.z) / dt
    // A move by the scene (a teleport, a dash) is no gait.
    if (instant < GAIT.maxSpeed) speed += (instant - speed) * Math.min(1, dt * GAIT.smoothing)
  }
  lastPlace = { x: player.position.x, z: player.position.z }
  readGait(now)
  readStride(now, dt, Vector3.rotate(Vector3.Forward(), player.rotation))
}
