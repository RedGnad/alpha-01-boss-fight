import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { Minion, Trap } from '../shared/components'
import { ABILITIES, BOSS_SCALE, MimicMode, MINIONS, TRAP_FX } from '../shared/config'
import { room } from '../shared/messages'
import { getComputerMimicHitPoint } from './computer-mimic'
import { getPossessedHitPoint } from './mimic'
import { kickRig } from './shoulder-camera'
import { playSfx, SFX } from './sounds'
import { displayName, findHeroPosition, getMimic, getMyAddress } from './state'
import { showToast } from './toast'
import { shipEntities } from './ship-space'

// The Shooter's traps (docs/state.md, classes: Forsaken's Taph, "Beartrap"). The server places them as synced
// entities and says when one catches the mimic ('trapped'); everything seen is made here, of primitives (TRAP_FX in
// config.ts). Since 26 Nov (founder: "améliorer l'apparence des traps du shooter et une animation quand ils
// s'activent... là ça disparaît quand ça touche le mimic donc on comprend rien, seule la phrase qui le dit nous en
// informe... moins satisfaisant que les grenades nanites qu'on voit bien tomber"):
// - a trap is seen thrown: the device flies from its Shooter's hand to its place, lands and opens (its prongs spread,
//   its ring runs out to the width it catches);
// - armed, it is a dark base with a core that beats in the Shooter's orange, open prongs, and a thin turning ring
//   instead of the old full orange disc;
// - when it catches the mimic it does not just vanish: its ring shuts on the body, a cage of orange bars rises from
//   the deck round it and crackles for as long as the mimic is held, then lets go.

const ORANGE = Color3.create(1, 0.5, 0.12)
const DARK = Color4.create(0.1, 0.1, 0.12, 1)
const STEEL = Color4.create(0.72, 0.72, 0.78, 1)
const PRONGS = 6

type Shown = { holder: Entity; parts: Entity[]; ring: Entity; core: Entity; prongs: Entity[]; owner: string; bornAt: number; from: Vector3; at: Vector3; landed: boolean; opened: boolean }
type Cage = { parts: Entity[]; bars: Entity[]; ring: Entity; at: Vector3; radius: number; height: number; startedAt: number }

const shown = new Map<Entity, Shown>()
// Traps just gone, for the catch's place: the server removes the trap as it says 'trapped'.
const gone: { owner: string; at: Vector3; time: number }[] = []
const cages: Cage[] = []
let smallHeardAt = 0

function glow(intensity: number, alpha = 1) {
  return {
    albedoColor: Color4.create(ORANGE.r, ORANGE.g, ORANGE.b, alpha),
    emissiveColor: ORANGE,
    emissiveIntensity: intensity,
    transparencyMode: alpha < 1 ? MaterialTransparencyMode.MTM_ALPHA_BLEND : MaterialTransparencyMode.MTM_OPAQUE,
    castShadows: false
  }
}

function ringOn(parent: Entity | null, position: Vector3): Entity {
  const ring = engine.addEntity()
  Transform.create(ring, { parent: parent ?? undefined, position, rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.Zero() })
  MeshRenderer.setPlane(ring)
  Material.setPbrMaterial(ring, {
    texture: Material.Texture.Common({ src: TRAP_FX.ringTexture }),
    emissiveTexture: Material.Texture.Common({ src: TRAP_FX.ringTexture }),
    albedoColor: Color4.create(ORANGE.r, ORANGE.g, ORANGE.b, 1),
    emissiveColor: ORANGE,
    emissiveIntensity: 3,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  })
  return ring
}

// A prong of the device: a short bar on the base's rim, leaning out by `lean` degrees (0: upright, shut).
function prongPose(index: number, lean: number): { position: Vector3; rotation: Quaternion } {
  const angle = (index / PRONGS) * Math.PI * 2
  const tilt = (lean * Math.PI) / 180
  const out = Vector3.create(Math.cos(angle), 0, Math.sin(angle))
  const along = Vector3.create(out.x * Math.sin(tilt), Math.cos(tilt), out.z * Math.sin(tilt))
  return {
    position: Vector3.create(out.x * 0.4 + along.x * 0.16, 0.1 + along.y * 0.16, out.z * 0.4 + along.z * 0.16),
    rotation: Quaternion.fromToRotation(Vector3.Up(), along)
  }
}

