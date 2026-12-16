export const ASTRO_COLORS = ["#e5484d", "#3b82f6", "#22c55e", "#facc15", "#fb923c", "#f472b6", "#22d3ee", "#a3e635", "#8b5cf6", "#a16207", "#e5e7eb", "#475569"];
export const ASTRO_NAMES = ["Red", "Blue", "Green", "Yellow", "Orange", "Pink", "Cyan", "Lime", "Violet", "Brown", "White", "Slate"];

function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amount)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

/** Original "Quizzy" astro-bot: round helmet with a glass visor, antenna and little legs. */
export function Astro({ color = 0, letter = "", size = 40, walking = false, facing = 1, ghost = false }: { color?: number; letter?: string; size?: number; walking?: boolean; facing?: 1 | -1; ghost?: boolean }) {
  const base = ASTRO_COLORS[color % ASTRO_COLORS.length];
  const dark = shade(base, -45), light = shade(base, 40);
  return (
    <svg className={`astro ${walking ? "is-walking" : ""} ${ghost ? "is-ghost" : ""}`} width={size} height={size * 1.15} viewBox="0 0 40 46" style={{ transform: `scaleX(${facing})` }} aria-hidden="true">
      {!ghost && <ellipse cx="20" cy="43" rx="11" ry="2.6" fill="rgba(0,0,0,.35)" />}
      {!ghost && <g className="astro-legs"><rect className="leg-l" x="12" y="33" width="6" height="9" rx="3" fill={dark} /><rect className="leg-r" x="22" y="33" width="6" height="9" rx="3" fill={dark} /></g>}
      <g className="astro-body">
        <rect x="9" y="21" width="22" height="16" rx="7" fill={base} />
        <rect x="9" y="21" width="22" height="5" rx="2.5" fill={light} opacity=".5" />
        <circle cx="8" cy="29" r="3.2" fill={dark} /><circle cx="32" cy="29" r="3.2" fill={dark} />
        <rect x="16" y="28" width="8" height="5" rx="2" fill={dark} opacity=".55" />
        <line x1="20" y1="3" x2="20" y2="7" stroke={dark} strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="20" cy="2.6" r="2" fill="#ffd54a" />
        <circle cx="20" cy="15" r="12.5" fill={base} stroke={dark} strokeWidth="1.4" />
        <rect x="9.5" y="9.5" width="21" height="11" rx="5.5" fill="#0b1a33" />
        <rect x="11" y="10.6" width="10" height="3" rx="1.5" fill="#7fc4ff" opacity=".55" />
        <text x="20" y="19" textAnchor="middle" fontSize="8" fontWeight="800" fill="#bfe0ff" fontFamily="system-ui,sans-serif" style={{ transform: `scaleX(${facing})`, transformOrigin: "20px 15px" }}>{letter.slice(0, 1).toUpperCase()}</text>
      </g>
    </svg>
  );
}
