import { engine, Entity, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { CLASS_INFO, ClassId, isPlayableClass, PLAYABLE_CLASSES } from '../shared/classes'
import { PlayerState } from '../shared/components'
import { MATCH_MAX_PLAYERS, Phase, REVIVES_BEFORE_DEATH } from '../shared/config'
import { FIRST_SHIP, isClosed, isInLobby, SHIP_COUNT } from '../shared/ship-layout'
import { log } from './log'
import { currentShip, inShip, perShip, syncShipEntity, toShip } from './ships'

// One synced PlayerState per player present in the scene (docs: networking/authoritative-servers,
// per-player entities with auto network ids), in the roster of the ship the server sent them to.
//
// Which ship (founder, 25 Nov: one lobby per ship, "remplis l'un après l'autre"): a player who arrives goes to the
// first ship whose match has not started and that has a place left (MATCH_MAX_PLAYERS); when every such ship is
// full or playing, to the first ship with a place, where they watch and may take a computer ally's seat (bots.ts);
// else to the ship with the fewest players, to play its next match. Their client moves them there
// (client/ship-space.ts). When a ship comes back to its lobby with more players than a match takes, the last
// arrived move to a ship with room.

const ROSTER_INTERVAL_SECONDS = 0.5
// A player's state between rounds. `lastBoss` is kept: it lowers the chance in the next draw (final.ts).
const FRESH = {
  health: 100,
  maxHealth: 100,
  downed: false,
  dead: false,
  revive: 0,
  bleedOut: 0,
  shielded: false,
  infection: 0,
  revivesLeft: REVIVES_BEFORE_DEATH
}

// Each ship's roster, its computer allies included, and who listens when one of its players leaves.
const S = perShip(() => ({
  playerEntities: new Map<string, Entity>(),
  leaveListeners: ([]) as ((address: string) => void)[]
}))
// The scene's players, whatever their ship: their ship, and the order they arrived in.
const shipOf = new Map<string, number>()
const arrival = new Map<string, number>()
let arrivals = 0
let rosterTimer = 0
// The phase of the ship in play (match.ts; set by server.ts, since match.ts imports this module).
let phaseOfShip: () => Phase = () => Phase.Lobby

export function setShipPhaseProvider(provider: () => Phase): void {
  phaseOfShip = provider
}

export function onPlayerLeft(listener: (address: string) => void): void {
  S.leaveListeners.push(listener)
}

function humansIn(ship: number): number {
  let count = 0
  for (const other of shipOf.values()) if (other === ship) count += 1
  return count
}

function joinable(ship: number): boolean {
  const phase = inShip(ship, phaseOfShip)
  return phase === Phase.Lobby || phase === Phase.ClassChoice
}

// The ships in the order they fill: from FIRST_SHIP on.
function fillOrder(): number[] {
  const order: number[] = []
  for (let i = 0; i < SHIP_COUNT; i++) order.push((FIRST_SHIP + i) % SHIP_COUNT)
  return order
}

function chooseShip(): number {
  const order = fillOrder()
  for (const ship of order) if (joinable(ship) && humansIn(ship) < MATCH_MAX_PLAYERS) return ship
  for (const ship of order) if (humansIn(ship) < MATCH_MAX_PLAYERS) return ship
  let fewest = order[0]
  for (const ship of order) if (humansIn(ship) < humansIn(fewest)) fewest = ship
  return fewest
}

function enter(address: string, ship: number): void {
  shipOf.set(address, ship)
  inShip(ship, () => {
    const entity = engine.addEntity()
    PlayerState.create(entity, {
      address,
      classId: ClassId.None,
      ...FRESH,
      isBot: false,
      lastBoss: false
    })
    syncShipEntity(entity, [PlayerState.componentId])
    S.playerEntities.set(address, entity)
  })
}

function leave(address: string): void {
  const ship = shipOf.get(address)
  if (ship === undefined) return
  shipOf.delete(address)
  inShip(ship, () => {
    const entity = S.playerEntities.get(address)
    if (entity !== undefined) engine.removeEntity(entity)
    S.playerEntities.delete(address)
    for (const listener of S.leaveListeners) listener(address)
  })
}

// A ship back in its lobby with more players than a match takes: the last arrived go to a ship with room.
function spreadCrowds(): void {
  for (let ship = 0; ship < SHIP_COUNT; ship++) {
    if (humansIn(ship) <= MATCH_MAX_PLAYERS || inShip(ship, phaseOfShip) !== Phase.Lobby) continue
    const crowd = Array.from(shipOf.keys())
      .filter((address) => shipOf.get(address) === ship)
      .sort((a, b) => (arrival.get(b) ?? 0) - (arrival.get(a) ?? 0))
    for (const address of crowd) {
      if (humansIn(ship) <= MATCH_MAX_PLAYERS) break
      let room = -1
      for (const other of fillOrder()) if (room < 0 && other !== ship && joinable(other) && humansIn(other) < MATCH_MAX_PLAYERS) room = other
      if (room < 0) break
      leave(address)
      enter(address, room)
      log(`player ${address} moved from ship ${ship} to ship ${room}: ship ${ship} is full`)
    }
  }
}

// The scene's own system (not run once per ship): who is here, and in which ship.
export function rosterSystem(dt: number): void {
  rosterTimer += dt
  if (rosterTimer < ROSTER_INTERVAL_SECONDS) return
  rosterTimer = 0

  const present = new Set<string>()
  for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    const address = identity.address.toLowerCase()
    if (address) present.add(address)
  }

  for (const address of present) {
    if (shipOf.has(address)) continue
    const ship = chooseShip()
    arrival.set(address, ++arrivals)
    enter(address, ship)
    log(`player joined ${address} in ship ${ship}, players: ${present.size}`)
  }

  for (const address of Array.from(shipOf.keys())) {
    if (present.has(address)) continue
    const ship = shipOf.get(address)
    leave(address)
    arrival.delete(address)
    log(`player left ${address} from ship ${ship}, players: ${present.size}`)
  }

  spreadCrowds()
}

