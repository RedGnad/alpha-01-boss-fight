import {
  engine,
  Entity,
  Material,
  MaterialTransparencyMode,
  MeshRenderer,
  TextureMovementType,
  TextureWrapMode,
  Transform,
  Tween,
  VisibilityComponent
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector2, Vector3 } from '@dcl/sdk/math'
import { AttackKind, HIT_FEEL, HUD_STYLE, MIMIC_GAIT, PARASITE_MATTER } from '../shared/config'

// The alien mimic, made in code: a core and black segments (docs/state.md, page 2); its core a clump of spheres
// round a glowing heart since 26 Nov (CLUMP below).
// The founder's model replaces it later (clips Slam, Spin, Dash in docs/3d-spec.md); until then the body shows
// each move in code: tentacles rise and the core glows red during the wind-up, they lash out at the strike,
// they droop during the recovery, and the core turns blue while stunned. It walks on its three lower tentacles: a
// procedural gait driven by how fast and which way the body moves (MIMIC_GAIT in config.ts); the founder's model
// will carry Walk and Run clips instead, played by the Animator with their speed matched to the movement (docs:
// 3d-content-essentials/3d-model-animations, "Animation speed" and "Animation weight").
// Primitives only, no collider: nothing blocks movement. Shared by the computer mimic and the possessed player.

// Three legs stand on the floor; six tentacles rise and writhe above (founder's correction, 18 Nov 2026).
const LEG_COUNT = 3
const LEG_SEGMENTS = 8
// The core's centre floats one body unit above the floor.
const FLOOR = -1
const TENTACLE_COUNT = 6
const TENTACLE_SEGMENTS = 5

const BLACK = { albedoColor: Color4.create(0.02, 0.02, 0.025, 1), metallic: 0.3, roughness: 0.35 }

export type Pose = 'idle' | 'windup' | 'strike' | 'recovery' | 'stunned'

// `thorns`: on a rich body's tentacles, the cones that bristle from the sphere as a spin sweeps it over the deck.
type Segment = { entity: Entity; group: 'leg' | 'tentacle'; branch: number; index: number; size: number; thorns?: Entity[] }

// One of the body's own moves (founder, 24 Nov: "aucune attaque visuelle faite physiquement par le boss"): the
// tentacles deliver the blow onto the red shape, in three beats (anticipation, action, follow-through: Thomas and
// Johnston, The Illusion of Life, 1981). Slam: they gather into one coiled column leaning back, then whip down along
// the line to its end. Spin: they wind tight and low, then fling out to the ring's edge and sweep one and a half
// turns. Dash: they stream back while the body gathers, and trail behind it along the dash. `dirX`/`dirZ` are the
// move's world direction, `reach` its length or radius in metres; started from the telegraph (telegraphs.ts).
export type BodyMove = {
  id: number
  kind: AttackKind
  dirX: number
  dirZ: number
  reach: number
  start: number
  hitAt: number
  strikeMs: number
  recoverAt: number
  endAt: number
}
const BODY_MOVE = { blendInMs: 150, slamStrikeMs: 200, spinStrikeMs: 450, holdMs: 120, recoveryMs: 450 }

// One sphere of the clump: where it rests round the heart (a direction, a distance), two directions across it to
// wander along, and its own pace and phase.
type ShellSphere = { entity: Entity; index: number; dir: Vector3; acrossA: Vector3; acrossB: Vector3; at: number; period: number; hold: number; phase: number }

// A spike of the body's matter (PARASITE_MATTER.spikes): a cone hung in the clump, its way out and its own phase.
type Spike = { entity: Entity; dir: Vector3; phase: number }

export type MimicVisual = {
  root: Entity
  // The body's middle: `clump` carries its place, pulse and slow turn; `core` is the sphere in it that takes the
  // pose's colour; on a `rich` body (CLUMP below) `shell` is the black spheres packed round the core and `buds` the
  // small ones at the limbs' roots, each following one segment.
  clump: Entity
  core: Entity
  shell: ShellSphere[]
  buds: { entity: Entity; follow: Entity; offset: Vector3 }[]
  // The matter's spikes on a rich body, how far they are thrown out by a move (0 to 1.25) and how limp they hang
  // (1, or less when stunned), both eased.
  spikes: Spike[]
  surge: number
  limp: number
  // The roar of the reveal (setRoar): the spikes thrown out whatever the pose.
  roar: boolean
  rich: boolean
  heart: number
  segments: Segment[]
  look: Pose
  elapsed: number
  // Eases between poses so a move reads as a motion, not a jump.
  raise: number
  spread: number
  // A short white flash when a hit lands (hit feedback), and the see-through alpha of the boss's own body (0: opaque).
  flashUntil: number
  alpha: number
  // The mass see-through (setMassSeeThrough), and the faint twins in its place.
  massFaint: boolean
  twins: Entity[]
  // The walk: position in the step cycle (in cycles), how much of the walk shows (0 standing, 1 full), and the
  // direction of travel in the body's own frame.
  gaitPhase: number
  gaitBlend: number
  gaitDirX: number
  gaitDirZ: number
  // Glowing red while it rushes at its host at the start of the switch (SWITCH_RUSH).
  rushing: boolean
  // Berserk (setEnraged): its limbs glow like embers toward their tips, its heart is red.
  enraged: boolean
  // The limbs' thinning (buildMimicVisual), the move in progress, and whether a move left the tentacles resized.
  thickness: number
  move: BodyMove | null
  resized: boolean
  // A hit just taken (joltMimicVisual): its strength, how long ago (s), the way it pushes (world), and until when
  // the body holds still under a heavy one.
  jolt: number
  joltAge: number
  joltX: number
  joltZ: number
  freezeUntil: number
}

// How the body moves this frame: speed in metres a second, direction in the body's own frame (x right, z forward).
export type Motion = { speed: number; dirX: number; dirZ: number }

