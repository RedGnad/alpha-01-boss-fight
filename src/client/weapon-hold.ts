import { ClassId } from '../shared/classes'
import { GAIT, Phase, WEAPON_HOLD } from '../shared/config'
import { room } from '../shared/messages'
import { isMeBoss } from './boss-controls'
import { isClassCapsuleChanging } from './class-pads'
import { endHeldClip, getHeldClip, holdClip, lastActionEmote, sinceActionEmote } from './emotes'
import { getGait, getStridePhase, MovingGait, quarterJustStarted, strideOverdue } from './gait'
import { getMatchState, getMyPlayer } from './state'

// The Bulwark and the Medic hold their weapon (WEAPON_HOLD in config.ts): an upper-body loop asked for the local
// player from the moment the class capsule opens again, through the fight, while they stand (a downed hero's pose
// holds itself), and asked again after each action's emote. The Shooter's aim is kept by shooter.ts the same way.
// The loop is the one of the avatar's gait of the moment (gait.ts). A moving loop comes in files that start a quarter
// of a stride apart: it starts at once with the file nearest to where the legs are, and is asked again as a quarter
// starts, with that quarter's file, so the chest and the free arm swing with the legs. For the moment it takes to
// read the legs as a run starts, the idle's loop holds the weapon, never the avatar's bare run.

type Hold = { idle: string; moving: (gait: MovingGait, quarter: number) => string }

// The clip this system asked for, to end only its own, and the gait it was for.
let mine: string | null = null
let mineGait: string = 'idle'
let askedAt = 0
let toldUnread = false

function holdFor(classId: number): Hold | null {
  if (classId === ClassId.Bulwark) return WEAPON_HOLD.maul
  if (classId === ClassId.Medic) return WEAPON_HOLD.pistol
  return null
}

function ask(clip: string, gait: string, now: number): void {
  holdClip(clip)
  mine = clip
  mineGait = gait
  askedAt = now
}

export function weaponHoldSystem(): void {
  const me = getMyPlayer()
  const phase = getMatchState()?.phase
  const hold = me ? holdFor(me.classId) : null
  const choosing = (phase === Phase.Lobby || phase === Phase.ClassChoice) && me !== null && !isClassCapsuleChanging(me.classId)
  const armed = hold !== null && me !== null && !me.dead && !me.downed && !isMeBoss() && (choosing || phase === Phase.Entrance || phase === Phase.Hunt || phase === Phase.Final)
  if (!armed || hold === null) {
    if (mine !== null) {
      if (getHeldClip() === mine) endHeldClip()
      mine = null
    }
    return
  }
  const gaps: { default: number; [kind: string]: number } = WEAPON_HOLD.actionGapMs
  const gap = gaps[lastActionEmote() ?? 'default'] ?? gaps.default
  if (sinceActionEmote() < gap) return
  const now = Date.now()
  const gait = getGait()
  const held = getHeldClip()
  if (gait === 'idle') {
    if (held !== hold.idle || now - askedAt >= WEAPON_HOLD.refreshMs) ask(hold.idle, gait, now)
    return
  }
  const stride = getStridePhase()
  if (held === null || held !== mine || mineGait !== gait) {
    // This gait's loop, at once: the file that starts nearest to where the legs are.
    if (stride !== null) ask(hold.moving(gait, Math.round(stride * GAIT.quarters) % GAIT.quarters), gait, now)
    else if (strideOverdue()) {
      // Told once to the server's log: without the feet, the loops start whenever, out of step with the legs.
      if (!toldUnread) {
        toldUnread = true
        room.send('clientNote', { text: 'gait: no stride read while moving, hold clips start out of step' }).catch(() => undefined)
      }
      ask(hold.moving(gait, 0), gait, now)
    } else if (held === null) ask(hold.idle, 'idle', now)
    return
  }
  // The same loop again now and then, as one of its quarters starts.
  if (now - askedAt >= WEAPON_HOLD.refreshMs) {
    const quarter = quarterJustStarted()
    if (quarter !== null) ask(hold.moving(gait, quarter), gait, now)
  }
}
