import { AvatarShape, EasingFunction, engine, Entity, Transform, Tween } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { ClassId, PLAYABLE_CLASSES } from '../shared/classes'
import { BotBody } from '../shared/components'
import {
  ABILITIES,
  BATON_COMBO,
  AttackKind,
  BOT_ACTIVITY,
  BOT_CONSOLE,
  BOT_ENGAGE_RANGE,
  BOT_JUMP,
  BOT_MEDIC,
  BOT_MINION_REACH,
  BOT_REVIVE_RANGE,
  BOT_STAND_UP,
  BOT_STUCK,
  BOT_SPEED,
  BOT_STEP_MS,
  BOT_STUN_EVERY_MS,
  BASE_WEARABLE_URN,
  BOTS,
  CONSOLE,
  CONSOLE_AIDS,
  DOWNED_POSE,
  HERO_EMOTES,
  HERO_TEAM_SIZE,
  MIMIC,
  FRAGMENT,
  MINIONS,
  MimicAction,
  MimicMode,
  Phase,
  POSSESSION_EMOTE,
  POSSESSION_FX,
  SHOT_FEEL,
  WEAPONS
} from '../shared/config'
import { distance2d } from '../shared/geometry'
import { room } from '../shared/messages'
import { CONSOLE_SPOTS, floorHeight, freeDistance, hasLineOfSight, isInLobby, getWaypoints, nearestWaypoint, openSpotNear, SHIP_ENTRY } from '../shared/ship-layout'
import { AttackRecord, getLiveAttacks, insideShape } from './attacks'
import { applyHeroDamage, botHealGrenade, botSurge, damagePlayer, getHeroTarget, getLivingHeroes, heroStrength, getServerPlayerPosition, isActiveHero, isLivingHero, sendFx, setBotPositionProvider, stunByCharge } from './combat'
import { botConsoleOf, botJoinConsole, botLeaveConsole, botWorkPanel, consolesForBot, hasPlayerAt, isConsoleWorkable } from './consoles'
import { getBossAddress, isBossWindingUp } from './final'
import { log } from './log'
import { announce, getPhase, onPhaseChange } from './match'
import { getComputerMimic, getMimicMode } from './mimic-ai'
import { Navigator } from './nav'
import { addBot, getMutablePlayerState, getPlayerAddresses, getPlayerState, isBotAddress, removeBot, removeBots } from './roster'

import { botPickFragment, nearestFragment } from './fragments'
import { damageMinion, nearestMinion } from './minions'
import { shipAudience } from './audience'
import { perShip, syncShipEntity, toScene } from './ships'
// Computer-controlled heroes (docs/state.md, "Always three heroes", Left 4 Dead's rule): they fill the empty seats
// from the hunt on, with the classes the players did not take, and top the team up to three again for the final.
// They revive the downed first (players first, from anywhere), pick the fragments close by, fight the mimic they
// see, and otherwise live their
// own hunt (founder, 22 Nov: they no longer follow the players): each draws an activity, hunting the mimic or
// patrolling the ship (BOT_ACTIVITY). One of them at most at a time works a console no player works, after a fairly
// random wait (founder, 21 Nov), and leaves it when a player comes. In the final they go for the boss, except one at a
// time sent to a console by a regular draw (founder, 22 Nov). They gain infection like players, from fragments,
// panels and revives (founder, 22 Nov); the draw picks them only when a single player is alive (final.ts). They are NPC avatars the server moves along the waypoints
// (docs: interactivity/avatars/npc-avatars); the server checks the warned attacks against them by position.

// A hunt follows the mimic until `until`; a patrol walks to (x, z), then waits `pauseMs` there (`until` set on arrival).
type Activity = { kind: 'hunt' | 'patrol'; until: number; x: number; z: number; pauseMs: number }

type Bot = {
  address: string
  classId: number
  slot: number
  keepDistance: number
  // When it last logged a step through a wall (showBody's tripwire).
  wallNotedAt: number
  // The straight line its body glides along on the players' screens (showBody), null when it stands.
  glide: { toX: number; toZ: number; speed: number; endsAt: number } | null
  dodgeChance: number
  body: Entity
  nav: Navigator
  nextAttackAt: number
  nextStunAt: number
  // The computer Medic's next nanite grenade, at the earliest.
  nextGrenadeAt: number
  dodging: Map<number, { x: number; z: number } | null>
  // Spins it will jump: when the jump starts, by attack; and until when it is in the air (standing still).
  jumps: Map<number, number>
  jumpUntil: number
  // Revived: it stands still until then while the stand-up replaces the downed pose.
  standUntil: number
  // The body's last written pose: the Transform is written only when it changes, since a write cancels an emote
  // playing on the NPC (docs: npc-avatars, "Moving an NPC while it plays an emote").
  shownX: number
  shownZ: number
  shownYaw: number
  emoteCount: number
  // The Bulwark's chain of blows: which comes next, and when the last one was struck (attackEmote).
  comboStep: number
  lastSwingAt: number
  // In the downed pose (DOWNED_POSE.seated), since when, and how many times the sit was played again.
  lying: boolean
  lyingSince: number
  sitReplays: number
  // The stuck check (BOT_STUCK): what it walks to, from where and since when, and when it last checked.
  walkKey: string
  walkFromX: number
  walkFromZ: number
  walkSince: number
  walkCheckedAt: number
  // The console it heads for or works (-1 none), when it solves its next panel, when it presses the buttons again.
  consoleId: number
  nextPanelAt: number
  nextWorkEmoteAt: number
  // What it does in the hunt when nothing calls it; null draws a new one.
  activity: Activity | null
}

const S = perShip(() => ({
  bots: new Map<string, Bot>(),
  stepTimer: 0,
  // The console job (founder, 21 Nov): which ally works which console, one at most, and when the next one may start.
  consoleJob: (null) as { bot: string; consoleId: number } | null,
  nextConsoleJobAt: 0,
  // In the final, the ally that just finished a console: the next job goes to another one (founder, 22 Nov).
  lastFinalWorker: '',
  // Allies the mimic took this match (the solo draw, final.ts): their class comes back under a new name.
  takenByMimic: new Set<string>(),
  // Bodies of the allies the mimic took, kept while they play the possession and removed at its reveal, when the cocoon
  // bursts on every client (POSSESSION_FX.revealAt), or at the final at the latest.
  possessedBodies: ([]) as { entity: Entity; removeAt: number }[]
}))
const REPLACEMENT_SUFFIX = '-2'

