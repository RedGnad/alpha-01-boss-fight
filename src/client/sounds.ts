import { AudioSource, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { ClassId } from '../shared/classes'
import { ConsoleState, Minion } from '../shared/components'
import { AttackKind, ENTRANCE_SHOT, Phase, MimicMode } from '../shared/config'
import { room } from '../shared/messages'
import { findHeroPosition, getMatchState, getMimic, getMyAddress, getPlayers } from './state'
import { shipEntities } from './ship-space'

// One music per moment and a sound on every warning and interaction (docs/state.md, page 4). Since 23 Nov (founder:
// "il nous faut du son... et de la musique épique"): music from OpenGameArt (the hunt's and the final's chosen by the
// founder on 24 Nov), and effects built with ffmpeg from real CC0 recordings (Freesound), by
// tools/audio/build-sounds.sh; sources and licences in docs/audio-sources.md and NOTICE.md. The ship hums under
// everything, looped.
// Nothing starts or stops dry (founder, 24 Nov: "on coupe pas les musiques sèchement, on lance pas sèchement de 0 à
// 100"): a music rises over MUSIC_FADE.inSeconds while the one before falls over outSeconds, on decks of their own; a
// music loops on its own source (MUSIC); an effect cut short fades out over SFX_FADE_MS. The hunt's music starts as the mimic comes out (founder, 26 Nov: "il faut
// que la musique de la chasse joue plus tôt car là quand le mimic apparaît c'est le silence complet"; there was none in
// the entrance since 24 Nov, and the hunt's then took MUSIC_FADE.inSeconds to rise).
// Global sounds play at a constant volume on the desktop client (docs: 3d-content-essentials/sounds);
// the sources ride the camera, so they stay close to the listener where sounds are positional.

// Each music loops on its source, played whole: each file ends a moment after its last note (tools/audio/build-sounds.sh)
// so it starts again at once (founder, 24 Nov: "on n'a pas le morceau jusqu'au bout ?"; then "ça a l'air de bien se
// relancer tout de suite mais après ça s'arrête... ça skip une itération"): the restart on a second source of the same
// clip, the first removed once silent, went quiet soon after (cause not proven: the Explorer's clip cache counts its
// users). The Explorer now loops the clip itself, with no second source and no timing of ours.
const MUSIC = {
  lobby: { clip: 'assets/sounds/game/music-lobby.ogg' },
  fight: { clip: 'assets/sounds/game/music-hunt.ogg' },
  final: { clip: 'assets/sounds/game/music-final.ogg' },
  // The end of a match, won or lost (founder, 24 Nov: "2A pour victoire et défaite"): Vitalezzz's "Claimed by the Void".
  end: { clip: 'assets/sounds/game/music-end.ogg' }
}
const MUSIC_VOLUME = 0.35
const MUSIC_FADE = { inSeconds: 2.5, outSeconds: 2 }
const SFX_FADE_MS = 250
const SHIP_HUM = { clip: 'assets/sounds/game/ship-hum.ogg', volume: 0.3 }

export const SFX = {
  // The base's siren: the purge, the rush of the switch.
  warning: 'assets/sounds/game/siren.ogg',
  // The mimic's sounds (founder, 24 Nov: an alien of "l'altérité", metal, machine or ether, no voice, nothing wet),
  // designed by tools/audio/build-mimic-sounds.py and picked by ear: its core charging before every move, each move's
  // strike, a hero it hits.
  windup: 'assets/sounds/game/mimic-windup.ogg',
  slam: 'assets/sounds/game/mimic-slam.ogg',
  spin: 'assets/sounds/game/mimic-spin.ogg',
  dash: 'assets/sounds/game/mimic-dash.ogg',
  contact: 'assets/sounds/game/mimic-contact.ogg',
  // Each foot it sets down (founder, 24 Nov: the Medic's first laser, "si on l'utilisait pour chaque pas du mimic ce
  // serait super, en moins fort"), shortened.
  step: 'assets/sounds/game/mimic-step.ogg',
  // The heroes' attacks (founder, 24 Nov: "ce sont les attaques qui font du bruit, pas leur landing sur le mimic"):
  // the Bulwark's baton swing, the Medic's pistol; the Shooter's laser rifle below (shot).
  batonSwing: 'assets/sounds/game/baton-swing.ogg',
  // The baton landing on the mimic or a small one (founder, 26 Nov, "oui" to "l'impact de la matraque reste muet,
  // c'est le plus gros manque restant pour le bulwark"): a short blow on a dense matter that rings, after the swing.
  batonHit: 'assets/sounds/game/baton-hit.ogg',
  // The Medic's pistol: since 28 Nov his pick by ear on the listening page (code P2: Kenney's Sci-fi Sounds,
  // laserSmall_001, CC0).
  medicShot: 'assets/sounds/game/medic-shot.ogg',
  // The mimic brings out its small ones (founder, 26 Nov: it played the purge's siren, "c'est dommage"): a swell in
  // its own matter, then three small rings snapping out (build-mimic-sounds.py, summon_A).
  summon: 'assets/sounds/game/mimic-summon.ogg',
  // A small mimic's "bite" (a concept, it has no mouth) and its death.
  bite: 'assets/sounds/game/minion-bite.ogg',
  minionDeath: 'assets/sounds/game/minion-death.ogg',
  impact: 'assets/sounds/game/blast.ogg',
  // The purge's blast (founder, 27 Nov: the explosion "ne fait pas très energy blast"; it played `impact`, two
  // recorded explosions): an electric discharge over a low blow, a sweep leaving, electricity crackling out
  // (build-mimic-sounds.py, purge_A).
  purge: 'assets/sounds/game/purge-blast.ogg',
  // The mimic's death in the end cinematic, on its clock from END_CINEMATIC.death.raysAt: a zap for each shaft of light
  // over a rising bowed cymbal, then the burst (build-mimic-sounds.py, death_A). The berserk's start: a low bowed-metal
  // roar and a blow (berserk_A).
  mimicDeath: 'assets/sounds/game/mimic-death.ogg',
  berserk: 'assets/sounds/game/mimic-berserk.ogg',
  hurt: 'assets/sounds/game/hurt.ogg',
  heal: 'assets/sounds/game/heal.ogg',
  revive: 'assets/sounds/game/rise-up.ogg',
  click: 'assets/sounds/game/click.ogg',
  // Earth's radio as a line comes on the air (arrival.ts; founder, 28 Nov: the lines played `click`, the consoles'
  // own sound): a short scratch, his pick by ear on the listening page (code R8: Kenney's Interface Sounds,
  // scratch_003, CC0; build-mimic-sounds.py, AS_IS). Before it that day: the Apollo transmissions' own tone ("un bip
  // de trop à la fin", "pas un bip de four de fast food"), then a walkie-talkie's click and static ("bien mais pas
  // super"). Nothing plays when the transmission ends.
  radioIn: 'assets/sounds/game/radio-in.ogg',
  console: 'assets/sounds/game/console.ogg',
  stun: 'assets/sounds/game/stun.ogg',
  entrance: 'assets/sounds/game/rise.ogg',
  door: 'assets/sounds/game/door.ogg',
  switch: 'assets/sounds/game/possession.ogg',
  // A hero dies: the start of the old defeat theme, cut short (the end of a match has its music: MUSIC.end).
  lose: 'assets/sounds/game/lose.ogg',
  // The class capsule's doors, the sound that ships with the Creator Hub's "lab_capsule_door" (NOTICE.md).
  // Designed (build-mimic-sounds.py, capsule_A): the asset pack's own sound was a creaking hinge (founder, 24 Nov).
  capsule: 'assets/sounds/game/capsule-door.ogg',
  // The Shooter's round and the tick of a round that hits, from the founder's Rob a Base (NOTICE.md), in the game's
  // own format since 24 Nov (the .wav under assets/Audio was not heard), then a laser rifle (founder, 24 Nov: "c'est
  // censé être un fusil laser", Rob a Base's was "un tir de pistolet jouet"), designed by build-mimic-sounds.py.
  // Redone on 26 Nov from real recordings (founder: "le sfx du tir est vraiment nul"; it was two sine sweeps): a
  // gunshot's crack, a struck spring's sweep, a zap (build-mimic-sounds.py, rifle_D). Since 28 Nov his pick by ear on
  // the listening page, heard there in bursts at the rifle's own rate (code F4: Kenney's Sci-fi Sounds,
  // laserSmall_003, CC0), until 30 Nov ("ça fait trop jouet"): rifle_D again, his pick F5 on the third page.
  shot: 'assets/sounds/game/gun-shot.ogg',
  // The Shooter's charged shot (founder, 30 Nov: "un autre son pour le charged shot ce serait super aussi"; it
  // played the rifle's sound, louder): the rifle made deeper and longer, his pick C1 on the fourth listening page
  // (build-mimic-sounds.py, charged_A). Heard by the one who fires it: the others are not told a shot was charged.
  chargedShot: 'assets/sounds/game/charged-shot.ogg',
  hitmark: 'assets/sounds/game/hit-mark.ogg'
}

const POOL_SIZE = 6
// Sounds placed where they happen (founder, 24 Nov: "des sons placés dans l'espace"): heard from where the mimic, a
// small mimic or a hero is, within SPATIAL.range metres, quieter with distance (the Explorer's own falloff reaches
// hundreds of metres: audio-video skill), each play a little higher or lower (`vary`), so a repeated sound does not
// sound mechanical.
const SPATIAL = { voices: 8, range: 32, vary: 0.06 }
const MIMIC_STEP = { volume: 0.32 }
const STRIKES: Record<number, string> = { [AttackKind.Slam]: SFX.slam, [AttackKind.Spin]: SFX.spin, [AttackKind.Dash]: SFX.dash }

type Deck = { entity: Entity; clip: string; volume: number; target: number }
const decks: Deck[] = []
let currentMusic = ''
let lastMusicAt = 0
let duck = 1
let duckTarget = 1
const DUCK_PER_SECOND = 1.6
const pool: { entity: Entity; stopAt: number; volume: number }[] = []
const spatial: { entity: Entity; stopAt: number; volume: number }[] = []
let nextSpatial = 0
let pendingHurtAt = 0
// Attacks warned and not struck yet: their strike sound plays at `at` unless the attack is cancelled.
const strikes = new Map<number, { at: number; clip: string; x: number; z: number }>()
let nextVoice = 0
let lastPhase = -1
const consolesDone = new Set<number>()

function sourceOnCamera(): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent: engine.CameraEntity })
  return entity
}

