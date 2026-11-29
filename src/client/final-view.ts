import { AvatarAnchorPointType, AvatarAttach, engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { LAST_HERO_REVEAL_EVERY_MS, LAST_HERO_REVEAL_MS, Phase } from '../shared/config'
import { findPlayerEntity, getMatchState, getMyAddress } from './state'

// Last hero standing (docs/state.md, page 1): every few seconds a light reveals both the last hero and the boss,
// so neither can hide for the whole duel. The beams ride the avatars with AvatarAttach; inside the ship walls hide
// them, so the screen also tells each duelist how far the other is and which way.

let beams: Entity[] = []
let nextRevealAt = 0
let revealUntil = 0

function beam(address: string, color: Color3): Entity {
  const anchor = engine.addEntity()
  Transform.create(anchor, {})
  AvatarAttach.create(anchor, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_NAME_TAG })
  const light = engine.addEntity()
  Transform.create(light, { parent: anchor, position: Vector3.create(0, 1.5, 0), scale: Vector3.create(0.6, 5, 0.6) })
  MeshRenderer.setCylinder(light)
  Material.setPbrMaterial(light, {
    albedoColor: Color4.create(color.r, color.g, color.b, 0.5),
    emissiveColor: color,
    emissiveIntensity: 4
  })
  beams.push(light)
  return anchor
}

function clearBeams(): void {
  for (const entity of beams) {
    const parent = Transform.getOrNull(entity)?.parent
    engine.removeEntity(entity)
    if (parent !== undefined) engine.removeEntity(parent as Entity)
  }
  beams = []
}

export function finalViewSystem(): void {
  const match = getMatchState()
  const duel = match !== null && match.phase === Phase.Final && match.lastHero !== '' && match.bossAddress !== ''
  const now = Date.now()
  if (!duel) {
    if (beams.length > 0) clearBeams()
    nextRevealAt = 0
    return
  }
  if (nextRevealAt === 0) nextRevealAt = now + 1500
  if (beams.length === 0 && now >= nextRevealAt) {
    beam(match.lastHero, Color3.create(0.3, 0.9, 1))
    beam(match.bossAddress, Color3.create(1, 0.2, 0.15))
    revealUntil = now + LAST_HERO_REVEAL_MS
    nextRevealAt = now + LAST_HERO_REVEAL_EVERY_MS
  }
  if (beams.length > 0 && now >= revealUntil) clearBeams()
}

// During a reveal, for the two duelists: how far the other one is, and which way from where the camera looks.
export function getRevealText(): string {
  const match = getMatchState()
  if (!match || beams.length === 0) return ''
  const me = getMyAddress()
  const other = me === match.lastHero ? match.bossAddress : me === match.bossAddress ? match.lastHero : ''
  if (!other) return ''
  const mine = Transform.getOrNull(engine.PlayerEntity)?.position
  const entity = findPlayerEntity(other)
  const theirs = entity !== null ? Transform.getOrNull(entity)?.position : undefined
  const camera = Transform.getOrNull(engine.CameraEntity)?.rotation
  if (!mine || !theirs || !camera) return ''
  const dx = theirs.x - mine.x
  const dz = theirs.z - mine.z
  const distance = Math.round(Math.sqrt(dx * dx + dz * dz))
  const forward = Vector3.rotate(Vector3.Forward(), camera)
  const angle = ((Math.atan2(dx, dz) - Math.atan2(forward.x, forward.z)) * 180) / Math.PI
  const wrapped = ((angle + 540) % 360) - 180
  const side = Math.abs(wrapped) < 35 ? 'ahead' : Math.abs(wrapped) > 145 ? 'behind you' : wrapped > 0 ? 'to your right' : 'to your left'
  const who = me === match.lastHero ? 'The boss' : 'The last hero'
  return `${who}: ${distance} m, ${side}`
}
