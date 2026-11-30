import { engine, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { PARASITE_MATTER } from '../shared/config'
import { GROWTHS } from '../shared/growths'
import { parasiteMatter } from './mimic-visual'

// The Parasite's growths in the base in its new matter (founder, 30 Nov: "pareil pour les boules qui font des dégâts
// et sont accrochées aux murs de la station, et qui elles doivent être dans la texture mais aussi certaines avec des
// pics ferrofluid, d'autres non").
// - The matter: the growths are one mesh of the base's model, so its material is replaced by the Parasite's through
//   a node override on the shell (class-pads.ts, where the shell's other overrides are set). It does not slide
//   there: the slide is a Tween on an entity's own material, and the shell is the whole base.
// - The spikes (PARASITE_MATTER.growths): a crown of black cones on two growths in three, turned out of the wall, or
//   a collar of them round a pillar's foot. At rest each is `rest` long and ripples; they bristle toward a player
//   who comes within `far` metres, in full within `near`, as the body's do: a growth hurts whoever stands in it
//   (server/growths.ts), and the spikes say so. A crown farther than `sleep` metres from the player is left still.
// The breach on the reactor's top (breach.ts) crowns some of its clots the same way, through addCrown.

type Place = { base: Vector3; dir: Vector3 }
type Spike = Place & { entity: Entity; phase: number }
// `size`: the crown's scale beside a wall growth's; `shown`: 0 to 1, how far it has come out.
export type Crown = { root: Entity; x: number; z: number; size: number; shown: number; spikes: Spike[]; still: boolean }
const crowns: Crown[] = []
let clock = 0
// The spikes cast no shadow of their own: hundreds of small cones, each one more thing drawn in the shadows' pass.
const SPIKE_MATTER = { ...parasiteMatter(), castShadows: false }

// `count` ways out of a point, spread evenly over the half that looks along `out` and not into the deck, each foot
// `root` from the point.
export function hedgehog(out: Vector3, count: number, seed: number, root: number): Place[] {
  const places: Place[] = []
  const all = count * 2
  for (let i = 0; i < all * 2 && places.length < count; i++) {
    const y = 1 - (2 * ((i % all) + 0.5)) / all
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const a = i * 2.399963 + seed
    const dir = Vector3.create(Math.cos(a) * r, y, Math.sin(a) * r)
    if (Vector3.dot(dir, out) < 0.05 || dir.y < -0.25) continue
    places.push({ base: Vector3.scale(dir, root), dir })
  }
  return places
}

// A collar round a pillar's foot: the spikes lean out of it, at several heights.
function collar(pillar: number, count: number, seed: number): Place[] {
  const places: Place[] = []
  for (let i = 0; i < count; i++) {
    const a = seed + (i / count) * Math.PI * 2 + ((i * 0.618) % 1) * 0.3
    const lean = 0.2 + 0.7 * ((i * 0.382) % 1)
    const dir = Vector3.normalize(Vector3.create(Math.cos(a), lean, Math.sin(a)))
    places.push({ base: Vector3.create(Math.cos(a) * (pillar + 0.22), 0.2 + 0.85 * ((i * 0.618) % 1), Math.sin(a) * (pillar + 0.22)), dir })
  }
  return places
}

export function addCrown(origin: Vector3, places: Place[], size: number, seed: number): Crown {
  const root = engine.addEntity()
  Transform.create(root, { position: origin })
  const spikes = places.map((place, i) => {
    const entity = engine.addEntity()
    Transform.create(entity, { parent: root, rotation: Quaternion.fromToRotation(Vector3.Up(), place.dir), scale: Vector3.Zero() })
    MeshRenderer.setCylinder(entity, 0.5, 0)
    Material.setPbrMaterial(entity, SPIKE_MATTER)
    return { ...place, entity, phase: (i * 0.618 + seed * 0.37) % 1 }
  })
  const crown: Crown = { root, x: origin.x, z: origin.z, size, shown: 1, spikes, still: false }
  crowns.push(crown)
  return crown
}

export function removeCrown(crown: Crown): void {
  for (const spike of crown.spikes) engine.removeEntity(spike.entity)
  engine.removeEntity(crown.root)
  const at = crowns.indexOf(crown)
  if (at >= 0) crowns.splice(at, 1)
}

export function showCrown(crown: Crown, shown: number): void {
  if (crown.shown === shown) return
  crown.shown = shown
  crown.still = false
}

export function setupGrowthsView(): void {
  const at = PARASITE_MATTER.growths
  GROWTHS.forEach((growth, index) => {
    if (index % at.bare === at.bare - 1) return
    const flat = Math.sqrt(growth.nx * growth.nx + growth.nz * growth.nz)
    if (flat < 0.1) {
      // A pillar's heap.
      addCrown(Vector3.create(growth.x, 0, growth.z), collar(at.pillar, at.count + 4, index), 1, index)
      return
    }
    // A wall's growth: its middle, a little out of the wall, and the way out.
    const out = Vector3.normalize(Vector3.create(growth.nx, 0.35, growth.nz))
    const origin = Vector3.create(growth.x + growth.nx * growth.out * 0.26, at.height, growth.z + growth.nz * growth.out * 0.26)
    addCrown(origin, hedgehog(out, at.count, index, at.root), 1, index)
  })
}

export function growthsViewSystem(dt: number): void {
  clock += dt
  const at = PARASITE_MATTER.growths
  const player = Transform.getOrNull(engine.PlayerEntity)?.position
  for (const crown of crowns) {
    const dx = player ? player.x - crown.x : 0
    const dz = player ? player.z - crown.z : 0
    const far = player ? Math.sqrt(dx * dx + dz * dz) : Infinity
    const asleep = far > at.sleep
    // Far away: set once at rest, then left alone.
    if (asleep && crown.still) continue
    crown.still = asleep
    const pull = asleep ? 0 : Math.max(0, Math.min(1, (at.far - far) / (at.far - at.near)))
    const wayX = far > 0.01 ? dx / far : 0
    const wayZ = far > 0.01 ? dz / far : 0
    const width = at.width * crown.size * crown.shown
    for (const spike of crown.spikes) {
      const facing = Math.max(0, spike.dir.x * wayX + spike.dir.z * wayZ)
      const beat = 0.75 + 0.25 * Math.sin(clock * 9 + spike.phase * 6.283)
      const idle = asleep ? 0 : at.ripple * (0.5 + 0.5 * Math.sin(clock * 2.3 + spike.phase * 10.7))
      const length = (at.rest + idle + at.reach * pull * (0.35 + 0.65 * facing) * beat) * crown.size * crown.shown
      const transform = Transform.getMutable(spike.entity)
      transform.position = Vector3.add(spike.base, Vector3.scale(spike.dir, length / 2))
      transform.scale = Vector3.create(width, length, width)
    }
  }
}
