import { AttackKind } from '../shared/config'
import { insideCircle, insideLine } from '../shared/geometry'
import { room } from '../shared/messages'
import { shipAudience } from './audience'
import { perShip } from './ships'

// Warned attacks (docs/state.md, page 2): a shape on the floor during a visible wind-up, then the strike.
// Each client checks its own avatar against the shape at impact and reports it; the server validates the
// report against the attack's time window. Computer-controlled heroes are checked here, by position.

export type Shape = { x: number; z: number; dirX: number; dirZ: number; length: number; width: number; radius: number }

export type AttackRecord = {
  id: number
  kind: AttackKind
  owner: string
  hitAt: number
  activeUntil: number
  damage: number
  shape: Shape
  hits: Set<string>
  botsResolved: Set<string>
  // The trail a dash runs along, for the attacker's own movement at impact.
  trail?: { dirX: number; dirZ: number; length: number }
}

const S = perShip(() => ({
  nextAttackId: 1,
  attacks: new Map<number, AttackRecord>()
}))

export function launchAttack(kind: AttackKind, owner: string, damage: number, windupMs: number, activeMs: number, shape: Shape): AttackRecord {
  const now = Date.now()
  const record: AttackRecord = {
    id: S.nextAttackId++,
    kind,
    owner,
    hitAt: now + windupMs,
    activeUntil: now + windupMs + activeMs,
    damage,
    shape,
    hits: new Set(),
    botsResolved: new Set()
  }
  S.attacks.set(record.id, record)
  const audience = shipAudience()
  if (audience)
    room
      .send('telegraph', { id: record.id, kind, windupMs, activeMs, owner, ...shape }, audience)
      .catch((error) => console.error('[SERVER] telegraph failed', error))
  return record
}

export function cancelAttack(id: number): void {
  if (!S.attacks.delete(id)) return
  const audience = shipAudience()
  if (audience) room.send('cancelAttack', { id }, audience).catch(() => undefined)
}

export function clearAttacks(): void {
  for (const id of Array.from(S.attacks.keys())) cancelAttack(id)
}

export function getLiveAttacks(): AttackRecord[] {
  return Array.from(S.attacks.values())
}

export function pruneAttacks(): void {
  const now = Date.now()
  for (const [id, attack] of S.attacks) if (now > attack.activeUntil + 3000) S.attacks.delete(id)
}

export function insideShape(attack: AttackRecord, x: number, z: number): boolean {
  const s = attack.shape
  if (attack.kind === AttackKind.Spin) return insideCircle(x, z, s.x, s.z, s.radius)
  return insideLine(x, z, s.x, s.z, s.dirX, s.dirZ, s.length, s.width)
}

// A hero's own report that an attack caught them; returns the damage to apply, or 0.
export function acceptHit(sender: string, attackId: number): number {
  const attack = S.attacks.get(attackId)
  if (!attack || attack.owner === sender) return 0
  const now = Date.now()
  if (now < attack.hitAt - 400 || now > attack.activeUntil + 1500) return 0
  if (attack.hits.has(sender)) return 0
  attack.hits.add(sender)
  return attack.damage
}
