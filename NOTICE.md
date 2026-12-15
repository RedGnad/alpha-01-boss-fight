# Third-party content

Every third-party file shipped with the scene, with its source. Content made in code (the placeholder mimic,
the floor warnings, the console zones, the turrets) is not listed.

## Creator Hub asset pack "Sci-fi"

Source: the Decentraland Creator Hub asset packs, pack "Sci-fi" (pack id `c4b073ab-92e0-49d9-9316-89044fc20858`),
as listed in `@dcl/asset-packs` 2.29.1 (`catalog.json`). Files downloaded from
`https://builder-items.decentraland.org/contents/<hash>` with `tools/dl-asset.mjs`, into the folders the
Creator Hub itself uses. Use of the Sci-fi pack is allowed for this entry by the founder's brief (18 Nov 2026).

| Item | Folder | Asset id | Author (catalog) |
|---|---|---|---|
| Lab Floor Tile | `assets/asset-packs/lab_floor_tile/` | `816dbed0-4a5c-5f3b-9d66-c6b598ad0cf3` | Decentraland Foundation |
| Lab Wall Panel | `assets/asset-packs/lab_wall_panel/` | `fc173487-4e74-54b0-b44a-aa58a8c7a166` | Decentraland Foundation |
| Spaceship Platform | `assets/asset-packs/spaceship_platform/` | `1ebcf4b9-c78c-4211-8229-069fc0c405b5` | Decentraland Foundation |
| Vertical Column | `assets/asset-packs/vertical_column/` | `7110e044-2ca5-4416-8206-b604d6e19c30` | Decentraland Foundation |
| Yellow Crate | `assets/asset-packs/yellow_crate/` | `f8bd6e48-a0d2-430e-a8af-7642b4ad36f9` | Decentraland Foundation |
| Grey Blue Crate | `assets/asset-packs/grey_blue_crate/` | `7729c96a-57c3-454e-80be-5eb993f757ba` | Decentraland Foundation |
| Command Console | `assets/asset-packs/command_console/` | `614f3ed5-6524-4c86-96ff-e94eee731ee9` | Decentraland Foundation |
| Floor Light Disc | `assets/asset-packs/floor_light_disc/` | `0845fe62-9876-4e6a-a9c2-e001667c455b` | Decentraland Foundation |
| Light Column | `assets/asset-packs/light_column/` | `3c3d75e8-cf1b-4d2c-9a9f-473efdc598b2` | Decentraland Foundation |
| Hallway Door Open | `assets/asset-packs/hallway_door_open/` | `1c2952f6-41d1-49e9-a6a0-78f7868b4332` | Decentraland Foundation |

## Creator Hub Smart Item "Lab Capsule Door"

Source: the Creator Hub's Smart Items (`@dcl/asset-packs` catalog, item `lab_capsule_door`, asset id
`ceb3191a-b0cb-5d99-bd16-f4325c12b6c7`), downloaded with `tools/dl-asset.mjs` into `assets/asset-packs/lab_capsule_door/`
on 20 Nov 2026: the model `lab_capsule_door.glb`, its textures and its door sound `sound.mp3` (no longer played since
24 Nov: it creaked; the capsules play `capsule-door.ogg`). Its own script
(`Door.ts`) and composite were not kept: the capsules' doors are driven by `src/client/class-pads.ts`. Used as the class
capsules of the lobby (founder, 20 Nov). The licence of the Creator Hub content: the npm package
`@dcl/asset-packs` declares the ISC licence (read with `npm view @dcl/asset-packs license` on 21 Nov 2026; version
3.1.0 still does on 15 Dec 2026). Its repository field now points to `decentraland/dcl-one`, which GitHub lists as
AGPL-3.0, and the archived `decentraland/asset-packs` repository shows no licence file. No licence text for the packs'
art files alone was found.

