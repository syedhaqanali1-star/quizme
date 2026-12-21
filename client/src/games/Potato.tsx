import { Bomb, Flame, Skull, Timer, Users } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import { useGmState, msUntil, GmState } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};

const clock = (ms: number) => { const total = Math.ceil(ms / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };

function Ring({ st, playerId, compact }: { st: GmState | null; playerId?: string; compact?: boolean }) {
  useNow(500);
  if (!st) return <div className="hp-ring is-empty">Lighting the fuse…</div>;
  const list: any[] = st.alive || [];
  const n = Math.max(1, list.length);
  const size = compact ? (n > 14 ? 28 : n > 8 ? 34 : 40) : (n > 16 ? 34 : n > 10 ? 44 : 54);
  const at = (index: number, radius: number) => {
    const angle = (index / n) * Math.PI * 2 - Math.PI / 2;
    return { left: `${50 + Math.cos(angle) * radius}%`, top: `${50 + Math.sin(angle) * radius * 0.92}%` };
  };
  const holderIndex = list.findIndex((player) => player.id === st.holder);
  const bombPos = holderIndex >= 0 ? at(holderIndex, 27) : { left: "50%", top: "50%" };
  const heat = Number(st.heat) || 0;
  const boomActive = st.pause && st.boom;
  return (
    <div className={`hp-ring ${compact ? "is-compact" : ""} ${boomActive ? "is-boom" : ""}`} style={{ ["--heat" as any]: heat }}>
      <div className="hp-core"><b>Round {st.round}</b><span><Timer size={12} /> {clock(msUntil(st, st.endsAt))}</span></div>
      {list.map((player, index) => (
        <span key={player.id} className={`hp-seat ${player.alive ? "" : "is-out"} ${player.id === st.holder ? "is-holder" : ""} ${player.id === playerId ? "is-me" : ""}`} style={{ ...at(index, 42), ["--s" as any]: `${size}px` }}>
          <GameAvatar player={player} size={size} />
          {!compact || player.id === playerId || player.id === st.holder ? <small>{player.nickname}</small> : null}
          {!player.alive && <i className="hp-x"><Skull size={Math.round(size * 0.5)} /></i>}
        </span>
      ))}
      <span className={`hp-bomb ${st.holder ? "is-live" : ""}`} style={bombPos}><Bomb size={compact ? 30 : 42} /></span>
      {boomActive && <div className="hp-boom" key={st.boom.id}><b>BOOM!</b><span>{st.boom.n} is out</span></div>}
    </div>
  );
}

export function PotatoHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  const alive = ((st?.alive as any[]) || []).filter((player) => player.alive);
  return (
    <section className="qg qg-host hp-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Bomb size={14} /> Hot Potato</Pill>
        <Pill><Users size={14} /> {st ? alive.length : players.length} still in</Pill>
      </header>
      <Ring st={st} />
      {st && (
        <div className="hp-lists">
          <div className="qg-panel qg-feed"><h2>Live action</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Bomb passes show up here.</p>}</div>
          <div className="qg-panel hp-alive"><h2><Flame size={16} /> Still in the game</h2><div className="hp-chips">{alive.map((player) => <span key={player.id} className={player.id === st.holder ? "is-holder" : ""}>{player.nickname}{player.passes ? <em>{player.passes}</em> : null}</span>)}</div></div>
        </div>
      )}
      <p className="qg-hint">The bomb has a hidden fuse. Answer correctly to throw it to someone else. A wrong answer burns the fuse faster. Last player standing wins.</p>
    </section>
  );
}

export function PotatoPlayer({ question, answer, players, leaderboard, playerId, send }: Props) {
  const st = useGmState();
  const me = (st?.alive as any[] | undefined)?.find((player) => player.id === playerId);
  const mineLb = leaderboard.find((player: any) => player.id === playerId);
  const out = me ? !me.alive : false;
  const holder = !!st && st.holder === playerId && !out;
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  const left = ((st?.alive as any[]) || []).filter((player) => player.alive).length;
  let body: React.ReactNode;
  if (!st) body = <div className="live-center-card"><div className="live-spinner" /><h1>Lighting the fuse…</h1></div>;
  else if (out) body = <div className="hp-note is-out"><Skull size={26} /><h1>You blew up!</h1><p>Watch the others. {left} still in.</p></div>;
  else if (st.pause) body = <div className="hp-note"><Bomb size={26} /><h1>Next round…</h1><p>{left} still in. Get ready!</p></div>;
  else if (holder && feedback && !feedback.correct) body = <div className="hp-note is-bad"><h1>Wrong! The fuse burns faster</h1><p>The answer was <b>{question?.choices?.[feedback.correctIndex]}</b></p></div>;
  else if (holder && question) body = (
    <>
      <div className="hp-hot"><Bomb size={18} /> You have the bomb! Answer right to throw it!</div>
      <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
      <AnswerGrid choices={question.choices || []} onPick={(choice) => send("answer", { choice })} />
    </>
  );
  else if (holder) body = <div className="hp-note is-hot"><Bomb size={26} /><h1>You have the bomb!</h1><p>Getting your question…</p></div>;
  else body = <div className="hp-note"><Bomb size={26} /><h1>{st.holderName ? `${st.holderName} has the bomb` : "Waiting…"}</h1><p>Stay calm. It could land on you any second.</p></div>;
  return (
    <section className={`qg qg-player hp-player ${holder ? "is-holder" : ""}`}>
      <header className="qg-top">
        {out ? <Pill tone="bad"><Skull size={14} /> Out</Pill> : <Pill tone="good">{left} in</Pill>}
        <Pill tone="gold">{fmt(mineLb?.score ?? 0)} pts</Pill>
        {me?.passes ? <Pill>{me.passes} passes</Pill> : null}
      </header>
      <Ring st={st} playerId={playerId} compact />
      {body}
    </section>
  );
}
