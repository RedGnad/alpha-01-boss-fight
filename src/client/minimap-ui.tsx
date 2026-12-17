import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { CLASS_INFO } from '../shared/classes'
import { ConsoleState } from '../shared/components'
import { AidKind, CONSOLE_AIDS, CONSOLE_LOOK_COLORS, HUD_STYLE, MINIMAP, OBJECTIVE_ALERT, Phase } from '../shared/config'
import { CONSOLE_SPOTS, SHIP_SIZE } from '../shared/ship-layout'
import { isAidOnline } from './aids-view'
import { getComputerMimicPosition } from './computer-mimic'
import { consoleLook } from './consoles-view'
import { findHeroPosition, getMatchState, getMyAddress, getPlayers } from './state'
import { Frame, hudTheme, rgba, Txt } from './hud-style'
import { shipEntities } from './ship-space'

// The mini-map (MINIMAP in config.ts): the plan drawn from ship-layout.ts as the panel's texture, north up, with a
// dot for the player (and a smaller one ahead of it for where they face) and one per living hero of the team, in
// their class colour; a downed ally blinks red, so the team finds who to revive. The mimic and the boss show only
// once the bridge's reactor lock is online (founder, 23 Nov): the ship's sensors put them on every hero's map, a red
// dot that pulses. A texture on a UI entity: docs 2d-ui/ui_background ("texture", "textureMode: stretch"). It takes no
// clicks (pointerFilter 'none'), so nothing under it is blocked, on a phone either.

const ME = Color4.White()
const OUTLINE = Color4.create(0.05, 0.06, 0.09, 1)
const DOWNED = Color4.create(1, 0.15, 0.15, 1)
const DOWNED_DIM = Color4.create(1, 0.15, 0.15, 0.25)
// The ring's empty track under its filled part.
const RING_TRACK = Color4.create(0.05, 0.07, 0.11, 0.85)

function toMap(x: number, z: number): { left: number; top: number } {
  const clampedX = Math.max(0, Math.min(SHIP_SIZE, x))
  const clampedZ = Math.max(0, Math.min(SHIP_SIZE, z))
  return { left: (clampedX / SHIP_SIZE) * MINIMAP.size, top: ((SHIP_SIZE - clampedZ) / SHIP_SIZE) * MINIMAP.size }
}

function Dot(props: { key?: string; x: number; z: number; size: number; color: Color4; outline?: boolean; outlineColor?: Color4 }) {
  const at = toMap(props.x, props.z)
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { left: at.left - props.size / 2, top: at.top - props.size / 2 },
        width: props.size,
        height: props.size,
        borderRadius: props.size / 2,
        borderWidth: props.outline ? 2 : 0,
        borderColor: props.outlineColor ?? OUTLINE,
        pointerFilter: 'none'
      }}
      uiBackground={{ color: props.color }}
    />
  )
}

// Each console's marker in the one colour code (CONSOLE_LOOK_COLORS), a sprite of MINIMAP.markers: a diamond with a
// sign and, while it is worked, a ring that fills with the work. A console to do is always shown, amber, and swells
// slowly; one being worked blinks; full, online or spent, it is still (MINIMAP's comment says where each comes from).
// When a console becomes workable (the hunt's start, the final's, the berserk's reopening), rings run out of its
// marker to catch the eye (founder, 25 Nov: "à l'activation... les consoles sur la mini map aient une petite animation
// pour attirer le regard"): PING_RINGS rings, PING_GAP_MS apart, each growing to PING_GROW times the marker in
// PING_MS while it fades.
// Since 30 Nov the marker first drops onto the map, each system after the one before (OBJECTIVE_ALERT), and its
// rings run out as it lands; `alertSince` keeps when each console became workable, for the drop, the frames' flash
// and the marks on the screen (ObjectivePips).
const PING_MS = 1100
const PING_GAP_MS = 450
const PING_RINGS = 3
const PING_GROW = 4.2
const wasAvailable = new Map<number, boolean>()
const pingSince = new Map<number, number>()
const alertSince = new Map<number, number>()