// The Parasite's matter, on the big body and on the small ones (PARASITE_MATTER.flow): black, with a faint sheen and
// its relief that slide over it.
const FLOWING = {
  texture: Material.Texture.Common({ src: PARASITE_MATTER.flow.texture, wrapMode: TextureWrapMode.TWM_REPEAT }),
  bumpTexture: Material.Texture.Common({ src: PARASITE_MATTER.flow.relief, wrapMode: TextureWrapMode.TWM_REPEAT }),
  albedoColor: Color4.White(),
  metallic: PARASITE_MATTER.flow.metallic,
  roughness: PARASITE_MATTER.flow.roughness
}
function matterOf(_visual: { rich: boolean }) {
  return FLOWING
}
// The same matter for what else is the Parasite's in the base: its growths on the walls (growths-view.ts).
export function parasiteMatter() {
  return FLOWING
}
// A part of the body in its matter; with `slide`, its surface sliding its own way (docs: animations-tweens, texture
// move). The slide is for the big body's spheres only: each sliding part is drawn with a material of its own, and
// with the spikes and four small ones sliding too the final ran at 35 to 41 frames a second (measured 30 Nov).
function dress(entity: Entity, n: number, slide = true): void {
  Material.setPbrMaterial(entity, FLOWING)
  if (!slide) return
  const angle = n * 2.4
  Tween.setTextureMoveContinuous(entity, Vector2.create(Math.cos(angle), Math.sin(angle)), PARASITE_MATTER.flow.speed, TextureMovementType.TMT_OFFSET)
}
// The spikes: cones spread evenly round the clump's middle, at no size until the first frame.
function addSpikes(clump: Entity, from: number): Spike[] {
  const spikes: Spike[] = []
  const count = PARASITE_MATTER.spikes.count
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const a = i * 2.399963
    const dir = Vector3.create(Math.cos(a) * r, y, Math.sin(a) * r)
    const entity = engine.addEntity()
    Transform.create(entity, { parent: clump, rotation: Quaternion.fromToRotation(Vector3.Up(), dir), scale: Vector3.Zero() })
    MeshRenderer.setCylinder(entity, 0.5, 0)
    dress(entity, from + i, false)
    spikes.push({ entity, dir, phase: (i * 0.618) % 1 })
  }
  return spikes
}

// A tentacle sphere's thorns (PARASITE_MATTER.thorns): one up and four leaning out, at no size until a spin.
const THORN_WAYS = [Vector3.create(0, 1, 0), Vector3.create(0.82, 0.57, 0), Vector3.create(-0.82, 0.57, 0), Vector3.create(0, 0.57, 0.82), Vector3.create(0, 0.57, -0.82)]
function addThorns(sphere: Entity): Entity[] {
  return THORN_WAYS.map((way) => {
    const entity = engine.addEntity()
    Transform.create(entity, { parent: sphere, rotation: Quaternion.fromToRotation(Vector3.Up(), way), scale: Vector3.Zero() })
    MeshRenderer.setCylinder(entity, 0.5, 0)
    Material.setPbrMaterial(entity, FLOWING)
    return entity
  })
}
// The thorns out by `prick` (0 in, 1 out), trembling.
function setThorns(segment: Segment, prick: number, elapsed: number): void {
  if (!segment.thorns) return
  const at = PARASITE_MATTER.thorns
  segment.thorns.forEach((entity, j) => {
    const transform = Transform.getMutable(entity)
    if (prick < 0.02) {
      if (transform.scale.y !== 0) transform.scale = Vector3.Zero()
      return
    }
    const length = at.length * prick * (0.8 + 0.2 * Math.sin(elapsed * 11 + j * 1.3 + segment.index))
    transform.position = Vector3.scale(THORN_WAYS[j], at.root + length / 2)
    transform.scale = Vector3.create(at.width, length, at.width)
  })
}

function addSphere(parent: Entity, size: number): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, scale: Vector3.create(size, size, size) })
  MeshRenderer.setSphere(entity)
  Material.setPbrMaterial(entity, BLACK)
  return entity
}

// `parent` carries position; `scale` sizes the whole body; `offset` lifts the core above the parent;
// `thickness` thins the segments, so a bigger body does not mean fatter limbs.
// The mimic's body in the matter of its growths on the base's walls (founder, 26 Nov: "garder l'apparence générale de
// notre mimic mais l'améliorer un peu... des boules qui sont attachées un peu de manière chaotique", then of the
// concept render, "on peut essayer la nouvelle apparence du boss"): the same silhouette (a core, three legs, six
// tentacles of spheres), but the core is a tight clump, `shell` black spheres of several sizes sunk into one another
// round a glowing heart seen between them; small spheres sit at the limbs' roots, and the limbs' spheres are uneven
// (`uneven`: each size times 1 - uneven to 1 + uneven). The heart is the old core: it takes the pose's colour, and
// swells to show it (`heart`: its size at rest, charging a move, striking, stunned, and for the flash of a hit; the
// shell's inside is about 0.7 across). The same clump on every client: a fixed seed. Small mimics keep the plain core.
const CLUMP = {
  shell: 26,
  radii: [0.3, 0.26, 0.22, 0.2, 0.16, 0.15, 0.12, 0.09],
  uneven: 0.2,
  // The hit's flash is slight since the founder's test (26 Nov: "l'effet de lumière quand on le touche est un peu
  // hasardeux et surtout trop fort, ça clignote dans tous les sens... ça doit être plus subtil"; the heart went
  // white and swelled to 1.25 at every hit): the heart only brightens in its own magenta (`hitGlow`, its glow at rest
  // is `glow`) and swells a little, and only at rest, never over the colour of a move being charged or struck.
  // The clump's spheres move against one another (founder, 26 Nov: "que les boules du centre du mimic soient un peu
  // mouvantes les unes par rapport aux autres plutôt qu'elles soient juste en rotation toutes ensemble", then, of a
  // first even drift: "des mouvements intéressants... qu'elles accélèrent et ralentissent de manière étrange et non
  // humaine"). Nothing here moves at a steady pace: each sphere holds still at a place near its own (`wander`: how far
  // across, `breathe`: how far in or out, as shares), then darts to another and overshoots it a little, each on its
  // own clock (`period`: shortest and longest, in seconds; `hold`: the share of it spent still), trembling faintly
  // while it waits (`tremor`); and every `gasp.every` seconds the whole clump shrinks by `gasp.depth` at once and
  // lets go slowly (`gasp.relax` per second). The clump itself barely turns (`turn` degrees a second, it was 20). The
  // body's own tempo drives all of it: faster while it charges a move, almost still when stunned.
  wander: 0.5,
  breathe: 0.16,
  period: [1.1, 3.0],
  hold: [0.35, 0.75],
  tremor: 0.012,
  gasp: { every: 5.3, depth: 0.18, relax: 2.2 },
  turn: 5,
  heart: { idle: 0.62, windup: 0.9, strike: 1.0, stunned: 0.55, flash: 0.7 },
  glow: 2.5,
  hitGlow: 4.2,
  seed: 8
}

