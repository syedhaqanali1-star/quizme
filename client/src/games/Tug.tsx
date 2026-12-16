import { Flame, Timer, Trophy, Zap } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import { Astro, ASTRO_COLORS } from "./Astro";
import { useGmState, msUntil, GmState } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};

const clock = (ms: number) => { const total = Math.ceil(ms / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; };

function Arena({ st, compact }: { st: GmState | null; compact?: boolean }) {
  useNow(300);
  if (!st) return <div className="tw-arena is-empty">Getting the rope ready…</div>;
  const [a, b] = st.teams as any[];
  const ca = ASTRO_COLORS[a.color], cb = ASTRO_COLORS[b.color];
  const surge = msUntil(st, st.surgeUntil) > 0;
  const left = 50 + st.pos / 2;
  const hits: any[] = st.hits || [];
  const recent = (team: number) => hits.some((hit) => hit.t === team && st.now - hit.a + (Date.now() - st.recvAt) < 1500);
  const pullers = (team: any, index: number) => Array.from({ length: Math.min(team.size, compact ? 0 : 5) }, (_, i) => (
    <span key={i} className={`tw-puller ${recent(index) ? "is-pulling" : ""}`} style={{ ["--i" as any]: i }}><Astro color={team.color} size={44} dir={index === 0 ? "right" : "left"} walking={recent(index)} /></span>
  ));
  return (
    <div className={`tw-arena ${compact ? "is-compact" : ""} ${surge ? "is-surge" : ""}`}>
      {surge && <div className="tw-surge"><Zap size={16} /> SURGE ×2</div>}
      <div className="tw-teams">
        <div className="tw-banner" style={{ ["--c" as any]: ca }}><b>{a.name}</b><span>{a.size} players · {fmt(a.pts)} pulled</span></div>
        <div className="tw-banner is-right" style={{ ["--c" as any]: cb }}><b>{b.name}</b><span>{b.size} players · {fmt(b.pts)} pulled</span></div>
      </div>
      <div className="tw-field">
        {!compact && <div className="tw-side">{pullers(a, 0)}</div>}
        <div className="tw-ropezone">
          <i className="tw-goal is-left" style={{ ["--c" as any]: ca }} />
          <i className="tw-goal is-right" style={{ ["--c" as any]: cb }} />
          <i className="tw-center" />
          <i className="tw-rope" />
          <span className="tw-flag" style={{ left: `${left}%` }}>
            <svg viewBox="0 0 24 30" width={compact ? 22 : 30}><path d="M4 2v26" stroke="#f1f5ff" strokeWidth="2.4" strokeLinecap="round" /><path d="M5 3h15l-4 5 4 5H5z" fill={left < 48 ? ca : left > 52 ? cb : "#ffd75e"} /></svg>
          </span>
          {hits.slice(-4).map((hit) => (
            <span key={hit.id} className={`tw-pop ${hit.s ? "is-surge" : ""}`} style={{ left: `${hit.t === 0 ? 14 : 86}%`, color: hit.t === 0 ? ca : cb }}>+{hit.p}<small>{hit.n}</small></span>
          ))}
        </div>
        {!compact && <div className="tw-side is-right">{pullers(b, 1)}</div>}
      </div>
      <div className="tw-clock"><Timer size={14} /> {clock(msUntil(st, st.endsAt))}</div>
    </div>
  );
}

function TeamBoard({ team, color }: { team: any; color: string }) {
  const top = Math.max(1, Number(team.board?.[0]?.dmg) || 1);
  return (
    <div className="qg-panel tw-board" style={{ ["--c" as any]: color }}>
      <h2><Trophy size={16} /> {team.name}</h2>
      {team.board?.length ? team.board.map((player: any, index: number) => (
        <div className="qg-gold-row" key={player.id}>
          <b className="qg-rank">{index + 1}</b>
          <GameAvatar player={player} size={28} />
          <div className="qg-gold-bar"><span className="qg-gold-name">{player.nickname}{(player.streak || 0) >= 3 && <em><Flame size={12} /> {player.streak}</em>}</span><i style={{ width: `${Math.max(3, (player.dmg / top) * 100)}%` }} /></div>
          <strong>{fmt(player.dmg)}</strong>
        </div>
      )) : <p className="muted">No pulls yet.</p>}
    </div>
  );
}

export function TugHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-6).reverse();
  return (
    <section className="qg qg-host tw-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Zap size={14} /> Tug of War</Pill>
        <Pill>{players.length} players</Pill>
      </header>
      <Arena st={st} />
      {st && (
        <div className="tw-lists">
          <TeamBoard team={st.teams[0]} color={ASTRO_COLORS[st.teams[0].color]} />
          <div className="qg-panel qg-feed"><h2>Live action</h2>{feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">Pulls show up here.</p>}</div>
          <TeamBoard team={st.teams[1]} color={ASTRO_COLORS[st.teams[1].color]} />
        </div>
      )}
      <p className="qg-hint">Answer correctly to pull the rope toward your team. Bigger teams pull a little less per answer, so every player counts equally.</p>
    </section>
  );
}

export function TugPlayer({ data, question, answer, players, playerId, send }: Props) {
  const st = useGmState();
  const mine = players.find((player: any) => player.id === playerId);
  const team = mine?.team ?? null;
  const info = st && team != null ? st.teams[team] : data.twTeams?.[team ?? 0];
  const color = info ? ASTRO_COLORS[info.color] : "#64748b";
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  const streak = feedback?.streak ?? question?.streak ?? 0;
  return (
    <section className="qg qg-player tw-player">
      <header className="qg-top">
        {team != null && <Pill tone="gold"><span className="tw-dot" style={{ background: color }} /> {info?.name}</Pill>}
        {streak >= 2 && <Pill tone="good"><Flame size={14} /> {streak}</Pill>}
      </header>
      <Arena st={st} compact />
      {team != null && <p className="tw-tip" style={{ color }}>Pull {team === 0 ? "◀ left" : "right ▶"} — every correct answer drags the flag your way.</p>}
      {feedback ? (
        <div className="td-feedback">
          <h1 className={`qg-big ${feedback.correct ? "is-good" : "is-bad"}`}>{feedback.correct ? `+${feedback.pull} pull${feedback.surge ? " (SURGE ×2!)" : ""}` : "Not quite!"}</h1>
          {feedback.correct ? <p className="qg-hint">{feedback.streak > 1 ? `${feedback.streak} in a row — stronger pulls!` : "Keep pulling!"}</p> : <p className="qg-hint">The answer was <b>{question?.choices?.[feedback.correctIndex]}</b></p>}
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