// A console's turn in the alert: the order of CONSOLE_AIDS.
function alertDelay(consoleId: number): number {
  return Math.max(0, CONSOLE_AIDS.findIndex((station) => station.id === consoleId)) * OBJECTIVE_ALERT.stepMs
}

// True while the frames of the map and of the systems panel are lit amber by the alert.
export function isObjectiveFlash(now = Date.now()): boolean {
  let first = Infinity
  for (const since of alertSince.values()) first = Math.min(first, since)
  const t = now - first
  if (!(t >= 0) || t >= OBJECTIVE_ALERT.flashes * 2 * OBJECTIVE_ALERT.flashMs) return false
  return Math.floor(t / OBJECTIVE_ALERT.flashMs) % 2 === 0
}
export const OBJECTIVE_COLOR = CONSOLE_LOOK_COLORS.idle
type Ring = { key: string; x: number; z: number; color: Color4; size: number }
type Marker = { key: string; x: number; z: number; color: Color4; size: number; sprite: number; ring: number; ringColor: Color4 }

// A sprite's place in the sheet, four cells a side, as a texture crop (bottom-left, top-left, top-right, bottom-right).
function cell(index: number): number[] {
  const u = (index % 4) / 4
  const v = 1 - Math.floor(index / 4) / 4
  return [u, v - 0.25, u, v, u + 0.25, v, u + 0.25, v - 0.25]
}
const SPRITE = { todo: 0, full: 1, done: 2, spent: 3, ring: 4 }

function consoleRings(markers: Marker[], now: number): Ring[] {
  const rings: Ring[] = []
  for (const marker of markers) {
    const id = Number(marker.key.split('-')[1])
    const since = pingSince.get(id)
    if (since === undefined) continue
    for (let i = 0; i < PING_RINGS; i++) {
      const t = (now - since - i * PING_GAP_MS) / PING_MS
      if (t < 0 || t > 1) continue
      const size = Math.round(MINIMAP.marker * (1 + (PING_GROW - 1) * t))
      rings.push({ key: `${marker.key}-ring${i}`, x: marker.x, z: marker.z, color: Color4.create(marker.color.r, marker.color.g, marker.color.b, 1 - t), size })
    }
    if (now - since > PING_MS + (PING_RINGS - 1) * PING_GAP_MS) pingSince.delete(id)
  }
  return rings
}

function consoleMarkers(phase: number): Marker[] {
  const markers: Marker[] = []
  // Nothing of the systems on the map before the hunt (founder, 30 Nov: "on voit les icônes jaunes des consoles sur
  // la mini map avant même l'apparition du boss, c'est trop tôt"): they come with the hunt, by their drop.
  if (phase !== Phase.Hunt && phase !== Phase.Switch && phase !== Phase.Final) return markers
  const workPhase = phase === Phase.Hunt || phase === Phase.Final
  const now = Date.now()
  const wave = 0.5 - 0.5 * Math.cos((2 * Math.PI * (now % MINIMAP.markerPulseMs)) / MINIMAP.markerPulseMs)
  const swollen = Math.round(MINIMAP.marker * (1 + (MINIMAP.markerPulse - 1) * wave))
  const bright = now % (MINIMAP.markerBlinkMs * 2) < MINIMAP.markerBlinkMs
  for (const [, state] of shipEntities(ConsoleState)) {
    const station = CONSOLE_AIDS[state.consoleId]
    const spot = station ? CONSOLE_SPOTS.find((s) => s.name === station.name) : undefined
    if (!spot) continue
    const look = consoleLook(state)
    const tint = CONSOLE_LOOK_COLORS[look]
    const available = workPhase && (look === 'idle' || look === 'working')
    if (available && !wasAvailable.get(state.consoleId)) {
      alertSince.set(state.consoleId, now)
      pingSince.set(state.consoleId, now + alertDelay(state.consoleId) + OBJECTIVE_ALERT.dropMs)
    }
    wasAvailable.set(state.consoleId, available)
    const worked = workPhase && (look === 'working' || look === 'full')
    let alpha = look === 'working' && workPhase && !bright ? MINIMAP.markerBlinkDim : 1
    let size = look === 'idle' && workPhase ? swollen : MINIMAP.marker
    // The drop: not on the map before its turn, then from dropScale times its size down to it, easing out.
    const alerted = alertSince.get(state.consoleId)
    if (alerted !== undefined) {
      const alertMs = OBJECTIVE_ALERT.pipsSeconds * 1000 + alertDelay(state.consoleId) + OBJECTIVE_ALERT.dropMs + 200
      if (!available || now - alerted > alertMs) alertSince.delete(state.consoleId)
      const t = (now - alerted - alertDelay(state.consoleId)) / OBJECTIVE_ALERT.dropMs
      if (available && t < 0) continue
      if (available && t < 1) {
        const eased = 1 - (1 - t) * (1 - t)
        size = Math.round(MINIMAP.marker * (OBJECTIVE_ALERT.dropScale + (1 - OBJECTIVE_ALERT.dropScale) * eased))
        alpha = 0.35 + 0.65 * eased
      }
    }
    markers.push({
      key: `console-${state.consoleId}`,
      x: spot.zone.x,
      z: spot.zone.z,
      color: Color4.create(tint.r, tint.g, tint.b, alpha),
      size,
      sprite: look === 'done' ? SPRITE.done : look === 'spent' ? SPRITE.spent : look === 'full' ? SPRITE.full : SPRITE.todo,
      // The ring's twelfths, from the work done.
      ring: worked ? Math.max(1, Math.min(12, Math.ceil((state.progress / 100) * 12))) : 0,
      ringColor: Color4.create(tint.r, tint.g, tint.b, 1)
    })
  }
  return markers
}