// A small seeded generator (mulberry32), so the clump has the same shape for everyone.
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A sphere's place for one of its waits: a fixed number from -1 to 1 for sphere `i`, wait `k` and `axis` (the same on
// every client, with no state to keep).
function spot(i: number, k: number, axis: number): number {
  const v = Math.sin(i * 12.9898 + k * 78.233 + axis * 37.719) * 43758.5453
  return (v - Math.floor(v)) * 2 - 1
}

// The heart's own colour at rest: the mimic's magenta, low.
function heartGlow(intensity = CLUMP.glow) {
  const c = HUD_STYLE.colors.mimicEnd
  return { albedoColor: Color4.create(c.r * 0.4, c.g * 0.4, c.b * 0.4, 1), emissiveColor: Color3.create(c.r, c.g, c.b), emissiveIntensity: intensity, roughness: 0.3 }
}

export function buildMimicVisual(parent: Entity, scale: number, offset: Vector3 = Vector3.Zero(), thickness = 1, rich = true): MimicVisual {
  const root = engine.addEntity()
  Transform.create(root, { parent, position: offset, scale: Vector3.create(scale, scale, scale) })
  const random = seeded(CLUMP.seed)

  const clump = engine.addEntity()
  Transform.create(clump, { parent: root, scale: Vector3.create(1.15, 1.0, 1.15) })
  const core = engine.addEntity()
  const heart = rich ? CLUMP.heart.idle : 1
  Transform.create(core, { parent: clump, scale: Vector3.create(heart, heart, heart) })
  MeshRenderer.setSphere(core)
  Material.setPbrMaterial(core, rich ? heartGlow() : BLACK)
  const shell: ShellSphere[] = []
  if (rich) {
    for (let i = 0; i < CLUMP.shell; i++) {
      // A direction round the heart, a little flattened, and a sphere sunk more the bigger it is.
      const turn = random() * Math.PI * 2
      const up = (random() * 2 - 1) * 0.85
      const flat = Math.sqrt(Math.max(0, 1 - up * up))
      const r = CLUMP.radii[Math.floor(random() * CLUMP.radii.length)]
      const at = 0.44 - r * 0.3
      const dir = Vector3.create(Math.cos(turn) * flat, up, Math.sin(turn) * flat)
      // Two directions across `dir`, to wander along.
      const acrossA = Vector3.normalize(Vector3.cross(dir, Math.abs(up) < 0.9 ? Vector3.Up() : Vector3.Right()))
      const acrossB = Vector3.cross(dir, acrossA)
      const entity = addSphere(clump, r * 2)
      Transform.getMutable(entity).position = Vector3.scale(dir, at)
      shell.push({
        entity,
        index: i,
        dir,
        acrossA,
        acrossB,
        at,
        period: CLUMP.period[0] + random() * (CLUMP.period[1] - CLUMP.period[0]),
        hold: CLUMP.hold[0] + random() * (CLUMP.hold[1] - CLUMP.hold[0]),
        phase: random()
      })
    }
  }

  const uneven = () => (rich ? 1 - CLUMP.uneven + random() * 2 * CLUMP.uneven : 1)
  const segments: Segment[] = []
  const buds: MimicVisual['buds'] = []
  const bud = (follow: Entity, size: number) => {
    if (!rich) return
    buds.push({ entity: addSphere(root, size * 0.55), follow, offset: Vector3.create((random() - 0.5) * 0.24, random() * 0.14 - 0.04, (random() - 0.5) * 0.24) })
  }
  for (let branch = 0; branch < LEG_COUNT; branch++) {
    for (let index = 0; index < LEG_SEGMENTS; index++) {
      const size = (0.38 - index * 0.025) * thickness * uneven()
      const entity = addSphere(root, size)
      segments.push({ entity, group: 'leg', branch, index, size })
      if (index < 2) bud(entity, size)
    }
  }
  for (let branch = 0; branch < TENTACLE_COUNT; branch++) {
    for (let index = 0; index < TENTACLE_SEGMENTS; index++) {
      const size = (0.32 - index * 0.05) * thickness * uneven()
      const entity = addSphere(root, size)
      segments.push({ entity, group: 'tentacle', branch, index, size })
      if (index === 0) bud(entity, size)
    }
  }
  // The matter: the sliding surface on every sphere, of the small ones too (founder, 30 Nov: "j'aime bien que les
  // bébés mimics aient pas la même forme ferrofluid que le mimic principal, par contre au niveau des textures il
  // faudrait qu'ils soient alignés avec notre nouvelle DA"); the spikes and the thorns on the rich body only.
  let spikes: Spike[] = []
  let n = 0
  for (const part of [...segments, ...shell, ...buds]) dress(part.entity, n++, rich)
  if (rich) {
    spikes = addSpikes(clump, n)
    for (const segment of segments) if (segment.group === 'tentacle') segment.thorns = addThorns(segment.entity)
  } else {
    dress(core, n, false)
  }
  return {
    root,
    clump,
    core,
    shell,
    buds,
    spikes,
    surge: 0,
    limp: 1,
    roar: false,
    rich,
    heart,
    segments,
    look: 'idle',
    elapsed: 0,
    raise: 0,
    spread: 0,
    flashUntil: 0,
    massFaint: false,
    twins: [],
    alpha: 0,
    gaitPhase: 0,
    gaitBlend: 0,
    gaitDirX: 0,
    gaitDirZ: 1,
    rushing: false,
    enraged: false,
    thickness,
    move: null,
    resized: false,
    jolt: 0,
    joltAge: 0,
    joltX: 0,
    joltZ: 0,
    freezeUntil: 0
  }
}

// A move telegraphed now: the wind-up runs until the impact `windupMs` later, the strike `strikeMs` (a dash: its
// travel), then the tentacles hold and come back.
export function startBodyMove(visual: MimicVisual, id: number, kind: AttackKind, dirX: number, dirZ: number, reach: number, windupMs: number, travelMs: number): void {
  const start = Date.now()
  const hitAt = start + windupMs
  const strikeMs = kind === AttackKind.Slam ? BODY_MOVE.slamStrikeMs : kind === AttackKind.Spin ? BODY_MOVE.spinStrikeMs : Math.max(200, travelMs)
  const recoverAt = hitAt + strikeMs + BODY_MOVE.holdMs
  visual.move = { id, kind, dirX, dirZ, reach, start, hitAt, strikeMs, recoverAt, endAt: recoverAt + BODY_MOVE.recoveryMs }
}

