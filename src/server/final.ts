import { AvatarAnchorPointType, AvatarAttach, engine, Entity } from '@dcl/sdk/ecs'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { ClassId } from '../shared/classes'
import { BossRig, DrawResult, MimicState } from '../shared/components'
import {
  AidKind,
  AttackKind,
  BASE_DRAW_WEIGHT,
  BERSERK,
  BOSS_CLASS_BONUS,
  BOSS_MOVES,
  CREATURE,
  HERO_TEAM_SIZE,
  LAST_BOSS_DRAW_FACTOR,
  MIMIC,
  MimicMode,
  Phase,
  Result,
  SWITCH_SECONDS,
  SyncId,
  TURRET,
  LOAD_TEST
} from '../shared/config'
import { distance2d } from '../shared/geometry'
import { freeDistance, hasLineOfSight, onReactorPlatform, REACTOR } from '../shared/ship-layout'
import { cancelAttack, getLiveAttacks, launchAttack } from './attacks'
import { botName, fillHeroSeats, initBots, takeBot } from './bots'
import { getActiveHeroes, getLivingHeroes, getServerPlayerPosition, heroesBeaten, isLivingHero, revivePlayer, sendFx } from './combat'
import { activeTurrets } from './consoles'
import { log } from './log'
import { announce, endRound, getBerserkRamp, getMatch, getMutableMatch, getPhase, onPhaseChange, setPhaseTimeLeft } from './match'
import { damageComputerMimic, damagePossessed, fightSeconds, getCarriedHealth, getComputerMimic, onRushContact, startRush, getMimicMode, healPossessed, setPossessed, setPossessedStunned, startComputerBoss } from './mimic-ai'
import { getMutablePlayerState, getPlayerAddresses, getPlayerState, isBotAddress, isInRoster } from './roster'
import { statsDraw, statsMimicDamaged } from './round-stats'
import { damageMinion, getMinionPosition, minionsWhere, summonAt } from './minions'
import { perShip, syncShipEntity } from './ships'
import { firstTrapAlong, isTrapSlowing } from './traps'

const S = perShip(() => ({
  // The switch and the final (docs/state.md, design v3). The mimic seeks a host when it dies or when the hunt
  // runs out: a weighted draw on infection among the living human heroes picks the player it takes; the boss of the
  // last match draws with a lower chance (Forsaken's Malice). That player stays a real player and must beat the
  // hero team, topped up to three with computer allies; the heroes must kill the boss. At 0 on the clock the boss
  // goes berserk until one side falls, every hit growing for 20 s, and the spent consoles purge again. The mimic
  // never stays itself (founder, 20 Nov): it takes a living hero, downed ones included. With two players or more, only
  // players are drawn. A lone player draws against their computer allies: if the mimic takes an ally, the computer
  // plays the boss in that ally's place (COMPUTER_BOSS) and the player fights it with the other heroes.
  rigEntity: undefined as unknown as Entity,
  drawEntity: undefined as unknown as Entity,
  bossStunnedUntil: 0,
  regenTimer: 0,
  moveReadyAt: new Map<number, number>(),
  turretReadyAt: new Map<number, number>(),
  switchDraw: (null) as Draw | null
}))

export function initFinal(): void {
  S.drawEntity = engine.addEntity()
  DrawResult.create(S.drawEntity, { seq: 0, winner: '', roll: 0, totalWeight: 0, addresses: [], weights: [] })
  syncShipEntity(S.drawEntity, [DrawResult.componentId], SyncId.DrawResult)

  // The boss rig carries the synced AvatarAttach (docs: 3d-content-essentials/entity-positioning).
  S.rigEntity = engine.addEntity()
  BossRig.create(S.rigEntity, { address: '' })
  syncShipEntity(S.rigEntity, [BossRig.componentId, AvatarAttach.componentId], SyncId.BossRig)
  AvatarAttach.validateBeforeChange(S.rigEntity, (value) => value.senderAddress === AUTH_SERVER_PEER_ID)

  initBots()
  onRushContact(completeSwitch)

  onPhaseChange((phase) => {
    if (phase === Phase.Switch) beginSwitch()
    if (phase === Phase.Final) startFinal()
    if (phase === Phase.Lobby || phase === Phase.Entrance) clearBoss()
  })
}

export function getBossAddress(): string {
  return getMatch().bossAddress
}

function clearBoss(): void {
  // Never leave an AvatarAttach with an empty avatarId: clients would attach the mimic to themselves.
  AvatarAttach.deleteFrom(S.rigEntity)
  BossRig.getMutable(S.rigEntity).address = ''
  getMutableMatch().bossAddress = ''
  S.moveReadyAt.clear()
  S.turretReadyAt.clear()
  S.bossStunnedUntil = 0
}

