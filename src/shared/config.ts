import { Vector3 } from '@dcl/sdk/math'
import { CONSOLE_SPOTS, REACTOR, REACTOR_TURRET_SPOTS, SHIP_PLAN, SHIP_SIZE, TURRET_SPOTS } from './ship-layout'

// Design v3 (docs/state.md, accepted 18 Nov 2026). Every tuning number of the game lives here.

export const ARENA_SIZE = SHIP_SIZE
export const ARENA_CENTER = Vector3.create(SHIP_SIZE / 2, 0, SHIP_SIZE / 2)
// Keep areas and cameras strictly inside the scene bounds.
export const BOUNDS_MARGIN = 0.5

// The loop: the launch countdown (0:05 from the first crossing of the airlock), 0:05 entrance, 1:45 hunt, up to 0:10
// switch (the rush, then 0:03 of possession), 1:45 final, then the berserk until one side falls (no time-out since
// 25 Nov, match.ts), then the end screen (25 s). The jam's 5 minutes are for a successful run, welcome and end
// included; a longer one is fine (the jam team, quoted by the founder on 25 Nov).
// The match is launched by the airlock (founder, 23 Nov: "le sas comme bouton c'est bien", against a start 30 s after
// the first class pick, which went off before friends who join minutes apart could arrive): when a player with a
// class steps through it into the ship, the countdown (Phase.ClassChoice) runs LAUNCH_SECONDS, then the entrance.
// Whoever has no class by then gets one at random and is moved aboard with the others.
export const LAUNCH_SECONDS = 5
// 8 s since 27 Nov (it was 5): the entrance is a cutscene of four shots (ENTRANCE_SHOT).
export const ENTRANCE_SECONDS = 8
export const HUNT_SECONDS = 105
// 4.6 s since 30 Nov (it was 3: 2.6 s of possession, then 0.4 s on the new boss; founder: "la fin de la cutscene de
// possession doit être plus dramatique car des fois on comprend même pas que le joueur est devenu le boss, ça passe
// trop vite, alors que c'est justement notre moment le plus différenciateur"): two seconds on the boss that stands
// in the host's place (POSSESSION_FX.reveal).
export const SWITCH_SECONDS = 4.6
// The switch begins with the rush (founder, 21 Nov: no teleport, the mimic goes for its host wherever it is): the drawn
// host is known at once, the hunt's mimic turns the mimic's red, stops attacking, takes no damage and runs at the host
// along the corridors, fast enough to arrive within maxSeconds from anywhere (at least minSpeed m/s); within
// contactRange it enters the host and the possession shot (SWITCH_SECONDS) plays there. Slower since 23 Nov (was 4 s
// and 20 m/s; founder: "qu'il court un petit peu moins vite car on n'a pas le temps de comprendre"), and filmed
// (RUSH_CAMERA).
// A little faster since 26 Nov (founder: "augmente un petit peu la vitesse du mimic quand il est en mode rouge pour
// rejoindre le perso qu'il va contrôler"; it was 6 s and 12 m/s): about a sixth more.
export const SWITCH_RUSH = { maxSeconds: 5.2, minSpeed: 14, contactRange: 1.4 }
// The rush's camera (rush-camera.ts): behind the mimic, `back` metres on the side away from its host and `up` above
// it, looking at its body; it follows at `follow` per second.
export const RUSH_CAMERA = { back: 6, up: 3.2, lookUp: 1.4, follow: 4, fov: 62, enterSeconds: 0.5 }
export const FINAL_SECONDS = 105
export const END_SECONDS = 25

export enum Phase {
  Lobby = 0,
  ClassChoice = 1,
  Entrance = 2,
  Hunt = 3,
  Switch = 5,
  Final = 6,
  End = 7
}

export const PHASE_TITLES: Record<number, string> = {
  [Phase.Lobby]: 'Lobby',
  [Phase.ClassChoice]: 'Choose your class',
  [Phase.Entrance]: 'Something wakes up',
  [Phase.Hunt]: 'The hunt',
  [Phase.Switch]: 'Possession',
  [Phase.Final]: 'Final',
  [Phase.End]: 'Fight over'
}

// Match results.
export enum Result {
  None = 0,
  Heroes = 1,
  Mimic = 2
}

// Weighted draw among living players: every player keeps a base chance, infection adds to it (page 1).
export const BASE_DRAW_WEIGHT = 10
export const INFECTION_MAX = 100
// Chance carries over (Forsaken's Malice, reset after being the Killer): the boss of the last match draws with this
// share of their weight in the next one.
export const LAST_BOSS_DRAW_FACTOR = 0.4

// Always three heroes (Left 4 Dead's rule): computer-controlled allies fill the empty seats from the hunt on.
export const HERO_TEAM_SIZE = 3
// A match takes this many players at most, one of them the boss of its final against three heroes (founder, 25 Nov:
// one match of four per ship, several ships in the scene, ship-layout.ts SHIP_COUNT; Dead by Daylight's 1 against 4).
// Anyone else sent to a ship watches its match and plays its next one.
export const MATCH_MAX_PLAYERS = 4
// The server's load test (founder, 25 Nov: "mesure pour voir si on peut passer à 3 ou 4 vaisseaux"): when true,
// every ship plays match after match with computer allies alone, no player needed, and the server logs its load
// every 10 s (server.ts, loadSystem). Never true in a deployed scene.
export const LOAD_TEST = false
// A hero revived this many times dies on the next down (Left 4 Dead's rule), in the hunt and in the final.
export const REVIVES_BEFORE_DEATH = 2

export const HEARTBEAT_INTERVAL_SECONDS = 2
export const HEARTBEAT_TIMEOUT_SECONDS = 6

// Fixed network ids for server-owned singletons. Per-player entities get auto ids.
export enum SyncId {
  MatchState = 1,
  MatchClock = 2,
  DrawResult = 3,
  Heartbeat = 4,
  BossRig = 5,
  Mimic = 6,
  ConsoleWest = 7,
  ConsoleNorth = 8,
  ConsoleEast = 9,
  Leaderboard = 10
}

// Names of composite entities the code looks up (written by tools/ship/generate-ship.mjs).
export const SHIP_NAMES = {
  classCapsule: (className: string) => `Ship/Class capsules/${className} capsule`,
  shell: 'Ship/Shell'
}
// The ring of light at the top of the lobby's dome, two nodes of the shell (tools/ship/round/build-polar-shell.py): it
// casts no shadow (founder, 24 Nov: "je veux pas son ombre portée", the ring itself stays).
export const LOBBY_CROWN_NODES = ['LobbyCrownRing', 'LobbyCrownTrim']
// The Parasite's growths on the walls and pillars, one node of the shell: its matter is replaced in the game
// (class-pads.ts) by the Parasite's own (mimic-visual.ts, parasiteMatter).
export const GROWTHS_NODE = 'Mimic growths'

// The mimic (page 2).
export enum MimicMode {
  None = 0,
  Computer = 1,
  Possessed = 2
}

export enum AttackKind {
  Slam = 1, // a lit line in front of it: step aside
  Spin = 2, // a ring at leg height: jump
  Dash = 3 // a marked trail: leave the trail
}

// What the mimic's body is doing, for the clients' animation: a visible wind-up, the strike, a recovery.
export enum MimicAction {
  Idle = 0,
  Windup = 1,
  Strike = 2,
  Recovery = 3,
  Stunned = 4
}

export enum HuntMode {
  Patrol = 0,
  Chase = 1,
  Search = 2
}

export const MIMIC_HOME = Vector3.create(REACTOR.x, 0.42, REACTOR.z)
// The creature's name as players read it (founder, 28 Nov: "il me semble qu'un mimic est un polymorphe pas un
// contrôleur ou un parasite"; a mimic, since the Monster Manual of 1977, takes the shape of objects, and so does
// Prey's; ours never imitates anything, it takes a hero's body; "je trouve que parasite est bien"). Every text on
// screen takes the name from here; the code's own word stays mimic.
export const CREATURE = { name: 'parasite', title: 'Parasite', upper: 'PARASITE', plural: 'parasites' }
// Movement on Forsaken's model (founder, 18 Nov 2026; Forsaken wiki, page Statistics, revision of 9 Oct 2026):
// survivors outwalk the killer, the killer outsprints them, and sprinting costs stamina. Forsaken's ratios
// (killer walk about 0.75 of a survivor's, killer sprint 28 against 26) applied to the avatar's client defaults,
// jog 8 m/s and run 10 m/s (player-avatar skill, AvatarLocomotionSettings).
export const MIMIC = {
  // One health bar for the whole round (founder, 20 Nov: "beaucoup plus de vie... qu'une barre de vie pour toutes
  // les phases"): this much per hero of the team (computer allies included), carried by its host into the final.
  // 3100 since 23 Nov, with MIMIC_DEFENSE (the reasoning there). Earlier that night: 1300, 1000, then 600; at 600 a
  // test lost 57% of the bar in the hunt and the boss fell in 53 s of the final.
  healthPerHero: 3100,
  // Walking: patrol, and chasing while out of breath.
  patrolSpeed: 6,
  // Sprinting, while its stamina lasts.
  chaseSpeed: 10.8,
  sightRange: 15,
  // After losing sight it keeps tracking the target through the corridors for this long.
  trackMs: 5000,
  searchMs: 3000,
  rerouteMs: 500,
  syncEveryMs: 100,
  // Body radius for hits, and how close it stands to its target instead of overlapping it.
  radius: 1.2,
  standOff: 1.4,
  // Pause between two moves.
  attackGapMs: 900,
  recoveryMs: 900,
  stunMs: 2500,
  // Damage it takes while stunned: the window for heavy hits (page 2).
  stunnedDamageFactor: 2
}

// The hunt mimic's moves: small and fast. Ranges in metres.
// Wind-ups are long enough to react: step aside, jump, or land the Bulwark's charge (350 ms) before the strike.
export const HUNT_MOVES = {
  slam: { reach: 4.5, width: 2.4, windupMs: 850, damage: 22 },
  spin: { radius: 3.4, windupMs: 750, damage: 16 },
  // The gap closer against a hero running away: the trail is long enough to reach them unless they step aside.
  dash: { minDistance: 2.5, length: 13, width: 2.4, windupMs: 700, travelMs: 400, damage: 20 }
}

// Stamina (Forsaken wiki, page Statistics): survivors 100, -10 a second while sprinting, +20 a second otherwise;
// killers 110, -9.5 and +21; emptying the bar costs a 2 s exhaustion before it refills. In the lobby it is
// unlimited. Sprinting comes back once the bar is at resumeAt again, so an empty bar does not flicker.
export const STAMINA = {
  hero: { max: 100, drainPerSecond: 10, regenPerSecond: 20 },
  mimic: { max: 110, drainPerSecond: 9.5, regenPerSecond: 21 },
  exhaustMs: 2000,
  resumeAt: 15,
  // The computer mimic waits for this much before sprinting again after emptying its bar (short bursts).
  mimicResumeAt: 40
}

// The boss of the final when the solo draw takes a computer ally (founder, 20 Nov: the mimic never stays itself; a
// lone player draws against their computer allies). The computer plays it in the ally's place, bigger and harder
// than in the hunt, with what the hunt left of the mimic's one health bar (MIMIC.healthPerHero); it bursts out of the
// ally at the possession's reveal (POSSESSION_FX), as a possessed player's mimic does (mimic.ts). The replacement
// ally takes the same class under a new name.
export const COMPUTER_BOSS = { scale: 2, speedFactor: 1.05, damageFactor: 1.4, reachFactor: 1.5 }

// The small mimics the boss summons in the final (founder, 20 Nov: "il peut aller à la salle du centre et invoquer
// plusieurs petits mimics indépendants avec peu de vie"). Standing in the reactor room, the boss (key 1, or the
// computer boss on its own) brings out `count` of them, firstAfterMs into the final and then every cooldownMs, never
// more than maxAlive at once. Each chases the nearest standing hero at `speed` (m/s) and bites for `damage` every
// biteEveryMs within biteRange (m). `scale` is their size against the mimic's; `radius` their body for hits (m).
// Test of 20 Nov (a computer boss, an idle player): 4 of them biting 8 every 1.2 s downed an ally in 4 s and none
// died, so the bites went down to 5 every 1.5 s, and the computer allies hit them at full strength. Their size: a
// little smaller than the hunt's mimic (founder, 20 Nov: "de la même taille... ou un tout petit peu plus petit"), so
// their body for hits is the mimic's radius (1.2 m) at that scale.
export const MINIONS = {
  count: 4,
  maxAlive: 6,
  firstAfterMs: 10000,
  cooldownMs: 30000,
  // 120 health since 23 Nov (was 40; founder: "et les bébés mimics aussi"): the allies hit like players now and the
  // turrets 25 a shot, a small mimic fell in two turret shots and the swarm no longer frightened. Bites back to 5 on
  // 24 Nov (were 8 for a day; founder: "remets l'attaque des bébés mimics à 5").
  health: 120,
  damage: 5,
  biteEveryMs: 1500,
  biteRange: 2.2,
  speed: 5.5,
  scale: 0.85,
  radius: 1.0,
  spawnRing: 2.6,
  stepMs: 200,
  // The swarm (founder, 23 Nov: "souvent ils se tiennent au même endroit... l'effet swarm est super"): each one stands
  // on a ring this far from its hero, inside its bite range, and two keep at least `spacing` apart (their bodies are
  // about 1.7 m across at this scale).
  slotRadius: 1.7,
  spacing: 1.6
}

// Health and death (page 1): a downed hero dies if nobody revives them in time. Any hero revives by staying
// close for holdMs; the Medic's F revives at once.
export const BLEED_OUT_MS = 20000
// A hero off the floor by more than airMargin does not revive (founder, 26 Nov: "il faudrait que le revive se stoppe
// si on est pas au sol, comme ça quand on saute ça continue pas le revive des autres"): the bar waits, and goes on
// when they land. The margin is the one a jump over the spin is read with (telegraphs.ts).
export const REVIVE = { range: 2.5, holdMs: 4000, healthRatio: 0.5, airMargin: 0.3 }
// The ring drawn around a downed hero (revive-rings.ts): its edge shows the reach above, its disc the progress.
export const REVIVE_RING = { height: 0.05, thickness: 0.02, edgeColor: { r: 1, g: 0.3, b: 0.25 }, fillColor: { r: 0.35, g: 1, b: 0.5 } }

// Hero weapons on click (page 3). Damage per hit; range from the avatar to the target.
// The Bulwark's combo (founder, 24 Nov: "que le bulwark puisse faire des combos au lieu de taper en boucle avec la
// même attaque"): baton hits landed less than windowMs apart chain into a swing, a jab and a heavy two-handed blow,
// each a share of the baton's damage (the three: 1.17 on average, a little more than three plain swings); a pause
// or a miss starts the chain again. The server counts the hits (combat.ts), the client plays the moves.
// The last blow sweeps (founder, 26 Nov: "ce serait bien que le bulwark ait une attaque AoE, soit la charge soit le
// dernier coup du combo"): besides its target, every other body within `sweep` metres of the Bulwark and in sight
// takes the same blow (the small mimics of the final around it, and the boss when the blow was aimed at one of them).
// The blow and not the charge: the charge is kept for the mimic's wind-up (ABILITIES.charge), a second use would
// spend it before its moment. A ring of the Bulwark's blue runs out to that reach (bulwark-fx.ts), at every last
// move of the chain, in the hunt and in the air too (founder, the same day: "il faut que pendant la chasse il ait
// son visuel de zone au dernier coup quand même, comme ça il sait qu'il a ça au moment venu").
// That last blow lands `heavyLandsMs` after its click, its damage, its sweep and its ring together (founder, 27 Nov:
// "le visuel et l'attaque AoE du bulwark elle est pas au moment de la frappe visuellement mais au début de
// l'attaque, c'est pas cohérent"; the ring came 0.22 s in and the damage at the click). Measured on the Explorer's
// own clip of the two-handed swing (unity-explorer, EmbeddedEmotes/.../Swing_DoubleHanded.glb, 1.5 s): the hands
// reach their highest at 0.50 s, come down between 0.53 and 0.60 s and stop at 0.63 s. The two first moves stay at
// the click: their clips strike 0.23 s in.
export const BATON_COMBO = { windowMs: 1100, factors: [0.85, 1, 1.65], sweep: 3.5, heavyLandsMs: 600 }

export const WEAPONS = {
  // Bulwark: an electric baton in melee.
  // Reach 4.2 since 26 Nov (founder: "je pense qu'il devrait avoir un peu plus de portée"; was 3.5), with the shock
  // maul's own length (weapons-view.ts).
  baton: { damage: 12, range: 4.2, cooldownMs: 600 },
  // Shooter: a gun aimed over the shoulder; the shot follows the camera ray. A faster rate since 24 Nov (founder:
  // "augmenter la cadence de tir du shooter"; was 300 ms and 9), each round lighter so its damage a second stays 30.
  gun: { damage: 6, range: 40, cooldownMs: 200 },
  // Medic: a small pistol.
  pistol: { damage: 5, range: 20, cooldownMs: 450 }
}