export function initBots(): void {
  setBotPositionProvider((address) => {
    const bot = S.bots.get(address)
    return bot ? Vector3.create(bot.nav.x, floorHeight(bot.nav.x, bot.nav.z), bot.nav.z) : null
  })
  onPhaseChange((phase) => {
    S.consoleJob = null
    S.lastFinalWorker = ''
    for (const bot of S.bots.values()) bot.consoleId = -1
    if (phase === Phase.Hunt) scheduleConsoleJob(Date.now(), BOT_CONSOLE.firstWaitMs)
    if (phase === Phase.Final) S.nextConsoleJobAt = Date.now() + BOT_CONSOLE.finalFirstDrawMs
    if (phase === Phase.Final) removePossessedBodies()
    if (phase === Phase.Lobby) despawnBots()
    if (phase === Phase.End) hideBodiesForTheEnd()
    if (phase === Phase.Entrance) {
      despawnBots()
      fillHeroSeats()
    }
  })
}

function defOf(classId: number) {
  return BOTS.find((def) => def.classId === classId) ?? BOTS[0]
}

// Where a new ally appears: next to a player of the hero team, else in a console room (away from the boss). Never in
// the lobby (outside the ship since 20 Nov): at the entrance, a player still there is about to be moved aboard, so the
// ally waits inside the airlock.
function spawnSpot(index: number): { x: number; z: number } {
  const boss = getBossAddress()
  const angle = (index + 1) * 2.1
  for (const address of getPlayerAddresses()) {
    if (isBotAddress(address) || address === boss || !isLivingHero(address)) continue
    const at = getServerPlayerPosition(address)
    if (!at) continue
    if (isInLobby(at.x, at.z)) break
    return openSpotNear(at.x, at.z, Math.sin(angle), Math.cos(angle), 2)
  }
  if (getPhase() === Phase.Entrance) return openSpotNear(SHIP_ENTRY.x, SHIP_ENTRY.z, Math.sin(angle), Math.cos(angle), 2)
  return CONSOLE_SPOTS[index % CONSOLE_SPOTS.length].zone
}

function spawnBot(classId: number, index: number): void {
  const def = defOf(classId)
  const replacement = S.takenByMimic.has(def.address)
  const address = replacement ? `${def.address}${REPLACEMENT_SUFFIX}` : def.address
  if (S.bots.has(address)) return
  addBot(address, classId)
  const spot = spawnSpot(index)
  const body = engine.addEntity()
  Transform.create(body, { position: toScene(Vector3.create(spot.x, floorHeight(spot.x, spot.z), spot.z)) })
  AvatarShape.create(body, {
    id: `${address}-000${classId}`,
    name: replacement ? `${def.name} 2` : def.name,
    bodyShape: classId % 2 === 1 ? 'urn:decentraland:off-chain:base-avatars:BaseMale' : 'urn:decentraland:off-chain:base-avatars:BaseFemale',
    // A name ending in .glb is a wearable of the scene's own (a full suit: CLASS_SUIT), any other a base wearable.
    wearables: def.wearables.map((id) => (id.toLowerCase().endsWith('.glb') ? id : `${BASE_WEARABLE_URN}${id}`)),
    emotes: []
  })
  BotBody.create(body, { address })
  syncShipEntity(body, [Transform.componentId, AvatarShape.componentId, BotBody.componentId, Tween.componentId])
  S.bots.set(address, {
    address,
    classId,
    slot: index,
    keepDistance: def.keepDistance,
    dodgeChance: def.dodgeChance,
    body,
    nav: new Navigator(spot.x, spot.z),
    nextAttackAt: Date.now() + 2000,
    nextStunAt: Date.now() + 4000,
    nextGrenadeAt: Date.now() + 6000,
    dodging: new Map(),
    jumps: new Map(),
    jumpUntil: 0,
    standUntil: 0,
    shownX: spot.x,
    shownZ: spot.z,
    shownYaw: 0,
    emoteCount: 0,
    comboStep: 0,
    lastSwingAt: 0,
    lying: false,
    lyingSince: 0,
    sitReplays: 0,
    walkKey: '',
    walkFromX: spot.x,
    walkFromZ: spot.z,
    walkSince: 0,
    walkCheckedAt: 0,
    consoleId: -1,
    wallNotedAt: 0,
    glide: null,
    nextPanelAt: 0,
    nextWorkEmoteAt: 0,
    activity: null
  })
}

// The end screen's cinematic (src/client/end-cinematic.ts) plays copies of the heroes where the fight ended: the
// computer allies' own bodies would stand or lie in its shot, and the clients' avatar-hiding area does not hide an
// AvatarShape (24 Nov, seen in the Explorer). Shrunk to nothing and nameless until the lobby removes them.
function hideBodiesForTheEnd(): void {
  for (const bot of S.bots.values()) {
    if (!AvatarShape.has(bot.body)) continue
    Transform.getMutable(bot.body).scale = Vector3.create(0.001, 0.001, 0.001)
    AvatarShape.getMutable(bot.body).name = ''
  }
}

function despawnBot(address: string): void {
  const bot = S.bots.get(address)
  if (bot && AvatarShape.has(bot.body)) engine.removeEntity(bot.body)
  S.bots.delete(address)
  removeBot(address)
}

function despawnBots(): void {
  for (const bot of S.bots.values()) if (AvatarShape.has(bot.body)) engine.removeEntity(bot.body)
  S.bots.clear()
  S.takenByMimic.clear()
  removePossessedBodies()
  removeBots()
}

function removePossessedBodies(): void {
  for (const body of S.possessedBodies) engine.removeEntity(body.entity)
  S.possessedBodies.length = 0
}

// The possession's reveal: the cocoon bursts and the taken ally is gone.
function removeRevealedBodies(now: number): void {
  for (let i = S.possessedBodies.length - 1; i >= 0; i--) {
    if (now < S.possessedBodies[i].removeAt) continue
    engine.removeEntity(S.possessedBodies[i].entity)
    S.possessedBodies.splice(i, 1)
  }
}

