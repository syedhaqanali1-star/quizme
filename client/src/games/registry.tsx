import { BossHost, BossPlayer } from "./Boss";
import { TugHost, TugPlayer } from "./Tug";
import { EscapeHost, EscapePlayer } from "./Escape";
import { MemoryHost, MemoryPlayer } from "./Memory";
import { PotatoHost, PotatoPlayer } from "./Potato";
import { LandHost, LandPlayer } from "./Land";
import { TypeHost, TypePlayer } from "./TypeRush";
import { FactoryHost, FactoryPlayer } from "./Factory";

/** Newer game modes. App.tsx reads this to build the mode list, the host setup notes and the live screens. */
export const NEW_GAMES: Record<string, { label: string; note: string; subtitle: string; Host: any; Player: any }> = {
  "boss-battle": {
    label: "Boss Battle",
    note: "Co-op! Everyone answers questions to damage one giant robot boss. Wrong answers hurt the team and make the boss angrier. Works with any number of players.",
    subtitle: "Fight one giant boss together. Answer questions to hit it.",
    Host: BossHost, Player: BossPlayer,
  },
  "tug-of-war": {
    label: "Tug of War",
    note: "Two teams pull one rope. Every correct answer drags the flag toward your side. First team to pull it over the line wins, or whoever is ahead after 4 minutes. Needs at least 2 players.",
    subtitle: "Two teams, one rope. Answer questions to pull.",
    Host: TugHost, Player: TugPlayer,
  },
  "escape-room": {
    label: "Escape Room",
    note: "Co-op! The team has 8 minutes to open 5 locked doors. Every correct answer feeds the current lock; a wrong answer trips the alarm and undoes a little progress. Works with any number of players.",
    subtitle: "Open every door together before time runs out.",
    Host: EscapeHost, Player: EscapePlayer,
  },
  "memory-rush": {
    label: "Memory Match Rush",
    note: "Everyone plays on one shared board of face-down cards. Flip a term, then flip its meaning to claim the pair. Match streaks score more. Clear 3 boards in 5 minutes. Works with any number of players.",
    subtitle: "Flip cards, match terms with meanings, clear the board.",
    Host: MemoryHost, Player: MemoryPlayer,
  },
  "hot-potato": {
    label: "Hot Potato",
    note: "Someone is holding a bomb with a hidden fuse. Answer correctly to throw it to another player. A wrong answer burns the fuse faster. Whoever holds it when it blows is out. Last player standing wins. Needs at least 3 players.",
    subtitle: "Pass the bomb before it blows. Last one standing wins.",
    Host: PotatoHost, Player: PotatoPlayer,
  },
  "land-grab": {
    label: "Land Grab",
    note: "Everyone plays on one shared map. Answer correctly, then tap a tile to claim it, or steal one from another player. Every 4th correct answer in a row gives you a shielded tile. Most tiles after 5 minutes wins. Works with any number of players.",
    subtitle: "Answer to claim tiles. Hold the most land to win.",
    Host: LandHost, Player: LandPlayer,
  },
  "type-rush": {
    label: "Type Rush",
    note: "No choices. A question appears and you type the answer. Small typos are forgiven, you get three tries, and hints cost points. Fast answers and streaks score more. Most points after 4 minutes wins. Works with any number of players.",
    subtitle: "Type the answer fast. Most points wins.",
    Host: TypeHost, Player: TypePlayer,
  },
  "study-factory": {
    label: "Study Factory",
    note: "Answer questions to earn coins, then buy machines that earn coins every second. Save up for bigger machines to grow your factory. Most coins earned after 6 minutes wins. Works with any number of players.",
    subtitle: "Build a coin factory with your answers.",
    Host: FactoryHost, Player: FactoryPlayer,
  },
};
