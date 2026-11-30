import {
  engine,
  Entity,
  InputAction,
  inputSystem,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  PointerEventType,
  PrimaryPointerInfo,
  Transform,
  UiCanvasInformation
} from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { ConsoleState } from '../shared/components'
import { CONSOLE, CONSOLE_AIDS, CONSOLE_GAMES, ConsoleGameKind, HUD_STYLE, Phase } from '../shared/config'
import { room } from '../shared/messages'
import { CONSOLE_SPOTS } from '../shared/ship-layout'
import { isMeBoss } from './boss-controls'
import { setInputLock } from './input-lock'
import { playSfx, SFX } from './sounds'
import { getConsoleState, getMatchState, getMyAddress, getMyPlayer } from './state'
import { showToast } from './toast'
import { shipEntities } from './ship-space'

// The console micro-game on this client (docs/state.md, "Consoles: the micro-game"). Standing on the pad in front of a
// console asks the server for a seat (since 24 Nov; a click on the console before, which also swung the weapon); once
// granted, the screen fills with the wires (console-game-ui.tsx), the player stands still
// and the cursor is free (cursor.ts). Among Us's "Fix Wiring" (founder, 21 Nov): drag a wire onto the socket of its
// colour. React-ECS has no drag event, so the drag follows the official pattern (build-ui skill, drag-slider.md): the
// press on the wire starts it, PrimaryPointerInfo gives the cursor, and the release lands on the socket under the
// cursor, read from the hovered socket or, failing that, from the board's own geometry. A click on the wire then on
// the socket still works, for touch screens, where the cursor does not move (same page). Each solved panel is sent
// to the server, which counts it. A hit, a fall, the end of the phase or the "Leave" button closes it; the panel in
// progress is lost, solved ones stay; a wrong jack starts the console again from its first panel. In the hunt a
// console reboots an aid; in the final it purges the reactor. Since 24 Nov a console may play the gauge or the keypad
// instead of the wiring, drawn each round (CONSOLE_GAMES in config.ts): the same panels, faults and messages.

export const WIRE_COLORS = [
  { name: 'RED', color: Color4.create(1, 0.25, 0.2, 1) },
  { name: 'BLUE', color: Color4.create(0.25, 0.55, 1, 1) },
  { name: 'YELLOW', color: Color4.create(1, 0.85, 0.15, 1) },
  { name: 'GREEN', color: Color4.create(0.3, 0.95, 0.4, 1) },
  { name: 'PURPLE', color: Color4.create(0.75, 0.35, 1, 1) },
  { name: 'CYAN', color: Color4.create(0.2, 0.95, 0.95, 1) }
]

export type ConsoleGame = {
  consoleId: number
  // Which micro-game this console plays this round (ConsoleState.game, drawn by the server).
  kind: ConsoleGameKind
  // Colour ids, top to bottom, of the wires on the left and the sockets on the right.
  left: number[]
  right: number[]
  linked: Set<number>
  selected: number | null
  wrong: { socket: number; until: number } | null
  solvedUntil: number
  panelsSolved: number
  // A wrong jack: the fault shows until then, then the first panel comes back.
  faultUntil: number
  // The gauge: the needle (0 to 1 across the bar) and its way, the presses landed this panel, the lit zone's centre.
  needle: number
  needleDir: number
  hits: number
  zoneCenter: number
  // The keypad: the numbers in their places (top-left first), the next one to press, and a wrong press shown red.
  keys: number[]
  nextKey: number
  wrongKey: number | null
}

let game: ConsoleGame | null = null
let requested = -1
// The wire being dragged, and the socket under the cursor (from the sockets' hover events).
let dragColor: number | null = null
let hoverSocket: number | null = null

