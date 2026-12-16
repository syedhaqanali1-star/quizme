import { BossHost, BossPlayer } from "./Boss";

/** Newer game modes. App.tsx reads this to build the mode list, the host setup notes and the live screens. */
export const NEW_GAMES: Record<string, { label: string; note: string; subtitle: string; Host: any; Player: any }> = {
  "boss-battle": {
    label: "Boss Battle",
    note: "Co-op! Everyone answers questions to damage one giant robot boss. Wrong answers hurt the team and make the boss angrier. Works with any number of players.",
    subtitle: "Fight one giant boss together. Answer questions to hit it.",
    Host: BossHost, Player: BossPlayer,
  },
};