// Hero abilities on E and F (page 3).
export const ABILITIES = {
  // Bulwark E, the charge (reworked 26 Nov; founder: "c'est difficilement jouable, des fois ça fonctionne pas et on
  // sait pas pourquoi... je crois que c'est l'attaque la moins plaisante du jeu, que font les références ?"). It
  // stunned only a mimic found in a wind-up at the moment the charge landed, 0.35 s after the press: a window of a
  // tenth or two of a second, and nothing at all otherwise. After Overwatch's Reinhardt and Darktide's Ogryn (a
  // charge that connects always does something) and Final Fantasy XIV's Interject (an interrupt is instant, and its
  // moment is shown):
  // - a charge that reaches the mimic always hits it for `damage` (a baton hit) and shoves the computer's mimic
  //   `push` metres, without stopping it;
  // - the stun is decided at the press: the mimic in a wind-up at that moment, and within the charge's reach, is
  //   stunned and its attack is cancelled, the computer's and the player's alike (a player-boss in reach used to be
  //   stunned every time);
  // - after a stun the mimic cannot be stunned by a charge for `stunImmunityMs` (founder, the same day: "si... l'ennemi
  //   est stun à chaque fois que le bulwark utilise cette attaque alors ça va vite devenir overpowered et le mimic va
  //   se retrouver figé très régulièrement, ce qui est déjà frustrant pour le joueur qui joue mimic"): with the 8 s
  //   of cooldown, at most one charge in two can stun;
  // - the charge turns to the mimic when it stands within `aimAngle` degrees of the camera's heading and in reach,
  //   and stops `stopShort` metres from its middle.
  charge: { distance: 6, travelMs: 350, hitRange: 3, cooldownMs: 8000, damage: 12, push: 1.6, aimAngle: 32, stopShort: 1.7, stunImmunityMs: 10000 },
  // Bulwark F: a shield that absorbs hits and covers the allies around: every hero within coverRange of the Bulwark
  // when it rises, whichever way it faces (founder, 26 Nov: "on comprend pas, ça compte les gens derrière c'est ça ?
  // Il faudrait plutôt autour et que ce soit visible visuellement même brièvement"; it covered the half behind).
  shield: { durationMs: 4000, cooldownMs: 12000, coverRange: 4.5, damageFactor: 0.3 },
  // Medic E (24 Nov, founder: "améliorer le gameplay du medic selon les références du genre, c'est le moins
  // amusant"): a heal grenade, after Overwatch's Ana (healing by aimed shots, her biotic grenade): thrown where the
  // camera looks, up to throwRange; where it lands, every hero within radius (the Medic too) heals `heal`, and the
  // mimic or a small mimic within it takes `damage`. It was a med kit given to the nearest hurt ally.
  healGrenade: { throwRange: 10, travelMs: 450, radius: 3, heal: 35, damage: 12, cooldownMs: 7000 },
  // Medic F: the surge, after Team Fortress 2's ÜberCharge (healing fills a charge that unleashes one decisive
  // moment): the health the Medic gives back fills it (`perRevive` for a revive); full, F revives at once every downed
  // hero within `range` and protects everyone there for protectMs. It was an aid on one ally every 10 s.
  surge: { charge: 140, perRevive: 40, range: 9, protectMs: 5000, heal: 20 },
  // Shooter E: a charged shot (Forsaken's Chance, "One Shot", without the randomness): 1 s of charge, then one
  // heavy shot along the reticle. The server accepts it between minChargeMs and maxChargeMs after the start.
  // 50 since 26 Nov (founder: "tu peux un peu augmenter les dégâts du tir chargé je pense, un tout petit peu"; was 45).
  chargedShot: { chargeMs: 1000, minChargeMs: 800, maxChargeMs: 3000, damage: 50, cooldownMs: 9000 },
  // Shooter F: a trap thrown on the floor (Forsaken's Taph, "Beartrap"). The mimic stepping on it is held in place
  // for holdMs and takes `damage` (founder, 20 Nov: "le trap devrait immobiliser le monstre"; it used to slow it).
  // bossHeldFactor: the player-boss's speed while held, a crawl (0 would mean "no boss" to boss-avatar.ts).
  // holdMs 3500 since 26 Nov (founder: "le trap du shooter devrait agir 1 s plus longtemps"; it was 2500).
  trap: { throwRange: 7, triggerRadius: 1.6, holdMs: 3500, damage: 20, bossHeldFactor: 0.02, lifeMs: 25000, maxAlive: 2, cooldownMs: 10000 }
}

// Infection rises with each class's signature action, fragments and rebooted consoles (page 2).
// shooterHit is a fraction since the gun's faster rate (24 Nov): 2 a round at the old rate, the same a second now
// (combat.ts carries the remainder).
export const INFECTION_GAIN = { stun: 15, shooterHit: 1.35, revive: 15, fragment: 10, console: 20 }

// Fragments: an immediate bonus, dropped in dangerous zones around the mimic when it is hit. The same for everyone
// (founder, 22 Nov: "je croyais que les fragments étaient les mêmes pour tout le monde"): the computer allies' hits
// drop them too, and an ally picks one within `allyReach` in sight when it neither revives nor works a console. In the
// final they drop from hits on the boss too, a player-boss included (they never did: a side effect of the code), and
// heal `finalHeal` without infection, the draw being done. One drop every `dropEveryMs` at most, whoever hits
// (founder, 22 Nov: with the allies' hits, 59 fragments in 2:41, the Bulwark healed almost without pause and every
// hero's infection hit the top before the draw, "il faudrait qu'il y en ait beaucoup moins"): about 7 in a hunt.
export const FRAGMENT = {
  dropEveryMs: 15000,
  dropChance: 0.25,
  max: 4,
  lifeMs: 15000,
  pickupRadius: 1.8,
  heal: 20,
  finalHeal: 10,
  allyReach: 8,
  minRadius: 3,
  maxRadius: 6
}

// Consoles: missions in the side rooms (page 1). Each gives one combat aid for the final.
export enum ConsoleId {
  West = 0,
  North = 1,
  East = 2
}
// What each console gives from its reboot to the end of the round (founder, 23 Nov: "pas juste rajouter des dégâts",
// each aid with strong, readable effects; "go"): the generator hall lights both ring turrets; the bridge locks the
// reactor (two turrets in it, the force field that slows the mimic and the small mimics there, the mimic on every
// hero's minimap); the cargo hold drops supplies (the team healed, a damage boost for a while).
export enum AidKind {
  RingTurrets = 1,
  ReactorLock = 2,
  Supply = 3
}
export const CONSOLE_ZONE_RADIUS = 3
// A console's zone as the players see it (consoles-view.ts; founder, 27 Nov: "les areas des consoles au sol sont
// mal gérées, on devrait avoir un vfx en colonne pas trop bruitant, bien fait en vfx, et quand les consoles sont
// finies on a un gros rond au sol, il faudrait rien avoir"; it was a filled disc 6 m across, at every state): a
// shaft of light over the pad, `height` tall, a wide soft one (`width`) around a thin bright one (`core`), and a
// thin ring on the deck at the zone's edge. A console to do breathes slowly (`breatheMs`, between `low` and `high`
// of its light); one being worked holds `working`; rebooted or spent, nothing is left.
export const CONSOLE_ZONE_FX = {
  beam: 'assets/images/beam.png',
  ring: 'assets/images/ring.png',
  height: 4.4,
  width: 2.1,
  core: 0.5,
  breatheMs: 2600,
  low: 1.0,
  high: 2.3,
  working: 3.0,
  ringGlow: 1.6
}
// The console micro-game (founder, 18 Nov; Forsaken's generators and Among Us's wires). Since 21 Nov, Among Us's "Fix
// Wiring" (founder: no thinking): drag each wire to the socket of its colour, or click the wire then the socket (touch
// screens), until every wire is linked; that is one panel. A console reboots after `panels` panels, solved by one to
// `maxWorkers` players at once, each on their own panel. A hit closes the game and loses the panel in progress
// (Forsaken: "taking damage kicks the player out; progress on a puzzle is lost on exit"); finished panels stay. The
// server refuses a panel faster than `minPanelMs` after the same player's previous one. Each panel gives its solver a
// share of INFECTION_GAIN.console. 7 panels for the drag proved too many steps (founder, 21 Nov): 4, about 12 s
// alone, the risk now coming from the mimic, which the console draws (MIMIC_AGGRO.consoleCallChance). A computer ally
// at a console (bots.ts) solves a panel every `botPanelMs`, half a player's pace.
// Three micro-games since 24 Nov (founder: "j'aimerais bien qu'on ait 3 mini-jeux plutôt qu'uniquement 1... randomisés";
// Forsaken's update 5.3.0 took its generators from one puzzle to four, the round picking the types, one to a
// generator): each round draws which console plays which (ConsoleState.game, consoles.ts), all three different. The
// wiring above; the gauge (Forsaken's Locks, Among Us's Calibrate Distributor): a needle sweeps a bar, press while it
// crosses the lit zone, `hits` presses a panel, faster and narrower each time, the zone always far enough along the
// needle's way that a panel cannot beat minPanelMs; the keypad (Among Us's Unlock Manifolds): `keys` numbered keys in
// a shuffled grid, pressed from 1 up. A miss or a wrong key is a fault, as a wrong jack: the console starts again.
// Each tuned to about the wiring's 3 s a panel. The gauge's first tuning (4 presses, a 1.5 to 1.1 s sweep, the zone
// anywhere at least 0.45 of the bar ahead) took about 5 s a panel and missed often (founder, 24 Nov: "trop long à
// résoudre par rapport au jeu des câbles"): 3 presses, a 1 to 0.8 s sweep, wider zones, placed 0.45 to 0.95 of the bar
// ahead of the needle, about 1.7 s a panel (simulated), never under 1.1 s, so a panel and its 0.45 s pause pass
// minPanelMs.
export enum ConsoleGameKind {
  Wiring = 0,
  Gauge = 1,
  Keypad = 2
}
export const CONSOLE_GAME_NAME: Record<number, string> = { [ConsoleGameKind.Wiring]: 'wiring', [ConsoleGameKind.Gauge]: 'gauge', [ConsoleGameKind.Keypad]: 'keypad' }
// Panels a console asks, by its game: the gauge one more than the others since 24 Nov (founder: "rajoute un panneau sur
// le jeu où il faut viser la zone verte, là c'est un peu trop court"; its panels take about 1.7 s, the wiring's 3).
export const CONSOLE_GAMES = {
  gauge: { hits: 3, sweepMs: [1000, 900, 800], zone: [0.3, 0.26, 0.22], minTravel: 0.45, maxTravel: 0.95, panels: 5 },
  keypad: { keys: 8, columns: 4 }
}
export function panelsOf(game: number): number {
  return game === ConsoleGameKind.Gauge ? CONSOLE_GAMES.gauge.panels : CONSOLE.panels
}
export const CONSOLE = {
  wires: 4,
  panels: 4,
  botPanelMs: 6000,
  maxWorkers: 3,
  minPanelMs: 1500,
  // How far from the zone's centre a player may open it, and leaves it.
  openRange: CONSOLE_ZONE_RADIUS + 1,
  leaveRange: CONSOLE_ZONE_RADIUS + 2,
  // Shown when a wire goes to the wrong socket, and after a panel is solved.
  wrongFlashMs: 350,
  // A wrong jack: the fault shows this long, then the console starts again from its first panel (founder, 24 Nov).
  faultMs: 1400,
  // The console opens when a hero steps onto the pad in front of it (founder, 24 Nov: "une activation plus intuitive
  // des consoles", it took a shot or a blow): a pad at the centre of the work zone, smaller than it.
  padRadius: 0.9,
  // 0 since 24 Nov, the console opens on the step onto the pad (was 600, then 300; founder: "on ne court pas dans un
  // disque par hasard, ça doit s'ouvrir tout de suite").
  padDwellMs: 0,
  solvedPauseMs: 450
}
// The consoles' aids, raised on 20 Nov so that rebooting them decides the final (were range 14, damage 6 every
// 1.2 s, slowing field 0.55). A turret fires as soon as its console is online, in the hunt too (founder, 22 Nov:
// "les tourelles fonctionnent direct une fois posées, pas seulement pour la finale"); the slowing field stays a
// final aid. Both work on the small mimics too (founder, 22 Nov): a turret shoots the nearest target in range and in
// sight, the boss or a small mimic, and the field slows the small mimics in the reactor room.
// 25 a shot since 23 Nov (was 10), when the mimic's bar grew to 3100 a hero: the turrets kept a share of the final
// (founder: "oui"). A small mimic (40) now falls in two shots.
// The two ring turrets hit the mimic and the boss for ringMimicDamage since 24 Nov (founder: "il faut augmenter les
// dégâts des tourelles qui sont dans le couloir circulaire"; his round of 18:26 logged 500 for all four turrets, 120 of
// it on small mimics); the small mimics still take `damage` from every turret, so the swarm keeps its threat.
export const TURRET = { range: 18, damage: 25, ringMimicDamage: 50, everyMs: 1000 }
export const SLOW_FIELD = { speedFactor: 0.45 }
// The cargo hold's supplies (AidKind.Supply): every standing hero healed to full, and the team's hits count
// `damageBoost` more to the end of the round (founder, 24 Nov: "plutôt +20% mais jusqu'à la fin de la game", was 25%
// for 45 s; then "augmente le boost à 30% voire 35": 30), the boost shown on each of them (aids-view.ts) and in the HUD.
export const SUPPLY = { damageBoost: 0.3 }
// The purge of the final (founder, 21 Nov; purge.ts): a console completed in the final purges the whole ship after
// `warnMs` of siren (founder, 22 Nov: no longer the reactor room alone); the boss takes `bossShare` of its bar wherever it is
// (founder, 22 Nov: "genre 400"; it was 10% of the full bar, 300 for three heroes), each small mimic `minionDamage`
// (more than their health: they burn). Every screen counts it down and flashes cyan at the blast for `flashMs`
// (purge-fx.ts).
// Since 23 Nov the boss loses `bossShare` of its full bar, not a fixed 800 (founder, after a final of 42 s that one purge
// ended: "pour la purge oui ok on fait ça"): a quarter, 450 with three heroes.
// A third of the bar since 23 Nov (founder: "les purges doivent être plus puissantes"; "go"), was a quarter. Each
// console purges once in the final (founder, 24 Nov: "une fois utilisée en finale la console n'est plus utilisable";
// a 15 s rest before, the same day): three purges at most.
// 30% since 24 Nov (founder: "baisse un peu les dégâts de la purge"; his two last finals: a purge 3100 of a 9300 bar,
// the purges 86 and 89% of the boss's damage, both rounds ended by one): 2790, three purges no longer the whole bar.
// A quarter later that day (founder, again: "baisser un peu les dégâts de la purge"): 2325 of 9300, three purges 75%.
export const PURGE = { warnMs: 3000, bossShare: 0.25, minionDamage: 150, flashMs: 700, flashAlpha: 0.55 }
// What the players see of it (purge-fx.ts): the core's glow while it warns, then the column of plasma and the wave.
// The wave crosses the whole ship since 27 Nov (founder: "on voit juste un flash bleu quand on est loin du centre,
// c'est dommage de ne pas avoir l'onde de choc visible"; it ran 20 m, the reactor's room): a ring over the deck and
// a low wall of light, `wallHeight` tall in `wallSegments` panels, run out to `waveRadius`, the hull, and pass
// every hero wherever they stand.
export const PURGE_FX = {
  color: { r: 0.25, g: 0.9, b: 1 },
  coreRadius: 2.2,
  columnHeight: 6,
  columnRadius: 3.2,
  waveRadius: 44,
  wallHeight: 3.6,
  wallSegments: 28,
  wallTexture: 'assets/images/shock-wall.png',
  blastSeconds: 1.2,
  light: { warn: 60000, blast: 400000, range: 26 },
  sparks: 160
}
// The spectator camera (spectator.ts; founder, 21 Nov): behind the watched character, in metres and seconds. The
// mimic and the boss are bigger, so the camera stands further back and looks higher.
export const SPECTATOR = {
  distance: 6,
  mimicDistance: 9,
  height: 2.2,
  focus: 1.4,
  mimicFocus: 2.4,
  turnRate: 1.5,
  followRate: 6,
  enterSeconds: 0.5
}
// How long a turret takes to rise out of the floor, and the force field to grow over the reactor, when its console
// comes online (aids-view.ts): the gain shows at once (founder, 21 Nov).
export const AID_REVEAL = { riseSeconds: 1.2, fieldGrowSeconds: 1.6 }
// The aids' look (founder, 23 Nov: "chaque [aide] devra avoir des effets visuels forts et compréhensibles, une jolie
// tourelle, un champ de force animé et électrique ou autre, des buffs qui se voient sur les héros"). Models and
// textures: tools/aids/build-aid-models.py. The turret: a base with a collider, a head that tracks what it shot at for
// `trackMs`, else the mimic when in range and in sight, else scans; a muzzle flash at the barrel that fired. The force
// field, on the floor only since 24 Nov (founder: the dome and the bolts were "trop, on voit rien... je parlais plutôt
// d'un truc au sol"): a lattice turning, `waves` rings of light running to its rim every `waveMs`, a hum loud inside
// and fading `soundFade` metres beyond. The supplies: a green column on each hero healed; then, to the end of the round,
// an orange ring at each standing hero's feet with sparks rising, and the boost in the HUD.
export const AID_LOOK = {
  turret: {
    base: 'assets/Models/aids/turret_base.glb',
    head: 'assets/Models/aids/turret_head.glb',
    headHeight: 1.45,
    sink: 1.7,
    muzzles: [
      { x: -0.2, y: -0.05, z: 1.2 },
      { x: 0.2, y: -0.05, z: 1.2 }
    ],
    flashTexture: 'assets/images/flash.png',
    flashSize: 0.9,
    flashMs: 90,
    trackMs: 1600,
    turnRate: 8,
    scanDegrees: 70,
    scanMs: 1800,
    sightCheckMs: 250
  },
  field: {
    floorTexture: 'assets/images/field-floor.png',
    sound: 'assets/sounds/game/field.ogg',
    radius: 15.5,
    floorSpin: 3,
    floorAlpha: 0.75,
    floorGlow: 1.5,
    waves: 2,
    waveMs: 2600,
    soundVolume: 0.55,
    soundFade: 12,
    soundRamp: 0.4,
    color: { r: 0.35, g: 0.85, b: 1 }
  },
  supply: {
    healColor: { r: 0.25, g: 1, b: 0.45 },
    healMs: 1100,
    healHeight: 4.5,
    boostColor: { r: 1, g: 0.55, b: 0.1 },
    ringTexture: 'assets/images/ring.png',
    ringSize: 1.9,
    ringSpin: 120,
    sparkTexture: 'assets/images/spark.png'
  }
}
// The aids at work in the final (founder, 22 Nov: "rien n'indique que les consoles servent à quelque chose"; the
// design's rule, every action shows on its target). A turret's shot: a thick cyan beam held `beamMs`, the shot's
// sound for the boss and for anyone within `soundRange` of the turret, and the damage rising over the boss. At the
// start of the final, after the server's own announcement (`lineDelayMs`), one line says which aids fight.
export const AID_FX = { beamWidth: 0.22, beamMs: 260, soundRange: 26, soundVolume: 0.55, lineDelayMs: 3200, lineSeconds: 4 }

