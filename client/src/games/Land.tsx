import { Crown, Lock, Timer, Trophy } from "lucide-react";
import { useState } from "react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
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
  return <b className={ms < 30000 ? "lg-low" : ""}>{clock(ms)}</b>;
}

function Board({ st, playerId, onPick, mode }: { st: GmState; playerId?: string; onPick?: (index: number) => void; mode: "host" | "small" | "pick" }) {
  useNow(700);
  const tiles: any[] = st.tiles || [];
  const hits: any[] = st.hits || [];
  return (
    <div className={`lg-board is-${mode}`} style={{ gridTemplateColumns: `repeat(${st.cols || 5}, minmax(0, 1fr))` }}>
      {tiles.map((tile, index) => {
        const shield = msUntil(st, tile.l) > 0;
        const mine = tile.o && tile.o === playerId;
        const fresh = hits.some((hit) => hit.i === index && st.now - hit.a + (Date.now() - st.recvAt) < 1400);
        const color = tile.c >= 0 ? ASTRO_COLORS[tile.c] : undefined;
        const blocked = !onPick || mine || shield;
        return (
          <button
            key={index} type="button" disabled={blocked}
            className={`lg-tile ${tile.o ? "is-owned" : ""} ${mine ? "is-mine" : ""} ${shield ? "is-shield" : ""} ${fresh ? "is-fresh" : ""} ${onPick && !blocked ? "is-pickable" : ""}`}
            style={color ? { ["--c" as any]: color } : undefined}
            onClick={() => onPick?.(index)} aria-label={tile.o ? `Tile held by ${tile.n}` : "Free tile"}
          >
            {tile.o ? <b>{String(tile.n || "?").slice(0, 1).toUpperCase()}</b> : null}
            {shield && <Lock size={mode === "host" ? 14 : 11} />}
          </button>
        );
      })}
    </div>
  );
}

function Rows({ board, mode }: { board: any[]; mode?: "host" }) {
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <div className="qg-panel lg-rows">
      <h2><Trophy size={16} /> Territory</h2>
      {board.length ? board.map((player, index) => (
        <div className="qg-gold-row" key={player.id}>
          <b className="qg-rank">{index + 1}</b>
          <GameAvatar player={player} size={mode ? 28 : 24} />
          <div className="qg-gold-bar"><span className="qg-gold-name"><i className="lg-dot" style={{ background: ASTRO_COLORS[player.color] }} />{player.nickname}</span><i style={{ width: `${Math.max(3, (player.dmg / top) * 100)}%`, background: ASTRO_COLORS[player.color] }} /></div>
          <strong>{fmt(player.dmg)}</strong>
        </div>
      )) : <p className="muted">No land claimed yet.</p>}
    </div>
  );
}

export function LandHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  const board: any[] = (st?.board as any[]) || [];
  return (
    <section className="qg qg-host lg-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Crown size={14} /> Land Grab</Pill>
        <Pill>{players.length} players</Pill>
        {st && <Pill><Timer size={14} /> <Clock st={st} /></Pill>}
      </header>
      {st ? (
        <div className="lg-host-layout">
          <Board st={st} mode="host" />
          <div className="lg-side">
            <Rows board={board} mode="host" />
            <div className="qg-panel qg-feed"><h2>Live action</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Claims show up here.</p>}</div>
          </div>
        </div>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Drawing the map…</h1></div>}
      <p className="qg-hint">Answer right, then tap a tile to claim it. You can steal tiles from others. Every 4th correct answer in a row gives you a shielded tile that cannot be stolen for a while.</p>
    </section>
  );
}

export function LandPlayer({ question, answer, leaderboard, playerId, send }: Props) {
  const st = useGmState();
  const [done, setDone] = useState<any>(null);
  const mine = leaderboard.find((player: any) => player.id === playerId);
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  const picking = !!(feedback && feedback.correct && feedback.claim && done !== feedback);
  const owned = st ? (st.tiles as any[]).filter((tile) => tile.o === playerId).length : 0;
  return (
    <section className="qg qg-player lg-player">
      <header className="qg-top">
        <Pill tone="gold"><Crown size={14} /> {owned} tiles</Pill>
        <Pill tone="good">{fmt(mine?.score ?? 0)} pts</Pill>
        {st && <Pill><Timer size={14} /> <Clock st={st} /></Pill>}
      </header>
      {st ? <Board st={st} playerId={playerId} mode={picking ? "pick" : "small"} onPick={picking ? (index) => { send("lgClaim", { tile: index }); setDone(feedback); } : undefined} /> : <div className="lg-board is-small is-empty">Drawing the map…</div>}
      {picking ? (
        <div className="lg-claim">
          <h1 className="qg-big is-good">{feedback.fortify ? "Correct! Shielded tile" : "Correct!"}</h1>
          <p className="qg-hint">{feedback.fortify ? "4 in a row! Tap a tile. It will be shielded for a while." : "Tap any tile that is not yours to claim it."}</p>
          <span className="lg-wait"><i style={{ animationDuration: `${feedback.wait || 9000}ms` }} key={String(feedback.streak) + String(question?.prompt)} /></span>
        </div>
      ) : feedback && feedback.correct ? (
        <div className="lg-claim"><h1 className="qg-big is-good">Claimed!</h1></div>
      ) : feedback ? (
        <div className="td-feedback"><h1 className="qg-big is-bad">Not quite!</h1><p className="qg-hint">The answer was <b>{question?.choices?.[feedback.correctIndex]}</b></p></div>
      ) : question ? (
        <>
          <div className="qg-prompt-card is-small"><h1>{question.prompt}</h1></div>
          <AnswerGrid choices={question.choices || []} onPick={(choice) => send("answer", { choice })} />
        </>
      ) : <div className="live-center-card"><div className="live-spinner" /><h1>Getting your question…</h1></div>}
    </section>
  );
}
