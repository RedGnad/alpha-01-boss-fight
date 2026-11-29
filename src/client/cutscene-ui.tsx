import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { ARRIVAL, ARRIVAL_CUT, ENTRANCE_SHOT, HUD_STYLE, LANDING } from '../shared/config'
import { arrivalFade, arrivalLine } from './arrival'
import { Frame, HudTheme, rgba, spaced, Txt } from './hud-style'

// What the screen shows over a cutscene instead of the HUD (cutscene.ts, getCutscene), px on the 1920 x 1080 canvas:
// two black bars that slide in and out, the arrival's transmission from Earth (a portrait, who speaks, a signal
// meter, the line typed out), and the mimic's name when it strikes.

const BAR = 118
const BAR_SLIDE = 0.45
const SHIP = HUD_STYLE.colors.ship
const MIMIC = HUD_STYLE.colors.mimic
const BLACK = Color4.create(0, 0, 0, 1)

function Bars(props: { seconds: number; total: number }) {
  const shown = Math.max(0, Math.min(1, props.seconds / BAR_SLIDE, (props.total - props.seconds) / BAR_SLIDE))
  const height = Math.round(BAR * shown)
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height, pointerFilter: 'none' }} uiBackground={{ color: BLACK }} />
      <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 0, left: 0 }, width: '100%', height, pointerFilter: 'none' }} uiBackground={{ color: BLACK }} />
    </UiEntity>
  )
}

// The portrait's two pictures side by side in its file: at rest, speaking.
function portraitFrame(speaking: boolean, seconds: number): number[] {
  const second = speaking && Math.floor(seconds * 9) % 2 === 1
  return second ? [0.5, 0, 0.5, 1, 1, 1, 1, 0] : [0, 0, 0, 1, 0.5, 1, 0.5, 0]
}

// Drawn over the arrival's cutscene and, for its last line, over the black that follows it (hud.tsx).
export function Transmission(props: { theme: HudTheme }) {
  const line = arrivalLine()
  if (!line) return null
  const shownChars = Math.ceil(line.text.length * Math.min(1, line.since / ARRIVAL.typeSeconds))
  const typing = shownChars < line.text.length
  const width = 1040
  const left = (1920 - width) / 2
  const bars = [0, 1, 2, 3, 4, 5, 6]
  return (
    <Frame tint={SHIP} uiTransform={{ positionType: 'absolute', position: { left, bottom: ARRIVAL_CUT === 'landing' ? LANDING.panelBottom : BAR + 26 }, width, height: 196, flexDirection: 'row', padding: { top: 18, bottom: 18, left: 22, right: 26 } }}>
      <UiEntity uiTransform={{ width: 160, height: 160, pointerFilter: 'none' }} uiBackground={{ texture: { src: ARRIVAL.portrait }, textureMode: 'stretch', uvs: portraitFrame(typing, line.seconds) }} />
      <UiEntity uiTransform={{ width: width - 160 - 48 - 22, height: 160, margin: { left: 22 }, flexDirection: 'column', pointerFilter: 'none' }}>
        <UiEntity uiTransform={{ width: '100%', height: 30, flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
          <Txt value={spaced(ARRIVAL.speaker)} size={20} color={rgba(SHIP)} width={210} height={30} bold />
          <Txt value={ARRIVAL.channel} size={15} color={rgba(SHIP, 0.6)} width={430} height={30} />
          <UiEntity uiTransform={{ width: 150, height: 26, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', pointerFilter: 'none' }}>
            {bars.map((i) => {
              // The signal's meter: alive while a line is being said, low when it is not.
              const wave = typing ? 0.35 + 0.65 * Math.abs(Math.sin(line.seconds * (7 + i * 1.7) + i)) : 0.18
              return <UiEntity key={`signal-${i}`} uiTransform={{ width: 9, height: Math.round(24 * wave), margin: { left: 5 }, pointerFilter: 'none' }} uiBackground={{ color: rgba(SHIP, 0.9) }} />
            })}
          </UiEntity>
        </UiEntity>
        <UiEntity uiTransform={{ width: '100%', height: 2, margin: { top: 6, bottom: 10 }, pointerFilter: 'none' }} uiBackground={{ color: rgba(SHIP, 0.35) }} />
        <Label
          value={line.text.slice(0, shownChars)}
          fontSize={27}
          color={rgba(props.theme.text)}
          textAlign="top-left"
          textWrap="wrap"
          font="sans-serif"
          fontSrc={HUD_STYLE.font}
          uiTransform={{ width: '100%', height: 100, pointerFilter: 'none' }}
        />
      </UiEntity>
    </Frame>
  )
}

function NameCard(props: { seconds: number }) {
  const since = props.seconds - ENTRANCE_SHOT.cardAt
  if (since < 0) return null
  // It comes in with a stutter, then holds.
  const alpha = since < 0.24 ? (Math.floor(since * 25) % 2 === 0 ? 0.35 : 1) : 1
  return (
    // On the right: the Explorer's own chat stands at the bottom left (build-ui skill, Placement).
    <UiEntity uiTransform={{ positionType: 'absolute', position: { right: 110, bottom: BAR + 40 }, width: 1100, height: 210, flexDirection: 'column', alignItems: 'flex-end', pointerFilter: 'none' }}>
      <UiEntity uiTransform={{ width: 520, height: 4, pointerFilter: 'none' }} uiBackground={{ color: rgba(MIMIC, alpha) }} />
      <Txt value={spaced(ENTRANCE_SHOT.name)} size={118} color={rgba(MIMIC, alpha)} width={1100} height={150} align="middle-right" bold />
      <Txt value={ENTRANCE_SHOT.line} size={22} color={Color4.create(1, 1, 1, 0.85 * alpha)} width={1100} height={36} align="middle-right" />
    </UiEntity>
  )
}

// The arrival's black (arrival.ts, arrivalFade): over the cutscene's bars and the HUD alike, under Earth's transmission.
export function ArrivalFade() {
  const alpha = arrivalFade()
  if (alpha <= 0) return null
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
      uiBackground={{ color: Color4.create(0, 0, 0, alpha) }}
    />
  )
}

export function CutsceneOverlay(props: { cutscene: { name: string; seconds: number; total: number; skippable: boolean }; theme: HudTheme }) {
  const { cutscene } = props
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', pointerFilter: 'none' }}>
      <Bars seconds={cutscene.seconds} total={cutscene.total} />
      {cutscene.name === 'entrance' ? <NameCard seconds={cutscene.seconds} /> : null}
      {cutscene.skippable ? (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { right: 60, bottom: 40 }, width: 220, height: 36, pointerFilter: 'none' }}>
          <Txt value="E  SKIP" size={18} color={Color4.create(1, 1, 1, 0.55)} width={220} height={36} align="middle-right" bold />
        </UiEntity>
      ) : null}
      <ArrivalFade />
      <Transmission theme={props.theme} />
    </UiEntity>
  )
}
