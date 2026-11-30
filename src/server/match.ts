import { engine, Entity } from '@dcl/sdk/ecs'
import { MatchClock, MatchState } from '../shared/components'
import {
  BERSERK,
  CREATURE,
  END_SECONDS,
  ENTRANCE_SECONDS,
  LAUNCH_SECONDS,
  FINAL_SECONDS,
  HUNT_SECONDS,
  LOAD_TEST,
  Phase,
  Result,
  SWITCH_RUSH,
  SWITCH_SECONDS,
  SyncId
} from '../shared/config'
import { room } from '../shared/messages'
import { getServerPlayerPosition, isTeamBoosted } from './combat'
import { log } from './log'
import { assignMissingClasses, getPlayerCount, playerAboardWithClass, resetPlayersForLobby } from './roster'
import { statsEnd, statsPhase } from './round-stats'
import { shipAudience } from './audience'
import { perShip, syncShipEntity } from './ships'

const S = perShip(() => ({
  // The loop as a server-side phase sequence (docs/state.md, design v3): the launch through the airlock, the mimic's entrance,
  // the hunt (1:45), the switch, the final (1:45, then the berserk until one side falls), the end. The hunt ends early
  // when the mimic dies (the switch) or when the heroes are beaten (defeat). The final's own end conditions live in
  // final.ts. The berserk has no time-out since 25 Nov (founder: "un boss qui fuit peut se faire spammer de purge... des
  // héros qui fuient sont facilement tuables aussi"; the jam team: "The 5 minuts are for a successful run... If someone
  // needs a few extra tries, that's totally fine"): its hits grow for BERSERK.seconds and stay there, the clock counts
  // the berserk up, and the spent consoles can purge again (consoles.ts, onBerserk).
  matchEntity: undefined as unknown as Entity,
  clockEntity: undefined as unknown as Entity,
  phaseTimeLeft: 0,
  phaseListeners: ([]) as ((phase: Phase, previous: Phase) => void)[],
  // Checked each tick during the hunt: true when the heroes are beaten.
  huntLostCheck: (() => false) as () => boolean,
  // Called when the berserk starts; and how long it has run.
  berserkListeners: ([]) as (() => void)[],
  berserkElapsed: 0
}))

export function onPhaseChange(listener: (phase: Phase, previous: Phase) => void): void {
  S.phaseListeners.push(listener)
}

export function setHuntLostCheck(check: () => boolean): void {
  S.huntLostCheck = check
}

export function onBerserk(listener: () => void): void {
  S.berserkListeners.push(listener)
}

// During the berserk, every hit on either side grows from x1 to x BERSERK.rampTo (1 otherwise).
export function getBerserkRamp(): number {
  if (getPhase() !== Phase.Final || !MatchState.get(S.matchEntity).berserk) return 1
  const elapsed = Math.max(0, Math.min(1, S.berserkElapsed / BERSERK.seconds))
  return 1 + (BERSERK.rampTo - 1) * elapsed
}

export function initMatch(): void {
  S.matchEntity = engine.addEntity()
  MatchState.create(S.matchEntity, {
    phase: Phase.Lobby,
    round: 0,
    bossAddress: '',
    result: Result.None,
    lastHero: '',
    teamTime: 0,
    berserk: false,
    endReason: ''
  })
  syncShipEntity(S.matchEntity, [MatchState.componentId], SyncId.MatchState)

  S.clockEntity = engine.addEntity()
  MatchClock.create(S.clockEntity, { secondsLeft: 0, boosted: false })
  syncShipEntity(S.clockEntity, [MatchClock.componentId], SyncId.MatchClock)
}

export function getPhase(): Phase {
  return MatchState.get(S.matchEntity).phase
}

export function getMatch() {
  return MatchState.get(S.matchEntity)
}

export function getMutableMatch() {
  return MatchState.getMutable(S.matchEntity)
}

// What is left of the current phase, set by hand: the switch's possession shot starts at the rush's contact.
export function setPhaseTimeLeft(seconds: number): void {
  S.phaseTimeLeft = seconds
  updateClock()
}

export function setPhase(phase: Phase, seconds: number): void {
  const match = MatchState.getMutable(S.matchEntity)
  const previous = match.phase as Phase
  match.phase = phase
  if (phase === Phase.Entrance) match.round += 1
  S.phaseTimeLeft = seconds
  updateClock()
  log(`phase ${Phase[phase]} for ${seconds} s`)
  statsPhase(phase)
  for (const listener of S.phaseListeners) {
    try {
      listener(phase, previous)
    } catch (error) {
      console.error('[SERVER] phase listener failed', error)
    }
  }
}