// The switch and the final (pages 1 and 3). The boss's health is what the hunt left of the mimic's one bar
// (MIMIC.healthPerHero); a Bulwark host stretches the bar by bulwarkHealth.
export const BOSS_CLASS_BONUS = { bulwarkHealth: 1.3, shooterReach: 1.3, medicRegenPerSecond: 2 }
// The mimic's defense: the share of each hero hit it ignores, in the hunt and in the final, the possessed boss and the
// computer boss alike; turrets and purges hit in full. Higher in the final (founder, 23 Nov: "il faut plus de défense
// à la fin qu'au début... je veux que tu équilibres mais bien"): the climax is won with the ship's aids, not by fire
// alone. Two aims set the outcome, the split between defense and health only what a hit shows:
// - the hunt takes about a third of the bar from a team that fights hard, a fifth from one that fights little;
// - the final, from about two thirds, is even at 1.5 to 2 purges (a quarter each): fighting alone does not win it, so
//   the boss must leave the centre to stop the consoles.
// Checked on his last test's damage before defense (allies hitting like players): about 49 a second in the hunt;
// 24.5 a second in the final (three allies against him as the boss: even at 2.1 purges), up to 49 (a player and two
// allies against the computer boss: even at 1.4), the berserk's ramp counted. With MIMIC.healthPerHero 3100 a rifle
// round (9) shows about 5 in the hunt and 4 in the final; 75 then 80 with 1300 gave the same fight showing 2.
// 25 Nov: hunt 0.25, final 0.3 (were 0.4 and 0.6; founder: "on encourage beaucoup à jouer que purge... les attaques
// des héros devraient faire des dégâts aussi"; in his logged time-out round the heroes' hits made 582 of the final's
// 5,732, the purges 4,650): a hit counts 1.75 times more in the final; the hunt's mimic stays below the boss
// ("bizarre que le petit mimic ait plus de défense que le gros").
// 26 Nov: hunt 0.35, final 0.45 (founder: "c'est devenu trop facile de tuer le mimic, je pense qu'on peut augmenter sa
// défense en hunt et en finale"; that night's rounds: the heroes took 27% of the bar in the hunt and the boss fell
// around 100 s of the final with two purges). A hero's hit now counts 13% less in the hunt and 21% less in the final;
// the purges and the turrets are unchanged.
export const MIMIC_DEFENSE = { hunt: 0.35, final: 0.45 }
// The basic blow's delay, from the red shape to the hit, is 550 ms since 30 Nov, for the player-boss and for the
// computer boss alike (it was 800, and 850 for the computer boss; founder: "un peu trop long, les vrais joueurs
// peuvent trop facilement esquiver, sans non plus abuser la vitesse du boss... faire des recherches en game design
// pour choisir les délais"). Read that day: in Forsaken, the model for this game, a killer's basic attack winds up
// in 0.1 to 0.4 s (c00lkidd 0.1, Slasher 0.2, Nosferatu 0.3, John Doe and Noli 0.35, 1x1x1x1 0.4) and the moves that
// reach far in 0.5 to 1.5 s (c00lkidd's lunge 0.5, 1x1x1x1's Entanglement 0.75, Nosferatu's hook 0.9, Noli's Void
// Rush 1; forsaken.wiki, each killer's page); a young adult detects a visual signal in about 190 ms on average
// (Taoka 1989, quoted by Wikipedia, "Mental chronometry"). Our slam reaches 9 m, so it sits with the far-reaching
// moves, at their short end: seeing it (0.2 s), choosing a side and stepping the 1.6 m out of its line (0.2 s at a
// jog) and the network leave an attentive player about a tenth of a second to spare; 800 ms left 0.35 s. The spin
// and the dash keep their delays. The hunt's small creature keeps its own (HUNT_MOVES): it is where a newcomer
// learns the shapes.
export const BOSS_MOVES = {
  slam: { length: 9, width: 2.6, windupMs: 550, damage: 30, cooldownMs: 2500 },
  spin: { radius: 4.5, windupMs: 700, damage: 22, cooldownMs: 6000 },
  dash: { length: 10, width: 2.6, windupMs: 600, damage: 25, cooldownMs: 7000 }
}
// How the berserk shows (src/client/berserk-fx.ts; founder, 28 Nov: "quand le mimic go berserk... c'est assez
// anecdotique et si on regarde pas les textes de l'UI on peut facilement le louper là où ça pourrait faire partie du
// spectacle"; nothing showed it but the HUD's clock). On the boss itself, with no camera taken from anyone in the
// middle of a fight: as it starts, its body jolts and flashes, `ringAfter` seconds later a red ring runs out over
// the deck from under it, a red light bursts, sparks fly and every screen flashes red once; from then on its limbs
// glow like embers toward their tips and its heart is red (mimic-visual.ts, setEnraged), a red light and rising
// embers stay on it. A monster shown enraged on its own body after a roar, with a mark on the HUD beside it: Monster
// Hunter World (mp1st.com, "Monster Hunter World Enraged Monsters Guide", read 28 Nov 2026).
// The warned attacks' shapes on the deck (src/client/telegraphs.ts). They were one flat slab that blinked faster and
// faster (founder, 30 Nov: "le ghost rouge d'attaque du boss, qui est simple et générique, on gagnerait à améliorer le
// visuel, ou alors le plus simple est le mieux ?", by the references). The references keep the shape plain and say what
// it must tell: the hit's exact limit first, "gameplay readability will always prevail over thematic resonance" (Riot,
// "Behind the scenes of VFX updates"); a dodgeable attack draws more attention, noise is kept minimal (Riot, "Clarity in
// League", 2021); the brightest value is kept for the impact (League of Legends VFX style guide). So: a dim floor, a
// bright edge where the hit ends, and a fill that reaches it as the blow lands instead of a blink; the white flash of
// the impact is unchanged. `white`: how far the edge's colour goes to white; `ringShare`: where the ring picture's line
// stands, as a share of its half width.
export const TELEGRAPH = {
  floor: { alpha: 0.2, glow: 0.5 },
  fill: { from: 0.3, to: 0.6, glow: 1.2 },
  edge: { width: 0.09, white: 0.45, glow: 3.2, ringTexture: 'assets/images/ring.png', ringShare: 0.8125 }
}
// The red light under the Parasite (src/client/boss-light.ts; founder, 30 Nov: "la lumière rouge qu'il y a dans la
// cutscene sous le boss, je me demande si on peut la garder tout le temps sous lui pour l'effet dramatique"): in the
// final the possession's own (POSSESSION_FX.light, at the strength of its hold), in the hunt a fainter one ("moins
// intense pour cette phase en particulier"; at the final's strength the whole corridor turned pink and the attacks'
// shapes on the deck were hard to see), and in the end scene the boss has won (END_CINEMATIC.redStrength). Beating slowly.
export const BOSS_LIGHT = { intensity: 102000, range: 10, hunt: { intensity: 30000, range: 8 }, height: 1.2, fadeSeconds: 0.5, beat: { depth: 0.25, rate: 1.4 } }
export const BERSERK_FX = {
  color: { r: 1, g: 0.14, b: 0.06 },
  ringAfter: 0.35,
  ring: { texture: 'assets/images/ring.png', to: 20, seconds: 0.85, glow: 5 },
  // `hold`: a glow round the boss, not a red room (at 55,000 over 11 m the whole corridor stayed red, and the
  // attacks' red shapes on the deck must stay readable: seen in the Explorer, 28 Nov).
  light: { burst: 600000, hold: 14000, range: 7, height: 2.2, fadeSeconds: 0.9 },
  sparks: 110,
  embers: { rate: 14, lifetime: 1.3, max: 30 },
  flash: { alpha: 0.4, seconds: 0.6 },
  jolt: 1.4,
  kick: 2.2
}
// At 0 on the clock the boss goes berserk, stronger and faster, and the fight escalates so that it ends within
// `seconds`: every hit on either side grows from x1 to x`rampTo`. If the boss still stands at the end, the mimic wins
// (founder, 23 Nov; the raids' enrage timer): the heroes win only by the kill.
export const BERSERK = { damageFactor: 1.5, cooldownFactor: 0.6, speedFactor: 1.3, seconds: 20, rampTo: 3 }
export const BOSS_STUN_MS = 2000
export const LAST_HERO_REVEAL_EVERY_MS = 10000
export const LAST_HERO_REVEAL_MS = 2500

// The boss is twice the base mimic: its tentacles stay under the 6 m ceiling (top at about 5.2 m).
export const BOSS_SCALE = 2

// The player-boss on the same model as the computer mimic: it walks slower than a hero jogs and sprints faster
// than a hero runs, with the killer's stamina. Heavier jumps. The documented defaults come back when the player
// stops being the boss (docs: interactivity/avatars/locomotion).
export const BOSS_LOCOMOTION = {
  walkSpeed: 1.5,
  jogSpeed: 6,
  runSpeed: 10.8,
  jumpHeight: 0.6,
  runJumpHeight: 0.8,
  doubleJumpHeight: 0,
  hardLandingCooldown: 0.75
}

export const DEFAULT_LOCOMOTION = {
  walkSpeed: 1.5,
  jogSpeed: 8,
  runSpeed: 10,
  jumpHeight: 1,
  runJumpHeight: 1.5,
  doubleJumpHeight: 2,
  hardLandingCooldown: 0.75
}

// The uniform of the team Alpha-01, worn by every hero from the class capsule on (client/class-uniform.ts; founder, 26
// Nov, of Decentraland's "scene wearables", in the Explorer since v0.199.0: "on voudra une tenue intégrale pour les
// membres de Alpha-01"; a first proof with the catalog's free base wearables, before any piece of our own). By class
// (1 Bulwark, 2 Shooter, 3 Medic: ClassId): a top in the class's colour, then the team's black trousers, shoes and
// gloves and its dark glasses. Names of base wearables (BASE_WEARABLE_URN), each made for both body shapes. A hero
// keeps their own face and hair when those are base items; the computer allies wear the same.
const TEAM_KIT = ['distressed_black_Jeans', 'sport_black_shoes', 'black_glove', 'matrix_sunglasses']
export const CLASS_UNIFORM: Record<number, string[]> = {
  1: ['blue_tshirt', ...TEAM_KIT],
  2: ['red_tshirt', ...TEAM_KIT],
  3: ['green_tshirt', ...TEAM_KIT]
}
// The combat space suit of the team Alpha-01, one per class (founder, 26 Nov: "on veut pas des t-shirts mais des
// costumes spatiaux de combat différents selon la classe"; "il est temps de construire un vrai wearable bien fait en
// costume de combat spatial tactique"), made by tools/wearables/build-suit.py as scene wearables. In the match, one
// file of the category `skin` (its name ends in _skin.glb): it replaces the body, the face and the hair, so nothing
// of the uniform above is worn with it, and one model serves every body shape.
const SUIT_FILES = 'assets/wearables/alpha01/alpha01'
const SUIT_CLASS: Record<number, string> = { 1: 'bulwark', 2: 'shooter', 3: 'medic' }
const suit = (classId: number) => `${SUIT_FILES}_${SUIT_CLASS[classId]}_skin.glb`
export const CLASS_SUIT: Record<number, string> = { 1: suit(1), 2: suit(2), 3: suit(3) }
// The same suit with its helmet off, for the end cinematic (founder, 26 Nov: "si on peut enlever juste le casque des
// autres, pour qu'on les voie quand ils ont gagné"): three pieces (the upper body with the gloves, the lower body,
// the feet), each taking the place of the hero's own item of that category, worn over the hero's own body and head.
// A scene's piece hides nothing, the body stays drawn under it: a set for each body shape.
const suitOpen = (classId: number, shape: 'm' | 'f') =>
  ['upper_body', 'lower_body', 'feet'].map((category) => `${SUIT_FILES}_${SUIT_CLASS[classId]}_${shape}_${category}.glb`)
const suitOpenBoth = (classId: number) => ({ male: suitOpen(classId, 'm'), female: suitOpen(classId, 'f') })
export const CLASS_SUIT_OPEN: Record<number, { male: string[]; female: string[] }> = { 1: suitOpenBoth(1), 2: suitOpenBoth(2), 3: suitOpenBoth(3) }
// The helmet folds (founder, 26 Nov: "une animation du casque qui s'ouvre et se ferme, ou du moins qui s'assemble et
// se désassemble... qui s'assemble quand le perso choisit sa classe et qui se désassemble pour la cinématique de fin
// où on verrait d'abord le ou les persos avec le casque puis il se déplie pour montrer les têtes"; the fold itself:
// tools/wearables/helmet_fold.py, validated on a picture the same day). A wearable cannot move by itself: the moving
// helmet is a model of its own, the suit's own helmet cut in plates with its texture, hung on the avatar's head with
// AvatarAttach (client/helmet-fold.ts; `models`, one a class, from tools/wearables/build-helmet-attach.py; `centre`: the helmet's centre from the head
// bone, metres, which that script prints), over the suit without its helmet. A first version made it the prop of an
// emote, which hangs on the avatar's root and not on the head (founder, the same day: "ça marche mal, on voit
// carrément 2 casques là, et puis ça suit mal la tête. Y'a pas une solution propre pour l'animation du casque ?").
// - The class choice: the hero first gets the suit without its helmet (in the capsule's smoke); `assembleAfterMs`
//   after the choice, as the doors open, the helmet assembles on the head; `wholeSuitAfterMs` later the whole suit
//   is given, and `removeAfterMs` after that the model goes (a change of wearables shows only once loaded, and
//   nothing tells the scene when: until then the model, a little bigger, covers the suit's own helmet as it comes;
//   4 s since 26 Nov, it was 1.5, so a slow load online still ends under it). Nothing holds the hero meanwhile.
//   The files are asked for as the scene starts (class-uniform.ts, preloadSuits).
// - The end cinematic: each of the cast wears the model closed, and it folds away: the others' `watchOpen` seconds
//   in, the saved hero's `savedOpen` after he appears, the kept hero's `villainOpen` after he starts to rise.
export const HELMET_FOLD = {
  models: { 1: 'assets/Models/helmet/helmet_bulwark.glb', 2: 'assets/Models/helmet/helmet_shooter.glb', 3: 'assets/Models/helmet/helmet_medic.glb' } as Record<number, string>,
  centre: { x: 0, y: 0.0412, z: 0.0369 },
  assembleAfterMs: 2500,
  wholeSuitAfterMs: 1300,
  removeAfterMs: 4000,
  watchOpen: 3.4,
  savedOpen: 0.8,
  villainOpen: 1.2,
  // The ring of light at the hand-over (helmet-fold.ts, pulseHelmet).
  pulse: { texture: 'assets/images/ring.png', from: 0.45, to: 1.15, ms: 320 }
}