// A move the server called off (the boss stunned in its wind-up): the tentacles come back at once.
export function stopBodyMove(visual: MimicVisual, id: number): void {
  if (visual.move && visual.move.id === id) visual.move.endAt = Math.min(visual.move.endAt, Date.now())
}

type MoveFrame = { kind: AttackKind; weight: number; u: number; s: number; ldX: number; ldZ: number; rX: number; rZ: number; reach: number }

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x))
}

// Where the move stands now, in the body's own frame (x right, z forward), or null when there is none.
function moveFrame(visual: MimicVisual, now: number, facing: Quaternion | null, scale: number): MoveFrame | null {
  const m = visual.move
  if (!m) return null
  if (now >= m.endAt) {
    visual.move = null
    return null
  }
  let weight = 1
  if (now < m.start + BODY_MOVE.blendInMs) weight = smoothstep(clamp01((now - m.start) / BODY_MOVE.blendInMs))
  if (now > m.recoverAt) weight = Math.min(weight, 1 - smoothstep(clamp01((now - m.recoverAt) / BODY_MOVE.recoveryMs)))
  let ldX = m.dirX
  let ldZ = m.dirZ
  if (facing) {
    const local = Vector3.rotate(Vector3.create(m.dirX, 0, m.dirZ), Quaternion.create(-facing.x, -facing.y, -facing.z, facing.w))
    ldX = local.x
    ldZ = local.z
  }
  const length = Math.sqrt(ldX * ldX + ldZ * ldZ) || 1
  ldX /= length
  ldZ /= length
  return {
    kind: m.kind,
    weight,
    u: clamp01((now - m.start) / Math.max(1, m.hitAt - m.start)),
    s: clamp01((now - m.hitAt) / m.strikeMs),
    ldX,
    ldZ,
    rX: ldZ,
    rZ: -ldX,
    reach: m.reach / Math.max(0.1, scale)
  }
}

// A tentacle segment's place in the move (body units) and its size before the limbs' thinning.
// `prick`: how far a spin has swung the sphere out over the deck (0 to 1), for its thorns.
function movePoint(f: MoveFrame, segment: Segment, elapsed: number): { x: number; y: number; z: number; size: number; prick?: number } {
  const b = segment.branch
  const i = segment.index
  const t = (i + 1) / TENTACLE_SEGMENTS
  const ue = smoothstep(f.u)
  if (f.kind === AttackKind.Slam) {
    // The six tentacles as one chain, thick at the body, thin at the tip.
    const k = (b * TENTACLE_SEGMENTS + i) / (TENTACLE_COUNT * TENTACLE_SEGMENTS - 1)
    const a = k * 11 + elapsed * 4
    const coil = 0.32 * (1 - 0.5 * k)
    const lean = k * 1.0 * ue
    const colX = Math.cos(a) * coil - f.ldX * lean
    const colZ = Math.sin(a) * coil - f.ldZ * lean
    const colY = 0.35 + k * (0.9 + 1.9 * ue)
    const along = 0.5 + k * (f.reach - 0.5)
    const wave = Math.sin(k * 9 + elapsed * 6) * 0.08
    const lineX = f.ldX * along + f.rX * wave
    const lineZ = f.ldZ * along + f.rZ * wave
    // It unrolls from the body to the tip, arching over before it lands.
    const e = smoothstep(clamp01(f.s * 1.7 - k * 0.7))
    const arc = Math.sin(Math.PI * e) * (0.5 + 1.4 * k)
    const floorY = FLOOR + 0.15
    return { x: colX + (lineX - colX) * e, y: colY + (floorY - colY) * e + arc, z: colZ + (lineZ - colZ) * e, size: 0.36 - 0.22 * k }
  }
  const base = (b / TENTACLE_COUNT) * Math.PI * 2
  if (f.kind === AttackKind.Spin) {
    const coilAngle = base + t * 2.6 * ue
    const coilR = 0.42 + t * 0.2
    const coilY = 0.15 + t * 0.35 * (1 - ue * 0.5)
    const ext = smoothstep(clamp01(f.s * 3))
    const phi = 3 * Math.PI * (1 - (1 - f.s) * (1 - f.s))
    const r = coilR + (0.5 + t * (f.reach - 0.5) - coilR) * ext
    const angle = coilAngle + phi
    return { x: Math.cos(angle) * r, y: coilY + (FLOOR + 0.45 - coilY) * ext, z: Math.sin(angle) * r, size: 0.3 - 0.03 * i, prick: ext }
  }
  // Dash: streaming back, fanned, fluttering once it goes.
  const fan = ((b - (TENTACLE_COUNT - 1) / 2) / ((TENTACLE_COUNT - 1) / 2)) * 0.55 * (0.4 + t)
  const stretch = 0.4 + t * (0.8 + 1.0 * ue + 0.8 * smoothstep(f.s))
  const flutter = Math.sin(elapsed * 14 + b * 1.7 + i) * 0.12 * t * (0.3 + f.s)
  return {
    x: -f.ldX * stretch + f.rX * (fan + flutter),
    y: 0.15 + t * 0.2 - 0.1 * ue,
    z: -f.ldZ * stretch + f.rZ * (fan + flutter),
    size: 0.32 - 0.05 * i
  }
}

// The core's shift during a move: back before a slam and forward at its blow, down before a spin or a dash.
function moveCore(f: MoveFrame): Vector3 {
  const ue = smoothstep(f.u)
  if (f.kind === AttackKind.Slam) {
    const shift = 0.25 * smoothstep(f.s) - 0.18 * ue * (1 - f.s)
    return Vector3.create(f.ldX * shift * f.weight, 0, f.ldZ * shift * f.weight)
  }
  if (f.kind === AttackKind.Spin) return Vector3.create(0, -0.3 * ue * (1 - smoothstep(clamp01(f.s * 3))) * f.weight, 0)
  const back = -0.15 * ue * (1 - f.s) * f.weight
  return Vector3.create(f.ldX * back, -0.15 * ue * f.weight, f.ldZ * back)
}

