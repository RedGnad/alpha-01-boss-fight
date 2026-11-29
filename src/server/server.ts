import { growthSystem } from './growths'
import { engine, Entity } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { syncEntity } from '@dcl/sdk/network'
import { isPlayableClass } from '../shared/classes'
import { protectSyncedComponents, ServerHeartbeat } from '../shared/components'
import { ABILITIES, HEARTBEAT_INTERVAL_SECONDS, LOAD_TEST, MimicMode, Phase, SyncId } from '../shared/config'
import { SHIP_COUNT } from '../shared/ship-layout'
import { room } from '../shared/messages'
import { clearAttacks, pruneAttacks } from './attacks'
import { botSystem, handleTakeSeat } from './bots'
import { applyHeroDamage, combatSystem, getServerPlayerPosition, setReportedPosition, handleAbility, handleAttackMimic, handleAttackMinion, handleHitMe, handleShot, heroesBeaten, resetCombat, sendFx } from './combat'
import { consoleSystem, handleConsoleClose, handleConsoleOpen, handleConsoleFault, handleConsolePanel, initConsoles } from './consoles'
import { finalSystem, getBossAddress, handleBossMove, handleSummon, initFinal } from './final'
import { initPurge, purgeSystem } from './purge'
import { fragmentSystem, handlePickFragment, initFragments } from './fragments'
import { initLeaderboard, watchLeaderboardRounds } from './leaderboard'
import { guardSystem, log } from './log'
import { getPhase, initMatch, matchSystem, onPhaseChange, setHuntLostCheck } from './match'
import { getComputerMimicXZ, getMimicMode, initMimic, mimicSystem, stopDash } from './mimic-ai'
import { getPlayerCount, getPlayerState, hasFreeSeat, rosterSystem, setPlayerClass, setShipPhaseProvider, shipOfPlayer } from './roster'
import { forEachShip, inShip } from './ships'
import { initTraps, onTrapTriggered, trapSystem } from './traps'
import { initMinions, minionSystem } from './minions'

// Server-authoritative game (docs: networking/authoritative-servers). Working state lives in memory; only the
// leaderboard is persisted. Clients send intent; every value the server writes is decided here.

type MessageContext = { from: string } | undefined

let heartbeatEntity: Entity
let heartbeatTimer = 0

function heartbeatSystem(dt: number): void {
  heartbeatTimer += dt
  if (heartbeatTimer < HEARTBEAT_INTERVAL_SECONDS) return
  heartbeatTimer = 0
  ServerHeartbeat.getMutable(heartbeatEntity).beat = Date.now()
}

// The server's load, written to its log: how many ticks a second it runs, how long the ships' systems take in one
// tick (the average, and the longest), with how many players and matches. Every LOAD_LOG_SECONDS while a player is
// here, every 10 s in the load test (config.ts, LOAD_TEST). The time the engine spends sending the synced state is
// outside the systems: a tick rate that drops is its sign.
const LOAD_LOG_SECONDS = 60
// A finer clock than Date.now where the runtime has one.
const fine = (globalThis as { performance?: { now?: () => number } }).performance
const clock: () => number = fine && typeof fine.now === 'function' ? () => fine.now!() : () => Date.now()
const load = { since: 0, ticks: 0, spent: 0, longest: 0, tickStart: 0 }

function loadStartSystem(): void {
  load.tickStart = clock()
}

function loadSystem(dt: number): void {
  const took = clock() - load.tickStart
  load.ticks += 1
  load.spent += took
  if (took > load.longest) load.longest = took
  load.since += dt
  if (load.since < (LOAD_TEST ? 10 : LOAD_LOG_SECONDS)) return
  let players = 0
  let matches = 0
  forEachShip(() => {
    players += getPlayerCount()
    if (getPhase() !== Phase.Lobby) matches += 1
  })
  if (players > 0 || LOAD_TEST)
    log(
      `load: ${(load.ticks / load.since).toFixed(1)} ticks/s, systems ${(load.spent / load.ticks).toFixed(2)} ms a tick, longest ${load.longest.toFixed(1)} ms, ${players} players, ${matches} of ${SHIP_COUNT} ships in a match`
    )
  load.since = 0
  load.ticks = 0
  load.spent = 0
  load.longest = 0
}

