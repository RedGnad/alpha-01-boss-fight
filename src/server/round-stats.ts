import { Phase, Result } from '../shared/config'
import { log } from './log'
import { perShip } from './ships'

// One line per round in the server log, to balance from rounds actually played rather than by guess (founder,
// 20 Nov: "l'équilibrage n'est pas précis, notamment en prenant en compte les consoles"). It reads, for example:
//   round stats {"result":"Heroes","reason":"...","phases":{"Hunt":105,...},"draw":{...},"consoles":[...],"heroes":{...}}
// Read it with: grep "round stats" on the preview log (or `npm run server-logs` once deployed).

type HeroStats = { damageDealt: number; damageTaken: number; downs: number; revivesGiven: number; died: boolean; panels: number }
type ConsoleStats = { panels: number; doneAtSecond: number }

const S = perShip(() => ({
  roundStartedAt: 0,
  phaseStartedAt: 0,
  currentPhase: Phase.Lobby,
  phases: ({}) as Record<string, number>,
  heroes: new Map<string, HeroStats>(),
  consoles: ([]) as ConsoleStats[],
  draw: (null) as { winner: string; candidates: string[]; weights: number[] } | null,
  huntMimicDamage: 0,
  bossDamage: 0,
  // What the consoles' aids dealt to the boss in the final: the turrets and the purges (founder, 22 Nov).
  aidDamage: { turrets: 0, purges: 0 }
}))

function hero(address: string): HeroStats {
  let stats = S.heroes.get(address)
  if (!stats) {
    stats = { damageDealt: 0, damageTaken: 0, downs: 0, revivesGiven: 0, died: false, panels: 0 }
    S.heroes.set(address, stats)
  }
  return stats
}

function seconds(ms: number): number {
  return Math.round(ms / 100) / 10
}

// Called on every phase change (match.ts): a round starts at the entrance, and each phase's length is kept.
export function statsPhase(phase: Phase): void {
  const now = Date.now()
  if (S.phaseStartedAt > 0 && S.currentPhase !== Phase.Lobby && S.currentPhase !== Phase.ClassChoice) {
    const name = Phase[S.currentPhase]
    S.phases[name] = Math.round(((S.phases[name] ?? 0) + seconds(now - S.phaseStartedAt)) * 10) / 10
  }
  if (phase === Phase.Entrance) {
    S.roundStartedAt = now
    S.phases = {}
    S.heroes = new Map()
    S.consoles = []
    S.draw = null
    S.huntMimicDamage = 0
    S.bossDamage = 0
    S.aidDamage = { turrets: 0, purges: 0 }
  }
  S.currentPhase = phase
  S.phaseStartedAt = now
}

// Damage to the mimic: the hunt mimic, or the boss of the final (a player or the computer).
export function statsMimicDamaged(source: string, amount: number): void {
  if (S.currentPhase === Phase.Final) S.bossDamage += amount
  else S.huntMimicDamage += amount
  if (source.startsWith('turret')) S.aidDamage.turrets += amount
  if (source.startsWith('purge')) S.aidDamage.purges += amount
  const address = source.split(' ')[0]
  if (address.startsWith('0x') || address.startsWith('bot:')) hero(address).damageDealt += amount
}

export function statsHeroDamaged(address: string, amount: number): void {
  hero(address).damageTaken += amount
}

export function statsDown(address: string): void {
  hero(address).downs += 1
}

export function statsDeath(address: string): void {
  hero(address).died = true
}

export function statsRevive(helper: string): void {
  if (helper) hero(helper).revivesGiven += 1
}

export function statsPanel(address: string, consoleId: number): void {
  hero(address).panels += 1
  while (S.consoles.length <= consoleId) S.consoles.push({ panels: 0, doneAtSecond: -1 })
  S.consoles[consoleId].panels += 1
}

export function statsConsoleDone(consoleId: number): void {
  while (S.consoles.length <= consoleId) S.consoles.push({ panels: 0, doneAtSecond: -1 })
  S.consoles[consoleId].doneAtSecond = seconds(Date.now() - S.roundStartedAt)
}

export function statsDraw(winner: string, candidates: string[], weights: number[]): void {
  S.draw = { winner, candidates, weights }
}

export function statsEnd(result: Result, reason: string): void {
  if (S.roundStartedAt === 0) return
  statsPhase(S.currentPhase)
  const summary = {
    result: Result[result],
    reason,
    seconds: seconds(Date.now() - S.roundStartedAt),
    phases: S.phases,
    huntMimicDamage: S.huntMimicDamage,
    bossDamage: S.bossDamage,
    aidDamage: S.aidDamage,
    draw: S.draw,
    consoles: S.consoles,
    heroes: Object.fromEntries(S.heroes)
  }
  log(`round stats ${JSON.stringify(summary)}`)
}
