import { useEffect, useRef, useState } from "react";

export const fmt = (value: unknown) => Number(value || 0).toLocaleString();

/** Re-renders on an interval so countdowns and clocks stay live. */
export function useNow(intervalMs = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Smoothly counts a number up/down so score changes feel rewarding. */
export function useCountUp(target: number, duration = 700) {
  const [shown, setShown] = useState(target);
  const fromRef = useRef(target);
  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;
    const start = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(from + (target - from) * eased);
      fromRef.current = value;
      setShown(value);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return shown;
}

const SHAPES = [
  <polygon key="t" points="12,3 22,21 2,21" />, // triangle
  <polygon key="d" points="12,2 22,12 12,22 2,12" />, // diamond
  <circle key="c" cx="12" cy="12" r="10" />, // circle
  <rect key="s" x="3" y="3" width="18" height="18" rx="2" />, // square
];

export function AnswerShape({ index, size = 26 }: { index: number; size?: number }) {
  return (
    <svg className="qg-shape" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      {SHAPES[index % 4]}
    </svg>
  );
}

export const SHAPE_NAMES = ["Triangle", "Diamond", "Circle", "Square"];

/** Four colored answer buttons in a 2x2 grid (stacked on small phones). */
export function AnswerGrid({
  choices,
  onPick,
  disabled,
  picked,
  correctIndex,
  counts,
  compact,
}: {
  choices: string[];
  onPick?: (index: number) => void;
  disabled?: boolean;
  picked?: number | null;
  correctIndex?: number | null;
  counts?: number[];
  compact?: boolean;
}) {
  const revealing = typeof correctIndex === "number" && correctIndex >= 0;
  const maxCount = Math.max(1, ...(counts || [0]));
  return (
    <div className={`qg-answers ${compact ? "is-compact" : ""}`}>
      {choices.map((text, index) => {
        const isCorrect = revealing && index === correctIndex;
        const isWrong = revealing && index !== correctIndex;
        const content = (
          <>
            <span className="qg-answer-shape"><AnswerShape index={index} /></span>
            <span className="qg-answer-text">{text}</span>
            {isCorrect && <span className="qg-answer-mark" aria-label="Correct answer">✓</span>}
            {counts && <span className="qg-answer-count"><b>{counts[index] || 0}</b><i style={{ height: `${Math.max(6, ((counts[index] || 0) / maxCount) * 100)}%` }} /></span>}
          </>
        );
        const className = `qg-answer a${index} ${isCorrect ? "is-correct" : ""} ${isWrong ? "is-dim" : ""} ${picked === index ? "is-picked" : ""}`;
        return onPick ? (
          <button key={index} type="button" className={className} disabled={disabled} onClick={() => onPick(index)}>{content}</button>
        ) : (
          <div key={index} className={className}>{content}</div>
        );
      })}
    </div>
  );
}

export function TimerRing({ seconds, total, label }: { seconds: number | null; total: number; label?: string }) {
  const safeTotal = Math.max(1, total);
  const value = seconds == null ? safeTotal : Math.max(0, Math.min(safeTotal, seconds));
  const pct = (value / safeTotal) * 100;
  const urgent = value <= Math.max(3, safeTotal * 0.2);
  return (
    <div className={`qg-timer ${urgent ? "is-urgent" : ""}`} role="timer" aria-label={`${value} seconds left`} style={{ background: `conic-gradient(var(--qg-timer) ${pct * 3.6}deg, var(--qg-track) 0deg)` }}>
      <div className="qg-timer-inner"><strong>{seconds == null ? "–" : value}</strong>{label && <small>{label}</small>}</div>
    </div>
  );
}

export function GameAvatar({ player, size = 36 }: { player: { nickname?: string; photoURL?: string | null }; size?: number }) {
  const [failed, setFailed] = useState(false);
  const letter = String(player?.nickname || "?").trim().slice(0, 1).toUpperCase();
  return (
    <span className="qg-avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {player?.photoURL && !failed ? <img src={player.photoURL} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : letter}
    </span>
  );
}

export const TEAM_COLORS = ["#17AFAF", "#D6F56A", "#F08A5D", "#4C9AD6", "#EBB63A", "#7DD3A8", "#C084FC", "#F472B6"];
export const teamColor = (index: number) => TEAM_COLORS[Math.abs(Number(index) || 0) % TEAM_COLORS.length];

export function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "good" | "bad" | "gold" }) {
  return <span className={`qg-pill is-${tone}`}>{children}</span>;
}

export function ModeBadge({ mode }: { mode: string }) {
  const label = mode === "gold-quest" ? "Gold Quest" : mode === "classroom-quiz" ? "Classroom Quiz" : mode === "race" ? "Race" : mode === "among-us" ? "Among Us" : "Live game";
  return <span className="qg-mode-badge">{label}</span>;
}
