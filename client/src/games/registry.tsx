import { BossHost, BossPlayer } from "./Boss";
import { TugHost, TugPlayer } from "./Tug";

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
};
