import { useState } from "react";
import { Eye, Heart, Skull, Swords, Timer, Trophy, Users } from "lucide-react";
import { AnswerGrid, GameAvatar, Pill, TimerRing, useNow } from "./shared";

type Props = {
  data: any;
  question: any;
  answer: any;
  remaining: number | null;
  pin: string;
  players: any[];
  leaderboard: any[];
  score: number;
  nickname: string;
  send: (type: string, extra?: any) => void;
  playerId?: string;
};

function useSeconds(endsAt?: number | null) {
  const now = useNow(200);
  return endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null;
}

const duration = (ms: number) => {
  const total = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

export function Hearts({ lives, max, size = 20 }: { lives: number; max: number; size?: number }) {
  const count = Math.max(max, lives, 1);
  return (
    <span className="qg-hearts" aria-label={`${lives} of ${max} lives left`}>
      {Array.from({ length: count }, (_, i) => (
        <Heart key={i} size={size} className={i < lives ? "is-full" : "is-empty"} fill={i < lives ? "currentColor" : "none"} />
      ))}
    </span>
  );
}

function Banner({ question }: { question: any }) {
  if (question?.tieBreak) return <div className="qg-los-banner is-tie"><Swords size={16} /> Tie-break! Everyone was out, so the tied players get one more shot.</div>;
  if (question?.suddenDeath) return <div className="qg-los-banner"><Swords size={16} /> Sudden death. One life each, one wrong answer and you're out.</div>;
  return null;
}

function Roster({ players, maxLives, highlight }: { players: any[]; maxLives: number; highlight?: string }) {
  const sorted = [...players].sort((a, b) => Number(b.alive !== false) - Number(a.alive !== false) || (b.lives || 0) - (a.lives || 0) || String(a.nickname).localeCompare(String(b.nickname)));
  return (
    <div className="qg-los-roster">
      {sorted.map((player) => {
        const out = player.alive === false;
        return (
          <div key={player.id || player.nickname} className={`qg-los-chip ${out ? "is-out" : ""} ${highlight && player.id === highlight ? "is-me" : ""}`}>
            <GameAvatar player={player} size={30} />
            <span className="qg-los-chip-name">{player.nickname}</span>
            {out ? <span className="qg-los-chip-out"><Skull size={13} /> Out</span> : <Hearts lives={player.lives ?? maxLives} max={maxLives} size={14} />}
            {!out && player.answer && <i className="qg-los-ready" title="Answered" />}
          </div>
        );
      })}
    </div>
  );
}

function NameList({ title, tone, names, icon }: { title: string; tone: "good" | "bad" | "out"; names: string[]; icon: React.ReactNode }) {
  return (
    <div className={`qg-los-list is-${tone}`}>
      <h3>{icon} {title} <b>{names.length}</b></h3>
      {names.length ? <p>{names.join(", ")}</p> : <p className="muted">Nobody</p>}
    </div>
  );
}

export function LosHost({ data, question, players, pin, send }: Props) {
  const los = data.los || {};
  const maxLives = los.lives || 3;
  const seconds = useSeconds(question.phaseEndsAt);
  const phase = question.phase;
  const limit = data.questionDurationSeconds || 10;
  const alive = players.filter((p) => p.alive !== false);
  const answered = alive.filter((p) => p.answer).length;
  const reveal = data.losReveal;
  const roundLabel = question.suddenDeath ? (question.tieBreak ? "Tie-break" : "Sudden death") : `Question ${(question.index || 0) + 1} of ${question.total || los.totalQuestions || ""}`;

  return (
    <section className="qg qg-host qg-los-host">
      <header className="qg-top">
        {phase !== "intro" && <Pill>{roundLabel}</Pill>}
        <Pill>Game PIN <b>{pin}</b></Pill>
        <Pill tone="good"><Users size={14} /> <b>{los.aliveCount ?? alive.length}</b> alive</Pill>
        <Pill tone="bad"><Skull size={14} /> <b>{los.eliminations ?? 0}</b> out</Pill>
      </header>
      {phase !== "intro" && <Banner question={question} />}

      {phase === "intro" && (
        <div className="qg-stage qg-los-intro">
          <Swords size={44} />
          <h1 className="qg-big">Last One Standing</h1>
          <p className="qg-hint">Everyone starts with {maxLives} {maxLives === 1 ? "life" : "lives"}. A wrong answer or no answer costs one. Don't run out!</p>
          <Hearts lives={maxLives} max={maxLives} size={30} />
          <div className="qg-bigstat"><strong>{seconds ?? 0}</strong><span>starting in</span></div>
        </div>
      )}

      {phase === "question" && (
        <>
          <div className="qg-prompt-card"><h1>{question.prompt}</h1></div>
          <div className="qg-stage qg-stage-row">
            <TimerRing seconds={seconds} total={limit} label="seconds" />
            <div className="qg-bigstat"><strong>{answered}/{alive.length}</strong><span>answered</span></div>
          </div>
          <AnswerGrid choices={question.choices || []} />
        </>
      )}

      {phase === "reveal" && reveal && (
        <>
          <div className="qg-prompt-card"><h1>{question.prompt}</h1></div>
          <div className="qg-reveal-layout">
            <div className="qg-reveal-main">
              <AnswerGrid choices={question.choices || []} correctIndex={question.correctIndex} counts={reveal.counts || [0, 0, 0, 0]} />
              {reveal.notice && <div className="qg-los-banner">{reveal.notice}</div>}
              <div className="qg-los-lists">
                <NameList title="Correct" tone="good" names={reveal.correctNames || []} icon={<Trophy size={15} />} />
                <NameList title="Lost a life" tone="bad" names={reveal.lostLifeNames || []} icon={<Heart size={15} />} />
              </div>
              {(reveal.eliminated || []).length > 0 && (
                <div className="qg-los-ko">
                  {reveal.eliminated.map((p: any) => (
                    <div key={p.id} className="qg-los-ko-card"><GameAvatar player={p} size={40} /><span><b>{p.nickname}</b><small>eliminated</small></span><Skull size={22} /></div>
                  ))}
                </div>
              )}
            </div>
            <aside className="qg-scoreboard">
              <h2><Users size={18} /> {reveal.aliveCount} remaining</h2>
              <Roster players={players} maxLives={maxLives} />
            </aside>
          </div>
          <footer className="qg-footer">
            <span className="muted">{reveal.gameOver ? "Final results" : "Next question"} in {seconds ?? 0}s</span>
            <button className="btn primary" onClick={() => send("nextQuestion")}>{reveal.gameOver ? "Final results" : "Next question"}</button>
          </footer>
        </>
      )}

      {phase !== "reveal" && phase !== "intro" && <Roster players={players} maxLives={maxLives} />}
    </section>
  );
}

export function LosPlayer({ data, question, answer, players, pin, playerId, nickname, send }: Props) {
  const los = data.los || {};
  const maxLives = los.lives || 3;
  const seconds = useSeconds(question.phaseEndsAt);
  const limit = data.questionDurationSeconds || 10;
  const phase = question.phase;
  const me = players.find((p) => p.id === playerId) || players.find((p) => p.nickname === nickname);
  const reveal = data.losReveal;
  const you = phase === "reveal" ? answer : null;
  const alive = you ? you.alive !== false : me ? me.alive !== false : true;
  const lives = you ? you.lives ?? 0 : me?.lives ?? maxLives;
  const aliveCount = reveal?.aliveCount ?? los.aliveCount ?? players.filter((p) => p.alive !== false).length;
  const [picked, setPicked] = useState<{ round: number; choice: number } | null>(null);
  const myChoice = picked && picked.round === question.index ? picked.choice : phase === "reveal" ? you?.selected ?? null : null;
  const locked = Boolean(answer?.submitted) || (picked != null && picked.round === question.index);
  const spectator = !alive && phase !== "reveal" ? true : Boolean(you?.spectator);
  const justOut = phase === "reveal" && (reveal?.eliminated || []).some((p: any) => p.id === playerId);

  const header = (
    <header className="qg-top qg-los-header">
      {alive ? <Hearts lives={lives} max={maxLives} size={22} /> : <Pill tone="bad"><Skull size={14} /> Eliminated</Pill>}
      <Pill><Users size={14} /> <b>{aliveCount}</b> alive</Pill>
      {phase === "question" && question.suddenDeath && <Pill tone="gold"><Swords size={14} /> {question.tieBreak ? "Tie-break" : "Sudden death"}</Pill>}
    </header>
  );

  if (phase === "intro") {
    return (
      <section className="qg qg-player qg-center qg-los-player">
        {header}
        <Swords size={40} />
        <h1 className="qg-big">Get ready!</h1>
        <p className="qg-hint">You have {maxLives} {maxLives === 1 ? "life" : "lives"}. Wrong or no answer costs one.</p>
        <div className="qg-bigstat"><strong>{seconds ?? 0}</strong><span>starting in</span></div>
      </section>
    );
  }

  if (phase === "reveal") {
    const tone = justOut ? "out" : !alive ? "spec" : you?.correct ? "good" : "bad";
    const title = justOut ? "You're out!" : !alive ? "Spectating" : you?.correct ? "Correct!" : you?.answered ? "Wrong answer" : "Time's up";
    const sub = justOut ? "No lives left. You can keep watching until the end." : !alive ? `${aliveCount} players still standing.` : you?.correct ? "You keep all your lives." : "You lost a life.";
    return (
      <section className="qg qg-player qg-los-player">
        {header}
        <div className={`qg-los-result is-${tone}`}>
          {justOut ? <Skull size={34} /> : tone === "good" ? <Trophy size={34} /> : tone === "spec" ? <Eye size={34} /> : <Heart size={34} />}
          <h1>{title}</h1>
          <p>{sub}</p>
          {tone === "bad" && <Hearts lives={lives} max={maxLives} size={26} />}
        </div>
        {reveal?.notice && <div className="qg-los-banner">{reveal.notice}</div>}
        <AnswerGrid compact choices={question.choices || []} correctIndex={question.correctIndex} picked={myChoice} counts={reveal?.counts} />
        <p className="qg-hint">{reveal?.gameOver ? "Final results coming up…" : `Next question in ${seconds ?? 0}s`}</p>
      </section>
    );
  }

  return (
    <section className="qg qg-player qg-los-player">
      {header}
      {spectator && <div className="qg-los-banner is-spectator"><Eye size={16} /> You're spectating. Watch the rest of the game.</div>}
      {question.suddenDeath && !spectator && <Banner question={question} />}
      <div className="qg-prompt-card is-compact"><h1>{question.prompt}</h1></div>
      <div className="qg-stage qg-stage-row qg-los-timer">
        <TimerRing seconds={seconds} total={limit} label="sec" />
        {!spectator && <div className="qg-bigstat"><strong>{locked ? "✓" : "?"}</strong><span>{locked ? "locked in" : "pick one"}</span></div>}
      </div>
      <AnswerGrid
        choices={question.choices || []}
        disabled={spectator || locked || seconds === 0}
        picked={myChoice}
        onPick={spectator ? undefined : (choice) => { setPicked({ round: question.index, choice }); send("answer", { choice }); }}
      />
      <p className="qg-hint">{spectator ? `${pin ? `Game ${pin} · ` : ""}${players.filter((p) => p.answer).length} answered` : locked ? "Answer locked. Waiting for everyone…" : "Answer before time runs out!"}</p>
    </section>
  );
}

export function LosResults({ data, leaderboard, role, playerId, nickname, onPlayAgain, onLeave }: { data: any; leaderboard: any[]; role: string | null; playerId: string; nickname: string; onPlayAgain: () => void; onLeave: () => void }) {
  const los = data.los || data.room?.los || {};
  const ranking = leaderboard.length ? leaderboard : data.leaderboard || [];
  const winner = ranking.find((p: any) => p.isWinner) || ranking.find((p: any) => p.id === los.winnerId) || ranking[0];
  const mine = data.playerResult;
  const iWon = Boolean(mine?.isWinner);
  return (
    <section className="qg qg-los-results">
      <div className="qg-los-winner">
        <span className="eyebrow">LAST ONE STANDING</span>
        <div className="qg-los-crown"><Trophy size={30} /></div>
        {winner ? <><GameAvatar player={winner} size={84} /><h1>{winner.nickname}</h1><p>{role === "player" && iWon ? "You won! Last one standing." : "Wins the game"}</p></> : <h1>No winner</h1>}
        {role === "player" && !iWon && mine && <Pill>You finished #{Math.max(1, ranking.findIndex((p: any) => p.id === playerId || p.nickname === nickname) + 1)}</Pill>}
      </div>
      <div className="qg-los-stats">
        <div><b>{winner?.correct ?? 0}</b><span>winner's correct answers</span></div>
        <div><b>{los.eliminations ?? 0}</b><span>eliminations</span></div>
        <div><b><Timer size={16} /> {duration(los.durationMs)}</b><span>game time</span></div>
        <div><b>{los.playerCount ?? ranking.length}</b><span>players</span></div>
      </div>
      <div className="qg-panel">
        <h2><Trophy size={18} /> Final rankings</h2>
        <div className="qg-los-rank">
          {ranking.map((p: any, i: number) => (
            <div key={p.id} className={`qg-los-rank-row ${p.isWinner ? "is-winner" : ""} ${p.id === playerId ? "is-me" : ""}`}>
              <b className="qg-rank">{i + 1}</b>
              <GameAvatar player={p} size={32} />
              <span className="qg-score-name">{p.nickname}</span>
              <small>{p.isWinner ? "Winner" : p.alive ? "Survived" : `Out in round ${p.eliminatedRound ?? "-"}`}</small>
              <span className="qg-los-rank-correct">{p.correct ?? 0} correct</span>
            </div>
          ))}
        </div>
      </div>
      <div className="live-results-actions">
        {role === "host" && <button className="btn primary" onClick={onPlayAgain}>Play again</button>}
        <button className={`btn ${role === "host" ? "secondary" : "primary"}`} onClick={onLeave}>Back to Quizme</button>
      </div>
    </section>
  );
}