// Computer-controlled heroes: one per class, they take the classes the players did not take. They follow the
// players, fight the mimic, revive; they never touch consoles or fragments and are never drawn as the boss.
// Each ally wears an outfit of its class, so the team reads at a glance (founder, 20 Nov). Free base wearables,
// `urn:decentraland:off-chain:base-avatars:<id>`, each id checked in the catalyst's list of base wearables
// (peer.decentraland.org/lambdas/collections/wearables?collectionId=urn:decentraland:off-chain:base-avatars, 20 Nov).
// The allies' jump (founder, 21 Nov: a player can jump the mimic's spin, so the allies should too): when an ally
// decides to dodge a spin (its class's dodgeChance, unchanged), it jumps instead of running out of the ring. A scene
// emote made on the official rig (tools/emotes/build-jump.py), the hips' rise baked in. It
// starts `leadMs` before the spin lands, so the peak (0.47 s into the clip) meets the hit; the ally stands still for
// `durationMs`, since moving an NPC cancels its emote (npcs skill).
export const BOT_JUMP = { emote: 'assets/animations/jump_emote.glb', leadMs: 450, durationMs: 1000 }
export const BOTS = [
  {
    address: 'bot:bulwark',
    classId: 1,
    name: 'Bot Bulwark',
    keepDistance: 3,
    dodgeChance: 0.4,
    wearables: [CLASS_SUIT[1]],
    // What the ally looks like out of its suit (the end cinematic): names of base wearables.
    own: [...CLASS_UNIFORM[1], 'short_hair', 'eyebrows_00', 'eyes_00', 'mouth_00']
  },
  {
    address: 'bot:shooter',
    classId: 2,
    name: 'Bot Shooter',
    keepDistance: 11,
    dodgeChance: 0.6,
    wearables: [CLASS_SUIT[2]],
    own: [...CLASS_UNIFORM[2], 'casual_hair_01', 'f_eyebrows_00', 'f_eyes_00', 'f_mouth_00']
  },
  {
    address: 'bot:medic',
    classId: 3,
    name: 'Bot Medic',
    keepDistance: 8,
    dodgeChance: 0.5,
    wearables: [CLASS_SUIT[3]],
    own: [...CLASS_UNIFORM[3], 'casual_hair_03', 'eyebrows_00', 'eyes_00', 'mouth_00']
  }
]
export const BASE_WEARABLE_URN = 'urn:decentraland:off-chain:base-avatars:'
// About a hero's jog (8 m/s), so they keep up; the mimic's sprint (10.8) still catches them.
export const BOT_SPEED = 7.5
// How often the server moves the computer allies. 300 ms showed as jumps three times a second (founder, 21 Nov); the
// engine walks an NPC avatar toward each new point (npcs skill, AvatarShape locomotion), so shorter steps read smoother.
export const BOT_STEP_MS = 100
export const BOT_STUN_EVERY_MS = 12000
// The computer Medic uses its kit (founder, 26 Nov: "le bot medic a l'air de jamais les utiliser ni sa surge": true,
// only the computer Bulwark had an ability, its stun). A nanite grenade at the most hurt hero within its throw, itself
// included, once one is under `healBelow` of their health, at most every `grenadeEveryMs` (a player's cooldown is
// ABILITIES.healGrenade.cooldownMs); the surge as soon as its charge is full and a hero is down within its range, or
// `surgeHurt` heroes there are under `healBelow`.
export const BOT_MEDIC = { healBelow: 0.6, grenadeEveryMs: 9000, surgeHurt: 2 }
// The computer allies at the consoles (founder, 21 Nov; bots.ts): one ally at most at a time, on a console no player
// works, after a wait drawn between the two bounds (`firstWaitMs` from the start of the hunt, `againWaitMs` after each
// job); it presses the console's buttons (a default emote) every `workEmoteMs`. In the final (founder, 22 Nov: first
// "no ally went to a console, all stayed fighting in the centre", then "ils ne doivent pas partir automatiquement aux
// consoles... des tirages réguliers, ils y vont ou se battent", or it becomes a constant chase) a draw every
// `finalDrawEveryMs`, the first `finalFirstDrawMs` into the final and the next that long after a job ends, sends an
// ally to a console with `finalJobChance`; otherwise they all keep fighting until the next draw.
export const BOT_CONSOLE = {
  firstWaitMs: [25000, 45000],
  againWaitMs: [20000, 40000],
  finalFirstDrawMs: 5000,
  finalDrawEveryMs: 10000,
  finalJobChance: 0.5,
  // In the final (founder, 22 Nov: allies kept working a console while he beat them, "ils n'ont aucune chance"): the
  // job goes to the console farthest from the boss, and the ally drops it to fight when the boss comes within
  // `finalLeaveRange` in sight; the next job goes to another ally, again on the console farthest from the boss. On the
  // way the ally does not look back: the check starts within `finalGuardRange` of the console.
  finalLeaveRange: 10,
  finalGuardRange: 6,
  workEmoteMs: 1600,
  emote: 'buttonFront'
}
// What an ally does in the hunt when nothing calls it (founder, 22 Nov: "qu'ils ne me suivent pas forcément, qu'ils
// fassent leur vie"): when one activity ends it draws the next, hunting the mimic with `huntChance`, else patrolling.
// A hunt lasts `huntMs`; a patrol walks to a waypoint at least `patrolMinDistance` away and waits `patrolPauseMs`
// there. The console job above stays the rare third activity.
// A revived ally stands up (founder, 22 Nov: revived allies slid along still seated): the downed pose loops and moving
// does not end it, so a short one-shot replaces it and the ally stands still for `holdMs` while it starts.
export const BOT_STAND_UP = { emote: 'fistpump_short', holdMs: 600 }
export const BOT_ACTIVITY = { huntChance: 0.5, huntMs: [15000, 25000], patrolMinDistance: 15, patrolPauseMs: [1000, 3000] }
// The computer allies hit with their class's weapon at its own pace, as a player does (founder, 23 Nov: "on ne doit
// pas artificiellement les brider par rapport à un humain"). Until then their hits counted for 40% against the
// computer mimic and they attacked every 0.9 to 1.4 s whatever the weapon; the mimic's defense (MIMIC_DEFENSE) is now
// the one lever on how fast it falls.
// They engage the mimic in sight within this range; beyond it they go on with their activity (BOT_ACTIVITY).
export const BOT_ENGAGE_RANGE = 16
// How far a computer ally reaches a small mimic of the final with its weapon (a gun reaches much further).
export const BOT_MINION_REACH = 12
// How far a downed computer ally may be for another ally to go revive it (30 on the 48 m ship, 40 on the 64 m ship of
// 19 Nov, scaled with the ship since: 50 on the round v2's 80 m). A downed player has no limit (founder, 22 Nov): the
// nearest ally comes from anywhere, since the allies no longer walk with the players.
export const BOT_REVIVE_RANGE = (40 * SHIP_SIZE) / 64

// Hit feedback (founder, 18 Nov: "un retour clair quand on touche et quand on est touché").
// bossHit: how strong a hero's round shows on the player-boss's own screen, against a hero's hurt or a purge (1).
export const FEEDBACK = { hitMarkerMs: 220, hurtFlashMs: 400, damageNumberMs: 900, bodyFlashMs: 120, bossHit: 0.2 }

// What the Bulwark's two abilities look like, for everyone (client/bulwark-fx.ts; founder, 26 Nov: "des visuels
// intéressants pour des attaques spéciales comme les autres classes car aujourd'hui on comprend pas visuellement
// comment ça fonctionne ni la charge stun ni le shield encore moins comment l'utiliser spatialement avec les autres
// joueurs").
// The charge: `trail` bars are laid on the deck behind the Bulwark as it runs, each `trailWidth` wide, gone in
// `trailMs`; where it ends a ring runs out to the charge's own reach (ABILITIES.charge.hitRange) in `ringMs`: what
// stands inside is what the charge can stun. When the stun lands, a burst of `stunBurst` metres and a ring crack on
// the mimic.
// The shield: `panels` panels of light stand in an arc `wallRadius` metres in front of the Bulwark, `wallHeight`
// tall, and follow it for the shield's time; as it rises, the round of deck it covers is drawn: a ring runs out to
// the cover's range in `zoneRingMs`, and a circle of `zoneBars` bars stays there for `zoneMs`, since the allies
// standing inside at that moment are the ones it protects. A protected hero (by the shield, or the Medic's surge)
// wears a shell of light `shell` metres across for as long as it lasts.
// The combo's last blow: a ring runs out from the Bulwark to the blow's reach (BATON_COMBO.sweep) when the blow lands
// (BATON_COMBO.heavyLandsMs after the click).
export const BULWARK_FX = {
  // The first trail (9 bars 0.5 m wide, gone in 0.52 s) was not seen in play (founder, 26 Nov: "il y a pas d'effets
  // visuels ni rien"): wider, brighter, longer. hitBurst: the burst where a charge hits without stunning. cue: the
  // ring under a mimic that a charge would stun now, for the Bulwark alone (metres across, pulses a second).
  // trailMin: a charge started against the mimic hardly moves (it stops short of the body) and its trail lay under
  // the runner's feet (founder, 26 Nov: "si je suis trop proche des fois on voit juste pas l'animation"): the trail
  // is never shorter than this, it runs on ahead of the runner, under the mimic.
  trail: 9,
  trailMin: 3.2,
  trailWidth: 1.1,
  trailMs: 900,
  ringMs: 420,
  stunBurst: 2.4,
  hitBurst: 1.5,
  cue: { size: 4.2, pulses: 5 },
  panels: 5,
  wallRadius: 1.5,
  wallHeight: 2.3,
  wallArc: 120,
  hexTexture: 'assets/images/nanite-hex.png',
  ringTexture: 'assets/images/ring.png',
  zoneBars: 18,
  zoneMs: 1600,
  zoneRingMs: 520,
  shell: 2.3
}

// The mimic's growths in the base hurt who touches them (server/growths.ts; founder, 26 Nov: "un peu de dégâts... au
// contact"): `damage` at the first touch, then every `everyMs` to a hero staying in one (4 a second; a hero has 120
// to 225). Players only:
// the computer allies' paths do not know the growths, they would bleed for nothing.
export const GROWTH_CONTACT = { everyMs: 500, damage: 2 }

// What a Shooter's trap looks like (client/traps-view.ts; founder, 26 Nov). The device flies to its place in `throwMs`
// along an arc `throwArc` metres high, then opens in `openMs`, its prongs leaning out `prongLean` degrees and its ring
// (`ringTexture`) running out to the width it catches. When it catches the mimic, `bars` bars of `barWidth` metres
// rise in `shutMs` from a circle of `cageRadius` metres toward a point `cageHeight` above the deck (both times the
// body's size), crackle while the mimic is held (ABILITIES.trap.holdMs) and sink back in `releaseMs`; the cameras the
// scene steers shake by `shake` degrees.
export const TRAP_FX = {
  throwMs: 380,
  throwArc: 1.1,
  openMs: 260,
  prongLean: 48,
  ringTexture: 'assets/images/ring.png',
  bars: 8,
  barWidth: 0.07,
  cageRadius: 1.5,
  cageHeight: 3.4,
  shutMs: 160,
  releaseMs: 300,
  shake: 0.5
}

// What a hit feels like (founder, 26 Nov: "le feedback du tir et des frappes du bulwark, toutes les attaques des
// joueurs ont très peu de feeling"). After the tweaks of Jan Willem Nijman's talk (Vlambeer, "The art of screenshake",
// 2013; listed in DK Liao's recreation, dkliao.itch.io/the-art-of-screenshake-recreation): bigger bullets, muzzle
// flash, impact effect, screenshake. The feel comes from the player's own weapon, not from the target (founder, the
// same day, of the first build where the mimic's body took every hit: "le mimic ne doit pas avoir trop de réaction, à
// la limite le petit mais pas le gros... on gère mal le feeling global par juste le feedback du mimic"): the mimic and
// the boss only flash; a small mimic takes the blow (mimic-visual.ts, joltMimicVisual), `minionJolt` strong: its core
// squashes by `squash`, its tentacles splay by `splay`, and it springs back (`damping` and `swing` per second, over
// `seconds`; `push` metres along a blow whose direction is given).
// - the baton's blow bursts where it lands, `batonBurst` metres, `heavyBurst` for the combo's last blow;
// - a damage number appears `popScale` times its size and settles in `popMs`;
// - the camera, where the scene steers it (the Shooter's and the boss's): each round kicks it up `shotKick` degrees
//   (`heavyKick` for the charged shot, with `heavyShake`), settling at `kickRecover` per second; a shake is so many
//   degrees dying out at `shakeRecover` per second: the boss's own blow, a blow landing near, a hit taken.
// When the player-boss's own mass goes see-through (src/client/mimic.ts, clearView): its camera, 5.6 m away in the open,
// held by a wall closer than `enter` metres for `holdSeconds`; back past `leave`.
export const BOSS_CLOSE = { enter: 2.4, leave: 3.1, holdSeconds: 0.15 }

// The guns' reticles (src/client/reticle-ui.tsx), in px of the HUD: `thick` strokes round a `dot`, over a dark rim of
// `shade`; `gap` from the centre, `open` more as a round leaves, back in `openMs`; the rifle's close to `charged` while
// the charged shot gathers.
export const RETICLE = {
  thick: 2,
  dot: 4,
  alpha: 0.85,
  shade: 0.35,
  openMs: 160,
  rifle: { gap: 9, length: 9, open: 7, charged: 4, color: { r: 1, g: 0.95, b: 0.88 } },
  pistol: { gap: 11, length: 7, open: 5, color: { r: 0.85, g: 1, b: 0.9 } }
}

// The Bulwark's blows as they are seen (src/client/melee-fx.ts; founder, 30 Nov: "les attaques de mêlée manquent de vfx je
// trouve, c'est dommage"): a crescent of electric light follows the maul. Each move shows at `at` ms, when its clip
// strikes (BATON_COMBO's note), for `ms`, `size` metres across, turning `sweep` degrees; the first goes across the body,
// the jab is a ring of force thrown ahead, the last comes down from over the head and its light stays a little longer.
export const SLASH_FX = {
  texture: 'assets/images/slash.png',
  ring: 'assets/images/ring.png',
  color: { r: 0.45, g: 0.78, b: 1 },
  glow: 5,
  swing: { at: 130, ms: 210, size: 4.4, sweep: 110, height: 1.15, tilt: 16 },
  jab: { at: 170, ms: 180, size: 1.7, reach: 1.9, height: 1.25 },
  heavy: { at: 480, ms: 240, size: 5.4, from: -80, to: 42, height: 1.0 }
}

export const HIT_FEEL = {
  minionJolt: 1,
  squash: 0.2,
  splay: 0.3,
  push: 0.3,
  damping: 7,
  swing: 22,
  seconds: 0.6,
  batonBurst: 1,
  heavyBurst: 1.8,
  popScale: 1.6,
  popMs: 130,
  shotKick: 0.55,
  heavyKick: 2.2,
  heavyShake: 0.5,
  kickRecover: 18,
  shakeRecover: 9,
  strikeShake: 0.8,
  nearStrikeShake: 0.5,
  hurtShake: 0.9
}

