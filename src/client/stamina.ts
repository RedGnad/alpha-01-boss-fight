import { AvatarLocomotionSettings, engine, Transform } from '@dcl/sdk/ecs'
import { DEFAULT_LOCOMOTION, Phase, STAMINA } from '../shared/config'
import { isMeBoss } from './boss-controls'
import { setRunLock } from './input-lock'
import { getMatchState, getMyPlayer, isActiveHero } from './state'

// Stamina on Forsaken's model (founder, 18 Nov 2026; Forsaken wiki, page Statistics): running costs stamina,
// the bar refills when not running, and an empty bar costs a 2 s exhaustion during which running is off
// (InputModifier disableRun, the stamina example of docs: interactivity/avatars/locomotion). Heroes have the
// survivors' bar, the player-boss the killer's. Unlimited outside the hunt and the final.
// Running is read from the avatar's own speed, so it works the same with Shift on desktop and on a touch screen:
// faster than halfway between the jog and run speeds of the current locomotion settings counts as running.

const SMOOTHING = 8

let value: number = STAMINA.hero.max
let max: number = STAMINA.hero.max
let exhaustedUntil = 0
let locked = false
let speed = 0
let last: { x: number; z: number } | null = null
// Scripted moves (the Bulwark's charge, the boss's dash) are not running.
let ignoreUntil = 0

export function ignoreStaminaFor(ms: number): void {
  ignoreUntil = Math.max(ignoreUntil, Date.now() + ms)
}

export function getStamina(): { ratio: number; locked: boolean; active: boolean } {
  return { ratio: max > 0 ? value / max : 1, locked, active: inUse() }
}

function inUse(): boolean {
  const phase = getMatchState()?.phase
  if (phase !== Phase.Hunt && phase !== Phase.Final) return false
  return isMeBoss() || isActiveHero(getMyPlayer())
}

function runThreshold(): number {
  const settings = AvatarLocomotionSettings.getOrNull(engine.PlayerEntity)
  const jog = settings?.jogSpeed ?? DEFAULT_LOCOMOTION.jogSpeed
  const run = settings?.runSpeed ?? DEFAULT_LOCOMOTION.runSpeed
  return (jog + run) / 2
}

export function staminaSystem(dt: number): void {
  const position = Transform.getOrNull(engine.PlayerEntity)?.position
  if (position && dt > 0) {
    if (last) {
      const instant = Math.sqrt((position.x - last.x) ** 2 + (position.z - last.z) ** 2) / dt
      speed += (instant - speed) * Math.min(1, dt * SMOOTHING)
    }
    last = { x: position.x, z: position.z }
  }

  const stats = isMeBoss() ? STAMINA.mimic : STAMINA.hero
  if (max !== stats.max) {
    max = stats.max
    value = Math.min(value, max)
  }
  const now = Date.now()

  if (!inUse()) {
    // Lobby, cut-scenes, the end screen, the dead: no limit, and a full bar for the next fight.
    value = max
    exhaustedUntil = 0
    if (locked) {
      locked = false
      setRunLock(false)
    }
    return
  }

  const running = now >= ignoreUntil && speed > runThreshold()
  if (running && !locked) {
    value = Math.max(0, value - stats.drainPerSecond * dt)
    if (value === 0) {
      exhaustedUntil = now + STAMINA.exhaustMs
      locked = true
      setRunLock(true)
    }
  } else if (now >= exhaustedUntil) {
    value = Math.min(max, value + stats.regenPerSecond * dt)
    if (locked && value >= STAMINA.resumeAt) {
      locked = false
      setRunLock(false)
    }
  }
}