// Wraps a client message handler: verified sender, roster check, the sender's ship in play (ships.ts), and no
// exception escapes.
function handler<T>(name: string, body: (sender: string, data: T) => void) {
  return (data: T, context?: MessageContext) => {
    try {
      if (!context) return
      const sender = context.from.toLowerCase()
      const ship = shipOfPlayer(sender)
      if (ship === undefined) {
        log(`${name} ignored, sender not in roster: ${sender}`)
        return
      }
      inShip(ship, () => body(sender, data))
    } catch (error) {
      console.error(`[SERVER] ${name} failed`, error)
    }
  }
}

export function initServer(): void {
  log('starting')
  protectSyncedComponents()

  heartbeatEntity = engine.addEntity()
  ServerHeartbeat.create(heartbeatEntity, { beat: Date.now() })
  syncEntity(heartbeatEntity, [ServerHeartbeat.componentId], SyncId.Heartbeat)

  initLeaderboard()
  setShipPhaseProvider(getPhase)
  forEachShip(initShip)

  // The roster and the heartbeat are the scene's; every other system runs once per ship, that ship in play.
  const perShipSystem = (name: string, system: (dt: number) => void) =>
    guardSystem(name, (dt) => {
      forEachShip(() => {
        try {
          system(dt)
        } catch (error) {
          console.error(`[SERVER] ${name} failed`, error)
        }
      })
    })
  engine.addSystem(loadStartSystem)
  engine.addSystem(guardSystem('heartbeatSystem', heartbeatSystem))
  engine.addSystem(guardSystem('rosterSystem', rosterSystem))
  engine.addSystem(perShipSystem('matchSystem', matchSystem))
  engine.addSystem(perShipSystem('mimicSystem', mimicSystem))
  engine.addSystem(perShipSystem('combatSystem', combatSystem))
  engine.addSystem(perShipSystem('consoleSystem', consoleSystem))
  engine.addSystem(perShipSystem('fragmentSystem', fragmentSystem))
  engine.addSystem(perShipSystem('finalSystem', finalSystem))
  engine.addSystem(perShipSystem('purgeSystem', purgeSystem))
  engine.addSystem(perShipSystem('botSystem', botSystem))
  engine.addSystem(perShipSystem('trapSystem', trapSystem))
  engine.addSystem(perShipSystem('growthSystem', growthSystem))
  engine.addSystem(perShipSystem('minionSystem', minionSystem))
  engine.addSystem(perShipSystem('attackPruneSystem', pruneAttacks))
  engine.addSystem(guardSystem('loadSystem', loadSystem))

  room.onMessage(
    'chooseClass',
    handler<{ classId: number }>('chooseClass', (sender, data) => {
      const phase = getPhase()
      if (phase !== Phase.Lobby && phase !== Phase.ClassChoice) return
      if (!isPlayableClass(data.classId)) return
      // A match is full at MATCH_MAX_PLAYERS: a player without a class cannot take a fifth seat.
      if ((getPlayerState(sender)?.classId ?? 0) === 0 && !hasFreeSeat()) {
        log(`class refused to ${sender}: the match is full`)
        return
      }
      setPlayerClass(sender, data.classId)
      log(`class ${data.classId} chosen by ${sender}`)
    })
  )
  registerMessages()
  log('ready')
}