function varied(): number {
  return 1 + (Math.random() * 2 - 1) * SPATIAL.vary
}

export function playSfx(clip: string, volume = 0.8, maxMs = 0, vary = false): void {
  const voice = pool[nextVoice]
  nextVoice = (nextVoice + 1) % pool.length
  AudioSource.createOrReplace(voice.entity, { audioClipUrl: clip, playing: true, loop: false, volume, global: true, currentTime: 0, pitch: vary ? varied() : 1 })
  voice.stopAt = maxMs > 0 ? Date.now() + maxMs : 0
  voice.volume = volume
}

// A sound from a place in the ship: spatial, a little varied, quieter with distance, not played beyond SPATIAL.range.
export function playSfxAt(clip: string, at: { x: number; z: number }, volume = 0.8, maxMs = 0): void {
  const ear = Transform.getOrNull(engine.CameraEntity)?.position ?? Transform.getOrNull(engine.PlayerEntity)?.position
  if (!ear) return
  const distance = Math.hypot(ear.x - at.x, ear.z - at.z)
  if (distance > SPATIAL.range) return
  const voice = spatial[nextSpatial]
  nextSpatial = (nextSpatial + 1) % spatial.length
  const level = volume * (1 - 0.7 * (distance / SPATIAL.range))
  Transform.getMutable(voice.entity).position = Vector3.create(at.x, 1.5, at.z)
  AudioSource.createOrReplace(voice.entity, { audioClipUrl: clip, playing: true, loop: false, volume: level, global: false, currentTime: 0, pitch: varied() })
  voice.stopAt = maxMs > 0 ? Date.now() + maxMs : 0
  voice.volume = level
}

