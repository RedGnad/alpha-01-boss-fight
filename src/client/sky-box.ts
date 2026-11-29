import { engine, Material, MeshRenderer, TextureFilterMode, TextureWrapMode, Transform } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { SKY_BOX } from '../shared/ship-layout'

// The sky around the station, sharp online: six unlit planes, each with its own image under the 1024 px cap
// (SKY_BOX in ship-layout.ts says why), the way Decentraland's own example does it (decentraland-scenes/
// skybox-ai-sdk7: setPlane and setBasicMaterial per face). A plane reads upright and unmirrored from its local -z side
// (advanced-rendering skill, "Default UVs"), so each one turns that side toward the station: the walls by their yaw,
// the ceiling face down, the ground face up. The images come from tools/sky/build-space-sky.py (SKY_BOX_DIR), whose
// cameras match these orientations (a wall's right is the viewer's right; the ceiling's top is south; the ground is a
// map, north up). The ground lies 5 mm under the deck: the Explorer does not draw below -0.01 m (docs/state.md).

const FOLDER = 'assets/images/sky/'
const GROUND_Y = -0.005
// Each face is cut into TILES x TILES images of 1024 px, the cap for one image (TILES x TILES / 2 on a wall, twice as
// wide as tall), each on its own plane (founder, 26 Nov: "le ciel est un peu flou, pas très HD, on est au max là ?";
// one image a face was 1024 px for 400 m). Rendered and cut by tools/sky/build-space-sky.py (SKY_BOX_TILES) and
// tools/sky/cut-sky-tiles.py: <face>_<row>_<column>.jpg, row 0 the face's top, column 0 its left. 2, not the 4 the
// faces were rendered for: a wall 2048 px wide is about the screen's own sharpness at the default field of view (90
// degrees of sky over 2048 px against 60 over a 1440 px screen), with 16 images in memory instead of 64.
const TILES = 2
// The planes overlap by a hair, so no line of the void shows between two of them.
const OVERLAP = 1.0004

// A face of the box, `width` by `height` metres, centred on `centre`, as `columns` by `rows` planes.
function face(name: string, centre: Vector3, rotation: Quaternion, width: number, height: number, columns: number, rows: number): void {
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // In the face's own frame: x to the image's right, y to its top.
      const offset = Vector3.create((-0.5 + (column + 0.5) / columns) * width, (0.5 - (row + 0.5) / rows) * height, 0)
      const entity = engine.addEntity()
      Transform.create(entity, {
        position: Vector3.add(centre, Vector3.rotate(offset, rotation)),
        rotation,
        scale: Vector3.create((width / columns) * OVERLAP, (height / rows) * OVERLAP, 1)
      })
      MeshRenderer.setPlane(entity)
      Material.setBasicMaterial(entity, {
        texture: Material.Texture.Common({ src: `${FOLDER}${name}_${row}_${column}.jpg`, filterMode: TextureFilterMode.TFM_TRILINEAR, wrapMode: TextureWrapMode.TWM_CLAMP }),
        castShadows: false
      })
    }
  }
}

export function setupSkyBox(): void {
  const { x, z, half } = SKY_BOX
  const span = 2 * half
  // Walls from the ground to `half` high, `half` from the centre.
  face('north', Vector3.create(x, half / 2, z + half), Quaternion.fromEulerDegrees(0, 0, 0), span, half, TILES, TILES / 2)
  face('east', Vector3.create(x + half, half / 2, z), Quaternion.fromEulerDegrees(0, 90, 0), span, half, TILES, TILES / 2)
  face('south', Vector3.create(x, half / 2, z - half), Quaternion.fromEulerDegrees(0, 180, 0), span, half, TILES, TILES / 2)
  face('west', Vector3.create(x - half, half / 2, z), Quaternion.fromEulerDegrees(0, -90, 0), span, half, TILES, TILES / 2)
  // The ceiling, seen from below; the ground, seen from above.
  face('top', Vector3.create(x, half, z), Quaternion.fromEulerDegrees(-90, 0, 0), span, span, TILES, TILES)
  face('ground', Vector3.create(x, GROUND_Y, z), Quaternion.fromEulerDegrees(90, 0, 0), span, span, TILES, TILES)
}