// The class capsules in the lobby (src/client/class-pads.ts).
// No camera shot and no hold since the founder's test of 20 Nov ("trop long, on pourrait la couper"): the doors close
// at doorSpeed (their clips last 2 s at speed 1), a dense burst of smoke fills the capsule at once, the doors open
// again after closeMs + smokeMs. changeMs is the whole change, for the server's wait before the match.
// Each class's sign painted on the back wall of its capsule, in place of the floating texts, which are emptied
// (founder, 30 Nov: "de grosses icônes signifiantes au fond des capsules... qui fait comprendre en un clin d'oeil ce
// que c'est", then of a first glowing plane hung in the capsule: "pas bien collées au fond de la paroi et pas au
// milieu centrées... un logo comme en peinture et pas un truc qui glow"). A small model per class
// (tools/ui/make-class-signs.py: a shield, a sight, a cross, as a matt stencil on a patch of the wall's own curve),
// stood on the back wall's `axis` in the capsule's own frame, its middle `height` up. Measured on the capsule's
// model: the back wall is a cylinder of 0.93 m round a point 0.30 m to the side of the model's origin and 0.27 m
// behind it.
export const CLASS_SIGN = {
  model: (className: string) => `assets/Models/ui/class-sign-${className.toLowerCase()}.glb`,
  axis: { x: -0.3, z: -0.27 },
  height: 1.85
}
export const CLASS_CAPSULE = {
  // The capsule repainted to the ship's look (founder, 21 Nov: "ça correspond pas à fond à notre DA", validated the
  // same day), its door clips kept: the composite loads the copy made by tools/ship/make-capsule-ship.py (dark metal,
  // cyan panels, glass and lamp), and `restyle` turns its cables to the class's colour, glowing at trimGlow.
  restyle: true,
  trimGlow: 0.9,
  doorSpeed: 2,
  closeMs: 1000,
  smokeMs: 1200,
  changeMs: 3200,
  // The smoke (founder, 26 Nov: "mets plus de fumée dans les capsules quand elles sont activées et localise plus la
  // fumée pour pas qu'elle parte trop devant quand les portes sont fermées, quand les portes sont ouvertes c'est pas
  // grave, même c'est bien"). It was two emitters of wide fast puffs, one of them 2 m in front of the door. Now,
  // while the doors are shut, one dense cloud born inside a ball of `smokeRadius` at `smokeHeight`, its puffs slow
  // (`smokeSpeed` m/s at most) and small, so it stays behind the glass; when the doors open, a few puffs
  // (`spillBurst`, `spillCycles` times) roll out through the door from `spillDistance` in front of the middle.
  smokeHeight: 1.0,
  smokeRadius: 0.4,
  smokeSpeed: 0.3,
  smokeRate: 320,
  smokeBurst: 220,
  smokeMaxParticles: 650,
  smokeLifetime: 1.3,
  spillDistance: 0.7,
  spillBurst: 26,
  spillCycles: 4,
  smokeTexture: 'assets/images/smoke.png',
  // Within this distance of a capsule's centre the player is inside it: on its round floor (0.8 m across the middle,
  // its glass about 1.2 m out). 1 m reached the steps in front of the door, so a player passing close changed class
  // (founder, 23 Nov: "la zone est plus grande que la capsule"). Still inside without its class, the choice is asked
  // again every retryMs.
  insideRadius: 0.6,
  retryMs: 1500,
  // Out of the capsule: past its glass and its threshold. The Shooter's camera over the shoulder starts only there
  // (shooter.ts): started as the doors opened, with the hero still inside, it crossed the hero's head on its way
  // (seen in the local Explorer on 26 Nov, a frame taken in the hero's face; founder, the same day: "quand on rentre
  // dans la capsule des fois la caméra part en fraise pendant une fraction de seconde").
  clearRadius: 1.5
}

// Placeholder class pieces on a player's shoulders (class-gear.ts) until the founder's models: a glowing pauldron in
// the class colour on each shoulder, in metres.
export const CLASS_GEAR = { pauldron: { x: 0.26, y: 0.17, z: 0.26 }, lift: 0.06, glow: 0.8 }

// One colour code for the consoles everywhere (the room, the HUD's panel, the mini-map; founder, 20 Nov): amber to do
// and being rebooted, orange full (CONSOLE.maxWorkers at work), the ship's cyan online.
// A free console was grey until 27 Nov (founder: "c'est pas bon qu'elles soient visibles et jaunes uniquement quand
// elles sont en train d'être faites, le code couleur et direction motion est pas encore bon"): a console to do is the
// thing to go to, so it wears the one colour that says "act here" from the first second, as a task does on Among
// Us's map (a yellow exclamation mark, there as long as the task is to do); what tells a console being worked from
// one to do is its ring filling and its blink (minimap-ui.tsx), not another colour.
export const CONSOLE_LOOK_COLORS = {
  idle: { r: 1, g: 0.77, b: 0.16 },
  working: { r: 1, g: 0.77, b: 0.16 },
  full: { r: 1, g: 0.5, b: 0.15 },
  // Online: the ship's cyan (HUD_STYLE), no longer green, which is the Medic's (founder, 20 Nov: one role per colour).
  done: { r: 0.255, g: 0.894, b: 1 },
  // A console that has purged in this final: dim, it cannot be worked again.
  spent: { r: 0.36, g: 0.39, b: 0.46 }
}

// The action tiles at the bottom of the HUD (action-tiles-ui.tsx), px on the 1920 x 1080 canvas; blinkMs paces the
// "right moment" blink (STUN NOW, REVIVE NOW).
export const ACTION_TILES = { width: 215, height: 75, gap: 15, bottom: 30, blinkMs: 300 }

// The HUD's look (founder, 20 Nov, validated mockup: the HUD is the ship's terminal and the mimic infects it): one
// font (Chakra Petch, SIL OFL, NOTICE.md), one panel (a frame texture drawn as nine slices, so its cut corners keep
// their shape, tinted per panel), one role per colour. Each panel's place is in px on the 1920 x 1080 canvas, clear of
// the explorer's own top-left map and left bar (build-ui skill, Placement). The player's infection above
// corruptFrom (a share of INFECTION_MAX) drifts their frames toward the mimic's colour and, above scanlinesFrom, lays
// scan lines and flickering bars over the screen; the boss's whole HUD wears the mimic's colour.
export const HUD_STYLE = {
  font: 'assets/fonts/ChakraPetch-SemiBold.ttf',
  fontBold: 'assets/fonts/ChakraPetch-Bold.ttf',
  frame: 'assets/images/hud-frame.png',
  frameLit: 'assets/images/hud-frame-lit.png',
  chip: 'assets/images/hud-chip.png',
  frameSlice: 0.25,
  scanlines: 'assets/images/hud-scanlines.png',
  colors: {
    ship: { r: 0.255, g: 0.894, b: 1 },
    // A crimson since 23 Nov (was a magenta, 1, 0.184, 0.702; founder: "la couleur magenta on comprend pas trop, il
    // faudrait qu'elle soit plus rouge"): the mimic's colour everywhere, its rush, the possession, the boss's HUD.
    mimic: { r: 0.95, g: 0.08, b: 0.16 },
    // The other end of the mimic's gradient (founder, 24 Nov: "un gradient de couleur rouge magenta"), its former
    // magenta: the boss's bars (gradient texture below), its possession glow, the comet.
    mimicEnd: { r: 1, g: 0.184, b: 0.702 },
    alert: { r: 1, g: 0.29, b: 0.24 },
    text: { r: 0.9, g: 0.97, b: 1 },
    dim: { r: 0.58, g: 0.73, b: 0.8 }
  },
  corruptFrom: 0.5,
  scanlinesFrom: 0.65,
  glitchEveryMs: 160,
  mission: { top: 18, width: 510 },
  alert: { top: 168, width: 760 },
  team: { top: 225, left: 78, width: 360 },
  consoles: { top: 210, right: 24, width: 276 }
}
// The mimic's crimson-to-magenta gradient for the HUD's bars (tools/ui/make-mimic-gradient.py).
export const MIMIC_GRADIENT_TEXTURE = 'assets/images/ui/mimic-gradient.png'

// The Shooter's body turns toward the shot only while standing, when it faces more than standingOffDeg away: the
// turn is a movePlayerTo with avatarTarget, which halts a run, and turning while running (tried on 20 Nov, at most
// every 0.8 s past 35 degrees) cut the run and swung the body back and forth on a strafe (founder: "ça fait buguer").
// Moving means faster than stillSpeed (m/s) within the last stillHoldMs.
export const SHOOTER_TURN = { stillSpeed: 0.6, stillHoldMs: 250, standingOffDeg: 8 }
// The chest turned toward the aim over the run (founder, 23 Nov: "courir d'un côté et tirer de l'autre"): the avatar
// faces where it goes and its walk cannot be replaced, so the upper-body rifle clips come in turned versions, 45 and
// 80 degrees to the avatar's left (L) or right (R), made by tools/emotes/build-weapon-holds.py. The angle
// between the aim and the body picks one: under midDeg straight, under wideDeg the 45, beyond the 80; a change waits
// for the angle to pass a bound by hysteresisDeg and comes at most every minSwapMs. Aiming behind stays the 80.
export const SHOT_TURN = {
  midDeg: 22,
  wideDeg: 62,
  hysteresisDeg: 6,
  minSwapMs: 150,
  clip: (pose: 'aim' | 'burst', turn: string) => `assets/animations/rifle_${pose}_${turn}_emote.glb`
}

// The Shooter's shot feel, taken from the founder's Rob a Base (its src/client/combat.ts; founder, 20 Nov: "reprends
// les éléments de Rob a Base pour le tir"; sprites and sounds listed in NOTICE.md). No arm animation per round:
// - the arms hold a two-handed rifle pose through the fight (aimClip, an upper-body loop, so the legs keep running;
//   made in Blender on the official avatar rig by tools/emotes/build-weapon-holds.py for third person, founder, 20 Nov:
//   "une pose de tir de fusil à deux mains"),
//   asked again every aimRefreshMs and actionGapMs after another action's emote (a held pose: a restart is invisible);
// - firing swaps it for a kick loop (burstClip) until burstEndMs after the last round;
// - each round: a star flash at the muzzle (flashPeak metres, gone in flashLifeMs), the gun kicks up recoilDeg and
//   settles at recoilPerSecond, a bolt flies from the muzzle at tracerSpeed m/s, tracerLength long, and bursts where
//   it lands (impactSize on the mimic, wallImpactSize on a wall).
// grip: where the gun's holder sits on the hand anchor (WEAPON_HOLD's comment: computed, no longer set by eye), its +Z
// along the barrel and its +Y the gun's top, so the game kicks it about its X. rifle: the Shooter's gun, Kenney's
// Blaster Kit "blaster-g" (CC0, NOTICE.md), its barrel along -Z in the file, hence the half turn, placed in the
// holder. muzzle: the bore's end in the holder's frame. muzzleWorld: where the muzzle stands from the feet in the
// pose, along the aim (forward, right, up), since a scene cannot read a bone's position; read off the same scene as
// the pose (tools/emotes/build-weapon-holds.py prints it).
export const SHOT_FEEL = {
  aimClip: 'assets/animations/rifle_aim_emote.glb',
  burstClip: 'assets/animations/rifle_burst_emote.glb',
  // Briefly 700 on 23 Nov, back to 1500 the same day: the founder thinks the missing pose came from a long stay in the
  // lobby, and a faster re-ask was not shown to help; refusals now reach the server's log (emotes.ts, noteToServer).
  aimRefreshMs: 1500,
  actionGapMs: 900,
  burstEndMs: 420,
  flashTexture: 'assets/images/flash.png',
  // Bigger since 26 Nov (HIT_FEEL): the flash was 0.3 m for 70 ms, the round 0.035 m wide.
  flashPeak: 0.42,
  flashLifeMs: 80,
  recoilDeg: 20,
  recoilPerSecond: 9,
  // Faster, longer and in two layers since 30 Nov (founder: "les tirs laser sont un peu génériques, lents et peu
  // impressionnants"; the bolt was one plain box at 70 m/s, 1.6 m long): a white-hot core in a sheath of the weapon's
  // colour (`sheath` times as wide), a line of light left on its path that thins out over `trailMs`, a light at the
  // muzzle for `lightMs`, and where it lands sparks thrown back (`sparks`), a ring on a body (`ringSize`).
  // `rifleSpeed`: the Shooter's rounds, faster still (founder, the same evening: "augmenter un peu encore la vitesse des
  // laser du shooter en particulier"; 165 as the pistol's).
  tracerSpeed: 165,
  rifleSpeed: 250,
  tracerLength: 3,
  tracerHeadStart: 0.9,
  tracerWidth: 0.04,
  sheath: 3.2,
  trailWidth: 0.05,
  trailMs: 150,
  heavyTrailMs: 380,
  light: { intensity: 9000, heavy: 45000, range: 6, ms: 70 },
  sparks: { count: 5, heavy: 9, length: 0.5, reach: 1.1, ms: 190, width: 0.03 },
  ringSize: 0.9,
  ringMs: 160,
  // The charged shot is its own thing since 26 Nov (founder: "un effet sur le chargement du tir chargé serait bien
  // et sur le tir en lui-même, là c'est trop similaire"). Charging: the star at the muzzle grows from `charge.from`
  // to `charge.to` metres and turns, three motes spiral in from `charge.motes` metres, the camera trembles up to
  // `charge.shake` degrees. The shot: a beam `heavyWidth` wide (it was 0.1) and `heavyLength` long instead of a
  // round, and where it lands on the mimic a ring that runs out to `shockSize` metres in `shockMs`.
  heavyWidth: 0.14,
  heavyLength: 7,
  shockSize: 3.4,
  shockMs: 280,
  shockTexture: 'assets/images/ring.png',
  charge: { from: 0.1, to: 0.55, motes: 0.34, shake: 0.18 },
  impactTexture: 'assets/images/burst.png',
  impactSize: 0.9,
  wallImpactSize: 0.4,
  impactGrowMs: 140,
  impactLifeMs: 220,
  grip: { position: { x: 0.0523, y: 0.1399, z: -0.0051 }, rotation: { x: -0.0667, y: 0.6382, z: 0.765, w: 0.0557 } },
  rifle: { src: 'assets/Models/blaster-kit/blaster-g.glb', scale: 0.9, yaw: 180, x: 0, y: 0.09, z: 0.171 },
  // The Medic's pistol's bore from the feet with the arm out in the shot; its model and hold: WEAPON_HOLD.
  pistol: { muzzleWorld: { forward: 0.73, right: 0.2, up: 1.45 } },
  muzzle: { x: 0, y: 0.17, z: 0.49 },
  muzzleWorld: { forward: 0.8, right: 0.115, up: 1.43 }
}

// The HUD mini-map (founder, 20 Nov: "je trouve pas mes compagnons à réanimer"): the ship north up, with the player
// and the hero team's dots; a downed ally blinks. In px on the HUD's 1920 x 1080 canvas, under the consoles panel on
// the right edge (build-ui skill, Placement: never the top-left, where the explorer draws its own map and chat).
// The image is drawn from the plan by tools/ship/draw-minimap.mjs.
// The sky (client/sky.ts): the Moon panorama, a fixed midnight for every client, a grey-blue ambient light and the
// moon's light falling steeply through the glass ceiling. Raised on 23 Nov (founder: "la map est plongée dans le
// noir, il n'y a plus de lumières"; ambient was 0.2, the moon at its night strength).
// The sky's images are the box's (assets/images/sky, sky-box.ts); here, the time, the ambient and the moon's light.
export const SKY = {
  fixedTime: 0,
  ambient: { r: 0.5, g: 0.53, b: 0.62 },
  moon: { intensity: 3, direction: { x: 0.35, y: -1, z: 0.45 } }
}

export const MINIMAP = {
  // Drawn from the plan: tools/ship/round/draw-polar-minimap.py (round2), draw-round-minimap.py (round),
  // tools/ship/draw-minimap.mjs (square).
  image: { round2: 'assets/images/minimap-round2.png', round: 'assets/images/minimap-round.png', square: 'assets/images/minimap.png' }[SHIP_PLAN as string] ?? 'assets/images/minimap.png',
  // Smaller since the founder's review of the HUD mockup (20 Nov: "la minimap est trop grosse").
  size: 200,
  top: 400,
  right: 24,
  meDot: 14,
  // Bigger since the founder's test of 22 Nov (he did not see his allies at 11 and 18), outlined in white.
  allyDot: 16,
  downedDot: 24,
  blinkMs: 450,
  // Bigger and outlined since the founder's test of 21 Nov ("les consoles plus visibles sur la mini map").
  consoleSquare: 22,
  consoleOutline: 3,
  // A console that can be worked now pulses (founder, 22 Nov): it grows to `pulseScale` and back every `pulseMs`.
  pulseMs: 900,
  pulseScale: 1.45,
  // The consoles' markers since 27 Nov (the mock he validated, docs/concept/ui/minimap-consoles.jpg; the sprites:
  // tools/ui/make-console-markers.py): a diamond `marker` px across with its state's sign, in a ring `markerRing` px
  // across that fills with the work. Only what asks a hero to go there moves: a console to do swells to
  // `markerPulse` and back every `markerPulseMs`; one being worked blinks, `markerBlinkMs` bright then as long at
  // `markerBlinkDim` (Among Us blinks a task's mark every second; under WCAG's three flashes a second); full, online
  // or spent, it is still.
  markers: 'assets/images/ui/console-markers.png',
  marker: 30,
  markerRing: 46,
  markerPulse: 1.3,
  markerPulseMs: 1000,
  markerBlinkMs: 500,
  markerBlinkDim: 0.55,
  // The mimic, once the bridge's reactor lock is online (AidKind.ReactorLock): a red dot that pulses.
  mimicDot: 20,
  mimicPulseMs: 700
}
// The moment the systems come up as objectives (founder, 30 Nov: "rendre plus visible quand les icônes arrivent sur
// la carte, peut-être avec du dramatique ou de l'intradiégétique"): the hunt's start, the final's, the berserk's
// reopening. Among Us's practice (among-us.fandom.com, pages Tasks and Sabotage, read 30 Nov): marks on the map, a
// yellow arrow on the player's screen "directing them to the location" of the task, and at a critical sabotage the
// screen flashing in time with the alert. Here: each mark drops onto the map from `dropScale` times its size over
// `dropMs`, one every `stepMs`; the map's and the systems panel's frames flash amber `flashes` times, `flashMs` lit
// then as long unlit (1.2 a second, under WCAG's three); and for `pipsSeconds`, at the hunt's start and at the
// final's, a mark for each system still to do
// stands on a ring round the screen's centre (`pipRadius`, px on the 1920 x 1080 canvas), on the side the system is
// on from where the camera looks, with its distance, fading over the last `pipFadeSeconds`; nearer than `pipNear`
// metres it is not drawn. No arrow: screen UI cannot rotate an element. No sound of its own.
// The marks' history: 15 s at each of the three moments was too much to read while the eye belongs to the boss and the
// arena (founder, 30 Nov), so 6 s and the hunt's start only; back at the final's start on 17 Dec at his word, still
// 6 s, and shown to the player-boss too when a hero starts to work a console (minimap-ui.tsx, ObjectivePips).
export const OBJECTIVE_ALERT = {
  stepMs: 380,
  dropMs: 420,
  dropScale: 3.4,
  flashes: 4,
  flashMs: 420,
  pipsSeconds: 6,
  pipFadeSeconds: 1.5,
  pipRadius: { x: 360, y: 230 },
  pipSize: 46,
  pipNear: 6
}

