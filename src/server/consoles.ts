import { engine, Entity } from '@dcl/sdk/ecs'
import { ConsoleState } from '../shared/components'
import { AID_LABEL, AID_SUMMARY, AidKind, CONSOLE, CONSOLE_AIDS, CONSOLE_GAME_NAME, ConsoleGameKind, ConsoleId, INFECTION_GAIN, panelsOf, Phase, SyncId, TURRET_POSTS } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { CONSOLE_SPOTS } from '../shared/ship-layout'
import { addInfection, dropSupplies, getServerPlayerPosition, isActiveHero, sendFx } from './combat'
import { startPurge } from './purge'
import { log } from './log'
import { announce, getPhase, onBerserk, onPhaseChange } from './match'
import { hearConsoleNoise } from './mimic-ai'
import { isBotAddress } from './roster'
import { statsConsoleDone, statsPanel } from './round-stats'
import { perShip, syncShipEntity } from './ships'

// Consoles: optional missions in the side rooms (docs/state.md, "Consoles: the micro-game").
// A player at a console opens the wire game; each solved panel counts toward the reboot, with up to three players
// at once, each on their own panel. A hit closes the game for the player hit.
// - In the hunt, a rebooted console gives a combat aid (a turret firing at once, or the final's slowing field); each
//   panel raises its solver's infection (like
//   Forsaken's generators giving Malice).
// - In the final, the consoles are the ship's purge controls (founder, 21 Nov): a completed one purges the reactor
//   (purge.ts) and starts again from zero.
// The computer allies (founder, 21 Nov; bots.ts): one at most at a time, on a console no player works, after a
// fairly random wait, at half a player's pace; it leaves when a player comes to that console.
// The puzzle itself runs on the client; the server checks who works where and how fast panels come in.

const SYNC_IDS = [SyncId.ConsoleWest, SyncId.ConsoleNorth, SyncId.ConsoleEast]
const S = perShip(() => ({
  entities: ([]) as Entity[],
  panels: [0, 0, 0],
  workers: ([new Set(), new Set(), new Set()]) as Set<string>[],
  lastPanelAt: new Map<string, number>()
}))

function zoneOf(consoleId: number): { x: number; z: number } {
  const spot = CONSOLE_SPOTS.find((s) => s.name === CONSOLE_AIDS[consoleId].name)
  return spot ? spot.zone : { x: 0, z: 0 }
}

export function initConsoles(): void {
  for (const station of CONSOLE_AIDS) {
    const entity = engine.addEntity()
    ConsoleState.create(entity, { consoleId: station.id, progress: 0, done: false, workers: 0, aid: station.aid, game: station.id % 3, purged: false })
    syncShipEntity(entity, [ConsoleState.componentId], SYNC_IDS[station.id])
    S.entities.push(entity)
  }
  onPhaseChange((phase) => {
    if (phase === Phase.Entrance || phase === Phase.Lobby) resetConsoles()
    if (phase === Phase.Entrance) drawAids()
    // The final's purge starts every console from zero; the aids the hunt turned on stay on.
    if (phase === Phase.Final) resetProgress()
    if (!isWorkPhase(phase)) for (const station of CONSOLE_AIDS) clearWorkers(station.id)
  })
  // The berserk: the consoles that purged in this final can purge again (founder, 25 Nov), so a boss that flees can
  // still be brought down; the ones still in progress keep their panels.
  onBerserk(() => {
    for (const station of CONSOLE_AIDS) {
      const state = ConsoleState.getMutable(S.entities[station.id])
      if (!state.purged) continue
      state.purged = false
      S.panels[station.id] = 0
      state.progress = 0
    }
    log('berserk: the spent consoles can purge again')
  })
}

function isWorkPhase(phase: Phase): boolean {
  return phase === Phase.Hunt || phase === Phase.Final
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const swap = items[i]
    items[i] = items[j]
    items[j] = swap
  }
  return items
}

// Which console gives which aid, drawn at each round's start (founder, 24 Nov: "il faudrait tirer au début de partie
// quelle console fait quoi"): a shuffle of the three aids, synced to everyone in ConsoleState.aid. With it, which
// micro-game each console plays (CONSOLE_GAMES; founder, 24 Nov: "3 mini-jeux... randomisés"), all three different.
function drawAids(): void {
  const aids = shuffle(CONSOLE_AIDS.map((station) => station.aid))
  const games = shuffle([ConsoleGameKind.Wiring, ConsoleGameKind.Gauge, ConsoleGameKind.Keypad])
  CONSOLE_AIDS.forEach((station, i) => {
    const state = ConsoleState.getMutable(S.entities[station.id])
    state.aid = aids[i]
    state.game = games[i % games.length]
  })
  log(`console draw: ${CONSOLE_AIDS.map((station, i) => `${station.place} ${AID_LABEL[aids[i]]} (${CONSOLE_GAME_NAME[games[i % games.length]]})`).join(', ')}`)
}

