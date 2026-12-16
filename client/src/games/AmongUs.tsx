import { useEffect, useState } from "react";
import { Eye, ListChecks, Pause, Play, Search, Skull, Zap, X } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, TimerRing, fmt, useNow } from "./shared";

type CommonProps = {
  data: any;
  question: any;
  players: any[];
  leaderboard: any[];
  pin: string;
  messages?: any[];
  send: (type: string, extra?: any) => void;
};

function Meter({ label, icon, done, goal, tone }: { label: string; icon: any; done: number; goal: number; tone: "crew" | "imp" }) {
  const total = Math.max(1, goal || 1);
  const pct = Math.min(100, (done / total) * 100);
  return (
    <div className={`qg-taskbar qg-meter-${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
      <span className="qg-taskbar-label">{icon} {label} <b>{done}/{total}</b></span>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

function Feed({ items }: { items: any[] }) {
  if (!items?.length) return null;
  return (
    <div className="qg-feed" aria-live="polite">
      {[...items].reverse().slice(0, 3).map((item) => <p key={item.id} className={`is-${item.tone}`}>{item.text}</p>)}
    </div>
  );
}

/* ----------------------------------------------------------------- HOST --- */
export function AmongHost({ data, players, leaderboard, pin, send }: CommonProps) {
  const paused = data.status === "paused";
  const phase: string = data.amongPhase || "playing";
  const answered = players.filter((player) => player.hasAnswered).length;
  return (
    <section className="qg qg-host qg-among-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill>{paused ? "Paused" : phase === "roleReveal" ? "Starting…" : "In progress"}</Pill>
        <Pill tone="bad"><Skull size={14} /> {data.impostorsRemaining ?? "–"} imposter{data.impostorsRemaining === 1 ? "" : "s"}</Pill>
        <Pill>{players.length - answered}/{players.length} answering</Pill>
      </header>
      <div className="qg-meters">
        <Meter label="Crew tasks" icon={<ListChecks size={18} />} done={data.tasksDone || 0} goal={data.tasksGoal || 1} tone="crew" />
        <Meter label="Sabotage" icon={<Skull size={18} />} done={data.sabotageDone || 0} goal={data.sabotageGoal || 1} tone="imp" />
      </div>
      {paused && <div className="qg-paused"><Pause size={22} /> Game paused — players are waiting.</div>}
      <p className="qg-hint qg-center-text">Everyone answers at their own pace. Crew wins by filling the task bar. Imposters win by filling the sabotage bar.</p>
      <Feed items={data.amongFeed || []} />
      <div className="qg-roster">
        {leaderboard.map((player: any) => (
          <article key={player.id} className="qg-roster-card">
            <GameAvatar player={player} size={38} />
            <div><b>{player.nickname}</b><small>{player.hasAnswered ? "Answered" : "Thinking…"}</small></div>
            <strong>{fmt(player.score)}⚡</strong>
          </article>
        ))}
      </div>
      <footer className="qg-footer">
        <button className="btn secondary" onClick={() => send(paused ? "resumeAmong" : "pauseAmong")}>{paused ? <><Play size={16} /> Resume game</> : <><Pause size={16} /> Pause game</>}</button>
        <small className="muted">Nobody is ever eliminated.</small>
        <button className="btn secondary" onClick={() => send("endGame")}><X size={16} /> End game</button>
      </footer>
    </section>
  );
}

/* --------------------------------------------------------------- PLAYER --- */
type PlayerProps = CommonProps & {
  answer: any;
  score: number;
  nickname: string;
  playerId: string;
  role: "crewmate" | "imposter" | null;
  intel: any;
  notice: string;
  draft: string;
  setDraft: (value: string) => void;
  onDismissIntel: () => void;
};

export function AmongPlayer({ data, question, players, answer, score, playerId, role, intel, notice, send, onDismissIntel }: PlayerProps) {
  const paused = data.status === "paused";
  const phase: string = data.amongPhase || "playing";
  const now = useNow(250);
  const isImposter = role === "imposter";
  const me = players.find((player) => player.id === playerId);
  const teammates: string[] = intel?.signal === "teammates" ? intel.names || [] : [];
  const [target, setTarget] = useState<string | null>(null);
  const [toast, setToast] = useState(true);
  useEffect(() => { if (role) { setToast(true); const t = setTimeout(() => setToast(false), 2000); return () => clearTimeout(t); } }, [role]);
  useEffect(() => { setTarget(null); }, [question?.prompt]);

  if (!role) return <section className="qg qg-player qg-center"><div className="qg-spinner" /><h1 className="qg-big">Joining the game…</h1></section>;

  const seconds = question?.phaseEndsAt && !paused ? Math.max(0, Math.ceil((question.phaseEndsAt - now) / 1000)) : null;
  const readyIn = Math.max(0, Math.ceil(((answer?.sabotageReadyAt || 0) - now) / 1000));
  const exposedIn = Math.max(0, Math.ceil(((me?.exposedUntil || 0) - now) / 1000));
  const answered = Boolean(answer && answer.correct !== undefined);
  const others = players.filter((player) => player.id !== playerId);
  const actionTarget = target && others.some((player) => player.id === target) ? target : null;

  return (
    <section className="qg qg-player qg-among-player">
      <header className="qg-top">
        <div className={`qg-role-chip ${role}`}>{isImposter ? <Skull size={14} /> : <Eye size={14} />}{isImposter ? "Imposter" : "Crewmate"}</div>
        <Pill tone="gold">⚡ {fmt(score)} power</Pill>
        {seconds != null && <Pill>{seconds}s</Pill>}
      </header>
      {toast && <div className="qg-role-toast" role="status">You are {isImposter ? "an Imposter" : "a Crewmate"}{teammates.length ? ` · with ${teammates.join(", ")}` : ""}</div>}
      <div className="qg-meters">
        <Meter label="Crew tasks" icon={<ListChecks size={14} />} done={data.tasksDone || 0} goal={data.tasksGoal || 1} tone="crew" />
        <Meter label="Sabotage" icon={<Skull size={14} />} done={data.sabotageDone || 0} goal={data.sabotageGoal || 1} tone="imp" />
      </div>
      {teammates.length > 0 && <div className="qg-partner-bar"><Skull size={14} /> Fellow imposter{teammates.length > 1 ? "s" : ""}: <b>{teammates.join(", ")}</b></div>}
      {paused && <div className="qg-paused"><Pause size={20} /> Paused by the host</div>}
      {phase === "roleReveal" || !question?.prompt ? (
        <div className="qg-center"><div className="qg-spinner" /><p className="qg-hint">Get ready…</p></div>
      ) : (
        <>
          <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
          {answered ? (
            <>
              <AnswerGrid choices={question.choices || []} correctIndex={answer.correctIndex} compact />
              <div className={`qg-feedback ${answer.correct ? "is-right" : "is-wrong"}`}>
                {answer.correct ? (answer.task ? "Correct! +1 crew task" : "Correct! +1 power") : answer.timedOut ? "Time's up. −1 power" : "Incorrect. −1 power"}
              </div>
            </>
          ) : (
            <AnswerGrid choices={question.choices || []} disabled={paused} onPick={(choice) => send("answer", { choice })} />
          )}
        </>
      )}
      {notice && <div className="qg-alert is-bad">{notice}</div>}
      {intel && intel.signal !== "teammates" && (
        <div className={`qg-intel signal-${intel.signal}`}><div><span className="eyebrow">INVESTIGATION · {intel.targetName}</span><p>{intel.text}</p></div><button type="button" className="text-button" onClick={onDismissIntel}>Dismiss</button></div>
      )}
      <div className="qg-people">
        <h3>Players <small>pick one to use an ability</small></h3>
        {others.map((player) => {
          const partner = teammates.includes(player.nickname);
          const picked = actionTarget === player.id;
          return (
            <button key={player.id} type="button" className={`qg-person ${picked ? "is-picked" : ""}`} onClick={() => setTarget(picked ? null : player.id)}>
              <GameAvatar player={player} size={32} />
              <span className="qg-person-name">{player.nickname}{partner && <em className="qg-partner">☠ partner</em>}{player.exposedUntil > now && <em>exposed</em>}</span>
            </button>
          );
        })}
        <div className="qg-actions">
          <button type="button" className="btn secondary" disabled={!actionTarget || score < 3 || paused} onClick={() => actionTarget && send("investigate", { targetId: actionTarget })}><Search size={15} /> Investigate · 3⚡</button>
          {isImposter ? (
            <button type="button" className="btn danger" disabled={score < 3 || paused || readyIn > 0 || exposedIn > 0} onClick={() => send("sabotage")}><Zap size={15} /> {exposedIn > 0 ? `Blocked ${exposedIn}s` : readyIn > 0 ? `Recharging ${readyIn}s` : "Sabotage · 3⚡"}</button>
          ) : (
            <button type="button" className="btn danger" disabled={!actionTarget || score < 5 || paused} onClick={() => actionTarget && send("expose", { targetId: actionTarget })}><Eye size={15} /> Expose · 5⚡</button>
          )}
        </div>
      </div>
      <Feed items={data.amongFeed || []} />
    </section>
  );
}

export { TimerRing };
