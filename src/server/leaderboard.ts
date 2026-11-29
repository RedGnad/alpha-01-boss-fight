import { AvatarBase, engine, Entity, PlayerIdentityData } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import { Storage } from '@dcl/sdk/server'
import { Leaderboard } from '../shared/components'
import { LEADERBOARD_KEY, LEADERBOARD_SIZE, Phase, SyncId } from '../shared/config'
import { log } from './log'
import { getMatch, onPhaseChange } from './match'
import { getPlayerAddresses, getPlayerState } from './roster'

// Team times against the mimic, from the start of the hunt to its death (docs/state.md), kept in memory and written to
// Storage once per round, at the end screen (docs: networking/authoritative-servers, Data Storage:
// save at checkpoints, read before writing, check every write).

type Entry = { names: string; seconds: number }

let boardEntity: Entity
let entries: Entry[] = []
// Never write before the stored board was read: a failed read must not erase it.
let loaded = false

export function initLeaderboard(): void {
  boardEntity = engine.addEntity()
  Leaderboard.create(boardEntity, { names: [], seconds: [], latestIndex: -1 })
  syncEntity(boardEntity, [Leaderboard.componentId], SyncId.Leaderboard)
  load().catch((error) => console.error('[SERVER] leaderboard load failed', error))
}

// One board for every ship (server/ships.ts): each ship's match writes its time to it. Called once per ship.
export function watchLeaderboardRounds(): void {
  onPhaseChange((phase) => {
    if (phase === Phase.End) recordRound()
  })
}

function sanitize(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((row) => row && typeof row.names === 'string' && typeof row.seconds === 'number' && row.seconds > 0)
    .map((row) => ({ names: String(row.names).slice(0, 80), seconds: Math.round(row.seconds) }))
}

async function load(): Promise<void> {
  try {
    const stored = await Storage.get<unknown>(LEADERBOARD_KEY)
    entries = sanitize(stored)
    loaded = true
    publish(-1)
    log(`leaderboard loaded, ${entries.length} entries`)
  } catch (error) {
    log('leaderboard read failed, it will not be written this session')
  }
}

function publish(latestIndex: number): void {
  const board = Leaderboard.getMutable(boardEntity)
  board.names = entries.map((entry) => entry.names)
  board.seconds = entries.map((entry) => entry.seconds)
  board.latestIndex = latestIndex
}

function playerName(address: string): string {
  if (address.startsWith('bot:')) return ''
  for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (identity.address.toLowerCase() !== address) continue
    const name = AvatarBase.getOrNull(entity)?.name
    if (name) return name
  }
  return `${address.slice(0, 6)}..${address.slice(-4)}`
}

function recordRound(): void {
  const seconds = getMatch().teamTime
  if (seconds <= 0) {
    publish(-1)
    return
  }
  const team = getPlayerAddresses()
    .filter((address) => (getPlayerState(address)?.classId ?? 0) !== 0)
    .map(playerName)
    .filter((name) => name !== '')
    .join(', ')
  const entry = { names: team || 'Unknown team', seconds }
  entries.push(entry)
  entries.sort((a, b) => a.seconds - b.seconds)
  entries = entries.slice(0, LEADERBOARD_SIZE)
  publish(entries.indexOf(entry))
  if (!loaded) return
  Storage.set(LEADERBOARD_KEY, entries)
    .then((saved) => {
      if (!saved) log('leaderboard not saved, kept in memory')
    })
    .catch((error) => console.error('[SERVER] leaderboard save failed', error))
}
