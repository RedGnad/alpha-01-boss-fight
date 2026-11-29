import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { engine, Transform } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { ClassId, CLASS_INFO } from '../shared/classes'
import { Trap } from '../shared/components'
import { ABILITIES, ACTION_TILES, AttackKind, BOSS_SCALE, CREATURE, HUD_STYLE, MIMIC, MimicAction, MimicMode, WEAPONS } from '../shared/config'
import { distance2d } from '../shared/geometry'
import { getBossMoveState, isBossStunnedNow } from './boss-controls'
import { getComputerMimicPosition } from './computer-mimic'
import { getAbilityCooldown, getAbilityCooldownRatio } from './hero-controls'
import { getSurgeShare } from './medic-fx'
import { ALERT, Chip, Frame, GREY, HudBar, MIMIC_COLOR, Rgb, rgba, Txt } from './hud-style'
import { getChargeLeft } from './shooter'
import { getSummonState } from './summon-view'
import { findHeroPosition, getMatchState, getMimic, getMyAddress, PlayerView } from './state'
import { shipEntities } from './ship-space'

// The action tiles (founder, 20 Nov: "on ne voit pas ce qui est disponible ou pas"): one tile per action, click, E
// and F, after the action bars of role-playing games and MOBAs, so each action's state reads at a glance:
// - ready: lit in the class colour;
// - recharging: dark, a draining bar and the seconds left;
// - not possible now: greyed, with the reason ("too far", "no ally within 3 m", "2 traps set");
// - the right moment: blinking ("STUN NOW" when the mimic winds up within the Bulwark's charge, "REVIVE NOW").
// The checks mirror the server's rules (combat.ts, traps.ts); the server stays the judge.

type TileState = 'ready' | 'cooldown' | 'blocked' | 'active' | 'moment'
type Tile = { key: string; name: string; state: TileState; detail: string; ratio: number }

const TEXT = rgba(HUD_STYLE.colors.text)
const DIM = rgba(HUD_STYLE.colors.dim)
const DARK_TEXT = Color4.create(0.03, 0.06, 0.1, 1)
const WHITE_RGB: Rgb = { r: 1, g: 1, b: 1 }

// Where the mimic is and how big, for the weapons' reach and the Bulwark's charge.
function mimicTarget(): { at: Vector3; radius: number; windingUp: boolean } | null {
  const mimic = getMimic()
  if (!mimic) return null
  const windingUp = mimic.state.action === MimicAction.Windup
  if (mimic.state.mode === MimicMode.Computer) {
    const at = getComputerMimicPosition()
    const scale = mimic.state.scale > 0 ? mimic.state.scale : 1
    return at ? { at, radius: MIMIC.radius * scale, windingUp } : null
  }
  if (mimic.state.mode === MimicMode.Possessed) {
    const at = findHeroPosition(getMatchState()?.bossAddress ?? '')
    return at ? { at, radius: MIMIC.radius * BOSS_SCALE, windingUp } : null
  }
  return null
}

function distanceToMimic(): { dist: number; windingUp: boolean } | null {
  const own = Transform.getOrNull(engine.PlayerEntity)?.position
  const target = mimicTarget()
  if (!own || !target) return null
  return { dist: Math.max(0, distance2d(own.x, own.z, target.at.x, target.at.z) - target.radius), windingUp: target.windingUp }
}

function cooldownTile(key: string, name: string, slot: number): Tile | null {
  const left = getAbilityCooldown(slot)
  return left > 0 ? { key, name, state: 'cooldown', detail: `${left} s`, ratio: getAbilityCooldownRatio(slot) } : null
}

function weaponTile(classId: number): Tile {
  const name = CLASS_INFO[classId].weapon
  if (classId === ClassId.Shooter) return { key: 'Click', name, state: 'ready', detail: 'aim and click', ratio: 0 }
  const range = classId === ClassId.Bulwark ? WEAPONS.baton.range : WEAPONS.pistol.range
  const mimic = distanceToMimic()
  // No mimic around (the lobby, where the kit can be tried): the weapon still swings or fires.
  if (!mimic) return { key: 'Click', name, state: 'ready', detail: '', ratio: 0 }
  if (mimic.dist <= range) return { key: 'Click', name, state: 'ready', detail: `in range: click the ${CREATURE.name}`, ratio: 0 }
  return { key: 'Click', name, state: 'blocked', detail: `too far (${range} m)`, ratio: 0 }
}

function slotTile(me: PlayerView, slot: number): Tile {
  const info = CLASS_INFO[me.classId]
  const key = slot === 1 ? 'E' : 'F'
  const name = slot === 1 ? info.e : info.f

  if (me.classId === ClassId.Shooter && slot === 1) {
    const charge = getChargeLeft()
    if (charge > 0) return { key, name, state: 'active', detail: `charging ${charge.toFixed(1)} s`, ratio: 0 }
  }
  if (me.classId === ClassId.Bulwark && slot === 2 && me.shielded) return { key, name, state: 'active', detail: 'shield up', ratio: 0 }
  const cooling = cooldownTile(key, name, slot)
  if (cooling) return cooling

  if (me.classId === ClassId.Bulwark && slot === 1) {
    const mimic = distanceToMimic()
    const reach = ABILITIES.charge.distance + ABILITIES.charge.hitRange
    if (mimic && mimic.windingUp && mimic.dist <= reach) return { key, name, state: 'moment', detail: 'STUN NOW', ratio: 0 }
    return { key, name, state: 'ready', detail: 'stuns while it winds up', ratio: 0 }
  }
  if (me.classId === ClassId.Shooter && slot === 2) {
    const me2 = getMyAddress()
    let mine = 0
    for (const [, trap] of shipEntities(Trap)) if (trap.owner === me2) mine += 1
    if (mine >= ABILITIES.trap.maxAlive) return { key, name, state: 'blocked', detail: `${mine} traps set`, ratio: 0 }
  }
  // The surge fills as the Medic heals: its tile drains like a cooldown until full, then calls for it.
  if (me.classId === ClassId.Medic && slot === 2) {
    const share = getSurgeShare()
    if (share < 100) return { key, name, state: 'cooldown', detail: `${share}%`, ratio: 1 - share / 100 }
    return { key, name, state: 'moment', detail: 'SURGE READY', ratio: 0 }
  }
  return { key, name, state: 'ready', detail: 'ready', ratio: 0 }
}