export function MiniMap() {
  const match = getMatchState()
  const phase = match?.phase ?? Phase.Lobby
  // From the class countdown on, before the mimic comes out (founder, 21 Nov), to the end of the final.
  if (phase === Phase.Lobby || phase === Phase.End) return null
  const me = getMyAddress()
  const boss = match?.bossAddress ?? ''
  if (me && me === boss) return null

  const markers = consoleMarkers(phase)
  const blinkOn = Date.now() % (MINIMAP.blinkMs * 2) < MINIMAP.blinkMs
  const dots: { key: string; x: number; z: number; size: number; color: Color4; outline: boolean }[] = []
  for (const player of getPlayers()) {
    if (player.address === me || player.address === boss || player.dead || player.classId === 0) continue
    const at = findHeroPosition(player.address)
    if (!at) continue
    const info = CLASS_INFO[player.classId]
    const color = player.downed ? (blinkOn ? DOWNED : DOWNED_DIM) : info ? Color4.create(info.color.r, info.color.g, info.color.b, 1) : ME
    dots.push({ key: player.address, x: at.x, z: at.z, size: player.downed ? MINIMAP.downedDot : MINIMAP.allyDot, color, outline: true })
  }

  let mimic: { x: number; z: number; size: number } | null = null
  if ((phase === Phase.Hunt || phase === Phase.Switch || phase === Phase.Final) && isAidOnline(AidKind.ReactorLock)) {
    const at = getComputerMimicPosition() ?? (boss ? findHeroPosition(boss) : null)
    const wave = 0.5 - 0.5 * Math.cos((2 * Math.PI * (Date.now() % MINIMAP.mimicPulseMs)) / MINIMAP.mimicPulseMs)
    if (at) mimic = { x: at.x, z: at.z, size: Math.round(MINIMAP.mimicDot * (1 + 0.35 * wave)) }
  }
  const mimicColor = Color4.create(HUD_STYLE.colors.mimic.r, HUD_STYLE.colors.mimic.g, HUD_STYLE.colors.mimic.b, 1)

  const self = Transform.getOrNull(engine.PlayerEntity)
  let ahead: { x: number; z: number } | null = null
  if (self) {
    const forward = Vector3.rotate(Vector3.Forward(), self.rotation)
    const metresAhead = (MINIMAP.meDot / MINIMAP.size) * SHIP_SIZE
    ahead = { x: self.position.x + forward.x * metresAhead, z: self.position.z + forward.z * metresAhead }
  }

  // In the HUD's frame (hud-style.tsx), the plan tinted in the ship's colour; amber while the alert flashes.
  const theme = hudTheme()
  const pad = 10
  return (
    <Frame
      tint={isObjectiveFlash() ? OBJECTIVE_COLOR : theme.frame}
      uiTransform={{
        positionType: 'absolute',
        position: { top: MINIMAP.top, right: MINIMAP.right },
        width: MINIMAP.size + pad * 2,
        height: MINIMAP.size + pad * 2,
        padding: pad
      }}
    >
    <UiEntity
      uiTransform={{ width: MINIMAP.size, height: MINIMAP.size, pointerFilter: 'none' }}
      uiBackground={{ color: rgba(theme.accent, 0.9), texture: { src: MINIMAP.image }, textureMode: 'stretch' }}
    >
      {consoleRings(markers, Date.now()).map((ring) => (
        <UiEntity
          key={ring.key}
          uiTransform={{
            positionType: 'absolute',
            position: { left: toMap(ring.x, ring.z).left - ring.size / 2, top: toMap(ring.x, ring.z).top - ring.size / 2 },
            width: ring.size,
            height: ring.size,
            borderWidth: 3,
            borderColor: ring.color,
            borderRadius: ring.size / 2,
            pointerFilter: 'none'
          }}
        />
      ))}
      {markers
        .filter((marker) => marker.ring > 0)
        .map((marker) => (
          <UiEntity
            key={`${marker.key}-track`}
            uiTransform={{
              positionType: 'absolute',
              position: { left: toMap(marker.x, marker.z).left - MINIMAP.markerRing / 2, top: toMap(marker.x, marker.z).top - MINIMAP.markerRing / 2 },
              width: MINIMAP.markerRing,
              height: MINIMAP.markerRing,
              pointerFilter: 'none'
            }}
            uiBackground={{ color: RING_TRACK, texture: { src: MINIMAP.markers }, textureMode: 'stretch', uvs: cell(SPRITE.ring + 11) }}
          >
            <UiEntity
              uiTransform={{ positionType: 'absolute', position: { left: 0, top: 0 }, width: MINIMAP.markerRing, height: MINIMAP.markerRing, pointerFilter: 'none' }}
              uiBackground={{ color: marker.ringColor, texture: { src: MINIMAP.markers }, textureMode: 'stretch', uvs: cell(SPRITE.ring + marker.ring - 1) }}
            />
          </UiEntity>
        ))}
      {markers.map((marker) => (
        <UiEntity
          key={marker.key}
          uiTransform={{
            positionType: 'absolute',
            position: { left: toMap(marker.x, marker.z).left - marker.size / 2, top: toMap(marker.x, marker.z).top - marker.size / 2 },
            width: marker.size,
            height: marker.size,
            pointerFilter: 'none'
          }}
          uiBackground={{ color: marker.color, texture: { src: MINIMAP.markers }, textureMode: 'stretch', uvs: cell(marker.sprite) }}
        />
      ))}
      {dots.map((dot) => (
        <Dot key={dot.key} x={dot.x} z={dot.z} size={dot.size} color={dot.color} outline={dot.outline} outlineColor={ME} />
      ))}
      {mimic ? <Dot key="mimic" x={mimic.x} z={mimic.z} size={mimic.size} color={mimicColor} outline={true} outlineColor={OUTLINE} /> : null}
      {self && ahead ? <Dot key="ahead" x={ahead.x} z={ahead.z} size={MINIMAP.meDot / 2} color={ME} /> : null}
      {self ? <Dot key="me" x={self.position.x} z={self.position.z} size={MINIMAP.meDot} color={ME} outline={true} /> : null}
    </UiEntity>
    </Frame>
  )
}

