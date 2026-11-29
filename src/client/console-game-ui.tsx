import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { engine } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { ConsoleState } from '../shared/components'
import { AID_LABEL, CONSOLE, CONSOLE_AIDS, CONSOLE_GAMES, ConsoleGameKind, HUD_STYLE, panelsOf, Phase } from '../shared/config'
import {
  BOARD,
  ConsoleGame,
  cursorOnBoard,
  enterSocket,
  gaugeZoneWidth,
  getConsoleGame,
  getDragColor,
  leaveConsole,
  leaveSocket,
  panelHeight,
  panelOrigin,
  pickSocket,
  pickWire,
  pressGauge,
  pressKey,
  releaseWire,
  WIRE_COLORS
} from './console-game'
import { spaced, Txt } from './hud-style'
import { getConsoleState, getMatchState } from './state'
import { shipEntities } from './ship-space'

// The console micro-game's screen (docs/state.md, "Consoles: the micro-game"): it fills the screen, so the player
// does not see the monster coming; the warning sounds still play. Wires on the left, sockets on the right, in their
// own orders (Among Us's "Fix Wiring", founder, 21 Nov): drag a wire onto the socket of its colour, or click one then
// the other. A linked pair turns solid and each of its two ends shows a short plugged stub; the stubs never meet in
// the middle, since two crossing pairs read as one wire of two colours (test of 18 Nov). The wire being dragged is a
// dotted line from its end to the cursor. The panel sits at a computed place (console-game.ts, BOARD), so the
// dragged line and the release use the same geometry as the drawing.

const DIM = Color4.create(0.56, 0.7, 0.77, 1)
const OK = Color4.create(0.28, 0.94, 0.48, 1)
const SHIP = Color4.create(HUD_STYLE.colors.ship.r, HUD_STYLE.colors.ship.g, HUD_STYLE.colors.ship.b, 1)
const PURGE = Color4.create(0.25, 0.9, 1, 1)
const FAULT = Color4.create(1, 0.25, 0.28, 1)
const FAULT_TEXT = Color4.create(0.94, 0.76, 0.78, 1)
const PANEL = Color4.create(0.055, 0.08, 0.11, 0.98)
const PANEL_FAULT = Color4.create(0.09, 0.05, 0.06, 0.98)
const PANEL_KEY = Color4.create(0.08, 0.11, 0.15, 1)
const HOLE = Color4.create(0.02, 0.03, 0.05, 1)
const SLEEVE = Color4.create(0.23, 0.29, 0.35, 1)
const PIN = Color4.create(0.85, 0.87, 0.89, 1)
const OFF = Color4.create(0.1, 0.15, 0.19, 1)
const OFF_RING = Color4.create(0.18, 0.24, 0.29, 1)
const STUB = 80
const DOT = 12
const HEAD = 34
const JACK = 58
const PLUG = 120
const PAD = 48

// A colour with its alpha, and its brightness scaled (1 keeps it).
function faded(color: Color4, alpha: number, bright = 0.35): Color4 {
  return Color4.create(color.r * bright, color.g * bright, color.b * bright, alpha)
}

type PlugProps = {
  key?: string
  color: number
  linked: boolean
  selected: boolean
  wrong: boolean
  socket: boolean
}

