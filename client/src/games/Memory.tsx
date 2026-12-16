import { Flame, Layers, Sparkles, Timer, Trophy } from "lucide-react";
import { GameAvatar, Pill, fmt, useNow } from "./shared";
import { ASTRO_COLORS } from "./Astro";
import { useGmState, msUntil, GmState } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};

const clock = (ms: number) => { const total = Math.ceil(ms / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };

function Clock({ st }: { st: GmState }) {
  useNow(500);
  const ms = msUntil(st, st.endsAt);
  return <b className={ms < 30000 ? "mr-low" : ""}>{clock(ms)}</b>;
}

function Grid({ st, playerId, onFlip, big }: { st: GmState; playerId?: string; onFlip?: (id: number) => void; big?: boolean }) {
  const cards: any[] = st.cards || [];
  const cols = cards.length <= 12 ? 4 : 4;
  return (
    <div className={`mr-grid ${big ? "is-big" : ""}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {cards.map((card) => {
        const face = card.st !== "down";
        const color = card.c != null ? ASTRO_COLORS[card.c] : undefined;
        const mine = card.b && card.b === playerId;
        return (
          <button
            key={card.id} type="button" disabled={!onFlip || card.st !== "down"}
            className={`mr-card is-${card.st} ${face ? "is-face" : ""} ${card.k === "d" ? "is-def" : "is-term"} ${mine ? "is-mine" : ""}`}
            style={color ? { ["--c" as any]: color } : undefined}
            onClick={() => onFlip?.(card.id)} aria-label={face ? card.t : "Hidden card"}
          >
            <span className="mr-inner">
              <span className="mr-back"><Sparkles size={big ? 30 : 22} /></span>
              <span className="mr-front">{face && <><small>{card.k === "t" ? "TERM" : "MEANING"}</small><b>{card.t}</b></>}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Strip({ st }: { st: GmState }) {
  return (
    <div className="mr-strip">
      <span><Layers size={14} /> Board {Math.min(st.cleared + 1, st.goal)} of {st.goal}</span>
      <span>{st.done} / {st.pairs} pairs</span>
      <span><Timer size={14} /> <Clock st={st} /></span>
    </div>
  );
}

export function MemoryHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  const board: any[] = (st?.board as any[]) || [];
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <section className="qg qg-host mr-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Layers size={14} /> Memory Match Rush</Pill>
        <Pill>{players.length} players</Pill>
      </header>
      {st ? (
        <div className="td-layout">
          <div className="td-main">
            <Strip st={st} />
            <Grid st={st} big />
          </div>
          <aside className="td-side">
            <div className="qg-panel">
              <h2><Trophy size={18} /> Scoreboard</h2>
              {board.map((player: any, index: number) => (
                <div className="qg-gold-row" key={player.id}>
                  <b className="qg-rank">{index + 1}</b>
                  <GameAvatar player={player} size={30} />
                  <div className="qg-gold-bar"><span className="qg-gold-name"><i className="tw-dot" style={{ background: ASTRO_COLORS[player.c] }} /> {player.nickname}{player.streak >= 2 && <em><Flame size={12} /> {player.streak}</em>}</span><i style={{ width: `${Math.max(3, (player.dmg / top) * 100)}%` }} /></div>
                  <strong>{fmt(player.dmg)}</strong>
                </div>
              ))}
            </div>
            <div className="qg-panel qg-feed"><h2>Live action</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Matches show up here.</p>}</div>
          </aside>
        </div>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Shuffling the cards…</h1></div>}
      <p className="qg-hint">Everyone plays on the same board at the same time. Flip a term, then its meaning. Faster matches in a row score more!</p>
    </section>
  );
}

export function MemoryPlayer({ players, playerId, send }: Props) {
  const st = useGmState();
  useNow(200);
  const mine = (st?.board as any[] | undefined)?.find((p) => p.id === playerId);
  const locked = !!(st && playerId && st.lock?.[playerId] && msUntil(st, st.lock[playerId]) > 0);
  const lastHit = (st?.hits as any[] | undefined)?.slice(-1)[0];
  const flashing = lastHit && playerId && players.find((p: any) => p.id === playerId)?.nickname === lastHit.n && Date.now() - st!.recvAt < 1500;
  if (!st) return <section className="qg qg-player"><div className="live-center-card"><div className="live-spinner" /><h1>Shuffling the cards…</h1></div></section>;
  return (
    <section className="qg qg-player mr-player">
      <header className="qg-top">
        <Pill tone="gold"><Layers size={14} /> Memory Rush</Pill>
        {mine && <Pill tone="neutral">{fmt(mine.dmg)} pts</Pill>}
        {mine?.streak >= 2 && <Pill tone="good"><Flame size={14} /> {mine.streak}</Pill>}
      </header>
      <Strip st={st} />
      <div className={`mr-status ${locked ? "is-bad" : flashing ? "is-good" : ""}`}>
        {locked ? "Not a match — hold on…" : flashing ? `Match! +${lastHit.p}` : "Flip a card, then find its partner"}
      </div>
      <Grid st={st} playerId={playerId} onFlip={locked ? undefined : (id) => send("mrFlip", { card: id })} />
    </section>
  );
}