// The solo draw gave this ally to the mimic (final.ts): it leaves the hero team at once, but its body stays where it
// stands and plays the possession, as a possessed player does (founder, 20 Nov), until the mimic bursts out of it at
// the reveal (the client, possession-fx.ts). An NPC plays a scene emote from its `_emote.glb` path in expressionTriggerId (docs:
// interactivity/avatars/npc-avatars); the body is no longer moved, since moving it would cancel the emote.
export function takeBot(address: string): { x: number; z: number } | null {
  const bot = S.bots.get(address)
  if (!bot) return null
  const at = { x: bot.nav.x, z: bot.nav.z }
  S.takenByMimic.add(address)
  if (AvatarShape.has(bot.body)) {
    playEmote(bot, POSSESSION_EMOTE)
    S.possessedBodies.push({ entity: bot.body, removeAt: Date.now() + POSSESSION_FX.revealAt * 1000 })
  }
  S.bots.delete(address)
  removeBot(address)
  log(`the mimic takes ${address}`)
  return at
}

// A player who joined during the match takes a computer ally's place (founder, 21 Nov; the spectator mode,
// client/spectator.ts): they become that hero, with its class, health, infection and revives left, and the client
// moves them where the ally stood. Only a standing ally, in the hunt or the final, for a player without a class.
export function handleTakeSeat(sender: string, botAddress: string): void {
  const phase = getPhase()
  const me = getPlayerState(sender)
  const bot = S.bots.get(botAddress)
  const state = getPlayerState(botAddress)
  const allowed =
    (phase === Phase.Hunt || phase === Phase.Final) &&
    me !== null &&
    !isBotAddress(sender) &&
    me.classId === ClassId.None &&
    bot !== undefined &&
    state !== null &&
    !state.dead &&
    !state.downed &&
    botAddress !== getBossAddress()
  if (!allowed || !state) {
    sendFx('seatRefused', sender)
    return
  }
  const mine = getMutablePlayerState(sender)
  if (!mine) return
  mine.classId = state.classId
  mine.maxHealth = state.maxHealth
  mine.health = state.health
  mine.infection = state.infection
  mine.revivesLeft = state.revivesLeft
  mine.downed = false
  mine.dead = false
  mine.revive = 0
  mine.bleedOut = 0
  mine.shielded = false
  const name = botName(botAddress)
  botLeaveConsole(botAddress)
  despawnBot(botAddress)
  sendFx('seatTaken', sender)
  log(`${sender} takes the place of ${botAddress}`)
  announce(`A new player takes ${name}'s place`, 3)
}

export function botName(address: string): string {
  const def = BOTS.find((d) => address === d.address || address === `${d.address}${REPLACEMENT_SUFFIX}`)
  if (!def) return address
  return address === def.address ? def.name : `${def.name} 2`
}

// Tops the hero team up to three with the classes nobody in it holds. At the entrance (the hunt), and again after
// the draw (the final): dead allies are replaced, living ones stay where they are. The dead players stay dead.
export function fillHeroSeats(): void {
  for (const address of Array.from(S.bots.keys())) if (getPlayerState(address)?.dead) despawnBot(address)
  const boss = getBossAddress()
  const team = getPlayerAddresses().filter((address) => address !== boss && isLivingHero(address))
  const needed = HERO_TEAM_SIZE - team.length
  if (needed <= 0) return
  const taken = new Set(team.map((address) => getPlayerState(address)?.classId ?? 0))
  const free = PLAYABLE_CLASSES.filter((classId) => !taken.has(classId))
  for (let i = 0; i < needed && i < free.length; i++) spawnBot(free[i], S.bots.size)
  log(`hero team filled: ${team.length} + ${Math.min(needed, free.length)} computer allies`)
}

export function getBotCount(): number {
  return S.bots.size
}

function insideWithSight(attack: AttackRecord, x: number, z: number): boolean {
  return insideShape(attack, x, z) && hasLineOfSight(attack.shape.x, attack.shape.z, x, z)
}

// A point just outside the warned shape, sideways from the attack, short of the walls.
function escapePoint(attack: AttackRecord, x: number, z: number): { x: number; z: number } {
  const s = attack.shape
  let dirX: number
  let dirZ: number
  let distance: number
  if (attack.kind === AttackKind.Spin) {
    const dx = x - s.x
    const dz = z - s.z
    const length = Math.sqrt(dx * dx + dz * dz) || 1
    dirX = dx / length
    dirZ = dz / length
    distance = s.radius + 1.5 - length
  } else {
    const side = (x - s.x) * -s.dirZ + (z - s.z) * s.dirX >= 0 ? 1 : -1
    dirX = -s.dirZ * side
    dirZ = s.dirX * side
    distance = s.width + 1
  }
  const free = freeDistance(x, z, dirX, dirZ, Math.max(0.5, distance))
  return { x: x + dirX * free, z: z + dirZ * free }
}

// Forgets the dodges and jumps planned against attacks that are gone: a stun cancels the mimic's attack during its
// wind-up (mimic-ai.ts), and a phase change clears them all. Kept, a planned dodge held the ally at its escape point
// for good, ignoring its console and the fight (founder, 22 Nov: a Medic stood still in the middle of a room for 69 s
// while the Bulwark stunned the mimic three times).
function forgetGoneAttacks(bot: Bot, live: Set<number>): void {
  for (const id of Array.from(bot.dodging.keys())) if (!live.has(id)) bot.dodging.delete(id)
  for (const id of Array.from(bot.jumps.keys())) if (!live.has(id)) bot.jumps.delete(id)
}

