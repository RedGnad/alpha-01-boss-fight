import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'

// Clients send intent, never results: the server decides every value it writes
// (docs: networking/authoritative-servers, "Send intent, never results").
export const Messages = {
  // Client to server
  chooseClass: Schemas.Map({ classId: Schemas.Int }),
  // A click on the mimic or the possessed boss with the baton or the pistol.
  attackMimic: Schemas.Map({}),
  // The same on one of the small mimics, by its id (server/minions.ts).
  attackMinion: Schemas.Map({ minionId: Schemas.Int }),
  // The boss asks to summon the small mimics (it must stand in the reactor room).
  summon: Schemas.Map({}),
  // A gun shot along the camera ray: origin and direction in scene coordinates. `charged` is the Shooter's E.
  shoot: Schemas.Map({
    ox: Schemas.Float,
    oy: Schemas.Float,
    oz: Schemas.Float,
    dx: Schemas.Float,
    dy: Schemas.Float,
    dz: Schemas.Float,
    charged: Schemas.Boolean
  }),
  // A class ability: slot 1 is E, slot 2 is F; `target` is the ally a Medic aims at, empty otherwise;
  // dirX/dirZ is the camera heading (the Bulwark charge, the Shooter's trap).
  ability: Schemas.Map({ slot: Schemas.Int, target: Schemas.String, dirX: Schemas.Float, dirZ: Schemas.Float }),
  // The client found its own avatar inside an attack at impact time.
  hitMe: Schemas.Map({ attackId: Schemas.Int }),
  // Where the client's own avatar stands, a few times a second (position-report.ts): online, every check the server
  // made with the position it reads itself failed (founder's test of 24 Nov, combat.ts getServerPlayerPosition).
  selfPos: Schemas.Map({ x: Schemas.Float, y: Schemas.Float, z: Schemas.Float }),
  pickFragment: Schemas.Map({ fragmentId: Schemas.Int }),
  // The console micro-game: open it (standing at the console), solve one panel of wires, leave it.
  consoleOpen: Schemas.Map({ consoleId: Schemas.Int }),
  consolePanel: Schemas.Map({ consoleId: Schemas.Int }),
  consoleClose: Schemas.Map({ consoleId: Schemas.Int }),
  // A wrong jack on the console micro-game: the console starts again from its first panel (consoles.ts).
  consoleFault: Schemas.Map({ consoleId: Schemas.Int }),
  // The possessed player's three moves; the direction is the boss camera's, flattened.
  bossMove: Schemas.Map({ kind: Schemas.Int, dirX: Schemas.Float, dirZ: Schemas.Float }),
  // A player who joined during the match takes a computer ally's place (spectator mode, bots.ts).
  takeSeat: Schemas.Map({ bot: Schemas.String }),
  // Something only the client sees, written to the server's log for the test rounds (the Explorer's own log drops
  // the scene's console): a refused emote, for now.
  clientNote: Schemas.Map({ text: Schemas.String }),

  // Server to clients
  announce: Schemas.Map({ text: Schemas.String, seconds: Schemas.Int }),
  // A warned attack: shape on the floor, impact after windupMs, active until activeMs after impact.
  telegraph: Schemas.Map({
    id: Schemas.Int,
    kind: Schemas.Int,
    x: Schemas.Float,
    z: Schemas.Float,
    dirX: Schemas.Float,
    dirZ: Schemas.Float,
    length: Schemas.Float,
    width: Schemas.Float,
    radius: Schemas.Float,
    windupMs: Schemas.Int,
    activeMs: Schemas.Int,
    // The player whose move it is, empty for the computer mimic.
    owner: Schemas.String
  }),
  cancelAttack: Schemas.Map({ id: Schemas.Int }),
  // Feedback events: kind is a short tag (hit, blocked, stun, heal, revive, hurt, down, dead...).
  fx: Schemas.Map({ kind: Schemas.String, address: Schemas.String, amount: Schemas.Int }),
  // A computer-controlled hero's attack, for the clients to draw it: who, on which class, toward which point.
  botAttack: Schemas.Map({ address: Schemas.String, classId: Schemas.Int, x: Schemas.Float, y: Schemas.Float, z: Schemas.Float })
}

// Registered once at module load, on both server and client.
export const room = registerMessages(Messages)
