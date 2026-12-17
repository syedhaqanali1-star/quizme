import { useEffect, useRef, useState } from "react";
import { Check, Eye, Flag, Lightbulb, Loader2, Plus, Sparkles, Trophy, X } from "lucide-react";
import { Markdown } from "./Markdown";
import { askTutor } from "../services/api";

type Problem = { title: string; problem: string; hint?: string };
type StepVerdict = { ok: boolean; note: string };
type Result = { steps: StepVerdict[]; answerCorrect: boolean; correctAnswer: string; summary: string; nextStep: string };
type Saved = { level?: string; problem?: Problem | null; steps: string[]; answer: string; result?: Result | null; solution?: string; hintShown?: boolean };

export type Kind = "math" | "science" | "language" | "writing" | "other";
export function subjectKind(topic: string): Kind {
  const t = topic.toLowerCase();
  if (/\b(physics|chemistry|science|biology|bio|geology|astronomy|anatomy|environment)\b/.test(t)) return "science";
  if (/\b(math|maths|algebra|geometry|calculus|trig|trigonometry|statistics|arithmetic|fractions?|equations?|accounting|economics)\b/.test(t)) return "math";
  if (/\b(spanish|french|german|arabic|urdu|hindi|chinese|mandarin|japanese|korean|italian|portuguese|russian|turkish|latin|language|vocabulary|grammar)\b/.test(t)) return "language";
  if (/\b(english|writing|essay|literature|poetry|story|reading|journalism)\b/.test(t)) return "writing";
  return "other";
}
const ACCENTS = ["é", "è", "à", "ç", "ñ", "ü", "ö", "ä", "ß", "¿", "¡", "î", "ô", "œ"];
const PLACEHOLDER: Record<Kind, [string, string]> = { math: ["Step 1: your first move…", "Step"], science: ["Step 1: your first move…", "Step"], language: ["Write your first line…", "Line"], writing: ["Write your first line…", "Line"], other: ["Write your first line…", "Line"] };
const LEVELS = ["Easy", "Medium", "Hard"];
const SYMBOLS = ["²", "³", "√", "×", "÷", "±", "π", "≤", "≥", "≠", "≈", "°", "∞", "∑", "∫", "Δ", "θ", "½"];

function parseJson(text: string): any {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("bad");
  return JSON.parse(text.slice(a, b + 1));
}