// A player of the scene, in any ship.
export function isInRoster(address: string): boolean {
  return shipOf.has(address)
}

// The ship a player was sent to, undefined for a stranger and for a computer ally.
export function shipOfPlayer(address: string): number | undefined {
  return shipOf.get(address)
}

// The players of the ship in play, without its computer allies: who its messages go to.
export function getShipHumans(): string[] {
  const ship = currentShip()
  const humans: string[] = []
  for (const [address, other] of shipOf) if (other === ship) humans.push(address)
  return humans
}

// Humans only: bots never keep a round alive on their own.
export function getPlayerCount(): number {
  return humansIn(currentShip())
}

// Players of the ship in play who hold a class: a match takes MATCH_MAX_PLAYERS of them.
export function hasFreeSeat(): boolean {
  let seated = 0
  for (const entity of S.playerEntities.values()) {
    const state = PlayerState.getOrNull(entity)
    if (state && !state.isBot && state.classId !== ClassId.None) seated += 1
  }
  return seated < MATCH_MAX_PLAYERS
}

// Computer-controlled heroes (docs/state.md, "Always three heroes"). Same synced state as a player.
export function addBot(address: string, classId: ClassId): void {
  if (S.playerEntities.has(address)) return
  const entity = engine.addEntity()
  const maxHealth = CLASS_INFO[classId].maxHealth
  PlayerState.create(entity, { address, classId, ...FRESH, health: maxHealth, maxHealth, isBot: true, lastBoss: false })
  syncShipEntity(entity, [PlayerState.componentId])
  S.playerEntities.set(address, entity)
}

export function removeBot(address: string): void {
  const entity = S.playerEntities.get(address)
  if (entity === undefined || !PlayerState.getOrNull(entity)?.isBot) return
  engine.removeEntity(entity)
  S.playerEntities.delete(address)
}

export function removeBots(): void {
  for (const [address, entity] of Array.from(S.playerEntities)) {
    if (!PlayerState.getOrNull(entity)?.isBot) continue
    engine.removeEntity(entity)
    S.playerEntities.delete(address)
  }
}

export function isBotAddress(address: string): boolean {
  return address.startsWith('bot:')
}

export function getPlayerAddresses(): string[] {
  return Array.from(S.playerEntities.keys()).sort()
}

export function getPlayerState(address: string) {
  const entity = S.playerEntities.get(address)
  return entity !== undefined ? PlayerState.getOrNull(entity) : null
}

export function getMutablePlayerState(address: string) {
  const entity = S.playerEntities.get(address)
  return entity !== undefined ? PlayerState.getMutableOrNull(entity) : null
}

export function setPlayerClass(address: string, classId: ClassId): void {
  const state = getMutablePlayerState(address)
  if (!state || !isPlayableClass(classId)) return
  state.classId = classId
  state.maxHealth = CLASS_INFO[classId].maxHealth
  state.health = state.maxHealth
  state.downed = false
  state.dead = false
}

// A player with a class standing aboard, past the airlock (not in the lobby, inside the hull): the launch (match.ts).
// `placeOf` is where the server holds a player to be, in the base's own metres (combat.ts, getServerPlayerPosition:
// the place the player's own client reports, the server's own reading of the avatar only when no report is fresh).
// Until 26 Nov the launch read the avatar's Transform on the server alone, which the hosted server reads badly
// (the "position check" of combat.ts was added for that): online, the founder crossed the airlock with a class and
// no match started, twice that day, while every local match did.
export function playerAboardWithClass(placeOf: (address: string) => { x: number; z: number } | null): string {
  for (const address of getShipHumans()) {
    if ((getPlayerState(address)?.classId ?? ClassId.None) === ClassId.None) continue
    const at = placeOf(address)
    if (at && !isInLobby(at.x, at.z) && !isClosed(at.x, at.z)) return address
  }
  return ''
}

// Players who did not pick in time get a class at random.
export function assignMissingClasses(): void {
  for (const address of S.playerEntities.keys()) {
    if (getPlayerState(address)?.classId !== ClassId.None) continue
    // A match is full at MATCH_MAX_PLAYERS: whoever is left without a class watches this one.
    if (!hasFreeSeat()) break
    const classId = PLAYABLE_CLASSES[Math.floor(Math.random() * PLAYABLE_CLASSES.length)]
    setPlayerClass(address, classId)
    log(`class ${CLASS_INFO[classId].name} assigned to ${address}`)
  }
}

export function resetPlayersForLobby(): void {
  for (const address of S.playerEntities.keys()) {
    const state = getMutablePlayerState(address)
    if (!state) continue
    state.classId = ClassId.None
    Object.assign(state, FRESH)
  }
}