Modified copy (founder, 21 Nov: repainted to the ship's look): `lab_capsule_door_ship.glb`, `TeleporterA_Color_ship.png`
and `TeleporterB_Color_ship.png`, in the same folder, are made from the files above by `tools/ship/make-capsule-ship.py`
(colours of the two textures changed, the glass and lamp materials tinted cyan, nothing else). The original model and
its two colour textures stay in the repository as the script's input and are left out of the deployed scene
(`.dclignore`).

## Creator Hub asset pack "Avatar Animations"

Source: the Avatar Animations pack of the Creator Hub (the docs page `interactivity/avatars/avatar-animations`
points to it: "45 ready-made animations"), downloaded from `https://builder-items.decentraland.org/contents/<hash>`
into the folder the Creator Hub itself uses. Stand-in until the founder's own clip (`docs/3d-spec.md`).

| Item | File | Asset id | Downloaded from |
|---|---|---|---|
| Dizzy | `assets/asset-packs/dizzy/Avatar_Dizzy_emote.glb` | `5fc0e657-b1de-4879-968a-e1bfaabc0978` | https://builder-items.decentraland.org/contents/bafkreicrzc5dq5glwn26wiwywhhfe4sxnps46qt4hstdligpdnioc2qd24 |

The other avatar animations are the documented default emotes (`swingWeaponOneHand`, `punch`, `throw`, `push`,
`getHit`, `sittingGround1`), played by name: no file ships with the scene.

## Sounds and music

The game's sounds and music (`assets/sounds/game/`, 23 Nov 2026) are built from CC0 recordings (Freesound) and CC0
music (OpenGameArt) by `tools/audio/build-sounds.sh`. CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/)
requires no credit; with thanks to the authors, each listed with its source page and processing in
`docs/audio-sources.md`: chungus43A, Bratok999, Deganoth, Logicogonist, ms107, insanity54, GnoteSoundz, Kinoton,
suntemple, bassmosphere, vestibule-door, chainsaw_dinner_party, hiddenpersuader and Karma-Ron (Freesound); qubodup,
Vitalezzz and RandomMind (OpenGameArt). They replace the Decentraland audio catalog placeholders used until
22 Nov.

