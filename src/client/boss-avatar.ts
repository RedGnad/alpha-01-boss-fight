import {
  AvatarLocomotionSettings,
  AvatarShape,
  AvatarModifierArea,
  AvatarModifierType,
  engine,
  Entity,
  Transform
} from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { BotBody, ConsoleState } from '../shared/components'
import {
  ABILITIES,
  AidKind,
  ARENA_SIZE,
  BERSERK,
  BOSS_LOCOMOTION,
  BOUNDS_MARGIN,
  CONSOLE_AIDS,
  DEFAULT_LOCOMOTION,
  Phase,
  SLOW_FIELD
} from '../shared/config'
import { inReactorHall } from '../shared/ship-layout'
import { getCinematicCast } from './end-cinematic'
import { isHostRevealed } from './possession-fx'
import { getMatchState, getMimic, getMyAddress, getMyPlayer, getPlayers, getPresentAddresses } from './state'
import { shipEntities } from './ship-space'

// Hides the boss's avatar and the dead players' avatars, and sets the boss's speed, on each client from the
// synced state. Hide: one scene-wide AvatarModifierArea with every visible player in excludeIds
// (docs: interactivity/avatars/modifier-areas). Modifier areas run locally on each client.
// Speed: AvatarLocomotionSettings on engine.PlayerEntity, set by the boss's own client, faster when berserk and
// slower in the slowing field or a Shooter's trap (docs: interactivity/avatars/locomotion). During the switch the
// drawn player's avatar stays visible: everyone watches the possession.

const AREA_HEIGHT = 20
const AREA_SIZE = Vector3.create(ARENA_SIZE - BOUNDS_MARGIN * 2, AREA_HEIGHT, ARENA_SIZE - BOUNDS_MARGIN * 2)
const AREA_CENTER = Vector3.create(ARENA_SIZE / 2, AREA_HEIGHT / 2, ARENA_SIZE / 2)

let hideArea: { entity: Entity; key: string } | null = null
let appliedFactor = 0

function createHideArea(excludeIds: string[], key: string): void {
  const entity = engine.addEntity()
  // Transform.scale mirrors `area`, as the docs ask; the size comes from `area`.
  Transform.create(entity, { position: AREA_CENTER, scale: AREA_SIZE })
  AvatarModifierArea.create(entity, { area: AREA_SIZE, modifiers: [AvatarModifierType.AMT_HIDE_AVATARS], excludeIds })
  hideArea = { entity, key }
  console.log(`[CLIENT] hide area, visible: ${excludeIds.join(',')}`)
}

function removeHideArea(): void {
  if (!hideArea) return
  // Deleting the area re-shows every avatar inside it.
  engine.removeEntity(hideArea.entity)
  hideArea = null
}

// The bridge's force field covers the reactor room from its console's reboot (founder, 23 Nov: in the hunt too).
function inSlowField(): boolean {
  let online = false
  for (const [, state] of shipEntities(ConsoleState)) if (state.aid === AidKind.ReactorLock) online = state.done
  if (!online) return false
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  return at !== undefined && inReactorHall(at.x, at.z)
}

export function isInSlowField(): boolean {
  return appliedFactor > 0 && inSlowField()
}

export function bossAvatarSystem(): void {
  const match = getMatchState()
  const bossAddress = match ? match.bossAddress : ''
  const me = getMyAddress()
  const myState = getMyPlayer()

  // Hidden: the boss (the mimic replaces its avatar) and the dead (they watch unseen). A dead player still
  // sees their own avatar.
  const hidden = new Set<string>()
  // During the switch the host stays visible until the possession's reveal (possession-fx.ts).
  if (bossAddress && (match?.phase !== Phase.Switch || isHostRevealed(bossAddress))) hidden.add(bossAddress)
  for (const p of getPlayers()) if (p.dead) hidden.add(p.address)
  if (myState?.dead && me !== bossAddress) hidden.delete(me)

  // The end screen's cinematic: everyone hidden but its cast (end-cinematic.ts).
  const cast = getCinematicCast()
  if (cast !== null) {
    const key = `cinematic|${cast.join(',')}`
    if (!hideArea || hideArea.key !== key) {
      removeHideArea()
      createHideArea(cast, key)
    }
  } else if (hidden.size === 0) {
    removeHideArea()
  } else {
    // Computer-controlled heroes are NPC avatars: their AvatarShape ids stay visible too.
    const botIds: string[] = []
    for (const [, shape] of shipEntities(AvatarShape, BotBody)) botIds.push(shape.id)
    const excludeIds = getPresentAddresses()
      .filter((address) => !hidden.has(address))
      .concat(botIds)
      .sort()
    const key = `${Array.from(hidden).sort().join(',')}|${excludeIds.join(',')}`
    if (!hideArea || hideArea.key !== key) {
      // Replace the area in the same frame instead of editing it in place.
      removeHideArea()
      createHideArea(excludeIds, key)
    }
  }

  const iAmBoss = me !== '' && me === bossAddress
  let factor = 0
  if (iAmBoss) {
    factor = match?.berserk ? BERSERK.speedFactor : 1
    if (inSlowField()) factor *= SLOW_FIELD.speedFactor
    // Held by a trap (the synced flag keeps its old name, `slowed`).
    if (getMimic()?.state.slowed) factor *= ABILITIES.trap.bossHeldFactor
  }
  if (factor === appliedFactor) return
  appliedFactor = factor
  if (factor === 0) {
    AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, DEFAULT_LOCOMOTION)
    console.log('[CLIENT] default locomotion restored')
    return
  }
  AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, {
    ...BOSS_LOCOMOTION,
    walkSpeed: BOSS_LOCOMOTION.walkSpeed * factor,
    jogSpeed: BOSS_LOCOMOTION.jogSpeed * factor,
    runSpeed: BOSS_LOCOMOTION.runSpeed * factor
  })
  console.log(`[CLIENT] boss locomotion x${factor.toFixed(2)}`)
}
