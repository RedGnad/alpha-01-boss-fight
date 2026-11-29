import { ColorGradient, engine, EnvironmentFog, Skybox, SkyboxTime, Sun } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { SKY } from '../shared/config'
import { setupSkyBox } from './sky-box'

// The ship's sky (docs/state.md, next blocks, 1; founder, 23 Nov: "une skybox spatiale", the Moon's ground through the
// portholes, and "sur mobile il faudra au moins que ce soit la nuit"). The Moon, the Earth and the comet are the sky
// box's images (sky-box.ts), seen through the glass ceilings and the portholes on every client, being plain planes; a
// fixed midnight keeps the mobile app and the Bevy explorer in the night, set here at runtime since the mobile app
// was seen to ignore scene.json's fixed time. The sky colours are the ambient light behind the box: a grey-blue keeps
// the ship readable.

const constant = (color: Color4): ColorGradient => ({ keys: [{ time: 0, color }] })

export function setupSky(): void {
  SkyboxTime.createOrReplace(engine.RootEntity, { fixedTime: SKY.fixedTime })
  const ambient = constant(Color4.create(SKY.ambient.r, SKY.ambient.g, SKY.ambient.b, 1))
  // The sky itself is the box around the station since 24 Nov (sky-box.ts; the single Skybox image is cut to 1024 px
  // online and came out pixelated). The sky colours stay: they are the ambient light (lighting-environment skill).
  Skybox.createOrReplace(engine.RootEntity, {
    skyColors: { zenith: ambient, horizon: ambient, nadir: ambient }
  })
  // No fog: the default (density 0.0005 a metre) veiled the box's walls, 200 to 350 m away, by 10 to 16%.
  EnvironmentFog.createOrReplace(engine.RootEntity, { density: 0 })
  setupSkyBox()
  // The panorama has its own sun; the scene's would draw a disc and a lens flare over it. Its light stays, stronger,
  // fixed and steep, so it falls through the glass ceiling.
  Sun.createOrReplace(engine.RootEntity, {
    visible: false,
    intensity: SKY.moon.intensity,
    direction: Vector3.create(SKY.moon.direction.x, SKY.moon.direction.y, SKY.moon.direction.z)
  })
}