export function aidOf(consoleId: number): AidKind {
  return ConsoleState.get(S.entities[consoleId]).aid as AidKind
}

// Whether the console can be worked now: in the hunt until it is online, in the final until it has purged (founder,
// 24 Nov: once each).
function isWorkable(consoleId: number): boolean {
  const phase = getPhase()
  if (phase === Phase.Final) return !ConsoleState.get(S.entities[consoleId]).purged
  return phase === Phase.Hunt && !ConsoleState.get(S.entities[consoleId]).done
}

function resetProgress(): void {
  S.lastPanelAt.clear()
  for (const station of CONSOLE_AIDS) {
    S.panels[station.id] = 0
    const state = ConsoleState.getMutable(S.entities[station.id])
    if (state.purged) state.purged = false
    if (state.progress !== 0) state.progress = 0
  }
}

function resetConsoles(): void {
  S.lastPanelAt.clear()
  for (const station of CONSOLE_AIDS) {
    S.panels[station.id] = 0
    S.workers[station.id].clear()
    const state = ConsoleState.getMutable(S.entities[station.id])
    state.progress = 0
    state.done = false
    state.workers = 0
    state.purged = false
  }
}

function syncWorkers(consoleId: number): void {
  const state = ConsoleState.getMutable(S.entities[consoleId])
  if (state.workers !== S.workers[consoleId].size) state.workers = S.workers[consoleId].size
}

function clearWorkers(consoleId: number): void {
  S.workers[consoleId].clear()
  syncWorkers(consoleId)
}

function validConsole(consoleId: number): boolean {
  return Number.isInteger(consoleId) && consoleId >= 0 && consoleId < CONSOLE_AIDS.length
}

function near(address: string, consoleId: number, range: number): boolean {
  const zone = zoneOf(consoleId)
  const position = getServerPlayerPosition(address)
  // An unknown position (a player not moved since a server restart) is not counted as far away.
  return position === null || distance2d(position.x, position.z, zone.x, zone.z) <= range
}

function removeWorker(address: string, kicked: boolean): void {
  for (const station of CONSOLE_AIDS) {
    if (!S.workers[station.id].delete(address)) continue
    syncWorkers(station.id)
    if (kicked) sendFx('consoleKicked', address, station.id)
  }
}

// Refusal codes for the client's message: 1 full, 2 already online, 3 too far, 4 not now, 5 already purged.
export function handleConsoleOpen(sender: string, consoleId: number): void {
  if (!validConsole(consoleId)) return
  if (!isWorkPhase(getPhase()) || isBotAddress(sender) || !isActiveHero(sender)) {
    sendFx('consoleRefused', sender, 4)
    return
  }
  if (!isWorkable(consoleId)) {
    sendFx('consoleRefused', sender, getPhase() === Phase.Final ? 5 : 2)
    return
  }
  if (!near(sender, consoleId, CONSOLE.openRange)) {
    sendFx('consoleRefused', sender, 3)
    return
  }
  if (!S.workers[consoleId].has(sender) && S.workers[consoleId].size >= CONSOLE.maxWorkers) {
    sendFx('consoleRefused', sender, 1)
    return
  }
  removeWorker(sender, false)
  S.workers[consoleId].add(sender)
  syncWorkers(consoleId)
  sendFx('consoleOpened', sender, consoleId)
}

export function handleConsoleClose(sender: string): void {
  removeWorker(sender, false)
}

export function handleConsolePanel(sender: string, consoleId: number): void {
  if (!validConsole(consoleId) || !S.workers[consoleId].has(sender) || isBotAddress(sender)) return
  const now = Date.now()
  if (now - (S.lastPanelAt.get(sender) ?? 0) < CONSOLE.minPanelMs) return
  S.lastPanelAt.set(sender, now)
  addPanel(consoleId, sender)
}

// A wrong jack (founder, 24 Nov: "quand on rate on devrait recommencer la console depuis le début, c'est rare mais
// punitif comme ça"): the console starts again from its first panel, for everyone working it.
export function handleConsoleFault(sender: string, consoleId: number): void {
  if (!validConsole(consoleId) || !S.workers[consoleId].has(sender) || isBotAddress(sender) || !isWorkable(consoleId)) return
  if (S.panels[consoleId] === 0) return
  S.panels[consoleId] = 0
  ConsoleState.getMutable(S.entities[consoleId]).progress = 0
  log(`${CONSOLE_AIDS[consoleId].place} console: a wrong jack by ${sender}, back to its first panel`)
}