function drawWeight(address: string): number {
  const state = getPlayerState(address)
  const weight = BASE_DRAW_WEIGHT + (state?.infection ?? 0)
  return state?.lastBoss ? Math.max(1, Math.round(weight * LAST_BOSS_DRAW_FACTOR)) : weight
}

// The chance carries over: only this match's boss draws lower in the next one.
function rememberBoss(winner: string): void {
  for (const address of getPlayerAddresses()) {
    const state = getMutablePlayerState(address)
    const was = address === winner
    if (state && state.lastBoss !== was) state.lastBoss = was
  }
}

// The switch, in two steps (founder, 21 Nov: no teleport). First the draw: the host is known at once and the hunt's
// mimic rushes at it (mimic-ai.ts, startRush), everyone warned. Then, at the contact, the possession: the draw is
// published (the clients' camera shot starts on it) and the host becomes the boss, or the computer plays it in a
// taken ally's place.
type Draw = { winner: string; candidates: string[]; weights: number[]; roll: number; totalWeight: number }

function drawHost(): Draw | null {
  const living = getLivingHeroes().filter((address) => !isBotAddress(address))
  if (living.length === 0 && !LOAD_TEST) return null
  // A lone player draws against their computer allies too (downed ones included); in the load test, the allies alone.
  const candidates = living.length <= 1 ? getLivingHeroes() : living.slice()
  if (candidates.length === 0) return null
  const weights = candidates.map(drawWeight)
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  const roll = Math.floor(Math.random() * totalWeight)
  let winner = candidates[candidates.length - 1]
  let cumulative = 0
  for (let i = 0; i < candidates.length; i++) {
    cumulative += weights[i]
    if (roll < cumulative) {
      winner = candidates[i]
      break
    }
  }
  return { winner, candidates, weights, roll, totalWeight }
}

function beginSwitch(): void {
  // Everyone still alive stands up for the final, computer allies included; the dead stay dead and watch.
  for (const address of getLivingHeroes()) revivePlayer(address, 1)
  const draw = drawHost()
  if (!draw) {
    endRound(Result.Mimic, 'no living hero for the switch', `No hero left for the ${CREATURE.name} to take`)
    return
  }
  S.switchDraw = draw
  log(`switch: the mimic goes for ${draw.winner} (roll ${draw.roll}/${draw.totalWeight}, weights ${draw.weights.join(',')})`)
  statsDraw(draw.winner, draw.candidates, draw.weights)
  sendFx('rushTarget', draw.winner)
  if (!startRush(draw.winner)) completeSwitch()
}

function completeSwitch(): void {
  if (getPhase() !== Phase.Switch || !S.switchDraw) return
  let picked: Draw = S.switchDraw
  S.switchDraw = null
  // The host left or died during the rush: another one is drawn on the spot.
  if (!isLivingHero(picked.winner)) {
    const again = drawHost()
    if (!again) {
      endRound(Result.Mimic, 'no living hero for the switch', `No hero left for the ${CREATURE.name} to take`)
      return
    }
    picked = again
  }
  const winner = picked.winner
  const draw = DrawResult.getMutable(S.drawEntity)
  draw.seq += 1
  draw.winner = winner
  draw.roll = picked.roll
  draw.totalWeight = picked.totalWeight
  draw.addresses = picked.candidates
  draw.weights = picked.weights
  log(`draw #${draw.seq}: winner ${winner}, possessed at the contact`)
  setPhaseTimeLeft(SWITCH_SECONDS)

  rememberBoss(winner)
  // One health bar for the round (founder, 20 Nov): the host carries what the hunt left of it.
  const bar = getCarriedHealth()
  const fallback = MIMIC.healthPerHero * HERO_TEAM_SIZE
  const maxHealth = bar.maxHealth > 0 ? bar.maxHealth : fallback
  const health = bar.maxHealth > 0 ? Math.max(1, bar.health) : fallback
  if (isBotAddress(winner)) {
    const at = takeBot(winner) ?? { x: REACTOR.x, z: REACTOR.z }
    announce(`The ${CREATURE.name} takes ${botName(winner)}!`, 3)
    startComputerBoss(at.x, at.z, health, maxHealth)
    fillHeroSeats()
    return
  }

  // The boss faces a full hero team: the players left and the computer allies that fill the seats. A Bulwark host
  // stretches the whole bar by its bonus.
  const classId = getPlayerState(winner)?.classId ?? ClassId.None
  const bonus = classId === ClassId.Bulwark ? BOSS_CLASS_BONUS.bulwarkHealth : 1
  setPossessed(Math.round(health * bonus), Math.round(maxHealth * bonus))
  getMutableMatch().bossAddress = winner
  BossRig.getMutable(S.rigEntity).address = winner
  AvatarAttach.createOrReplace(S.rigEntity, { avatarId: winner, anchorPointId: AvatarAnchorPointType.AAPT_HIP })
  fillHeroSeats()
}

