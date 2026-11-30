import ReactEcs, { Label, TextAlignType, UiEntity, UiTransformProps } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { HUD_STYLE, INFECTION_MAX, Phase } from '../shared/config'
import { isMeBoss } from './boss-controls'
import { getMatchState, getMyPlayer } from './state'

// The HUD's look, shared by every panel (HUD_STYLE; founder, 20 Nov, validated mockup): the ship's terminal, which
// the mimic infects. One font, a custom .ttf with the built-in sans-serif as its fallback (docs: fonts, `fontSrc` and
// `font`); one panel, a white frame texture drawn as nine slices and tinted per panel (docs: 2d-ui/ui_background,
// `textureMode: 'nine-slices'`, `color` as a tint); one role per colour.

export type Rgb = { r: number; g: number; b: number }

export const SHIP = HUD_STYLE.colors.ship
export const MIMIC_COLOR = HUD_STYLE.colors.mimic
export const ALERT = HUD_STYLE.colors.alert
export const GREY: Rgb = { r: 0.42, g: 0.47, b: 0.54 }

export function rgba(color: Rgb, alpha = 1): Color4 {
  return Color4.create(color.r, color.g, color.b, alpha)
}

export function mix(a: Rgb, b: Rgb, k: number): Rgb {
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k }
}

export type HudTheme = {
  // The panels' edge colour, and the colour of the ship's information (clock, consoles, headers).
  frame: Rgb
  accent: Rgb
  text: Color4
  dim: Color4
  // 0 to 1: how far the player's own infection has corrupted their screen.
  corruption: number
  boss: boolean
}

export function hudTheme(): HudTheme {
  const text = rgba(HUD_STYLE.colors.text)
  const dim = rgba(HUD_STYLE.colors.dim)
  if (isMeBoss()) return { frame: MIMIC_COLOR, accent: MIMIC_COLOR, text, dim, corruption: 0, boss: true }
  const me = getMyPlayer()
  // In the final the Parasite has made its choice and takes nobody else: a hero's screen is clean again (founder,
  // 30 Nov: "enlever l'effet de glitch sur l'écran quand on est dans la finale et qu'on n'a pas été choisi par le
  // parasite, ça n'a plus de sens... on va pas se faire contrôler de toute façon").
  const phase = getMatchState()?.phase
  const chosen = phase === Phase.Final || phase === Phase.End
  const ratio = me && !me.isBot && !chosen ? me.infection / INFECTION_MAX : 0
  const corruption = Math.max(0, Math.min(1, (ratio - HUD_STYLE.corruptFrom) / (1 - HUD_STYLE.corruptFrom)))
  return { frame: mix(SHIP, MIMIC_COLOR, corruption), accent: SHIP, text, dim, corruption, boss: false }
}

export function Txt(props: {
  key?: string
  value: string
  size: number
  color: Color4
  width: number
  height: number
  align?: TextAlignType
  bold?: boolean
}) {
  return (
    <Label
      value={props.value}
      fontSize={props.size}
      color={props.color}
      textAlign={props.align ?? 'middle-left'}
      font="sans-serif"
      fontSrc={props.bold ? HUD_STYLE.fontBold : HUD_STYLE.font}
      uiTransform={{ width: props.width, height: props.height, pointerFilter: 'none' }}
    />
  )
}

// The short titles (HUNT, CREW...) with a space between letters: the mockup's letter spacing, which a scene's text
// cannot set.
export function spaced(text: string): string {
  return text.split('').join(' ')
}

// A panel: the frame texture, tinted. Its 24 px corners hold the edge and the halo, so content sits inside a padding.
// `lit` takes the grey-filled frame, so the tint colours the inside too (a ready action).
export function Frame(props: { tint: Rgb; alpha?: number; lit?: boolean; uiTransform: UiTransformProps; children?: ReactEcs.JSX.ReactNode }) {
  const slice = HUD_STYLE.frameSlice
  return (
    <UiEntity
      uiTransform={{ pointerFilter: 'none', ...props.uiTransform }}
      uiBackground={{
        texture: { src: props.lit ? HUD_STYLE.frameLit : HUD_STYLE.frame },
        textureMode: 'nine-slices',
        textureSlices: { top: slice, bottom: slice, left: slice, right: slice },
        color: rgba(props.tint, props.alpha ?? 1)
      }}
    >
      {props.children}
    </UiEntity>
  )
}

