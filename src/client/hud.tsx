import ReactEcs, { ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { BOSS_TILE_COUNT, BossTiles, HeroTiles, tilesWidth } from './action-tiles-ui'
import { isObjectiveFlash, MiniMap, OBJECTIVE_COLOR, ObjectivePips } from './minimap-ui'
import { getPurgeCountdown, getPurgeFlash } from './purge-fx'
import { engine } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { CLASS_INFO, ClassId } from '../shared/classes'
import { ConsoleState, Leaderboard } from '../shared/components'
import {
  ACTION_TILES,
  AID_LABEL,
  AID_LOOK,
  SUPPLY,
  CONSOLE_AIDS,
  CONSOLE_LOOK_COLORS,
  CREATURE,
  HEARTBEAT_TIMEOUT_SECONDS,
  HUD_STYLE,
  INFECTION_MAX,
  MIMIC_GRADIENT_TEXTURE,
  MimicAction,
  MimicMode,
  Phase,
  PURGE,
  Result
} from '../shared/config'
import { isInSlowField } from './boss-avatar'
import { isMeBoss } from './boss-controls'
import { ConsoleGameScreen } from './console-game-ui'
import { getBerserkFlash } from './berserk-fx'
import { getCutscene } from './cutscene'
import { getEndFade } from './end-cinematic'
import { possessionCard } from './possession-fx'
import { getDeathFlash } from './death-fx'
import { ArrivalFade, CutsceneOverlay, Transmission } from './cutscene-ui'
import { ConsoleLook, consoleLook, isPurgeTime } from './consoles-view'
import { SpectatorPanel } from './spectator-ui'
import { getRevealText } from './final-view'
import { getHurtFeedback, isHitMarkerShowing } from './hit-feedback'
import { ALERT, Chip, Corruption, Frame, GREY, HudBar, HudTheme, hudTheme, MIMIC_COLOR, Rgb, rgba, spaced, Txt } from './hud-style'
import { isShooterAiming } from './shooter'
import { isRigActive } from './shoulder-camera'
import {
  displayName,
  getHeartbeat,
  getMatchState,
  getMimic,
  getMyAddress,
  getMyPlayer,
  getPlayers,
  getSecondsLeft,
  isTeamBoosted,
  PlayerView
} from './state'
import { getStamina } from './stamina'
import { getToast } from './toast'
import { shipEntities } from './ship-space'

// Game HUD (docs/state.md, the ship; founder, 20 Nov, validated mockup): the ship's terminal, which the mimic infects
// (hud-style.tsx). Little text: the phase and the clock, the mimic's health and what it does, the crew's health,
// infection and state, the consoles, a small map, the action tiles with health and stamina above them, and the hit
// feedback (hit marker, red flash and the damage taken). Sentences only where a player must learn what to do (the
// lobby). Coded React-ECS because the rows come from a runtime list of players. No hover anywhere; buttons work on
// touch screens.

const WHITE = Color4.create(1, 1, 1, 1)
const DARK_TEXT = Color4.create(0.03, 0.06, 0.1, 1)
const SHIELD = { r: 0.4, g: 0.7, b: 1 }

const TAGS: Record<number, string> = {
  [Phase.Lobby]: 'LOBBY',
  [Phase.ClassChoice]: 'LAUNCH',
  [Phase.Entrance]: 'ENTRANCE',
  [Phase.Hunt]: 'HUNT',
  [Phase.Switch]: 'SWITCH',
  [Phase.Final]: 'FINAL',
  [Phase.End]: 'END'
}

// Server liveness from a heartbeat, measured with the client's own clock (docs: authoritative-servers).
let lastBeatValue = -1
let lastBeatSeenAt = 0

function isServerAlive(): boolean {
  const heartbeat = getHeartbeat()
  if (!heartbeat) return false
  const beat = Number(heartbeat.beat)
  if (beat !== lastBeatValue) {
    lastBeatValue = beat
    lastBeatSeenAt = Date.now()
  }
  return lastBeatSeenAt > 0 && Date.now() - lastBeatSeenAt < HEARTBEAT_TIMEOUT_SECONDS * 1000
}

// The strip's sentence: what to do now. In the lobby since 20 Nov (the fight's sentences went then). The airlock
// launches the match (founder, 23 Nov): the first player with a class to step through it starts the countdown.
// In the story's words since 24 Nov (founder: "il faut rester dans la sensibilisation narrative, pas casser le 4e mur").
// In the fight again since 30 Nov (founder: "ok pour l'onboarding"; his word of 28 Nov: text that tells the player
// what to do is welcome): seen online that day, nothing on the screen stated the hunt's objective, and the mission
// is said once, in the arrival, which E skips. Eight words at most, shown without pausing the game (George Fan,
// GDC 2012, "10 tutorial tips", Game Developer).
function lobbyLine(phase: number, me: PlayerView | null): string {
  const classless = !me || me.classId === ClassId.None
  if (phase === Phase.Lobby) return classless ? 'Suit up: step into a capsule' : 'Board the station: cross the airlock'
  if (phase === Phase.Hunt) return 'Restore the three systems marked on your map'
  if (phase === Phase.Final) return isMeBoss() ? 'Kill the crew before they purge you' : `Kill the ${CREATURE.title}. The three systems purge it.`
  if (phase !== Phase.ClassChoice) return ''
  return classless ? 'Boarding! Suit up now' : 'Boarding! Through the airlock'
}
// The sentence is bright for its first seconds in a phase, then steps back.
const LINE_BRIGHT_MS = 9000
let linePhase = -1
let lineSince = 0


function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${minutes}:${rest < 10 ? '0' : ''}${rest}`
}

function classColor(classId: number): Rgb {
  return CLASS_INFO[classId]?.color ?? GREY
}

function Badge(props: { classId: number; size: number; dim?: boolean }) {
  const info = CLASS_INFO[props.classId]
  return (
    <Chip tint={props.dim ? GREY : classColor(props.classId)} width={props.size} height={props.size} margin={{ right: 12 }}>
      <Txt value={info ? info.letter : '?'} size={Math.round(props.size * 0.55)} color={DARK_TEXT} width={props.size} height={props.size} align="middle-center" bold />
    </Chip>
  )
}

// What a crew row says on its right: only what matters now.
function rowStatus(p: PlayerView, bossAddress: string, phase: number): { text: string; color: Rgb } {
  if (p.address === bossAddress) return { text: 'BOSS', color: MIMIC_COLOR }
  if (p.dead) return { text: 'DEAD', color: GREY }
  const fighting = phase === Phase.Hunt || phase === Phase.Switch || phase === Phase.Final
  if (!fighting || p.classId === ClassId.None) return { text: '', color: GREY }
  if (p.downed) return { text: p.revive > 0 ? `REVIVE ${p.revive}%` : `DOWN ${p.bleedOut}`, color: ALERT }
  if (p.shielded) return { text: 'SHIELD', color: SHIELD }
  if (p.revivesLeft <= 0) return { text: 'LAST LIFE', color: ALERT }
  return { text: '', color: GREY }
}

// The crew panel's inner width, less the badge and its margin.
const ROW_INNER = HUD_STYLE.team.width - 36 - 48

function PlayerRow(props: { key?: string; player: PlayerView; me: string; hottest: boolean; bossAddress: string; phase: number; theme: HudTheme }) {
  const p = props.player
  const status = rowStatus(p, props.bossAddress, props.phase)
  const health = p.maxHealth > 0 && !p.dead ? p.health / p.maxHealth : 0
  const healthColor = p.downed ? ALERT : classColor(p.classId)
  return (
    <UiEntity uiTransform={{ width: ROW_INNER + 48, height: 52, flexDirection: 'row', alignItems: 'center', margin: { top: 8 }, pointerFilter: 'none' }}>
      <Badge classId={p.classId} size={36} dim={p.dead} />
      <UiEntity uiTransform={{ width: ROW_INNER, height: 52, flexDirection: 'column', justifyContent: 'center', pointerFilter: 'none' }}>
        <UiEntity uiTransform={{ width: ROW_INNER, height: 24, flexDirection: 'row', pointerFilter: 'none' }}>
          <Txt value={displayName(p.address)} size={17} color={p.dead ? props.theme.dim : props.theme.text} width={ROW_INNER - 110} height={24} bold={p.address === props.me} />
          <Txt value={status.text} size={14} color={rgba(status.color)} width={110} height={24} align="middle-right" bold />
        </UiEntity>
        <HudBar ratio={health} color={rgba(healthColor)} width={ROW_INNER} height={7} />
        <UiEntity uiTransform={{ width: ROW_INNER, height: 4, margin: { top: 4 }, pointerFilter: 'none' }}>
          <HudBar ratio={p.infection / INFECTION_MAX} color={Color4.create(1, 1, 1, props.hottest ? 1 : 0.85)} width={ROW_INNER} height={4} track={rgba(MIMIC_COLOR, 0.18)} gradient={MIMIC_GRADIENT_TEXTURE} />
        </UiEntity>
      </UiEntity>
    </UiEntity>
  )
}

function TeamPanel(props: { theme: HudTheme; players: PlayerView[]; me: string; hottest: string; bossAddress: string; phase: number }) {
  const at = HUD_STYLE.team
  const rows = props.theme.boss ? props.players.filter((p) => p.address !== props.bossAddress) : props.players
  if (rows.length === 0) return null
  return (
    <Frame
      tint={props.theme.frame}
      uiTransform={{ positionType: 'absolute', position: { top: at.top, left: at.left }, width: at.width, flexDirection: 'column', padding: { top: 16, bottom: 16, left: 18, right: 18 } }}
    >
      <Txt value={spaced(props.theme.boss ? 'PREY' : 'CREW')} size={16} color={rgba(props.theme.accent)} width={at.width - 36} height={22} bold />
      {rows.map((player) => (
        <PlayerRow
          key={player.address}
          player={player}
          me={props.me}
          hottest={player.address === props.hottest}
          bossAddress={props.bossAddress}
          phase={props.phase}
          theme={props.theme}
        />
      ))}
    </Frame>
  )
}

// Px for the name before the boss's bar: the longest of YOU, BOSS and the creature's name, letters spaced (PARASITE
// measures 106 px in the bold face at this size, as MIMIC measured 62 in the 86 it had).
const BOSS_LABEL = 130

function mimicStatus(): { label: string; ratio: number; status: string; health: string } | null {
  const mimic = getMimic()
  if (!mimic || mimic.state.mode === MimicMode.None) return null
  const state = mimic.state
  const match = getMatchState()
  const possessed = state.mode === MimicMode.Possessed
  const iAmBoss = isMeBoss()
  const label = iAmBoss ? 'YOU' : possessed ? 'BOSS' : CREATURE.upper
  const status = state.rushing
    ? `rushing at ${state.target === getMyAddress() ? 'you' : displayName(state.target)}`
    : state.action === MimicAction.Stunned
      ? 'STUNNED'
      : state.slowed
        ? 'TRAPPED'
        : state.action === MimicAction.Windup
          ? 'winding up'
          : !possessed && state.tired
            ? 'out of breath'
            : !possessed && state.target
              ? `hunting ${state.target === getMyAddress() ? 'you' : displayName(state.target)}`
              : possessed && !iAmBoss
                ? displayName(match?.bossAddress ?? '')
                : ''
  return { label, ratio: state.maxHealth > 0 ? state.health / state.maxHealth : 0, status, health: iAmBoss ? `${state.health} / ${state.maxHealth}` : '' }
}

function MissionStrip(props: { theme: HudTheme; phase: number; seconds: number; berserk: boolean; me: PlayerView | null; status: string }) {
  // The end screen's banner takes its place and says the same wait ("Next round in"; founder, 24 Nov: the banner
  // covered the timer).
  if (props.phase === Phase.End) return null
  const at = HUD_STYLE.mission
  const inner = at.width - 52
  const berserk = props.berserk && props.phase === Phase.Final
  const tag = spaced(berserk ? 'BERSERK' : TAGS[props.phase] ?? '')
  const clock = props.phase === Phase.Lobby ? '' : formatTime(props.seconds)
  const mimic = props.phase === Phase.Hunt || props.phase === Phase.Switch || props.phase === Phase.Final ? mimicStatus() : null
  const line = lobbyLine(props.phase, props.me)
  if (props.phase !== linePhase) {
    linePhase = props.phase
    lineSince = Date.now()
  }
  const lineFresh = (props.phase === Phase.Hunt || props.phase === Phase.Final) && Date.now() - lineSince < LINE_BRIGHT_MS
  // The cargo hold's damage boost, to the end of the round (SUPPLY), for everyone: the heroes' gain, the boss's warning.
  const boost = (props.phase === Phase.Hunt || props.phase === Phase.Switch || props.phase === Phase.Final) && isTeamBoosted()
  const tagColor = berserk ? rgba(ALERT) : rgba(props.theme.accent)
  return (
    <Frame
      tint={berserk ? ALERT : props.theme.frame}
      uiTransform={{
        positionType: 'absolute',
        position: { top: at.top, left: (1920 - at.width) / 2 },
        width: at.width,
        flexDirection: 'column',
        alignItems: 'center',
        padding: { top: 14, bottom: 16, left: 26, right: 26 }
      }}
    >
      <UiEntity uiTransform={{ width: inner, height: 52, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}>
        <Txt value={tag} size={20} color={tagColor} width={clock ? 170 : inner} height={52} align={clock ? 'middle-right' : 'middle-center'} bold />
        {clock ? <UiEntity uiTransform={{ width: 18, height: 10 }} /> : null}
        {clock ? (
          <UiEntity uiTransform={{ width: 150, height: 52, pointerFilter: 'none' }}>
            {props.theme.corruption > 0 ? (
              <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 3 }, width: 150, height: 52, pointerFilter: 'none' }}>
                <Txt value={clock} size={48} color={rgba(MIMIC_COLOR, 0.8 * props.theme.corruption)} width={150} height={52} bold />
              </UiEntity>
            ) : null}
            <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: 150, height: 52, pointerFilter: 'none' }}>
              <Txt value={clock} size={48} color={berserk ? rgba(ALERT) : props.theme.text} width={150} height={52} bold />
            </UiEntity>
          </UiEntity>
        ) : null}
      </UiEntity>
      {mimic ? (
        <UiEntity uiTransform={{ width: inner, height: 28, flexDirection: 'row', alignItems: 'center', margin: { top: 8 }, pointerFilter: 'none' }}>
          <Txt value={spaced(mimic.label)} size={16} color={rgba(MIMIC_COLOR)} width={BOSS_LABEL} height={28} bold />
          <HudBar ratio={mimic.ratio} color={Color4.White()} width={inner - BOSS_LABEL - 160} height={10} track={rgba(MIMIC_COLOR, 0.18)} gradient={MIMIC_GRADIENT_TEXTURE} />
          <Txt value={mimic.health || mimic.status} size={15} color={props.theme.dim} width={160} height={28} align="middle-right" />
        </UiEntity>
      ) : null}
      {boost ? (
        <Txt
          value={`${spaced('DAMAGE BOOST')}  +${Math.round(SUPPLY.damageBoost * 100)}%`}
          size={17}
          color={rgba(AID_LOOK.supply.boostColor)}
          width={inner}
          height={28}
          align="middle-center"
          bold
        />
      ) : null}
      {line ? <Txt value={line} size={18} color={lineFresh ? props.theme.text : props.theme.dim} width={inner} height={28} align="middle-center" bold={lineFresh} /> : null}
      {props.status ? <Txt value={props.status} size={16} color={rgba(ALERT)} width={inner} height={24} align="middle-center" /> : null}
    </Frame>
  )
}


// The bottom: health and stamina as two thin bars, then the three action tiles (or what to do while down).
function ActionBar(props: { me: PlayerView | null; phase: number; theme: HudTheme }) {
  const me = props.me
  if (!me || !CLASS_INFO[me.classId]) return null
  // Shown in the lobby too once a class is chosen: the kit can be tried there (founder, 24 Nov).
  if (props.phase !== Phase.Hunt && props.phase !== Phase.Final && props.phase !== Phase.Lobby && props.phase !== Phase.ClassChoice) return null
  const stamina = getStamina()
  const boss = isMeBoss()
  const TILES_WIDTH = tilesWidth(boss ? BOSS_TILE_COUNT : 3)
  const TILES_LEFT = (1920 - TILES_WIDTH) / 2
  const bars = (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { bottom: ACTION_TILES.bottom + ACTION_TILES.height + 12, left: TILES_LEFT },
        width: TILES_WIDTH,
        flexDirection: 'column',
        pointerFilter: 'none'
      }}
    >
      {!boss && !me.dead ? (
        <HudBar ratio={me.maxHealth > 0 ? me.health / me.maxHealth : 0} color={rgba(me.shielded ? SHIELD : me.downed ? ALERT : classColor(me.classId))} width={TILES_WIDTH} height={8} />
      ) : null}
      {stamina.active ? (
        <UiEntity uiTransform={{ width: TILES_WIDTH, height: 5, margin: { top: 5 }, pointerFilter: 'none' }}>
          <HudBar ratio={stamina.ratio} color={rgba(stamina.locked ? ALERT : props.theme.accent)} width={TILES_WIDTH} height={5} />
        </UiEntity>
      ) : null}
      {boss && isInSlowField() ? <Txt value="SLOWED" size={16} color={rgba(ALERT)} width={TILES_WIDTH} height={22} align="middle-center" bold /> : null}
    </UiEntity>
  )
  const tilesAt = { positionType: 'absolute' as const, position: { bottom: ACTION_TILES.bottom, left: TILES_LEFT }, width: TILES_WIDTH, pointerFilter: 'none' as const }
  if (boss) {
    return (
      <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', position: { top: 0, left: 0 }, pointerFilter: 'none' }}>
        {bars}
        <UiEntity uiTransform={tilesAt}>
          <BossTiles />
        </UiEntity>
      </UiEntity>
    )
  }
  if (me.downed || me.dead) {
    const title = me.dead ? 'DEAD' : `DOWN  ${me.bleedOut} s`
    const sub = me.dead ? 'Watch your crew' : me.revive > 0 ? `Revive ${me.revive}%` : 'An ally next to you revives you'
    return (
      <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', position: { top: 0, left: 0 }, pointerFilter: 'none' }}>
        {bars}
        <Frame tint={ALERT} uiTransform={{ ...tilesAt, height: ACTION_TILES.height, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
          <Txt value={title} size={26} color={rgba(ALERT)} width={220} height={ACTION_TILES.height} align="middle-center" bold />
          <Txt value={sub} size={17} color={props.theme.text} width={380} height={ACTION_TILES.height} />
        </Frame>
      </UiEntity>
    )
  }
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', position: { top: 0, left: 0 }, pointerFilter: 'none' }}>
      {bars}
      <UiEntity uiTransform={tilesAt}>
        <HeroTiles me={me} />
      </UiEntity>
    </UiEntity>
  )
}

function lookColor(look: ConsoleLook, theme: HudTheme): Rgb {
  if (look === 'done') return theme.accent
  return CONSOLE_LOOK_COLORS[look]
}

function ConsolePanel(props: { phase: number; theme: HudTheme }) {
  if (props.phase !== Phase.Hunt && props.phase !== Phase.Final) return null
  const at = HUD_STYLE.consoles
  const inner = at.width - 32
  const rows: { id: number; name: string; aid: string; progress: number; look: ConsoleLook }[] = []
  for (const [, state] of shipEntities(ConsoleState)) {
    const station = CONSOLE_AIDS[state.consoleId]
    const aid = !isPurgeTime() ? AID_LABEL[state.aid] ?? '' : state.purged ? 'Used' : 'Purge'
    if (station) rows.push({ id: station.id, name: station.place.toUpperCase(), aid, progress: state.progress, look: consoleLook(state) })
  }
  rows.sort((a, b) => a.id - b.id)
  return (
    <Frame
      tint={isObjectiveFlash() ? OBJECTIVE_COLOR : props.theme.frame}
      uiTransform={{ positionType: 'absolute', position: { top: at.top, right: at.right }, width: at.width, flexDirection: 'column', padding: { top: 12, bottom: 16, left: 16, right: 16 } }}
    >
      <Txt value={spaced('SYSTEMS')} size={16} color={rgba(isObjectiveFlash() ? OBJECTIVE_COLOR : props.theme.accent)} width={inner} height={22} bold />
      {rows.map((row) => (
        <UiEntity key={row.name} uiTransform={{ width: inner, height: 40, flexDirection: 'column', justifyContent: 'center', pointerFilter: 'none' }}>
          <UiEntity uiTransform={{ width: inner, height: 24, flexDirection: 'row', pointerFilter: 'none' }}>
            <Txt value={row.name} size={15} color={props.theme.text} width={inner - 100} height={24} bold />
            <Txt value={row.aid} size={13} color={props.theme.dim} width={100} height={24} align="middle-right" />
          </UiEntity>
          <HudBar ratio={row.progress / 100} color={rgba(lookColor(row.look, props.theme))} width={inner} height={6} />
        </UiEntity>
      ))}
    </Frame>
  )
}

// Who is the Parasite now, said to everyone as the new boss stands in its host's place (founder, 30 Nov: "des fois on
// comprend même pas que le joueur est devenu le boss... c'est justement notre moment le plus différenciateur"; the
// entrance's own card, cutscene-ui.tsx, with the host's name over it and what to do under it).
function PossessionCard() {
  const card = possessionCard()
  if (!card) return null
  const mine = card.host === getMyAddress()
  // It comes in with a stutter, then holds.
  const alpha = card.seconds < 0.24 ? (Math.floor(card.seconds * 25) % 2 === 0 ? 0.35 : 1) : 1
  const who = mine ? 'YOU ARE NOW THE' : `${displayName(card.host).toUpperCase()} IS NOW THE`
  const order = mine ? 'KILL THE CREW  //  THEY WILL TRY TO PURGE YOU' : 'BRING IT DOWN  //  THE THREE SYSTEMS PURGE IT'
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { right: 110, bottom: 190 }, width: 1100, height: 250, flexDirection: 'column', alignItems: 'flex-end', pointerFilter: 'none' }}>
      <Txt value={spaced(who)} size={30} color={Color4.create(1, 1, 1, 0.92 * alpha)} width={1100} height={46} align="middle-right" bold />
      <UiEntity uiTransform={{ width: 520, height: 4, pointerFilter: 'none' }} uiBackground={{ color: rgba(MIMIC_COLOR, alpha) }} />
      <Txt value={spaced(CREATURE.upper)} size={118} color={rgba(MIMIC_COLOR, alpha)} width={1100} height={150} align="middle-right" bold />
      <Txt value={order} size={22} color={Color4.create(1, 1, 1, 0.85 * alpha)} width={1100} height={36} align="middle-right" />
    </UiEntity>
  )
}

function LastHeroBanner(props: { me: PlayerView | null; theme: HudTheme }) {
  const match = getMatchState()
  if (!match || match.phase !== Phase.Final || !match.lastHero) return null
  const reveal = getRevealText()
  const width = 700
  return (
    <Frame
      tint={ALERT}
      uiTransform={{ positionType: 'absolute', position: { top: 250, left: (1920 - width) / 2 }, width, flexDirection: 'column', alignItems: 'center', padding: { top: 14, bottom: 14, left: 20, right: 20 } }}
    >
      <Txt value={`LAST HERO: ${displayName(match.lastHero)}`} size={26} color={rgba(ALERT)} width={width - 40} height={36} align="middle-center" bold />
      {reveal ? <Txt value={reveal} size={20} color={props.theme.text} width={width - 40} height={30} align="middle-center" /> : null}
    </Frame>
  )
}

function LeaderboardList(props: { theme: HudTheme; width: number }) {
  let board: { names: readonly string[]; seconds: readonly number[]; latestIndex: number } | null = null
  for (const [, value] of engine.getEntitiesWith(Leaderboard)) board = value
  if (!board || board.names.length === 0) return null
  const rows = board.names.slice(0, 5).map((names, i) => ({ i, names, seconds: board!.seconds[i] }))
  return (
    <UiEntity uiTransform={{ width: props.width, flexDirection: 'column', margin: { top: 4, bottom: 4 } }}>
      <Txt value="FASTEST CREWS" size={16} color={rgba(props.theme.accent)} width={props.width} height={26} align="middle-center" bold />
      {rows.map((row) => (
        <Txt
          key={String(row.i)}
          value={`${row.i + 1}. ${formatTime(row.seconds)}   ${row.names}`}
          size={18}
          color={row.i === board!.latestIndex ? rgba(props.theme.accent) : props.theme.text}
          width={props.width}
          height={26}
          align="middle-center"
        />
      ))}
    </UiEntity>
  )
}

// The end screen: a banner at the top and the leaderboard at the side, so the cinematic behind them shows
// (end-cinematic.ts; founder, 24 Nov: "on voit ça à l'écran de fin").
function EndScreen(props: { phase: number; seconds: number; theme: HudTheme }) {
  const match = getMatchState()
  if (!match || props.phase !== Phase.End) return null
  const bossWon = match.result === Result.Mimic
  const title = bossWon ? (match.bossAddress ? 'THE BOSS WINS' : `THE ${CREATURE.upper} WINS`) : 'THE HEROES WIN'
  const team = match.teamTime > 0 ? `${CREATURE.title} killed in the hunt in ${formatTime(match.teamTime)}` : ''
  const width = 900
  const side = 440
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}>
      <Frame
        tint={bossWon ? MIMIC_COLOR : props.theme.frame}
        uiTransform={{ positionType: 'absolute', position: { top: 24, left: (1920 - width) / 2 }, width, flexDirection: 'column', alignItems: 'center', padding: { top: 12, bottom: 12, left: 20, right: 20 } }}
      >
        <Txt value={title} size={44} color={rgba(bossWon ? MIMIC_COLOR : props.theme.accent)} width={width - 40} height={58} align="middle-center" bold />
        {match.endReason ? <Txt value={match.endReason} size={20} color={props.theme.text} width={width - 40} height={28} align="middle-center" /> : null}
        {team ? <Txt value={team} size={18} color={props.theme.dim} width={width - 40} height={26} align="middle-center" /> : null}
        <Txt value={`Next round in ${props.seconds} s`} size={16} color={props.theme.dim} width={width - 40} height={24} align="middle-center" />
      </Frame>
      <Frame
        tint={props.theme.frame}
        uiTransform={{ positionType: 'absolute', position: { top: 300, right: 32 }, width: side, flexDirection: 'column', alignItems: 'center', padding: { top: 10, bottom: 10, left: 10, right: 10 }, display: hasLeaderboard() ? 'flex' : 'none' }}
      >
        <LeaderboardList theme={props.theme} width={side - 20} />
      </Frame>
    </UiEntity>
  )
}

function hasLeaderboard(): boolean {
  for (const [, value] of engine.getEntitiesWith(Leaderboard)) return value.names.length > 0
  return false
}

// Four short ticks around the screen centre: a hit landed (yellow).
// What stands at the true centre of the window, whatever its shape: the children are placed from that point. The HUD's
// own pixels are those of a 16:9 screen scaled to the window, so a fixed (960, 540) is the centre of a 16:9 window
// only: in a taller one the aiming dot stood above the point the rounds go to (founder, 30 Nov: "l'axe du tir n'est pas
// forcément aligné avec le viseur... quand on tire loin je vois le tir qui part vers le bas"; measured on a 1300 x 794
// picture: the dot at 366, the centre at 397).
function ScreenCentre(props: { children?: ReactEcs.JSX.ReactNode }) {
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
    >
      <UiEntity uiTransform={{ width: 0, height: 0, pointerFilter: 'none' }}>{props.children}</UiEntity>
    </UiEntity>
  )
}

function HitMarker() {
  const color = Color4.create(1, 0.85, 0.2, 1)
  const tick = (top: number, left: number) => (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top, left }, width: 8, height: 8, pointerFilter: 'none' }} uiBackground={{ color }} />
  )
  return (
    <ScreenCentre>
      {tick(-18, -18)}
      {tick(-18, 10)}
      {tick(10, -18)}
      {tick(10, 10)}
    </ScreenCentre>
  )
}

// The moment of black the end scene opens on, under the end's banner and panels (end-cinematic.ts).
function EndFade() {
  const alpha = getEndFade()
  if (alpha <= 0) return null
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
      uiBackground={{ color: Color4.create(0, 0, 0, alpha) }}
    />
  )
}

function Hud() {
  const match = getMatchState()
  const synced = isStateSyncronized()
  const alive = isServerAlive()
  const me = getMyAddress()
  const myPlayer = getMyPlayer()
  const players = getPlayers()
  const phase = match ? match.phase : Phase.Lobby
  const seconds = getSecondsLeft()
  const berserk = match?.berserk === true
  const toast = getToast()
  const bossAddress = match?.bossAddress ?? ''
  const theme = hudTheme()

  let hottest = ''
  let hottestValue = 0
  for (const p of players) {
    if (p.infection > hottestValue) {
      hottestValue = p.infection
      hottest = p.address
    }
  }

  const status = !synced ? 'Connecting...' : !alive ? 'Server waking up...' : ''
  const aiming = isShooterAiming() || (isMeBoss() && isRigActive())
  const hurt = getHurtFeedback()
  const purgeCountdown = getPurgeCountdown()
  const purgeFlash = getPurgeFlash()
  const deathFlash = getDeathFlash()
  const berserkFlash = getBerserkFlash()
  const marker = isHitMarkerShowing()
  const alertAt = HUD_STYLE.alert

  // A cutscene has the screen to itself: its bars and its own overlay (cutscene-ui.tsx).
  const cutscene = getCutscene()
  if (cutscene) return <CutsceneOverlay cutscene={cutscene} theme={theme} />

  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%' }}>
      <Corruption theme={theme} />
      <EndFade />
      <MissionStrip theme={theme} phase={phase} seconds={seconds} berserk={berserk} me={myPlayer} status={status} />
      <TeamPanel theme={theme} players={players} me={me} hottest={hottestValue > 0 ? hottest : ''} bossAddress={bossAddress} phase={phase} />
      <ConsolePanel phase={phase} theme={theme} />
      <MiniMap />
      <ObjectivePips />
      <ActionBar me={myPlayer} phase={phase} theme={theme} />
      <LastHeroBanner me={myPlayer} theme={theme} />
      <PossessionCard />
      <EndScreen phase={phase} seconds={seconds} theme={theme} />

      {hurt ? (
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
          uiBackground={{ color: Color4.create(1, 0, 0, (0.12 + 0.28 * hurt.strength) * hurt.weight) }}
        />
      ) : null}
      {deathFlash > 0 ? (
        // The mimic's death bursting (death-fx.ts): white, once.
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
          uiBackground={{ color: Color4.create(1, 0.95, 1, deathFlash) }}
        />
      ) : null}
      {berserkFlash > 0 ? (
        // The berserk's start (berserk-fx.ts): red, once.
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
          uiBackground={{ color: Color4.create(1, 0.1, 0.05, berserkFlash) }}
        />
      ) : null}
      {purgeFlash > 0 ? (
        // The purge's blast on every screen, in the ship's cyan (founder, 22 Nov: it hits the boss anywhere).
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
          uiBackground={{ color: Color4.create(0.3, 0.9, 1, PURGE.flashAlpha * purgeFlash) }}
        />
      ) : null}
      {purgeCountdown !== null ? (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 300, left: 610 }, width: 700, height: 110, pointerFilter: 'none' }}>
          <Txt value={`PURGE ${purgeCountdown}`} size={72} color={Color4.create(0.3, 0.9, 1, 1)} width={700} height={110} align="middle-center" bold />
        </UiEntity>
      ) : null}
      {hurt ? (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 620, left: 860 }, width: 200, height: 80, pointerFilter: 'none' }}>
          <Txt value={hurt.text} size={hurt.weight < 1 ? 34 : 64} color={Color4.create(1, 0.25, 0.2, Math.min(1, 0.4 + hurt.strength) * (hurt.weight < 1 ? 0.7 : 1))} width={200} height={80} align="middle-center" bold />
        </UiEntity>
      ) : null}
      {hurt && hurt.source ? (
        // What hit the boss when the ship did it (a turret, the purge), in the ship's cyan (founder, 22 Nov).
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 585, left: 810 }, width: 300, height: 36, pointerFilter: 'none' }}>
          <Txt value={hurt.source} size={26} color={Color4.create(0.3, 0.9, 1, Math.min(1, 0.5 + hurt.strength))} width={300} height={36} align="middle-center" bold />
        </UiEntity>
      ) : null}

      {aiming ? (
        <ScreenCentre>
          <UiEntity uiTransform={{ positionType: 'absolute', position: { top: -3, left: -3 }, width: 6, height: 6, pointerFilter: 'none' }} uiBackground={{ color: WHITE }} />
        </ScreenCentre>
      ) : null}
      {marker ? <HitMarker /> : null}

      <SpectatorPanel theme={theme} />
      <ConsoleGameScreen />

      {/* Not over the end screen: a hero's fall announced a moment before stayed on it ("is down! Stand next to them"). */}
      {toast && phase !== Phase.End ? (
        <Frame
          tint={theme.frame}
          uiTransform={{
            positionType: 'absolute',
            position: { top: alertAt.top, left: (1920 - alertAt.width) / 2 },
            width: alertAt.width,
            height: 60,
            justifyContent: 'center',
            alignItems: 'center',
            padding: { left: 18, right: 18 }
          }}
        >
          <Txt value={toast} size={20} color={theme.text} width={alertAt.width - 36} height={52} align="middle-center" bold />
        </Frame>
      ) : null}
      <ArrivalFade />
      <Transmission theme={theme} />
    </UiEntity>
  )
}

export function setupHud(): void {
  ReactEcsRenderer.setUiRenderer(Hud, { virtualWidth: 1920, virtualHeight: 1080 })
}
