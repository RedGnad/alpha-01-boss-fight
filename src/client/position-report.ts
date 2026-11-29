import { engine, Transform } from '@dcl/sdk/ecs'
import { isStateSyncronized } from '@dcl/sdk/network'
import { room } from '../shared/messages'
import { getMyPlayer } from './state'

// Tells the server where this client's avatar stands (the 'selfPos' message; combat.ts, getServerPlayerPosition, says
// why): every EVERY_MS while it moves, every IDLE_MS while it stands, once the player is in the server's roster.

const EVERY_MS = 200
const IDLE_MS = 1000
const MOVED = 0.05

let sentAt = 0
let last: { x: number; y: number; z: number } | null = null

export function positionReportSystem(): void {
  const now = Date.now()
  if (now - sentAt < EVERY_MS || !isStateSyncronized() || !getMyPlayer()) return
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!at) return
  const moved = !last || Math.abs(at.x - last.x) + Math.abs(at.y - last.y) + Math.abs(at.z - last.z) > MOVED
  if (!moved && now - sentAt < IDLE_MS) return
  sentAt = now
  last = { x: at.x, y: at.y, z: at.z }
  room.send('selfPos', last).catch(() => undefined)
}
