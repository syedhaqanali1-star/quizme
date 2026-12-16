export const ASTRO_COLORS = ["#8b5cf6", "#3b82f6", "#22d3ee", "#22c55e", "#a3e635", "#facc15", "#fb923c", "#e5484d", "#f472b6", "#a16207", "#e5e7eb", "#64748b"];
export const ASTRO_NAMES = ["Violet", "Blue", "Cyan", "Green", "Lime", "Yellow", "Orange", "Red", "Pink", "Brown", "White", "Slate"];
export type Dir = "front" | "back" | "left" | "right";

/** The QuizMe robot (character sheet by the QuizMe team), recoloured per player. */
export function Astro({ color = 0, size = 40, walking = false, dir = "front", ghost = false }: { color?: number; letter?: string; size?: number; walking?: boolean; dir?: Dir; ghost?: boolean }) {
  const c = ((color % 12) + 12) % 12;
  return (
    <span className={`bot ${walking ? "is-walking" : ""} ${ghost ? "is-ghost" : ""}`} style={{ height: size * 1.25, width: size * 1.05 }} aria-hidden="true">
      <i className="bot-shadow" />
      <img src={`/among/bot-${c}-${dir}.png`} alt="" draggable={false} style={{ height: size * 1.25 }} />
    </span>
  );
}

export function BotHead({ color = 0, size = 32 }: { color?: number; size?: number }) {
  const c = ((color % 12) + 12) % 12;
  return <img className="bot-head" src={`/among/bot-${c}-head.png`} alt="" width={size} height={size * 0.9} draggable={false} />;
}
