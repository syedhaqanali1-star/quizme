import { useEffect, useRef, useState } from "react";
import { Eye, ListChecks, Pause, Play, Search, Siren, Skull, Vote, X, Zap, Check } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";

type CommonProps = {
  data: any; question: any; players: any[]; leaderboard: any[]; pin: string; messages?: any[];
  send: (type: string, extra?: any) => void;
};

/* ---- ship layout (percent of the map box) ---- */
const ROOMS: Record<string, { name: string; x: number; y: number; w: number; h: number; adj: string[] }> = {
  engine: { name: "Engine Room", x: 13, y: 18, w: 22, h: 26, adj: ["bridge", "lab"] },
  bridge: { name: "Bridge", x: 50, y: 14, w: 24, h: 20, adj: ["engine", "greenhouse", "hub"] },
  greenhouse: { name: "Greenhouse", x: 87, y: 18, w: 22, h: 26, adj: ["bridge", "comms"] },
  lab: { name: "Lab", x: 14, y: 50, w: 22, h: 20, adj: ["engine", "hub", "generator"] },
  hub: { name: "Meeting Hub", x: 50, y: 50, w: 26, h: 30, adj: ["bridge", "lab", "comms", "cargo", "infirmary"] },
  comms: { name: "Comms", x: 86, y: 50, w: 22, h: 20, adj: ["greenhouse", "hub", "airlock"] },
  generator: { name: "Generator", x: 12, y: 84, w: 22, h: 22, adj: ["lab", "cargo"] },
  cargo: { name: "Cargo Bay", x: 36, y: 85, w: 20, h: 20, adj: ["generator", "hub", "infirmary"] },
  infirmary: { name: "Infirmary", x: 64, y: 85, w: 20, h: 20, adj: ["cargo", "hub", "airlock"] },
  airlock: { name: "Airlock", x: 87, y: 84, w: 22, h: 22, adj: ["infirmary", "comms"] },
};
const SHAPES: Record<string, string> = {
  hub: "polygon(28% 0,72% 0,100% 28%,100% 72%,72% 100%,28% 100%,0 72%,0 28%)",
  engine: "polygon(0 14%,14% 0,100% 0,100% 100%,0 100%)", bridge: "polygon(8% 0,92% 0,100% 30%,100% 100%,0 100%,0 30%)",
  greenhouse: "polygon(0 0,86% 0,100% 14%,100% 100%,0 100%)", lab: "polygon(0 0,100% 0,100% 100%,14% 100%,0 80%)",
  comms: "polygon(0 0,100% 0,100% 80%,86% 100%,0 100%)", generator: "polygon(0 0,100% 0,100% 100%,0 100%,0 0)",
  cargo: "polygon(10% 0,100% 0,100% 100%,0 100%,0 14%)", infirmary: "polygon(0 0,90% 0,100% 14%,100% 100%,0 100%)",
  airlock: "polygon(0 0,100% 0,100% 100%,14% 100%,0 86%)",
};
const TASK_NAMES: Record<string, [string, string]> = {
  engine: ["Align thrusters", "Check fuel lines"], bridge: ["Chart the course", "Calibrate sensors"], greenhouse: ["Water the plants", "Sort the seeds"],
  lab: ["Run a sample", "Clean the beakers"], hub: ["Wipe the console", "Sync the logs"], comms: ["Tune the antenna", "Decode a message"],
  generator: ["Reroute power", "Reset the breaker"], cargo: ["Stack the crates", "Scan the manifest"], infirmary: ["Restock supplies", "Run a scan"], airlock: ["Seal the hatch", "Test the pressure"],
};
const taskLabel = (id: string) => { const [room, n] = id.split(":"); return TASK_NAMES[room]?.[Number(n)] || id; };
const roomOf = (id: string) => id.split(":")[0];