function startFinal(): void {
  const boss = getBossAddress()
  S.bossStunnedUntil = 0
  S.regenTimer = 0
  getMutableMatch().lastHero = ''
  announce(boss ? 'The final: down every hero, or kill the boss' : `The final: destroy the ${CREATURE.name}`, 3)
}

// The player-boss asks to summon the small mimics: only from the reactor's central platform, when ready (minions.ts).
// Refusal codes for its screen: 1 not on the platform, 2 not ready yet.
export function handleSummon(sender: string): void {
  if (getPhase() !== Phase.Final || sender !== getBossAddress()) return
  const at = getServerPlayerPosition(sender)
  if (!at) return
  if (!onReactorPlatform(at.x, at.z)) {
    sendFx('summonRefused', sender, 1)
    return
  }
  if (!summonAt(at.x, at.z, sender)) sendFx('summonRefused', sender, 2)
}

// Whether the player-boss is winding up one of its moves right now: the moment a charge can stun it.
export function isBossWindingUp(): boolean {
  const boss = getBossAddress()
  const now = Date.now()
  return !!boss && getLiveAttacks().some((attack) => attack.owner === boss && now < attack.hitAt)
}

// The boss's moves still winding up are called off (a stun interrupts them).
export function cancelBossWindups(): void {
  const boss = getBossAddress()
  const now = Date.now()
  for (const attack of getLiveAttacks()) if (attack.owner === boss && now < attack.hitAt) cancelAttack(attack.id)
}

export function stunBoss(ms: number): void {
  const boss = getBossAddress()
  if (!boss || getPhase() !== Phase.Final) return
  S.bossStunnedUntil = Date.now() + ms
  setPossessedStunned(true)
  sendFx('bossStunned', boss, ms)
}

export function isBossStunned(): boolean {
  return Date.now() < S.bossStunnedUntil
}

export function damageBoss(amount: number, source: string): void {
  if (getPhase() !== Phase.Final) return
  statsMimicDamaged(source, amount)
  if (damagePossessed(amount) !== 0) return
  getMutableMatch().teamTime = fightSeconds()
  endRound(Result.Heroes, `boss defeated by ${source}`, 'The heroes killed the boss')
}

// The berserk has no time-out since 25 Nov (match.ts): the mimic no longer wins on the clock (it did from 23 Nov,
// "à la fin du compteur si le mimic n'est pas mort c'est le mimic qui win"); the round ends when one side falls.

// The possessed player's three moves: warned shapes from the boss's position, stopped at walls.
export function handleBossMove(sender: string, kind: number, dirX: number, dirZ: number): void {
  if (getPhase() !== Phase.Final || sender !== getBossAddress() || isBossStunned()) return
  const length = Math.sqrt(dirX * dirX + dirZ * dirZ)
  if (!(length > 0.1) || !isFinite(length)) return
  const dir = { x: dirX / length, z: dirZ / length }
  const now = Date.now()
  if (now < (S.moveReadyAt.get(kind) ?? 0)) return
  const origin = getServerPlayerPosition(sender)
  if (!origin) return

  const state = getPlayerState(sender)
  const classId = state?.classId ?? ClassId.None
  const berserk = getMatch().berserk
  // The berserk boost only. Infection gave strength too (x1 + infection/200), a rule written in no design document
  // that punished the hero who rebooted the most consoles; removed at the founder's word (22 Nov).
  const strength = berserk ? BERSERK.damageFactor * getBerserkRamp() : 1
  const cooldown = berserk ? BERSERK.cooldownFactor : 1
  const reach = classId === ClassId.Shooter ? BOSS_CLASS_BONUS.shooterReach : 1
  const base = { x: origin.x, z: origin.z, dirX: dir.x, dirZ: dir.z, length: 0, width: 0, radius: 0 }

  if (kind === AttackKind.Slam) {
    const move = BOSS_MOVES.slam
    S.moveReadyAt.set(kind, now + move.cooldownMs * cooldown)
    const lineLength = Math.max(1.5, freeDistance(origin.x, origin.z, dir.x, dir.z, move.length * reach, 0.2))
    launchAttack(AttackKind.Slam, sender, Math.round(move.damage * strength), move.windupMs, 0, { ...base, length: lineLength, width: move.width })
  } else if (kind === AttackKind.Spin) {
    const move = BOSS_MOVES.spin
    S.moveReadyAt.set(kind, now + move.cooldownMs * cooldown)
    launchAttack(AttackKind.Spin, sender, Math.round(move.damage * strength), move.windupMs, 0, { ...base, dirX: 0, dirZ: 0, radius: move.radius * reach })
  } else if (kind === AttackKind.Dash) {
    const move = BOSS_MOVES.dash
    // A boss held by a trap does not dash, and a trap on the way ends the dash there, with its blow: the boss's own
    // client runs to the end the server gives it, stands on the trap, and the trap closes (founder, 27 Nov: "le trap
    // du shooter ne bloque pas le mimic s'il fait une ruée"; then, of the player-boss left out of the first fix:
    // "c'est un problème à régler aussi").
    if (isTrapSlowing()) return
    let trail = freeDistance(origin.x, origin.z, dir.x, dir.z, move.length * reach, 0.8)
    const trapAt = firstTrapAlong(origin.x, origin.z, dir.x, dir.z, trail)
    if (trapAt !== null) trail = Math.max(0.5, trapAt)
    else if (trail < 2) return
    S.moveReadyAt.set(kind, now + move.cooldownMs * cooldown)
    const record = launchAttack(AttackKind.Dash, sender, Math.round(move.damage * strength), move.windupMs, 300, { ...base, length: trail, width: move.width })
    record.trail = { dirX: dir.x, dirZ: dir.z, length: trail }
  }
}