function build(trap: Entity, owner: string, at: Vector3): Shown {
  const holder = engine.addEntity()
  Transform.create(holder, { parent: trap })
  const parts: Entity[] = []
  const add = (parent: Entity, position: Vector3, scale: Vector3, material: Parameters<typeof Material.setPbrMaterial>[1], rotation?: Quaternion) => {
    const entity = engine.addEntity()
    Transform.create(entity, { parent, position, scale, rotation: rotation ?? Quaternion.Identity() })
    MeshRenderer.setCylinder(entity)
    Material.setPbrMaterial(entity, material)
    parts.push(entity)
    return entity
  }
  add(holder, Vector3.create(0, 0.05, 0), Vector3.create(0.95, 0.07, 0.95), { albedoColor: DARK, metallic: 0.7, roughness: 0.4 })
  add(holder, Vector3.create(0, 0.09, 0), Vector3.create(0.62, 0.04, 0.62), { albedoColor: STEEL, metallic: 0.8, roughness: 0.35 })
  const core = add(holder, Vector3.create(0, 0.13, 0), Vector3.create(0.3, 0.07, 0.3), glow(3))
  const prongs: Entity[] = []
  for (let i = 0; i < PRONGS; i++) {
    const pose = prongPose(i, 0)
    prongs.push(add(holder, pose.position, Vector3.create(0.055, 0.34, 0.055), { albedoColor: STEEL, metallic: 0.8, roughness: 0.35 }, pose.rotation))
  }
  // The ring lies on the deck under the trap itself, so it does not fly with the device.
  const ring = ringOn(trap, Vector3.create(0, 0.03, 0))
  // Thrown from its Shooter's hand, or dropped from above when nobody is seen holding it.
  const hand = findHeroPosition(owner)
  const from = hand ? Vector3.create(hand.x - at.x, hand.y + 1.3 - at.y, hand.z - at.z) : Vector3.create(0, 1.6, 0)
  return { holder, parts, ring, core, prongs, owner, bornAt: Date.now(), from, at, landed: false, opened: false }
}

function remove(entity: Entity, trap: Shown): void {
  for (const part of trap.parts) engine.removeEntity(part)
  engine.removeEntity(trap.ring)
  engine.removeEntity(trap.holder)
  shown.delete(entity)
}

// Where the mimic's body stands and how big it is, for the cage.
function mimicBody(): { at: Vector3; scale: number } | null {
  const mimic = getMimic()
  const possessed = mimic?.state.mode === MimicMode.Possessed
  const point = possessed ? getPossessedHitPoint() : getComputerMimicHitPoint()
  if (!point) return null
  const scale = possessed ? BOSS_SCALE : mimic && mimic.state.scale > 0 ? mimic.state.scale : 1
  return { at: Vector3.create(point.x, 0, point.z), scale }
}

// Where a small mimic stands (the server's id), for its cage.
function smallBody(id: number): { at: Vector3; scale: number } | null {
  for (const [, minion, transform] of shipEntities(Minion, Transform)) {
    if (minion.minionId === id) return { at: Vector3.create(transform.position.x, 0, transform.position.z), scale: MINIONS.scale }
  }
  return null
}

// The trap shuts: a cage round the body it holds, or round where the trap lay. `small`: a small mimic's id.
function shut(owner: string, small = -1): void {
  const now = Date.now()
  const body = small >= 0 ? smallBody(small) : mimicBody()
  const last = gone.filter((trap) => trap.owner === owner && now - trap.time < 1500).pop()
  const lying = Array.from(shown.values()).filter((trap) => trap.owner === owner)
  const place = body?.at ?? last?.at ?? lying[0]?.at
  if (!place) return
  const scale = body?.scale ?? 1
  const radius = TRAP_FX.cageRadius * scale
  const height = TRAP_FX.cageHeight * scale
  const parts: Entity[] = []
  const bars: Entity[] = []
  for (let i = 0; i < TRAP_FX.bars; i++) {
    const bar = engine.addEntity()
    Transform.create(bar, { position: place, scale: Vector3.Zero() })
    MeshRenderer.setCylinder(bar)
    Material.setPbrMaterial(bar, glow(5))
    bars.push(bar)
    parts.push(bar)
  }
  // The device itself, shut, at the cage's foot.
  const base = engine.addEntity()
  Transform.create(base, { position: Vector3.create(place.x, place.y + 0.06, place.z), scale: Vector3.create(1.0 * scale, 0.08, 1.0 * scale) })
  MeshRenderer.setCylinder(base)
  Material.setPbrMaterial(base, { albedoColor: DARK, metallic: 0.7, roughness: 0.4 })
  parts.push(base)
  const ring = ringOn(null, Vector3.create(place.x, place.y + 0.06, place.z))
  cages.push({ parts, bars, ring, at: place, radius, height, startedAt: now })
  kickRig(0, TRAP_FX.shake)
}