// One ship's match, that ship in play (ships.ts).
function initShip(): void {
  // Order matters for the phase listeners: the mimic leaves at the switch before the draw may call it back.
  initMatch()
  initMimic()
  initConsoles()
  initFragments()
  initFinal()
  initPurge()
  watchLeaderboardRounds()
  // The Shooter's traps catch the computer mimic or the player-boss, wherever its body is.
  initMinions()
  initTraps(() => {
    const mode = getMimicMode()
    if (mode === MimicMode.Computer) return { mode, ...getComputerMimicXZ() }
    if (mode !== MimicMode.Possessed) return null
    const at = getServerPlayerPosition(getBossAddress())
    return at ? { mode, x: at.x, z: at.z } : null
  })
  onTrapTriggered((owner) => {
    // A mimic caught in the middle of a dash stops there (mimic-ai.ts).
    stopDash()
    sendFx('trapped', owner)
    // The trap bites: a hit from the Shooter who set it (no fragment drop).
    applyHeroDamage(owner, ABILITIES.trap.damage, false)
  })
  setHuntLostCheck(heroesBeaten)
  onPhaseChange((phase) => {
    if (phase === Phase.Lobby || phase === Phase.Entrance) resetCombat()
    if (phase !== Phase.Hunt && phase !== Phase.Final) clearAttacks()
  })
}

function registerMessages(): void {
  room.onMessage('attackMimic', handler<Record<string, never>>('attackMimic', (sender) => handleAttackMimic(sender)))
  room.onMessage('attackMinion', handler<{ minionId: number }>('attackMinion', (sender, data) => handleAttackMinion(sender, data.minionId)))
  room.onMessage('summon', handler<Record<string, never>>('summon', (sender) => handleSummon(sender)))
  room.onMessage('takeSeat', handler<{ bot: string }>('takeSeat', (sender, data) => handleTakeSeat(sender, data.bot)))
  // At most one note a second from each player, 160 characters.
  const noteAt = new Map<string, number>()
  room.onMessage(
    'clientNote',
    handler<{ text: string }>('clientNote', (sender, data) => {
      const now = Date.now()
      if (now - (noteAt.get(sender) ?? 0) < 1000) return
      noteAt.set(sender, now)
      log(`client ${sender}: ${String(data.text).slice(0, 160)}`)
    })
  )
  room.onMessage(
    'shoot',
    handler<{ ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; charged: boolean }>('shoot', (sender, data) =>
      handleShot(sender, Vector3.create(data.ox, data.oy, data.oz), Vector3.create(data.dx, data.dy, data.dz), data.charged === true)
    )
  )
  room.onMessage(
    'ability',
    handler<{ slot: number; target: string; dirX: number; dirZ: number }>('ability', (sender, data) =>
      handleAbility(sender, data.slot, data.target, data.dirX, data.dirZ)
    )
  )
  room.onMessage('hitMe', handler<{ attackId: number }>('hitMe', (sender, data) => handleHitMe(sender, data.attackId)))
  room.onMessage('pickFragment', handler<{ fragmentId: number }>('pickFragment', (sender, data) => handlePickFragment(sender, data.fragmentId)))
  room.onMessage('consoleOpen', handler<{ consoleId: number }>('consoleOpen', (sender, data) => handleConsoleOpen(sender, data.consoleId)))
  room.onMessage('consolePanel', handler<{ consoleId: number }>('consolePanel', (sender, data) => handleConsolePanel(sender, data.consoleId)))
  room.onMessage('selfPos', handler<{ x: number; y: number; z: number }>('selfPos', (sender, data) => setReportedPosition(sender, data.x, data.y, data.z)))
  room.onMessage('consoleClose', handler<{ consoleId: number }>('consoleClose', (sender) => handleConsoleClose(sender)))
  room.onMessage('consoleFault', handler<{ consoleId: number }>('consoleFault', (sender, data) => handleConsoleFault(sender, data.consoleId)))
  room.onMessage(
    'bossMove',
    handler<{ kind: number; dirX: number; dirZ: number }>('bossMove', (sender, data) => handleBossMove(sender, data.kind, data.dirX, data.dirZ))
  )
}
