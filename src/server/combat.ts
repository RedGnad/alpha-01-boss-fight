import { engine, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import {
  ABILITIES,
  BATON_COMBO,
  BLEED_OUT_MS,
  BOSS_SCALE,
  BOSS_STUN_MS,
  INFECTION_GAIN,
  INFECTION_MAX,
  MIMIC,
  MimicAction,
  MimicMode,
  MIMIC_DEFENSE,
  MINIONS,
  Phase,
  REVIVE,
  SUPPLY,
  WEAPONS
} from '../shared/config'
import { distance2d } from '../shared/geometry'
import { room } from '../shared/messages'
import { floorHeight, freeDistance, hasLineOfSight } from '../shared/ship-layout'
import { acceptHit } from './attacks'
import { onHeroHit } from './consoles'
import { cancelBossWindups, damageBoss, getBossAddress, isBossWindingUp, stunBoss } from './final'
import { maybeDropFragment } from './fragments'
import { log } from './log'
import { getBerserkRamp, getPhase } from './match'
import { damageComputerMimic, getComputerMimic, getMimicMode, onMimicHitHero, pushComputerMimic, stunComputerMimic } from './mimic-ai'
import { getMutablePlayerState, getPlayerAddresses, getPlayerState, isBotAddress } from './roster'
import { placeTrap } from './traps'
import { statsDeath, statsDown, statsHeroDamaged, statsRevive } from './round-stats'
import { damageMinion, getMinionPosition, listMinions, pushMinion } from './minions'
import { shipAudience } from './audience'
import { perShip, toShip } from './ships'

const S = perShip(() => ({
  // Health, downs, deaths and revives; hero weapons and abilities; infection (docs/state.md, design v3).
  // A downed hero dies if nobody revives them in time: any hero revives by staying close, the Medic's F at once.
  // A hero revived twice dies on the third down (Left 4 Dead's rule), in the hunt and in the final.
  lastWeaponAt: new Map<string, number>(),
  chargeStartedAt: new Map<string, number>(),
  // The Shooter's infection by the round, a fraction since the faster gun (INFECTION_GAIN.shooterHit): the remainder.
  shooterInfectionCarry: new Map<string, number>(),
  // The Bulwark's combo (BATON_COMBO): when its last baton hit landed, and which move it was.
  batonCombo: new Map<string, { at: number; step: number }>(),
  // The Medic's surge charge (ABILITIES.surge), in health given back, and the share last told to the client.
  surgeCharge: new Map<string, number>(),
  surgeShown: new Map<string, number>(),
  abilityReadyAt: new Map<string, number>(),
  bleedOutAt: new Map<string, number>(),
  reviveProgress: new Map<string, number>(),
  shieldedUntil: new Map<string, number>(),
  missingLoggedAt: new Map<string, number>(),
  pendingTimers: ([]) as { at: number; run: () => void }[],
  // Until when a charge cannot stun the mimic again (ABILITIES.charge.stunImmunityMs after a stun's end).
  stunImmuneUntil: 0,
  // Computer-controlled heroes have no PlayerIdentityData; the bots module answers for them.
  botPositionProvider: (() => null) as (address: string) => Vector3 | null,
  reported: new Map<string, { position: Vector3; at: number }>(),
  gapLoggedAt: new Map<string, number>(),
  // The cargo hold's supplies (SUPPLY): every hero standing is healed to full, and the team hits harder to the end of
  // the round.
  boosted: false
}))

export function sendFx(kind: string, address: string, amount = 0): void {
  const audience = shipAudience()
  if (audience) room.send('fx', { kind, address, amount }, audience).catch((error) => console.error('[SERVER] fx failed', error))
}
export function setBotPositionProvider(provider: (address: string) => Vector3 | null): void {
  S.botPositionProvider = provider
}

// Server-verified avatar position, or null when the server has none. After a server restart a player can be
// listed without a Transform until they move (measured 18 Nov, docs/test-a-2026-11-18.md): callers treat null
// as "unknown", never as "far away".
// Where each client says its avatar stands (the 'selfPos' message, position-report.ts), and when. Online on 24 Nov
// every check made with the position the server reads itself (PlayerIdentityData + Transform) failed: consoles, the
// stun, revives, the boss's summon in the reactor room, its dash's start; in local preview it works. The cause is not
// read yet: the gap between the two positions is logged below, to find it in the deployed server's logs. Until then
// the client's report is used while fresh. It trusts the client, as the hits it reports already are
// (authoritative-server skill: "Never trust client-reported positions"; a jam game played alongside computer allies).
const REPORT_FRESH_MS = 1500
const GAP_LOG_EVERY_MS = 10000

export function setReportedPosition(address: string, x: number, y: number, z: number): void {
  if (![x, y, z].every(Number.isFinite) || Math.abs(x) > 1000 || Math.abs(z) > 1000 || y < -10 || y > 400) return
  S.reported.set(address, { position: Vector3.create(x, y, z), at: Date.now() })
}

function serverReadPosition(address: string): Vector3 | null {
  for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (identity.address.toLowerCase() !== address) continue
    const scene = Transform.getOrNull(entity)?.position
    return scene ? toShip(scene) : null
  }
  return null
}