// The Parasite's matter since 30 Nov (founder, of four tries walked round in a local window, today's body, spikes,
// a flowing surface, both: "j'aime bien le quatrième"; his brief: "sur la forme des boules, par exemple en prenant
// exemple sur le ferrofluid, et ça devrait être animé... si on ajoute une texture elle devra être mouvante", no lava,
// no cracks). The matter is on the big body, on the small ones and on the wall growths; it slides on the big body's
// spheres only (the cost, measured); the spikes and the thorns are the big body's (founder, the same evening: the
// small ones keep their own shape, their matter follows the new look).
// - flow: a faint dark sheen and its relief (tools/vfx/make-flow-textures.py) slide over every sphere and spike,
//   each its own way, `speed` of the image a second, so the lights' reflections crawl over the black matter.
// - spikes: `count` black cones spread round the clump, their feet `root` inside it. At rest each is `rest` long and
//   ripples by `ripple`. They bristle toward the player who looks, as toward a magnet: up to `reach` longer on the
//   side that faces them, in full within `near` metres, not at all beyond `far`, and pulsing. All of them surge
//   (`surge` of the reach) while it charges a move and as it strikes, and fall to `limp` of their rest when it is
//   stunned; longer and faster in the berserk (`rage`). On the boss player's own body they stay at `own` of their
//   length, so they do not fill their view.
export const PARASITE_MATTER = {
  flow: { texture: 'assets/images/parasite-flow.png', relief: 'assets/images/parasite-flow-normal.png', speed: 0.07, metallic: 0.6, roughness: 0.2 },
  spikes: { count: 96, root: 0.4, rest: 0.2, reach: 0.8, width: 0.26, ripple: 0.1, near: 6, far: 16, surge: 0.8, limp: 0.15, rage: 1.5, own: 0.5 },
  // The spin's spheres bristle as they sweep over the deck (founder, 30 Nov: "pour l'attaque au sol j'aimerais bien que
  // les boules qui sont au sol soient piquantes comme le coeur ferrofluid du boss, à ce moment-là"; put on the slam
  // first, by my misreading: "je parlais de pics sur l'attaque au sol, celle où on doit sauter pour esquiver"; the
  // slam is as it was): five thorns on each sphere of the tentacles, one up and four leaning out, out as the
  // tentacles swing out and back in as they come home. `length`, `width` and `root` in the sphere's own size.
  thorns: { length: 1.9, width: 0.55, root: 0.38 },
  // The growths on the base's walls and pillars (src/client/growths-view.ts): the same matter on all of them, and a
  // crown of spikes on every one but the last of each group of `bare` (two in three since 30 Nov, it was one in
  // three: "il n'y en a pas assez en pics"; the spheres of a spiked growth are 0.84 of their size in the base's
  // model, tools/ship/round/shrink-spiked-growths.py, which reads the same rule: "celles avec pics doivent être
  // légèrement plus petites car là avec les pics elles sont plus grosses"). A crown: `count` spikes at `height`,
  // their feet `root` from its middle, `rest` long and rippling by `ripple`, up to `reach` longer toward a player
  // within `far` metres (in full within `near`), `width` across; round a pillar of `pillar` metres they stand in a
  // collar at its foot. A crown farther than `sleep` metres from the player is left still.
  growths: { bare: 3, count: 14, height: 0.75, root: 0.16, rest: 0.26, reach: 0.5, width: 0.17, ripple: 0.07, near: 3, far: 9, sleep: 13, pillar: 0.6 }
}

// Leaderboard of team times: the crew's time from the start of the hunt to the mimic's death (one health bar since
// 20 Nov). A new key: the earlier board timed the hunt mimic's kill alone, and the founder had it emptied (20 Nov).
// v4 since 24 Nov (founder: "pour le leaderboard laisse-le pour l'instant mais réinitialise-le"): the test rounds' times
// stay under v3, unread.
// v5 since 30 Nov (founder, the jam's last day: "il faut réinitialiser le leaderboard"): the test rounds' times stay
// under v4, unread.
export const LEADERBOARD_KEY = 'team-times-v5'
export const LEADERBOARD_SIZE = 10
export const WINNERS_CAMERA_SECONDS = 4
// The end screen's cinematics (src/client/end-cinematic.ts; founder, 24 Nov). Clips from
// tools/emotes/build-end-cinematic.py: friendDistance is its D_FRIEND (a friend's hand lands on the shoulder of a hero
// standing that far to his side); the villain's root height puts its pelvis at the boss core's top (the core: 1 m
// tall around 2 m up; the clip rises 1.2 m, the hips then 2.185 m above the root), its eyes are the clip's last pose
// (Blender's eye points turned to scene axes, 1 cm out of the face). Seconds from the start of the end screen.
export const END_CINEMATIC = {
  clips: {
    saved: 'assets/animations/saved_emote.glb',
    touchRight: 'assets/animations/touch_R_emote.glb',
    touchLeft: 'assets/animations/touch_L_emote.glb',
    villain: 'assets/animations/villain_emote.glb'
  },
  // 4.8 m at most (24 Nov, seen in the Explorer: from 6.4 m the risen hero was a small figure in the frame).
  // The mimic's shot from mid-height (24 Nov: from 1.3 m its black core filled the lower half of the frame).
  camera: { minDistance: 3.5, maxDistance: 4.8, heroHeight: 1.7, heroTarget: 1.25, mimicHeight: 2.3, mimicTarget: 3.5, pushIn: 1.0, pushInSeconds: 22, fov: 55 },
  // A light on the cast's faces (24 Nov, seen in the Explorer: the risen hero's dark clothes read black under the
  // ship's night light): in front of them, toward the camera, at chest height.
  keyLight: { distance: 1.6, intensity: 40000, range: 6, color: { r: 0.85, g: 0.75, b: 1 } },
  // The risen hero: a stronger light closer to his face, and the mimic's glow from below (24 Nov: he read as a dark
  // silhouette). The glow is the boss's red since 30 Nov (it was violet; founder: the red light "doit être aussi dans la
  // cinématique de fin quand le boss a gagné", then, of a first strength more than twice this: "j'aime bien la light
  // rouge mais j'aimerais qu'elle soit moins intense").
  villainLight: { distance: 1.2, height: 3.8, intensity: 90000, range: 4 },
  underGlow: { height: 3.0, intensity: 40000, range: 4, color: { r: 0.95, g: 0.08, b: 0.16 } },
  // The friends' hands go on his shoulder 2 s after they set off toward him, once they stand still.
  // The friends' hands on the saved hero's shoulder 3.2 s in since 25 Nov (was 6; founder: "encore trop longue avant
  // d'arriver au moment où les héros ont leur main sur l'épaule du survivant"); he is up 3.4 s in, dazed.
  // Later since 28 Nov, to make room for the mimic's death (`death` below): it burst 1.3 s in, the friends' hands
  // landed at 3.2 s.
  // `eyes` is the earliest the red eyes light: they wait for the risen hero to hold his final pose (`villainStill`).
  // How far before the boss its red light stands when it has won (BOSS_LIGHT), and how many times as strong.
  redAhead: 2.1,
  redStrength: 0.9,
  // Where the player's own avatar waits: this far behind or beside the camera.
  aside: 1.3,
  // The end scene opens on black, held `hold` seconds and lifted over `seconds`: the body made for it stands white
  // until its textures come, half a second at most (filmed 30 Nov).
  fade: { hold: 0.6, seconds: 0.35 },
  timing: { shake: 0.3, burst: 2.9, gather: 4.0, touch: 4.8, rise: 0.8, eyes: 3.4 },
  // Founder, 30 Nov: "les yeux rouges apparaissent une fraction de seconde trop tôt dans la cutscene de fin boss win,
  // avant que le perso ait sa pose finale". The clip settles 2.2 s in (its head and hands computed frame by frame: the
  // head stops rising at 1.7 s, then leans back until 2.1 s), so 3.0 s into the end screen; but the copy that plays it
  // is made at `rise` and has to load, and that takes what it takes. So the head is watched (its bone, read back): the
  // eyes light once it is over `height` above the root and has moved slower than `speed` metres a second for `seconds`;
  // `latest` seconds in, they light whatever it does.
  villainStill: { height: 2.6, speed: 0.05, seconds: 0.35, latest: 8 },
  // The mimic's death (founder, 28 Nov: "quand on bat le mimic, l'explosion est assez anecdotique, j'aimerais bien une
  // explosion plus dramatique avec de la lumière qui sort en rayons avant d'exploser"; it was a flash and a burst of
  // sparks). From `raysAt`, shafts of light break out of its core one after the other, faster and faster (`rays`:
  // seconds after raysAt, the same in its sound, tools/audio/build-mimic-sounds.py death_A), each `length` metres
  // long, the body jolting at each, its heart swelling and a light rising with it, the picture trembling; at
  // timing.burst it goes: a ball of light, a ring across the deck, the sparks, a white flash on the screen.
  death: {
    raysAt: 0.5,
    rays: [0, 0.42, 0.78, 1.08, 1.33, 1.54, 1.72, 1.87, 2.0, 2.11, 2.2, 2.28],
    texture: 'assets/images/beam.png',
    color: { r: 0.92, g: 0.62, b: 1 },
    glow: 9,
    length: { min: 4.5, max: 8 },
    width: 0.42,
    growSeconds: 0.14,
    spin: 22,
    heart: { from: 0.3, to: 1.1, glow: 8 },
    // Low while the shafts come out (at 420,000 the white corridor burnt out before the burst and hid them: seen
    // in the Explorer), strong at the burst only.
    light: { from: 8000, to: 90000, burst: 800000, range: 18, fadeSeconds: 0.9 },
    ball: { to: 10, seconds: 0.45 },
    ring: { texture: 'assets/images/ring.png', to: 18, seconds: 0.8 },
    flash: { alpha: 0.8, seconds: 0.5 },
    shake: { rays: 0.06, burst: 0.35, seconds: 0.6 }
  },
  // How long a walking copy stays under the copy that replaces it to play its clip (end-cinematic.ts, swap).
  swapOverlapSeconds: 0.8,
  // Between two copies starting a clip (end-cinematic.ts).
  staggerSeconds: 0.6,
  watchRadius: 2.8,
  friendDistance: 0.8,
  sparks: 90,
  flashIntensity: 150000,
  sparkTexture: 'assets/images/spark.png',
  villain: {
    rootHeight: 1.0,
    // Wider apart since 26 Nov (founder: "les yeux rouges sont un peu mal placés sur le héros corrompu, trop
    // rapprochés"; they were at -0.046 and 0.044, the rig's own eye points): set by his eye, not measured again.
    eyes: [
      { x: -0.061, y: 2.842, z: 0.086 },
      { x: 0.059, y: 2.842, z: 0.086 }
    ],
    eyeSize: 0.035
  }
}

// The three consoles. Which aid each gives is drawn at the start of every round (founder, 24 Nov: "une console ne
// donne pas forcément tel effet, il faudrait tirer au début de partie quelle console fait quoi"; consoles.ts, synced
// in ConsoleState.aid); `aid` here is only the order before the first draw.
// `name` is the key shared with CONSOLE_SPOTS; `place` is what players read, the plan's name for the console's room.
const placeOf = (name: string): string => CONSOLE_SPOTS.find((spot) => spot.name === name)?.place ?? name
export const CONSOLE_AIDS = [
  { id: ConsoleId.West, name: 'West', place: placeOf('West'), aid: AidKind.RingTurrets },
  { id: ConsoleId.North, name: 'North', place: placeOf('North'), aid: AidKind.ReactorLock },
  { id: ConsoleId.East, name: 'East', place: placeOf('East'), aid: AidKind.Supply }
]
// What players read for each aid.
export const AID_LABEL: Record<number, string> = {
  [AidKind.RingTurrets]: 'Ring turrets',
  [AidKind.ReactorLock]: 'Reactor lock',
  [AidKind.Supply]: 'Supplies'
}
// What the console's reboot announces: what it does now.
export const AID_SUMMARY: Record<number, string> = {
  [AidKind.RingTurrets]: 'both ring turrets online',
  [AidKind.ReactorLock]: `reactor turrets, force field, the ${CREATURE.name} on your map`,
  [AidKind.Supply]: `team healed, +${Math.round(SUPPLY.damageBoost * 100)}% damage to the end`
}
// The turrets and the aid that powers each: two in the ring (the ring turrets), two in the reactor (the reactor lock),
// whichever console drew it.
export const TURRET_POSTS = [
  { id: 0, aid: AidKind.RingTurrets, x: TURRET_SPOTS.west.x, z: TURRET_SPOTS.west.z },
  { id: 1, aid: AidKind.RingTurrets, x: TURRET_SPOTS.east.x, z: TURRET_SPOTS.east.z },
  { id: 2, aid: AidKind.ReactorLock, x: REACTOR_TURRET_SPOTS[0].x, z: REACTOR_TURRET_SPOTS[0].z },
  { id: 3, aid: AidKind.ReactorLock, x: REACTOR_TURRET_SPOTS[1].x, z: REACTOR_TURRET_SPOTS[1].z }
]

