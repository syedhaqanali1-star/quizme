import { Cog, DoorClosed, DoorOpen, Flame, Lock, Monitor, Rocket, Timer, Trophy, Zap } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import { useGmState, msUntil, GmState } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};

const ICONS = [DoorClosed, Zap, Cog, Monitor, Rocket];
const clock = (ms: number) => { const total = Math.ceil(ms / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };
const code = (room: number) => [0, 1, 2, 3].map((i) => (room * 7 + i * 3 + 2 + room * i) % 10);

function Clock({ st }: { st: GmState }) {
  useNow(250);
  const ms = msUntil(st, st.endsAt);
  return <span className={`er-clock ${ms < 60000 ? "is-low" : ""}`}><Timer size={16} /> {clock(ms)}</span>;
}

function Scene({ st, compact }: { st: GmState | null; compact?: boolean }) {
  if (!st) return <div className="er-scene is-empty">Sealing the station…</div>;
  const idx: number = st.roomIdx;
  const done = idx >= 5;
  const room = Math.min(idx, 4);
  const need = st.need[room];
  const ratio = done ? 1 : Math.min(1, st.progress / need);
  const shown = done ? 4 : Math.floor(ratio * 4);
  const Icon = ICONS[room];
  return (
    <div className={`er-scene ${compact ? "is-compact" : ""}`}>
      {st.alarmAt > 0 && <i key={st.alarmAt} className="er-alarm" />}
      <div className="er-strip">
        {st.rooms.map((name: string, i: number) => {
          const RoomIcon = ICONS[i];
          return <div key={name} className={`er-chip ${i < idx ? "is-done" : i === idx ? "is-now" : ""}`}>{i < idx ? <DoorOpen size={compact ? 14 : 18} /> : <RoomIcon size={compact ? 14 : 18} />}{!compact && <span>{name}</span>}</div>;
        })}
      </div>
      <div className="er-door-wrap">
        <div key={`door-${idx}`} className={`er-door ${st.doorAt && idx > 0 ? "is-new" : ""}`}>
          <i className="er-panel is-l" /><i className="er-panel is-r" />
          <span className="er-door-icon"><Icon size={compact ? 26 : 46} /></span>
        </div>
        <div className="er-lock">
          <div className="er-room-name"><Lock size={14} /> {done ? "ALL DOORS OPEN" : st.rooms[room].toUpperCase()}</div>
          <div className="er-digits">{code(room).map((digit, i) => <b key={i} className={i < shown ? "is-on" : ""}>{i < shown ? digit : "•"}</b>)}</div>
          <div className="er-progress"><i style={{ width: `${ratio * 100}%` }} /><span>{done ? "Escaped!" : `${Math.floor(st.progress)} / ${need}`}</span></div>
        </div>
      </div>
      <div className="er-timerow"><Clock st={st} /></div>
    </div>
  );
}

export function EscapeHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  const board: any[] = (st?.board as any[]) || [];
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <section className="qg qg-host er-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Lock size={14} /> Escape Room</Pill>
        <Pill>{players.length} escapees</Pill>
      </header>
      <div className="td-layout">
        <div className="td-main"><Scene st={st} /></div>
        <aside className="td-side">
          <div className="qg-panel">
            <h2><Trophy size={18} /> Top contributors</h2>
            {board.length ? board.map((player: any, index: number) => (
              <div className="qg-gold-row" key={player.id}>
                <b className="qg-rank">{index + 1}</b>
                <GameAvatar player={player} size={30} />
                <div className="qg-gold-bar"><span className="qg-gold-name">{player.nickname}{(player.streak || 0) >= 3 && <em><Flame size={12} /> {player.streak}</em>}</span><i style={{ width: `${Math.max(3, ((player.dmg || 0) / top) * 100)}%` }} /></div>
                <strong>{fmt(player.dmg)}</strong>
              </div>
            )) : <p className="muted">Correct answers feed the lock — contributors show up here.</p>}
          </div>
          <div className="qg-panel qg-feed"><h2>Mission log</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Doors and alarms show up here.</p>}</div>
        </aside>
      </div>
      <p className="qg-hint">Every correct answer feeds the current lock. A wrong answer trips the alarm and undoes some progress. Open all 5 doors before the clock runs out!</p>
    </section>
  );
}

export function EscapePlayer({ question, answer, send }: Props) {
  const st = useGmState();
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  const streak = feedback?.streak ?? question?.streak ?? 0;
  return (
    <section className="qg qg-player er-player">
      <header className="qg-top">
        <Pill tone="gold"><Lock size={14} /> Escape Room</Pill>
        {st && <Pill tone={msUntil(st, st.endsAt) < 60000 ? "bad" : "neutral"}><Timer size={14} /> <Clock2 st={st} /></Pill>}
        {streak >= 2 && <Pill tone="good"><Flame size={14} /> {streak}</Pill>}
      </header>
      <Scene st={st} compact />
      {feedback ? (
        <div className="td-feedback">
          <h1 className={`qg-big ${feedback.correct ? "is-good" : "is-bad"}`}>{feedback.correct ? (feedback.opened ? "Door unlocked!" : `+${feedback.gain} to the lock`) : "ALARM! Wrong code"}</h1>
          {feedback.correct ? <p className="qg-hint">{feedback.gain > 1 ? "5 in a row — bonus progress!" : "Keep feeding the lock!"}</p> : <p className="qg-hint">The answer was <b>{question?.choices?.[feedback.correctIndex]}</b>. The team lost a little progress.</p>}
        </div>
      ) : question ? (
        <>
          <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
          <AnswerGrid choices={question.choices || []} onPick={(choice) => send("answer", { choice })} />
        </>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Getting your question…</h1></div>}
    </section>
  );
}

function Clock2({ st }: { st: GmState }) {
  useNow(500);
  return <b>{clock(msUntil(st, st.endsAt))}</b>;
}
