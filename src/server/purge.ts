import { CONSOLE_AIDS, CREATURE, MimicMode, Phase, PURGE } from '../shared/config'
import { getServerPlayerPosition, sendFx } from './combat'
import { damageBoss, getBossAddress } from './final'
import { log } from './log'
import { announce, getPhase, onPhaseChange } from './match'
import { damageComputerMimic, getComputerMimic, getMimicMaxHealth, getMimicMode } from './mimic-ai'
import { damageMinion, minionsWhere } from './minions'
import { perShip } from './ships'

const S = perShip(() => ({
  // The purge of the final (docs/state.md, founder, 21 Nov): the ship defends itself. A console completed in the final
  // (consoles.ts) sounds the siren and turns the reactor's core cyan for PURGE.warnMs, then purges the whole ship
  // (founder, 22 Nov: the boss leaves the centre to stop the consoles, not to flee the purge, so nothing tied it to the
  // reactor): the boss takes a share of its full bar wherever it is, every small mimic more than it can take. Every
  // player sees it (purge-fx.ts): a countdown, then a cyan flash across the screen.
  // isPurgePending is gone with the reactor zone: the computer boss no longer flees the reactor room.
  pending: ([]) as { consoleId: number; blastAt: number }[]
}))

export function initPurge(): void {
  onPhaseChange(() => {
    S.pending.length = 0
  })
}

export function startPurge(consoleId: number): void {
  if (getPhase() !== Phase.Final) return
  S.pending.push({ consoleId, blastAt: Date.now() + PURGE.warnMs })
  sendFx('purgeWarn', '', consoleId)
  const place = CONSOLE_AIDS[consoleId]?.place ?? 'A'
  announce(`${place} console: the base purges the ${CREATURE.name}`, 3)
}

function blast(consoleId: number): void {
  sendFx('purgeBlast', '', consoleId)
  const source = `purge ${consoleId}`
  const possessed = getMimicMode() === MimicMode.Possessed
  const boss = possessed ? getServerPlayerPosition(getBossAddress()) : getComputerMimic()?.position ?? null
  if (boss) {
    const amount = Math.round(getMimicMaxHealth() * PURGE.bossShare)
    log(`the purge hits the boss for ${amount}`)
    sendFx('purgeHit', possessed ? getBossAddress() : '', amount)
    if (possessed) damageBoss(amount, source)
    else damageComputerMimic(amount, source)
  }
  for (const id of minionsWhere(() => true)) damageMinion(id, PURGE.minionDamage, source)
}

export function purgeSystem(): void {
  if (S.pending.length === 0 || getPhase() !== Phase.Final) return
  const now = Date.now()
  for (let i = S.pending.length - 1; i >= 0; i--) {
    if (now < S.pending[i].blastAt) continue
    const { consoleId } = S.pending[i]
    S.pending.splice(i, 1)
    blast(consoleId)
  }
}
