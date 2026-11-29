import { engine, InputModifier } from '@dcl/sdk/ecs'

// One owner for the player's InputModifier (docs: interactivity/avatars/locomotion): a downed hero, a stunned boss
// and the scripted camera shots each hold a reason to freeze the player, and an empty stamina bar takes running
// away (disableRun). The player moves again only when no reason is left. Without one owner, the end of a camera
// shot would free a downed hero, or give back running to an exhausted one.

const reasons = new Set<string>()
let runLocked = false
let applied = ''

function apply(): void {
  const disableAll = reasons.size > 0
  const key = `${disableAll}|${runLocked}`
  if (key === applied) return
  applied = key
  InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll, disableRun: runLocked }) })
}

export function setInputLock(reason: string, locked: boolean): void {
  if (locked) reasons.add(reason)
  else reasons.delete(reason)
  apply()
}

// Running taken away while the stamina bar is empty.
export function setRunLock(locked: boolean): void {
  runLocked = locked
  apply()
}
