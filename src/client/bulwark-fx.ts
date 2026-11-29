import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { BotBody } from '../shared/components'
import { ClassId } from '../shared/classes'
import { ABILITIES, BATON_COMBO, BOSS_SCALE, BOSS_STUN_MS, BULWARK_FX, MIMIC, MimicMode } from '../shared/config'
import { room } from '../shared/messages'
import { getComputerMimicHitPoint } from './computer-mimic'
import { getPossessedHitPoint } from './mimic'
import { impactBurst } from './shot-fx'
import { kickRig } from './shoulder-camera'
import { findPlayerEntity, getMimic, getMyAddress, getMyPlayer } from './state'
import { isMimicWindingUp } from './telegraphs'
import { shipEntities } from './ship-space'

// What everyone sees of the Bulwark's kit (BULWARK_FX in config.ts; founder, 26 Nov: "on comprend pas visuellement
// comment ça fonctionne ni la charge stun ni le shield encore moins comment l'utiliser spatialement avec les autres
// joueurs"). All of it is drawn from the server's events, which every client of the base receives:
// - 'charge' (the Bulwark's address): a trail of light is laid on the deck behind the runner, and where the charge
//   ends a ring runs out to the charge's reach, so one sees what it could have stunned;
// - 'stun': the mimic takes a burst and a ring of the same blue;
// - 'combo' with the chain's last move: the baton's heavy blow sweeps, a ring runs out from the Bulwark to its reach
//   (this player's own is drawn at its own last move, landed or not: showHeavyBlowRing);
// - 'shield': an arc of light panels stands in front of the Bulwark and follows it for the shield's time, and the
//   round of deck it covered as it rose is drawn for a moment (who stood inside is protected);
// - 'protected' (a hero's address, how long): that hero wears a shell of light, whether the shield or the Medic's
//   surge gave it.

const BLUE = Color3.create(0.3, 0.6, 1)

type Fading = { entity: Entity; bornAt: number; lifeMs: number; from: Vector3; to: Vector3 }
type Dash = { address: string; until: number; first: Vector3 | null; last: Vector3 | null; next: number }
// This player's own charge, drawn from where it starts to where it ends as the run goes: the server's 'charge' event
// comes back when the run is nearly over, so a trail started by it showed one bar at the end (seen in the Explorer,
// 26 Nov; founder: "il y a pas d'effets visuels ni rien").
// `to` is where the trail ends, `stop` where the runner does (the trail runs on ahead of a short run).
type Run = { from: Vector3; to: Vector3; stop: Vector3; startedAt: number; drawn: number }
type Wall = { address: string; until: number; panels: Entity[] }
type Shell = { address: string; until: number; entity: Entity }

const fading: Fading[] = []
const dashes: Dash[] = []
const runs: Run[] = []
// Whether this player's charge is ready, told by the controls (hero-controls.ts).
let chargeReady: () => boolean = () => true

export function setChargeReady(probe: () => boolean): void {
  chargeReady = probe
}

// The trail of this player's own charge, from the press.
export function startChargeTrail(from: Vector3, to: Vector3, stop: Vector3): void {
  runs.push({ from: Vector3.clone(from), to: Vector3.clone(to), stop: Vector3.clone(stop), startedAt: Date.now(), drawn: 0 })
}
const walls: Wall[] = []
const shells: Shell[] = []