export function destroyMimicVisual(visual: MimicVisual): void {
  for (const segment of visual.segments) {
    for (const thorn of segment.thorns ?? []) engine.removeEntity(thorn)
    engine.removeEntity(segment.entity)
  }
  for (const sphere of visual.shell) engine.removeEntity(sphere.entity)
  for (const bud of visual.buds) engine.removeEntity(bud.entity)
  for (const spike of visual.spikes) engine.removeEntity(spike.entity)
  for (const twin of visual.twins) engine.removeEntity(twin)
  engine.removeEntity(visual.core)
  engine.removeEntity(visual.clump)
  engine.removeEntity(visual.root)
}

function translucent(alpha: number) {
  return {
    albedoColor: Color4.create(0.02, 0.02, 0.025, alpha),
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    metallic: 0.3,
    roughness: 0.35
  }
}

// The rush of the switch: the body glows in the mimic's gradient (founder, 24 Nov: "un gradient de couleur rouge
// magenta... sa couleur quand il va posséder"), magenta at the core turning crimson toward the tips of its legs and
// tentacles (HUD_STYLE.colors.mimicEnd to .mimic), then turns black again.
function glow(t: number, intensity: number) {
  const a = HUD_STYLE.colors.mimicEnd
  const b = HUD_STYLE.colors.mimic
  const c = { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t }
  return { albedoColor: Color4.create(c.r * 0.6, c.g * 0.6, c.b * 0.6, 1), emissiveColor: Color3.create(c.r, c.g, c.b), emissiveIntensity: intensity, metallic: 0.2, roughness: 0.3 }
}

// The new boss roars as it stands in its host's place (possession-fx.ts, possessionRoar): its spikes out.
export function setRoar(visual: MimicVisual, on: boolean): void {
  visual.roar = on
}

export function setRushing(visual: MimicVisual, on: boolean): void {
  if (visual.rushing === on) return
  visual.rushing = on
  for (const segment of visual.segments) {
    const count = segment.group === 'leg' ? LEG_SEGMENTS : TENTACLE_SEGMENTS
    Material.setPbrMaterial(segment.entity, on ? glow(segment.index / Math.max(1, count - 1), 2.5) : matterOf(visual))
  }
  for (const sphere of visual.shell) Material.setPbrMaterial(sphere.entity, on ? glow(0.1, 3) : matterOf(visual))
  for (const bud of visual.buds) Material.setPbrMaterial(bud.entity, on ? glow(0.2, 2.5) : matterOf(visual))
  for (const spike of visual.spikes) Material.setPbrMaterial(spike.entity, on ? glow(0.15, 3) : matterOf(visual))
  Material.setPbrMaterial(visual.core, on ? glow(0, 5) : visual.rich ? heartGlow() : FLOWING)
}

// The berserk (founder, 28 Nov: it must show on the boss, not only in the HUD's text): black at the body, each limb
// turns to a glowing ember toward its tip.
function ember(t: number) {
  return {
    albedoColor: Color4.create(0.02 + 0.5 * t * t, 0.02, 0.02, 1),
    emissiveColor: Color3.create(1, 0.07 + 0.17 * t, 0.03),
    emissiveIntensity: 0.3 + 2.6 * Math.pow(t, 1.5),
    metallic: 0.2,
    roughness: 0.35
  }
}

const RAGE_HEART = { albedoColor: Color4.create(0.8, 0.08, 0.05, 1), emissiveColor: Color3.create(1, 0.18, 0.06), emissiveIntensity: 4.5, roughness: 0.3 }

// The boss's own see-through body keeps its look (setTranslucent), and the rush its own glow.
export function setEnraged(visual: MimicVisual, on: boolean): void {
  if (visual.enraged === on) return
  visual.enraged = on
  if (visual.alpha > 0 || visual.rushing) return
  for (const segment of visual.segments) {
    const count = segment.group === 'leg' ? LEG_SEGMENTS : TENTACLE_SEGMENTS
    Material.setPbrMaterial(segment.entity, on ? ember(segment.index / Math.max(1, count - 1)) : matterOf(visual))
  }
  for (const bud of visual.buds) Material.setPbrMaterial(bud.entity, on ? ember(0.45) : matterOf(visual))
  applyPoseMaterial(visual)
}

// The body's mass (its spheres, spikes and tentacles) see-through, its legs left solid: the player-boss's own body while a
// wall presses its camera into it (mimic.ts). The mass itself goes out of sight and a faint twin stands on each of its
// spheres and tentacle beads, following them; no material of the body changes.
export function setMassSeeThrough(visual: MimicVisual, on: boolean): void {
  if (visual.massFaint === on) return
  visual.massFaint = on
  const tentacles = visual.segments.filter((segment) => segment.group === 'tentacle')
  const parts = [visual.core]
  for (const segment of tentacles) parts.push(segment.entity, ...(segment.thorns ?? []))
  for (const part of [...visual.shell, ...visual.buds, ...visual.spikes]) parts.push(part.entity)
  for (const entity of parts) {
    if (on) VisibilityComponent.createOrReplace(entity, { visible: false })
    else VisibilityComponent.deleteFrom(entity)
  }
  if (on && visual.twins.length === 0) {
    for (const sphere of visual.shell) visual.twins.push(addTwin(sphere.entity, TWIN.mass))
    for (const segment of tentacles) visual.twins.push(addTwin(segment.entity, TWIN.tentacle))
  }
  for (const twin of visual.twins) VisibilityComponent.createOrReplace(twin, { visible: on })
}
// The twins' alphas: the mass's overlap several deep along a look, the tentacles' hardly.
const TWIN = { mass: 0.16, tentacle: 0.35 }

function addTwin(parent: Entity, alpha: number): Entity {
  const twin = engine.addEntity()
  Transform.create(twin, { parent })
  MeshRenderer.setSphere(twin)
  Material.setPbrMaterial(twin, {
    albedoColor: Color4.create(0.1, 0.06, 0.3, alpha),
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    metallic: 0.2,
    roughness: 0.3,
    castShadows: false
  })
  return twin
}

// The boss sees its own body see-through, so the bigger possessed mimic does not block its view.
export function setTranslucent(visual: MimicVisual, alpha: number): void {
  visual.alpha = alpha
  for (const segment of visual.segments) Material.setPbrMaterial(segment.entity, translucent(alpha))
  for (const sphere of visual.shell) Material.setPbrMaterial(sphere.entity, translucent(alpha))
  for (const bud of visual.buds) Material.setPbrMaterial(bud.entity, translucent(alpha))
  Material.setPbrMaterial(visual.core, translucent(alpha))
}

