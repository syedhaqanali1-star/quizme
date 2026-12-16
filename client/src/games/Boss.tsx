import { Flame, Shield, Skull, Swords, Trophy } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, fmt, useNow } from "./shared";
import { Astro } from "./Astro";
import { useGmState, msUntil, GmState } from "./gm";

type Props = {
  data: any; question: any; answer: any; pin: string; players: any[]; leaderboard: any[]; nickname: string; playerId?: string;
  send: (type: string, extra?: any) => void;
};

function Bar({ value, max, tone, label }: { value: number; max: number; tone: "boss" | "team" | "rage"; label?: string }) {
  const ratio = Math.max(0, Math.min(1, value / Math.max(1, max)));
  return (
    <div className={`bb-bar is-${tone}`} role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <i style={{ width: `${ratio * 100}%` }} />
      {label && <span>{label}</span>}
    </div>
  );
}

function BossStage({ st, compact }: { st: GmState | null; compact?: boolean }) {
  useNow(250);
  if (!st) return <div className="bb-stage is-empty"><p>The boss is waking up…</p></div>;
  const attackIn = Math.ceil(msUntil(st, st.attackAt) / 1000);
  const hits: any[] = st.hits || [];
  return (
    <div className={`bb-stage phase${st.phase} ${compact ? "is-compact" : ""}`}>
      {st.lastAttack && <i key={st.lastAttack.at} className="bb-flash" />}
      <div className="bb-bosswrap">
        <div key={st.hitSeq} className="bb-boss"><Astro color={7} size={compact ? 70 : 210} /></div>
        {!compact && hits.slice(-6).map((hit) => (
          <span key={hit.id} className={`bb-pop ${hit.c ? "is-crit" : ""}`} style={{ ["--x" as any]: `${((hit.id * 37) % 70) - 35}px` }}>
            {hit.c ? "CRIT " : ""}−{hit.d}<small>{hit.n}</small>
          </span>
        ))}
      </div>
      <div className="bb-hud">
        <div className="bb-name"><Skull size={compact ? 14 : 18} /> GLITCH CORE <em>phase {st.phase}/3</em></div>
        <Bar tone="boss" value={st.bossHp} max={st.bossMax} label={`${fmt(st.bossHp)} / ${fmt(st.bossMax)}`} />
        <div className="bb-meta">
          <span className="bb-attack"><Swords size={13} /> Attack in <b>{attackIn}s</b></span>
          <span className="bb-ragewrap">Rage <Bar tone="rage" value={st.rage} max={st.rageMax} /></span>
        </div>
      </div>
      <div className="bb-team">
        <span><Shield size={14} /> Team health</span>
        <Bar tone="team" value={st.teamHp} max={st.teamMax} label={`${st.teamHp} / ${st.teamMax}`} />
      </div>
    </div>
  );
}

export function BossHost({ pin, players }: Props) {
  const st = useGmState();
  const feed = ((st?.feed as any[]) || []).slice(-7).reverse();
  const board: any[] = (st?.board as any[]) || [];
  const top = Math.max(1, Number(board[0]?.dmg) || 1);
  return (
    <section className="qg qg-host bb-host">
      <header className="qg-top">
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="gold"><Skull size={14} /> Boss Battle</Pill>
        <Pill>{players.length} fighters</Pill>
      </header>
      <div className="td-layout">
        <div className="td-main"><BossStage st={st} /></div>
        <aside className="td-side">
          <div className="qg-panel">
            <h2><Trophy size={18} /> Top damage</h2>
            {board.length ? board.map((player: any, index: number) => (
              <div className="qg-gold-row" key={player.id}>
                <b className="qg-rank">{index + 1}</b>
                <GameAvatar player={player} size={30} />
                <div className="qg-gold-bar">
                  <span className="qg-gold-name">{player.nickname}{(player.streak || 0) >= 3 && <em><Flame size={12} /> {player.streak}</em>}</span>
                  <i style={{ width: `${Math.max(3, ((player.dmg || 0) / top) * 100)}%` }} />
                </div>
                <strong>{fmt(player.dmg)}</strong>
              </div>
            )) : <p className="muted">Damage dealt by each player shows up here.</p>}
          </div>
          <div className="qg-panel qg-feed">
            <h2>Battle log</h2>
            {feed.length ? feed.map((entry: any) => <p key={entry.id}>{entry.text}</p>) : <p className="muted">The fight is about to begin.</p>}
          </div>
        </aside>
      </div>
      <p className="qg-hint">Answer correctly to hit the boss. Wrong answers hurt the team and make the boss angrier — beat it together before your health runs out!</p>
    </section>
  );
}

export function BossPlayer({ question, answer, send }: Props) {
  const st = useGmState();
  const feedback = answer && typeof answer.correct === "boolean" ? answer : null;
  const streak = feedback?.streak ?? question?.streak ?? 0;
  return (
    <section className="qg qg-player bb-player">
      <header className="qg-top">
        <Pill tone="gold"><Swords size={14} /> Boss Battle</Pill>
        {streak >= 2 && <Pill tone="good"><Flame size={14} /> {streak} streak</Pill>}
        {streak >= 4 && streak % 5 !== 0 && <Pill>Crit at {Math.ceil(streak / 5) * 5}</Pill>}
      </header>
      <BossStage st={st} compact />
      {feedback ? (
        <div className="td-feedback">
          <h1 className={`qg-big ${feedback.correct ? "is-good" : "is-bad"}`}>{feedback.correct ? `${feedback.crit ? "CRITICAL! " : "Hit! "}−${feedback.dmg} to the boss` : "Not quite!"}</h1>
          {feedback.correct
            ? <p className="qg-hint">{feedback.streak > 1 ? `${feedback.streak} in a row — your hits get stronger!` : "Keep them coming!"}</p>
            : <p className="qg-hint">The answer was <b>{question?.choices?.[feedback.correctIndex]}</b>. The team lost health and the boss got angrier.</p>}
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


