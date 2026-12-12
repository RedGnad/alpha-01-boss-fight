# Alpha-01

A co-op boss fight for Decentraland, made for the jam GAME OVER 2026: The Final Boss Fight.

**Play in Decentraland:** https://decentraland.org/jump?realm=alpha01.dcl.eth
**World:** `alpha01.dcl.eth`. The jam entry, which placed 4th, stays on `rgl1.dcl.eth`.

Moon base Alpha-01 went silent three weeks ago. A response team lands, suits up and goes in. Something comes out of
the reactor: the Parasite. The team fights it and brings the base's systems back. When the hunt's time runs out, the
Parasite takes one of the heroes, and that player becomes the boss of the final. A round lasts about five minutes.

## How a round goes

1. **Lobby.** Step into a capsule to pick a class, then cross the airlock: the match starts 5 seconds later.
2. **The hunt (1:45).** The Parasite comes out of the reactor and hunts the team. Three consoles can be rebooted
   with a short mini-game each; every reboot brings an aid: the ring's turrets, the reactor's lock (its turrets, a
   force field and the Parasite on the map), supplies (a heal and a damage boost).
3. **The switch.** The Parasite rushes at one hero and takes them. That player now plays the boss, with three moves
   and a brood to summon. When it takes a computer ally, the computer plays the boss.
4. **The final (1:45, then the berserk).** The heroes must bring the boss down; the boss must down every hero. In the
   final a rebooted console purges the reactor and takes a quarter of the boss's health. After 1:45 the boss goes
   berserk: every hit grows stronger until one side falls.
5. **The end.** A short cinematic for the side that won, the team's best times, and back to the lobby.

One to four players per match. Alone or in a small group, computer allies fill the team, so there are always three
heroes. The scene holds four copies of the base: when a match is running, newcomers are sent to the next free one.

## Controls

| Key | Hero | Boss (the possessed player) |
|---|---|---|
| W A S D, Shift, Space | move, run, jump | the same |
| Click | weapon: baton, rifle or pistol | Slam |
| E | first ability | Spin |
| F | second ability | Dash |
| 1 |  | summon the brood, from the reactor's centre |

E also skips the arrival's cutscene. A console opens when a hero stands on its pad; its mini-game is played with the mouse.

| Class | Role | Weapon | E | F |
|---|---|---|---|---|
| Bulwark | protects and stuns | baton | Charge (stuns the boss while it winds up) | Shield |
| Shooter | ranged damage | rifle | Charged shot | Trap |
| Medic | heals and revives | pistol | Nanite grenade | Surge |

## How it is built

- Decentraland SDK7 with an authoritative server (`@dcl/sdk` auth-server build). The server decides everything:
  the match's phases, the Parasite, the computer allies, every hit. Clients send intent and draw.
- `src/server`: the match (`match.ts`), the Parasite's behaviour (`mimic-ai.ts`), combat, the final, the consoles,
  the computer allies, the roster and the four ships (`ships.ts`).
- `src/client`: what each player sees and hears: the HUD, the cutscenes, the effects, the cameras.
- `src/shared`: the settings (`config.ts`), the base's plan (`ship-layout.ts`), the synced components.
- `tools`: the scripts that build the models, the textures, the avatar animations and the sounds.
- In the code the creature is still called "mimic", its first name; players read "Parasite".
- Comments in the code give the reason for each choice, often with a date and the author's own words in French.
  They cite the project's working journal (`docs/state.md`), which is not part of this repository.

## Run it locally

```
npm install
npm run start
```

This serves the scene and opens the Decentraland desktop client on it, with a local server.

## Credits and licence

The code and the original work in this repository are released under the MIT License (see `LICENSE`).
Third-party material keeps its own licence: the music, the recordings behind the sounds, the Creator Hub asset
packs, Kenney's models and sounds, NASA's maps, the Chakra Petch font. Every one is listed with its author and
licence in `NOTICE.md`; the sounds' sources are detailed in `docs/audio-sources.md`.

Generative AI was used in the making of this game: for the code, for the scripts that build several models and
textures, and for the briefing's text. The music and the recordings behind the sounds are human-made.
