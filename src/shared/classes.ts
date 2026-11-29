// The three hero classes (docs/state.md, page 3): click is the weapon, E and F the abilities.

export enum ClassId {
  None = 0,
  Bulwark = 1,
  Shooter = 2,
  Medic = 3
}

export type ClassInfo = {
  name: string
  letter: string
  role: string
  maxHealth: number
  color: { r: number; g: number; b: number }
  weapon: string
  e: string
  f: string
}

export const CLASS_INFO: Record<number, ClassInfo> = {
  [ClassId.Bulwark]: {
    name: 'Bulwark',
    letter: 'B',
    role: 'Protects and stuns',
    // x1.5 on 22 Nov (founder: the heroes had too little health; were 150, 100, 80).
    maxHealth: 225,
    color: { r: 0.25, g: 0.55, b: 1 },
    weapon: 'Baton',
    e: 'Charge',
    f: 'Shield'
  },
  [ClassId.Shooter]: {
    name: 'Shooter',
    letter: 'S',
    role: 'Ranged damage',
    maxHealth: 150,
    color: { r: 1, g: 0.55, b: 0.15 },
    weapon: 'Gun',
    e: 'Charged shot',
    f: 'Trap'
  },
  [ClassId.Medic]: {
    name: 'Medic',
    letter: 'M',
    role: 'Heals and revives',
    maxHealth: 120,
    color: { r: 0.3, g: 1, b: 0.5 },
    weapon: 'Pistol',
    e: 'Nanite grenade',
    f: 'Surge'
  }
}

export const PLAYABLE_CLASSES = [ClassId.Bulwark, ClassId.Shooter, ClassId.Medic]

export function isPlayableClass(value: number): boolean {
  return PLAYABLE_CLASSES.indexOf(value) >= 0
}

// The class's controls in one line, shown on choice and in the action bar.
export function controlsLine(classId: number): string {
  const info = CLASS_INFO[classId]
  if (!info) return ''
  const parts = [`Click: ${info.weapon}`]
  if (info.e) parts.push(`E: ${info.e}`)
  if (info.f) parts.push(`F: ${info.f}`)
  return parts.join('   ')
}