function addPanel(consoleId: number, solver: string): void {
  if (!isWorkable(consoleId)) return
  const hunt = getPhase() === Phase.Hunt
  const state = ConsoleState.getMutable(S.entities[consoleId])
  S.panels[consoleId] += 1
  statsPanel(solver, consoleId)
  const needed = panelsOf(state.game)
  state.progress = Math.min(100, Math.round((S.panels[consoleId] / needed) * 100))
  if (hunt) addInfection(solver, Math.round(INFECTION_GAIN.console / needed))
  // A console makes noise: a mimic within earshot turns its attention to the one working it, louder as the console
  // nears its reboot (MIMIC_AGGRO.consolePanels).
  const zone = zoneOf(consoleId)
  hearConsoleNoise(solver, zone.x, zone.z, S.panels[consoleId])
  if (S.panels[consoleId] < needed) return

  const station = CONSOLE_AIDS[consoleId]
  for (const address of S.workers[consoleId]) sendFx('console', address, consoleId)
  clearWorkers(consoleId)
  if (!hunt) {
    // The final: the purge, once; the console is spent for the rest of the final.
    S.panels[consoleId] = 0
    state.progress = 0
    state.purged = true
    log(`${station.place} console purges the reactor`)
    startPurge(consoleId)
    return
  }
  state.done = true
  statsConsoleDone(consoleId)
  const aid = aidOf(consoleId)
  log(`${station.place} console online: ${AID_LABEL[aid]}`)
  announce(`${station.place} console online: ${AID_SUMMARY[aid]}`, 4)
  // Everyone sees the aid appear (aids-view.ts): the turrets rise, the force field charges, the supplies heal.
  sendFx('aidOnline', '', consoleId)
  if (aid === AidKind.Supply) {
    const healed = dropSupplies()
    for (const address of healed) sendFx('supplied', address)
    log(`supplies dropped: ${healed.length} heroes healed, damage boost on`)
  }
}

// The consoles a computer ally may take: workable, and nobody at them.
export function consolesForBot(): { id: number; x: number; z: number; started: boolean }[] {
  const open: { id: number; x: number; z: number; started: boolean }[] = []
  for (const station of CONSOLE_AIDS) {
    if (!isWorkable(station.id) || S.workers[station.id].size > 0) continue
    const zone = zoneOf(station.id)
    open.push({ id: station.id, x: zone.x, z: zone.z, started: S.panels[station.id] > 0 })
  }
  return open
}

// Whether the console can still be worked, and whether a player works it: the ally leaves it then (bots.ts).
export function isConsoleWorkable(consoleId: number): boolean {
  return validConsole(consoleId) && isWorkable(consoleId)
}

export function hasPlayerAt(consoleId: number): boolean {
  return validConsole(consoleId) && Array.from(S.workers[consoleId]).some((address) => !isBotAddress(address))
}

// A computer ally standing at the console takes a place (bots.ts); false when it cannot.
export function botJoinConsole(address: string, consoleId: number): boolean {
  if (!validConsole(consoleId) || !isWorkable(consoleId)) return false
  if (S.workers[consoleId].has(address)) return true
  if (S.workers[consoleId].size >= CONSOLE.maxWorkers || !near(address, consoleId, CONSOLE.openRange)) return false
  removeWorker(address, false)
  S.workers[consoleId].add(address)
  syncWorkers(consoleId)
  return true
}

export function botLeaveConsole(address: string): void {
  removeWorker(address, false)
}

export function botConsoleOf(address: string): number {
  for (const station of CONSOLE_AIDS) if (S.workers[station.id].has(address)) return station.id
  return -1
}

// A computer ally at work solves a panel now and then (CONSOLE.botPanelMs, half a player's pace).
export function botWorkPanel(address: string, consoleId: number): void {
  if (!validConsole(consoleId) || !S.workers[consoleId].has(address)) return
  addPanel(consoleId, address)
}

// Who works the consoles now: the boss goes for them in the final (mimic-ai.ts).
export function consoleWorkers(): string[] {
  const all: string[] = []
  for (const station of CONSOLE_AIDS) all.push(...S.workers[station.id])
  return all
}

// Players who walked away, fell or died leave the game.
export function consoleSystem(): void {
  if (!isWorkPhase(getPhase())) return
  for (const station of CONSOLE_AIDS) {
    for (const address of Array.from(S.workers[station.id])) {
      if (!isActiveHero(address) || !near(address, station.id, CONSOLE.leaveRange)) removeWorker(address, true)
    }
  }
}

// A hit closes the game for the player hit; the panel in progress is lost on their screen.
export function onHeroHit(address: string): void {
  if (!isWorkPhase(getPhase())) return
  removeWorker(address, true)
}

export function isConsoleDone(consoleId: ConsoleId): boolean {
  return ConsoleState.get(S.entities[consoleId]).done
}

// An aid is active when one of the consoles that gives it is online.
export function isAidActive(aid: AidKind): boolean {
  return CONSOLE_AIDS.some((station) => aidOf(station.id) === aid && isConsoleDone(station.id))
}

export function activeTurrets(): { id: number; x: number; z: number; aid: AidKind }[] {
  return TURRET_POSTS.filter((post) => isAidActive(post.aid)).map((post) => ({ id: post.id, x: post.x, z: post.z, aid: post.aid }))
}