// Where the mimic is: the computer mimic's body, or the boss's avatar.
export function mimicPosition(): { x: number; z: number } | null {
  const mimic = getMimic()
  // A player-boss first: the computer mimic's own entity stays where it stood at the switch, and what follows the
  // boss (its light, the berserk's ring and embers, its blows' sounds) stayed there with it (founder, 30 Nov: "la
  // lumière rouge n'est pas sur le boss quand il est en finale").
  const boss = getMatchState()?.bossAddress
  if (boss && mimic?.state.mode === MimicMode.Possessed) return findHeroPosition(boss)
  const body = mimic ? Transform.getOrNull(mimic.entity)?.position : undefined
  if (body && (body.x !== 0 || body.z !== 0)) return body
  return boss ? findHeroPosition(boss) : null
}

function minionPosition(id: number): { x: number; z: number } | null {
  for (const [entity, minion] of shipEntities(Minion, Transform)) if (minion.minionId === id) return Transform.get(entity).position
  return null
}

// A hero's attack: the Bulwark's baton swing, the Shooter's rifle, the Medic's pistol.
function weaponSound(classId: number): string {
  return classId === ClassId.Bulwark ? SFX.batonSwing : classId === ClassId.Shooter ? SFX.shot : SFX.medicShot
}

export function playMimicStep(at: { x: number; z: number }): void {
  playSfxAt(SFX.step, at, MIMIC_STEP.volume)
}