function resolveAttacks(bot: Bot, now: number): void {
  for (const attack of getLiveAttacks()) {
    if (attack.botsResolved.has(bot.address)) continue
    if (now < attack.hitAt) {
      // Wind-up: a bot inside the warning may decide to dodge, once per attack: out of a spin it jumps, as a player
      // does (founder, 21 Nov), out of the other moves it steps aside.
      if (!bot.dodging.has(attack.id) && insideWithSight(attack, bot.nav.x, bot.nav.z)) {
        const dodge = Math.random() < bot.dodgeChance
        if (attack.kind === AttackKind.Spin) {
          bot.dodging.set(attack.id, null)
          if (dodge) bot.jumps.set(attack.id, attack.hitAt - BOT_JUMP.leadMs)
        } else {
          bot.dodging.set(attack.id, dodge ? escapePoint(attack, bot.nav.x, bot.nav.z) : null)
        }
      }
      const jumpAt = bot.jumps.get(attack.id)
      if (jumpAt !== undefined && now >= jumpAt && now >= bot.jumpUntil) {
        bot.jumpUntil = now + BOT_JUMP.durationMs
        playEmote(bot, BOT_JUMP.emote)
      }
      continue
    }
    attack.botsResolved.add(bot.address)
    bot.dodging.delete(attack.id)
    const jumped = bot.jumps.delete(attack.id) && now < bot.jumpUntil
    if (!jumped && insideWithSight(attack, bot.nav.x, bot.nav.z)) damagePlayer(bot.address, attack.damage, `attack ${attack.id}`)
  }
}

function weaponOf(classId: number) {
  if (classId === ClassId.Bulwark) return WEAPONS.baton
  if (classId === ClassId.Shooter) return WEAPONS.gun
  return WEAPONS.pistol
}

// One reviver per downed hero: players first, then the shortest bleed-out; the nearest ally, a Medic when it is not
// much farther. A downed ally is reached only within BOT_REVIVE_RANGE, a downed player from anywhere (founder, 22 Nov).
function assignRevivers(): Map<string, string> {
  const assigned = new Map<string, string>()
  const downed = getPlayerAddresses()
    .filter((address) => getPlayerState(address)?.downed && isLivingHero(address))
    .sort((a, b) => {
      const human = Number(isBotAddress(a)) - Number(isBotAddress(b))
      return human !== 0 ? human : (getPlayerState(a)?.bleedOut ?? 0) - (getPlayerState(b)?.bleedOut ?? 0)
    })
  for (const address of downed) {
    const at = getServerPlayerPosition(address)
    if (!at) continue
    const range = isBotAddress(address) ? BOT_REVIVE_RANGE : Infinity
    let nearest: Bot | null = null
    let nearestDist = range
    let medic: Bot | null = null
    let medicDist = Infinity
    for (const bot of S.bots.values()) {
      if (bot.address === address || assigned.has(bot.address) || !isActiveHero(bot.address)) continue
      const dist = bot.nav.pathDistance(at.x, at.z)
      if (dist < nearestDist) {
        nearest = bot
        nearestDist = dist
      }
      if (bot.classId === ClassId.Medic && dist < medicDist) {
        medic = bot
        medicDist = dist
      }
    }
    const pick = medic && medicDist <= Math.max(nearestDist * 1.5, 6) && medicDist <= range ? medic : nearest
    if (pick) assigned.set(pick.address, address)
  }
  return assigned
}

function between(bounds: number[]): number {
  return bounds[0] + Math.random() * (bounds[1] - bounds[0])
}