// A hit landed: the core flashes white for a moment, then the pose's colour comes back (animateMimicVisual).
export function flashMimicVisual(visual: MimicVisual, ms: number): void {
  const already = visual.flashUntil > 0
  visual.flashUntil = Date.now() + ms
  if (!visual.rich) {
    Material.setPbrMaterial(visual.core, { albedoColor: Color4.White(), emissiveColor: Color3.White(), emissiveIntensity: 5 })
    return
  }
  // The clump: the heart brightens in its own colour, at rest only, written once for a run of hits.
  const resting = visual.look === 'idle' || visual.look === 'recovery'
  if (!already && resting && visual.alpha === 0 && !visual.rushing && !visual.enraged) Material.setPbrMaterial(visual.core, heartGlow(CLUMP.hitGlow))
}

// A small mimic takes a hit (HIT_FEEL in config.ts; the mimic and the boss do not flinch: founder, 26 Nov): the core
// squashes, the tentacles splay, and it springs back; `strength` about 1, `dirX`/`dirZ` the blow's world direction
// (0, 0: no push), `freezeMs` how long the limbs hold still first.
export function joltMimicVisual(visual: MimicVisual, strength: number, dirX = 0, dirZ = 0, freezeMs = 0): void {
  const length = Math.hypot(dirX, dirZ)
  visual.jolt = strength
  visual.joltAge = 0
  visual.joltX = length > 0.01 ? dirX / length : 0
  visual.joltZ = length > 0.01 ? dirZ / length : 0
  if (freezeMs > 0) visual.freezeUntil = Date.now() + freezeMs
}

// Wind-up: glowing red core; strike: white flash; stunned: cold blue. Changed only when the pose changes.
export function setPose(visual: MimicVisual, pose: Pose): void {
  if (visual.look === pose) return
  visual.look = pose
  applyPoseMaterial(visual)
}

function applyPoseMaterial(visual: MimicVisual): void {
  const pose = visual.look
  if (visual.alpha > 0) {
    Material.setPbrMaterial(visual.core, translucent(visual.alpha))
  } else if (pose === 'windup') {
    Material.setPbrMaterial(visual.core, {
      albedoColor: Color4.create(0.9, 0.1, 0.08, 1),
      emissiveColor: Color3.create(1, 0.15, 0.1),
      emissiveIntensity: 3,
      roughness: 0.3
    })
  } else if (pose === 'strike') {
    Material.setPbrMaterial(visual.core, { albedoColor: Color4.White(), emissiveColor: Color3.White(), emissiveIntensity: 4 })
  } else if (pose === 'stunned') {
    Material.setPbrMaterial(visual.core, {
      albedoColor: Color4.create(0.2, 0.5, 1, 1),
      emissiveColor: Color3.create(0.3, 0.6, 1),
      emissiveIntensity: 2.5,
      roughness: 0.3
    })
  } else if (visual.enraged) {
    Material.setPbrMaterial(visual.core, RAGE_HEART)
  } else {
    Material.setPbrMaterial(visual.core, visual.rich ? heartGlow() : FLOWING)
  }
}

function approach(current: number, target: number, rate: number): number {
  return current + (target - current) * Math.min(1, rate)
}

function smoothstep(x: number): number {
  return x * x * (3 - 2 * x)
}

// Where a leg's foot is in the step cycle: planted and pushed back, then lifted high and swung forward.
function footOf(visual: MimicVisual, branch: number): { x: number; y: number; z: number; lift: number; outX: number; outZ: number } {
  const angle = (branch / LEG_COUNT) * Math.PI * 2 + Math.PI / 2
  const outX = Math.cos(angle)
  const outZ = Math.sin(angle)
  const g = MIMIC_GAIT
  const blend = visual.gaitBlend
  const u = (((visual.gaitPhase + branch / LEG_COUNT) % 1) + 1) % 1
  let along: number
  let lift = 0
  if (u < g.stance) {
    // On the floor: the foot stays put while the body passes over it.
    along = g.reach * (1 - (2 * u) / g.stance)
  } else {
    const s = (u - g.stance) / (1 - g.stance)
    along = g.reach * (-1 + 2 * smoothstep(s))
    lift = Math.sin(Math.PI * s) * g.lift
  }
  along *= blend
  lift *= blend
  // A lifted foot also flares out, so the swing reads from any side.
  const flare = lift * g.flare
  return {
    x: outX * (g.footRadius + flare) + visual.gaitDirX * along,
    y: FLOOR + lift,
    z: outZ * (g.footRadius + flare) + visual.gaitDirZ * along,
    lift,
    outX,
    outZ
  }
}

// A leg from the hip to the foot through a knee raised up and outward; the closer the foot, the higher the knee, as
// a leg of fixed length would. The curve is a quadratic Bezier that passes through the knee at its middle.
function legPoint(hip: Vector3, foot: { x: number; y: number; z: number; outX: number; outZ: number }, t: number): Vector3 {
  const midX = (hip.x + foot.x) / 2
  const midY = (hip.y + foot.y) / 2
  const midZ = (hip.z + foot.z) / 2
  const dist = Math.sqrt((foot.x - hip.x) ** 2 + (foot.y - hip.y) ** 2 + (foot.z - hip.z) ** 2)
  const flat = Math.sqrt(midX * midX + midZ * midZ)
  const outX = flat > 0.05 ? midX / flat : foot.outX
  const outZ = flat > 0.05 ? midZ / flat : foot.outZ
  // Bend direction: mostly up, partly out from the body.
  const norm = Math.sqrt(0.55 * 0.55 + 0.85 * 0.85)
  const half = MIMIC_GAIT.legLength / 2
  const rise = Math.sqrt(Math.max(0, half * half - (dist / 2) * (dist / 2)))
  const kneeX = midX + (outX * 0.55 * rise) / norm
  const kneeY = midY + (0.85 * rise) / norm
  const kneeZ = midZ + (outZ * 0.55 * rise) / norm
  const ctrlX = 2 * kneeX - midX
  const ctrlY = 2 * kneeY - midY
  const ctrlZ = 2 * kneeZ - midZ
  const a = (1 - t) * (1 - t)
  const b = 2 * (1 - t) * t
  const c = t * t
  return Vector3.create(a * hip.x + b * ctrlX + c * foot.x, a * hip.y + b * ctrlY + c * foot.y, a * hip.z + b * ctrlZ + c * foot.z)
}

