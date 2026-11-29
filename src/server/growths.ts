import { GROWTH_CONTACT, Phase } from '../shared/config'
import { GROWTHS } from '../shared/growths'
import { damagePlayer, getServerPlayerPosition, isActiveHero } from './combat'
import { getPhase } from './match'
import { getShipHumans } from './roster'
import { perShip } from './ships'

// The mimic's matter in the base is not scenery only (founder, 26 Nov: "que les boules noires présentes dans l'arène
// fassent un peu de dégâts aux héros de Alpha-01 au contact"): a player standing in one of its growths (the ovals
// of src/shared/growths.ts, written with the shell) takes GROWTH_CONTACT.damage every everyMs, from the launch to the
// round's end. The hit shows as any other (the red flash, the number); the boss is never hurt (damagePlayer).

// Who was last hurt by a growth, and when.
const S = perShip(() => ({ hurtAt: new Map<string, number>() }))

export function growthSystem(): void {
  // From the airlock's crossing to the round's end, the mimic there or not (founder, 26 Nov: "elles devraient faire
  // des dégâts même avant que le mimic arrive non ?"; it was the hunt and the final only).
  const phase = getPhase()
  if (phase === Phase.Lobby || phase === Phase.End) return
  const now = Date.now()
  // Looked at every tick, so the first touch hurts at once (founder, 26 Nov: "ça fait bien des dégâts mais seulement
  // si on reste collé, ça doit commencer à blesser dès le contact": the growths were looked at twice a second, and a
  // brush between two looks cost nothing); then again every everyMs for as long as the hero stays in it.
  for (const address of getShipHumans()) {
    if (!isActiveHero(address) || now - (S.hurtAt.get(address) ?? 0) < GROWTH_CONTACT.everyMs) continue
    const at = getServerPlayerPosition(address)
    if (!at) continue
    for (const growth of GROWTHS) {
      const dx = at.x - growth.x
      const dz = at.z - growth.z
      // Along the wall and out of it (a round heap has no wall: the two are the same).
      const round = growth.nx === 0 && growth.nz === 0
      const along = dx * -growth.nz + dz * growth.nx
      const out = round ? 0 : dx * growth.nx + dz * growth.nz
      const far = round ? (dx * dx + dz * dz) / (growth.along * growth.along) : (along * along) / (growth.along * growth.along) + (out * out) / (growth.out * growth.out)
      if (far > 1) continue
      S.hurtAt.set(address, now)
      damagePlayer(address, GROWTH_CONTACT.damage, 'growth')
      break
    }
  }
}
