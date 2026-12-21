import { Check, RotateCcw, Target, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { StudySet } from "../types";

// Leitner boxes: a missed card comes back soon, a known card waits longer each time.
const WAIT_MS = [0, 10 * 60e3, 24 * 3600e3, 3 * 24 * 3600e3, 7 * 24 * 3600e3, 21 * 24 * 3600e3];
const DAILY_GOAL = 20;
type Rec = { box: number; due: number };
type Store = Record<string, Rec>;

const read = (key: string, fallback: any) => { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } };
const write = (key: string, value: any) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const dayKey = () => { const d = new Date(); return `quizme_sr_day_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const when = (ms: number) => { const m = Math.round(ms / 60000); if (m < 1) return "any moment"; if (m < 60) return `${m} min`; const h = Math.round(m / 60); if (h < 24) return `${h} hour${h === 1 ? "" : "s"}`; const d = Math.round(h / 24); return `${d} day${d === 1 ? "" : "s"}`; };

export function SmartReview({ set, onActivity }: { set: StudySet; onActivity?: () => void }) {
  const key = `quizme_sr_${set.id}`;
  const [store, setStore] = useState<Store>(() => read(key, {}));
  const [queue, setQueue] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const [today, setToday] = useState<number>(() => read(dayKey(), 0));
  const [session, setSession] = useState({ got: 0, missed: 0 });
  const byId = useMemo(() => new Map(set.cards.map((card) => [card.id, card])), [set]);

  const buildQueue = (current: Store) => {
    const now = Date.now();
    return set.cards.filter((card) => !current[card.id] || current[card.id].due <= now)
      .sort((a, b) => (current[a.id]?.box ?? -1) - (current[b.id]?.box ?? -1)).map((card) => card.id);
  };
  useEffect(() => { const fresh = read(key, {}); setStore(fresh); setQueue(buildQueue(fresh)); setShown(false); setSession({ got: 0, missed: 0 }); }, [set.id]);

  const card = queue.length ? byId.get(queue[0]) : undefined;
  const answer = (got: boolean) => {
    if (!card) return;
    const prev = store[card.id]?.box ?? 0;
    const box = got ? Math.min(5, prev + 1) : 0;
    const next = { ...store, [card.id]: { box, due: Date.now() + WAIT_MS[box] } };
    setStore(next); write(key, next);
    const count = today + 1; setToday(count); write(dayKey(), count);
    setSession((s) => ({ got: s.got + (got ? 1 : 0), missed: s.missed + (got ? 0 : 1) }));
    setQueue((q) => { const rest = q.slice(1); if (got) return rest; const at = Math.min(3, rest.length); return [...rest.slice(0, at), card.id, ...rest.slice(at)]; });
    setShown(false); onActivity?.();
  };
  const nextDue = Math.min(...set.cards.map((c) => store[c.id]?.due ?? Infinity));
  const mastered = set.cards.filter((c) => (store[c.id]?.box ?? 0) >= 4).length;
  const pct = Math.min(100, Math.round((today / DAILY_GOAL) * 100));

  return (
    <div className="flashcard-area sr-area">
      <div className="sr-stats">
        <span><Target size={14} /> Daily goal {Math.min(today, DAILY_GOAL)}/{DAILY_GOAL}</span>
        <span>{mastered}/{set.cards.length} mastered</span>
        <span>{queue.length} to review</span>
      </div>
      <div className="flash-progress" aria-label={`Daily goal ${pct}%`}><i style={{ width: `${pct}%` }} /></div>
      {card ? (
        <>
          <button className={`flashcard ${shown ? "flipped" : ""}`} onClick={() => setShown(true)} aria-label={shown ? "Answer shown" : "Show answer"}>
            <span className="flash-label">{shown ? "DEFINITION" : "TERM"}</span>
            <span className="flash-content">{shown ? (card.definition || "No definition yet") : card.term}</span>
            {shown && card.example && <span className="flash-example">{card.example}</span>}
            {!shown && <span className="flash-hint"><RotateCcw size={14} /> Think of the answer, then tap to check</span>}
          </button>
          {shown ? (
            <div className="flash-controls sr-controls">
              <button className="btn secondary sr-miss" onClick={() => answer(false)}><X size={16} /> Missed it</button>
              <button className="btn primary" onClick={() => answer(true)}><Check size={16} /> Got it</button>
            </div>
          ) : <p className="muted sr-tip">Cards you miss come back in a few cards. Cards you know come back later and later.</p>}
        </>
      ) : (
        <div className="quiz-result sr-done">
          <div className="result-icon"><Check size={26} /></div>
          <h2>{set.cards.length ? "All caught up!" : "No cards yet"}</h2>
          <p className="muted">{session.got + session.missed ? `This session: ${session.got} got it, ${session.missed} missed. ` : ""}{Number.isFinite(nextDue) ? `Next cards are due in ${when(nextDue - Date.now())}.` : "Add cards to start reviewing."}</p>
        </div>
      )}
    </div>
  );
}
