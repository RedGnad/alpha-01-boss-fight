import { currentShip } from './ships'

// Every line says which ship it is about (server/ships.ts): the ship in play when it was written.
export function log(...args: unknown[]): void {
  console.log('[SERVER]', `[ship ${currentShip()}]`, ...args)
}

// An exception escaping a server system is rethrown every tick and stops the local server:
// every system and message handler is wrapped so one failure only skips that tick or message.
export function guardSystem(name: string, system: (dt: number) => void): (dt: number) => void {
  return (dt: number) => {
    try {
      system(dt)
    } catch (error) {
      console.error(`[SERVER] ${name} failed`, error)
    }
  }
}
