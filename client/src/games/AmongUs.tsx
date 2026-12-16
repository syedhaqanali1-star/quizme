import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, ListChecks, Pause, Play, Search, Siren, Skull, Vote, X, Zap, Check } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import mapData from "./amongMap.json";

type CommonProps = {
  data: any; question: any; players: any[]; leaderboard: any[]; pin: string; messages?: any[];
  send: (type: string, extra?: any) => void;
};

const MAP_W = mapData.w, MAP_H = mapData.h;
const SPEED = 330;
const VISION = 360;
const STATIONS: Array<{ id: string; room: string; x: number; y: number }> = mapData.stations;
const ROOM_NAMES: Record<string, string> = { quiz: "Quiz Engine", hall: "Main Hall", rewards: "Rewards", players: "Players Room", security: "Security", admin: "Admin", nav: "Navigation", tasks: "Tasks", storage: "Storage", comms: "Communications", launch: "Launch Bay" };

function inPoly(x: number, y: number, poly: number[][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function walkable(x: number, y: number) {
  return (mapData.rects as number[][]).some(([x1, y1, x2, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2) || (mapData.polys as number[][][]).some((poly) => inPoly(x, y, poly));
}
const R = 10;
function canStandLobby(x: number, y: number) {
  const hall = (mapData.polys as number[][][])[0];
  return inPoly(x, y, hall) && inPoly(x + R, y, hall) && inPoly(x - R, y, hall) && inPoly(x, y + R, hall) && inPoly(x, y - R, hall);
}
function canStand(x: number, y: number) {
  return walkable(x, y) && walkable(x + R, y) && walkable(x - R, y) && walkable(x, y + R) && walkable(x, y - R);
}

/* ---- live positions live outside React so 8 updates/sec don't re-render the whole app ---- */
const store = { pos: new Map<string, [number, number]>(), listeners: new Set<() => void>(), tele: { x: mapData.spawn[0], y: mapData.spawn[1], v: 0 } };
const notify = () => store.listeners.forEach((fn) => fn());
export function setAmongPositions(list: Array<[string, number, number]>) { store.pos = new Map(list.map(([id, x, y]) => [id, [x, y] as [number, number]])); notify(); }
export function teleportAmong(x: number, y: number) { store.tele = { x, y, v: store.tele.v + 1 }; notify(); }
function useStore() {
  const [, force] = useState(0);
  useEffect(() => { const fn = () => force((n) => n + 1); store.listeners.add(fn); return () => { store.listeners.delete(fn); }; }, []);
}

const TASK_NAMES: Record<string, [string, string]> = {
  quiz: ["Load the questions", "Check the answer key"], hall: ["Sync the scoreboard", "Wipe the console"], rewards: ["Polish the trophy", "Count the stars"],
  players: ["Check the seats", "Reset the headsets"], security: ["Review the cameras", "Lock the door log"], admin: ["Swipe the card", "Update the roster"],
  nav: ["Chart the course", "Calibrate the globe"], tasks: ["Sort the task cards", "File the worksheets"], storage: ["Stack the crates", "Scan the manifest"],
  comms: ["Tune the antenna", "Decode a message"], launch: ["Fuel the rocket", "Seal the hatch"],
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

function WorldMap({ players, myId, tasks, blocked, send, hostView, lobby, code }: { players: any[]; myId?: string; tasks?: any[]; blocked?: boolean; send: (type: string, extra?: any) => void; hostView?: boolean; lobby?: boolean; code?: string }) {
  const focusHost = Boolean(hostView && lobby);
  const stand = lobby ? canStandLobby : canStand;
  useStore();
  const viewRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 360, h: 420 });
  const start = (() => { const me = players.find((p) => p.id === myId); return me?.x ? [me.x, me.y] : [store.tele.x, store.tele.y]; })();
  const posRef = useRef<[number, number]>([start[0], start[1]]);
  const keys = useRef<Record<string, boolean>>({});
  const joy = useRef<[number, number]>([0, 0]);
  const knob = useRef<HTMLSpanElement | null>(null);
  const lastSent = useRef<[number, number]>([-1, -1]);
  const teleV = useRef(store.tele.v);
  const [, frame] = useState(0);
  const blockedRef = useRef(Boolean(blocked));
  blockedRef.current = Boolean(blocked);

  useEffect(() => {
    const el = viewRef.current; if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (hostView) return;
    const typing = (event: Event) => { const t = event.target as HTMLElement | null; return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA"); };
    const down = (event: KeyboardEvent) => { if (typing(event)) return; const k = event.key.toLowerCase(); if (["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"," "].includes(k)) event.preventDefault(); keys.current[k] = true; };
    const up = (event: KeyboardEvent) => { keys.current[event.key.toLowerCase()] = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (store.tele.v !== teleV.current) { teleV.current = store.tele.v; posRef.current = [store.tele.x, store.tele.y]; lastSent.current = [store.tele.x, store.tele.y]; }
      const k = keys.current;
      let vx = (k.d || k.arrowright ? 1 : 0) - (k.a || k.arrowleft ? 1 : 0) + joy.current[0];
      let vy = (k.s || k.arrowdown ? 1 : 0) - (k.w || k.arrowup ? 1 : 0) + joy.current[1];
      const len = Math.hypot(vx, vy);
      if (len > 1) { vx /= len; vy /= len; }
      if (!blockedRef.current && len > 0.05) {
        const [px, py] = posRef.current;
        const nx = px + vx * SPEED * dt, ny = py + vy * SPEED * dt;
        let x = px, y = py;
        if (stand(nx, py)) x = nx;
        if (stand(x, ny)) y = ny;
        posRef.current = [x, y];
      }
      frame((n) => (n + 1) % 1000000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const timer = setInterval(() => {
      const [x, y] = posRef.current;
      if (blockedRef.current) return;
      if (Math.abs(x - lastSent.current[0]) + Math.abs(y - lastSent.current[1]) > 1) { lastSent.current = [x, y]; send("pos", { x: Math.round(x), y: Math.round(y) }); }
    }, 100);
    return () => { cancelAnimationFrame(raf); clearInterval(timer); window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [hostView, send, stand]);

  const [mx, my] = posRef.current;
  const scale = focusHost ? size.w / 820 : hostView ? size.w / MAP_W : Math.max(size.w / (size.w > 700 ? 1050 : 640), size.w / MAP_W, size.h / MAP_H);
  const worldW = MAP_W * scale, worldH = MAP_H * scale;
  const cx = focusHost ? 880 : mx, cy = focusHost ? 215 : my;
  const tx = hostView && !focusHost ? 0 : Math.min(0, Math.max(size.w - worldW, size.w / 2 - cx * scale));
  const ty = hostView && !focusHost ? 0 : Math.min(0, Math.max(size.h - worldH, size.h / 2 - cy * scale));
  const myTasks = (tasks || []);
  const near = hostView ? null : myTasks.map((task) => ({ task, s: STATIONS.find((s) => s.id === task.id)! })).filter((item) => item.s && !item.task.done && Math.hypot(item.s.x - mx, item.s.y - my) < 80).sort((a, b) => Math.hypot(a.s.x - mx, a.s.y - my) - Math.hypot(b.s.x - mx, b.s.y - my))[0] || null;
  const nearId = near?.task.id;
  const use = useCallback(() => { if (!nearId) return; const [x, y] = posRef.current; send("pos", { x: Math.round(x), y: Math.round(y) }); send("startTask", { station: nearId }); }, [nearId, send]);
  useEffect(() => {
    if (hostView) return;
    const onKey = (event: KeyboardEvent) => { const t = event.target as HTMLElement | null; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return; if (["e", " ", "enter"].includes(event.key.toLowerCase())) use(); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [use, hostView]);

  const joyDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const pad = event.currentTarget; pad.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      joy.current = [Math.abs(dx) < 0.15 ? 0 : dx, Math.abs(dy) < 0.15 ? 0 : dy];
      if (knob.current) knob.current.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`;
    };
    const end = () => { joy.current = [0, 0]; if (knob.current) knob.current.style.transform = "translate(0,0)"; pad.removeEventListener("pointermove", move); pad.removeEventListener("pointerup", end); pad.removeEventListener("pointercancel", end); };
    pad.addEventListener("pointermove", move); pad.addEventListener("pointerup", end); pad.addEventListener("pointercancel", end);
    move(event.nativeEvent);
  };

  const others = players.filter((p) => p.id !== myId).map((p) => { const pos = store.pos.get(p.id); return { p, x: pos ? pos[0] : p.x, y: pos ? pos[1] : p.y }; }).filter((o) => o.x != null && (hostView || lobby || Math.hypot(o.x - mx, o.y - my) <= VISION));
  const me = players.find((p) => p.id === myId);
  return (
    <div className={`am-view ${hostView && !lobby ? "is-host" : ""} ${lobby ? "is-lobby" : ""}`} ref={viewRef} style={hostView && !lobby ? { height: size.w * (MAP_H / MAP_W) } : undefined}>
      <div className="am-world" style={{ width: worldW, height: worldH, transform: `translate(${tx}px, ${ty}px)` }}>
        {lobby && code && <div className="am-board" style={{ left: 880 * scale, top: 98 * scale }}><span>GAME CODE</span><b>{code}</b></div>}
        {!hostView && myTasks.map((task) => { const s = STATIONS.find((item) => item.id === task.id); return s ? <span key={task.id} className={`am-mark ${task.done ? "is-done" : ""} ${task.id === nearId ? "is-near" : ""}`} style={{ left: s.x * scale, top: s.y * scale }} title={taskLabel(task.id)}>{task.done ? <Check size={14} /> : "!"}</span> : null; })}
        {others.map(({ p, x, y }) => <span key={p.id} className={`am-token ${p.alive === false ? "is-ghost" : ""}`} style={{ left: x * scale, top: y * scale }}><GameAvatar player={p} size={30} /><i>{p.nickname}</i></span>)}
        {!hostView && me && <span className={`am-token is-me ${me.alive === false ? "is-ghost" : ""}`} style={{ left: mx * scale, top: my * scale, transition: "none" }}><GameAvatar player={me} size={32} /><i>You</i></span>}
      </div>
      {!hostView && (
        <>
          <div className="am-joy" onPointerDown={joyDown} aria-label="Move"><span ref={knob} /></div>
          {!lobby && <button type="button" className="am-use" disabled={!nearId || blocked} onClick={use}>{nearId ? `Use · ${taskLabel(nearId)}` : "Walk to a !"}</button>}
        </>
      )}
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
      {!meeting && <WorldMap players={players} send={send} hostView />}
      <Feed items={data.amongFeed || []} />
      <div className="qg-roster">
        {leaderboard.map((player: any) => (
          <article key={player.id} className={`qg-roster-card ${player.alive === false ? "is-ghost" : ""}`}>
            <GameAvatar player={player} size={38} />
            <div><b>{player.nickname}</b><small>{player.alive === false ? "Ejected" : player.hasAnswered ? "Doing a task" : "Exploring"}</small></div>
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
  const teammates: string[] = intel?.signal === "teammates" ? intel.names || [] : [];
  const [target, setTarget] = useState<string | null>(null);
  const [toast, setToast] = useState(true);
  const [readyAt, setReadyAt] = useState(0);
  useEffect(() => { if (role) { setToast(true); const t = setTimeout(() => setToast(false), 2000); return () => clearTimeout(t); } }, [role]);

  if (!role) return <section className="qg qg-player qg-center"><div className="qg-spinner" /><h1 className="qg-big">Joining the game…</h1></section>;

  const taskSecs = question?.phaseEndsAt && !paused ? Math.max(0, Math.ceil((question.phaseEndsAt - now) / 1000)) : null;
  const readyIn = Math.max(0, Math.ceil((readyAt - now) / 1000));
  const others = players.filter((player) => player.id !== playerId && player.alive !== false);
  const picked = target && others.some((p) => p.id === target) ? target : null;
  const inMeeting = phase === "talk" || phase === "vote" || phase === "ejection";
  const answering = Boolean(question?.prompt);
  const ghostFrozen = false;
  const answered = Boolean(answer && answer.correct !== undefined);
  const voted = Boolean(me?.hasVoted);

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
          <WorldMap players={players} myId={playerId} tasks={tasks} blocked={paused || ghostFrozen} send={send} />
          <p className="qg-hint qg-center-text">Move with the joystick, or WASD / arrow keys. Walk to a ! and press Use (or E).</p>
          <div className="am-tasklist">
            <h3>Your tasks {!isImposter ? "" : <small>(fake — blend in)</small>}</h3>
            {tasks.map((task) => <button key={task.id} type="button" className={task.done ? "is-done" : ""} disabled>{task.done ? <Check size={14} /> : "!"} {taskLabel(task.id)} <small>{ROOM_NAMES[roomOf(task.id)]}</small></button>)}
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

/* ---------------------------------------------------------------- LOBBY --- */
export function AmongLobbyHost({ players, pin, send }: { players: any[]; pin: string; send: (type: string, extra?: any) => void }) {
  return <WorldMap players={players} send={send} hostView lobby code={pin} />;
}

export function AmongLobbyPlayer({ players, playerId, pin, nickname, send }: { players: any[]; playerId: string; pin: string; nickname: string; send: (type: string, extra?: any) => void }) {
  return (
    <section className="qg qg-player am-lobby">
      <header className="qg-top"><Pill>Game code <b>{pin}</b></Pill><Pill tone="good">{players.length} in the Main Hall</Pill></header>
      <WorldMap players={players} myId={playerId} send={send} lobby code={pin} />
      <div className="am-lobby-note"><b>You're in, {nickname}!</b><span>Walk around while you wait. The host will start the game soon. Need 3 players.</span></div>
    </section>
  );
}
