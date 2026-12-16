import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, RotateCcw, Sparkles, Square } from "lucide-react";
import { Markdown } from "./Markdown";

export const LANGUAGES = [
  { id: "javascript", label: "JavaScript", starter: "// Write your code here\nfunction greet(name) {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet(\"world\"));\n" },
  { id: "python", label: "Python", starter: "# Write your code here\ndef greet(name):\n    return f\"Hello, {name}!\"\n\nprint(greet(\"world\"))\n" },
  { id: "html", label: "HTML / CSS", starter: "<h1>Hello!</h1>\n<p>Edit me and press Run.</p>\n<style>\n  h1 { color: #2563eb; }\n</style>\n" },
  { id: "typescript", label: "TypeScript", starter: "function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n\nconsole.log(greet(\"world\"));\n" },
  { id: "java", label: "Java", starter: "public class Main {\n  public static void main(String[] args) {\n    System.out.println(\"Hello, world!\");\n  }\n}\n" },
  { id: "cpp", label: "C++", starter: "#include <iostream>\n\nint main() {\n  std::cout << \"Hello, world!\" << std::endl;\n  return 0;\n}\n" },
  { id: "sql", label: "SQL", starter: "SELECT name, score\nFROM students\nWHERE score >= 50\nORDER BY score DESC;\n" },
  { id: "other", label: "Other", starter: "" },
];

type Saved = { lang: string; code: string; goal: string };

function runInWorker(code: string, onDone: (lines: string[]) => void): () => void {
  const body = `
    const out = [];
    const fmt = (v) => { try { return typeof v === "string" ? v : JSON.stringify(v, (k, x) => typeof x === "function" ? "[function]" : x) ?? String(v); } catch { return String(v); } };
    const log = (prefix) => (...a) => out.push(prefix + a.map(fmt).join(" "));
    self.console = { log: log(""), info: log(""), warn: log("⚠ "), error: log("✖ ") };
    try { new Function(${JSON.stringify(code)})(); } catch (e) { out.push("✖ " + (e && e.name ? e.name + ": " : "") + (e && e.message ? e.message : e)); }
    postMessage(out);`;
  const url = URL.createObjectURL(new Blob([body], { type: "text/javascript" }));
  const worker = new Worker(url);
  const finish = (lines: string[]) => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); onDone(lines); };
  const timer = setTimeout(() => finish(["✖ Stopped: your code ran for more than 5 seconds. Is there an infinite loop?"]), 5000);
  worker.onmessage = (e) => finish(e.data as string[]);
  worker.onerror = (e) => finish(["✖ " + (e.message || "Your code could not run.")]);
  return () => finish(["Stopped."]);
}

