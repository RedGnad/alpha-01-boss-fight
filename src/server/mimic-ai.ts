import { engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { ClassId } from '../shared/classes'
import { MimicState } from '../shared/components'
import {
  AidKind,
  AttackKind,
  BERSERK,
  COMPUTER_BOSS,
  CREATURE,
  HERO_TEAM_SIZE,
  BOSS_MOVES,
  HUNT_MOVES,
  HuntMode,
  MIMIC,
  MIMIC_AGGRO,
  MIMIC_TURN,
  MIMIC_HOME,
  MimicAction,
  MimicMode,
  Phase,
  Result,
  SLOW_FIELD,
  STAMINA,
  SWITCH_RUSH,
  SyncId
} from '../shared/config'
import { distance2d } from '../shared/geometry'
import { floorHeight, freeDistance, getPatrol, getWaypoints, hasLineOfSight, inReactorHall, isInLobby, onReactorPlatform } from '../shared/ship-layout'
import { AttackRecord, cancelAttack, launchAttack } from './attacks'
import { getServerPlayerPosition, isActiveHero } from './combat'
import { isAidActive } from './consoles'
import { log } from './log'
import { endRound, getBerserkRamp, getMatch, getMutableMatch, getPhase, onPhaseChange } from './match'
import { Navigator } from './nav'
import { getPlayerAddresses, getPlayerState, isBotAddress } from './roster'
import { getTrapSlowFactor, isTrapSlowing } from './traps'
import { statsMimicDamaged } from './round-stats'
import { canSummon, summonAt } from './minions'
import { consoleWorkers } from './consoles'
import { perShip, syncShipEntity, toScene } from './ships'

// The computer mimic (docs/state.md, page 2). In the hunt it is small and fast: it patrols the ring, goes after the
// hero with the most threat among those it knows of (MIMIC_AGGRO in config.ts), chases along the waypoints, and
// attacks with real moves: a visible wind-up, the strike, then a recovery. Solo, when the draw keeps the computer, it returns for the final in a bigger form
// that always knows where the hero is (nobody wins by hiding). The server owns its position; clients smooth it.
// In the final against a player-boss, the same synced state carries the possessed player's health.

type Dash = { fromX: number; fromZ: number; toX: number; toZ: number; startAt: number; travelMs: number }

const S = perShip(() => ({
  entity: undefined as unknown as Entity,
  // Its body is 1.2 m across the middle: a long straight walk keeps 1 m from the walls (nav.ts).
  nav: new Navigator(MIMIC_HOME.x, MIMIC_HOME.z, 1),
  heading: 0,
  // The way it moved this tick (moveToward), which its body turns to only slowly (MIMIC_TURN).
  moveHeading: 0,
  movedThisTick: false,
  target: '',
  lastKnown: (null) as { x: number; z: number } | null,
  lastSeenAt: 0,
  searchUntil: 0,
  patrolIndex: 0,
  action: MimicAction.Idle,
  actionKind: 0,
  actionUntil: 0,
  pending: (null) as AttackRecord | null,
  dash: (null) as Dash | null,
  // The dash's attack while it runs, to call it off if a trap stops the dash.
  dashAttack: 0,
  nextMoveAt: 0,
  huntStartedAt: 0,
  // Set when a hunt starts: its opening call, on the first tick the heroes stand aboard (openingCall).
  openingPending: false,
  lastSyncAt: 0,
  lastRouteKey: '',
  // The boss of the final, played by the computer in a computer ally's place (COMPUTER_BOSS in config.ts).
  bossForm: false,
  retargetAt: 0,
  // Stamina on the killer's model: it sprints while the bar lasts, then walks, out of breath.
  stamina: (STAMINA.mimic.max) as number,
  tired: false,
  exhaustedUntil: 0,
  lastTargetDist: 0,
  lastTargetSampleAt: 0,
  fleeing: false,
  // Aggro: banked threat per hero, who it knows of out of sight, who it gave up on, and when it last hit its target.
  threat: new Map<string, number>(),
  awareUntil: new Map<string, number>(),
  ignoreUntil: new Map<string, number>(),
  // When each hero last solved a panel the mimic heard, and the console lock on one of them (MIMIC_AGGRO.consoleLockMs).
  panelHeardAt: new Map<string, number>(),
  lock: (null) as { address: string; until: number } | null,
  targetSince: 0,
  lastHitTargetAt: 0,
  weighAt: 0,
  carried: { health: 0, maxHealth: 0 },
  // The rush of the switch (SWITCH_RUSH, founder, 21 Nov): the hunt's mimic runs at its drawn host along the
  // corridors, untouchable, and calls the listeners (final.ts) at the contact.
  rushTarget: '',
  rushSpeed: 0,
  rushStartedAt: 0,
  rushListeners: ([]) as (() => void)[]
}))

export function initMimic(): void {
  S.entity = engine.addEntity()
  Transform.create(S.entity, { position: toScene(MIMIC_HOME) })
  MimicState.create(S.entity, {
    mode: MimicMode.None,
    health: 0,
    maxHealth: 0,
    action: MimicAction.Idle,
    actionKind: 0,
    huntMode: HuntMode.Patrol,
    target: '',
    scale: 1,
    tired: false,
    slowed: false,
    rushing: false
  })
  syncShipEntity(S.entity, [Transform.componentId, MimicState.componentId], SyncId.Mimic)
  Transform.validateBeforeChange(S.entity, (value) => value.senderAddress === AUTH_SERVER_PEER_ID)

  onPhaseChange((phase) => {
    if (phase === Phase.Entrance) spawn()
    if (phase === Phase.Hunt) {
      S.huntStartedAt = Date.now()
      S.nextMoveAt = S.huntStartedAt + 1500
      S.openingPending = true
    }
    if (phase === Phase.Switch) {
      const state = MimicState.get(S.entity)
      if (state.mode === MimicMode.Computer) S.carried = { health: state.health, maxHealth: state.maxHealth }
    }
    // At the switch the hunt's mimic stays: it rushes at its host (startRush) and is gone at the contact.
    if (phase === Phase.Lobby || phase === Phase.End) despawn()
  })
}

function resetBrain(): void {
  S.threat.clear()
  S.panelHeardAt.clear()
  S.lock = null
  S.awareUntil.clear()
  S.ignoreUntil.clear()
  S.targetSince = 0
  S.lastHitTargetAt = 0
  S.weighAt = 0
  S.stamina = STAMINA.mimic.max
  S.tired = false
  S.exhaustedUntil = 0
  S.fleeing = false
  S.lastTargetSampleAt = 0
  if (S.pending) cancelAttack(S.pending.id)
  S.pending = null
  S.dash = null
  S.target = ''
  S.lastKnown = null
  S.searchUntil = 0
  S.action = MimicAction.Idle
  S.actionKind = 0
  S.patrolIndex = 0
  S.nav.place(MIMIC_HOME.x, MIMIC_HOME.z)
}

// The mimic's one health bar for the round (founder, 20 Nov): this much per hero of the team, computer allies
// included. Its host carries what is left of it into the final (final.ts, getCarriedHealth).
function healthFor(heroes: number): number {
  return MIMIC.healthPerHero * heroes
}

export function getCarriedHealth(): { health: number; maxHealth: number } {
  return { health: S.carried.health, maxHealth: S.carried.maxHealth }
}

// Seconds from the start of the hunt: the crew's time on the leaderboard when the mimic dies.
export function fightSeconds(): number {
  return Math.max(1, Math.round((Date.now() - S.huntStartedAt) / 1000))
}

function spawn(): void {
  // The computer allies join at the same moment (bots.ts): count the seats, not the bodies.
  const humans = getPlayerAddresses().filter((address) => !isBotAddress(address) && (getPlayerState(address)?.classId ?? 0) !== 0).length
  const heroes = Math.max(HERO_TEAM_SIZE, humans)
  const maxHealth = healthFor(heroes)
  S.carried = { health: maxHealth, maxHealth }
  S.bossForm = false
  resetBrain()
  const state = MimicState.getMutable(S.entity)
  state.mode = MimicMode.Computer
  state.maxHealth = maxHealth
  state.health = maxHealth
  state.scale = 1
  sync(true)
  log(`mimic spawned, health ${maxHealth} for ${heroes} heroes`)
}

function despawn(): void {
  const state = MimicState.getMutable(S.entity)
  if (state.mode === MimicMode.None) return
  log(state.mode === MimicMode.Computer ? 'computer mimic gone' : 'possessed state cleared')
  S.bossForm = false
  resetBrain()
  state.mode = MimicMode.None
  state.scale = 1
  sync(true)
}

// The possessed player's health lives in the same synced state; its position is the player's.
// When the solo draw takes a computer ally (final.ts): the mimic leaves the ally's body where it stood and the
// computer plays the boss of the final (founder, 20 Nov); the switch camera films it growing, client side.
export function startComputerBoss(x: number, z: number, health: number, maxHealth: number): void {
  S.bossForm = true
  resetBrain()
  S.nav.place(x, z)
  const state = MimicState.getMutable(S.entity)
  state.mode = MimicMode.Computer
  state.maxHealth = maxHealth
  state.health = health
  state.scale = COMPUTER_BOSS.scale
  S.nextMoveAt = Date.now() + 2500
  sync(true)
  log(`computer boss, health ${health} / ${maxHealth}`)
}

export function setPossessed(health: number, maxHealth: number): void {
  S.bossForm = false
  resetBrain()
  const state = MimicState.getMutable(S.entity)
  state.mode = MimicMode.Possessed
  state.maxHealth = maxHealth
  state.health = health
  state.scale = 1
  sync(true)
}

export function damagePossessed(amount: number): number {
  const state = MimicState.getMutable(S.entity)
  if (state.mode !== MimicMode.Possessed) return -1
  state.health = Math.max(0, state.health - amount)
  return state.health
}

export function healPossessed(amount: number): void {
  const state = MimicState.getMutable(S.entity)
  if (state.mode !== MimicMode.Possessed || state.health <= 0) return
  state.health = Math.min(state.maxHealth, state.health + amount)
}

export function setPossessedStunned(stunned: boolean): void {
  const state = MimicState.getMutable(S.entity)
  if (state.mode !== MimicMode.Possessed) return
  const next = stunned ? MimicAction.Stunned : MimicAction.Idle
  if (state.action !== next) state.action = next
}

// The full length of the round's one health bar (the purge takes a share of it, purge.ts).
export function getMimicMaxHealth(): number {
  return MimicState.get(S.entity).maxHealth
}

export function getMimicMode(): MimicMode {
  return MimicState.get(S.entity).mode
}

export function getComputerMimic(): { position: Vector3; action: MimicAction; scale: number } | null {
  const state = MimicState.get(S.entity)
  if (state.mode !== MimicMode.Computer) return null
  return { position: Vector3.create(S.nav.x, floorHeight(S.nav.x, S.nav.z), S.nav.z), action: S.action, scale: state.scale }
}

// --- Aggro ---------------------------------------------------------------------------------------------------

function addThreat(address: string, amount: number): void {
  if (!isActiveHero(address) || amount <= 0) return
  S.threat.set(address, (S.threat.get(address) ?? 0) + amount)
  S.awareUntil.set(address, Date.now() + MIMIC_AGGRO.awareMs)
}

function decayThreat(dt: number): void {
  if (S.threat.size === 0) return
  const keep = Math.pow(0.5, (dt * 1000) / MIMIC_AGGRO.halfLifeMs)
  for (const [address, value] of S.threat) {
    const next = value * keep
    if (next < 0.5) S.threat.delete(address)
    else S.threat.set(address, next)
  }
}

// A solved console panel may call the mimic (MIMIC_AGGRO.consoleCallChance, founder, 22 Nov): the k-th panel of a
// console rolls its chance; on a success the mimic comes for whoever solved it, locked on them, unless it is already
// locked on someone else. A failed roll makes no noise.
export function hearConsoleNoise(address: string, x: number, z: number, panelNumber: number): void {
  if (MimicState.get(S.entity).mode !== MimicMode.Computer || S.rushTarget !== '') return
  if (distance2d(S.nav.x, S.nav.z, x, z) > MIMIC_AGGRO.hearingRange || !isActiveHero(address)) return
  const chances = MIMIC_AGGRO.consoleCallChance
  const chance = chances[Math.max(0, Math.min(chances.length, panelNumber) - 1)]
  if (Math.random() >= chance) return
  const now = Date.now()
  log(`console panel ${panelNumber} calls the mimic onto ${address}`)
  S.panelHeardAt.set(address, now)
  addThreat(address, MIMIC_AGGRO.consoleCallThreat)
  if (S.lock && S.lock.address !== address) return
  if (S.target !== address) {
    setTarget(address, now)
  } else if (!S.lock) {
    S.lock = { address, until: now + MIMIC_AGGRO.consoleLockMs }
    log(`mimic locks on ${address} for the console`)
  }
}

// One of its moves landed on a hero: frustration resets when it is the target.
export function onMimicHitHero(address: string): void {
  if (address === S.target) S.lastHitTargetAt = Date.now()
  if (S.lock && S.lock.address === address) {
    log(`mimic lands its hit on ${address}: the console lock ends`)
    S.lock = null
  }
}

function isLockedOn(address: string): boolean {
  return S.lock !== null && S.lock.address === address
}

// How much it wants a hero: banked threat, plus closeness when in sight. -1 when it does not know of them.
function scoreOf(address: string, now: number): number {
  if (!isActiveHero(address) || now < (S.ignoreUntil.get(address) ?? 0)) return -1
  const at = getServerPlayerPosition(address)
  if (!at) return -1
  const dist = distance2d(S.nav.x, S.nav.z, at.x, at.z)
  const sees = dist <= MIMIC.sightRange && hasLineOfSight(S.nav.x, S.nav.z, at.x, at.z)
  const known = sees || now < (S.awareUntil.get(address) ?? 0) || address === S.target
  if (!known) return -1
  const closeness = sees ? MIMIC_AGGRO.proximity * (1 - dist / MIMIC.sightRange) : 0
  return (S.threat.get(address) ?? 0) + closeness
}

function setTarget(address: string, now: number): void {
  if (address === S.target) return
  if (address) log(`mimic turns to ${address}`)
  // Turned by a console it just heard: it locks on the worker (MIMIC_AGGRO.consoleLockMs).
  if (address && now - (S.panelHeardAt.get(address) ?? -Infinity) <= MIMIC_AGGRO.consoleLockWindowMs) {
    S.lock = { address, until: now + MIMIC_AGGRO.consoleLockMs }
    log(`mimic locks on ${address} for the console`)
  } else {
    S.lock = null
  }
  S.target = address
  S.targetSince = now
  S.lastHitTargetAt = 0
  S.lastKnown = null
  S.searchUntil = 0
  S.lastSeenAt = now
  S.nav.clearRoute()
}

// Twice a second: keep the target unless someone else clearly threatens more, or it got nowhere with its target.
function weighTargets(now: number): void {
  if (now < S.weighAt) return
  S.weighAt = now + MIMIC_AGGRO.thinkMs
  // The console lock: nothing pulls it off the worker until it hits them, they fall, or the lock runs out.
  if (S.lock) {
    if (S.lock.address !== S.target || !isActiveHero(S.lock.address)) {
      S.lock = null
    } else if (now >= S.lock.until) {
      log(`mimic's console lock on ${S.lock.address} runs out`)
      S.lock = null
      // The lock's time does not count toward giving up on them.
      S.targetSince = now
    } else {
      return
    }
  }
  let best = ''
  let bestScore = -1
  for (const address of getPlayerAddresses()) {
    if (address === S.target) continue
    const score = scoreOf(address, now)
    if (score > bestScore) {
      bestScore = score
      best = address
    }
  }
  if (!S.target) {
    if (best && bestScore >= 0) setTarget(best, now)
    return
  }
  // Frustrated: no hit on its target for a while, it gives up on them and turns to another hero it knows of.
  if (best && now - Math.max(S.targetSince, S.lastHitTargetAt) > MIMIC_AGGRO.frustrationMs) {
    S.ignoreUntil.set(S.target, now + MIMIC_AGGRO.ignoreMs)
    log(`mimic gives up on ${S.target}`)
    setTarget(best, now)
    return
  }
  if (now - S.targetSince < MIMIC_AGGRO.commitMs) return
  const current = scoreOf(S.target, now)
  if (best && bestScore > Math.max(1, current) * MIMIC_AGGRO.switchFactor) setTarget(best, now)
}

export function onRushContact(listener: () => void): void {
  S.rushListeners.push(listener)
}

export function isRushing(): boolean {
  return S.rushTarget !== ''
}

// A trap closes on the mimic in the middle of its dash: the dash ends where it is, and its blow with it (founder, 27
// Nov: "le trap du shooter ne bloque pas le mimic s'il fait une ruée, c'est dommage": the dash is a scripted run from
// one place to another, which the trap's hold, a speed of 0 for its walk, did not touch). The computer's mimic only:
// a player-boss's dash is run by that player's own client.
export function stopDash(): void {
  if (!S.dash) return
  S.dash = null
  cancelAttack(S.dashAttack)
  S.action = MimicAction.Recovery
  S.actionUntil = Date.now() + MIMIC.recoveryMs
  sync(true)
  log('the mimic\'s dash is stopped by a trap')
}

// False when there is no hunt's mimic left to rush (the caller possesses at once).
export function startRush(target: string): boolean {
  const state = MimicState.getMutable(S.entity)
  if (state.mode !== MimicMode.Computer) return false
  if (S.pending) cancelAttack(S.pending.id)
  S.pending = null
  S.dash = null
  S.action = MimicAction.Idle
  S.nav.clearRoute()
  const at = getServerPlayerPosition(target)
  const distance = at ? S.nav.pathDistance(at.x, at.z) : 0
  S.rushTarget = target
  S.rushSpeed = Math.max(SWITCH_RUSH.minSpeed, distance / SWITCH_RUSH.maxSeconds)
  S.rushStartedAt = Date.now()
  state.rushing = true
  state.action = MimicAction.Idle
  state.target = target
  log(`mimic rushes at ${target}, ${Math.round(distance)} m at ${S.rushSpeed.toFixed(1)} m/s`)
  return true
}

function endRush(): void {
  S.rushTarget = ''
  const state = MimicState.getMutable(S.entity)
  if (state.rushing) state.rushing = false
  for (const listener of S.rushListeners) listener()
}

// The speed is set again on every step from the path still to run and the time left, so the corridors' turns never
// make it late (measured on 21 Nov: a 70 m rush at a fixed 20 m/s took 5 s, not 3.5).
function rushStep(dt: number, now: number): void {
  const at = getServerPlayerPosition(S.rushTarget)
  const late = now > S.rushStartedAt + (SWITCH_RUSH.maxSeconds + 1) * 1000
  if (!at || late || distance2d(S.nav.x, S.nav.z, at.x, at.z) <= SWITCH_RUSH.contactRange) {
    endRush()
    return
  }
  const left = Math.max(0.4, SWITCH_RUSH.maxSeconds - (now - S.rushStartedAt) / 1000)
  S.rushSpeed = Math.max(SWITCH_RUSH.minSpeed, S.nav.pathDistance(at.x, at.z) / left)
  moveToward(at.x, at.z, S.rushSpeed, dt)
}

export function damageComputerMimic(amount: number, source: string): void {
  const state = MimicState.getMutable(S.entity)
  if (state.mode !== MimicMode.Computer || state.health <= 0 || S.rushTarget !== '') return
  statsMimicDamaged(source, Math.min(amount, state.health))
  const bulwark = getPlayerState(source)?.classId === ClassId.Bulwark
  addThreat(source, amount * MIMIC_AGGRO.perDamage * (bulwark ? MIMIC_AGGRO.bulwarkFactor : 1))
  state.health = Math.max(0, state.health - amount)
  if (!S.bossForm) S.carried = { health: state.health, maxHealth: state.maxHealth }
  if (state.health > 0) return
  // One bar for the round: emptied, in the hunt as in the final, the mimic dies and the heroes win.
  const seconds = fightSeconds()
  getMutableMatch().teamTime = seconds
  const phase = getPhase()
  if (phase === Phase.Hunt) {
    log(`hunt mimic killed by ${source} after ${seconds} s`)
    endRound(Result.Heroes, `mimic destroyed in the hunt by ${source}`, `The heroes destroyed the ${CREATURE.name}`)
  } else if (phase === Phase.Final) {
    endRound(Result.Heroes, `computer boss destroyed by ${source}`, `The heroes destroyed the ${CREATURE.name}`)
  }
}

// The Bulwark's charge stuns only during a wind-up (page 3): the move is cancelled.
// Shoved by the Bulwark's charge: moved up to `metres` along a direction, short of the walls, without stopping what
// it is doing. Not while it is stunned, winding up or rushing to a host.
export function pushComputerMimic(dirX: number, dirZ: number, metres: number): void {
  if (MimicState.get(S.entity).mode !== MimicMode.Computer || S.action === MimicAction.Stunned || S.action === MimicAction.Windup || isRushing()) return
  const reach = freeDistance(S.nav.x, S.nav.z, dirX, dirZ, metres, MIMIC.radius)
  if (reach > 0.05) S.nav.place(S.nav.x + dirX * reach, S.nav.z + dirZ * reach)
}

export function stunComputerMimic(source: string): boolean {
  if (MimicState.get(S.entity).mode !== MimicMode.Computer || S.action !== MimicAction.Windup) return false
  if (S.pending) cancelAttack(S.pending.id)
  S.pending = null
  S.action = MimicAction.Stunned
  S.actionUntil = Date.now() + MIMIC.stunMs
  addThreat(source, MIMIC_AGGRO.stun)
  log(`mimic stunned by ${source}`)
  sync(true)
  return true
}

// The hunt mimic, or the boss of the final when the computer plays it (bigger and harder, COMPUTER_BOSS). The berserk
// belongs to the final; the force field and the traps work in both (traps.ts).
function speedFactor(): number {
  let factor = S.bossForm ? COMPUTER_BOSS.speedFactor : 1
  if (getMatch().berserk) factor *= BERSERK.speedFactor
  const inField = inReactorHall(S.nav.x, S.nav.z)
  // The bridge's force field works from its console's reboot, in the hunt too (founder, 23 Nov).
  if (inField && isAidActive(AidKind.ReactorLock)) factor *= SLOW_FIELD.speedFactor
  return factor * getTrapSlowFactor()
}

function damageFactor(): number {
  return (S.bossForm ? COMPUTER_BOSS.damageFactor : 1) * (getMatch().berserk ? BERSERK.damageFactor * getBerserkRamp() : 1)
}

function reachFactor(): number {
  return S.bossForm ? COMPUTER_BOSS.reachFactor : 1
}

// The boss of the final knows where every hero is ("nobody wins by hiding"): the nearest one through the corridors.

function nearestByPath(addresses: string[]): string {
  let best = ''
  let bestDist = Infinity
  for (const address of addresses) {
    if (!isActiveHero(address)) continue
    const at = getServerPlayerPosition(address)
    if (!at) continue
    const dist = S.nav.pathDistance(at.x, at.z)
    if (dist < bestDist) {
      bestDist = dist
      best = address
    }
  }
  return best
}

function startMove(kind: AttackKind, toX: number, toZ: number): boolean {
  const dx = toX - S.nav.x
  const dz = toZ - S.nav.z
  const length = Math.sqrt(dx * dx + dz * dz) || 1
  const dir = { x: dx / length, z: dz / length }
  const reach = reachFactor()
  const damage = (base: number) => Math.round(base * damageFactor())
  const base = { x: S.nav.x, z: S.nav.z, dirX: dir.x, dirZ: dir.z, length: 0, width: 0, radius: 0 }

  if (kind === AttackKind.Slam) {
    const move = HUNT_MOVES.slam
    const lineLength = Math.max(1.5, freeDistance(S.nav.x, S.nav.z, dir.x, dir.z, move.reach * reach, 0.2))
    // The boss of the final strikes on the boss's own delay (BOSS_MOVES), the hunt's creature on its own.
    const windupMs = S.bossForm ? BOSS_MOVES.slam.windupMs : move.windupMs
    S.pending = launchAttack(kind, '', damage(move.damage), windupMs, 0, { ...base, length: lineLength, width: move.width * reach })
  } else if (kind === AttackKind.Spin) {
    const move = HUNT_MOVES.spin
    S.pending = launchAttack(kind, '', damage(move.damage), move.windupMs, 0, { ...base, dirX: 0, dirZ: 0, radius: move.radius * reach })
  } else {
    const move = HUNT_MOVES.dash
    const trail = freeDistance(S.nav.x, S.nav.z, dir.x, dir.z, move.length * reach, 0.8)
    if (trail < 3) return false
    S.pending = launchAttack(kind, '', damage(move.damage), move.windupMs, move.travelMs, { ...base, length: trail, width: move.width * reach })
    S.pending.trail = { dirX: dir.x, dirZ: dir.z, length: trail }
  }
  S.heading = Math.atan2(dir.x, dir.z)
  S.action = MimicAction.Windup
  S.actionKind = kind
  S.actionUntil = S.pending.hitAt
  sync(true)
  return true
}

// Picks a move for the distance to the target, or none. A hero running away gets the dash.
function tryAttack(at: { x: number; z: number }, now: number): void {
  if (now < S.nextMoveAt) return
  const dist = distance2d(S.nav.x, S.nav.z, at.x, at.z)
  const reach = reachFactor()
  const dashRange = dist >= HUNT_MOVES.dash.minDistance && dist <= HUNT_MOVES.dash.length * reach * 0.7
  let started = false
  if (S.fleeing && dashRange) {
    started = startMove(AttackKind.Dash, at.x, at.z)
  } else if (dist <= HUNT_MOVES.spin.radius * reach * 0.8 && Math.random() < 0.35) {
    started = startMove(AttackKind.Spin, at.x, at.z)
  } else if (dist <= HUNT_MOVES.slam.reach * reach) {
    started = startMove(AttackKind.Slam, at.x, at.z)
  } else if (dashRange && Math.random() < 0.5) {
    started = startMove(AttackKind.Dash, at.x, at.z)
  } else {
    return
  }
  if (!started) S.nextMoveAt = now + 600
}

function updateAction(now: number): void {
  if (S.action === MimicAction.Windup && now >= S.actionUntil) {
    S.action = MimicAction.Strike
    const trail = S.pending?.trail
    if (S.actionKind === AttackKind.Dash && trail && isTrapSlowing()) {
      // Held by a trap before it could go: the dash is called off, with the blow it carried.
      cancelAttack(S.pending!.id)
      S.actionUntil = now + 250
    } else if (S.actionKind === AttackKind.Dash && trail) {
      S.dashAttack = S.pending!.id
      S.dash = {
        fromX: S.nav.x,
        fromZ: S.nav.z,
        toX: S.nav.x + trail.dirX * trail.length,
        toZ: S.nav.z + trail.dirZ * trail.length,
        startAt: now,
        travelMs: HUNT_MOVES.dash.travelMs
      }
      S.actionUntil = now + HUNT_MOVES.dash.travelMs
    } else {
      S.actionUntil = now + 250
    }
    S.pending = null
    sync(true)
  } else if (S.action === MimicAction.Strike) {
    if (S.dash) {
      const t = Math.min(1, (now - S.dash.startAt) / S.dash.travelMs)
      S.nav.place(S.dash.fromX + (S.dash.toX - S.dash.fromX) * t, S.dash.fromZ + (S.dash.toZ - S.dash.fromZ) * t)
    }
    if (now >= S.actionUntil) {
      S.dash = null
      S.action = MimicAction.Recovery
      S.actionUntil = now + MIMIC.recoveryMs
      sync(true)
    }
  } else if (S.action === MimicAction.Recovery && now >= S.actionUntil) {
    S.action = MimicAction.Idle
    S.actionKind = 0
    S.nextMoveAt = now + MIMIC.attackGapMs * (getMatch().berserk ? BERSERK.cooldownFactor : 1)
    sync(true)
  } else if (S.action === MimicAction.Stunned && now >= S.actionUntil) {
    S.action = MimicAction.Recovery
    S.actionUntil = now + 400
    sync(true)
  }
}

function setHuntMode(mode: HuntMode): void {
  const state = MimicState.get(S.entity)
  if (state.huntMode !== mode || state.target !== S.target) {
    const mutable = MimicState.getMutable(S.entity)
    mutable.huntMode = mode
    mutable.target = S.target
  }
}

function moveToward(x: number, z: number, speed: number, dt: number): boolean {
  const beforeX = S.nav.x
  const beforeZ = S.nav.z
  const arrived = S.nav.follow(x, z, speed, dt)
  if (S.nav.routeKey !== S.lastRouteKey) {
    S.lastRouteKey = S.nav.routeKey
    if (S.lastRouteKey) log(`mimic route ${S.lastRouteKey}`)
  }
  const mx = S.nav.x - beforeX
  const mz = S.nav.z - beforeZ
  if (mx * mx + mz * mz > 0.000001) {
    S.moveHeading = Math.atan2(mx, mz)
    S.movedThisTick = true
  }
  return arrived
}

// Sprint speed while the bar lasts; walking once it is empty, until it refills to mimicResumeAt.
function chaseSpeed(dt: number, now: number): number {
  if (!S.tired && S.stamina > 0) {
    S.stamina = Math.max(0, S.stamina - STAMINA.mimic.drainPerSecond * dt)
    if (S.stamina === 0) {
      S.tired = true
      S.exhaustedUntil = now + STAMINA.exhaustMs
    }
    return MIMIC.chaseSpeed * speedFactor()
  }
  return MIMIC.patrolSpeed * speedFactor()
}

function recover(dt: number, now: number): void {
  if (now < S.exhaustedUntil) return
  S.stamina = Math.min(STAMINA.mimic.max, S.stamina + STAMINA.mimic.regenPerSecond * dt)
  if (S.tired && S.stamina >= STAMINA.mimicResumeAt) S.tired = false
}

// Whether the target is moving away, sampled a few times a second: the dash is the answer to a runner.
function sampleFleeing(at: { x: number; z: number }, now: number): void {
  if (now - S.lastTargetSampleAt < 250) return
  const dist = distance2d(S.nav.x, S.nav.z, at.x, at.z)
  S.fleeing = S.lastTargetSampleAt > 0 && dist > S.lastTargetDist + 0.4
  S.lastTargetDist = dist
  S.lastTargetSampleAt = now
}

function think(dt: number, now: number): void {
  let sprinting = false
  const sprint = () => {
    sprinting = true
    return chaseSpeed(dt, now)
  }
  thinkMove(dt, now, sprint)
  if (!sprinting) recover(dt, now)
}

function thinkMove(dt: number, now: number, sprint: () => number): void {
  if (S.target && !isActiveHero(S.target)) {
    // A downed hero is left behind: it looks for someone still standing.
    S.target = ''
    S.lastKnown = null
    S.nav.clearRoute()
  }
  // The computer boss walks to the reactor's centre to summon the small mimics whenever it may (minions.ts).
  if (S.bossForm && canSummon(now)) {
    setHuntMode(HuntMode.Chase)
    if (onReactorPlatform(S.nav.x, S.nav.z)) {
      summonAt(S.nav.x, S.nav.z, 'the computer boss')
      return
    }
    moveToward(MIMIC_HOME.x, MIMIC_HOME.z, sprint(), dt)
    return
  }
  if (S.bossForm) {
    if (!S.target || now >= S.retargetAt) {
      // Whoever works a console first: each one completed purges the reactor (founder, 21 Nov).
      S.target = nearestByPath(consoleWorkers()) || nearestByPath(getPlayerAddresses())
      S.retargetAt = now + 1000
    }
  } else {
    weighTargets(now)
  }

  if (!S.target) {
    setHuntMode(HuntMode.Patrol)
    const point = getWaypoints()[getPatrol()[S.patrolIndex % getPatrol().length]]
    if (moveToward(point.x, point.z, MIMIC.patrolSpeed * speedFactor(), dt)) S.patrolIndex = (S.patrolIndex + 1) % getPatrol().length
    return
  }

  const at = getServerPlayerPosition(S.target)
  const sees = at !== null && hasLineOfSight(S.nav.x, S.nav.z, at.x, at.z)
  if (sees && at) {
    S.lastKnown = { x: at.x, z: at.z }
    S.lastSeenAt = now
    S.searchUntil = 0
    setHuntMode(HuntMode.Chase)
    S.nav.clearRoute()
    const gap = distance2d(S.nav.x, S.nav.z, at.x, at.z)
    const standOff = MIMIC.standOff * (S.bossForm ? COMPUTER_BOSS.scale * 0.8 : 1)
    if (gap > standOff) {
      const ratio = (gap - standOff) / gap
      moveToward(S.nav.x + (at.x - S.nav.x) * ratio, S.nav.z + (at.z - S.nav.z) * ratio, sprint(), dt)
    } else {
      S.heading = Math.atan2(at.x - S.nav.x, at.z - S.nav.z)
    }
    sampleFleeing(at, now)
    tryAttack(at, now)
    return
  }

  // The boss of the final, or a target lost a moment ago: keep tracking it through the corridors.
  if (at && (S.bossForm || isLockedOn(S.target) || now - S.lastSeenAt < MIMIC.trackMs)) {
    setHuntMode(HuntMode.Chase)
    S.lastKnown = { x: at.x, z: at.z }
    moveToward(at.x, at.z, sprint(), dt)
    return
  }

  if (S.lastKnown) {
    setHuntMode(HuntMode.Chase)
    // Searching on the spot costs no stamina.
    const there = S.searchUntil !== 0 || distance2d(S.nav.x, S.nav.z, S.lastKnown.x, S.lastKnown.z) < 0.05
    if (there || moveToward(S.lastKnown.x, S.lastKnown.z, sprint(), dt)) {
      if (S.searchUntil === 0) S.searchUntil = now + MIMIC.searchMs
      setHuntMode(HuntMode.Search)
      if (now >= S.searchUntil) {
        S.target = ''
        S.lastKnown = null
        S.nav.clearRoute()
      }
    }
    return
  }
  S.target = ''
}

function sync(force = false): void {
  const now = Date.now()
  if (!force && now - S.lastSyncAt < MIMIC.syncEveryMs) return
  S.lastSyncAt = now
  const transform = Transform.getMutable(S.entity)
  transform.position = toScene(Vector3.create(S.nav.x, floorHeight(S.nav.x, S.nav.z), S.nav.z))
  transform.rotation = Quaternion.fromEulerDegrees(0, (S.heading * 180) / Math.PI, 0)
  const state = MimicState.get(S.entity)
  if (state.mode === MimicMode.Computer && (state.action !== S.action || state.actionKind !== S.actionKind || state.tired !== S.tired)) {
    const mutable = MimicState.getMutable(S.entity)
    mutable.action = S.action
    mutable.actionKind = S.actionKind
    mutable.tired = S.tired
  }
}

// The trap's slow, on the synced state for every client (the possessed player's client applies it to its speed).
function syncSlowed(): void {
  const state = MimicState.get(S.entity)
  const slowed = state.mode !== MimicMode.None && isTrapSlowing()
  if (state.slowed !== slowed) MimicState.getMutable(S.entity).slowed = slowed
}

export function getComputerMimicXZ(): { x: number; z: number } {
  return { x: S.nav.x, z: S.nav.z }
}

// The body turns on its own, not with every change of way (MIMIC_TURN; founder, 23 Nov): toward its prey when it has
// one in reach of its senses, else toward where it goes, at a limited rate. Its attacks still face their strike at
// once (tryAttack), and it holds still while one plays.
function turnBody(dt: number): void {
  // Its prey counts when it sees it, close: tracked through the walls, it would walk whole corridors sideways.
  const seen = S.target && S.rushTarget === '' ? getServerPlayerPosition(S.target) : null
  const prey =
    seen && distance2d(S.nav.x, S.nav.z, seen.x, seen.z) <= MIMIC.sightRange && hasLineOfSight(S.nav.x, S.nav.z, seen.x, seen.z) ? seen : null
  const goal = prey ? Math.atan2(prey.x - S.nav.x, prey.z - S.nav.z) : S.movedThisTick ? S.moveHeading : null
  S.movedThisTick = false
  if (goal === null) return
  const diff = Math.atan2(Math.sin(goal - S.heading), Math.cos(goal - S.heading))
  const rate = ((prey ? MIMIC_TURN.preyDegPerSecond : MIMIC_TURN.wanderDegPerSecond) * Math.PI) / 180
  const step = rate * dt
  S.heading += Math.max(-step, Math.min(step, diff))
}

export function mimicSystem(dt: number): void {
  syncSlowed()
  if (MimicState.get(S.entity).mode !== MimicMode.Computer) return
  if (S.rushTarget !== '') {
    rushStep(dt, Date.now())
    turnBody(dt)
    sync()
    return
  }
  decayThreat(dt)
  const phase = getPhase()
  if (phase !== Phase.Hunt && phase !== Phase.Final) return
  const now = Date.now()
  if (phase === Phase.Hunt && S.openingPending) openingCall(now)
  updateAction(now)
  if (S.action === MimicAction.Idle) {
    think(dt, now)
    turnBody(dt)
  }
  sync()
}

// The hunt's opening (founder, 23 Nov: "au démarrage le mimic part de l'autre côté au lieu d'aller au contact"): it
// knows of nobody yet and would start its patrol wherever the ring's first point lies, so it goes straight for the
// nearest hero instead, through the corridors, locked on them until it lands a hit or the console lock's time runs out.
function openingCall(now: number): void {
  const heroes = getPlayerAddresses().filter((address) => isActiveHero(address) && !isInLobbyAt(address))
  if (heroes.length === 0) return
  S.openingPending = false
  const prey = nearestByPath(heroes)
  if (!prey) return
  addThreat(prey, MIMIC_AGGRO.consoleCallThreat)
  setTarget(prey, now)
  S.lock = { address: prey, until: now + MIMIC_AGGRO.consoleLockMs }
  log(`the hunt opens: the mimic goes for ${prey}`)
}

function isInLobbyAt(address: string): boolean {
  const at = getServerPlayerPosition(address)
  return at === null || isInLobby(at.x, at.z)
}