// Avatar animations for the heroes' actions, played on the upper body so the legs keep running (founder, 18 Nov;
// docs: interactivity/avatars/avatar-animations, "Animate only the upper body"). Stand-ins until the founder's own
// clips (docs/3d-spec.md): `builtIn` names are the documented default emotes, `src` files come from the Creator Hub
// Avatar Animations pack (NOTICE.md). The pack has no aiming clip: the shots use the built-in punch, an arm thrust
// forward. `minGapMs` keeps a fast weapon from restarting the clip on every click.
export const HERO_EMOTES = {
  baton: { builtIn: 'swingWeaponOneHand', minGapMs: 550 },
  // The Bulwark's combo (BATON_COMBO): the swing, then a jab of the other fist, then a two-handed blow.
  batonJab: { builtIn: 'punch', minGapMs: 450 },
  batonHeavy: { builtIn: 'swingWeaponTwoHands', minGapMs: 550 },
  // The Medic's pistol shot (24 Nov, founder: "le tir du pistolet du medic n'est pas agréable"; it played the punch):
  // the right arm straight ahead, a kick, made by tools/emotes/build-weapon-holds.py.
  // Its turned versions, as the Shooter's (SHOT_TURN): PISTOL_SHOT_TURNED.
  pistol: { clip: 'assets/animations/pistol_shot_emote.glb', minGapMs: 380 },
  shot: { builtIn: 'punch', minGapMs: 650 },
  throw: { builtIn: 'throw', minGapMs: 500 },
  charge: { builtIn: 'push', minGapMs: 500 },
  hurt: { builtIn: 'getHit', minGapMs: 700 }
}
// How each class holds its weapon (founder, 27 Nov: "améliorer le placement du bâton dans la main du bulwark, il le
// tient pas bien, le bâton est au mauvais endroit et pas bien rotaté, d'ailleurs quand on se déplace le bâton
// traverse la tête... le pistolet dans la main du medic est mal mis, et les mains du shooter sur l'arme sont pas
// encore parfaites"). Seen in the Explorer that day: the Bulwark and the Medic had no hold pose, so the avatar's own
// idle and run played under the weapon, an open hand, the maul out of the wrist and through the helmet at each
// stride, the pistol hanging past the fingertips; the offsets were set by eye.
// Now one Blender scene holds the official rig and the game's weapon models (tools/emotes/build-weapon-holds.py):
// - `position`, `rotation` (x y z w), `scale`: the model's Transform under the right hand's anchor, which is the
//   avatar's Avatar_RightHand bone (unity-explorer, AvatarBase.prefab), computed from the fist's own line on the rig
//   (tools/emotes/weapon_twin.py says how a frame of Blender becomes the scene's);
// - `idle` and `moving`: the upper-body loops the class holds it with, for each of the avatar's own gaits (the Shooter's:
//   SHOT_FEEL.aimClip and its turned versions). A first build held one frozen pose (founder, the same day: "t'as
//   juste figé les armes du medic et du bulwark quand ils courent, c'est juste feignant"). A clip on the upper body
//   replaces all of it, so each loop is the avatar's own idle, walk, jog or run, taken bone for bone from the
//   Explorer's source, with the weapon arm alone redone: the chest, the head and the free arm move as they always
//   do, the armed fist rides the chest and swings a share of what that arm would have swung. Each loop lasts one
//   stride of the avatar's own (2 s of idle, 1 s, 0.667 s, 0.533 s). A scene can start a clip but not say where
//   in it, so a moving loop comes as four files that start a quarter of a stride apart
//   (tools/emotes/make-phase-variants.py): the game reads where the legs are in their stride (GAIT,
//   src/client/gait.ts) and starts at once the file that matches, so chest and legs move together. A first version
//   had one file a stride and waited for its step (founder, 27 Nov: "l'animation met un petit moment à se
//   déclencher à la course, c'est pas instantané").
// The local player's clip is asked again every `refreshMs` (a masked emote reports nothing: it may have been cut;
// as long as the idle's loop, so the idle starts again where it ends) and `actionGapMs` after an action's emote, so
// the swing or the shot plays out first: the pistol's shot ends in the hold's own pose 0.67 s in; the built-in
// emotes' lengths were read from the Explorer's own files (one-handed swing, punch and throw 0.67 s, two-handed
// swing 1.5 s, push 1 s, hit 0.6 s).
// What it costs, from the Explorer's code (HeadIKSystem.cs, 27 Nov): while any emote plays, masked ones too, the
// avatar's head no longer turns to follow the camera, so a hero who holds a weapon looks where the clip looks.
// A computer ally cannot hold a clip (an NPC's emote ends when it moves): its weapon sits in its open hand at the
// same place, under the avatar's own walk.
export const WEAPON_HOLD = {
  maul: {
    src: 'assets/Models/weapons/shock_maul.glb',
    position: { x: 0.0723, y: 0.0578, z: -0.1298 },
    rotation: { x: 0.5125, y: -0.5691, z: -0.4303, w: 0.4778 },
    scale: 1,
    idle: 'assets/animations/maul_idle_emote.glb',
    moving: (gait: 'walk' | 'jog' | 'run', quarter: number) => `assets/animations/maul_${gait}_q${quarter}_emote.glb`
  },
  pistol: {
    src: 'assets/Models/blaster-kit/blaster-q.glb',
    position: { x: 0.0196, y: 0.1813, z: 0.0595 },
    rotation: { x: 0.765, y: -0.0557, z: 0.0667, w: 0.6382 },
    scale: 0.4,
    idle: 'assets/animations/pistol_idle_emote.glb',
    moving: (gait: 'walk' | 'jog' | 'run', quarter: number) => `assets/animations/pistol_${gait}_q${quarter}_emote.glb`
  },
  refreshMs: 2000,
  actionGapMs: { default: 900, pistol: 640, baton: 620, batonJab: 620, batonHeavy: 1400, throw: 620, charge: 950, hurt: 560 }
}
// Reading the local player's gait and stride (src/client/gait.ts).
// The gait: under `stillSpeed` m/s the avatar stands; a speed above `maxSpeed` is a move by the scene (a dash, a
// teleport), not a gait; the measured speed follows the real one at `smoothing` a second. Leaving a stand, the gait is
// taken at once from the keys (Shift runs, Control walks, else a jog), so the loop does not wait for the speed to
// build up; from `speedUpMs` later the speed decides, once it has said the same for `settleMs`.
// The stride: its phase runs from 0 to 1, 0 where the left foot passes the right one going forward. It is counted
// from the last time one foot passed the other (a pass counts once the feet have been `strideGap` metres apart the
// other way) at the gait's own pace (`strideMs`, the Explorer's clips' lengths), and before any pass, as a run
// starts, from where the feet are and which way they go, once they are `startGap` metres apart. `quarters`: how
// many files a moving loop comes in. With no stride read `overdueMs` after a start, the feet are taken as
// unreadable and a loop starts anyway.
export const GAIT = {
  stillSpeed: 0.6,
  maxSpeed: 16,
  smoothing: 25,
  speedUpMs: 450,
  settleMs: 200,
  strideGap: 0.15,
  startGap: 0.07,
  strideMs: { walk: 1000, jog: 667, run: 533 },
  quarters: 4,
  overdueMs: 500
}
// The Medic's shot with the chest turned toward the aim, for a Medic who runs one way and shoots another (founder, 27
// Nov: "autant mettre le tps sur le medic et lui mettre la rotation du perso au tir aussi"): the same angles and the
// same choice as the Shooter's poses (SHOT_TURN), `turn` being L45, L80, R45 or R80.
export const PISTOL_SHOT_TURNED = (turn: string) => `assets/animations/pistol_shot_${turn}_emote.glb`
// The two cutscenes (founder, 27 Nov: "avoir des cutscenes dramatiques, que ce soit pour les premières secondes,
// comme une cutscene où l'équipe alphateam arrive sur la lune, avec un UI qui explique un peu le lore en mode
// communication qui vient du QG terrestre. Et aussi la cut scene où le mimic apparaît, là c'est un peu anecdotique,
// filmé de loin, le mimic n'est pas impressionnant ni vraiment annoncé de manière dramatique, il traverse juste un
// sol jaune"). The transmission is a cutscene's own overlay, in the manner of a codec call (his word the same day:
// "si c'est dans une cutscene c'est acceptable, un peu dans le style metal gear solid... L'équipe alpha 01 peut
// recevoir des infos visuelles"), not a panel of the HUD.
//
// The arrival (src/client/arrival.ts), once a visit, before the first steps in the lobby, skipped by E, Space or a
// click: three shots in the ship's own coordinates, each from a place seen in the Explorer that day (the lobby's
// module from the Moon's ground, low, the comet over its dome; the Earth through the dome; the three capsules).
// Never from above: seen from the sky the station shows no roof and the ground's edge. `lines`: what Earth says,
// each from its second on, typed over `typeSeconds` (these are the first version's, kept with the three shots; the
// landing has its own, LANDING.lines, rewritten since).
export const ARRIVAL = {
  shots: [
    { seconds: 4.2, fov: 55, from: { x: 40, y: 1.5, z: -36 }, to: { x: 40, y: 2.1, z: -25 }, lookFrom: { x: 40, y: 5.5, z: -2 }, lookTo: { x: 40, y: 4.5, z: -2 } },
    { seconds: 4.2, fov: 60, from: { x: 40, y: 2.2, z: 7.2 }, to: { x: 40, y: 2.4, z: 6.2 }, lookFrom: { x: 40, y: 9.5, z: -9 }, lookTo: { x: 40, y: 2.6, z: -4 } },
    { seconds: 4, fov: 50, from: { x: 40, y: 2.4, z: 6.2 }, to: { x: 40, y: 2, z: 3 }, lookFrom: { x: 40, y: 2.3, z: -4 }, lookTo: { x: 40, y: 2.2, z: -4 } }
  ],
  lines: [
    { from: 0.5, text: 'Alpha team, this is Earth HQ. Touchdown confirmed.' },
    { from: 4.4, text: 'Station Alpha-01 went dark nine hours ago. Its last signal: something came up from the reactor.' },
    { from: 8.6, text: 'It takes a host. Suit up, board the station, end it.' }
  ],
  speaker: 'EARTH HQ',
  channel: 'PRIORITY CHANNEL  //  384 400 KM',
  portrait: 'assets/images/ui/comms-hq.png',
  typeSeconds: 1.3,
  // How loud the radio is as each line comes on the air (sounds.ts, SFX.radioIn).
  radioVolume: 0.55
}
// The arrival's picture since 28 Nov (founder, of the three shots above: "j'apprécie ton effort mais j'aimerais plutôt
// un gros plan en contre-plongée du vaisseau de l'équipe qui arrive sur la lune, pas besoin de faire des cuts et de
// montrer l'environnement, même si gardons cette cutscene dans le cas où je voudrais la remettre... une cutscene
// dramatique où on comprend que l'équipe arrive sur la lune"): 'landing', the team's dropship coming down (LANDING,
// src/client/landing.ts); 'tour', the three shots of 27 Nov (ARRIVAL.shots), kept.
export const ARRIVAL_CUT: 'landing' | 'tour' = 'landing'
// The landing, two shots (founder, the same day, of the view from the ground alone: "franchement c'est pas mal du
// tout bravo... la vue en contre-plongée il faut la garder, mais je m'étais trompé je voulais une vue en plongée,
// donc je propose que la première partie soit en plongée puis la deuxième on garde la contre-plongée"):
// - the dive, `dive.seconds` long: from above and ahead of the ship's nose, `dive.eye` from it at first and
//   `dive.eyeEnd` at the cut, looking down at it and at the Moon's ground coming up under it. It looks south, away
//   from the station, steeply: the station has no roof to show and the ground's image ends 124 m south of the pad;
// - then from the Moon's ground, close under the dropship's front quarter, looking away from the station too, so
//   the picture is the ship, the sky and the Earth behind it (seen from `camera`, the Earth stands a little to the
//   ship's right and above it: its place in the sky box, assets/images/sky/south, measured the same day).
// The start (founder, 28 Nov, of the first seconds in the World: "on se voit dans le lobby avant que la cutscene se
// déclenche, d'ailleurs c'est à ce moment-là que les portes des capsules s'ouvrent devant nous, on peut améliorer le
// timing"): the screen is black from the scene's first frame until the cutscene, which opens out of it over
// `fade.start`; the capsules' doors are held shut meanwhile and open as the picture opens on the lobby, in front of
// the newcomer. Whoever gets no cutscene (a class already worn, a match under way) has the black lifted at once; so
// does anyone the game's state has not reached after `fade.giveUp` seconds.
// The end (founder: "il faudrait qu'à la fin de la cutscene on ait une transition car là on voit juste la caméra qui
// bouge donc on comprend pas si le perso était dans le vaisseau ou déjà dans le lobby"): the picture goes to black
// over `fade.out`, stays black `fade.hold` seconds while the airlock is heard and the camera comes back unseen, and
// opens over `fade.in` on the newcomer where the game puts them, in the lobby, facing the capsules and the Earth (his
// word the same day: the spawn is not to change). The outer airlock they came through is on the wall ahead
// (OUTER_AIRLOCK).
// Places are ship-local, as everywhere; `camera` and `aim` are counted from `pad`, where the ship stands for good
// once landed, its nose `yaw` degrees from north (the station's side).
// - The descent: the pads come down from `from` metres over `seconds`, braking steadily, `sink` m/s left at the
//   touch; the ship starts `approach.back` metres behind its pad, its nose `approach.pitch` degrees up, and
//   straightens as it brakes. In flight the legs hang `legDrop` lower; at the touch they take the weight and spring
//   (`settle`). The engines cut `cutAfter` seconds after the touch.
// - From the ground the camera creeps from `camera.from` to `camera.to` over its shot and follows the ship; from
//   `aim.from` seconds it slides to the landed picture, `aim.at`, reached at the touch.
// - `engines`: the four bells in the ship's own frame (tools/ship/build-dropship.py). Each burns a flame
//   (`flame`: its sprite, its top inside the bell `top` metres over the pads, `length` long, shortened by the ground)
//   and a glare at its mouth (`glare`); a light under the belly (`light`), a pool of light on the ground under the
//   ship (`pool`: a scene light does not show on the Moon's ground, an unlit image), dust from `dust.from` metres
//   down, in three rates, and a burst at the touch. The picture trembles with the engines (`shake`, degrees).
// - `lines`: what Earth says over it, as ARRIVAL.lines, its panel `panelBottom` px from the screen's foot, mostly
//   over the black bar, so the pads' touch stays in the picture; the sound is one file on the cutscene's clock
//   (tools/audio/build-mimic-sounds.py, landing_A, whose TOUCHDOWN is `seconds`), the music under it at `musicDuck`.
//   Rewritten on 28 Nov (founder, of the first ones: short is good, "mais ça veut plus ou moins rien dire"; nine
//   hours of silence was too short, "it takes a host" told nothing; then, of a draft: a text may tell the player
//   what to do, "sa mission officielle est d'investiguer sur ce qui s'est passé, et remettre en marche les fonctions
//   vitales du vaisseau, les consoles, et purger le réacteur"; "le jeu marche sans les consignes mais il faut que
//   les joueurs puissent s'y appuyer"): how long the station has been silent, the odd last call (someone was no
//   longer themselves: the possession to come, not explained), then the mission in the match's own order, the
//   base's systems to restore in the hunt and the purge in the final, and where the reactor is. The consoles are
//   not named and the purge's reason is only what Earth can read from afar (founder, the same evening, of a version
//   that said "from its consoles" and "whatever silenced the crew came from there": "ne dis pas consoles, quand on
//   le lit ça veut rien dire. Restore etc est suffisant"; "ça spoil trop. On peut juste dire qu'il faut purger le
//   réacteur car il a l'air corrompu"). The team is
//   "Alpha team" (his word, 27 Nov: "l'équipe alphateam"; the dropship's roof reads ALPHA as the first line comes)
//   and the place "the base", the word the purge's announcement already uses. Each line stays
//   about 18.5 characters a second (subtitles for adults are held under 20). The first two run over the descent,
//   the mission once the ship is down; the last is still on the air when the picture closes and is read over the
//   black, which holds until `linesEnd` (a skipped cutscene cuts the transmission and holds `fade.hold`).
export const LANDING = {
  body: 'assets/Models/ship/dropship.glb',
  gear: 'assets/Models/ship/dropship_gear.glb',
  pad: { x: 44, z: -44 },
  yaw: -14,
  from: 40,
  seconds: 7,
  sink: 0.9,
  approach: { back: 5, pitch: 7, roll: 1.6 },
  legDrop: 0.3,
  settle: { seconds: 0.22, hz: 1.3 },
  cutAfter: 0.3,
  total: 14,
  // Where the ship stands for good once the cutscene is over, seen from the lobby (founder, 28 Nov: "le modèle du
  // vaisseau est super dans la cutscene mais trop petit dans le monde quand on le regarde du hublot. Il a l'air
  // minuscule... soit on fait visuel de petit vaisseau soit on augmente un peu la taille et/ou la distance"). On its
  // pad it stood 52 m from the spawn, nose on, a third of it showing beside the airlock's pier. Parked, it stands in
  // the line from the spawn through the window east of the airlock, turned three quarters, `scale` times its size.
  // The cutscene looks away from the station and shows no landmark, so the two places are never compared.
  // A first try stood it 21 m from the wall at 1.3 times its size (founder, the same night: "trop proche du hublot...
  // la taille est pas réaliste, ça sort un peu du truc"): its own size since, and 27 m from the wall.
  parked: { x: 50.6, z: -42, yaw: -40, scale: 1 },
  dive: { seconds: 4, fov: 50, eye: { x: 3, y: 20, z: 11.5 }, eyeEnd: { x: 3.5, y: 12.5, z: 7 }, aim: 1.2 },
  fade: { start: 0.6, out: 0.7, hold: 1.4, in: 0.9, giveUp: 12 },
  camera: { fov: 60, from: { x: 3.6, y: 0.4, z: 11.8 }, to: { x: 2.9, y: 0.5, z: 10 } },
  aim: { height: 2.6, from: 4, at: { x: -1, y: 3.3, z: 0.3 } },
  panelBottom: 12,
  engines: [
    { x: -4.1, z: 0.7 },
    { x: 4.1, z: 0.7 },
    { x: -4.1, z: -2.5 },
    { x: 4.1, z: -2.5 }
  ],
  flame: { texture: 'assets/images/engine-flame.png', top: 1.5, length: 6, width: 1.7, glow: 2.8, flicker: 0.16, dieSeconds: 0.35 },
  glare: { texture: 'assets/images/spark.png', height: 0.8, size: 2.2, glow: 4.5, coolSeconds: 1.6 },
  light: { color: { r: 0.62, g: 0.8, b: 1 }, intensity: 260000, range: 45, height: 0.5 },
  pool: { texture: 'assets/images/spark.png', size: 16, glow: 3.5, from: 44 },
  dust: { texture: 'assets/images/dust.png', from: 15, rates: [45, 100, 150], burst: 220, lifetime: 1.6, speed: { start: 5, end: 13 }, size: { start: 1.2, end: 2.6 }, grow: 2.8, alpha: 0.6 },
  shake: { far: 0.1, near: 0.75, touch: 2.2, touchMs: 750 },
  sound: 'assets/sounds/game/landing.ogg',
  volume: 0.95,
  musicDuck: 0.3,
  lines: [
    { from: 0.5, text: 'Alpha team, this is Earth. The Moon base went silent three weeks ago.' },
    { from: 4.2, text: "Its last call was in the commander's voice. The words were not his." },
    { from: 7.8, text: "Your mission: find out what happened, and restore the base's vital systems." },
    { from: 11.9, text: 'Purge the reactor at its heart. Our readings show it corrupted.' }
  ],
  linesEnd: 15.6
}
// The lobby's outer airlock (founder, 28 Nov: "ce serait super de faire un joli portail de sas vers l'extérieur comme
// si l'équipe était passée par là. Pas une vraie porte mais juste pour la cohérence"; the model:
// tools/ship/build-outer-airlock.py): against the lobby's south wall, at its inner face, between the two windows
// there, facing the dropship's pad. Shut for good: it tells where the team came in.
export const OUTER_AIRLOCK = { model: 'assets/Models/ship/outer_airlock.glb', x: 40, z: -14.8 }
// The Moon's ground near the pad, close up (src/client/landing.ts): a see-through layer of grain, pebbles and small
// craters over the sky box's ground image, whose texels are 20 cm (tools/vfx/make-regolith-detail.py), `tile` metres
// a repeat, from `from` to `to`, south of the lobby.
export const GROUND_DETAIL = { texture: 'assets/images/regolith-detail.png', tile: 26, from: { x: -60, z: -150 }, to: { x: 148, z: -16 }, height: 0.012 }
// The mimic's entrance (src/client/entrance-camera.ts), ENTRANCE_SECONDS for everyone: a boss "needs to do something
// to introduce himself to the player and start the fight off with a BANG", its name on the screen (Mike Stout, "Boss
// Battle Design and Structure", Game Developer, 2010, beat 2). Seconds from the phase's start: the reactor's floor
// under a red light that flickers, filmed from the deck; the mimic comes up from `riseAt` over `riseSeconds`, the
// camera tilting up with it; it stands, filmed from below and from the side; at `roarAt` it strikes, a ring runs
// out over the deck, the light bursts and the picture shakes; its name from `cardAt`. `shots`: places counted
// from the reactor's centre.
export const ENTRANCE_SHOT = {
  riseAt: 1.7,
  riseSeconds: 2.6,
  roarAt: 6,
  cardAt: 6.15,
  light: { intensity: 90000, flash: 520000, range: 14, height: 0.7, flashMs: 320 },
  ring: { texture: 'assets/images/ring.png', to: 18, ms: 850 },
  shake: { rise: 0.45, roar: 2.4 },
  name: CREATURE.upper,
  line: 'UNKNOWN ORGANISM  //  REACTOR CORE  //  ALPHA-01',
  shots: [
    { seconds: 1.7, fov: 50, from: { x: 0.9, y: 0.45, z: -3.4 }, to: { x: 0.6, y: 0.5, z: -2.9 }, lookFrom: { x: 0, y: 0.25, z: 0 }, lookTo: { x: 0, y: 0.4, z: 0 } },
    { seconds: 2.5, fov: 50, from: { x: 0.6, y: 0.5, z: -2.9 }, to: { x: -0.5, y: 0.8, z: -3.3 }, lookFrom: { x: 0, y: 0.5, z: 0 }, lookTo: { x: 0, y: 1.9, z: 0 } },
    { seconds: 1.8, fov: 40, from: { x: -2.7, y: 0.55, z: -1.5 }, to: { x: -1.7, y: 0.95, z: -2.7 }, lookFrom: { x: 0, y: 1.7, z: 0 }, lookTo: { x: 0, y: 1.8, z: 0 } },
    { seconds: 1.7, fov: 55, from: { x: 0, y: 1.3, z: -5 }, to: { x: 0, y: 1.6, z: -6.6 }, lookFrom: { x: 0, y: 1.6, z: 0 }, lookTo: { x: 0, y: 1.5, z: 0 } }
  ]
}
// The breach (src/client/breach.ts; founder, 28 Nov, of the entrance: "ce serait pas mal de faire apparaître des
// traces noires sur le réacteur là où le mimic apparaît... car là il a juste l'air de le traverser"): what the mimic
// does to the reactor's top as it comes out. Seconds on the entrance's clock: black cracks run out from the plate's
// middle from `cracks.from`, from a star `cracks.start` of their size to `cracks.size` metres across over
// `cracks.seconds`, and `cracks.roarGrow` further when it strikes (ENTRANCE_SHOT.roarAt); the breach itself opens
// `stain.before` seconds before the body rises (ENTRANCE_SHOT.riseAt), `stain.size` metres across; `clots.count`
// clots of its black matter swell round the hole one after the other from `clots.from`, `clots.radius` metres
// out, `clots.size` across. `lift`: how far over the plate the images lie, under the attacks' shapes (8 cm).
export const BREACH = {
  // 7.2 m: with the jump at the strike they stay on the platform's flat top, about 4.1 m from its middle (at 10.5 m
  // their tips hung over its sloping skirt: seen from above in the Explorer).
  cracks: { texture: 'assets/images/breach-cracks.png', size: 7.2, from: 0.5, seconds: 2.4, start: 0.14, roarGrow: 1.1 },
  stain: { texture: 'assets/images/breach-stain.png', size: 4.8, before: 0.35, seconds: 0.9 },
  // The clots are in the Parasite's matter, and one in `spiked` carries `spikes` spikes that bristle as the walls'
  // growths do, itself `spikedSize` of its size (founder, 30 Nov: the growths' new look "inclut aussi le visuel des
  // boules qui sont sur le centre du réacteur et qui doivent aussi faire des dégâts").
  clots: { count: 14, from: 1.3, every: 0.14, popSeconds: 0.28, radius: { min: 0.9, max: 2.4 }, size: { min: 0.24, max: 0.62 }, spiked: 2, spikes: 7, spikedSize: 0.85 },
  // And the breach hurts as a growth does (server/growths.ts, GROWTH_CONTACT): who stands within `hurtRadius` metres
  // of its middle, the black of the hole and its clots, from the hunt on.
  hurtRadius: 2.5,
  lift: 0.015
}
// The switch: the host's possession on the whole body, played once at the contact (founder, 21 Nov: impact, grip,
// takeover; 2.63 s, made in Blender on the official rig by tools/emotes/build-possession.py). The avatar is hidden at
// the reveal (POSSESSION_FX.revealAt), just after the clip ends.
export const POSSESSION_EMOTE = 'assets/animations/possession_emote.glb'
// What everyone sees at the contact (founder, 21 Nov: "ce qui va faire la différence c'est surtout les effets des
// tentacules du mimic et de son apparition autour du joueur"; 30 Nov: round the host's own skeleton, no cocoon, "un
// parasite extraterrestre qui vient pour contrôler"). Seconds from the contact, measured on each client:
// - impact: a red flash, a shock wave on the floor and sparks (flashSeconds, waveSeconds, waveRadius);
// - the black pool spreads under the host (pool*), a red light beats over it like a heart, faster and faster
//   (light*, heart: beats a second at first and at the reveal), motes rise (motesFrom);
// - the catches (possession-fx.ts, CATCHES): tentacles whip out of the pool's rim, catch the host's ankles, wrists
//   and waist, pull taut and hold; a thick one rises behind and plunges into the nape of the neck; each leaves clots
//   of matter where it holds, and once the neck is taken the matter takes the skull and the chest (TAKEN). A clot
//   pops over `grip.popSeconds`, overshooting to `grip.overshoot` times its size, then trembles; swells of matter
//   run up a holding tentacle into the host, `grip.swellFrom` a second at first, `grip.swellTo` at the reveal;
// - from `grip.joinFrom` everything thickens by `grip.joinGrow`;
// - the reveal: the avatar is hidden, the hold is gone (a white-red flash, black shards, sparks, a wider wave) and
//   the full-size mimic stands in its place, overshooting its size before it settles (pop*).
// The camera starts close on the impact and pulls back to frame the boss (camera, in metres from the host).
export const POSSESSION_FX = {
  flashSeconds: 0.35,
  flashSize: 2.6,
  waveSeconds: 0.6,
  waveRadius: 4.5,
  sparkTexture: 'assets/images/spark.png',
  ringTexture: 'assets/images/ring.png',
  poolFrom: 0.05,
  poolSeconds: 0.7,
  poolRadius: 1.35,
  poolGrowth: 0.25,
  motesFrom: 0.3,
  grip: { popSeconds: 0.16, overshoot: 1.35, tremble: 0.07, joinFrom: 2.3, joinGrow: 0.7, swellFrom: 1.2, swellTo: 3.2 },
  heart: { from: 1.6, to: 6 },
  // After the reveal (seconds from it): the new boss roars at `roarAt` for `roarSeconds` (its spikes thrown out, a
  // second wave over the deck, the light and the camera's shake again), and from `cardFrom` a card on every screen
  // says who is the Parasite now and what to do (hud.tsx).
  // `glow`: the share of the light's intensity that stays under the new boss until the shot ends.
  reveal: { cardFrom: 0.25, roarAt: 0.35, roarSeconds: 1.0, glow: 0.85 },
  revealAt: 2.6,
  burstSeconds: 0.3,
  burstFlashSize: 5,
  burstWaveRadius: 8,
  popSeconds: 0.45,
  popFrom: 0.35,
  popOvershoot: 1.15,
  light: { intensity: 120000, burst: 400000, range: 10, height: 1.2 },
  // The camera cuts in (enterSeconds), drifts back a little through the grip, then pulls back from pullFrom on.
  camera: { fov: 55, enterSeconds: 0.15, near: 2.7, nearHeight: 1.55, far: 7, farHeight: 3.6, drift: 0.15, focusFrom: 1.2, focusTo: 2.3, pullFrom: 2.2, shake: 0.09, shakeSeconds: 0.25 },
  // Particles: at most this many alive per emitter (particle-system skill: keep the scene under 1,000 in all).
  particles: { impact: 80, motes: 80, sparks: 140, shards: 60, smoke: 30 },
  // The visuals stay this long after the reveal, for the last particles and the pool draining.
  lingerSeconds: 2.4
}
// A downed hero sits on the floor until revived: a built-in emote that loops on its own, on the player and on the
// computer allies. A hurt pose made on the official rig on 22 Nov (tools/emotes/build-downed.py: a fall, then lying
// back on an elbow, a hand on the belly) was dropped the same night (founder: "si ça fait bugger, laisse tomber"):
// on the allies it came late, then broke into a wrong pose; on the player it never showed. The clips' data checked
// clean against the possession's; the cause was not traced in the Explorer.
// On a computer ally the sit is played again `npcReplayMs` after the down (founder, 22 Nov: a Medic downed while
// walking stood on as "DOWN"; likely the Explorer's smoothing of its last move, which cancels an emote on an NPC).
export const DOWNED_POSE = { seated: 'sittingGround1', npcReplayMs: [500, 1500] }
// An ally walking toward the same goal that has not moved `minMove` metres in `ms` is stuck: it gives the goal up and
// the server logs where (founder, 22 Nov: a Medic sent to a console stood still in the middle of a room for over a
// minute; the round's stats showed 0 panels on that console).
export const BOT_STUCK = { ms: 4000, minMove: 0.5 }

