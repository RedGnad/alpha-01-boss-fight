import { engine, Entity, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { getPlayer } from '@dcl/sdk/players'
import { BossRig, BotBody, ConsoleState, DrawResult, MatchClock, MatchState, MimicState, PlayerState, ServerHeartbeat } from '../shared/components'
import { MimicMode } from '../shared/config'
import { shipEntities } from './ship-space'

// Read helpers over the state the server syncs. Addresses are always compared in lower case.

export function getMyAddress(): string {
  const player = getPlayer()
  return player ? player.userId.toLowerCase() : ''
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address
  return `${address.slice(0, 6)}..${address.slice(-4)}`
}

// Display name from the avatar profile when the player is in the scene, else a short address.
export function displayName(address: string): string {
  // A computer ally, 'bot:medic' or its replacement 'bot:medic-2' after the mimic took the first (bots.ts).
  if (address.startsWith('bot:')) return `Bot ${address.charAt(4).toUpperCase()}${address.slice(5).replace('-', ' ')}`
  const player = getPlayer({ userId: address })
  return player && player.name ? player.name : shortAddress(address)
}

export function getMatchState() {
  for (const [, value] of shipEntities(MatchState)) return value
  return null
}

export function getSecondsLeft(): number {
  for (const [, value] of shipEntities(MatchClock)) return value.secondsLeft
  return 0
}

// The aid a console gives this round (drawn by the server at the round's start), and whether it has purged in this
// final.
export function getConsoleState(consoleId: number) {
  for (const [, state] of shipEntities(ConsoleState)) if (state.consoleId === consoleId) return state
  return null
}

// The cargo hold's damage boost is on, to the end of the round.
export function isTeamBoosted(): boolean {
  for (const [, value] of shipEntities(MatchClock)) return value.boosted
  return false
}

export function getDrawResult() {
  for (const [, value] of shipEntities(DrawResult)) return value
  return null
}

export function getHeartbeat() {
  for (const [, value] of engine.getEntitiesWith(ServerHeartbeat)) return value
  return null
}

export function getBossRig(): { entity: Entity; address: string } | null {
  for (const [entity, value] of shipEntities(BossRig)) return { entity, address: value.address }
  return null
}

export type PlayerView = {
  address: string
  classId: number
  health: number
  maxHealth: number
  downed: boolean
  dead: boolean
  revive: number
  bleedOut: number
  shielded: boolean
  infection: number
  isBot: boolean
  revivesLeft: number
  lastBoss: boolean
}

export function getPlayers(): PlayerView[] {
  const rows: PlayerView[] = []
  for (const [, value] of shipEntities(PlayerState)) rows.push({ ...value })
  return rows.sort((a, b) => (a.address < b.address ? -1 : 1))
}

export function getMyPlayer(): PlayerView | null {
  const me = getMyAddress()
  if (!me) return null
  for (const [, value] of shipEntities(PlayerState)) if (value.address === me) return { ...value }
  return null
}

// Addresses of every avatar this client sees in the scene, its own included.
export function getPresentAddresses(): string[] {
  const addresses = new Set<string>()
  for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    const address = identity.address.toLowerCase()
    if (address) addresses.add(address)
  }
  const me = getMyAddress()
  if (me) addresses.add(me)
  return Array.from(addresses)
}

// The avatar entity of a player, for camera targets. The local player is engine.PlayerEntity.
export function findPlayerEntity(address: string): Entity | null {
  if (address === getMyAddress()) return engine.PlayerEntity
  for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (identity.address.toLowerCase() === address) return entity
  }
  return null
}

// Where a hero stands: a player's avatar, or a computer ally's synced body.
export function findHeroPosition(address: string): Vector3 | null {
  if (address.startsWith('bot:')) {
    for (const [entity, body] of shipEntities(BotBody)) if (body.address === address) return Transform.getOrNull(entity)?.position ?? null
    return null
  }
  const entity = findPlayerEntity(address)
  return entity !== null ? Transform.getOrNull(entity)?.position ?? null : null
}

// The synced mimic: the computer mimic's entity carries its Transform; in the final against a player-boss the
// same state carries the possessed player's health.
export function getMimic() {
  for (const [entity, state] of shipEntities(MimicState)) return { entity, state }
  return null
}

export function isComputerMimicActive(): boolean {
  return getMimic()?.state.mode === MimicMode.Computer
}

// A hero who can act: has a class, stands, is not dead, is not the boss.
export function isActiveHero(player: PlayerView | null): boolean {
  if (!player || player.classId === 0 || player.downed || player.dead) return false
  return getMatchState()?.bossAddress !== player.address
}