// The board's geometry in the UI's virtual pixels (1920 x 1080, hud.tsx), shared with console-game-ui.tsx so the
// dragged wire is drawn where the cursor is and the release finds its socket.
export const BOARD = {
  panelWidth: 1100,
  header: 162,
  footer: 138,
  row: 104,
  plugWidth: 280,
  plugHeight: 84,
  middle: 360,
  get width(): number {
    return this.plugWidth * 2 + this.middle
  }
}
const VIRTUAL = { width: 1920, height: 1080 }

export function panelHeight(): number {
  return BOARD.header + CONSOLE.wires * BOARD.row + BOARD.footer
}

// The UI's scale and the canvas size in virtual pixels, as @dcl/react-ecs computes them on SDK 7.26 and later
// (drag-slider.md, "uiScaleFactor").
function canvas(): { scale: number; width: number; height: number } {
  const info = UiCanvasInformation.getOrNull(engine.RootEntity)
  if (!info?.width || !info?.height) return { scale: 1, width: VIRTUAL.width, height: VIRTUAL.height }
  const scale = Math.min(info.width / VIRTUAL.width, info.height / VIRTUAL.height)
  const safe = Number.isFinite(scale) && scale > 0 ? scale : 1
  return { scale: safe, width: info.width / safe, height: info.height / safe }
}

// Where the panel's top-left corner sits, centred on the screen.
export function panelOrigin(): { left: number; top: number } {
  const c = canvas()
  return { left: Math.max(0, (c.width - BOARD.panelWidth) / 2), top: Math.max(0, (c.height - panelHeight()) / 2) }
}

// The cursor on the board (its top-left corner is 0, 0), or null when the explorer gives no position.
export function cursorOnBoard(): { x: number; y: number } | null {
  const at = PrimaryPointerInfo.getOrNull(engine.RootEntity)?.screenCoordinates
  if (!at) return null
  const c = canvas()
  const origin = panelOrigin()
  return { x: at.x / c.scale - origin.left - (BOARD.panelWidth - BOARD.width) / 2, y: at.y / c.scale - origin.top - BOARD.header }
}

function socketUnderCursor(): number | null {
  const at = cursorOnBoard()
  if (!game || !at) return null
  if (at.x < BOARD.plugWidth + BOARD.middle - 40 || at.x > BOARD.width) return null
  const row = Math.floor(at.y / BOARD.row)
  return row >= 0 && row < game.right.length ? game.right[row] : null
}

export function getDragColor(): number | null {
  return dragColor
}

function shuffled(count: number): number[] {
  const ids = Array.from({ length: count }, (_, i) => i)
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const swap = ids[i]
    ids[i] = ids[j]
    ids[j] = swap
  }
  return ids
}

// The gauge's lit zone: its width for the presses already landed, and a new place far enough along the needle's way
// (CONSOLE_GAMES.gauge.minTravel) that no press comes free.
export function gaugeZoneWidth(current: ConsoleGame): number {
  const widths = CONSOLE_GAMES.gauge.zone
  return widths[Math.min(current.hits, widths.length - 1)]
}

function travelTo(current: ConsoleGame, centre: number): number {
  const n = current.needle
  if (current.needleDir > 0) return centre >= n ? centre - n : 1 - n + (1 - centre)
  return centre <= n ? n - centre : n + centre
}

// Where the needle is after travelling `distance` from where it stands, bouncing at the ends.
function needleAfter(current: ConsoleGame, distance: number): number {
  let n = current.needle + current.needleDir * distance
  for (let i = 0; i < 4 && (n > 1 || n < 0); i++) n = n > 1 ? 2 - n : -n
  return n
}