// For the player-boss: the workers last seen at each console, and when a hero last started on it.
const workersSeen = new Map<number, number>()
const workSince = new Map<number, number>()

// Notes each console a hero (a player or a computer ally) starts to work, one more worker than the frame before.
function watchWorkers(now: number): void {
  for (const [, state] of shipEntities(ConsoleState)) {
    if (state.workers > (workersSeen.get(state.consoleId) ?? 0)) workSince.set(state.consoleId, now)
    if (state.workers === 0) workSince.delete(state.consoleId)
    workersSeen.set(state.consoleId, state.workers)
  }
}

// The systems on the screen itself, for OBJECTIVE_ALERT.pipsSeconds (Among Us's task arrow): a mark on a ring round
// the screen's centre, on the side the system is on from where the camera looks (ahead at the top, behind at the
// bottom), with its distance.
// - For a hero: each system still to do, as they come up at the hunt's start and at the final's (founder, 17 Dec),
//   once its mark has landed on the map. Not at the berserk's reopening.
// - For the player-boss, in the final: the console a hero starts to work, while it is worked (founder, 17 Dec). The
//   computer boss is called to it by the server (mimic-ai.ts, hearConsoleNoise); a player-boss had no such sign.
export function ObjectivePips() {
  const match = getMatchState()
  const phase = match?.phase ?? Phase.Lobby
  const me = getMyAddress()
  const asBoss = me !== '' && me === (match?.bossAddress ?? '')
  if (asBoss && phase === Phase.Final) {
    watchWorkers(Date.now())
  } else if (workersSeen.size > 0) {
    workersSeen.clear()
    workSince.clear()
  }
  if (asBoss ? phase !== Phase.Final : phase !== Phase.Hunt && (phase !== Phase.Final || match?.berserk)) return null
  const marked = asBoss ? workSince : alertSince
  const camera = Transform.getOrNull(engine.CameraEntity)
  const self = Transform.getOrNull(engine.PlayerEntity)
  if (!camera || !self || marked.size === 0) return null
  const now = Date.now()
  const forward = Vector3.rotate(Vector3.Forward(), camera.rotation)
  const yaw = Math.atan2(forward.x, forward.z)
  const at = OBJECTIVE_ALERT
  const pips: { key: string; left: number; top: number; alpha: number; metres: number }[] = []
  for (const [, state] of shipEntities(ConsoleState)) {
    const since = marked.get(state.consoleId)
    const station = CONSOLE_AIDS[state.consoleId]
    const spot = station ? CONSOLE_SPOTS.find((s) => s.name === station.name) : undefined
    if (since === undefined || !spot) continue
    const look = consoleLook(state)
    if (asBoss ? look === 'spent' : look !== 'idle' && look !== 'working') continue
    // The boss has no map: nothing to wait for.
    const age = (now - since - (asBoss ? 0 : alertDelay(state.consoleId) + at.dropMs)) / 1000
    if (age < 0 || age > at.pipsSeconds) continue
    const dx = spot.zone.x - self.position.x
    const dz = spot.zone.z - self.position.z
    const metres = Math.hypot(dx, dz)
    if (metres < at.pipNear) continue
    const bearing = Math.atan2(dx, dz) - yaw
    const fade = Math.min(1, age / 0.3, (at.pipsSeconds - age) / at.pipFadeSeconds)
    pips.push({
      key: `pip-${state.consoleId}`,
      left: Math.sin(bearing) * at.pipRadius.x,
      top: -Math.cos(bearing) * at.pipRadius.y,
      alpha: Math.max(0, fade),
      metres: Math.round(metres)
    })
  }
  if (pips.length === 0) return null
  const tint = OBJECTIVE_COLOR
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
    >
      <UiEntity uiTransform={{ width: 0, height: 0, pointerFilter: 'none' }}>
        {pips.map((pip) => (
          <UiEntity
            key={pip.key}
            uiTransform={{
              positionType: 'absolute',
              position: { left: pip.left - at.pipSize / 2, top: pip.top - at.pipSize / 2 },
              width: at.pipSize,
              height: at.pipSize,
              pointerFilter: 'none'
            }}
            uiBackground={{ color: Color4.create(tint.r, tint.g, tint.b, pip.alpha), texture: { src: MINIMAP.markers }, textureMode: 'stretch', uvs: cell(SPRITE.todo) }}
          >
            <UiEntity uiTransform={{ positionType: 'absolute', position: { left: at.pipSize / 2 - 45, top: at.pipSize - 2 }, width: 90, height: 22, pointerFilter: 'none' }}>
              <Txt value={`${pip.metres} m`} size={15} color={Color4.create(tint.r, tint.g, tint.b, pip.alpha)} width={90} height={22} align="middle-center" bold />
            </UiEntity>
          </UiEntity>
        ))}
      </UiEntity>
    </UiEntity>
  )
}