// Ends the round with a result and shows the end screen at once; `shown` is the line the end screen prints.
export function endRound(result: Result, reason: string, shown = ''): void {
  const phase = getPhase()
  if (phase === Phase.End || phase === Phase.Lobby) return
  const match = MatchState.getMutable(S.matchEntity)
  match.result = result
  match.endReason = shown
  log(`round over, ${Result[result]} win: ${reason}`)
  statsEnd(result, reason)
  setPhase(Phase.End, END_SECONDS)
}

// Shortens the current phase, for example when every player is ready.
function updateClock(): void {
  const seconds = Math.max(0, Math.ceil(S.phaseTimeLeft))
  const clock = MatchClock.getMutable(S.clockEntity)
  if (clock.secondsLeft !== seconds) clock.secondsLeft = seconds
  const boosted = isTeamBoosted()
  if (clock.boosted !== boosted) clock.boosted = boosted
}

export function announce(text: string, seconds: number): void {
  const audience = shipAudience()
  if (audience) room.send('announce', { text, seconds }, audience).catch((error) => console.error('[SERVER] announce failed', error))
}

export function matchSystem(dt: number): void {
  const phase = getPhase()

  if (getPlayerCount() === 0 && phase !== Phase.Lobby && !LOAD_TEST) {
    resetToLobby('everyone left')
    return
  }

  if (phase === Phase.Lobby) {
    // The airlock is the launch button: a player with a class stepping through it into the ship starts the countdown.
    const launcher = LOAD_TEST ? 'the load test' : playerAboardWithClass(getServerPlayerPosition)
    if (launcher) {
      setPhase(Phase.ClassChoice, LAUNCH_SECONDS)
      announce(`Airlock crossed: the match starts in ${LAUNCH_SECONDS} s`, 3)
      log(`launch: ${launcher} crossed the airlock`)
    }
    return
  }

  if (phase === Phase.Hunt && S.huntLostCheck()) {
    endRound(Result.Mimic, 'heroes beaten in the hunt', 'The heroes fell in the hunt')
    return
  }

  // The berserk runs until one side falls; its clock counts up.
  if (phase === Phase.Final && MatchState.get(S.matchEntity).berserk) {
    S.berserkElapsed += dt
    S.phaseTimeLeft = S.berserkElapsed
    updateClock()
    return
  }
  S.phaseTimeLeft -= dt
  updateClock()
  if (S.phaseTimeLeft > 0) return

  switch (phase) {
    case Phase.ClassChoice:
      assignMissingClasses()
      setPhase(Phase.Entrance, ENTRANCE_SECONDS)
      announce('The reactor is breaking open!', 3)
      break
    case Phase.Entrance:
      setPhase(Phase.Hunt, HUNT_SECONDS)
      // Shorter since 30 Nov (it read "Contact! Reboot the consoles, fight it, get the fallen back up"): the strip
      // now says the systems to restore for the whole hunt (hud.tsx, lobbyLine), in the briefing's own word.
      announce('Contact! Fight it, get the fallen back up', 4)
      break
    case Phase.Hunt:
      announce(`Time is up: the ${CREATURE.name} seeks a host!`, 3)
      // The rush first (final.ts and mimic-ai.ts), then the possession shot: the contact sets the clock to it.
      setPhase(Phase.Switch, SWITCH_RUSH.maxSeconds + 1 + SWITCH_SECONDS)
      break
    case Phase.Switch:
      setPhase(Phase.Final, FINAL_SECONDS)
      break
    case Phase.Final:
      if (!MatchState.get(S.matchEntity).berserk) {
        // At 0 the boss goes berserk until one side falls; the clock now counts the berserk up.
        MatchState.getMutable(S.matchEntity).berserk = true
        S.berserkElapsed = 0
        S.phaseTimeLeft = 0
        updateClock()
        announce('BERSERK! Every hit grows stronger. The consoles can purge again', 3)
        log('berserk')
        for (const listener of S.berserkListeners) listener()
      }
      break
    case Phase.End:
      resetToLobby('round over')
      break
  }
}

function resetToLobby(reason: string): void {
  resetPlayersForLobby()
  const match = MatchState.getMutable(S.matchEntity)
  match.bossAddress = ''
  match.result = Result.None
  match.lastHero = ''
  match.teamTime = 0
  match.berserk = false
  S.berserkElapsed = 0
  match.endReason = ''
  setPhase(Phase.Lobby, 0)
  log(`back to lobby: ${reason}`)
}