// Legs: see legPoint. Tentacles above rise up and out and writhe. Computed locally each frame from the pose and
// the motion.
// Returns how many feet were set down this frame (the mimic's steps are heard: sounds.ts, MIMIC_STEP).
// `facing`: the body's world rotation, to turn a move's world direction into the body's frame.
// `place`: where the body stands in the base, for its spikes to bristle toward the player who looks; `own`: the body
// is the local player's own (the boss), whose spikes stay short.
export function animateMimicVisual(
  visual: MimicVisual,
  dt: number,
  speed = 1,
  motion: Motion | null = null,
  facing: Quaternion | null = null,
  place: { x: number; z: number } | null = null,
  own = false
): number {
  if (visual.flashUntil > 0 && Date.now() >= visual.flashUntil) {
    visual.flashUntil = 0
    applyPoseMaterial(visual)
  }
  // A heavy hit: the limbs hold still a moment (the body itself still goes where the server says).
  if (visual.freezeUntil > 0) {
    if (Date.now() < visual.freezeUntil) dt = 0
    else visual.freezeUntil = 0
  }
  const pose = visual.look
  const raiseTarget = pose === 'windup' ? 1 : pose === 'strike' ? -0.4 : pose === 'recovery' || pose === 'stunned' ? -0.6 : 0
  const spreadTarget = pose === 'windup' ? 0.5 : pose === 'strike' ? 1 : 0
  visual.raise = approach(visual.raise, raiseTarget, dt * (pose === 'strike' ? 18 : 6))
  visual.spread = approach(visual.spread, spreadTarget, dt * (pose === 'strike' ? 18 : 6))
  const tempo = pose === 'stunned' ? 0.25 : pose === 'windup' ? 2.5 : 1
  visual.elapsed += dt * speed * tempo
  const elapsed = visual.elapsed

  // The walk follows the distance travelled, in body units (the root is scaled).
  const scale = Transform.getOrNull(visual.root)?.scale.x ?? 1
  const bodySpeed = motion ? motion.speed / Math.max(0.1, scale) : 0
  const g = MIMIC_GAIT
  visual.gaitBlend = approach(visual.gaitBlend, Math.min(1, bodySpeed / g.fullAt), dt * 8)
  if (motion && motion.speed > 0.2) {
    const length = Math.sqrt(motion.dirX * motion.dirX + motion.dirZ * motion.dirZ) || 1
    visual.gaitDirX = approach(visual.gaitDirX, motion.dirX / length, dt * 10)
    visual.gaitDirZ = approach(visual.gaitDirZ, motion.dirZ / length, dt * 10)
  }
  const phaseBefore = visual.gaitPhase
  if (visual.gaitBlend > 0.01) visual.gaitPhase += dt * Math.min(g.maxCyclesPerSecond, Math.max(bodySpeed, g.fullAt * 0.5) / g.cycleLength)
  // A foot lands each time a leg's cycle starts again: three times a cycle, once the walk really shows.
  const footfalls = visual.gaitBlend > 0.35 ? Math.floor(visual.gaitPhase * LEG_COUNT) - Math.floor(phaseBefore * LEG_COUNT) : 0
  // One bounce per step (three steps a cycle), and a slight crouch while walking.
  const bob = visual.gaitBlend * (g.bob * (0.5 - 0.5 * Math.cos(visual.gaitPhase * Math.PI * 2 * LEG_COUNT)) - g.crouch)
  const feet = [0, 1, 2].map((branch) => footOf(visual, branch))
  const move = moveFrame(visual, Date.now(), facing, scale)
  // The hit taken: a spring that overshoots once and dies out, and the push in the body's own frame.
  let kick = 0
  if (visual.jolt > 0) {
    visual.joltAge += dt
    kick = visual.jolt * Math.exp(-visual.joltAge * HIT_FEEL.damping) * Math.cos(visual.joltAge * HIT_FEEL.swing)
    if (visual.joltAge > HIT_FEEL.seconds) visual.jolt = 0
  }
  let pushX = 0
  let pushZ = 0
  if (kick !== 0 && facing && (visual.joltX !== 0 || visual.joltZ !== 0)) {
    const forward = Vector3.rotate(Vector3.Forward(), facing)
    const reach = (kick * HIT_FEEL.push) / Math.max(0.1, scale)
    pushX = (visual.joltX * forward.z - visual.joltZ * forward.x) * reach
    pushZ = (visual.joltX * forward.x + visual.joltZ * forward.z) * reach
  }
  if (!move && visual.resized) {
    visual.resized = false
    for (const segment of visual.segments) {
      if (segment.group !== 'tentacle') continue
      Transform.getMutable(segment.entity).scale = Vector3.create(segment.size, segment.size, segment.size)
      setThorns(segment, 0, 0)
    }
  }

  for (const segment of visual.segments) {
    const t = (segment.index + 1) / (segment.group === 'leg' ? LEG_SEGMENTS : TENTACLE_SEGMENTS)
    const transform = Transform.getMutable(segment.entity)
    if (segment.group === 'leg') {
      const foot = feet[segment.branch]
      const hip = Vector3.create(foot.outX * g.hipRadius + pushX, -0.25 + bob, foot.outZ * g.hipRadius + pushZ)
      transform.position = legPoint(hip, foot, t)
    } else {
      const baseAngle = (segment.branch / TENTACLE_COUNT) * Math.PI * 2
      const angle = baseAngle + Math.sin(elapsed * 1.6 + segment.branch * 1.3 + segment.index * 0.4) * 0.3 * t
      const radius = (0.45 + t * (0.9 + visual.spread * 0.8)) * (1 + kick * HIT_FEEL.splay * t)
      const height = bob + 0.3 + t * (1.3 + visual.raise * 0.3) + Math.sin(elapsed * 2.4 + segment.branch + segment.index * 0.8) * 0.15 * t
      let x = Math.cos(angle) * radius
      let y = height
      let z = Math.sin(angle) * radius
      if (move) {
        const p = movePoint(move, segment, elapsed)
        const w = move.weight
        x += (p.x - x) * w
        y += (p.y - y) * w
        z += (p.z - z) * w
        const size = segment.size + (p.size * visual.thickness - segment.size) * w
        transform.scale = Vector3.create(size, size, size)
        visual.resized = true
        setThorns(segment, (p.prick ?? 0) * w, elapsed)
      }
      // The tips lag behind the body: they whip more than the core.
      transform.position = Vector3.create(x + pushX * (1 + t * 0.7), y, z + pushZ * (1 + t * 0.7))
    }
  }
  const tense = pose === 'windup'
  const pulse = (tense ? 1.2 : 1) + Math.sin(elapsed * (tense ? 9 : 3)) * (tense ? 0.08 : 0.04)
  // The small spheres at the limbs' roots follow their segment.
  for (const bud of visual.buds) {
    const at = Transform.get(bud.follow).position
    Transform.getMutable(bud.entity).position = Vector3.create(at.x + bud.offset.x, at.y + bud.offset.y, at.z + bud.offset.z)
  }
  // The clump's spheres: each holds, then darts to its next place and overshoots it (CLUMP).
  if (visual.shell.length > 0) {
    const sinceGasp = elapsed % CLUMP.gasp.every
    const gasp = 1 - CLUMP.gasp.depth * Math.exp(-sinceGasp * CLUMP.gasp.relax)
    for (const sphere of visual.shell) {
      const t = elapsed / sphere.period + sphere.phase
      const k = Math.floor(t)
      const x = Math.max(0, (t - k - sphere.hold) / (1 - sphere.hold))
      // Still, then out fast and past the mark before settling (an "ease out back").
      const p = x <= 0 ? 0 : 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2)
      const i = sphere.index
      const a0 = spot(i, k, 1)
      const b0 = spot(i, k, 2)
      const r0 = spot(i, k, 3)
      const tremble = x <= 0 ? Math.sin(elapsed * 31 + i * 1.7) * CLUMP.tremor : 0
      const wa = (a0 + (spot(i, k + 1, 1) - a0) * p) * CLUMP.wander + tremble
      const wb = (b0 + (spot(i, k + 1, 2) - b0) * p) * CLUMP.wander
      const reach = sphere.at * (1 + (r0 + (spot(i, k + 1, 3) - r0) * p) * CLUMP.breathe) * gasp
      const dx = sphere.dir.x + sphere.acrossA.x * wa + sphere.acrossB.x * wb
      const dy = sphere.dir.y + sphere.acrossA.y * wa + sphere.acrossB.y * wb
      const dz = sphere.dir.z + sphere.acrossA.z * wa + sphere.acrossB.z * wb
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
      Transform.getMutable(sphere.entity).position = Vector3.create((dx / length) * reach, (dy / length) * reach, (dz / length) * reach)
    }
  }
  // The heart swells to show what the body does: charging, striking, hit (the flash), and shrinks when stunned.
  if (visual.rich) {
    const h = CLUMP.heart
    const wanted = pose === 'windup' ? h.windup : pose === 'strike' ? h.strike : pose === 'stunned' ? h.stunned : visual.flashUntil > 0 ? h.flash : h.idle
    const next = approach(visual.heart, wanted, dt * 6)
    if (Math.abs(next - visual.heart) > 0.002) {
      visual.heart = next
      Transform.getMutable(visual.core).scale = Vector3.create(next, next, next)
    }
  }
  const core = Transform.getMutable(visual.clump)
  const shift = move ? moveCore(move) : Vector3.Zero()
  core.position = Vector3.create(shift.x + pushX, bob + shift.y, shift.z + pushZ)
  const squash = kick * HIT_FEEL.squash
  core.scale = Vector3.create(1.15 * pulse * (1 + squash), 1.0 * pulse * (1 - squash), 1.15 * pulse * (1 + squash))
  core.rotation = Quaternion.fromEulerDegrees(0, elapsed * (visual.rich ? CLUMP.turn : 20), 0)
  if (visual.spikes.length > 0) {
    const at = PARASITE_MATTER.spikes
    // The magnet: the way to the player from the body, in the clump's own frame (the body turns, the clump too).
    let magnet: Vector3 | null = null
    let pull = 0
    const player = place && !own ? Transform.getOrNull(engine.PlayerEntity) : null
    if (place && player) {
      const dx = player.position.x - place.x
      const dz = player.position.z - place.z
      const far = Math.sqrt(dx * dx + dz * dz)
      if (far > 0.5) {
        pull = Math.max(0, Math.min(1, (at.far - far) / (at.far - at.near)))
        let way = Vector3.create(dx / far, 0, dz / far)
        if (facing) way = Vector3.rotate(way, Quaternion.create(-facing.x, -facing.y, -facing.z, facing.w))
        magnet = Vector3.rotate(way, Quaternion.create(-core.rotation.x, -core.rotation.y, -core.rotation.z, core.rotation.w))
      }
    }
    visual.surge = approach(visual.surge, visual.roar ? 1.25 : pose === 'windup' ? 1 : pose === 'strike' ? 1.25 : 0, dt * (visual.roar || pose === 'strike' ? 20 : 7))
    visual.limp = approach(visual.limp, pose === 'stunned' ? at.limp : 1, dt * 5)
    const rage = visual.enraged ? at.rage : 1
    const part = own ? at.own : 1
    for (const spike of visual.spikes) {
      const facingIt = magnet ? Math.max(0, Vector3.dot(spike.dir, magnet)) : 0
      const beat = 0.75 + 0.25 * Math.sin(elapsed * 9 * rage + spike.phase * 6.283)
      const idle = at.ripple * (0.5 + 0.5 * Math.sin(elapsed * 2.3 + spike.phase * 10.7))
      const reach = at.reach * Math.max(pull * facingIt * facingIt, visual.surge * at.surge) * beat
      const length = ((at.rest * rage + idle) * visual.limp + reach) * part
      const width = at.width * (1 - 0.3 * Math.min(1, facingIt * pull + visual.surge))
      const transform = Transform.getMutable(spike.entity)
      transform.position = Vector3.scale(spike.dir, at.root + length / 2)
      transform.scale = Vector3.create(width, length, width)
    }
  }
  return footfalls
}

// The pose for a synced MimicAction (config.ts): Idle 0, Windup 1, Strike 2, Recovery 3, Stunned 4.
const POSES: Pose[] = ['idle', 'windup', 'strike', 'recovery', 'stunned']
export function poseOf(action: number): Pose {
  return POSES[action] ?? 'idle'
}