function light(alpha: number, intensity: number) {
  return {
    albedoColor: Color4.create(BLUE.r, BLUE.g, BLUE.b, alpha),
    emissiveColor: BLUE,
    emissiveIntensity: intensity,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

function textured(src: string, intensity: number) {
  return {
    texture: Material.Texture.Common({ src }),
    emissiveTexture: Material.Texture.Common({ src }),
    albedoColor: Color4.create(BLUE.r, BLUE.g, BLUE.b, 1),
    emissiveColor: BLUE,
    emissiveIntensity: intensity,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false
  }
}

// A hero's place and the way they face: a player's avatar, or a computer ally's body.
function heroPose(address: string): { position: Vector3; rotation: Quaternion } | null {
  let entity: Entity | null = null
  if (address.startsWith('bot:')) {
    for (const [body, bot] of shipEntities(BotBody)) if (bot.address === address) entity = body
  } else entity = findPlayerEntity(address)
  const transform = entity !== null ? Transform.getOrNull(entity) : null
  return transform ? { position: transform.position, rotation: transform.rotation } : null
}

// Something that changes size over its short life and goes.
function fade(entity: Entity, lifeMs: number, from: Vector3, to: Vector3): void {
  fading.push({ entity, bornAt: Date.now(), lifeMs, from, to })
}

// A ring flat on the deck, running out to `radius` metres.
function ring(at: Vector3, radius: number, ms: number): void {
  const entity = engine.addEntity()
  Transform.create(entity, { position: Vector3.create(at.x, at.y + 0.07, at.z), rotation: Quaternion.fromEulerDegrees(90, 0, 0), scale: Vector3.create(0.4, 0.4, 1) })
  MeshRenderer.setPlane(entity)
  Material.setPbrMaterial(entity, textured(BULWARK_FX.ringTexture, 4))
  fade(entity, ms, Vector3.create(0.4, 0.4, 1), Vector3.create(radius * 2, radius * 2, 1))
}

// A bar of light flat on the deck from `a` to `b`, `width` wide, shrinking away over `ms`.
function bar(a: Vector3, b: Vector3, width: number, ms: number, intensity: number): void {
  const length = Math.hypot(b.x - a.x, b.z - a.z)
  if (length < 0.05) return
  const entity = engine.addEntity()
  const yaw = (Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI
  const from = Vector3.create(width, 0.03, length)
  Transform.create(entity, { position: Vector3.create((a.x + b.x) / 2, a.y + 0.06, (a.z + b.z) / 2), rotation: Quaternion.fromEulerDegrees(0, yaw, 0), scale: from })
  MeshRenderer.setBox(entity)
  Material.setPbrMaterial(entity, light(0.75, intensity))
  fade(entity, ms, from, Vector3.create(0.02, 0.03, length))
}

function mimicPoint(): { at: Vector3; scale: number } | null {
  const mimic = getMimic()
  const possessed = mimic?.state.mode === MimicMode.Possessed
  const point = possessed ? getPossessedHitPoint() : getComputerMimicHitPoint()
  if (!point) return null
  return { at: point, scale: possessed ? BOSS_SCALE : mimic && mimic.state.scale > 0 ? mimic.state.scale : 1 }
}

// Another hero's charge: their avatar is followed, a little longer than the run lasts (it reaches this screen late).
function onCharge(address: string): void {
  if (address === getMyAddress()) return
  dashes.push({ address, until: Date.now() + ABILITIES.charge.travelMs + 350, first: null, last: null, next: 0 })
}

// The combo's last blow (BATON_COMBO.sweep): a ring runs out from the Bulwark to the blow's reach, for everyone.
// This player's own is asked for by its own swing (hero-attack.ts), so it shows in the hunt, in the lobby and in the
// air, and comes down with the blow; the server's word for the same blow, a moment later, draws no second one.
let heavyRingAt = 0
let ownHeavyRingAt = 0

export function showHeavyBlowRing(): void {
  heavyRingAt = Date.now() + BATON_COMBO.heavyLandsMs
  ownHeavyRingAt = heavyRingAt
}

function onHeavyBlow(address: string): void {
  if (address === getMyAddress() && Date.now() - ownHeavyRingAt < 900) return
  const pose = heroPose(address)
  if (pose) ring(pose.position, BATON_COMBO.sweep, BULWARK_FX.ringMs)
}

// A charge that hits without stunning: a burst on the mimic, a jolt of the camera.
function onChargeHit(): void {
  const body = mimicPoint()
  if (!body) return
  impactBurst(Vector3.create(body.at.x, body.at.y - 0.6 * body.scale, body.at.z), BULWARK_FX.hitBurst * body.scale, BLUE)
  kickRig(0, 0.45)
}

// The mark of the right moment (ABILITIES.charge): a ring of the Bulwark's blue pulsing on the deck under a mimic
// that a charge would stun now. Only the Bulwark sees it, and only with the charge ready and the mimic not just
// stunned (the server keeps the same count: combat.ts, stunImmuneUntil).
let cue: Entity | null = null
let stunImmuneUntil = 0

function cueSystem(now: number): void {
  const me = getMyPlayer()
  const body = me && me.classId === ClassId.Bulwark && !me.downed && !me.dead && chargeReady() && now >= stunImmuneUntil && isMimicWindingUp() ? mimicPoint() : null
  if (!body) {
    if (cue !== null) {
      engine.removeEntity(cue)
      cue = null
    }
    return
  }
  if (cue === null) {
    cue = engine.addEntity()
    Transform.create(cue, { rotation: Quaternion.fromEulerDegrees(90, 0, 0) })
    MeshRenderer.setPlane(cue)
    Material.setPbrMaterial(cue, textured(BULWARK_FX.ringTexture, 6))
  }
  const beat = 0.82 + 0.18 * Math.sin((now / 1000) * BULWARK_FX.cue.pulses * 2 * Math.PI)
  const size = BULWARK_FX.cue.size * body.scale * beat
  const transform = Transform.getMutable(cue)
  transform.position = Vector3.create(body.at.x, 0.09, body.at.z)
  transform.scale = Vector3.create(size, size, 1)
}

function onStun(ms: number): void {
  stunImmuneUntil = Date.now() + ms + ABILITIES.charge.stunImmunityMs
  const body = mimicPoint()
  if (!body) return
  const heart = Vector3.create(body.at.x, body.at.y - 0.6 * body.scale, body.at.z)
  impactBurst(heart, BULWARK_FX.stunBurst * body.scale, BLUE)
  ring(Vector3.create(body.at.x, 0, body.at.z), 2.2 * body.scale, BULWARK_FX.ringMs)
  kickRig(0, 0.6)
}

function onShield(address: string, ms: number): void {
  const pose = heroPose(address)
  if (!pose) return
  const panels: Entity[] = []
  for (let i = 0; i < BULWARK_FX.panels; i++) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: pose.position, scale: Vector3.Zero() })
    MeshRenderer.setPlane(entity)
    Material.setPbrMaterial(entity, textured(BULWARK_FX.hexTexture, 3))
    panels.push(entity)
  }
  walls.push({ address, until: Date.now() + ms, panels })
  // The round of deck it covers as it rises: a ring running out to the cover's range, and a circle that stays there.
  const range = ABILITIES.shield.coverRange
  const at = (angle: number) => Vector3.create(pose.position.x + Math.sin(angle) * range, pose.position.y, pose.position.z + Math.cos(angle) * range)
  ring(pose.position, range, BULWARK_FX.zoneRingMs)
  const bars = BULWARK_FX.zoneBars
  for (let i = 0; i < bars; i++) bar(at((2 * Math.PI * i) / bars), at((2 * Math.PI * (i + 0.8)) / bars), 0.26, BULWARK_FX.zoneMs, 3)
}

