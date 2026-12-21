import { Keyboard, Lightbulb, Timer, Trophy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GameAvatar, Pill, fmt, useNow } from "./shared";
import { useGmState, msUntil } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};
const clock = (ms: number) => { const total = Math.ceil(ms / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };

function Clock({ st }: { st: any }) { useNow(500); const ms = msUntil(st, st.endsAt); return <b className={ms < 30000 ? "lg-low" : ""}>{clock(ms)}</b>; }

function Rows({ board }: { board: any[] }) {
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <div className="qg-panel">
      <h2><Trophy size={16} /> Top typists</h2>
      {board.length ? board.map((player, index) => (
        <div className="qg-gold-row" key={player.id}>
          <b className="qg-rank">{index + 1}</b><GameAvatar player={player} size={26} />
          <div className="qg-gold-bar"><span className="qg-gold-name">{player.nickname}</span><i style={{ width: `${Math.max(3, (player.dmg / top) * 100)}%` }} /></div>
          <strong>{fmt(player.dmg)}</strong>
        </div>
      )) : <p className="muted">No points yet.</p>}
    </div>
  );
}

export function TypeHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  return (
    <section className="qg qg-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill><Pill tone="gold"><Keyboard size={14} /> Type Rush</Pill><Pill>{players.length} players</Pill>
        {st && <Pill><Timer size={14} /> <Clock st={st} /></Pill>}
      </header>
      {st ? (
        <div className="lg-host-layout">
          <Rows board={(st.board as any[]) || []} />
          <div className="qg-panel qg-feed"><h2>Live action</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Nothing yet.</p>}</div>
        </div>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Warming up the keyboards…</h1></div>}
      <p className="qg-hint">Type the answer. Small typos are fine. Fast answers and streaks earn more points. Hints cost 3 points each.</p>
    </section>
  );
}

export function TypePlayer({ question, answer, leaderboard, playerId, send }: Props) {
  const st = useGmState();
  const [value, setValue] = useState("");
  const [hint, setHint] = useState("");
  const [len, setLen] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const mine = leaderboard.find((player: any) => player.id === playerId);
  const final = answer && typeof answer.correct === "boolean" && (answer.correct || answer.final) ? answer : null;
  const retry = answer && answer.retry ? answer : null;
  useEffect(() => { setValue(""); setHint(""); setLen(0); setTimeout(() => ref.current?.focus(), 50); }, [question]);
  useEffect(() => { if (answer && typeof answer.hint === "string") { setHint(answer.hint); setLen(answer.length || 0); } if (answer?.retry) setValue(""); }, [answer]);
  const pattern = len ? hint + "·".repeat(Math.max(0, len - hint.length)) : "";
  const submit = () => { if (value.trim() && !final) { send("typeAnswer", { text: value }); } };
  return (
    <section className="qg qg-player tr-player">
      <header className="qg-top">
        <Pill tone="gold">{fmt(mine?.score ?? 0)} pts</Pill>
        {mine?.streak ? <Pill tone="good">{mine.streak} streak</Pill> : null}
        {st && <Pill><Timer size={14} /> <Clock st={st} /></Pill>}
      </header>
      {question ? (
        <>
          <div className="qg-prompt-card"><h1>{question.prompt}</h1></div>
          {final ? (
            <div className="tr-result">
              <h1 className={`qg-big ${final.correct ? "is-good" : "is-bad"}`}>{final.correct ? `Correct! +${final.points}` : "Not quite!"}</h1>
              {!final.correct && <p className="qg-hint">The answer was <b>{final.correctText}</b></p>}
            </div>
          ) : (
            <form className="tr-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
              {pattern && <div className="tr-pattern" aria-label="Hint">{pattern}</div>}
              <input ref={ref} className={`field tr-input ${retry ? "is-wrong" : ""}`} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Type your answer" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label="Your answer" />
              {retry && <p className="tr-retry">Not quite. Try again ({retry.tries}/3)</p>}
              <div className="tr-actions">
                <button type="button" className="btn secondary" onClick={() => send("typeHint")}><Lightbulb size={15} /> Hint (-3)</button>
                <button type="submit" className="btn primary" disabled={!value.trim()}>Submit</button>
              </div>
            </form>
          )}
        </>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Getting your question…</h1></div>}
    </section>
  );
}
