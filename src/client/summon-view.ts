import { engine, inputSystem, InputAction, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { Minion } from '../shared/components'
import { CREATURE, MINIONS, Phase } from '../shared/config'
import { onReactorPlatform } from '../shared/ship-layout'
import { room } from '../shared/messages'
import { isMeBoss } from './boss-controls'
import { playSfx, SFX } from './sounds'
import { displayName, getMatchState, getMyAddress } from './state'
import { showToast } from './toast'
import { shipEntities } from './ship-space'

// The boss's summon of the small mimics (server/minions.ts, founder, 20 Nov): key 1 on the reactor's central platform
// (founder, 21 Nov), the
// state its action tile shows, and the warning everyone gets when they come out. The server decides; the client
// keeps its own clock of the cooldown from the final's start and the last summon it heard of.

let lastPhase = -1
let finalStartedAt = 0
let lastSummonAt = 0

export function getSummonState(): { inReactor: boolean; left: number; ratio: number; full: boolean } {
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  const readyAt = Math.max(finalStartedAt + MINIONS.firstAfterMs, lastSummonAt > 0 ? lastSummonAt + MINIONS.cooldownMs : 0)
  const remaining = Math.max(0, readyAt - Date.now())
  const span = lastSummonAt > 0 ? MINIONS.cooldownMs : MINIONS.firstAfterMs
  let alive = 0
  for (const [,] of shipEntities(Minion)) alive += 1
  return {
    inReactor: at ? onReactorPlatform(at.x, at.z) : false,
    left: Math.ceil(remaining / 1000),
    ratio: remaining > 0 ? Math.min(1, remaining / span) : 0,
    full: alive >= MINIONS.maxAlive
  }
}

export function setupSummonView(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'summoned') {
      lastSummonAt = Date.now()
      const mine = data.address === getMyAddress()
      const who = data.address.startsWith('0x') ? displayName(data.address) : `The ${CREATURE.name}`
      showToast(mine ? `Small ${CREATURE.plural} summoned: they hunt the heroes` : `${who} summons small ${CREATURE.plural}!`, 3)
      playSfx(SFX.summon, 0.8)
    }
    if (data.kind === 'summonRefused' && data.address === getMyAddress()) {
      showToast(data.amount === 1 ? 'Summon from the centre of the reactor' : 'The summon is not ready yet', 2)
    }
  })
}

export function summonSystem(): void {
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase !== lastPhase) {
    if (phase === Phase.Final) {
      finalStartedAt = Date.now()
      lastSummonAt = 0
    }
    lastPhase = phase
  }
  if (phase !== Phase.Final || !isMeBoss()) return
  if (inputSystem.isTriggered(InputAction.IA_ACTION_3, PointerEventType.PET_DOWN)) {
    room.send('summon', {}).catch((error) => console.error('[CLIENT] summon failed', error))
  }
}
