import { engine, EngineInfo, Entity, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { ClassId } from '../shared/classes'
import { ARRIVAL, ARRIVAL_CUT, LANDING, Phase } from '../shared/config'
import { aimCamera, getCutscene, Shot, startCutscene } from './cutscene'
import { openClassCapsules, shutClassCapsules } from './class-pads'
import { setInputLock } from './input-lock'
import { isLandingLoaded, landingEye, landingLook, startLanding } from './landing'
import { playSfx, SFX } from './sounds'
import { getMatchState, getMyPlayer } from './state'

// The arrival (ARRIVAL and LANDING in config.ts): the first seconds of a visit, once, for a player who lands in the
// lobby with no class yet, while Earth briefs the team (cutscene-ui.tsx draws the transmission). Its picture is the
// one ARRIVAL_CUT names: the team's dropship coming down on the Moon, from above then from the ground (landing.ts),
// or three shots of the place. It waits for the Explorer's loading screen to be gone, for the game's state and for
// the dropship's model, and it can be skipped.
// The screen is black from the scene's first frame to the cutscene (LANDING.fade), the capsules' doors shut: the
// newcomer does not see themselves in the lobby first, and the doors open in front of them once they are there.
// That first black is two things: the interface's (arrivalFade), and a black sheet hung in front of the camera in
// the world itself (setupArrival), there from the scene's first state. The interface alone left the lobby in sight
// for a fraction of a second, its first picture coming after the world's (founder, 28 Nov: "on voit toujours le
// lobby pendant une fraction de seconde avant la cutscene... au pire on met juste un écran noir devant la caméra
// et on l'enlève pendant la cutscene"); the sheet goes when the cutscene starts, the interface's black already up.
// The landing ends through black (LANDING.fade; cutscene-ui.tsx draws it from arrivalFade): the picture closes on
// the ship, the airlock is heard, and it opens on the newcomer where they stand in the lobby, facing the capsules and
// the Earth, so the way from the ship to the lobby is told. They are not moved (founder, 28 Nov, of a first version
// that stood them by the outer airlock: "je ne veux pas que tu changes le spawn du joueur, c'était bien comme avant
// face aux capsules et à la planète").
// The transmission runs on its own clock from the cutscene's first frame, the radio heard as each line comes on the
// air. Its last line outlives the picture: it is read over the black, which holds until the line is over
// (LANDING.linesEnd), then the lobby opens. A skipped cutscene cuts the transmission where it is.

const NAME = 'arrival'
const LANDS = ARRIVAL_CUT === 'landing'
const LINES = LANDS ? LANDING.lines : ARRIVAL.lines
const FADE_LOCK = 'arrival:fade'
// Metres: how far ahead of the camera the black sheet hangs, and its size there.
const CURTAIN = { ahead: 0.5, width: 8, height: 6 }
// Frames the dropship's model is waited for at most, before the cutscene starts anyway.
const MODEL_TICKS = 240

// The landing's two shots: the dive, its camera placed by landing.ts, then the one from the ground, counted from the pad.
function landingShots(): Shot[] {
  const { pad, camera, aim, dive, total } = LANDING
  const at = (p: { x: number; y: number; z: number }) => ({ x: pad.x + p.x, y: p.y, z: pad.z + p.z })
  const above = at({ x: dive.eye.x, y: LANDING.from + dive.eye.y, z: dive.eye.z })
  return [
    { seconds: dive.seconds, fov: dive.fov, from: above, to: above, lookFrom: at(aim.at), lookTo: at(aim.at) },
    { seconds: total - dive.seconds, fov: camera.fov, from: at(camera.from), to: at(camera.to), lookFrom: at(aim.at), lookTo: at(aim.at) }
  ]
}
// Frames to let pass, black, once the Explorer's loading screen is gone and everything is ready.
const SETTLE_TICKS = 6
// The camera is put on the first shot behind the black, and the black is lifted only once the Explorer has made the
// switch: its camera reads within `near` metres of the shot for `ticks` frames, or `giveUpMs` have passed.
const AIM = { near: 4, ticks: 2, giveUpMs: 1500 }
// Seconds after which a loading screen that never reports itself gone is taken as gone.
const HIDDEN_GIVE_UP = 180

// 'wait': the scene has started and it is not known yet whether this player gets the cutscene (black, doors shut);
// 'aim': the camera goes to the first shot, still black; 'play': the cutscene; 'black': it is over, the screen stays
// shut; 'open': the picture opens on the lobby.
type Step = 'wait' | 'aim' | 'play' | 'black' | 'open' | 'done'
let step: Step = LANDS ? 'wait' : 'done'
let done = false
let ready = 0
let lineShown = -1
// When the transmission began, ms (0: nothing on the air), and when the black after the cutscene ends.
let onAirFrom = 0
let blackUntil = 0
// When the Explorer's loading screen was first seen gone, ms (0: not yet).
let shownAt = 0
// The camera waiting on the first shot, where it stands, and the frames the Explorer's camera has read there.
let aim: { camera: Entity; at: Vector3; seen: number } | null = null
let running = false
let startedAt = 0
let held = false
// When the current step began, ms.
let stepAt = 0

// The black sheet in front of the camera: unlit, wider than any lens, close enough that nothing stands before it.
let curtain: Entity | null = null

// Called first of all as the client starts, so the sheet is part of the scene's first state.
export function setupArrival(): void {
  if (!LANDS || curtain !== null) return
  curtain = engine.addEntity()
  Transform.create(curtain, { parent: engine.CameraEntity, position: Vector3.create(0, 0, CURTAIN.ahead), scale: Vector3.create(CURTAIN.width, CURTAIN.height, 1) })
  MeshRenderer.setPlane(curtain)
  Material.setBasicMaterial(curtain, { diffuseColor: Color4.Black(), castShadows: false })
}

function liftCurtain(): void {
  if (curtain === null) return
  engine.removeEntity(curtain)
  curtain = null
}

export function isArrivalRunning(): boolean {
  return running
}

// How black the screen is, 0 to 1: shut until the cutscene, which opens out of it; closing over its last moments,
// shut while the camera comes back, opening on the lobby.
export function arrivalFade(): number {
  const { start, out, hold } = LANDING.fade
  if (step === 'wait' || step === 'aim') return 1
  if (step === 'play') {
    const cutscene = getCutscene()
    if (!cutscene) return 1
    return Math.max(0, 1 - cutscene.seconds / start, Math.min(1, (cutscene.seconds - (cutscene.total - out)) / out))
  }
  if (step === 'black') return 1
  if (step === 'open') return Math.max(0, 1 - (Date.now() - stepAt) / 1000 / LANDING.fade.in)
  return 0
}

function go(next: Step): void {
  step = next
  stepAt = Date.now()
}

// The picture opens on the lobby: the newcomer can walk, and the capsules' doors open in front of them.
function reveal(): void {
  liftCurtain()
  go('open')
  setInputLock(FADE_LOCK, false)
  openClassCapsules(true)
}

// The cutscene is over, by itself or skipped: the screen is black, the camera comes back to the newcomer unseen and
// the airlock is heard.
function arrive(): void {
  running = false
  if (!LANDS) {
    onAirFrom = 0
    return
  }
  const now = Date.now()
  // Ended by itself, the last line is still on the air and the black waits for it; skipped, the radio is cut.
  const whole = onAirFrom > 0 && (now - onAirFrom) / 1000 >= LANDING.total - 0.2
  if (!whole) onAirFrom = 0
  blackUntil = Math.max(now + LANDING.fade.hold * 1000, whole ? onAirFrom + LANDING.linesEnd * 1000 : 0)
  go('black')
  playSfx(SFX.door, 0.8)
}

// The line on the air at that second of the transmission, or -1.
function lineAt(seconds: number): number {
  let index = -1
  for (let i = 0; i < LINES.length; i++) if (seconds >= LINES[i].from) index = i
  return index
}

export function arrivalSystem(): void {
  const now = Date.now()
  if (step === 'wait' && !held) {
    // From the first frame: nobody moves in the dark, and the doors wait.
    held = true
    startedAt = now
    setInputLock(FADE_LOCK, true)
    shutClassCapsules()
  }
  if (onAirFrom > 0) {
    const index = lineAt((now - onAirFrom) / 1000)
    if (index !== lineShown) {
      lineShown = index
      if (index >= 0) playSfx(SFX.radioIn, ARRIVAL.radioVolume)
    }
  }
  if (step === 'black' && now >= blackUntil) {
    onAirFrom = 0
    reveal()
  }
  if (step === 'open' && now - stepAt >= LANDING.fade.in * 1000) go('done')
  if (step === 'aim') {
    aimed(now)
    return
  }
  if (running || done) return
  const info = EngineInfo.getOrNull(engine.RootEntity)
  // The Explorer's loading screen still covers the scene: everything waits behind it, black. Its going is the only
  // sign of the first moment the player sees the scene (EngineInfo.sceneHidden; scene-runtime skill). A count of
  // frames stood here before, and a long loading let the whole cutscene play unseen (seen 28 Nov, a loading of 70 s).
  if (!info || (info.sceneHidden && now - startedAt < HIDDEN_GIVE_UP * 1000)) return
  if (shownAt === 0) shownAt = now
  const me = isStateSyncronized() ? getMyPlayer() : null
  if (me === null) {
    // The game's state never came: the lobby is shown as it is.
    if (step === 'wait' && now - shownAt > LANDING.fade.giveUp * 1000) {
      done = true
      reveal()
    }
    return
  }
  const phase = getMatchState()?.phase ?? Phase.Lobby
  // Only a newcomer in the lobby: someone who already wears a class, or who lands during a match, goes straight in.
  if (me.classId !== ClassId.None || (phase !== Phase.Lobby && phase !== Phase.ClassChoice)) {
    done = true
    if (step === 'wait') reveal()
    return
  }
  ready += 1
  if (ready < SETTLE_TICKS) return
  if (LANDS && !isLandingLoaded() && ready < MODEL_TICKS) return
  done = true
  if (!LANDS) {
    begin(now)
    return
  }
  // The camera first, behind the black; the picture opens once it is there (aimed).
  const first = landingShots()[0]
  aim = { camera: aimCamera(first), at: Vector3.create(first.from.x, first.from.y, first.from.z), seen: 0 }
  go('aim')
}

// The black holds until the Explorer's camera stands on the first shot: its own place says the switch is made.
function aimed(now: number): void {
  if (aim === null) return
  const camera = Transform.getOrNull(engine.CameraEntity)
  const gap = camera ? Vector3.distance(camera.position, aim.at) : Infinity
  aim.seen = gap <= AIM.near ? aim.seen + 1 : 0
  if (aim.seen < AIM.ticks && now - stepAt < AIM.giveUpMs) return
  console.log(`[CLIENT] arrival: camera on the first shot after ${now - stepAt} ms, ${gap.toFixed(1)} m from it`)
  begin(now)
}

// The cutscene starts: the transmission's clock, the landing, and the black lifts.
function begin(now: number): void {
  const camera = aim?.camera
  aim = null
  running = true
  lineShown = -1
  onAirFrom = now
  if (LANDS) {
    startLanding(NAME)
    liftCurtain()
    go('play')
  }
  startCutscene(NAME, LANDS ? landingShots() : ARRIVAL.shots, {
    skippable: true,
    look: LANDS ? landingLook : undefined,
    eye: LANDS ? landingEye : undefined,
    onEnd: arrive,
    camera
  })
}

// The line on the air now: its text, the seconds since it came on, and the transmission's own clock.
export function arrivalLine(): { text: string; since: number; seconds: number } | null {
  if (onAirFrom === 0) return null
  const seconds = (Date.now() - onAirFrom) / 1000
  const index = lineAt(seconds)
  if (index < 0) return null
  return { text: LINES[index].text, since: seconds - LINES[index].from, seconds }
}