// The next activity of the hunt (BOT_ACTIVITY): hunting the mimic, or patrolling to a waypoint away from here.
function drawActivity(bot: Bot, huntable: boolean, now: number): Activity {
  if (huntable && Math.random() < BOT_ACTIVITY.huntChance) {
    log(`${bot.address} hunts the mimic`)
    return { kind: 'hunt', until: now + between(BOT_ACTIVITY.huntMs), x: 0, z: 0, pauseMs: 0 }
  }
  const far = getWaypoints().filter((w) => distance2d(w.x, w.z, bot.nav.x, bot.nav.z) >= BOT_ACTIVITY.patrolMinDistance)
  const pool = far.length > 0 ? far : getWaypoints()
  const goal = pool[Math.floor(Math.random() * pool.length)]
  log(`${bot.address} patrols to waypoint ${goal.id}`)
  return { kind: 'patrol', until: 0, x: goal.x, z: goal.z, pauseMs: between(BOT_ACTIVITY.patrolPauseMs) }
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

// Whether the ally walking toward `key` has got nowhere for BOT_STUCK.ms. A new goal, a real move, or a pause in the
// walking (it fought, revived, worked) starts the count again. When stuck, the server logs where and how it routed.
function walkingStuck(bot: Bot, key: string, goalX: number, goalZ: number, now: number): boolean {
  const resumed = now - bot.walkCheckedAt > BOT_STEP_MS * 5
  bot.walkCheckedAt = now
  if (resumed || bot.walkKey !== key || distance2d(bot.nav.x, bot.nav.z, bot.walkFromX, bot.walkFromZ) >= BOT_STUCK.minMove) {
    bot.walkKey = key
    bot.walkFromX = bot.nav.x
    bot.walkFromZ = bot.nav.z
    bot.walkSince = now
    return false
  }
  if (now - bot.walkSince < BOT_STUCK.ms) return false
  log(
    `${bot.address} stuck at (${round1(bot.nav.x)}, ${round1(bot.nav.z)}) walking to ${key} (${round1(goalX)}, ${round1(goalZ)}), ` +
      `route ${bot.nav.routeKey || 'none'}, nearest waypoints ${nearestWaypoint(bot.nav.x, bot.nav.z)} to ${nearestWaypoint(goalX, goalZ)}`
  )
  bot.walkKey = ''
  bot.nav.clearRoute()
  return true
}

// The hunt's own life of an ally when nothing calls it: it carries on its activity, then draws the next.
function liveActivity(bot: Bot, target: { position: Vector3 } | null, elapsed: number, now: number): void {
  const current = bot.activity
  const over = current === null || (current.until > 0 && now >= current.until) || (current.kind === 'hunt' && !target)
  if (over) bot.activity = drawActivity(bot, target !== null, now)
  const activity = bot.activity
  if (!activity) return
  if (activity.kind === 'hunt' && target) {
    if (walkingStuck(bot, 'the mimic', target.position.x, target.position.z, now)) bot.activity = null
    else bot.nav.follow(target.position.x, target.position.z, BOT_SPEED, elapsed)
    return
  }
  if (activity.until > 0) return
  if (walkingStuck(bot, `patrol (${round1(activity.x)}, ${round1(activity.z)})`, activity.x, activity.z, now)) {
    bot.activity = null
    return
  }
  if (bot.nav.follow(activity.x, activity.z, BOT_SPEED, elapsed)) activity.until = now + activity.pauseMs
}

function playEmote(bot: Bot, id: string): void {
  // A tween on the body would drop the emote (npcs skill): it stops gliding first.
  stopGlide(bot)
  const shape = AvatarShape.getMutable(bot.body)
  shape.expressionTriggerId = id
  shape.expressionTriggerTimestamp = bot.emoteCount++
}

// An ally's attack plays its class's own moves, as a player's avatar does (founder, 30 Nov: "les coéquipiers je ne
// vois pas utiliser leurs mouvements ou combo... le medic donner des sortes de coups de poing pour tirer et le bulwark
// taper en série avec le même coup"): they played stand-ins, the one-handed swing for the Bulwark and the punch for
// the two guns. The Shooter's rifle kick and the Medic's pistol shot are the players' own clips (a custom clip plays
// once on an NPC, and each round starts it again); the Bulwark runs the players' chain, the swing, the jab of the
// other fist, the two-handed blow, from its first move again after BATON_COMBO.windowMs without a blow. What is
// shown only: an ally's blows keep the weapon's plain damage, without the chain's factors or its last blow's sweep.
function attackEmote(bot: Bot, now: number): string {
  if (bot.classId === ClassId.Shooter) return SHOT_FEEL.burstClip
  if (bot.classId === ClassId.Medic) return HERO_EMOTES.pistol.clip
  if (now - bot.lastSwingAt > BATON_COMBO.windowMs) bot.comboStep = 0
  bot.lastSwingAt = now
  const move = [HERO_EMOTES.baton.builtIn, HERO_EMOTES.batonJab.builtIn, HERO_EMOTES.batonHeavy.builtIn][bot.comboStep]
  bot.comboStep = (bot.comboStep + 1) % 3
  return move
}

function attack(bot: Bot, target: { position: Vector3; scale: number }, now: number): void {
  const weapon = weaponOf(bot.classId)
  const dist = distance2d(bot.nav.x, bot.nav.z, target.position.x, target.position.z)
  if (now < bot.nextAttackAt || dist > weapon.range + MIMIC.radius * target.scale) return
  // The weapon's own pace and damage, as for a player (founder, 23 Nov).
  bot.nextAttackAt = now + weapon.cooldownMs
  applyHeroDamage(bot.address, weapon.damage)
  playEmote(bot, attackEmote(bot, now))
  const audience = shipAudience()
  if (audience)
    room
      .send('botAttack', { address: bot.address, classId: bot.classId, x: target.position.x, y: target.position.y + target.scale, z: target.position.z }, audience)
      .catch(() => undefined)
}

// The Bulwark's charge: only on a mimic or a boss winding up, as for players, one time in two, and never on one
// stunned a moment ago (combat.ts, stunByCharge). Until 26 Nov a computer Bulwark stunned a player-boss in reach
// every time its charge was ready, whatever the boss was doing (founder, that day: the mimic "figé très
// régulièrement... déjà frustrant pour le joueur qui joue mimic").
function tryStun(bot: Bot, target: { position: Vector3; scale: number }, now: number): void {
  if (bot.classId !== ClassId.Bulwark || now < bot.nextStunAt) return
  const dist = distance2d(bot.nav.x, bot.nav.z, target.position.x, target.position.z)
  if (dist > 3 + MIMIC.radius * target.scale) return
  const winding = getMimicMode() === MimicMode.Possessed ? isBossWindingUp() : getComputerMimic()?.action === MimicAction.Windup
  if (!winding) return
  bot.nextStunAt = now + BOT_STUN_EVERY_MS
  if (Math.random() < 0.5 && stunByCharge(bot.address)) sendFx('stun', bot.address)
}

// The computer Medic's kit (BOT_MEDIC): the surge when it is charged and worth it, else a nanite grenade at the most
// hurt hero within its throw.
function medicKit(bot: Bot, now: number): void {
  if (bot.classId !== ClassId.Medic) return
  const hurt: { x: number; z: number; ratio: number; far: number }[] = []
  let down = 0
  for (const address of getLivingHeroes()) {
    const state = getPlayerState(address)
    const at = address === bot.address ? { x: bot.nav.x, z: bot.nav.z } : getServerPlayerPosition(address)
    if (!state || !at) continue
    const far = distance2d(bot.nav.x, bot.nav.z, at.x, at.z)
    if (state.downed) {
      if (far <= ABILITIES.surge.range) down += 1
      continue
    }
    const ratio = state.health / Math.max(1, state.maxHealth)
    if (ratio < BOT_MEDIC.healBelow) hurt.push({ x: at.x, z: at.z, ratio, far })
  }
  if ((down > 0 || hurt.filter((hero) => hero.far <= ABILITIES.surge.range).length >= BOT_MEDIC.surgeHurt) && botSurge(bot.address)) {
    log(`${bot.address} unleashes its surge`)
    return
  }
  if (now < bot.nextGrenadeAt) return
  const reach = hurt.filter((hero) => hero.far <= ABILITIES.healGrenade.throwRange && hasLineOfSight(bot.nav.x, bot.nav.z, hero.x, hero.z))
  if (reach.length === 0) return
  reach.sort((a, b) => a.ratio - b.ratio)
  bot.nextGrenadeAt = now + BOT_MEDIC.grenadeEveryMs
  playEmote(bot, HERO_EMOTES.throw.builtIn)
  botHealGrenade(bot.address, { x: reach[0].x, z: reach[0].z })
  log(`${bot.address} throws a nanite grenade`)
}

function step(bot: Bot, reviveTarget: string | undefined, elapsed: number, now: number): void {
  // In the air: it stands still, since moving an NPC cancels the jump it plays.
  if (now < bot.jumpUntil) return
  medicKit(bot, now)
  const dodge = Array.from(bot.dodging.values()).find((point) => point !== null)
  if (dodge) {
    bot.nav.moveTo(dodge.x, dodge.z, BOT_SPEED * 1.6, elapsed)
    return
  }

  if (reviveTarget) {
    const at = getServerPlayerPosition(reviveTarget)
    // Standing next to the downed hero revives it (combat.ts).
    if (at && distance2d(bot.nav.x, bot.nav.z, at.x, at.z) > 1.2) {
      walkingStuck(bot, `revive ${reviveTarget}`, at.x, at.z, now)
      bot.nav.follow(at.x, at.z, BOT_SPEED, elapsed)
    }
    return
  }

  // A small mimic within reach is hit first (minions.ts), at full strength (they are the weak ones); a ranged ally
  // reaches no further than BOT_MINION_REACH.
  const weapon = weaponOf(bot.classId)
  const minion = nearestMinion(bot.nav.x, bot.nav.z, Math.min(weapon.range, BOT_MINION_REACH) + MINIONS.radius)
  if (minion) {
    if (now >= bot.nextAttackAt) {
      bot.nextAttackAt = now + weapon.cooldownMs
      damageMinion(minion.id, heroStrength(weapon.damage), bot.address)
      playEmote(bot, attackEmote(bot, now))
    }
    return
  }

  // A fragment close by and in sight: it picks it, as players do (FRAGMENT.allyReach), unless it works a console.
  const onJob = S.consoleJob !== null && S.consoleJob.bot === bot.address
  const fragment = onJob ? null : nearestFragment(bot.nav.x, bot.nav.z, FRAGMENT.allyReach)
  if (fragment) {
    if (distance2d(bot.nav.x, bot.nav.z, fragment.x, fragment.z) <= FRAGMENT.pickupRadius) {
      botPickFragment(bot.address, fragment.id)
    } else {
      walkingStuck(bot, `fragment ${fragment.id}`, fragment.x, fragment.z, now)
      bot.nav.follow(fragment.x, fragment.z, BOT_SPEED, elapsed)
    }
    return
  }

  const target = getHeroTarget()
  const final = getPhase() === Phase.Final
  if (onJob && workConsole(bot, target, elapsed, now)) return
  if (target) {
    const dist = distance2d(bot.nav.x, bot.nav.z, target.position.x, target.position.z)
    const sees = hasLineOfSight(bot.nav.x, bot.nav.z, target.position.x, target.position.z)
    // In the final nobody wins by hiding: the allies go for the boss. In the hunt they fight what comes close.
    if (final || (sees && dist <= BOT_ENGAGE_RANGE)) {
      if (!sees || dist > bot.keepDistance + 1) {
        walkingStuck(bot, final ? 'the boss' : 'the mimic in sight', target.position.x, target.position.z, now)
        bot.nav.follow(target.position.x, target.position.z, BOT_SPEED, elapsed)
      } else if (dist < bot.keepDistance - 1) {
        // Back off, away from the target, short of the walls.
        const awayX = (bot.nav.x - target.position.x) / (dist || 1)
        const awayZ = (bot.nav.z - target.position.z) / (dist || 1)
        const free = freeDistance(bot.nav.x, bot.nav.z, awayX, awayZ, BOT_SPEED * elapsed)
        bot.nav.place(bot.nav.x + awayX * free, bot.nav.z + awayZ * free)
      }
      if (sees) {
        tryStun(bot, target, now)
        attack(bot, target, now)
      }
      return
    }
  }

  // Otherwise it lives its own hunt: hunting the mimic or patrolling (founder, 22 Nov).
  liveActivity(bot, target, elapsed, now)
}

// Where an ally stands at a console: beside the zone's centre, on its own side, so it does not stand in the player.
function consoleStand(consoleId: number, slot: number): { x: number; z: number; consoleX: number; consoleZ: number } | null {
  const station = CONSOLE_AIDS.find((s) => s.id === consoleId)
  const spot = station ? CONSOLE_SPOTS.find((s) => s.name === station.name) : undefined
  if (!spot) return null
  const faceX = spot.zone.x - spot.x
  const faceZ = spot.zone.z - spot.z
  const length = Math.sqrt(faceX * faceX + faceZ * faceZ) || 1
  const side = slot % 2 === 0 ? 1 : -1
  const stand = openSpotNear(spot.zone.x, spot.zone.z, (-faceZ / length) * side, (faceX / length) * side, 1.3)
  return { x: stand.x, z: stand.z, consoleX: spot.x, consoleZ: spot.z }
}

function scheduleConsoleJob(now: number, wait: number[]): void {
  S.nextConsoleJobAt = now + wait[0] + Math.random() * (wait[1] - wait[0])
}

function endConsoleJob(now: number, why: string): void {
  if (!S.consoleJob) return
  botLeaveConsole(S.consoleJob.bot)
  const bot = S.bots.get(S.consoleJob.bot)
  if (bot) bot.consoleId = -1
  log(`${S.consoleJob.bot} leaves the console: ${why}`)
  const final = getPhase() === Phase.Final
  if (final) S.lastFinalWorker = S.consoleJob.bot
  S.consoleJob = null
  if (final) S.nextConsoleJobAt = now + BOT_CONSOLE.finalDrawEveryMs
  else scheduleConsoleJob(now, BOT_CONSOLE.againWaitMs)
}

function threatened(bot: Bot, target: { position: Vector3 } | null): boolean {
  return (
    target !== null &&
    distance2d(bot.nav.x, bot.nav.z, target.position.x, target.position.z) <= BOT_ENGAGE_RANGE &&
    hasLineOfSight(bot.nav.x, bot.nav.z, target.position.x, target.position.z)
  )
}

// In the final: the boss within BOT_CONSOLE.finalLeaveRange and in sight, so the ally at a console fights instead.
function bossClose(bot: Bot, target: { position: Vector3 } | null): boolean {
  return (
    target !== null &&
    distance2d(bot.nav.x, bot.nav.z, target.position.x, target.position.z) <= BOT_CONSOLE.finalLeaveRange &&
    hasLineOfSight(bot.nav.x, bot.nav.z, target.position.x, target.position.z)
  )
}

// The console job (founder, 21 Nov): one ally at most, on a console no player works, after a fairly random wait. In
// the hunt the job ends when the mimic comes close; in the final (founder, 22 Nov) it goes to the console farthest
// from the boss, ends when the boss comes close or hits the ally, and the next job goes to another ally. It also ends when a player comes to the console, the console is done or
// the ally is hit off it, or the ally falls.
function updateConsoleJob(now: number, revivers: Map<string, string>, target: { position: Vector3 } | null): void {
  if (S.consoleJob) {
    const bot = S.bots.get(S.consoleJob.bot)
    const joined = bot !== undefined && botConsoleOf(bot.address) === S.consoleJob.consoleId
    if (!bot || !isActiveHero(bot.address)) endConsoleJob(now, 'down or gone')
    else if (!isConsoleWorkable(S.consoleJob.consoleId)) endConsoleJob(now, 'console done')
    else if (hasPlayerAt(S.consoleJob.consoleId)) endConsoleJob(now, 'a player took it')
    else if (bot.consoleId === S.consoleJob.consoleId && bot.nextPanelAt > 0 && !joined) endConsoleJob(now, 'off the console, done or hit')
    return
  }
  if (now < S.nextConsoleJobAt) return
  const final = getPhase() === Phase.Final
  // The final's regular draw (founder, 22 Nov): an ally goes to a console, or they all keep fighting until the next.
  if (final && Math.random() >= BOT_CONSOLE.finalJobChance) {
    log('console draw: the allies keep fighting')
    S.nextConsoleJobAt = now + BOT_CONSOLE.finalDrawEveryMs
    return
  }
  const free = Array.from(S.bots.values()).filter((bot) => isActiveHero(bot.address) && !revivers.has(bot.address))
  // In the final the boss is always close (the allies go for it): only the hunt keeps the threatened ones away.
  const candidates = final
    ? free.filter((bot) => bot.address !== S.lastFinalWorker || free.length === 1)
    : free.filter((bot) => !threatened(bot, target))
  let best: { bot: Bot; consoleId: number; dist: number } | null = null
  const stations = consolesForBot()
  if (final) {
    // The console farthest from the boss by its path (founder, 22 Nov), to the ally nearest to it.
    const boss = target ? new Navigator(target.position.x, target.position.z) : null
    let station: { id: number; x: number; z: number } | null = null
    let farthest = -1
    for (const s of stations) {
      const dist = boss ? boss.pathDistance(s.x, s.z) : 0
      if (dist > farthest) {
        farthest = dist
        station = s
      }
    }
    for (const bot of station ? candidates : []) {
      const dist = bot.nav.pathDistance(station!.x, station!.z)
      if (!best || dist < best.dist) best = { bot, consoleId: station!.id, dist }
    }
  }
  for (const station of final ? [] : stations) {
    for (const bot of candidates) {
      // A console already started counts as nearer: finishing beats starting.
      const dist = bot.nav.pathDistance(station.x, station.z) * (station.started ? 0.6 : 1)
      if (!best || dist < best.dist) best = { bot, consoleId: station.id, dist }
    }
  }
  if (!best) {
    S.nextConsoleJobAt = now + 3000
    return
  }
  S.consoleJob = { bot: best.bot.address, consoleId: best.consoleId }
  best.bot.consoleId = best.consoleId
  best.bot.nextPanelAt = 0
  log(`${best.bot.address} goes to work console ${best.consoleId}`)
}

// The console job's ally: it walks to the console and works it, a panel every CONSOLE.botPanelMs, pressing its
// buttons. False when the mimic comes close in the hunt, or the boss in the final: it goes back to fighting and the
// job ends.
function workConsole(bot: Bot, target: { position: Vector3 } | null, elapsed: number, now: number): boolean {
  const final = getPhase() === Phase.Final
  const stand = consoleStand(bot.consoleId, bot.slot)
  if (!stand) return false
  // In the final the ally leaves the fight around the boss to go: the boss counts as close only once it reaches the
  // console (founder's round of 22 Nov, 02:03: every job ended the second it began, so no purge at all).
  const atConsole = distance2d(bot.nav.x, bot.nav.z, stand.x, stand.z) <= BOT_CONSOLE.finalGuardRange
  if (final ? atConsole && bossClose(bot, target) : threatened(bot, target)) {
    endConsoleJob(now, final ? 'the boss is close' : 'the mimic is close')
    return false
  }
  if (distance2d(bot.nav.x, bot.nav.z, stand.x, stand.z) > 0.6) {
    if (walkingStuck(bot, `console ${bot.consoleId}`, stand.x, stand.z, now)) {
      endConsoleJob(now, 'stuck on the way')
      return false
    }
    bot.nav.follow(stand.x, stand.z, BOT_SPEED, elapsed)
    return true
  }
  if (bot.nextPanelAt === 0) {
    if (!botJoinConsole(bot.address, bot.consoleId)) {
      endConsoleJob(now, 'no place')
      return false
    }
    bot.nextPanelAt = now + CONSOLE.botPanelMs
  }
  if (now >= bot.nextPanelAt) {
    bot.nextPanelAt = now + CONSOLE.botPanelMs
    botWorkPanel(bot.address, bot.consoleId)
  }
  if (now >= bot.nextWorkEmoteAt) {
    bot.nextWorkEmoteAt = now + BOT_CONSOLE.workEmoteMs
    playEmote(bot, BOT_CONSOLE.emote)
  }
  return true
}

// The allies' bodies glide (founder, 23 Nov: "je suis sûr d'avoir vu un bot traverser un mur", in the ring and in a
// gallery; the server's own steps never crossed one, a tripwire checked it). The Explorer walks an AvatarShape toward
// its latest position at about 4 to 5.7 m/s, less at higher frame rates, while the allies run at BOT_SPEED (7.5): the
// shown body fell behind and caught up in a straight line, through the curved walls (npcs skill, AvatarShape
// locomotion). A position Tween stops that walk: each straight line the server moves an ally along is played as one
// Tween at the ally's own speed, so the body follows the same wall-free lines. A new Tween starts when the line or the
// speed changes; one still running when the ally stops is cut, and the body walks the last few centimetres.
function stopGlide(bot: Bot): void {
  if (!bot.glide) return
  bot.glide = null
  Tween.deleteFrom(bot.body)
}

function glide(bot: Bot, elapsed: number, now: number): void {
  const stepped = Math.hypot(bot.nav.x - bot.shownX, bot.nav.z - bot.shownZ)
  const speed = stepped / Math.max(0.001, elapsed)
  const toX = bot.nav.aiming ? bot.nav.aimX : bot.nav.x
  const toZ = bot.nav.aiming ? bot.nav.aimZ : bot.nav.z
  const current = bot.glide
  if (current && Math.hypot(current.toX - toX, current.toZ - toZ) < 0.05 && Math.abs(current.speed - speed) < 0.6 && now < current.endsAt + 150) return
  const length = Math.hypot(toX - bot.shownX, toZ - bot.shownZ)
  if (length < 0.01 || speed < 0.1) return
  const ms = (length / speed) * 1000
  Tween.createOrReplace(bot.body, {
    mode: Tween.Mode.Move({
      start: toScene(Vector3.create(bot.shownX, floorHeight(bot.shownX, bot.shownZ), bot.shownZ)),
      end: toScene(Vector3.create(toX, floorHeight(toX, toZ), toZ))
    }),
    duration: ms,
    easingFunction: EasingFunction.EF_LINEAR
  })
  bot.glide = { toX, toZ, speed, endsAt: now + ms }
}

// Faces what it looks at (the target in sight, the ally it revives), else the way it walks.
function showBody(bot: Bot, lookAt: { x: number; z: number } | null, elapsed: number, now: number): void {
  const moveX = bot.nav.x - bot.shownX
  const moveZ = bot.nav.z - bot.shownZ
  const moved = Math.abs(moveX) > 0.01 || Math.abs(moveZ) > 0.01
  let yaw = bot.shownYaw
  const faceX = lookAt ? lookAt.x - bot.nav.x : moveX
  const faceZ = lookAt ? lookAt.z - bot.nav.z : moveZ
  if (faceX * faceX + faceZ * faceZ > 0.0001) yaw = (Math.atan2(faceX, faceZ) * 180) / Math.PI
  const turned = Math.abs(((yaw - bot.shownYaw + 540) % 360) - 180) > 8
  if (moved) glide(bot, elapsed, now)
  else if (bot.glide && now < bot.glide.endsAt - 50) stopGlide(bot)
  if (!moved && !turned) return
  // A tripwire (founder, 23 Nov: "je suis sûr d'avoir vu un bot traverser un mur"; 7,992 simulated walks found none):
  // a step that passes through a wall is written to the log with where it went and why, at most once a second a bot.
  if (moved && !hasLineOfSight(bot.shownX, bot.shownZ, bot.nav.x, bot.nav.z) && Date.now() - bot.wallNotedAt > 1000) {
    bot.wallNotedAt = Date.now()
    log(`${bot.address} stepped through a wall from (${bot.shownX.toFixed(1)}, ${bot.shownZ.toFixed(1)}) to (${bot.nav.x.toFixed(1)}, ${bot.nav.z.toFixed(1)}), route ${bot.nav.routeKey || 'none'}`)
  }
  const transform = Transform.getMutable(bot.body)
  transform.position = toScene(Vector3.create(bot.nav.x, floorHeight(bot.nav.x, bot.nav.z), bot.nav.z))
  transform.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
  bot.shownX = bot.nav.x
  bot.shownZ = bot.nav.z
  bot.shownYaw = yaw
}

export function botSystem(dt: number): void {
  const phase = getPhase()
  if (S.possessedBodies.length > 0) removeRevealedBodies(Date.now())
  if (S.bots.size === 0 || (phase !== Phase.Hunt && phase !== Phase.Final)) return
  const now = Date.now()
  const live = new Set(getLiveAttacks().map((attack) => attack.id))
  for (const bot of S.bots.values()) {
    forgetGoneAttacks(bot, live)
    const state = getPlayerState(bot.address)
    if (state && !state.downed && !state.dead) resolveAttacks(bot, now)
  }

  S.stepTimer += dt
  if (S.stepTimer * 1000 < BOT_STEP_MS) return
  const elapsed = S.stepTimer
  S.stepTimer = 0

  const revivers = assignRevivers()
  const target = getHeroTarget()
  updateConsoleJob(now, revivers, target)
  for (const bot of Array.from(S.bots.values())) {
    const state = getPlayerState(bot.address)
    // A dead ally leaves the fight: its body goes.
    if (state?.dead) {
      if (AvatarShape.has(bot.body)) engine.removeEntity(bot.body)
      continue
    }
    if (!state) continue
    if (state.downed) {
      // Down: it sits on the floor until revived (a built-in emote that loops on an NPC, DOWNED_POSE.seated).
      if (!bot.lying) {
        bot.lying = true
        bot.lyingSince = now
        bot.sitReplays = 0
        playEmote(bot, DOWNED_POSE.seated)
      } else if (bot.sitReplays < DOWNED_POSE.npcReplayMs.length && now - bot.lyingSince >= DOWNED_POSE.npcReplayMs[bot.sitReplays]) {
        bot.sitReplays += 1
        playEmote(bot, DOWNED_POSE.seated)
      }
      continue
    }
    if (bot.lying) {
      bot.lying = false
      playEmote(bot, BOT_STAND_UP.emote)
      bot.standUntil = now + BOT_STAND_UP.holdMs
    }
    if (now < bot.standUntil) continue
    const reviveTarget = revivers.get(bot.address)
    step(bot, reviveTarget, elapsed, now)
    let lookAt: { x: number; z: number } | null = reviveTarget ? getServerPlayerPosition(reviveTarget) : null
    const atConsole = botConsoleOf(bot.address) >= 0 ? consoleStand(bot.consoleId, bot.slot) : null
    if (!lookAt && atConsole) lookAt = { x: atConsole.consoleX, z: atConsole.consoleZ }
    if (!lookAt && target && hasLineOfSight(bot.nav.x, bot.nav.z, target.position.x, target.position.z)) {
      if (distance2d(bot.nav.x, bot.nav.z, target.position.x, target.position.z) <= BOT_ENGAGE_RANGE) lookAt = target.position
    }
    if (now >= bot.jumpUntil) showBody(bot, lookAt, elapsed, now)
  }
}
