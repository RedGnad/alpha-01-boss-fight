import { getShipHumans } from './roster'

// Who a message about the ship in play goes to: its own players (server/ships.ts). Null when it has none: an empty
// list must never be passed on, a send without addressees reaches everyone in the scene.
export function shipAudience(): { to: string[] } | null {
  const to = getShipHumans()
  return to.length > 0 ? { to } : null
}