function onProtected(address: string, ms: number): void {
  const until = Date.now() + ms
  const worn = shells.find((shell) => shell.address === address)
  if (worn) {
    worn.until = Math.max(worn.until, until)
    return
  }
  const entity = engine.addEntity()
  Transform.create(entity, { scale: Vector3.Zero() })
  MeshRenderer.setSphere(entity)
  Material.setPbrMaterial(entity, light(0.16, 2))
  shells.push({ address, until, entity })
}

export function bulwarkFxSystem(): void {
  const now = Date.now()
  cueSystem(now)
  if (heavyRingAt > 0 && now >= heavyRingAt) {
    heavyRingAt = 0
    const own = Transform.getOrNull(engine.PlayerEntity)
    if (own) ring(own.position, BATON_COMBO.sweep, BULWARK_FX.ringMs)
  }

  // This player's own charge: the trail laid piece by piece as the run goes, then the ring at its end.
  for (let i = runs.length - 1; i >= 0; i--) {
    const run = runs[i]
    const pieces = BULWARK_FX.trail
    const reached = Math.min(pieces, Math.ceil(((now - run.startedAt) / ABILITIES.charge.travelMs) * pieces))
    while (run.drawn < reached) {
      bar(Vector3.lerp(run.from, run.to, run.drawn / pieces), Vector3.lerp(run.from, run.to, (run.drawn + 1) / pieces), BULWARK_FX.trailWidth, BULWARK_FX.trailMs, 1.6)
      run.drawn++
    }
    if (run.drawn >= pieces) {
      ring(run.stop, ABILITIES.charge.hitRange, BULWARK_FX.ringMs)
      runs.splice(i, 1)
    }
  }

  // Another hero's: a bar from where the runner was to where they are, a few times over the run; then the ring.
  for (let i = dashes.length - 1; i >= 0; i--) {
    const dash = dashes[i]
    const pose = heroPose(dash.address)
    if (pose && now >= dash.next) {
      if (dash.last) bar(dash.last, pose.position, BULWARK_FX.trailWidth, BULWARK_FX.trailMs, 1.6)
      if (!dash.first) dash.first = Vector3.clone(pose.position)
      dash.last = Vector3.clone(pose.position)
      dash.next = now + ABILITIES.charge.travelMs / BULWARK_FX.trail
    }
    if (now >= dash.until) {
      if (pose) {
        // A run too short to have left a trail (a charge started against the mimic): one bar ahead of the runner.
        const run = dash.first ? Math.hypot(pose.position.x - dash.first.x, pose.position.z - dash.first.z) : 0
        if (run < BULWARK_FX.trailMin) {
          const forward = Vector3.rotate(Vector3.Forward(), pose.rotation)
          const ahead = BULWARK_FX.trailMin - run
          bar(pose.position, Vector3.create(pose.position.x + forward.x * ahead, pose.position.y, pose.position.z + forward.z * ahead), BULWARK_FX.trailWidth, BULWARK_FX.trailMs, 1.6)
        }
        ring(pose.position, ABILITIES.charge.hitRange, BULWARK_FX.ringMs)
      }
      dashes.splice(i, 1)
    }
  }

  // The shield's wall: an arc of panels in front of the Bulwark, turning with it; it sinks in its last moments.
  for (let i = walls.length - 1; i >= 0; i--) {
    const wall = walls[i]
    const pose = heroPose(wall.address)
    const left = wall.until - now
    if (left <= 0 || !pose) {
      for (const panel of wall.panels) engine.removeEntity(panel)
      walls.splice(i, 1)
      continue
    }
    const forward = Vector3.rotate(Vector3.Forward(), pose.rotation)
    const facing = Math.atan2(forward.x, forward.z)
    const grown = Math.min(1, (ABILITIES.shield.durationMs - left) / 200, left / 300)
    const count = wall.panels.length
    const arc = (BULWARK_FX.wallArc * Math.PI) / 180
    const width = (2 * BULWARK_FX.wallRadius * Math.sin(arc / count / 2)) * 1.04
    wall.panels.forEach((panel, k) => {
      const angle = facing + arc * ((k + 0.5) / count - 0.5)
      const transform = Transform.getMutable(panel)
      transform.position = Vector3.create(
        pose.position.x + Math.sin(angle) * BULWARK_FX.wallRadius,
        pose.position.y + (BULWARK_FX.wallHeight * grown) / 2 + 0.05,
        pose.position.z + Math.cos(angle) * BULWARK_FX.wallRadius
      )
      transform.rotation = Quaternion.fromEulerDegrees(0, (angle * 180) / Math.PI, 0)
      transform.scale = Vector3.create(width, BULWARK_FX.wallHeight * grown, 1)
    })
  }

  // A protected hero's shell follows them, breathing a little.
  for (let i = shells.length - 1; i >= 0; i--) {
    const shell = shells[i]
    const pose = heroPose(shell.address)
    const left = shell.until - now
    if (left <= 0 || !pose) {
      engine.removeEntity(shell.entity)
      shells.splice(i, 1)
      continue
    }
    const size = BULWARK_FX.shell * Math.min(1, left / 300) * (1 + 0.04 * Math.sin(now / 140))
    const transform = Transform.getMutable(shell.entity)
    transform.position = Vector3.create(pose.position.x, pose.position.y + 1.0, pose.position.z)
    transform.scale = Vector3.create(size, size, size)
  }

  for (let i = fading.length - 1; i >= 0; i--) {
    const item = fading[i]
    const t = (now - item.bornAt) / item.lifeMs
    if (t >= 1) {
      engine.removeEntity(item.entity)
      fading.splice(i, 1)
      continue
    }
    const k = 1 - (1 - t) * (1 - t)
    Transform.getMutable(item.entity).scale = Vector3.lerp(item.from, item.to, k)
  }
}

export function setupBulwarkFx(): void {
  room.onMessage('fx', (data) => {
    if (data.kind === 'charge') onCharge(data.address)
    else if (data.kind === 'stun') onStun(getMimic()?.state.mode === MimicMode.Possessed ? BOSS_STUN_MS : MIMIC.stunMs)
    else if (data.kind === 'chargeHit') onChargeHit()
    else if (data.kind === 'combo' && data.amount === BATON_COMBO.factors.length - 1) onHeavyBlow(data.address)
    else if (data.kind === 'shield') onShield(data.address, ABILITIES.shield.durationMs)
    else if (data.kind === 'protected') onProtected(data.address, data.amount)
  })
}