// A wire's end (left) or a jack (right), on a hit area the size of the board's row (BOARD: the drag reads that
// geometry). The look since 24 Nov (founder: "l'UI des consoles est vraiment très moyenne voire moche"; the mock-up
// "Console Alpha-01"): a wire is a coloured plug with a metal pin, a jack a dark socket ringed with its colour, both
// lit once linked; the colour's name stays written, for players who tell colours apart badly.
function Plug(props: PlugProps) {
  const wire = WIRE_COLORS[props.color]
  const color = props.color
  const lit = props.linked || props.selected
  return (
    <UiEntity
      uiTransform={{
        width: BOARD.plugWidth,
        height: BOARD.row,
        flexDirection: 'row',
        justifyContent: props.socket ? 'flex-start' : 'flex-end',
        alignItems: 'center'
      }}
      onMouseDown={() => (props.socket ? pickSocket(color) : pickWire(color))}
      onMouseUp={props.socket ? () => releaseWire(color) : undefined}
      onMouseEnter={props.socket ? () => enterSocket(color) : undefined}
      onMouseLeave={props.socket ? () => leaveSocket(color) : undefined}
    >
      {props.socket ? (
        <UiEntity uiTransform={{ width: BOARD.plugWidth, height: BOARD.row, flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
          <UiEntity
            uiTransform={{ width: JACK, height: JACK, borderRadius: JACK / 2, borderWidth: props.wrong ? 9 : 7, borderColor: props.wrong ? FAULT : wire.color, pointerFilter: 'none' }}
            uiBackground={{ color: props.linked ? wire.color : props.wrong ? faded(FAULT, 1) : HOLE }}
          />
          <Label value={wire.name} fontSize={20} color={props.linked ? wire.color : DIM} textAlign="middle-left" uiTransform={{ width: BOARD.plugWidth - JACK - 18, height: BOARD.row, margin: { left: 18 }, pointerFilter: 'none' }} />
        </UiEntity>
      ) : (
        <UiEntity uiTransform={{ width: BOARD.plugWidth, height: BOARD.row, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', pointerFilter: 'none' }}>
          <Label value={wire.name} fontSize={20} color={lit ? wire.color : DIM} textAlign="middle-right" uiTransform={{ width: BOARD.plugWidth - PLUG - 40, height: BOARD.row, margin: { right: 14 }, pointerFilter: 'none' }} />
          <UiEntity uiTransform={{ width: 26, height: 18, borderRadius: 3, pointerFilter: 'none' }} uiBackground={{ color: SLEEVE }} />
          <UiEntity
            uiTransform={{
              width: PLUG,
              height: 52,
              borderRadius: 12,
              borderWidth: props.selected ? 4 : 0,
              borderColor: Color4.White(),
              flexDirection: 'row',
              justifyContent: 'flex-end',
              alignItems: 'center',
              pointerFilter: 'none'
            }}
            uiBackground={{ color: props.linked ? wire.color : faded(wire.color, 1, 0.75) }}
          >
            <UiEntity uiTransform={{ width: 14, height: 26, borderRadius: 3, margin: { right: 8 }, pointerFilter: 'none' }} uiBackground={{ color: PIN }} />
          </UiEntity>
        </UiEntity>
      )}
    </UiEntity>
  )
}

// The middle: a cable stub in its colour from each linked plug and into each linked jack (the stubs never meet: two
// crossing pairs read as one wire of two colours, test of 18 Nov), a bright core along a darker sheath.
function Links(props: { left: number[]; right: number[]; linked: Set<number> }) {
  const height = BOARD.row * props.left.length
  const stub = (color: number, key: string) => (
    <UiEntity key={key} uiTransform={{ width: STUB, height: BOARD.row, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }}>
      {props.linked.has(color) ? (
        <UiEntity uiTransform={{ width: STUB, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', pointerFilter: 'none' }} uiBackground={{ color: WIRE_COLORS[color].color }}>
          <UiEntity uiTransform={{ width: STUB - 16, height: 4, borderRadius: 2, pointerFilter: 'none' }} uiBackground={{ color: Color4.create(1, 1, 1, 0.6) }} />
        </UiEntity>
      ) : null}
    </UiEntity>
  )
  return (
    <UiEntity uiTransform={{ width: BOARD.middle, height, flexDirection: 'row', justifyContent: 'space-between', pointerFilter: 'none' }}>
      <UiEntity uiTransform={{ width: STUB, height, flexDirection: 'column', pointerFilter: 'none' }}>{props.left.map((color) => stub(color, `l${color}`))}</UiEntity>
      <UiEntity uiTransform={{ width: STUB, height, flexDirection: 'column', pointerFilter: 'none' }}>{props.right.map((color) => stub(color, `r${color}`))}</UiEntity>
    </UiEntity>
  )
}

// The wire being dragged: dots from its end to the cursor, and a plug under the cursor. None of it catches the
// pointer, so the sockets underneath still see it arrive.
function DraggedWire(props: { left: number[] }) {
  const color = getDragColor()
  const cursor = cursorOnBoard()
  if (color === null || !cursor) return null
  const index = props.left.indexOf(color)
  if (index < 0) return null
  const fromX = BOARD.plugWidth
  const fromY = index * BOARD.row + BOARD.row / 2
  const length = Math.hypot(cursor.x - fromX, cursor.y - fromY)
  const count = Math.max(2, Math.floor(length / 22))
  const tint = WIRE_COLORS[color].color
  const dots = []
  for (let i = 1; i < count; i++) {
    const t = i / count
    dots.push(
      <UiEntity
        key={`d${i}`}
        uiTransform={{
          positionType: 'absolute',
          position: { left: fromX + (cursor.x - fromX) * t - DOT / 2, top: fromY + (cursor.y - fromY) * t - DOT / 2 },
          width: DOT,
          height: DOT,
          borderRadius: DOT / 2,
          pointerFilter: 'none'
        }}
        uiBackground={{ color: tint }}
      />
    )
  }
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: BOARD.width, height: BOARD.row * props.left.length, pointerFilter: 'none' }}>
      {dots}
      <UiEntity
        uiTransform={{
          positionType: 'absolute',
          position: { left: cursor.x - HEAD / 2, top: cursor.y - HEAD / 2 },
          width: HEAD,
          height: HEAD,
          borderRadius: 8,
          borderWidth: 3,
          borderColor: Color4.White(),
          pointerFilter: 'none'
        }}
        uiBackground={{ color: tint }}
      />
    </UiEntity>
  )
}

// The gauge (CONSOLE_GAMES.gauge): a bar with its lit zone and the needle sweeping it; a press anywhere on the board
// lands or misses. The presses landed this panel light up above it.
const TRACK = { width: 820, height: 70, needle: 14, overhang: 22 }
function GaugeBoard(props: { game: ConsoleGame; height: number; accent: Color4; fault: boolean }) {
  const game = props.game
  const zone = gaugeZoneWidth(game)
  const pips = []
  for (let i = 0; i < CONSOLE_GAMES.gauge.hits; i++) {
    pips.push(
      <UiEntity
        key={`h${i}`}
        uiTransform={{ width: 22, height: 22, borderRadius: 11, margin: { left: 8, right: 8 }, borderWidth: i < game.hits ? 0 : 2, borderColor: OFF_RING, pointerFilter: 'none' }}
        uiBackground={{ color: i < game.hits ? OK : OFF }}
      />
    )
  }
  return (
    <UiEntity
      uiTransform={{ width: BOARD.width, height: props.height, flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}
      onMouseDown={pressGauge}
    >
      <UiEntity uiTransform={{ flexDirection: 'row', margin: { bottom: 46 }, pointerFilter: 'none' }}>{pips}</UiEntity>
      <UiEntity
        uiTransform={{ width: TRACK.width, height: TRACK.height, borderRadius: 12, borderWidth: 2, borderColor: faded(props.accent, 0.6, 1), pointerFilter: 'none' }}
        uiBackground={{ color: HOLE }}
      >
        <UiEntity
          uiTransform={{
            positionType: 'absolute',
            position: { left: (game.zoneCenter - zone / 2) * TRACK.width, top: 0 },
            width: zone * TRACK.width,
            height: TRACK.height - 4,
            borderRadius: 8,
            pointerFilter: 'none'
          }}
          uiBackground={{ color: props.fault ? faded(FAULT, 0.9, 0.8) : Color4.create(OK.r, OK.g, OK.b, 0.85) }}
        />
        <UiEntity
          uiTransform={{
            positionType: 'absolute',
            position: { left: game.needle * TRACK.width - TRACK.needle / 2, top: -TRACK.overhang },
            width: TRACK.needle,
            height: TRACK.height + 2 * TRACK.overhang,
            borderRadius: 4,
            pointerFilter: 'none'
          }}
          uiBackground={{ color: props.fault ? FAULT : Color4.White() }}
        />
      </UiEntity>
    </UiEntity>
  )
}

// The keypad (CONSOLE_GAMES.keypad): numbered keys in a shuffled grid; the ones pressed in order turn green, a wrong
// one red.
const KEY = { width: 170, height: 140, gap: 24 }
function KeypadBoard(props: { game: ConsoleGame; height: number; accent: Color4 }) {
  const game = props.game
  const columns = CONSOLE_GAMES.keypad.columns
  const rows = []
  for (let r = 0; r * columns < game.keys.length; r++) {
    const keys = game.keys.slice(r * columns, (r + 1) * columns).map((key) => {
      const done = key < game.nextKey
      const wrong = game.wrongKey === key
      return (
        <UiEntity
          key={`k${key}`}
          uiTransform={{
            width: KEY.width,
            height: KEY.height,
            margin: { left: KEY.gap / 2, right: KEY.gap / 2 },
            borderRadius: 14,
            borderWidth: 3,
            borderColor: wrong ? FAULT : done ? OK : faded(props.accent, 0.7, 1),
            justifyContent: 'center',
            alignItems: 'center'
          }}
          uiBackground={{ color: wrong ? faded(FAULT, 1, 0.5) : done ? faded(OK, 1, 0.45) : PANEL_KEY }}
          onMouseDown={() => pressKey(key)}
        >
          <Txt value={`${key}`} size={60} color={wrong ? FAULT : done ? OK : Color4.White()} width={KEY.width} height={KEY.height} align="middle-center" bold />
        </UiEntity>
      )
    })
    rows.push(
      <UiEntity key={`r${r}`} uiTransform={{ flexDirection: 'row', margin: { top: KEY.gap / 2, bottom: KEY.gap / 2 }, pointerFilter: 'none' }}>
        {keys}
      </UiEntity>
    )
  }
  return (
    <UiEntity uiTransform={{ width: BOARD.width, height: props.height, flexDirection: 'column', justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}>
      {rows}
    </UiEntity>
  )
}

// What a fault says, and the footer's line, for each game.
const FAULT_LINE: Record<number, string> = {
  [ConsoleGameKind.Wiring]: 'Wrong jack. The console restarts from panel 1.',
  [ConsoleGameKind.Gauge]: 'Missed. The console restarts from panel 1.',
  [ConsoleGameKind.Keypad]: 'Wrong key. The console restarts from panel 1.'
}

function hintFor(game: ConsoleGame, fault: boolean, solved: boolean, dragging: number | null): string {
  if (solved) return 'Panel done'
  if (game.kind === ConsoleGameKind.Gauge) return fault ? 'Missed: the console starts again' : 'Press while the needle crosses the lit zone. A miss restarts the console.'
  if (game.kind === ConsoleGameKind.Keypad) {
    return fault ? 'Wrong key: the console starts again' : `Press the keys from 1 to ${CONSOLE_GAMES.keypad.keys}. A wrong key restarts the console.`
  }
  if (fault) return 'Wrong jack: the console starts again'
  if (dragging !== null) return `Into the ${WIRE_COLORS[dragging].name} jack`
  if (game.selected === null) return 'Drag each cable into the jack of its colour. A wrong jack restarts the console.'
  return `Now the ${WIRE_COLORS[game.selected].name} jack`
}

// One light per panel: done (green), the one being worked (the console's colour), still to do (off).
function PanelLights(props: { done: number; total: number; color: Color4 }) {
  const lights = []
  for (let i = 0; i < props.total; i++) {
    const done = i < props.done
    const current = i === props.done
    lights.push(
      <UiEntity
        key={`p${i}`}
        uiTransform={{ width: 24, height: 24, borderRadius: 12, borderWidth: done || current ? 0 : 2, borderColor: OFF_RING, margin: { left: 10 }, pointerFilter: 'none' }}
        uiBackground={{ color: done ? OK : current ? props.color : OFF }}
      />
    )
  }
  return <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>{lights}</UiEntity>
}

export function ConsoleGameScreen() {
  const game = getConsoleGame()
  if (!game) return null
  const station = CONSOLE_AIDS[game.consoleId]
  const final = getMatchState()?.phase === Phase.Final
  let progress = 0
  for (const [, state] of shipEntities(ConsoleState)) {
    if (state.consoleId === game.consoleId) progress = state.progress
  }
  const panelsTotal = panelsOf(game.kind)
  const panelsDone = Math.round((progress / 100) * panelsTotal)
  const now = Date.now()
  const solved = game.solvedUntil > 0
  const fault = game.faultUntil > now
  const accent = fault ? FAULT : final ? PURGE : SHIP
  const dragging = getDragColor()
  const hint = hintFor(game, fault, solved, dragging)
  const origin = panelOrigin()
  const job = final ? 'PURGE THE REACTOR' : `REBOOT  ·  ${AID_LABEL[getConsoleState(station.id)?.aid ?? station.aid].toUpperCase()}`
  const boardHeight = BOARD.row * CONSOLE.wires
  const inner = BOARD.panelWidth - 2 * PAD
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'block' }}
      uiBackground={{ color: Color4.create(0.01, 0.02, 0.04, 0.94) }}
      onMouseUp={() => releaseWire(null)}
    >
      <UiEntity
        uiTransform={{
          positionType: 'absolute',
          position: { left: origin.left, top: origin.top },
          width: BOARD.panelWidth,
          height: panelHeight(),
          flexDirection: 'column',
          alignItems: 'center',
          borderWidth: 2,
          borderColor: faded(accent, 0.75, 1),
          borderRadius: 16
        }}
        uiBackground={{ color: fault ? PANEL_FAULT : PANEL }}
      >
        <UiEntity uiTransform={{ width: inner, height: BOARD.header, flexDirection: 'column', pointerFilter: 'none' }}>
          <UiEntity uiTransform={{ width: inner, height: 112, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', margin: { top: 16 }, pointerFilter: 'none' }}>
            <UiEntity uiTransform={{ width: 640, height: 80, flexDirection: 'column', pointerFilter: 'none' }}>
              <Txt value={spaced(`${station.place.toUpperCase()} CONSOLE`)} size={32} color={accent} width={640} height={44} align="middle-left" bold />
              <Txt value={job} size={19} color={DIM} width={640} height={30} align="middle-left" />
            </UiEntity>
            <UiEntity uiTransform={{ width: 320, height: 80, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', pointerFilter: 'none' }}>
              <Txt value={`PANEL ${Math.min(panelsTotal, panelsDone + 1)} / ${panelsTotal}`} size={18} color={DIM} width={150} height={30} align="middle-right" />
              <PanelLights done={panelsDone} total={panelsTotal} color={fault ? FAULT : accent} />
            </UiEntity>
          </UiEntity>
          <UiEntity uiTransform={{ width: inner, height: 2, margin: { top: 16 }, pointerFilter: 'none' }} uiBackground={{ color: faded(accent, 0.3, 1) }} />
        </UiEntity>
        <UiEntity uiTransform={{ width: BOARD.width, height: boardHeight, flexDirection: 'row', alignItems: 'flex-start' }}>
          {game.kind === ConsoleGameKind.Gauge ? <GaugeBoard game={game} height={boardHeight} accent={accent} fault={fault} /> : null}
          {game.kind === ConsoleGameKind.Keypad ? <KeypadBoard game={game} height={boardHeight} accent={accent} /> : null}
          {game.kind === ConsoleGameKind.Wiring ? (
            <UiEntity uiTransform={{ width: BOARD.width, height: boardHeight, flexDirection: 'row', alignItems: 'flex-start' }}>
              <UiEntity uiTransform={{ width: BOARD.plugWidth, flexDirection: 'column' }}>
                {game.left.map((color) => (
                  <Plug key={`w${color}`} color={color} linked={game.linked.has(color)} selected={game.selected === color} wrong={false} socket={false} />
                ))}
              </UiEntity>
              <Links left={game.left} right={game.right} linked={game.linked} />
              <UiEntity uiTransform={{ width: BOARD.plugWidth, flexDirection: 'column' }}>
                {game.right.map((color) => (
                  <Plug
                    key={`s${color}`}
                    color={color}
                    linked={game.linked.has(color)}
                    selected={false}
                    wrong={game.wrong !== null && game.wrong.socket === color && now < game.wrong.until}
                    socket={true}
                  />
                ))}
              </UiEntity>
              <DraggedWire left={game.left} />
            </UiEntity>
          ) : null}
          {fault ? (
            <UiEntity
              uiTransform={{
                positionType: 'absolute',
                position: { left: (BOARD.width - 640) / 2, top: (boardHeight - 150) / 2 },
                width: 640,
                height: 150,
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                borderWidth: 2,
                borderColor: FAULT,
                borderRadius: 12,
                pointerFilter: 'none'
              }}
              uiBackground={{ color: Color4.create(0.16, 0.03, 0.05, 0.95) }}
            >
              <Txt value={spaced('CIRCUIT FAULT')} size={46} color={FAULT} width={620} height={64} align="middle-center" bold />
              <Txt value={FAULT_LINE[game.kind] ?? FAULT_LINE[ConsoleGameKind.Wiring]} size={20} color={FAULT_TEXT} width={620} height={34} align="middle-center" />
            </UiEntity>
          ) : null}
        </UiEntity>
        <UiEntity uiTransform={{ width: inner, height: BOARD.footer, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', pointerFilter: 'none' }}>
          <Label value={hint} fontSize={20} color={fault ? FAULT_TEXT : solved ? OK : DIM} textAlign="middle-left" uiTransform={{ width: inner - 220, height: 60, pointerFilter: 'none' }} />
          <UiEntity
            uiTransform={{ width: 180, height: 56, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: faded(accent, 0.7, 1), borderRadius: 10 }}
            uiBackground={{ color: faded(accent, 0.1, 1) }}
            onMouseDown={leaveConsole}
          >
            <Txt value={spaced('LEAVE')} size={20} color={accent} width={180} height={56} align="middle-center" bold />
          </UiEntity>
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}
