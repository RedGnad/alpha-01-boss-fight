import { AssetLoad, AvatarBase, AvatarEquippedData, AvatarShape, engine, Entity, PlayerIdentityData } from '@dcl/sdk/ecs'
import { BASE_FACE_AND_HAIR } from '../shared/base-wearables'
import { ClassId } from '../shared/classes'
import { BASE_WEARABLE_URN, CLASS_SUIT, CLASS_SUIT_OPEN, CLASS_UNIFORM, HELMET_FOLD, Phase } from '../shared/config'
import { attachHelmet, FoldHelmet, playHelmet, pulseHelmet, removeHelmet, showHelmet } from './helmet-fold'
import { getMatchState, getPlayers } from './state'

// The heroes wear the uniform of the team Alpha-01 from their class capsule on (CLASS_UNIFORM in config.ts), with
// Decentraland's "scene wearables" (unity-explorer PR 10479, in the Explorer since v0.199.0, 19 Nov 2026; recipes in
// decentraland/sdk7-test-scenes, scenes/4,25-scene-wearables): an AvatarShape written on a player's entity no longer
// draws a second avatar, it overrides that player's own look, on this client only. So every client dresses every
// player it sees, from the class the server syncs (PlayerState). A non-empty `wearables` replaces the whole outfit:
// the uniform is listed whole, and the hero's own face and hair are added when they are base wearables (a scene knows
// a player's items by their names only, so another head of hair cannot be told from a coat and is left out). Every
// write reloads the avatar: one is made only when the outfit changes. A hero with no class (the lobby before the
// capsule, and after each round) gets their own look back. An Explorer older than v0.199.0 would draw a second
// avatar beside the player instead.
// A class taken in a capsule before the match is put on in steps (HELMET_FOLD): the suit without its helmet at once,
// then the helmet assembles on the head (a model in plates hung on the head: helmet-fold.ts), then the whole suit,
// then the model goes. Every client does it for every hero, counting the same times from the moment it sees the
// class change. A hero first seen with a class already, or given one as the match starts, wears the whole suit at
// once.

const written = new Map<Entity, string>()
// Each player's class as last seen, and the heroes whose helmet is assembling: when it starts, when the whole suit is
// given, when the model goes.
const lastClass = new Map<string, number>()
type Fitting = { classId: number; startAt: number; wholeAt: number; removeAt: number; helmet: FoldHelmet | null; started: boolean; shown: boolean }
// The model is shown this long after its clip starts, once the clip's first frames (the plates gone) are on it.
const SHOW_AFTER_MS = 90
const fittings = new Map<string, Fitting>()

// The suits' files and the helmets' models are asked for as the scene starts, so a class pick finds them there. In a
// local preview a change of class shows at once (seen in the local Explorer on 26 Nov: the suit without its helmet
// 0.3 to 0.5 s after the choice, the helmet assembled at 3.2 s); online each file is first fetched from the server
// when a hero puts it on, and the old look stays on until then (founder, 26 Nov: "si je prends une classe et que je
// vais directement dans une autre capsule ça met du temps"). A scene's own wearable is loaded as the scene's asset
// bundle of that file (unity-explorer, SceneWearableDTOFactory: the file's hash in the scene's manifest), the one
// AssetLoad fetches.
let preloaded = false

function preloadSuits(): void {
  preloaded = true
  const assets = [...Object.values(CLASS_SUIT), ...Object.values(CLASS_SUIT_OPEN).flatMap((pieces) => [...pieces.male, ...pieces.female]), ...Object.values(HELMET_FOLD.models)]
  AssetLoad.create(engine.addEntity(), { assets })
}

// `online`: the fitting ran to its end, the suit's own helmet takes over under a ring of light (pulseHelmet).
function endFitting(address: string, online = false): void {
  const fitting = fittings.get(address)
  if (fitting?.helmet) {
    if (online) pulseHelmet(address, fitting.classId)
    removeHelmet(fitting.helmet)
  }
  fittings.delete(address)
}