// The player's own attack, at the click: the baton's swing or the Medic's pistol (the Shooter's rifle: shooter.ts).
export function playWeaponSound(classId: number): void {
  if (classId === ClassId.Medic || classId === ClassId.Bulwark) playSfx(weaponSound(classId), 0.6, 0, true)
}

// Starts a music from its beginning, silent, looped, on a deck of its own; its volume then rises to `target`
// (musicSystem), and the deck is removed once it has faded out.
function startMusic(music: { clip: string }, target: number): void {
  const deck: Deck = { entity: sourceOnCamera(), clip: music.clip, volume: 0, target }
  AudioSource.create(deck.entity, { audioClipUrl: music.clip, playing: true, loop: true, volume: 0, global: true, currentTime: 0 })
  decks.push(deck)
}

function setMusic(music: { clip: string } | null): void {
  const clip = music?.clip ?? ''
  if (clip === currentMusic) return
  currentMusic = clip
  for (const deck of decks) if (deck.clip !== clip) deck.target = 0
  if (!music) return
  // Back to a music still fading out: it rises again from where it is.
  const fading = decks.find((deck) => deck.clip === clip)
  if (fading) fading.target = MUSIC_VOLUME
  else startMusic(music, MUSIC_VOLUME)
}

// The music steps back to this share of its volume (the dropship's landing plays over it, landing.ts), and returns.
export function duckMusic(share: number): void {
  duckTarget = share
}

function musicSystem(now: number): void {
  const dt = lastMusicAt > 0 ? Math.min(0.2, (now - lastMusicAt) / 1000) : 0
  lastMusicAt = now
  const before = duck
  duck = duckTarget > duck ? Math.min(duckTarget, duck + dt * DUCK_PER_SECOND) : Math.max(duckTarget, duck - dt * DUCK_PER_SECOND)
  for (const deck of [...decks]) {
    const step = (MUSIC_VOLUME / (deck.target > deck.volume ? MUSIC_FADE.inSeconds : MUSIC_FADE.outSeconds)) * dt
    const volume = deck.target > deck.volume ? Math.min(deck.target, deck.volume + step) : Math.max(deck.target, deck.volume - step)
    if (volume !== deck.volume || duck !== before) {
      deck.volume = volume
      const source = AudioSource.getMutableOrNull(deck.entity)
      if (source) source.volume = volume * duck
    }
    if (deck.volume <= 0 && deck.target <= 0) {
      engine.removeEntity(deck.entity)
      decks.splice(decks.indexOf(deck), 1)
    }
  }
}

// The final keeps its own music to its end (founder, 30 Nov: "on garde notre musique de la finale dans chaque cas";
// a last hero's duel had its own until then, heard only with two players or more).
function musicFor(phase: number): { clip: string } | null {
  if (phase === Phase.Lobby || phase === Phase.ClassChoice) return MUSIC.lobby
  if (phase === Phase.Entrance || phase === Phase.Hunt) return MUSIC.fight
  if (phase === Phase.Switch || phase === Phase.Final) return MUSIC.final
  if (phase === Phase.End) return MUSIC.end
  return null
}