function bossTile(key: string, name: string, kind: AttackKind): Tile {
  if (isBossStunnedNow()) return { key, name, state: 'blocked', detail: 'stunned', ratio: 0 }
  const move = getBossMoveState(kind)
  if (move.left > 0) return { key, name, state: 'cooldown', detail: `${move.left} s`, ratio: move.ratio }
  return { key, name, state: 'ready', detail: 'ready', ratio: 0 }
}

// One tile in the HUD's frame (hud-style.tsx): lit in the class colour when ready, grey while recharging, red when
// not possible now, blinking at the right moment. A ready tile says nothing more than its key and name (founder,
// 20 Nov: no useless text); the others say why or how long.
function TileView(props: { key?: string; tile: Tile; color: Rgb }) {
  const tile = props.tile
  const blinkOn = Date.now() % (ACTION_TILES.blinkMs * 2) < ACTION_TILES.blinkMs
  const lit = tile.state === 'ready' || tile.state === 'active' || tile.state === 'moment'
  const tint = tile.state === 'moment' ? (blinkOn ? WHITE_RGB : props.color) : lit ? props.color : tile.state === 'blocked' ? ALERT : GREY
  const inner = ACTION_TILES.width - 32
  const keyWidth = tile.key.length > 1 ? 58 : 28
  const detailColor = tile.state === 'blocked' ? rgba(ALERT) : tile.state === 'moment' ? TEXT : DIM
  return (
    <Frame
      tint={tint}
      lit={lit}
      uiTransform={{ width: ACTION_TILES.width, height: ACTION_TILES.height, flexDirection: 'column', justifyContent: 'center', padding: { left: 16, right: 16, top: 8, bottom: 8 } }}
    >
      <UiEntity uiTransform={{ width: inner, height: 30, flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
        <Chip tint={lit ? props.color : GREY} width={keyWidth} height={24} margin={{ right: 10 }}>
          <Txt value={tile.key} size={15} color={DARK_TEXT} width={keyWidth} height={24} align="middle-center" bold />
        </Chip>
        <Txt value={tile.name} size={19} color={lit ? TEXT : DIM} width={inner - keyWidth - 10} height={30} bold />
      </UiEntity>
      {tile.state !== 'ready' && tile.detail ? <Txt value={tile.detail} size={15} color={detailColor} width={inner} height={20} /> : null}
      {tile.state === 'cooldown' ? (
        <UiEntity uiTransform={{ width: inner, height: 4, margin: { top: 2 }, pointerFilter: 'none' }}>
          <HudBar ratio={1 - tile.ratio} color={rgba(props.color, 0.9)} width={inner} height={4} />
        </UiEntity>
      ) : null}
    </Frame>
  )
}

export function tilesWidth(count: number): number {
  return ACTION_TILES.width * count + ACTION_TILES.gap * (count - 1)
}

function TileRow(props: { tiles: Tile[]; color: Rgb }) {
  return (
    <UiEntity uiTransform={{ width: tilesWidth(props.tiles.length), flexDirection: 'row', justifyContent: 'space-between', pointerFilter: 'none' }}>
      {props.tiles.map((tile) => (
        <TileView key={tile.key} tile={tile} color={props.color} />
      ))}
    </UiEntity>
  )
}

export function HeroTiles(props: { me: PlayerView }) {
  const color = CLASS_INFO[props.me.classId].color
  return <TileRow tiles={[weaponTile(props.me.classId), slotTile(props.me, 1), slotTile(props.me, 2)]} color={color} />
}

// Key 1: the summon of the small mimics, only from the reactor's central platform (summon-view.ts).
function summonTile(): Tile {
  const name = 'Summon'
  if (isBossStunnedNow()) return { key: '1', name, state: 'blocked', detail: 'stunned', ratio: 0 }
  const summon = getSummonState()
  if (summon.left > 0) return { key: '1', name, state: 'cooldown', detail: `${summon.left} s`, ratio: summon.ratio }
  if (summon.full) return { key: '1', name, state: 'blocked', detail: 'enough out', ratio: 0 }
  if (!summon.inReactor) return { key: '1', name, state: 'blocked', detail: 'go to the centre', ratio: 0 }
  return { key: '1', name, state: 'ready', detail: '', ratio: 0 }
}

export const BOSS_TILE_COUNT = 4

export function BossTiles() {
  return (
    <TileRow
      tiles={[bossTile('Click', 'Slam', AttackKind.Slam), bossTile('E', 'Spin', AttackKind.Spin), bossTile('F', 'Dash', AttackKind.Dash), summonTile()]}
      color={MIMIC_COLOR}
    />
  )
}