// The placeholder mimic's walk on its lower tentacles (founder, 18 Nov: "un mouvement franc et exagéré quand il
// marche"). In body units (1 at the hunt's scale). Each leg plants its foot and pushes it back (stance), then lifts it
// high and swings it forward in an arch (swing); the three legs step one after the other. The cycle follows the
// distance travelled, so feet do not slide, up to maxCyclesPerSecond.
// How fast the computer mimic's body turns, in degrees a second (founder, 23 Nov: it should not turn with every change
// of way, "juste ses pattes vont dans ce sens", a living thing unlike any other): toward its prey when it has one,
// else slowly toward where it goes; its legs step the way it moves whatever the body faces (mimic-visual.ts).
export const MIMIC_TURN = { preyDegPerSecond: 150, wanderDegPerSecond: 70 }

export const MIMIC_GAIT = {
  // Distance the body travels during one full cycle of the three legs.
  cycleLength: 3,
  maxCyclesPerSecond: 3,
  // Share of a cycle a foot stays on the floor.
  stance: 0.5,
  // How far a foot reaches ahead and behind its rest spot, how high it lifts at mid-swing, and how far out a lifted
  // foot flares (share of the lift).
  reach: 0.7,
  lift: 0.85,
  flare: 0.5,
  // Where each foot rests around the body, and where each leg leaves the body.
  footRadius: 1.2,
  hipRadius: 0.32,
  // A leg keeps about this length: a foot drawn closer raises the knee, as a spider's leg does. Checked in a side and
  // top view of the cycle before the build (18 Nov): no leg folds through the body.
  legLength: 1.9,
  // The body bounces on each step and sinks a little while walking.
  bob: 0.16,
  crouch: 0.08,
  // Speed (body units a second) at which the walk is at full size.
  fullAt: 2.5
}

// Who the hunt mimic goes after (founder, 18 Nov: it focused the player; "pas farmable", keep the small challenges).
// Each hero has a threat that rises with what they do to the mimic and fades on its own; the mimic chases the
// highest, adding how close and visible each hero is. Threat gives nothing else (no infection, no score), so there is
// nothing to farm with it.
export const MIMIC_AGGRO = {
  // Being close and in sight: up to `proximity` at point blank, nothing at the sight range.
  proximity: 30,
  // Per point of damage dealt to it; the Bulwark's count double (its role: "Protects").
  perDamage: 1,
  bulwarkFactor: 2,
  // One-off: a stun.
  // A console calls the mimic (founder, 22 Nov): each panel solved has a chance, set by how far the console has come
  // (consoleCallChance[k] for its k-th panel), to bring the mimic onto whoever solved it, locked on them (consoleLock
  // below), whatever else it does; a panel that fails its roll makes no noise at all. His words: a little chance at
  // the 1st, more and more, most of the time but not always at the 3rd, even more but not always at the 4th; then
  // "augmenter le 1er et le 2e, genre 25 puis 45". For one console worked through: called at panel 1 25% of the
  // time, 2 34%, 3 27%, 4 12%, never 3%. Replaces the anger
  // by threat of 21 Nov: a Bulwark hitting the mimic outweighed any panel (11 panels of his drew it only while the
  // Bulwark was down), and the 3rd-panel threshold tried on 22 Nov left the first two panels always safe.
  stun: 60,
  consoleCallChance: [0.25, 0.45, 0.65, 0.8],
  // What a call adds to the worker's threat, so the mimic still wants them once the lock ends.
  consoleCallThreat: 80,
  hearingRange: 100,
  // The console lock (founder, 21 Nov: a teammate should sometimes have to take over a console the mimic will not let
  // its worker finish): when it turns to a hero who solved a panel within `consoleLockWindowMs`, it stays on them,
  // whatever the others do, until it lands one hit on them or `consoleLockMs` runs out. His test of 21 Nov: the
  // allies who follow him pulled it off him within 4 to 8 s, before it ever hit him. 12 s: about 6 s to cross the
  // ship at a sprint (64 m at 10.8 m/s), and time to catch someone who runs.
  consoleLockMs: 12000,
  consoleLockWindowMs: 4000,
  // Threat halves every halfLifeMs: nobody banks it, everyone has to keep acting.
  halfLifeMs: 3000,
  // It turns to another hero only when they reach switchFactor times its target's threat (World of Warcraft's aggro
  // rule: 110% of the current target's threat in melee, 130% at range; here one threshold), so it does not flicker.
  switchFactor: 1.3,
  // Once it turns to a hero it stays on them at least this long (a simulation of the rule showed it dithering
  // between a tank and a noisy console every 1 to 3 s without it).
  commitMs: 3000,
  // If it lands no hit on its target for frustrationMs, it gives up on them for ignoreMs and turns to another hero it
  // knows of: nobody holds it forever by running in circles or by tanking.
  frustrationMs: 8000,
  ignoreMs: 6000,
  // How often it weighs its targets, and how long it keeps in mind a hero who hit it or made noise out of its sight.
  thinkMs: 500,
  awareMs: 3000
}