function Meter({ label, icon, done, goal, tone }: { label: string; icon: any; done: number; goal: number; tone: "crew" | "imp" }) {
  const total = Math.max(1, goal || 1);
  return (
    <div className={`qg-taskbar qg-meter-${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
      <span className="qg-taskbar-label">{icon} {label} <b>{done}/{total}</b></span>
      <i style={{ width: `${Math.min(100, (done / total) * 100)}%` }} />
    </div>
  );
}

function Feed({ items }: { items: any[] }) {
  if (!items?.length) return null;
  return <div className="qg-feed" aria-live="polite">{[...items].reverse().slice(0, 2).map((item) => <p key={item.id} className={`is-${item.tone}`}>{item.text}</p>)}</div>;
}

function ShipMap({ players, myId, myRoom, tasks, showAll, onRoom, onStation }: { players: any[]; myId?: string; myRoom?: string; tasks?: any[]; showAll?: boolean; onRoom?: (id: string) => void; onStation?: (id: string) => void }) {
  const lines: any[] = [];
  Object.entries(ROOMS).forEach(([id, room]) => room.adj.forEach((other) => { if (id < other) lines.push([room, ROOMS[other], id + other]); }));
  return (
    <div className="am-map">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {lines.map(([a, b, key]) => <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)}
      </svg>
      {Object.entries(ROOMS).map(([id, room]) => {
        const here = players.filter((player) => (player.roomId || "hub") === id && (showAll || player.id === myId || id === myRoom));
        const stations = (tasks || []).filter((task) => roomOf(task.id) === id);
        return (
          <div key={id} className={`am-room ${myRoom === id ? "is-here" : ""}`} style={{ left: `${room.x - room.w / 2}%`, top: `${room.y - room.h / 2}%`, width: `${room.w}%`, height: `${room.h}%` }}>
            <div className="am-shape" style={{ clipPath: SHAPES[id] }} />
            <button type="button" className="am-room-hit" disabled={!onRoom} onClick={() => onRoom?.(id)} aria-label={`Go to ${room.name}`} />
            <span className="am-room-name">{room.name}</span>
            <div className="am-stations">
              {stations.map((task) => (
                <button key={task.id} type="button" className={`am-station ${task.done ? "is-done" : ""}`} disabled={task.done || !onStation} title={taskLabel(task.id)} onClick={() => onStation?.(task.id)}>{task.done ? <Check size={12} /> : "!"}</button>
              ))}
            </div>
            <div className="am-tokens">
              {here.slice(0, 8).map((player) => <span key={player.id} className={`am-token ${player.id === myId ? "is-me" : ""} ${player.alive === false ? "is-ghost" : ""}`} title={player.nickname}><GameAvatar player={player} size={22} /></span>)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ChatLog({ messages }: { messages: any[] }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  return (
    <div className="qg-chat-log" aria-live="polite">
      {messages.length ? messages.map((m) => <p key={m.id}><b>{m.nickname}</b> {m.text}</p>) : <p className="muted">Nobody has said anything yet.</p>}
      <div ref={endRef} />
    </div>
  );
}

function Ejection({ data }: { data: any }) {
  const e = data.lastEjection || {};
  const ejected = e.ejected;
  return (
    <section className={`qg-eject ${ejected?.role === "imposter" ? "is-imposter" : ""}`}>
      <span className="eyebrow">VOTE RESULT</span>
      <h2>{ejected ? `${ejected.nickname} was ejected` : e.tied ? "It's a tie — no one was ejected" : "No one was ejected"}</h2>
      {ejected && <p className="qg-eject-role">{ejected.role === "imposter" ? "☠ They were an Imposter" : "✦ They were a Crewmate"}</p>}
      {(e.tally?.length > 0 || e.skips > 0) && <div className="qg-tally">{(e.tally || []).map((t: any) => <span key={t.id}>{t.nickname}<b>{t.votes}</b></span>)}{e.skips > 0 && <span>Skipped<b>{e.skips}</b></span>}</div>}
      <strong>{e.impostorsRemaining ?? data.impostorsRemaining} imposter{(e.impostorsRemaining ?? data.impostorsRemaining) === 1 ? "" : "s"} remain</strong>
    </section>
  );
}

function useSecs(endsAt?: number | null, paused?: boolean) {
  const now = useNow(250);
  if (paused || !endsAt) return null;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/* ----------------------------------------------------------------- HOST --- */
export function AmongHost({ data, players, leaderboard, pin, send }: CommonProps) {
  const paused = data.status === "paused";
  const phase: string = data.amongPhase || "playing";
  const secs = useSecs(data.phaseEndsAt, paused);
  const meeting = phase === "talk" || phase === "vote" || phase === "ejection";
  return (
    <section className="qg qg-host qg-among-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill>{paused ? "Paused" : phase === "talk" ? "Meeting · discussion" : phase === "vote" ? "Meeting · voting" : phase === "ejection" ? "Vote result" : "In progress"}</Pill>
        <Pill tone="bad"><Skull size={14} /> {data.impostorsRemaining ?? "–"} imposter{data.impostorsRemaining === 1 ? "" : "s"} left</Pill>
        <Pill><Siren size={14} /> {data.meetingsRemaining ?? 3} meetings left</Pill>
        {secs != null && meeting && <Pill tone="good"><b>{secs}s</b></Pill>}
      </header>
      <div className="qg-meters">
        <Meter label="Crew tasks" icon={<ListChecks size={18} />} done={data.tasksDone || 0} goal={data.tasksGoal || 1} tone="crew" />
        <Meter label="Sabotage" icon={<Skull size={18} />} done={data.sabotageDone || 0} goal={data.sabotageGoal || 1} tone="imp" />
      </div>
      {paused && <div className="qg-paused"><Pause size={22} /> Game paused — players are waiting.</div>}
      {phase === "talk" && <div className="qg-meeting"><div className="qg-meeting-head"><Siren size={20} /><div><span className="eyebrow">EMERGENCY MEETING</span><h2>Called by {data.meetingCallBy}</h2></div></div><ChatLog messages={data.meetingMessages || []} /></div>}
      {phase === "vote" && <div className="qg-meeting"><div className="qg-meeting-head"><Vote size={20} /><div><span className="eyebrow">VOTING</span><h2>{data.votesCast || 0}/{data.eligibleVoters || 0} votes cast</h2></div></div></div>}
      {phase === "ejection" && <Ejection data={data} />}
      {!meeting && <ShipMap players={players} showAll />}
      <Feed items={data.amongFeed || []} />
      <div className="qg-roster">
        {leaderboard.map((player: any) => (
          <article key={player.id} className={`qg-roster-card ${player.alive === false ? "is-ghost" : ""}`}>
            <GameAvatar player={player} size={38} />
            <div><b>{player.nickname}</b><small>{player.alive === false ? "Ejected" : ROOMS[players.find((p) => p.id === player.id)?.roomId || "hub"]?.name}</small></div>
            <strong>{fmt(player.score)}⚡</strong>
          </article>
        ))}
      </div>
      <footer className="qg-footer">
        <button className="btn secondary" onClick={() => send(paused ? "resumeAmong" : "pauseAmong")}>{paused ? <><Play size={16} /> Resume game</> : <><Pause size={16} /> Pause game</>}</button>
        <small className="muted">Tasks need a correct answer. Meetings cost 5⚡.</small>
        <button className="btn secondary" onClick={() => send("endGame")}><X size={16} /> End game</button>
      </footer>
    </section>
  );
}

/* --------------------------------------------------------------- PLAYER --- */
type PlayerProps = CommonProps & {
  answer: any; score: number; nickname: string; playerId: string; role: "crewmate" | "imposter" | null;
  intel: any; notice: string; draft: string; setDraft: (value: string) => void; onDismissIntel: () => void; tasks: any[];
};

export function AmongPlayer({ data, question, players, answer, score, playerId, role, intel, notice, draft, setDraft, send, onDismissIntel, tasks }: PlayerProps) {
  const paused = data.status === "paused";
  const phase: string = data.amongPhase || "playing";
  const now = useNow(250);
  const secs = useSecs(data.phaseEndsAt, paused);
  const isImposter = role === "imposter";
  const me = players.find((player) => player.id === playerId);
  const ghost = me?.alive === false;
  const myRoom = me?.roomId || "hub";
  const teammates: string[] = intel?.signal === "teammates" ? intel.names || [] : [];
  const [target, setTarget] = useState<string | null>(null);
  const [toast, setToast] = useState(true);
  const [hint, setHint] = useState("");
  const [readyAt, setReadyAt] = useState(0);
  useEffect(() => { if (role) { setToast(true); const t = setTimeout(() => setToast(false), 2000); return () => clearTimeout(t); } }, [role]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(""), 2200); return () => clearTimeout(t); }, [hint]);

  if (!role) return <section className="qg qg-player qg-center"><div className="qg-spinner" /><h1 className="qg-big">Joining the game…</h1></section>;

  const taskSecs = question?.phaseEndsAt && !paused ? Math.max(0, Math.ceil((question.phaseEndsAt - now) / 1000)) : null;
  const readyIn = Math.max(0, Math.ceil((readyAt - now) / 1000));
  const others = players.filter((player) => player.id !== playerId && player.alive !== false);
  const picked = target && others.some((p) => p.id === target) ? target : null;
  const inMeeting = phase === "talk" || phase === "vote" || phase === "ejection";
  const answering = Boolean(question?.prompt);
  const answered = Boolean(answer && answer.correct !== undefined);
  const voted = Boolean(me?.hasVoted);

  const onStation = (id: string) => {
    if (paused) return;
    if (roomOf(id) !== myRoom) return setHint(`Walk to ${ROOMS[roomOf(id)].name} first`);
    send("startTask", { station: id });
  };

  return (
    <section className={`qg qg-player qg-among-player ${ghost ? "is-ghost-view" : ""}`}>
      <header className="qg-top">
        <div className={`qg-role-chip ${role}`}>{isImposter ? <Skull size={14} /> : <Eye size={14} />}{isImposter ? "Imposter" : "Crewmate"}{ghost && " · Ejected"}</div>
        <Pill tone="gold">⚡ {fmt(score)}</Pill>
        {(inMeeting ? secs : taskSecs) != null && <Pill>{inMeeting ? secs : taskSecs}s</Pill>}
      </header>
      {toast && <div className="qg-role-toast" role="status">You are {isImposter ? "an Imposter" : "a Crewmate"}{teammates.length ? ` · with ${teammates.join(", ")}` : ""}</div>}
      <div className="qg-meters">
        <Meter label="Crew tasks" icon={<ListChecks size={14} />} done={data.tasksDone || 0} goal={data.tasksGoal || 1} tone="crew" />
        <Meter label="Sabotage" icon={<Skull size={14} />} done={data.sabotageDone || 0} goal={data.sabotageGoal || 1} tone="imp" />
      </div>
      {teammates.length > 0 && <div className="qg-partner-bar"><Skull size={14} /> Fellow imposter{teammates.length > 1 ? "s" : ""}: <b>{teammates.join(", ")}</b></div>}
      {paused && <div className="qg-paused"><Pause size={20} /> Paused by the host</div>}

      {phase === "talk" && (
        <div className="qg-meeting">
          <div className="qg-meeting-head"><Siren size={20} /><div><span className="eyebrow">EMERGENCY MEETING</span><h2>Called by {data.meetingCallBy}</h2></div></div>
          <ChatLog messages={data.meetingMessages || []} />
          {ghost ? <p className="qg-hint">Ejected players can listen but not talk.</p> : (
            <form className="qg-chat-form" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { send("amongChat", { text: draft.trim() }); setDraft(""); } }}>
              <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={240} placeholder="Say what you noticed…" aria-label="Meeting message" />
              <button className="btn primary" disabled={!draft.trim()}>Send</button>
            </form>
          )}
          <p className="qg-hint">Voting starts when the timer ends.</p>
        </div>
      )}
      {phase === "vote" && (
        <div className="qg-meeting">
          <div className="qg-meeting-head"><Vote size={20} /><div><span className="eyebrow">VOTING</span><h2>Who should be ejected?</h2></div></div>
          {ghost ? <p className="qg-hint">Ejected players can't vote.</p> : (
            <>
              <div className="qg-vote-grid">
                {others.map((player) => (
                  <button key={player.id} type="button" className="qg-vote-card" disabled={voted || paused} onClick={() => send("amongVote", { targetId: player.id })}>
                    <GameAvatar player={player} size={44} /><b>{player.nickname}</b>{teammates.includes(player.nickname) && <small>☠ partner</small>}
                  </button>
                ))}
              </div>
              <button type="button" className="btn secondary" disabled={voted || paused} onClick={() => send("amongVote", { targetId: null })}>Skip vote</button>
              {voted && <p className="qg-feedback is-right">Vote submitted!</p>}
            </>
          )}
        </div>
      )}
      {phase === "ejection" && <Ejection data={data} />}

      {!inMeeting && answering && (
        <div className="am-task">
          <span className="eyebrow">TASK · {question.station ? taskLabel(question.station) : ""}</span>
          <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
          {answered ? (
            <>
              <AnswerGrid choices={question.choices || []} correctIndex={answer.correctIndex} compact />
              <div className={`qg-feedback ${answer.correct ? "is-right" : "is-wrong"}`}>{answer.correct ? (answer.task ? "Task complete! +1 crew task" : "Task complete! +1 power") : answer.timedOut ? "Time's up — try the task again. −1 power" : "Wrong — try the task again. −1 power"}</div>
            </>
          ) : <AnswerGrid choices={question.choices || []} disabled={paused} onPick={(choice) => send("answer", { choice })} />}
        </div>
      )}

      {!inMeeting && !answering && (
        <>
          <ShipMap players={players} myId={playerId} myRoom={myRoom} tasks={tasks} onRoom={(id) => !paused && send("move", { to: id })} onStation={onStation} />
          <p className="qg-hint qg-center-text">{hint || `You are in ${ROOMS[myRoom]?.name}. Tap a room to walk there, tap ! to do a task.`}</p>
          <div className="am-tasklist">
            <h3>Your tasks {!isImposter ? "" : <small>(fake — blend in)</small>}</h3>
            {tasks.map((task) => <button key={task.id} type="button" className={task.done ? "is-done" : ""} disabled={task.done} onClick={() => onStation(task.id)}>{task.done ? <Check size={14} /> : "!"} {taskLabel(task.id)} <small>{ROOMS[roomOf(task.id)].name}</small></button>)}
          </div>
        </>
      )}

      {notice && <div className="qg-alert is-bad">{notice}</div>}
      {intel && intel.signal !== "teammates" && (
        <div className={`qg-intel signal-${intel.signal}`}><div><span className="eyebrow">INVESTIGATION · {intel.targetName}</span><p>{intel.text}</p></div><button type="button" className="text-button" onClick={onDismissIntel}>Dismiss</button></div>
      )}

      {!inMeeting && !answering && !ghost && (
        <div className="qg-people">
          <h3>Players <small>pick one to investigate</small></h3>
          <div className="am-pick">
            {others.map((player) => (
              <button key={player.id} type="button" className={`qg-person ${picked === player.id ? "is-picked" : ""}`} onClick={() => setTarget(picked === player.id ? null : player.id)}>
                <GameAvatar player={player} size={28} /><span className="qg-person-name">{player.nickname}{teammates.includes(player.nickname) && <em className="qg-partner">☠</em>}</span>
              </button>
            ))}
          </div>
          <div className="qg-actions">
            <button type="button" className="btn secondary" disabled={!picked || score < 3 || paused} onClick={() => picked && send("investigate", { targetId: picked })}><Search size={15} /> Investigate · 3⚡</button>
            <button type="button" className="btn secondary" disabled={score < 5 || (data.meetingsUsed || 0) >= 3 || paused} onClick={() => send("callMeeting")}><Siren size={15} /> Meeting · 5⚡ <small>({data.meetingsRemaining ?? 3} left)</small></button>
            {isImposter && <button type="button" className="btn danger" disabled={score < 3 || paused || readyIn > 0} onClick={() => { setReadyAt(Date.now() + 8000); send("sabotage"); }}><Zap size={15} /> {readyIn > 0 ? `Recharging ${readyIn}s` : "Sabotage · 3⚡"}</button>}
          </div>
        </div>
      )}
      <Feed items={data.amongFeed || []} />
    </section>
  );
}