// The zone is put a chosen travel ahead of the needle (CONSOLE_GAMES.gauge.minTravel to maxTravel), kept inside the
// bar; simulated on 24 Nov: about 1.7 s a panel, never under 1.1 s.
function placeZone(current: ConsoleGame): void {
  const half = gaugeZoneWidth(current) / 2
  const { minTravel, maxTravel } = CONSOLE_GAMES.gauge
  let best = { centre: 0.5, travel: -1 }
  for (let i = 0; i < 40; i++) {
    const centre = Math.min(1 - half, Math.max(half, needleAfter(current, minTravel + Math.random() * (maxTravel - minTravel))))
    const travel = travelTo(current, centre)
    if (travel >= minTravel && travel <= maxTravel) {
      best = { centre, travel }
      break
    }
    if (travel > best.travel) best = { centre, travel }
  }
  current.zoneCenter = best.centre
}

// A new panel: the colours drawn at random, both columns in their own order; the gauge from its first press; the
// keypad's numbers shuffled.
function newPanel(current: ConsoleGame): void {
  current.wrongKey = null
  if (current.kind === ConsoleGameKind.Gauge) {
    current.hits = 0
    placeZone(current)
    return
  }
  if (current.kind === ConsoleGameKind.Keypad) {
    current.keys = shuffled(CONSOLE_GAMES.keypad.keys).map((i) => i + 1)
    current.nextKey = 1
    return
  }
  const colors = shuffled(WIRE_COLORS.length).slice(0, CONSOLE.wires)
  current.left = colors.slice()
  current.right = colors.slice()
  for (let i = current.right.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const swap = current.right[i]
    current.right[i] = current.right[j]
    current.right[j] = swap
  }
  // Never the same order on both sides: that would be no puzzle.
  if (current.right.every((color, i) => color === current.left[i])) current.right.reverse()
  current.linked = new Set()
  current.selected = null
  current.wrong = null
}

export function getConsoleGame(): ConsoleGame | null {
  return game
}

export function isConsoleOpen(): boolean {
  return game !== null
}

function close(sendLeave: boolean): void {
  if (!game) return
  if (sendLeave) room.send('consoleClose', { consoleId: game.consoleId }).catch(() => undefined)
  game = null
  dragColor = null
  hoverSocket = null
  setInputLock('console', false)
}

export function leaveConsole(): void {
  close(true)
}

// The press on a wire: it is picked, and dragged until the release.
export function pickWire(color: number): void {
  if (!game || game.solvedUntil > 0 || game.faultUntil > 0 || game.linked.has(color)) return
  game.selected = color
  dragColor = color
  playSfx(SFX.click, 0.4)
}

export function enterSocket(color: number): void {
  hoverSocket = color
}

export function leaveSocket(color: number): void {
  if (hoverSocket === color) hoverSocket = null
}

// The release: on a socket it links (or flashes wrong); anywhere else the wire stays picked, so a click on the socket
// finishes it.
export function releaseWire(socket: number | null): void {
  if (dragColor === null) return
  dragColor = null
  const target = socket ?? hoverSocket ?? socketUnderCursor()
  if (target !== null) pickSocket(target)
}

// A fault, whatever the game (a wrong jack, a miss on the gauge, a wrong key): the console starts again from its first
// panel (founder, 24 Nov).
function fault(current: ConsoleGame): void {
  current.selected = null
  current.faultUntil = Date.now() + CONSOLE.faultMs
  current.panelsSolved = 0
  playSfx(SFX.stun, 0.6, 700)
  room.send('consoleFault', { consoleId: current.consoleId }).catch((error) => console.error('[CLIENT] consoleFault failed', error))
}

// Panel solved: the server counts it, a short pause, then the next one.
function panelDone(current: ConsoleGame): void {
  room.send('consolePanel', { consoleId: current.consoleId }).catch((error) => console.error('[CLIENT] consolePanel failed', error))
  current.panelsSolved += 1
  current.solvedUntil = Date.now() + CONSOLE.solvedPauseMs
  // The console's own relay (founder, 30 Nov, of the heal's chime it played: "je sais pas pourquoi un panneau de
  // console aurait le même bruit").
  playSfx(SFX.console, 0.6)
}

function isPaused(current: ConsoleGame): boolean {
  return current.solvedUntil > 0 || current.faultUntil > 0
}

