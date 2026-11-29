import { engine, Schemas } from '@dcl/sdk/ecs'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'

// Synced components written only by the Multiplayer Server (docs: networking/authoritative-servers).
// Defined at module scope so they exist before the engine seals (static import from index.ts).
// Split by change rate: each change sends the whole component over the network.

export const MatchState = engine.defineComponent('bossfight:MatchState', {
  phase: Schemas.Int,
  round: Schemas.Int,
  bossAddress: Schemas.String,
  // Result enum of config.ts
  result: Schemas.Int,
  // The last hero standing in the final, empty otherwise
  lastHero: Schemas.String,
  // Seconds the team took to kill the hunt mimic, 0 when it was not killed
  teamTime: Schemas.Int,
  // The boss went berserk at 0 on the final clock; the clock then counts the berserk down
  berserk: Schemas.Boolean,
  // How the round ended, for the end screen (for example "Time over: the heroes had more health left")
  endReason: Schemas.String
})

// Changes once per second, kept apart from the match state.
export const MatchClock = engine.defineComponent('bossfight:MatchClock', {
  secondsLeft: Schemas.Int,
  // The cargo hold's damage boost (SUPPLY) is on, to the end of the round
  boosted: Schemas.Boolean
})

// One entity per player (and per computer-controlled hero), auto network id; readers match on `address`.
export const PlayerState = engine.defineComponent('bossfight:PlayerState', {
  address: Schemas.String,
  classId: Schemas.Int,
  health: Schemas.Int,
  maxHealth: Schemas.Int,
  downed: Schemas.Boolean,
  dead: Schemas.Boolean,
  // 0 to 100 while someone revives this player
  revive: Schemas.Int,
  // Seconds left before a downed player dies
  bleedOut: Schemas.Int,
  shielded: Schemas.Boolean,
  infection: Schemas.Int,
  isBot: Schemas.Boolean,
  // Revives left before the next down kills (Left 4 Dead's rule)
  revivesLeft: Schemas.Int,
  // Was the boss last match: a lower chance in this match's draw
  lastBoss: Schemas.Boolean
})

export const DrawResult = engine.defineComponent('bossfight:DrawResult', {
  seq: Schemas.Int,
  winner: Schemas.String,
  roll: Schemas.Int,
  totalWeight: Schemas.Int,
  addresses: Schemas.Array(Schemas.String),
  weights: Schemas.Array(Schemas.Int)
})

export const ServerHeartbeat = engine.defineComponent('bossfight:Heartbeat', {
  beat: Schemas.Int64
})

// The computer mimic (the hunt), and the possessed player's health in the final.
// Its Transform is synced too; clients smooth it for display.
export const MimicState = engine.defineComponent('bossfight:MimicState', {
  mode: Schemas.Int,
  health: Schemas.Int,
  maxHealth: Schemas.Int,
  // MimicAction and AttackKind of config.ts: what the body shows
  action: Schemas.Int,
  actionKind: Schemas.Int,
  huntMode: Schemas.Int,
  target: Schemas.String,
  // Body scale: always 1 since the final form was dropped (20 Nov); kept so the synced schema stays the same
  scale: Schemas.Float,
  // Out of breath: its stamina ran out and it walks until it recovers
  tired: Schemas.Boolean,
  // Caught in a Shooter's trap: slowed for a few seconds
  slowed: Schemas.Boolean,
  // Rushing at its host at the start of the switch (SWITCH_RUSH): magenta, untouchable
  rushing: Schemas.Boolean
})

// One per console (fixed network ids). Progress 0 to 100.
export const ConsoleState = engine.defineComponent('bossfight:ConsoleState', {
  consoleId: Schemas.Int,
  progress: Schemas.Int,
  done: Schemas.Boolean,
  workers: Schemas.Int,
  // The aid it gives this round (AidKind), drawn at the round's start
  aid: Schemas.Int,
  // The micro-game it plays this round (ConsoleGameKind), drawn with the aid
  game: Schemas.Int,
  // It has purged in this final, and cannot be worked again
  purged: Schemas.Boolean
})

// A fragment lying on the floor; its Transform is synced too.
export const Fragment = engine.defineComponent('bossfight:Fragment', {
  fragmentId: Schemas.Int
})

// A Shooter's trap on the floor; its Transform is synced too.
export const Trap = engine.defineComponent('bossfight:Trap', {
  trapId: Schemas.Int,
  owner: Schemas.String
})

// A small mimic the boss summoned (server/minions.ts); its Transform is synced too.
export const Minion = engine.defineComponent('bossfight:Minion', {
  minionId: Schemas.Int,
  health: Schemas.Int,
  maxHealth: Schemas.Int
})

// A computer-controlled hero's body; its Transform and AvatarShape are synced too.
export const BotBody = engine.defineComponent('bossfight:BotBody', {
  address: Schemas.String
})

// Best team times, persisted by the server in Storage.
export const Leaderboard = engine.defineComponent('bossfight:Leaderboard', {
  names: Schemas.Array(Schemas.String),
  seconds: Schemas.Array(Schemas.Int),
  latestIndex: Schemas.Int
})

// Tags the server entity that carries the synced AvatarAttach of the boss player.
export const BossRig = engine.defineComponent('bossfight:BossRig', {
  address: Schemas.String
})

// Which ship a synced entity belongs to (ship-layout.ts, SHIP_COUNT): every entity of a match carries it, and each
// client reads only its own ship's (client/ship-space.ts, shipEntities). A player's ship is their PlayerState's.
export const ShipTag = engine.defineComponent('bossfight:ShipTag', {
  ship: Schemas.Int
})

// Server only: reject any client write to the synced game state.
export function protectSyncedComponents(): void {
  const fromServer = (value: { senderAddress: string }) => value.senderAddress === AUTH_SERVER_PEER_ID
  MatchState.validateBeforeChange(fromServer)
  MatchClock.validateBeforeChange(fromServer)
  PlayerState.validateBeforeChange(fromServer)
  DrawResult.validateBeforeChange(fromServer)
  ServerHeartbeat.validateBeforeChange(fromServer)
  MimicState.validateBeforeChange(fromServer)
  ConsoleState.validateBeforeChange(fromServer)
  Fragment.validateBeforeChange(fromServer)
  Trap.validateBeforeChange(fromServer)
  BotBody.validateBeforeChange(fromServer)
  Leaderboard.validateBeforeChange(fromServer)
  BossRig.validateBeforeChange(fromServer)
  ShipTag.validateBeforeChange(fromServer)
}