export function SolveLab({ spaceId, topic, age }: { spaceId: string; topic: string; age?: number }) {
  const key = `quizme_solvelab_${spaceId}`;
  const kind = subjectKind(topic);
  const [state, setState] = useState<Saved>(() => {
    try { const raw = JSON.parse(localStorage.getItem(key) || "null"); if (raw && Array.isArray(raw.steps)) return raw; } catch { /* ignore */ }
    return { steps: [""], answer: "" };
  });
  const [working, setWorking] = useState<"problem" | "check" | "solution" | null>(null);
  const [problem, setProblem] = useState("");
  const focused = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* ignore */ } }, [key, state]);
  const set = (patch: Partial<Saved>) => setState((s) => ({ ...s, ...patch }));
  const setStep = (i: number, value: string) => setState((s) => ({ ...s, steps: s.steps.map((x, k) => (k === i ? value : x)), result: s.result ? { ...s.result } : s.result }));

  function insertSymbol(sym: string) {
    const el = focused.current;
    if (!el) { const last = state.steps.length - 1; setStep(last, state.steps[last] + sym); return; }
    const start = el.selectionStart ?? el.value.length, end = el.selectionEnd ?? start;
    const next = el.value.slice(0, start) + sym + el.value.slice(end);
    if (el.dataset.step != null) setStep(Number(el.dataset.step), next); else set({ answer: next });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + sym.length, start + sym.length); });
  }

  async function newProblem() {
    if (working) return;
    setWorking("problem"); setProblem("");
    try {
      const level = state.level || "Easy";
      const result = await askTutor({ message: `Create a ${level} practice problem about "${topic}" for a learner${age ? ` aged ${age}` : ""}. Make it different from any problem you gave before.`, history: [], context: { topic, age, mode: "problem" } });
      const data = parseJson(result.answer);
      if (!data.title || !data.problem) throw new Error("bad");
      set({ problem: { title: String(data.title).slice(0, 100), problem: String(data.problem).slice(0, 1200), hint: data.hint ? String(data.hint).slice(0, 400) : "" }, steps: [""], answer: "", result: null, solution: "", hintShown: false });
    } catch { setProblem("Couldn't create a problem. Please try again."); }
    setWorking(null);
  }

  const cleanSteps = state.steps.map((x) => x.trim()).filter(Boolean);
  const workText = `${state.problem ? `Problem: ${state.problem.problem}\n\n` : ""}Student's working:\n${cleanSteps.map((x, i) => `${i + 1}. ${x}`).join("\n") || "(no steps written)"}\n\nStudent's final answer: ${state.answer.trim() || "(none)"}`;

  async function checkWork() {
    if (!state.problem || working) return;
    setWorking("check"); setProblem("");
    try {
      const result = await askTutor({ message: workText, history: [], context: { topic, age, mode: "checkwork" } });
      const data = parseJson(result.answer);
      const list = Array.isArray(data.steps) ? data.steps : [];
      const steps: StepVerdict[] = cleanSteps.map((_, i) => ({ ok: Boolean(list[i]?.ok), note: String(list[i]?.note || "").slice(0, 300) }));
      set({ result: { steps, answerCorrect: Boolean(data.answerCorrect), correctAnswer: String(data.correctAnswer || "").slice(0, 200), summary: String(data.summary || "").slice(0, 400), nextStep: String(data.nextStep || "").slice(0, 300) } });
    } catch { setProblem("Couldn't check your work. Please try again."); }
    setWorking(null);
    setTimeout(() => { if (window.innerWidth < 1000) root.current?.querySelector(".lab-challenge")?.scrollIntoView({ behavior: "smooth", block: "start" }); }, 150);
  }

  async function showSolution() {
    if (!state.problem || working) return;
    if (!state.solution && !window.confirm("Show the full worked solution? Try your own steps first!")) return;
    setWorking("solution"); setProblem("");
    try {
      const result = await askTutor({ message: `Solve this problem step by step:\n${state.problem.problem}`, history: [], context: { topic, age, mode: "solution" } });
      set({ solution: result.answer });
    } catch { setProblem("Couldn't load the solution. Please try again."); }
    setWorking(null);
  }

  const r = state.result;
  const stepsOk = r ? r.steps.filter((s) => s.ok).length : 0;
  const perfect = Boolean(r && r.answerCorrect && stepsOk === r.steps.length);

  return (
    <div className="lab sl" ref={root}>
      <div className="lab-side">
        <div className={`lab-panel lab-challenge ${perfect ? "is-done" : ""}`}>
          <div className="lab-challenge-head">
            <h4><Flag size={15} /> {state.problem ? "Your problem" : "Practice problem"}</h4>
            <select className="field lab-level" aria-label="Difficulty" value={state.level || "Easy"} onChange={(e) => set({ level: e.target.value })}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select>
          </div>
          {state.problem ? (
            <>
              <h3 className="lab-ch-title">{state.problem.title}</h3>
              <p className="sl-problem">{state.problem.problem}</p>
              {state.problem.hint && (state.hintShown
                ? <p className="sl-hint"><Lightbulb size={14} /> {state.problem.hint}</p>
                : <button type="button" className="btn secondary sl-hintbtn" onClick={() => set({ hintShown: true })}><Lightbulb size={15} /> Show a hint</button>)}
              {r && (
                <div className={`lab-score ${perfect ? "is-done" : ""}`}>
                  {perfect ? <><Trophy size={16} /> Perfect! Every step and the answer are right.</> : <>{r.answerCorrect ? "Answer correct" : "Answer not right yet"} · {stepsOk} of {r.steps.length} steps good</>}
                  {r.summary && <p>{r.summary}</p>}
                  {!r.answerCorrect && r.correctAnswer && <p>Correct answer: <b>{r.correctAnswer}</b></p>}
                  {r.nextStep && <p>Next: {r.nextStep}</p>}
                </div>
              )}
            </>
          ) : <p className="lab-ch-desc">Pick a difficulty and your tutor will set a problem on “{topic}”. Write your answer one step or line at a time, then press “Check my work” and the tutor marks every step.</p>}
          {problem && <p className="lab-problem" role="alert">{problem}</p>}
          <button type="button" className="btn secondary lab-new" onClick={newProblem} disabled={Boolean(working)}>{working === "problem" ? <Loader2 size={15} className="lab-spin" /> : <Sparkles size={15} />} {state.problem ? "New problem" : "Give me a problem"}</button>
        </div>
      </div>
      <div className="lab-main">
        <div className="lab-panel sl-work">
          <h4>{kind === "math" || kind === "science" ? "Show your work" : "Your answer"}</h4>
          <div className="sl-symbols" role="toolbar" aria-label="Symbols" hidden={kind === "writing" || kind === "other"}>
            {(kind === "language" ? ACCENTS : kind === "math" || kind === "science" ? SYMBOLS : []).map((sym) => <button key={sym} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insertSymbol(sym)}>{sym}</button>)}
          </div>
          <ol className="sl-steps">
            {state.steps.map((step, i) => {
              const v = r && step.trim() ? r.steps[state.steps.slice(0, i).filter((x) => x.trim()).length] : null;
              return (
                <li key={i} className={v ? (v.ok ? "is-met" : "is-miss") : ""}>
                  <span className="sl-num">{v ? (v.ok ? <Check size={13} /> : <X size={13} />) : i + 1}</span>
                  <div>
                    <textarea data-step={i} rows={1} className="field sl-step" value={step} placeholder={i === 0 ? PLACEHOLDER[kind][0] : `${PLACEHOLDER[kind][1]} ${i + 1}…`} aria-label={`${PLACEHOLDER[kind][1]} ${i + 1}`}
                      onFocus={(e) => { focused.current = e.currentTarget; }}
                      onChange={(e) => { setStep(i, e.target.value); e.currentTarget.style.height = "auto"; e.currentTarget.style.height = e.currentTarget.scrollHeight + "px"; }}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (step.trim()) { setState((s) => ({ ...s, steps: [...s.steps.slice(0, i + 1), "", ...s.steps.slice(i + 1)] })); setTimeout(() => (root.current?.querySelectorAll<HTMLTextAreaElement>(".sl-step")[i + 1])?.focus(), 0); } } else if (e.key === "Backspace" && !step && state.steps.length > 1) { e.preventDefault(); setState((s) => ({ ...s, steps: s.steps.filter((_, k) => k !== i) })); setTimeout(() => (root.current?.querySelectorAll<HTMLTextAreaElement>(".sl-step")[Math.max(0, i - 1)])?.focus(), 0); } }} />
                    {v?.note && <small>{v.note}</small>}
                  </div>
                </li>
              );
            })}
          </ol>
          <button type="button" className="btn secondary sl-add" onClick={() => set({ steps: [...state.steps, ""] })}><Plus size={14} /> Add {PLACEHOLDER[kind][1].toLowerCase()}</button>
          <label className="sl-answer">{kind === "math" || kind === "science" ? "Final answer" : "Final answer or summary"}
            <input className="field" value={state.answer} placeholder={kind === "math" || kind === "science" ? "e.g. x = 6" : "Your final answer"} data-answer onFocus={(e) => { focused.current = e.currentTarget; }} onChange={(e) => set({ answer: e.target.value })} />
          </label>
        </div>
        <div className="lab-actions">
          <button type="button" className="btn primary" onClick={checkWork} disabled={Boolean(working) || !state.problem || (!cleanSteps.length && !state.answer.trim())} title={state.problem ? "" : "Get a problem first"}>{working === "check" ? <Loader2 size={15} className="lab-spin" /> : <Check size={15} />} Check my work</button>
          <button type="button" className="btn secondary" onClick={showSolution} disabled={Boolean(working) || !state.problem}>{working === "solution" ? <Loader2 size={15} className="lab-spin" /> : <Eye size={15} />} Show solution</button>
        </div>
        {!state.problem && <p className="lab-hint">Get a problem first, then write your steps and check them.</p>}
        {state.solution && <div className="lab-panel"><h4>Worked solution</h4><Markdown text={state.solution} /></div>}
      </div>
    </div>
  );
}