// A solid chip with cut corners, tinted: class badges and key labels, with their text inside.
export function Chip(props: { tint: Rgb; width: number; height: number; margin?: UiTransformProps['margin']; children?: ReactEcs.JSX.ReactNode }) {
  return (
    <UiEntity
      uiTransform={{ width: props.width, height: props.height, margin: props.margin, justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
      uiBackground={{
        texture: { src: HUD_STYLE.chip },
        textureMode: 'nine-slices',
        textureSlices: { top: 0.3, bottom: 0.3, left: 0.3, right: 0.3 },
        color: rgba(props.tint)
      }}
    >
      {props.children}
    </UiEntity>
  )
}

// A flat bar: the track, then the fill.
// `gradient`: a texture stretched over the fill (its colour then tints it: white keeps the texture's own colours).
export function HudBar(props: { ratio: number; color: Color4; width: number; height: number; track?: Color4; gradient?: string }) {
  const fill = Math.max(0, Math.min(1, props.ratio)) * props.width
  const background = props.gradient ? { color: props.color, textureMode: 'stretch' as const, texture: { src: props.gradient } } : { color: props.color }
  return (
    <UiEntity uiTransform={{ width: props.width, height: props.height, pointerFilter: 'none' }} uiBackground={{ color: props.track ?? Color4.create(1, 1, 1, 0.12) }}>
      <UiEntity uiTransform={{ width: fill, height: props.height }} uiBackground={background} />
    </UiEntity>
  )
}

// The corruption over the whole screen once the infection runs high: scan lines, and thin bars that jump around.
let glitchSeed = 0
let glitchAt = 0

function glitchBars(k: number): { top: number; left: number; width: number; height: number; mimic: boolean }[] {
  const now = Date.now()
  if (now - glitchAt > HUD_STYLE.glitchEveryMs) {
    glitchAt = now
    glitchSeed = Math.floor(Math.random() * 1e9)
  }
  let seed = glitchSeed
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const count = Math.floor(next() * 4 * k)
  const bars = []
  for (let i = 0; i < count; i++) {
    bars.push({ top: Math.floor(next() * 1060), left: Math.floor(next() * 1500), width: 120 + Math.floor(next() * 380), height: 3 + Math.floor(next() * 6), mimic: next() < 0.6 })
  }
  return bars
}

export function Corruption(props: { theme: HudTheme }) {
  const k = props.theme.corruption
  if (k <= 0) return null
  const bars = glitchBars(k)
  const lines = Math.max(0, (k - (HUD_STYLE.scanlinesFrom - HUD_STYLE.corruptFrom) / (1 - HUD_STYLE.corruptFrom)) * 2)
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}>
      {lines > 0 ? (
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', pointerFilter: 'none' }}
          uiBackground={{ texture: { src: HUD_STYLE.scanlines }, textureMode: 'stretch', color: rgba(MIMIC_COLOR, Math.min(1, lines) * 0.8) }}
        />
      ) : null}
      {bars.map((bar, i) => (
        <UiEntity
          key={`glitch-${i}`}
          uiTransform={{ positionType: 'absolute', position: { top: bar.top, left: bar.left }, width: bar.width, height: bar.height, pointerFilter: 'none' }}
          uiBackground={{ color: rgba(bar.mimic ? MIMIC_COLOR : SHIP, 0.25 + 0.4 * k) }}
        />
      ))}
    </UiEntity>
  )
}

// What stands at the true centre of the window, whatever its shape: the children are placed from that point. The HUD's
// own pixels are those of a 16:9 screen scaled to the window, so a fixed (960, 540) is the centre of a 16:9 window
// only: in a taller one the aiming dot stood above the point the rounds go to (founder, 30 Nov: "l'axe du tir n'est pas
// forcément aligné avec le viseur... quand on tire loin je vois le tir qui part vers le bas"; measured on a 1300 x 794
// picture: the dot at 366, the centre at 397).
export function ScreenCentre(props: { children?: ReactEcs.JSX.ReactNode }) {
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
    >
      <UiEntity uiTransform={{ width: 0, height: 0, pointerFilter: 'none' }}>{props.children}</UiEntity>
    </UiEntity>
  )
}
