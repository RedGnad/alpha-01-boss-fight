# Audio sources

Every sound and music file in `assets/sounds/game/`, where it comes from and how it was made (23 Nov 2026, founder:
"il nous faut du son... et de la musique épique"). All sources are CC0 1.0
(https://creativecommons.org/publicdomain/zero/1.0/): no credit is required; the credits below are a courtesy. Each
licence was read on the source's own page on 23 Nov 2026 (one Freesound explosion, 367622, was dropped: its page is
gone, so its licence could not be confirmed). The files are rebuilt by `tools/audio/build-sounds.sh <sources> <out>`
with ffmpeg (no DAW; the same recipes can be redone in REAPER). Checked by measurement, not by listening: length,
loudness (EBU R128) and peak of every file.

## Recordings (Freesound, CC0 1.0; HQ previews kept in `tools/audio/src/<id>.mp3`)

| Freesound | Title | Author | Used in | Processing |
|---|---|---|---|---|
| [610056](https://freesound.org/people/chungus43A/sounds/610056) | Alarm/Siren Sound 01 | chungus43A | `siren.ogg` | first 3 s, high-pass 180 Hz, fade out |
| [165911](https://freesound.org/people/Deganoth/sounds/165911) | Explosion 1.wav | Deganoth | `blast.ogg` | the blast's 2.9 s, high-pass 60 Hz, layered |
| [264031](https://freesound.org/people/Logicogonist/sounds/264031) | low mid afar explosion 1.wav | Logicogonist | `blast.ogg`, `purge-blast.ogg` | blast: low-pass 900 Hz, layered under 165911; purge: its low end under 420 Hz |
| [169855](https://freesound.org/people/GnoteSoundz/sounds/169855) | Wind Chime (G-003) +.wav | GnoteSoundz | `heal.ogg`, `rise-up.ogg` | heal: x1.2, 1.1 s; rise-up: x1.5, on top at the peak |
| [351256](https://freesound.org/people/Kinoton/sounds/351256) | Deep Whoosh #1 | Kinoton | `rise-up.ogg` | played backwards, so it rises |
| [253168](https://freesound.org/people/suntemple/sounds/253168) | SFX UI Button Click | suntemple | `click.ogg`, `console.ogg` | as is; in console: x1.5, 90 ms after the relay |
| [384698](https://freesound.org/people/bassmosphere/sounds/384698) | A relay switch being activated. | bassmosphere | `console.ogg`, `door.ogg` (the airlock's relay) | as is, layered |
| [669051](https://freesound.org/people/vestibule-door/sounds/669051) | stun baton tazer pick up put down electric sparking metal clink.wav | vestibule-door | `stun.ogg`, `field.ogg` | stun: first second; field: its crackles at 0 and 1.93 s, four times at three pitches over the hum |
| [403075](https://freesound.org/people/chainsaw_dinner_party/sounds/403075) | Homemade hydraulic hoist.aif | chainsaw_dinner_party | `rise.ogg`, `door.ogg` (the airlock's hoist) | rise: 2.2 s from 2 s, slowed x0.85; door: 1.4 s from 2 s, sped up x1.35, after the relay |
| [130883](https://freesound.org/people/Karma-Ron/sounds/130883) | mysterion low ship humming.mp3 | Karma-Ron | `ship-hum.ogg`, `field.ogg` | ship-hum: 20 s from 2 s, its following 2 s crossfaded into its start for a seamless loop; field: 6 s from 4 s, the same crossfade, sped up x1.5 |

## OpenGameArt (CC0, and one CC-BY 3.0)

| Entry | Author | Used in | Processing |
|---|---|---|---|
| [Inevitable](https://opengameart.org/content/inevitable) | Vitalezzz | `music-lobby.ogg` | levelled to -18 LUFS |
| [Tactical Pursuit](https://opengameart.org/content/tactical-pursuit), **CC-BY 3.0**, credit required (NOTICE.md) | Matthew Pablo | `music-hunt.ogg` | levelled to -18 LUFS; chosen by the founder 24 Nov (was Emma_MA's "Determined Pursuit") |
| [Curse of the Moon](https://opengameart.org/content/curse-of-the-moon) | Vitalezzz | `music-final.ogg` | levelled to -18 LUFS; chosen by the founder 24 Nov (was Juhani Junkala's "Epic Boss Battle") |
| [Claimed by the Void](https://opengameart.org/content/claimed-by-the-void) | Vitalezzz | `music-end.ogg` | the end of a match, won or lost; first 28 s, faded out over the last 4, levelled to -18 LUFS; chosen by the founder 24 Nov (was cynicmusic's "Victory Theme for RPG" and the defeat theme below) |
| [Medieval: Defeat Theme](https://opengameart.org/content/medieval-defeat-theme) | RandomMind | `lose.ogg` | first 14 s, faded out; since 24 Nov only a hero's death, cut to 1.5 s by the game |

The music files are not kept in the repository (about 80 MB of originals): `build-sounds.sh` expects them in
`<sources>/music/` as `inevitable.mp3`, `tactical-pursuit.mp3`, `curse-of-the-moon.wav`, `endgame.wav`,
`claimed-by-the-void.mp3`, `defeat.wav`, downloaded from the entries above (their files: `inevitable_0.mp3`,
`Tactical Pursuit_0.mp3`, `curse_of_the_moon_0.wav`, `ChoirChordsBassMaster.wav`, `claimed_by_the_void.mp3`, `defeat.wav`),
(the squish pack, used until 24 Nov, is no longer needed).

## Designed sounds (24 Nov)

The mimic's sounds, the heroes' hits and hurt, the small mimics' and the possession, designed by
`tools/audio/build-mimic-sounds.py` from these recordings (their HQ previews in `tools/audio/src/design`, fetched by
`fetch-design-sources.py`, every licence read on Freesound's result card) and synthesised tones, two versions each,
picked by the founder by ear on 24 Nov (the listening page's codes 1B 2A 3A 4B 5A 7B 8A 9A 10A 11B 12S, and 9b of the
first round). Each layer's cut, pitch, shift and level is in the script.

| Freesound | Title | Author | Licence | Used in |
|---|---|---|---|---|
| [271370](https://freesound.org/people/inoshirodesign/sounds/271370/) | singing bowl strike sound | inoshirodesign | CC0 | `mimic-windup.ogg`, `baton-hit.ogg` |
| [136542](https://freesound.org/people/JoelAudio/sounds/136542/) | ELECTRIC_ZAP_001.wav | JoelAudio | CC0 | `mimic-windup.ogg`, `baton-swing.ogg`, `gun-shot.ogg`, `charged-shot.ogg`, `baton-hit.ogg` |
| [166191](https://freesound.org/people/ShawnyBoy/sounds/166191/) | Gunshot 4.wav | ShawnyBoy | CC0 | `gun-shot.ogg` (26 to 28 Nov, and since 30 Nov), `charged-shot.ogg` |
| [160902](https://freesound.org/people/LDNsoundproduction/sounds/160902/) | spring reverb 1.wav | LDNsoundproduction | CC0 | `gun-shot.ogg` (26 to 28 Nov, and since 30 Nov), `charged-shot.ogg` |
| [209772](https://freesound.org/people/Johnnyfarmer/sounds/209772/) | Metal Boom | Johnnyfarmer | CC0 | `mimic-slam.ogg`, `mimic-contact.ogg`, `possession.ogg` |
| [215571](https://freesound.org/people/bendavisdrumguy@gmail.com/sounds/215571/) | Bowed Cymbal 1 - Low.wav | bendavisdrumguy@gmail.com | CC0 | `mimic-slam.ogg`, `possession.ogg` |
| [60013](https://freesound.org/people/qubodup/sounds/60013/) | Whoosh | qubodup | CC0 | `mimic-spin.ogg`, `mimic-dash.ogg`, `baton-swing.ogg` |
| [94562](https://freesound.org/people/carthach/sounds/94562/) | bowed_hihat5.wav | carthach | CC0 | `mimic-spin.ogg` |
| [264592](https://freesound.org/people/vacuumfan7072/sounds/264592/) | servomotor.wav | vacuumfan7072 | CC0 | `mimic-dash.ogg` |
| [341666](https://freesound.org/people/jeremysykes/sounds/341666/) | Electricity00.wav | jeremysykes | CC0 | `mimic-dash.ogg` |
| [530486](https://freesound.org/people/Rickplayer/sounds/530486/) | Metal Impact | Rickplayer | CC0 | `hurt.ogg`, `door.ogg` (the airlock's clunk), `capsule-door.ogg` (the capsules' clunk), `baton-hit.ogg` |
| [333064](https://freesound.org/people/ceich93/sounds/333064/) | BowedCymbal_1.wav | ceich93 | CC0 | `possession.ogg`, `mimic-summon.ogg` |
| [95275](https://freesound.org/people/Department64/sounds/95275/) | metal_rings_04.wav | Department64 | CC0 | `mimic-summon.ogg` |
| [353197](https://freesound.org/people/pillonoise/sounds/353197/) | metal sheet [moving] | pillonoise | CC0 | (no longer used) |
| [167917](https://freesound.org/people/ani_music/sounds/167917/) | Hard steel chain plate drop | ani_music | CC0 | `minion-bite.ogg` |
| [160421](https://freesound.org/people/BigKahuna360/sounds/160421/) | Electrical Shock (Zap).wav | BigKahuna360 | CC0 | `minion-bite.ogg` |
| [55234](https://freesound.org/people/SlykMrByches/sounds/55234/) | Splattt.mp3 | SlykMrByches | CC0 | `minion-death.ogg` (as it is) |
| [344276](https://freesound.org/people/nsstudios/sounds/344276/) | laser3 | nsstudios | **CC-BY**, credit required (NOTICE.md) | `mimic-step.ogg` (trimmed to 0.35 s; it was the Medic's shot until he found it "insupportable" and asked for it as the mimic's step) |

## Kept from before

`gun-shot.ogg` and `hit-mark.ogg` come from the founder's Rob a Base (NOTICE.md, converted from its .wav files on 24 Nov); the class
capsule's door sound ships with the Creator Hub's "lab_capsule_door" (NOTICE.md).

## Searching OpenGameArt

Music by licence, most favourited first (CC0 4, CC-BY 3.0 2, CC-BY 4.0 17981, OGA-BY 3.0 10310, OGA-BY 4.0 31772; art
type Music 12, Sound effect 13):
`https://opengameart.org/art-search-advanced?keys=<terms>&field_art_type_tid%5B%5D=12&field_art_licenses_tid%5B%5D=4&field_art_licenses_tid%5B%5D=2&field_art_licenses_tid%5B%5D=17981&field_art_licenses_tid%5B%5D=10310&field_art_licenses_tid%5B%5D=31772&sort_by=count&sort_order=DESC`.
One composer's works: `art-search-advanced?name=<user>&field_art_type_tid%5B%5D=12&items_per_page=48&page=<n>`.
Keyword search returns loose matches; a composer's list read page by page worked better (24 Nov: Vitalezzz, 66
tracks, all CC0, the lobby's and the final's composer). Each page carries its tags, licence and file links
(`sites/default/files/<name>.mp3`), downloaded with a browser User-Agent and the page as Referer.

## The purge's blast (27 Nov 2026)

`purge-blast.ogg` (2.6 s, -17 LUFS), recipe `purge_A` in `tools/audio/build-mimic-sounds.py`: an energy discharge in
place of the two recorded explosions of `blast.ogg` (founder: "celui de l'explosion de la purge ne fait pas très
energy blast"). From recordings already listed here, all CC0: the electric shock 160421 and the zap 136542 (pitched
down), the far explosion 264031 (its low end), the spring 160902 and the whoosh 60013 (the sweep leaving), the
electricity 341666 and the bowl 421829 (the tail), over a short sub drop made in ffmpeg. Checked by its spectrogram
against `blast.ogg`'s (a rising sweep and arcs over the low blow, where the explosion was noise alone) and by its
loudness and peak; not by ear.

## The dropship's landing (28 Nov 2026)

`landing.ogg` (13.6 s, -20.9 LUFS, peak -1.4 dBFS), recipe `landing_A` in `tools/audio/build-mimic-sounds.py`: the one
sound of the arrival's cutscene, on its clock (the pads touch at 7.0 s). Recordings only, all CC0 1.0, each licence
and each description read on the sound's own Freesound page on 28 Nov 2026; HQ previews kept in
`tools/audio/src/landing/<id>.mp3`, fetched by `tools/audio/fetch-landing-sources.py`.

| Freesound | Title | Author | What it is (its page) | Processing |
|---|---|---|---|---|
| [182794](https://freesound.org/people/qubodup/sounds/182794/) | Rocket Launch.flac | qubodup | a rocket launch, from a US Government agency's video | its second take, 7.7 s from 8.3 s, split at 1100 Hz: the low band rises from the start, the high band late |
| [104883](https://freesound.org/people/StoneyJ/sounds/104883/) | Afterburner sound.wav | StoneyJ | a USAF F-4 Phantom, run-up and afterburner take-off | 7.7 s from 12 s, under 260 Hz: the rumble |
| [322178](https://freesound.org/people/ikbenraar/sounds/322178/) | F16 fighter jet start up.aif | ikbenraar | start-up and idle of a Belgian F16 | its start-up, backwards and x0.9: the engines winding down |
| [406197](https://freesound.org/people/kyles/sounds/406197/) | door metal big heavy close kinda slam thud echo offmic.wav | kyles | a heavy metal door closing | its slam, at the touch |
| [263620](https://freesound.org/people/zaneclampett/sounds/263620/) | metal thud | zaneclampett | a metal thud | its first hit, x0.7, 0.14 s after the touch |
| [416080](https://freesound.org/people/davidlay1/sounds/416080/) | Air release | davidlay1 | a shaving cream can running out, edited by its author into a pressure release | above 500 Hz, 0.8 s after the touch |
| [234782](https://freesound.org/people/wubitog/sounds/234782/) | Steam/hiss | wubitog | air pressure being released | above 600 Hz, at 10.5 s |

With them: the low end (under 180 Hz) of the far explosion 264031 listed above, and a short sub drop made in ffmpeg,
both at the touch. Thrown out after reading their pages: 347576 (thrusters_loop.wav, "created in FL Studio with two
white noise components") and 491407 (Jet engine startup, a pitch slide made in Audacity), which the first build used,
and 569563 (RocketMP3.mp3, origin not said): made sounds, not recordings.
Checked by its spectrogram and its level second by second (the engines rise from -26 dB to -17 dB mean, the touch
peaks at -1.4 dBFS, 0.3 s later the engines are cut); the Explorer lists it as playing during the cutscene, and
`door.ogg` during the black that follows. Not by ear.

## Earth's radio (28 Nov 2026)

In the game for one deploy only: replaced the same evening by the founder's pick by ear ("Chosen by ear on the
listening page" below), after his word that it was "bien mais pas super".

`radio-in.ogg` (`radio_in_B` in `tools/audio/build-mimic-sounds.py`, 0.95 s, mean -19.1 dB, peak -1.0 dBFS): heard as
each line of the arrival's briefing comes on the air, in place of the interface's click (`click.ogg`, the consoles'
own sound). A radio channel opening: the key's click, 0.2 s of static, then the channel's static dying away, the
three held between 350 and 3200 Hz, a voice channel's band. Fetched by `tools/audio/fetch-radio-sources.py`, each
page read for its licence and for how the sound was made (28 Nov 2026):

| Freesound | Title | Author | What it is (its page) | Processing |
|---|---|---|---|---|
| [760245](https://freesound.org/people/LukaCafuka/sounds/760245/) | Walkie-talkie end of transmission | LukaCafuka | "Static-like sound of an ELBEX GT 410 walkie-talkie, when the transmit button is released. Recorded with Zoom H1n", CC0 1.0 | its first 60 ms, x0.5 |
| [47646](https://freesound.org/people/ReadeOnly/sounds/47646/) | End radio transmission | ReadeOnly | "The burst of static at the end of a radio transmission, a toy walkie-talkie in this case", CC0 1.0 | 0.2 s from 0.12 s, 40 ms after the click |
| [47648](https://freesound.org/people/ReadeOnly/sounds/47648/) | NOISEshort.wav | ReadeOnly | "The background static from a radio transmission using a toy walkie-talkie", CC0 1.0 | 0.7 s, x1.6, fading from 0.3 s |

Left out: 522164 (made by amplifying a recording's noise floor), 524205 and 346323 (their pages do not say how they
were made), 701330 (a rumble under 600 Hz, no static in it).
A first version, refused by the founder by ear the same day ("le bip est super désagréable. On veut un son cohérent
avec une communication, pas un bip de four de fast food"; "il y en a un bip de trop à la fin"): the two Quindar
tones, the 250 ms beeps at 2525 and 2475 Hz that keyed and released Houston's transmitter, cut out of NASA's "Apollo
11 Highlights" recording (archive.org/details/Apollo11AudioHighlights, Public Domain Mark 1.0), one as each line
came, one as the last left. Authentic, and out of its context a kitchen timer. Nothing plays when the transmission
ends now.
Checked by its levels and spectrum 50 ms at a time, and the Explorer lists `radio-in.ogg` as playing when a line
comes; not by ear by me.

## Chosen by ear on the listening page (28 Nov 2026)

The founder's question that evening: after many rounds on the radio and the weapons with recordings chosen blind, by
their titles and their measurements, little progress. His "go" to sounds made and finished by a sound designer, in
packs that hold together, chosen by his ear among many at once. The page: "Banc d'écoute Alpha-01",
https://claude.ai/artifact/ES5KeQW7vEwqxD21hk4W8o (data by `tools/audio/build-listening-data.py`; which file each code
is: `tools/audio/candidates/listening-2026-11-28.json`): six of the game's sounds, each with the game's own first and
19 to 47 candidates from six of Kenney's CC0 packs (`tools/audio/fetch-kenney-packs.py`), all at the game's peak level,
with a burst mode at each weapon's own rate. His line: "radio : R8 | fusil : F4 | pistolet : P2 | matraque part :
actuel | matraque touche : pas choisi | tir qui touche : pas choisi".

| Kenney pack (CC0) | File | Used in | Processing |
|---|---|---|---|
| [Interface Sounds](https://kenney.nl/assets/interface-sounds) | `scratch_003.ogg` (R8) | `radio-in.ogg`, 0.12 s | as it is, faded out, peak -1.5 dBFS before encoding |
| [Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds) | `laserSmall_003.ogg` (F4) | `gun-shot.ogg`, 0.30 s, from 28 to 30 Nov only (see below) | the same |
| [Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds) | `laserSmall_001.ogg` (P2) | `medic-shot.ogg`, 0.24 s | the same |

They replace `radio_in_B` (the walkie-talkie recordings of "Earth's radio" above, no longer in the game), `rifle_D`
and `pistol_A` (their recipes stay in `build-mimic-sounds.py`). Installed by `build-mimic-sounds.py <work dir> --install
radio-in gun-shot medic-shot`. The baton's swing, its hit and the tick of a shot that hits keep the game's sounds.
Checked by their length and level; chosen by his ear, not heard by me.

The rifle went back to `rifle_D` on 30 Nov (the founder, of his own picks of 28 Nov for the two guns: "ça fait trop
jouet"; on a third listening page he chose F5, which is `rifle_D`, and kept the Medic's pistol as it is): `gun-shot.ogg`
is again the designed sound made of 166191, 160902 and 136542 above, 0.42 s. The charged shot has its own sound since
the same evening ("un autre son pour le charged shot ce serait super aussi"; it played the rifle's, louder):
`charged-shot.ogg` is `charged_A`, the same three recordings pitched down and held longer over a sub drop, 0.8 s, his
pick C1 of three on a fourth listening page (the other two: a discharge with the electricity 341666, a cannon with the
metal boom 209772). Checked by spectrogram (a click and a high whistle removed before he heard them), chosen by his
ear, not heard by me. Kenney's `laserSmall_003.ogg` is no
longer in the game. The same evening the possession's sound took a roar at the reveal (`possession_D`: the ninth
round's sound, then the low bowed cymbal 215571 and the metal boom 209772 over a sub drop, 4.4 s).

## The mimic's death and the berserk (28 Nov 2026)

Two recipes in `tools/audio/build-mimic-sounds.py`, from the recordings of the mimic's own sound identity already
listed above (the bowed cymbals 333064 and 215571, the electric zap 136542, the electricity 341666, the metal boom
209772, the Tibetan bowl 421829, the spring 160902) and the two explosions 165911 and 264031, over a short sub drop
made in ffmpeg. One recording more:

| Freesound | Title | Author | What it is (its page) | Used in |
|---|---|---|---|---|
| [244238](https://freesound.org/people/chewiesmissus/sounds/244238/) | Glass Smash.wav | chewiesmissus | "Glass smash recorded with Zoom H4N", CC0 1.0 (read 28 Nov 2026) | `mimic-death.ogg`: above 900 Hz, at the burst |

- `mimic-death.ogg` (`death_A`, 5.0 s, -19.1 LUFS, peak -1.5 dBFS), on the end cinematic's clock from 0.5 s: the two
  bowed cymbals swell backwards under a zap for each shaft of light (twelve, at the same seconds as
  `END_CINEMATIC.death.rays`, each higher than the last); at 2.4 s the burst: both explosions, the metal boom, the
  glass, the bowl's ring shifted off its notes.
- `mimic-berserk.ogg` (`berserk_A`, 2.8 s, -16.2 LUFS, peak -1.3 dBFS): no voice, as the mimic has none: the low
  bowed cymbal slowed to 0.55 as its roar, a short backwards swell into it, and 0.35 s in, with the red ring, the
  metal boom, the far explosion's low end, the spring and the electricity.
Checked by their spectrograms and levels; not by ear.