export function pickSocket(color: number): void {
  if (!game || isPaused(game) || game.selected === null || game.linked.has(color)) return
  if (color !== game.selected) {
    game.wrong = { socket: color, until: Date.now() + CONSOLE.faultMs }
    fault(game)
    return
  }
  game.linked.add(color)
  game.selected = null
  playSfx(SFX.click, 0.6)
  if (game.linked.size >= CONSOLE.wires) panelDone(game)
}

// The gauge: a press while the needle is in the lit zone lands, anywhere else is a fault.
export function pressGauge(): void {
  if (!game || game.kind !== ConsoleGameKind.Gauge || isPaused(game)) return
  if (Math.abs(game.needle - game.zoneCenter) > gaugeZoneWidth(game) / 2) {
    fault(game)
    return
  }
  game.hits += 1
  playSfx(SFX.click, 0.6)
  if (game.hits >= CONSOLE_GAMES.gauge.hits) panelDone(game)
  else placeZone(game)
}

// The keypad: the next number lands, any other is a fault.
export function pressKey(key: number): void {
  if (!game || game.kind !== ConsoleGameKind.Keypad || isPaused(game) || key < game.nextKey) return
  if (key !== game.nextKey) {
    game.wrongKey = key
    fault(game)
    return
  }
  game.nextKey += 1
  playSfx(SFX.click, 0.6)
  if (game.nextKey > CONSOLE_GAMES.keypad.keys) panelDone(game)
}

function isWorkPhase(phase: number | undefined): boolean {
  return phase === Phase.Hunt || phase === Phase.Final
}

function requestOpen(consoleId: number): void {
  if (!isWorkPhase(getMatchState()?.phase)) {
    showToast('The consoles work during the hunt and the final', 1.5)
    return
  }
  if (game) return
  requested = consoleId
  room.send('consoleOpen', { consoleId }).catch((error) => console.error('[CLIENT] consoleOpen failed', error))
}

const REFUSALS: Record<number, string> = {
  1: 'Three players already work this console',
  2: 'This console is already online',
  3: 'Step onto the pad in front of the console',
  4: 'Not now',
  5: 'This console has already purged the ship'
}

// The pads in front of the consoles, and the stand on one: where, since when, and whether it may open (after a close or
// a refusal, only once the player has stepped off).
type Pad = { consoleId: number; x: number; z: number; entity: Entity; on: boolean }
const pads: Pad[] = []
let standing: { consoleId: number; since: number } | null = null
let armed = true