function logPositionGap(address: string, client: Vector3, now: number): void {
  if (now - (S.gapLoggedAt.get(address) ?? 0) < GAP_LOG_EVERY_MS) return
  S.gapLoggedAt.set(address, now)
  const read = serverReadPosition(address)
  const fmt = (v: Vector3) => `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`
  const gap = read ? Math.hypot(read.x - client.x, read.z - client.z).toFixed(1) : 'none'
  log(`position check ${address}: client ${fmt(client)}, server reads ${read ? fmt(read) : 'no transform'}, gap ${gap} m`)
}

export function getServerPlayerPosition(address: string): Vector3 | null {
  if (!address) return null
  if (address.startsWith('bot:')) return S.botPositionProvider(address)
  const now = Date.now()
  const report = S.reported.get(address)
  if (report && now - report.at < REPORT_FRESH_MS) {
    logPositionGap(address, report.position, now)
    return report.position
  }
  for (const [entity, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (identity.address.toLowerCase() !== address) continue
    const transform = Transform.getOrNull(entity)
    if (!transform) {
      const now = Date.now()
      if (now - (S.missingLoggedAt.get(address) ?? 0) > 5000) {
        S.missingLoggedAt.set(address, now)
        log(`no server transform for ${address}`)
      }
      return null
    }
    return toShip(transform.position)
  }
  return null
}

function fightPhase(): boolean {
  const phase = getPhase()
  return phase === Phase.Hunt || phase === Phase.Final
}

// Before the match, a hero with a class tries their kit in the lobby (founder, 24 Nov: "que les joueurs puissent
// attaquer dès qu'ils choisissent leur classe, même s'il n'y a pas de mimic, comme ça ils voient à peu près ce que fait
// leur perso"): the abilities work, with nothing to hit; their cooldowns are cleared at the entrance (resetCombat).
function practicePhase(): boolean {
  const phase = getPhase()
  return phase === Phase.Lobby || phase === Phase.ClassChoice
}

// A hero still in the round: has a class, is not dead, is not the boss.
export function isLivingHero(address: string): boolean {
  const state = getPlayerState(address)
  return state !== null && state.classId !== ClassId.None && !state.dead && address !== getBossAddress()
}

// A hero who can act right now: living and on their feet.
export function isActiveHero(address: string): boolean {
  return isLivingHero(address) && getPlayerState(address)?.downed === false
}

export function getLivingHeroes(): string[] {
  return getPlayerAddresses().filter(isLivingHero)
}

export function getActiveHeroes(): string[] {
  return getPlayerAddresses().filter(isActiveHero)
}

// Whether the heroes are beaten (docs/state.md, "Always three heroes" and "Downs"). The founder's rule: the match
// is lost when every human hero is down. Read with his answer to choice 5 (no defeat at the first down in solo,
// because the computer allies revive): lost when no human hero is left alive, or when nobody stands to revive the
// downed. With no human hero at all (a solo player is the boss), lost when every computer ally is down or dead.
export function heroesBeaten(): boolean {
  const boss = getBossAddress()
  const humans = getPlayerAddresses().filter((address) => !isBotAddress(address) && address !== boss && (getPlayerState(address)?.classId ?? 0) !== 0)
  if (humans.length > 0 && !humans.some(isLivingHero)) return true
  return getActiveHeroes().length === 0
}

// Every hero gains infection, the computer allies too (founder, 22 Nov: the mimic can take them in the solo draw, so
// the rule of 18 Nov that kept them at none had no reason left).
export function addInfection(address: string, amount: number): void {
  const state = getMutablePlayerState(address)
  if (!state) return
  state.infection = Math.min(INFECTION_MAX, state.infection + amount)
}

export function isShielded(address: string): boolean {
  return Date.now() < (S.shieldedUntil.get(address) ?? 0)
}

function protect(address: string, ms: number): void {
  S.shieldedUntil.set(address, Math.max(S.shieldedUntil.get(address) ?? 0, Date.now() + ms))
}

function kill(address: string): void {
  const state = getMutablePlayerState(address)
  if (!state) return
  state.dead = true
  state.downed = false
  state.health = 0
  state.revive = 0
  state.bleedOut = 0
  S.bleedOutAt.delete(address)
  S.reviveProgress.delete(address)
  sendFx('dead', address)
  statsDeath(address)
  log(`${address} died`)
}

export function damagePlayer(address: string, amount: number, source: string): void {
  const state = getMutablePlayerState(address)
  if (!state || state.downed || state.dead || state.classId === ClassId.None || address === getBossAddress()) return
  if (isShielded(address)) amount = Math.max(1, Math.round(amount * ABILITIES.shield.damageFactor))
  statsHeroDamaged(address, Math.min(amount, state.health))
  state.health = Math.max(0, state.health - amount)
  sendFx('hurt', address, amount)
  onHeroHit(address)
  if (source.startsWith('attack')) {
    onMimicHitHero(address)
    // The mimic's move lands: its contact sound plays where the hero stands (sounds.ts).
    sendFx('struck', address)
  }
  if (state.health > 0) return
  if (state.revivesLeft <= 0) {
    // Revived twice already: this down kills.
    log(`${address} downed a third time by ${source}`)
    kill(address)
    return
  }
  state.downed = true
  state.revive = 0
  state.bleedOut = Math.ceil(BLEED_OUT_MS / 1000)
  S.bleedOutAt.set(address, Date.now() + BLEED_OUT_MS)
  S.reviveProgress.set(address, 0)
  sendFx('down', address)
  statsDown(address)
  log(`${address} downed by ${source}`)
}

export function revivePlayer(address: string, healthRatio: number): void {
  const state = getMutablePlayerState(address)
  if (!state || state.dead) return
  const wasDowned = state.downed
  state.downed = false
  state.revive = 0
  state.bleedOut = 0
  const restored = Math.max(1, Math.round(state.maxHealth * healthRatio))
  state.health = wasDowned ? restored : Math.max(state.health, restored)
  if (wasDowned) state.revivesLeft = Math.max(0, state.revivesLeft - 1)
  S.bleedOutAt.delete(address)
  S.reviveProgress.delete(address)
}

export function dropSupplies(): string[] {
  const healed: string[] = []
  for (const address of getActiveHeroes()) {
    const state = getMutablePlayerState(address)
    if (!state) continue
    state.health = state.maxHealth
    healed.push(address)
  }
  S.boosted = true
  return healed
}

export function isTeamBoosted(): boolean {
  return S.boosted
}

// A hero's hit, on the mimic, the boss or a small mimic, with the team's boost once the supplies came.
export function heroStrength(amount: number): number {
  return S.boosted ? amount * (1 + SUPPLY.damageBoost) : amount
}

export function resetCombat(): void {
  S.boosted = false
  S.lastWeaponAt.clear()
  S.chargeStartedAt.clear()
  S.shooterInfectionCarry.clear()
  S.batonCombo.clear()
  S.surgeCharge.clear()
  S.surgeShown.clear()
  S.abilityReadyAt.clear()
  S.bleedOutAt.clear()
  S.reviveProgress.clear()
  S.shieldedUntil.clear()
  S.pendingTimers.length = 0
  S.stunImmuneUntil = 0
}

// Each tick: revives in progress, bleed-outs, shield flags, delayed ability effects.
export function combatSystem(dt: number): void {
  const now = Date.now()
  for (let i = S.pendingTimers.length - 1; i >= 0; i--) {
    if (now < S.pendingTimers[i].at) continue
    const timer = S.pendingTimers.splice(i, 1)[0]
    try {
      timer.run()
    } catch (error) {
      console.error('[SERVER] timer failed', error)
    }
  }

  const fighting = fightPhase()
  for (const address of getPlayerAddresses()) {
    const state = getPlayerState(address)
    if (!state) continue
    const shielded = isShielded(address)
    if (state.shielded !== shielded) getMutablePlayerState(address)!.shielded = shielded
    if (!state.downed || state.dead || !fighting) continue

    // Revive: an active hero close enough fills the bar over REVIVE.holdMs.
    const at = getServerPlayerPosition(address)
    let helper = ''
    if (at) {
      for (const other of getPlayerAddresses()) {
        if (other === address || !isActiveHero(other)) continue
        const there = getServerPlayerPosition(other)
        if (!there || distance2d(at.x, at.z, there.x, there.z) > REVIVE.range) continue
        // A player in the air (a jump) does not revive; a computer ally never leaves the floor.
        if (!other.startsWith('bot:') && there.y > floorHeight(there.x, there.z) + REVIVE.airMargin) continue
        if (!helper || getPlayerState(other)?.classId === ClassId.Medic) helper = other
      }
    }
    const rate = helper ? 100 / (REVIVE.holdMs / 1000) : 0
    const progress = Math.min(100, (S.reviveProgress.get(address) ?? 0) + rate * dt)
    S.reviveProgress.set(address, progress)
    const mutable = getMutablePlayerState(address)!
    if (mutable.revive !== Math.floor(progress)) mutable.revive = Math.floor(progress)
    if (progress >= 100) {
      revivePlayer(address, REVIVE.healthRatio)
      if (getPlayerState(helper)?.classId === ClassId.Medic) {
        addInfection(helper, INFECTION_GAIN.revive)
        addSurge(helper, ABILITIES.surge.perRevive)
      }
      sendFx('revive', address)
      statsRevive(helper)
      log(`${address} revived by ${helper}`)
      continue
    }

    // Bleed-out: the clock only runs while nobody is reviving.
    if (helper) S.bleedOutAt.set(address, (S.bleedOutAt.get(address) ?? now + BLEED_OUT_MS) + dt * 1000)
    const deadline = S.bleedOutAt.get(address) ?? now + BLEED_OUT_MS
    const secondsLeft = Math.max(0, Math.ceil((deadline - now) / 1000))
    if (mutable.bleedOut !== secondsLeft) mutable.bleedOut = secondsLeft
    if (now >= deadline) kill(address)
  }
}

// --- Hero weapons on click ----------------------------------------------------------------------------

function weaponFor(classId: number) {
  if (classId === ClassId.Bulwark) return WEAPONS.baton
  if (classId === ClassId.Shooter) return WEAPONS.gun
  return WEAPONS.pistol
}

// What the heroes fight: the computer mimic, or the possessed player in the final.
function targetBody(): { position: Vector3; scale: number } | null {
  if (getMimicMode() === MimicMode.Possessed) {
    const position = getServerPlayerPosition(getBossAddress())
    return position ? { position, scale: BOSS_SCALE } : null
  }
  const mimic = getComputerMimic()
  return mimic ? { position: mimic.position, scale: mimic.scale } : null
}

// A hit on the mimic or the boss, by a player or a computer ally; it may drop a fragment (FRAGMENT), a trap's hold
// does not (`fragments` false). The berserk ramp grows every hit in the last seconds.
export function applyHeroDamage(sender: string, amount: number, fragments = true): void {
  amount = heroStrength(amount) * getBerserkRamp()
  if (getMimicMode() === MimicMode.Possessed) {
    const dealt = Math.max(1, Math.round(amount * (1 - MIMIC_DEFENSE.final)))
    sendFx('hit', sender, dealt)
    damageBoss(dealt, sender)
    const boss = fragments ? getServerPlayerPosition(getBossAddress()) : null
    if (boss) maybeDropFragment(boss)
    return
  }
  const mimic = getComputerMimic()
  if (!mimic) return
  // The stun is the window for heavy hits (page 2). The mimic's defense (MIMIC_DEFENSE) in each phase; in the final
  // the computer boss takes hits as a player-boss does.
  const taken = amount * (1 - (getPhase() === Phase.Final ? MIMIC_DEFENSE.final : MIMIC_DEFENSE.hunt))
  const dealt = Math.max(1, Math.round(mimic.action === MimicAction.Stunned ? taken * MIMIC.stunnedDamageFactor : taken))
  sendFx('hit', sender, dealt)
  damageComputerMimic(dealt, sender)
  if (fragments) maybeDropFragment(mimic.position)
}

// The body the heroes fight, for the computer allies.
export function getHeroTarget(): { position: Vector3; scale: number } | null {
  return targetBody()
}

function readyToFire(sender: string, cooldownMs: number): boolean {
  const now = Date.now()
  // A little slack for network jitter between two clicks.
  if (now - (S.lastWeaponAt.get(sender) ?? 0) < cooldownMs * 0.8) return false
  S.lastWeaponAt.set(sender, now)
  return true
}

// Baton or pistol: a click on the target, within the class range and in sight.
export function handleAttackMimic(sender: string): void {
  if (!fightPhase() || !isActiveHero(sender)) return
  const classId = getPlayerState(sender)!.classId
  if (classId === ClassId.Shooter) return
  const weapon = weaponFor(classId)
  if (!readyToFire(sender, weapon.cooldownMs)) return
  const body = targetBody()
  if (!body) return
  const own = getServerPlayerPosition(sender)
  if (own) {
    const reach = weapon.range + MIMIC.radius * body.scale + 1
    if (distance2d(own.x, own.z, body.position.x, body.position.z) > reach) {
      sendFx('tooFar', sender)
      return
    }
    if (!hasLineOfSight(own.x, own.z, body.position.x, body.position.z)) return
  }
  if (classId !== ClassId.Bulwark) {
    applyHeroDamage(sender, weapon.damage)
    return
  }
  const blow = comboBlow(sender, weapon.damage)
  if (blow.sweeps) {
    landHeavyBlow(sender, blow.damage, -1)
    return
  }
  applyHeroDamage(sender, blow.damage)
}

// The Bulwark's combo (BATON_COMBO): a hit within windowMs of its last one is the chain's next move, else its first;
// its damage is that move's share of the baton's, and the chain's last move sweeps. The client hears which move
// landed ('combo').
function comboBlow(sender: string, damage: number): { damage: number; sweeps: boolean } {
  const now = Date.now()
  const last = S.batonCombo.get(sender)
  const step = last && now - last.at <= BATON_COMBO.windowMs ? (last.step + 1) % BATON_COMBO.factors.length : 0
  S.batonCombo.set(sender, { at: now, step })
  const sweeps = step === BATON_COMBO.factors.length - 1
  // The heavy blow is told when it lands (landHeavyBlow).
  if (!sweeps) sendFx('combo', sender, step)
  return { damage: Math.round(damage * BATON_COMBO.factors[step]), sweeps }
}

// The combo's last move lands BATON_COMBO.heavyLandsMs after its click, when the two-handed blow comes down on the
// avatar (founder, 27 Nov: "le visuel et l'attaque AoE du bulwark elle est pas au moment de la frappe visuellement
// mais au début de l'attaque, c'est pas cohérent"): the blow on what was aimed, small mimic `aimedMinion` or the
// mimic itself (-1), and the sweep around the Bulwark, from where the hero stands then, if it still stands.
function landHeavyBlow(sender: string, damage: number, aimedMinion: number): void {
  const step = BATON_COMBO.factors.length - 1
  after(BATON_COMBO.heavyLandsMs, () => {
    if (!fightPhase() || !isActiveHero(sender)) return
    const own = getServerPlayerPosition(sender)
    if (!own) return
    sendFx('combo', sender, step)
    // What the click aimed at takes the blow if it is still within the baton's reach and in sight.
    const reach = WEAPONS.baton.range + 1
    if (aimedMinion >= 0) {
      const at = getMinionPosition(aimedMinion)
      if (at && distance2d(own.x, own.z, at.x, at.z) <= reach + MINIONS.radius && hasLineOfSight(own.x, own.z, at.x, at.z)) damageMinion(aimedMinion, heroStrength(damage), sender)
    } else {
      const body = targetBody()
      if (body && distance2d(own.x, own.z, body.position.x, body.position.z) <= reach + MIMIC.radius * body.scale && hasLineOfSight(own.x, own.z, body.position.x, body.position.z)) applyHeroDamage(sender, damage)
    }
    sweep(sender, own, damage, aimedMinion, aimedMinion >= 0)
  })
}

// The combo's last blow sweeps (BATON_COMBO.sweep): every body within that reach of the Bulwark at `own` and in
// sight takes the blow too, but the one it was aimed at: the small mimic `aimedMinion`, or the mimic itself when
// `mimicToo` is false.
function sweep(sender: string, own: Vector3, damage: number, aimedMinion: number, mimicToo: boolean): void {
  let swept = 0
  for (const minion of listMinions()) {
    if (minion.id === aimedMinion) continue
    if (distance2d(own.x, own.z, minion.position.x, minion.position.z) > BATON_COMBO.sweep + MINIONS.radius) continue
    if (!hasLineOfSight(own.x, own.z, minion.position.x, minion.position.z)) continue
    damageMinion(minion.id, heroStrength(damage), sender)
    swept++
  }
  const body = mimicToo ? targetBody() : null
  if (body && distance2d(own.x, own.z, body.position.x, body.position.z) <= BATON_COMBO.sweep + MIMIC.radius * body.scale && hasLineOfSight(own.x, own.z, body.position.x, body.position.z)) {
    applyHeroDamage(sender, damage)
    swept++
  }
  if (swept > 0) log(`heavy blow by ${sender.slice(0, 8)}: ${swept} more bodies swept`)
}

// Gun: a shot along the camera ray, checked against the target's body from the server's own positions.
// A charged shot (the Shooter's E) is accepted once, between minChargeMs and maxChargeMs after its start.
export function handleShot(sender: string, origin: Vector3, direction: Vector3, charged: boolean): void {
  if (!fightPhase() || !isActiveHero(sender)) return
  if (getPlayerState(sender)!.classId !== ClassId.Shooter) return
  if (charged) {
    const startedAt = S.chargeStartedAt.get(sender) ?? 0
    S.chargeStartedAt.delete(sender)
    const held = Date.now() - startedAt
    if (startedAt === 0 || held < ABILITIES.chargedShot.minChargeMs || held > ABILITIES.chargedShot.maxChargeMs) return
  } else if (!readyToFire(sender, WEAPONS.gun.cooldownMs)) return
  const shooter = getServerPlayerPosition(sender)
  // The ray starts near the shooter: the camera sits a few metres behind and above the avatar.
  if (shooter && distance2d(shooter.x, shooter.z, origin.x, origin.z) > 6) return
  const length = Math.sqrt(direction.x * direction.x + direction.y * direction.y + direction.z * direction.z)
  if (!(length > 0.5)) return
  const dir = Vector3.create(direction.x / length, direction.y / length, direction.z / length)
  const damage = charged ? ABILITIES.chargedShot.damage : WEAPONS.gun.damage
  // The nearest body along the ray takes the round: the mimic (or the boss), or one of the small mimics.
  const hitAt = (center: Vector3, radius: number): number => {
    const along = Vector3.dot(Vector3.subtract(center, origin), dir)
    if (along < 0 || along > WEAPONS.gun.range) return Infinity
    const closest = Vector3.add(origin, Vector3.scale(dir, along))
    if (Vector3.distance(closest, center) > radius + 0.5) return Infinity
    return hasLineOfSight(origin.x, origin.z, center.x, center.z) ? along : Infinity
  }
  let minionHit = -1
  let minionAlong = Infinity
  for (const minion of listMinions()) {
    const along = hitAt(Vector3.create(minion.position.x, minion.position.y + MINIONS.scale, minion.position.z), MINIONS.radius)
    if (along < minionAlong) {
      minionAlong = along
      minionHit = minion.id
    }
  }
  const body = targetBody()
  // The body's core floats about one metre per unit of scale above the floor.
  const bodyAlong = body ? hitAt(Vector3.create(body.position.x, body.position.y + body.scale, body.position.z), MIMIC.radius * body.scale) : Infinity
  if (minionHit >= 0 && minionAlong < bodyAlong) {
    damageMinion(minionHit, heroStrength(damage), sender)
    return
  }
  if (bodyAlong === Infinity) return
  const carried = (S.shooterInfectionCarry.get(sender) ?? 0) + INFECTION_GAIN.shooterHit
  const whole = Math.floor(carried)
  S.shooterInfectionCarry.set(sender, carried - whole)
  if (whole > 0) addInfection(sender, whole)
  applyHeroDamage(sender, damage)
}

// Baton or pistol on a small mimic: a click on it, within the class range and in sight.
export function handleAttackMinion(sender: string, minionId: number): void {
  if (!fightPhase() || !isActiveHero(sender)) return
  const classId = getPlayerState(sender)!.classId
  if (classId === ClassId.Shooter) return
  const weapon = weaponFor(classId)
  const at = getMinionPosition(minionId)
  const own = getServerPlayerPosition(sender)
  if (!at || !own) return
  if (distance2d(own.x, own.z, at.x, at.z) > weapon.range + MINIONS.radius + 1) {
    sendFx('tooFar', sender)
    return
  }
  if (!hasLineOfSight(own.x, own.z, at.x, at.z)) return
  if (!readyToFire(sender, weapon.cooldownMs)) return
  if (classId !== ClassId.Bulwark) {
    damageMinion(minionId, heroStrength(weapon.damage), sender)
    return
  }
  const blow = comboBlow(sender, weapon.damage)
  if (blow.sweeps) {
    landHeavyBlow(sender, blow.damage, minionId)
    return
  }
  damageMinion(minionId, heroStrength(blow.damage), sender)
}

export function handleHitMe(sender: string, attackId: number): void {
  const damage = acceptHit(sender, attackId)
  if (damage > 0) damagePlayer(sender, damage, `attack ${attackId}`)
}

// --- Hero abilities on E (slot 1) and F (slot 2) ------------------------------------------------------

function abilityKey(sender: string, slot: number): string {
  return `${sender}:${slot}`
}

function abilityReady(sender: string, slot: number): boolean {
  const readyAt = S.abilityReadyAt.get(abilityKey(sender, slot)) ?? 0
  if (Date.now() >= readyAt) return true
  sendFx('notReady', sender, readyAt - Date.now())
  return false
}

function startCooldown(sender: string, slot: number, ms: number, fxKind: string): void {
  S.abilityReadyAt.set(abilityKey(sender, slot), Date.now() + ms)
  sendFx(fxKind, sender, ms)
}

function after(ms: number, run: () => void): void {
  S.pendingTimers.push({ at: Date.now() + ms, run })
}

export function handleAbility(sender: string, slot: number, requestedTarget: string, dirX: number, dirZ: number): void {
  if (!(fightPhase() || practicePhase()) || !isActiveHero(sender)) return
  if (slot !== 1 && slot !== 2) return
  const classId = getPlayerState(sender)!.classId
  if (!abilityReady(sender, slot)) return

  if (classId === ClassId.Shooter && slot === 1) {
    // The charge starts now; the client sends the shot itself once the second has passed (handleShot).
    startCooldown(sender, slot, ABILITIES.chargedShot.cooldownMs, 'chargedShot')
    S.chargeStartedAt.set(sender, Date.now())
  } else if (classId === ClassId.Shooter && slot === 2) {
    const length = Math.sqrt(dirX * dirX + dirZ * dirZ)
    const own = getServerPlayerPosition(sender)
    if (!own || !(length > 0.1) || !isFinite(length)) return
    const dir = { x: dirX / length, z: dirZ / length }
    // Thrown ahead along the camera heading, short of the walls.
    const reach = freeDistance(own.x, own.z, dir.x, dir.z, ABILITIES.trap.throwRange, 0.8)
    if (!placeTrap(sender, own.x + dir.x * reach, own.z + dir.z * reach)) {
      sendFx('noTarget', sender)
      return
    }
    startCooldown(sender, slot, ABILITIES.trap.cooldownMs, 'trap')
  } else if (classId === ClassId.Bulwark && slot === 1) {
    startCooldown(sender, slot, ABILITIES.charge.cooldownMs, 'charge')
    // The client moves the Bulwark forward. The stun is decided now, at the press (ABILITIES.charge): a mimic
    // winding up, within the charge's reach, is stunned at once and its attack called off. The hit comes when the
    // charge lands.
    const length = Math.sqrt(dirX * dirX + dirZ * dirZ)
    const heading = length > 0.1 && isFinite(length) ? { x: dirX / length, z: dirZ / length } : null
    const run = chargeRun(sender, heading)
    const stunned = chargeReaches(run) && stunByCharge(sender)
    after(ABILITIES.charge.travelMs, () => landCharge(sender, run, stunned))
  } else if (classId === ClassId.Bulwark && slot === 2) {
    startCooldown(sender, slot, ABILITIES.shield.cooldownMs, 'shield')
    raiseShield(sender)
  } else if (classId === ClassId.Medic && slot === 1) {
    // The heal grenade: thrown along the camera heading, short of the walls; it bursts on landing.
    const length = Math.sqrt(dirX * dirX + dirZ * dirZ)
    const own = getServerPlayerPosition(sender)
    if (!own || !(length > 0.1) || !isFinite(length)) return
    const dir = { x: dirX / length, z: dirZ / length }
    const reach = freeDistance(own.x, own.z, dir.x, dir.z, ABILITIES.healGrenade.throwRange, 0.6)
    const at = { x: own.x + dir.x * reach, z: own.z + dir.z * reach }
    startCooldown(sender, slot, ABILITIES.healGrenade.cooldownMs, 'healGrenade')
    after(ABILITIES.healGrenade.travelMs, () => burstHealGrenade(sender, at))
  } else if (classId === ClassId.Medic && slot === 2) {
    const charge = S.surgeCharge.get(sender) ?? 0
    if (charge < ABILITIES.surge.charge) {
      sendFx('surgeNotReady', sender, Math.floor((charge / ABILITIES.surge.charge) * 100))
      return
    }
    unleashSurge(sender)
  }
}

// Where the heal grenade lands (ABILITIES.healGrenade): the heroes standing within its radius heal, the Medic too; the
// mimic or the boss, and the small mimics, within it take its damage. Every client sees the burst there ('healBurst',
// its place packed in the amount: packPlace).
function burstHealGrenade(sender: string, at: { x: number; z: number }): void {
  if (!fightPhase() && !practicePhase()) return
  const grenade = ABILITIES.healGrenade
  sendFx('healBurst', sender, packPlace(at.x, at.z))
  let given = 0
  for (const ally of getActiveHeroes()) {
    const there = getServerPlayerPosition(ally)
    if (!there || distance2d(at.x, at.z, there.x, there.z) > grenade.radius) continue
    const state = getMutablePlayerState(ally)!
    const healed = Math.min(grenade.heal, state.maxHealth - state.health)
    if (healed <= 0) continue
    state.health += healed
    given += healed
    sendFx('heal', ally, healed)
  }
  if (given > 0) addSurge(sender, given)
  const body = targetBody()
  if (body && distance2d(at.x, at.z, body.position.x, body.position.z) <= grenade.radius + MIMIC.radius * body.scale) {
    applyHeroDamage(sender, grenade.damage, false)
  }
  for (const minion of listMinions()) {
    if (distance2d(at.x, at.z, minion.position.x, minion.position.z) <= grenade.radius + MINIONS.radius) {
      damageMinion(minion.id, heroStrength(grenade.damage), sender)
    }
  }
}

// The computer Medic's kit (bots.ts): a nanite grenade thrown at a place, landing after its flight like a player's; and
// the surge, when its charge is full.
export function botHealGrenade(medic: string, at: { x: number; z: number }): void {
  after(ABILITIES.healGrenade.travelMs, () => burstHealGrenade(medic, at))
}

export function botSurge(medic: string): boolean {
  if ((S.surgeCharge.get(medic) ?? 0) < ABILITIES.surge.charge) return false
  unleashSurge(medic)
  return true
}

// A place on the deck in one integer, for an fx's amount: tenths of a metre, offset so they stay positive.
function packPlace(x: number, z: number): number {
  return Math.round((x + 50) * 10) * 10000 + Math.round((z + 50) * 10)
}

// The Medic's surge charge grows with the health it gives back and its revives; the client hears its share.
function addSurge(medic: string, amount: number): void {
  if (getPlayerState(medic)?.classId !== ClassId.Medic) return
  const charge = Math.min(ABILITIES.surge.charge, (S.surgeCharge.get(medic) ?? 0) + amount)
  S.surgeCharge.set(medic, charge)
  const share = Math.floor((charge / ABILITIES.surge.charge) * 100)
  if (S.surgeShown.get(medic) !== share) {
    S.surgeShown.set(medic, share)
    sendFx('surgeCharge', medic, share)
  }
}

// The surge (ABILITIES.surge): every hero within range, the Medic too, is protected for protectMs; the downed among
// them stand up at once, the others heal a little.
function unleashSurge(medic: string): void {
  const surge = ABILITIES.surge
  S.surgeCharge.set(medic, 0)
  S.surgeShown.set(medic, 0)
  sendFx('surgeCharge', medic, 0)
  sendFx('surge', medic, surge.protectMs)
  const own = getServerPlayerPosition(medic)
  for (const ally of getLivingHeroes()) {
    const there = ally === medic ? own : getServerPlayerPosition(ally)
    if (!own || !there || distance2d(own.x, own.z, there.x, there.z) > surge.range) continue
    const state = getMutablePlayerState(ally)!
    if (state.downed) {
      revivePlayer(ally, REVIVE.healthRatio)
      addInfection(medic, INFECTION_GAIN.revive)
      sendFx('revive', ally)
      statsRevive(medic)
      log(`${ally} revived at once by ${medic}'s surge`)
    } else {
      state.health = Math.min(state.maxHealth, state.health + surge.heal)
    }
    protect(ally, surge.protectMs)
    sendFx('protected', ally, surge.protectMs)
  }
}

// A charge's run, fixed at the press: from where the Bulwark stands to where the charge is heading, short of walls.
type ChargeRun = { fromX: number; fromZ: number; toX: number; toZ: number; dirX: number; dirZ: number }

function chargeRun(sender: string, heading: { x: number; z: number } | null): ChargeRun | null {
  const own = getServerPlayerPosition(sender)
  if (!own) return null
  if (!heading) return { fromX: own.x, fromZ: own.z, toX: own.x, toZ: own.z, dirX: 0, dirZ: 0 }
  const ahead = freeDistance(own.x, own.z, heading.x, heading.z, ABILITIES.charge.distance)
  return { fromX: own.x, fromZ: own.z, toX: own.x + heading.x * ahead, toZ: own.z + heading.z * ahead, dirX: heading.x, dirZ: heading.z }
}

// Whether a run reaches the mimic where it stands now: within the charge's hit range of the run's end, or run
// through (within an arm of its body anywhere along the run). A mimic beside or behind a Bulwark charging away is
// not reached (it was, while the reach was counted from where the Bulwark stood: seen in a test, 26 Nov).
function chargeReaches(run: ChargeRun | null): boolean {
  const body = targetBody()
  return body !== null && runReaches(run, body.position.x, body.position.z, MIMIC.radius * body.scale)
}

// Whether a run reaches a body of this `girth` standing at (px, pz).
function runReaches(run: ChargeRun | null, px: number, pz: number, girth: number): boolean {
  if (!run) return false
  if (distance2d(run.toX, run.toZ, px, pz) <= ABILITIES.charge.hitRange + girth) return true
  const sx = run.toX - run.fromX
  const sz = run.toZ - run.fromZ
  const length2 = sx * sx + sz * sz
  if (length2 < 0.01) return false
  const t = Math.max(0, Math.min(1, ((px - run.fromX) * sx + (pz - run.fromZ) * sz) / length2))
  return distance2d(run.fromX + sx * t, run.fromZ + sz * t, px, pz) <= 1.2 + girth
}

// The stun of a charge, at the press: only a mimic winding up, and not one stunned a moment ago. A computer ally's
// charge goes through here too (bots.ts), so the mimic's rest between two stuns counts for the whole team.
export function stunByCharge(sender: string): boolean {
  const now = Date.now()
  if (now < S.stunImmuneUntil) return false
  if (getMimicMode() === MimicMode.Possessed) {
    if (!isBossWindingUp()) return false
    cancelBossWindups()
    stunBoss(BOSS_STUN_MS)
    S.stunImmuneUntil = now + BOSS_STUN_MS + ABILITIES.charge.stunImmunityMs
  } else {
    if (!stunComputerMimic(sender)) return false
    S.stunImmuneUntil = now + MIMIC.stunMs + ABILITIES.charge.stunImmunityMs
  }
  if (!sender.startsWith('bot:')) addInfection(sender, INFECTION_GAIN.stun)
  return true
}

// The small mimics on a charge's way are hit and shoved as the mimic is, away from where it started (founder, 30 Nov,
// asked whether it should: "oui"; it went through them). How many it reached.
function chargeSmall(sender: string, run: ChargeRun | null): number {
  if (!run) return 0
  let count = 0
  for (const minion of listMinions()) {
    if (!runReaches(run, minion.position.x, minion.position.z, MINIONS.radius)) continue
    count++
    const dx = minion.position.x - run.fromX
    const dz = minion.position.z - run.fromZ
    const far = Math.sqrt(dx * dx + dz * dz)
    if (far > 0.01) pushMinion(minion.id, dx / far, dz / far, ABILITIES.charge.push)
    damageMinion(minion.id, heroStrength(ABILITIES.charge.damage), sender)
  }
  return count
}

// The charge lands: what it reaches is hit, and shoved if it was not stunned.
function landCharge(sender: string, run: ChargeRun | null, stunned: boolean): void {
  if (!isActiveHero(sender)) return
  if (stunned) sendFx('stun', sender)
  const reached = chargeReaches(run)
  const small = chargeSmall(sender, run)
  const body = targetBody()
  const where = run && body ? `, run (${run.fromX.toFixed(1)}, ${run.fromZ.toFixed(1)}) to (${run.toX.toFixed(1)}, ${run.toZ.toFixed(1)}), mimic at (${body.position.x.toFixed(1)}, ${body.position.z.toFixed(1)})` : ''
  log(`charge by ${sender}: ${stunned ? 'the mimic stunned in its wind-up' : reached ? 'a hit, no stun' : 'nothing reached'}${small > 0 ? `, ${small} small mimics hit` : ''}${where}`)
  if (!reached) {
    if (!stunned && small === 0) sendFx('chargeMissed', sender)
    return
  }
  applyHeroDamage(sender, ABILITIES.charge.damage)
  if (stunned) return
  sendFx('chargeHit', sender)
  if (run && (run.dirX !== 0 || run.dirZ !== 0) && getMimicMode() !== MimicMode.Possessed) pushComputerMimic(run.dirX, run.dirZ, ABILITIES.charge.push)
}

// The shield covers the Bulwark and the allies around it when it rises (within range, whichever way it faces).
function raiseShield(sender: string): void {
  protect(sender, ABILITIES.shield.durationMs)
  const own = getServerPlayerPosition(sender)
  if (!own) return
  for (const ally of getPlayerAddresses()) {
    if (ally === sender || !isActiveHero(ally)) continue
    const at = getServerPlayerPosition(ally)
    if (!at || distance2d(own.x, own.z, at.x, at.z) > ABILITIES.shield.coverRange) continue
    protect(ally, ABILITIES.shield.durationMs)
    // Everyone sees who the shield covers (client/bulwark-fx.ts: the shell).
    sendFx('protected', ally, ABILITIES.shield.durationMs)
  }
}

