# 3D models for Decentraland: what the boss must respect

For the founder, who models the boss himself. Every line comes from the official docs, read on 17 Nov 2026
(`docs.decentraland.org`, pages under `creator/3d-modeling-and-animations/`, `creator/scenes-sdk7/optimizing/scene-limitations`,
`creator/build-for-mobile/`). Nothing here is a guess; what the docs do not say is listed at the end.

## File
- glTF 2.0 only: `.gltf` while working, `.glb` for upload (smaller). Blender exports it natively.
- Animations must be embedded in the same file; separate animation files are not supported.
- One UV map per model.
- No Draco compression: the mobile app has no Draco decoder outside optimized assets (page Missing Features).

## Rig and animation
- Skeletal rigs, object animation and shape keys (morph targets) are all supported; shape keys play in-world.
- As many clips as wanted in one file (several Blender actions, Fake User on each). Clip names are what the code calls,
  so name them clearly (for example `Idle`, `Walk`, `Run`, `Slam`, `Spin`, `Dash`, `Hit`, `Stunned`, `Death`,
  `Transform`). `Walk` and `Run` were missing from this list until 18 Nov: the mimic patrols at 6 m/s and sprints at
  10.8 m/s, and the founder wants legs that really walk on the tentacles. Looping clips: `Idle`, `Walk`, `Run`,
  `Stunned`.
- Armature origin at 0,0,0; bones named with Blender's conventions; check bone roll on long chains (the docs cite
  tentacles and tails).
- Looping clips: first and last frame identical.

## Materials
- Supported PBR properties: Base Color, Metallic, Roughness, Specular, Emissive, Emission Strength, Alpha, Normal.
- Emissive surfaces show a blurred glow but do not light the scene around them.
- Each material and each texture counts against the scene budget below; fewer is better (one atlas if possible).

## Textures
- Power of two only: 1, 2, 4 ... 512, 1024. 1024 x 1024 is the maximum and the recommended size; the platform
  compresses to 1024 at most after upload.

## Scene budget (soft limits, n = parcels of the scene)
- Triangles n x 10,000; entities n x 200; meshes n x 300; materials log2(n+1) x 20; textures log2(n+1) x 10.
- Mobile app, whole scene: triangles 1,000,000 soft / 1,200,000 hard; materials and textures 400 / 500;
  draw calls 1,000 / 2,000; VFX emitters 8 / 10; content 120 MB / 150 MB.
- Worlds: storage of 100 MB per NAME owned (36 MB for ENS names). The World is assigned by RGL; its parcel count and
  budget are not known yet.

## Reference points
- Quaternius Ultimate Monsters (CC0, read 3 Nov): monsters of 5,016 to 8,284 triangles on one shared 9 KB atlas, one
  material each (the author's own note on rigged monsters in Decentraland, 3 Nov 2026).

## Not stated in the docs
- No limit on bone count or bone influences per vertex was found.
- No triangle budget per character: it comes from the scene total once the arena's parcel count is known.

## Avatar animations (scene emotes), added 18 Nov 2026
The avatar's skeleton is reached only through emotes. Source: the `avatar-animations` skill installed in this
project (`.claude/skills/avatar-animations/SKILL.md`) and the docs page `interactivity/avatars/avatar-animations`.
- Made in Blender on the official rig (`Avatar_File.blend`), never a hand-built armature; exported as one
  `<name>_emote.glb` per animation.
- Everything stays inside a 4 x 4 x 4 m box for the whole clip; the avatar's root moves 1 m at most sideways.
- A clip may carry props animated with the avatar (for example tentacles wrapping the player); other players see
  them. Such a file exports two clips, `*_Avatar` and `*_Prop`.
- The same file can be played on the upper body only, so the legs keep running: right for strikes and aiming.
  A full-body clip is right when the player is frozen (the possession).
- No sound in a scene emote: the scene plays the sound at the same time.
- Wanted (founder, 18 Nov): the possession at the switch (full body, 3 s, with props); a strike for the Bulwark's
  baton; aim and fire for the Shooter's gun; a throw for the Medic's med kit. Ready clips exist in the Creator Hub
  Avatar Animations pack ("Sword Attack" 0.67 s, "Whack", "Throw", "Magic") and can stand in until his own.