export function setupSounds(): void {
  // The ship's hum, always on, quiet, under the music.
  AudioSource.create(sourceOnCamera(), { audioClipUrl: SHIP_HUM.clip, playing: true, loop: true, volume: SHIP_HUM.volume, global: true })
  for (let i = 0; i < POOL_SIZE; i++) pool.push({ entity: sourceOnCamera(), stopAt: 0, volume: 0 })
  for (let i = 0; i < SPATIAL.voices; i++) {
    const entity = engine.addEntity()
    Transform.create(entity, {})
    spatial.push({ entity, stopAt: 0, volume: 0 })
  }

  // Every move: the core charging where the mimic stands (page 4: a sound on every move warning), cut to the
  // wind-up, then the move's own strike when it lands.
  room.onMessage('telegraph', (data) => {
    playSfxAt(SFX.windup, data, 0.8, data.windupMs + 150)
    const clip = STRIKES[data.kind]
    if (clip) strikes.set(data.id, { at: Date.now() + data.windupMs, clip, x: data.x, z: data.z })
  })
  room.onMessage('cancelAttack', (data) => {
    strikes.delete(data.id)
  })
  room.onMessage('fx', (data) => {
    const mine = data.address === getMyAddress()
    // The hero's own hurt waits a moment: a move of the mimic's (the 'struck' that follows) plays its strike instead.
    if (data.kind === 'hurt' && mine) pendingHurtAt = Date.now()
    // The mimic's move lands on a hero; a small mimic's "bite" (its id in amount).
    if (data.kind === 'struck') {
      if (mine) pendingHurtAt = 0
      const at = findHeroPosition(data.address)
      if (at) playSfxAt(SFX.contact, at, mine ? 1 : 0.8)
    }
    if (data.kind === 'bite') {
      const at = minionPosition(data.amount) ?? findHeroPosition(data.address)
      if (at) playSfxAt(SFX.bite, at, 0.8)
    }
    // Another hero's attack that landed (the computer allies' among them): its weapon heard from where they stand. The
    // player's own is played at the click (playWeaponSound, shooter.ts).
    if ((data.kind === 'hit' || data.kind === 'minionHit') && mine && getPlayers().find((player) => player.address === data.address)?.classId === ClassId.Bulwark) {
      playSfx(SFX.batonHit, 0.6, 0, true)
    }
    if ((data.kind === 'hit' || data.kind === 'minionHit') && !mine) {
      const hero = getPlayers().find((player) => player.address === data.address)
      const at = findHeroPosition(data.address)
      if (hero && at) playSfxAt(weaponSound(hero.classId), at, 0.5)
    }
    if (data.kind === 'heal' && mine) playSfx(SFX.heal)
    if (data.kind === 'revive') playSfx(SFX.revive, mine ? 0.8 : 0.4)
    if (data.kind === 'fragment' && mine) playSfx(SFX.revive)
    // A hero down: the hurt, heavier (the ship's explosion was played here until 24 Nov).
    if (data.kind === 'down') {
      const at = findHeroPosition(data.address)
      if (mine) playSfx(SFX.hurt, 1, 0, true)
      else if (at) playSfxAt(SFX.hurt, at, 0.7)
    }
    if (data.kind === 'dead') playSfx(SFX.lose, mine ? 0.8 : 0.3, 1500)
    if (data.kind === 'stun' || data.kind === 'bossStunned') playSfx(SFX.stun, 0.7)
    // The Bulwark's charge hitting the mimic without stunning it: the baton's blow, heavier.
    if (data.kind === 'chargeHit') playSfx(SFX.batonHit, mine ? 1 : 0.5, 0, true)
    if ((data.kind === 'charge' || data.kind === 'shield' || data.kind === 'medkit' || data.kind === 'aid' || data.kind === 'trap') && mine) playSfx(SFX.click, 0.7)
  })
}

export function soundSystem(): void {
  const now = Date.now()
  if (pendingHurtAt > 0 && now - pendingHurtAt > 80) {
    pendingHurtAt = 0
    playSfx(SFX.hurt, 0.9, 0, true)
  }
  for (const [id, strike] of strikes) {
    if (now < strike.at) continue
    strikes.delete(id)
    const at = mimicPosition() ?? (Number.isNaN(strike.x) ? null : strike)
    if (at) playSfxAt(strike.clip, at, 1)
    else playSfx(strike.clip, 1, 0, true)
  }
  // An effect cut short fades out over its last SFX_FADE_MS instead of stopping dry.
  for (const voice of [...pool, ...spatial]) {
    if (voice.stopAt <= 0) continue
    const source = AudioSource.getMutableOrNull(voice.entity)
    if (now >= voice.stopAt) {
      if (source) source.playing = false
      voice.stopAt = 0
    } else if (source && now > voice.stopAt - SFX_FADE_MS) {
      source.volume = (voice.volume * (voice.stopAt - now)) / SFX_FADE_MS
    }
  }

  const match = getMatchState()
  const phase = match ? match.phase : Phase.Lobby
  setMusic(musicFor(phase))
  musicSystem(now)

  if (phase !== lastPhase) {
    // The mimic comes out: its core charges, then it lands (founder, 24 Nov: no more "bruit de monstre"; the hoist
    // and the explosion were played here).
    if (phase === Phase.Entrance) {
      // On the cutscene's clock (ENTRANCE_SHOT): the alarm over the glowing floor, the rise, the wind-up, the blow.
      playSfx(SFX.warning, 0.45, 1600)
      strikes.set(-1, { at: now + ENTRANCE_SHOT.riseAt * 1000, clip: SFX.entrance, x: NaN, z: NaN })
      strikes.set(-2, { at: now + (ENTRANCE_SHOT.roarAt - 0.85) * 1000, clip: SFX.windup, x: NaN, z: NaN })
      strikes.set(-3, { at: now + ENTRANCE_SHOT.roarAt * 1000, clip: SFX.slam, x: NaN, z: NaN })
    }
    if (phase === Phase.Lobby) consolesDone.clear()
    lastPhase = phase
  }

  for (const [, state] of shipEntities(ConsoleState)) {
    if (state.done && !consolesDone.has(state.consoleId)) {
      consolesDone.add(state.consoleId)
      playSfx(SFX.console, 0.8)
    }
  }
}