The mimic's and the combat's sounds (`mimic-*.ogg`, `hurt.ogg`, `minion-*.ogg`, `possession.ogg`, `baton-swing.ogg`,
`gun-shot.ogg` the Shooter's laser rifle, `medic-shot.ogg`, `door.ogg` the airlock, `capsule-door.ogg` the class capsules, 24 Nov 2026) are designed by `tools/audio/build-mimic-sounds.py` from CC0 Freesound recordings by inoshirodesign, JoelAudio,
Johnnyfarmer, bendavisdrumguy, qubodup, carthach, vacuumfan7072, jeremysykes, Rickplayer, ceich93, Department64,
pillonoise, ani_music, BigKahuna360 and SlykMrByches, listed in `docs/audio-sources.md`. The mimic's steps,
`assets/sounds/game/mimic-step.ogg`, are "laser3" by nsstudios (https://freesound.org/people/nsstudios/sounds/344276/),
licensed under Creative Commons Attribution (https://creativecommons.org/licenses/by/4.0/), trimmed to 0.35 s and
levelled.

The hunt's music, `assets/sounds/game/music-hunt.ogg`, is "Tactical Pursuit" by Matthew Pablo
(http://www.matthewpablo.com), from https://opengameart.org/content/tactical-pursuit, licensed under CC-BY 3.0
(https://creativecommons.org/licenses/by/3.0/); levelled to -18 LUFS. The final's music, `music-final.ogg`, is "Curse
of the Moon" by Vitalezzz (https://opengameart.org/content/curse-of-the-moon, CC0); the end of a match's,
`music-end.ogg`, the start of "Claimed by the Void" by Vitalezzz (https://opengameart.org/content/claimed-by-the-void,
CC0). All three chosen by the founder on 24 Nov 2026.

## From Rob a Base, the founder's own scene

The Shooter's shot feel (20 Nov 2026) reuses files of Rob a Base (the same author's earlier scene),
the founder's own project, released under the MIT License (Copyright (c) 2026 RedGnad). Each file was generated there by
its own scripts, copied unmodified (the two sounds only converted):

| File here | File in Rob a Base | Made by |
|---|---|---|
| `assets/images/flash.png` | `assets/ui/flash.png` | `tools/ui/build-flash.py` |
| `assets/images/burst.png` | `assets/ui/burst.png` | `tools/ui/build-toy-icons.py` |
| `assets/sounds/game/gun-shot.ogg` (converted to Ogg at 48 kHz on 24 Nov, faded out) | `assets/sounds/shot.wav` | `tools/sounds/build-gun.py` |
| `assets/sounds/game/hit-mark.ogg` (converted to Ogg at 48 kHz on 24 Nov) | `assets/sounds/hitmark.wav` | `tools/sounds/build-gun.py` |

The Shooter's two-handed rifle clips, `assets/animations/rifle_aim_emote.glb` and `rifle_burst_emote.glb`, are made
in Blender by `tools/emotes/build-rifle-pose.py` in this repository, on Decentraland's official avatar rig
`Avatar_File.blend` (https://raw.githubusercontent.com/decentraland/docs/main/creator/images/emotes/Avatar_File.blend,
downloaded at build time and not shipped), the rig the Decentraland docs give creators to author emotes on. The
possession clip, `assets/animations/possession_emote.glb`, is made the same way by `tools/emotes/build-possession.py`.
The computer allies' jump, `assets/animations/jump_emote.glb`, is made the same way by `tools/emotes/build-jump.py`.
The rifle clips turned toward the aim, `assets/animations/rifle_aim_L45_emote.glb` to `rifle_burst_R80_emote.glb`,
are made the same way by `tools/emotes/build-rifle-pose.py` (its `variants` stage).

## Made for this game: the ship's shell and the sky

The airlock's sliding door, `assets/models/ship/airlock_door.glb`, is modelled in Blender by
`tools/ship/build-airlock-door.py`, its hazard stripes drawn by the script.

The consoles' aids, `assets/models/aids/turret_base.glb` and `turret_head.glb`, and the force field's floor texture
`assets/images/field-floor.png`, are modelled and drawn in Blender by
`tools/aids/build-aid-models.py`. The force field's hum, `assets/sounds/game/field.ogg`, is mixed from two recordings
credited in `docs/audio-sources.md`.

The round ship v2's shell, `assets/models/ship/round2_shell.glb`, is modelled in Blender by
`tools/ship/round/build-polar-shell.py` from the game's own plan, with the same two Sci-fi pack textures as the v1
shell below; its minimap, `assets/images/minimap-round2.png`, is drawn by `tools/ship/round/draw-polar-minimap.py`.

The round ship's shell, `assets/models/ship/round_shell.glb`, is modelled in Blender by
`tools/ship/round/build-round-shell.py` from the game's own plan. Its walls, vault and deck reuse the textures of two
items of the Creator Hub "Sci-fi" pack listed above, Lab Wall Panel (`Wall_Portable_*` and `Wall_Unportable_*`) and
Lab Floor Tile (`Floor_Portable_*`), under the same terms; the Moon's ground outside the hull is drawn by the script.
The round minimap, `assets/images/minimap-round.png`, is drawn from the plan by `tools/ship/round/draw-round-minimap.py`.

The square ship's shell, `assets/models/ship/ship_shell.glb`, is modelled in Blender by `tools/ship/build-shell.py`
from the game's own plan, with textures drawn by `tools/ship/make-shell-textures.py`. The sky,
`assets/images/sky/ (the sky box, six images)`, is rendered in Blender by `tools/sky/build-space-sky.py` from procedural textures, its
Earth from two NASA maps, public domain, credit asked by NASA: "Blue Marble: Next Generation" (July 2004, topography and
bathymetry, Reto Stöckli, NASA Earth Observatory) and "Black Marble 2016" (Earth at night, NASA Earth Observatory),
from https://science.nasa.gov/earth/earth-observatory/ (kept in `tools/sky/src/`). The square ship's shell uses no
outside material.

## Decentraland's official avatar base meshes

The class suits, `assets/wearables/alpha01/`, and the class helmets, `assets/Models/helmet/`, are made in Blender by
`tools/wearables/build-suit.py` and `tools/wearables/build-helmet-attach.py` on Decentraland's official avatar base
meshes (`AvatarShape_A.blend` and `AvatarShape_B.blend`, from the Decentraland Tools add-on), the starting point the
Decentraland docs give creators for wearables ("Creating Wearables", read 26 Nov 2026). The under-suit is the base
body welded and swollen, the plates are faces lifted off it, and the rest is modelled by the script.

## Kenney "Blaster Kit"

`assets/Models/blaster-kit/blaster-g.glb` (the Shooter's gun), `blaster-q.glb` (the Medic's pistol, 24 Nov 2026), `grenade-a.glb` (the Medic's nanite canister, 24 Nov 2026) and their `Textures/colormap.png` are from Kenney's Blaster Kit 2.1
(https://kenney.nl/assets/blaster-kit, downloaded 20 Nov 2026), released under Creative Commons Zero (CC0); the pack's
`License.txt` ships beside them. Credit is not required; it is given here because the models are Kenney's.

## Kenney audio packs

Two sounds are Kenney's (https://kenney.nl/assets, downloaded 28 Nov 2026), released under Creative Commons Zero
(CC0), each pack's `License.txt` kept beside its source in `tools/audio/src/kenney/`: from "Sci-fi Sounds",
`laserSmall_001` (`assets/sounds/game/medic-shot.ogg`, the Medic's pistol); from "Interface Sounds", `scratch_003`
(`radio-in.ogg`, Earth's radio in the arrival). A third, `laserSmall_003`, was the Shooter's rifle from 28 to 30 Nov
2026 and is no longer in the game. Trimmed, faded and levelled, otherwise as they are. Credit is not required; it is given here because the
sounds are Kenney's.

## Font "Chakra Petch"

`assets/fonts/ChakraPetch-SemiBold.ttf` and `assets/fonts/ChakraPetch-Bold.ttf` are Chakra Petch, Copyright 2018 The
Chakra Petch Project Authors (https://github.com/m4rc1e/Chakra-Petch), licensed under the SIL Open Font License,
Version 1.1, with no Reserved Font Name. Downloaded unmodified on 20 Nov 2026 from the Google Fonts repository
(https://github.com/google/fonts/tree/main/ofl/chakrapetch); the licence ships beside them as
`assets/fonts/ChakraPetch-OFL.txt`.

The HUD's textures (`assets/images/hud-frame.png`, `hud-frame-lit.png`, `hud-chip.png`, `hud-scanlines.png`) are made by
`tools/ui/make-hud-frame.py` in this repository.

## Decentraland Explorer: the avatar's own gaits

`tools/emotes/native-gaits.json` holds the avatar's idle, walk, jog and run and its skeleton's rest pose, extracted on
27 Nov 2026 by `tools/emotes/extract-native-gaits.py` from the Decentraland Explorer's source
(https://github.com/decentraland/unity-explorer, branch `dev` at commit `d56f0920ce`, Copyright Decentraland, licensed
under the Apache License, Version 2.0, http://www.apache.org/licenses/LICENSE-2.0):
`Explorer/Assets/DCL/AvatarRendering/AvatarShape/Assets/Animations/{Idle,Walk,Jog,Run}.anim` and
`.../AvatarShape/Assets/AvatarBase.prefab`. Changes: the curves were read at the clips' own keys and written as JSON.

The Bulwark's and the Medic's hold clips (`assets/animations/maul_{idle,walk,jog,run}_emote.glb`,
`pistol_{idle,walk,jog,run}_emote.glb`) and the Medic's shots (`pistol_shot*_emote.glb`) are built from it by
`tools/emotes/build-weapon-holds.py`: the body's motion is the Explorer's, the right arm and its hand are redone to
hold the weapon.