function cageSystem(now: number): void {
  for (let c = cages.length - 1; c >= 0; c--) {
    const cage = cages[c]
    const age = now - cage.startedAt
    if (age >= ABILITIES.trap.holdMs + TRAP_FX.releaseMs) {
      for (const part of cage.parts) engine.removeEntity(part)
      engine.removeEntity(cage.ring)
      cages.splice(c, 1)
      continue
    }
    // The bars shoot up as it shuts, hold and crackle, sink back as it lets go.
    const up = Math.min(1, age / TRAP_FX.shutMs)
    const down = age > ABILITIES.trap.holdMs ? 1 - (age - ABILITIES.trap.holdMs) / TRAP_FX.releaseMs : 1
    const grown = (1 - (1 - up) * (1 - up)) * down
    // The ring shuts from the width the trap catches to the cage's foot.
    const wide = ABILITIES.trap.triggerRadius * 2
    const ringSize = (wide + (cage.radius * 2.3 - wide) * up) * (0.6 + 0.4 * down)
    const ring = Transform.getMutable(cage.ring)
    ring.scale = Vector3.create(ringSize, ringSize, 1)
    ring.rotation = Quaternion.fromEulerDegrees(90, (now / 6) % 360, 0)
    const apex = Vector3.create(cage.at.x, cage.at.y + cage.height * grown, cage.at.z)
    cage.bars.forEach((bar, i) => {
      const angle = (i / cage.bars.length) * Math.PI * 2 + now / 2600
      const foot = Vector3.create(cage.at.x + Math.cos(angle) * cage.radius, cage.at.y + 0.05, cage.at.z + Math.sin(angle) * cage.radius)
      // Each bar bows out on its way to the top: it ends short of the apex, over the body's side.
      const top = Vector3.lerp(foot, apex, 0.72)
      const span = Vector3.subtract(top, foot)
      const length = Vector3.length(span)
      const thick = TRAP_FX.barWidth * (0.7 + 0.6 * Math.abs(Math.sin(now / 37 + i * 2.1)))
      const transform = Transform.getMutable(bar)
      transform.position = Vector3.lerp(foot, top, 0.5)
      transform.scale = Vector3.create(thick, Math.max(0.01, length), thick)
      if (length > 0.01) transform.rotation = Quaternion.fromToRotation(Vector3.Up(), Vector3.scale(span, 1 / length))
    })
  }
}

export function trapsViewSystem(): void {
  const now = Date.now()
  const present = new Set<Entity>()
  for (const [entity, trap, transform] of shipEntities(Trap, Transform)) {
    present.add(entity)
    if (!shown.has(entity)) shown.set(entity, build(entity, trap.owner, Vector3.clone(transform.position)))
  }
  for (const [entity, trap] of Array.from(shown)) {
    if (!present.has(entity)) {
      gone.push({ owner: trap.owner, at: trap.at, time: now })
      remove(entity, trap)
      continue
    }
    const age = now - trap.bornAt
    // The throw: an arc from the hand to its place.
    const flight = Math.min(1, age / TRAP_FX.throwMs)
    const holder = Transform.getMutable(trap.holder)
    const rest = 1 - flight
    holder.position = Vector3.create(trap.from.x * rest, trap.from.y * rest + Math.sin(flight * Math.PI) * TRAP_FX.throwArc, trap.from.z * rest)
    if (flight < 1) holder.rotation = Quaternion.fromEulerDegrees(flight * 540, 0, flight * 220)
    else if (!trap.landed) {
      trap.landed = true
      holder.rotation = Quaternion.Identity()
    }
    // Landed: the prongs spread, the ring runs out, the core beats.
    const open = Math.max(0, Math.min(1, (age - TRAP_FX.throwMs) / TRAP_FX.openMs))
    if (!trap.opened) {
      trap.opened = open >= 1
      trap.prongs.forEach((prong, i) => {
        const pose = prongPose(i, TRAP_FX.prongLean * (1 - (1 - open) * (1 - open)))
        const transform = Transform.getMutable(prong)
        transform.position = pose.position
        transform.rotation = pose.rotation
      })
    }
    const ring = Transform.getMutable(trap.ring)
    const wide = ABILITIES.trap.triggerRadius * 2 * open
    ring.scale = Vector3.create(wide, wide, 1)
    ring.rotation = Quaternion.fromEulerDegrees(90, (now / 40) % 360, 0)
    const beat = 0.3 + 0.07 * Math.max(0, Math.sin(now / 160))
    Transform.getMutable(trap.core).scale = Vector3.create(beat, 0.07, beat)
  }
  while (gone.length > 0 && now - gone[0].time > 3000) gone.shift()
  cageSystem(now)
}

export function setupTrapsView(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'trapped') {
      showToast(data.address === getMyAddress() ? 'Your trap holds it! Hit it now' : `${displayName(data.address)}'s trap holds it! Hit it now`, 2)
      playSfx(SFX.stun, 0.7)
      shut(data.address)
    }
    // A small mimic (server/minions.ts): the same cage round each one caught, the sound once.
    if (data.kind === 'trappedSmall') {
      const now = Date.now()
      if (now - smallHeardAt > 300) {
        smallHeardAt = now
        playSfx(SFX.stun, 0.5)
        if (data.address === getMyAddress()) showToast('Your trap caught one!', 2)
      }
      shut(data.address, data.amount)
    }
  })
}
