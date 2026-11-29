import './shared/components'
import './shared/messages'
import { isServer } from '@dcl/sdk/network'
import { initClient } from './client/client'
import { initServer } from './server/server'

// One codebase, two runtimes: the Multiplayer Server runs the game, every client shows it
// (docs: networking/authoritative-servers, isServer).
export function main() {
  if (isServer()) {
    initServer()
    return
  }
  initClient()
}
