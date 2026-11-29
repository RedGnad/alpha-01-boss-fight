import { engine, PointerLock } from '@dcl/sdk/ecs'
import { Phase } from '../shared/config'
import { isConsoleOpen } from './console-game'
import { isSpectating } from './spectator'
import { getMatchState, getMyPlayer } from './state'

// Mouse look for the whole game (founder, 18 Nov 2026): the cursor is locked, so moving the mouse turns the camera
// without dragging, and clicks go through the crosshair at the screen centre (docs: interactivity/button-events/
// click-events, "Lock or unlock the cursor"; interactivity/mouse-movement). The lock is requested again at each
// change of the player's situation (phase, down, revived), so Esc still frees the cursor until the next change.
// It is released when the player has buttons to click: the console micro-game, the spectator's bar. Desktop
// only: PointerLock has no effect on the mobile app (same doc).

let lastKey = ''

export function cursorSystem(): void {
  const match = getMatchState()
  const phase = match ? match.phase : Phase.Lobby
  const me = getMyPlayer()
  const buttons = isConsoleOpen() || isSpectating()
  const key = `${phase}|${buttons}|${me?.downed === true}|${me?.dead === true}`
  if (key === lastKey) return
  lastKey = key
  PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: !buttons })
}