function padLook(entity: Entity, on: boolean): void {
  const c = HUD_STYLE.colors.ship
  Material.setPbrMaterial(entity, {
    albedoColor: Color4.create(c.r, c.g, c.b, on ? 0.55 : 0.18),
    emissiveColor: Color3.create(c.r, c.g, c.b),
    emissiveIntensity: on ? 2.2 : 0.4,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
}

function isWorkableHere(consoleId: number, final: boolean): boolean {
  const state = getConsoleState(consoleId)
  if (!state) return false
  return final ? !state.purged : !state.done
}

// Stand on a pad for CONSOLE.padDwellMs: the console asks for a seat.
function padSystem(phase: number | undefined): void {
  const working = isWorkPhase(phase)
  const final = phase === Phase.Final
  // Lit while its console can be worked, dim otherwise; written only when that changes.
  for (const pad of pads) {
    const on = working && isWorkableHere(pad.consoleId, final)
    if (on === pad.on) continue
    pad.on = on
    padLook(pad.entity, on)
  }
  const me = getMyPlayer()
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!working || !me || !at || me.downed || me.dead || isMeBoss() || game || requested >= 0) {
    standing = null
    return
  }
  const pad = pads.find((p) => Math.hypot(at.x - p.x, at.z - p.z) <= CONSOLE.padRadius)
  if (!pad) {
    standing = null
    armed = true
    return
  }
  if (!armed || !isWorkableHere(pad.consoleId, final)) return
  const now = Date.now()
  if (!standing || standing.consoleId !== pad.consoleId) standing = { consoleId: pad.consoleId, since: now }
  if (now - standing.since < CONSOLE.padDwellMs) return
  standing = null
  armed = false
  requestOpen(pad.consoleId)
}

export function setupConsoleGame(): void {
  for (const station of CONSOLE_AIDS) {
    const spot = CONSOLE_SPOTS.find((s) => s.name === station.name)
    if (!spot) continue
    // At the centre of the console's work zone (the ring the server measures from), 2.3 m in front of it.
    const x = spot.zone.x
    const z = spot.zone.z
    const entity = engine.addEntity()
    Transform.create(entity, { position: Vector3.create(x, 0.07, z), scale: Vector3.create(CONSOLE.padRadius * 2, 0.03, CONSOLE.padRadius * 2) })
    MeshRenderer.setCylinder(entity)
    padLook(entity, false)
    pads.push({ consoleId: station.id, x, z, entity, on: false })
  }

  room.onMessage('fx', (data) => {
    if (data.address !== getMyAddress()) return
    if (data.kind === 'consoleOpened' && data.amount === requested) {
      requested = -1
      const kind = (getConsoleState(data.amount)?.game ?? ConsoleGameKind.Wiring) as ConsoleGameKind
      game = {
        consoleId: data.amount,
        kind,
        left: [],
        right: [],
        linked: new Set(),
        selected: null,
        wrong: null,
        solvedUntil: 0,
        panelsSolved: 0,
        faultUntil: 0,
        needle: 0,
        needleDir: 1,
        hits: 0,
        zoneCenter: 0.5,
        keys: [],
        nextKey: 1,
        wrongKey: null
      }
      newPanel(game)
      setInputLock('console', true)
    } else if (data.kind === 'consoleRefused') {
      requested = -1
      showToast(REFUSALS[data.amount] ?? 'Not now', 1.5)
    } else if (data.kind === 'consoleKicked' && game) {
      close(false)
      showToast('Hit! The console closed', 1.5)
    } else if (data.kind === 'console' && game) {
      close(false)
    }
  })
}

export function consoleGameSystem(dt: number): void {
  const phase = getMatchState()?.phase
  padSystem(phase)
  if (!game) return
  const me = getMyPlayer()
  if (!isWorkPhase(phase) || !me || me.downed || me.dead) {
    close(true)
    return
  }
  if (phase === Phase.Hunt) {
    for (const [, state] of shipEntities(ConsoleState)) {
      if (state.consoleId === game.consoleId && state.done) {
        close(false)
        return
      }
    }
  }
  // The safety net of the drag pattern (drag-slider.md): a release the UI did not report still ends the drag.
  if (dragColor !== null && inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_UP)) releaseWire(null)
  const now = Date.now()
  if (game.wrong && now >= game.wrong.until) game.wrong = null
  // The gauge's needle sweeps the bar back and forth, faster with each press landed (CONSOLE_GAMES.gauge.sweepMs).
  if (game.kind === ConsoleGameKind.Gauge && !isPaused(game)) {
    const sweeps = CONSOLE_GAMES.gauge.sweepMs
    game.needle += (game.needleDir * dt * 1000) / sweeps[Math.min(game.hits, sweeps.length - 1)]
    if (game.needle >= 1) {
      game.needle = 2 - game.needle
      game.needleDir = -1
    } else if (game.needle <= 0) {
      game.needle = -game.needle
      game.needleDir = 1
    }
  }
  if (game.solvedUntil > 0 && now >= game.solvedUntil) {
    game.solvedUntil = 0
    newPanel(game)
  }
  if (game.faultUntil > 0 && now >= game.faultUntil) {
    game.faultUntil = 0
    newPanel(game)
  }
}
