import { AvatarMask } from '@dcl/sdk/ecs'
import * as RestrictedActions from '~system/RestrictedActions'
import { DOWNED_POSE, HERO_EMOTES, POSSESSION_EMOTE, SHOT_FEEL, SHOT_TURN } from '../shared/config'
import { room } from '../shared/messages'

// The local player's avatar animations (docs: interactivity/avatars/avatar-animations). Other players see them.
// Actions play on the upper body (`AvatarMask.AM_UPPER_BODY`), so the legs keep running ("Animate only the upper
// body"); the possession and the downed pose play on the whole body while the player is frozen. Masked emotes
// report no lifecycle events, so each action keeps its own minimum gap instead of waiting for the clip's end.
// On mobile, masked emotes need app 1.13, and `stopEmote` is missing before 1.15: it is called only when it exists
// (player-avatar skill, "Stopping an emote").

export type ActionEmote = keyof typeof HERO_EMOTES

const lastAt: Partial<Record<ActionEmote, number>> = {}
// A full-body pose the scene holds: actions do not cut it.
let holding: 'possession' | 'downed' | null = null
// The Shooter's held arms (SHOT_FEEL): none, the aim pose or the firing kick. Any other emote replaces it.
export type ShooterPose = 'none' | 'aim' | 'burst'
let shooterPose: ShooterPose = 'none'
// Which turned version of the pose plays (SHOT_TURN): '' straight, or L45, L80, R45, R80.
export type ShooterTurn = '' | 'L45' | 'L80' | 'R45' | 'R80'
let shooterTurn: ShooterTurn = ''
let lastActionAt = 0
let lastAction: ActionEmote | null = null

export function getShooterPose(): ShooterPose {
  return shooterPose
}

export function getShooterTurn(): ShooterTurn {
  return shooterTurn
}

// Milliseconds since the last action emote (hurt, throw...), which a held pose waits on.
export function sinceActionEmote(): number {
  return Date.now() - lastActionAt
}

export function lastActionEmote(): ActionEmote | null {
  return lastAction
}

// The upper-body clip a class holds its weapon with, looped, so the legs keep running (docs: avatar-animations, scene
// emotes and masks): the Shooter's aim and kick (shooter.ts), the Bulwark's and the Medic's hold (weapon-hold.ts).
// Null: none wanted. Any other emote replaces it.
let heldClip: string | null = null
let lastPlayedNoteAt = 0

function noteToServer(text: string): void {
  console.log(`[CLIENT] ${text}`)
  room.send('clientNote', { text }).catch(() => undefined)
}

function clipName(src: string): string {
  return src.slice(src.lastIndexOf('/') + 1).replace('_emote.glb', '')
}

// One scene emote request at a time. The Explorer loads each clip asynchronously and a new request cancels the one in
// flight, which then resolves as not played (unity-explorer, RestrictedActionsAPIWrapper.TriggerSceneEmote restarts
// its cancellation token on every call); the turned variants and the kick swapped so often in a fight that requests
// kept cancelling each other and the pose never came (the server's log of the founder's test, 23 Nov: dozens of
// "not played"). A request asked while one is in flight waits, and only the latest one is sent when it resolves.
let inFlight = false
let queued: string | null = null

function sendHeld(src: string): void {
  inFlight = true
  RestrictedActions.triggerSceneEmote({ src, loop: true, mask: AvatarMask.AM_UPPER_BODY })
    .then((result) => {
      if (!result.success) noteToServer(`held clip ${clipName(src)} not played`)
      else if (Date.now() - lastPlayedNoteAt > 15000) {
        // An accepted clip too, now and then: the server's log then shows whether the Explorer took the asks at all.
        lastPlayedNoteAt = Date.now()
        noteToServer(`held clip ${clipName(src)} played`)
      }
    })
    .catch((error) => noteToServer(`held clip ${clipName(src)} failed: ${String(error)}`))
    // After either outcome (the catch above resolves).
    .then(() => {
      inFlight = false
      const next = queued
      queued = null
      // The clip wanted now, unless another action took the arms or the hold was ended meanwhile.
      if (next && !holding && heldClip === next) sendHeld(next)
    })
}

// Asks for a held clip, or asks again for the one already held (a held pose: a restart is invisible).
export function holdClip(src: string): void {
  if (holding) return
  heldClip = src
  if (inFlight) queued = src
  else sendHeld(src)
}

export function getHeldClip(): string | null {
  return heldClip
}

export function endHeldClip(): void {
  if (heldClip === null) return
  heldClip = null
  shooterPose = 'none'
  if (holding) return
  const stop = (RestrictedActions as { stopEmote?: (body: Record<string, never>) => Promise<unknown> }).stopEmote
  if (typeof stop === 'function') stop({}).catch(() => undefined)
}

export function setShooterPose(pose: 'aim' | 'burst', turn: ShooterTurn = ''): void {
  if (holding) return
  shooterPose = pose
  shooterTurn = turn
  holdClip(turn ? SHOT_TURN.clip(pose, turn) : pose === 'aim' ? SHOT_FEEL.aimClip : SHOT_FEEL.burstClip)
}

export function endShooterPose(): void {
  if (shooterPose === 'none') return
  endHeldClip()
}

// `clip`: another file than the action's own (a turned version of it).
export function playActionEmote(kind: ActionEmote, clip?: string): void {
  if (holding) return
  const own: { builtIn?: string; clip?: string; minGapMs: number } = HERO_EMOTES[kind]
  const emote = clip ? { ...own, clip } : own
  const now = Date.now()
  if (now - (lastAt[kind] ?? 0) < emote.minGapMs) return
  lastAt[kind] = now
  lastActionAt = now
  lastAction = kind
  shooterPose = 'none'
  heldClip = null
  // A built-in emote, or a scene clip of ours (the Medic's pistol shot), upper body only.
  if (emote.clip) RestrictedActions.triggerSceneEmote({ src: emote.clip, loop: false, mask: AvatarMask.AM_UPPER_BODY }).catch(() => undefined)
  else if (emote.builtIn) RestrictedActions.triggerEmote({ predefinedEmote: emote.builtIn, mask: AvatarMask.AM_UPPER_BODY }).catch(() => undefined)
}

export function playPossession(): void {
  holding = 'possession'
  shooterPose = 'none'
  heldClip = null
  // Logged: a wrong path resolves with success false and plays nothing (docs: avatar-animations).
  RestrictedActions.triggerSceneEmote({ src: POSSESSION_EMOTE, loop: false })
    .then((result) => console.log(`[CLIENT] possession emote played: ${result.success}`))
    .catch((error) => console.error('[CLIENT] possession emote failed', error))
}

// Follows the synced state every frame, so a revive by any path (an ally, the Medic, the switch) stands the
// avatar up again.
export function syncDownedPose(downed: boolean): void {
  if (downed && holding === null) {
    holding = 'downed'
    shooterPose = 'none'
    heldClip = null
    RestrictedActions.triggerEmote({ predefinedEmote: DOWNED_POSE.seated }).catch(() => undefined)
  } else if (!downed && holding === 'downed') {
    releasePose()
  }
}

// Ends a held pose. The player's own movement ends it too, once their input is free again.
export function releasePose(): void {
  if (!holding) return
  holding = null
  const stop = (RestrictedActions as { stopEmote?: (body: Record<string, never>) => Promise<unknown> }).stopEmote
  if (typeof stop === 'function') stop({}).catch(() => undefined)
}
