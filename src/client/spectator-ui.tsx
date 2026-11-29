import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { Frame, HudTheme, rgba, Txt } from './hud-style'
import { getWatched, spectatorReason, takeWatchedSeat, watchNext } from './spectator'

// The spectator's bar at the bottom of the screen (spectator.ts; founder, 21 Nov): who is watched, two arrows to go
// from one character to the next, and for a player who joined during the match, the button that takes a watched
// computer ally's place. The cursor is free meanwhile (cursor.ts), so these are plain clicks.

const WIDTH = 760

function Arrow(props: { label: string; onPick: () => void; theme: HudTheme }) {
  return (
    <UiEntity
      uiTransform={{ width: 70, height: 56, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: rgba(props.theme.frame), borderRadius: 8 }}
      uiBackground={{ color: Color4.create(0.05, 0.08, 0.12, 0.9) }}
      onMouseDown={props.onPick}
    >
      <Txt value={props.label} size={30} color={props.theme.text} width={70} height={56} align="middle-center" bold />
    </UiEntity>
  )
}

export function SpectatorPanel(props: { theme: HudTheme }) {
  const reason = spectatorReason()
  if (!reason) return null
  const watched = getWatched()
  const canTake = reason === 'late' && watched !== null && watched.bot && watched.standing
  const line = reason === 'late' ? 'A round is on: you watch until the next one' : 'You are dead: you watch until the next round'
  return (
    <Frame
      tint={props.theme.frame}
      uiTransform={{
        positionType: 'absolute',
        position: { bottom: 40, left: (1920 - WIDTH) / 2 },
        width: WIDTH,
        flexDirection: 'column',
        alignItems: 'center',
        padding: { top: 12, bottom: 14, left: 16, right: 16 }
      }}
    >
      <Txt value={line} size={18} color={props.theme.dim} width={WIDTH - 32} height={26} align="middle-center" />
      <UiEntity uiTransform={{ width: WIDTH - 32, height: 64, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
        <Arrow label="<" onPick={() => watchNext(-1)} theme={props.theme} />
        <Txt value={watched ? `Watching: ${watched.name}` : 'Nobody to watch'} size={24} color={props.theme.text} width={440} height={56} align="middle-center" bold />
        <Arrow label=">" onPick={() => watchNext(1)} theme={props.theme} />
      </UiEntity>
      {canTake ? (
        <UiEntity
          uiTransform={{ width: 340, height: 56, margin: { top: 8 }, justifyContent: 'center', alignItems: 'center', borderRadius: 8 }}
          uiBackground={{ color: rgba(props.theme.accent) }}
          onMouseDown={takeWatchedSeat}
        >
          <Txt value="Take their place" size={24} color={Color4.Black()} width={340} height={56} align="middle-center" bold />
        </UiEntity>
      ) : null}
    </Frame>
  )
}
