import { engine } from '@dcl/sdk/ecs'
import { Phase } from '../shared/config'
import { aidsViewSystem, setupAidsView } from './aids-view'
import { airlockSystem, setupAirlock } from './airlock'
import { reviveRingSystem } from './revive-rings'
import { bossAvatarSystem } from './boss-avatar'
import { bossControlSystem } from './boss-controls'
import { cinematicSystem } from './cinematic'
import { rushCameraSystem } from './rush-camera'
import { possessionFxSystem } from './possession-fx'
import { purgeFxSystem, setupPurgeFx } from './purge-fx'
import { setupSpectator, spectatorSystem } from './spectator'
import { classGearSystem } from './class-gear'
import { classCapsuleSystem, setupClassPads } from './class-pads'
import { growthsViewSystem, setupGrowthsView } from './growths-view'
import { computerMimicSystem, setupSwitchWarnings } from './computer-mimic'
import { endCinematicSystem } from './end-cinematic'
import { setupHeroAttack } from './hero-attack'
import { medicFxSystem, setupMedicFx } from './medic-fx'
import { bossMoveFxSystem } from './boss-move-fx'
import { positionReportSystem } from './position-report'
import { consoleGameSystem, setupConsoleGame } from './console-game'
import { consoleViewSystem, setupConsoleViews } from './consoles-view'
import { cursorSystem } from './cursor'
import { arrivalSystem, setupArrival } from './arrival'
import { berserkFxSystem } from './berserk-fx'
import { breachSystem } from './breach'
import { bossLightSystem } from './boss-light'
import { landingSystem, setupLanding } from './landing'
import { setupOuterAirlock } from './outer-airlock'
import { cutsceneSystem } from './cutscene'
import { entranceCameraSystem } from './entrance-camera'
import { finalViewSystem } from './final-view'
import { fragmentViewSystem } from './fragments-view'
import { heroControlSystem, setupHeroControls } from './hero-controls'
import { hitFeedbackSystem, setupHitFeedback } from './hit-feedback'
import { huntedMarkerSystem } from './hunted-marker'
import { setupHud } from './hud'
import { setupSky } from './sky'
import { setupShipSpace, shipSpaceSystem } from './ship-space'
import { possessedMimicSystem } from './mimic'
import { shooterSystem } from './shooter'
import { meleeFxSystem } from './melee-fx'
import { shotFxSystem } from './shot-fx'
import { minionsViewSystem, setupMinionsView } from './minions-view'
import { setupSummonView, summonSystem } from './summon-view'
import { retiredCamerasSystem } from './camera-release'
import { shoulderCameraSystem } from './shoulder-camera'
import { setupSounds, soundSystem } from './sounds'
import { staminaSystem } from './stamina'
import { getMatchState } from './state'
import { clearTelegraphs, setupTelegraphs, telegraphSystem } from './telegraphs'
import { listenToAnnouncements } from './toast'
import { setupTrapsView, trapsViewSystem } from './traps-view'
import { bulwarkFxSystem, setupBulwarkFx } from './bulwark-fx'
import { classUniformSystem } from './class-uniform'
import { gaitSystem } from './gait'
import { helmetPulseSystem } from './helmet-fold'
import { weaponHoldSystem } from './weapon-hold'
import { weaponsViewSystem } from './weapons-view'
import { winnersCameraSystem } from './winners-camera'

let lastPhase = -1

// Warnings of a finished fight are dropped when the phase changes.
function phaseCleanupSystem(): void {
  const phase = getMatchState()?.phase ?? Phase.Lobby
  if (phase === lastPhase) return
  if (phase !== Phase.Hunt && phase !== Phase.Final) clearTelegraphs()
  lastPhase = phase
}

export function initClient(): void {
  console.log('[CLIENT] starting')
  // First of all: the black in front of the camera, so the lobby is not seen before the arrival's cutscene.
  setupArrival()
  // Before anything is built: every entity made from here on belongs to this player's ship (ship-space.ts).
  setupShipSpace()
  engine.addSystem(shipSpaceSystem)
  setupClassPads()
  setupGrowthsView()
  setupAirlock()
  listenToAnnouncements()
  setupTelegraphs()
  setupHeroControls()
  setupHeroAttack()
  setupMedicFx()
  setupConsoleViews()
  setupLanding()
  setupOuterAirlock()
  setupConsoleGame()
  setupAidsView()
  setupPurgeFx()
  setupMinionsView()
  setupSpectator()
  setupSounds()
  setupHitFeedback()
  setupTrapsView()
  setupBulwarkFx()
  setupSummonView()
  setupSwitchWarnings()
  engine.addSystem(phaseCleanupSystem)
  engine.addSystem(airlockSystem)
  engine.addSystem(classCapsuleSystem)
  engine.addSystem(classGearSystem)
  engine.addSystem(reviveRingSystem)
  engine.addSystem(cursorSystem)
  engine.addSystem(possessionFxSystem)
  // Before the mimics and the winners' camera: they stand aside while it runs.
  engine.addSystem(endCinematicSystem)
  engine.addSystem(medicFxSystem)
  engine.addSystem(computerMimicSystem)
  engine.addSystem(possessedMimicSystem)
  engine.addSystem(telegraphSystem)
  engine.addSystem(bossMoveFxSystem)
  engine.addSystem(positionReportSystem)
  engine.addSystem(heroControlSystem)
  engine.addSystem(shooterSystem)
  engine.addSystem(shotFxSystem)
  engine.addSystem(meleeFxSystem)
  engine.addSystem(minionsViewSystem)
  engine.addSystem(summonSystem)
  engine.addSystem(bossControlSystem)
  engine.addSystem(shoulderCameraSystem)
  engine.addSystem(retiredCamerasSystem)
  engine.addSystem(entranceCameraSystem)
  engine.addSystem(breachSystem)
  engine.addSystem(arrivalSystem)
  engine.addSystem(cutsceneSystem)
  engine.addSystem(landingSystem)
  engine.addSystem(consoleViewSystem)
  engine.addSystem(consoleGameSystem)
  engine.addSystem(aidsViewSystem)
  engine.addSystem(purgeFxSystem)
  engine.addSystem(berserkFxSystem)
  engine.addSystem(spectatorSystem)
  engine.addSystem(fragmentViewSystem)
  engine.addSystem(trapsViewSystem)
  engine.addSystem(bulwarkFxSystem)
  engine.addSystem(classUniformSystem)
  engine.addSystem(helmetPulseSystem)
  engine.addSystem(weaponsViewSystem)
  engine.addSystem(gaitSystem)
  engine.addSystem(weaponHoldSystem)
  engine.addSystem(hitFeedbackSystem)
  engine.addSystem(huntedMarkerSystem)
  engine.addSystem(bossAvatarSystem)
  engine.addSystem(staminaSystem)
  engine.addSystem(rushCameraSystem)
  engine.addSystem(cinematicSystem)
  engine.addSystem(finalViewSystem)
  engine.addSystem(winnersCameraSystem)
  engine.addSystem(growthsViewSystem)
  engine.addSystem(bossLightSystem)
  engine.addSystem(soundSystem)
  setupHud()
  setupSky()
}