function isFaceOrHair(urn: string): boolean {
  const lower = urn.toLowerCase()
  return lower.startsWith(BASE_WEARABLE_URN) && BASE_FACE_AND_HAIR.has(lower.slice(BASE_WEARABLE_URN.length))
}

// What a hero of that class wears: the uniform, then what they keep of their own. Null: their own look.
export function uniformFor(classId: number, own: readonly string[]): string[] | null {
  // A full suit of our own replaces everything, the face and the hair too.
  if (CLASS_SUIT[classId]) return [CLASS_SUIT[classId]]
  const uniform = CLASS_UNIFORM[classId]
  if (!uniform) return null
  return [...uniform.map((name) => `${BASE_WEARABLE_URN}${name}`), ...own.filter(isFaceOrHair)]
}

// The class's suit with its helmet off, over a hero's own look (the end cinematic): all they wear, then the suit's
// pieces for their body shape, each taking the place of their own item of its category (a later item replaces an
// earlier one of the same category: unity-explorer PR 10479), so their head, hair and what they wear on it stay.
// Null: no suit for that class.
export function suitOpenFor(classId: number, bodyShape: string, own: readonly string[]): string[] | null {
  const pieces = CLASS_SUIT_OPEN[classId]
  if (!pieces) return null
  return [...own, ...(bodyShape.toLowerCase().endsWith('basefemale') ? pieces.female : pieces.male)]
}

export function classOf(address: string): number {
  return getPlayers().find((player) => player.address === address)?.classId ?? ClassId.None
}

export function classUniformSystem(): void {
  if (!preloaded) preloadSuits()
  const now = Date.now()
  const phase = getMatchState()?.phase ?? Phase.Lobby
  const choosing = phase === Phase.Lobby || phase === Phase.ClassChoice
  for (const player of getPlayers()) {
    if (player.address.startsWith('bot:')) continue
    const before = lastClass.get(player.address)
    lastClass.set(player.address, player.classId)
    if (before === undefined || before === player.classId) continue
    endFitting(player.address)
    if (choosing && HELMET_FOLD.models[player.classId] && CLASS_SUIT_OPEN[player.classId]) {
      const startAt = now + HELMET_FOLD.assembleAfterMs
      const wholeAt = startAt + HELMET_FOLD.wholeSuitAfterMs
      // The model is hung at once, out of sight until its clip plays: loaded by then.
      fittings.set(player.address, { classId: player.classId, startAt, wholeAt, removeAt: wholeAt + HELMET_FOLD.removeAfterMs, helmet: attachHelmet(player.address, player.classId, false), started: false, shown: false })
    }
  }
  for (const [address, fitting] of fittings) {
    if (!fitting.started && now >= fitting.startAt) {
      fitting.started = true
      if (fitting.helmet) playHelmet(fitting.helmet, 'Assemble')
    }
    if (!fitting.shown && now >= fitting.startAt + SHOW_AFTER_MS) {
      fitting.shown = true
      if (fitting.helmet) showHelmet(fitting.helmet)
    }
    if (now >= fitting.removeAt) endFitting(address, true)
  }
  for (const [player, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
    const address = identity.address.toLowerCase()
    const equipped = AvatarEquippedData.getOrNull(player)
    const classId = classOf(address)
    const open = now < (fittings.get(address)?.wholeAt ?? 0)
    const wearables = !equipped ? null : open ? suitOpenFor(classId, AvatarBase.getOrNull(player)?.bodyShapeUrn ?? '', equipped.wearableUrns) : uniformFor(classId, equipped.wearableUrns)
    const key = wearables ? wearables.join(',') : ''
    if ((written.get(player) ?? '') === key) continue
    written.set(player, key)
    if (wearables) AvatarShape.createOrReplace(player, { id: identity.address, emotes: [], wearables })
    else AvatarShape.deleteFrom(player)
    console.log(`[CLIENT] uniform ${wearables ? 'on' : 'off'} for ${address}`)
  }
}