export function CodeLab({ spaceId, busy, feedback, reviewing, onReview }: { spaceId: string; busy: boolean; feedback: string; reviewing: boolean; onReview: (prompt: string) => void }) {
  const key = `quizme_codelab_${spaceId}`;
  const [state, setState] = useState<Saved>(() => {
    try { const raw = JSON.parse(localStorage.getItem(key) || "null"); if (raw?.lang) return raw; } catch { /* ignore */ }
    return { lang: "javascript", code: LANGUAGES[0].starter, goal: "" };
  });
  const [output, setOutput] = useState<string[] | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const stopRef = useRef<null | (() => void)>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const language = LANGUAGES.find((l) => l.id === state.lang) || LANGUAGES[0];
  const canRun = state.lang === "javascript" || state.lang === "html";
  const lines = useMemo(() => Math.max(1, state.code.split("\n").length), [state.code]);

  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* ignore */ } }, [key, state]);
  useEffect(() => () => stopRef.current?.(), []);
  useEffect(() => { const wrap = root.current?.closest(".lrn-lab-wrap"); if ((feedback || reviewing || output || preview !== null) && wrap) wrap.scrollTo({ top: wrap.scrollHeight, behavior: "smooth" }); }, [feedback, reviewing, output, preview]);

  const set = (patch: Partial<Saved>) => setState((s) => ({ ...s, ...patch }));

  function run() {
    stopRef.current?.();
    if (state.lang === "html") { setPreview(state.code); setOutput(null); return; }
    setPreview(null); setRunning(true); setOutput(null);
    stopRef.current = runInWorker(state.code, (out) => { setOutput(out.length ? out : ["(no output. Use console.log to print something)"]); setRunning(false); stopRef.current = null; });
  }

  function review() {
    const fence = "```";
    const ran = output && output.length ? `\n\nWhen I ran it, the output was:\n${fence}\n${output.join("\n").slice(0, 1500)}\n${fence}` : "";
    onReview(`Please review my ${language.label} code.${state.goal.trim() ? `\n\nWhat it should do: ${state.goal.trim().slice(0, 300)}` : ""}\n\n${fence}${state.lang}\n${state.code.slice(0, 6000)}\n${fence}${ran}`);
  }

  return (
    <div className="lab" ref={root}>
      <div className="lab-main">
      <div className="lab-bar">
        <select className="field lab-lang" value={state.lang} aria-label="Language" onChange={(e) => { const next = LANGUAGES.find((l) => l.id === e.target.value)!; const untouched = !state.code.trim() || LANGUAGES.some((l) => l.starter === state.code); set({ lang: next.id, ...(untouched ? { code: next.starter } : {}) }); setOutput(null); setPreview(null); }}>
          {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
        <input className="field lab-goal" value={state.goal} onChange={(e) => set({ goal: e.target.value })} placeholder="What should your code do? (optional)" maxLength={300} />
        <button type="button" className="lrn-icon-btn" title="Reset to starter code" aria-label="Reset code" onClick={() => { if (!state.code.trim() || window.confirm("Replace your code with the starter?")) { set({ code: language.starter }); setOutput(null); setPreview(null); } }}><RotateCcw size={16} /></button>
      </div>
      <div className="lab-editor">
        <div className="lab-gutter" ref={gutter} aria-hidden="true">{Array.from({ length: lines }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
        <textarea className="lab-code" value={state.code} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Code editor" placeholder="Type or paste your code here…"
          onChange={(e) => set({ code: e.target.value })}
          onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
          onKeyDown={(e) => {
            if (e.key === "Tab") { e.preventDefault(); const t = e.currentTarget, s = t.selectionStart, end = t.selectionEnd; const next = t.value.slice(0, s) + "  " + t.value.slice(end); set({ code: next }); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; }); }
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); if (canRun) run(); else review(); }
          }} />
      </div>
      <div className="lab-actions">
        {canRun && (running ? <button type="button" className="btn secondary" onClick={() => stopRef.current?.()}><Square size={15} /> Stop</button> : <button type="button" className="btn secondary" onClick={run} disabled={!state.code.trim()}><Play size={15} /> Run</button>)}
        <button type="button" className="btn primary" onClick={review} disabled={busy || !state.code.trim()}>{reviewing ? <Loader2 size={15} className="lab-spin" /> : <Sparkles size={15} />} Get AI feedback</button>
        <span className="lab-hint">{canRun ? "Ctrl/⌘ + Enter to run" : `Run works for JavaScript and HTML. ${language.label} gets AI feedback only.`}</span>
      </div>
      </div>
      <div className="lab-side">
      {!output && preview === null && !reviewing && !feedback && <div className="lab-empty"><Sparkles size={22} /><b>Your results show up here</b><span>Run your code to see the output, or press “Get AI feedback” for a review from your tutor.</span></div>}
      {(output || preview !== null) && (
        <div className="lab-panel">
          <h4>{preview !== null ? "Preview" : "Output"}</h4>
          {preview !== null ? <iframe className="lab-preview" title="Preview" sandbox="allow-scripts" srcDoc={preview} /> : <pre className="lab-out">{output!.join("\n")}</pre>}
        </div>
      )}
      {(reviewing || feedback) && (
        <div className="lab-panel lab-feedback">
          <h4><Sparkles size={15} /> AI feedback</h4>
          {reviewing ? <div className="lrn-typing"><i /><i /><i /></div> : <Markdown text={feedback} />}
        </div>
      )}
      </div>
    </div>
  );
}