// Turrets from the consoles fire at the mimic in range and in sight: the hunt's, then the boss of the final (a
// player, or the computer in an ally's place).
function turretSystem(now: number): void {
  const turrets = activeTurrets()
  if (turrets.length === 0) return
  const possessed = getMimicMode() === MimicMode.Possessed
  const target = possessed ? getServerPlayerPosition(getBossAddress()) : getComputerMimic()?.position ?? null
  const minionIds = minionsWhere(() => true)
  for (const turret of turrets) {
    if (now < (S.turretReadyAt.get(turret.id) ?? 0)) continue
    // The nearest target in range and in sight: the mimic or boss, or a small mimic (founder, 22 Nov).
    let best = TURRET.range
    let minion = -1
    let onBoss = false
    if (target && hasLineOfSight(turret.x, turret.z, target.x, target.z)) {
      const dist = distance2d(turret.x, turret.z, target.x, target.z)
      if (dist <= best) {
        best = dist
        onBoss = true
      }
    }
    for (const id of minionIds) {
      const at = getMinionPosition(id)
      if (!at || !hasLineOfSight(turret.x, turret.z, at.x, at.z)) continue
      const dist = distance2d(turret.x, turret.z, at.x, at.z)
      if (dist < best) {
        best = dist
        minion = id
        onBoss = false
      }
    }
    if (!onBoss && minion < 0) continue
    S.turretReadyAt.set(turret.id, now + TURRET.everyMs)
    if (minion >= 0) {
      sendFx('turret', `minion:${minion}`, turret.id)
      damageMinion(minion, TURRET.damage, `turret ${turret.id}`)
      continue
    }
    sendFx('turret', possessed ? getBossAddress() : '', turret.id)
    // The ring turrets hit the mimic harder (TURRET.ringMimicDamage). The damage rises over the boss for everyone
    // (hit-feedback.ts), in the ship's colour.
    const damage = turret.aid === AidKind.RingTurrets ? TURRET.ringMimicDamage : TURRET.damage
    sendFx('turretHit', possessed ? getBossAddress() : '', damage)
    if (possessed) damageBoss(damage, `turret ${turret.id}`)
    else damageComputerMimic(damage, `turret ${turret.id}`)
  }
}

export function finalSystem(dt: number): void {
  // The turrets fire from their console's reboot on, in the hunt too (founder, 22 Nov).
  if (getPhase() === Phase.Hunt) turretSystem(Date.now())
  if (getPhase() !== Phase.Final) return
  const now = Date.now()
  const boss = getBossAddress()

  if (boss && !isInRoster(boss)) {
    endRound(Result.Heroes, 'the boss left', 'The boss left the base')
    return
  }

  if (getMimicMode() === MimicMode.Possessed) {
    if (!isBossStunned()) setPossessedStunned(false)
    if (getPlayerState(boss)?.classId === ClassId.Medic) {
      S.regenTimer += dt
      if (S.regenTimer >= 1) {
        S.regenTimer = 0
        healPossessed(BOSS_CLASS_BONUS.medicRegenPerSecond)
      }
    }
  }

  turretSystem(now)
  if (getPhase() !== Phase.Final) return

  if (heroesBeaten()) {
    endRound(Result.Mimic, 'heroes beaten in the final', boss ? 'The boss beat every hero' : `The ${CREATURE.name} beat the heroes`)
    return
  }

  // Last hero standing, a player: own music and a periodic reveal of both duelists (clients).
  const standing = getActiveHeroes()
  const match = getMutableMatch()
  if (boss && standing.length === 1 && !isBotAddress(standing[0])) {
    if (match.lastHero !== standing[0]) {
      match.lastHero = standing[0]
      log(`last hero standing: ${standing[0]}`)
    }
  } else if (match.lastHero) {
    match.lastHero = ''
  }
}
